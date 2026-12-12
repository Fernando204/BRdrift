package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.freight.FreightRules;
import br.com.cargame.freight.FreightRules.Contract;
import br.com.cargame.freight.FreightRules.Stop;
import br.com.cargame.freight.FreightService;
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

/** Transporte de cargas: regras (iguais às do jogo), contrato único por jogador, entrega paga uma vez, prazo, multa e API. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class FreightTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;
    @Autowired FreightService freight;
    @Autowired FreightRules rules;

    /** Relógio que anda quando o teste manda. */
    static class Tick extends Clock {
        Instant now = Instant.parse("2026-01-01T12:00:00Z");
        public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(java.time.ZoneId z) { return this; }
        public Instant instant() { return now; }
        void advance(Duration d) { now = now.plus(d); }
    }

    Tick clock;

    @BeforeEach
    void prepara() {
        users.deleteAll();
        sessions.deleteAll();
        clock = new Tick();
        freight.setClock(clock);
    }

    @AfterEach
    void restaura() { freight.setClock(Clock.systemUTC()); }

    private Cookie register(String name) throws Exception {
        var res = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + name + "\",\"password\":\"segredo1\"}")).andExpect(status().isCreated()).andReturn();
        return res.getResponse().getCookie("CG_SESSION");
    }

    private UserAccount user(String name) { return users.findByUsernameKey(name.toLowerCase()).orElseThrow(); }

    private static Contract contract(String id, boolean urgent, String origin, String... cities) {
        int[] tons = {10, 8, 6, 4, 2, 2};
        int sum = 0;
        java.util.ArrayList<Stop> stops = new java.util.ArrayList<>();
        for (int i = 0; i < cities.length; i++) { stops.add(new Stop(cities[i], tons[i])); sum += tons[i]; }
        return new Contract(id, "madeira", "toras", origin, stops, sum, urgent);
    }

    @Test
    void regrasValidamOrigemDestinoEQuantidades() {
        assertNull(rules.validate(contract("c1", false, "salto", "tupi", "maraca")));
        assertTrue(rules.validate(contract("c1", false, "salto", "salto")).contains("diferentes"));
        assertTrue(rules.validate(contract("c1", false, "tupi", "jua", "jua")).contains("diferentes"));   // parada repetida em seguida
        assertTrue(rules.validate(contract("c1", false, "salto", "tupi", "maraca", "jua", "pitanga", "praia")).contains("paradas"));
        assertTrue(rules.validate(new Contract("c1", "madeira", "vigas", "salto", List.of(new Stop("tupi", 10)), 10, false)).contains("Carga"));   // variante de outra mercadoria
        assertTrue(rules.validate(new Contract("c1", "ouro", "toras", "salto", List.of(new Stop("tupi", 10)), 10, false)).contains("Mercadoria"));
        assertTrue(rules.validate(new Contract("c1", "madeira", "toras", "salto", List.of(new Stop("tupi", 10)), 99, false)).contains("limites"));
        assertTrue(rules.validate(new Contract("c1", "madeira", "toras", "salto", List.of(new Stop("tupi", 1), new Stop("jua", 9)), 10, false)).contains("Quantidade"));
    }

    @Test
    void recompensaVemDoServidorECresceComDistanciaEParadas() {
        Contract curta = contract("a", false, "salto", "praia"), longa = contract("b", false, "salto", "pitanga");
        assertTrue(rules.reward(longa) > rules.reward(curta) * 5, "29 km pagam bem mais que 1,9 km");
        Contract ferro = new Contract("c", "ferro", "vigas", "salto", longa.stops(), longa.tons(), false);
        assertTrue(rules.reward(ferro) > rules.reward(longa), "ferro paga mais que madeira");
        Contract duasParadas = contract("d", false, "salto", "tupi", "maraca");
        assertTrue(rules.stopBase(duasParadas, 0) > 0 && rules.stopBase(duasParadas, 1) > 0);
        Contract urgent = contract("e", true, "salto", "tupi");
        assertTrue(rules.stopPay(urgent, 0, false) > rules.stopPay(urgent, 0, true));
        assertTrue(rules.abandonPenalty(longa) <= rules.table().abandon().max() && rules.abandonPenalty(curta) >= rules.table().abandon().min());
    }

    @Test
    void entregaAsParadasEmOrdemEPagaUmaVezCada() throws Exception {
        register("Caminhoneiro1");
        String id = user("Caminhoneiro1").getId();
        long start = user("Caminhoneiro1").getCoins();
        Contract c = contract("t-1", false, "jua", "tupi", "maraca");
        freight.accept(id, c);
        assertEquals(0, freight.active(id).stop());
        // fora de ordem e rápido demais
        assertThrows(ApiException.class, () -> freight.deliver(id, "t-1", 1));
        ApiException fast = assertThrows(ApiException.class, () -> freight.deliver(id, "t-1", 0));
        assertEquals("freight_too_fast", fast.code());
        clock.advance(Duration.ofMinutes(30));
        var d = freight.deliver(id, "t-1", 0);
        assertEquals(rules.stopPay(c, 0, false), d.paid());
        assertEquals(start + d.paid(), d.coins());
        // a mesma parada de novo: recusada, sem pagar
        ApiException dup = assertThrows(ApiException.class, () -> freight.deliver(id, "t-1", 0));
        assertEquals("freight_stop", dup.code());
        assertEquals(start + d.paid(), user("Caminhoneiro1").getCoins());
        clock.advance(Duration.ofMinutes(30));
        var last = freight.deliver(id, "t-1", 1);
        assertTrue(last.done());
        assertEquals(d.paid() + last.paid(), last.earned());
        assertNull(freight.active(id));
        assertEquals(start + last.earned(), user("Caminhoneiro1").getCoins());
        assertEquals(c.tons(), user("Caminhoneiro1").getFreightTons());
        assertThrows(ApiException.class, () -> freight.deliver(id, "t-1", 1));   // contrato encerrado
    }

    @Test
    void umContratoPorVezPrazoAtrasadoEMultaDeAbandono() throws Exception {
        register("Caminhoneiro2");
        String id = user("Caminhoneiro2").getId();
        Contract c = contract("t-2", true, "praia", "salto");
        freight.accept(id, c);
        ApiException again = assertThrows(ApiException.class, () -> freight.accept(id, contract("t-3", false, "praia", "salto")));
        assertEquals("freight_active", again.code());
        // passa do prazo: paga o valor reduzido
        clock.advance(Duration.ofMinutes(rules.stopDeadlineMin(c, 0) + 5));
        var d = freight.deliver(id, "t-2", 0);
        assertTrue(d.late());
        assertEquals(rules.stopPay(c, 0, true), d.paid());
        // novo contrato e abandono: multa descontada, nunca abaixo de zero
        Contract c2 = contract("t-4", false, "salto", "tupi");
        freight.accept(id, c2);
        long before = user("Caminhoneiro2").getCoins();
        var a = freight.abandon(id, "t-4");
        assertEquals(Math.min(before, rules.abandonPenalty(c2)), a.penalty());
        assertEquals(before - a.penalty(), user("Caminhoneiro2").getCoins());
        assertNull(freight.active(id));
        UserAccount u = user("Caminhoneiro2");
        u.setCoins(5);
        users.save(u);
        freight.accept(id, c2);
        assertEquals(5, freight.abandon(id, "t-4").penalty());   // só perde o que tem
        assertEquals(0, user("Caminhoneiro2").getCoins());
    }

    @Test
    void carretaGuardaOndeFicouEVoltaNoPerfil() throws Exception {
        Cookie c = register("Carreteiro9");
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk());
        mvc.perform(post("/api/trailer").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"tupi\",\"x\":-120.456,\"z\":33.2,\"h\":1.57,\"coupled\":false}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.map").value("tupi")).andExpect(jsonPath("$.x").value(-120.46));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.trailer.map").value("tupi"))
                .andExpect(jsonPath("$.trailer.coupled").value(false)).andExpect(jsonPath("$.trailer.z").value(33.2));
        mvc.perform(post("/api/trailer").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"marte\",\"x\":0,\"z\":0,\"h\":0,\"coupled\":false}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/trailer").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"salto\",\"x\":99999999,\"z\":0,\"h\":0,\"coupled\":false}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/trailer").contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"salto\",\"x\":0,\"z\":0,\"h\":0,\"coupled\":true}")).andExpect(status().isUnauthorized());
    }

    @Test
    void apiAceitaRecusaContratoInvalidoEDevolveOAtivo() throws Exception {
        Cookie c = register("Caminhoneiro3");
        String ok = "{\"id\":\"api-1\",\"cargo\":\"ferro\",\"variant\":\"vigas\",\"origin\":\"tupi\",\"stops\":[{\"city\":\"maraca\",\"tons\":12}],\"tons\":12,\"urgent\":false}";
        String same = "{\"id\":\"api-2\",\"cargo\":\"ferro\",\"variant\":\"vigas\",\"origin\":\"tupi\",\"stops\":[{\"city\":\"tupi\",\"tons\":12}],\"tons\":12,\"urgent\":false}";
        mvc.perform(post("/api/freight/accept").cookie(c).contentType(MediaType.APPLICATION_JSON).content(same))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("freight_invalid"));
        mvc.perform(get("/api/freight/active").cookie(c)).andExpect(status().isOk()).andExpect(jsonPath("$.active").doesNotExist());
        mvc.perform(post("/api/freight/accept").cookie(c).contentType(MediaType.APPLICATION_JSON).content(ok))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active.contract.id").value("api-1")).andExpect(jsonPath("$.active.reward").isNumber());
        mvc.perform(get("/api/freight/active").cookie(c)).andExpect(jsonPath("$.active.stop").value(0));
        mvc.perform(post("/api/freight/abandon").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"id\":\"api-1\"}")).andExpect(status().isOk());
        mvc.perform(get("/api/freight/active")).andExpect(status().isUnauthorized());
    }

    /** As mesmas contas do jogo (FreightRules.js): valores de referência que test/Freight.test.js também confere. */
    @Test
    void contasIguaisAsDoJogo() {
        Contract a = contract("x", false, "salto", "tupi", "maraca");
        assertEquals(821, rules.reward(a));
        assertEquals(537, rules.stopBase(a, 0));
        assertEquals(284, rules.stopBase(a, 1));
        assertEquals(82, rules.abandonPenalty(a));
        Contract b = new Contract("y", "ferro", "barras", "praia", List.of(new Stop("pitanga", 12)), 12, true);
        assertEquals(1191, rules.reward(b));
        assertEquals(725, rules.stopPay(b, 0, true));
        assertEquals(57, rules.stopDeadlineMin(b, 0));
    }
}
