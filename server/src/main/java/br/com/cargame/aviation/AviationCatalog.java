package br.com.cargame.aviation;

import br.com.cargame.common.ApiException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Aviões e hangares à venda (aviation.json). O desempenho e o modelo 3D de cada avião ficam no jogo
 * (src/aviation/aircraft.config.js), e o lugar de cada hangar, em src/environment/airport/airports.config.js: os ids são os mesmos.
 */
@Component
public class AviationCatalog {
    public record Aircraft(String id, String name, String category, int price, String about, List<String> colors) {}
    public record Hangar(String id, String map, String name, int price) {}
    /** capacity: aviões por hangar. */
    public record File(int capacity, List<Aircraft> aircraft, List<Hangar> hangars) {}

    private final File file;

    public AviationCatalog(ObjectMapper json) throws IOException {
        try (InputStream in = getClass().getResourceAsStream("/aviation.json")) {
            file = json.readValue(in, File.class);
        }
        Set<String> ids = new HashSet<>();
        for (Aircraft a : file.aircraft())
            if (!ids.add(a.id()) || a.price() <= 0 || a.colors() == null || a.colors().isEmpty()) throw new IllegalStateException("Avião inválido em aviation.json: " + a.id());
        for (Hangar h : file.hangars())
            if (!ids.add(h.id()) || h.price() <= 0) throw new IllegalStateException("Hangar inválido em aviation.json: " + h.id());
    }

    public File all() { return file; }

    public int capacity() { return file.capacity(); }

    public Aircraft aircraft(String id) {
        return file.aircraft().stream().filter(a -> a.id().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.notFound("unknown_aircraft", "Avião desconhecido."));
    }

    public Hangar hangar(String id) {
        return file.hangars().stream().filter(h -> h.id().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.notFound("unknown_hangar", "Hangar desconhecido."));
    }
}
