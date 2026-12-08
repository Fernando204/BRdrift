package br.com.cargame.garage;

import br.com.cargame.auth.SavedPosition;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.fish.CaughtFish;
import br.com.cargame.fuel.FuelService;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Monta o perfil do jogador (moedas, carros, pintura, rebaixamento, recordes). */
@Service
public class ProfileService {
    private final UserAccountRepository users;
    private final FuelService fuel;

    public ProfileService(UserAccountRepository users, FuelService fuel) {
        this.users = users;
        this.fuel = fuel;
    }

    /**
     * Aparência de um carro: o que os outros jogadores precisam para desenhá-lo.
     * kit: peças do body-kit instaladas; kitOwned: as já compradas (instaladas ou guardadas);
     * wheels: rodas instaladas (null: originais); wheelsOwned: rodas já compradas para o carro;
     * turbo: nível instalado (0..3; os outros ouvem o turbo e o alívio); turboOwned: maior nível comprado;
     * nitroKit: kit de nitro instalado; nitro: kg no cilindro; parts: peças de motor instaladas ({categoria: opção});
     * partsOwned: opções já compradas (bits por categoria); boost: pressão ajustada na ECU programável (null: a do kit);
     * neonEnabled e neonColor: estado e cor do neon inferior.
     * Com o turbo, as peças e a pressão, o jogo de cada um calcula o motor dos outros (som do turbo e do alívio).
     */
    public record Look(String carId, Map<String, String> colors, double lowering, List<String> kit, List<String> kitOwned,
                       String wheels, List<String> wheelsOwned, int turbo, int turboOwned, boolean nitroKit, double nitro,
                       Map<String, Integer> parts, Map<String, Integer> partsOwned, Double boost,
                       boolean neonEnabled, String neonColor) {}

    /**
     * fuel: litros no tanque de cada carro da garagem; odometer: km rodados com cada um; position: onde parou
     * no modo online; fishBox: peixes na caixa térmica.
     */
    public record Profile(String username, long coins, String selectedCar, boolean needsStarter,
                          List<Look> cars, long bestDrift, long totalDriftPoints, Map<String, Double> fuel,
                          Map<String, Double> odometer, SavedPosition position, List<CaughtFish> fishBox) {}

    public Profile profile(String userId) {
        UserAccount u = user(userId);
        List<Look> owned = u.getCars().stream().map(ProfileService::look).toList();
        return new Profile(u.getUsername(), u.getCoins(), u.getSelectedCar(), owned.isEmpty(), owned,
                u.getBestDrift(), u.getTotalDriftPoints(), fuel.levels(u), fuel.odometers(u), u.getLastPosition(),
                List.copyOf(u.getFishBox()));
    }

    /** Aparência do carro selecionado (usada nas salas multiplayer). */
    public Look selectedLook(String userId) {
        UserAccount u = user(userId);
        if (u.getSelectedCar() == null) return new Look("chevette", Map.of(), 0, List.of(), List.of(), null, List.of(), 0, 0, false, 0, Map.of(), Map.of(), null, false, "#2563eb");
        return u.car(u.getSelectedCar()).map(ProfileService::look)
                .orElse(new Look(u.getSelectedCar(), Map.of(), 0, List.of(), List.of(), null, List.of(), 0, 0, false, 0, Map.of(), Map.of(), null, false, "#2563eb"));
    }

    public String username(String userId) {
        return user(userId).getUsername();
    }

    static Look look(OwnedCar car) {
        return new Look(car.getCarId(), new LinkedHashMap<>(car.getColors()), car.getLowering(),
                List.copyOf(car.getKit()), List.copyOf(car.getKitOwned()), car.getWheels(), List.copyOf(car.getWheelsOwned()),
                car.getTurbo(), car.getTurboOwned(), car.isNitroKit(), Math.round(car.nitroCharge() * 1000) / 1000.0,
                new LinkedHashMap<>(car.getParts()), new LinkedHashMap<>(car.getPartsOwned()), car.getBoost(),
                car.isNeonEnabled(), car.getNeonColor());
    }

    UserAccount user(String userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }
}
