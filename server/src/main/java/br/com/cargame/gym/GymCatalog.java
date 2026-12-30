package br.com.cargame.gym;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Exercícios, aparelhos e cidades com academia (gym.json, gerado de src/environment/gym por tools/gerar_academia.mjs). */
@Component
public class GymCatalog {
    /** Mapa de quem está dentro da academia de uma cidade (na sala, os outros mapas são os da rua). */
    public static final String MAP = "academia_";

    /** cycle: s por repetição; cap: repetições de uma série; maxSeconds: limite de cardio e da barra; enter: s até começar a contar. */
    public record Exercise(String id, String name, String group, double cycle, int cap, int maxSeconds, double speed, double enter) {
        public boolean bar() { return "barra".equals(id); }
        public boolean cardio() { return speed > 0; }

        /** Repetições possíveis em `ms` de exercício (0 em cardio e na barra, que tem o próprio modelo). */
        public int repsAt(long ms) { return bar() || cardio() || ms <= 0 ? 0 : (int) Math.min(cap, Math.floor(ms / 1000.0 / cycle + 1e-9)); }

        public double metersAt(long ms) {
            if (!cardio() || ms <= 0) return 0;
            double s = Math.min(ms / 1000.0, maxSeconds), t = Math.min(s, 3);
            return speed * (t * t / 6 + Math.max(0, s - 3));
        }

        public long seriesMs() { return Math.round((maxSeconds > 0 ? maxSeconds : cap * cycle) * 1000); }
    }

    private final Map<String, Exercise> exercises = new LinkedHashMap<>();
    private final Map<String, String> stations = new LinkedHashMap<>();
    private final Set<String> cities = new LinkedHashSet<>();

    public GymCatalog(ObjectMapper json) throws IOException {
        JsonNode root;
        try (var in = new ClassPathResource("gym.json").getInputStream()) {
            root = json.readTree(in);
        }
        for (JsonNode e : root.path("exercises")) {
            exercises.put(e.path("id").asText(), new Exercise(e.path("id").asText(), e.path("name").asText(), e.path("group").asText(),
                    e.path("cycle").asDouble(), e.path("cap").asInt(), e.path("maxSeconds").asInt(), e.path("speed").asDouble(), e.path("enter").asDouble()));
        }
        root.path("stations").fields().forEachRemaining(s -> stations.put(s.getKey(), s.getValue().asText()));
        for (JsonNode c : root.path("cities")) cities.add(c.asText());
    }

    public Exercise exercise(String id) { return exercises.get(id); }
    public Map<String, Exercise> exercises() { return exercises; }
    /** Exercício de um aparelho; null se o aparelho não existe. */
    public Exercise at(String station) { return exercises.get(stations.getOrDefault(station, "")); }
    public List<String> bars() { return stations.entrySet().stream().filter(e -> "barra".equals(e.getValue())).map(Map.Entry::getKey).toList(); }
    public boolean city(String id) { return cities.contains(id); }
    /** Cidade de um mapa "academia_x"; null se não é de academia. */
    public static String cityOf(String map) { return map != null && map.startsWith(MAP) ? map.substring(MAP.length()) : null; }
}
