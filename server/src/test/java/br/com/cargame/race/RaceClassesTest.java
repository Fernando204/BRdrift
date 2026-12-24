package br.com.cargame.race;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

/** Classificação dos carros: a mesma conta do jogo (exemplos gravados pelo gerador) e o ritmo dos rivais por classe. */
class RaceClassesTest {
    static final ObjectMapper JSON = new ObjectMapper();
    final CarClasses classes = CarClasses.load(JSON);

    @Test
    void notasIguaisAsDoJogo() throws Exception {
        JsonNode examples = JSON.readTree(new ClassPathResource("classes.json").getInputStream()).path("examples");
        assertTrue(examples.size() >= 50);
        for (JsonNode x : examples) {
            Map<String, Integer> parts = new HashMap<>();
            x.path("parts").fields().forEachRemaining(p -> parts.put(p.getKey(), p.getValue().asInt()));
            assertEquals(x.path("note").asInt(), classes.note(x.path("carId").asText(), x.path("engine").asText(null), x.path("turbo").asInt(),
                    parts, x.path("nitroKit").asBoolean(), x.path("thrusters").asInt()), x.toString());
        }
    }

    @Test
    void classesDeFabricaERivais() {
        assertEquals("D", classes.classOf(classes.stockNote("chevette")));
        assertEquals("C", classes.classOf(classes.stockNote("civic")));
        assertEquals("B", classes.classOf(classes.stockNote("golf_gti")));
        assertEquals("A", classes.classOf(classes.stockNote("porsche")));
        for (int rank = 0; rank < 5; rank++) {
            List<String> cars = classes.rivalCars(rank);
            assertTrue(cars.size() >= 3 && !cars.contains("actros"), rank + ": " + cars);
        }
    }

    @Test
    void ritmoDosRivaisAcompanhaOCarro() throws Exception {
        for (RaceCatalog.Race r : new RaceCatalog(JSON).all()) {
            int stock = classes.stockNote("golf_gti");
            assertEquals(r.parFor("golf_gti"), classes.parForNote(r, "golf_gti", stock), 1e-6);
            assertTrue(classes.parForNote(r, "golf_gti", 750) < r.parFor("golf_gti"), r.id() + ": carro preparado, rivais mais rápidos");
            assertEquals(1, classes.rivalPar(r, "golf_gti", stock) / r.parFor("golf_gti"), 0.05, r.id());
        }
    }
}
