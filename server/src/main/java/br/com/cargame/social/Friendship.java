package br.com.cargame.social;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.Version;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Tudo o que existe entre dois jogadores, num documento só (o id é o par): pedido, amizade, bloqueios e o histórico.
 * Um par nunca tem dois documentos, então não há amizade nem pedido duplicado, e cada mudança é atômica (@Version).
 */
@Document("friendships")
@CompoundIndex(name = "members_status", def = "{'members': 1, 'status': 1}")
public class Friendship {
    public enum Status { NONE, PENDING, FRIENDS }

    /** action: requested, accepted, declined, cancelled, removed, blocked, unblocked. */
    public record Entry(String action, String by, Instant at) {}

    private static final int HISTORY = 30;

    @Id
    private String id;
    private List<String> members;
    private Status status = Status.NONE;
    /** Quem mandou o pedido em aberto (ou o que virou amizade). */
    private String from;
    private Instant since;
    private Set<String> blockedBy = new HashSet<>();
    private List<Entry> history = new ArrayList<>();
    @Version
    private Long version;

    protected Friendship() {}

    public Friendship(String a, String b) {
        this.id = key(a, b);
        this.members = a.compareTo(b) < 0 ? List.of(a, b) : List.of(b, a);
    }

    public static String key(String a, String b) { return a.compareTo(b) < 0 ? a + ":" + b : b + ":" + a; }

    public String getId() { return id; }
    public List<String> getMembers() { return members; }
    public Status getStatus() { return status; }
    public String getFrom() { return from; }
    public Instant getSince() { return since; }
    public Set<String> getBlockedBy() { return blockedBy == null ? (blockedBy = new HashSet<>()) : blockedBy; }
    public List<Entry> getHistory() { return history == null ? (history = new ArrayList<>()) : history; }

    public String other(String me) { return members.get(0).equals(me) ? members.get(1) : members.get(0); }
    public boolean blocked() { return !getBlockedBy().isEmpty(); }
    public boolean friends() { return status == Status.FRIENDS; }
    public boolean pendingFrom(String user) { return status == Status.PENDING && user.equals(from); }

    /** Muda a situação e anota no histórico. */
    void set(Status next, String action, String by, Instant now) {
        if ("requested".equals(action)) from = by;
        status = next;
        since = now;
        log(action, by, now);
    }

    void log(String action, String by, Instant now) {
        getHistory().add(new Entry(action, by, now));
        if (history.size() > HISTORY) history = new ArrayList<>(history.subList(history.size() - HISTORY, history.size()));
    }

    /** Última vez que `by` fez `action` (null: nunca). */
    Instant last(String action, String by) {
        Instant at = null;
        for (Entry e : getHistory()) if (e.action().equals(action) && e.by().equals(by)) at = e.at();
        return at;
    }
}
