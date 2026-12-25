package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.trail.TrailCatalog;
import br.com.cargame.trail.TrailRun;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** Trilha do Guru do Drift: ordem dos níveis, conferência do resultado, prêmio pago uma vez e a skin exclusiva do marco. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class TrailApiTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;
    @Autowired TrailCatalog trail;
    @Autowired ObjectMapper json;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
    }

    private Cookie register(String name) throws Exception {
        var res = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + name + "\",\"password\":\"segredo1\"}")).andExpect(status().isCreated()).andReturn();
        return res.getResponse().getCookie("CG_SESSION");
    }

    private UserAccount user() { return users.findByUsernameKey("piloto").orElseThrow(); }

    private ResultActions send(Cookie c, String path, String body) throws Exception {
        return mvc.perform(post("/api" + path).cookie(c).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    /** Larga e faz de conta que já se passaram `seconds` segundos. */
    private String start(Cookie c, int level, int seconds) throws Exception {
        String run = json.readTree(send(c, "/trail/start", "{\"level\":" + level + "}").andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("run").asText();
        UserAccount u = user();
        u.setTrailRun(new TrailRun(run, level, Instant.now().minusSeconds(seconds)));
        users.save(u);
        return run;
    }

    private static String report(String run, long points, int crashes) {
        return "{\"run\":\"" + run + "\",\"points\":" + points + ",\"single\":" + points + ",\"combo\":4,\"drifts\":9,\"hold\":25,\"angleSecs\":30,\"speedSecs\":30,\"crashes\":" + crashes + "}";
    }

    @Test
    void catalogoCompleto() {
        assertTrue(trail.size() >= 50);
        for (int n = 1; n <= trail.size(); n++) {
            assertEquals(n, trail.level(n).orElseThrow().n());
            if (n % 50 == 0) assertTrue(trail.skinAt(n).isPresent(), "marco sem skin: " + n);
        }
    }

    @Test
    void pagaUmaVezELiberaOProximo() throws Exception {
        Cookie c = register("Piloto");
        long before = user().getCoins(), reward = trail.level(1).orElseThrow().reward();
        send(c, "/trail/start", "{\"level\":2}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("level_locked"));
        String run = start(c, 1, 60);
        send(c, "/trail/finish", report(run, 5000, 0)).andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome.first").value(true)).andExpect(jsonPath("$.outcome.coins").value(reward))
                .andExpect(jsonPath("$.profile.trail.level").value(1)).andExpect(jsonPath("$.profile.trail.best.n1").value(5000));
        assertEquals(before + reward, user().getCoins());
        send(c, "/trail/finish", report(run, 5000, 0)).andExpect(status().isConflict());      // o mesmo desafio não vale duas vezes
        run = start(c, 1, 60);                                                                // repetir melhora o recorde, sem pagar
        send(c, "/trail/finish", report(run, 7000, 0)).andExpect(status().isOk()).andExpect(jsonPath("$.outcome.coins").value(0))
                .andExpect(jsonPath("$.outcome.record").value(true)).andExpect(jsonPath("$.profile.trail.level").value(1));
        assertEquals(before + reward, user().getCoins());
        start(c, 2, 10);
    }

    @Test
    void recusaResultadoImpossivelOuIncompleto() throws Exception {
        Cookie c = register("Piloto");
        String run = start(c, 1, 2);
        send(c, "/trail/finish", report(run, 9000, 0)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_run"));
        run = start(c, 1, 60);
        send(c, "/trail/finish", report(run, 900, 0)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("goals_not_met"));
        UserAccount u = user();
        u.setTrailLevel(5);
        users.save(u);
        run = start(c, 6, 70);                                                                // nível 6: sem bater
        send(c, "/trail/finish", report(run, 9000, 1)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("goals_not_met"));
        assertEquals(5, user().getTrailLevel());
    }

    @Test
    void marcoLiberaASkinExclusiva() throws Exception {
        Cookie c = register("Piloto");
        send(c, "/garage/starter", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        String car = user().getSelectedCar(), body = "{\"carId\":\"" + car + "\",\"skin\":\"fenix\"}";
        send(c, "/garage/skin", body).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("skin_not_owned"));
        // a pintura exclusiva também não sai na tinta comum
        send(c, "/garage/paint", "{\"carId\":\"" + car + "\",\"fullColor\":\"#d6361f:lenda-fenix\"}").andExpect(status().isBadRequest());
        UserAccount u = user();
        u.setTrailLevel(49);
        u.setCoins(5000);
        users.save(u);
        String run = start(c, 50, 60);
        send(c, "/trail/finish", report(run, 60000, 0)).andExpect(status().isOk()).andExpect(jsonPath("$.outcome.skin").value("fenix"))
                .andExpect(jsonPath("$.profile.trail.skins[0]").value("fenix"));
        send(c, "/garage/skin", body).andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].skin").value("fenix"));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].skin").value("fenix"));
        // pintar o carro devolve a skin ao inventário
        send(c, "/garage/paint", "{\"carId\":\"" + car + "\",\"fullColor\":\"#112233\"}").andExpect(status().isOk());
        assertNull(user().getCars().get(0).getSkin());
        assertEquals(1, user().getSkins().size());
        send(c, "/garage/skin", body).andExpect(status().isOk());
        send(c, "/garage/skin", "{\"carId\":\"" + car + "\",\"skin\":null}").andExpect(status().isOk());
        assertNull(user().getCars().get(0).getSkin());
    }
}
