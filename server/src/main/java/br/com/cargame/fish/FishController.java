package br.com.cargame.fish;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.garage.ProfileService;
import br.com.cargame.garage.ProfileService.Profile;
import java.util.List;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Pesca, caixa térmica e venda na peixaria (ver FishService). */
@RestController
@RequestMapping("/api/fish")
public class FishController {
    private final FishService fishing;
    private final ProfileService profiles;

    public FishController(FishService fishing, ProfileService profiles) {
        this.fishing = fishing;
        this.profiles = profiles;
    }

    public record CastRequest(double distance, boolean fresh) {}
    public record CastResult(long waitMs) {}
    public record Hooked(String species, double weightKg) {}
    public record Landed(Profile profile, CaughtFish fish) {}
    public record FishIds(List<String> ids) {}
    public record Sold(Profile profile, long coins) {}

    /** Lança a linha (distance: metros de água desde a margem; fresh: num lago); devolve em quanto tempo o peixe morde. */
    @PostMapping("/cast")
    public CastResult cast(@CurrentUser String userId, @RequestBody CastRequest body) {
        return new CastResult(fishing.cast(userId, body.distance(), body.fresh()));
    }

    @PostMapping("/hook")
    public Hooked hook(@CurrentUser String userId) {
        FishBite bite = fishing.hook(userId);
        return new Hooked(bite.species(), bite.weightKg());
    }

    @PostMapping("/land")
    public Landed land(@CurrentUser String userId) {
        CaughtFish fish = fishing.land(userId);
        return new Landed(profiles.profile(userId), fish);
    }

    @PostMapping("/release")
    public Profile release(@CurrentUser String userId, @RequestBody FishIds body) {
        fishing.release(userId, body.ids());
        return profiles.profile(userId);
    }

    @PostMapping("/sell")
    public Sold sell(@CurrentUser String userId, @RequestBody FishIds body) {
        long coins = fishing.sell(userId, body.ids());
        return new Sold(profiles.profile(userId), coins);
    }
}
