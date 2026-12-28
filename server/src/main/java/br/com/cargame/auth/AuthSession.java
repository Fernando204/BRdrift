package br.com.cargame.auth;

import java.time.Duration;
import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Sessão de login (coleção "sessions"). O cookie guarda um token aleatório; aqui fica só o hash
 * SHA-256 dele, então um vazamento do banco não permite entrar na conta de ninguém.
 *
 * Sessões abertas antes do histórico de acesso só têm tokenHash, userId e expiresAt: continuam valendo e ganham os
 * outros campos no primeiro uso (SessionService.adopt).
 */
@Document("sessions")
public class AuthSession {
    /** Tempo a mais no banco depois de vencer, para o servidor registrar "sessão expirada" no histórico. */
    static final Duration KEEP_EXPIRED = Duration.ofDays(7);

    @Id
    private String tokenHash;

    @Indexed
    private String userId;

    /** Quando o MongoDB apaga o documento (índice TTL). A validade de verdade é validUntil. */
    @Indexed(expireAfterSeconds = 0)
    private Instant expiresAt;

    /** Identificador que o jogador vê e usa para encerrar a sessão. Não dá acesso a nada. */
    private String publicId;
    private Instant createdAt;
    private Instant lastSeenAt;
    private Instant validUntil;
    private ClientInfo client;

    protected AuthSession() {}

    AuthSession(String tokenHash, String userId, String publicId, Instant createdAt, Instant validUntil, ClientInfo client) {
        this.tokenHash = tokenHash;
        this.userId = userId;
        this.publicId = publicId;
        this.createdAt = createdAt;
        this.lastSeenAt = Instant.now();
        this.validUntil = validUntil;
        this.expiresAt = validUntil.plus(KEEP_EXPIRED);
        this.client = client;
    }

    public String getTokenHash() { return tokenHash; }
    public String getUserId() { return userId; }
    public Instant getExpiresAt() { return expiresAt; }
    public String getPublicId() { return publicId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastSeenAt() { return lastSeenAt; }
    public Instant getValidUntil() { return validUntil == null ? expiresAt : validUntil; }
    public ClientInfo getClient() { return client; }
}
