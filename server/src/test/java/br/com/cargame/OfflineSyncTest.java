package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.delivery.DeliveryRules;
import br.com.cargame.offline.OfflineService;
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.race.RaceRecordRepository;
import br.com.cargame.taxi.TaxiSpots;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.Cookie;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** O que foi jogado sem internet entra na conta uma vez só, com as regras e o tempo do servidor. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class OfflineSyncTest {
    private static final String PHONE = "aparelho-1234", TABLET = "aparelho-5678";

    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;
    @Autowired RaceRecordRepository records;
    @Autowired TestAccounts accounts;
    @Autowired OfflineService offline;
    @Autowired RaceCatalog races;
    @Autowired TaxiSpots spots;
    @Autowired DeliveryRules food;
    @Autowired ObjectMapper json;

    static class Tick extends Clock {
        Instant now = Instant.parse("2026-01-01T12:00:00Z");
        public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(java.time.ZoneId z) { return this; }
        public Instant instant() { return now; }
    }

    Tick clock;
    Cookie cookie;
    /** Relógio do aparelho: começa errado de propósito (dois anos atrasado). */
    long device;
    ArrayNode queue;
    long seq;

    @BeforeEach
    void prepara() throws Exception {
        users.deleteAll();
        sessions.deleteAll();
        records.deleteAll();
        clock = new Tick();
        offline.setClock(clock);
        device = clock.now.minus(Duration.ofDays(730)).toEpochMilli();
        queue = json.createArrayNode();
        seq = 0;
        cookie = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content(accounts.legacyLogin("Viajante")))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("CG_SESSION");
        mvc.perform(post("/api/garage/starter").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}")).andExpect(status().isOk());
    }

    @AfterEach
    void restaura() { offline.setClock(Clock.systemUTC()); }

    private void passa(long seconds) {
        device += seconds * 1000;
        clock.now = clock.now.plusSeconds(seconds);
    }

    private ObjectNode item(String kind) {
        return queue.addObject().put("seq", ++seq).put("at", device).put("k", kind);
    }

    private JsonNode call(String path, ObjectNode body, int expected) throws Exception {
        String text = mvc.perform(post("/api/offline/" + path).cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body.toString()))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return json.readTree(text);
    }

    private JsonNode pass(String name, boolean renew) throws Exception { return call("pass", json.createObjectNode().put("device", name).put("renew", renew), 200); }

    private JsonNode sync(String name) throws Exception {
        ObjectNode body = json.createObjectNode().put("device", name).put("now", device);
        body.set("entries", queue);
        return call("sync", body, 200);
    }

    private UserAccount user() { return users.findByUsernameKey("viajante").orElseThrow(); }

    @Test
    void copiaTrazTudoParaJogarSemInternet() throws Exception {
        JsonNode c = pass(PHONE, true);
        assertEquals(0, c.path("seq").asLong());
        assertEquals("Viajante", c.path("profile").path("username").asText());
        assertEquals(1, c.path("profile").path("cars").size());
        assertEquals(1, c.path("taxi").path("level").asInt());
        assertEquals(1, c.path("delivery").path("career").path("level").asInt());
        assertTrue(c.path("freight").isNull());
        assertEquals(5, c.path("rules").path("taxi").path("levels").size());
        assertEquals(0.02, c.path("rules").path("coinsPerPoint").asDouble());
    }

    @Test
    void driftsEntramUmaVezMesmoReenviandoAFila() throws Exception {
        pass(PHONE, true);
        passa(60);
        item("drift").put("points", 10000).put("durationMs", 8000);
        passa(30);
        item("drift").put("points", 5000).put("durationMs", 6000);
        passa(3600);
        long before = user().getCoins();
        JsonNode r = sync(PHONE);
        assertEquals(2, r.path("applied").asInt());
        assertEquals(300, r.path("coins").asLong());
        assertEquals(2, r.path("copy").path("seq").asLong());
        assertEquals(before + 300, r.path("copy").path("profile").path("coins").asLong());
        assertEquals(10000, user().getBestDrift());

        JsonNode again = sync(PHONE);                       // a resposta se perdeu: a mesma fila vem de novo
        assertEquals(0, again.path("applied").asInt());
        assertEquals(before + 300, user().getCoins());
        passa(20);
        item("drift").put("points", 5000).put("durationMs", 6000);
        assertEquals(1, sync(PHONE).path("applied").asInt());   // só a novidade
        assertEquals(before + 400, user().getCoins());
    }

    @Test
    void driftComAConexaoCaindoNaoPagaDuasVezes() throws Exception {
        pass(PHONE, true);
        passa(60);
        UserAccount u = user();
        u.setLastDriftBankAt(clock.now);                    // chegou ao servidor, mas a resposta não voltou ao jogo
        users.save(u);
        passa(1);
        item("drift").put("points", 10000).put("durationMs", 8000).put("live", true);
        passa(30);
        item("drift").put("points", 5000).put("durationMs", 6000).put("live", true);
        JsonNode r = sync(PHONE);
        assertEquals(1, r.path("applied").asInt());
        assertEquals(100, r.path("coins").asLong());
    }

    @Test
    void naoPagaMaisTempoDoQuePassou() throws Exception {
        pass(PHONE, true);
        passa(10);
        long start = device;
        for (int i = 0; i < 20; i++) { device += 60_000; item("drift").put("points", 200000).put("durationMs", 60000); }   // relógio do aparelho adiantado
        assertEquals(0, sync(PHONE).path("applied").asInt());
        device = start;
        queue.removeAll();
        passa(60);
        item("drift").put("points", 100000).put("durationMs", 30000);
        item("drift").put("points", 100000).put("durationMs", 30000);   // os dois ao mesmo tempo
        item("drift").put("points", 9000000).put("durationMs", 1000);
        item("nada");
        JsonNode r = sync(PHONE);
        assertEquals(1, r.path("applied").asInt());
        assertEquals(3, r.path("refused").size());
        assertEquals(seq, r.path("copy").path("seq").asLong());      // o recusado não prende a fila
    }

    @Test
    void taxiPagaPelaDistanciaDoCatalogo() throws Exception {
        pass(PHONE, true);
        List<TaxiSpots.Spot> all = spots.all("salto");
        TaxiSpots.Spot from = all.get(0), to = all.stream().filter(s -> { double d = dist(from, s); return d > 900 && d < 1200; }).findFirst().orElseThrow();
        double straight = dist(from, to);
        passa(200);
        item("taxi").put("map", "salto").put("from", from.id()).put("to", to.id()).put("meters", straight * 1.2).put("seconds", 120);
        item("taxi").put("map", "salto").put("from", from.id()).put("to", to.id()).put("meters", straight * 1.2).put("seconds", 120);   // no mesmo tempo
        passa(200);
        item("taxi").put("map", "salto").put("from", from.id()).put("to", to.id()).put("meters", 50).put("seconds", 120);               // não rodou
        long before = user().getCoins();
        JsonNode r = sync(PHONE);
        assertEquals(1, r.path("applied").asInt(), r.toString());
        assertEquals((long) Math.floor(40 * straight * 1.2 / 1000), user().getCoins() - before);
        assertEquals(1, user().getTaxiRides());
        assertTrue(r.path("copy").path("taxi").path("xp").asLong() > 25);
    }

    private static double dist(TaxiSpots.Spot a, TaxiSpots.Spot b) { return Math.hypot(b.rx() - a.x(), b.rz() - a.z()); }

    private ObjectNode race(RaceCatalog.Race race, double seconds) {
        ObjectNode e = item("race").put("race", race.id()).put("score", 0);
        ArrayNode times = e.putArray("times");
        int n = race.totalCheckpoints();
        for (int k = 1; k <= n; k++) times.add(Math.round(seconds * 1000 * k / n));
        return e;
    }

    @Test
    void corridaPagaPelaColocacaoEConfereOTempo() throws Exception {
        pass(PHONE, true);
        RaceCatalog.Race race = races.find("salto-centro").orElseThrow();
        double par = race.parFor("chevette");
        passa(400);
        race(race, par);                                    // mais rápido que qualquer rival: 1º
        passa(400);
        race(race, par * 1.6).putArray("npcs").add(99999999).add(99999999).add(99999999).add(99999999).add(99999999);   // rivais "parados": não vale
        passa(400);
        race(race, par * 0.3);                              // impossível
        long before = user().getCoins();
        JsonNode r = sync(PHONE);
        assertEquals(2, r.path("applied").asInt(), r.toString());
        assertEquals(race.prize()[0], user().getCoins() - before);
        assertEquals(1, user().getRaceWins());
        assertEquals(2, user().getRaceFinishes());
        assertEquals(Math.round(par * 1000), r.path("copy").path("races").path("mine").path("salto-centro").asLong());
    }

    @Test
    void entregaDeComidaFeitaInteiraSemInternet() throws Exception {
        pass(PHONE, true);
        DeliveryRules.Order o = order();
        passa(30);
        item("delivery-accept").set("order", json.valueToTree(o));
        passa(o.prep() + 5);
        item("delivery-pickup").put("id", o.id());
        passa(60);
        long before = user().getCoins();
        assertEquals(2, sync(PHONE).path("applied").asInt());   // a internet voltou no meio da entrega
        assertNotNull(user().getDeliveryActive());
        item("delivery-deliver").put("id", o.id()).put("impacts", 0);
        JsonNode r = sync(PHONE);
        assertEquals(1, r.path("applied").asInt(), r.toString());
        assertTrue(user().getCoins() > before);
        assertEquals(1, r.path("copy").path("delivery").path("career").path("deliveries").asInt());
        assertNull(user().getDeliveryActive());
    }

    /** Um pedido simples que o servidor aceita, montado das tabelas dele; a rodada é a do relógio errado do aparelho. */
    private DeliveryRules.Order order() {
        for (DeliveryRules.Restaurant r : food.places().restaurants()) {
            if (r.minLevel() > 1) continue;
            String kind = food.table().categories().get(r.cat()).menu().get(0).get(0).toString();
            for (int spot = 0; spot < 400; spot++) {
                Integer m = food.meters(r.id(), spot);
                if (m == null || m > 900) continue;
                long cycle = food.cycleAt(device);
                return new DeliveryRules.Order(r.id() + "~" + cycle + "~0", r.id(), r.city(), r.city(), spot, m, kind, 1, "Pedido", null, 20, cycle);
            }
        }
        throw new AssertionError("sem pedido");
    }

    @Test
    void freteFeitoSemInternetPagaCadaParada() throws Exception {
        pass(PHONE, true);
        ObjectNode contract = json.createObjectNode().put("id", "c1").put("cargo", "madeira").put("variant", "toras").put("origin", "salto").put("tons", 10).put("urgent", false);
        contract.putArray("stops").addObject().put("city", "tupi").put("tons", 10);
        passa(10);
        item("freight-accept").set("contract", contract);
        passa(5);
        item("freight-deliver").put("id", "c1").put("stop", 0);   // cedo demais
        passa(3000);
        item("freight-deliver").put("id", "c1").put("stop", 0);
        long before = user().getCoins();
        JsonNode r = sync(PHONE);
        assertEquals(2, r.path("applied").asInt(), r.toString());
        assertTrue(user().getCoins() > before);
        assertNull(user().getFreightActive());
    }

    @Test
    void trilhaDoGuruAvancaComAsMesmasExigencias() throws Exception {
        pass(PHONE, true);
        passa(10);
        item("trail-start").put("level", 1);
        passa(50);
        item("trail-finish").set("report", json.createObjectNode().put("run", "local").put("points", 60000).put("single", 60000).put("combo", 2)
                .put("drifts", 5).put("hold", 20).put("angleSecs", 20).put("speedSecs", 20).put("crashes", 0));
        item("trail-start").put("level", 9);
        JsonNode r = sync(PHONE);
        assertEquals(2, r.path("applied").asInt(), r.toString());
        assertEquals(1, user().getTrailLevel());
        assertEquals(1, r.path("copy").path("profile").path("trail").path("level").asInt());
    }

    @Test
    void combustivelPosicaoECarroVaoJunto() throws Exception {
        pass(PHONE, true);
        UserAccount u = user();
        String car = u.getSelectedCar();
        u.setCoins(1000);
        users.save(u);
        passa(60);
        item("fuel").put("carId", car).put("liters", 10).put("odometerKm", 12);
        item("refill").put("carId", car).put("currentLiters", 9).put("liters", 5);
        item("position").set("position", json.createObjectNode().put("map", "tupi").put("carX", 12).put("carZ", 34).put("carH", 1).put("onFoot", false).put("x", 12).put("z", 34).put("h", 1));
        JsonNode r = sync(PHONE);
        assertEquals(3, r.path("applied").asInt(), r.toString());
        assertEquals(14, user().car(car).orElseThrow().getFuel(), 0.01);
        assertEquals(970, user().getCoins());
        assertEquals(-30, r.path("coins").asLong());
        assertEquals("tupi", user().getLastPosition().map());
    }

    @Test
    void cadaAparelhoTemASuaFila() throws Exception {
        ObjectNode body = json.createObjectNode().put("device", PHONE).put("now", device);
        body.putArray("entries");
        assertEquals("offline_pass", call("sync", body, 409).path("error").asText());   // nunca recebeu a cópia
        call("pass", json.createObjectNode().put("device", "x").put("renew", true), 400);
        pass(PHONE, true);
        pass(TABLET, true);
        passa(60);
        item("drift").put("points", 5000).put("durationMs", 6000);
        assertEquals(1, sync(PHONE).path("applied").asInt());
        assertEquals(1, sync(TABLET).path("applied").asInt());
        assertEquals(1, pass(PHONE, true).path("seq").asLong());
        for (int i = 0; i < 6; i++) pass("outro-aparelho-" + i, true);
        assertEquals(6, user().getOfflinePasses().size());              // os mais antigos saem
    }

    @Test
    void semLoginNaoTemFila() throws Exception {
        mvc.perform(post("/api/offline/pass").contentType(MediaType.APPLICATION_JSON).content("{\"device\":\"" + PHONE + "\",\"renew\":true}")).andExpect(status().isUnauthorized());
    }
}
