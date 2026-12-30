package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.gym.GymCatalog;
import br.com.cargame.gym.GymCatalog.Exercise;
import br.com.cargame.gym.GymService;
import br.com.cargame.gym.PullupModel;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.BiPredicate;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

/**
 * O salão de uma academia (uma cidade, numa sala): quem está dentro, quem treina em que aparelho e as disputas de barra.
 *
 * Nenhuma mensagem diz "fiz uma repetição". Na barra, o jogo manda só os toques (puxar e soltar, com a hora de cada um) e o
 * servidor roda o mesmo modelo; nos outros exercícios as repetições saem do tempo que passou no relógio daqui, e o número que o
 * jogo informa ao parar só pode diminuí-lo. Um toque vale até LATE_MS depois de acontecer; os mais velhos entram no instante mais
 * antigo ainda aberto, e o jogo recebe a lista corrigida (gym_sync) para refazer a conta.
 */
class GymFloor {
    static final long LATE_MS = 500, AHEAD_MS = 250, SLACK_MS = 400;
    static final long INVITE_MS = 30_000, LOBBY_MS = 180_000, PREP_MS = 20_000, COUNTDOWN_MS = 5_000, RUN_MS = 120_000;
    private static final long RESERVE_MS = 15_000, CARDIO_MIN_MS = 10_000;
    private static final int MAX_INPUTS = 800, MAX_PER_MESSAGE = 16;

    static class Workout {
        final Player player;
        final String station;
        final Exercise ex;
        final long reservedAt;
        long begin;                                       // quando a contagem começa (0: ainda não subiu no aparelho)
        PullupModel model;
        final List<int[]> inputs = new ArrayList<>();
        int applied, shown;
        GymMatch match;

        Workout(Player player, String station, Exercise ex, long now) {
            this.player = player;
            this.station = station;
            this.ex = ex;
            this.reservedAt = now;
            if (ex.bar()) model = new PullupModel();
        }

        /** Leva o modelo até `ms`, com os toques que já chegaram. */
        void commit(long ms) {
            while (applied < inputs.size() && inputs.get(applied)[0] <= ms) {
                int[] k = inputs.get(applied++);
                model.advance(k[0]);
                model.press(k[1] == 1);
            }
            model.advance(ms);
        }

        /** Primeiro instante em que ainda cabe um toque. */
        int open() {
            int last = inputs.isEmpty() ? 0 : inputs.get(inputs.size() - 1)[0];
            return Math.max(last, model.tick() * PullupModel.STEP_MS);
        }
    }

    record Invite(String id, Player from, Player to, long expiresAt) {}

    /** Série pronta para gravar; a resposta (recordes) vai para o jogador depois. */
    interface Saver { void save(GymService.Done done, Player player); }

    final String city;
    private final GymCatalog catalog;
    private final ObjectMapper json;
    private final LongSupplier clock;
    private final Saver saver;
    private final BiPredicate<String, String> blocked;
    private final Map<String, Player> inside = new LinkedHashMap<>();
    private final Map<String, Workout> workouts = new LinkedHashMap<>();
    private final Map<String, GymMatch> matches = new LinkedHashMap<>();
    private final Map<String, Invite> invites = new LinkedHashMap<>();

    GymFloor(String city, GymCatalog catalog, ObjectMapper json, LongSupplier clock, Saver saver, BiPredicate<String, String> blocked) {
        this.city = city;
        this.catalog = catalog;
        this.json = json;
        this.clock = clock;
        this.saver = saver;
        this.blocked = blocked;
    }

    // ------------------------------------------------------------------ entrada e saída
    synchronized boolean empty() { return inside.isEmpty(); }

    synchronized void enter(Player p) {
        Player before = inside.put(p.userId(), p);
        if (before != null && before != p) drop(p.userId());          // a mesma conta por outra conexão
        ObjectNode room = obj("gym_room").put("city", city);
        ArrayNode list = room.putArray("workouts");
        for (Workout w : workouts.values()) if (w.begin > 0) list.add(describe(w));
        ArrayNode open = room.putArray("matches");
        for (GymMatch m : matches.values()) open.add(describe(m));
        p.send(room.toString());
    }

    /** Saiu da academia, da sala ou caiu: o que já tinha feito vale; numa disputa, fica atrás de quem ficou. */
    synchronized void leave(Player p) {
        if (inside.get(p.userId()) != p) return;
        inside.remove(p.userId());
        drop(p.userId());
    }

    private void drop(String userId) {
        for (Invite i : List.copyOf(invites.values()))
            if (i.from().userId().equals(userId) || i.to().userId().equals(userId)) endInvite(i, "gone");
        GymMatch m = matchOf(userId);
        if (m != null) abandon(m, userId);
        Workout w = workouts.get(userId);
        if (w != null) finish(w, now() - w.begin, Integer.MAX_VALUE);
    }

    // ------------------------------------------------------------------ mensagens
    synchronized void handle(Player p, String type, JsonNode m) {
        if (inside.get(p.userId()) != p) throw error("gym_outside", "Entre na academia primeiro.");
        switch (type) {
            case "gym_start" -> start(p, m.path("station").asText());
            case "gym_go" -> go(p);
            case "gym_in" -> input(p, m.path("k"));
            case "gym_stop" -> stop(p, m.path("ms").asLong(Long.MAX_VALUE), m.path("reps").asInt(0));
            case "gym_challenge" -> challenge(p, m.path("to").asText());
            case "gym_answer" -> answer(p, m.path("id").asText(), m.path("yes").asBoolean());
            case "gym_open" -> openGroup(p);
            case "gym_join" -> join(p, m.path("id").asText());
            case "gym_leave" -> leaveMatch(p);
            case "gym_launch" -> launch(p);
            case "gym_ready" -> ready(p);
            default -> { }
        }
    }

    // ------------------------------------------------------------------ treino
    private void start(Player p, String station) {
        Exercise ex = catalog.at(station);
        if (ex == null) throw error("gym_station", "Aparelho desconhecido.");
        GymMatch m = matchOf(p.userId());
        if (m != null && m.phase != GymMatch.Phase.LOBBY) throw error("gym_in_match", "Você está numa disputa.");
        for (Workout w : workouts.values())
            if (w.station.equals(station) && w.player != p) throw error("gym_busy", w.player.username() + " está usando esse aparelho.");
        Workout old = workouts.get(p.userId());
        if (old != null) finish(old, now() - old.begin, Integer.MAX_VALUE);
        workouts.put(p.userId(), new Workout(p, station, ex, now()));
        p.send(obj("gym_ok").put("station", station).toString());
    }

    /** No aparelho: a contagem começa depois do tempo que a entrada leva. */
    private void go(Player p) {
        Workout w = workouts.get(p.userId());
        if (w == null || w.begin > 0 || w.match != null) return;
        begin(w, now() + Math.round(w.ex.enter() * 1000));
    }

    private void begin(Workout w, long at) {
        w.begin = at;
        ObjectNode on = describe(w);
        on.put("t", "gym_on");
        sendAll(on.toString());
    }

    private void input(Player p, JsonNode list) {
        Workout w = workouts.get(p.userId());
        if (w == null || w.model == null || w.begin == 0 || !list.isArray() || list.size() > MAX_PER_MESSAGE) return;
        long elapsed = now() - w.begin;
        boolean moved = false;
        ArrayNode fresh = json.createArrayNode();
        for (JsonNode k : list) {
            if (w.inputs.size() >= MAX_INPUTS || !k.isArray() || !k.path(0).isNumber()) break;
            long asked = k.get(0).asLong();
            long t = Math.max(0, asked - Math.floorMod(asked, (long) PullupModel.STEP_MS));
            if (t > elapsed + AHEAD_MS) t = Math.max(0, elapsed) / PullupModel.STEP_MS * PullupModel.STEP_MS;       // relógio adiantado
            t = Math.max(t, w.open());
            moved |= t != asked;
            int up = k.path(1).asInt() == 1 ? 1 : 0;
            w.inputs.add(new int[] {(int) t, up});
            fresh.addArray().add(t).add(up);
        }
        if (fresh.isEmpty()) return;
        ObjectNode out = obj("gym_in").put("id", p.userId());
        out.set("k", fresh);
        sendOthers(p, out.toString());
        if (moved) {
            ObjectNode sync = obj("gym_sync").put("begin", w.begin);
            sync.set("k", inputs(w));
            p.send(sync.toString());
        }
    }

    private void stop(Player p, long ms, int reps) {
        Workout w = workouts.get(p.userId());
        if (w != null) finish(w, Math.min(ms, now() - w.begin + AHEAD_MS), Math.max(0, reps));
    }

    /** Fim da série aos `ms` de contagem; claimed: o que o jogo diz ter feito (só vale para menos). */
    private void finish(Workout w, long ms, int claimed) {
        if (!workouts.remove(w.player.userId(), w)) return;
        sendAll(obj("gym_off").put("id", w.player.userId()).put("station", w.station).toString());
        boolean ran = w.begin > 0 && ms > 0;
        int reps = 0;
        long time = 0, meters = 0;
        if (ran && w.ex.bar()) {
            w.commit(ms);
            reps = w.model.reps();
            time = w.model.lastRepMs();
        } else if (ran) {
            time = Math.min(ms, w.ex.seriesMs());
            reps = Math.min(claimed, w.ex.repsAt(time + SLACK_MS));
            meters = Math.round(w.ex.metersAt(time));
        }
        if (w.match != null) {
            GymMatch.Entry e = w.match.entries.get(w.player.userId());
            e.reps = reps;
            e.ms = time;
            e.done = true;
            if (w.match.phase == GymMatch.Phase.RUN) progress(w.match);
            return;                                                      // gravada junto com a colocação
        }
        if (reps == 0 && time < CARDIO_MIN_MS || w.ex.cardio() && time < CARDIO_MIN_MS || w.ex.bar() && reps == 0) return;
        saver.save(new GymService.Done(w.player.userId(), w.player.username(), city, w.ex.id(), reps, time, meters, null), w.player);
    }

    // ------------------------------------------------------------------ disputas
    private GymMatch matchOf(String userId) {
        for (GymMatch m : matches.values()) {
            GymMatch.Entry e = m.entries.get(userId);
            if (e != null && !e.left) return m;
        }
        return null;
    }

    private void free(Player p, String who) {
        if (matchOf(p.userId()) != null) throw error("gym_in_match", who + " já está numa disputa.");
    }

    private void challenge(Player from, String to) {
        Player rival = inside.get(to);
        if (rival == null || rival == from) throw error("gym_gone", "Esse jogador não está mais na academia.");
        if (blocked.test(from.userId(), to)) throw error("gym_gone", "Não dá para desafiar esse jogador.");
        if (matchOf(from.userId()) != null) throw error("gym_in_match", "Você já está numa disputa.");
        free(rival, rival.username());
        for (Invite i : List.copyOf(invites.values())) {
            if (i.from() == rival && i.to() == from) { accept(i); return; }                   // os dois se desafiaram: vale como aceite
            if (i.from() == from && i.to() == rival) throw error("gym_sent", rival.username() + " já recebeu seu desafio.");
            if (i.from() == from) endInvite(i, "cancelled");
        }
        Invite i = new Invite(id(), from, rival, now() + INVITE_MS);
        invites.put(i.id(), i);
        String text = obj("gym_invite").put("id", i.id()).put("from", from.userId()).put("fromName", from.username())
                .put("to", rival.userId()).put("toName", rival.username()).put("expiresAt", i.expiresAt()).toString();
        rival.send(text);
        from.send(text);
    }

    private void answer(Player p, String id, boolean yes) {
        Invite i = invites.get(id);
        if (i == null) throw error("gym_gone", "Esse desafio não vale mais.");
        if (i.from() == p && !yes) { endInvite(i, "cancelled"); return; }
        if (i.to() != p) throw error("gym_gone", "Esse desafio não vale mais.");
        if (yes) accept(i); else endInvite(i, "declined");
    }

    private void accept(Invite i) {
        if (matchOf(i.from().userId()) != null || matchOf(i.to().userId()) != null) {
            endInvite(i, "gone");
            throw error("gym_in_match", "Um de vocês já entrou em outra disputa.");
        }
        GymMatch m = new GymMatch(id(), "duel", i.from().userId(), now());
        m.entries.put(i.from().userId(), new GymMatch.Entry(i.from()));
        m.entries.put(i.to().userId(), new GymMatch.Entry(i.to()));
        prepare(m);                                                      // sem barras livres: o convite continua valendo
        endInvite(i, "accepted");
    }

    private void endInvite(Invite i, String reason) {
        if (invites.remove(i.id()) == null) return;
        String text = obj("gym_invite_end").put("id", i.id()).put("reason", reason).put("from", i.from().userId()).put("fromName", i.from().username())
                .put("to", i.to().userId()).put("toName", i.to().username()).toString();
        i.from().send(text);
        i.to().send(text);
    }

    private void openGroup(Player p) {
        if (matchOf(p.userId()) != null) throw error("gym_in_match", "Você já está numa disputa.");
        for (GymMatch m : matches.values())
            if (m.phase == GymMatch.Phase.LOBBY) throw error("gym_open", "Já há uma disputa em grupo aberta: entre nela.");
        GymMatch m = new GymMatch(id(), "group", p.userId(), now());
        m.entries.put(p.userId(), new GymMatch.Entry(p));
        matches.put(m.id, m);
        sendMatch(m);
    }

    private void join(Player p, String id) {
        GymMatch m = matches.get(id);
        if (m == null || m.phase != GymMatch.Phase.LOBBY) throw error("gym_gone", "Essa disputa já começou ou acabou.");
        if (matchOf(p.userId()) != null) throw error("gym_in_match", "Você já está numa disputa.");
        if (m.entries.size() >= catalog.bars().size()) throw error("gym_full", "Não há mais barras para essa disputa.");
        m.entries.put(p.userId(), new GymMatch.Entry(p));
        sendMatch(m);
    }

    private void launch(Player p) {
        GymMatch m = matchOf(p.userId());
        if (m == null || m.phase != GymMatch.Phase.LOBBY || !m.host.equals(p.userId())) throw error("gym_host", "Só quem abriu a disputa pode começar.");
        if (m.entries.size() < 2) throw error("gym_alone", "Falta alguém para disputar.");
        prepare(m);
    }

    private void leaveMatch(Player p) {
        GymMatch m = matchOf(p.userId());
        if (m == null) return;
        abandon(m, p.userId());
        Workout w = workouts.get(p.userId());
        if (w != null && w.match == m) finish(w, now() - w.begin, 0);
    }

    /** Uma barra por participante (do centro para as pontas) e todos a caminho delas. */
    private void prepare(GymMatch m) {
        List<String> bars = catalog.bars(), free = new ArrayList<>();
        for (int k = 0; k < bars.size(); k++) {
            String bar = bars.get(bars.size() / 2 + (k % 2 == 0 ? -(k / 2) - 1 : k / 2));
            boolean taken = workouts.values().stream().anyMatch(w -> w.station.equals(bar) && !m.entries.containsKey(w.player.userId()));
            if (!taken) free.add(bar);
        }
        if (free.size() < m.entries.size()) throw error("gym_bars", "Não há barras livres para todos. Espere alguém terminar.");
        for (GymMatch.Entry e : m.entries.values()) {
            Workout w = workouts.get(e.id());
            if (w != null) finish(w, now() - w.begin, Integer.MAX_VALUE);
        }
        List<String> mine = free.subList(0, m.entries.size()).stream().sorted().toList();
        int k = 0;
        for (GymMatch.Entry e : m.entries.values()) {
            e.station = mine.get(k++);
            Workout w = new Workout(e.player, e.station, catalog.at(e.station), now());
            w.match = m;
            workouts.put(e.id(), w);
        }
        m.phase = GymMatch.Phase.PREP;
        m.prepUntil = now() + PREP_MS;
        matches.put(m.id, m);
        sendMatch(m);
    }

    private void ready(Player p) {
        GymMatch m = matchOf(p.userId());
        if (m == null || m.phase != GymMatch.Phase.PREP || m.startAt > 0) return;
        m.entries.get(p.userId()).ready = true;
        if (m.active().stream().allMatch(e -> e.ready)) countdown(m);
        else sendMatch(m);
    }

    /** Todos embaixo das barras: a mesma hora de largada para todo mundo, no relógio do servidor. */
    private void countdown(GymMatch m) {
        m.startAt = now() + COUNTDOWN_MS;
        m.endAt = m.startAt + RUN_MS;
        sendMatch(m);
        for (GymMatch.Entry e : m.active()) begin(workouts.get(e.id()), m.startAt);
    }

    private void abandon(GymMatch m, String userId) {
        GymMatch.Entry e = m.entries.get(userId);
        if (m.phase == GymMatch.Phase.LOBBY) {
            m.entries.remove(userId);
            if (m.entries.isEmpty()) { cancel(m, null); return; }
            if (m.host.equals(userId)) m.host = m.entries.keySet().iterator().next();
            sendMatch(m);
            return;
        }
        if (m.phase == GymMatch.Phase.OVER) return;
        e.left = true;
        if (m.phase == GymMatch.Phase.PREP) {
            Workout w = workouts.get(userId);
            m.entries.remove(userId);                                    // não chegou a competir: não conta como derrota
            if (w != null && w.match == m) { w.match = null; finish(w, 0, 0); }
            if (m.entries.size() < 2) { cancel(m, e.player.username() + " desistiu da disputa."); return; }
            if (m.startAt == 0 && m.active().stream().allMatch(x -> x.ready)) countdown(m);
            else sendMatch(m);
            return;
        }
        Workout w = workouts.get(userId);
        if (w != null && w.match == m) finish(w, now() - w.begin, 0);    // o que o servidor já tinha contado fica registrado
        else progress(m);
    }

    private void cancel(GymMatch m, String message) {
        matches.remove(m.id);
        for (GymMatch.Entry e : m.entries.values()) {
            Workout w = workouts.get(e.id());
            if (w != null && w.match == m) { w.match = null; finish(w, 0, 0); }
        }
        ObjectNode out = obj("gym_match_end").put("id", m.id);
        if (message != null) out.put("message", message);
        sendAll(out.toString());
    }

    /** Alguém terminou ou saiu: se não falta mais ninguém, sai o resultado. */
    private void progress(GymMatch m) {
        if (m.phase != GymMatch.Phase.RUN) return;
        if (!m.entries.values().stream().allMatch(e -> e.done || e.left)) { sendMatch(m); return; }
        m.phase = GymMatch.Phase.OVER;
        matches.remove(m.id);
        List<GymMatch.Entry> order = m.settle();
        sendMatch(m);
        for (GymMatch.Entry e : order) {
            saver.save(new GymService.Done(e.id(), e.player.username(), city, "barra", e.reps, e.ms, 0,
                    new GymService.Match(e.place, order.size(), e.outcome)), e.player);
        }
    }

    // ------------------------------------------------------------------ relógio
    synchronized void tick() {
        long now = now();
        for (Workout w : List.copyOf(workouts.values())) {
            if (w.begin == 0) {
                if (w.match == null && now - w.reservedAt > RESERVE_MS) finish(w, 0, 0);
                continue;
            }
            long elapsed = now - w.begin;
            if (w.model != null && elapsed > LATE_MS) {
                w.commit(elapsed - LATE_MS);
                if (w.model.reps() != w.shown) {
                    w.shown = w.model.reps();
                    if (w.match != null) w.match.entries.get(w.player.userId()).reps = w.shown;
                    sendAll(obj("gym_rep").put("id", w.player.userId()).put("reps", w.shown).toString());
                }
            }
            boolean late = elapsed > w.ex.seriesMs() + 10_000;           // o jogo não avisou que acabou
            if (w.model != null && w.model.over()) finish(w, elapsed - LATE_MS, 0);
            else if (late) finish(w, w.ex.seriesMs(), Integer.MAX_VALUE);
        }
        for (GymMatch m : List.copyOf(matches.values())) {
            switch (m.phase) {
                case LOBBY -> { if (now - m.createdAt > LOBBY_MS) cancel(m, "A disputa em grupo expirou."); }
                case PREP -> {
                    if (m.startAt > 0 && now >= m.startAt) { m.phase = GymMatch.Phase.RUN; sendMatch(m); }
                    else if (m.startAt == 0 && now > m.prepUntil) {
                        for (GymMatch.Entry e : List.copyOf(m.entries.values())) if (!e.ready && matches.containsKey(m.id)) abandon(m, e.id());
                    }
                }
                case RUN -> {
                    if (now >= m.endAt + LATE_MS)
                        for (GymMatch.Entry e : m.entries.values()) {
                            Workout w = workouts.get(e.id());
                            if (w != null && w.match == m) finish(w, RUN_MS, 0);
                        }
                }
                default -> { }
            }
        }
        for (Invite i : List.copyOf(invites.values())) if (now > i.expiresAt()) endInvite(i, "expired");
    }

    // ------------------------------------------------------------------ mensagens de saída
    private ArrayNode inputs(Workout w) {
        ArrayNode list = json.createArrayNode();
        for (int[] k : w.inputs) list.addArray().add(k[0]).add(k[1]);
        return list;
    }

    private ObjectNode describe(Workout w) {
        ObjectNode o = json.createObjectNode().put("id", w.player.userId()).put("station", w.station).put("begin", w.begin);
        if (w.model != null) o.set("k", inputs(w));
        return o;
    }

    private ObjectNode describe(GymMatch m) {
        ObjectNode o = json.createObjectNode().put("id", m.id).put("kind", m.kind).put("phase", m.phase.name().toLowerCase()).put("host", m.host)
                .put("startAt", m.startAt).put("endAt", m.endAt).put("max", catalog.bars().size());
        ArrayNode list = o.putArray("players");
        Collection<GymMatch.Entry> all = m.phase == GymMatch.Phase.OVER ? m.settle() : m.entries.values();
        for (GymMatch.Entry e : all) {
            ObjectNode x = list.addObject().put("id", e.id()).put("name", e.player.username()).put("reps", e.reps).put("ready", e.ready).put("done", e.done).put("left", e.left);
            if (e.station != null) x.put("station", e.station);
            if (m.phase == GymMatch.Phase.OVER) x.put("place", e.place).put("outcome", e.outcome);
        }
        return o;
    }

    private void sendMatch(GymMatch m) {
        ObjectNode out = obj("gym_match");
        out.set("match", describe(m));
        sendAll(out.toString());
    }

    private void each(Consumer<Player> fn) { for (Player p : List.copyOf(inside.values())) fn.accept(p); }
    synchronized void sendAll(String text) { each(p -> p.send(text)); }
    private void sendOthers(Player except, String text) { each(p -> { if (p != except) p.send(text); }); }

    private static String id() { return UUID.randomUUID().toString().substring(0, 13); }
    private long now() { return clock.getAsLong(); }
    private ObjectNode obj(String type) { return json.createObjectNode().put("t", type); }
    private static ApiException error(String code, String message) { return ApiException.badRequest(code, message); }
}
