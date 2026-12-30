package br.com.cargame.position;

import br.com.cargame.auth.SavedPosition;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import java.time.Instant;
import java.util.Set;
import org.springframework.stereotype.Service;

/** Última posição do jogador no modo online (o jogo grava ao sair e de tempos em tempos). */
@Service
public class PositionService {
    private static final Set<String> MAPS = Set.of("circuito", "salto", "praia", "rodovia", "jua", "tupi", "maraca", "pitanga", "aurora", "itavera",
            "inferno", "orbita", "neon", "show", "sakura");
    /** A Rodovia do Mar vai de z = -12,5 km a +12,6 km (as cidades cabem em ±3,7 km). */
    private static final double MAX_COORD = 15000;

    private final UserAccountRepository users;

    public PositionService(UserAccountRepository users) {
        this.users = users;
    }

    public SavedPosition save(String userId, String map, double carX, double carZ, double carH, boolean onFoot, double x, double z, double h) {
        SavedPosition pos = check(map, carX, carZ, carH, onFoot, x, z, h, Instant.now());
        return Retry.onConflict(() -> {
            UserAccount user = users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
            user.setLastPosition(pos);
            users.save(user);
            return pos;
        });
    }

    /** Posição conferida, como ela é gravada. */
    public SavedPosition check(String map, double carX, double carZ, double carH, boolean onFoot, double x, double z, double h, Instant at) {
        if (map == null || !MAPS.contains(map)) throw ApiException.badRequest("invalid_map", "Mapa desconhecido.");
        for (double v : new double[] {carX, carZ, carH, x, z, h})
            if (!Double.isFinite(v) || Math.abs(v) > MAX_COORD) throw ApiException.badRequest("invalid_position", "Posição inválida.");
        return new SavedPosition(map, round(carX), round(carZ), round(carH), onFoot, round(x), round(z), round(h), at);
    }

    private static double round(double v) {
        return Math.round(v * 100) / 100.0;
    }
}
