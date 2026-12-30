package br.com.cargame.gym;

import br.com.cargame.auth.CurrentUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Consultas das academias (as séries e disputas são gravadas pelo GymHub, nunca por pedido do navegador). */
@RestController
@RequestMapping("/api/gym")
public class GymController {
    private final GymService gym;
    private final GymCatalog catalog;

    public GymController(GymService gym, GymCatalog catalog) {
        this.gym = gym;
        this.catalog = catalog;
    }

    @GetMapping("/ranking")
    public GymService.Ranking ranking(@CurrentUser String userId, @RequestParam(required = false) String city) {
        return gym.ranking(city != null && catalog.city(city) ? city : null, userId);
    }

    @GetMapping("/me")
    public GymService.Me me(@CurrentUser String userId) {
        return gym.me(userId);
    }
}
