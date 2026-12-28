package br.com.cargame.auth;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

/** Link enviado por e-mail (coleção "auth_tokens"): só o hash do token, com validade e uso único. O TTL apaga depois. */
@Document("auth_tokens")
class AuthToken {
    enum Purpose { CONFIRM_SIGNUP, CONFIRM_EMAIL, RESET_PASSWORD }

    @Id
    String tokenHash;
    @Indexed
    String userId;
    Purpose purpose;
    /** Endereço para onde o link foi: só ele é confirmado. */
    String email;
    /** Sessão que pediu a troca de e-mail (é a única que continua aberta depois). */
    String sessionId;
    Instant expiresAt;
    /** Usado ou substituído por um link mais novo. */
    Instant usedAt;
    @Indexed(expireAfterSeconds = 0)
    Instant deleteAt;

    AuthToken(String tokenHash, String userId, Purpose purpose, String email, String sessionId, Instant expiresAt, Instant usedAt, Instant deleteAt) {
        this.tokenHash = tokenHash;
        this.userId = userId;
        this.purpose = purpose;
        this.email = email;
        this.sessionId = sessionId;
        this.expiresAt = expiresAt;
        this.usedAt = usedAt;
        this.deleteAt = deleteAt;
    }
}
