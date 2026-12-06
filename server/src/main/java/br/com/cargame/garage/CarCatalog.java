package br.com.cargame.garage;

import br.com.cargame.common.ApiException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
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
     * (a cor fica em colors com o id da peça); sem cor própria, usa a cor da peça paintFrom.
     * group (opcional): peças do mesmo grupo são opções da mesma coisa (dois aerofólios, por exemplo) e só uma
     * delas fica instalada por vez.
     */
    public record KitPart(String id, String name, int price, String paintFrom, String group) {}
    /**
     * starter: pode ser escolhido de graça no primeiro acesso (os outros só na loja); tankLiters: tanque do carro real;
     * bodyKit: peças à venda para o carro (os ids são os de bodyKit em vehicles.config.js).
     */
    public record Car(String id, String name, int price, boolean starter, String defaultColor, int maxDropCm, double tankLiters,
                      NitroSpec nitro, List<Part> parts, List<KitPart> bodyKit) {
        public Car {
            bodyKit = bodyKit == null ? List.of() : List.copyOf(bodyKit);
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
     * Roda à venda para qualquer carro (modelo em assets/models/wheels/rodas.glb, nó "Roda_<id>"); fromCar: é a
     * roda original desse carro (para ele não está à venda: é a "Original").
     */
    public record Wheel(String id, String name, int price, String fromCar) {}
    /**
     * Nitro de cada carro: tamanho do cilindro (kg) e vazão com o botão apertado (kg/s). Os mesmos números
     * estão em config.tuning.nitro de vehicles.config.js (o jogo prevê o consumo; quem manda é o servidor).
     */
    public record NitroSpec(double tankKg, double flowKgS) {}
    /** Nível do turbo à venda (1 básico, 2 intermediário, 3 avançado); price: preço total do nível. */
    public record TurboLevel(int level, String name, int price, String description) {}
    public record Item(String name, int price, String description) {}
    public record Tank(String name, int pricePerKg, String description) {}
    /** Peças de desempenho (oficina): turbo, kit de nitro e cilindros. */
    public record Performance(List<TurboLevel> turbo, Item nitroKit, Tank nitroTank) {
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
    private record File(List<Car> cars, List<Wheel> wheels, Performance performance) {}

    private final Map<String, Car> cars = new LinkedHashMap<>();
    private final Map<String, Wheel> wheels = new LinkedHashMap<>();
    private final Performance performance;

    public CarCatalog(ObjectMapper json) throws IOException {
        try (InputStream in = getClass().getResourceAsStream("/catalog.json")) {
            File file = json.readValue(in, File.class);
            for (Car car : file.cars()) cars.put(car.id(), car);
            if (file.wheels() != null) for (Wheel w : file.wheels()) wheels.put(w.id(), w);
            performance = file.performance();
        }
    }

    public Performance performance() { return performance; }

    public List<Car> all() { return List.copyOf(cars.values()); }

    public List<Wheel> wheels() { return List.copyOf(wheels.values()); }

    public Optional<Wheel> wheel(String id) { return Optional.ofNullable(id == null ? null : wheels.get(id)); }

    public Car get(String carId) {
        Car car = carId == null ? null : cars.get(carId);
        if (car == null) throw ApiException.notFound("unknown_car", "Carro desconhecido.");
        return car;
    }
}
