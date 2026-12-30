package br.com.cargame.fuel;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.config.GameProperties;
import br.com.cargame.garage.CarCatalog;
import br.com.cargame.garage.OwnedCar;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Tanque e hodômetro de cada carro, guardados na garagem do jogador. O tanque vale em todos os modos
 * com combustível (salas online e táxi): o jogo calcula o consumo e informa quanto resta; o servidor
 * só deixa o nível descer por aí. Subir, só abastecendo no posto, pagando o litro em moedas.
 * O hodômetro conta em qualquer modo e só sobe.
 */
@Service
public class FuelService {
    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final GameProperties.Fuel fuel;

    public FuelService(UserAccountRepository users, CarCatalog catalog, GameProperties props) {
        this.users = users;
        this.catalog = catalog;
        this.fuel = props.fuel();
    }

    public record FuelState(String carId, double fuel, double tank, double odometer) {}

    /** Maior avanço do hodômetro aceito numa única informação (o jogo informa a cada ~20 s). */
    private static final double MAX_KM_PER_REPORT = 100;
    public record RefillResult(String carId, double liters, long cost, boolean courtesy, double fuel, double tank, long coins) {}

    /** Litros no tanque; um carro sem registro (recém-chegado à garagem) vem com parte do tanque. */
    public double level(double tank, OwnedCar owned) {
        Double f = owned.getFuel();
        return f == null ? round(tank * fuel.startFraction()) : Math.min(f, tank);
    }

    /** Nível de cada carro do jogador, pelo id do carro (vai no perfil). */
    public Map<String, Double> levels(UserAccount user) {
        Map<String, Double> out = new LinkedHashMap<>();
        for (OwnedCar owned : user.getCars()) out.put(key(owned), level(catalog.tankLiters(owned.getCarId()), owned));
        return out;
    }

    /** Hodômetro de cada carro do jogador, pelo id do carro (vai no perfil). */
    public Map<String, Double> odometers(UserAccount user) {
        Map<String, Double> out = new LinkedHashMap<>();
        for (OwnedCar owned : user.getCars()) out.put(key(owned), round(owned.getOdometer()));
        return out;
    }

    private static String key(OwnedCar owned) {
        return owned.getId() != null ? owned.getId() : owned.getCarId();
    }

    /**
     * O jogo informa quanto resta no tanque e o hodômetro (qualquer um pode faltar). O nível só desce
     * (informar mais do que tem não enche o tanque) e o hodômetro só sobe, no máximo 100 km de cada vez.
     */
    public FuelState report(String userId, String carId, Double liters, Double odometerKm) {
        return Retry.onConflict(() -> {
            UserAccount user = user(userId);
            FuelState state = report(user, carId, liters, odometerKm);
            users.save(user);
            return state;
        });
    }

    /** O mesmo numa conta já carregada, sem gravar. */
    public FuelState report(UserAccount user, String carId, Double liters, Double odometerKm) {
        if (liters != null && (liters.isNaN() || liters < 0))
            throw ApiException.badRequest("invalid_fuel", "Nível de combustível inválido.");
        if (odometerKm != null && (odometerKm.isNaN() || odometerKm.isInfinite() || odometerKm < 0))
            throw ApiException.badRequest("invalid_odometer", "Hodômetro inválido.");
        OwnedCar owned = owned(user, carId);
        double tank = catalog.tankLiters(owned.getCarId());
        double level = level(tank, owned);
        if (liters != null) owned.setFuel(level = Math.min(level, round(liters)));
        if (odometerKm != null)
            owned.setOdometer(Math.max(owned.getOdometer(), Math.min(odometerKm, owned.getOdometer() + MAX_KM_PER_REPORT)));
        return new FuelState(carId, level, tank, round(owned.getOdometer()));
    }

    /**
     * Abastece no posto: até encher o tanque ou acabar o dinheiro (litros com uma casa decimal).
     * Em pane seca e sem moedas para o mínimo, o frentista quebra o galho com alguns litros de graça.
     */
    public RefillResult refill(String userId, String carId, double currentLiters, double liters) {
        return Retry.onConflict(() -> {
            UserAccount user = user(userId);
            RefillResult result = refill(user, carId, currentLiters, liters);
            users.save(user);
            return result;
        });
    }

    /** O mesmo numa conta já carregada, sem gravar. */
    public RefillResult refill(UserAccount user, String carId, double currentLiters, double liters) {
        if (Double.isNaN(currentLiters) || currentLiters < 0 || Double.isNaN(liters) || liters <= 0)
            throw ApiException.badRequest("invalid_fuel", "Quantidade de combustível inválida.");
        OwnedCar owned = owned(user, carId);
        double tank = catalog.tankLiters(owned.getCarId());
        double level = Math.min(level(tank, owned), round(currentLiters));
        double room = tank - level;
        if (room < 0.05) throw ApiException.badRequest("tank_full", "O tanque já está cheio.");
        double add = Math.min(round(liters), room);
        double price = fuel.pricePerLiter();
        boolean courtesy = false;
        if (user.getCoins() < Math.ceil(add * price - 1e-9)) {
            double affordable = Math.floor(user.getCoins() / price * 10) / 10;
            if (affordable < fuel.courtesyLiters() && level < 1) {
                add = Math.min(fuel.courtesyLiters(), room);
                courtesy = true;
            } else {
                add = affordable;
            }
        }
        if (add < 0.05) throw ApiException.badRequest("insufficient_coins", "Moedas insuficientes para abastecer.");
        long cost = courtesy ? 0 : (long) Math.ceil(add * price - 1e-9);
        user.setCoins(user.getCoins() - cost);
        owned.setFuel(round(level + add));
        return new RefillResult(carId, round(add), cost, courtesy, owned.getFuel(), tank, user.getCoins());
    }

    private UserAccount user(String userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }

    private static OwnedCar owned(UserAccount user, String carId) {
        return user.car(carId).orElseThrow(() -> ApiException.badRequest("not_owned", "Você não tem esse carro."));
    }

    private static double round(double liters) {
        return Math.round(liters * 100) / 100.0;
    }
}
