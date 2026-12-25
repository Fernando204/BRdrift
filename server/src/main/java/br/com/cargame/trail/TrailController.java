package br.com.cargame.trail;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.garage.ProfileService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Trilha do Guru do Drift: largar, concluir e usar as skins ganhas. */
@RestController
@RequestMapping("/api")
public class TrailController {
    private final TrailService trail;
    private final ProfileService profiles;

    public TrailController(TrailService trail, ProfileService profiles) {
        this.trail = trail;
        this.profiles = profiles;
    }

    public record StartRequest(int level) {}
    public record Started(String run) {}
    public record Finished(TrailService.Outcome outcome, ProfileService.Profile profile) {}
    public record SkinRequest(String carId, String skin) {}

    @PostMapping("/trail/start")
    public Started start(@CurrentUser String userId, @RequestBody StartRequest body) {
        return new Started(trail.start(userId, body.level()).id());
    }

    @PostMapping("/trail/finish")
    public Finished finish(@CurrentUser String userId, @RequestBody TrailService.Report body) {
        TrailService.Outcome outcome = trail.finish(userId, body);
        return new Finished(outcome, profiles.profile(userId));
    }

    @PostMapping("/garage/skin")
    public ProfileService.Profile skin(@CurrentUser String userId, @RequestBody SkinRequest body) {
        trail.applySkin(userId, body.carId(), body.skin());
        return profiles.profile(userId);
    }
}
