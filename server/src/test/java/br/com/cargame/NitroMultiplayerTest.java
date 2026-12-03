package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.garage.OwnedCar;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;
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

/**
 * Nitro na sala: o bit 8192 chega aos outros só de quem tem carga; o consumo é do servidor e, ao desligar,
 * o jogador recebe o que ficou no cilindro (gravado na conta). Turbo e kit vão na aparência ("look").
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test", "spring.data.mongodb.database=cargame_test"})
class NitroMultiplayerTest {
    private static final int NITRO = 8192;

    @LocalServerPort int port;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;
    @Autowired ObjectMapper json;

    private Client a, b;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
    }

    @AfterEach
    void fecha() throws Exception {
        for (Client c : new Client[] {a, b}) if (c != null && c.session.isOpen()) c.session.close();
    }

    private String register(String name) throws Exception {
        String body = json.createObjectNode().put("username", name).put("password", UUID.randomUUID().toString()).toString();
        HttpResponse<String> res = http("/api/auth/register", null, body);
        assertEquals(201, res.statusCode());
        String cookie = res.headers().allValues("set-cookie").stream().filter(c -> c.startsWith("CG_SESSION=")).findFirst().orElseThrow().split(";")[0];
        assertEquals(200, http("/api/garage/starter", cookie, "{\"carId\":\"chevette\"}").statusCode());
        return cookie;
    }

    private HttpResponse<String> http(String path, String cookie, String body) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
        if (cookie != null) req.header("Cookie", cookie);
        return HttpClient.newHttpClient().send(req.build(), HttpResponse.BodyHandlers.ofString());
    }

    /** Kit de nitro com o cilindro cheio e turbo, direto no banco. */
    private void tune(String name, int turbo) {
        UserAccount u = users.findByUsernameKey(name.toLowerCase()).orElseThrow();
        OwnedCar car = u.car("chevette").orElseThrow();
        car.setNitroKit(true);
        car.setNitro(2.3);
        car.setTurbo(turbo);
        car.setTurboOwned(turbo);
        users.save(u);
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

    private static String state(int flags) {
        return "{\"t\":\"s\",\"p\":[1,2,0,0,40,0,0,0,40],\"f\":" + flags + "}";
    }

    @Test
    void nitroDeQuemTemCargaChegaAosOutrosEOConsumoEDoServidor() throws Exception {
        String cookieA = register("Nitreiro1");
        String cookieB = register("SemNitro1");
        tune("Nitreiro1", 2);
        a = connect(cookieA);
        b = connect(cookieB);
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        assertNotNull(a.next("welcome", 5000));
        b.send("{\"t\":\"join\",\"room\":\"global\"}");
        JsonNode welcome = b.next("welcome", 5000);
        // turbo e kit instalados vão na aparência: os outros sabem que o carro tem turbo e nitro
        JsonNode lookA = welcome.path("players").get(0).path("look");
        assertEquals(2, lookA.path("turbo").asInt());
        assertTrue(lookA.path("nitroKit").asBoolean());
        a.next("join", 3000);

        // A liga o nitro: B recebe o bit
        long t0 = System.currentTimeMillis();
        a.send(state(64 | NITRO));
        assertEquals(64 | NITRO, b.next("s", 3000).path("f").asInt());
        for (int i = 0; i < 6; i++) {
            Thread.sleep(100);
            a.send(state(64 | NITRO));
            assertEquals(64 | NITRO, b.next("s", 3000).path("f").asInt());
        }
        // A solta: B vê o carro sem nitro e A recebe o que sobrou no cilindro (contado pelo relógio do servidor)
        a.send(state(64));
        long elapsed = System.currentTimeMillis() - t0;
        assertEquals(64, b.next("s", 3000).path("f").asInt());
        JsonNode report = a.next("nitro", 3000);
        assertNotNull(report);
        assertFalse(report.path("active").asBoolean());
        double used = 2.3 - report.path("charge").asDouble();
        assertTrue(used > 0.5 * 0.092 && used <= (elapsed / 1000.0 + 0.05) * 0.092, "gasto " + used);
        UserAccount saved = users.findByUsernameKey("nitreiro1").orElseThrow();
        assertEquals(report.path("charge").asDouble(), saved.car("chevette").orElseThrow().nitroCharge(), 1e-9);

        // B não tem kit nem carga: o bit é tirado antes de chegar em A, e B fica sabendo que está vazio
        b.send(state(64 | NITRO));
        assertEquals(64, a.next("s", 3000).path("f").asInt());
        JsonNode refused = b.next("nitro", 3000);
        assertNotNull(refused);
        assertTrue(refused.path("empty").asBoolean());
        assertFalse(refused.path("active").asBoolean());
    }

    @Test
    void saindoDaSalaComONitroLigadoOGastoFicaGravado() throws Exception {
        String cookieA = register("Nitreiro2");
        tune("Nitreiro2", 0);
        a = connect(cookieA);
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        assertNotNull(a.next("welcome", 5000));
        a.send(state(64 | NITRO));
        Thread.sleep(200);
        a.send(state(64 | NITRO));
        Thread.sleep(150);
        a.session.close();
        // a conexão caiu com o nitro ligado: o servidor desliga e grava (no máximo 350 ms do último intervalo)
        double charge = 2.3;
        for (int i = 0; i < 50 && charge >= 2.3; i++) {
            Thread.sleep(100);
            charge = users.findByUsernameKey("nitreiro2").orElseThrow().car("chevette").orElseThrow().nitroCharge();
        }
        double used = 2.3 - charge;
        assertTrue(used > 0.2 * 0.092 && used < 0.8 * 0.092, "gasto " + used);
    }
}
