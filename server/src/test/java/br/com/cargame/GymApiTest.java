package br.com.cargame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertNull;

import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccountRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import br.com.cargame.gym.GymMilestone;
import br.com.cargame.gym.GymProfile;
import br.com.cargame.gym.GymRecord;
import br.com.cargame.gym.GymSet;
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
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/** Academia de ponta a ponta: porta, treino, duelo, queda no meio, ranking e histórico, por WebSocket e banco de verdade. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_test", "spring.data.mongodb.database=cargame_test"})
class GymApiTest {
    @LocalServerPort int port;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired ObjectMapper json;

    @Autowired MongoTemplate mongo;

    private Client a, b, c, d, e;

    @BeforeEach
    void limpaBanco() {
        users.deleteAll();
        sessions.deleteAll();
        for (Class<?> x : new Class<?>[] {GymProfile.class, GymRecord.class, GymSet.class, GymMilestone.class}) mongo.remove(new Query(), x);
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

    private JsonNode get(String path, String cookie) throws Exception {
        HttpResponse<String> r = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("Cookie", cookie).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, r.statusCode());
        return json.readTree(r.body());
    }

    private Client gym(String cookie) throws Exception {
        Client x = connect(cookie);
        x.send("{\"t\":\"join\",\"room\":\"global\"}");
        x.next("welcome", 5000);
        x.send("{\"t\":\"map\",\"map\":\"academia_salto\"}");
        x.send("{\"t\":\"gym_enter\",\"city\":\"salto\"}");
        assertEquals("salto", x.next("gym_room", 5000).path("city").asText());
        return x;
    }

    /** Sobe e desce `reps` vezes, em tempo real. */
    private void pull(int reps, long begin, Client... who) throws Exception {
        for (int r = 0; r < reps; r++) for (int up = 1; up >= 0; up--) {
            for (Client x : who) x.send("{\"t\":\"gym_in\",\"k\":[[" + Math.max(0, System.currentTimeMillis() - begin) + "," + up + "]]}");
            Thread.sleep(1000);
        }
    }

    @Test
    void dueloComQuedaRankingEHistorico() throws Exception {
        String ca = register("Barra1"), cb = register("Barra2");
        a = gym(ca);
        b = gym(cb);
        a.send("{\"t\":\"gym_open\"}");
        String match = b.next("gym_match", 3000).path("match").path("id").asText();
        b.send("{\"t\":\"gym_join\",\"id\":\"" + match + "\"}");
        while (a.next("gym_match", 3000).path("match").path("players").size() < 2) { }
        a.send("{\"t\":\"gym_launch\"}");
        a.send("{\"t\":\"gym_ready\"}");
        b.send("{\"t\":\"gym_ready\"}");
        long start = a.next("gym_on", 3000).path("begin").asLong();
        Thread.sleep(Math.max(0, start - System.currentTimeMillis()));
        pull(2, start, a, b);
        Thread.sleep(700);
        b.session.close(new org.springframework.web.socket.CloseStatus(4000));          // caiu no meio
        pull(1, start, a);
        Thread.sleep(300);
        a.send("{\"t\":\"gym_stop\",\"ms\":" + (System.currentTimeMillis() - start) + ",\"reps\":500}");
        JsonNode done = a.next("gym_done", 5000);
        assertEquals(3, done.path("reps").asInt());
        assertTrue(done.path("serverRecord").asBoolean());
        Thread.sleep(300);
        JsonNode rank = get("/api/gym/ranking?city=salto", ca);
        assertEquals(3, rank.path("server").get(0).path("reps").asInt());
        assertTrue(rank.path("server").get(0).path("you").asBoolean());
        assertEquals(2, rank.path("city").get(1).path("reps").asInt());
        assertEquals(3, rank.path("history").get(0).path("reps").asInt());
        JsonNode me = get("/api/gym/me", ca), other = get("/api/gym/me", cb);
        assertEquals(1, me.path("wins").asInt());
        assertEquals(1, me.path("serverRank").asInt());
        assertEquals(1, other.path("losses").asInt());
        assertEquals(2, other.path("bestBar").asInt());
        assertEquals(2, other.path("history").get(0).path("place").asInt());
        assertEquals(0, get("/api/gym/ranking?city=jua", ca).path("city").size());
    }

    @Test
    void aPortaSoLevaAAcademiaDaPropriaCidade() throws Exception {
        a = connect(register("Porta1"));
        a.send("{\"t\":\"join\",\"room\":\"global\"}");
        a.next("welcome", 5000);
        a.send("{\"t\":\"map\",\"map\":\"academia_jua\"}");
        assertEquals("invalid_map", a.next("error", 3000).path("code").asText());
        a.send("{\"t\":\"gym_enter\",\"city\":\"salto\"}");
        assertEquals("gym_city", a.next("gym_error", 3000).path("code").asText());
        a.send("{\"t\":\"gym_start\",\"station\":\"barra-3\"}");
        assertEquals("gym_outside", a.next("gym_error", 3000).path("code").asText());
        // fora de uma sala, treina sozinho e a marca vale igual
        a.send("{\"t\":\"leave\"}");
        a.send("{\"t\":\"gym_enter\",\"city\":\"tupi\"}");
        assertEquals("tupi", a.next("gym_room", 3000).path("city").asText());
        a.send("{\"t\":\"gym_start\",\"station\":\"barra-3\"}");
        assertEquals("barra-3", a.next("gym_ok", 3000).path("station").asText());
        assertNull(a.next("gym_error", 200));
    }
}
