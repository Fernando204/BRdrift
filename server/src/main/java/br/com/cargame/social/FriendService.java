package br.com.cargame.social;

import br.com.cargame.common.ApiException;
import br.com.cargame.common.RateLimiter;
import br.com.cargame.common.Retry;
import br.com.cargame.social.Friendship.Status;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.function.Function;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;

/**
 * Regras das amizades. Todas as operações recebem o jogador da sessão (nunca o que o cliente diz ser) e o ID público do
 * outro. Cada mudança publica FriendshipChanged, e o SocialHub avisa os dois, se estiverem conectados.
 */
@Service
public class FriendService {
    public static final int MAX_FRIENDS = 200;
    public static final int MAX_PENDING = 40;
    /** Depois de um pedido recusado, a mesma pessoa espera isto para pedir de novo. */
    static final Duration DECLINED_WAIT = Duration.ofHours(24);

    private final FriendshipRepository links;
    private final PlayerDirectory players;
    private final ApplicationEventPublisher events;
    private final RateLimiter requests = new RateLimiter(20, 3_600_000);
    private final RateLimiter searches = new RateLimiter(30, 60_000);
    private final RateLimiter changes = new RateLimiter(60, 60_000);

    public FriendService(FriendshipRepository links, PlayerDirectory players, ApplicationEventPublisher events) {
        this.links = links;
        this.players = players;
        this.events = events;
    }

    public List<Friendship> linksOf(String me) { return links.findByMembers(me); }

    /** Busca pelo ID. Quem bloqueou quem procura aparece como inexistente. */
    public PlayerDirectory.Card search(String me, String playerId) {
        if (!searches.allow(me)) throw tooMany();
        PlayerDirectory.Card card = find(playerId);
        if (!card.userId().equals(me) && link(me, card.userId()).getBlockedBy().contains(card.userId())) throw notFound();
        return card;
    }

    /** Relação de `me` com o outro: self, friends, sent, received, blocked ou none. */
    public String relation(String me, String other) {
        if (me.equals(other)) return "self";
        Friendship f = link(me, other);
        if (f.getBlockedBy().contains(me)) return "blocked";
        return switch (f.getStatus()) {
            case FRIENDS -> "friends";
            case PENDING -> me.equals(f.getFrom()) ? "sent" : "received";
            case NONE -> "none";
        };
    }

    /** Pede amizade. Se o outro já tinha pedido, os dois viram amigos na hora. */
    public String request(String me, String playerId) {
        if (!requests.allow(me)) throw tooMany();
        PlayerDirectory.Card other = find(playerId);
        String id = other.userId();
        if (id.equals(me)) throw ApiException.badRequest("friend_self", "Esse é o seu próprio ID.");
        List<Friendship> mine = linksOf(me);
        if (mine.stream().filter(Friendship::friends).count() >= MAX_FRIENDS)
            throw ApiException.badRequest("friend_limit", "Sua lista já tem " + MAX_FRIENDS + " amigos.");
        if (mine.stream().filter(f -> f.pendingFrom(me)).count() >= MAX_PENDING)
            throw ApiException.badRequest("friend_pending_limit", "Você tem pedidos demais esperando resposta.");
        return change(me, id, f -> {
            if (f.getBlockedBy().contains(me)) throw ApiException.badRequest("friend_blocked", "Desbloqueie este jogador antes de enviar o pedido.");
            if (f.blocked()) throw notFound();
            if (f.friends()) throw ApiException.conflict("friend_already", "Vocês já são amigos.");
            if (f.pendingFrom(me)) throw ApiException.conflict("friend_sent", "Você já enviou um pedido para este jogador.");
            Instant now = Instant.now();
            if (f.getStatus() == Status.PENDING) {
                checkRoom(id);
                f.set(Status.FRIENDS, "accepted", me, now);
                return "accepted";
            }
            Instant declined = f.last("declined", id), asked = f.last("requested", me);
            if (declined != null && asked != null && declined.isAfter(asked) && declined.plus(DECLINED_WAIT).isAfter(now))
                throw ApiException.badRequest("friend_wait", "Este jogador recusou seu pedido há pouco. Tente de novo amanhã.");
            f.set(Status.PENDING, "requested", me, now);
            return "requested";
        });
    }

    public void accept(String me, String playerId) {
        checkRoom(me);
        String id = target(me, playerId);
        checkRoom(id);
        change(me, id, f -> {
            if (f.getStatus() != Status.PENDING || me.equals(f.getFrom())) throw noRequest();
            f.set(Status.FRIENDS, "accepted", me, Instant.now());
            return "accepted";
        });
    }

    public void decline(String me, String playerId) {
        change(me, target(me, playerId), f -> {
            if (f.getStatus() != Status.PENDING || me.equals(f.getFrom())) throw noRequest();
            f.set(Status.NONE, "declined", me, Instant.now());
            return "declined";
        });
    }

    public void cancel(String me, String playerId) {
        change(me, target(me, playerId), f -> {
            if (!f.pendingFrom(me)) throw noRequest();
            f.set(Status.NONE, "cancelled", me, Instant.now());
            return "cancelled";
        });
    }

    public void remove(String me, String playerId) {
        change(me, target(me, playerId), f -> {
            if (!f.friends()) throw ApiException.notFound("friend_none", "Vocês não são amigos.");
            f.set(Status.NONE, "removed", me, Instant.now());
            return "removed";
        });
    }

    /** Bloqueia: desfaz a amizade ou o pedido, e nenhum dos dois consegue convidar ou procurar o outro. */
    public void block(String me, String playerId) {
        change(me, target(me, playerId), f -> {
            if (!f.getBlockedBy().add(me)) return null;
            f.set(Status.NONE, "blocked", me, Instant.now());
            return "blocked";
        });
    }

    public void unblock(String me, String playerId) {
        change(me, target(me, playerId), f -> {
            if (!f.getBlockedBy().remove(me)) return null;
            f.log("unblocked", me, Instant.now());
            return "unblocked";
        });
    }

    // ------------------------------------------------------------------
    /** Lê, muda e grava o par; repete se o outro gravou no meio. A ação devolvida (null: nada mudou) vira aviso. */
    private String change(String me, String other, Function<Friendship, String> action) {
        String done = Retry.onConflict(() -> {
            for (int attempt = 1; ; attempt++) {
                Friendship f = link(me, other);
                String result = action.apply(f);
                if (result == null) return null;
                try {
                    links.save(f);
                    return result;
                } catch (DuplicateKeyException e) {   // os dois criaram o par ao mesmo tempo: lê o que ficou
                    if (attempt >= 3) throw e;
                }
            }
        });
        if (done != null) events.publishEvent(new FriendshipChanged(done, me, other));
        return done;
    }

    private Friendship link(String a, String b) {
        return links.findById(Friendship.key(a, b)).orElseGet(() -> new Friendship(a, b));
    }

    private String target(String me, String playerId) {
        if (!changes.allow(me)) throw tooMany();
        String id = find(playerId).userId();
        if (id.equals(me)) throw ApiException.badRequest("friend_self", "Esse é o seu próprio ID.");
        return id;
    }

    private PlayerDirectory.Card find(String playerId) {
        return players.byPlayerId(playerId).orElseThrow(FriendService::notFound);
    }

    private void checkRoom(String user) {
        if (linksOf(user).stream().filter(Friendship::friends).count() >= MAX_FRIENDS)
            throw ApiException.badRequest("friend_limit", "A lista de amigos já está cheia.");
    }

    private static ApiException notFound() { return ApiException.notFound("player_not_found", "Nenhum jogador com esse ID."); }
    private static ApiException noRequest() { return ApiException.notFound("friend_no_request", "Esse pedido não está mais em aberto."); }
    private static ApiException tooMany() {
        return new ApiException(org.springframework.http.HttpStatus.TOO_MANY_REQUESTS, "too_many", "Muitas tentativas seguidas. Espere um pouco.");
    }
}
