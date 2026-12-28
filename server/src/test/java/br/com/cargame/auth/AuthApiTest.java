package br.com.cargame.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.data.mongodb.core.query.Criteria.where;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.cargame.TestAccounts;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import org.bson.Document;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Contas: cadastro com e-mail, contas antigas, sessões, recuperação de senha, histórico, CSRF e limites. */
@SpringBootTest(properties = {"spring.data.mongodb.uri=mongodb://localhost:27017/cargame_auth_unit_test",
        "spring.data.mongodb.database=cargame_auth_unit_test", "game.auth.limits.mail-cooldown-seconds=1", "game.auth.client-ip-header=none"})
@AutoConfigureMockMvc
@Import(AuthApiTest.FakeMail.class)
class AuthApiTest {
    private static final String CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
    private static final String APP = "Mozilla/5.0 (Linux; Android 13; moto g(82) 5G Build/T1SUS33.1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 BRDriftApp/1.0.0";
    private static final String PASS = "Curva-fechada-7", NEW_PASS = "Outra-pista-42";

    @TestConfiguration
    static class FakeMail {
        @Bean @Primary Outbox outbox() { return new Outbox(); }
    }

    @Autowired MockMvc mvc;
    @Autowired MongoTemplate mongo;
    @Autowired ObjectMapper json;
    @Autowired Outbox outbox;
    @Autowired UserAccountRepository users;
    @Autowired AuthSessionRepository sessions;
    @Autowired AccessEventRepository events;
    @Autowired TestAccounts accounts;
    @Autowired AuthService auth;
    @Autowired SessionService sessionService;
    @Autowired AuthProperties props;

    @BeforeEach
    void limpaBanco() throws InterruptedException {
        Thread.sleep(50);
        users.deleteAll();
        sessions.deleteAll();
        events.deleteAll();
        mongo.remove(new Query(), AuthToken.class);
        mongo.remove(new Query(), RateLimit.class);
        outbox.sent.clear();
        outbox.available = true;
    }

    // ------------------------------------------------------------------ atalhos
    private ResultActions send(MockHttpServletRequestBuilder req, Cookie c, Object body) throws Exception {
        if (c != null) req.cookie(c);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        return mvc.perform(req);
    }

    private ResultActions post(String path, Cookie c, Object body) throws Exception {
        return send(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).header("User-Agent", CHROME), c, body);
    }

    private ResultActions register(String name, String email) throws Exception {
        return post("/api/auth/register", null, Map.of("username", name, "email", email, "password", PASS, "passwordConfirm", PASS));
    }

    private ResultActions login(String login, String password) throws Exception {
        return post("/api/auth/login", null, Map.of("login", login, "password", password));
    }

    private Cookie enter(String login, String password) throws Exception {
        return login(login, password).andExpect(status().isOk()).andReturn().getResponse().getCookie("CG_SESSION");
    }

    /** Conta nova já confirmada. */
    private void confirmed(String name, String email) throws Exception {
        register(name, email).andExpect(status().isAccepted());
        confirm(outbox.take(email).token()).andExpect(status().isOk());
    }

    private ResultActions confirm(String token) throws Exception {
        return post("/api/auth/confirm", null, Map.of("token", token));
    }

    private ResultActions reset(String token, String password) throws Exception {
        return post("/api/auth/password/reset", null, Map.of("token", token, "password", password, "passwordConfirm", password));
    }

    private JsonNode body(ResultActions r) throws Exception {
        return json.readTree(r.andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private UserAccount user(String name) { return users.findByUsernameKey(name.toLowerCase()).orElseThrow(); }

    private List<String> types(String name) {
        return events.findByUserIdOrderByAtDescIdDesc(user(name).getId(), org.springframework.data.domain.PageRequest.of(0, 50)).map(e -> e.getType().name()).getContent();
    }

    /** O registro de senha errada é feito em segundo plano. */
    private void waitType(String name, String type) throws Exception {
        for (int i = 0; i < 100 && !types(name).contains(type); i++) Thread.sleep(20);
        assertTrue(types(name).contains(type), type + " em " + types(name));
    }

    // ------------------------------------------------------------------ 1, 4, 5, 6: cadastro, confirmação e login
    @Test
    void cadastroPedeConfirmacaoEDepoisEntraPeloEmail() throws Exception {
        register("Piloto", "Piloto@Exemplo.com").andExpect(status().isAccepted()).andExpect(cookie().doesNotExist("CG_SESSION"));
        UserAccount u = user("Piloto");
        assertTrue(u.getPasswordHash().startsWith("$2a$"), "senha com BCrypt");
        assertNull(u.getEmail());

        // antes de confirmar não entra, nem com a senha certa
        login("piloto@exemplo.com", PASS).andExpect(status().isForbidden()).andExpect(jsonPath("$.error").value("email_not_verified"))
                .andExpect(cookie().doesNotExist("CG_SESSION"));
        assertEquals(0, sessions.count());

        var mail = outbox.take("Piloto@Exemplo.com");
        assertTrue(mail.mail().html().contains("Confirmar e-mail") && mail.mail().html().contains("/conta.html#confirmar="));
        assertFalse(mail.mail().html().contains(PASS));
        assertNull(mongo.findById(mail.token(), AuthToken.class), "o banco guarda só o hash do token");

        post("/api/auth/link", null, Map.of("token", mail.token())).andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("Piloto")).andExpect(jsonPath("$.email").value("Pi•••@Exemplo.com"));
        confirm(mail.token()).andExpect(status().isOk()).andExpect(jsonPath("$.alreadyDone").value(false)).andExpect(cookie().doesNotExist("CG_SESSION"));

        login("PILOTO@exemplo.com", PASS).andExpect(status().isOk())
                .andExpect(cookie().httpOnly("CG_SESSION", true)).andExpect(cookie().sameSite("CG_SESSION", "Lax")).andExpect(cookie().path("CG_SESSION", "/"))
                .andExpect(jsonPath("$.username").value("Piloto")).andExpect(jsonPath("$.needsStarter").value(true)).andExpect(jsonPath("$.emailStatus").value("verified"))
                .andExpect(jsonPath("$.token").doesNotExist());
        // conta nova entra só pelo e-mail
        login("Piloto", PASS).andExpect(status().isForbidden()).andExpect(jsonPath("$.error").value("use_email"));
    }

    @Test
    void cadastroConfereOsDadosNoServidor() throws Exception {
        for (String email : List.of("", "sem-arroba", "a@b", "a b@exemplo.com", "a@exemplo.com\r\nBcc: x@y.com", "\"a\"@exemplo.com"))
            register("Nome", email).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_email"));
        for (String name : List.of("ab", "nome com espaço", "x".repeat(21), "<b>oi</b>", "nome@exemplo"))
            register(name, "a@exemplo.com").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_username"));
        for (String p : List.of("curta1", "somenteletras", "1234567890", "senha123", "aaaaaaa1", "Piloto99-abc"))
            post("/api/auth/register", null, Map.of("username", "Piloto99", "email", "a@exemplo.com", "password", p, "passwordConfirm", p))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_password"));
        post("/api/auth/register", null, Map.of("username", "Nome", "email", "a@exemplo.com", "password", PASS, "passwordConfirm", PASS + "x"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("password_mismatch"));
        // formato antigo (só usuário e senha): recusado, sem criar conta
        post("/api/auth/register", null, Map.of("username", "Antigo", "password", PASS)).andExpect(status().isBadRequest());
        assertEquals(0, users.count());
        outbox.nothing();
    }

    // ------------------------------------------------------------------ 2, 3: duplicados
    @Test
    void emailJaUsadoNaoCriaSegundaContaNemRevelaQueExiste() throws Exception {
        confirmed("Dono", "dono@exemplo.com");
        var livre = register("Livre", "livre@exemplo.com").andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        outbox.take("livre@exemplo.com");
        Thread.sleep(1100);
        var usado = register("Intruso", "DONO@exemplo.com").andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        assertEquals(livre, usado, "a resposta é igual para e-mail livre e usado");
        var aviso = outbox.take("dono@exemplo.com");
        assertTrue(aviso.mail().subject().contains("já tem uma conta"));
        assertFalse(aviso.mail().text().contains("#confirmar="), "o aviso não leva link de confirmação");
        // o login do cadastro repetido responde como o de um endereço livre
        String outra = "Curva-fechada-8";
        post("/api/auth/register", null, Map.of("username", "Intruso2", "email", "outro@exemplo.com", "password", outra, "passwordConfirm", outra));
        login("dono@exemplo.com", PASS).andExpect(status().isOk());
        assertEquals("dono@exemplo.com", user("Dono").getEmailKey());
        assertNull(user("Intruso").getEmailKey());
    }

    @Test
    void doisCadastrosComOMesmoEmailSoUmConfirma() throws Exception {
        register("Primeiro", "disputa@exemplo.com");
        String a = outbox.take("disputa@exemplo.com").token();
        Thread.sleep(1100);
        register("Segundo", "disputa@exemplo.com").andExpect(status().isAccepted());
        String b = outbox.take("disputa@exemplo.com").token();
        confirm(b).andExpect(status().isOk());
        confirm(a).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("email_taken"));
        assertNull(user("Primeiro").getEmail());
        assertEquals("disputa@exemplo.com", user("Segundo").getEmail());
    }

    @Test
    void nomeDeUsuarioNaoSeRepete() throws Exception {
        accounts.legacy("Piloto1");
        register("piloto1", "novo@exemplo.com").andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("username_taken"));
        assertEquals(1, users.count());
    }

    // ------------------------------------------------------------------ 7, 18: contas antigas
    /** Documento como o servidor antigo gravava: nenhum campo de e-mail, sessão só com token, dono e validade. */
    private String legacyDocument() {
        String hash = new BCryptPasswordEncoder().encode("123456");   // senha curta, válida nas regras antigas
        mongo.getCollection("users").insertOne(new Document("username", "Veterano").append("usernameKey", "veterano").append("passwordHash", hash)
                .append("coins", 98765L).append("selectedCar", "c1").append("bestDrift", 4321L).append("totalDriftPoints", 55555L)
                .append("raceWins", 7L).append("taxiXp", 1234L).append("freightDeliveries", 3L).append("trailLevel", 9)
                .append("skins", List.of("fenix")).append("garages", List.of("salto-1", "salto-2"))
                .append("cars", List.of(new Document("_id", "c1").append("carId", "chevette").append("garage", "salto-1").append("bay", 0).append("lowering", 0.5)
                                .append("colors", new Document("Capo", "#ff0000")).append("turbo", 2).append("turboOwned", 3),
                        new Document("_id", "c2").append("carId", "mustang").append("garage", "salto-1").append("bay", 1)))
                .append("createdAt", Date.from(Instant.now().minus(Duration.ofDays(400)))).append("version", 12L)
                .append("_class", "br.com.cargame.auth.UserAccount"));
        return hash;
    }

    private Document raw(String name) {
        return mongo.getCollection("users").find(new Document("usernameKey", name.toLowerCase())).first();
    }

    /** Tudo que estava no documento continua lá, igual (o jogo pode acrescentar campos com valor padrão). */
    private static void assertKept(Object before, Object after, String path) {
        if (before instanceof Document b) {
            for (String k : b.keySet()) if (!path.isEmpty() || !k.equals("version")) assertKept(b.get(k), ((Document) after).get(k), path + "/" + k);
        } else if (before instanceof List<?> b) {
            assertEquals(b.size(), ((List<?>) after).size(), path);
            for (int i = 0; i < b.size(); i++) assertKept(b.get(i), ((List<?>) after).get(i), path + "/" + i);
        } else assertEquals(before, after, path);
    }

    @Test
    void contaAntigaEntraPeloUsuarioEVinculaEmailSemPerderNada() throws Exception {
        String hash = legacyDocument();
        Document before = raw("Veterano");
        login("veterano", "errada").andExpect(status().isUnauthorized());
        Cookie c = post("/api/auth/login", null, Map.of("username", "VETERANO", "password", "123456"))   // formato antigo do pedido
                .andExpect(status().isOk()).andExpect(jsonPath("$.emailStatus").value("none")).andExpect(jsonPath("$.coins").value(98765))
                .andExpect(jsonPath("$.cars.length()").value(2)).andReturn().getResponse().getCookie("CG_SESSION");
        String id = user("Veterano").getId();

        // informar o e-mail pede a senha; até confirmar, só o usuário entra
        post("/api/account/email", c, Map.of("email", "vet@exemplo.com", "password", "nao-e-essa")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("wrong_password"));
        post("/api/account/email", c, Map.of("email", "vet@exemplo.com", "password", "123456")).andExpect(status().isOk())
                .andExpect(jsonPath("$.emailStatus").value("pending")).andExpect(jsonPath("$.loginBy").value("username"));
        login("vet@exemplo.com", "123456").andExpect(status().isUnauthorized());
        login("Veterano", "123456").andExpect(status().isOk()).andExpect(jsonPath("$.emailStatus").value("pending"));

        confirm(outbox.take("vet@exemplo.com").token()).andExpect(status().isOk());
        login("vet@exemplo.com", "123456").andExpect(status().isOk()).andExpect(jsonPath("$.username").value("Veterano"));
        login("Veterano", "123456").andExpect(status().isOk());
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk()).andExpect(jsonPath("$.emailStatus").value("verified"));   // a sessão não caiu

        assertEquals(1, users.count(), "nenhuma conta duplicada");
        assertEquals(id, user("Veterano").getId());
        assertEquals(hash, user("Veterano").getPasswordHash());
        assertKept(before, raw("Veterano"), "");   // moedas, carros, garagens, skins, recordes, senha e data de criação
    }

    @Test
    void contasAntigasSemEmailConvivemNoIndiceUnicoENuncaSaoLimpas() throws Exception {
        accounts.legacy("Antigo1");
        accounts.legacy("Antigo2");
        legacyDocument();
        mongo.updateMulti(new Query(), new Update().set("createdAt", Instant.now().minus(Duration.ofDays(900))), UserAccount.class);
        register("NuncaConfirmou", "nunca@exemplo.com");
        outbox.take("nunca@exemplo.com");
        auth.purgeUnconfirmed();
        assertEquals(4, users.count());
        mongo.updateFirst(Query.query(where("usernameKey").is("nuncaconfirmou")), new Update().set("createdAt", Instant.now().minus(Duration.ofDays(8))), UserAccount.class);
        auth.purgeUnconfirmed();
        assertEquals(3, users.count(), "só o cadastro novo nunca confirmado sai");
        assertTrue(users.findByUsernameKey("veterano").isPresent());
    }

    @Test
    void sessaoAbertaPelaVersaoAntigaContinuaValendo() throws Exception {
        String id = accounts.legacy("Conectado").getId(), token = Secrets.token();
        mongo.getCollection("sessions").insertOne(new Document("_id", Secrets.hash(token)).append("userId", id)
                .append("expiresAt", Date.from(Instant.now().plus(Duration.ofDays(20)))));
        Cookie c = new Cookie("CG_SESSION", token);
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk());
        JsonNode list = body(mvc.perform(get("/api/account/sessions").cookie(c)));
        assertEquals(1, list.size());
        assertTrue(list.get(0).get("current").asBoolean());
        assertNotNull(list.get(0).get("id").asText());
    }

    // ------------------------------------------------------------------ 8: vínculo e troca de e-mail
    @Test
    void naoVinculaEmailDeOutraConta() throws Exception {
        confirmed("Dono", "dono@exemplo.com");
        accounts.legacy("Outro");
        Cookie c = enter("Outro", TestAccounts.PASSWORD);
        Thread.sleep(1100);
        post("/api/account/email", c, Map.of("email", "Dono@exemplo.com", "password", TestAccounts.PASSWORD)).andExpect(status().isOk());
        assertTrue(outbox.take("dono@exemplo.com").mail().subject().contains("já está em uma conta"));
        assertNull(user("Outro").getEmail());
        send(delete("/api/account/email/pending"), c, null).andExpect(status().isOk()).andExpect(jsonPath("$.emailStatus").value("none"));
    }

    @Test
    void trocarEmailProvaPosseDoNovoAvisaOAntigoEDerrubaAsOutrasSessoes() throws Exception {
        confirmed("Troca", "velho@exemplo.com");
        Cookie here = enter("velho@exemplo.com", PASS), there = enter("velho@exemplo.com", PASS);
        post("/api/account/email", here, Map.of("email", "novo@exemplo.com", "password", PASS)).andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("velho@exemplo.com")).andExpect(jsonPath("$.pendingEmail").value("novo@exemplo.com"));
        login("velho@exemplo.com", PASS).andExpect(status().isOk());   // o antigo vale até confirmar
        String first = outbox.take("novo@exemplo.com").token();
        Thread.sleep(1100);
        post("/api/account/email/resend", here, null).andExpect(status().isAccepted());
        String second = outbox.take("novo@exemplo.com").token();
        confirm(first).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("used_token"));   // trocado pelo mais novo
        confirm(second).andExpect(status().isOk());
        assertTrue(outbox.take("velho@exemplo.com").mail().text().contains("no•••@exemplo.com"));
        mvc.perform(get("/api/me").cookie(here)).andExpect(status().isOk());
        mvc.perform(get("/api/me").cookie(there)).andExpect(status().isUnauthorized());
        login("velho@exemplo.com", PASS).andExpect(status().isUnauthorized());
        login("novo@exemplo.com", PASS).andExpect(status().isOk());
        assertTrue(types("Troca").contains("EMAIL_CHANGED"));
    }

    // ------------------------------------------------------------------ 9, 10: recuperação e tokens
    @Test
    void recuperaSenhaDerrubaAsSessoesEAvisa() throws Exception {
        confirmed("Esquecido", "esq@exemplo.com");
        Cookie c = enter("esq@exemplo.com", PASS);
        Thread.sleep(1100);
        var existe = post("/api/auth/password/forgot", null, Map.of("email", "esq@exemplo.com")).andExpect(status().isAccepted()).andReturn().getResponse();
        var naoExiste = post("/api/auth/password/forgot", null, Map.of("email", "ninguem@exemplo.com")).andExpect(status().isAccepted()).andReturn().getResponse();
        assertEquals(existe.getContentAsString(), naoExiste.getContentAsString(), "a resposta não diz se a conta existe");
        String token = outbox.take("esq@exemplo.com").token();
        outbox.nothing();

        post("/api/auth/link", null, Map.of("token", token)).andExpect(status().isOk()).andExpect(jsonPath("$.kind").value("reset"));
        confirm(token).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_token"));   // um tipo não serve de outro
        reset(token, "fraca").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_password"));
        reset(token, NEW_PASS).andExpect(status().isNoContent());   // a senha recusada não gastou o link
        reset(token, "Mais-uma-pista-9").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("used_token"));

        var aviso = outbox.take("esq@exemplo.com");
        assertTrue(aviso.mail().subject().contains("senha") && !aviso.mail().text().contains(NEW_PASS) && !aviso.mail().text().contains(PASS));
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isUnauthorized());
        login("esq@exemplo.com", PASS).andExpect(status().isUnauthorized());
        login("esq@exemplo.com", NEW_PASS).andExpect(status().isOk());
    }

    @Test
    void tokenVencidoOuInventadoNaoVale() throws Exception {
        register("Atrasado", "atraso@exemplo.com");
        String token = outbox.take("atraso@exemplo.com").token();
        mongo.updateMulti(new Query(), new Update().set("expiresAt", Instant.now().minusSeconds(1)), AuthToken.class);
        confirm(token).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("expired_token"));
        confirm(Secrets.token()).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("invalid_token"));
        confirm("").andExpect(status().isBadRequest());
        // reenviar resolve, e abrir de novo o link que funcionou não dá erro
        Thread.sleep(1100);
        post("/api/auth/confirm/resend", null, Map.of("email", "atraso@exemplo.com")).andExpect(status().isAccepted());
        String again = outbox.take("atraso@exemplo.com").token();
        confirm(again).andExpect(status().isOk()).andExpect(jsonPath("$.alreadyDone").value(false));
        confirm(again).andExpect(status().isOk()).andExpect(jsonPath("$.alreadyDone").value(true));
    }

    @Test
    void trocarSenhaMantemEstaSessaoComTokenNovo() throws Exception {
        confirmed("Trocador", "troc@exemplo.com");
        Cookie here = enter("troc@exemplo.com", PASS), there = enter("troc@exemplo.com", PASS);
        post("/api/account/password", here, Map.of("currentPassword", "errada", "password", NEW_PASS, "passwordConfirm", NEW_PASS)).andExpect(status().isBadRequest());
        Cookie fresh = post("/api/account/password", here, Map.of("currentPassword", PASS, "password", NEW_PASS, "passwordConfirm", NEW_PASS))
                .andExpect(status().isNoContent()).andReturn().getResponse().getCookie("CG_SESSION");
        assertNotEquals(here.getValue(), fresh.getValue());
        mvc.perform(get("/api/me").cookie(fresh)).andExpect(status().isOk());
        mvc.perform(get("/api/me").cookie(here)).andExpect(status().isUnauthorized());   // cookie copiado antes da troca
        mvc.perform(get("/api/me").cookie(there)).andExpect(status().isUnauthorized());
        assertTrue(outbox.take("troc@exemplo.com").mail().subject().contains("alterada"));
    }

    // ------------------------------------------------------------------ 11, 12, 13: sessão, rotas privadas e CSRF
    @Test
    void sairInvalidaNoServidor() throws Exception {
        accounts.legacy("Saindo");
        Cookie c = enter("Saindo", TestAccounts.PASSWORD);
        post("/api/auth/logout", c, null).andExpect(status().isNoContent()).andExpect(cookie().maxAge("CG_SESSION", 0));
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error").value("unauthorized"));
        assertEquals(0, sessions.count());
        assertEquals("LOGOUT", types("Saindo").get(0));
    }

    @Test
    void sessaoVenceRenovaComUsoETemPrazoMaximo() throws Exception {
        accounts.legacy("Tempo");
        Cookie c = enter("Tempo", TestAccounts.PASSWORD);
        Instant now = Instant.now();
        // usada 10 dias depois: a validade avança e o cookie é reenviado
        mongo.updateFirst(new Query(), new Update().set("createdAt", now.minus(Duration.ofDays(10))).set("lastSeenAt", now.minus(Duration.ofDays(10)))
                .set("validUntil", now.plus(Duration.ofDays(20))), AuthSession.class);
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk()).andExpect(cookie().value("CG_SESSION", c.getValue()));
        assertTrue(sessions.findAll().get(0).getValidUntil().isAfter(now.plus(Duration.ofDays(29))));
        // com 85 dias de vida, só restam 5, por mais que use
        mongo.updateFirst(new Query(), new Update().set("createdAt", now.minus(Duration.ofDays(85))).set("lastSeenAt", now.minus(Duration.ofDays(1)))
                .set("validUntil", now.plus(Duration.ofDays(1))), AuthSession.class);
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk());
        assertTrue(sessions.findAll().get(0).getValidUntil().isBefore(now.plus(Duration.ofDays(6))));
        // venceu
        mongo.updateFirst(new Query(), new Update().set("validUntil", now.minusSeconds(5)), AuthSession.class);
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error").value("session_expired"));
        assertTrue(types("Tempo").contains("SESSION_EXPIRED"));
    }

    @Test
    void limpezaRegistraSessoesVencidasQueNinguemUsou() throws Exception {
        accounts.legacy("Sumido");
        enter("Sumido", TestAccounts.PASSWORD);
        mongo.updateFirst(new Query(), new Update().set("validUntil", Instant.now().minusSeconds(60)), AuthSession.class);
        sessionService.purgeExpired();
        sessionService.purgeExpired();
        assertEquals(0, sessions.count());
        assertEquals(1, types("Sumido").stream().filter("SESSION_EXPIRED"::equals).count());
    }

    @Test
    void rotasPrivadasExigemSessao() throws Exception {
        for (String path : List.of("/api/me", "/api/account", "/api/account/sessions", "/api/account/history", "/api/rooms", "/api/dealer"))
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
        for (String path : List.of("/api/account/email", "/api/account/email/resend", "/api/account/password", "/api/account/sessions/revoke-others",
                "/api/account/sessions/x/revoke", "/api/garage/starter", "/api/score/drift", "/api/nitro"))
            post(path, null, Map.of()).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/me").cookie(new Cookie("CG_SESSION", Secrets.token()))).andExpect(status().isUnauthorized());
        for (String path : List.of("/api/catalog", "/api/leaderboard", "/api/taxi/rates")) mvc.perform(get(path)).andExpect(status().isOk());
    }

    @Test
    void pedidoDeOutroSiteERecusado() throws Exception {
        accounts.legacy("Alvo");
        Cookie c = enter("Alvo", TestAccounts.PASSWORD);
        String logout = "/api/auth/logout";
        var b = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.class;
        assertNotNull(b);
        for (String origin : List.of("https://malicioso.example", "null", "http://localhost.malicioso.example", "https://localhost"))
            send(postRaw(logout).header("Origin", origin), c, null).andExpect(status().isForbidden()).andExpect(jsonPath("$.error").value("csrf"));
        send(postRaw(logout).header("Sec-Fetch-Site", "cross-site"), c, null).andExpect(status().isForbidden());
        send(postRaw("/api/account/password").header("Origin", "https://malicioso.example"), c, Map.of()).andExpect(status().isForbidden());
        send(postRaw("/api/auth/login").header("Origin", "https://malicioso.example"), null, Map.of("login", "Alvo", "password", TestAccounts.PASSWORD)).andExpect(status().isForbidden());
        mvc.perform(get("/api/me").cookie(c)).andExpect(status().isOk());   // nada mudou
        send(postRaw(logout).header("Host", "localhost").header("Origin", "http://localhost"), c, null).andExpect(status().isNoContent());
        // sem Origin nem Sec-Fetch-Site, só o cabeçalho do jogo libera
        var direct = new CsrfInterceptor(props);
        var req = new MockHttpServletRequest("POST", logout);
        assertFalse(direct.preHandle(req, new org.springframework.mock.web.MockHttpServletResponse(), this));
        req.addHeader(CsrfInterceptor.HEADER, "1");
        assertTrue(direct.preHandle(req, new org.springframework.mock.web.MockHttpServletResponse(), this));
    }

    private static MockHttpServletRequestBuilder postRaw(String path) {
        return org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path);
    }

    // ------------------------------------------------------------------ 14, 15: histórico, aparelho e IP
    @Test
    void historicoGuardaAparelhoEIpEEPrivado() throws Exception {
        accounts.legacy("Registrado");
        accounts.legacy("Vizinho");
        login("Registrado", "errada").andExpect(status().isUnauthorized());
        waitType("Registrado", "LOGIN_FAILED");
        Cookie c = send(postRaw("/api/auth/login").header("User-Agent", APP).header("X-Forwarded-For", "6.6.6.6").header("CF-Connecting-IP", "7.7.7.7")
                .with(r -> { r.setRemoteAddr("203.0.113.9"); return r; }), null, Map.of("login", "Registrado", "password", TestAccounts.PASSWORD))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("CG_SESSION");
        Cookie outra = enter("Vizinho", TestAccounts.PASSWORD);

        var res = mvc.perform(get("/api/account/history").cookie(c)).andExpect(header().string("Cache-Control", "no-store"));
        JsonNode h = body(res), last = h.get("items").get(0);
        assertEquals(2, h.get("total").asInt());
        assertEquals("LOGIN", last.get("type").asText());
        assertEquals("moto g(82) 5G", last.get("device").asText());
        assertEquals("Aplicativo BRdrift", last.get("browser").asText());
        assertEquals("Android 13", last.get("os").asText());
        assertEquals("203.0.113.9", last.get("ip").asText(), "cabeçalho de IP forjado não vale sem proxy configurado");
        assertEquals("LOGIN_FAILED", h.get("items").get(1).get("type").asText());
        assertEquals("Chrome", h.get("items").get(1).get("browser").asText());
        assertFalse(res.andReturn().getResponse().getContentAsString().contains(c.getValue()), "o token não aparece");
        assertFalse(res.andReturn().getResponse().getContentAsString().contains(Secrets.hash(c.getValue())));

        // o histórico alheio não abre, nem passando o id
        JsonNode v = body(mvc.perform(get("/api/account/history?userId=" + user("Registrado").getId()).cookie(outra)));
        assertEquals(1, v.get("total").asInt());

        // paginação, do mais recente ao mais antigo
        for (int i = 0; i < 4; i++) enter("Registrado", TestAccounts.PASSWORD);
        JsonNode p0 = body(mvc.perform(get("/api/account/history?size=4").cookie(c))), p1 = body(mvc.perform(get("/api/account/history?size=4&page=1").cookie(c)));
        assertEquals(4, p0.get("items").size());
        assertEquals(2, p1.get("items").size());
        assertEquals(2, p0.get("pages").asInt());
        assertTrue(p0.get("items").get(3).get("at").asText().compareTo(p1.get("items").get(0).get("at").asText()) >= 0);
        assertEquals(50, body(mvc.perform(get("/api/account/history?size=99999&page=-3").cookie(c))).get("items").size() + 44);
    }

    @Test
    void ipDoProxySoComCabecalhoConfiavel() {
        var req = new MockHttpServletRequest();
        req.setRemoteAddr("10.0.0.1");
        req.addHeader("CF-Connecting-IP", "198.51.100.7");
        req.addHeader("X-Forwarded-For", "6.6.6.6");
        assertEquals("10.0.0.1", new ClientInfoResolver("", false).of(req).ip());
        assertEquals("198.51.100.7", new ClientInfoResolver("", true).of(req).ip(), "no Render");
        assertEquals("10.0.0.1", new ClientInfoResolver("none", true).of(req).ip());
        var fake = new MockHttpServletRequest();
        fake.setRemoteAddr("10.0.0.1");
        fake.addHeader("CF-Connecting-IP", "<script>alert(1)</script>");
        assertEquals("10.0.0.1", new ClientInfoResolver("CF-Connecting-IP", false).of(fake).ip());
    }

    @Test
    void avisaNovoAparelhoSoParaQuemTemEmail() throws Exception {
        confirmed("Avisado", "avisado@exemplo.com");
        enter("avisado@exemplo.com", PASS);
        enter("avisado@exemplo.com", PASS);
        outbox.nothing();   // primeiro acesso e aparelho repetido não avisam
        send(postRaw("/api/auth/login").header("User-Agent", APP), null, Map.of("login", "avisado@exemplo.com", "password", PASS)).andExpect(status().isOk());
        assertTrue(outbox.take("avisado@exemplo.com").mail().text().contains("moto g(82) 5G"));
    }

    // ------------------------------------------------------------------ 16, 17: encerrar sessões
    @Test
    void encerraUmaSessaoOuTodasAsOutras() throws Exception {
        accounts.legacy("Multi");
        accounts.legacy("Estranho");
        Cookie a = enter("Multi", TestAccounts.PASSWORD), b = enter("Multi", TestAccounts.PASSWORD), c = enter("Multi", TestAccounts.PASSWORD);
        Cookie estranho = enter("Estranho", TestAccounts.PASSWORD);
        JsonNode list = body(mvc.perform(get("/api/account/sessions").cookie(a)));
        assertEquals(3, list.size());
        String mine = null, other = null;
        for (JsonNode s : list) if (s.get("current").asBoolean()) mine = s.get("id").asText(); else other = s.get("id").asText();

        post("/api/account/sessions/" + other + "/revoke", estranho, null).andExpect(status().isNotFound());   // sessão de outra conta
        assertEquals(3, sessions.findByUserId(user("Multi").getId()).size());
        post("/api/account/sessions/" + mine + "/revoke", a, null).andExpect(status().isBadRequest());
        post("/api/account/sessions/" + other + "/revoke", a, null).andExpect(status().isNoContent());
        int alive = 0;
        for (Cookie x : List.of(b, c)) if (mvc.perform(get("/api/me").cookie(x)).andReturn().getResponse().getStatus() == 200) alive++;
        assertEquals(1, alive);

        enter("Multi", TestAccounts.PASSWORD);
        post("/api/account/sessions/revoke-others", a, null).andExpect(status().isOk()).andExpect(jsonPath("$.closed").value(2));
        mvc.perform(get("/api/me").cookie(a)).andExpect(status().isOk());
        for (Cookie x : List.of(b, c)) mvc.perform(get("/api/me").cookie(x)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/me").cookie(estranho)).andExpect(status().isOk());
    }

    // ------------------------------------------------------------------ limites e envio fora do ar
    @Test
    void limitaTentativasDeLoginSemPunirQuemAcerta() throws Exception {
        accounts.legacy("Forca");
        for (int i = 0; i < 15; i++) login("Forca", TestAccounts.PASSWORD).andExpect(status().isOk());
        for (int i = 0; i < 10; i++) login("Forca", "errada" + i).andExpect(status().isUnauthorized());
        login("Forca", TestAccounts.PASSWORD).andExpect(status().isTooManyRequests()).andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.error").value("rate_limited"));
        // conta inexistente recebe as mesmas respostas, na mesma ordem
        for (int i = 0; i < 10; i++) login("NaoExiste", "errada").andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error").value("bad_credentials"));
        login("NaoExiste", "errada").andExpect(status().isTooManyRequests());
    }

    @Test
    void limitaEnvioDeEmails() throws Exception {
        for (String email : List.of("existe@exemplo.com", "naoexiste@exemplo.com")) {
            if (email.startsWith("existe")) confirmed("Existe", email);
            else post("/api/auth/password/forgot", null, Map.of("email", email)).andExpect(status().isAccepted());
            post("/api/auth/password/forgot", null, Map.of("email", email)).andExpect(status().isTooManyRequests()).andExpect(jsonPath("$.retryAfter").isNumber());
        }
    }

    @Test
    void semServidorDeEmailACriacaoNaoPedeConfirmacaoENaoHaRecuperacao() throws Exception {
        accounts.legacy("Tranquilo");
        assertTrue(body(send(get("/api/auth/options"), null, null)).path("email").asBoolean());
        outbox.available = false;
        assertFalse(body(send(get("/api/auth/options"), null, null)).path("email").asBoolean());
        post("/api/auth/register", null, Map.of("username", "Novato", "password", PASS, "passwordConfirm", PASS))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("ready"));
        Cookie c = enter("Novato", PASS);
        assertEquals("none", body(send(get("/api/me"), c, null)).path("emailStatus").asText());
        // um e-mail não confirmado não vira dono de nada; nome repetido e senha fraca continuam recusados
        register("Outro", "alheio@exemplo.com").andExpect(status().isCreated());
        assertNull(user("Outro").getPendingEmail());
        assertFalse(user("Outro").isEmailSignup());
        register("NOVATO", "x@exemplo.com").andExpect(status().isConflict());
        post("/api/auth/register", null, Map.of("username", "Fraco", "password", "abc", "passwordConfirm", "abc")).andExpect(status().isBadRequest());
        // recuperação desativada
        post("/api/auth/password/forgot", null, Map.of("email", "alheio@exemplo.com")).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error").value("mail_unavailable"));
        login("Tranquilo", TestAccounts.PASSWORD).andExpect(status().isOk());
        outbox.nothing();

        // a limpeza de cadastros não confirmados nunca apaga estas contas
        mongo.updateMulti(new Query(), new Update().set("createdAt", Date.from(Instant.now().minus(Duration.ofDays(400)))), UserAccount.class);
        auth.purgeUnconfirmed();
        assertEquals(3, users.count());

        // com o envio configurado, a mesma conta vincula um e-mail
        outbox.available = true;
        post("/api/account/email", c, Map.of("email", "novato@exemplo.com", "password", PASS)).andExpect(status().isOk());
        confirm(outbox.take("novato@exemplo.com").token()).andExpect(status().isOk());
        login("novato@exemplo.com", PASS).andExpect(status().isOk());
        login("Novato", PASS).andExpect(status().isOk());
    }
}
