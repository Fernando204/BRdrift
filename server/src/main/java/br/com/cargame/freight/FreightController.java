package br.com.cargame.freight;

import br.com.cargame.auth.CurrentUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Transporte de cargas (ver FreightService). */
@RestController
@RequestMapping("/api/freight")
public class FreightController {
    private final FreightService freight;

    public FreightController(FreightService freight) {
        this.freight = freight;
    }

    public record ActiveResponse(FreightService.Active active) {}
    public record DeliverRequest(String id, int stop) {}
    public record IdRequest(String id) {}

    @GetMapping("/active")
    public ActiveResponse active(@CurrentUser String userId) {
        return new ActiveResponse(freight.active(userId));
    }

    @PostMapping("/accept")
    public FreightService.Accepted accept(@CurrentUser String userId, @RequestBody FreightRules.Contract contract) {
        return freight.accept(userId, contract);
    }

    @PostMapping("/deliver")
    public FreightService.Delivered deliver(@CurrentUser String userId, @RequestBody DeliverRequest body) {
        return freight.deliver(userId, body.id(), body.stop());
    }

    @PostMapping("/abandon")
    public FreightService.Abandoned abandon(@CurrentUser String userId, @RequestBody IdRequest body) {
        return freight.abandon(userId, body.id());
    }
}
