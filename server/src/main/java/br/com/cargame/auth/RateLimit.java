package br.com.cargame.auth;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

/** Contador de tentativas (coleção "rate_limits"). A chave é um hash: não guarda e-mail nem IP. O TTL apaga sozinho. */
@Document("rate_limits")
class RateLimit {
    @Id
    String key;
    int count;
    @Indexed(expireAfterSeconds = 0)
    Instant resetAt;

    RateLimit(String key, int count, Instant resetAt) {
        this.key = key;
        this.count = count;
        this.resetAt = resetAt;
    }
}
