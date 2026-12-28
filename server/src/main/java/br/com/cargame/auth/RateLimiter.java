package br.com.cargame.auth;

import static org.springframework.data.mongodb.core.query.Criteria.where;

import br.com.cargame.common.TooManyRequestsException;
import java.time.Duration;
import java.time.Instant;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Component;

/**
 * Limite de tentativas por janela de tempo, contada a partir da primeira. Fica no banco (e não na memória) para
 * valer também depois de o servidor reiniciar ou com mais de uma instância.
 */
@Component
public class RateLimiter {
    private static final FindAndModifyOptions NEW = FindAndModifyOptions.options().returnNew(true);
    private final MongoTemplate mongo;

    public RateLimiter(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** Conta uma tentativa; acima do limite, recusa com 429 e o tempo de espera. */
    public void hit(String key, int limit, Duration window, String message) {
        String id = Secrets.hash(key);
        for (int i = 0; i < 4; i++) {
            Instant now = Instant.now();
            RateLimit r = mongo.findAndModify(Query.query(where("_id").is(id).and("resetAt").gt(now)), new Update().inc("count", 1), NEW, RateLimit.class);
            if (r == null)   // a janela acabou e o TTL ainda não apagou: recomeça
                r = mongo.findAndModify(Query.query(where("_id").is(id).and("resetAt").lte(now)),
                        new Update().set("count", 1).set("resetAt", now.plus(window)), NEW, RateLimit.class);
            if (r == null) {
                try {
                    r = mongo.insert(new RateLimit(id, 1, now.plus(window)));
                } catch (DuplicateKeyException e) {   // outro pedido criou no mesmo instante
                    continue;
                }
            }
            if (r.count > limit) throw new TooManyRequestsException(message, Math.max(1, Duration.between(now, r.resetAt).toSeconds() + 1));
            return;
        }
        throw new TooManyRequestsException(message, 5);
    }

    /** Devolve a tentativa (a senha estava certa). */
    public void refund(String key) {
        mongo.updateFirst(Query.query(where("_id").is(Secrets.hash(key)).and("count").gt(0)), new Update().inc("count", -1), RateLimit.class);
    }
}
