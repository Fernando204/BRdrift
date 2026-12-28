package br.com.cargame.aviation;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.aviation.AviationService.Aviation;
import br.com.cargame.aviation.AviationService.Purchase;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Aviação: catálogo (público), compra de aviões e hangares, retirar, guardar e recuperar. */
@RestController
@RequestMapping("/api/aviation")
public class AviationController {
    private final AviationService service;
    private final AviationCatalog catalog;

    public AviationController(AviationService service, AviationCatalog catalog) {
        this.service = service;
        this.catalog = catalog;
    }

    public record HangarRequest(String hangar) {}
    public record AircraftRequest(String model, String color, String hangar) {}
    public record TakeOutRequest(String aircraft, String hangar) {}

    @GetMapping("/catalog")
    public AviationCatalog.File catalog() { return catalog.all(); }

    @GetMapping
    public Aviation mine(@CurrentUser String userId) { return service.view(userId); }

    @PostMapping("/hangars/buy")
    public Purchase buyHangar(@CurrentUser String userId, @RequestBody HangarRequest b) { return service.buyHangar(userId, b.hangar()); }

    @PostMapping("/aircraft/buy")
    public Purchase buyAircraft(@CurrentUser String userId, @RequestBody AircraftRequest b) {
        return service.buyAircraft(userId, b.model(), b.color(), b.hangar());
    }

    @PostMapping("/takeout")
    public Aviation takeOut(@CurrentUser String userId, @RequestBody TakeOutRequest b) { return service.takeOut(userId, b.aircraft(), b.hangar()); }

    @PostMapping("/store")
    public Aviation store(@CurrentUser String userId, @RequestBody HangarRequest b) { return service.store(userId, b.hangar()); }

    @PostMapping("/recover")
    public Aviation recover(@CurrentUser String userId) { return service.recover(userId); }
}
