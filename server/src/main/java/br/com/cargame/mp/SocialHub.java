package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.common.RateLimiter;
import br.com.cargame.garage.ProfileService.Look;
import br.com.cargame.gym.GymCatalog;
import br.com.cargame.race.CarClasses;
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.social.Friendship;
import br.com.cargame.social.FriendshipChanged;
import br.com.cargame.social.FriendshipRepository;
import br.com.cargame.social.PlayerDirectory;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Presença e convites, pela conexão que o jogo já tem.
 *
 * Presença: a lista de amigos (e de bloqueios) é lida do banco uma vez, quando o jogador conecta, e mantida em memória. Só
 * vai mensagem quando algo muda (entrou, saiu, mapa, carro, atividade), agrupada em meio segundo, e só para os amigos que estão
 * conectados. Quem cai tem OFFLINE_GRACE_MS para voltar antes de aparecer como offline.
 *
 * Mensagens: at {map, place} · invite_session {to} · invite_party {to} · invite_accept/decline/cancel {id} (cliente);
 * hello, presence, friends_changed, invite, invite_sent, invite_end, invite_go, social_error (servidor).
 */
@Component
public class SocialHub {
    static final long INVITE_MS = 60_000;
    private static final long OFFLINE_GRACE_MS = 8_000, SETTLE_MS = 400;
    private static final int MAX_OPEN_INVITES = 12;
    private static final Set<String> MAPS = Set.of("circuito", "salto", "praia", "rodovia", "jua", "tupi", "maraca", "pitanga", "aurora", "itavera",
            "inferno", "orbita", "neon", "show", "sakura", "club");
    /** Lugares dentro de um mapa que a lista de amigos mostra pelo nome. */
    private static final Map<String, String> PLACES = Map.of("ilha", "rodovia");

    record Invite(String id, String kind, String from, String fromName, String to, String toName, String toPlayerId, Room room, Party party, long expiresAt) {}

    private final OnlinePlayers online;
    private final RoomService rooms;
    private final PartyHub parties;
    private final FriendshipRepository links;
    private final PlayerDirectory directory;
    private final CarClasses classes;
    private final ObjectMapper json;
    private final Map<String, Set<String>> friends = new ConcurrentHashMap<>();
    private final Map<String, Set<String>> blocks = new ConcurrentHashMap<>();
    private final Map<String, Long> dirty = new ConcurrentHashMap<>();       // quando avisar os amigos
    private final Map<String, String> sent = new ConcurrentHashMap<>();       // última presença enviada
    private final Map<String, Invite> invites = new ConcurrentHashMap<>();
    private final RateLimiter inviteRate = new RateLimiter(12, 60_000);

    public SocialHub(OnlinePlayers online, RoomService rooms, PartyHub parties, FriendshipRepository links, PlayerDirectory directory,
                     RaceCatalog races, ObjectMapper json) {
        this.online = online;
        this.rooms = rooms;
        this.parties = parties;
        this.links = links;
        this.directory = directory;
        this.classes = races.classes();
        this.json = json;
        parties.onActivity(this::touch);
    }

    // ------------------------------------------------------------------ conexão
    void connected(Player p) {
        Set<String> f = ConcurrentHashMap.newKeySet(), b = ConcurrentHashMap.newKeySet();
        int requests = 0;
        for (Friendship l : links.findByMembers(p.userId())) {
            String other = l.other(p.userId());
            if (l.friends()) f.add(other);
            if (l.blocked()) b.add(other);
            if (l.getStatus() == Friendship.Status.PENDING && !l.pendingFrom(p.userId())) requests++;
        }
        friends.put(p.userId(), f);
        blocks.put(p.userId(), b);
        p.send(obj("hello").put("you", p.userId()).put("playerId", p.playerId()).put("requests", requests).put("time", now()).toString());
        parties.connected(p);
        for (Invite i : invites.values()) if (i.to().equals(p.userId())) p.send(inviteMsg(i).toString());
        touch(p.userId());
    }

    boolean competing(String userId) { return parties.competing(userId); }

    /** lost: a conexão caiu; espera um pouco antes de dizer aos amigos que saiu. */
    void disconnected(Player p, boolean lost) {
        String id = p.userId();
        directory.seen(id, Instant.now());
        dirty.put(id, now() + (lost ? OFFLINE_GRACE_MS : SETTLE_MS));
        for (Invite i : List.copyOf(invites.values())) if (i.from().equals(id) && !lost) end(i, "unavailable", i.fromName() + " saiu do jogo.");
        parties.disconnected(p);
    }

    /** Algo que os amigos veem pode ter mudado (mapa, carro, sala, competição). */
    void touch(String userId) { dirty.put(userId, now() + SETTLE_MS); }

    /** Onde o jogador diz estar (menu e treino solo). Dentro de uma sala vale o mapa que o servidor já sabe. */
    private void at(Player p, JsonNode m) {
        String map = m.path("map").asText(null), place = m.path("place").asText(null);
        p.soloMap(map != null && MAPS.contains(map) ? map : null);
        p.place(place != null && PLACES.containsKey(place) ? place : null);
        touch(p.userId());
    }

    // ------------------------------------------------------------------ mensagens
    /** true se a mensagem era daqui (ou das competições). */
    boolean handle(Player p, String type, JsonNode m) {
        switch (type) {
            case "at" -> at(p, m);
            case "invite_session" -> inviteSession(p, m.path("to").asText());
            case "invite_party" -> inviteParty(p, m.path("to").asText());
            case "invite_accept" -> accept(p, m.path("id").asText());
            case "invite_decline" -> decline(p, m.path("id").asText());
            case "invite_cancel" -> cancel(p, m.path("id").asText());
            default -> {
                return parties.handle(p, type, m);
            }
        }
        return true;
    }

    boolean areFriends(String a, String b) { return friends.getOrDefault(a, Set.of()).contains(b); }

    /** Um dos dois bloqueou o outro? (só entre conectados) */
    boolean blocked(String a, String b) { return blocks.getOrDefault(a, Set.of()).contains(b) || blocks.getOrDefault(b, Set.of()).contains(a); }

    // ------------------------------------------------------------------ convites
    private Player guest(Player from, String playerId) {
        if (!inviteRate.allow(from.userId())) throw error("invite_rate", "Muitos convites seguidos. Espere um pouco.");
        Player to = online.all().stream().filter(p -> playerId.equals(p.playerId())).findFirst().orElse(null);
        if (to == null || !areFriends(from.userId(), to.userId())) throw error("invite_offline", "Esse amigo não está online agora.");
        return to;
    }

    private void inviteSession(Player from, String playerId) {
        Player to = guest(from, playerId);
        Room room = from.room();
        if (room == null) throw error("invite_no_room", "Entre numa sala para convidar para ela.");
        if (to.room() == room) throw error("invite_here", to.username() + " já está na sua sala.");
        if (room.size() >= room.maxPlayers()) throw error("invite_full", "Sua sala está cheia.");
        send(from, to, "session", room, null);
    }

    private void inviteParty(Player from, String playerId) {
        Player to = guest(from, playerId);
        Party party = parties.of(from.userId());
        if (party == null) throw error("invite_no_party", "Crie uma competição primeiro.");
        parties.checkInvite(party, to);
        send(from, to, party.kind, null, party);
    }

    private void send(Player from, Player to, String kind, Room room, Party party) {
        List<Invite> mine = invites.values().stream().filter(i -> i.from().equals(from.userId())).toList();
        for (Invite i : mine) {
            if (!i.to().equals(to.userId())) continue;
            if (i.kind().equals(kind) && i.party() == party && i.room() == room) throw error("invite_sent", to.username() + " já recebeu seu convite.");
            end(i, "replaced", null);                        // um convite por vez para cada pessoa: o novo vale
        }
        if (mine.size() >= MAX_OPEN_INVITES) throw error("invite_limit", "Você tem convites demais esperando resposta.");
        Invite i = new Invite(UUID.randomUUID().toString().substring(0, 13), kind, from.userId(), from.username(), to.userId(), to.username(),
                to.playerId(), room, party, now() + INVITE_MS);
        invites.put(i.id(), i);
        to.send(inviteMsg(i).toString());
        from.send(obj("invite_sent").put("id", i.id()).put("to", i.toPlayerId()).put("name", i.toName()).put("kind", kind).put("expiresAt", i.expiresAt()).toString());
    }

    private void accept(Player p, String id) {
        Invite i = invites.get(id);
        if (i == null || !i.to().equals(p.userId())) throw error("invite_gone", "Esse convite não vale mais.");
        if (now() > i.expiresAt()) {
            end(i, "expired", null);
            return;
        }
        if (!areFriends(p.userId(), i.from())) throw error("invite_gone", "Esse convite não vale mais.");
        if (i.party() != null) {
            try {
                parties.join(i.party(), p, u -> blocked(p.userId(), u));
            } catch (ApiException e) {
                end(i, "unavailable", e.getMessage());
                return;
            }
            end(i, "accepted", null);
            return;
        }
        Player host = online.get(i.from());
        Room room = i.room();
        if (host == null || host.room() != room) { end(i, "unavailable", i.fromName() + " não está mais nessa sala."); return; }
        if (room.size() >= room.maxPlayers()) { end(i, "unavailable", "A sala de " + i.fromName() + " encheu."); return; }
        room.allow(p.userId());
        ObjectNode go = obj("invite_go").put("room", room.id()).put("roomName", room.name()).put("host", i.fromName());
        double[] s = host.stateValues();
        // dentro da boate não há onde pôr o carro: chega na cidade
        String gym = GymCatalog.cityOf(host.map()), map = "club".equals(host.map()) ? room.map() : gym != null ? gym : host.map();
        go.put("map", map);
        if (s != null && s.length >= 3 && (map.equals(host.map()) || gym != null)) go.put("x", s[0]).put("z", s[1]).put("h", s[2]);
        p.send(go.toString());
        end(i, "accepted", null);
    }

    private void decline(Player p, String id) {
        Invite i = invites.get(id);
        if (i != null && i.to().equals(p.userId())) end(i, "declined", null);
    }

    private void cancel(Player p, String id) {
        Invite i = invites.get(id);
        if (i != null && i.from().equals(p.userId())) end(i, "cancelled", null);
    }

    /** reason: accepted, declined, cancelled, expired, unavailable, replaced. Avisa os dois lados. */
    private void end(Invite i, String reason, String message) {
        if (!invites.remove(i.id(), i)) return;
        ObjectNode m = obj("invite_end").put("id", i.id()).put("reason", reason).put("from", i.fromName()).put("name", i.toName()).put("to", i.toPlayerId());
        if (message != null) m.put("message", message);
        String text = m.toString();
        online.send(i.to(), text);
        online.send(i.from(), text);
    }

    private ObjectNode inviteMsg(Invite i) {
        ObjectNode m = obj("invite").put("time", now()), o = m.putObject("invite");
        o.put("id", i.id()).put("kind", i.kind()).put("name", i.fromName()).put("expiresAt", i.expiresAt());
        if (i.room() != null) {
            Player host = online.get(i.from());
            o.put("room", i.room().name()).put("map", host != null && host.map() != null ? street(host.map()) : i.room().map())
                    .put("players", i.room().size()).put("max", i.room().maxPlayers());
        }
        if (i.party() != null) o.set("party", parties.summary(i.party()));
        return m;
    }

    // ------------------------------------------------------------------ amizades
    /** Mudou algo entre dois jogadores (FriendService): acerta a memória dos conectados e avisa os dois. */
    @EventListener
    public void onFriendship(FriendshipChanged c) {
        for (String me : List.of(c.by(), c.other())) {
            String other = me.equals(c.by()) ? c.other() : c.by();
            Set<String> f = friends.get(me), b = blocks.get(me);
            if (f == null) continue;
            switch (c.action()) {
                case "accepted" -> f.add(other);
                case "removed" -> f.remove(other);
                case "blocked" -> { f.remove(other); b.add(other); }
                case "unblocked" -> {
                    if (!links.findById(Friendship.key(me, other)).map(Friendship::blocked).orElse(false)) b.remove(other);
                }
                default -> { }
            }
        }
        if ("removed".equals(c.action()) || "blocked".equals(c.action())) {
            for (Invite i : List.copyOf(invites.values()))
                if (Set.of(i.from(), i.to()).equals(Set.of(c.by(), c.other()))) end(i, "cancelled", null);
        }
        Player by = online.get(c.by());
        String name = by != null ? by.username() : null;
        online.send(c.by(), obj("friends_changed").put("action", "own").toString());
        // o outro lado não fica sabendo que foi bloqueado: para ele, a amizade só acabou
        String shown = switch (c.action()) { case "blocked", "unblocked" -> "removed"; default -> c.action(); };
        ObjectNode m = obj("friends_changed").put("action", shown);
        if (name != null) m.put("name", name).put("id", by.playerId());
        else if ("requested".equals(shown) || "accepted".equals(shown)) {
            PlayerDirectory.Card card = directory.byUserIds(List.of(c.by())).get(c.by());
            if (card != null) m.put("name", card.name()).put("id", card.playerId());
        }
        online.send(c.other(), m.toString());
    }

    // ------------------------------------------------------------------ presença
    /** Como o jogador aparece para os amigos agora. */
    public ObjectNode presence(String userId) {
        ObjectNode o = json.createObjectNode();
        Player p = online.get(userId);
        if (p == null) return o.put("online", false);
        Room room = p.room();
        String map = room != null ? p.map() : p.soloMap();
        String gym = GymCatalog.cityOf(map);
        if (gym != null) map = gym;
        o.put("online", true);
        if (map != null) o.put("map", map);
        if (gym != null) o.put("place", "academia");
        else if (p.place() != null && PLACES.get(p.place()).equals(map)) o.put("place", p.place());
        String activity = parties.activity(userId);
        o.put("activity", activity != null ? activity : room != null ? "sala" : map != null ? "treino" : "menu");
        if (room != null && !room.inviteOnly()) o.put("room", room.name());
        Look look = p.look();
        if (look != null) o.set("car", car(look));
        return o;
    }

    private ObjectNode car(Look look) {
        ObjectNode car = json.createObjectNode().put("carId", look.carId());
        if (!look.motorcycle()) {                 // as motos não têm classe de corrida
            int note = classes.note(look);
            car.put("note", note).put("class", classes.classOf(note));
        }
        car.set("colors", json.valueToTree(look.colors()));
        if (look.skin() != null) car.put("skin", look.skin());
        return car;
    }

    @Scheduled(fixedDelay = 500)
    public void flush() {
        long now = now();
        for (Map.Entry<String, Long> e : dirty.entrySet()) {
            if (e.getValue() > now || !dirty.remove(e.getKey(), e.getValue())) continue;
            String id = e.getKey();
            Set<String> mine = friends.get(id);
            Player p = online.get(id);
            if (mine == null) continue;
            ObjectNode now1 = presence(id);
            String text = now1.toString();
            if (!text.equals(sent.put(id, text))) {
                ObjectNode m = obj("presence").put("id", p != null ? p.playerId() : null);
                if (p == null) {                                       // saiu: o ID público vem do diretório
                    PlayerDirectory.Card card = directory.byUserIds(List.of(id)).get(id);
                    if (card != null) m.put("id", card.playerId()).put("lastSeen", now);
                }
                m.set("state", now1);
                String out = m.toString();
                for (String f : mine) online.send(f, out);
            }
            if (p == null && online.get(id) == null) {
                friends.remove(id);
                blocks.remove(id);
                sent.remove(id);
            }
        }
        for (Invite i : new ArrayList<>(invites.values())) if (now > i.expiresAt()) end(i, "expired", null);
    }

    /** Dentro da academia, a cidade dela. */
    private static String street(String map) { return GymCatalog.cityOf(map) != null ? GymCatalog.cityOf(map) : map; }

    private static ApiException error(String code, String message) { return ApiException.badRequest(code, message); }
    private static long now() { return System.currentTimeMillis(); }
    private ObjectNode obj(String type) { return json.createObjectNode().put("t", type); }
}
