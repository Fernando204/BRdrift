package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.aviation.AviationCatalog;
import br.com.cargame.aviation.OwnedAircraft;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** Aviões e hangares: começa sem nenhum, compra com moedas, vaga limitada, um avião fora por vez, nada some nem duplica. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class AviationApiTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired AviationCatalog catalog;
    @Autowired ObjectMapper json;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
    }

    private Cookie login(String body) throws Exception {
        return mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("CG_SESSION");
    }

    private Cookie player(String name, long coins) throws Exception {
        Cookie c = login(accounts.legacyLogin(name));
        UserAccount u = user(name);
        u.setCoins(coins);
        users.save(u);
        return c;
    }

    private UserAccount user(String name) { return users.findByUsernameKey(name.toLowerCase()).orElseThrow(); }

    private ResultActions call(Cookie c, String path, String body) throws Exception {
        return mvc.perform(post("/api/aviation" + path).cookie(c).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions buyHangar(Cookie c, String h) throws Exception { return call(c, "/hangars/buy", "{\"hangar\":\"" + h + "\"}"); }

    private ResultActions buy(Cookie c, String model, String h) throws Exception {
        return call(c, "/aircraft/buy", "{\"model\":\"" + model + "\",\"hangar\":" + (h == null ? "null" : "\"" + h + "\"") + "}");
    }

    private String bought(Cookie c, String model, String h) throws Exception {
        return json.readTree(buy(c, model, h).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("aircraftId").asText();
    }

    private ResultActions takeOut(Cookie c, String id, String h) throws Exception {
        return call(c, "/takeout", "{\"aircraft\":\"" + id + "\",\"hangar\":\"" + h + "\"}");
    }

    private ResultActions store(Cookie c, String h) throws Exception { return call(c, "/store", "{\"hangar\":\"" + h + "\"}"); }

    @Test
    void catalogoTemTresCategoriasEUmHangarEmCadaCidade() throws Exception {
        mvc.perform(get("/api/aviation/catalog")).andExpect(status().isOk()).andExpect(jsonPath("$.aircraft.length()").value(3));
        assertEquals(3, catalog.all().aircraft().stream().map(AviationCatalog.Aircraft::category).distinct().count());
        assertEquals(Set.of("salto", "praia", "jua", "tupi", "maraca", "pitanga", "aurora", "itavera"),
                catalog.all().hangars().stream().map(AviationCatalog.Hangar::map).collect(Collectors.toSet()));
    }

    @Test
    void comecaSemNadaEPrecisaDeHangarEDeMoedas() throws Exception {
        Cookie c = player("Piloto1", 100_000);
        mvc.perform(get("/api/aviation").cookie(c)).andExpect(jsonPath("$.aircraft.length()").value(0))
                .andExpect(jsonPath("$.hangars.length()").value(0)).andExpect(jsonPath("$.aircraftOut").isEmpty());
        buy(c, "sabia", null).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("no_hangar"));
        buy(c, "sabia", "salto-h1").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("hangar_not_owned"));
        buyHangar(c, "salto-h1").andExpect(status().isOk()).andExpect(jsonPath("$.coins").value(85_000));
        buyHangar(c, "salto-h1").andExpect(status().isConflict());
        buyHangar(c, "lua-h1").andExpect(status().isNotFound());
        buy(c, "albatroz", "salto-h1").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        buy(c, "sabia", "salto-h1").andExpect(status().isOk()).andExpect(jsonPath("$.coins").value(67_000));
        call(c, "/aircraft/buy", "{\"model\":\"sabia\",\"color\":\"#123456\",\"hangar\":\"salto-h1\"}").andExpect(jsonPath("$.error").value("invalid_color"));
        assertEquals(67_000, user("Piloto1").getCoins());
        assertEquals(1, user("Piloto1").getAircraft().size());
        mvc.perform(get("/api/aviation")).andExpect(status().isUnauthorized());
    }

    @Test
    void hangarTemVagasLimitadasEAVagaDoAviaoEmVooFicaReservada() throws Exception {
        Cookie c = player("Piloto2", 1_000_000);
        buyHangar(c, "jua-h1");
        String a = bought(c, "sabia", "jua-h1");
        bought(c, "carcara", "jua-h1");
        takeOut(c, a, "jua-h1").andExpect(status().isOk());
        bought(c, "albatroz", "jua-h1");
        long before = user("Piloto2").getCoins();
        buy(c, "sabia", "jua-h1").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("hangar_full"));
        assertEquals(before, user("Piloto2").getCoins());
        assertEquals(3, user("Piloto2").getAircraft().stream().map(OwnedAircraft::getBay).distinct().count());
        store(c, "jua-h1").andExpect(status().isOk()).andExpect(jsonPath("$.aircraftOut").isEmpty());
    }

    @Test
    void umForaPorVezGuardarEmOutroHangarMudaAVagaENadaDuplica() throws Exception {
        Cookie c = player("Piloto3", 1_000_000);
        buyHangar(c, "salto-h1");
        buyHangar(c, "praia-h1");
        String a = bought(c, "sabia", "salto-h1"), b = bought(c, "carcara", "salto-h1");
        assertNotEquals(a, b);
        takeOut(c, a, "praia-h1").andExpect(jsonPath("$.error").value("aircraft_not_here"));
        takeOut(c, "outro", "salto-h1").andExpect(jsonPath("$.error").value("aircraft_not_owned"));
        store(c, "salto-h1").andExpect(jsonPath("$.error").value("no_aircraft_out"));
        takeOut(c, a, "salto-h1").andExpect(jsonPath("$.aircraftOut").value(a));
        takeOut(c, b, "salto-h1").andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("aircraft_out"));
        store(c, "tupi-h1").andExpect(jsonPath("$.error").value("hangar_not_owned"));
        store(c, "praia-h1").andExpect(status().isOk());
        store(c, "praia-h1").andExpect(status().isBadRequest());
        UserAccount u = user("Piloto3");
        assertEquals(2, u.getAircraft().size());
        assertEquals("praia-h1", u.getAircraft().get(0).getHangar());
        assertEquals("salto-h1", u.getAircraft().get(1).getHangar());

        // caiu no meio do voo: ao voltar, está na vaga dele, e recuperar de novo não muda nada
        takeOut(c, a, "praia-h1");
        Cookie again = login("{\"username\":\"Piloto3\",\"password\":\"" + TestAccounts.PASSWORD + "\"}");
        mvc.perform(get("/api/aviation").cookie(again)).andExpect(jsonPath("$.aircraftOut").value(a)).andExpect(jsonPath("$.aircraft.length()").value(2));
        for (int i = 0; i < 2; i++) call(again, "/recover", "").andExpect(status().isOk()).andExpect(jsonPath("$.aircraftOut").isEmpty());
        assertEquals("praia-h1", user("Piloto3").getAircraft().get(0).getHangar());
    }

    @Test
    void pedidosJuntosNaoGastamDuasVezesNemOcupamAMesmaVaga() throws Exception {
        Cookie c = player("Piloto4", 10_000 + 18_000 * 2 + 500);
        buyHangar(c, "pitanga-h1");
        List<Future<Integer>> calls = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(6)) {
            for (int i = 0; i < 6; i++) calls.add(pool.submit(() -> buy(c, "sabia", "pitanga-h1").andReturn().getResponse().getStatus()));
        }
        int ok = 0;
        for (Future<Integer> f : calls) if (f.get() == 200) ok++;
        UserAccount u = user("Piloto4");
        assertTrue(ok >= 1 && ok <= 2);
        assertEquals(ok, u.getAircraft().size());
        assertEquals(10_000 + 18_000 * 2 + 500 - 10_000 - 18_000L * ok, u.getCoins());
        assertEquals(ok, u.getAircraft().stream().map(OwnedAircraft::getBay).distinct().count());
    }
}
