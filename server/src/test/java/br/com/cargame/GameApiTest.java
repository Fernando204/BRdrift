package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.fish.CaughtFish;
import br.com.cargame.fish.FishBite;
import br.com.cargame.garage.OwnedCar;
import br.com.cargame.garage.ProfileService;
import br.com.cargame.taxi.TaxiService;
import java.time.Instant;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.OptimisticLockingFailureException;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** Fluxos principais da API: conta, sessão por cookie, carro inicial, loja, oficina e drift. */
// usa o MongoDB local (mongodb://localhost:27017), num banco separado só para os testes
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class GameApiTest {
    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;

    @BeforeEach
    void limpaBanco() {   // apaga os documentos, mas mantém os índices (nome único, TTL)
        users.deleteAll();
        sessions.deleteAll();
    }

    private Cookie register(String name) throws Exception {
        var res = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + name + "\",\"password\":\"segredo1\"}"))
                .andExpect(status().isCreated())
                .andExpect(cookie().httpOnly("CG_SESSION", true))
                .andExpect(jsonPath("$.needsStarter").value(true))
                .andReturn();
        return res.getResponse().getCookie("CG_SESSION");
    }

    /** Põe um carro direto na conta (na primeira garagem com vaga), como se tivesse saído da concessionária. */
    private String giveCar(String name, String model) {
        var u = users.findByUsernameKey(name.toLowerCase()).orElseThrow();
        String garage = u.getGarages().stream().filter(g -> u.carsIn(g) < 4).findFirst().orElseThrow();
        var car = new OwnedCar(ProfileService.newCarId(u), model, garage);
        u.getCars().add(car);
        users.save(u);
        return car.getId();
    }

    /** Id do (primeiro) carro desse modelo na conta. */
    private String carKey(String name, String model) {
        return users.findByUsernameKey(name.toLowerCase()).orElseThrow().car(model).orElseThrow().getId();
    }

    private void giveCoins(String name, long coins) {
        var u = users.findByUsernameKey(name.toLowerCase()).orElseThrow();
        u.setCoins(coins);
        users.save(u);
    }

    @Test
    void nomeDeUsuarioNaoSeRepete() throws Exception {
        register("Piloto1");
        mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"piloto1\",\"password\":\"outrasenha\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("username_taken"));
    }

    @Test
    void loginComSenhaErradaFalhaESemCookieNaoAcessa() throws Exception {
        register("Piloto2");
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"Piloto2\",\"password\":\"errada\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void sairInvalidaASessao() throws Exception {
        Cookie c = register("Piloto3");
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk()).andExpect(jsonPath("$.username").value("Piloto3"));
        mvc.perform(post("/api/auth/logout").cookie(c)).andExpect(status().isNoContent());
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isUnauthorized());
    }

    @Test
    void carroInicialLojaEOficina() throws Exception {
        Cookie c = register("Piloto4");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].carId").value("chevette"))
                .andExpect(jsonPath("$.cars[0].garage").value("salto-1")).andExpect(jsonPath("$.garages.length()").value(2));
        assertEquals(carKey("Piloto4", "chevette"), users.findByUsernameKey("piloto4").orElseThrow().getSelectedCar());
        // só um carro inicial
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"saveiro\"}"))
                .andExpect(status().isConflict());
        // a loja do menu acabou: carros novos só na concessionária
        mvc.perform(post("/api/shop/buy").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"saveiro\"}"))
                .andExpect(status().is4xxClientError());
        giveCoins("Piloto4", 2000);
        giveCar("Piloto4", "saveiro");
        // pintar uma peça: 150
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"colors\":{\"Capo\":\"#ff0000\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(150)).andExpect(jsonPath("$.profile.coins").value(1850));
        // repetir a mesma cor não cobra
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"colors\":{\"Capo\":\"#FF0000\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0));
        // carro inteiro (10 peças): 10 x 150 - 10% = 1350
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"fullColor\":\"#1f4fb5\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1350)).andExpect(jsonPath("$.profile.coins").value(500));
        // tipo de pintura: vai com a cor e conta como mudança; tipo desconhecido é recusado
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"colors\":{\"Capo\":\"#1f4fb5:perolada\"}}"))
                .andExpect(status().isBadRequest());
        giveCoins("Piloto4", 800);
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"colors\":{\"Capo\":\"#1f4fb5:perolizada\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(150));
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"colors\":{\"Capo\":\"#1F4FB5:fosca\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(150)).andExpect(jsonPath("$.profile.coins").value(500))
                .andExpect(jsonPath("$.profile.cars[?(@.carId=='saveiro')].colors.Capo").value("#1f4fb5:fosca"));
        // rebaixar metade (17 cm x 0,5 = 8,5 -> 9 cm x 30) = 270
        mvc.perform(post("/api/garage/suspension").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"lowering\":0.5}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(270)).andExpect(jsonPath("$.profile.coins").value(230));
    }

    @Test
    void pescaSoPegaOPeixeSorteadoNaHoraCertaEVendeNaPeixaria() throws Exception {
        Cookie c = register("Pescador1");
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.fish.length()").value(9)).andExpect(jsonPath("$.fishBoxSize").value(10));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.fishBox.length()").value(0));
        // sem lançar não tem o que fisgar
        mvc.perform(post("/api/fish/hook").cookie(c)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("no_bite"));
        var cast = mvc.perform(post("/api/fish/cast").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"distance\":220}"))
                .andExpect(status().isOk()).andReturn();
        long wait = Long.parseLong(cast.getResponse().getContentAsString().replaceAll("\\D", ""));
        assertTrue(wait >= 3000 && wait <= 12000, "espera " + wait);
        // antes da mordida não fisga; lançar de novo na hora também não
        mvc.perform(post("/api/fish/hook").cookie(c)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("too_early"));
        mvc.perform(post("/api/fish/cast").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"distance\":220}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("too_fast"));
        // o peixe morde (o teste adianta o relógio da mordida)
        var u = users.findByUsernameKey("pescador1").orElseThrow();
        var bite = u.getFishBite();
        u.setFishBite(new FishBite(bite.species(), bite.weightKg(), Instant.now().minusSeconds(1), null));
        users.save(u);
        mvc.perform(post("/api/fish/hook").cookie(c)).andExpect(status().isOk())
                .andExpect(jsonPath("$.species").value(bite.species())).andExpect(jsonPath("$.weightKg").value(bite.weightKg()));
        mvc.perform(post("/api/fish/land").cookie(c)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("too_early"));
        u = users.findByUsernameKey("pescador1").orElseThrow();
        bite = u.getFishBite();
        u.setFishBite(new FishBite(bite.species(), bite.weightKg(), bite.biteAt(), Instant.now().minusSeconds(5)));
        users.save(u);
        mvc.perform(post("/api/fish/land").cookie(c)).andExpect(status().isOk())
                .andExpect(jsonPath("$.fish.species").value(bite.species()))
                .andExpect(jsonPath("$.profile.fishBox.length()").value(1));
        mvc.perform(post("/api/fish/land").cookie(c)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("no_fish"));
        // caixa cheia: não lança
        u = users.findByUsernameKey("pescador1").orElseThrow();
        u.getFishBox().clear();
        for (int i = 0; i < 10; i++) u.getFishBox().add(new CaughtFish("p" + i, i == 0 ? "robalo" : "sardinha", i == 0 ? 2.0 : 0.1, Instant.now()));
        u.setLastCastAt(null);
        users.save(u);
        mvc.perform(post("/api/fish/cast").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"distance\":30}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("box_full"));
        // vende o robalo (2 kg x 15 = 30) e uma sardinha (0,1 kg x 14 = 1,4 -> 1)
        long before = users.findByUsernameKey("pescador1").orElseThrow().getCoins();
        mvc.perform(post("/api/fish/sell").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[\"p0\",\"p1\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.coins").value(31))
                .andExpect(jsonPath("$.profile.coins").value(before + 31)).andExpect(jsonPath("$.profile.fishBox.length()").value(8));
        mvc.perform(post("/api/fish/sell").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[\"p0\"]}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("fish_not_found"));
        // soltar abre espaço
        mvc.perform(post("/api/fish/release").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[\"p2\",\"p3\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fishBox.length()").value(6));
        mvc.perform(post("/api/fish/cast").contentType(MediaType.APPLICATION_JSON).content("{\"distance\":30}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rodasDeOutroCarroEEsportivasCompradasUmaVezPorCarro() throws Exception {
        Cookie c = register("Rodas1");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].wheels").isEmpty());
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.wheels.length()").value(17))
                .andExpect(jsonPath("$.wheels[2].fromCar").value("mustang"));
        giveCoins("Rodas1", 2000);
        // rodas do Mustang no Chevette: 600
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"mustang\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(600)).andExpect(jsonPath("$.profile.coins").value(1400))
                .andExpect(jsonPath("$.profile.cars[0].wheels").value("mustang"));
        // esportiva 5 raios: 700; depois voltar à do Mustang (já comprada) e às originais: grátis
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"cinco_raios\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(700)).andExpect(jsonPath("$.profile.coins").value(700));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"mustang\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":null}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.coins").value(700))
                .andExpect(jsonPath("$.profile.cars[0].wheels").isEmpty())
                .andExpect(jsonPath("$.profile.cars[0].wheelsOwned.length()").value(2));
        // a roda original do próprio carro não é cobrada (é a original)
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].wheels").isEmpty());
        // sem moedas para a multirraios (900); roda que não existe
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"multirraios\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"quadrada\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_wheel"));
    }

    @Test
    void corDasRodasPorEixo() throws Exception {
        Cookie c = register("Aros1");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].wheelColor").isEmpty());
        giveCoins("Aros1", 2000);
        int part = 150;
        // as quatro cromadas: uma peça por eixo; de novo a mesma cor não cobra
        String chrome = "{\"carId\":\"chevette\",\"wheelColor\":\"#E8EBEE\"}";
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON).content(chrome))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(2 * part))
                .andExpect(jsonPath("$.profile.cars[0].wheelColor").value("#e8ebee")).andExpect(jsonPath("$.profile.cars[0].wheelColorRear").isEmpty());
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON).content(chrome)).andExpect(jsonPath("$.cost").value(0));
        // só a traseira dourada; depois só a traseira na cor do modelo (de graça)
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheelColor\":\"#e8ebee\",\"wheelColorRear\":\"#d9a23a\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(part)).andExpect(jsonPath("$.profile.cars[0].wheelColorRear").value("#d9a23a"));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheelColor\":\"#e8ebee\",\"wheelColorRear\":\"original\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].wheelColorRear").value("original"));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\",\"wheelColor\":\"dourado\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_color"));
    }

    @Test
    void rodasEArosDiferentesPorEixo() throws Exception {
        Cookie c = register("Eixos1");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].rimFront").isEmpty()).andExpect(jsonPath("$.cars[0].rimsOwned").isEmpty());
        giveCoins("Eixos1", 5000);
        // aro 15 multirraios na frente (900 + 350), aro 17 tala funda atrás (850 + 350)
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"multirraios\",\"wheelsRear\":\"tala_funda\",\"rimFront\":15,\"rimRear\":17}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(2450))
                .andExpect(jsonPath("$.profile.cars[0].wheels").value("multirraios")).andExpect(jsonPath("$.profile.cars[0].wheelsRear").value("tala_funda"))
                .andExpect(jsonPath("$.profile.cars[0].rimFront").value(15)).andExpect(jsonPath("$.profile.cars[0].rimRear").value(17));
        // trocar de eixo o que já foi comprado é de graça; a mesma roda nos dois não repete a traseira
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"tala_funda\",\"wheelsRear\":\"tala_funda\",\"rimFront\":17,\"rimRear\":15}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].wheelsRear").isEmpty());
        // original só atrás
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":\"tala_funda\",\"wheelsRear\":\"original\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].wheelsRear").value("original"))
                .andExpect(jsonPath("$.profile.cars[0].rimFront").isEmpty()).andExpect(jsonPath("$.profile.cars[0].rimsOwned.length()").value(2));
        // aro que não cabe no carro: nada muda e nada é cobrado
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"wheels\":null,\"rimFront\":20}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_rim"));
    }

    @Test
    void modeloDePneuPorEixoEhPagoUmaVezEFicaSalvo() throws Exception {
        Cookie c = register("Pneus1");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].tireLook").isEmpty()).andExpect(jsonPath("$.cars[0].tireLooksOwned").isEmpty());
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.tireLooks.length()").value(5));
        giveCoins("Pneus1", 5000);
        // slick na frente (650) e drift atrás (550), com as rodas originais
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"tireLook\":\"slick\",\"tireLookRear\":\"drift\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1200)).andExpect(jsonPath("$.profile.cars[0].wheels").isEmpty());
        // salvo na conta; as peças de física do carro não mudam
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].tireLook").value("slick"))
                .andExpect(jsonPath("$.cars[0].tireLookRear").value("drift")).andExpect(jsonPath("$.cars[0].tireLooksOwned.length()").value(2))
                .andExpect(jsonPath("$.cars[0].parts").isEmpty());
        // invertidos: de graça; iguais: a traseira segue; só atrás o da roda
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"tireLook\":\"drift\",\"tireLookRear\":\"slick\"}")).andExpect(jsonPath("$.cost").value(0));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"tireLook\":\"drift\",\"tireLookRear\":\"original\"}"))
                .andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].tireLookRear").value("original"));
        mvc.perform(post("/api/garage/wheels").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\",\"tireLook\":\"nada\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_tire"));
    }

    @Test
    void bodyKitCompraCadaPecaUmaVezEVoltaAoOriginalDeGraca() throws Exception {
        Cookie c = register("Tunador1");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].kit.length()").value(0));
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.cars[0].bodyKit.length()").value(15))
                .andExpect(jsonPath("$.cars[2].bodyKit.length()").value(0));
        // sem moedas não instala
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio\"]}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        giveCoins("Tunador1", 2000);
        // aerofólio (450) + saias (400)
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio\",\"saias\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(850)).andExpect(jsonPath("$.profile.coins").value(1150))
                .andExpect(jsonPath("$.profile.cars[0].kit.length()").value(2))
                .andExpect(jsonPath("$.profile.cars[0].kitOwned.length()").value(2));
        // voltar tudo ao original: grátis, as peças continuam compradas
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.coins").value(1150))
                .andExpect(jsonPath("$.profile.cars[0].kit.length()").value(0))
                .andExpect(jsonPath("$.profile.cars[0].kitOwned.length()").value(2));
        // recolocar o aerofólio é grátis; o para-choque dianteiro novo cobra 600
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio\",\"parachoque_dianteiro\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(600)).andExpect(jsonPath("$.profile.coins").value(550))
                .andExpect(jsonPath("$.profile.cars[0].kit[1]").value("parachoque_dianteiro"));
        // pintar uma peça do kit: 150 (sem cor própria ela tem a cor da carroceria)
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"colors\":{\"aerofolio\":\"#151618\",\"saias\":\"#e7e7e3\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(150)).andExpect(jsonPath("$.profile.coins").value(400))
                .andExpect(jsonPath("$.profile.cars[0].colors.aerofolio").value("#151618"));
        // só pinta peça do kit já comprada
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"colors\":{\"parachoque_traseiro\":\"#151618\"}}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("kit_not_owned"));
        // carro inteiro com 2 peças do kit instaladas: (11 + 2) x 150 - 10% = 1755
        giveCoins("Tunador1", 2000);
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"fullColor\":\"#1f4fb5\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1755))
                .andExpect(jsonPath("$.profile.cars[0].colors.aerofolio").value("#1f4fb5"))
                .andExpect(jsonPath("$.profile.cars[0].colors.parachoque_dianteiro").value("#1f4fb5"));
        // peça que não existe para o carro, ou carro que não tem body-kit
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"turbo\"]}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_kit_part"));
        giveCar("Tunador1", "saveiro");
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"installed\":[\"aerofolio\"]}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_kit_part"));
        mvc.perform(post("/api/garage/bodykit").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[]}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void bodyKitDoCivicEDoAstraTemPrecoProprioEFicaPorCarro() throws Exception {
        Cookie c = register("Tunador2");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());
        // o catálogo traz as peças do kit (4 + a 2ª opção de aerofólio) para os dois carros novos, com preço próprio (o do Chevette não muda)
        mvc.perform(get("/api/catalog"))
                .andExpect(jsonPath("$.cars[?(@.id=='civic')].bodyKit.length()").value(19))
                .andExpect(jsonPath("$.cars[?(@.id=='civic')].bodyKit[0].id").value("aerofolio"))
                .andExpect(jsonPath("$.cars[?(@.id=='civic')].bodyKit[0].price").value(500))
                .andExpect(jsonPath("$.cars[?(@.id=='astra')].bodyKit.length()").value(6))
                .andExpect(jsonPath("$.cars[?(@.id=='astra')].bodyKit[3].id").value("parachoque_dianteiro"))
                .andExpect(jsonPath("$.cars[?(@.id=='astra')].bodyKit[3].price").value(620))
                .andExpect(jsonPath("$.cars[?(@.id=='chevette')].bodyKit[0].price").value(450));
        giveCoins("Tunador2", 7700);
        for (String car : new String[] {"civic", "astra"}) giveCar("Tunador2", car);
        // 10000 - Civic (1200) - Astra (1100) = 7700; Civic: aerofólio (500) + saias (450)
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"civic\",\"installed\":[\"aerofolio\",\"saias\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(950)).andExpect(jsonPath("$.profile.coins").value(6750))
                .andExpect(jsonPath("$.profile.cars[?(@.carId=='civic')].kit.length()").value(2));
        // Astra: para-choque dianteiro (620); o kit comprado do Civic não vale no Astra (aerofólio do Astra custa 480)
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"astra\",\"installed\":[\"parachoque_dianteiro\",\"aerofolio\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1100)).andExpect(jsonPath("$.profile.coins").value(5650))
                .andExpect(jsonPath("$.profile.cars[?(@.carId=='astra')].kitOwned.length()").value(2))
                .andExpect(jsonPath("$.profile.cars[?(@.carId=='civic')].kitOwned.length()").value(2));
        // voltar o Civic ao original é grátis e não mexe no Astra
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"civic\",\"installed\":[]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.coins").value(5650))
                .andExpect(jsonPath("$.profile.cars[?(@.carId=='civic')].kit.length()").value(0))
                .andExpect(jsonPath("$.profile.cars[?(@.carId=='astra')].kit.length()").value(2));
        // pintar o aerofólio comprado do Astra: 150; peça que o Astra não comprou (saias) não pinta
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"astra\",\"colors\":{\"aerofolio\":\"#151618\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(150));
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"astra\",\"colors\":{\"saias\":\"#151618\"}}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("kit_not_owned"));
    }

    @Test
    void neonEhSalvoPorCarroComCorValidada() throws Exception {
        Cookie c = register("TunadorNeon");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());

        mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"enabled\":true,\"color\":\"#00E5FF\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.cars[0].neonEnabled").value(true))
                .andExpect(jsonPath("$.profile.cars[0].neonColor").value("#00e5ff"));

        mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"enabled\":false,\"color\":\"not-a-color\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_neon_color"));
    }

    @Test
    void piscaPiscaEhSalvoPorCarroEValidado() throws Exception {
        Cookie c = register("PiscaPisca");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cars[0].fairyLights").doesNotExist());
        mvc.perform(post("/api/garage/fairy-lights").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"style\":\"colorido:pisca\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0));
        for (String bad : new String[] {"colorido", "roxo:pisca", "colorido:pisca:x", ""}) {
            mvc.perform(post("/api/garage/fairy-lights").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"style\":\"" + bad + "\"}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_fairy_lights"));
        }
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].fairyLights").value("colorido:pisca"));
        mvc.perform(post("/api/garage/fairy-lights").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"civic\",\"style\":null}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("not_owned"));
        mvc.perform(post("/api/garage/fairy-lights").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\",\"style\":null}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.profile.cars[0].fairyLights").doesNotExist());
    }

    @Test
    void neonPersisteNaContaEValidaOsDados() throws Exception {
        String neonOn = "{\"carId\":\"chevette\",\"enabled\":true,\"color\":\"#12ab9f\"}";
        // sem login não grava
        mvc.perform(post("/api/garage/neon").contentType(MediaType.APPLICATION_JSON).content(neonOn))
                .andExpect(status().isUnauthorized());

        Cookie c = register("NeonPersiste");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());

        // padrão: desligado e azul elétrico
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.cars[0].neonEnabled").value(false))
                .andExpect(jsonPath("$.cars[0].neonColor").value("#2563eb"));

        // qualquer tonalidade vale (não só a paleta); gravar é grátis e não mexe nas moedas
        mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON).content(neonOn))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0));

        // ao voltar para o jogo (novo GET do perfil) a escolha continua
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.cars[0].neonEnabled").value(true))
                .andExpect(jsonPath("$.cars[0].neonColor").value("#12ab9f"));

        // desligar mantém a última cor
        mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"enabled\":false,\"color\":\"#12ab9f\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.cars[0].neonEnabled").value(false))
                .andExpect(jsonPath("$.cars[0].neonColor").value("#12ab9f"));

        // formatos que não são "#rrggbb" são recusados e não alteram o que estava salvo
        for (String bad : new String[] {"#fff", "12ab9f", "#12ab9g", "", "#12ab9f00", "red"}) {
            mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"enabled\":true,\"color\":\"" + bad + "\"}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_neon_color"));
        }
        mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"enabled\":true}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_neon_color"));
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.cars[0].neonEnabled").value(false))
                .andExpect(jsonPath("$.cars[0].neonColor").value("#12ab9f"));

        // só vale para carro da própria garagem
        mvc.perform(post("/api/garage/neon").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"civic\",\"enabled\":true,\"color\":\"#12ab9f\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("not_owned"));
    }

    @Test
    void kitDriftDoChevetteTemPecasIndependentesEConflitaSoComAsDoMesmoLugar() throws Exception {
        Cookie c = register("Tunador4");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());
        giveCoins("Tunador4", 20000);
        // cada peça sozinha: só ela fica no carro e só ela é cobrada
        int coins = 20000;
        var precos = new java.util.LinkedHashMap<String, Integer>();
        precos.put("aerofolio_drift", 550); precos.put("parachoque_dianteiro_drift", 700); precos.put("parachoque_traseiro_drift", 680);
        precos.put("saia_esquerda_drift", 240); precos.put("saia_direita_drift", 240); precos.put("persiana_traseira", 320);
        for (var e : precos.entrySet()) {
            coins -= e.getValue();
            mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"installed\":[\"" + e.getKey() + "\"]}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(e.getValue())).andExpect(jsonPath("$.profile.coins").value(coins))
                    .andExpect(jsonPath("$.profile.cars[0].kit.length()").value(1)).andExpect(jsonPath("$.profile.cars[0].kit[0]").value(e.getKey()));
        }
        // as seis juntas, já compradas: grátis
        String todas = "\"" + String.join("\",\"", precos.keySet()) + "\"";
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[" + todas + "]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].kit.length()").value(6));
        // o par de saias antigo ocupa os dois lados: não vai com nenhuma saia avulsa; os para-choques também são alternativas
        for (String par : new String[]{"saias\",\"saia_esquerda_drift", "saia_direita_drift\",\"saias", "parachoque_traseiro\",\"parachoque_traseiro_drift", "aerofolio\",\"aerofolio_drift"})
            mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"installed\":[\"" + par + "\"]}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("kit_conflict"));
        // a persiana é preta: não se pinta, e o carro inteiro cobra só as outras cinco: (11 + 5) x 150 - 10% = 2160
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"colors\":{\"persiana_traseira\":\"#151618\"}}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("unknown_part"));
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"fullColor\":\"#1f4fb5\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(2160))
                .andExpect(jsonPath("$.profile.cars[0].colors.saia_esquerda_drift").value("#1f4fb5"))
                .andExpect(jsonPath("$.profile.cars[0].colors.persiana_traseira").doesNotExist());
    }

    @Test
    void ducktailsDoChevetteAlternamSaoPintadosEFicamSalvos() throws Exception {
        Cookie c = register("Tunador5");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());
        giveCoins("Tunador5", 20000);
        int coins = 20000;
        var precos = new java.util.LinkedHashMap<String, Integer>();
        precos.put("ducktail_classico", 320); precos.put("ducktail_esportivo", 420); precos.put("ducktail_largo", 580); precos.put("ducktail_agressivo", 640);
        for (var e : precos.entrySet()) {
            coins -= e.getValue();
            mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"installed\":[\"" + e.getKey() + "\"]}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(e.getValue())).andExpect(jsonPath("$.profile.coins").value(coins))
                    .andExpect(jsonPath("$.profile.cars[0].kit.length()").value(1)).andExpect(jsonPath("$.profile.cars[0].kit[0]").value(e.getKey()));
            // só um aerofólio por vez
            mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio_drift\",\"" + e.getKey() + "\"]}"))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("kit_conflict"));
        }
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"colors\":{\"ducktail_agressivo\":\"#151618\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.profile.cars[0].colors.ducktail_agressivo").value("#151618"));
        // remover e pôr de volta: já é do jogador, não cobra
        for (String kit : new String[]{"", "\"ducktail_agressivo\""})
            mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"carId\":\"chevette\",\"installed\":[" + kit + "]}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0))
                    .andExpect(jsonPath("$.profile.cars[0].kit.length()").value(kit.isEmpty() ? 0 : 1));
    }

    @Test
    void aerofolioClassicoEhOpcaoDoAerofolioGtEOsDoisNaoFicamJuntos() throws Exception {
        Cookie c = register("Tunador3");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());
        // os três carros têm as duas opções, no mesmo grupo, cada uma com o seu preço
        mvc.perform(get("/api/catalog"))
                .andExpect(jsonPath("$.cars[?(@.id=='chevette')].bodyKit[0].group").value("aerofolio"))
                .andExpect(jsonPath("$.cars[?(@.id=='chevette')].bodyKit[1].id").value("aerofolio_classico"))
                .andExpect(jsonPath("$.cars[?(@.id=='chevette')].bodyKit[1].group").value("aerofolio"))
                .andExpect(jsonPath("$.cars[?(@.id=='chevette')].bodyKit[1].price").value(350))
                .andExpect(jsonPath("$.cars[?(@.id=='civic')].bodyKit[1].id").value("aerofolio_classico"))
                .andExpect(jsonPath("$.cars[?(@.id=='civic')].bodyKit[1].price").value(400))
                .andExpect(jsonPath("$.cars[?(@.id=='astra')].bodyKit[1].id").value("aerofolio_classico"))
                .andExpect(jsonPath("$.cars[?(@.id=='astra')].bodyKit[1].price").value(380));
        giveCoins("Tunador3", 10000);
        // só o clássico: 350
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio_classico\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(350)).andExpect(jsonPath("$.profile.coins").value(9650));
        // os dois ao mesmo tempo: recusado, sem cobrar nada
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio\",\"aerofolio_classico\"]}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("kit_conflict"));
        // trocar pelo GT cobra só o GT (450) e o clássico continua comprado; voltar para o clássico é grátis
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(450)).andExpect(jsonPath("$.profile.coins").value(9200))
                .andExpect(jsonPath("$.profile.cars[0].kit.length()").value(1))
                .andExpect(jsonPath("$.profile.cars[0].kitOwned.length()").value(2));
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"installed\":[\"aerofolio_classico\",\"saias\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(400)).andExpect(jsonPath("$.profile.coins").value(8800))
                .andExpect(jsonPath("$.profile.cars[0].kit[0]").value("aerofolio_classico"));
        // o clássico se pinta como qualquer peça do kit (150)
        mvc.perform(post("/api/garage/paint").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"colors\":{\"aerofolio_classico\":\"#151618\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(150))
                .andExpect(jsonPath("$.profile.cars[0].colors.aerofolio_classico").value("#151618"));
        // Civic e Astra: preço próprio do clássico; o kit de um carro não vale no outro
        for (String car : new String[] {"civic", "astra"}) giveCar("Tunador3", car);
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"civic\",\"installed\":[\"aerofolio_classico\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(400));
        mvc.perform(post("/api/garage/bodykit").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"astra\",\"installed\":[\"aerofolio_classico\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(380));
    }

    @Test
    void driftViraMoedasComLimites() throws Exception {
        Cookie c = register("Piloto5");
        mvc.perform(post("/api/score/drift").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"points\":5000,\"durationMs\":8000}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.coinsEarned").value(100)).andExpect(jsonPath("$.newRecord").value(true));
        // impossível: 1 milhão de pontos em 2 segundos
        mvc.perform(post("/api/score/drift").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"points\":1000000,\"durationMs\":2000}"))
                .andExpect(status().isBadRequest());
        // logo em seguida: drift mais longo que o tempo que passou
        mvc.perform(post("/api/score/drift").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"points\":3000,\"durationMs\":9000}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("drift_too_fast"));
        mvc.perform(get("/api/leaderboard")).andExpect(status().isOk()).andExpect(jsonPath("$[0].username").value("Piloto5"));
    }

    @Test
    void salaPrivadaPrecisaDeSenhaValida() throws Exception {
        Cookie c = register("Piloto6");
        mvc.perform(post("/api/rooms").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Racha\",\"password\":\"12\",\"map\":\"salto\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/rooms").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Racha\",\"password\":\"1234\",\"map\":\"salto\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.isPrivate").value(true));
        mvc.perform(get("/api/rooms").cookie(c)).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value("global"));
    }

    @Test
    void mustangNaoPodeSerOCarroInicialSoComprado() throws Exception {
        Cookie c = register("Piloto10");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"mustang\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("not_starter"));
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.cars[3].id").value("mustang"))
                .andExpect(jsonPath("$.cars[3].starter").value(false))
                .andExpect(jsonPath("$.dealer.rarities[2].cars.mustang").exists());
    }

    @Test
    void carreiraDeTaxistaComecaNoNivel1ETabelaVemDoServidor() throws Exception {
        Cookie c = register("Taxista1");
        mvc.perform(get("/api/taxi/career").cookie(c)).andExpect(status().isOk())
                .andExpect(jsonPath("$.xp").value(0)).andExpect(jsonPath("$.level").value(1))
                .andExpect(jsonPath("$.levelName").value("Novato")).andExpect(jsonPath("$.nextLevelXp").value(1500))
                .andExpect(jsonPath("$.rides").value(0));
        mvc.perform(get("/api/taxi/rates")).andExpect(status().isOk())
                .andExpect(jsonPath("$.levels.length()").value(5)).andExpect(jsonPath("$.levels[4].name").value("Elite"))
                .andExpect(jsonPath("$.levels[4].reaisPerKm").value(20.0));
        // o pagamento antigo por requisição do cliente não existe mais: só o servidor mede e paga a corrida
        mvc.perform(post("/api/taxi/fare").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"routeMeters\":2000,\"straightMeters\":1500,\"durationMs\":180000}"))
                .andExpect(status().is4xxClientError());
    }

    @Autowired TaxiService taxiService;

    @Test
    void pagamentoDeCorridaGravaXpNivelEHistoricoUmaSoVezESobeDeNivel() throws Exception {
        register("Taxista2");
        String id = users.findByUsernameKey("taxista2").orElseThrow().getId();
        // 2 km em 3 min no nível 1: 8 R$/km x 2 km x 5 moedas = 80; XP = 25 + 75 x 2 = 175 (tempo previsto 236 s: sem bônus)
        var settlement = new TaxiService.Settlement("r1", id, null, "npc", 2000, 2600, 240, 1);
        var res = taxiService.settle(settlement);
        assertEquals(80, res.coins());
        assertEquals(175, res.xp());
        var u = users.findById(id).orElseThrow();
        assertEquals(80, u.getCoins());
        assertEquals(175, u.getTaxiXp());
        assertEquals(1, u.getTaxiRides());
        assertEquals(2000, u.getTaxiMeters());
        assertEquals(1, u.getTaxiHistory().size());
        // a mesma corrida não é paga duas vezes
        assertThrows(br.com.cargame.common.ApiException.class, () -> taxiService.settle(settlement));
        assertEquals(80, users.findById(id).orElseThrow().getCoins());
        // corridas impossíveis são recusadas: 3 km em 20 s, ou curta demais
        assertThrows(br.com.cargame.common.ApiException.class, () -> taxiService.settle(new TaxiService.Settlement("r2", id, null, "npc", 3000, 3900, 20, 1)));
        assertThrows(br.com.cargame.common.ApiException.class, () -> taxiService.settle(new TaxiService.Settlement("r3", id, null, "npc", 50, 65, 60, 1)));
        // XP quase no nível 2: a próxima corrida sobe de nível e a tarifa seguinte é maior
        u.setTaxiXp(1450);
        users.save(u);
        var up = taxiService.settle(new TaxiService.Settlement("r4", id, null, "npc", 2000, 2600, 240, 1));
        assertTrue(up.levelUp());
        assertEquals(2, up.levelAfter());
        var next = taxiService.settle(new TaxiService.Settlement("r5", id, null, "npc", 2000, 2600, 240, 2));
        assertEquals(100, next.coins());          // 10 R$/km x 2 km x 5
        assertEquals(2, taxiService.career(id).level());
    }

    @Test
    void passageiroJogadorPagaATarifaEOTaxistaRecebeOQueFoiCobrado() throws Exception {
        register("Taxista3");
        register("Passageiro3");
        String driver = users.findByUsernameKey("taxista3").orElseThrow().getId();
        String passenger = users.findByUsernameKey("passageiro3").orElseThrow().getId();
        giveCoins("Passageiro3", 50);
        var res = taxiService.settle(new TaxiService.Settlement("r1", driver, passenger, "player", 2000, 2600, 240, 1));
        assertEquals(50, res.coins(), "o passageiro só tinha 50 moedas");
        assertEquals(0, users.findById(passenger).orElseThrow().getCoins());
        assertEquals(50, users.findById(driver).orElseThrow().getCoins());
    }

    @Test
    void combustivelSoDesceAoRodarESobeAbastecendoNoPosto() throws Exception {
        Cookie c = register("Frentista1");
        // carro recém-chegado: meio tanque (Chevette: 58 L)
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fuel." + carKey("Frentista1", "chevette")).value(29.0));
        // o jogo informa quanto resta: desce
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"liters\":20}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fuel").value(20.0));
        // informar mais do que tem não enche o tanque
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"liters\":50}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fuel").value(20.0));
        giveCoins("Frentista1", 100);
        // 10 L a 6 moedas
        mvc.perform(post("/api/fuel/refill").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"currentLiters\":20,\"liters\":10}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.liters").value(10.0)).andExpect(jsonPath("$.cost").value(60))
                .andExpect(jsonPath("$.fuel").value(30.0)).andExpect(jsonPath("$.coins").value(40));
        // pede 100 L com 40 moedas: leva o que dá para pagar (6,6 L por 40)
        mvc.perform(post("/api/fuel/refill").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"currentLiters\":30,\"liters\":100}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.liters").value(6.6)).andExpect(jsonPath("$.cost").value(40))
                .andExpect(jsonPath("$.fuel").value(36.6)).andExpect(jsonPath("$.coins").value(0));
        // pane seca e sem moedas: o frentista dá 5 L
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"carId\":\"chevette\",\"liters\":0.5}")).andExpect(status().isOk());
        mvc.perform(post("/api/fuel/refill").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"currentLiters\":0.5,\"liters\":30}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.courtesy").value(true)).andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.fuel").value(5.5));
        // com combustível e sem moedas: não abastece
        mvc.perform(post("/api/fuel/refill").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"chevette\",\"currentLiters\":5.5,\"liters\":10}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        // carro que não é dele
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"carId\":\"mustang\",\"liters\":1}")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.fuel." + carKey("Frentista1", "chevette")).value(5.5));
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.fuelPricePerLiter").value(6.0))
                .andExpect(jsonPath("$.cars[0].tankLiters").value(58.0));
    }

    @Test
    void hodometroSoSobeEMaximoCemKmPorVez() throws Exception {
        Cookie c = register("Motorista1");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"saveiro\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.odometer." + carKey("Motorista1", "saveiro")).value(0.0));
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"odometerKm\":12.5}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.odometer").value(12.5))
                .andExpect(jsonPath("$.fuel").value(27.5));       // sem litros: o tanque não muda
        // voltar o hodômetro não vale
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"liters\":20,\"odometerKm\":3}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.odometer").value(12.5)).andExpect(jsonPath("$.fuel").value(20.0));
        // salto absurdo: sobe no máximo 100 km
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"carId\":\"saveiro\",\"odometerKm\":99999}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.odometer").value(112.5));
        mvc.perform(post("/api/fuel/report").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"carId\":\"saveiro\",\"odometerKm\":-1}")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.odometer." + carKey("Motorista1", "saveiro")).value(112.5));
    }

    @Test
    void posicaoOnlineFicaSalvaNaConta() throws Exception {
        Cookie c = register("Andarilho1");
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.position").isEmpty());
        mvc.perform(post("/api/position").cookie(c).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"map\":\"praia\",\"carX\":120.456,\"carZ\":440,\"carH\":1.57,\"onFoot\":true,\"x\":180,\"z\":700,\"h\":3.1}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.carX").value(120.46));
        mvc.perform(get("/api/me").cookie(c))
                .andExpect(jsonPath("$.position.map").value("praia"))
                .andExpect(jsonPath("$.position.onFoot").value(true))
                .andExpect(jsonPath("$.position.z").value(700.0));
        mvc.perform(post("/api/position").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"lua\",\"carX\":0,\"carZ\":0,\"carH\":0,\"onFoot\":false,\"x\":0,\"z\":0,\"h\":0}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/position").cookie(c).contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"salto\",\"carX\":99999,\"carZ\":0,\"carH\":0,\"onFoot\":false,\"x\":0,\"z\":0,\"h\":0}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/position").contentType(MediaType.APPLICATION_JSON)
                .content("{\"map\":\"salto\",\"carX\":0,\"carZ\":0,\"carH\":0,\"onFoot\":false,\"x\":0,\"z\":0,\"h\":0}")).andExpect(status().isUnauthorized());
    }

    @Test
    void indiceUnicoBarraNomeRepetidoMesmoSemPassarPelaApi() {
        users.save(new UserAccount("Duplo", "x"));
        assertThrows(DuplicateKeyException.class, () -> users.save(new UserAccount("duplo", "y")));
    }

    @Test
    void gravacaoConcorrenteNaoGastaOMesmoSaldoDuasVezes() throws Exception {
        register("Piloto9");
        giveCoins("Piloto9", 1000);
        var a = users.findByUsernameKey("piloto9").orElseThrow();
        var b = users.findByUsernameKey("piloto9").orElseThrow();
        a.setCoins(a.getCoins() - 1000);
        users.save(a);
        b.setCoins(b.getCoins() - 1000);   // cópia desatualizada: o @Version recusa
        assertThrows(OptimisticLockingFailureException.class, () -> users.save(b));
    }
}
