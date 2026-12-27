package br.com.cargame.race;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Traçados das competições entre amigos (circuits.json, gerado por tools/gerar_circuitos.mjs a partir dos mapas). */
@Component
public class CircuitCatalog {
    public static final String PREFIX = "amigos-";
    public static final int MAX_LAPS = 10;

    /**
     * checkpoints: [x, z, raio] de uma volta; par: segundos da primeira volta de cada carro (saindo parado); flying: das
     * voltas seguintes; race e drift: modalidades aceitas; laps: voltas sugeridas.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Circuit(String id, String map, String name, String kind, int laps, double lap, double[] start, double[][] checkpoints,
                          Map<String, Double> par, Map<String, Double> flying, boolean race, boolean drift) {
        public boolean closed() { return "circuit".equals(kind); }

        /** O traçado como uma prova do motor das corridas de rua: sem NPCs, sem prêmio e com as voltas escolhidas. */
        public RaceCatalog.Race toRace(int laps) {
            int n = closed() ? Math.max(1, Math.min(MAX_LAPS, laps)) : 1;
            Map<String, Double> total = new LinkedHashMap<>();
            par.forEach((car, t) -> total.put(car, t + (n - 1) * flying.getOrDefault(car, t)));
            return new RaceCatalog.Race(PREFIX + id, map, name, kind, RaceCatalog.FRIENDS, n, lap, lap * n, new int[0], start, checkpoints, total, null);
        }
    }

    private final Map<String, Circuit> circuits = new LinkedHashMap<>();

    public CircuitCatalog(ObjectMapper json) throws IOException {
        try (InputStream in = new ClassPathResource("circuits.json").getInputStream()) {
            for (Circuit c : json.readValue(in, Circuit[].class)) circuits.put(c.id(), c);
        }
    }

    public Optional<Circuit> find(String id) { return Optional.ofNullable(id == null ? null : circuits.get(id)); }
    public List<Circuit> all() { return List.copyOf(circuits.values()); }
}
