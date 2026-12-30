package br.com.cargame.taxi;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.config.GameProperties;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * Carreira de taxista: XP, nível, pagamento e histórico. O servidor é a autoridade: quem calcula a
 * distância, o tempo, o XP e o valor é ele (a sala de táxi mede a corrida pelos estados que recebe do carro);
 * o pagamento e o XP são gravados uma única vez por corrida (id da corrida + bloqueio otimista do documento).
 */
@Service
public class TaxiService {
    private static final int HISTORY_SIZE = 20;

    private final UserAccountRepository users;
    private final TaxiRules rules;

    public TaxiService(UserAccountRepository users, GameProperties props) {
        this.users = users;
        this.rules = new TaxiRules(props.taxi());
    }

    public TaxiRules rules() { return rules; }

    /** Carreira do jogador (também enviada ao jogo no perfil). */
    public record Career(long xp, int level, String levelName, long levelMinXp, long nextLevelXp, double reaisPerKm, double coinsPerKm,
                         long rides, long meters, long seconds, long coins, long bestRideXp, List<RideSummary> history) {}

    public record RideSummary(long at, String kind, long meters, long seconds, long coins, long xp, int level) {}

    /** O que o servidor mediu de uma corrida concluída. */
    public record Settlement(String rideId, String driverId, String passengerId, String kind, double billableMeters,
                             double plannedMeters, long seconds, int level) {}

    public record Result(long coins, long xp, long meters, long seconds, int levelBefore, int levelAfter, boolean levelUp,
                         long charged, Career career) {}

    public Career career(String userId) {
        return career(users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida.")));
    }

    public Career career(UserAccount u) {
        int level = rules.levelFor(u.getTaxiXp());
        GameProperties.Taxi.Level info = rules.level(level);
        List<RideSummary> history = new ArrayList<>();
        List<TaxiRideRecord> all = u.getTaxiHistory();
        for (int i = all.size() - 1; i >= 0; i--) {
            TaxiRideRecord r = all.get(i);
            history.add(new RideSummary(r.getAt().toEpochMilli(), r.getKind(), r.getMeters(), r.getSeconds(), r.getCoins(), r.getXp(), r.getLevel()));
        }
        return new Career(u.getTaxiXp(), level, info.name(), info.minXp(), rules.nextLevelXp(level), info.reaisPerKm(), rules.coinsPerKm(level),
                u.getTaxiRides(), u.getTaxiMeters(), u.getTaxiSeconds(), u.getTaxiCoins(), u.getTaxiBestRideXp(), history);
    }

    public long coins(String userId) {
        return users.findById(userId).map(UserAccount::getCoins).orElse(0L);
    }

    /**
     * Confere a corrida medida pelo servidor, cobra o passageiro (se for jogador) e paga o taxista.
     * Lança ApiException se a corrida não é plausível ou já foi paga.
     */
    public Result settle(Settlement s) {
        check(s);
        UserAccount before = users.findById(s.driverId()).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
        if (s.rideId().equals(before.getLastTaxiRideId()))
            throw ApiException.conflict("ride_paid", "Corrida já paga.");
        long fare = rules.fare(s.level(), s.billableMeters());
        long charged = fare;
        if (s.passengerId() != null) charged = Retry.onConflict(() -> debit(s.passengerId(), fare));
        long coins = charged;
        return Retry.onConflict(() -> {
            UserAccount u = users.findById(s.driverId()).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
            Result result = pay(u, s, coins, Instant.now());
            users.save(u);   // @Version: dois pagamentos simultâneos não se sobrescrevem
            return result;
        });
    }

    /** Corrida com passageiro NPC feita sem internet: confere e paga na conta u, sem gravar. */
    public Result settle(UserAccount u, Settlement s, Instant at) {
        check(s);
        return pay(u, s, rules.fare(s.level(), s.billableMeters()), at);
    }

    private void check(Settlement s) {
        GameProperties.Taxi cfg = rules.config();
        if (Double.isNaN(s.billableMeters()) || s.billableMeters() < cfg.minRideMeters() || s.billableMeters() > cfg.maxRideMeters() * 1.6)
            throw ApiException.badRequest("invalid_ride", "Distância da corrida inválida.");
        if (s.seconds() < s.billableMeters() / cfg.maxAverageSpeed() || s.seconds() > cfg.maxMinutes() * 60L)
            throw ApiException.badRequest("invalid_ride", "Tempo de corrida inválido.");
    }

    /** Passageiro jogador paga a tarifa (no máximo o que tem na conta). */
    private long debit(String userId, long wanted) {
        UserAccount u = users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
        long paid = Math.max(0, Math.min(wanted, u.getCoins()));
        u.setCoins(u.getCoins() - paid);
        users.save(u);
        return paid;
    }

    private Result pay(UserAccount u, Settlement s, long coins, Instant at) {
        if (s.rideId().equals(u.getLastTaxiRideId())) throw ApiException.conflict("ride_paid", "Corrida já paga.");
        long xp = rules.xp(s.billableMeters(), s.plannedMeters(), s.seconds());
        int levelBefore = rules.levelFor(u.getTaxiXp());
        u.setCoins(u.getCoins() + coins);
        u.setTaxiCoins(u.getTaxiCoins() + coins);
        u.setTaxiRides(u.getTaxiRides() + 1);
        u.setTaxiXp(u.getTaxiXp() + xp);
        u.setTaxiMeters(u.getTaxiMeters() + Math.round(s.billableMeters()));
        u.setTaxiSeconds(u.getTaxiSeconds() + s.seconds());
        u.setTaxiBestRideXp(Math.max(u.getTaxiBestRideXp(), xp));
        u.setLastTaxiAt(at);
        u.setLastTaxiRideId(s.rideId());
        List<TaxiRideRecord> history = u.getTaxiHistory();
        history.add(new TaxiRideRecord(at, s.kind(), Math.round(s.billableMeters()), s.seconds(), coins, xp, s.level()));
        while (history.size() > HISTORY_SIZE) history.remove(0);
        int levelAfter = rules.levelFor(u.getTaxiXp());
        return new Result(coins, xp, Math.round(s.billableMeters()), s.seconds(), levelBefore, levelAfter, levelAfter > levelBefore,
                s.passengerId() != null ? coins : 0, career(u));
    }
}
