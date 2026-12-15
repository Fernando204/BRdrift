package br.com.cargame.mp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import br.com.cargame.common.ApiException;
import br.com.cargame.taxi.TaxiRules;
import br.com.cargame.taxi.TaxiRulesTest;
import br.com.cargame.taxi.TaxiService;
import br.com.cargame.taxi.TaxiSpots;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/** O táxi compartilhado de uma sala: reservas, aceite único, embarque, pagamento único e desconexões. */
class RoomTaxiTest {
    static final ObjectMapper JSON = new ObjectMapper();

    /** Jogador de teste que guarda tudo o que o servidor lhe enviou. */
    static class Client {
        final Player player;
        final List<JsonNode> got = new ArrayList<>();

        Client(String id, Room room) throws Exception {
            WebSocketSession ws = mock(WebSocketSession.class);
            when(ws.isOpen()).thenReturn(true);
            org.mockito.Mockito.doAnswer(inv -> {
                got.add(JSON.readTree(((TextMessage) inv.getArgument(0)).getPayload()));
                return null;
            }).when(ws).sendMessage(any(TextMessage.class));
            player = new Player(id, id, ws, null);
            assertTrue(room.add(player));
            player.room(room);
            player.map("salto");
        }

        void at(double x, double z, double vx, double vz) {
            player.state(0, new double[] {x, z, 0, vx, vz, 0, 0, 0, 0});
        }

        void onFoot(double x, double z) {
            player.state(128, new double[] {x, z, 0, x, z, 0, 0, 0});
        }

        JsonNode last(String type) {
            for (int i = got.size() - 1; i >= 0; i--) if (type.equals(got.get(i).path("t").asText())) return got.get(i);
            return null;
        }

        long count(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").asText())).count();
        }
    }

    Room room;
    RoomTaxi taxi;
    TaxiService service;
    AtomicLong now;
    TaxiSpots spots;

    @BeforeEach
    void setUp() {
        room = new Room("t", "Teste", "salto", 8, null, null);
        TaxiRules rules = new TaxiRules(TaxiRulesTest.config());
        service = mock(TaxiService.class);
        when(service.rules()).thenReturn(rules);
        when(service.settle(any())).thenAnswer(inv -> {
            TaxiService.Settlement s = inv.getArgument(0);
            return new TaxiService.Result(rules.fare(s.level(), s.billableMeters()), 200, Math.round(s.billableMeters()), s.seconds(), 1, 1, false,
                    s.passengerId() != null ? 1 : 0, null);
        });
        now = new AtomicLong(1_000_000);
        spots = new TaxiSpots(List.of(
                new TaxiSpots.Spot(0, "calcada", 0, 0, 0, 0, 0, "Rua A"),
                new TaxiSpots.Spot(1, "calcada", 1000, 0, 0, 1000, 0, "Rua B"),
                new TaxiSpots.Spot(2, "calcada", 0, 1000, 0, 0, 1000, "Rua C")));
        taxi = new RoomTaxi(room, JSON, spots, service, Runnable::run, now::get, new Random(7));
    }

    /** Põe um taxista em serviço no meio do mapa de teste. */
    Client driver(String id, double x, double z) throws Exception {
        Client c = new Client(id, room);
        c.at(x, z, 0, 0);
        taxi.toggle(c.player, true, 1);
        return c;
    }

    int firstNpc(Client observer) {
        taxi.tick();
        JsonNode npc = observer.last("taxi_npc");
        assertNotNull(npc, "o servidor deveria ter criado passageiros");
        return npc.path("npc").path("id").asInt();
    }

    @Test
    void taxiTrabalhaEmOutrasCidadesEPassageirosSaoDoMapaDoTaxista() throws Exception {
        spots = new TaxiSpots(java.util.Map.of(
                "salto", List.of(new TaxiSpots.Spot(0, "calcada", 0, 0, 0, 0, 0, "Rua A"), new TaxiSpots.Spot(1, "calcada", 1000, 0, 0, 1000, 0, "Rua B")),
                "jua", List.of(new TaxiSpots.Spot(0, "calcada", 0, 0, 0, 0, 0, "Rua J1"), new TaxiSpots.Spot(1, "calcada", 600, 0, 0, 600, 0, "Rua J2"))));
        taxi = new RoomTaxi(room, JSON, spots, service, Runnable::run, now::get, new Random(7));
        Client a = new Client("a", room), s = new Client("s", room);
        a.player.map("jua");
        a.at(300, 20, 0, 0);
        s.at(500, 300, 0, 0);
        taxi.toggle(a.player, true, 1);
        taxi.toggle(s.player, true, 1);
        taxi.tick();
        JsonNode first = a.last("taxi_npc").path("npc");
        assertEquals(2, a.got.stream().map(m -> m.path("npc").path("map").asText()).filter(m -> !m.isEmpty()).distinct().count(), "cada cidade tem os seus passageiros");
        int juaNpc = -1, saltoNpc = -1;
        for (JsonNode m : a.got) {
            if (!"taxi_npc".equals(m.path("t").asText())) continue;
            if ("jua".equals(m.path("npc").path("map").asText())) juaNpc = m.path("npc").path("id").asInt();
            else saltoNpc = m.path("npc").path("id").asInt();
        }
        assertNotNull(first);
        final int sn = saltoNpc, jn = juaNpc;
        assertEquals("taxi_map", assertThrows(ApiException.class, () -> taxi.accept(a.player, "N" + sn)).code());
        taxi.accept(a.player, "N" + jn);
        assertEquals("jua", a.last("taxi_ride").path("ride").path("map").asText());
    }

    @Test
    void passageirosSaoCriadosPeloServidorEVistosPorTodos() throws Exception {
        Client a = driver("a", 500, 300), b = new Client("b", room);
        b.at(480, 320, 0, 0);
        taxi.tick();
        assertTrue(taxi.npcCount() >= 1);
        assertEquals(a.count("taxi_npc"), b.count("taxi_npc"), "os dois jogadores recebem os mesmos passageiros");
        assertEquals(a.last("taxi_npc").path("npc").path("seed").asInt(), b.last("taxi_npc").path("npc").path("seed").asInt());
        JsonNode world = taxi.world(new Client("c", room).player);
        assertEquals(taxi.npcCount(), world.path("npcs").size());
    }

    @Test
    void doisTaxistasAceitandoOMesmoPassageiroSoUmGanha() throws Exception {
        Client a = driver("a", 500, 300), b = driver("b", 520, 310);
        int npc = firstNpc(a);
        taxi.accept(a.player, "N" + npc);
        ApiException e = assertThrows(ApiException.class, () -> taxi.accept(b.player, "N" + npc));
        assertEquals("taxi_taken", e.code());
        assertEquals("resv", taxi.npcState(npc));
        assertEquals(1, taxi.rideCount());
        assertEquals("a", b.last("taxi_npc").path("npc").path("d").asText(), "o outro taxista vê o passageiro reservado");
    }

    @Test
    void corridaCompletaPagaUmaVezEOPassageiroSome() throws Exception {
        Client a = driver("a", 500, 300), obs = new Client("o", room);
        obs.at(480, 320, 0, 0);
        int npc = firstNpc(a);
        taxi.accept(a.player, "N" + npc);
        JsonNode ride = a.last("taxi_ride").path("ride");
        double px = ride.path("px").asDouble(), pz = ride.path("pz").asDouble(), dx = ride.path("dx").asDouble(), dz = ride.path("dz").asDouble();
        a.at(px + 3, pz, 0, 0);                         // chega ao passageiro, parado
        taxi.board(a.player);
        assertEquals("in", taxi.npcState(npc));
        assertEquals("in", obs.last("taxi_npc").path("npc").path("st").asText(), "todos veem o passageiro dentro do carro");
        // dirige em linha reta até o destino, em passos de 20 m
        double dist = Math.hypot(dx - px, dz - pz), steps = Math.ceil(dist / 20);
        for (int i = 1; i <= steps; i++) {
            now.addAndGet(1700);
            double t = Math.min(1, i * 20 / dist);
            a.at(px + (dx - px) * t, pz + (dz - pz) * t, 12, 0);
            taxi.onState(a.player);
        }
        a.at(dx, dz, 0, 0);
        taxi.onState(a.player);
        verify(service, times(1)).settle(any());
        assertEquals("done", a.last("taxi_end").path("outcome").asText());
        assertEquals(1, a.count("taxi_end"));
        assertNotNull(obs.last("taxi_npc_del"), "o passageiro é removido da cena de todos");
        assertEquals(0, taxi.rideCount());
        taxi.onState(a.player);                         // pacotes seguintes não pagam de novo
        verify(service, times(1)).settle(any());
    }

    @Test
    void naoEmbarcaLongeNemRodandoRapido() throws Exception {
        Client a = driver("a", 500, 300);
        int npc = firstNpc(a);
        taxi.accept(a.player, "N" + npc);
        ApiException far = assertThrows(ApiException.class, () -> taxi.board(a.player));
        assertEquals("taxi_board", far.code());
        JsonNode ride = a.last("taxi_ride").path("ride");
        a.at(ride.path("px").asDouble() + 2, ride.path("pz").asDouble(), 20, 0);
        assertThrows(ApiException.class, () -> taxi.board(a.player));
        assertEquals("resv", taxi.npcState(npc));
    }

    @Test
    void quemTeletransportaNaoRecebe() throws Exception {
        Client a = driver("a", 500, 300);
        int npc = firstNpc(a);
        taxi.accept(a.player, "N" + npc);
        JsonNode ride = a.last("taxi_ride").path("ride");
        a.at(ride.path("px").asDouble(), ride.path("pz").asDouble(), 0, 0);
        taxi.board(a.player);
        now.addAndGet(60_000);
        a.at(ride.path("dx").asDouble(), ride.path("dz").asDouble(), 0, 0);   // salta direto ao destino
        taxi.onState(a.player);
        verify(service, never()).settle(any());
        assertEquals("invalid", a.last("taxi_end").path("outcome").asText());
    }

    @Test
    void taxistaDesconectandoLiberaOPassageiro() throws Exception {
        Client a = driver("a", 500, 300), b = driver("b", 520, 300);
        int npc = firstNpc(b);
        taxi.accept(a.player, "N" + npc);
        room.remove("a");
        taxi.onLeave(a.player);
        assertEquals("wait", taxi.npcState(npc));
        assertEquals(0, taxi.rideCount());
        assertFalse(taxi.isDriver("a"));
        taxi.accept(b.player, "N" + npc);               // outro taxista pode pegar o passageiro
        assertEquals("resv", taxi.npcState(npc));
        verify(service, never()).settle(any());
    }

    @Test
    void cancelarLiberaOPassageiroEBloqueiaOEncerramentoDoServico() throws Exception {
        Client a = driver("a", 500, 300);
        int npc = firstNpc(a);
        taxi.accept(a.player, "N" + npc);
        assertThrows(ApiException.class, () -> taxi.toggle(a.player, false, 0));   // não sai de serviço no meio da corrida
        taxi.cancel(a.player);
        assertEquals("wait", taxi.npcState(npc));
        assertEquals("cancelled", a.last("taxi_end").path("outcome").asText());
        taxi.toggle(a.player, false, 0);
        assertFalse(taxi.isDriver("a"));
    }

    @Test
    void pedidoDeJogadorChegaAosTaxistasEUmSoAceita() throws Exception {
        Client a = driver("a", 500, 300), b = driver("b", 520, 300), p = new Client("p", room);
        p.onFoot(100, 100);
        taxi.request(p.player, 900, 100, 500);
        assertEquals("searching", p.last("taxi_myreq").path("st").asText());
        String id = a.last("taxi_req").path("req").path("id").asText();
        assertEquals(id, b.last("taxi_req").path("req").path("id").asText());
        taxi.accept(a.player, id);
        assertThrows(ApiException.class, () -> taxi.accept(b.player, id));
        assertEquals("a", taxi.rideDriverOf("p"));
        assertEquals("accepted", p.last("taxi_myreq").path("st").asText());
        assertNotNull(p.last("taxi_ride"), "o passageiro recebe o motorista e a corrida");
        assertEquals("a", p.last("taxi_ride").path("ride").path("driverId").asText());
        // o taxista chega e o passageiro senta no banco (fluxo existente de passageiro): a corrida começa e é cobrada na chegada
        a.at(102, 100, 0, 0);
        taxi.onSeat("a", "p");
        assertEquals("ride", p.last("taxi_ride").path("ride").path("phase").asText());
        for (double x = 120; x <= 900; x += 20) {
            now.addAndGet(1500);
            a.at(x, 100, 13, 0);
            taxi.onState(a.player);
        }
        a.at(900, 100, 0, 0);
        taxi.onState(a.player);
        verify(service, times(1)).settle(any());
        assertEquals("done", p.last("taxi_end").path("outcome").asText());
    }

    @Test
    void passageiroDesconectandoCancelaACorridaDoTaxista() throws Exception {
        Client a = driver("a", 500, 300), p = new Client("p", room);
        p.onFoot(100, 100);
        taxi.request(p.player, 900, 100, 500);
        taxi.accept(a.player, a.last("taxi_req").path("req").path("id").asText());
        room.remove("p");
        taxi.onLeave(p.player);
        assertEquals(0, taxi.rideCount());
        assertEquals("cancelled", a.last("taxi_end").path("outcome").asText());
    }

    @Test
    void pedidoSemTaxistaOuSemSaldoERecusado() throws Exception {
        Client p = new Client("p", room);
        p.onFoot(100, 100);
        assertThrows(ApiException.class, () -> taxi.request(p.player, 900, 100, 500));         // ninguém em serviço
        driver("a", 500, 300);
        assertThrows(ApiException.class, () -> taxi.request(p.player, 900, 100, 3));           // sem saldo
        assertThrows(ApiException.class, () -> taxi.request(p.player, 110, 100, 500));         // curto demais
    }

    @Test
    void reconectarNaoDuplicaPassageirosNemCorridas() throws Exception {
        Client a = driver("a", 500, 300);
        int npc = firstNpc(a);
        taxi.accept(a.player, "N" + npc);
        int before = taxi.npcCount();
        // reconecta: o mesmo jogador entra de novo e recebe o mundo atual, sem criar nada
        room.remove("a");
        taxi.onLeave(a.player);
        Client again = new Client("a", room);
        again.at(500, 300, 0, 0);
        JsonNode world = taxi.world(again.player);
        assertEquals(before, world.path("npcs").size());
        assertEquals(before, taxi.npcCount());
        assertTrue(world.path("ride").isMissingNode());
    }
}
