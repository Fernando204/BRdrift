package br.com.cargame.mp;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Uma disputa de barra fixa: quem participa, em que barra e em que ponto ela está. Quem move é a GymFloor. */
class GymMatch {
    enum Phase { LOBBY, PREP, RUN, OVER }

    static class Entry {
        final Player player;
        String station;
        boolean ready, done, left;
        int reps;
        long ms;              // quando a última repetição valeu
        int place;
        String outcome;

        Entry(Player player) { this.player = player; }
        String id() { return player.userId(); }
    }

    final String id;
    final String kind;        // "duel" ou "group"
    final long createdAt;
    String host;
    Phase phase = Phase.LOBBY;
    long prepUntil, startAt, endAt;
    final Map<String, Entry> entries = new LinkedHashMap<>();

    GymMatch(String id, String kind, String host, long now) {
        this.id = id;
        this.kind = kind;
        this.host = host;
        this.createdAt = now;
    }

    List<Entry> active() { return entries.values().stream().filter(e -> !e.left).toList(); }

    /** Coloca todo mundo: quem abandonou ou caiu fica atrás de quem ficou; repetições iguais dividem o lugar. */
    List<Entry> settle() {
        List<Entry> order = new ArrayList<>(entries.values());
        order.sort(Comparator.comparing((Entry e) -> e.left).thenComparing(e -> -e.reps));
        for (int i = 0; i < order.size(); i++) {
            Entry e = order.get(i), before = i > 0 ? order.get(i - 1) : null;
            e.place = before != null && before.left == e.left && before.reps == e.reps ? before.place : i + 1;
        }
        long first = order.stream().filter(e -> e.place == 1).count();
        for (Entry e : order) e.outcome = e.place > 1 || e.left ? "loss" : first > 1 ? "draw" : "win";
        return order;
    }
}
