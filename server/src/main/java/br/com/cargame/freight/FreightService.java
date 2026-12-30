package br.com.cargame.freight;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.stereotype.Service;

/**
 * Contratos de frete: aceitar (um por vez), entregar cada parada (paga na hora, uma vez só: a parada é a que o servidor espera
 * e o documento tem bloqueio otimista), abandonar (multa) e retomar o que ficou em andamento. O servidor refaz a recompensa pelas
 * regras (FreightRules) e recusa entrega mais rápida do que o caminhão consegue andar (limits.maxSpeedMs).
 */
@Service
public class FreightService {
    private final UserAccountRepository users;
    private final FreightRules rules;
    private Clock clock = Clock.systemUTC();

    public FreightService(UserAccountRepository users, FreightRules rules) {
        this.users = users;
        this.rules = rules;
    }

    public record Active(FreightRules.Contract contract, int stop, long earned, long startedAt, long legAt, long reward) {}
    public record Accepted(Active active, long coins) {}
    public record Delivered(long paid, boolean late, long coins, boolean done, long earned, Active active) {}
    public record Abandoned(long penalty, long coins) {}

    public FreightRules rules() { return rules; }

    /** Relógio do serviço (os testes avançam o tempo para a entrega não parecer rápida demais). */
    public void setClock(Clock clock) { this.clock = clock; }

    private Active view(ActiveFreight a) {
        return a == null ? null : new Active(a.getContract(), a.getStop(), a.getEarned(), a.getStartedAt().toEpochMilli(), a.getLegAt().toEpochMilli(), rules.reward(a.getContract()));
    }

    private UserAccount user(String id) {
        return users.findById(id).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }

    public Active active(String userId) {
        return active(user(userId));
    }

    public Active active(UserAccount u) { return view(u.getFreightActive()); }

    public Accepted accept(String userId, FreightRules.Contract c) {
        return Retry.onConflict(() -> {
            UserAccount u = user(userId);
            Accepted result = accept(u, c, clock.instant());
            users.save(u);
            return result;
        });
    }

    // as mesmas operações numa conta já carregada, na hora `now`, sem gravar (também refazem o que foi jogado sem internet)
    public Accepted accept(UserAccount u, FreightRules.Contract c, Instant now) {
        String bad = rules.validate(c);
        if (bad != null) throw ApiException.badRequest("freight_invalid", bad);
        if (u.getFreightActive() != null) throw ApiException.conflict("freight_active", "Termine ou abandone o contrato atual.");
        u.setFreightActive(new ActiveFreight(c, now));
        return new Accepted(view(u.getFreightActive()), u.getCoins());
    }

    public Delivered deliver(String userId, String contractId, int stop) {
        return Retry.onConflict(() -> {
            UserAccount u = user(userId);
            Delivered result = deliver(u, contractId, stop, clock.instant());
            users.save(u);   // @Version: a mesma entrega não paga duas vezes
            return result;
        });
    }

    public Delivered deliver(UserAccount u, String contractId, int stop, Instant now) {
        ActiveFreight a = u.getFreightActive();
        if (a == null || !a.getContract().id().equals(contractId)) throw ApiException.notFound("freight_none", "Nenhum contrato em andamento com esse número.");
        if (stop != a.getStop()) throw ApiException.conflict("freight_stop", "Essa parada já foi entregue ou ainda não é a vez dela.");
        FreightRules.Contract c = a.getContract();
        double km = rules.legsKm(c)[stop];
        // a tabela de km é uma estimativa (rota com 25% de folga): só barra o que é impossível, nunca quem anda rápido
        long minSeconds = (long) Math.floor(km * 1000 * 0.5 / rules.table().limits().maxSpeedMs());
        if (Duration.between(a.getLegAt(), now).getSeconds() < minSeconds) {
            throw ApiException.badRequest("freight_too_fast", "Entrega rápida demais para a distância: o caminhão ainda não chegou.");
        }
        long dl = rules.stopDeadlineMin(c, stop);
        boolean late = dl >= 0 && Duration.between(a.getStartedAt(), now).toMillis() > dl * 60000;
        long paid = rules.stopPay(c, stop, late);
        u.setCoins(u.getCoins() + paid);
        u.addFreightDelivery(c.stops().get(stop).tons(), paid);
        a.delivered(paid, now);
        boolean done = a.getStop() >= c.stops().size();
        long earned = a.getEarned();
        if (done) u.setFreightActive(null);
        return new Delivered(paid, late, u.getCoins(), done, earned, done ? null : view(a));
    }

    public Abandoned abandon(String userId, String contractId) {
        return Retry.onConflict(() -> {
            UserAccount u = user(userId);
            Abandoned result = abandon(u, contractId);
            users.save(u);
            return result;
        });
    }

    public Abandoned abandon(UserAccount u, String contractId) {
        ActiveFreight a = u.getFreightActive();
        if (a == null || !a.getContract().id().equals(contractId)) throw ApiException.notFound("freight_none", "Nenhum contrato em andamento com esse número.");
        long penalty = Math.min(u.getCoins(), rules.abandonPenalty(a.getContract()));
        u.setCoins(u.getCoins() - penalty);
        u.setFreightActive(null);
        return new Abandoned(penalty, u.getCoins());
    }
}
