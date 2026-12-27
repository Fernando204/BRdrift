package br.com.cargame.social;

import br.com.cargame.auth.CurrentUser;
import br.com.cargame.mp.SocialHub;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.data.domain.PageRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Amigos, pedidos, bloqueios e perfil público. O outro jogador é sempre indicado pelo ID público. */
@RestController
public class SocialController {
    private final FriendService friends;
    private final PlayerDirectory players;
    private final CompetitionRepository competitions;
    private final SocialHub hub;

    public SocialController(FriendService friends, PlayerDirectory players, CompetitionRepository competitions, SocialHub hub) {
        this.friends = friends;
        this.players = players;
        this.competitions = competitions;
        this.hub = hub;
    }

    /** state: presença (só de amigos); lastSeen: quando saiu (só amigos offline). */
    public record Person(String id, String name, Instant since, Instant lastSeen, ObjectNode state) {}

    public record Lists(List<Person> friends, List<Person> received, List<Person> sent, List<Person> blocked) {}

    public record Request(String id) {}

    public record Sent(String result) {}

    @GetMapping("/api/friends")
    public Lists list(@CurrentUser String me) {
        List<Friendship> links = friends.linksOf(me).stream()
                .filter(f -> f.getStatus() != Friendship.Status.NONE || f.getBlockedBy().contains(me)).toList();
        Map<String, PlayerDirectory.Card> cards = players.byUserIds(links.stream().map(f -> f.other(me)).toList());
        Lists out = new Lists(new ArrayList<>(), new ArrayList<>(), new ArrayList<>(), new ArrayList<>());
        for (Friendship f : links) {
            PlayerDirectory.Card c = cards.get(f.other(me));
            if (c == null) continue;                                 // conta apagada
            if (f.getBlockedBy().contains(me)) out.blocked().add(new Person(c.playerId(), c.name(), f.getSince(), null, null));
            else if (f.friends()) {
                ObjectNode state = hub.presence(c.userId());
                out.friends().add(new Person(c.playerId(), c.name(), f.getSince(), state.path("online").asBoolean() ? null : c.lastSeen(), state));
            } else (f.pendingFrom(me) ? out.sent() : out.received()).add(new Person(c.playerId(), c.name(), f.getSince(), null, null));
        }
        return out;
    }

    @PostMapping("/api/friends/requests")
    public Sent request(@CurrentUser String me, @RequestBody Request body) { return new Sent(friends.request(me, body.id())); }

    @PostMapping("/api/friends/requests/{id}/accept")
    public void accept(@CurrentUser String me, @PathVariable("id") String id) { friends.accept(me, id); }

    @PostMapping("/api/friends/requests/{id}/decline")
    public void decline(@CurrentUser String me, @PathVariable("id") String id) { friends.decline(me, id); }

    @PostMapping("/api/friends/requests/{id}/cancel")
    public void cancel(@CurrentUser String me, @PathVariable("id") String id) { friends.cancel(me, id); }

    @DeleteMapping("/api/friends/{id}")
    public void remove(@CurrentUser String me, @PathVariable("id") String id) { friends.remove(me, id); }

    @PostMapping("/api/friends/blocks/{id}")
    public void block(@CurrentUser String me, @PathVariable("id") String id) { friends.block(me, id); }

    @DeleteMapping("/api/friends/blocks/{id}")
    public void unblock(@CurrentUser String me, @PathVariable("id") String id) { friends.unblock(me, id); }

    // ------------------------------------------------------------------ perfil
    public record Stats(long bestDrift, long totalDrift, long raceFinishes, long raceWins, long racePodiums, int trailLevel,
                        long friendRaces, long friendRaceWins, long friendDrifts, long friendDriftWins) {}

    public record Match(String kind, String track, String mode, Instant at, int place, int players, String winner, Long ms, Long score) {}

    /** relation: self, friends, sent, received, blocked ou none. Presença e últimas disputas só para o próprio e para amigos. */
    public record PublicProfile(String id, String name, Instant since, String relation, Stats stats, ObjectNode state, Instant lastSeen, List<Match> matches) {}

    @GetMapping("/api/players/{id}")
    public PublicProfile profile(@CurrentUser String me, @PathVariable("id") String id) {
        PlayerDirectory.Card c = friends.search(me, id);
        String user = c.userId(), relation = friends.relation(me, user);
        boolean close = "self".equals(relation) || "friends".equals(relation);
        Stats stats = new Stats(c.bestDrift(), c.totalDrift(), c.raceFinishes(), c.raceWins(), c.racePodiums(), c.trailLevel(),
                competitions.countByPlayersAndKind(user, "race"), competitions.countByWinnerAndKind(user, "race"),
                competitions.countByPlayersAndKind(user, "drift"), competitions.countByWinnerAndKind(user, "drift"));
        ObjectNode state = close ? hub.presence(user) : null;
        List<Match> matches = !close ? List.of() : competitions.findByPlayersOrderByAtDesc(user, PageRequest.of(0, 8)).stream().map(m -> {
            Competition.Row mine = m.getRows().stream().filter(r -> user.equals(r.userId())).findFirst().orElse(null);
            String winner = m.getRows().stream().filter(r -> r.place() == 1).map(Competition.Row::name).findFirst().orElse(null);
            Long ms = mine == null ? null : "volta".equals(m.getMode()) ? mine.bestLap() : mine.ms();
            return new Match(m.getKind(), m.getTrack(), m.getMode(), m.getAt(), mine == null ? 0 : mine.place(), m.getRows().size(), winner, ms, mine == null ? null : mine.score());
        }).toList();
        boolean on = state != null && state.path("online").asBoolean();
        return new PublicProfile(c.playerId(), c.name(), c.since(), relation, stats, state, close && !on ? c.lastSeen() : null, matches);
    }
}
