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
 *   do cilindro inteiro. Precisa do kit; com o cilindro cheio não vende;
 * - peças de motor (só nos carros com motor modelado): cada opção de cada categoria é comprada uma vez; trocar
 *   entre as já compradas ou voltar para a original é de graça. O efeito de cada peça é calculado no jogo
 *   (src/vehicles/engine), o servidor guarda o que está instalado e cobra;
 * - pressão do turbo: ajustável só com a ECU programável (opção 2 do gerenciamento) e um turbo instalado; trocar
 *   de turbo ou tirar a ECU volta para a pressão da wastegate do kit;
 * - ultra propulsores (só nos veículos de performance.thrusters.cars, o caminhão): quatro níveis, com a mesma regra
 *   de preço do turbo (subir paga a diferença para o maior já comprado; voltar, tirar ou recolocar é de graça).
 */
@Service
public class TuningService {
    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final NitroService nitro;
    /** Opção do gerenciamento que é a ECU programável (controle eletrônico da wastegate). */
    private static final int ECU_PROGRAMMABLE = 2;
    private static final double MIN_BOOST = 0.2;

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
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carId);
        long cost = turboCost(owned, level);
        charge(user, cost);
        if (level > owned.getTurboOwned()) owned.setTurboOwned(level);
        if (level != owned.getTurbo()) owned.setBoost(null);   // outro kit, outra wastegate
        owned.setTurbo(level);
        users.save(user);
        return cost;
    }

    /** Preço de deixar o caminhão com os propulsores no nível pedido. */
    public long thrustersCost(OwnedCar owned, int level) {
        CarCatalog.Thrusters t = catalog.performance().thrusters();
        return level > owned.getThrustersOwned() ? t.price(level) - t.price(owned.getThrustersOwned()) : 0;
    }

    public long thrusters(String userId, String carKey, int level) {
        CarCatalog.Thrusters t = catalog.performance().thrusters();
        if (level < 0 || level > t.maxLevel()) throw ApiException.badRequest("invalid_thrusters", "Nível de propulsores inválido.");
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carKey);
        if (!t.supports(owned.getCarId()))
            throw ApiException.badRequest("thrusters_unsupported", "Este veículo não aceita ultra propulsores.");
        long cost = thrustersCost(owned, level);
        charge(user, cost);
        if (level > owned.getThrustersOwned()) owned.setThrustersOwned(level);
        owned.setThrusters(level);
        users.save(user);
        return cost;
    }

    public long nitroKit(String userId, String carId) {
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
        nitro.stop(userId, System.currentTimeMillis());   // grava o que foi gasto antes de trocar o cilindro
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carId);
        CarCatalog.Car car = catalog.get(owned.getCarId());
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

    /** Preço de deixar a categoria na opção pedida (0 se é a original ou já foi comprada). */
    public long partCost(OwnedCar owned, CarCatalog.PartCategory category, int option) {
        return owned.ownsPart(category.id(), option) ? 0 : category.price(option);
    }

    public long part(String userId, String carKey, String categoryId, int option) {
        CarCatalog.EngineParts parts = catalog.performance().parts();
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carKey);
        if (!parts.supports(owned.getCarId())) throw ApiException.badRequest("parts_unsupported", "Este carro não aceita peças de motor.");
        CarCatalog.PartCategory category = parts.category(categoryId)
                .orElseThrow(() -> ApiException.badRequest("invalid_part", "Peça inválida."));
        if (option < 0 || option > category.options()) throw ApiException.badRequest("invalid_part", "Opção de peça inválida.");
        long cost = partCost(owned, category, option);
        charge(user, cost);
        if (option > 0) {
            owned.getPartsOwned().merge(category.id(), 1 << (option - 1), (a, b) -> a | b);
            owned.getParts().put(category.id(), option);
        } else {
            owned.getParts().remove(category.id());
        }
        if ("ecu".equals(category.id()) && option != ECU_PROGRAMMABLE) owned.setBoost(null);
        users.save(user);
        return cost;
    }

    /** Pressão do turbo ajustada na ECU programável (bar); null volta para a da wastegate. */
    public void boost(String userId, String carKey, Double bar) {
        CarCatalog.EngineParts parts = catalog.performance().parts();
        UserAccount user = user(userId);
        OwnedCar owned = owned(user, carKey);
        String carId = owned.getCarId();
        if (!parts.supports(carId)) throw ApiException.badRequest("parts_unsupported", "Este carro não aceita peças de motor.");
        if (bar != null) {
            if (owned.part("ecu") != ECU_PROGRAMMABLE)
                throw ApiException.badRequest("ecu_required", "Ajustar a pressão do turbo precisa da ECU programável.");
            if (owned.getTurbo() <= 0 && !parts.stockTurbo().contains(carId))
                throw ApiException.badRequest("turbo_required", "Instale um turbo antes de ajustar a pressão.");
            if (bar.isNaN() || bar < MIN_BOOST || bar > parts.maxBoost())
                throw ApiException.badRequest("invalid_boost", "Pressão do turbo inválida.");
            bar = Math.round(bar * 100) / 100.0;
        }
        owned.setBoost(bar);
        users.save(user);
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
