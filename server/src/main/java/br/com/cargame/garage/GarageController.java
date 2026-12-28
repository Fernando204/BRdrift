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

/**
 * Catálogo (público), carro inicial, garagens (pegar/guardar carros, comprar garagem), concessionária e oficina.
 * Toda operação devolve o perfil atualizado. Os carros são indicados pelo id deles na conta (campo carId).
 */
@RestController
@RequestMapping("/api")
public class GarageController {
    private final GarageService garage;
    private final DealerService dealer;
    private final MotorcycleService motorcycles;
    private final ProfileService profiles;
    private final CarCatalog catalog;
    private final GameProperties.Economy economy;
    private final GameProperties.Fuel fuel;
    private final FishCatalog fishCatalog;
    private final int fishBoxSize;

    public GarageController(GarageService garage, DealerService dealer, MotorcycleService motorcycles, ProfileService profiles, CarCatalog catalog,
                            FishCatalog fishCatalog, GameProperties props) {
        this.garage = garage;
        this.dealer = dealer;
        this.motorcycles = motorcycles;
        this.profiles = profiles;
        this.catalog = catalog;
        this.economy = props.economy();
        this.fuel = props.fuel();
        this.fishCatalog = fishCatalog;
        this.fishBoxSize = props.fishing().boxSize();
    }

    /** O que o jogo precisa saber da concessionária (a semente do sorteio fica só no servidor). */
    public record DealerInfo(int slots, int cycleMinutes, double openHour, List<CarCatalog.Rarity> rarities) {}
    public record CatalogResponse(List<CarCatalog.Car> cars, List<CarCatalog.Wheel> wheels, int paintPartPrice, double fullPaintDiscount,
                                  int suspensionPricePerCm, double coinsPerPoint, double fuelPricePerLiter,
                                  List<FishCatalog.Species> fish, int fishBoxSize, CarCatalog.Performance performance,
                                  CarCatalog.Garages garages, DealerInfo dealer, int rimPrice, List<CarCatalog.TireLook> tireLooks,
                                  List<CarCatalog.Motorcycle> motorcycles) {}
    public record CarRequest(String carId) {}
    public record SelectRequest(String carId, String garage) {}
    public record GarageRequest(String garage) {}
    public record TransportRequest(List<String> cars, String garage) {}
    public record DealerBuyRequest(long cycle, int slot, String garage) {}
    public record DealerResult(Profile profile, long cost, String carId) {}
    public record MotorcycleBuyRequest(String model, String color, String garage, Integer owned) {}
    public record PaintRequest(String carId, Map<String, String> colors, String fullColor) {}
    public record SuspensionRequest(String carId, double lowering) {}
    public record BodyKitRequest(String carId, List<String> installed) {}
    public record WheelsRequest(String carId, String wheels, String wheelsRear, Integer rimFront, Integer rimRear, String wheelColor, String wheelColorRear,
                                String tireLook, String tireLookRear) {}
    public record NeonRequest(String carId, boolean enabled, String color) {}
    public record FairyLightsRequest(String carId, String style) {}
    public record Result(Profile profile, long cost) {}

    @GetMapping("/catalog")
    public CatalogResponse catalog() {
        return new CatalogResponse(catalog.all(), catalog.wheels(), economy.paintPartPrice(), economy.fullPaintDiscount(),
                economy.suspensionPricePerCm(), economy.coinsPerPoint(), fuel.pricePerLiter(),
                fishCatalog.all(), fishBoxSize, catalog.performance(), catalog.garages(),
                new DealerInfo(catalog.dealer().slots(), catalog.dealer().cycleMinutes(), catalog.dealer().openHour(), catalog.dealer().rarities()),
                catalog.rimPrice(), catalog.tireLooks(), catalog.motorcycles());
    }

    @PostMapping("/garage/starter")
    public Profile starter(@CurrentUser String userId, @RequestBody CarRequest body) {
        garage.chooseStarter(userId, body.carId());
        return profiles.profile(userId);
    }

    /** Pega um carro guardado na garagem onde o jogador está (o carro em uso fica nela, se couber). */
    @PostMapping("/garage/select")
    public Profile select(@CurrentUser String userId, @RequestBody SelectRequest body) {
        garage.select(userId, body.carId(), body.garage());
        return profiles.profile(userId);
    }

    /** Guarda o carro em uso nesta garagem. */
    @PostMapping("/garage/store")
    public Profile store(@CurrentUser String userId, @RequestBody GarageRequest body) {
        garage.store(userId, body.garage());
        return profiles.profile(userId);
    }

    /** Leva carros guardados para outra garagem do jogador, sem dirigir até lá. */
    @PostMapping("/garage/transport")
    public Result transport(@CurrentUser String userId, @RequestBody TransportRequest body) {
        long cost = garage.transport(userId, body.cars(), body.garage());
        return new Result(profiles.profile(userId), cost);
    }

    /** Compra uma garagem. */
    @PostMapping("/garages/buy")
    public Profile buyGarage(@CurrentUser String userId, @RequestBody GarageRequest body) {
        garage.buyGarage(userId, body.garage());
        return profiles.profile(userId);
    }

    /** Vitrine da concessionária hoje (igual para todos) e o que este jogador já comprou nela. */
    @GetMapping("/dealer")
    public DealerService.StockView dealerStock(@CurrentUser String userId) {
        return dealer.view(userId);
    }

    /** Compra um carro da vitrine e manda para a garagem escolhida. */
    @PostMapping("/dealer/buy")
    public DealerResult dealerBuy(@CurrentUser String userId, @RequestBody DealerBuyRequest body) {
        DealerService.Purchase p = dealer.buy(userId, body.cycle(), body.slot(), body.garage());
        return new DealerResult(profiles.profile(userId), p.price(), p.carKey());
    }

    /** Compra uma moto e manda para uma vaga de moto da garagem escolhida. */
    @PostMapping("/motorcycles/buy")
    public DealerResult motorcycleBuy(@CurrentUser String userId, @RequestBody MotorcycleBuyRequest body) {
        MotorcycleService.Purchase p = motorcycles.buy(userId, body.model(), body.color(), body.garage(), body.owned());
        return new DealerResult(profiles.profile(userId), p.price(), p.motoKey());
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

    /**
     * Rodas: wheels é a dianteira (null: a original) e wheelsRear a traseira (null: igual à dianteira; "original": a do carro);
     * rimFront e rimRear são os aros em polegadas (null: o de fábrica); wheelColor e wheelColorRear, a cor do aro, e tireLook e tireLookRear,
     * o modelo do pneu (mesma regra dos modelos).
     */
    @PostMapping("/garage/wheels")
    public Result wheels(@CurrentUser String userId, @RequestBody WheelsRequest body) {
        long cost = garage.wheels(userId, body.carId(), body.wheels(), body.wheelsRear(), body.rimFront(), body.rimRear(), body.wheelColor(), body.wheelColorRear(),
                body.tireLook(), body.tireLookRear());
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

    /** Pisca-pisca de Natal: style é "cores:efeito" ou null para tirar. */
    @PostMapping("/garage/fairy-lights")
    public Result fairyLights(@CurrentUser String userId, @RequestBody FairyLightsRequest body) {
        long cost = garage.fairyLights(userId, body.carId(), body.style());
        return new Result(profiles.profile(userId), cost);
    }
}
