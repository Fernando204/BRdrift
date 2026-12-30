package br.com.cargame.garage;

import br.com.cargame.auth.SavedPosition;
import br.com.cargame.freight.SavedTrailer;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.fish.CaughtFish;
import br.com.cargame.fuel.FuelService;
import br.com.cargame.social.PlayerIds;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/** Monta o perfil do jogador (moedas, carros, garagens, pintura, rebaixamento, recordes). */
@Service
public class ProfileService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

    private final UserAccountRepository users;
    private final FuelService fuel;
    private final CarCatalog catalog;

    public ProfileService(UserAccountRepository users, FuelService fuel, CarCatalog catalog) {
        this.users = users;
        this.fuel = fuel;
        this.catalog = catalog;
    }

    /**
     * Aparência de um carro: o que os outros jogadores precisam para desenhá-lo.
     * id: o carro na conta (o jogador pode ter vários do mesmo modelo); carId: o modelo; garage e bay: garagem e box
     * onde está guardado;
     * kit: peças do body-kit instaladas; kitOwned: as já compradas (instaladas ou guardadas);
     * wheels: rodas instaladas (null: originais); wheelsOwned: rodas já compradas para o carro; wheelsRear: as traseiras,
     * quando são outras ("original": as do carro); rimFront e rimRear: aro de cada eixo (null: o de fábrica); rimsOwned: aros comprados;
     * wheelColor e wheelColorRear: cor do aro de cada eixo (null: a do modelo; atrás, null: igual à dianteira e "original": a do modelo);
     * tireLook e tireLookRear: modelo do pneu de cada eixo, só visual (mesma regra); tireLooksOwned: os já comprados;
     * turbo: nível instalado (0..3; os outros ouvem o turbo e o alívio); turboOwned: maior nível comprado;
     * nitroKit: kit de nitro instalado; nitro: kg no cilindro; parts: peças de motor instaladas ({categoria: opção});
     * partsOwned: opções já compradas (bits por categoria); boost: pressão ajustada na ECU programável (null: a do kit);
     * neonEnabled e neonColor: estado e cor do neon inferior; thrusters: nível dos ultra propulsores instalados (0: nenhum;
     * os outros veem as turbinas); thrustersOwned: maior nível comprado; engine: motor trocado (null: o original);
     * skin: skin exclusiva da trilha do Guru por cima da pintura (null: sem);
     * kind: "carro" ou "moto" (cada tipo tem as próprias vagas nas garagens);
     * fairyLights: pisca-pisca de Natal, "cores:efeito" (null: sem);
     * enginesOwned: motores já comprados para o carro. parts também guarda as peças de chassi (freios, pneus,
     * transmissão e suspensão).
     * Com o motor, o turbo, as peças e a pressão, o jogo de cada um calcula o motor dos outros (som do turbo e do alívio).
     */
    public record Look(String id, String carId, String garage, Integer bay, Map<String, String> colors, double lowering, List<String> kit,
                       List<String> kitOwned, String wheels, List<String> wheelsOwned, int turbo, int turboOwned, boolean nitroKit,
                       double nitro, Map<String, Integer> parts, Map<String, Integer> partsOwned, Double boost,
                       boolean neonEnabled, String neonColor, int thrusters, int thrustersOwned, String engine, List<String> enginesOwned,
                       String wheelsRear, Integer rimFront, Integer rimRear, List<Integer> rimsOwned, String wheelColor, String wheelColorRear,
                       String tireLook, String tireLookRear, List<String> tireLooksOwned, String fairyLights, String skin, String kind) {
        /** Carro (kind "carro"). */
        public Look(String id, String carId, String garage, Integer bay, Map<String, String> colors, double lowering, List<String> kit,
                    List<String> kitOwned, String wheels, List<String> wheelsOwned, int turbo, int turboOwned, boolean nitroKit,
                    double nitro, Map<String, Integer> parts, Map<String, Integer> partsOwned, Double boost,
                    boolean neonEnabled, String neonColor, int thrusters, int thrustersOwned, String engine, List<String> enginesOwned,
                    String wheelsRear, Integer rimFront, Integer rimRear, List<Integer> rimsOwned, String wheelColor, String wheelColorRear,
                    String tireLook, String tireLookRear, List<String> tireLooksOwned, String fairyLights, String skin) {
            this(id, carId, garage, bay, colors, lowering, kit, kitOwned, wheels, wheelsOwned, turbo, turboOwned, nitroKit, nitro, parts,
                    partsOwned, boost, neonEnabled, neonColor, thrusters, thrustersOwned, engine, enginesOwned, wheelsRear, rimFront, rimRear,
                    rimsOwned, wheelColor, wheelColorRear, tireLook, tireLookRear, tireLooksOwned, fairyLights, skin, OwnedCar.CAR);
        }

        public boolean motorcycle() { return OwnedCar.MOTO.equals(kind); }
    }

    /**
     * selectedCar: id do carro em uso; garages: garagens do jogador; fuel e odometer: litros no tanque e km rodados
     * de cada carro (pelo id); position: onde parou no modo online; fishBox: peixes na caixa térmica; trailer: onde a carreta ficou;
     * emailStatus: "verified", "pending" ou "none" (conta antiga sem e-mail: o menu sugere adicionar um).
     */
    public record Profile(String username, long coins, String selectedCar, boolean needsStarter,
                          List<Look> cars, List<String> garages, long bestDrift, long totalDriftPoints, Map<String, Double> fuel,
                          Map<String, Double> odometer, SavedPosition position, List<CaughtFish> fishBox,
                          SavedTrailer trailer, Trail trail, String playerId, String emailStatus) {}

    /** Trilha do Guru do Drift: level: último nível concluído; best: melhor pontuação por nível ("n12"); skins: as exclusivas já ganhas. */
    public record Trail(int level, Map<String, Long> best, List<String> skins) {}

    public Profile profile(String userId) { return profile(user(userId)); }

    public Profile profile(UserAccount u) {
        List<Look> owned = u.getCars().stream().map(ProfileService::look).toList();
        return new Profile(u.getUsername(), u.getCoins(), u.getSelectedCar(), owned.isEmpty(), owned, List.copyOf(u.getGarages()),
                u.getBestDrift(), u.getTotalDriftPoints(), fuel.levels(u), fuel.odometers(u), u.getLastPosition(),
                List.copyOf(u.getFishBox()), u.getSavedTrailer(),
                new Trail(u.getTrailLevel(), Map.copyOf(u.getTrailBest()), List.copyOf(u.getSkins())), u.getPlayerId(), u.emailStatus());
    }

    private static Look emptyLook(String carId) {
        return new Look(null, carId, null, null, Map.of(), 0, List.of(), List.of(), null, List.of(), 0, 0, false, 0, Map.of(), Map.of(), null, false, "#2563eb", 0, 0, null, List.of(), null, null, null, List.of(), null, null, null, null, List.of(), null, null);
    }

    /** Aparência do carro em uso (usada nas salas multiplayer). */
    public Look selectedLook(String userId) {
        UserAccount u = user(userId);
        if (u.getSelectedCar() == null) return emptyLook("chevette");
        return u.car(u.getSelectedCar()).map(ProfileService::look).orElse(emptyLook(u.getSelectedCar()));
    }

    public String username(String userId) {
        return user(userId).getUsername();
    }

    public String playerId(String userId) {
        return user(userId).getPlayerId();
    }

    public static Look look(OwnedCar car) {
        return new Look(car.getId(), car.getCarId(), car.getGarage(), car.getBay(), new LinkedHashMap<>(car.getColors()), car.getLowering(),
                List.copyOf(car.getKit()), List.copyOf(car.getKitOwned()), car.getWheels(), List.copyOf(car.getWheelsOwned()),
                car.getTurbo(), car.getTurboOwned(), car.isNitroKit(), Math.round(car.nitroCharge() * 1000) / 1000.0,
                new LinkedHashMap<>(car.getParts()), new LinkedHashMap<>(car.getPartsOwned()), car.getBoost(),
                car.isNeonEnabled(), car.getNeonColor(), car.getThrusters(), car.getThrustersOwned(),
                car.getEngine(), List.copyOf(car.getEnginesOwned()), car.getWheelsRear(), car.getRimFront(), car.getRimRear(),
                List.copyOf(car.getRimsOwned()), car.getWheelColor(), car.getWheelColorRear(),
                car.getTireLook(), car.getTireLookRear(), List.copyOf(car.getTireLooksOwned()), car.getFairyLights(), car.getSkin(), car.isMotorcycle() ? OwnedCar.MOTO : OwnedCar.CAR);
    }

    /** Documento do jogador para as outras regras do jogo (trilha do Guru). */
    public UserAccount account(String userId) { return user(userId); }

    /** Documento do jogador, já no formato das garagens (contas antigas são convertidas e gravadas aqui). */
    UserAccount user(String userId) {
        return Retry.onConflict(() -> {
            UserAccount u = users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
            return migrate(u) ? users.save(u) : u;
        });
    }

    /**
     * Garagens e carros com id (contas de antes das garagens, quando cada modelo era um carro só):
     * a conta ganha as garagens iniciais; cada carro ganha um id e vai para a primeira garagem com vaga
     * (se não couber, a conta ganha a próxima garagem de graça: ninguém perde carro); o carro em uso,
     * guardado pelo modelo, passa a ser guardado pelo id. Devolve true se mudou algo.
     */
    boolean migrate(UserAccount u) {
        CarCatalog.Garages g = catalog.garages();
        boolean changed = false;
        if (u.getPlayerId() == null) {            // contas de antes das amizades: ganham o ID público aqui
            u.assignPlayerId(PlayerIds.random());
            changed = true;
        }
        if (u.getGarages() == null) {
            u.setGarages(g.starting());
            changed = true;
        }
        Set<String> ids = new HashSet<>();
        for (OwnedCar c : u.getCars()) {
            if (c.getId() == null || !ids.add(c.getId())) {
                c.setId(newCarId(ids));
                ids.add(c.getId());
                changed = true;
            }
        }
        for (OwnedCar c : u.getCars()) {
            if (c.getGarage() != null && u.getGarages().contains(c.getGarage())) continue;
            c.setGarage(null);
            String free = u.getGarages().stream().filter(id -> u.countIn(id, c.isMotorcycle()) < g.capacity(c.isMotorcycle())).findFirst().orElse(null);
            if (free == null) {
                free = g.list().stream().map(CarCatalog.GarageSpec::id).filter(id -> !u.getGarages().contains(id)).findFirst()
                        .orElse(u.getGarages().isEmpty() ? g.starting().get(0) : u.getGarages().get(0));
                if (!u.getGarages().contains(free)) u.getGarages().add(free);
            }
            u.park(c, free, g.capacity(c.isMotorcycle()));
            changed = true;
        }
        // box de cada carro: contas de antes dos boxes (ou dois carros no mesmo box) ganham o primeiro livre
        for (OwnedCar c : u.getCars()) {
            Integer bay = c.getBay();
            boolean clash = bay != null && u.getCars().stream().anyMatch(o -> o != c && o.isMotorcycle() == c.isMotorcycle() && c.getGarage().equals(o.getGarage()) && bay.equals(o.getBay()));
            if (bay != null && bay >= 0 && bay < g.capacity(c.isMotorcycle()) && !clash) continue;
            u.park(c, c.getGarage(), g.capacity(c.isMotorcycle()));
            changed = true;
        }
        if (!u.getCars().isEmpty()) {
            OwnedCar selected = u.car(u.getSelectedCar()).orElse(u.getCars().get(0));
            if (!selected.getId().equals(u.getSelectedCar())) {
                u.setSelectedCar(selected.getId());
                changed = true;
            }
        }
        return changed;
    }

    /** Id curto e único na conta para um carro novo. */
    public static String newCarId(Set<String> taken) {
        while (true) {
            StringBuilder b = new StringBuilder("c");
            for (int i = 0; i < 9; i++) b.append(ID_CHARS.charAt(RANDOM.nextInt(ID_CHARS.length())));
            String id = b.toString();
            if (!taken.contains(id)) return id;
        }
    }

    public static String newCarId(UserAccount u) {
        Set<String> taken = new HashSet<>();
        for (OwnedCar c : u.getCars()) if (c.getId() != null) taken.add(c.getId());
        return newCarId(taken);
    }
}
