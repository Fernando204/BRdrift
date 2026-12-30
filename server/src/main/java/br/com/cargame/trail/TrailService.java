package br.com.cargame.trail;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.garage.OwnedCar;
import br.com.cargame.garage.ProfileService;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Trilha de desafios do Guru do Drift. O jogo mede o drift; o servidor confere se o nível está liberado, se o resultado cumpre
 * todas as exigências e se ele cabe no tempo que passou desde a largada. Cada nível paga uma vez (a primeira conclusão); os
 * marcos entregam a skin exclusiva, que só existe por aqui.
 */
@Service
public class TrailService {
    /** Teto de pontos por segundo do jogo (DRIFT_RULES.maxRate) e folga de rede no relógio. */
    private static final double MAX_RATE = 1400, SLACK_SECONDS = 1.5;
    /** Depois do tempo, o último drift ainda pode terminar (src/drift/Challenge.js: OVERTIME). */
    private static final double OVERTIME = 5;
    private static final Duration RUN_EXPIRES = Duration.ofHours(2);

    private final UserAccountRepository users;
    private final ProfileService profiles;
    private final TrailCatalog trail;

    public TrailService(UserAccountRepository users, ProfileService profiles, TrailCatalog trail) {
        this.users = users;
        this.profiles = profiles;
        this.trail = trail;
    }

    /** points: soma dos drifts; drifts: quantos valeram o mínimo do nível; angleSecs e speedSecs: segundos dentro da exigência. */
    public record Report(String run, long points, long single, double combo, int drifts, double hold, double angleSecs, double speedSecs, int crashes) {}

    /** first: primeira conclusão (pagou coins); skin: id da skin liberada agora ou null; best: melhor pontuação neste nível. */
    public record Outcome(boolean first, long coins, String skin, long best, boolean record) {}

    public TrailRun start(String userId, int level) {
        return Retry.onConflict(() -> {
            UserAccount user = profiles.account(userId);
            TrailRun run = start(user, level, Instant.now());
            users.save(user);
            return run;
        });
    }

    /** Larga o nível na conta user, na hora `now`, sem gravar. */
    public TrailRun start(UserAccount user, int level, Instant now) {
        trail.level(level).orElseThrow(() -> ApiException.notFound("unknown_level", "Esse nível ainda não existe."));
        if (user.car(user.getSelectedCar()).filter(OwnedCar::isMotorcycle).isPresent())
            throw ApiException.badRequest("car_only", "A trilha do Guru é só de carro.");
        if (level > user.getTrailLevel() + 1) throw ApiException.badRequest("level_locked", "Conclua o nível anterior primeiro.");
        TrailRun run = new TrailRun(UUID.randomUUID().toString(), level, now);
        user.setTrailRun(run);
        return run;
    }

    public Outcome finish(String userId, Report r) {
        return Retry.onConflict(() -> {
            UserAccount user = profiles.account(userId);
            Outcome outcome = finish(user, r, Instant.now());
            users.save(user);
            return outcome;
        });
    }

    /** Confere e paga o desafio terminado em `now`, sem gravar. */
    public Outcome finish(UserAccount user, Report r, Instant now) {
        TrailRun run = user.getTrailRun();
        if (run == null || r.run() == null || !run.id().equals(r.run())) throw ApiException.conflict("no_run", "Esse desafio já foi encerrado.");
        TrailCatalog.Level level = trail.level(run.level()).orElseThrow(() -> ApiException.notFound("unknown_level", "Esse nível ainda não existe."));
        Duration elapsed = Duration.between(run.startedAt(), now);
        if (elapsed.compareTo(RUN_EXPIRES) > 0) throw ApiException.badRequest("run_expired", "Esse desafio expirou.");
        double seconds = Math.min(elapsed.toMillis() / 1000.0 + SLACK_SECONDS, level.time() + OVERTIME);
        if (!plausible(r, seconds)) throw ApiException.badRequest("invalid_run", "Resultado inválido.");
        if (!met(level.goals(), r)) throw ApiException.badRequest("goals_not_met", "O desafio não foi cumprido.");

        user.setTrailRun(null);
        boolean first = level.n() == user.getTrailLevel() + 1;
        long coins = first ? level.reward() : 0;
        String skin = null;
        if (first) {
            user.setTrailLevel(level.n());
            user.setCoins(user.getCoins() + coins);
            skin = trail.skinAt(level.n()).map(TrailCatalog.Skin::id).filter(id -> !user.getSkins().contains(id)).orElse(null);
            if (skin != null) user.getSkins().add(skin);
        }
        long before = user.trailBest(level.n());
        boolean record = r.points() > before;
        if (record) user.setTrailBest(level.n(), r.points());
        return new Outcome(first, coins, skin, Math.max(before, r.points()), record);
    }

    private static boolean plausible(Report r, double seconds) {
        for (double v : new double[] {r.combo(), r.hold(), r.angleSecs(), r.speedSecs()}) if (!Double.isFinite(v) || v < 0) return false;
        return r.points() >= 0 && r.points() <= seconds * MAX_RATE && r.single() >= 0 && r.single() <= r.points() && r.combo() <= 4
                && r.hold() <= seconds && r.angleSecs() <= seconds && r.speedSecs() <= seconds && r.drifts() >= 0 && r.crashes() >= 0;
    }

    private static boolean met(TrailCatalog.Goals g, Report r) {
        return r.points() >= g.points()
                && (g.single() == null || r.single() >= g.single())
                && (g.combo() == null || r.combo() >= g.combo())
                && (g.drifts() == null || (r.drifts() >= g.drifts().n() && r.points() >= (long) g.drifts().n() * g.drifts().min()))
                && (g.hold() == null || r.hold() >= g.hold())
                && (g.angle() == null || r.angleSecs() >= g.angle().secs())
                && (g.speed() == null || r.speedSecs() >= g.speed().secs())
                && (!Boolean.TRUE.equals(g.clean()) || r.crashes() == 0);
    }

    /** Aplica uma skin do inventário num carro (de graça, quantas vezes quiser); skin null volta para a pintura do carro. */
    public void applySkin(String userId, String carKey, String skin) {
        Retry.onConflict(() -> {
            UserAccount user = profiles.account(userId);
            applySkin(user, carKey, skin);
            return users.save(user);
        });
    }

    public void applySkin(UserAccount user, String carKey, String skin) {
        if (skin != null && !user.getSkins().contains(skin)) throw ApiException.badRequest("skin_not_owned", "Essa skin só sai na trilha do Guru do Drift.");
        OwnedCar car = user.car(carKey).orElseThrow(() -> ApiException.badRequest("not_owned", "Você não tem esse carro."));
        if (skin != null && "actros".equals(car.getCarId())) throw ApiException.badRequest("skin_incompatible", "As skins não servem no caminhão.");
        if (car.isMotorcycle()) throw ApiException.badRequest("skin_incompatible", "As skins são só para carros.");
        car.setSkin(skin);
    }
}
