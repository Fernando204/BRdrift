package br.com.cargame.garage;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.config.GameProperties;
import br.com.cargame.fish.FishCatalog;
import br.com.cargame.garage.ProfileService.Profile;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Catálogo (público), carro inicial, loja e oficina. Toda operação devolve o perfil atualizado. */
@RestController
@RequestMapping("/api")
public class GarageController {
    private final GarageService garage;
    private final ProfileService profiles;
    private final CarCatalog catalog;
    private final GameProperties.Economy economy;
    private final GameProperties.Fuel fuel;
    private final FishCatalog fishCatalog;
    private final int fishBoxSize;

    public GarageController(GarageService garage, ProfileService profiles, CarCatalog catalog, FishCatalog fishCatalog, GameProperties props) {
        this.garage = garage;
        this.profiles = profiles;
        this.catalog = catalog;
        this.economy = props.economy();
        this.fuel = props.fuel();
        this.fishCatalog = fishCatalog;
        this.fishBoxSize = props.fishing().boxSize();
    }

    public record CatalogResponse(List<CarCatalog.Car> cars, List<CarCatalog.Wheel> wheels, int paintPartPrice, double fullPaintDiscount,
                                  int suspensionPricePerCm, double coinsPerPoint, double fuelPricePerLiter,
                                  List<FishCatalog.Species> fish, int fishBoxSize, CarCatalog.Performance performance) {}
    public record CarRequest(String carId) {}
    public record PaintRequest(String carId, Map<String, String> colors, String fullColor) {}
    public record SuspensionRequest(String carId, double lowering) {}
    public record BodyKitRequest(String carId, List<String> installed) {}
    public record WheelsRequest(String carId, String wheels) {}
    public record NeonRequest(String carId, boolean enabled, String color) {}
    public record Result(Profile profile, long cost) {}

    @GetMapping("/catalog")
    public CatalogResponse catalog() {
        return new CatalogResponse(catalog.all(), catalog.wheels(), economy.paintPartPrice(), economy.fullPaintDiscount(),
                economy.suspensionPricePerCm(), economy.coinsPerPoint(), fuel.pricePerLiter(),
                fishCatalog.all(), fishBoxSize, catalog.performance());
    }

    @PostMapping("/garage/starter")
    public Profile starter(@CurrentUser String userId, @RequestBody CarRequest body) {
        garage.chooseStarter(userId, body.carId());
        return profiles.profile(userId);
    }

    @PostMapping("/garage/select")
    public Profile select(@CurrentUser String userId, @RequestBody CarRequest body) {
        garage.select(userId, body.carId());
        return profiles.profile(userId);
    }

    @PostMapping("/shop/buy")
    public Profile buy(@CurrentUser String userId, @RequestBody CarRequest body) {
        garage.buy(userId, body.carId());
        return profiles.profile(userId);
    }

    @PostMapping("/garage/paint")
    public Result paint(@CurrentUser String userId, @RequestBody PaintRequest body) {
        long cost = garage.paint(userId, body.carId(), body.colors(), body.fullColor());
        return new Result(profiles.profile(userId), cost);
    }

    /** Body-kit: installed é a lista de peças que devem ficar no carro (vazia: tudo original). */
    @PostMapping("/garage/bodykit")
    public Result bodyKit(@CurrentUser String userId, @RequestBody BodyKitRequest body) {
        long cost = garage.bodyKit(userId, body.carId(), body.installed());
        return new Result(profiles.profile(userId), cost);
    }

    /** Rodas: wheels é o id da roda (null: voltar às originais). */
    @PostMapping("/garage/wheels")
    public Result wheels(@CurrentUser String userId, @RequestBody WheelsRequest body) {
        long cost = garage.wheels(userId, body.carId(), body.wheels());
        return new Result(profiles.profile(userId), cost);
    }

    @PostMapping("/garage/suspension")
    public Result suspension(@CurrentUser String userId, @RequestBody SuspensionRequest body) {
        long cost = garage.suspension(userId, body.carId(), body.lowering());
        return new Result(profiles.profile(userId), cost);
    }

    @PostMapping("/garage/neon")
    public Result neon(@CurrentUser String userId, @RequestBody NeonRequest body) {
        long cost = garage.neon(userId, body.carId(), body.enabled(), body.color());
        return new Result(profiles.profile(userId), cost);
    }
}
