package br.com.cargame.auth;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Histórico de acesso de uma conta (coleção "access_events"). O IP é dado pessoal: só o dono da conta consulta, e o
 * índice TTL apaga cada registro ao fim da retenção (game.auth.history-days).
 */
@Document("access_events")
@CompoundIndex(name = "user_at", def = "{'userId': 1, 'at': -1}")
public class AccessEvent {
    public enum Type {
        SIGNUP, LOGIN, LOGIN_FAILED, LOGOUT, SESSION_EXPIRED, SESSION_REVOKED,
        EMAIL_CHANGE_REQUESTED, EMAIL_CONFIRMED, EMAIL_CHANGED, PASSWORD_RESET_REQUESTED, PASSWORD_RESET, PASSWORD_CHANGED
    }

    @Id
    private String id;
    private String userId;
    private Type type;
    private Instant at;
    /** publicId da sessão (nunca o token); null quando não há sessão, como numa senha errada. */
    private String sessionId;
    private ClientInfo client;
    @Indexed(expireAfterSeconds = 0)
    private Instant deleteAt;

    protected AccessEvent() {}

    AccessEvent(String userId, Type type, Instant at, String sessionId, ClientInfo client, Instant deleteAt) {
        this.userId = userId;
        this.type = type;
        this.at = at;
        this.sessionId = sessionId;
        this.client = client;
        this.deleteAt = deleteAt;
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public Type getType() { return type; }
    public Instant getAt() { return at; }
    public String getSessionId() { return sessionId; }
    public ClientInfo getClient() { return client; }
}
