package br.com.cargame.garage;

import br.com.cargame.common.ApiException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Component;

/**
 * Carros à venda e suas peças pintáveis (catalog.json). Os ids das peças são os nomes dos objetos
 * no modelo 3D (os mesmos de customizableParts em src/vehicles/vehicles.config.js).
 */
@Component
public class CarCatalog {
    public record Part(String id, String name, String defaultColor) {}
    /**
     * Peça do body-kit: comprada uma vez, depois pode ser tirada e recolocada de graça. Pode ser pintada
     * (a cor fica em colors com o id da peça); sem cor própria, usa a cor da peça paintFrom. Sem paintFrom, a peça é toda
     * preta (a persiana) e não se pinta.
     * group (opcional): peças do mesmo grupo são opções da mesma coisa (dois aerofólios, por exemplo) e só uma
     * delas fica instalada por vez. Uma peça que ocupa mais de um lugar traz os grupos separados por espaço (o par de saias
     * ocupa os dois lados e conflita com cada saia avulsa).
     */
    public record KitPart(String id, String name, int price, String paintFrom, String group) {
        public List<String> groups() { return group == null ? List.of() : List.of(group.split(" ")); }
        public boolean paintable() { return paintFrom != null; }
    }
    /**
     * starter: pode ser escolhido de graça no primeiro acesso (os outros só na concessionária); tankLiters: tanque do carro real;
     * bodyKit: peças à venda para o carro (os ids são os de bodyKit em vehicles.config.js); engine: id do motor original
     * (null: o diesel do caminhão, sem motor modelado); engineBay: maior porte de motor que cabe no cofre sem adaptação
     * (os mesmos de config.engineBay.size em vehicles.config.js); rims: aros (polegadas) que cabem no carro (os de
     * config.wheelSize.tires; vazio: não troca de aro).
     */
    public record Car(String id, String name, int price, boolean starter, String defaultColor, int maxDropCm, double tankLiters,
                      NitroSpec nitro, List<Part> parts, List<KitPart> bodyKit, String engine, int engineBay, List<Integer> rims) {
        public Car {
            bodyKit = bodyKit == null ? List.of() : List.copyOf(bodyKit);
            rims = rims == null ? List.of() : List.copyOf(rims);
            if (nitro == null) throw new IllegalStateException("Carro sem dados do nitro no catálogo: " + id);
        }
        public Optional<KitPart> kitPart(String id) {
            return bodyKit.stream().filter(k -> k.id().equals(id)).findFirst();
        }
        public String defaultColorOf(String partId) {
            return parts.stream().filter(p -> p.id().equals(partId)).findFirst()
                    .map(p -> p.defaultColor() != null ? p.defaultColor() : defaultColor).orElse(defaultColor);
        }
        /** Cor que a peça (ou peça do body-kit) tem agora, com as cores salvas do jogador. */
        public String colorOf(String id, Map<String, String> colors) {
            String saved = colors.get(id);
            if (saved != null) return saved;
            return kitPart(id).filter(k -> k.paintFrom() != null).map(k -> colorOf(k.paintFrom(), colors)).orElseGet(() -> defaultColorOf(id));
        }
        public boolean hasPart(String partId) {
            return parts.stream().anyMatch(p -> p.id().equals(partId));
        }
    }
    /**
     * Moto à venda na loja de motos (sempre, pelo preço de tabela); colors: cores que se pode escolher na compra (a
     * primeira é a de fábrica). Fora da lista de carros: concessionária e corridas não as conhecem, e a oficina só as pinta. A parte visual e a física ficam em
     * src/vehicles/motorcycles.config.js, com os mesmos ids.
     */
    public record Motorcycle(String id, String name, int price, double tankLiters, List<String> colors) {
        public Motorcycle {
            colors = colors == null ? List.of() : List.copyOf(colors);
            if (price <= 0 || tankLiters <= 0 || colors.isEmpty()) throw new IllegalStateException("Moto sem preço, tanque ou cor no catálogo: " + id);
        }
    }
    /**
     * Roda à venda para qualquer carro (modelo em assets/models/wheels/rodas.glb, nó "Roda_<id>"); fromCar: é a
     * roda original desse carro (para ele não está à venda: é a "Original").
     */
    public record Wheel(String id, String name, int price, String fromCar) {}
    /** Modelo de pneu à venda para os carros que trocam de aro: só o desenho (src/vehicles/TireDesigns.js), sem efeito na física. */
    public record TireLook(String id, String name, String about, int price) {}
    /**
     * Nitro de cada carro: tamanho do cilindro (kg) e vazão com o botão apertado (kg/s). Os mesmos números
     * estão em config.tuning.nitro de vehicles.config.js (o jogo prevê o consumo; quem manda é o servidor).
     */
    public record NitroSpec(double tankKg, double flowKgS) {}
    /** Nível do turbo à venda (1 básico, 2 intermediário, 3 avançado); price: preço total do nível. */
    public record TurboLevel(int level, String name, int price, String description) {}
    public record Item(String name, int price, String description) {}
    public record Tank(String name, int pricePerKg, String description) {}
    /**
     * Peça à venda na oficina: id da categoria (os de PART_CATEGORIES em src/vehicles/engine/Parts.js e de
     * CHASSIS_CATEGORIES em src/vehicles/ChassisParts.js, onde ficam os nomes e o efeito de cada opção) e o preço de
     * cada opção (1, 2...; a 0 é a original, de graça). scope "car": peça de chassi (freios, pneus, transmissão,
     * suspensão), vale para qualquer carro; sem scope: peça de motor (precisa de um motor modelado).
     */
    public record PartCategory(String id, List<Integer> prices, String scope) {
        public PartCategory {
            prices = prices == null ? List.of() : List.copyOf(prices);
        }
        public int options() { return prices.size(); }
        public int price(int option) { return option <= 0 ? 0 : prices.get(option - 1); }
        public boolean anyCar() { return "car".equals(scope); }
    }
    /**
     * Motor à venda na troca de motor (src/vehicles/engine/Engines.js: originais dos carros e os da biblioteca):
     * preço do motor, porte (size, para caber no cofre) e se tem turbo de fábrica (ajuste da pressão na ECU).
     */
    public record EngineSpec(String id, int price, int size, boolean turbo) {}
    /**
     * Troca de motor: a lista à venda e o custo da adaptação, uma fração do preço do motor por porte acima do que cabe
     * no cofre do carro (subchassi, coxins, reforços).
     */
    public record Engines(double adaptationFactor, List<EngineSpec> list) {
        public Engines {
            list = list == null ? List.of() : List.copyOf(list);
        }
        public Optional<EngineSpec> get(String id) {
            return list.stream().filter(e -> e.id().equals(id)).findFirst();
        }
        /** Preço de instalar o motor no carro (motor + adaptação ao cofre). */
        public long swapPrice(Car car, EngineSpec e) {
            int over = Math.max(0, e.size() - car.engineBay());
            return Math.round(e.price() * (1 + adaptationFactor * over) / 10.0) * 10;
        }
    }
    /**
     * Preparação do motor: só para os carros com motor modelado no jogo (cars; config.engine em
     * vehicles.config.js); stockTurbo: os que já vêm com turbo de fábrica; maxBoost: maior pressão que a ECU
     * programável deixa ajustar (bar, a do maior kit).
     */
    public record EngineParts(List<String> cars, List<String> stockTurbo, double maxBoost, List<PartCategory> categories) {
        public EngineParts {
            cars = cars == null ? List.of() : List.copyOf(cars);
            stockTurbo = stockTurbo == null ? List.of() : List.copyOf(stockTurbo);
            categories = categories == null ? List.of() : List.copyOf(categories);
        }
        public boolean supports(String carId) { return cars.contains(carId); }
        public Optional<PartCategory> category(String id) {
            return categories.stream().filter(c -> c.id().equals(id)).findFirst();
        }
    }
    /**
     * Ultra propulsores (turbinas a jato, src/vehicles/Thrusters.js): só para os veículos de cars (o caminhão); levels:
     * os níveis à venda (1 a 4), cada um com o preço total dele (subir paga a diferença, como o turbo).
     */
    public record Thrusters(List<String> cars, List<TurboLevel> levels) {
        public Thrusters {
            cars = cars == null ? List.of() : List.copyOf(cars);
            levels = levels == null ? List.of() : List.copyOf(levels);
        }
        public boolean supports(String carId) { return cars.contains(carId); }
        public int maxLevel() { return levels.stream().mapToInt(TurboLevel::level).max().orElse(0); }
        /** Preço acumulado até o nível (0 = sem propulsores, de graça). */
        public int price(int level) {
            return level <= 0 ? 0 : levels.stream().filter(t -> t.level() == level).findFirst().map(TurboLevel::price).orElseThrow();
        }
    }
    /** Peças de desempenho (oficina): turbo, kit de nitro, cilindros, a preparação do motor e os ultra propulsores. */
    public record Performance(List<TurboLevel> turbo, Item nitroKit, Tank nitroTank, EngineParts parts, Thrusters thrusters, Engines engines) {
        public Performance {
            if (parts == null) parts = new EngineParts(List.of(), List.of(), 0, List.of());
            if (thrusters == null) thrusters = new Thrusters(List.of(), List.of());
            if (engines == null) engines = new Engines(0, List.of());
        }
        public Optional<TurboLevel> turboLevel(int level) {
            return turbo.stream().filter(t -> t.level() == level).findFirst();
        }
        /** Preço acumulado até o nível (0 = original, de graça). */
        public int turboPrice(int level) {
            return level <= 0 ? 0 : turboLevel(level).map(TurboLevel::price).orElseThrow();
        }
        public int maxTurboLevel() {
            return turbo.stream().mapToInt(TurboLevel::level).max().orElse(0);
        }
        /** Preço de um cilindro cheio para o carro. */
        public long tankPrice(Car car) {
            return (long) Math.ceil(car.nitro().tankKg() * nitroTank.pricePerKg() - 1e-9);
        }
    }
    /** Garagem da cidade: id, mapa e nome (o prédio e o lugar ficam no jogo: src/environment/garage/GarageLayout.js). */
    public record GarageSpec(String id, String map, String name) {}

    /** Transporte entre garagens: preço por carro, na mesma cidade e para outra. */
    public record Transport(int sameCity, int otherCity) {}

    /**
     * Garagens: quantos carros (capacity) e quantas motos (motoCapacity) cabem em cada uma, em vagas separadas, preço das que não vêm com a conta e as que todo jogador ganha.
     * O máximo de carros de um jogador é capacity × número de garagens.
     */
    public record Garages(int capacity, int motoCapacity, int price, Transport transport, List<String> starting, List<GarageSpec> list) {
        public Garages {
            if (transport == null || transport.sameCity() < 0 || transport.otherCity() < 0)
                throw new IllegalStateException("catalog.json sem o preço do transporte entre garagens.");
            if (capacity <= 0 || motoCapacity <= 0) throw new IllegalStateException("catalog.json sem as vagas das garagens.");
            starting = starting == null ? List.of() : List.copyOf(starting);
            list = list == null ? List.of() : List.copyOf(list);
            for (String id : starting)
                if (list.stream().noneMatch(g -> g.id().equals(id))) throw new IllegalStateException("Garagem inicial desconhecida: " + id);
        }
        public Optional<GarageSpec> get(String id) {
            return list.stream().filter(g -> g.id().equals(id)).findFirst();
        }
        /** Vagas de carro ou de moto de cada garagem. */
        public int capacity(boolean motorcycles) { return motorcycles ? motoCapacity : capacity; }
        /** Preço de levar um carro de uma garagem para outra. */
        public int transportPrice(String from, String to) {
            String a = get(from).map(GarageSpec::map).orElse(null), b = get(to).map(GarageSpec::map).orElse(null);
            return a != null && a.equals(b) ? transport.sameCity() : transport.otherCity();
        }
    }

    /** Faixa de raridade da concessionária: nome e peso de sorteio de cada modelo (maior = aparece mais). */
    public record Rarity(String id, String name, Map<String, Double> cars) {
        public Rarity {
            // ordem do JSON preservada: o sorteio da vitrine precisa ser o mesmo em qualquer servidor
            cars = cars == null ? Map.of() : Collections.unmodifiableMap(new LinkedHashMap<>(cars));
        }
    }

    /**
     * Concessionária: a vitrine (slots carros) muda a cada dia do jogo (cycleMinutes, o mesmo ciclo de dia e noite
     * do jogo, virando às openHour horas) e é igual para todos (sorteio pela semente seed e pelo número do dia).
     * tunedChance: chance de cada carro vir tunado; priceSpread: variação do preço do dia (± fração);
     * tunedValueFactor: quanto das peças de um tunado entra no preço; colors/neonColors: cores sorteadas.
     * permanent: modelos que estão SEMPRE à venda (o caminhão): ficam nas vagas depois das sorteadas (slots, slots + 1...),
     * de fábrica, pelo preço de tabela, e podem ser comprados quantas vezes o jogador quiser (sem o limite de um por dia).
     */
    public record Dealer(int slots, int cycleMinutes, double openHour, long seed, double tunedChance, int maxSameModel,
                         double priceSpread, double tunedValueFactor, List<String> colors, List<String> neonColors,
                         List<Rarity> rarities, List<String> permanent) {
        public Dealer {
            permanent = permanent == null ? List.of() : List.copyOf(permanent);
            colors = colors == null ? List.of("#e9e9e6") : List.copyOf(colors);
            neonColors = neonColors == null ? List.of("#2563eb") : List.copyOf(neonColors);
            rarities = rarities == null ? List.of() : List.copyOf(rarities);
        }
        public long cycleMs() { return cycleMinutes * 60_000L; }
        /** Deslocamento do começo de cada dia da concessionária em relação à meia-noite do jogo. */
        public long offsetMs() { return Math.round(openHour / 24.0 * cycleMs()); }
        public Optional<Rarity> rarityOf(String carId) {
            return rarities.stream().filter(r -> r.cars().containsKey(carId)).findFirst();
        }
    }

    private record File(List<Car> cars, List<Motorcycle> motorcycles, List<Wheel> wheels, int rimPrice, List<TireLook> tireLooks, Performance performance, Garages garages, Dealer dealer) {}

    private final Map<String, Car> cars = new LinkedHashMap<>();
    private final Map<String, Motorcycle> motorcycles = new LinkedHashMap<>();
    private final Map<String, Wheel> wheels = new LinkedHashMap<>();
    private final int rimPrice;
    private final List<TireLook> tireLooks;
    private final Performance performance;
    private final Garages garages;
    private final Dealer dealer;

    public CarCatalog(ObjectMapper json) throws IOException {
        try (InputStream in = getClass().getResourceAsStream("/catalog.json")) {
            File file = json.readValue(in, File.class);
            for (Car car : file.cars()) cars.put(car.id(), car);
            if (file.motorcycles() != null) for (Motorcycle m : file.motorcycles())
                if (cars.containsKey(m.id()) || motorcycles.put(m.id(), m) != null) throw new IllegalStateException("Id de moto repetido: " + m.id());
            if (file.wheels() != null) for (Wheel w : file.wheels()) wheels.put(w.id(), w);
            rimPrice = file.rimPrice();
            tireLooks = file.tireLooks() == null ? List.of() : List.copyOf(file.tireLooks());
            performance = file.performance();
            garages = file.garages();
            dealer = file.dealer();
            if (garages == null || dealer == null) throw new IllegalStateException("catalog.json sem garagens ou concessionária.");
            for (Rarity r : dealer.rarities())
                for (String id : r.cars().keySet()) if (!cars.containsKey(id)) throw new IllegalStateException("Raridade de carro desconhecido: " + id);
            for (String id : dealer.permanent())
                if (!cars.containsKey(id)) throw new IllegalStateException("Carro fixo da concessionária desconhecido: " + id);
        }
    }

    public Performance performance() { return performance; }

    public Garages garages() { return garages; }

    public Dealer dealer() { return dealer; }

    public List<Car> all() { return List.copyOf(cars.values()); }

    public List<Motorcycle> motorcycles() { return List.copyOf(motorcycles.values()); }

    public Optional<Motorcycle> motorcycle(String id) { return Optional.ofNullable(id == null ? null : motorcycles.get(id)); }

    /** Litros do tanque de um carro ou de uma moto. */
    public double tankLiters(String id) { return motorcycle(id).map(Motorcycle::tankLiters).orElseGet(() -> get(id).tankLiters()); }

    public List<Wheel> wheels() { return List.copyOf(wheels.values()); }

    /** Preço de um aro novo com os pneus (pago uma vez por carro, vale para os dois eixos). */
    public int rimPrice() { return rimPrice; }

    public List<TireLook> tireLooks() { return tireLooks; }

    public Optional<Wheel> wheel(String id) { return Optional.ofNullable(id == null ? null : wheels.get(id)); }

    public Car get(String carId) {
        Car car = carId == null ? null : cars.get(carId);
        if (car == null && motorcycle(carId).isPresent()) throw ApiException.badRequest("car_only", "Isso só vale para carros.");
        if (car == null) throw ApiException.notFound("unknown_car", "Carro desconhecido.");
        return car;
    }
}
