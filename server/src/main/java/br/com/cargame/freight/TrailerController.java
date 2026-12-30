package br.com.cargame.freight;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import java.time.Instant;
import java.util.Set;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Guarda onde a carreta do caminhão ficou (engatada ou parada), para ela voltar ao mesmo lugar quando o jogador entra de novo. */
@RestController
@RequestMapping("/api/trailer")
public class TrailerController {
    private static final Set<String> MAPS = Set.of("salto", "praia", "rodovia", "jua", "tupi", "maraca", "pitanga", "aurora", "itavera",
            "inferno", "orbita", "neon", "show", "sakura");
    private static final double MAX_COORD = 15000;

    private final UserAccountRepository users;

    public TrailerController(UserAccountRepository users) {
        this.users = users;
    }

    public record TrailerRequest(String map, double x, double z, double h, boolean coupled) {}

    @PostMapping
    public SavedTrailer save(@CurrentUser String userId, @RequestBody TrailerRequest b) {
        SavedTrailer saved = check(b, Instant.now());
        return Retry.onConflict(() -> {
            UserAccount u = users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
            u.setSavedTrailer(saved);
            users.save(u);
            return saved;
        });
    }

    /** Posição conferida da carreta, como ela é gravada. */
    public static SavedTrailer check(TrailerRequest b, Instant at) {
        if (b.map() == null || !MAPS.contains(b.map())) throw ApiException.badRequest("invalid_map", "Mapa desconhecido.");
        for (double v : new double[] {b.x(), b.z(), b.h()})
            if (!Double.isFinite(v) || Math.abs(v) > MAX_COORD) throw ApiException.badRequest("invalid_position", "Posição inválida.");
        return new SavedTrailer(b.map(), round(b.x()), round(b.z()), round(b.h()), b.coupled(), at);
    }

    private static double round(double v) {
        return Math.round(v * 100) / 100.0;
    }
}
