package br.com.cargame.taxi;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Catálogo de pontos de embarque e destino de Salto de Pirapora (calçadas espalhadas, postos, boate e centro),
 * gerado do mapa por tools/gerar_pontos_taxi.mjs. O servidor sorteia os passageiros daqui.
 */
@Component
public class TaxiSpots {
    /** x, z: onde a pessoa fica (calçada); f: direção do olhar (para a rua); rx, rz: onde o carro para na rua. */
    public record Spot(int id, String kind, double x, double z, double f, double rx, double rz, String street) {}

    private final List<Spot> spots;

    @Autowired
    public TaxiSpots(ObjectMapper json) throws IOException {
        try (InputStream in = new ClassPathResource("taxi-spots.json").getInputStream()) {
            spots = List.of(json.readValue(in, Spot[].class));
        }
    }

    /** Para testes: catálogo fornecido. */
    public TaxiSpots(List<Spot> spots) {
        this.spots = List.copyOf(spots);
    }

    public List<Spot> all() { return spots; }

    /** Rua do ponto do catálogo mais próximo (nome do destino de um pedido de jogador). */
    public String streetNear(double x, double z) {
        Spot best = null;
        double bestD = Double.MAX_VALUE;
        for (Spot s : spots) {
            double d = Math.hypot(s.x() - x, s.z() - z);
            if (d < bestD) { bestD = d; best = s; }
        }
        return best == null ? "Destino" : best.street();
    }
}
