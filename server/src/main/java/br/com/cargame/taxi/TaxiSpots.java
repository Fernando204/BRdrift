package br.com.cargame.taxi;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Catálogo de pontos de embarque e destino de cada cidade do jogo (calçadas espalhadas, postos, boate e centro),
 * gerado dos mapas por tools/gerar_pontos_taxi.mjs. O servidor sorteia os passageiros daqui.
 */
@Component
public class TaxiSpots {
    /** x, z: onde a pessoa fica (calçada); f: direção do olhar (para a rua); rx, rz: onde o carro para na rua. */
    public record Spot(int id, String kind, double x, double z, double f, double rx, double rz, String street) {}

    /** Mapa em que o catálogo avulso (testes) vale. */
    public static final String DEFAULT_MAP = "salto";

    private final Map<String, List<Spot>> spots;

    @Autowired
    public TaxiSpots(ObjectMapper json) throws IOException {
        try (InputStream in = new ClassPathResource("taxi-spots.json").getInputStream()) {
            Map<String, Spot[]> raw = json.readValue(in, json.getTypeFactory().constructMapType(Map.class, String.class, Spot[].class));
            spots = raw.entrySet().stream().collect(java.util.stream.Collectors.toUnmodifiableMap(Map.Entry::getKey, e -> List.of(e.getValue())));
        }
    }

    /** Para testes: catálogo fornecido. */
    public TaxiSpots(List<Spot> spots) {
        this.spots = Map.of(DEFAULT_MAP, List.copyOf(spots));
    }

    /** O táxi atende neste mapa (tem pontos catalogados)? */
    public boolean serves(String map) { return map != null && spots.containsKey(map); }

    /** Para testes: catálogo de vários mapas. */
    public TaxiSpots(Map<String, List<Spot>> spots) {
        this.spots = Map.copyOf(spots);
    }

    public List<Spot> all(String map) { return spots.getOrDefault(map, List.of()); }

    public java.util.Set<String> maps() { return spots.keySet(); }

    /** Rua do ponto do catálogo mais próximo (nome do destino de um pedido de jogador). */
    public String streetNear(String map, double x, double z) {
        Spot best = null;
        double bestD = Double.MAX_VALUE;
        for (Spot s : all(map)) {
            double d = Math.hypot(s.x() - x, s.z() - z);
            if (d < bestD) { bestD = d; best = s; }
        }
        return best == null ? "Destino" : best.street();
    }
}
