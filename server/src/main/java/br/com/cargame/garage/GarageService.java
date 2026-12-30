package br.com.cargame.garage;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.config.GameProperties;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * Regras da economia (sempre no servidor, para o cliente não conseguir trapacear): carro inicial grátis,
 * garagens (pegar e guardar carros, comprar garagens), pintura por peça (carro inteiro com desconto) e suspensão.
 * Os carros são indicados pelo id deles na conta (carKey; o modelo ainda é aceito, valendo o primeiro carro dele).
 * Os carros novos vêm da concessionária (DealerService).
 */
@Service
public class GarageService {
    private static final Pattern HEX = Pattern.compile("^#[0-9a-fA-F]{6}$");
    /** Cores e efeitos do pisca-pisca (as mesmas listas de src/vehicles/FairyLights.js). */
    private static final Pattern FAIRY_LIGHTS = Pattern.compile("^(colorido|natal|quente|gelo|brasil):(fixo|pisca|suave|corrida)$");
    /** Pintura da carroceria: a cor e, se não for a normal, o tipo (ids de PAINT_TYPES em src/vehicles/Finishes.js). */
    private static final Pattern PAINT = Pattern.compile("^#[0-9a-fA-F]{6}(:(brilhante|fosca|metalica|perolizada))?$");
    private static final Map<String, String> MAP_NAMES = Map.of("salto", "Salto de Pirapora", "praia", "Enseada do Sol", "aurora", "Monte Aurora", "itavera", "Itaverá");

    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final ProfileService profiles;
    private final GameProperties.Economy economy;

    public GarageService(UserAccountRepository users, CarCatalog catalog, ProfileService profiles, GameProperties props) {
        this.users = users;
        this.catalog = catalog;
        this.profiles = profiles;
        this.economy = props.economy();
    }

    /** Primeiro acesso: o jogador escolhe um carro de graça (só uma vez); ele vai para a primeira garagem inicial. */
    // Cada operação lê o documento do jogador, altera e grava de uma vez; se outra requisição gravou
    // no meio, o @Version recusa (409) e nada é cobrado em dobro.

    public void chooseStarter(String userId, String carId) {
        if (!catalog.get(carId).starter())
            throw ApiException.badRequest("not_starter", "Esse carro não pode ser o inicial: compre-o na concessionária.");
        UserAccount user = profiles.user(userId);
        if (!user.getCars().isEmpty()) throw ApiException.conflict("starter_taken", "O carro inicial já foi escolhido.");
        String garage = catalog.garages().starting().get(0);
        if (!user.getGarages().contains(garage)) user.getGarages().add(0, garage);
        OwnedCar car = new OwnedCar(ProfileService.newCarId(user), carId, null);
        user.park(car, garage, catalog.garages().capacity(false));
        user.getCars().add(car);
        user.setSelectedCar(car.getId());
        users.save(user);
    }

    /**
     * Sai da garagem (garage) com um dos carros guardados nela: ele passa a ser o carro em uso. O carro que
     * estava em uso continua contando na garagem onde foi guardado por último (para guardá-lo aqui, o jogador
     * entra no galpão com ele: store).
     */
    public void select(String userId, String carKey, String garage) {
        UserAccount user = profiles.user(userId);
        select(user, carKey, garage);
        users.save(user);
    }

    public void select(UserAccount user, String carKey, String garage) {
        OwnedCar target = owned(user, carKey);
        ownedGarage(user, garage);
        if (!garage.equals(target.getGarage()))
            throw ApiException.badRequest("car_not_here", "Esse carro está guardado na " + garageName(target.getGarage()) + ".");
        user.setSelectedCar(target.getId());
    }

    /** Entrou de carro no galpão: o carro em uso fica guardado nesta garagem (passa a contar aqui); precisa de vaga. */
    public void store(String userId, String garage) {
        UserAccount user = profiles.user(userId);
        store(user, garage);
        users.save(user);
    }

    public void store(UserAccount user, String garage) {
        ownedGarage(user, garage);
        OwnedCar current = user.car(user.getSelectedCar())
                .orElseThrow(() -> ApiException.badRequest("no_car", "Você não está usando nenhum veículo."));
        if (garage.equals(current.getGarage())) throw ApiException.conflict("already_here", "Esse veículo já está guardado aqui.");
        boolean moto = current.isMotorcycle();
        if (user.countIn(garage, moto) >= catalog.garages().capacity(moto))
            throw ApiException.badRequest("garage_full", "As vagas de " + (moto ? "moto" : "carro") + " da " + garageName(garage) + " estão ocupadas.");
        user.park(current, garage, catalog.garages().capacity(moto));
    }

    /**
     * Transporte: leva os carros pedidos (de quaisquer garagens do jogador) para a garagem garage, todos ou nenhum.
     * O carro em uso também pode ir: muda a garagem em que ele conta (o jogo só oferece se ele estiver guardado).
     * Devolve o que custou.
     */
    public long transport(String userId, List<String> carKeys, String garage) {
        CarCatalog.Garages g = catalog.garages();
        UserAccount user = profiles.user(userId);
        ownedGarage(user, garage);
        if (carKeys == null || carKeys.isEmpty()) throw ApiException.badRequest("no_car", "Escolha pelo menos um carro.");
        Set<OwnedCar> cars = new LinkedHashSet<>();
        for (String key : carKeys) cars.add(owned(user, key));
        long cost = 0;
        for (OwnedCar car : cars) {
            if (garage.equals(car.getGarage())) throw ApiException.conflict("already_here", "Esse carro já está na " + garageName(garage) + ".");
            cost += g.transportPrice(car.getGarage(), garage);
        }
        for (boolean moto : new boolean[] {false, true}) {
            long more = cars.stream().filter(c -> c.isMotorcycle() == moto).count();
            if (more > 0 && user.countIn(garage, moto) + more > g.capacity(moto))
                throw ApiException.badRequest("garage_full", "Não cabem mais " + more + (moto ? " moto(s)" : " carro(s)") + " na " + garageName(garage) + ".");
        }
        charge(user, cost);
        for (OwnedCar car : cars) user.park(car, garage, g.capacity(car.isMotorcycle()));
        users.save(user);
        return cost;
    }

    /** Compra uma garagem (as iniciais vêm com a conta). */
    public void buyGarage(String userId, String garage) {
        CarCatalog.Garages g = catalog.garages();
        g.get(garage).orElseThrow(() -> ApiException.notFound("unknown_garage", "Garagem desconhecida."));
        UserAccount user = profiles.user(userId);
        if (user.getGarages().contains(garage)) throw ApiException.conflict("garage_owned", "Essa garagem já é sua.");
        charge(user, g.price());
        user.getGarages().add(garage);
        users.save(user);
    }

    /** "Garagem 2 (Salto de Pirapora)" */
    String garageName(String garage) {
        return catalog.garages().get(garage).map(g -> g.name() + " (" + MAP_NAMES.getOrDefault(g.map(), g.map()) + ")").orElse("outra garagem");
    }

    private void ownedGarage(UserAccount user, String garage) {
        if (garage == null || catalog.garages().get(garage).isEmpty())
            throw ApiException.badRequest("unknown_garage", "Garagem desconhecida.");
        if (!user.getGarages().contains(garage)) throw ApiException.badRequest("garage_not_owned", "Essa garagem não é sua.");
    }

    /**
     * Preço de pintar as peças pedidas (as que já têm a cor pedida não são cobradas). O carro inteiro
     * inclui as peças do body-kit instaladas.
     */
    public long paintCost(CarCatalog.Car car, Map<String, String> current, Map<String, String> requested, String fullColor, List<String> kit) {
        if (fullColor != null) {
            long sum = (long) (car.parts().size() + kit.stream().filter(id -> paintable(car, id)).count()) * economy.paintPartPrice();
            return Math.round(sum * (1 - economy.fullPaintDiscount()));
        }
        long changed = requested.entrySet().stream()
                .filter(e -> !e.getValue().equalsIgnoreCase(car.colorOf(e.getKey(), current)))
                .count();
        return changed * economy.paintPartPrice();
    }

    private static boolean paintable(CarCatalog.Car car, String kitId) {
        return car.kitPart(kitId).map(CarCatalog.KitPart::paintable).orElse(true);
    }

    public long paint(String userId, String carKey, Map<String, String> requested, String fullColor) {
        UserAccount user = profiles.user(userId);
        OwnedCar owned = owned(user, carKey);
        if (owned.isMotorcycle()) return paintMotorcycle(user, owned, requested, fullColor);
        CarCatalog.Car car = catalog.get(owned.getCarId());
        Map<String, String> colors = owned.getColors();
        Map<String, String> wanted = requested == null ? Map.of() : requested;
        if (fullColor != null && !PAINT.matcher(fullColor).matches()) throw ApiException.badRequest("invalid_color", "Cor inválida.");
        if (fullColor == null && wanted.isEmpty()) throw ApiException.badRequest("nothing_to_paint", "Escolha ao menos uma peça.");
        for (var e : wanted.entrySet()) {
            boolean kitPart = car.kitPart(e.getKey()).isPresent();
            if (!car.hasPart(e.getKey()) && !(kitPart && paintable(car, e.getKey()))) throw ApiException.badRequest("unknown_part", "Peça desconhecida: " + e.getKey());
            if (kitPart && !owned.getKitOwned().contains(e.getKey()))
                throw ApiException.badRequest("kit_not_owned", "Compre a peça do body-kit antes de pintar.");
            if (e.getValue() == null || !PAINT.matcher(e.getValue()).matches()) throw ApiException.badRequest("invalid_color", "Cor inválida.");
        }
        long cost = paintCost(car, colors, wanted, fullColor, owned.getKit());
        charge(user, cost);
        if (fullColor != null) {
            car.parts().forEach(p -> colors.put(p.id(), fullColor.toLowerCase()));
            owned.getKit().stream().filter(id -> paintable(car, id)).forEach(id -> colors.put(id, fullColor.toLowerCase()));
        } else wanted.forEach((part, hex) -> colors.put(part, hex.toLowerCase()));
        owned.setSkin(null);                       // a tinta nova aparece: a skin volta para o inventário
        users.save(user);
        return cost;
    }

    /** Uma moto tem uma peça só, a pintura: custa como uma peça de carro, e repetir a cor que ela já tem é de graça. */
    private long paintMotorcycle(UserAccount user, OwnedCar owned, Map<String, String> requested, String fullColor) {
        String part = MotorcycleService.PAINT_PART;
        if (fullColor == null && requested != null && !Set.of(part).containsAll(requested.keySet())) throw ApiException.badRequest("unknown_part", "A moto só tem a peça Pintura.");
        String paint = fullColor != null ? fullColor : requested == null ? null : requested.get(part);
        if (paint == null) throw ApiException.badRequest("nothing_to_paint", "Escolha a cor da moto.");
        if (!PAINT.matcher(paint).matches()) throw ApiException.badRequest("invalid_color", "Cor inválida.");
        String now = owned.getColors().getOrDefault(part, catalog.motorcycle(owned.getCarId()).orElseThrow().colors().get(0));
        long cost = paint.equalsIgnoreCase(now) ? 0 : economy.paintPartPrice();
        charge(user, cost);
        owned.getColors().put(part, paint.toLowerCase());
        users.save(user);
        return cost;
    }

    /** Preço de deixar o carro com as peças pedidas: só as que ainda não foram compradas. */
    public long bodyKitCost(CarCatalog.Car car, List<String> owned, Collection<String> wanted) {
        return wanted.stream().filter(id -> !owned.contains(id))
                .mapToLong(id -> car.kitPart(id).map(CarCatalog.KitPart::price).orElse(0)).sum();
    }

    /**
     * Body-kit: o jogador manda a lista de peças que quer instaladas. Peça nova é cobrada (uma vez só);
     * tirar (voltar para a original) e recolocar uma peça já comprada é de graça.
     */
    public long bodyKit(String userId, String carKey, List<String> installed) {
        if (installed == null) throw ApiException.badRequest("invalid_kit", "Lista de peças inválida.");
        UserAccount user = profiles.user(userId);
        OwnedCar owned = owned(user, carKey);
        CarCatalog.Car car = catalog.get(owned.getCarId());
        Set<String> wanted = new LinkedHashSet<>(installed);
        Set<String> grupos = new LinkedHashSet<>();
        for (String id : wanted) {
            if (id == null || car.kitPart(id).isEmpty()) throw ApiException.badRequest("unknown_kit_part", "Peça do body-kit desconhecida: " + id);
            for (String grupo : car.kitPart(id).get().groups()) if (!grupos.add(grupo))
                throw ApiException.badRequest("kit_conflict", "Só uma opção de " + grupo.replace('_', ' ') + " pode ficar instalada por vez.");
        }
        long cost = bodyKitCost(car, owned.getKitOwned(), wanted);
        charge(user, cost);
        for (String id : wanted) if (!owned.getKitOwned().contains(id)) owned.getKitOwned().add(id);
        owned.setKit(List.copyOf(wanted));
        users.save(user);
        return cost;
    }

    /** Na traseira: a roda original do carro (null quer dizer "igual à dianteira"). */
    static final String ORIGINAL_WHEEL = "original";

    /**
     * Rodas de cada eixo: o modelo (front null: o original; rear null: igual à dianteira) e o aro em polegadas (null: o de
     * fábrica). Cada modelo e cada aro são cobrados uma vez por carro e valem para os dois eixos; trocar entre os comprados e
     * voltar ao original é de graça. A cor do aro custa uma peça de pintura por eixo que muda; voltar à do modelo é de graça.
     * O modelo do pneu (tire e tireRear) é só visual e segue a regra dos modelos de roda.
     */
    public long wheels(String userId, String carKey, String front, String rear, Integer rimFront, Integer rimRear, String color, String colorRear,
                       String tire, String tireRear) {
        UserAccount user = profiles.user(userId);
        OwnedCar owned = owned(user, carKey);
        CarCatalog.Car car = catalog.get(owned.getCarId());
        CarCatalog.Wheel f = wheelFor(car, front), r = rear == null || rear.isBlank() ? f : wheelFor(car, rear);
        long cost = 0;
        List<String> newWheels = new ArrayList<>();
        for (CarCatalog.Wheel w : Arrays.asList(f, r)) {
            if (w == null || owned.getWheelsOwned().contains(w.id()) || newWheels.contains(w.id())) continue;
            newWheels.add(w.id());
            cost += w.price();
        }
        List<Integer> newRims = new ArrayList<>();
        for (Integer rim : Arrays.asList(rimFront, rimRear)) {
            if (rim == null) continue;
            if (!car.rims().contains(rim)) throw ApiException.badRequest("unknown_rim", "O aro " + rim + " não cabe neste carro.");
            if (owned.getRimsOwned().contains(rim) || newRims.contains(rim)) continue;
            newRims.add(rim);
            cost += catalog.rimPrice();
        }
        CarCatalog.TireLook tf = tireLookFor(car, tire), tr = tireRear == null || tireRear.isBlank() ? tf : tireLookFor(car, tireRear);
        List<String> newTires = new ArrayList<>();
        for (CarCatalog.TireLook t : Arrays.asList(tf, tr)) {
            if (t == null || owned.getTireLooksOwned().contains(t.id()) || newTires.contains(t.id())) continue;
            newTires.add(t.id());
            cost += t.price();
        }
        String cf = wheelColor(color), cr = colorRear == null || colorRear.isBlank() ? cf : wheelColor(colorRear);
        String paidFront = owned.getWheelColor(), paidRear = owned.getWheelColorRear() == null ? paidFront : wheelColor(owned.getWheelColorRear());
        if (cf != null && !cf.equals(paidFront)) cost += economy.paintPartPrice();
        if (cr != null && !cr.equals(paidRear)) cost += economy.paintPartPrice();
        charge(user, cost);
        owned.getWheelsOwned().addAll(newWheels);
        owned.getRimsOwned().addAll(newRims);
        owned.getTireLooksOwned().addAll(newTires);
        owned.setTireLooks(tf == null ? null : tf.id(), tr == tf ? null : tr == null ? ORIGINAL_WHEEL : tr.id());
        owned.setWheels(f == null ? null : f.id());
        owned.setWheelsRear(r == f ? null : r == null ? ORIGINAL_WHEEL : r.id());
        owned.setRimFront(rimFront);
        owned.setRimRear(rimRear);
        owned.setWheelColors(cf, Objects.equals(cf, cr) ? null : cr == null ? ORIGINAL_WHEEL : cr);
        users.save(user);
        return cost;
    }

    /** Cor do aro em minúsculas, ou null para a do modelo. */
    private static String wheelColor(String color) {
        if (color == null || color.isBlank() || color.equals(ORIGINAL_WHEEL)) return null;
        if (!HEX.matcher(color).matches()) throw ApiException.badRequest("invalid_color", "Cor inválida.");
        return color.toLowerCase();
    }

    /** Roda do catálogo, ou null para a original do carro. */
    private CarCatalog.Wheel wheelFor(CarCatalog.Car car, String id) {
        if (id == null || id.isBlank() || id.equals(ORIGINAL_WHEEL)) return null;
        CarCatalog.Wheel wheel = catalog.wheel(id).orElseThrow(() -> ApiException.badRequest("unknown_wheel", "Roda desconhecida: " + id));
        return car.id().equals(wheel.fromCar()) ? null : wheel;
    }

    /** Modelo de pneu do catálogo, ou null para o que vem com a roda. */
    private CarCatalog.TireLook tireLookFor(CarCatalog.Car car, String id) {
        if (id == null || id.isBlank() || id.equals(ORIGINAL_WHEEL)) return null;
        if (car.rims().isEmpty()) throw ApiException.badRequest("unknown_tire", "Este veículo não troca de modelo de pneu.");
        return catalog.tireLooks().stream().filter(t -> t.id().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.badRequest("unknown_tire", "Pneu desconhecido: " + id));
    }

    /** Custo de mudar a altura: por centímetro alterado (baixar ou erguer). */
    public long suspensionCost(CarCatalog.Car car, double from, double to) {
        double cm = Math.abs(to - from) * car.maxDropCm();
        return (long) Math.ceil(cm - 1e-9) * economy.suspensionPricePerCm();
    }

    public long suspension(String userId, String carKey, double lowering) {
        if (Double.isNaN(lowering) || lowering < 0 || lowering > 1) throw ApiException.badRequest("invalid_height", "Altura inválida.");
        UserAccount user = profiles.user(userId);
        OwnedCar owned = owned(user, carKey);
        CarCatalog.Car car = catalog.get(owned.getCarId());
        long cost = suspensionCost(car, owned.getLowering(), lowering);
        charge(user, cost);
        owned.setLowering(lowering);
        users.save(user);
        return cost;
    }

    /** Neon inferior: estado e cor são visuais gratuitos e persistidos na conta do jogador. */
    public long neon(String userId, String carKey, boolean enabled, String color) {
        if (color == null || !HEX.matcher(color).matches())
            throw ApiException.badRequest("invalid_neon_color", "Cor do neon inválida.");
        UserAccount user = profiles.user(userId);
        OwnedCar owned = carOnly(owned(user, carKey));
        owned.setNeonEnabled(enabled);
        owned.setNeonColor(color.toLowerCase());
        users.save(user);
        return 0;
    }

    /** Pisca-pisca de Natal: gratuito como o neon; style null tira do carro. */
    public long fairyLights(String userId, String carKey, String style) {
        if (style != null && !FAIRY_LIGHTS.matcher(style).matches())
            throw ApiException.badRequest("invalid_fairy_lights", "Pisca-pisca inválido.");
        UserAccount user = profiles.user(userId);
        carOnly(owned(user, carKey)).setFairyLights(style);
        users.save(user);
        return 0;
    }

    private static OwnedCar owned(UserAccount user, String carKey) {
        return user.car(carKey).orElseThrow(() -> ApiException.badRequest("not_owned", "Você não tem esse carro."));
    }

    /** Neon, skins, peças: coisas que as motos não têm (a oficina só as pinta). */
    public static OwnedCar carOnly(OwnedCar owned) {
        if (owned.isMotorcycle()) throw ApiException.badRequest("car_only", "Isso só vale para carros.");
        return owned;
    }

    public static void charge(UserAccount user, long cost) {
        if (cost <= 0) return;
        if (user.getCoins() < cost)
            throw ApiException.badRequest("insufficient_coins", "Moedas insuficientes: faltam " + (cost - user.getCoins()) + ".");
        user.setCoins(user.getCoins() - cost);
    }
}
