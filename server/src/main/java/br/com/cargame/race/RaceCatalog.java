package br.com.cargame.race;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Percursos das corridas de rua (races.json, gerado por tools/gerar_corridas.mjs a partir das ruas do mapa). O servidor
 * não carrega o mapa: confere a corrida pelos checkpoints e usa o tempo de referência de cada carro (o mesmo cálculo
 * que o jogo faz) para o ritmo dos pilotos NPC e para recusar tempos impossíveis.
 */
@Component
public class RaceCatalog {
    /** Modo das corridas entre amigos (CircuitCatalog): sem NPCs, sem prêmio e sem recorde. */
    public static final String FRIENDS = "friends";

    /**
     * checkpoints: [x, z, raio] de uma volta (o último é a chegada da volta); par: segundos de referência de cada carro,
     * saindo parado da linha; prize: moedas do 1º, 2º e 3º lugares (ou do ouro, da prata e do bronze).
     * mode: "race" (NPCs completam o grid, prêmio pela colocação), "timeattack" (sem NPCs, medalha pelo tempo:
     * medals = múltiplos do tempo de referência do carro) ou "drift" (sem NPCs, medalha pelos pontos: medals = pontos
     * do ouro, da prata e do bronze).
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Race(String id, String map, String name, String kind, String mode, int laps, double lap, double length, int[] prize,
                       double[] start, double[][] checkpoints, Map<String, Double> par, double[] medals) {
        public Race {
            if (mode == null) mode = "race";
        }

        public boolean friends() { return FRIENDS.equals(mode); }
        public boolean npcs() { return "race".equals(mode); }
        public boolean drift() { return "drift".equals(mode); }

        /** Medalha (1 ouro, 2 prata, 3 bronze, 0 nenhuma) pelo tempo (time attack) ou pelos pontos (drift). */
        public int medal(String carId, long ms, long score) {
            if (medals == null) return 0;
            for (int i = 0; i < medals.length; i++) {
                boolean ok = drift() ? score >= medals[i] : ms <= parFor(carId) * medals[i] * 1000;
                if (ok) return i + 1;
            }
            return 0;
        }

        /** Tempo de referência (s) do carro; carro desconhecido: o do mais lento. */
        public double parFor(String carId) {
            Double v = carId == null ? null : par.get(carId);
            return v != null ? v : par.values().stream().mapToDouble(Double::doubleValue).max().orElse(120);
        }

        public int totalCheckpoints() { return checkpoints.length * laps; }

        public int prizeFor(int place) { return place >= 1 && place <= prize.length ? prize[place - 1] : 0; }
    }

    private final Map<String, Race> races = new LinkedHashMap<>();
    private final CarClasses classes;

    @Autowired
    public RaceCatalog(ObjectMapper json) throws IOException {
        classes = CarClasses.load(json);
        try (InputStream in = new ClassPathResource("races.json").getInputStream()) {
            for (Race r : json.readValue(in, Race[].class)) races.put(r.id(), r);
        }
    }

    /** Para testes: percursos fornecidos. */
    public RaceCatalog(List<Race> list) {
        classes = CarClasses.load(new ObjectMapper());
        for (Race r : list) races.put(r.id(), r);
    }

    /** Classificação dos carros (nota e classe). */
    public CarClasses classes() { return classes; }

    public Optional<Race> find(String id) { return Optional.ofNullable(id == null ? null : races.get(id)); }

    public List<Race> all() { return List.copyOf(races.values()); }
}
