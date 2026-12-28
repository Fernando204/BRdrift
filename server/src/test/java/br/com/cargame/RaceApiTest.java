package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.race.RaceRecordRepository;
import br.com.cargame.race.RaceService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** Corridas de rua: catálogo dos percursos, prêmio pago uma vez por corrida, recordes e estatísticas. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class RaceApiTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired RaceRecordRepository records;
    @Autowired RaceService races;
    @Autowired RaceCatalog catalog;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
        records.deleteAll();
    }

    private Cookie register(String name) throws Exception {
        var res = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(accounts.legacyLogin(name))).andExpect(status().isOk()).andReturn();
        return res.getResponse().getCookie("CG_SESSION");
    }

    private UserAccount user(String name) {
        return users.findByUsernameKey(name.toLowerCase()).orElseThrow();
    }

    @Test
    void catalogoTemAsCorridasDeRuaEAsProvasDoPredio() {
        assertEquals(33, catalog.all().size());
        assertEquals(18, catalog.all().stream().filter(r -> !r.id().contains("vertical-")).count());
        assertEquals("drift", catalog.find("vertical-drift").orElseThrow().mode());
        assertEquals("timeattack", catalog.find("vertical-timeattack").orElseThrow().mode());
        assertFalse(catalog.find("vertical-drift").orElseThrow().npcs());
        assertEquals("timeattack", catalog.find("aurora-timeattack").orElseThrow().mode());
        assertEquals("aurora", catalog.find("aurora-gp").orElseThrow().map());
        assertEquals("itavera", catalog.find("itavera-viadutos").orElseThrow().map());
        for (RaceCatalog.Race r : catalog.all()) {
            assertTrue(r.checkpoints().length >= 3, r.id());
            assertTrue(r.length() > 400, r.id());
            assertTrue(r.par().containsKey("chevette") && r.par().containsKey("porsche"), r.id());
            assertTrue(r.parFor("porsche") < r.parFor("chevette"), "o Porsche é mais rápido que o Chevette em " + r.id());
            assertTrue(r.prizeFor(1) > r.prizeFor(2) && r.prizeFor(2) > r.prizeFor(3) && r.prizeFor(4) == 0, r.id());
        }
    }

    @Test
    void premioUmaVezERecorde() throws Exception {
        Cookie c = register("Piloto");
        String id = user("Piloto").getId();
        RaceService.Result r = races.settle(new RaceService.Settlement("ev1", id, "salto-centro", "chevette", 200_000, 1, 400, true));
        assertEquals(400, r.coins());
        assertTrue(r.record());
        assertEquals(1, r.wins());
        assertThrows(ApiException.class, () -> races.settle(new RaceService.Settlement("ev1", id, "salto-centro", "chevette", 200_000, 1, 400, true)));
        // mais lento: paga o 2º lugar, mas o recorde continua o anterior
        RaceService.Result slower = races.settle(new RaceService.Settlement("ev2", id, "salto-centro", "chevette", 210_000, 2, 200, true));
        assertFalse(slower.record());
        assertEquals(200_000, slower.best());
        // tempo inválido: não paga nem vira recorde
        RaceService.Result bad = races.settle(new RaceService.Settlement("ev3", id, "salto-centro", "chevette", 50_000, 1, 0, false));
        assertEquals(0, bad.coins());
        UserAccount u = user("Piloto");
        assertEquals(600, u.getCoins());
        assertEquals(2, u.getRaceFinishes());   // (antes das provas de drift abaixo)
        assertEquals(1, u.getRaceWins());
        assertEquals(2, u.getRacePodiums());
        // desafio de drift: recorde é a maior pontuação
        races.settle(new RaceService.Settlement("ev4", id, "vertical-drift", "chevette", 60_000, 1, 400, true, 9_500));
        races.settle(new RaceService.Settlement("ev5", id, "vertical-drift", "chevette", 55_000, 1, 200, true, 5_000));
        mvc.perform(get("/api/races/records").cookie(c)).andExpect(status().isOk())
                .andExpect(jsonPath("$.top['vertical-drift'][0].score").value(9_500))
                .andExpect(jsonPath("$.mine['vertical-drift']").value(9_500));
        mvc.perform(get("/api/races/records").cookie(c)).andExpect(status().isOk())
                .andExpect(jsonPath("$.top['salto-centro'][0].name").value("Piloto"))
                .andExpect(jsonPath("$.top['salto-centro'][0].ms").value(200_000))
                .andExpect(jsonPath("$.mine['salto-centro']").value(200_000))
                .andExpect(jsonPath("$.stats.wins").value(3))
                .andExpect(jsonPath("$.stats.coins").value(1200));
    }
}
