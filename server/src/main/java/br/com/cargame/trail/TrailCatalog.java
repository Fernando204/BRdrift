package br.com.cargame.trail;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Optional;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Trilha do Guru do Drift (drift-trail.json, gerado por tools/gerar_trilha.mjs; o jogo lê a mesma lista). */
@Component
public class TrailCatalog {
    public record Drifts(int n, int min) {}
    public record Angle(double deg, double secs) {}
    public record Speed(double kmh, double secs) {}

    /** Exigências de um nível: points sempre; as outras, quando não são nulas. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Goals(long points, Long single, Double combo, Drifts drifts, Double hold, Angle angle, Speed speed, Boolean clean) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Level(int n, String name, String arena, int time, Goals goals, long reward) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Skin(String id, int level, String name) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record Data(int milestone, List<Skin> skins, List<Level> levels) {}

    private final Data data;

    public TrailCatalog(ObjectMapper json) throws IOException {
        try (InputStream in = new ClassPathResource("drift-trail.json").getInputStream()) {
            data = json.readValue(in, Data.class);
        }
    }

    public int size() { return data.levels().size(); }

    public Optional<Level> level(int n) {
        return n >= 1 && n <= size() ? Optional.of(data.levels().get(n - 1)) : Optional.empty();
    }

    /** Skin exclusiva entregue ao concluir o nível n. */
    public Optional<Skin> skinAt(int n) {
        return data.skins().stream().filter(s -> s.level() == n).findFirst();
    }
}
