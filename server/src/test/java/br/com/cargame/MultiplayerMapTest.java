package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccountRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/** Sala com dois mapas ligados pelo túnel: cada jogador só recebe a posição de quem está no mesmo mapa. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test", "spring.data.mongodb.database=cargame_test"})
class MultiplayerMapTest {
    @LocalServerPort int port;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired ObjectMapper json;

    private Client a, b, c, d, e;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
    }

    @AfterEach
    void fecha() throws Exception {
        for (Client c : new Client[] {a, b, this.c, d, e}) if (c != null && c.session.isOpen()) c.session.close();
    }

    /** Cria uma conta de teste e devolve o cookie de sessão. */
    private String register(String name) throws Exception {
        String body = accounts.legacyLogin(name);
        HttpResponse<String> res = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/login"))
                .header("Content-Type", "application/json").header("X-BRdrift", "1").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, res.statusCode());
        return res.headers().allValues("set-cookie").stream().filter(c -> c.startsWith("CG_SESSION=")).findFirst().orElseThrow().split(";")[0];
    }

    private final class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) throws Exception {
            inbox.add(json.readTree(message.getPayload()));
        }

        void send(String text) throws Exception {
            session.sendMessage(new TextMessage(text));
        }

        /** Próxima mensagem desse tipo (ignora as outras), ou null se não chegar no tempo. */
        JsonNode next(String type, long millis) throws InterruptedException {
            long end = System.currentTimeMillis() + millis;
            for (long left; (left = end - System.currentTimeMillis()) > 0; ) {
                JsonNode m = inbox.poll(left, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asText())) return m;
            }
            return null;
        }
    }

    private Client connect(String cookie) throws Exception {
        Client c = new Client();
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.add("Cookie", cookie);
        c.session = new StandardWebSocketClient().execute(c, headers, URI.create("ws://localhost:" + port + "/ws")).get(5, TimeUnit.SECONDS);
        return c;
    }

    private static final String STATE = "{\"t\":\"s\",\"p\":[1,2,0,0,0,0,0,0,0],\"f\":0}";

    @Test
    void estadoComCarretaECargaChegaInteiroAosOutros() throws Exception {
        a = connect(register("Carreteiro1"));
        b = connect(register("Carreteiro2"));
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        a.next("welcome", 5000);
        b.send("{\"t\":\"join\",\"room\":\"global\"}");
        b.next("welcome", 5000);
        a.next("join", 5000);
        // 10 números do carro + [código da carreta, x, z, h]
        b.send("{\"t\":\"s\",\"p\":[1,2,0,0,0,0,0,0,3,0,1117,4.5,-6.25,0.5],\"f\":0}");
        JsonNode s = a.next("s", 3000);
        assertEquals(14, s.path("p").size());
        assertEquals(1117, s.path("p").get(10).asInt());
        assertEquals(-6.25, s.path("p").get(12).asDouble(), 1e-9);
        // mais que o limite continua sendo descartado
        StringBuilder many = new StringBuilder("{\"t\":\"s\",\"p\":[0");
        for (int i = 0; i < 20; i++) many.append(",0");
        b.send(many + "],\"f\":0}");
        assertNull(a.next("s", 600));
    }

    /** Sair da conta (ou encerrar a sessão em outro aparelho) derruba a conexão aberta por ela, e o cookie não abre outra. */
    @Test
    void sessaoEncerradaDerrubaAConexaoDoJogo() throws Exception {
        String cookie = register("Encerrado1");
        a = connect(cookie);
        b = connect(register("Encerrado2"));
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        a.next("welcome", 5000);
        b.send("{\"t\":\"join\",\"room\":\"global\"}");
        b.next("welcome", 5000);
        HttpResponse<String> res = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/logout"))
                .header("X-BRdrift", "1").header("Cookie", cookie).POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(204, res.statusCode());
        JsonNode kicked = a.next("kicked", 3000);
        assertTrue(kicked != null && kicked.path("session").asBoolean());
        assertTrue(b.next("leave", 3000) != null, "os outros veem que ele saiu");
        assertThrows(java.util.concurrent.ExecutionException.class, () -> connect(cookie));
    }

    private JsonNode joinPrivate(Client c, String room) throws Exception {
        c.send("{\"t\":\"join\",\"room\":\"" + room + "\",\"password\":\"abc123\"}");
        for (int i = 0; i < 20; i++) {
            JsonNode m = c.inbox.poll(5, TimeUnit.SECONDS);
            if (m == null || m.path("t").asText().matches("welcome|error")) return m;
        }
        return null;
    }

    /** Quem cai sozinho numa sala privada consegue voltar para ela; quem sai de propósito encerra a sala. */
    @Test
    void salaPrivadaEsperaQuemPerdeuAConexao() throws Exception {
        String cookie = register("Caiu1");
        String body = "{\"name\":\"Sala do teste\",\"password\":\"abc123\",\"map\":\"salto\"}";
        HttpResponse<String> res = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/rooms"))
                .header("Content-Type", "application/json").header("X-BRdrift", "1").header("Cookie", cookie).POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(201, res.statusCode());
        String room = json.readTree(res.body()).path("id").asText();
        a = connect(cookie);
        assertEquals("welcome", joinPrivate(a, room).path("t").asText());

        // a conexão antiga ainda nem fechou no servidor: a nova assume o lugar
        b = connect(cookie);
        assertEquals("welcome", joinPrivate(b, room).path("t").asText());

        // queda percebida pelo servidor
        b.session.close(org.springframework.web.socket.CloseStatus.SERVER_ERROR);
        Thread.sleep(400);
        c = connect(cookie);
        assertEquals("welcome", joinPrivate(c, room).path("t").asText());

        // saiu de propósito: a sala acaba
        c.send("{\"t\":\"leave\"}");
        assertEquals("room_not_found", joinPrivate(c, room).path("code").asText());
    }

    @Test
    void tunelLevaParaOutroMapaSemSairDaSala() throws Exception {
        a = connect(register("Viajante1"));
        b = connect(register("Viajante2"));
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        assertEquals("salto", a.next("welcome", 5000).path("room").path("map").asText());
        b.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode welcome = b.next("welcome", 5000);
        assertEquals("salto", welcome.path("players").get(0).path("map").asText());
        // relógio do servidor para o ciclo de dia e noite (igual para todos)
        assertTrue(Math.abs(welcome.path("time").asLong() - System.currentTimeMillis()) < 60_000);
        assertEquals("salto", a.next("join", 5000).path("player").path("map").asText());

        // mesmo mapa: a posição chega
        b.send(STATE);
        assertEquals("s", a.next("s", 3000).path("t").asText());

        // A atravessa o túnel: B fica sabendo e os dois param de receber a posição um do outro
        a.send("{\"t\":\"map\",\"map\":\"praia\"}");
        assertEquals("praia", b.next("map", 3000).path("map").asText());
        b.send(STATE);
        a.send(STATE);
        assertNull(a.next("s", 600));
        assertNull(b.next("s", 600));

        // B também vai para a praia: voltam a se ver
        b.send("{\"t\":\"map\",\"map\":\"praia\"}");
        assertEquals("praia", a.next("map", 3000).path("map").asText());
        b.send(STATE);
        assertEquals("s", a.next("s", 3000).path("t").asText());

        // Rodovia do Mar -> Monte Aurora (Túnel da Aurora), e a boate de lá também abre
        for (String map : new String[] {"rodovia", "aurora", "club", "aurora", "rodovia", "salto", "itavera", "club", "itavera"}) {
            a.send("{\"t\":\"map\",\"map\":\"" + map + "\"}");
            assertEquals(map, b.next("map", 3000).path("map").asText());
        }

        // o circuito não é ligado pelo túnel
        a.send("{\"t\":\"map\",\"map\":\"circuito\"}");
        assertEquals("invalid_map", a.next("error", 3000).path("code").asText());
    }

    @Test
    void boateCompartilhaHostEEstadoDosNpcsSomenteEntreQuemEstaDentro() throws Exception {
        a = connect(register("Boate1"));
        b = connect(register("Boate2"));
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode welcomeA = a.next("welcome", 5000);
        b.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode welcomeB = b.next("welcome", 5000);
        a.next("join", 3000);

        assertEquals(welcomeA.path("club").path("seed").asInt(), welcomeB.path("club").path("seed").asInt());
        a.send("{\"t\":\"map\",\"map\":\"club\"}");
        assertEquals("club", b.next("map", 3000).path("map").asText());
        JsonNode host = a.next("club_host", 3000);
        b.next("club_host", 3000);
        assertEquals(welcomeA.path("you").asText(), host.path("host").asText());

        b.send("{\"t\":\"map\",\"map\":\"club\"}");
        assertEquals("club", a.next("map", 3000).path("map").asText());
        a.next("club_host", 3000);
        b.next("club_host", 3000);
        b.send("{\"t\":\"club_snapshot\",\"agents\":[{\"id\":0,\"x\":0,\"y\":0,\"z\":0,\"h\":0,\"speed\":0,\"rate\":1,\"phase\":0}] }");
        assertEquals("invalid_club_state", b.next("error", 3000).path("code").asText());
        a.send("{\"t\":\"club_snapshot\",\"agents\":[{\"id\":0,\"x\":1,\"y\":0,\"z\":2,\"h\":0,\"speed\":0,\"rate\":1,\"phase\":0}] }");
        JsonNode snapshot = b.next("club_snapshot", 3000);
        assertEquals(1, snapshot.path("agents").get(0).path("x").asInt());

        b.send("{\"t\":\"map\",\"map\":\"salto\"}");
        assertEquals("salto", a.next("map", 3000).path("map").asText());
        a.next("club_host", 3000);
        a.send("{\"t\":\"map\",\"map\":\"salto\"}");
        assertEquals("salto", b.next("map", 3000).path("map").asText());
        JsonNode noHost = a.next("club_host", 3000);
        assertTrue(noHost.path("host").isMissingNode());
    }

    @Test
    void passageiroOcupaBancoLivreEEntradaEReplicadaNaSala() throws Exception {
        a = connect(register("Motorista"));
        b = connect(register("Passageiro"));
        c = connect(register("Terceiro"));
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode driverWelcome = a.next("welcome", 5000);
        b.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode passengerWelcome = b.next("welcome", 5000);
        c.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode thirdWelcome = c.next("welcome", 5000);
        a.next("join", 3000);
        a.next("join", 3000);
        b.next("join", 3000);

        a.send("{\"t\":\"s\",\"p\":[0,0,0,0,0,0,0,0,0],\"f\":0}");
        b.send("{\"t\":\"s\",\"p\":[0,0,0,1,1,0,0,0],\"f\":128}");
        c.send("{\"t\":\"s\",\"p\":[0,0,0,1,1,0,0,0],\"f\":128}");

        b.send("{\"t\":\"seat\",\"driver\":\"" + driverWelcome.path("you").asText() + "\"}");
        assertEquals(passengerWelcome.path("you").asText(), a.next("seat", 3000).path("passenger").asText());
        b.next("seat", 3000);
        c.next("seat", 3000);

        c.send("{\"t\":\"seat\",\"driver\":\"" + driverWelcome.path("you").asText() + "\"}");
        assertEquals("seat_error", c.next("seat_error", 3000).path("t").asText());
        assertNull(a.next("seat", 300));

        b.send("{\"t\":\"unseat\"}");
        assertEquals("unseat", a.next("unseat", 3000).path("t").asText());
        b.next("unseat", 3000);
        c.next("unseat", 3000);

        c.send("{\"t\":\"seat\",\"driver\":\"" + driverWelcome.path("you").asText() + "\"}");
        assertEquals(thirdWelcome.path("you").asText(), a.next("seat", 3000).path("passenger").asText());
        b.next("seat", 3000);
        c.next("seat", 3000);

        a.send("{\"t\":\"s\",\"p\":[0,0,0,1,1,0,0,0],\"f\":128}");
        assertEquals("unseat", b.next("unseat", 3000).path("t").asText());
        c.next("unseat", 3000);
    }

    private static String airState(double x) {
        return "{\"t\":\"air_state\",\"p\":[" + x + ",300,0,0,0,0,1,60,0,0,0.8,0,0,0,0,2]}";
    }

    @Test
    void aviaoChegaAQuemEstaNoMapaEQuemEstaLongeRecebeMenos() throws Exception {
        a = connect(register("Aviador"));
        b = connect(register("DoChao"));
        c = connect(register("Distante"));
        br.com.cargame.auth.UserAccount u = users.findByUsernameKey("aviador").orElseThrow();
        for (Client client : new Client[] {a, b, c}) {
            client.send("{\"t\":\"join\",\"room\":\"global\"}");
            client.next("welcome", 5000);
        }
        b.send("{\"t\":\"s\",\"p\":[10,10,0,0,0,0,0,0,0,0],\"f\":0}");
        c.send("{\"t\":\"s\",\"p\":[3000,0,0,0,0,0,0,0,0,0],\"f\":0}");
        a.next("s", 3000);
        a.next("s", 3000);

        a.send(airState(0));                        // sem avião fora do hangar: ignorado
        assertNull(b.next("air_state", 500));
        u.getHangars().add("salto-h1");
        u.getAircraft().add(new br.com.cargame.aviation.OwnedAircraft("a1", "carcara", "#c8151b", "salto-h1", 0));
        u.setAircraftOut("a1");
        users.save(u);
        a.send("{\"t\":\"air\",\"on\":true}");
        assertEquals("carcara", b.next("air", 3000).path("look").path("model").asText());
        c.next("air", 3000);
        for (int i = 0; i < 12; i++) a.send(airState(i));
        int near = 0, far = 0;
        while (b.next("air_state", 500) != null) near++;
        while (c.next("air_state", 500) != null) far++;
        assertEquals(12, near);
        assertEquals(2, far);
        a.send("{\"t\":\"air_state\",\"p\":[1,2,3]}");
        a.send(airState(99999));
        assertNull(b.next("air_state", 400));

        // quem chega depois já recebe o avião onde ele está
        d = connect(register("Atrasado"));
        d.send("{\"t\":\"join\",\"room\":\"global\"}");
        boolean seen = false;
        for (JsonNode p : d.next("welcome", 5000).path("players")) if (p.path("air").path("model").asText().equals("carcara")) seen = p.path("airState").size() == 16;
        assertTrue(seen);

        // troca de mapa voando: o de Salto deixa de receber
        a.send("{\"t\":\"map\",\"map\":\"itavera\"}");
        b.next("map", 3000);
        a.send(airState(5));
        assertNull(b.next("air_state", 500));
        a.send("{\"t\":\"air\",\"on\":false}");
        assertTrue(b.next("air", 3000).path("look").isNull());
    }

    @Test
    void barcoCompartilhadoReservaPilotoPassageirosESincronizaEstado() throws Exception {
        a = connect(register("BarcoPiloto"));
        b = connect(register("BarcoPassageiro1"));
        c = connect(register("BarcoPassageiro2"));
        d = connect(register("BarcoPassageiro3"));
        e = connect(register("BarcoCheio"));
        Client[] clients = {a, b, c, d, e};
        JsonNode[] welcomes = new JsonNode[clients.length];
        for (int i = 0; i < clients.length; i++) {
            clients[i].send("{\"t\":\"join\",\"room\":\"global\"}");
            welcomes[i] = clients[i].next("welcome", 5000);
            assertTrue(welcomes[i].path("boat").path("passengers").isArray());
        }
        for (Client client : clients) client.send("{\"t\":\"map\",\"map\":\"praia\"}");
        for (Client client : clients) client.next("map", 3000);
        for (Client client : clients) client.next("boat_seats", 3000);
        for (Client client : clients) client.send("{\"t\":\"s\",\"p\":[0,0,0,1,1,0,0,0],\"f\":128}");

        a.send("{\"t\":\"boat_board\"}");
        JsonNode seats = a.next("boat_seats", 3000);
        assertEquals(welcomes[0].path("you").asText(), seats.path("pilot").asText());
        for (Client client : clients) if (client != a) client.next("boat_seats", 3000);

        for (int i = 1; i < 4; i++) {
            clients[i].send("{\"t\":\"boat_board\"}");
            seats = a.next("boat_seats", 3000);
            assertEquals(i, seats.path("passengers").size());
            assertEquals(welcomes[i].path("you").asText(), seats.path("passengers").get(i - 1).path("id").asText());
            for (Client client : clients) if (client != a) client.next("boat_seats", 3000);
        }
        e.send("{\"t\":\"boat_board\"}");
        assertEquals("boat_error", e.next("boat_error", 3000).path("t").asText());
        assertNull(a.next("boat_seats", 300));

        a.send("{\"t\":\"boat_state\",\"p\":[1,2,0,3,4,5,0,0,0,0,0,0,0,0.5,-0.2]}");
        JsonNode boatState = b.next("boat_state", 3000);
        assertEquals(welcomes[0].path("you").asText(), boatState.path("id").asText());
        assertEquals(15, boatState.path("p").size());
        c.next("boat_state", 3000);
        d.next("boat_state", 3000);

        b.send("{\"t\":\"boat_state\",\"p\":[1,2,0,3,4,5,0,0,0,0,0,0,0,0,0]}");
        assertEquals("boat_error", b.next("boat_error", 3000).path("t").asText());
        assertNull(c.next("boat_state", 300));

        c.send("{\"t\":\"boat_leave\"}");
        seats = a.next("boat_seats", 3000);
        assertEquals(2, seats.path("passengers").size());
        for (Client client : clients) if (client != a) client.next("boat_seats", 3000);

        a.session.close();
        seats = b.next("boat_seats", 3000);
        assertTrue(seats.path("pilot").isMissingNode());
        assertEquals(0, seats.path("passengers").size());
        assertTrue(seats.path("state").isMissingNode());
        c.next("boat_seats", 3000);
        d.next("boat_seats", 3000);
        e.next("boat_seats", 3000);
        assertEquals(welcomes[0].path("you").asText(), b.next("leave", 3000).path("id").asText());
    }
}
