package br.com.cargame.social;

import br.com.cargame.auth.UserAccount;
import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Component;

/** Dados públicos dos jogadores: lê só os campos que podem aparecer para os outros (nunca carros comprados, saldo ou senha). */
@Component
public class PlayerDirectory {
    private final MongoTemplate mongo;

    public PlayerDirectory(MongoTemplate mongo) { this.mongo = mongo; }

    public record Card(String userId, String playerId, String name, Instant since, Instant lastSeen, long bestDrift,
                       long totalDrift, long raceFinishes, long raceWins, long racePodiums, int trailLevel) {}

    public Optional<Card> byPlayerId(String playerId) {
        String id = PlayerIds.normalize(playerId);
        if (id == null) return Optional.empty();
        return Optional.ofNullable(mongo.findOne(fields(Query.query(Criteria.where("playerId").is(id))), UserAccount.class)).map(PlayerDirectory::card);
    }

    /** Vários jogadores de uma vez (uma consulta só), pelo id interno. */
    public Map<String, Card> byUserIds(Collection<String> ids) {
        Map<String, Card> out = new LinkedHashMap<>();
        if (ids.isEmpty()) return out;
        for (UserAccount u : mongo.find(fields(Query.query(Criteria.where("id").in(ids))), UserAccount.class)) out.put(u.getId(), card(u));
        return out;
    }

    /** Hora em que saiu do jogo. Não mexe na versão do documento: não atrapalha uma compra acontecendo ao mesmo tempo. */
    public void seen(String userId, Instant at) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(userId)), Update.update("lastSeenAt", at), UserAccount.class);
    }

    private static Query fields(Query q) {
        q.fields().include("username", "playerId", "createdAt", "lastSeenAt", "bestDrift", "totalDriftPoints", "raceFinishes",
                "raceWins", "racePodiums", "trailLevel");
        return q;
    }

    private static Card card(UserAccount u) {
        return new Card(u.getId(), u.getPlayerId(), u.getUsername(), u.getCreatedAt(), u.getLastSeenAt(), u.getBestDrift(),
                u.getTotalDriftPoints(), u.getRaceFinishes(), u.getRaceWins(), u.getRacePodiums(), u.getTrailLevel());
    }
}
