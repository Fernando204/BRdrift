package br.com.cargame.mp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import br.com.cargame.common.ApiException;
import br.com.cargame.config.GameProperties;
import br.com.cargame.garage.ProfileService;
import br.com.cargame.race.CarClasses;
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.race.RaceService;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Corridas de rua de uma sala: espera, largada com NPCs, checkpoints, chegada, prêmio único e abandonos. */
class RoomRaceTest {
    static final GameProperties.Race CFG = new GameProperties.Race(25, 6000, 1.04, 1.24, 45, 20, 150, 0.6, 95, 6, 5, 180);
    // percurso de teste: largada na origem, 3 checkpoints por volta (o último é a linha), 2 voltas
    static final RaceCatalog.Race RACE = new RaceCatalog.Race("teste", "salto", "Teste", "circuit", "race", 2, 900, 1800,
            new int[] {300, 150, 75}, new double[] {0, 0},
            new double[][] {{300, 0, 12}, {300, 300, 12}, {0, 0, 12}},
            Map.of("chevette", 100.0, "porsche", 80.0), null);
    static final RaceCatalog.Race DRIFT = new RaceCatalog.Race("drift", "salto", "Drift", "sprint", "drift", 1, 900, 900,
            new int[] {800, 400, 200}, new double[] {0, 0},
            new double[][] {{300, 0, 12}, {300, 300, 12}, {0, 0, 12}},
            Map.of("chevette", 50.0, "porsche", 40.0), new double[] {15000, 9000, 4000});
    static final RaceCatalog.Race ATTACK = new RaceCatalog.Race("attack", "salto", "Attack", "circuit", "timeattack", 1, 900, 900,
            new int[] {1200, 600, 300}, new double[] {0, 0},
            new double[][] {{300, 0, 12}, {300, 300, 12}, {0, 0, 12}},
            Map.of("chevette", 50.0, "porsche", 40.0), new double[] {1.1, 1.22, 1.38});

    static final CarClasses CLASSES = CarClasses.load(RoomTaxiTest.JSON);

    Room room;
    RoomRace race;
    RaceService service;
    AtomicLong now;

    @BeforeEach
    void setUp() {
        room = new Room("r", "Teste", "salto", 8, null, null);
        service = mock(RaceService.class);
        when(service.settle(any())).thenAnswer(inv -> {
            RaceService.Settlement s = inv.getArgument(0);
            return new RaceService.Result(s.valid() ? s.prize() : 0, 1000, s.ms(), true, 1, 1, 1);
        });
        now = new AtomicLong(1_000_000);
        race = new RoomRace(room, RoomTaxiTest.JSON, new RaceCatalog(List.of(RACE, DRIFT, ATTACK)), service, CFG, Runnable::run, now::get,
                new Random(3), id -> id.equals("taxista"));
    }

    @Test
    void motoNaoEntraEmCorrida() throws Exception {
        RoomTaxiTest.Client c = client("motoqueiro", "yzf_r1");
        ProfileService.Look l = c.player.look();
        c.player.look(new ProfileService.Look(l.id(), l.carId(), l.garage(), l.bay(), l.colors(), 0, l.kit(), l.kitOwned(), null, l.wheelsOwned(),
                0, 0, false, 0, Map.of(), Map.of(), null, false, null, 0, 0, null, List.of(), null, null, null, List.of(), null, null, null, null,
                List.of(), null, null, "moto"));
        var e = org.junit.jupiter.api.Assertions.assertThrows(br.com.cargame.common.ApiException.class, () -> race.open(c.player, RACE.id()));
        org.junit.jupiter.api.Assertions.assertTrue(e.getMessage().contains("só de carro"));
    }

    RoomTaxiTest.Client client(String id, String carId) throws Exception {
        RoomTaxiTest.Client c = new RoomTaxiTest.Client(id, room);
        c.player.look(new ProfileService.Look(id + "-car", carId, "salto-1", 0, Map.of(), 0, List.of(), List.of(), null, List.of(),
                0, 0, false, 0, Map.of(), Map.of(), null, false, null, 0, 0, null, List.of(), null, null, null, List.of(), null, null, null, null, List.of(), null, null));
        c.at(5, -10, 0, 0);
        return c;
    }

    /** Passa pelos checkpoints de uma volta, `seconds` segundos em cada trecho. */
    void lap(RoomTaxiTest.Client c, double seconds) {
        for (double[] cp : RACE.checkpoints()) {
            now.addAndGet(Math.round(seconds * 1000));
            c.at(cp[0] + 3, cp[1], 0, 0);
            race.onState(c.player);
        }
    }

    @Test
    void abrirExigeCarroPertoDaLargada() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        a.at(500, 500, 0, 0);
        ApiException far = assertThrows(ApiException.class, () -> race.open(a.player, "teste"));
        assertEquals("race_far", far.code());
        a.onFoot(0, 0);
        assertEquals("race_car", assertThrows(ApiException.class, () -> race.open(a.player, "teste")).code());
        RoomTaxiTest.Client t = client("taxista", "chevette");
        assertEquals("race_taxi", assertThrows(ApiException.class, () -> race.open(t.player, "teste")).code());
        a.at(10, 5, 0, 0);
        race.open(a.player, "teste");
        JsonNode ev = a.last("race_event").path("event");
        assertEquals("lobby", ev.path("phase").asText());
        assertEquals("a", ev.path("host").asText());
        assertEquals(1, ev.path("entrants").size());
    }

    @Test
    void largadaComNpcsEVagasDiferentes() throws Exception {
        RoomTaxiTest.Client a = client("a", "porsche"), b = client("b", "chevette");
        race.open(a.player, "teste");
        race.open(b.player, "teste");
        assertEquals("race_host", assertThrows(ApiException.class, () -> race.go(b.player)).code());
        race.go(a.player);
        JsonNode ev = b.last("race_event").path("event");
        assertEquals("run", ev.path("phase").asText());
        assertEquals(1_000_000 + 6000, ev.path("goAt").asLong());
        assertEquals(80_000, ev.path("par").asLong(), "ritmo pelo carro mais rápido do grid (Porsche)");
        assertEquals(4, ev.path("npcs").size());
        Set<Integer> slots = new HashSet<>();
        ev.path("entrants").forEach(x -> slots.add(x.path("slot").asInt()));
        ev.path("npcs").forEach(n -> {
            slots.add(n.path("slot").asInt());
            long f = n.path("finishMs").asLong();
            assertTrue(f >= 80_000 * 1.04 - 1 && f <= 100_000 * 1.24 + 1, "do ritmo do mais rápido ao do mais lento: " + f);
        });
        assertEquals("A", ev.path("class").asText(), "a classe é a do carro de quem abriu");
        Set<String> cars = Set.copyOf(CLASSES.rivalCars(3));
        ev.path("npcs").forEach(n -> assertTrue(cars.contains(n.path("carId").asText()), "NPC com carro da classe"));
        assertEquals(6, slots.size(), "cada carro numa vaga");
        // ninguém mais entra depois da largada
        RoomTaxiTest.Client c = client("c", "chevette");
        assertEquals("race_running", assertThrows(ApiException.class, () -> race.open(c.player, "teste")).code());
    }

    @Test
    void carroDeClasseMaiorNaoEntra() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette"), b = client("b", "porsche"), c = client("c", "chevette");
        race.open(a.player, "teste");
        assertEquals("race_class", assertThrows(ApiException.class, () -> race.open(b.player, "teste")).code());
        // entrou com o Chevette e trocou pelo Porsche na espera: fica de fora na largada
        race.open(c.player, "teste");
        c.player.look(b.player.look());
        race.go(a.player);
        assertNotNull(c.last("race_error"));
        JsonNode ev = a.last("race_event").path("event");
        assertEquals("D", ev.path("class").asText());
        assertEquals(1, ev.path("entrants").size());
        assertEquals(5, ev.path("npcs").size());
        assertFalse(race.inRace("c"));
        // desafio de drift: sem classe
        race.open(b.player, "drift");
        assertFalse(b.last("race_event").path("event").has("class"));
    }

    @Test
    void chegadaPagaPelaColocacaoUmaVez() throws Exception {
        RoomTaxiTest.Client a = client("a", "porsche");
        race.open(a.player, "teste");
        race.go(a.player);
        // antes do "VAI" nada conta
        a.at(300, 0, 0, 0);
        race.onState(a.player);
        assertNull(a.last("race_cp"));
        now.addAndGet(6000);
        lap(a, 12);
        lap(a, 12);   // 72 s: mais rápido que todos os NPCs (>= 83,2 s)
        JsonNode fin = a.last("race_finish");
        assertNotNull(fin);
        assertEquals(72_000, fin.path("ms").asLong());
        assertEquals(1, fin.path("place").asInt());
        ArgumentCaptor<RaceService.Settlement> paid = ArgumentCaptor.forClass(RaceService.Settlement.class);
        verify(service).settle(paid.capture());
        assertEquals(300, paid.getValue().prize());
        assertTrue(paid.getValue().valid());
        JsonNode res = a.last("race_result");
        assertEquals(300, res.path("coins").asInt());
        assertFalse(race.inRace("a"), "quem chegou já pode abrir outra corrida");
        // mais estados depois da chegada não pagam de novo
        lap(a, 12);
        verify(service).settle(any());
        // a corrida acaba quando o último NPC chega: o resultado traz todos, em ordem
        now.addAndGet(200_000);
        race.tick();
        JsonNode end = a.last("race_end");
        assertNotNull(end);
        assertEquals(6, end.path("results").size(), "o jogador e os 5 NPCs");
        assertEquals("a", end.path("results").get(0).path("user").asText());
        assertEquals(0, race.eventCount());
        assertNotNull(a.last("race_event_del"));
    }

    @Test
    void tempoImpossivelNaoPaga() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "teste");
        race.go(a.player);
        now.addAndGet(6000);
        lap(a, 1);    // 300 m em 1 s
        JsonNode out = a.last("race_out");
        assertNotNull(out);
        assertTrue(out.path("reason").asText().contains("inválida"));
        verify(service, never()).settle(any());
        assertEquals(0, race.eventCount(), "sem ninguém na pista, a corrida acaba");
    }

    @Test
    void chegadaRapidaDemaisParaOCarroEInvalida() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "teste");
        race.go(a.player);
        now.addAndGet(6000);
        lap(a, 8);   // 6 x 300 m em 48 s: possível entre checkpoints (37 m/s), mas < 60% do tempo do Chevette (100 s)
        lap(a, 8);
        ArgumentCaptor<RaceService.Settlement> paid = ArgumentCaptor.forClass(RaceService.Settlement.class);
        verify(service).settle(paid.capture());
        assertFalse(paid.getValue().valid());
        assertEquals(0, paid.getValue().prize());
    }

    @Test
    void esperaEAbandonos() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette"), b = client("b", "chevette");
        race.open(a.player, "teste");
        race.open(b.player, "teste");
        race.leave(a.player);                 // o anfitrião sai: o próximo assume
        assertEquals("b", b.last("race_event").path("event").path("host").asText());
        race.leave(b.player);                 // ninguém esperando: a corrida some
        assertEquals(0, race.eventCount());
        assertNotNull(b.last("race_event_del"));

        race.open(a.player, "teste");
        now.addAndGet(25_000);
        race.tick();                          // fim da espera: largada sozinho contra 5 NPCs
        assertEquals(5, a.last("race_event").path("event").path("npcs").size());
        now.addAndGet(6000 + 151_000);
        race.onState(a.player);
        race.tick();                          // parado demais (com sinal: quem cai tem outro prazo)
        assertTrue(a.last("race_out").path("reason").asText().contains("parado"));
        assertEquals(0, race.eventCount());
    }

    @Test
    void sairDaSalaOuDoMapaAbandona() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette"), b = client("b", "chevette");
        race.open(a.player, "teste");
        race.open(b.player, "teste");
        race.go(a.player);
        now.addAndGet(6000);
        b.player.map("jua");
        race.onMapChange(b.player);
        assertEquals("Mudou de cidade.", a.last("race_out").path("reason").asText());
        a.onFoot(10, 10);
        race.onState(a.player);
        now.addAndGet(21_000);
        race.onState(a.player);
        assertEquals("Saiu do carro.", a.last("race_out").path("reason").asText());
        List<String> types = new ArrayList<>();
        a.got.forEach(m -> types.add(m.path("t").asText()));
        assertTrue(types.contains("race_end"));
    }

    /** A mesma conta volta à sala com outro WebSocket. */
    RoomTaxiTest.Client back(RoomTaxiTest.Client old) throws Exception {
        RoomTaxiTest.Client c = new RoomTaxiTest.Client(old.player.userId(), room);
        c.player.look(old.player.look());
        race.onJoin(c.player);
        return c;
    }

    void lose(RoomTaxiTest.Client c) {
        room.remove(c.player.userId());
        race.onLeave(c.player, true);
    }

    @Test
    void quedaNaCorridaGuardaAVagaEContaOsCheckpointsDaVolta() throws Exception {
        RoomTaxiTest.Client a = client("a", "porsche"), b = client("b", "porsche");
        race.open(a.player, "teste");
        race.open(b.player, "teste");
        race.go(a.player);
        now.addAndGet(6000);
        race.onState(b.player);
        lap(a, 13);                                        // 39 s, 3 checkpoints
        lose(a);
        assertTrue(b.last("race_away").path("away").asBoolean());
        assertNull(b.last("race_out"), "cair não é abandonar");
        now.addAndGet(60_000);
        race.onState(b.player);
        race.tick();
        a = back(a);
        JsonNode me = a.last("race_world").path("events").get(0).path("entrants").get(0);
        assertEquals(3, me.path("cp").asInt());
        assertFalse(me.has("away"));
        assertFalse(b.last("race_away").path("away").asBoolean());
        String id = a.last("race_world").path("events").get(0).path("id").asText();
        // completou a volta que faltava sem conexão: 52, 65 e 78 s (o primeiro da lista o servidor já tinha)
        race.resume(a.player, id, 2, new long[] {39_000, 52_000, 65_000, 78_000}, -1);
        JsonNode fin = b.last("race_finish");
        assertEquals(78_000, fin.path("ms").asLong(), "vale a hora da chegada, não a da volta");
        assertTrue(fin.path("valid").asBoolean());
        assertEquals(300, a.last("race_result").path("coins").asInt());
        race.resume(a.player, id, 2, new long[] {39_000, 52_000, 65_000, 78_000}, -1);
        verify(service).settle(any());
    }

    @Test
    void temposSoValemDepoisDeUmaQuedaEDentroDosLimites() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "teste");
        race.go(a.player);
        String id = a.last("race_event").path("event").path("id").asText();
        now.addAndGet(6000);
        for (int i = 0; i < 40; i++) { now.addAndGet(500); race.onState(a.player); }   // 20 s com sinal, parado na largada
        race.resume(a.player, id, 0, new long[] {5_000, 10_000}, -1);
        assertNull(a.last("race_cp"), "com sinal quem mede é o servidor");
        lose(a);
        now.addAndGet(5_000);
        a = back(a);
        race.resume(a.player, id, 0, new long[] {5_000}, -1);
        assertEquals(18_000, a.last("race_cp").path("ms").asLong(), "nunca antes do último estado (menos a folga)");
        race.resume(a.player, id, 1, new long[] {18_500}, -1);        // 300 m em meio segundo
        assertTrue(a.last("race_out").path("reason").asText().contains("inválida"));
        verify(service, never()).settle(any());
    }

    @Test
    void quemNaoVoltaSaiDepoisDoPrazo() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette"), b = client("b", "chevette");
        race.open(a.player, "teste");
        race.open(b.player, "teste");
        lose(a);                                           // caiu na espera: larga do mesmo jeito
        race.go(back(a).player);
        lose(a);
        now.addAndGet(6000 + 170_000);
        race.onState(b.player);
        race.tick();
        assertTrue(race.inRace("a"));
        now.addAndGet(20_000);
        race.onState(b.player);
        race.tick();
        List<String> reasons = new ArrayList<>();
        b.got.stream().filter(m -> "race_out".equals(m.path("t").asText())).forEach(m -> reasons.add(m.path("reason").asText()));
        assertTrue(reasons.contains("Ficou sem conexão tempo demais."), reasons.toString());
        assertFalse(race.inRace("a"));
    }

    @Test
    void salaVaziaEsperaQuemCaiuEGuardaOResultado() throws Exception {
        RoomTaxiTest.Client a = client("a", "porsche");
        race.open(a.player, "teste");
        race.go(a.player);
        now.addAndGet(6000);
        lap(a, 13);
        lap(a, 13);                                        // chegou: 78 s; os NPCs ainda correm
        lose(a);                                           // sala vazia e ele já chegou: a corrida acaba sem ele
        now.addAndGet(200_000);
        race.tick();
        assertEquals(0, race.eventCount());
        assertFalse(race.idle());
        a = back(a);
        assertNotNull(a.last("race_end"));
        room.remove("a");
        race.onLeave(a.player, false);
        assertTrue(race.idle());
    }

    @Test
    void sinalAtrasadoEmBlocoNaoInvalida() throws Exception {
        RoomTaxiTest.Client a = client("a", "porsche");
        race.open(a.player, "teste");
        race.go(a.player);
        String id = a.last("race_event").path("event").path("id").asText();
        now.addAndGet(6000 + 8_000);                       // 8 s sem nada, e tudo chega de uma vez
        for (double[] cp : RACE.checkpoints()) { a.at(cp[0], cp[1], 0, 0); race.onState(a.player); }
        assertNull(a.last("race_out"));
        race.resume(a.player, id, 0, new long[] {4_000, 7_900}, -1);
        assertEquals(2, a.last("race_cp").path("cp").asInt());
        assertNull(a.last("race_out"));
    }

    @Test
    void voltarParaASalaDizendoACidadeDaCorridaNaoAbandona() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "teste");
        race.go(a.player);
        lose(a);
        a = back(a);
        race.onMapChange(a.player);                        // mesma cidade da corrida
        assertTrue(race.inRace("a"));
        a.player.map("jua");
        race.onMapChange(a.player);
        assertFalse(race.inRace("a"));
    }

    /** Uma volta no percurso de teste (os 3 checkpoints), `seconds` segundos em cada trecho. */
    void run(RoomTaxiTest.Client c, double seconds) {
        lap(c, seconds);
    }

    @Test
    void desafioDeDriftSemNpcsPagaPelaMedalha() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "drift");
        race.go(a.player);
        assertEquals(0, a.last("race_event").path("event").path("npcs").size(), "drift: sem pilotos NPC");
        assertEquals("drift", a.last("race_event").path("event").path("mode").asText());
        now.addAndGet(6000);
        run(a, 15);                       // 45 s: chegou, mas os pontos ainda não vieram
        assertNull(a.last("race_result"));
        race.score(a.player, 10_000);     // prata (9.000)
        ArgumentCaptor<RaceService.Settlement> paid = ArgumentCaptor.forClass(RaceService.Settlement.class);
        verify(service).settle(paid.capture());
        assertEquals(400, paid.getValue().prize());
        assertEquals(10_000, paid.getValue().score());
        assertEquals(2, a.last("race_result").path("medal").asInt());
    }

    @Test
    void driftSemPontosDepoisDaEsperaChegaComZero() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "drift");
        race.go(a.player);
        now.addAndGet(6000);
        run(a, 15);
        now.addAndGet(9000);
        race.tick();
        ArgumentCaptor<RaceService.Settlement> paid = ArgumentCaptor.forClass(RaceService.Settlement.class);
        verify(service).settle(paid.capture());
        assertEquals(0, paid.getValue().prize());
        assertEquals(0, paid.getValue().score());
    }

    @Test
    void pontosDeDriftImpossiveisNaoValem() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "drift");
        race.go(a.player);
        now.addAndGet(6000 + 2000);
        race.score(a.player, 1_000_000);  // 2 s de corrida: no máximo 7.000
        run(a, 15);
        ArgumentCaptor<RaceService.Settlement> paid = ArgumentCaptor.forClass(RaceService.Settlement.class);
        verify(service).settle(paid.capture());
        assertFalse(paid.getValue().valid());
        assertEquals(0, paid.getValue().prize());
    }

    @Test
    void timeAttackMedalhaPeloTempoDoCarro() throws Exception {
        RoomTaxiTest.Client a = client("a", "chevette");
        race.open(a.player, "attack");
        race.go(a.player);
        assertEquals(0, a.last("race_event").path("event").path("npcs").size(), "time attack: sem NPCs");
        now.addAndGet(6000);
        run(a, 19);                       // 57 s: ouro até 55 s (1,1 x 50), prata até 61 s
        ArgumentCaptor<RaceService.Settlement> paid = ArgumentCaptor.forClass(RaceService.Settlement.class);
        verify(service).settle(paid.capture());
        assertEquals(600, paid.getValue().prize());
        assertEquals(2, a.last("race_result").path("medal").asInt());
    }
}
