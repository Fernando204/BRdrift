package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.common.RateLimiter;
import br.com.cargame.mp.Party.Member;
import br.com.cargame.mp.Party.Phase;
import br.com.cargame.race.CarClasses;
import br.com.cargame.race.CircuitCatalog;
import br.com.cargame.race.CircuitCatalog.Circuit;
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.social.Competition;
import br.com.cargame.social.CompetitionRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.function.Predicate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Corridas e competições de drift entre amigos. A preparação (lobby) não depende de sala: cada um continua onde está, até no
 * menu. Quando o anfitrião inicia, o servidor abre uma sala só para os participantes no mapa da pista e todos vão para lá.
 *
 * Corrida: quem mede é o RoomRace (o mesmo das corridas de rua: checkpoints em ordem, tempo do servidor, volta depois de
 * queda). Drift: rodadas com hora de começo e fim do servidor, e a pontuação do DriftJudge. O cliente nunca informa resultado,
 * e só o anfitrião muda regras, inicia, encerra ou remove alguém.
 *
 * Mensagens: party_create {kind} · party_set {...} · party_ready {ready} · party_start · party_loaded · party_leave ·
 * party_kick {user} · party_end · party_close (cliente); party, party_scores, party_gone, party_error (servidor).
 */
@Component
public class PartyHub {
    private static final long LOAD_MS = 90_000, COUNTDOWN_MS = 6_000, BREAK_MS = 7_000, AWAY_LOBBY_MS = 60_000, AWAY_RUN_MS = 180_000;
    private static final int[] ROUND_SECONDS = {30, 60, 90, 120, 180, 300};
    private static final Set<String> CRITERIA = Set.of("soma", "drift", "rodada");
    private static final int ON_FOOT = 128;

    private final OnlinePlayers online;
    private final RoomService rooms;
    private final RaceHub races;
    private final CircuitCatalog circuits;
    private final CarClasses classes;
    private final CompetitionRepository history;
    private final ObjectMapper json;
    private final Map<String, Party> parties = new ConcurrentHashMap<>();
    private final Map<String, Party> byUser = new ConcurrentHashMap<>();
    private final RateLimiter creates = new RateLimiter(12, 60_000);
    private final Random random = new Random();
    private final ExecutorService recorder = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "competition-save");
        t.setDaemon(true);
        return t;
    });
    private Consumer<String> activityChanged = id -> { };

    public PartyHub(OnlinePlayers online, RoomService rooms, RaceHub races, CircuitCatalog circuits, RaceCatalog raceCatalog,
                    CompetitionRepository history, ObjectMapper json) {
        this.online = online;
        this.rooms = rooms;
        this.races = races;
        this.circuits = circuits;
        this.classes = raceCatalog.classes();
        this.history = history;
        this.json = json;
    }

    void onActivity(Consumer<String> listener) { activityChanged = listener; }

    Party of(String userId) { return byUser.get(userId); }

    /** O que os amigos veem: lobby-race, lobby-drift, race, drift ou null. */
    String activity(String userId) {
        Party p = byUser.get(userId);
        return p == null ? null : p.running() ? p.kind : "lobby-" + p.kind;
    }

    // ------------------------------------------------------------------ mensagens
    boolean handle(Player p, String type, JsonNode m) {
        if (!type.startsWith("party_")) return false;
        if ("party_create".equals(type)) {
            create(p, m.path("kind").asText(), m);
            return true;
        }
        Party party = byUser.get(p.userId());
        if (party == null) {
            p.send(obj("party_gone").put("reason", "none").toString());
            return true;
        }
        synchronized (party) {
            Member me = party.members.get(p.userId());
            if (me == null) return true;
            boolean host = p.userId().equals(party.hostId);
            switch (type) {
                case "party_ready" -> ready(party, me, p, m.path("ready").asBoolean());
                case "party_loaded" -> loaded(party, me, p);
                case "party_leave" -> remove(party, me, null);
                case "party_get" -> p.send(message(party).toString());
                case "party_set" -> { requireHost(host); requireLobby(party); set(party, m); }
                case "party_start" -> { requireHost(host); requireLobby(party); start(party); }
                case "party_end" -> { requireHost(host); cancelRun(party); }
                case "party_close" -> { requireHost(host); close(party, p.username() + " encerrou a competição."); }
                case "party_kick" -> {
                    requireHost(host);
                    Member out = party.members.get(m.path("user").asText());
                    if (out != null && out != me) remove(party, out, "O anfitrião removeu você da competição.");
                }
                default -> { }
            }
        }
        return true;
    }

    private void create(Player p, String kind, JsonNode settings) {
        if (!Party.RACE.equals(kind) && !Party.DRIFT.equals(kind)) throw error("party_kind", "Modalidade desconhecida.");
        if (!creates.allow(p.userId())) throw error("party_rate", "Espere um pouco para criar outra competição.");
        if (byUser.containsKey(p.userId())) throw error("party_busy", "Você já está numa competição. Saia dela antes de criar outra.");
        Circuit first = circuits.all().stream().filter(c -> kind.equals(Party.RACE) ? c.race() : c.drift()).findFirst().orElseThrow();
        Party party = new Party(UUID.randomUUID().toString().substring(0, 13), kind, first, now());
        party.hostId = p.userId();
        synchronized (party) {
            Member me = new Member(p);
            car(me, p);
            party.members.put(p.userId(), me);
            if (byUser.putIfAbsent(p.userId(), party) != null) throw error("party_busy", "Você já está numa competição.");
            parties.put(party.id, party);
            set(party, settings);
        }
        activityChanged.accept(p.userId());
    }

    /** Regras: o que vier fora dos limites é recusado ou ajustado aqui, nunca aceito como veio. */
    private void set(Party party, JsonNode m) {
        if (m.hasNonNull("track")) {
            Circuit c = circuits.find(m.path("track").asText()).orElseThrow(() -> error("party_track", "Pista desconhecida."));
            if (party.race() ? !c.race() : !c.drift()) throw error("party_track", "Essa pista não serve para esta modalidade.");
            party.circuit = c;
            if (!m.hasNonNull("laps")) party.laps = c.laps();
        }
        if (m.hasNonNull("max")) party.maxPlayers = Math.max(Math.max(Party.MIN_PLAYERS, party.members.size()), Math.min(Party.MAX_PLAYERS, m.path("max").asInt()));
        if (m.hasNonNull("laps")) party.laps = Math.max(1, Math.min(CircuitCatalog.MAX_LAPS, m.path("laps").asInt(3)));
        if (!party.circuit.closed()) party.laps = 1;
        if (m.hasNonNull("attack")) party.attack = m.path("attack").asBoolean();
        if (!party.circuit.closed()) party.attack = false;      // arrancada não tem volta
        if (m.hasNonNull("maxClass")) party.maxClass = Math.max(-1, Math.min(classes.rankOf(999) - 1, m.path("maxClass").asInt(-1)));
        if (m.hasNonNull("rounds")) party.rounds = Math.max(1, Math.min(10, m.path("rounds").asInt(3)));
        if (m.hasNonNull("seconds")) {
            int want = m.path("seconds").asInt(90), best = ROUND_SECONDS[0];
            for (int s : ROUND_SECONDS) if (Math.abs(s - want) < Math.abs(best - want)) best = s;
            party.roundSeconds = best;
        }
        if (m.hasNonNull("solo")) party.solo = m.path("solo").asBoolean();
        if (m.hasNonNull("criterion") && CRITERIA.contains(m.path("criterion").asText())) party.criterion = m.path("criterion").asText();
        for (Member x : party.members.values()) x.ready = false;   // mudou a regra: todos confirmam de novo
        broadcast(party);
    }

    private void ready(Party party, Member me, Player p, boolean ready) {
        if (party.phase != Phase.LOBBY) return;
        car(me, p);
        if (ready) checkCar(p);
        if (ready) checkClass(party, me);
        me.ready = ready;
        broadcast(party);
    }

    private void checkCar(Player p) {
        if (p.motorcycle()) throw error("party_car", "As disputas são só de carro: troque a moto na garagem.");
    }

    private void checkClass(Party party, Member x) {
        if (party.race() && party.maxClass >= 0 && x.rank > party.maxClass)
            throw error("party_class", "O carro de " + x.name + " é classe " + x.classId + ", e o limite aqui é " + classes.classId(party.maxClass) + ".");
    }

    private void car(Member me, Player p) {
        if (p.look() == null) return;
        me.carId = p.look().carId();
        me.note = classes.note(p.look());
        me.rank = classes.rankOf(me.note);
        me.classId = classes.classOf(me.note);
    }

    /** Trocou de carro ou mexeu nele: na preparação o lobby mostra o novo e pede para confirmar de novo. */
    void lookChanged(Player p) {
        Party party = byUser.get(p.userId());
        if (party == null) return;
        synchronized (party) {
            Member me = party.members.get(p.userId());
            if (me == null || party.running()) return;
            String before = me.carId + me.note;
            car(me, p);
            if (!before.equals(me.carId + me.note)) me.ready = false;
            broadcast(party);
        }
    }

    // ------------------------------------------------------------------ entrar e sair
    void checkInvite(Party party, Player guest) {
        synchronized (party) {
            if (party.members.containsKey(guest.userId())) throw error("invite_here", guest.username() + " já está na competição.");
            if (party.running()) throw error("party_running", "Espere a disputa terminar para convidar mais gente.");
            if (party.members.size() >= party.maxPlayers) throw error("party_full", "A competição está cheia.");
        }
        if (byUser.containsKey(guest.userId())) throw error("invite_busy", guest.username() + " já está em outra competição.");
    }

    /** Entrada por convite (o SocialHub já conferiu o convite e a amizade). */
    void join(Party party, Player p, Predicate<String> blocked) {
        synchronized (party) {
            if (parties.get(party.id) != party) throw error("party_closed", "Essa competição já foi encerrada.");
            if (party.running()) throw error("party_running", "A disputa já começou.");
            if (party.members.size() >= party.maxPlayers) throw error("party_full", "A competição encheu.");
            if (party.members.keySet().stream().anyMatch(blocked)) throw error("party_unavailable", "Você não pode entrar nessa competição.");
            if (byUser.putIfAbsent(p.userId(), party) != null) throw error("party_busy", "Saia da competição em que você está antes de entrar em outra.");
            Member me = new Member(p);
            car(me, p);
            party.members.put(p.userId(), me);
            if (party.room != null) party.room.allow(p.userId());
            broadcast(party);
        }
        activityChanged.accept(p.userId());
    }

    /** reason null: saiu porque quis. */
    private void remove(Party party, Member who, String reason) {
        party.members.remove(who.userId);
        byUser.remove(who.userId, party);
        Player p = online.get(who.userId);
        if (p != null) p.send(obj("party_gone").put("reason", reason == null ? "left" : "removed").put("message", reason).toString());
        if (party.room != null) {
            party.room.disallow(who.userId);
            if (p != null && reason != null && p.room() == party.room) online.evict(p);
            else if (p != null && p.room() == party.room && party.running() && party.race()) races.of(party.room).leave(p);
        }
        activityChanged.accept(who.userId);
        if (party.members.isEmpty()) {
            parties.remove(party.id);
            return;
        }
        if (who.userId.equals(party.hostId)) {          // o anfitrião saiu: passa para quem está há mais tempo (e conectado)
            party.hostId = party.members.values().stream().filter(x -> x.awaySince == 0).findFirst()
                    .orElse(party.members.values().iterator().next()).userId;
        }
        broadcast(party);
    }

    private void close(Party party, String message) {
        if (party.running() && party.race() && party.room != null) races.of(party.room).cancelFriends();
        parties.remove(party.id);
        String text = obj("party_gone").put("reason", "closed").put("message", message).toString();
        for (Member x : List.copyOf(party.members.values())) {
            byUser.remove(x.userId, party);
            if (!x.userId.equals(party.hostId)) online.send(x.userId, text);
            else online.send(x.userId, obj("party_gone").put("reason", "left").toString());
            activityChanged.accept(x.userId);
        }
        party.members.clear();
    }

    void connected(Player p) {
        Party party = byUser.get(p.userId());
        if (party == null) return;
        synchronized (party) {
            Member me = party.members.get(p.userId());
            if (me == null) return;
            me.awaySince = 0;
            broadcast(party);
        }
    }

    /** Está disputando agora (corrida ou drift em andamento, e ainda dentro)? */
    boolean competing(String userId) {
        Party party = byUser.get(userId);
        if (party == null) return false;
        synchronized (party) {
            Member me = party.members.get(userId);
            return me != null && party.running() && me.playing && me.out == null;
        }
    }

    void disconnected(Player p) {
        Party party = byUser.get(p.userId());
        if (party == null) return;
        synchronized (party) {
            Member me = party.members.get(p.userId());
            if (me == null) return;
            me.awaySince = now();
            me.ready = false;
            broadcast(party);
        }
    }

    /** Saiu da sala da competição por vontade própria (menu, outra sala) no meio da disputa. */
    void leftRoom(Player p, Room room, boolean lost) {
        Party party = byUser.get(p.userId());
        if (party == null || lost) return;
        synchronized (party) {
            Member me = party.members.get(p.userId());
            if (me != null && party.room == room && party.running() && me.out == null && (me.loaded || me.playing)) {
                me.out = "Saiu da pista.";
                broadcast(party);
            }
        }
    }

    // ------------------------------------------------------------------ início
    private void start(Party party) {
        List<Member> here = party.members.values().stream().filter(x -> x.awaySince == 0).toList();
        if (here.size() < Party.MIN_PLAYERS) throw error("party_alone", "Chame pelo menos um amigo para começar.");
        for (Member x : here) {
            Player p = online.get(x.userId);
            if (p != null) car(x, p);
            if (p != null && p.motorcycle()) throw error("party_car", x.name + " está de moto: as disputas são só de carro.");
            checkClass(party, x);
            if (!x.ready && !x.userId.equals(party.hostId)) throw error("party_wait", x.name + " ainda não está pronto.");
        }
        Circuit c = party.circuit;
        // a mesma sala serve enquanto a pista for do mesmo mapa (revanche); senão, abre outra
        if (party.room == null || !party.room.map().equals(c.map()) || !rooms.alive(party.room))
            party.room = rooms.createForGuests(party.hostId, (party.race() ? "Corrida: " : "Drift: ") + c.name(), c.map(), Party.MAX_PLAYERS);
        for (Member x : party.members.values()) {
            party.room.allow(x.userId);
            x.clearRun();
            x.playing = x.awaySince == 0;
        }
        party.raceRows = null;
        party.results = null;
        party.round = 0;
        party.turn = 0;
        party.phase = Phase.LOADING;
        party.deadline = now() + LOAD_MS;
        broadcast(party);
        activity(party);
    }

    /** O jogo dele chegou à pista. Só vale se o servidor também o vê lá. */
    private void loaded(Party party, Member me, Player p) {
        if (!party.running() || party.room == null || p.room() != party.room || !party.circuit.map().equals(p.map())) return;
        me.loaded = true;
        if (party.phase == Phase.LOADING && everyoneLoaded(party)) go(party);
        else broadcast(party);
    }

    private static boolean everyoneLoaded(Party party) {
        return party.members.values().stream().filter(x -> x.playing).allMatch(x -> x.loaded);
    }

    /** Todos chegaram (ou o prazo acabou): largada. Quem não carregou a tempo fica fora desta. */
    private void go(Party party) {
        for (Member x : party.members.values()) {
            if (!x.playing || x.loaded) continue;
            x.playing = false;
            x.out = "Não chegou a tempo.";
        }
        List<Player> grid = new ArrayList<>();
        for (Member x : party.members.values()) {
            Player p = online.get(x.userId);
            if (x.playing && p != null && p.room() == party.room) grid.add(p);
            else x.playing = false;
        }
        if (grid.isEmpty()) {
            toLobby(party);
            return;
        }
        if (party.race()) {
            Collections.shuffle(grid, random);
            party.phase = Phase.RUN;
            party.goAt = races.of(party.room).startFriends(party.circuit.toRace(party.laps), grid, party.hostId, party.attack, rows -> party.raceRows = rows);
            broadcast(party);
            return;
        }
        party.order.clear();
        for (Player p : grid) party.order.add(p.userId());
        Collections.shuffle(party.order, random);
        party.round = 1;
        party.turn = 0;
        startRound(party);
    }

    // ------------------------------------------------------------------ drift
    private static List<Member> active(Party party) {
        if (!party.solo) return party.members.values().stream().filter(x -> x.playing && x.out == null).toList();
        Member x = party.turn < party.order.size() ? party.members.get(party.order.get(party.turn)) : null;
        return x == null || x.out != null ? List.of() : List.of(x);
    }

    private void startRound(Party party) {
        while (party.solo && party.turn < party.order.size() && (active(party).isEmpty() || active(party).get(0).awaySince > 0)) {
            Member absent = party.members.get(party.order.get(party.turn));   // ausente na vez dele: rodada zerada
            if (absent != null) absent.rounds.add(0L);
            party.turn++;
        }
        if (party.solo && party.turn >= party.order.size()) {
            next(party);
            return;
        }
        for (Member x : active(party)) x.judge = new DriftJudge();
        party.phase = Phase.RUN;
        party.goAt = now() + COUNTDOWN_MS;
        party.endAt = party.goAt + party.roundSeconds * 1000L;
        broadcast(party);
    }

    /** Estado do carro (12 por segundo): só quem está na vez, dirigindo, na pista e dentro do tempo. */
    void onState(Player p) {
        Party party = byUser.get(p.userId());
        if (party == null || party.phase != Phase.RUN || party.race()) return;
        synchronized (party) {
            Member me = party.members.get(p.userId());
            long now = now();
            double[] s = p.stateValues();
            if (me == null || me.judge == null || party.phase != Phase.RUN || now < party.goAt || now > party.endAt || p.room() != party.room
                    || !party.circuit.map().equals(p.map()) || (p.stateFlags() & ON_FOOT) != 0 || s == null || s.length < 5) return;
            me.judge.update(s[0], s[1], s[2], s[3], s[4], now);
        }
    }

    private void endRound(Party party) {
        for (Member x : party.members.values()) {
            if (x.judge == null) continue;
            x.judge.bank();
            x.rounds.add(x.judge.total());
            x.best = Math.max(x.best, x.judge.best());
            x.judge = null;
        }
        party.phase = Phase.BREAK;
        party.endAt = now() + BREAK_MS;
        broadcast(party);
    }

    private void next(Party party) {
        if (party.solo && ++party.turn < party.order.size()) {
            startRound(party);
            return;
        }
        party.turn = 0;
        boolean anyone = party.members.values().stream().anyMatch(x -> x.playing && x.out == null);
        if (++party.round > party.rounds || !anyone) finishDrift(party);
        else startRound(party);
    }

    private static long score(Party party, Member x) {
        return switch (party.criterion) {
            case "drift" -> Math.max(x.best, x.judge == null ? 0 : x.judge.best());
            case "rodada" -> Math.max(x.rounds.stream().mapToLong(v -> v).max().orElse(0), x.judge == null ? 0 : x.judge.total());
            default -> x.rounds.stream().mapToLong(v -> v).sum() + (x.judge == null ? 0 : x.judge.total());
        };
    }

    private void finishDrift(Party party) {
        List<Member> list = new ArrayList<>(party.members.values().stream().filter(x -> x.playing).toList());
        list.sort(Comparator.comparingLong((Member x) -> -score(party, x)).thenComparingLong(x -> -x.best));
        List<Competition.Row> rows = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            Member x = list.get(i);
            long pts = score(party, x);
            boolean tie = i > 0 && pts == rows.get(i - 1).score() && x.best == rows.get(i - 1).best();
            rows.add(new Competition.Row(x.userId, x.playerId, x.name, x.carId, tie ? rows.get(i - 1).place() : i + 1, null, null, pts, x.best, x.out));
        }
        finish(party, rows);
    }

    // ------------------------------------------------------------------ corrida
    private void finishRace(Party party, List<RoomRace.FriendRow> done) {
        Comparator<RoomRace.FriendRow> order = party.attack
                ? Comparator.comparingLong(r -> r.bestLap() > 0 ? r.bestLap() : Long.MAX_VALUE)
                : Comparator.comparingLong(r -> r.ms() >= 0 ? r.ms() : Long.MAX_VALUE);
        List<Competition.Row> rows = new ArrayList<>();
        int place = 1;
        for (RoomRace.FriendRow r : done.stream().sorted(order.thenComparingInt(r -> -r.cp())).toList()) {
            boolean counts = party.attack ? r.bestLap() > 0 : r.ms() >= 0;
            Member x = party.members.get(r.userId());
            rows.add(new Competition.Row(r.userId(), x == null ? null : x.playerId, r.name(), r.carId(), counts ? place++ : 0,
                    r.ms() >= 0 ? r.ms() : null, r.bestLap() > 0 ? r.bestLap() : null, null, null, r.out()));
        }
        finish(party, rows);
    }

    private void finish(Party party, List<Competition.Row> rows) {
        party.results = rows;
        party.resultMode = party.mode();
        party.resultTrack = party.circuit.id();
        toLobby(party);
        if (rows.size() < Party.MIN_PLAYERS) return;          // sozinho não é disputa: não entra no histórico
        Competition record = new Competition(party.kind, party.circuit.id(), party.mode(), party.hostId, rows, Instant.now());
        recorder.execute(() -> {
            try {
                history.save(record);
            } catch (RuntimeException e) {
                org.slf4j.LoggerFactory.getLogger(PartyHub.class).warn("Resultado de competição não gravado", e);
            }
        });
    }

    /** De volta à preparação, na mesma pista: dá para pedir revanche, trocar as regras ou sair. */
    private void toLobby(Party party) {
        party.phase = Phase.LOBBY;
        party.round = 0;
        party.goAt = party.endAt = party.deadline = 0;
        for (Member x : party.members.values()) x.ready = false;
        broadcast(party);
        activity(party);
    }

    /** O anfitrião encerra a disputa em andamento: ninguém ganha e nada é gravado. */
    private void cancelRun(Party party) {
        if (!party.running()) return;
        if (party.race() && party.phase == Phase.RUN) races.of(party.room).cancelFriends();
        party.raceRows = null;
        party.results = null;
        for (Member x : party.members.values()) x.clearRun();
        toLobby(party);
    }

    // ------------------------------------------------------------------ relógio
    @Scheduled(fixedDelay = 500)
    public void tick() {
        for (Party party : parties.values()) {
            try {
                synchronized (party) { tick(party, now()); }
            } catch (RuntimeException e) {                 // uma competição com problema não para o relógio das outras
                org.slf4j.LoggerFactory.getLogger(PartyHub.class).error("Competição {}", party.id, e);
            }
        }
    }

    private void tick(Party party, long now) {
        for (Member x : List.copyOf(party.members.values())) {
            if (x.awaySince > 0 && now - x.awaySince > (party.running() ? AWAY_RUN_MS : AWAY_LOBBY_MS)) remove(party, x, "Você ficou sem conexão tempo demais.");
        }
        if (party.members.isEmpty()) return;
        switch (party.phase) {
            case LOADING -> { if (now > party.deadline || everyoneLoaded(party)) go(party); }
            case RUN -> {
                if (party.race()) {
                    List<RoomRace.FriendRow> rows = party.raceRows;
                    party.raceRows = null;
                    if (rows != null) finishRace(party, rows);
                } else if (now >= party.endAt || active(party).isEmpty()) endRound(party);
                else if (now >= party.goAt) scores(party);
            }
            case BREAK -> { if (now >= party.endAt) next(party); }
            default -> { }
        }
    }

    // ------------------------------------------------------------------ mensagens
    /** Placar ao vivo do drift: 2 vezes por segundo, só enquanto a rodada vale. */
    private void scores(Party party) {
        ObjectNode m = obj("party_scores").put("id", party.id);
        ArrayNode list = m.putArray("scores");
        for (Member x : party.members.values()) {
            if (!x.playing) continue;
            ObjectNode o = list.addObject().put("user", x.userId).put("score", score(party, x)).put("best", Math.max(x.best, x.judge == null ? 0 : x.judge.best()));
            if (x.judge != null) o.put("round", x.judge.total()).put("live", x.judge.live()).put("combo", x.judge.combo());
        }
        send(party, m.toString());
    }

    private void broadcast(Party party) { send(party, message(party).toString()); }

    private void send(Party party, String text) { for (String id : party.members.keySet()) online.send(id, text); }

    private void activity(Party party) { for (String id : party.members.keySet()) activityChanged.accept(id); }

    ObjectNode summary(Party party) {
        synchronized (party) {
            return json.createObjectNode().put("kind", party.kind).put("track", party.circuit.id()).put("map", party.circuit.map())
                    .put("players", party.members.size()).put("max", party.maxPlayers).put("laps", party.laps).put("attack", party.attack)
                    .put("rounds", party.rounds).put("seconds", party.roundSeconds);
        }
    }

    private ObjectNode message(Party party) {
        ObjectNode m = obj("party").put("time", now()), o = m.putObject("party");
        o.put("id", party.id).put("kind", party.kind).put("host", party.hostId).put("phase", party.phase.name().toLowerCase())
                .put("track", party.circuit.id()).put("map", party.circuit.map()).put("max", party.maxPlayers);
        ObjectNode s = o.putObject("rules");
        if (party.race()) s.put("laps", party.laps).put("attack", party.attack).put("maxClass", party.maxClass);
        else s.put("rounds", party.rounds).put("seconds", party.roundSeconds).put("solo", party.solo).put("criterion", party.criterion);
        if (party.running()) {
            o.put("room", party.room.id()).put("goAt", party.goAt).put("endAt", party.endAt).put("deadline", party.deadline);
            if (!party.race()) {
                o.put("round", party.round);
                if (party.solo && party.turn < party.order.size()) o.put("turn", party.order.get(party.turn));
            }
        }
        ArrayNode list = o.putArray("members");
        int slot = 0;
        for (Member x : party.members.values()) {
            ObjectNode n = list.addObject().put("user", x.userId).put("playerId", x.playerId).put("name", x.name).put("carId", x.carId)
                    .put("class", x.classId).put("note", x.note)
                    .put("state", x.awaySince > 0 ? "desconectado" : x.ready || x.userId.equals(party.hostId) ? "pronto" : "aguardando");
            if (party.running()) {
                n.put("loaded", x.loaded).put("playing", x.playing).put("slot", slot++);
                if (x.out != null) n.put("out", x.out);
                if (!party.race()) {
                    n.put("score", score(party, x)).put("best", x.best);
                    n.set("rounds", json.valueToTree(x.rounds));
                }
            }
        }
        if (party.results != null) {
            ObjectNode r = o.putObject("results").put("track", party.resultTrack).put("mode", party.resultMode);
            ArrayNode rows = r.putArray("rows");
            for (Competition.Row x : party.results) {
                ObjectNode n = rows.addObject().put("user", x.userId()).put("name", x.name()).put("carId", x.carId()).put("place", x.place());
                if (x.ms() != null) n.put("ms", x.ms());
                if (x.bestLap() != null) n.put("bestLap", x.bestLap());
                if (x.score() != null) n.put("score", x.score()).put("best", x.best());
                if (x.out() != null) n.put("out", x.out());
                Member mem = party.members.get(x.userId());
                if (mem != null && !party.race()) n.set("rounds", json.valueToTree(mem.rounds));
            }
        }
        return m;
    }

    private static void requireHost(boolean host) { if (!host) throw error("party_host", "Só o anfitrião pode fazer isso."); }
    private static void requireLobby(Party party) { if (party.running()) throw error("party_running", "Espere a disputa terminar."); }
    private static ApiException error(String code, String message) { return ApiException.badRequest(code, message); }
    private static long now() { return System.currentTimeMillis(); }
    private ObjectNode obj(String type) { return json.createObjectNode().put("t", type); }
}
