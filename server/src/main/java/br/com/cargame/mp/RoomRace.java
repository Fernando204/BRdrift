package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.config.GameProperties;
import br.com.cargame.race.CarClasses;
import br.com.cargame.race.RaceCatalog;
import br.com.cargame.race.RaceService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import java.util.function.LongSupplier;
import java.util.function.Predicate;

/**
 * Corridas de rua de uma sala: o estado compartilhado e autoritativo. Alguém chega de carro à largada de um percurso e
 * abre a corrida; durante a espera (lobby) os outros jogadores da sala que estão no mesmo mapa entram pela largada;
 * depois todos vão para o grid, o servidor sorteia as vagas e os pilotos NPC que completam o grid (carro, cor, nome e o
 * tempo exato de chegada de cada um: um múltiplo do tempo de referência da classe) e marca a hora do "VAI".
 *
 * Classes (CarClasses): quem abre a corrida define a classe dela, pela nota do carro com o que está instalado. Carros de
 * classe maior não entram; os de classe menor podem. Time attack e drift não têm classe (a medalha é de cada um).
 *
 * Os clientes desenham os NPCs pelo mesmo tempo, então todos os veem no mesmo lugar.
 *
 * O servidor mede a corrida de cada jogador pelos estados do carro que ele já recebe: checkpoints em ordem, tempo de
 * chegada pelo relógio do servidor, velocidade possível entre checkpoints e tempo mínimo para o carro; e só então paga
 * o prêmio do 1º, 2º e 3º lugares (uma vez por corrida, pelo RaceService).
 *
 * Quem perde a conexão continua na corrida: a vaga espera awaySeconds. O jogo dele segue correndo e, ao voltar, manda o
 * tempo dos checkpoints que passou sem conexão (race_resume). Esses tempos só valem logo depois de uma falha de sinal,
 * nunca antes do último estado recebido, e passam pelos mesmos limites de velocidade e de tempo mínimo.
 *
 * Mensagens para os clientes (campo "t"): race_world, race_event, race_event_del, race_cp, race_finish, race_out,
 * race_away, race_result, race_end, race_error.
 */
public class RoomRace {
    static final int SLOTS = 6;
    private static final int ON_FOOT = 128;
    private static final double MAX_DRIFT_RATE = 3500;  // pontos de drift por segundo (o mesmo teto de game.economy)
    private static final long SCORE_WAIT_MS = 8_000;    // desafio de drift: espera pelos pontos depois da chegada
    private static final long SILENCE_MS = 10_000;      // sem nenhum estado por este tempo: caiu, mesmo com o WebSocket aberto
    private static final long GAP_MS = 1_500;           // falha de sinal: os estados seguintes chegam atrasados, em bloco
    private static final long CLAIM_MS = 12_000;        // depois da falha, prazo para o jogo mandar os tempos que faltam
    private static final long CLAIM_SLACK_MS = 2_000;
    private static final long MISSED_KEPT_MS = 300_000; // resultados guardados para quem está sem conexão
    private static final long END_DELAY_MS = 8_000;   // depois do último NPC (para quem assiste ver a chegada)
    private static final String[] NPC_NAMES = {
        "Juninho", "Rafa Turbo", "Dudu", "Tiago Neves", "Bia Rocha", "Léo Grau", "Marcão", "Fernandinha", "Kadu",
        "Vini Rodas", "Gabi Lima", "Pedrão", "Carol Nitro", "Zeca", "Nando", "Paulinha", "Caio Escape", "Duda",
    };
    private static final String[] NPC_COLORS = {
        "#d62828", "#1d3557", "#f4a261", "#2a9d8f", "#e9c46a", "#264653", "#f1faee", "#111111", "#6a4c93",
        "#ff7b00", "#3a86ff", "#8ac926", "#c0c0c0", "#7b2cbf",
    };

    enum Phase { LOBBY, RUN }

    static final class Entrant {
        final String id, name;
        String carId;
        int note;                                       // nota do carro ao entrar (classe)
        int slot = -1, cp, place;
        long lastCpAt, finishMs = -1, onFootSince, finishAt, score = -1;
        long seenAt, activeAt;                          // último estado recebido; volta da última queda
        long awaySince;                                 // sem conexão desde (0: presente)
        long bestLap, lapFrom;                          // corrida entre amigos: melhor volta (ms) e início da volta atual
        long gapFrom, gapAt;                            // última falha de sinal: de quando a quando
        long prevCpAt;                                  // checkpoint anterior ao último
        String out;
        boolean valid = true, awaitScore, settled;

        Entrant(String id, String name, String carId, int note) {
            this.id = id;
            this.name = name;
            this.carId = carId;
            this.note = note;
        }

        boolean done() { return finishMs >= 0 || out != null; }

        /** Voltou a dar sinal: abre o prazo para mandar os tempos da falha. */
        void back(long now) {
            gapFrom = seenAt;
            gapAt = activeAt = seenAt = now;
            awaySince = onFootSince = 0;
        }
    }

    static final class Npc {
        int slot;
        String name, carId, color;
        long finishMs;
    }

    static final class Event {
        String id, hostId;
        RaceCatalog.Race race;
        Phase phase = Phase.LOBBY;
        long startsAt, goAt, endAt, hardLimit;
        int seed, rank;                                 // rank: classe da corrida (0 = D)
        long parMs;
        boolean attack;                                 // entre amigos: vale a melhor volta
        Consumer<List<FriendRow>> onEnd;                // entre amigos: quem recebe o resultado (PartyHub)
        final Map<String, Entrant> entrants = new LinkedHashMap<>();
        final List<Npc> npcs = new ArrayList<>();
        final List<String> everyone = new ArrayList<>();   // quem participou (recebe o resultado final)
    }

    /** Resultado de um piloto numa corrida entre amigos; ms ou bestLap ausentes: -1 e 0. */
    public record FriendRow(String userId, String name, String carId, long ms, long bestLap, int cp, String out) {}

    private static final long FRIENDS_LAST_MS = 60_000;     // depois que o primeiro chega, os outros têm pelo menos isto

    private final Room room;
    private final ObjectMapper json;
    private final RaceCatalog catalog;
    private final RaceService service;
    private final GameProperties.Race cfg;
    private final Executor settler;
    private final LongSupplier clock;
    private final Random random;
    private final Predicate<String> busy;     // jogador ocupado em outra coisa (corrida de táxi)

    private final Map<String, Event> events = new LinkedHashMap<>();   // por percurso: um evento de cada vez
    private final Map<String, Event> byPlayer = new HashMap<>();
    private final Map<String, Missed> missed = new HashMap<>();        // por jogador sem conexão

    private static final class Missed {
        final long since;
        final List<String> messages = new ArrayList<>();

        Missed(long since) { this.since = since; }
    }

    public RoomRace(Room room, ObjectMapper json, RaceCatalog catalog, RaceService service, GameProperties.Race cfg,
                    Executor settler, LongSupplier clock, Random random, Predicate<String> busy) {
        this.room = room;
        this.json = json;
        this.catalog = catalog;
        this.service = service;
        this.cfg = cfg;
        this.settler = settler;
        this.clock = clock;
        this.random = random;
        this.busy = busy;
    }

    // ------------------------------------------------------------------ consulta
    public synchronized boolean inRace(String userId) { return byPlayer.containsKey(userId); }
    public synchronized int eventCount() { return events.size(); }
    synchronized Event event(String raceId) { return events.get(raceId); }
    /** Ninguém na sala, nenhuma corrida e nenhum resultado guardado. */
    synchronized boolean idle() { return room.size() == 0 && events.isEmpty() && missed.isEmpty(); }

    /** O que um jogador que entra na sala precisa ver: as corridas abertas e as em andamento (com os NPCs). */
    public synchronized ObjectNode world() {
        ObjectNode out = obj("race_world");
        ArrayNode list = out.putArray("events");
        for (Event e : events.values()) list.add(eventJson(e));
        out.put("time", clock.getAsLong());
        return out;
    }

    // ------------------------------------------------------------------ ações dos jogadores
    /** Abre a corrida do percurso (ou entra nela, se já está aberta): de carro, perto da linha de largada. */
    public synchronized void open(Player p, String raceId) {
        RaceCatalog.Race race = catalog.find(raceId).orElseThrow(() -> ApiException.badRequest("race_unknown", "Corrida desconhecida."));
        String id = p.userId();
        Event mine = byPlayer.get(id);
        if (mine != null) {
            if (mine.race == race && mine.phase == Phase.LOBBY) { sendTo(id, eventMsg(mine)); return; }
            throw ApiException.badRequest("race_busy", "Você já está em outra corrida.");
        }
        if (!race.map().equals(p.map())) throw ApiException.badRequest("race_map", "Essa corrida é em outra cidade.");
        if (busy.test(id)) throw ApiException.badRequest("race_taxi", "Termine a corrida de táxi antes de correr.");
        double[] s = p.stateValues();
        if (s == null || s.length < 2 || (p.stateFlags() & ON_FOOT) != 0)
            throw ApiException.badRequest("race_car", "Entre no carro para correr.");
        if (p.motorcycle()) throw ApiException.badRequest("race_car", "As corridas são só de carro.");
        if (Math.hypot(s[0] - race.start()[0], s[1] - race.start()[1]) > cfg.joinRadius())
            throw ApiException.badRequest("race_far", "Vá até a linha de largada para entrar.");
        CarClasses classes = catalog.classes();
        int note = classes.note(p.look());
        Event e = events.get(raceId);
        long now = clock.getAsLong();
        if (e == null) {
            e = new Event();
            e.id = UUID.randomUUID().toString().substring(0, 13);
            e.race = race;
            e.hostId = id;
            e.rank = classes.rankOf(note);
            e.startsAt = now + cfg.lobbySeconds() * 1000L;
            events.put(raceId, e);
        } else if (e.phase != Phase.LOBBY) {
            throw ApiException.badRequest("race_running", "Essa corrida já começou: espere ela terminar.");
        } else if (e.entrants.size() >= Math.min(SLOTS, cfg.maxPlayers())) {
            throw ApiException.badRequest("race_full", "O grid está completo.");
        } else if (race.npcs() && classes.rankOf(note) > e.rank) {
            throw ApiException.badRequest("race_class", "Corrida classe " + classes.classId(e.rank) + ": seu carro é classe "
                    + classes.classOf(note) + ". Venha com um carro até a classe " + classes.classId(e.rank) + " ou espere a próxima.");
        }
        e.entrants.put(id, new Entrant(id, p.username(), carOf(p), note));
        byPlayer.put(id, e);
        broadcast(eventMsg(e));
    }

    /** Quem abriu a corrida larga antes do fim da espera (todo mundo já chegou). */
    public synchronized void go(Player p) {
        Event e = byPlayer.get(p.userId());
        if (e == null || e.phase != Phase.LOBBY) throw ApiException.badRequest("race_none", "Você não está esperando uma largada.");
        if (!p.userId().equals(e.hostId)) throw ApiException.badRequest("race_host", "Só quem abriu a corrida pode largar antes.");
        start(e);
    }

    /** Sai da espera ou abandona a corrida. */
    public synchronized void leave(Player p) {
        drop(p.userId(), "Abandonou a corrida.");
    }

    // ------------------------------------------------------------------ largada
    private void start(Event e) {
        recheckClasses(e);
        long now = clock.getAsLong();
        e.phase = Phase.RUN;
        e.goAt = now + cfg.countdownMs();
        e.seed = random.nextInt(Integer.MAX_VALUE);
        Random r = new Random(e.seed);
        List<Entrant> list = new ArrayList<>(e.entrants.values());
        RaceCatalog.Race race = e.race;
        CarClasses classes = catalog.classes();
        // ritmo dos rivais: do carro mais rápido ao mais lento do grid, para todo mundo ter com quem disputar
        double[] pars = list.stream().mapToDouble(x -> classes.rivalPar(race, x.carId, x.note)).sorted().toArray();
        double par = pars.length == 0 ? race.parFor(null) : pars[0], slowest = pars.length == 0 ? par : pars[pars.length - 1];
        e.parMs = Math.round(par * 1000);
        List<Integer> slots = new ArrayList<>();
        for (int i = 0; i < SLOTS; i++) slots.add(i);
        Collections.shuffle(slots, r);
        for (int i = 0; i < list.size(); i++) {
            Entrant en = list.get(i);
            en.slot = slots.get(i);
            en.lastCpAt = en.prevCpAt = e.goAt;
            en.seenAt = e.goAt;
            e.everyone.add(en.id);
        }
        int count = race.npcs() ? SLOTS - list.size() : 0;          // time attack e drift: só os jogadores
        List<String> names = new ArrayList<>(List.of(NPC_NAMES));
        Collections.shuffle(names, r);
        List<String> cars = classes.rivalCars(e.rank);
        long lastNpc = 0;
        for (int j = 0; j < count; j++) {
            Npc n = new Npc();
            n.slot = slots.get(list.size() + j);
            n.name = names.get(j % names.size());
            n.carId = cars.get(r.nextInt(cars.size()));
            n.color = NPC_COLORS[r.nextInt(NPC_COLORS.length)];
            double frac = count == 1 ? r.nextDouble() : (j + 0.15 + 0.7 * r.nextDouble()) / count;
            n.finishMs = Math.round((par + (slowest - par) * frac) * 1000 * (cfg.npcPaceMin() + (cfg.npcPaceMax() - cfg.npcPaceMin()) * frac));
            lastNpc = Math.max(lastNpc, n.finishMs);
            e.npcs.add(n);
        }
        e.endAt = e.goAt + lastNpc + END_DELAY_MS;
        e.hardLimit = e.goAt + Math.max(Math.round(slowest * 2500), lastNpc + 120_000);
        broadcast(eventMsg(e));
    }

    /** Na largada, o carro pode não ser mais o da entrada (trocou ou preparou na espera): confere a classe de novo. */
    private void recheckClasses(Event e) {
        CarClasses classes = catalog.classes();
        for (Player p : room.players()) {
            Entrant en = e.entrants.get(p.userId());
            if (en == null || p.look() == null) continue;
            if (p.motorcycle()) {
                e.entrants.remove(en.id);
                byPlayer.remove(en.id, e);
                sendTo(en.id, obj("race_error").put("message", "As corridas são só de carro: você saiu do grid."));
                continue;
            }
            en.carId = carOf(p);
            en.note = classes.note(p.look());
        }
        if (!e.race.npcs()) return;
        Entrant host = e.entrants.get(e.hostId);
        if (host != null) e.rank = Math.max(e.rank, classes.rankOf(host.note));   // o anfitrião leva a corrida com ele
        for (Entrant en : new ArrayList<>(e.entrants.values())) {
            if (classes.rankOf(en.note) <= e.rank) continue;
            e.entrants.remove(en.id);
            byPlayer.remove(en.id, e);
            sendTo(en.id, obj("race_error").put("message", "Seu carro passou para a classe " + classes.classOf(en.note)
                    + ": fora da corrida classe " + classes.classId(e.rank) + "."));
        }
    }

    // ------------------------------------------------------------------ corridas entre amigos
    /**
     * Larga uma corrida entre amigos (PartyHub: a preparação já aconteceu lá). Mesma medição das corridas de rua, sem NPCs,
     * sem prêmio e sem recorde. Devolve a hora do "VAI"; onEnd recebe a classificação quando acabar.
     */
    synchronized long startFriends(RaceCatalog.Race race, List<Player> grid, String hostId, boolean attack, Consumer<List<FriendRow>> onEnd) {
        cancelFriends();
        for (Player p : grid) drop(p.userId(), "Entrou numa corrida entre amigos.");
        long now = clock.getAsLong();
        Event e = new Event();
        e.id = UUID.randomUUID().toString().substring(0, 13);
        e.race = race;
        e.hostId = hostId;
        e.attack = attack;
        e.onEnd = onEnd;
        e.phase = Phase.RUN;
        e.startsAt = now;
        e.goAt = now + cfg.countdownMs();
        double slowest = 0;
        for (Player p : grid) {
            Entrant en = new Entrant(p.userId(), p.username(), carOf(p), catalog.classes().note(p.look()));
            en.slot = e.entrants.size();
            en.lastCpAt = en.prevCpAt = en.seenAt = en.lapFrom = e.goAt;
            e.entrants.put(en.id, en);
            e.everyone.add(en.id);
            byPlayer.put(en.id, e);
            slowest = Math.max(slowest, race.parFor(en.carId));
        }
        e.parMs = Math.round(slowest * 1000);
        e.endAt = e.goAt;
        e.hardLimit = e.goAt + Math.max(180_000, Math.round(slowest * 4000));
        events.put(race.id(), e);
        broadcast(eventMsg(e));
        return e.goAt;
    }

    /** O anfitrião encerrou: a corrida some sem classificação. */
    synchronized void cancelFriends() {
        for (Event e : new ArrayList<>(events.values())) {
            if (!e.race.friends()) continue;
            e.onEnd = null;
            events.remove(e.race.id(), e);
            for (Entrant en : e.entrants.values()) byPlayer.remove(en.id, e);
            broadcast(obj("race_event_del").put("id", e.id).put("race", e.race.id()));
        }
    }

    // ------------------------------------------------------------------ medição
    /** Estado do carro (relayState): checkpoints em ordem, chegada e tempo a pé. */
    public synchronized void onState(Player p) {
        Event e = byPlayer.get(p.userId());
        if (e == null || e.phase != Phase.RUN) return;
        Entrant en = e.entrants.get(p.userId());
        long now = clock.getAsLong();
        if (en == null || en.done() || now < e.goAt) return;
        if (!e.race.map().equals(p.map())) return;      // voltou à sala e ainda não disse em que cidade está
        double[] s = p.stateValues();
        if (s == null || s.length < 2) return;
        if (en.awaySince > 0) {                         // o sinal voltou no mesmo WebSocket
            en.back(now);
            sendAway(e, en, false);
        } else if (now - en.seenAt > GAP_MS) {
            en.gapFrom = en.seenAt;
            en.gapAt = now;
        }
        en.seenAt = now;
        if ((p.stateFlags() & ON_FOOT) != 0) {
            if (en.onFootSince == 0) en.onFootSince = now;
            else if (now - en.onFootSince > cfg.onFootSeconds() * 1000L) out(e, en, "Saiu do carro.");
            return;
        }
        en.onFootSince = 0;
        double[][] cps = e.race.checkpoints();
        double[] cp = cps[en.cp % cps.length];
        if (Math.hypot(s[0] - cp[0], s[1] - cp[1]) > cp[2]) return;
        // estados atrasados chegam todos juntos: espera os tempos de verdade (race_resume) em vez de invalidar
        if (claiming(en, now) && speedTo(e, en, now) > cfg.maxCheckpointSpeed()) return;
        pass(e, en, now);
    }

    private static boolean claiming(Entrant en, long now) { return en.gapAt > 0 && now - en.gapAt <= CLAIM_MS; }

    /** m/s em linha reta do último checkpoint ao próximo, se ele fosse passado na hora `at`. */
    private static double speedTo(Event e, Entrant en, long at) { return speed(e, en.cp, en.lastCpAt, at); }

    private static double speed(Event e, int k, long from, long at) {
        double[][] cps = e.race.checkpoints();
        double[] cp = cps[k % cps.length], prev = k == 0 ? e.race.start() : cps[(k - 1) % cps.length];
        return Math.hypot(cp[0] - prev[0], cp[1] - prev[1]) / Math.max(0.05, (at - from) / 1000.0);
    }

    /** Passou pelo próximo checkpoint na hora `at`: confere a velocidade, avisa todos e, no último, chega. */
    private void pass(Event e, Entrant en, long at) {
        if (speedTo(e, en, at) > cfg.maxCheckpointSpeed()) {
            en.valid = false;
            out(e, en, "Corrida inválida: tempo impossível entre os checkpoints.");
            return;
        }
        en.cp++;
        en.prevCpAt = en.lastCpAt;
        en.lastCpAt = at;
        sendToEntrants(e, obj("race_cp").put("id", e.id).put("user", en.id).put("cp", en.cp).put("ms", at - e.goAt));
        if (en.cp % e.race.checkpoints().length == 0) {
            long lap = at - en.lapFrom;
            en.lapFrom = at;
            if (e.race.friends() && lap > 0 && (en.bestLap == 0 || lap < en.bestLap)) en.bestLap = lap;
        }
        if (en.cp >= e.race.totalCheckpoints()) finish(e, en, at);
    }

    /**
     * O jogo de quem ficou sem sinal manda os checkpoints que o servidor não viu: `times[i]` é o do
     * checkpoint `from + i` (ms desde a largada). Fora do prazo depois de uma falha, é ignorado: quem mede é o servidor.
     */
    public synchronized void resume(Player p, String eventId, int from, long[] times, long score) {
        Event e = events.values().stream().filter(x -> x.id.equals(eventId)).findFirst().orElse(null);
        Entrant en = e == null ? null : e.entrants.get(p.userId());
        if (en == null || e.phase != Phase.RUN || en.out != null) return;
        long now = clock.getAsLong();
        if (en.awaySince == 0 && !claiming(en, now) && now - en.seenAt > GAP_MS) {   // chegou antes do primeiro estado
            en.gapFrom = en.seenAt;
            en.gapAt = now;
        }
        if (!claiming(en, now)) return;
        if (score >= 0) score(p, score);
        // o último contado já foi com sinal atrasado: acerta a hora dele
        int last = en.cp - 1 - from;
        if (last >= 0 && last < times.length && en.lastCpAt >= en.gapAt) {
            long at = claimed(e, en, times[last], now);
            if (at < en.lastCpAt && speed(e, en.cp - 1, en.prevCpAt, at) <= cfg.maxCheckpointSpeed()) en.lastCpAt = at;
        }
        for (int i = en.cp - from; i >= 0 && i < times.length && !en.done(); i++) {   // os já contados ficam como estão
            pass(e, en, claimed(e, en, times[i], now));
        }
    }

    private static long claimed(Event e, Entrant en, long ms, long now) {
        return Math.min(now, Math.max(e.goAt + ms, en.gapFrom - CLAIM_SLACK_MS));
    }

    /** Pontos do desafio de drift, mandados pelo jogo na chegada (conferidos pelo tempo de corrida). */
    public synchronized void score(Player p, long points) {
        for (Event e : events.values()) {
            Entrant en = e.entrants.get(p.userId());
            if (en == null || !e.race.drift() || e.phase != Phase.RUN || en.score >= 0 || en.out != null) continue;
            double seconds = Math.max(0, (clock.getAsLong() - e.goAt) / 1000.0);
            en.score = Math.max(0, Math.min(points, (long) (seconds * MAX_DRIFT_RATE)));
            if (points > seconds * MAX_DRIFT_RATE) en.valid = false;
            if (en.awaitScore) settle(e, en);
            return;
        }
    }

    private void finish(Event e, Entrant en, long now) {
        long ms = now - e.goAt;
        en.finishMs = ms;
        en.finishAt = clock.getAsLong();
        en.valid = en.valid && ms >= e.race.parFor(en.carId) * cfg.minParFactor() * 1000;
        byPlayer.remove(en.id, e);
        if (e.race.drift() && en.score < 0) {          // os pontos ainda não chegaram: espera (até SCORE_WAIT_MS)
            en.awaitScore = true;
            checkDone(e);
            return;
        }
        settle(e, en);
    }

    /**
     * Colocação e prêmio. Corrida: pela colocação entre jogadores e NPCs. Time attack: medalha pelo tempo do carro.
     * Drift: medalha pelos pontos; a colocação entre os jogadores é pelos pontos.
     */
    private void settle(Event e, Entrant en) {
        if (en.settled) return;
        en.settled = true;
        en.awaitScore = false;
        long ms = en.finishMs, score = Math.max(0, en.score);
        RaceCatalog.Race race = e.race;
        int place = 1;
        if (race.drift()) {
            for (Entrant o : e.entrants.values()) if (o != en && o.valid && o.settled && o.score > score) place++;
        } else {
            for (Npc n : e.npcs) if (n.finishMs < ms) place++;
            for (Entrant o : e.entrants.values()) if (o != en && o.valid && o.finishMs >= 0 && o.finishMs < ms) place++;
        }
        en.place = place;
        int medal = race.npcs() ? 0 : race.medal(en.carId, ms, score);
        int prize = !en.valid ? 0 : race.npcs() ? race.prizeFor(place) : race.prizeFor(medal);
        final int finalPlace = place;
        ObjectNode fin = obj("race_finish").put("id", e.id).put("user", en.id).put("name", en.name)
                .put("ms", ms).put("place", place).put("valid", en.valid);
        if (race.drift()) fin.put("score", score);
        if (en.bestLap > 0) fin.put("bestLap", en.bestLap);
        sendToEntrants(e, fin);
        if (race.friends()) {                           // sem prêmio nem recorde; o primeiro a chegar põe prazo para os outros
            long left = Math.max(FRIENDS_LAST_MS, ms / 2);
            e.hardLimit = Math.min(e.hardLimit, clock.getAsLong() + left);
            checkDone(e);
            return;
        }
        RaceService.Settlement s = new RaceService.Settlement(e.id, en.id, race.id(), en.carId, ms, place, prize, en.valid, score);
        settler.execute(() -> {
            ObjectNode res = obj("race_result").put("id", e.id).put("race", race.id()).put("ms", ms).put("place", finalPlace)
                    .put("valid", s.valid()).put("prize", prize).put("medal", medal).put("score", score);
            try {
                RaceService.Result r = service.settle(s);
                    res.put("coins", r.coins()).put("balance", r.balance()).put("best", r.best()).put("record", r.record())
                        .put("wins", r.wins()).put("podiums", r.podiums());
            } catch (RuntimeException ex) {
                res.put("coins", 0).put("error", ex instanceof ApiException ? ex.getMessage() : "Não foi possível registrar a corrida.");
            }
            synchronized (RoomRace.this) {
                sendTo(en.id, res);
            }
        });
        checkDone(e);
    }

    private void out(Event e, Entrant en, String reason) {
        if (en.done()) return;
        en.out = reason;
        byPlayer.remove(en.id, e);
        sendToEntrants(e, obj("race_out").put("id", e.id).put("user", en.id).put("name", en.name).put("reason", reason));
        checkDone(e);
    }

    /** Todos os jogadores terminaram ou saíram: a corrida acaba quando o último NPC chegar (ou já, se ninguém chegou). */
    private void checkDone(Event e) {
        if (!e.entrants.values().stream().allMatch(Entrant::done)) return;
        if (e.entrants.values().stream().anyMatch(x -> x.awaitScore)) return;   // pontos de drift a caminho
        boolean anyFinished = e.entrants.values().stream().anyMatch(x -> x.finishMs >= 0);
        long now = clock.getAsLong();
        e.endAt = anyFinished ? Math.max(now + 3_000, Math.min(e.endAt, now + 60_000)) : now;
        if (!anyFinished) end(e);
    }

    /** Sai da sala, muda de mapa, abandona: libera a vaga (na espera) ou conta como abandono (correndo). */
    private void drop(String userId, String reason) {
        Event e = byPlayer.get(userId);
        if (e == null) return;
        if (e.phase == Phase.LOBBY) {
            byPlayer.remove(userId);
            e.entrants.remove(userId);
            if (e.entrants.isEmpty()) {
                events.remove(e.race.id(), e);
                broadcast(obj("race_event_del").put("id", e.id).put("race", e.race.id()));
                return;
            }
            if (userId.equals(e.hostId)) e.hostId = e.entrants.keySet().iterator().next();
            broadcast(eventMsg(e));
            return;
        }
        Entrant en = e.entrants.get(userId);
        if (en != null) out(e, en, reason);
        else byPlayer.remove(userId);
    }

    private void end(Event e) {
        if (events.get(e.race.id()) != e) return;
        events.remove(e.race.id());
        for (Entrant en : e.entrants.values()) byPlayer.remove(en.id, e);
        ObjectNode msg = obj("race_end").put("id", e.id).put("race", e.race.id());
        msg.set("results", results(e));
        for (String id : e.everyone) sendTo(id, msg);
        broadcast(obj("race_event_del").put("id", e.id).put("race", e.race.id()));
        if (e.onEnd != null) e.onEnd.accept(e.entrants.values().stream()
                .map(x -> new FriendRow(x.id, x.name, x.carId, x.valid ? x.finishMs : -1, x.valid ? x.bestLap : 0, x.cp,
                        x.out != null ? x.out : x.valid ? null : "Tempo inválido.")).toList());
    }

    /** Classificação final: quem chegou (por tempo; jogadores com tempo inválido no fim) e depois quem não terminou. */
    private ArrayNode results(Event e) {
        List<ObjectNode> rows = new ArrayList<>();
        boolean drift = e.race.drift();
        for (Entrant en : e.entrants.values()) {
            ObjectNode r = json.createObjectNode().put("name", en.name).put("kind", "player").put("user", en.id).put("carId", en.carId);
            if (en.finishMs >= 0 && en.valid) r.put("ms", en.finishMs);
            if (drift && en.finishMs >= 0 && en.valid) r.put("score", Math.max(0, en.score));
            if (en.out != null) r.put("out", en.out);
            rows.add(r);
        }
        for (Npc n : e.npcs) rows.add(json.createObjectNode().put("name", n.name).put("kind", "npc").put("carId", n.carId).put("ms", n.finishMs));
        if (drift) rows.sort(Comparator.comparingLong(r -> r.has("score") ? -r.path("score").asLong() : Long.MAX_VALUE));
        else rows.sort(Comparator.comparingLong(r -> r.has("ms") ? r.path("ms").asLong() : Long.MAX_VALUE));
        ArrayNode list = json.createArrayNode();
        int place = 1;
        for (ObjectNode r : rows) {
            if (r.has("ms")) r.put("place", place++);
            list.add(r);
        }
        return list;
    }

    // ------------------------------------------------------------------ saídas, voltas, mapas, relógio
    /** Entrou (ou voltou) na sala: recebe as corridas como estão e o que perdeu enquanto estava sem conexão. */
    public synchronized void onJoin(Player p) {
        long now = clock.getAsLong();
        for (Event e : events.values()) {
            Entrant en = e.entrants.get(p.userId());
            if (en == null || en.awaySince == 0) continue;
            en.back(now);
            sendAway(e, en, false);
        }
        p.send(world().toString());
        Missed m = missed.remove(p.userId());
        if (m != null) m.messages.forEach(p::send);
    }

    /** lost: a conexão caiu (ou a conta abriu em outra janela). A vaga fica guardada; senão, saiu mesmo. */
    public synchronized void onLeave(Player p, boolean lost) {
        String id = p.userId();
        if (lost) {
            long now = clock.getAsLong();
            for (Event e : events.values()) {
                Entrant en = e.entrants.get(id);
                if (en == null || en.out != null) continue;
                missed.putIfAbsent(id, new Missed(now));
                if (en.awaySince == 0) away(e, en, now);
            }
        } else {
            drop(id, "Saiu da sala.");
        }
        if (room.size() == 0 && events.values().stream().noneMatch(this::waiting)) {
            for (Event e : new ArrayList<>(events.values())) end(e);
            byPlayer.clear();
        }
    }

    /** Alguém sem conexão ainda pode voltar para esta corrida (ou para os pontos de drift dela). */
    private boolean waiting(Event e) {
        return e.entrants.values().stream().anyMatch(en -> en.awaySince > 0 && en.out == null && (en.finishMs < 0 || en.awaitScore));
    }

    private void away(Event e, Entrant en, long now) {
        en.awaySince = now;
        if (!en.done()) sendAway(e, en, true);
    }

    private void sendAway(Event e, Entrant en, boolean away) {
        sendToEntrants(e, obj("race_away").put("id", e.id).put("user", en.id).put("name", en.name).put("away", away));
    }

    public synchronized void onMapChange(Player p) {
        Event e = byPlayer.get(p.userId());
        if (e != null && e.race.map().equals(p.map())) return;   // voltou à sala, que é de outra cidade, e disse onde está
        drop(p.userId(), "Mudou de cidade.");
    }

    /** Relógio do servidor: fim da espera (largada), abandono por tempo parado e fim da corrida. */
    public synchronized void tick() {
        long now = clock.getAsLong();
        missed.values().removeIf(m -> now - m.since > MISSED_KEPT_MS);
        for (Event e : new ArrayList<>(events.values())) {
            if (e.phase == Phase.LOBBY) {
                if (now >= e.startsAt) start(e);
                continue;
            }
            for (Entrant en : new ArrayList<>(e.entrants.values())) {
                if (en.awaySince == 0 && !en.done() && now - en.seenAt > SILENCE_MS) away(e, en, now);
                if (en.awaySince > 0 && (en.awaitScore || !en.done())) {   // sem conexão: só o prazo da volta conta
                    if (now - en.awaySince <= cfg.awaySeconds() * 1000L) continue;
                    if (en.awaitScore) settle(e, en);
                    else out(e, en, "Ficou sem conexão tempo demais.");
                    continue;
                }
                if (en.awaitScore && now - en.finishAt > SCORE_WAIT_MS) {   // os pontos não vieram: chegada sem pontos
                    settle(e, en);
                    checkDone(e);
                }
                if (en.done()) continue;
                if (now > e.hardLimit) out(e, en, "Tempo esgotado.");
                else if (now - Math.max(en.lastCpAt, en.activeAt) > cfg.stallSeconds() * 1000L) out(e, en, "Ficou parado tempo demais.");
            }
            if (e.entrants.values().stream().allMatch(Entrant::done) && now >= e.endAt) end(e);
        }
    }

    // ------------------------------------------------------------------ mensagens
    private ObjectNode eventMsg(Event e) {
        ObjectNode m = obj("race_event");
        m.set("event", eventJson(e));
        m.put("time", clock.getAsLong());
        return m;
    }

    private ObjectNode eventJson(Event e) {
        ObjectNode o = json.createObjectNode().put("id", e.id).put("race", e.race.id()).put("map", e.race.map())
                .put("phase", e.phase == Phase.LOBBY ? "lobby" : "run").put("host", e.hostId)
                .put("startsAt", e.startsAt);
        Entrant host = e.entrants.get(e.hostId);
        if (host != null) o.put("hostName", host.name);
        o.put("mode", e.race.mode());
        if (e.race.friends()) o.put("friends", true).put("laps", e.race.laps()).put("attack", e.attack);
        if (e.race.npcs()) o.put("class", catalog.classes().classId(e.rank));
        if (e.phase == Phase.RUN) o.put("goAt", e.goAt).put("seed", e.seed).put("par", e.parMs);
        ArrayNode list = o.putArray("entrants");
        for (Entrant en : e.entrants.values()) {
            ObjectNode x = list.addObject().put("id", en.id).put("name", en.name).put("carId", en.carId).put("note", en.note).put("slot", en.slot).put("cp", en.cp);
            if (en.awaySince > 0) x.put("away", true);
            if (en.finishMs >= 0) x.put("finishMs", en.finishMs).put("place", en.place).put("valid", en.valid);
            if (en.out != null) x.put("out", en.out);
        }
        ArrayNode npcs = o.putArray("npcs");
        for (Npc n : e.npcs) npcs.addObject().put("slot", n.slot).put("name", n.name).put("carId", n.carId).put("color", n.color).put("finishMs", n.finishMs);
        return o;
    }

    private String carOf(Player p) {
        return p.look() == null ? null : p.look().carId();
    }

    private void broadcast(ObjectNode msg) {
        String text = msg.toString();
        for (Player p : room.players()) p.send(text);
    }

    private void sendToEntrants(Event e, ObjectNode msg) {
        String text = msg.toString();
        for (Player p : room.players()) if (e.entrants.containsKey(p.userId())) p.send(text);
    }

    private void sendTo(String id, ObjectNode msg) {
        String text = msg.toString();
        boolean here = false;
        for (Player p : room.players()) if (p.userId().equals(id)) { p.send(text); here = true; }
        Missed m = here ? null : missed.get(id);
        if (m != null && m.messages.size() < 20) m.messages.add(text);   // entregue quando ele voltar
    }

    private ObjectNode obj(String type) {
        return json.createObjectNode().put("t", type);
    }
}
