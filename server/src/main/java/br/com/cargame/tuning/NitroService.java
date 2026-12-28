package br.com.cargame.tuning;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.garage.CarCatalog;
import br.com.cargame.garage.OwnedCar;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

/**
 * Consumo do nitro, controlado pelo servidor. O jogo liga o nitro na hora (para não ter atraso) e só prevê
 * quanto gasta; quem decide quanto resta no cilindro é o servidor, pelo próprio relógio:
 *
 * - nas salas online, pelo bit NITRO das flags do estado ("s", ~12 pacotes por segundo): ligou, acompanha o
 *   tempo entre os pacotes (cada intervalo conta no máximo SOCKET_MAX_GAP_MS, então aba escondida ou conexão
 *   parada não esvaziam o cilindro); desligou ou acabou, grava. Sem carga, o bit é tirado do pacote antes de
 *   ir para os outros jogadores: ninguém vê chama de quem não tem nitro;
 * - fora das salas (treino solo, táxi), por POST /api/nitro ao apertar e ao soltar: o tempo entre os dois,
 *   limitado ao que havia no cilindro.
 *
 * O cilindro só é gravado no banco ao desligar (ou acabar), nunca a cada pacote.
 */
@Service
public class NitroService {
    /** Bit do nitro nas flags do estado; o mesmo de STATE_FLAGS.NITRO no jogo. */
    public static final int FLAG = 8192;
    /** Maior intervalo entre dois pacotes de estado contado com o nitro ligado. */
    public static final long SOCKET_MAX_GAP_MS = 350;
    /** Pelo REST: o intervalo inteiro entre ligar e desligar (limitado à carga). */
    public static final long REST_MAX_GAP_MS = Long.MAX_VALUE;
    private static final double EMPTY = 1e-6;

    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final Map<String, Burst> active = new ConcurrentHashMap<>();
    private final Map<String, Object> locks = new ConcurrentHashMap<>();

    public NitroService(UserAccountRepository users, CarCatalog catalog) {
        this.users = users;
        this.catalog = catalog;
    }

    /** Uma "apertada" do nitro em andamento. */
    private static final class Burst {
        final String carId;
        final double start;      // kg no cilindro ao ligar
        final double flow;       // kg/s
        final double tank;
        double used;
        long last;

        Burst(String carId, double start, double flow, double tank, long now) {
            this.carId = carId;
            this.start = start;
            this.flow = flow;
            this.tank = tank;
            this.last = now;
        }

        double left() { return Math.max(0, start - used); }
    }

    /** Estado do nitro do carro: kg no cilindro, tamanho do cilindro e se está ligado agora. */
    public record NitroState(String carId, double charge, double tank, boolean active) {}

    /**
     * Resultado de uma atualização.
     * allowed: o nitro está ligado agora (o bit pode seguir para a sala);
     * report: o jogador precisa saber (desligou, acabou ou foi recusado) e charge traz o que ficou no cilindro;
     * empty: acabou (ou não havia carga).
     */
    public record Update(boolean allowed, boolean report, double charge, double tank, boolean empty) {}

    private static final Update IDLE = new Update(false, false, 0, 0, false);

    /**
     * Liga, mantém ou desliga o nitro do jogador.
     * @param on        o jogo pede o nitro ligado
     * @param now       relógio do servidor (ms)
     * @param maxGapMs  quanto tempo desde a última atualização conta como ligado
     */
    public Update update(String userId, String carId, boolean on, long now, long maxGapMs) {
        synchronized (lock(userId)) {
            Burst b = active.get(userId);
            if (b != null && !b.carId.equals(carId)) {   // trocou de carro com o nitro ligado
                finish(userId, b);
                b = null;
            }
            if (b != null) {
                long gap = Math.max(0, Math.min(now - b.last, maxGapMs));
                b.used = Math.min(b.start, b.used + gap / 1000.0 * b.flow);
                b.last = now;
                boolean empty = b.left() <= EMPTY;
                if (on && !empty) return new Update(true, false, b.left(), b.tank, false);
                return new Update(false, true, finish(userId, b), b.tank, empty);
            }
            if (!on) return IDLE;
            OwnedCar owned = user(userId).car(carId).orElse(null);
            if (owned == null || owned.isMotorcycle()) return new Update(false, true, 0, 0, true);
            CarCatalog.Car car = catalog.get(owned.getCarId());
            double charge = !owned.isNitroKit() ? 0 : owned.nitroCharge();
            if (charge <= EMPTY) return new Update(false, true, 0, car.nitro().tankKg(), true);
            active.put(userId, new Burst(carId, charge, car.nitro().flowKgS(), car.nitro().tankKg(), now));
            return new Update(true, false, charge, car.nitro().tankKg(), false);
        }
    }

    /** POST /api/nitro: liga ou desliga pelo REST (fora das salas). */
    public NitroState use(String userId, String carId, boolean on) {
        OwnedCar owned = user(userId).car(carId)
                .orElseThrow(() -> ApiException.badRequest("not_owned", "Você não tem esse carro."));
        CarCatalog.Car car = catalog.get(owned.getCarId());
        if (on && !owned.isNitroKit())
            throw ApiException.badRequest("nitro_kit_required", "Instale o kit de nitro na oficina.");
        Update u = update(userId, carId, on, System.currentTimeMillis(), REST_MAX_GAP_MS);
        if (on && !u.allowed()) throw ApiException.badRequest("nitro_empty", "Cilindro de nitro vazio: compre outro na oficina.");
        double charge = u.allowed() || u.report() ? u.charge() : owned.nitroCharge();
        return new NitroState(carId, round(charge), car.nitro().tankKg(), u.allowed());
    }

    /** Desliga o nitro (saiu da sala, caiu a conexão, trocou de carro, vai comprar um cilindro). */
    public void stop(String userId, long now) {
        synchronized (lock(userId)) {
            Burst b = active.get(userId);
            if (b == null) return;
            update(userId, b.carId, false, now, SOCKET_MAX_GAP_MS);
        }
    }

    public boolean isActive(String userId) {
        return active.containsKey(userId);
    }

    /** Fim da apertada: grava no banco o que foi gasto e devolve o que ficou no cilindro. */
    private double finish(String userId, Burst b) {
        active.remove(userId);
        if (b.used <= 0) return round(b.left());
        try {
            return Retry.onConflict(() -> {
                UserAccount user = user(userId);
                OwnedCar owned = user.car(b.carId).orElse(null);
                if (owned == null) return round(b.left());
                double left = round(Math.max(0, owned.nitroCharge() - b.used));
                owned.setNitro(left);
                users.save(user);
                return left;
            });
        } catch (ApiException e) {   // conta apagada no meio
            return round(b.left());
        }
    }

    private UserAccount user(String userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }

    private Object lock(String userId) {
        return locks.computeIfAbsent(userId, k -> new Object());
    }

    private static double round(double kg) {
        return Math.round(kg * 1000) / 1000.0;
    }
}
