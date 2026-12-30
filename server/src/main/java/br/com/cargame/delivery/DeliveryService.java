package br.com.cargame.delivery;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.function.Function;
import org.springframework.stereotype.Service;

/**
 * Entregas de comida: aceitar um pedido (um por vez, conferido com a tabela de endereços), retirar a comida no restaurante
 * (só depois do preparo), entregar (paga uma vez só: o pedido em andamento é o que o servidor guarda, o documento tem
 * bloqueio otimista e o id do pedido entra na lista dos encerrados) e cancelar. Prazo, avaliação, pagamento, XP e nível são
 * refeitos aqui pelas regras (DeliveryRules) com o relógio do servidor; entrega mais rápida do que um carro consegue andar é
 * recusada. Pedido esquecido vence: sem retirada dentro da janela ou sem entrega até expireFactor × o prazo.
 */
@Service
public class DeliveryService {
    private final UserAccountRepository users;
    private final DeliveryRules rules;
    private Clock clock = Clock.systemUTC();

    public DeliveryService(UserAccountRepository users, DeliveryRules rules) {
        this.users = users;
        this.rules = rules;
    }

    /** Carreira como o jogo mostra. next*: o que falta para o próximo nível (0: nível máximo). */
    public record Career(long xp, int level, String levelName, double rating, long deliveries, long onTime, long coins, long meters,
                         long cancels, int streak, int bestStreak, long nextLevelXp, double nextLevelRating, String nextLevelName) {}

    /** Pedido em andamento: datas em ms (epoch) e o relógio do servidor (o jogo acerta o cronômetro por ele). */
    public record Active(DeliveryRules.Order order, int meters, int prep, long acceptedAt, Long pickedAt, long deadline, long serverNow) {}

    /** expired: o pedido em andamento venceu nesta chamada (o jogo avisa). */
    public record State(Career career, Active active, long coins, String expired) {}

    public record Delivered(String outcome, DeliveryRules.Settlement result, long elapsed, boolean levelUp, Career career, long coins) {}

    public DeliveryRules rules() { return rules; }

    /** Relógio do serviço (os testes avançam o tempo). */
    public void setClock(Clock clock) { this.clock = clock; }

    private UserAccount user(String id) {
        return users.findById(id).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }

    private static DeliveryCareer careerOf(UserAccount u) {
        if (u.getDelivery() == null) u.setDelivery(new DeliveryCareer());
        return u.getDelivery();
    }

    public Career view(DeliveryCareer c) {
        DeliveryRules.Level now = rules.level(c.getLevel());
        boolean max = c.getLevel() >= rules.maxLevel();
        DeliveryRules.Level next = max ? null : rules.level(c.getLevel() + 1);
        return new Career(c.getXp(), c.getLevel(), now.name(), c.getRating(), c.getDeliveries(), c.getOnTime(), c.getCoins(), c.getMeters(),
                c.getCancels(), c.getStreak(), c.getBestStreak(), max ? 0 : next.minXp(), max ? 0 : next.minRating(), max ? null : next.name());
    }

    private Active view(ActiveDelivery a) {
        if (a == null) return null;
        return new Active(a.getOrder(), a.getMeters(), a.getPrep(), a.getAcceptedAt().toEpochMilli(),
                a.getPickedAt() == null ? null : a.getPickedAt().toEpochMilli(), rules.deadlineOf(a.getOrder().special(), a.getMeters()),
                clock.instant().toEpochMilli());
    }

    /** Vence o pedido esquecido (sem gravar): devolve o motivo, ou null se ainda vale. */
    private String expireIfStale(UserAccount u, Instant now) {
        ActiveDelivery a = u.getDeliveryActive();
        if (a == null) return null;
        DeliveryRules.Time t = rules.table().time();
        String why = null;
        if (a.getPickedAt() == null && Duration.between(a.getAcceptedAt(), now).toMillis() > (long) (t.pickupWindow() * 1000))
            why = "O pedido venceu: a comida não foi retirada a tempo.";
        else if (a.getPickedAt() != null && Duration.between(a.getPickedAt(), now).toMillis()
                > (long) (rules.deadlineOf(a.getOrder().special(), a.getMeters()) * t.expireFactor() * 1000))
            why = "O pedido venceu: o cliente desistiu de esperar.";
        if (why != null) close(u, a, rules.table().rating().expired());
        return why;
    }

    /** Encerra o pedido sem pagamento (cancelado ou vencido): nota na avaliação, sequência zerada. */
    private void close(UserAccount u, ActiveDelivery a, double stars) {
        DeliveryCareer c = careerOf(u);
        c.setCancels(c.getCancels() + 1);
        c.setStreak(0);
        c.setRating(rules.rate(c.getRating(), stars));
        c.remember(a.getOrder().id());
        u.setDeliveryActive(null);
    }

    /** Uma operação na conta do jogador. O que ela mudou é gravado mesmo se ela for recusada: um pedido vencido fica vencido. */
    private <T> T saving(String userId, Function<UserAccount, T> action) {
        return Retry.onConflict(() -> {
            UserAccount u = user(userId);
            ActiveDelivery before = u.getDeliveryActive();
            try {
                T result = action.apply(u);
                users.save(u);   // @Version: a mesma entrega não paga duas vezes
                return result;
            } catch (ApiException e) {
                if (u.getDeliveryActive() != before) users.save(u);
                throw e;
            }
        });
    }

    public State state(String userId) {
        return Retry.onConflict(() -> {
            UserAccount u = user(userId);
            String expired = expireIfStale(u, clock.instant());
            if (expired != null) users.save(u);
            return state(u, expired);
        });
    }

    /** Carreira e pedido em andamento de uma conta já carregada. */
    public State state(UserAccount u, String expired) {
        return new State(view(careerOf(u)), view(u.getDeliveryActive()), u.getCoins(), expired);
    }

    public State accept(String userId, DeliveryRules.Order order) {
        return saving(userId, u -> accept(u, order, clock.instant(), clock.instant().toEpochMilli()));
    }

    public State pickup(String userId, String orderId) {
        return saving(userId, u -> pickup(u, orderId, clock.instant()));
    }

    public Delivered deliver(String userId, String orderId, int impacts) {
        return saving(userId, u -> deliver(u, orderId, impacts, clock.instant()));
    }

    public State cancel(String userId, String orderId) {
        return saving(userId, u -> cancel(u, orderId));
    }

    // as mesmas operações numa conta já carregada, na hora `now`, sem gravar (também refazem o que foi jogado sem internet)
    /** listedAt: hora (ms) em que o pedido tem de estar na lista do restaurante. */
    public State accept(UserAccount u, DeliveryRules.Order order, Instant now, long listedAt) {
        String expired = expireIfStale(u, now);
        if (u.getDeliveryActive() != null) throw ApiException.conflict("delivery_active", "Termine ou cancele o pedido atual.");
        DeliveryCareer c = careerOf(u);
        String bad = rules.validate(order, c.getLevel(), c.getRating(), listedAt);
        if (bad != null) throw ApiException.badRequest("delivery_invalid", bad);
        if (c.getRecent().contains(order.id())) throw ApiException.conflict("delivery_done", "Este pedido já foi encerrado.");
        int meters = rules.meters(order.restaurant(), order.spot());
        u.setDeliveryActive(new ActiveDelivery(order, meters, rules.prepOf(order), now));
        return state(u, expired);
    }

    public State pickup(UserAccount u, String orderId, Instant now) {
        String expired = expireIfStale(u, now);
        if (expired != null) throw ApiException.conflict("delivery_expired", expired);
        ActiveDelivery a = active(u, orderId);
        if (a.getPickedAt() != null) return state(u, null);   // já retirado
        long ready = a.getAcceptedAt().toEpochMilli() + Math.round(a.getPrep() * 800.0);   // 20% de folga no relógio
        if (now.toEpochMilli() < ready) throw ApiException.conflict("delivery_preparing", "A comida ainda está sendo preparada.");
        a.pickedUp(now);
        return state(u, null);
    }

    public Delivered deliver(UserAccount u, String orderId, int impacts, Instant now) {
        ActiveDelivery a = active(u, orderId);
        if (a.getPickedAt() == null) throw ApiException.conflict("delivery_not_picked", "Retire a comida no restaurante primeiro.");
        double elapsed = Duration.between(a.getPickedAt(), now).toMillis() / 1000.0;
        DeliveryRules.Time t = rules.table().time();
        // a distância é a rota do GPS: só barra o impossível (metade dela na velocidade máxima do jogo)
        if (elapsed < a.getMeters() * 0.5 / t.maxSpeed())
            throw ApiException.badRequest("delivery_too_fast", "Entrega rápida demais para a distância.");
        DeliveryCareer c = careerOf(u);
        long deadline = rules.deadlineOf(a.getOrder().special(), a.getMeters());
        if (elapsed > deadline * t.expireFactor()) {
            close(u, a, rules.table().rating().expired());
            return new Delivered("expired", null, Math.round(elapsed), false, view(c), u.getCoins());
        }
        DeliveryRules.Settlement s = rules.settle(a.getOrder(), a.getMeters(), c.getLevel(), c.getRating(), c.getStreak(), elapsed, impacts);
        int before = c.getLevel();
        u.setCoins(u.getCoins() + s.pay());
        c.setDeliveries(c.getDeliveries() + 1);
        c.setCoins(c.getCoins() + s.pay());
        c.setMeters(c.getMeters() + a.getMeters());
        c.setXp(c.getXp() + s.xp());
        if (s.onTime()) {
            c.setOnTime(c.getOnTime() + 1);
            c.setStreak(c.getStreak() + 1);
        } else c.setStreak(0);
        c.setBestStreak(Math.max(c.getBestStreak(), c.getStreak()));
        c.setRating(rules.rate(c.getRating(), s.stars()));
        c.setLevel(rules.levelFor(c.getXp(), c.getRating(), c.getLevel()));
        c.remember(a.getOrder().id());
        u.setDeliveryActive(null);
        return new Delivered("done", s, Math.round(elapsed), c.getLevel() > before, view(c), u.getCoins());
    }

    public State cancel(UserAccount u, String orderId) {
        ActiveDelivery a = active(u, orderId);
        close(u, a, a.getPickedAt() == null ? rules.table().rating().cancelBefore() : rules.table().rating().cancelAfter());
        return state(u, null);
    }

    private static ActiveDelivery active(UserAccount u, String orderId) {
        ActiveDelivery a = u.getDeliveryActive();
        if (a == null || orderId == null || !a.getOrder().id().equals(orderId))
            throw ApiException.notFound("delivery_none", "Nenhum pedido em andamento com esse número.");
        return a;
    }
}
