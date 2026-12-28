package br.com.cargame.garage;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Loja de motos: os modelos de catalog.json (motorcycles) estão sempre à venda, pelo preço de tabela. A moto comprada fica
 * na conta com os carros (mesmo documento, com kind "moto") e ocupa uma das vagas de moto da garagem escolhida.
 */
@Service
public class MotorcycleService {
    /** Única peça pintada das motos que têm cores à venda (customizableParts em src/vehicles/motorcycles.config.js). */
    static final String PAINT_PART = "Pintura";

    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final ProfileService profiles;

    public MotorcycleService(UserAccountRepository users, CarCatalog catalog, ProfileService profiles) {
        this.users = users;
        this.catalog = catalog;
        this.profiles = profiles;
    }

    public record Purchase(String motoKey, long price) {}

    /**
     * Compra uma moto e a guarda na garagem pedida.
     *
     * @param owned quantas motos deste modelo o jogador via na conta ao confirmar. Se a conta já tem outra quantidade, o
     *              pedido é repetido (toque duplo, resposta que se perdeu) e nada é cobrado. Dois pedidos ao mesmo tempo:
     *              o @Version da conta recusa o segundo (409).
     */
    public Purchase buy(String userId, String model, String color, String garage, Integer owned) {
        CarCatalog.Motorcycle moto = catalog.motorcycle(model)
                .orElseThrow(() -> ApiException.notFound("unknown_motorcycle", "Essa moto não está à venda."));
        String paint = color == null || color.isBlank() ? moto.colors().get(0) : color.toLowerCase();
        if (!moto.colors().contains(paint)) throw ApiException.badRequest("invalid_color", "Essa cor não está à venda.");
        CarCatalog.Garages g = catalog.garages();
        if (garage == null || g.get(garage).isEmpty()) throw ApiException.badRequest("unknown_garage", "Escolha uma garagem.");
        UserAccount user = profiles.user(userId);
        if (user.getCars().isEmpty()) throw ApiException.badRequest("starter_first", "Escolha o carro inicial primeiro.");
        if (!user.getGarages().contains(garage)) throw ApiException.badRequest("garage_not_owned", "Essa garagem não é sua.");
        long has = user.getCars().stream().filter(c -> moto.id().equals(c.getCarId())).count();
        if (owned == null || owned != has)
            throw ApiException.conflict("already_bought", "Essa compra já foi feita: confira suas motos na garagem.");
        if (user.countIn(garage, true) >= g.capacity(true))
            throw ApiException.badRequest("garage_full", "As vagas de moto dessa garagem estão ocupadas: escolha outra garagem.");
        GarageService.charge(user, moto.price());
        OwnedCar bike = OwnedCar.motorcycle(ProfileService.newCarId(user), moto.id());
        bike.setColors(Map.of(PAINT_PART, paint));
        user.park(bike, garage, g.capacity(true));
        user.getCars().add(bike);
        users.save(user);
        return new Purchase(bike.getId(), moto.price());
    }
}
