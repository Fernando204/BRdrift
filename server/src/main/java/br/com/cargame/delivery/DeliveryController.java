package br.com.cargame.delivery;

import br.com.cargame.auth.CurrentUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Entregas de comida (ver DeliveryService). */
@RestController
@RequestMapping("/api/delivery")
public class DeliveryController {
    private final DeliveryService delivery;

    public DeliveryController(DeliveryService delivery) {
        this.delivery = delivery;
    }

    public record IdRequest(String id) {}
    public record DeliverRequest(String id, int impacts) {}

    @GetMapping("/career")
    public DeliveryService.State career(@CurrentUser String userId) {
        return delivery.state(userId);
    }

    @PostMapping("/accept")
    public DeliveryService.State accept(@CurrentUser String userId, @RequestBody DeliveryRules.Order order) {
        return delivery.accept(userId, order);
    }

    @PostMapping("/pickup")
    public DeliveryService.State pickup(@CurrentUser String userId, @RequestBody IdRequest body) {
        return delivery.pickup(userId, body.id());
    }

    @PostMapping("/deliver")
    public DeliveryService.Delivered deliver(@CurrentUser String userId, @RequestBody DeliverRequest body) {
        return delivery.deliver(userId, body.id(), body.impacts());
    }

    @PostMapping("/cancel")
    public DeliveryService.State cancel(@CurrentUser String userId, @RequestBody IdRequest body) {
        return delivery.cancel(userId, body.id());
    }
}
