package br.com.cargame.auth;

import static org.springframework.data.mongodb.core.query.Criteria.where;

import br.com.cargame.auth.AuthToken.Purpose;
import br.com.cargame.common.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Optional;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Component;

/** Links de uso único dos e-mails: criar, conferir e gastar. */
@Component
class AuthTokens {
    /** O registro fica um tempo depois de vencer, para a página dizer "expirou" ou "já foi usado" em vez de "inválido". */
    private static final Duration KEEP = Duration.ofDays(7);
    private final MongoTemplate mongo;

    AuthTokens(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** Cria o token (devolvido em claro só aqui, para o e-mail) e invalida os anteriores do mesmo tipo. */
    String create(String userId, Purpose purpose, String email, String sessionId, Duration valid) {
        cancel(userId, purpose);
        String token = Secrets.token();
        Instant until = Instant.now().plus(valid);
        mongo.insert(new AuthToken(Secrets.hash(token), userId, purpose, email, sessionId, until, null, until.plus(KEEP)));
        return token;
    }

    void cancel(String userId, Purpose... purposes) {
        mongo.updateMulti(Query.query(where("userId").is(userId).and("purpose").in(Arrays.asList(purposes)).and("usedAt").is(null)),
                new Update().set("usedAt", Instant.now()), AuthToken.class);
    }

    /** O token como está, mesmo vencido ou usado. */
    Optional<AuthToken> find(String token) {
        if (token == null || token.length() < 20 || token.length() > 100) return Optional.empty();
        return Optional.ofNullable(mongo.findById(Secrets.hash(token), AuthToken.class));
    }

    /** Confere sem gastar. */
    AuthToken check(String token, Purpose... purposes) {
        AuthToken t = find(token).filter(x -> Arrays.asList(purposes).contains(x.purpose))
                .orElseThrow(() -> ApiException.badRequest("invalid_token", "Este link não é válido. Confira se ele foi copiado inteiro ou peça um novo."));
        if (t.usedAt != null) throw ApiException.badRequest("used_token", "Este link já foi usado ou foi trocado por um mais novo.");
        if (!t.expiresAt.isAfter(Instant.now())) throw ApiException.badRequest("expired_token", "Este link expirou. Peça um novo.");
        return t;
    }

    /** Gasta o token de forma atômica: de dois pedidos ao mesmo tempo, só um passa. */
    AuthToken consume(String token, Purpose... purposes) {
        AuthToken t = check(token, purposes);
        boolean mine = mongo.updateFirst(Query.query(where("_id").is(t.tokenHash).and("usedAt").is(null).and("expiresAt").gt(Instant.now())),
                new Update().set("usedAt", Instant.now()), AuthToken.class).getModifiedCount() == 1;
        if (!mine) throw ApiException.badRequest("used_token", "Este link já foi usado ou foi trocado por um mais novo.");
        return t;
    }

    void forget(String userId) {
        mongo.remove(Query.query(where("userId").is(userId)), AuthToken.class);
    }
}
