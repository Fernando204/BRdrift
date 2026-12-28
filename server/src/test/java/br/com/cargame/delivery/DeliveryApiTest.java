package br.com.cargame.delivery;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.TestAccounts;
import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.delivery.DeliveryRules.Order;
import jakarta.servlet.http.Cookie;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** Entregas: pedido único por jogador, preparo, pagamento uma vez só, prazo, cancelamento, vencimento, progressão e API. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_delivery_test",
        "spring.data.mongodb.database=cargame_delivery_test"})
@AutoConfigureMockMvc
class DeliveryApiTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired DeliveryService delivery;
    @Autowired DeliveryRules rules;

    static class Tick extends Clock {
        Instant now = Instant.parse("2026-01-01T12:00:00Z");
        public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(java.time.ZoneId z) { return this; }
        public Instant instant() { return now; }
        void advance(double seconds) { now = now.plus(Duration.ofMillis(Math.round(seconds * 1000))); }
    }

    Tick clock;

    @BeforeEach
    void prepara() {
        users.deleteAll();
        sessions.deleteAll();
        clock = new Tick();
        delivery.setClock(clock);
    }

    @AfterEach
    void restaura() { delivery.setClock(Clock.systemUTC()); }

    private Cookie register(String name) throws Exception {
        var res = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(accounts.legacyLogin(name))).andExpect(status().isOk()).andReturn();
        return res.getResponse().getCookie("CG_SESSION");
    }

    private UserAccount user(String name) { return users.findByUsernameKey(name.toLowerCase()).orElseThrow(); }

    private long cycle() { return rules.cycleAt(clock.now.toEpochMilli()); }

    /** Pedido curto e válido para o iniciante (o endereço mais perto do Brasa Burger). */
    private Order shortOrder(String suffix) {
        var reach = rules.places().reach().get("salto-brasa-burger");
        int bestSpot = -1, best = Integer.MAX_VALUE;
        for (int k = 0; k < reach.size(); k += 2) if (reach.get(k + 1) < best && reach.get(k + 1) >= 600) { best = reach.get(k + 1); bestSpot = reach.get(k); }
        return new Order("salto-brasa-burger~" + cycle() + "~" + suffix, "salto-brasa-burger", "salto", "salto", bestSpot, best, "hamburguer", 1,
                "Combo smash + fritas", null, 20, cycle());
    }

    @Test
    void fluxo_completo_paga_uma_vez_so() throws Exception {
        register("Motoboy");
        String id = user("Motoboy").getId();
        long coins0 = user("Motoboy").getCoins();
        Order o = shortOrder("0");
        var st = delivery.accept(id, o);
        assertNotNull(st.active());
        assertEquals(1, st.career().level());
        assertEquals("Iniciante", st.career().levelName());
        // outro pedido com um em andamento: recusado
        assertEquals("delivery_active", assertThrows(ApiException.class, () -> delivery.accept(id, shortOrder("1"))).code());
        // retirar antes do preparo: recusado
        assertEquals("delivery_preparing", assertThrows(ApiException.class, () -> delivery.pickup(id, o.id())).code());
        clock.advance(20);
        assertNotNull(delivery.pickup(id, o.id()).active().pickedAt());
        // entregar rápido demais (teleporte): recusado
        clock.advance(1);
        assertEquals("delivery_too_fast", assertThrows(ApiException.class, () -> delivery.deliver(id, o.id(), 0)).code());
        clock.advance(60);
        var done = delivery.deliver(id, o.id(), 0);
        assertEquals("done", done.outcome());
        long pay = done.result().pay();
        assertTrue(pay > 20 && pay < 120, "pagamento proporcional: " + pay);
        assertEquals(coins0 + pay, done.coins());
        assertEquals(1, done.career().deliveries());
        assertEquals(1, done.career().onTime());
        // a mesma entrega de novo: não existe mais pedido em andamento
        assertEquals("delivery_none", assertThrows(ApiException.class, () -> delivery.deliver(id, o.id(), 0)).code());
        // aceitar o mesmo pedido outra vez: já encerrado
        assertEquals("delivery_done", assertThrows(ApiException.class, () -> delivery.accept(id, o)).code());
        assertEquals(coins0 + pay, user("Motoboy").getCoins());
    }

    @Test
    void atraso_paga_menos_e_baixa_a_avaliacao() throws Exception {
        register("Lento");
        String id = user("Lento").getId();
        Order o = shortOrder("0");
        delivery.accept(id, o);
        clock.advance(30);
        delivery.pickup(id, o.id());
        long deadline = rules.deadlineOf(null, o.meters());
        clock.advance(deadline * 1.5);
        var done = delivery.deliver(id, o.id(), 0);
        assertEquals("done", done.outcome());
        assertTrue(done.result().stars() <= 3, "atraso tira estrelas");
        assertTrue(done.career().rating() < 5);
        assertEquals(0, done.career().onTime());
        assertEquals(0, done.career().streak());
        long full = rules.settle(o, o.meters(), 1, 5, 0, deadline * 0.9, 0).pay();
        assertTrue(done.result().pay() < full);
    }

    @Test
    void cancelar_e_vencer_encerram_o_pedido() throws Exception {
        register("Cancela");
        String id = user("Cancela").getId();
        Order a = shortOrder("0");
        delivery.accept(id, a);
        var st = delivery.cancel(id, a.id());
        assertNull(st.active());
        assertEquals(1, st.career().cancels());
        assertEquals(4.76, st.career().rating(), 1e-9);   // nota 3 antes de retirar
        assertEquals("delivery_none", assertThrows(ApiException.class, () -> delivery.cancel(id, a.id())).code());
        // pedido esquecido: vence sozinho e libera um novo
        Order b = shortOrder("1");
        delivery.accept(id, b);
        clock.advance(rules.table().time().pickupWindow() + 5);
        var now = delivery.state(id);
        assertNull(now.active());
        assertNotNull(now.expired());
        assertEquals(2, now.career().cancels());
        // retirado e não entregue: vence com nota 1
        Order c = shortOrder("2");
        delivery.accept(id, c);
        clock.advance(25);
        delivery.pickup(id, c.id());
        clock.advance(rules.deadlineOf(null, c.meters()) * 3.2);
        assertEquals("expired", delivery.deliver(id, c.id(), 0).outcome());
        assertNull(user("Cancela").getDeliveryActive());
        assertEquals(0, user("Cancela").getDelivery().getCoins());
    }

    @Test
    void progressao_sobe_de_nivel_e_libera_pedidos_maiores() throws Exception {
        register("Veterano");
        String id = user("Veterano").getId();
        UserAccount u = user("Veterano");
        DeliveryCareer c = new DeliveryCareer();
        c.setXp(390);
        u.setDelivery(c);
        users.save(u);
        Order o = shortOrder("0");
        delivery.accept(id, o);
        clock.advance(25);
        delivery.pickup(id, o.id());
        clock.advance(60);
        var done = delivery.deliver(id, o.id(), 0);
        assertTrue(done.levelUp());
        assertEquals(2, done.career().level());
        assertEquals("Entregador experiente", done.career().levelName());
        assertEquals(1500, done.career().nextLevelXp());
        // agora um pedido de 3 itens (antes só 2) é aceito
        Order big = new Order("salto-brasa-burger~" + cycle() + "~9", "salto-brasa-burger", "salto", "salto", o.spot(), o.meters(), "hamburguer", 3,
                "Combo família", null, 20, cycle());
        assertNotNull(delivery.accept(id, big).active());
    }

    @Test
    void api_rest() throws Exception {
        Cookie cookie = register("Api");
        mvc.perform(get("/api/delivery/career").cookie(cookie)).andExpect(status().isOk())
                .andExpect(jsonPath("$.career.level").value(1)).andExpect(jsonPath("$.career.rating").value(5.0))
                .andExpect(jsonPath("$.active").doesNotExist());
        Order o = shortOrder("0");
        String body = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(o);
        mvc.perform(post("/api/delivery/accept").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active.order.id").value(o.id())).andExpect(jsonPath("$.active.prep").value(20));
        mvc.perform(post("/api/delivery/pickup").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content("{\"id\":\"" + o.id() + "\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("delivery_preparing"));
        clock.advance(20);
        mvc.perform(post("/api/delivery/pickup").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content("{\"id\":\"" + o.id() + "\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active.pickedAt").isNumber());
        clock.advance(70);
        mvc.perform(post("/api/delivery/deliver").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content("{\"id\":\"" + o.id() + "\",\"impacts\":1}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.outcome").value("done")).andExpect(jsonPath("$.result.stars").value(4.5))
                .andExpect(jsonPath("$.career.deliveries").value(1));
        mvc.perform(post("/api/delivery/deliver").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content("{\"id\":\"" + o.id() + "\",\"impacts\":0}"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/delivery/career")).andExpect(status().isUnauthorized());
    }
}
