package br.com.cargame;

import static org.junit.jupiter.api.Assertions.*;

import br.com.cargame.auth.CsrfInterceptor;
import br.com.cargame.auth.AuthSessionRepository;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.race.CircuitCatalog;
import br.com.cargame.social.CompetitionRepository;
import br.com.cargame.social.FriendshipRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/** Amizades, presença, convites, corridas e drift entre contas diferentes, pelo servidor de verdade (HTTP, WebSocket e Mongo). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_social_test${TEST_DB_SUFFIX:}", "spring.data.mongodb.database=cargame_social_test${TEST_DB_SUFFIX:}"})
class SocialMultiplayerTest {
    @LocalServerPort int port;
    @Autowired UserAccountRepository users;
    @Autowired TestAccounts accounts;
    @Autowired AuthSessionRepository sessions;
    @Autowired FriendshipRepository friendships;
    @Autowired CompetitionRepository competitions;
    @Autowired CircuitCatalog circuits;
    @Autowired ObjectMapper json;
    private final HttpClient http = HttpClient.newHttpClient();
    private final List<Client> open = new ArrayList<>();

    @BeforeEach
    void limpa() {
        users.deleteAll();
        sessions.deleteAll();
        friendships.deleteAll();
        competitions.deleteAll();
    }

    @AfterEach
    void fecha() throws Exception { for (Client c : open) if (c.session.isOpen()) c.session.close(); }

    // ------------------------------------------------------------------ jogadores
    private final class Person {
        String cookie, id, name;
        Client ws;

        HttpResponse<String> call(String method, String path, String body) throws Exception {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("Content-Type", "application/json").header("Cookie", cookie).header(CsrfInterceptor.HEADER, "1");
            return http.send(b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
        }
        JsonNode get(String path) throws Exception {
            HttpResponse<String> r = call("GET", path, null);
            assertEquals(200, r.statusCode(), r.body());
            return json.readTree(r.body());
        }
        int ask(Person other) throws Exception { return call("POST", "/api/friends/requests", "{\"id\":\"" + other.id + "\"}").statusCode(); }
        int post(String path) throws Exception { return call("POST", path, null).statusCode(); }
        Person online() throws Exception { return online(""); }
        Person online(String query) throws Exception {
            Client c = new Client();
            WebSocketHttpHeaders h = new WebSocketHttpHeaders();
            h.add("Cookie", cookie);
            c.session = new StandardWebSocketClient().execute(c, h, URI.create("ws://localhost:" + port + "/ws" + query)).get(5, TimeUnit.SECONDS);
            open.add(c);
            ws = c;
            JsonNode hello = c.next("hello", 5000);
            assertNotNull(hello);
            assertEquals(id, hello.path("playerId").asText());
            return this;
        }
        String user() { return users.findAll().stream().filter(u -> id.equals(u.getPlayerId())).findFirst().orElseThrow().getId(); }
    }

    private Person person(String name) throws Exception {
        Person p = new Person();
        p.name = name;
        String body = accounts.legacyLogin(name);
        HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/login")).header(CsrfInterceptor.HEADER, "1")
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, res.statusCode(), res.body());
        p.cookie = res.headers().allValues("set-cookie").stream().filter(c -> c.startsWith("CG_SESSION=")).findFirst().orElseThrow().split(";")[0];
        p.id = p.get("/api/me").path("playerId").asText();
        return p;
    }

    private void befriend(Person a, Person b) throws Exception {
        assertEquals(200, a.ask(b));
        assertEquals(200, b.post("/api/friends/requests/" + a.id + "/accept"));
    }

    private final class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        final Map<String, JsonNode> last = new ConcurrentHashMap<>();
        volatile WebSocketSession session;

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) throws Exception {
            JsonNode m = json.readTree(message.getPayload());
            last.put(m.path("t").asText(), m);
            inbox.add(m);
        }
        void send(String text) throws Exception { synchronized (this) { session.sendMessage(new TextMessage(text.replace('\'', '"'))); } }
        JsonNode next(String type, long millis) throws InterruptedException { return next(type, millis, m -> true); }
        JsonNode next(String type, long millis, Predicate<JsonNode> ok) throws InterruptedException {
            long end = System.currentTimeMillis() + millis;
            for (long left; (left = end - System.currentTimeMillis()) > 0; ) {
                JsonNode m = inbox.poll(left, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asText()) && ok.test(m)) return m;
            }
            return null;
        }
        JsonNode party(long millis, Predicate<JsonNode> ok) throws InterruptedException {
            JsonNode m = next("party", millis, x -> ok.test(x.path("party")));
            return m == null ? null : m.path("party");
        }
        String error() throws InterruptedException {
            JsonNode m = next("social_error", 3000);
            return m == null ? null : m.path("code").asText();
        }
    }

    // ------------------------------------------------------------------ amizades
    @Test
    void idUnicoEPermanente() throws Exception {
        Person a = person("IdUm"), b = person("IdDois");
        assertTrue(a.id.matches("BR-[A-Z2-9]{4}-[A-Z2-9]{4}"), a.id);
        assertNotEquals(a.id, b.id);
        assertEquals(a.id, a.get("/api/me").path("playerId").asText());
        JsonNode p = a.get("/api/players/" + b.id.toLowerCase(Locale.ROOT));
        assertEquals("IdDois", p.path("name").asText());
        assertEquals("none", p.path("relation").asText());
        assertTrue(p.path("state").isNull() || p.path("state").isMissingNode(), "quem não é amigo não vê a presença");
        assertEquals("self", a.get("/api/players/" + a.id).path("relation").asText());
        assertEquals(404, a.call("GET", "/api/players/BR-ZZZZ-ZZZZ", null).statusCode());
        assertEquals(401, http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/friends")).build(), HttpResponse.BodyHandlers.ofString()).statusCode());
    }

    @Test
    void pedidosDeAmizade() throws Exception {
        Person a = person("PedeA"), b = person("PedeB");
        b.online();
        assertEquals(400, a.ask(a), "não a si mesmo");
        assertEquals(200, a.ask(b));
        JsonNode note = b.ws.next("friends_changed", 3000);
        assertEquals("requested", note.path("action").asText());
        assertEquals("PedeA", note.path("name").asText());
        assertNotEquals(200, a.ask(b), "pedido repetido");
        assertEquals(b.id, a.get("/api/friends").path("sent").get(0).path("id").asText());
        assertEquals(a.id, b.get("/api/friends").path("received").get(0).path("id").asText());
        assertNotEquals(200, a.post("/api/friends/requests/" + b.id + "/accept"), "quem pediu não aceita por si");
        assertEquals(200, a.post("/api/friends/requests/" + b.id + "/cancel"));
        assertEquals(0, b.get("/api/friends").path("received").size());

        assertEquals(200, a.ask(b));
        assertEquals(200, b.post("/api/friends/requests/" + a.id + "/decline"));
        assertNotEquals(200, a.ask(b), "recusado: espera antes de insistir");
        assertEquals(200, b.ask(a), "quem recusou pode mudar de ideia");
        assertEquals(200, a.post("/api/friends/requests/" + b.id + "/accept"));
        assertEquals("friends", a.get("/api/players/" + b.id).path("relation").asText());
        assertNotEquals(200, a.ask(b), "já são amigos");
        assertEquals(200, a.call("DELETE", "/api/friends/" + b.id, null).statusCode());
        assertEquals(0, b.get("/api/friends").path("friends").size());

        // pedido dos dois lados vira amizade
        Person c = person("PedeC"), d = person("PedeD");
        assertEquals(200, c.ask(d));
        assertEquals(200, d.ask(c));
        assertEquals(1, c.get("/api/friends").path("friends").size());
    }

    @Test
    void bloqueio() throws Exception {
        Person a = person("BloqA"), b = person("BloqB");
        befriend(a, b);
        assertEquals(200, a.post("/api/friends/blocks/" + b.id));
        assertEquals(0, a.get("/api/friends").path("friends").size());
        assertEquals(1, a.get("/api/friends").path("blocked").size());
        JsonNode seen = b.get("/api/friends");
        assertEquals(0, seen.path("friends").size() + seen.path("blocked").size(), "o bloqueado não fica sabendo");
        assertNotEquals(200, b.ask(a));
        assertEquals(404, b.call("GET", "/api/players/" + a.id, null).statusCode());
        assertNotEquals(200, b.call("DELETE", "/api/friends/blocks/" + a.id, null).statusCode() == 200 && b.ask(a) == 200 ? 200 : 0, "só quem bloqueou desbloqueia");
        assertEquals(200, a.call("DELETE", "/api/friends/blocks/" + b.id, null).statusCode());
        assertEquals(200, a.ask(b));
    }

    @Test
    void limiteDePedidos() throws Exception {
        Person a = person("Spam");
        int ok = 0, limited = 0;
        for (int i = 0; i < 24; i++) {
            int s = a.ask(person("Alvo" + i));
            if (s == 200) ok++;
            else if (s == 429) limited++;
        }
        assertEquals(20, ok);
        assertEquals(4, limited);
    }

    // ------------------------------------------------------------------ presença
    @Test
    void presencaEmTempoReal() throws Exception {
        Person a = person("PresA"), b = person("PresB"), c = person("PresC");
        befriend(a, b);
        a.online();
        c.online();
        assertFalse(a.get("/api/friends").path("friends").get(0).path("state").path("online").asBoolean());
        b.online("?w=1");
        JsonNode m = a.ws.next("presence", 4000);
        assertEquals(b.id, m.path("id").asText());
        assertEquals("menu", m.path("state").path("activity").asText());
        assertFalse(m.path("state").path("car").path("carId").asText().isEmpty());
        b.ws.send("{'t':'at','map':'rodovia','place':'ilha'}");
        m = a.ws.next("presence", 4000, x -> x.path("state").has("map"));
        assertEquals("rodovia", m.path("state").path("map").asText());
        assertEquals("ilha", m.path("state").path("place").asText());
        b.ws.send("{'t':'join','room':'global'}");
        m = a.ws.next("presence", 4000, x -> "sala".equals(x.path("state").path("activity").asText()));
        assertEquals("salto", m.path("state").path("map").asText());
        // queda curta: volta antes do prazo e os amigos nem percebem
        b.ws.session.close(CloseStatus.SERVER_ERROR);
        Thread.sleep(500);
        b.online("?w=1");
        assertNull(a.ws.next("presence", 1500, x -> !x.path("state").path("online").asBoolean()));
        b.ws.session.close();
        m = a.ws.next("presence", 12000, x -> !x.path("state").path("online").asBoolean());
        assertNotNull(m, "saiu");
        assertFalse(m.path("state").has("map"), "offline não mostra lugar antigo");
        assertNull(c.ws.next("presence", 300), "quem não é amigo não recebe nada");
    }

    @Test
    void sairDaContaDerrubaAConexaoEAvisaOsAmigos() throws Exception {
        Person a = person("SaiA").online(), b = person("SaiB").online();
        befriend(a, b);
        assertNotNull(b.ws.next("presence", 4000, m -> m.path("state").path("online").asBoolean()));
        assertTrue(a.post("/api/auth/logout") < 300);
        JsonNode end = a.ws.next("kicked", 3000);
        assertNotNull(end);
        assertTrue(end.path("session").asBoolean());
        assertNotNull(b.ws.next("presence", 4000, m -> !m.path("state").path("online").asBoolean()));
    }

    @Test
    void outraJanelaEsperaSemDerrubarQuemEstaJogando() throws Exception {
        Person a = person("Janelas").online("?w=1");
        Client first = a.ws;
        first.send("{'t':'join','room':'global'}");
        assertNotNull(first.next("welcome", 5000));
        a.online("?w=2");
        assertNull(first.next("kicked", 700));
        a.ws.send("{'t':'join','room':'global'}");
        assertNotNull(a.ws.next("welcome", 5000), "assume ao entrar numa sala");
        assertNotNull(first.next("kicked", 2000));
    }

    // ------------------------------------------------------------------ convites
    @Test
    void conviteParaASessao() throws Exception {
        Person a = person("ConvA").online(), b = person("ConvB").online(), c = person("ConvC").online();
        a.ws.send("{'t':'invite_session','to':'" + b.id + "'}");
        assertEquals("invite_offline", a.ws.error(), "só entre amigos");
        befriend(a, b);
        a.ws.send("{'t':'invite_session','to':'" + b.id + "'}");
        assertEquals("invite_no_room", a.ws.error());

        HttpResponse<String> r = a.call("POST", "/api/rooms/session", "{\"map\":\"rodovia\"}");
        assertEquals(201, r.statusCode(), r.body());
        String room = json.readTree(r.body()).path("id").asText();
        a.ws.send("{'t':'join','room':'" + room + "'}");
        assertNotNull(a.ws.next("welcome", 5000));
        a.ws.send("{'t':'s','p':[12,34,0.5,0,0,0,0,0,0],'f':0}");
        for (JsonNode x : c.get("/api/rooms")) assertNotEquals(room, x.path("id").asText(), "sala de convidados fora da lista");
        c.ws.send("{'t':'join','room':'" + room + "'}");
        assertNotNull(c.ws.next("error", 3000), "sem convite não entra");

        a.ws.send("{'t':'invite_session','to':'" + b.id + "'}");
        JsonNode inv = b.ws.next("invite", 3000).path("invite");
        assertEquals("ConvA", inv.path("name").asText());
        c.ws.send("{'t':'invite_accept','id':'" + inv.path("id").asText() + "'}");
        assertEquals("invite_gone", c.ws.error(), "convite dos outros não vale");
        b.ws.send("{'t':'invite_decline','id':'" + inv.path("id").asText() + "'}");
        assertEquals("declined", a.ws.next("invite_end", 3000).path("reason").asText());

        a.ws.send("{'t':'invite_session','to':'" + b.id + "'}");
        String id = b.ws.next("invite", 3000).path("invite").path("id").asText();
        a.ws.send("{'t':'invite_cancel','id':'" + id + "'}");
        assertEquals("cancelled", b.ws.next("invite_end", 3000).path("reason").asText());
        b.ws.send("{'t':'invite_accept','id':'" + id + "'}");
        assertEquals("invite_gone", b.ws.error());

        a.ws.send("{'t':'invite_session','to':'" + b.id + "'}");
        id = b.ws.next("invite", 3000).path("invite").path("id").asText();
        b.ws.send("{'t':'invite_accept','id':'" + id + "'}");
        JsonNode go = b.ws.next("invite_go", 3000);
        assertEquals(room, go.path("room").asText());
        assertEquals(12, go.path("x").asDouble(), 1e-6);
        b.ws.send("{'t':'join','room':'" + room + "'}");
        assertNotNull(b.ws.next("welcome", 5000));
        assertNotNull(a.ws.next("join", 3000), "os dois na mesma sala");

        // o anfitrião sai: o convite que restou deixa de valer
        befriend(a, c);
        a.ws.send("{'t':'invite_session','to':'" + c.id + "'}");
        id = c.ws.next("invite", 3000).path("invite").path("id").asText();
        a.ws.send("{'t':'leave'}");
        Thread.sleep(200);
        c.ws.send("{'t':'invite_accept','id':'" + id + "'}");
        assertEquals("unavailable", c.ws.next("invite_end", 3000).path("reason").asText());
    }

    // ------------------------------------------------------------------ competições
    /** Cria a competição do anfitrião e põe os convidados nela. */
    private void party(String kind, String rules, Person host, Person... guests) throws Exception {
        host.ws.send("{'t':'party_create','kind':'" + kind + "'," + rules + "}");
        assertNotNull(host.ws.party(3000, p -> true));
        for (Person g : guests) {
            host.ws.send("{'t':'invite_party','to':'" + g.id + "'}");
            JsonNode i = g.ws.next("invite", 3000).path("invite");
            assertEquals(kind, i.path("kind").asText());
            g.ws.send("{'t':'invite_accept','id':'" + i.path("id").asText() + "'}");
            assertNotNull(g.ws.party(3000, p -> true));
        }
    }

    /** Todos vão para a sala da competição e avisam que chegaram. */
    private JsonNode loadAll(String map, Person... all) throws Exception {
        for (Person p : all) {
            JsonNode s = p.ws.party(4000, x -> "loading".equals(x.path("phase").asText()));
            assertNotNull(s);
            p.ws.send("{'t':'join','room':'" + s.path("room").asText() + "'}");
            assertNotNull(p.ws.next("welcome", 5000));
            p.ws.send("{'t':'map','map':'" + map + "'}");
            p.ws.send("{'t':'party_loaded'}");
        }
        JsonNode run = null;
        for (Person p : all) assertNotNull(run = p.ws.party(5000, x -> "run".equals(x.path("phase").asText())));
        return run;
    }

    private static String state(double x, double z, double h, double vx, double vz) {
        return String.format(Locale.ROOT, "{'t':'s','p':[%.3f,%.3f,%.4f,%.3f,%.3f,0,0,0,0],'f':0}", x, z, h, vx, vz);
    }

    @Test
    void corridaEntreAmigos() throws Exception {
        Person a = person("CorrA").online(), b = person("CorrB").online(), c = person("CorrC").online();
        befriend(a, b);
        befriend(a, c);
        party("race", "'track':'show','laps':99,'max':2", a, b);
        a.ws.send("{'t':'invite_party','to':'" + c.id + "'}");
        assertEquals("party_full", a.ws.error());
        b.ws.send("{'t':'party_start'}");
        assertEquals("party_host", b.ws.error(), "só o anfitrião inicia");
        b.ws.send("{'t':'party_set','laps':1}");
        assertEquals("party_host", b.ws.error(), "só o anfitrião muda as regras");
        a.ws.send("{'t':'party_set','track':'pista-que-nao-existe'}");
        assertEquals("party_track", a.ws.error());
        a.ws.send("{'t':'party_set','laps':1}");
        a.ws.send("{'t':'party_start'}");
        assertEquals("party_wait", a.ws.error(), "falta o outro ficar pronto");
        b.ws.send("{'t':'party_ready','ready':true}");
        assertNotNull(a.ws.party(3000, p -> "pronto".equals(p.path("members").get(1).path("state").asText())));
        a.ws.send("{'t':'party_start'}");
        loadAll("show", a, b);
        JsonNode ev = a.ws.last.get("race_event").path("event");
        assertEquals("amigos-show", ev.path("race").asText());
        assertEquals(2, ev.path("entrants").size());
        assertEquals(0, ev.path("npcs").size());

        double[][] cps = circuits.find("show").orElseThrow().checkpoints();
        long goAt = ev.path("goAt").asLong();
        // pular direto para a chegada antes de passar pelos outros checkpoints não conta
        Thread.sleep(Math.max(0, goAt - System.currentTimeMillis() + 300));
        b.ws.send(state(cps[3][0], cps[3][1], 0, 0, 0));
        assertNull(a.ws.next("race_cp", 500));
        double par = circuits.find("show").orElseThrow().par().get("chevette");
        for (int i = 0; i < cps.length; i++) {
            Thread.sleep(Math.max(0, goAt + Math.round(par * 700 * (i + 1) / cps.length) - System.currentTimeMillis()));
            a.ws.send(state(cps[i][0], cps[i][1], 0, 10, 0));
            Thread.sleep(400);
            b.ws.send(state(cps[i][0], cps[i][1], 0, 10, 0));
        }
        JsonNode end = b.ws.party(5000, p -> p.has("results"));
        assertNotNull(end, "classificação");
        JsonNode rows = end.path("results").path("rows");
        assertEquals("CorrA", rows.get(0).path("name").asText());
        assertEquals(1, rows.get(0).path("place").asInt());
        assertTrue(rows.get(1).path("ms").asLong() > rows.get(0).path("ms").asLong());
        assertEquals("lobby", end.path("phase").asText(), "de volta à preparação, para a revanche");
        Thread.sleep(400);
        JsonNode stats = b.get("/api/players/" + a.id);
        assertEquals(1, stats.path("stats").path("friendRaceWins").asInt());
        assertEquals("show", stats.path("matches").get(0).path("track").asText());

        // revanche: o anfitrião encerra no meio e ninguém vence
        b.ws.send("{'t':'party_ready','ready':true}");
        a.ws.party(3000, p -> "pronto".equals(p.path("members").get(1).path("state").asText()));
        a.ws.send("{'t':'party_start'}");
        for (Person p : List.of(a, b)) { assertNotNull(p.ws.party(4000, x -> "loading".equals(x.path("phase").asText()))); p.ws.send("{'t':'party_loaded'}"); }
        assertNotNull(a.ws.party(4000, x -> "run".equals(x.path("phase").asText())));
        a.ws.send("{'t':'party_end'}");
        assertNotNull(b.ws.party(3000, x -> "lobby".equals(x.path("phase").asText()) && !x.has("results")));
        assertEquals(1, competitions.count());
        // o anfitrião sai: o outro assume
        a.ws.send("{'t':'party_leave'}");
        assertNotNull(b.ws.party(3000, x -> b.user().equals(x.path("host").asText())));
    }

    @Test
    void competicaoDeDrift() throws Exception {
        Person a = person("DriftA").online("?w=1"), b = person("DriftB").online();
        befriend(a, b);
        party("drift", "'track':'orbita','rounds':1,'seconds':30,'criterion':'soma'", a, b);
        b.ws.send("{'t':'party_ready','ready':true}");
        a.ws.party(3000, p -> "pronto".equals(p.path("members").get(1).path("state").asText()));
        a.ws.send("{'t':'party_start'}");
        JsonNode run = loadAll("orbita", a, b);
        long goAt = run.path("goAt").asLong();
        assertTrue(goAt > System.currentTimeMillis());
        // A anda de lado em círculo; B diz que anda de lado, mas não sai do lugar
        boolean dropped = false;
        for (long t; (t = System.currentTimeMillis()) < goAt + 14_000; Thread.sleep(80)) {
            double s = (t - goAt) / 1000.0, w = 0.5, R = 30, h = w * s, v = R * w;
            if (!dropped && t > goAt + 8_000) {                 // cai e volta: a competição continua
                dropped = true;
                a.ws.session.close(CloseStatus.GOING_AWAY);     // recarregou a página no meio da disputa
                a.online("?w=1");
                JsonNode back = a.ws.party(3000, x -> "run".equals(x.path("phase").asText()));
                assertNotNull(back, "o estado da competição volta com a conexão");
                a.ws.send("{'t':'join','room':'" + back.path("room").asText() + "'}");
                a.ws.next("welcome", 3000);
                a.ws.send("{'t':'map','map':'orbita'}");
            }
            a.ws.send(state(R * Math.sin(h), R * Math.cos(h), h + Math.PI / 2 + 0.6, v * Math.cos(h), -v * Math.sin(h)));
            b.ws.send(state(5, 5, 0.6, 15, 0));
        }
        JsonNode live = b.ws.next("party_scores", 2000);
        assertNotNull(live);
        JsonNode end = b.ws.party(30_000, p -> p.has("results"));
        assertNotNull(end);
        JsonNode rows = end.path("results").path("rows");
        assertEquals("DriftA", rows.get(0).path("name").asText());
        assertTrue(rows.get(0).path("score").asLong() > 1000, rows.toString());
        assertEquals(0, rows.get(1).path("score").asLong(), "velocidade inventada não pontua");
    }
}
