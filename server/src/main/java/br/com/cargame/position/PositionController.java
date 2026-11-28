package br.com.cargame.position;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.auth.SavedPosition;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PositionController {
    private final PositionService positions;

    public PositionController(PositionService positions) {
        this.positions = positions;
    }

    public record PositionRequest(String map, double carX, double carZ, double carH, boolean onFoot, double x, double z, double h) {}

    /** Grava onde o jogador está no modo online (ao sair de uma sala, ao fechar a aba e a cada ~15 s). */
    @PostMapping("/api/position")
    public SavedPosition save(@CurrentUser String userId, @RequestBody PositionRequest b) {
        return positions.save(userId, b.map(), b.carX(), b.carZ(), b.carH(), b.onFoot(), b.x(), b.z(), b.h());
    }
}
