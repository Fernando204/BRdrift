package br.com.cargame.taxi;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.config.GameProperties;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/taxi")
public class TaxiController {
    private final TaxiService taxis;
    private final GameProperties.Taxi config;

    public TaxiController(TaxiService taxis, GameProperties props) {
        this.taxis = taxis;
        this.config = props.taxi();
    }

    /** Tabela da carreira (níveis, tarifas e regras de XP): o jogo mostra as estimativas com as mesmas fórmulas. */
    @GetMapping("/rates")
    public GameProperties.Taxi rates() {
        return config;
    }

    /** Carreira do jogador logado (a corrida em si é medida e paga pelo servidor, pela sala). */
    @GetMapping("/career")
    public TaxiService.Career career(@CurrentUser String userId) {
        return taxis.career(userId);
    }
}
