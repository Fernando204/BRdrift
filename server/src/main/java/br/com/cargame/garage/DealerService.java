package br.com.cargame.garage;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.config.GameProperties;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.function.LongSupplier;
import org.springframework.stereotype.Service;

/**
 * Concessionária (a loja de carros da cidade): uma vitrine com alguns carros de modelo e cor sorteados, igual
 * para todos os jogadores e trocada a cada dia do jogo (o ciclo de dia e noite do modo online). O sorteio usa só
 * a semente do catálogo e o número do dia, então qualquer servidor chega na mesma vitrine sem guardar nada.
 * Depois das vagas sorteadas ficam os carros fixos (catalog.json, dealer.permanent: o caminhão), que estão sempre
 * à venda, de fábrica e pelo preço de tabela, sem o limite de uma compra por dia.
 *
 * Raridade: cada modelo tem um peso (catalog.json, dealer.rarities): os comuns (Gol, Chevette, Saveiro) aparecem
 * muito mais que os raros (os Mustangs e o Porsche). Alguns carros vêm tunados (rodas, rebaixamento e, às vezes,
 * body-kit, turbo, nitro e neon), mais caros. Cada jogador compra cada carro da vitrine uma vez por dia e escolhe
 * a garagem para onde ele vai (precisa de vaga).
 */
@Service
public class DealerService {
    private final UserAccountRepository users;
    private final CarCatalog catalog;
    private final ProfileService profiles;
    private final GameProperties.Economy economy;
    /** Relógio (ms): o do sistema, o mesmo que vai para o jogo no welcome da sala (os testes trocam). */
    LongSupplier clock = System::currentTimeMillis;

    public DealerService(UserAccountRepository users, CarCatalog catalog, ProfileService profiles, GameProperties props) {
        this.users = users;
        this.catalog = catalog;
        this.profiles = profiles;
        this.economy = props.economy();
    }

    /**
     * Carro da vitrine. slot: posição na vitrine (0..); carId: modelo; rarity/rarityName: faixa de raridade;
     * color: cor do carro inteiro; tuned: veio preparado; mods: o que tem de diferente (texto); price: preço;
     * look: aparência completa (a mesma do perfil), para o jogo desenhar o carro exposto.
     */
    public record Offer(int slot, String carId, String name, String rarity, String rarityName, String color, boolean tuned,
                        List<String> mods, long price, ProfileService.Look look) {}

    /** Vitrine de um dia: começa em startsAt e troca em endsAt (relógio do servidor, ms). */
    public record Stock(long cycle, long startsAt, long endsAt, List<Offer> cars) {}

    /** O que o jogo recebe: a vitrine de hoje, a hora do servidor e os carros que este jogador já comprou hoje. */
    public record StockView(long cycle, long startsAt, long endsAt, long now, List<Offer> cars, List<Integer> bought) {}

    public record Purchase(String carKey, long price) {}

    public long cycleAt(long now) {
        CarCatalog.Dealer d = catalog.dealer();
        return Math.floorDiv(now - d.offsetMs(), d.cycleMs());
    }

    public Stock current() {
        return stock(cycleAt(clock.getAsLong()));
    }

    public StockView view(String userId) {
        long now = clock.getAsLong();
        Stock s = stock(cycleAt(now));
        UserAccount user = profiles.user(userId);
        List<Integer> bought = user.getDealerCycle() == s.cycle() ? List.copyOf(user.getDealerBought()) : List.of();
        return new StockView(s.cycle(), s.startsAt(), s.endsAt(), now, s.cars(), bought);
    }

    /**
     * Compra o carro da vaga slot da vitrine do dia cycle e o guarda na garagem pedida. O dia tem de ser o de agora
     * (a vitrine pode ter trocado enquanto o jogador olhava).
     */
    public Purchase buy(String userId, long cycle, int slot, String garage) {
        Stock s = current();
        if (cycle != s.cycle()) throw ApiException.conflict("stock_changed", "A vitrine mudou: veja os carros novos.");
        if (slot < 0 || slot >= s.cars().size()) throw ApiException.notFound("unknown_offer", "Esse carro não está na vitrine.");
        Offer offer = s.cars().get(slot);
        CarCatalog.Garages g = catalog.garages();
        if (garage == null || g.get(garage).isEmpty()) throw ApiException.badRequest("unknown_garage", "Escolha uma garagem.");
        UserAccount user = profiles.user(userId);
        if (user.getCars().isEmpty()) throw ApiException.badRequest("starter_first", "Escolha o carro inicial primeiro.");
        if (!user.getGarages().contains(garage)) throw ApiException.badRequest("garage_not_owned", "Essa garagem não é sua.");
        if (user.carsIn(garage) >= g.capacity())
            throw ApiException.badRequest("garage_full", "As vagas de carro dessa garagem estão ocupadas: escolha outra ou compre mais uma garagem.");
        if (user.getDealerCycle() != cycle) {
            user.setDealerCycle(cycle);
            user.getDealerBought().clear();
        }
        boolean permanent = slot >= catalog.dealer().slots();
        if (!permanent && user.getDealerBought().contains(slot)) throw ApiException.conflict("already_bought", "Você já comprou esse carro hoje.");
        GarageService.charge(user, offer.price());
        OwnedCar car = new OwnedCar(ProfileService.newCarId(user), offer.carId(), null);
        user.park(car, garage, g.capacity(false));
        ProfileService.Look l = offer.look();
        car.setColors(l.colors());
        car.setLowering(l.lowering());
        car.setKit(l.kit());
        car.getKitOwned().addAll(l.kitOwned());
        car.setWheels(l.wheels());
        car.getWheelsOwned().addAll(l.wheelsOwned());
        car.setTurbo(l.turbo());
        car.setTurboOwned(l.turboOwned());
        car.setNitroKit(l.nitroKit());
        if (l.nitroKit()) car.setNitro(l.nitro());
        car.setNeonEnabled(l.neonEnabled());
        car.setNeonColor(l.neonColor());
        user.getCars().add(car);
        if (!permanent) user.getDealerBought().add(slot);
        users.save(user);
        return new Purchase(car.getId(), offer.price());
    }

    // ------------------------------------------------------------------ sorteio da vitrine
    /** Vitrine do dia cycle (pura: mesma semente e mesmo dia, mesma vitrine). */
    public Stock stock(long cycle) {
        CarCatalog.Dealer d = catalog.dealer();
        SplittableRandom rnd = new SplittableRandom(d.seed() * 0x9E3779B97F4A7C15L + cycle * 0xBF58476D1CE4E5B9L);
        Map<String, Integer> perModel = new HashMap<>();
        Set<String> combos = new HashSet<>();
        List<Offer> offers = new ArrayList<>();
        for (int slot = 0; slot < d.slots(); slot++) {
            String model = pickModel(rnd, d, perModel);
            perModel.merge(model, 1, Integer::sum);
            String color = d.colors().get(rnd.nextInt(d.colors().size()));
            for (int k = 0; k < d.colors().size() && !combos.add(model + color); k++)
                color = d.colors().get((d.colors().indexOf(color) + 1) % d.colors().size());
            boolean tuned = rnd.nextDouble() < d.tunedChance();
            offers.add(offer(rnd, d, slot, catalog.get(model), color, tuned));
        }
        for (String id : d.permanent()) {
            CarCatalog.Car car = catalog.get(id);
            Offer o = offer(rnd, d, offers.size(), car, car.defaultColor(), false);
            offers.add(new Offer(o.slot(), o.carId(), o.name(), "fixo", "Sempre à venda", o.color(), false, List.of(), car.price(), o.look()));
        }
        long start = cycle * d.cycleMs() + d.offsetMs();
        return new Stock(cycle, start, start + d.cycleMs(), List.copyOf(offers));
    }

    private static String pickModel(SplittableRandom rnd, CarCatalog.Dealer d, Map<String, Integer> perModel) {
        Map<String, Double> weights = new LinkedHashMap<>();
        for (CarCatalog.Rarity r : d.rarities())
            r.cars().forEach((id, w) -> { if (perModel.getOrDefault(id, 0) < d.maxSameModel() && w > 0) weights.put(id, w); });
        if (weights.isEmpty()) for (CarCatalog.Rarity r : d.rarities()) weights.putAll(r.cars());
        double total = weights.values().stream().mapToDouble(Double::doubleValue).sum(), x = rnd.nextDouble() * total;
        String last = null;
        for (var e : weights.entrySet()) {
            last = e.getKey();
            if ((x -= e.getValue()) < 0) return last;
        }
        return last;
    }

    private Offer offer(SplittableRandom rnd, CarCatalog.Dealer d, int slot, CarCatalog.Car car, String color, boolean tuned) {
        Map<String, String> colors = new LinkedHashMap<>();
        for (CarCatalog.Part p : car.parts()) colors.put(p.id(), color);
        List<String> mods = new ArrayList<>(), kit = new ArrayList<>();
        String wheels = null;
        double lowering = 0;
        int turbo = 0;
        boolean nitroKit = false, neon = false;
        double nitro = 0;
        String neonColor = "#2563eb";
        long value = 0;
        CarCatalog.Performance perf = catalog.performance();
        if (tuned) {
            // sempre rodas e rebaixamento; o resto é sorteado
            List<CarCatalog.Wheel> options = catalog.wheels().stream().filter(w -> !car.id().equals(w.fromCar())).toList();
            CarCatalog.Wheel w = options.get(rnd.nextInt(options.size()));
            wheels = w.id();
            value += w.price();
            mods.add("Rodas " + w.name());
            lowering = Math.round((0.45 + rnd.nextDouble() * 0.55) * 20) / 20.0;
            long cm = Math.round(lowering * car.maxDropCm());
            value += cm * economy.suspensionPricePerCm();
            mods.add("Rebaixado " + cm + " cm");
            Set<String> groups = new HashSet<>();
            for (CarCatalog.KitPart k : car.bodyKit()) {
                if (rnd.nextDouble() >= 0.5 || k.groups().stream().anyMatch(groups::contains)) continue;
                groups.addAll(k.groups());
                kit.add(k.id());
                value += k.price();
                mods.add(k.name());
            }
            if (rnd.nextDouble() < 0.55) {
                turbo = 1 + rnd.nextInt(perf.maxTurboLevel());
                value += perf.turboPrice(turbo);
                mods.add(perf.turboLevel(turbo).map(CarCatalog.TurboLevel::name).orElse("Turbo"));
            }
            if (rnd.nextDouble() < 0.35) {
                nitroKit = true;
                nitro = car.nitro().tankKg();
                value += perf.nitroKit().price() + perf.tankPrice(car);
                mods.add("Kit de nitro (cilindro cheio)");
            }
            if (rnd.nextDouble() < 0.4) {
                neon = true;
                neonColor = d.neonColors().get(rnd.nextInt(d.neonColors().size()));
                mods.add("Neon");
            }
        }
        double spread = (rnd.nextDouble() * 2 - 1) * d.priceSpread();
        long price = Math.round(car.price() * (1 + spread) / 10.0) * 10;
        if (tuned) price = Math.round((price + value * d.tunedValueFactor()) / 50.0) * 50;
        CarCatalog.Rarity rarity = d.rarityOf(car.id()).orElse(new CarCatalog.Rarity("comum", "Comum", Map.of()));
        ProfileService.Look look = new ProfileService.Look(null, car.id(), null, null, colors, lowering, List.copyOf(kit), List.copyOf(kit),
                wheels, wheels == null ? List.of() : List.of(wheels), turbo, turbo, nitroKit, nitro, Map.of(), Map.of(), null,
                neon, neonColor, 0, 0, null, List.of(), null, null, null, List.of(), null, null, null, null, List.of(), null, null);
        return new Offer(slot, car.id(), car.name(), rarity.id(), rarity.name(), color, tuned, List.copyOf(mods), price, look);
    }
}
