package br.com.cargame.race;

import br.com.cargame.auth.CurrentUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/races")
public class RaceController {
    private final RaceService races;

    public RaceController(RaceService races) {
        this.races = races;
    }

    /** Recordes de cada percurso, os tempos do jogador e as estatísticas dele (a corrida é medida e paga pela sala). */
    @GetMapping("/records")
    public RaceService.Records records(@CurrentUser String userId) {
        return races.records(userId);
    }
}
