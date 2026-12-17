package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.tuning.NitroService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Desempenho: compra do turbo (três níveis), do kit e dos cilindros de nitro, consumo do nitro contado pelo
 * servidor (só ligado, nunca sem carga) e tudo salvo na garagem do jogador.
 */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test",
        "spring.data.mongodb.database=cargame_test"})
@AutoConfigureMockMvc
class TuningApiTest {
    // chevette no catalog.json: cilindro de 2,3 kg, 0,092 kg/s; turbo 900 / 2000 / 3500; kit 1500; 70 por kg
    private static final double TANK = 2.3, FLOW = 0.092;

    @Autowired MockMvc mvc;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;
    @Autowired NitroService nitro;
    @Autowired ObjectMapper json;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
    }

    private Cookie playerWithChevette(String name, long coins) throws Exception {
        var res = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + name + "\",\"password\":\"segredo1\"}"))
                .andExpect(status().isCreated()).andReturn();
        Cookie c = res.getResponse().getCookie("CG_SESSION");
        mvc.perform(post("/api/garage/starter").cookie(c).contentType(MediaType.APPLICATION_JSON).content("{\"carId\":\"chevette\"}"))
                .andExpect(status().isOk());
        UserAccount u = users.findByUsernameKey(name.toLowerCase()).orElseThrow();
        u.setCoins(coins);
        users.save(u);
        return c;
    }

    private String userId(String name) {
        return users.findByUsernameKey(name.toLowerCase()).orElseThrow().getId();
    }

    private double charge(String name) {
        return users.findByUsernameKey(name.toLowerCase()).orElseThrow().car("chevette").orElseThrow().nitroCharge();
    }

    private org.springframework.test.web.servlet.ResultActions postJson(Cookie c, String path, String body) throws Exception {
        return mvc.perform(post(path).cookie(c).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    /** Dá um caminhão (Actros) ao jogador, guardado na garagem 1 de Salto. */
    private void giveTruck(String name) {
        UserAccount u = users.findByUsernameKey(name.toLowerCase()).orElseThrow();
        br.com.cargame.garage.OwnedCar truck = new br.com.cargame.garage.OwnedCar("caminhao-1", "actros", null);
        u.park(truck, "salto-1", 4);
        u.getCars().add(truck);
        users.save(u);
    }

    @Test
    void ultraPropulsoresSoNoCaminhaoPagamADiferencaEVoltarEDeGraca() throws Exception {
        // catalog.json: 4000 / 9000 / 16000 / 26000 (preço total de cada nível)
        mvc.perform(get("/api/catalog")).andExpect(status().isOk())
                .andExpect(jsonPath("$.performance.thrusters.cars[0]").value("actros"))
                .andExpect(jsonPath("$.performance.thrusters.levels.length()").value(4))
                .andExpect(jsonPath("$.performance.thrusters.levels[3].price").value(26000));
        Cookie c = playerWithChevette("Jato1", 30000);
        giveTruck("Jato1");
        // carro comum não aceita
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"chevette\",\"level\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("thrusters_unsupported"));
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":2}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(9000))
                .andExpect(jsonPath("$.profile.coins").value(21000));
        // subir paga só a diferença
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":4}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(17000))
                .andExpect(jsonPath("$.profile.coins").value(4000));
        // voltar, tirar e recolocar: de graça
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":1}").andExpect(jsonPath("$.cost").value(0));
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":0}").andExpect(jsonPath("$.cost").value(0));
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":4}").andExpect(jsonPath("$.cost").value(0));
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":5}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_thrusters"));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.coins").value(4000))
                .andExpect(jsonPath("$.cars[1].thrusters").value(4)).andExpect(jsonPath("$.cars[1].thrustersOwned").value(4))
                .andExpect(jsonPath("$.cars[0].thrusters").value(0));
    }

    @Test
    void ultraPropulsoresSemMoedasNaoInstalam() throws Exception {
        Cookie c = playerWithChevette("Jato2", 3000);
        giveTruck("Jato2");
        postJson(c, "/api/garage/thrusters", "{\"carId\":\"caminhao-1\",\"level\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.coins").value(3000)).andExpect(jsonPath("$.cars[1].thrusters").value(0));
    }

    @Test
    void catalogoTrazOsNiveisDoTurboEONitroDeCadaCarro() throws Exception {
        mvc.perform(get("/api/catalog")).andExpect(status().isOk())
                .andExpect(jsonPath("$.performance.turbo.length()").value(3))
                .andExpect(jsonPath("$.performance.turbo[2].price").value(3500))
                .andExpect(jsonPath("$.performance.nitroKit.price").value(1500))
                .andExpect(jsonPath("$.performance.nitroTank.pricePerKg").value(70))
                .andExpect(jsonPath("$.cars[0].nitro.tankKg").value(TANK))
                .andExpect(jsonPath("$.cars[0].nitro.flowKgS").value(FLOW));
    }

    @Test
    void turboPagaSoADiferencaAoSubirEVoltarOuRecolocarEDeGraca() throws Exception {
        Cookie c = playerWithChevette("Turbinado1", 5000);
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":1}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(900))
                .andExpect(jsonPath("$.profile.coins").value(4100))
                .andExpect(jsonPath("$.profile.cars[0].turbo").value(1));
        // do básico ao avançado: 3500 - 900
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":3}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(2600))
                .andExpect(jsonPath("$.profile.cars[0].turboOwned").value(3));
        // voltar ao intermediário, ao original e recolocar o avançado: de graça
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":2}").andExpect(jsonPath("$.cost").value(0));
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":0}").andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.cars[0].turbo").value(0));
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":3}").andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.coins").value(1500));
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":4}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_turbo"));
        // carro que não é do jogador
        postJson(c, "/api/garage/turbo", "{\"carId\":\"saveiro\",\"level\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("not_owned"));
        // fica salvo na conta (o que os outros jogadores recebem na sala também)
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].turbo").value(3));
    }

    @Test
    void pecaDeMotorCompradaUmaVezTrocarERecolocarEDeGraca() throws Exception {
        Cookie c = playerWithChevette("Preparador1", 3000);
        mvc.perform(get("/api/catalog")).andExpect(jsonPath("$.performance.parts.categories[0].id").value("intake"));
        // comando bravo (opção 2): 1200
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"cam\",\"option\":2}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1200))
                .andExpect(jsonPath("$.profile.coins").value(1800))
                .andExpect(jsonPath("$.profile.cars[0].parts.cam").value(2))
                .andExpect(jsonPath("$.profile.cars[0].partsOwned.cam").value(2));
        // o de rua (opção 1) é outra peça: 600; voltar para o bravo e para o original é de graça
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"cam\",\"option\":1}")
                .andExpect(jsonPath("$.cost").value(600)).andExpect(jsonPath("$.profile.cars[0].partsOwned.cam").value(3));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"cam\",\"option\":2}").andExpect(jsonPath("$.cost").value(0));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"cam\",\"option\":0}")
                .andExpect(jsonPath("$.cost").value(0)).andExpect(jsonPath("$.profile.cars[0].parts.cam").doesNotExist());
        // sem moedas não instala; peça ou opção que não existe
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"crank\",\"option\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"head\",\"option\":2}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_part"));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"spoiler\",\"option\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_part"));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.coins").value(1200))
                .andExpect(jsonPath("$.cars[0].partsOwned.cam").value(3));
    }

    @Test
    void pressaoDoTurboSoComEcuProgramavelETurboEVoltaAoTrocarDeKit() throws Exception {
        Cookie c = playerWithChevette("Preparador2", 10000);
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":1.2}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("ecu_required"));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"ecu\",\"option\":2}").andExpect(jsonPath("$.cost").value(1600));
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":1.2}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("turbo_required"));
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":3}").andExpect(status().isOk());
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":3.0}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_boost"));
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":1.234}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.cars[0].boost").value(1.23));
        // outro kit: volta para a wastegate dele
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":2}")
                .andExpect(jsonPath("$.profile.cars[0].boost").doesNotExist());
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":1.0}").andExpect(status().isOk());
        // tirar a ECU programável também
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"ecu\",\"option\":1}")
                .andExpect(jsonPath("$.profile.cars[0].boost").doesNotExist());
    }

    @Test
    void dieselOriginalDoCaminhaoSoAceitaPecasDeMotorDepoisDaTrocaDeMotor() throws Exception {
        Cookie c = playerWithChevette("Preparador3", 50000);
        giveTruck("Preparador3");
        // o diesel original não é modelado: sem preparação de motor nem ajuste de pressão
        postJson(c, "/api/garage/part", "{\"carId\":\"caminhao-1\",\"part\":\"intake\",\"option\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("parts_unsupported"));
        // peças de chassi valem para qualquer veículo
        postJson(c, "/api/garage/part", "{\"carId\":\"caminhao-1\",\"part\":\"brakePads\",\"option\":1}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(250));
        // com um motor trocado, a preparação passa a valer
        postJson(c, "/api/garage/engine", "{\"carId\":\"caminhao-1\",\"engine\":\"gm_ls3_62\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(9000));   // cofre do caminhão: cabe tudo
        postJson(c, "/api/garage/part", "{\"carId\":\"caminhao-1\",\"part\":\"intake\",\"option\":1}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(250));
        // voltando ao diesel, as peças de motor saem (as de chassi ficam)
        postJson(c, "/api/garage/engine", "{\"carId\":\"caminhao-1\",\"engine\":null}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.cars[1].parts.intake").doesNotExist())
                .andExpect(jsonPath("$.profile.cars[1].parts.brakePads").value(1));
    }

    @Test
    void trocaDeMotorPagaUmaVezComAdaptacaoAoCofreEVoltarAoOriginalEDeGraca() throws Exception {
        Cookie c = playerWithChevette("Swap1", 30000);
        // LS3 (porte 4) no Chevette (cofre 3): motor + 25% de adaptação = 11.250
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"gm_ls3_62\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(11250))
                .andExpect(jsonPath("$.profile.coins").value(18750))
                .andExpect(jsonPath("$.profile.cars[0].engine").value("gm_ls3_62"))
                .andExpect(jsonPath("$.profile.cars[0].enginesOwned[0]").value("gm_ls3_62"));
        // motor que cabe no cofre: só o preço do motor
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"vw_ea111_10\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(700));
        // voltar ao original (null ou o id dele) e recolocar um motor já comprado: de graça
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"gm_16s_chevette\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.cars[0].engine").doesNotExist());
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"gm_ls3_62\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.coins").value(18050));
        // fica salvo na conta (sair e entrar de novo)
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].engine").value("gm_ls3_62"))
                .andExpect(jsonPath("$.cars[0].enginesOwned.length()").value(2));
        // motor desconhecido e sem moedas
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"motor_x\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_engine"));
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"bugatti_w16_80\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
    }

    @Test
    void trocaDeMotorZeraAPressaoAjustadaEOTurboDeFabricaDoMotorNovoAceitaAjuste() throws Exception {
        Cookie c = playerWithChevette("Swap2", 60000);
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"ecu\",\"option\":2}").andExpect(status().isOk());
        // Chevette aspirado: sem turbo não ajusta
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":1.0}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("turbo_required"));
        // 2JZ-GTE tem turbo de fábrica: a ECU programável ajusta a pressão sem kit
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":\"toyota_2jzgte\"}").andExpect(status().isOk());
        postJson(c, "/api/garage/boost", "{\"carId\":\"chevette\",\"bar\":1.1}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.profile.cars[0].boost").value(1.1));
        // outro motor, outra wastegate
        postJson(c, "/api/garage/engine", "{\"carId\":\"chevette\",\"engine\":null}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.profile.cars[0].boost").doesNotExist());
    }

    @Test
    void pecasDeChassiFreiosPneusTransmissaoESuspensaoCompradasUmaVez() throws Exception {
        Cookie c = playerWithChevette("Chassi1", 10000);
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"handbrake\",\"option\":2}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(700))
                .andExpect(jsonPath("$.profile.cars[0].parts.handbrake").value(2));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"tires\",\"option\":3}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1300));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"clutch\",\"option\":1}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(600));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"suspension\",\"option\":2}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1500));
        // voltar ao original e recolocar: de graça
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"tires\",\"option\":0}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.profile.cars[0].parts.tires").doesNotExist());
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"tires\",\"option\":3}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(0))
                .andExpect(jsonPath("$.profile.coins").value(10000 - 700 - 1300 - 600 - 1500));
        postJson(c, "/api/garage/part", "{\"carId\":\"chevette\",\"part\":\"tires\",\"option\":5}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_part"));
    }

    @Test
    void turboSemMoedasNaoInstala() throws Exception {
        Cookie c = playerWithChevette("Turbinado2", 500);
        postJson(c, "/api/garage/turbo", "{\"carId\":\"chevette\",\"level\":1}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("insufficient_coins"));
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].turbo").value(0)).andExpect(jsonPath("$.coins").value(500));
    }

    @Test
    void kitDeNitroUmaVezECilindroSoComKitENaoCheio() throws Exception {
        Cookie c = playerWithChevette("Nitro1", 3000);
        // cilindro sem kit: não
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nitro_kit_required"));
        postJson(c, "/api/garage/nitro-kit", "{\"carId\":\"chevette\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(1500))
                .andExpect(jsonPath("$.profile.cars[0].nitroKit").value(true))
                .andExpect(jsonPath("$.profile.cars[0].nitro").value(0.0));    // o kit vem vazio
        postJson(c, "/api/garage/nitro-kit", "{\"carId\":\"chevette\"}")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("nitro_kit_installed"));
        // cilindro: 2,3 kg x 70 = 161
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.cost").value(161))
                .andExpect(jsonPath("$.profile.cars[0].nitro").value(TANK))
                .andExpect(jsonPath("$.profile.coins").value(3000 - 1500 - 161));
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nitro_full"));
    }

    @Test
    void nitroSoGastaLigadoPeloRelogioDoServidorEOGastoFicaSalvo() throws Exception {
        Cookie c = playerWithChevette("Nitro2", 3000);
        postJson(c, "/api/garage/nitro-kit", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        String id = userId("Nitro2");
        long t0 = 1_000_000;
        // ligado por 5 s (pacotes a cada 100 ms, como na sala): gasta 5 x 0,092
        assertTrue(nitro.update(id, "chevette", true, t0, NitroService.SOCKET_MAX_GAP_MS).allowed());
        for (long t = t0 + 100; t < t0 + 5000; t += 100)
            assertTrue(nitro.update(id, "chevette", true, t, NitroService.SOCKET_MAX_GAP_MS).allowed());
        NitroService.Update off = nitro.update(id, "chevette", false, t0 + 5000, NitroService.SOCKET_MAX_GAP_MS);
        assertFalse(off.allowed());
        assertTrue(off.report());
        assertEquals(TANK - 5 * FLOW, off.charge(), 0.002);
        assertEquals(TANK - 5 * FLOW, charge("Nitro2"), 0.002);   // gravado no banco
        // desligado: nada é gasto, por mais tempo que passe
        assertFalse(nitro.update(id, "chevette", false, t0 + 60_000, NitroService.SOCKET_MAX_GAP_MS).report());
        assertEquals(TANK - 5 * FLOW, charge("Nitro2"), 0.002);
        // aba escondida/conexão parada com o bit ligado: cada intervalo conta no máximo 350 ms
        long t1 = t0 + 100_000;
        nitro.update(id, "chevette", true, t1, NitroService.SOCKET_MAX_GAP_MS);
        nitro.update(id, "chevette", true, t1 + 10_000, NitroService.SOCKET_MAX_GAP_MS);
        off = nitro.update(id, "chevette", false, t1 + 20_000, NitroService.SOCKET_MAX_GAP_MS);
        assertEquals(TANK - 5 * FLOW - 0.7 * FLOW, off.charge(), 0.002);
        // o perfil mostra o que resta (sair e entrar de novo não muda nada)
        mvc.perform(get("/api/me").cookie(c)).andExpect(jsonPath("$.cars[0].nitro").value(off.charge()));
    }

    @Test
    void nitroAcabaSozinhoENaoLigaSemCarga() throws Exception {
        Cookie c = playerWithChevette("Nitro3", 3000);
        postJson(c, "/api/garage/nitro-kit", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        String id = userId("Nitro3");
        // kit vazio: não liga (nem pelo REST, nem pela sala)
        postJson(c, "/api/nitro", "{\"carId\":\"chevette\",\"on\":true}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nitro_empty"));
        NitroService.Update refused = nitro.update(id, "chevette", true, 0, NitroService.SOCKET_MAX_GAP_MS);
        assertFalse(refused.allowed());
        assertTrue(refused.empty());
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        // segurando o botão além do que o cilindro aguenta (2,3 / 0,092 = 25 s): desliga sozinho e zera
        long t0 = 5_000_000;
        nitro.update(id, "chevette", true, t0, NitroService.REST_MAX_GAP_MS);
        NitroService.Update end = nitro.update(id, "chevette", true, t0 + 40_000, NitroService.REST_MAX_GAP_MS);
        assertFalse(end.allowed());
        assertTrue(end.empty());
        assertEquals(0, end.charge(), 1e-9);
        assertEquals(0, charge("Nitro3"), 1e-9);
        assertFalse(nitro.isActive(id));
        assertFalse(nitro.update(id, "chevette", true, t0 + 41_000, NitroService.SOCKET_MAX_GAP_MS).allowed());
        // vazio, o cilindro novo pode ser comprado
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
    }

    @Test
    void nitroPeloRestLigaEDesligaEGastaOTempoEntreOsDois() throws Exception {
        Cookie c = playerWithChevette("Nitro4", 3000);
        postJson(c, "/api/nitro", "{\"carId\":\"chevette\",\"on\":true}")
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nitro_kit_required"));
        postJson(c, "/api/garage/nitro-kit", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        postJson(c, "/api/garage/nitro-tank", "{\"carId\":\"chevette\"}").andExpect(status().isOk());
        postJson(c, "/api/nitro", "{\"carId\":\"chevette\",\"on\":true}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true)).andExpect(jsonPath("$.tank").value(TANK));
        Thread.sleep(400);
        String body = postJson(c, "/api/nitro", "{\"carId\":\"chevette\",\"on\":false}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(false))
                .andReturn().getResponse().getContentAsString();
        JsonNode state = json.readTree(body);
        double used = TANK - state.path("charge").asDouble();
        assertTrue(used >= 0.4 * FLOW - 0.002 && used < 3 * FLOW, "gasto " + used);
        assertEquals(state.path("charge").asDouble(), charge("Nitro4"), 1e-9);
    }
}
