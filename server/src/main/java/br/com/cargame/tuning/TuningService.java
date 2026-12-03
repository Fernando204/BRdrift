package br.com.cargame.tuning;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.garage.CarCatalog;
import br.com.cargame.garage.OwnedCar;
import org.springframework.stereotype.Service;

/**
 * Peças de desempenho da oficina (regras no servidor, como o resto da economia):
 *
 * - turbo: três níveis; cada nível custa o preço total dele menos o do maior nível já comprado para o carro
 *   (subir do básico para o avançado paga só a diferença). Voltar para um nível menor, para o original ou
 *   recolocar um nível já pago é de graça;
 * - kit de nitro: comprado uma vez por carro; fica instalado mesmo com o cilindro vazio e vem sem carga;
 * - cilindro de nitro: troca o cilindro do carro por um cheio (tamanho de cada carro no catálogo), pelo preço
 *   do cilindro inteiro. Precisa do kit; com o cilindro cheio não vende.
 */
@Service
public class TuningService {
    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final NitroService nitro;

    public TuningService(UserAccountRepository users, CarCatalog catalog, NitroService nitro) {
        this.users = users;
        this.catalog = catalog;
        this.nitro = nitro;
    }

    /** Preço de deixar o carro com o turbo no nível pedido. */
    public long turboCost(OwnedCar owned, int level) {
        CarCatalog.Performance perf = catalog.performance();
        return level > owned.getTurboOwned() ? perf.turboPrice(level) - perf.turboPrice(owned.getTurboOwned()) : 0;
    }

    public long turbo(String userId, String carId, int level) {
        if (level < 0 || level > catalog.performance().maxTurboLevel())
            throw ApiException.badRequest("invalid_turbo", "Nível de turbo inválido.");
        catalog.get(carId);
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carId);
        long cost = turboCost(owned, level);
        charge(user, cost);
        if (level > owned.getTurboOwned()) owned.setTurboOwned(level);
        owned.setTurbo(level);
        users.save(user);
        return cost;
    }

    public long nitroKit(String userId, String carId) {
        catalog.get(carId);
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carId);
        if (owned.isNitroKit()) throw ApiException.conflict("nitro_kit_installed", "O kit de nitro já está instalado neste carro.");
        long cost = catalog.performance().nitroKit().price();
        charge(user, cost);
        owned.setNitroKit(true);
        if (owned.getNitro() == null) owned.setNitro(0.0);
        users.save(user);
        return cost;
    }

    public long nitroTank(String userId, String carId) {
        CarCatalog.Car car = catalog.get(carId);
        nitro.stop(userId, System.currentTimeMillis());   // grava o que foi gasto antes de trocar o cilindro
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carId);
        if (!owned.isNitroKit())
            throw ApiException.badRequest("nitro_kit_required", "Instale o kit de nitro antes de comprar o cilindro.");
        double tank = car.nitro().tankKg();
        if (owned.nitroCharge() >= tank - 0.005) throw ApiException.badRequest("nitro_full", "O cilindro de nitro já está cheio.");
        long cost = catalog.performance().tankPrice(car);
        charge(user, cost);
        owned.setNitro(tank);
        users.save(user);
        return cost;
    }

    private UserAccount user(String userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }

    private static OwnedCar owned(UserAccount user, String carId) {
        return user.car(carId).orElseThrow(() -> ApiException.badRequest("not_owned", "Você não tem esse carro."));
    }

    private static void charge(UserAccount user, long cost) {
        if (cost <= 0) return;
        if (user.getCoins() < cost)
            throw ApiException.badRequest("insufficient_coins", "Moedas insuficientes: faltam " + (cost - user.getCoins()) + ".");
        user.setCoins(user.getCoins() - cost);
    }
}
