package br.com.cargame.fish;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.config.GameProperties;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.stereotype.Service;

/**
 * Pesca (no barco da Enseada do Sol e nas margens de lagos e mares). Para o jogo não escolher o peixe nem pescar rápido demais,
 * quem sorteia é o servidor, em três passos:
 *   cast: lança a linha; o servidor sorteia o peixe e quando ele morde (3 a 12 s) e devolve só a espera;
 *   hook: o jogador fisgou na hora da mordida; aí o jogo fica sabendo qual é o peixe (para a briga);
 *   land: puxou até o barco (pelo menos 1,5 s depois de fisgar) e o peixe vai para a caixa térmica.
 * A caixa tem limite (game.fishing.box-size); os peixes são vendidos na peixaria ou soltos.
 */
@Service
public class FishService {
    private static final Duration MIN_CAST_INTERVAL = Duration.ofMillis(1500);
    private static final long MIN_WAIT_MS = 3000, MAX_WAIT_MS = 12000;
    private static final Duration HOOK_EARLY = Duration.ofMillis(500);      // folga de rede antes da mordida
    private static final Duration HOOK_WINDOW = Duration.ofSeconds(10);     // depois da mordida, ainda dá para fisgar
    private static final Duration MIN_FIGHT = Duration.ofMillis(1500);
    private static final Duration MAX_FIGHT = Duration.ofMinutes(3);
    private static final double MAX_DISTANCE = 2000;

    private final UserAccountRepository users;
    private final FishCatalog catalog;
    private final int boxSize;

    public FishService(UserAccountRepository users, FishCatalog catalog, GameProperties props) {
        this.users = users;
        this.catalog = catalog;
        this.boxSize = props.fishing().boxSize();
    }

    public int boxSize() { return boxSize; }

    /** @param distance metros de água entre a margem e a boia (ou o barco) · @param fresh lago: peixes de água doce */
    public long cast(String userId, double distance, boolean fresh) {
        if (!Double.isFinite(distance)) throw ApiException.badRequest("invalid_distance", "Distância inválida.");
        double d = Math.max(0, Math.min(MAX_DISTANCE, distance));
        return Retry.onConflict(() -> {
            UserAccount user = user(userId);
            Instant now = Instant.now();
            if (user.getLastCastAt() != null && Duration.between(user.getLastCastAt(), now).compareTo(MIN_CAST_INTERVAL) < 0)
                throw ApiException.badRequest("too_fast", "Calma: espere um pouco para lançar de novo.");
            if (user.getFishBox().size() >= boxSize)
                throw ApiException.badRequest("box_full", "A caixa térmica está cheia: venda na peixaria ou solte algum peixe.");
            FishCatalog.Roll roll = catalog.roll(d, fresh, ThreadLocalRandom.current());
            long wait = ThreadLocalRandom.current().nextLong(MIN_WAIT_MS, MAX_WAIT_MS + 1);
            user.setFishBite(new FishBite(roll.species().id(), roll.weightKg(), now.plusMillis(wait), null));
            user.setLastCastAt(now);
            users.save(user);
            return wait;
        });
    }

    /** Fisgou: devolve o peixe (espécie e peso) para a briga. */
    public FishBite hook(String userId) {
        return Retry.onConflict(() -> {
            UserAccount user = user(userId);
            FishBite bite = user.getFishBite();
            Instant now = Instant.now();
            if (bite == null || bite.hookedAt() != null) throw ApiException.badRequest("no_bite", "Nenhum peixe mordeu a isca.");
            if (now.isBefore(bite.biteAt().minus(HOOK_EARLY))) throw ApiException.badRequest("too_early", "O peixe ainda não mordeu.");
            if (now.isAfter(bite.biteAt().plus(HOOK_WINDOW))) {
                user.setFishBite(null);
                users.save(user);
                throw ApiException.badRequest("too_late", "O peixe comeu a isca e fugiu.");
            }
            FishBite hooked = new FishBite(bite.species(), bite.weightKg(), bite.biteAt(), now);
            user.setFishBite(hooked);
            users.save(user);
            return hooked;
        });
    }

    /** Peixe puxado até o barco: vai para a caixa térmica. */
    public CaughtFish land(String userId) {
        return Retry.onConflict(() -> {
            UserAccount user = user(userId);
            FishBite bite = user.getFishBite();
            Instant now = Instant.now();
            if (bite == null || bite.hookedAt() == null) throw ApiException.badRequest("no_fish", "Nenhum peixe fisgado.");
            if (now.isBefore(bite.hookedAt().plus(MIN_FIGHT))) throw ApiException.badRequest("too_early", "O peixe ainda está brigando.");
            user.setFishBite(null);
            if (now.isAfter(bite.hookedAt().plus(MAX_FIGHT))) {
                users.save(user);
                throw ApiException.badRequest("too_late", "O peixe escapou.");
            }
            if (user.getFishBox().size() >= boxSize) {
                users.save(user);
                throw ApiException.badRequest("box_full", "A caixa térmica está cheia: o peixe foi solto.");
            }
            CaughtFish fish = new CaughtFish(UUID.randomUUID().toString(), bite.species(), bite.weightKg(), now);
            user.getFishBox().add(fish);
            users.save(user);
            return fish;
        });
    }

    /** Solta peixes da caixa (para abrir espaço). */
    public void release(String userId, List<String> ids) {
        Set<String> wanted = ids(ids);
        Retry.onConflict(() -> {
            UserAccount user = user(userId);
            user.getFishBox().removeIf(f -> wanted.contains(f.id()));
            users.save(user);
            return null;
        });
    }

    /** Vende na peixaria: peso × preço do kg de cada espécie. Devolve as moedas recebidas. */
    public long sell(String userId, List<String> ids) {
        Set<String> wanted = ids(ids);
        return Retry.onConflict(() -> {
            UserAccount user = user(userId);
            List<CaughtFish> sold = new ArrayList<>();
            for (CaughtFish f : user.getFishBox()) if (wanted.contains(f.id())) sold.add(f);
            if (sold.size() != wanted.size()) throw ApiException.badRequest("fish_not_found", "Esse peixe não está na sua caixa.");
            long coins = 0;
            for (CaughtFish f : sold) coins += catalog.get(f.species()).map(s -> s.price(f.weightKg())).orElse(0L);
            user.getFishBox().removeAll(sold);
            user.setCoins(user.getCoins() + coins);
            users.save(user);
            return coins;
        });
    }

    private static Set<String> ids(List<String> ids) {
        if (ids == null || ids.isEmpty() || ids.size() > 100) throw ApiException.badRequest("invalid_fish", "Escolha os peixes.");
        return new HashSet<>(ids);
    }

    private UserAccount user(String userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }
}
