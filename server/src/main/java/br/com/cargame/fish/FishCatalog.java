package br.com.cargame.fish;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.random.RandomGenerator;
import org.springframework.stereotype.Component;

/**
 * Peixes do mar e dos lagos (lista "fish" de catalog.json; fresh: água doce). O sorteio depende de quão longe da
 * margem a boia está: perto da praia saem sardinhas e tainhas; mar adentro, bonitos, garoupas e dourados.
 */
@Component
public class FishCatalog {
    /**
     * minKg/maxKg: peso possível; pricePerKg: moedas por kg na peixaria; rarity: peso no sorteio;
     * minDistance: metros de mar a partir da areia para aparecer; fight: força na briga (usada pelo jogo); fresh: peixe de lago.
     */
    public record Species(String id, String name, double minKg, double maxKg, double pricePerKg, double rarity,
                          double minDistance, double fight, boolean fresh) {
        /** Quanto a peixaria paga por um peixe deste peso (pelo menos 1 moeda). */
        public long price(double kg) {
            return Math.max(1, Math.round(kg * pricePerKg));
        }
    }

    /** Peixe sorteado: espécie e peso (kg, com 2 casas). */
    public record Roll(Species species, double weightKg) {}

    private record File(List<Species> fish) {}

    private final Map<String, Species> species = new LinkedHashMap<>();

    public FishCatalog(ObjectMapper json) throws IOException {
        try (InputStream in = getClass().getResourceAsStream("/catalog.json")) {
            File file = json.readValue(in, File.class);
            if (file.fish() != null) for (Species s : file.fish()) species.put(s.id(), s);
        }
    }

    public List<Species> all() { return List.copyOf(species.values()); }

    public Optional<Species> get(String id) { return Optional.ofNullable(id == null ? null : species.get(id)); }

    /**
     * Sorteio (a mesma regra do jogo no treino solo, src/systems/FishRules.js): entre as espécies que
     * aparecem a essa distância da areia, pela raridade; o peso puxa para os menores (u^2,2).
     */
    public Roll roll(double distance, boolean fresh, RandomGenerator random) {
        List<Species> water = species.values().stream().filter(s -> s.fresh() == fresh).toList();
        List<Species> here = water.stream().filter(s -> s.minDistance() <= distance).toList();
        if (here.isEmpty()) here = water;
        double total = here.stream().mapToDouble(Species::rarity).sum(), pick = random.nextDouble() * total;
        Species chosen = here.get(here.size() - 1);
        for (Species s : here) {
            pick -= s.rarity();
            if (pick < 0) { chosen = s; break; }
        }
        double kg = chosen.minKg() + (chosen.maxKg() - chosen.minKg()) * Math.pow(random.nextDouble(), 2.2);
        return new Roll(chosen, Math.round(kg * 100) / 100.0);
    }
}
