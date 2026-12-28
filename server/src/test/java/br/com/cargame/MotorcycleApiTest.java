package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.garage.CarCatalog;
import br.com.cargame.garage.DealerService;
import br.com.cargame.garage.OwnedCar;
import br.com.cargame.garage.ProfileService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** Motos: compra na loja, vagas próprias nas garagens (4 carros + 4 motos), o que é só de carro e a persistência. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_motos_unit",
        "spring.data.mongodb.database=cargame_motos_unit"})
@AutoConfigureMockMvc
class MotorcycleApiTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired DealerService dealer;
    @Autowired CarCatalog catalog;
    @Autowired ObjectMapper json;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
    }

    private Cookie player(String name, String starter) throws Exception {
        var res = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(accounts.legacyLogin(name))).andExpect(status().isOk()).andReturn();
        Cookie c = res.getResponse().getCookie("CG_SESSION");
        postJson(c, "/api/garage/starter", "{\"carId\":\"" + starter + "\"}").andExpect(status().isOk());
        return c;
    }

    private ResultActions postJson(Cookie c, String url, String body) throws Exception {
        return mvc.perform(post(url).cookie(c).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private UserAccount user(String name) {
        return users.findByUsernameKey(name.toLowerCase()).orElseThrow();
    }

    private String giveCar(String name, String model, String garage) {
        UserAccount u = user(name);
        OwnedCar car = new OwnedCar(ProfileService.newCarId(u), model, garage);
        u.getCars().add(car);
        users.save(u);
        return car.getId();
    }

    private void giveCoins(String name, long coins) {
        UserAccount u = user(name);
        u.setCoins(coins);
        users.save(u);
    }

    private JsonNode stock(Cookie c) throws Exception {
        return json.readTree(mvc.perform(get("/api/dealer").cookie(c)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions buy(Cookie c, String model, String color, String garage, int owned) throws Exception {
        return postJson(c, "/api/motorcycles/buy", "{\"model\":\"" + model + "\"" + (color == null ? "" : ",\"color\":\"" + color + "\"")
                + ",\"garage\":\"" + garage + "\",\"owned\":" + owned + "}");
    }

    @Test
    void compraDescontaRegistraEGuardaNaVagaDeMoto() throws Exception {
        Cookie c = player("Motoca1", "chevette");
        giveCoins("Motoca1", 6000);
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.motorcycles.length()").value(5))
                .andExpect(jsonPath("$.garages.motoCapacity").value(4)).andExpect(jsonPath("$.cars[?(@.id=='yzf_r1')]").isEmpty());
        JsonNode r = json.readTree(buy(c, "seventy_two", "#1d4c9c", "salto-1", 0).andExpect(status().isOk())
                .andExpect(jsonPath("$.cost").value(1900)).andExpect(jsonPath("$.profile.coins").value(4100))
                .andReturn().getResponse().getContentAsString());
        String key = r.get("carId").asText();
        // na conta, com o tipo, a cor, o tanque da moto e a vaga 0 (a do carro inicial é outra)
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.cars[1].id").value(key)).andExpect(jsonPath("$.cars[1].kind").value("moto"))
                .andExpect(jsonPath("$.cars[0].kind").value("carro")).andExpect(jsonPath("$.cars[1].carId").value("seventy_two"))
                .andExpect(jsonPath("$.cars[1].bay").value(0)).andExpect(jsonPath("$.cars[0].bay").value(0))
                .andExpect(jsonPath("$.cars[1].colors.Pintura").value("#1d4c9c"));
        // o mesmo pedido outra vez (toque duplo): não cobra; querer outra de verdade (owned 1): cobra
        buy(c, "seventy_two", "#1d4c9c", "salto-1", 0).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("already_bought"));
        assertEquals(4100, user("Motoca1").getCoins());
        buy(c, "seventy_two", null, "praia-1", 1).andExpect(status().isOk()).andExpect(jsonPath("$.profile.coins").value(2200));
        buy(c, "yzf_r1", null, "salto-1", 0).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        buy(c, "yzf_r9", null, "salto-1", 0).andExpect(status().isNotFound());
        buy(c, "scooter_50", "#123456", "salto-1", 0).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_color"));
        buy(c, "scooter_50", null, "salto-2", 0).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_not_owned"));
        buy(c, "scooter_50", null, "lua-1", 0).andExpect(status().isBadRequest());
        assertEquals(2200, user("Motoca1").getCoins());
        assertEquals(3, user("Motoca1").getCars().size());
    }

    @Test
    void doisPedidosAoMesmoTempoCompramUmaSo() throws Exception {
        Cookie c = player("Motoca2", "chevette");
        giveCoins("Motoca2", 6000);
        var pool = java.util.concurrent.Executors.newFixedThreadPool(6);
        try {
            var jobs = new java.util.ArrayList<java.util.concurrent.Callable<Integer>>();
            for (int i = 0; i < 6; i++) jobs.add(() -> buy(c, "scooter_50", null, "salto-1", 0).andReturn().getResponse().getStatus());
            int ok = 0;
            for (var f : pool.invokeAll(jobs)) if (f.get() == 200) ok++;
            assertEquals(1, ok);
        } finally { pool.shutdown(); }
        assertEquals(5500, user("Motoca2").getCoins());
        assertEquals(2, user("Motoca2").getCars().size());
    }

    @Test
    void vagasDeCarroEDeMotoSaoIndependentes() throws Exception {
        String nome = "Motoca3";
        Cookie c = player(nome, "chevette");
        giveCoins(nome, 90000);
        for (int i = 0; i < 4; i++) buy(c, "scooter_50", null, "salto-1", i).andExpect(status().isOk());
        // quinta moto: recusada nesta garagem, mesmo com vagas de carro livres
        buy(c, "scooter_50", null, "salto-1", 4).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
        assertEquals(1, user(nome).carsIn("salto-1"));
        assertEquals(4, user(nome).countIn("salto-1", true));
        for (String m : new String[] {"civic", "astra", "saveiro"}) giveCar(nome, m, "salto-1");
        String extra = giveCar(nome, "mustang", "praia-1");
        // 4 + 4: nem carro nem moto a mais, por nenhum caminho
        postJson(c, "/api/garage/transport", "{\"cars\":[\"" + extra + "\"],\"garage\":\"salto-1\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
        postJson(c, "/api/garage/select", "{\"carId\":\"" + extra + "\",\"garage\":\"praia-1\"}").andExpect(status().isOk());
        postJson(c, "/api/garage/store", "{\"garage\":\"salto-1\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
        JsonNode s = stock(c);
        postJson(c, "/api/dealer/buy", "{\"cycle\":" + s.get("cycle").asLong() + ",\"slot\":0,\"garage\":\"salto-1\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
        // cada moto numa vaga, e a conta não muda ao recarregar
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk());
        var bays = new java.util.TreeSet<Integer>();
        user(nome).getCars().stream().filter(OwnedCar::isMotorcycle).forEach(b -> bays.add(b.getBay()));
        assertEquals(java.util.Set.of(0, 1, 2, 3), bays);
        for (OwnedCar x : user(nome).getCars()) assertEquals(x.getId().equals(extra) ? "praia-1" : "salto-1", x.getGarage());
    }

    @Test
    void retirarGuardarETransportarMoto() throws Exception {
        String nome = "Motoca4";
        Cookie c = player(nome, "chevette");
        giveCoins(nome, 9000);
        String key = json.readTree(buy(c, "yzf_r1", null, "salto-1", 0).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("carId").asText();
        postJson(c, "/api/garage/select", "{\"carId\":\"" + key + "\",\"garage\":\"praia-1\"}").andExpect(status().isBadRequest());
        postJson(c, "/api/garage/select", "{\"carId\":\"" + key + "\",\"garage\":\"salto-1\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedCar").value(key));
        postJson(c, "/api/garage/store", "{\"garage\":\"praia-1\"}").andExpect(status().isOk());
        assertEquals("praia-1", user(nome).car(key).orElseThrow().getGarage());
        postJson(c, "/api/garage/transport", "{\"cars\":[\"" + key + "\"],\"garage\":\"salto-1\"}").andExpect(status().isOk());
        // moto de outra conta: não
        Cookie d = player("Motoca5", "chevette");
        postJson(d, "/api/garage/select", "{\"carId\":\"" + key + "\",\"garage\":\"salto-1\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("not_owned"));
        // sem nenhum veículo ainda: primeiro o carro inicial
        UserAccount u = user("Motoca5");
        u.getCars().clear();
        u.setCoins(9000);
        users.save(u);
        buy(d, "scooter_50", null, "salto-1", 0).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("starter_first"));
    }

    @Test
    void oficinaPintaMotoComoUmaPecaSo() throws Exception {
        String nome = "Motoca7";
        Cookie c = player(nome, "chevette");
        giveCoins(nome, 9000);
        String key = json.readTree(buy(c, "fat_boy", null, "salto-1", 0).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("carId").asText();
        String id = "{\"carId\":\"" + key + "\"";
        assertEquals("#17181a", user(nome).car(key).orElseThrow().getColors().get("Pintura"));
        int price = json.readTree(mvc.perform(get("/api/catalog").cookie(c)).andReturn().getResponse().getContentAsString()).get("paintPartPrice").asInt();
        long before = user(nome).getCoins();
        postJson(c, "/api/garage/paint", id + ",\"colors\":{\"Pintura\":\"#1F4FB5:perolizada\"}}").andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(price));
        assertEquals("#1f4fb5:perolizada", user(nome).car(key).orElseThrow().getColors().get("Pintura"));
        // a mesma cor de novo não é cobrada
        postJson(c, "/api/garage/paint", id + ",\"fullColor\":\"#1f4fb5:perolizada\"}").andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0));
        assertEquals(before - price, user(nome).getCoins());
        postJson(c, "/api/garage/paint", id + ",\"colors\":{\"Capo\":\"#1f4fb5\"}}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_part"));
        postJson(c, "/api/garage/paint", id + ",\"colors\":{\"Pintura\":\"azul\"}}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_color"));
        postJson(c, "/api/garage/paint", id + ",\"colors\":{}}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nothing_to_paint"));
        giveCoins(nome, 0);
        postJson(c, "/api/garage/paint", id + ",\"fullColor\":\"#ffffff\"}").andExpect(status().is4xxClientError());
        assertEquals("#1f4fb5:perolizada", user(nome).car(key).orElseThrow().getColors().get("Pintura"));
    }

    @Test
    void motoAbasteceMasNaoRecebePecasNemVaiParaATrilha() throws Exception {
        String nome = "Motoca6";
        Cookie c = player(nome, "chevette");
        giveCoins(nome, 9000);
        String key = json.readTree(buy(c, "scooter_50", null, "salto-1", 0).andReturn().getResponse().getContentAsString()).get("carId").asText();
        postJson(c, "/api/fuel/report", "{\"carId\":\"" + key + "\",\"liters\":1,\"odometerKm\":3}").andExpect(status().isOk());
        String id = "{\"carId\":\"" + key + "\"";
        postJson(c, "/api/fuel/refill", id + ",\"currentLiters\":1,\"liters\":50}").andExpect(status().isOk()).andExpect(jsonPath("$.tank").value(7.0));
        for (String[] x : new String[][] {{"/api/garage/suspension", ",\"lowering\":0.5}"},
                {"/api/garage/neon", ",\"enabled\":true,\"color\":\"#ff0000\"}"}, {"/api/garage/turbo", ",\"level\":1}"},
                {"/api/garage/nitro-kit", "}"}})
            postJson(c, x[0], id + x[1]).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("car_only"));
        postJson(c, "/api/garage/select", id + ",\"garage\":\"salto-1\"}").andExpect(status().isOk());
        postJson(c, "/api/trail/start", "{\"level\":1}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("car_only"));
    }
}
