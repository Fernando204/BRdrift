package br.com.cargame.gym;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/** O modelo da barra em Java dá exatamente o mesmo que o do navegador (vetores de tools/gerar_academia.mjs). */
class PullupModelTest {
    @Test
    void igualAoModeloDoNavegador() throws Exception {
        JsonNode all = new ObjectMapper().readTree(getClass().getResourceAsStream("/gym-vectors.json"));
        assertTrue(all.size() > 25);
        int k = 0;
        for (JsonNode v : all) {
            PullupModel m = new PullupModel();
            for (JsonNode in : v.path("inputs")) {
                if (in.get(0).asLong() > v.path("ms").asLong()) break;
                m.advance(in.get(0).asLong());
                m.press(in.get(1).asInt() == 1);
            }
            m.advance(v.path("ms").asLong());
            String at = "vetor " + k++;
            assertEquals(v.path("reps").asInt(), m.reps, at);
            assertEquals(v.path("tick").asInt(), m.tick, at);
            assertEquals(v.path("q").asDouble(), m.q, 0.0, at);
            assertEquals(v.path("energy").asDouble(), m.energy, 0.0, at);
            assertEquals(v.path("grip").asDouble(), m.grip, 0.0, at);
            assertEquals(v.path("lastRep").asInt(), m.lastRep, at);
            assertEquals(v.path("partial").asInt(), m.partial, at);
            assertEquals(v.path("over").asBoolean(), m.over, at);
        }
    }

    @Test
    void meioMovimentoNaoConta() {
        PullupModel m = new PullupModel();
        for (int t = 0; t < 20_000; t += 800) {       // sobe até a metade, solta e puxa outra vez
            m.advance(t);
            m.press(true);
            m.advance(t + 350);
            m.press(false);
        }
        assertEquals(0, m.reps);
        assertTrue(m.partial > 5);
    }
}
