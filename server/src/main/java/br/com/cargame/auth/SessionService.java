package br.com.cargame.auth;

import static org.springframework.data.mongodb.core.query.Criteria.where;

import br.com.cargame.config.GameProperties;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Sessões de login: abrir, conferir, renovar, listar e encerrar. A sessão vence depois de um tempo sem uso e, mesmo em
 * uso, num prazo máximo. Encerrar apaga o documento: o cookie que ficou em algum navegador deixa de valer na hora.
 */
@Service
public class SessionService {
    /** Intervalo mínimo entre duas gravações de "visto por último" (o jogo faz muitos pedidos por minuto). */
    private static final Duration TOUCH_EVERY = Duration.ofMinutes(5);
    /** O cookie só é reenviado quando a validade avança pelo menos isto. */
    private static final Duration RENEW_EVERY = Duration.ofDays(1);

    private final AuthSessionRepository sessions;
    private final MongoTemplate mongo;
    private final AccessLog accessLog;
    private final ApplicationEventPublisher events;
    private final Duration idle, max;

    public SessionService(AuthSessionRepository sessions, MongoTemplate mongo, AccessLog accessLog, ApplicationEventPublisher events, GameProperties props) {
        this.sessions = sessions;
        this.mongo = mongo;
        this.accessLog = accessLog;
        this.events = events;
        this.idle = Duration.ofDays(props.session().days());
        this.max = Duration.ofDays(props.session().maxDays());
    }

    /** token: vai só para o cookie. */
    public record Opened(String token, AuthSession session) {}

    /** session: null se não vale; expired: existia, mas venceu; renewed: a validade avançou (reenviar o cookie). */
    public record Resolved(AuthSession session, boolean expired, boolean renewed) {
        static final Resolved NONE = new Resolved(null, false, false);
        public boolean valid() { return session != null; }
    }

    public Opened open(String userId, ClientInfo client) {
        Instant now = Instant.now();
        return save(userId, Secrets.publicId(), now, now.plus(idle), client);
    }

    private Opened save(String userId, String publicId, Instant createdAt, Instant validUntil, ClientInfo client) {
        String token = Secrets.token();
        return new Opened(token, sessions.insert(new AuthSession(Secrets.hash(token), userId, publicId, createdAt, validUntil, client)));
    }

    public Resolved resolve(String token, ClientInfo client) {
        if (token == null || token.isBlank() || token.length() > 200) return Resolved.NONE;
        AuthSession s = sessions.findById(Secrets.hash(token)).orElse(null);
        if (s == null) return Resolved.NONE;
        Instant now = Instant.now();
        if (!s.getValidUntil().isAfter(now)) {
            expire(s);
            return new Resolved(null, true, false);
        }
        if (s.getPublicId() == null) s = adopt(s, client);
        if (s == null) return Resolved.NONE;
        if (s.getLastSeenAt() != null && s.getLastSeenAt().plus(TOUCH_EVERY).isAfter(now)) return new Resolved(s, false, false);
        Instant limit = s.getCreatedAt().plus(max), until = now.plus(idle).isBefore(limit) ? now.plus(idle) : limit;
        boolean renew = until.isAfter(s.getValidUntil().plus(RENEW_EVERY));
        Update u = new Update().set("lastSeenAt", now).set("client", client);
        if (renew) u.set("validUntil", until).set("expiresAt", until.plus(AuthSession.KEEP_EXPIRED));
        // só atualiza se ainda existir: uma sessão encerrada agora mesmo não volta
        if (mongo.updateFirst(byToken(s), u, AuthSession.class).getMatchedCount() == 0) return Resolved.NONE;
        return new Resolved(renew ? sessions.findById(s.getTokenHash()).orElse(s) : s, false, renew);
    }

    /** Sessão aberta por uma versão antiga do servidor: ganha identificador e datas, sem derrubar o jogador. */
    private AuthSession adopt(AuthSession s, ClientInfo client) {
        Instant now = Instant.now(), until = s.getExpiresAt();
        mongo.updateFirst(Query.query(where("_id").is(s.getTokenHash()).and("publicId").is(null)),
                new Update().set("publicId", Secrets.publicId()).set("createdAt", min(now, until.minus(idle))).set("lastSeenAt", now)
                        .set("validUntil", until).set("expiresAt", until.plus(AuthSession.KEEP_EXPIRED)).set("client", client), AuthSession.class);
        return sessions.findById(s.getTokenHash()).orElse(null);
    }

    private static Instant min(Instant a, Instant b) { return a.isBefore(b) ? a : b; }

    /** Sessões válidas da conta, da usada mais recentemente para a mais antiga. */
    public List<AuthSession> list(String userId) {
        Instant now = Instant.now();
        return sessions.findByUserId(userId).stream().filter(s -> s.getPublicId() != null && s.getValidUntil().isAfter(now))
                .sorted(Comparator.comparing(AuthSession::getLastSeenAt).reversed()).toList();
    }

    /** Sair: apaga a sessão e registra. Sem sessão reconhecida, não faz nada. */
    public void logout(String token, ClientInfo client) {
        if (token == null) return;
        AuthSession s = remove(where("_id").is(Secrets.hash(token)));
        if (s == null) return;
        if (!s.getValidUntil().isAfter(Instant.now())) accessLog.record(s.getUserId(), AccessEvent.Type.SESSION_EXPIRED, s.getPublicId(), s.getClient(), s.getValidUntil());
        else accessLog.record(s.getUserId(), AccessEvent.Type.LOGOUT, s.getPublicId(), client);
        closed(s.getUserId(), Set.of(idOf(s)), "Você saiu da conta em outra aba.");
    }

    /** Encerra uma sessão da própria conta. Retorna false se ela não existe (ou é de outra pessoa). */
    public boolean revoke(String userId, String publicId, ClientInfo by) {
        AuthSession s = remove(where("userId").is(userId).and("publicId").is(publicId));
        if (s == null) return false;
        accessLog.record(userId, AccessEvent.Type.SESSION_REVOKED, publicId, by);
        closed(userId, Set.of(publicId), "Esta sessão foi encerrada em outro aparelho.");
        return true;
    }

    /** Encerra todas as sessões da conta, menos a indicada (null: todas mesmo). Devolve quantas caíram. */
    public int revokeOthers(String userId, String keepPublicId, ClientInfo by) {
        return revokeWhere(userId, s -> keepPublicId == null || !keepPublicId.equals(s.getPublicId()), by);
    }

    private int revokeWhere(String userId, Predicate<AuthSession> which, ClientInfo by) {
        Set<String> ids = new HashSet<>();
        for (AuthSession s : sessions.findByUserId(userId)) {
            if (!which.test(s) || remove(byTokenCriteria(s)) == null) continue;
            if (s.getValidUntil().isAfter(Instant.now())) accessLog.record(userId, AccessEvent.Type.SESSION_REVOKED, s.getPublicId(), by);
            ids.add(idOf(s));
        }
        if (!ids.isEmpty()) closed(userId, ids, "Esta sessão foi encerrada. Entre na sua conta de novo.");
        return ids.size();
    }

    /** Troca o token da sessão atual (depois de mudar a senha): um cookie copiado antes disso deixa de valer. */
    public Opened rotate(AuthSession s, ClientInfo client) {
        remove(byTokenCriteria(s));
        return save(s.getUserId(), s.getPublicId(), s.getCreatedAt(), s.getValidUntil(), client);
    }

    private void expire(AuthSession s) {
        if (remove(byTokenCriteria(s)) == null) return;   // outro pedido já registrou
        accessLog.record(s.getUserId(), AccessEvent.Type.SESSION_EXPIRED, s.getPublicId(), s.getClient(), s.getValidUntil());
        closed(s.getUserId(), Set.of(idOf(s)), "Sua sessão expirou. Entre na sua conta de novo.");
    }

    /** Sessões vencidas que ninguém tentou usar: registra e apaga (de hora em hora). */
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 60_000)
    public void purgeExpired() {
        Query due = Query.query(where("validUntil").lte(Instant.now())).with(Sort.by("validUntil")).limit(500);
        mongo.find(due, AuthSession.class).forEach(this::expire);
    }

    private AuthSession remove(Criteria which) {
        return mongo.findAndRemove(Query.query(which), AuthSession.class);
    }

    private void closed(String userId, Set<String> ids, String message) {
        events.publishEvent(new SessionsClosed(userId, ids, message));
    }

    /** Set.of não aceita null: sessões antigas nunca usadas desde a atualização ainda não têm identificador. */
    private static String idOf(AuthSession s) { return s.getPublicId() == null ? "" : s.getPublicId(); }
    private static Criteria byTokenCriteria(AuthSession s) { return where("_id").is(s.getTokenHash()); }
    private static Query byToken(AuthSession s) { return Query.query(byTokenCriteria(s)); }
}
