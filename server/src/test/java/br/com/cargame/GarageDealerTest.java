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

/** Garagens (4 carros cada, iniciais e compradas), concessionária (vitrine do dia) e a conversão das contas antigas. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class GarageDealerTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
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
        var res = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + name + "\",\"password\":\"segredo1\"}")).andExpect(status().isCreated()).andReturn();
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

    @Test
    void contaNovaComecaComDuasGaragensEOCarroInicialNaPrimeira() throws Exception {
        Cookie c = player("Garagista1", "chevette");
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.garages[0]").value("salto-1")).andExpect(jsonPath("$.garages[1]").value("praia-1"))
                .andExpect(jsonPath("$.garages.length()").value(2))
                .andExpect(jsonPath("$.cars[0].garage").value("salto-1"))
                .andExpect(jsonPath("$.cars[0].id").isString());
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.garages.capacity").value(4)).andExpect(jsonPath("$.garages.price").value(5000))
                .andExpect(jsonPath("$.garages.list.length()").value(9)).andExpect(jsonPath("$.dealer.slots").value(6))
                .andExpect(jsonPath("$.dealer.seed").doesNotExist());
    }

    @Test
    void garagemGuardaQuatroEOCarroEmUsoContaNaGaragemDele() throws Exception {
        Cookie c = player("Garagista2", "chevette");
        String chevette = user("Garagista2").getSelectedCar();
        String gol = giveCar("Garagista2", "gol_g5", "praia-1");
        String gol2 = giveCar("Garagista2", "gol_g5", "salto-1");   // dois do mesmo modelo
        assertNotEquals(gol, gol2);
        // pegar um carro que não está nesta garagem: recusado
        postJson(c, "/api/garage/select", "{\"carId\":\"" + gol + "\",\"garage\":\"salto-1\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("car_not_here"));
        // entrou de carro no galpão da praia: o Chevette (que contava na de Salto) fica guardado ali
        postJson(c, "/api/garage/store", "{\"garage\":\"praia-1\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.cars[0].garage").value("praia-1"));
        // e sai com o Gol: o Chevette continua guardado na praia
        postJson(c, "/api/garage/select", "{\"carId\":\"" + gol + "\",\"garage\":\"praia-1\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.selectedCar").value(gol))
                .andExpect(jsonPath("$.cars[0].garage").value("praia-1"));
        // boxes fixos: o Gol continua com o box dele reservado (0) e o Chevette entra no primeiro livre (1)
        assertEquals(0, user("Garagista2").car(gol).orElseThrow().getBay());
        assertEquals(1, user("Garagista2").car(chevette).orElseThrow().getBay());
        // o carro em uso continua contando na garagem dele: praia-1 tem 2 (o Gol em uso e o Chevette)
        giveCar("Garagista2", "saveiro", "praia-1");
        giveCar("Garagista2", "astra", "praia-1");
        assertEquals(4, user("Garagista2").carsIn("praia-1"));
        // a pé na garagem de Salto: sai com o Civic e o Gol (que estava em uso) continua contando na praia
        String key = giveCar("Garagista2", "civic", "salto-1");
        giveCar("Garagista2", "golf_gti", "salto-1");
        giveCar("Garagista2", "mustang", "salto-1");
        postJson(c, "/api/garage/select", "{\"carId\":\"" + key + "\",\"garage\":\"salto-1\"}").andExpect(status().isOk());
        assertEquals("praia-1", user("Garagista2").car(gol).orElseThrow().getGarage());
        assertEquals("salto-1", user("Garagista2").car(key).orElseThrow().getGarage());
        // guardar o Civic na praia (cheia): recusado; na de Salto ele já está
        postJson(c, "/api/garage/store", "{\"garage\":\"praia-1\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
        postJson(c, "/api/garage/store", "{\"garage\":\"salto-1\"}").andExpect(status().isConflict());
        // garagem que não é dele
        postJson(c, "/api/garage/store", "{\"garage\":\"salto-2\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_not_owned"));
        // comprar garagem: 5000
        postJson(c, "/api/garages/buy", "{\"garage\":\"salto-2\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        giveCoins("Garagista2", 5200);
        postJson(c, "/api/garages/buy", "{\"garage\":\"salto-2\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.coins").value(200)).andExpect(jsonPath("$.garages.length()").value(3));
        postJson(c, "/api/garages/buy", "{\"garage\":\"salto-2\"}").andExpect(status().isConflict());
        postJson(c, "/api/garages/buy", "{\"garage\":\"lua-9\"}").andExpect(status().isNotFound());
        postJson(c, "/api/garage/store", "{\"garage\":\"salto-2\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.cars[?(@.id=='" + key + "')].garage").value("salto-2"));
        // as peças são de cada carro: pintar um Gol não pinta o outro
        postJson(c, "/api/garage/paint", "{\"carId\":\"" + gol2 + "\",\"colors\":{\"Capo\":\"#ff0000\"}}").andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.cars[?(@.id=='" + gol2 + "')].colors.Capo").value("#ff0000"))
                .andExpect(jsonPath("$.profile.cars[?(@.id=='" + gol + "')].colors.Capo").doesNotExist());
    }

    @Test
    void transporteLevaCarrosParaOutraGaragemECobraPorDistancia() throws Exception {
        String nome = "Transporte1", url = "/api/garage/transport";
        Cookie c = player(nome, "chevette");
        String chevette = user(nome).getSelectedCar(), gol = giveCar(nome, "gol_g5", "salto-1"), astra = giveCar(nome, "astra", "salto-1");
        String dois = "{\"cars\":[\"" + gol + "\",\"" + astra + "\"],\"garage\":\"praia-1\"}";
        // sem moedas para os dois: nenhum vai
        giveCoins(nome, 799);
        postJson(c, url, dois).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        assertEquals(0, user(nome).carsIn("praia-1"));
        assertEquals(799, user(nome).getCoins());
        // outra cidade: 400 por carro, cada um na sua vaga
        giveCoins(nome, 1500);
        postJson(c, url, dois).andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(800)).andExpect(jsonPath("$.profile.coins").value(700));
        assertEquals("praia-1", user(nome).car(gol).orElseThrow().getGarage());
        assertNotEquals(user(nome).car(gol).orElseThrow().getBay(), user(nome).car(astra).orElseThrow().getBay());
        // já está lá, garagem de outro, lista vazia, carro que não é dele
        postJson(c, url, dois).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("already_here"));
        postJson(c, url, "{\"cars\":[\"" + gol + "\"],\"garage\":\"salto-2\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_not_owned"));
        postJson(c, url, "{\"cars\":[],\"garage\":\"salto-1\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("no_car"));
        postJson(c, url, "{\"garage\":\"salto-1\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("no_car"));
        postJson(c, url, "{\"cars\":[\"xyz\"],\"garage\":\"salto-1\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("not_owned"));
        // mesma cidade: 150; o carro repetido na lista é cobrado uma vez; o carro em uso (guardado) também vai
        UserAccount u = user(nome);
        u.getGarages().add("salto-2");
        users.save(u);
        postJson(c, url, "{\"cars\":[\"" + chevette + "\",\"" + chevette + "\"],\"garage\":\"salto-2\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.cost").value(150)).andExpect(jsonPath("$.profile.selectedCar").value(chevette));
        // não cabem todos: nenhum vai e nada é cobrado
        String a = giveCar(nome, "civic", "salto-1"), b = giveCar(nome, "saveiro", "salto-1");
        giveCar(nome, "mustang", "praia-1");
        giveCoins(nome, 5000);
        postJson(c, url, "{\"cars\":[\"" + a + "\",\"" + b + "\"],\"garage\":\"praia-1\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
        assertEquals("salto-1", user(nome).car(a).orElseThrow().getGarage());
        assertEquals(5000, user(nome).getCoins());
    }

    @Test
    void concessionariaVendeOCarroDaVitrineUmaVezENaGaragemEscolhida() throws Exception {
        Cookie c = player("Comprador1", "saveiro");
        JsonNode s = stock(c);
        long cycle = s.get("cycle").asLong();
        assertEquals(7, s.get("cars").size(), "6 sorteados + o caminhão fixo");
        assertTrue(s.get("endsAt").asLong() > s.get("now").asLong() && s.get("startsAt").asLong() <= s.get("now").asLong());
        JsonNode offer = s.get("cars").get(0);
        long price = offer.get("price").asLong();
        String body = "{\"cycle\":" + cycle + ",\"slot\":0,\"garage\":\"praia-1\"}";
        postJson(c, "/api/dealer/buy", body).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        giveCoins("Comprador1", price + 100);
        // vitrine de outro dia: recusado
        postJson(c, "/api/dealer/buy", "{\"cycle\":" + (cycle - 1) + ",\"slot\":0,\"garage\":\"praia-1\"}")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("stock_changed"));
        postJson(c, "/api/dealer/buy", "{\"cycle\":" + cycle + ",\"slot\":0,\"garage\":\"salto-3\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_not_owned"));
        JsonNode r = json.readTree(postJson(c, "/api/dealer/buy", body).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertEquals(price, r.get("cost").asLong());
        assertEquals(100, r.get("profile").get("coins").asLong());
        String bought = r.get("carId").asText();
        OwnedCar car = user("Comprador1").car(bought).orElseThrow();
        assertEquals(offer.get("carId").asText(), car.getCarId());
        assertEquals("praia-1", car.getGarage());
        assertEquals(offer.get("color").asText(), car.getColors().get("Capo"));
        assertEquals(offer.get("look").get("wheels").isNull() ? null : offer.get("look").get("wheels").asText(), car.getWheels());
        // o mesmo carro da vitrine não sai duas vezes para o mesmo jogador no mesmo dia
        giveCoins("Comprador1", 100000);
        postJson(c, "/api/dealer/buy", body).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("already_bought"));
        mvc.perform(get("/api/dealer").cookie(c)).andExpect(jsonPath("$.bought[0]").value(0));
        // outro jogador vê a mesma vitrine e ainda pode comprar
        Cookie other = player("Comprador2", "chevette");
        JsonNode s2 = stock(other);
        assertEquals(s.get("cars"), s2.get("cars"));
        assertEquals(0, s2.get("bought").size());
        // garagem cheia (4 carros): recusado
        for (int i = 0; i < 3; i++) giveCar("Comprador1", "gol_g5", "praia-1");
        postJson(c, "/api/dealer/buy", "{\"cycle\":" + cycle + ",\"slot\":1,\"garage\":\"praia-1\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("garage_full"));
    }

    @Test
    void caminhaoEstaSempreNaVitrineEPodeSerCompradoDeNovo() throws Exception {
        for (long cycle : new long[] {0, 1, 1234, 98765}) {
            DealerService.Offer truck = dealer.stock(cycle).cars().get(6);
            assertEquals("actros", truck.carId());
            assertEquals("fixo", truck.rarity());
            assertFalse(truck.tuned());
            assertEquals(catalog.get("actros").price(), truck.price(), "preço de tabela, sem variação do dia");
        }
        Cookie c = player("Caminhoneiro1", "chevette");
        giveCoins("Caminhoneiro1", 100000);
        long cycle = stock(c).get("cycle").asLong();
        String body = "{\"cycle\":" + cycle + ",\"slot\":6,\"garage\":\"praia-1\"}";
        postJson(c, "/api/dealer/buy", body).andExpect(status().isOk());
        postJson(c, "/api/dealer/buy", body).andExpect(status().isOk());   // o fixo não tem o limite de uma compra por dia
        assertEquals(2, user("Caminhoneiro1").getCars().stream().filter(car -> car.getCarId().equals("actros")).count());
        assertEquals(0, stock(c).get("bought").size(), "o fixo não entra na lista de comprados do dia");
    }

    @Test
    void vitrineEhDeterministicaERarosAparecemMenosQueOsComuns() {
        assertEquals(dealer.stock(1234), dealer.stock(1234));
        assertNotEquals(dealer.stock(1234).cars(), dealer.stock(1235).cars());
        Map<String, Integer> count = new HashMap<>();
        int tuned = 0, total = 0;
        for (long cycle = 0; cycle < 3000; cycle++) {
            Map<String, Integer> day = new HashMap<>();
            for (DealerService.Offer o : dealer.stock(cycle).cars()) {
                count.merge(o.carId(), 1, Integer::sum);
                day.merge(o.carId(), 1, Integer::sum);
                total++;
                assertTrue(o.price() > 0);
                assertNotNull(o.look());
                if (o.tuned()) {
                    tuned++;
                    assertNotNull(o.look().wheels(), "tunado sempre com rodas");
                    assertTrue(o.look().lowering() > 0, "tunado sempre rebaixado");
                    assertTrue(o.price() > catalog.get(o.carId()).price(), "tunado custa mais");
                }
            }
            for (int n : day.values()) assertTrue(n <= 2, "no máximo 2 do mesmo modelo por dia");
        }
        double tunedShare = tuned / (double) total;
        assertTrue(tunedShare > 0.06 && tunedShare < 0.14, "tunados: " + tunedShare);
        int gol = count.getOrDefault("gol_g5", 0);
        for (String rare : new String[] {"mustang", "porsche", "mustang_rtr", "civic_type_r"}) {
            int n = count.getOrDefault(rare, 0);
            assertTrue(n > 0, rare + " nunca apareceu");
            assertTrue(n * 5 < gol, rare + " aparece demais: " + n + " vs Gol " + gol);
            for (String common : new String[] {"chevette", "saveiro", "astra", "civic", "golf_gti", "escort_xr3"})
                assertTrue(n < count.getOrDefault(common, 0), rare + " mais comum que " + common);
        }
        // o dia vira às 6 h do jogo (5 min depois da meia-noite de um ciclo de 20 min)
        long cycleMs = catalog.dealer().cycleMs();
        assertEquals(dealer.cycleAt(cycleMs * 10 + cycleMs / 4), dealer.cycleAt(cycleMs * 10 + cycleMs / 4 + cycleMs - 1));
        assertEquals(dealer.cycleAt(cycleMs * 10 + cycleMs / 4) - 1, dealer.cycleAt(cycleMs * 10 + cycleMs / 4 - 1));
    }

    @Test
    void contaAntigaGanhaGaragensIdsENinguemPerdeCarro() throws Exception {
        Cookie c = player("Veterano1", "chevette");
        // conta de antes das garagens: um carro de cada modelo, sem id nem garagem, carro em uso guardado pelo modelo
        UserAccount u = user("Veterano1");
        u.getCars().clear();
        for (String model : new String[] {"chevette", "saveiro", "mustang", "civic", "porsche", "mustang_rtr", "golf_gti", "gol_g5", "astra"})
            u.getCars().add(new OwnedCar(null, model, null));
        u.setGarages(null);
        u.setSelectedCar("porsche");
        users.save(u);
        JsonNode p = json.readTree(mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertEquals(9, p.get("cars").size());
        assertEquals(3, p.get("garages").size(), "9 carros não cabem em 2 garagens: ganha a terceira");
        UserAccount after = user("Veterano1");
        for (OwnedCar car : after.getCars()) {
            assertNotNull(car.getId());
            assertTrue(after.getGarages().contains(car.getGarage()));
        }
        for (String g : after.getGarages()) assertTrue(after.carsIn(g) <= 4);
        assertEquals(after.car("porsche").orElseThrow().getId(), after.getSelectedCar());
        assertEquals(after.getSelectedCar(), p.get("selectedCar").asText());
        // pedidos antigos (pelo modelo) ainda acham o carro
        postJson(c, "/api/garage/suspension", "{\"carId\":\"porsche\",\"lowering\":0}").andExpect(status().isOk());
    }
}
