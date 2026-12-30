package br.com.cargame.mp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import br.com.cargame.common.ApiException;
import br.com.cargame.gym.GymCatalog;
import br.com.cargame.gym.GymService.Done;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** O salão da academia: contagem pelo servidor, tentativas de fraude, convites, disputas, abandono e queda. */
class GymFloorTest {
    static final ObjectMapper JSON = RoomTaxiTest.JSON;
    final Room room = new Room("r", "Teste", "salto", 12, null, null);
    AtomicLong now;
    GymFloor floor;
    List<Done> saved;
    RoomTaxiTest.Client ana, bia, caio;

    @BeforeEach
    void setUp() throws Exception {
        now = new AtomicLong(1_000_000);
        saved = new ArrayList<>();
        floor = new GymFloor("salto", new GymCatalog(JSON), JSON, now::get, (d, p) -> saved.add(d), (a, b) -> a.equals("bloqueado") || b.equals("bloqueado"));
        ana = enter("ana");
        bia = enter("bia");
        caio = enter("caio");
    }

    RoomTaxiTest.Client enter(String id) throws Exception {
        RoomTaxiTest.Client c = new RoomTaxiTest.Client(id, room);
        floor.enter(c.player);
        return c;
    }

    void send(RoomTaxiTest.Client c, String type, String body) throws Exception {
        floor.handle(c.player, type, JSON.readTree(body));
    }

    void pass(long ms) {
        for (long t = 0; t < ms; t += 100) { now.addAndGet(100); floor.tick(); }
    }

    void bar(RoomTaxiTest.Client c, String station) throws Exception {
        send(c, "gym_start", "{\"station\":\"" + station + "\"}");
        send(c, "gym_go", "{}");
    }

    /** Uma repetição completa a cada 2 s, cada toque enviado na hora em que acontece (origin: começo da contagem). */
    void pull(int reps, long origin, RoomTaxiTest.Client... who) throws Exception {
        for (int r = 0; r < reps; r++) for (int up = 1; up >= 0; up--) {
            long t = (now.get() - origin) / 10 * 10;
            for (RoomTaxiTest.Client c : who) send(c, "gym_in", "{\"k\":[[" + t + "," + up + "]]}");
            pass(1000);
        }
    }

    JsonNode match(RoomTaxiTest.Client c) { return c.last("gym_match").path("match"); }

    @Test
    void barraContaPeloModeloDoServidor() throws Exception {
        bar(ana, "barra-3");
        long begin = ana.last("gym_on").path("begin").asLong();
        assertEquals(now.get() + 2150, begin);
        now.set(begin);
        pull(4, begin, ana);
        pass(500);
        assertEquals(4, bia.last("gym_rep").path("reps").asInt());
        send(ana, "gym_stop", "{\"ms\":" + (now.get() - begin) + ",\"reps\":99}");     // o número do jogo não vale na barra
        assertEquals(1, saved.size());
        assertEquals(4, saved.get(0).reps());
        assertEquals("barra", saved.get(0).exercise());
        assertNotNull(bia.last("gym_off"));
    }

    @Test
    void toquesInventadosNaoAdiantamAContagem() throws Exception {
        bar(ana, "barra-3");
        long begin = ana.last("gym_on").path("begin").asLong();
        now.set(begin + 1000);
        // tudo de uma vez, com horas no futuro: cai tudo no instante atual
        StringBuilder k = new StringBuilder();
        for (int r = 0; r < 8; r++) k.append(r > 0 ? "," : "").append("[").append(r * 2000).append(",1],[").append(r * 2000 + 1000).append(",0]");
        send(ana, "gym_in", "{\"k\":[" + k + "]}");
        assertNotNull(ana.last("gym_sync"));
        pass(3000);
        send(ana, "gym_stop", "{\"ms\":999999,\"reps\":50}");
        assertTrue(saved.isEmpty() || saved.get(0).reps() <= 1);
        // e nada de reescrever o passado: um toque antigo entra no instante mais velho ainda aberto
        bar(bia, "barra-4");
        long b2 = bia.last("gym_on").path("begin").asLong();
        now.set(b2);
        pass(10_000);
        send(bia, "gym_in", "{\"k\":[[0,1]]}");
        assertTrue(bia.last("gym_sync").path("k").get(0).get(0).asInt() >= 9000);
    }

    @Test
    void aparelhosContamPeloRelogio() throws Exception {
        bar(ana, "supino-1");
        long begin = ana.last("gym_on").path("begin").asLong();
        now.set(begin + 9000);                                                         // 2,8 s por repetição: cabem 3
        send(ana, "gym_stop", "{\"ms\":60000,\"reps\":20}");
        assertEquals(3, saved.get(0).reps());
        bar(ana, "supino-1");
        now.set(ana.last("gym_on").path("begin").asLong() + 9000);
        send(ana, "gym_stop", "{\"ms\":9000,\"reps\":2}");
        assertEquals(2, saved.get(1).reps());
        bar(ana, "esteira-1");
        now.set(ana.last("gym_on").path("begin").asLong() + 60_000);
        send(ana, "gym_stop", "{\"ms\":60000}");
        assertEquals(170, saved.get(2).meters(), 2);
        bar(ana, "flexao-1");
        send(ana, "gym_stop", "{\"ms\":0,\"reps\":30}");                                // parou antes de começar
        assertEquals(3, saved.size());
    }

    @Test
    void umAparelhoPorPessoa() throws Exception {
        bar(ana, "barra-3");
        assertThrows(ApiException.class, () -> send(bia, "gym_start", "{\"station\":\"barra-3\"}"));
        assertThrows(ApiException.class, () -> send(bia, "gym_start", "{\"station\":\"nada\"}"));
        send(ana, "gym_stop", "{\"ms\":0}");
        send(bia, "gym_start", "{\"station\":\"barra-3\"}");
        pass(16_000);                                                                  // reservou e não subiu: libera
        send(caio, "gym_start", "{\"station\":\"barra-3\"}");
    }

    @Test
    void quemEntraDepoisVeQuemJaTreina() throws Exception {
        bar(ana, "barra-3");
        long begin = ana.last("gym_on").path("begin").asLong();
        now.set(begin);
        pull(2, begin, ana);
        RoomTaxiTest.Client novo = enter("novo");
        JsonNode w = novo.last("gym_room").path("workouts").get(0);
        assertEquals("ana", w.path("id").asText());
        assertEquals(4, w.path("k").size());
    }

    long duel() throws Exception {
        send(ana, "gym_challenge", "{\"to\":\"bia\"}");
        send(bia, "gym_answer", "{\"id\":\"" + bia.last("gym_invite").path("id").asText() + "\",\"yes\":true}");
        assertEquals("prep", match(ana).path("phase").asText());
        assertEquals(List.of("barra-3", "barra-4"), List.of(match(ana).path("players").get(0).path("station").asText(), match(ana).path("players").get(1).path("station").asText()));
        send(ana, "gym_ready", "{}");
        assertEquals(0, match(ana).path("startAt").asLong());
        send(bia, "gym_ready", "{}");
        long start = match(bia).path("startAt").asLong();
        assertEquals(now.get() + GymFloor.COUNTDOWN_MS, start);
        pass(GymFloor.COUNTDOWN_MS);
        assertEquals("run", match(caio).path("phase").asText());                       // quem só assiste também acompanha
        return start;
    }

    @Test
    void dueloVenceQuemFazMais() throws Exception {
        long start = duel();
        pull(3, start, ana, bia);
        pull(1, start, bia);
        pass(600);
        send(ana, "gym_stop", "{\"ms\":" + (now.get() - start) + "}");
        assertEquals("run", match(ana).path("phase").asText());
        assertTrue(saved.isEmpty());
        send(bia, "gym_stop", "{\"ms\":" + (now.get() - start) + "}");
        JsonNode m = match(ana);
        assertEquals("over", m.path("phase").asText());
        assertEquals("bia", m.path("players").get(0).path("id").asText());
        assertEquals("win", m.path("players").get(0).path("outcome").asText());
        assertEquals("loss", m.path("players").get(1).path("outcome").asText());
        assertEquals(List.of(4, 3), saved.stream().map(Done::reps).toList());
        assertEquals(2, saved.get(1).match().place());
        send(ana, "gym_challenge", "{\"to\":\"bia\"}");                                // livres para outra
    }

    @Test
    void quemCaiFicaAtrasMasGuardaOQueFez() throws Exception {
        long start = duel();
        pull(3, start, ana, bia);
        pass(600);
        floor.leave(ana.player);                                                        // caiu com 3
        assertEquals("run", match(bia).path("phase").asText());
        send(bia, "gym_stop", "{\"ms\":1500}");                                          // o tempo já contado não volta atrás
        JsonNode m = match(bia);
        assertEquals("bia", m.path("players").get(0).path("id").asText());
        assertEquals("win", m.path("players").get(0).path("outcome").asText());
        assertTrue(m.path("players").get(1).path("left").asBoolean());
        Done dela = saved.stream().filter(d -> d.userId().equals("ana")).findFirst().orElseThrow();
        assertEquals(3, dela.reps());
        assertEquals("loss", dela.match().outcome());
    }

    @Test
    void empate() throws Exception {
        long start = duel();
        pull(2, start, ana, bia);
        pass(600);
        send(ana, "gym_stop", "{\"ms\":" + (now.get() - start) + "}");
        send(bia, "gym_stop", "{\"ms\":" + (now.get() - start) + "}");
        assertTrue(saved.stream().allMatch(d -> d.match().outcome().equals("draw") && d.match().place() == 1));
    }

    @Test
    void acabaSozinhaNoTempoLimite() throws Exception {
        long start = duel();
        pull(2, start, ana);
        pass(GymFloor.RUN_MS);
        assertEquals("over", match(ana).path("phase").asText());
        assertEquals("ana", match(ana).path("players").get(0).path("id").asText());
    }

    @Test
    void recusaExpiraEDesisteNoCaminho() throws Exception {
        send(ana, "gym_challenge", "{\"to\":\"bia\"}");
        assertThrows(ApiException.class, () -> send(ana, "gym_challenge", "{\"to\":\"bia\"}"));
        send(bia, "gym_answer", "{\"id\":\"" + bia.last("gym_invite").path("id").asText() + "\",\"yes\":false}");
        assertEquals("declined", ana.last("gym_invite_end").path("reason").asText());
        send(ana, "gym_challenge", "{\"to\":\"bia\"}");
        pass(GymFloor.INVITE_MS + 200);
        assertEquals("expired", ana.last("gym_invite_end").path("reason").asText());
        send(ana, "gym_challenge", "{\"to\":\"bia\"}");
        send(bia, "gym_challenge", "{\"to\":\"ana\"}");                                 // desafiou de volta: aceitou
        assertEquals("prep", match(ana).path("phase").asText());
        send(ana, "gym_ready", "{}");
        pass(GymFloor.PREP_MS + 200);                                                   // bia não foi para a barra
        assertNotNull(ana.last("gym_match_end"));
        assertTrue(saved.isEmpty());
        send(caio, "gym_start", "{\"station\":\"barra-3\"}");                            // as barras ficaram livres
    }

    @Test
    void grupoComVariasBarras() throws Exception {
        send(ana, "gym_open", "{}");
        String id = match(caio).path("id").asText();
        assertThrows(ApiException.class, () -> send(ana, "gym_launch", "{}"));
        send(bia, "gym_join", "{\"id\":\"" + id + "\"}");
        send(caio, "gym_join", "{\"id\":\"" + id + "\"}");
        assertThrows(ApiException.class, () -> send(bia, "gym_launch", "{}"));
        send(ana, "gym_launch", "{}");
        assertEquals(3, new java.util.HashSet<>(match(ana).path("players").findValuesAsText("station")).size());
        for (var c : List.of(ana, bia, caio)) send(c, "gym_ready", "{}");
        long start = match(ana).path("startAt").asLong();
        pass(GymFloor.COUNTDOWN_MS);
        pull(1, start, ana, bia, caio);
        pull(1, start, bia, caio);
        pull(1, start, caio);
        pass(600);
        for (var c : List.of(ana, bia, caio)) send(c, "gym_stop", "{\"ms\":" + (now.get() - start) + "}");
        assertEquals(List.of("caio", "bia", "ana"), match(ana).path("players").findValuesAsText("id"));
        assertEquals(List.of(1, 2, 3), saved.stream().map(d -> d.match().place()).toList());
    }

    @Test
    void foraDaAcademiaNadaVale() throws Exception {
        RoomTaxiTest.Client fora = new RoomTaxiTest.Client("fora", room);
        assertThrows(ApiException.class, () -> send(fora, "gym_start", "{\"station\":\"barra-3\"}"));
        assertThrows(ApiException.class, () -> send(ana, "gym_challenge", "{\"to\":\"fora\"}"));
        enter("bloqueado");
        assertThrows(ApiException.class, () -> send(ana, "gym_challenge", "{\"to\":\"bloqueado\"}"));
        assertFalse(floor.empty());
        assertNull(fora.last("gym_ok"));
    }
}
