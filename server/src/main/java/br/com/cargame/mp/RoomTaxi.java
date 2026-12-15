package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.config.GameProperties;
import br.com.cargame.taxi.TaxiRules;
import br.com.cargame.taxi.TaxiService;
import br.com.cargame.taxi.TaxiSpots;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.function.LongSupplier;

/**
 * Táxi de uma sala: o estado compartilhado e autoritativo do serviço. Fica aqui (e só aqui):
 *  - os passageiros NPC (sorteados do catálogo de pontos, iguais para todos os jogadores da sala);
 *  - os pedidos de táxi feitos por jogadores;
 *  - as corridas (reserva do passageiro, embarque, trajeto, chegada) e a lista de taxistas em serviço.
 * O cliente só pede ações (ligar o serviço, aceitar, embarcar, cancelar); o servidor valida tudo com os estados
 * dos carros que ele já recebe, mede a distância rodada e o tempo, e só então paga (uma vez) pelo TaxiService.
 *
 * Mensagens para os clientes (campo "t"): taxi_world, taxi_driver, taxi_npc, taxi_npc_del, taxi_req, taxi_req_del,
 * taxi_myreq, taxi_ride, taxi_end, taxi_profile, taxi_error.
 */
public class RoomTaxi {
    private static final int ON_FOOT = 128;
    private static final double MAX_JUMP = 80;          // m entre dois pacotes: acima disso é teletransporte (não conta)
    private static final double ARRIVE_SPEED = 4.5;     // m/s: parado o bastante para descer o passageiro
    private static final double BOARD_SPEED = 5.5;
    private static final long CANCEL_COOLDOWN_MS = 6_000;
    private static final long ON_FOOT_LIMIT_MS = 20_000;

    enum Phase { PICKUP, RIDE }

    static final class Npc {
        int id;
        String map;
        TaxiSpots.Spot spot, dest;
        int seed;
        String state = "wait";          // wait | resv | in
        String driverId;
        double straight;
    }

    static final class Request {
        String id, map, passengerId, passengerName, destName;
        double x, z, dx, dz, straight;
        long createdAt;
    }

    static final class Ride {
        String id, map, driverId, driverName, passengerId, passengerName, destName, pickupName;
        int npcId = -1, level;
        Phase phase = Phase.PICKUP;
        double px, pz, dx, dz, straight, planned;
        long acceptedAt, boardedAt;
        double traveled, lastX = Double.NaN, lastZ = Double.NaN;
        long onFootSince;
        boolean settled;
        String kind() { return npcId >= 0 ? "npc" : "player"; }
    }

    private final Room room;
    private final ObjectMapper json;
    private final TaxiSpots spots;
    private final TaxiService service;
    private final TaxiRules rules;
    private final GameProperties.Taxi cfg;
    private final Executor settler;
    private final LongSupplier clock;
    private final Random random;

    private final Map<Integer, Npc> npcs = new LinkedHashMap<>();
    private final Map<String, Request> requests = new LinkedHashMap<>();
    private final Map<String, Ride> ridesByDriver = new HashMap<>();
    private final Map<String, Ride> ridesByPassenger = new HashMap<>();
    private final Map<String, Integer> drivers = new LinkedHashMap<>();     // em serviço: id -> nível
    private final Map<String, Long> cooldown = new HashMap<>();
    private int nextNpc = 1;
    private final Map<String, Long> lastSpawn = new HashMap<>();

    public RoomTaxi(Room room, ObjectMapper json, TaxiSpots spots, TaxiService service, Executor settler, LongSupplier clock, Random random) {
        this.room = room;
        this.json = json;
        this.spots = spots;
        this.service = service;
        this.rules = service.rules();
        this.cfg = rules.config();
        this.settler = settler;
        this.clock = clock;
        this.random = random;
    }

    // ------------------------------------------------------------------ consulta
    public synchronized int npcCount() { return npcs.size(); }
    public synchronized boolean isDriver(String id) { return drivers.containsKey(id); }
    public synchronized boolean hasRide(String id) { return ridesByDriver.containsKey(id) || ridesByPassenger.containsKey(id); }
    public synchronized int rideCount() { return ridesByDriver.size(); }
    public synchronized String npcState(int id) { Npc n = npcs.get(id); return n == null ? null : n.state; }
    public synchronized String rideDriverOf(String passengerId) { Ride r = ridesByPassenger.get(passengerId); return r == null ? null : r.driverId; }
    /** O taxista está com um passageiro NPC no banco do passageiro (embarcado ou em viagem)? */
    public synchronized boolean hasNpcOnboard(String driverId) {
        Ride r = ridesByDriver.get(driverId);
        return r != null && r.npcId >= 0 && r.phase == Phase.RIDE;
    }
    public synchronized int requestCount() { return requests.size(); }
    public synchronized List<Integer> npcIds() { return new ArrayList<>(npcs.keySet()); }

    /** Quem está trabalhando, os NPCs e os pedidos em aberto: o que um jogador que entra precisa ver. */
    public synchronized ObjectNode world(Player viewer) {
        ObjectNode out = obj("taxi_world");
        ArrayNode list = out.putArray("npcs");
        for (Npc n : npcs.values()) list.add(npcJson(n));
        ArrayNode ds = out.putArray("drivers");
        for (String id : drivers.keySet()) ds.add(driverJson(id));
        ArrayNode reqs = out.putArray("requests");
        if (drivers.containsKey(viewer.userId())) for (Request r : requests.values()) reqs.add(requestJson(r));
        Ride mine = rideOf(viewer.userId());
        if (mine != null) out.set("ride", rideJson(mine));
        return out;
    }

    // ------------------------------------------------------------------ serviço do taxista
    public synchronized void toggle(Player p, boolean on, int level) {
        String id = p.userId();
        if (on) {
            if (ridesByPassenger.containsKey(id) || requests.values().stream().anyMatch(r -> r.passengerId.equals(id)))
                throw ApiException.badRequest("taxi_busy", "Termine sua corrida como passageiro antes de trabalhar.");
            drivers.put(id, level);
            broadcast(driverJson(id));
            ObjectNode open = obj("taxi_world");           // pedidos em aberto, só para quem trabalha
            ArrayNode reqs = open.putArray("requests");
            for (Request r : requests.values()) reqs.add(requestJson(r));
            open.putArray("npcs");
            open.put("partial", true);
            p.send(open.toString());
        } else {
            if (ridesByDriver.containsKey(id)) throw ApiException.badRequest("taxi_busy", "Há uma corrida em andamento: cancele-a antes de encerrar o serviço.");
            if (drivers.remove(id) != null) broadcast(driverJson(id));
        }
    }

    public synchronized void setLevel(String driverId, int level) {
        if (drivers.containsKey(driverId)) {
            drivers.put(driverId, level);
            broadcast(driverJson(driverId));
        }
    }

    // ------------------------------------------------------------------ pedido de táxi (jogador passageiro)
    public synchronized void request(Player p, double destX, double destZ, long coins) {
        String id = p.userId();
        if (drivers.containsKey(id)) throw ApiException.badRequest("taxi_busy", "Desligue o Modo Táxi para pedir uma corrida.");
        if (hasRide(id) || requests.values().stream().anyMatch(r -> r.passengerId.equals(id)))
            throw ApiException.badRequest("taxi_busy", "Você já tem um pedido ou corrida em andamento.");
        if (!spots.serves(p.map())) throw ApiException.badRequest("taxi_map", "O táxi só atende nas cidades.");
        if (coins < cfg.minRequestCoins()) throw ApiException.badRequest("taxi_coins", "Saldo insuficiente para chamar um táxi.");
        double[] at = position(p);
        if (at == null || !Double.isFinite(destX) || !Double.isFinite(destZ) || Math.abs(destX) > 3300 || Math.abs(destZ) > 3300)
            throw ApiException.badRequest("taxi_dest", "Destino inválido.");
        double straight = Math.hypot(destX - at[0], destZ - at[1]);
        double planned = rules.plannedMeters(straight);
        if (planned < cfg.minRideMeters() || planned > cfg.maxRideMeters())
            throw ApiException.badRequest("taxi_dest", "Escolha um destino entre " + Math.round(cfg.minRideMeters() / cfg.routeDetour())
                    + " m e " + Math.round(cfg.maxRideMeters() / cfg.routeDetour() / 100) / 10.0 + " km de você.");
        if (drivers.isEmpty()) throw ApiException.badRequest("taxi_none", "Nenhum taxista em serviço agora.");
        Request r = new Request();
        r.id = "P" + UUID.randomUUID().toString().substring(0, 8);
        r.passengerId = id;
        r.passengerName = p.username();
        r.x = at[0];
        r.z = at[1];
        r.dx = destX;
        r.dz = destZ;
        r.straight = straight;
        r.map = p.map();
        r.destName = spots.streetNear(r.map, destX, destZ);
        r.createdAt = clock.getAsLong();
        requests.put(r.id, r);
        p.send(obj("taxi_myreq").put("id", r.id).put("st", "searching").put("drivers", drivers.size()).toString());
        ObjectNode msg = obj("taxi_req");
        msg.set("req", requestJson(r));
        for (String d : drivers.keySet()) if (!ridesByDriver.containsKey(d)) sendTo(d, msg);
    }

    public synchronized void cancelRequest(Player p) {
        Request mine = requests.values().stream().filter(r -> r.passengerId.equals(p.userId())).findFirst().orElse(null);
        if (mine != null) dropRequest(mine, "cancelled");
    }

    private void dropRequest(Request r, String reason) {
        requests.remove(r.id);
        Player passenger = player(r.passengerId);
        if (passenger != null) passenger.send(obj("taxi_myreq").put("id", r.id).put("st", reason).toString());
        broadcastToDrivers(obj("taxi_req_del").put("id", r.id));
    }

    // ------------------------------------------------------------------ aceitar
    /** O primeiro aceite que chega aqui (a sala é serializada) vence; os outros recebem erro. */
    public synchronized void accept(Player driver, String id) {
        String did = driver.userId();
        if (!drivers.containsKey(did)) throw ApiException.badRequest("taxi_off", "Ative o Modo Táxi para aceitar corridas.");
        if (ridesByDriver.containsKey(did)) throw ApiException.badRequest("taxi_busy", "Você já está em uma corrida.");
        long now = clock.getAsLong();
        Long until = cooldown.get(did);
        if (until != null && now < until) throw ApiException.badRequest("taxi_cooldown", "Aguarde alguns segundos para aceitar outra corrida.");
        if (position(driver) == null || !spots.serves(driver.map())) throw ApiException.badRequest("taxi_map", "O táxi só atende nas cidades.");
        Ride ride = new Ride();
        ride.id = UUID.randomUUID().toString();
        ride.driverId = did;
        ride.map = driver.map();
        ride.driverName = driver.username();
        ride.level = drivers.get(did);
        ride.acceptedAt = now;
        if (id.startsWith("N")) {
            Npc n = npcs.get(parseId(id));
            if (n != null && !n.map.equals(ride.map)) throw ApiException.badRequest("taxi_map", "Esse passageiro está em outra cidade.");
            if (n == null || !"wait".equals(n.state)) throw ApiException.conflict("taxi_taken", "Esse passageiro já foi atendido por outro taxista.");
            n.state = "resv";
            n.driverId = did;
            ride.npcId = n.id;
            ride.passengerName = "Passageiro";
            ride.pickupName = n.spot.street();
            ride.px = n.spot.x();
            ride.pz = n.spot.z();
            ride.dx = n.dest.rx();
            ride.dz = n.dest.rz();
            ride.destName = n.dest.street();
            ride.straight = n.straight;
            broadcast(npcMsg(n));
        } else {
            Request r = requests.get(id);
            if (r == null) throw ApiException.conflict("taxi_taken", "Esse pedido não está mais disponível.");
            if (!r.map.equals(ride.map)) throw ApiException.badRequest("taxi_map", "Esse pedido é de outra cidade.");
            Player passenger = player(r.passengerId);
            if (passenger == null || r.passengerId.equals(did)) {
                dropRequest(r, "expired");
                throw ApiException.conflict("taxi_taken", "O passageiro não está mais disponível.");
            }
            requests.remove(r.id);
            ride.passengerId = r.passengerId;
            ride.passengerName = r.passengerName;
            ride.pickupName = "Passageiro";
            double[] pos = position(passenger);
            ride.px = pos == null ? r.x : pos[0];
            ride.pz = pos == null ? r.z : pos[1];
            ride.dx = r.dx;
            ride.dz = r.dz;
            ride.destName = r.destName;
            ride.straight = r.straight;
            ridesByPassenger.put(ride.passengerId, ride);
            passenger.send(obj("taxi_myreq").put("id", r.id).put("st", "accepted").toString());
            broadcastToDrivers(obj("taxi_req_del").put("id", r.id));
        }
        ride.planned = rules.plannedMeters(ride.straight);
        ridesByDriver.put(did, ride);
        sendRide(ride);
        broadcast(driverJson(did));
    }

    private static int parseId(String id) {
        try {
            return Integer.parseInt(id.substring(1));
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    // ------------------------------------------------------------------ embarque e trajeto
    /** O taxista embarca o passageiro NPC (perto dele e parado). Jogador embarca pelo banco do passageiro (onSeat). */
    public synchronized void board(Player driver) {
        Ride ride = ridesByDriver.get(driver.userId());
        if (ride == null || ride.phase != Phase.PICKUP || ride.npcId < 0) throw ApiException.badRequest("taxi_board", "Nenhum passageiro para embarcar.");
        double[] at = position(driver);
        if (at == null || (driver.stateFlags() & ON_FOOT) != 0 || Math.hypot(at[0] - ride.px, at[1] - ride.pz) > cfg.boardRadius()
                || speed(driver) > BOARD_SPEED)
            throw ApiException.badRequest("taxi_board", "Pare ao lado do passageiro para embarcar.");
        Npc n = npcs.get(ride.npcId);
        if (n == null) {
            cancelRide(ride, "O passageiro desistiu.", false);
            return;
        }
        n.state = "in";
        broadcast(npcMsg(n));
        startRide(ride, at);
    }

    /** O passageiro jogador sentou no banco do passageiro do taxista: a corrida começa. */
    public synchronized void onSeat(String driverId, String passengerId) {
        Ride ride = ridesByDriver.get(driverId);
        if (ride == null || ride.phase != Phase.PICKUP || !passengerId.equals(ride.passengerId)) return;
        Player driver = player(driverId);
        double[] at = driver == null ? null : position(driver);
        startRide(ride, at == null ? new double[] {ride.px, ride.pz} : at);
    }

    /** O passageiro jogador saiu do carro: na chegada, vale; antes, a corrida é cancelada. */
    public synchronized void onUnseat(String driverId, String passengerId) {
        Ride ride = ridesByDriver.get(driverId);
        if (ride == null || ride.phase != Phase.RIDE || !passengerId.equals(ride.passengerId)) return;
        Player driver = player(driverId);
        double[] at = driver == null ? null : position(driver);
        if (at != null && Math.hypot(at[0] - ride.dx, at[1] - ride.dz) <= cfg.arriveRadius() * 2) complete(ride);
        else cancelRide(ride, ride.passengerName + " desceu antes do destino.", false);
    }

    private void startRide(Ride ride, double[] at) {
        ride.phase = Phase.RIDE;
        ride.boardedAt = clock.getAsLong();
        ride.lastX = at[0];
        ride.lastZ = at[1];
        ride.traveled = 0;
        ride.onFootSince = 0;
        if (ride.npcId < 0) {
            // jogador: a distância é medida do ponto onde ele embarcou
            ride.straight = Math.hypot(ride.dx - at[0], ride.dz - at[1]);
            ride.planned = rules.plannedMeters(ride.straight);
        }
        sendRide(ride);
    }

    /** Estado do carro do jogador (relayState): mede o trajeto, vê se chegou e se saiu do carro. */
    public synchronized void onState(Player p) {
        Ride ride = ridesByDriver.get(p.userId());
        if (ride == null || ride.phase != Phase.RIDE) return;
        double[] at = position(p);
        if (at == null) return;
        long now = clock.getAsLong();
        if ((p.stateFlags() & ON_FOOT) != 0) {
            if (ride.onFootSince == 0) ride.onFootSince = now;
            else if (now - ride.onFootSince > ON_FOOT_LIMIT_MS) cancelRide(ride, "O taxista abandonou a corrida.", false);
            return;
        }
        ride.onFootSince = 0;
        if (!Double.isNaN(ride.lastX)) {
            double step = Math.hypot(at[0] - ride.lastX, at[1] - ride.lastZ);
            if (step <= MAX_JUMP) ride.traveled += step;
        }
        ride.lastX = at[0];
        ride.lastZ = at[1];
        if (Math.hypot(at[0] - ride.dx, at[1] - ride.dz) <= cfg.arriveRadius() && speed(p) <= ARRIVE_SPEED) complete(ride);
    }

    private void complete(Ride ride) {
        if (ride.settled) return;
        ride.settled = true;
        removeRide(ride);
        long seconds = Math.max(1, (clock.getAsLong() - ride.boardedAt) / 1000);
        boolean plausible = ride.traveled >= ride.straight * 0.8 - 30;   // quem não rodou a distância não recebe
        double billable = Math.max(ride.straight, Math.min(ride.traveled, ride.planned * 1.35));
        Npc n = ride.npcId >= 0 ? npcs.remove(ride.npcId) : null;
        if (n != null) broadcast(obj("taxi_npc_del").put("id", n.id));
        cooldown.remove(ride.driverId);
        broadcast(driverJson(ride.driverId));
        if (!plausible) {
            endMessage(ride, "invalid", "Corrida inválida: a distância percorrida não confere.", null);
            return;
        }
        TaxiService.Settlement s = new TaxiService.Settlement(ride.id, ride.driverId, ride.passengerId, ride.kind(), billable, ride.planned, seconds, ride.level);
        settler.execute(() -> {
            try {
                TaxiService.Result res = service.settle(s);
                synchronized (RoomTaxi.this) {
                    endMessage(ride, "done", null, res);
                    setLevel(ride.driverId, res.levelAfter());
                }
            } catch (RuntimeException e) {
                synchronized (RoomTaxi.this) {
                    endMessage(ride, "invalid", e instanceof ApiException ? e.getMessage() : "Não foi possível registrar a corrida.", null);
                }
            }
        });
    }

    // ------------------------------------------------------------------ cancelar
    public synchronized void cancel(Player p) {
        Ride ride = rideOf(p.userId());
        if (ride == null) throw ApiException.badRequest("taxi_none", "Você não tem corrida para cancelar.");
        boolean byDriver = ride.driverId.equals(p.userId());
        cancelRide(ride, byDriver ? "O taxista cancelou a corrida." : ride.passengerName + " cancelou a corrida.", byDriver);
    }

    private void cancelRide(Ride ride, String reason, boolean cooldownDriver) {
        if (ride.settled) return;
        ride.settled = true;
        removeRide(ride);
        if (ride.npcId >= 0) {
            Npc n = npcs.get(ride.npcId);
            if (n != null) {      // o passageiro volta a esperar (se já estava no carro, reaparece no ponto de embarque)
                n.state = "wait";
                n.driverId = null;
                broadcast(npcMsg(n));
            }
        }
        if (cooldownDriver) cooldown.put(ride.driverId, clock.getAsLong() + CANCEL_COOLDOWN_MS);
        broadcast(driverJson(ride.driverId));
        endMessage(ride, "cancelled", reason, null);
    }

    private void removeRide(Ride ride) {
        ridesByDriver.remove(ride.driverId, ride);
        if (ride.passengerId != null) ridesByPassenger.remove(ride.passengerId, ride);
    }

    private void endMessage(Ride ride, String outcome, String reason, TaxiService.Result res) {
        ObjectNode out = obj("taxi_end").put("id", ride.id).put("outcome", outcome);
        if (reason != null) out.put("reason", reason);
        out.put("kind", ride.kind());
        out.put("driverName", ride.driverName).put("passengerName", ride.passengerName).put("destName", ride.destName);
        if (res != null) {
            ObjectNode r = out.putObject("result");
            r.put("meters", res.meters()).put("seconds", res.seconds()).put("coins", res.coins()).put("xp", res.xp());
            r.put("levelBefore", res.levelBefore()).put("level", res.levelAfter()).put("levelUp", res.levelUp());
            r.put("charged", res.charged());
            r.set("career", json.valueToTree(res.career()));
        }
        sendTo(ride.driverId, out);
        if (ride.passengerId != null) sendTo(ride.passengerId, out);
        if (res != null) {
            ObjectNode profile = obj("taxi_profile");
            profile.set("career", json.valueToTree(res.career()));
            sendTo(ride.driverId, profile);
        }
    }

    // ------------------------------------------------------------------ saídas, mapas
    /** O jogador saiu da sala (ou caiu): libera tudo que dependia dele, sem duplicar nem prender ninguém. */
    public synchronized void onLeave(Player p) {
        String id = p.userId();
        Ride ride = rideOf(id);
        if (ride != null) cancelRide(ride, id.equals(ride.driverId) ? "O taxista desconectou." : ride.passengerName + " desconectou.", false);
        requests.values().stream().filter(r -> r.passengerId.equals(id)).toList().forEach(r -> dropRequest(r, "cancelled"));
        if (drivers.remove(id) != null) broadcast(obj("taxi_driver").put("id", id).put("on", false).put("lvl", 0).put("busy", false));
        cooldown.remove(id);
        if (room.size() == 0) reset();
    }

    /** Mudou de mapa (túnel, boate): corrida e pedido acabam. */
    public synchronized void onMapChange(Player p) {
        Ride ride = rideOf(p.userId());
        if (ride != null) cancelRide(ride, "Corrida cancelada: mudança de mapa.", false);
        requests.values().stream().filter(r -> r.passengerId.equals(p.userId())).toList().forEach(r -> dropRequest(r, "cancelled"));
    }

    /** Sala vazia: zera corridas e pedidos (os NPCs ficam, são do mapa). */
    private void reset() {
        for (Ride r : new ArrayList<>(ridesByDriver.values())) cancelRide(r, "A sala ficou vazia.", false);
        requests.clear();
        for (Npc n : npcs.values()) {
            n.state = "wait";
            n.driverId = null;
        }
        drivers.clear();
        cooldown.clear();
    }

    // ------------------------------------------------------------------ relógio do servidor (1 Hz)
    public synchronized void tick() {
        long now = clock.getAsLong();
        for (Request r : new ArrayList<>(requests.values())) {
            Player passenger = player(r.passengerId);
            if (passenger == null || now - r.createdAt > cfg.requestSeconds() * 1000L) dropRequest(r, "expired");
            else if (drivers.isEmpty()) dropRequest(r, "nodrivers");
        }
        for (Ride r : new ArrayList<>(ridesByDriver.values())) {
            if (r.phase == Phase.PICKUP && now - r.acceptedAt > cfg.pickupMaxMinutes() * 60_000L) cancelRide(r, "Tempo para chegar ao passageiro esgotado.", false);
            else if (r.phase == Phase.RIDE && now - r.boardedAt > cfg.maxMinutes() * 60_000L) cancelRide(r, "Tempo máximo da corrida esgotado.", false);
            else if (r.phase == Phase.PICKUP && r.passengerId != null && player(r.passengerId) == null) cancelRide(r, "O passageiro saiu.", false);
        }
        spawn(now);
    }

    private void spawn(long now) {
        for (String map : spots.maps()) {
            List<Player> here = new ArrayList<>();
            for (Player p : room.players()) if (map.equals(p.map()) && position(p) != null) here.add(p);
            if (here.isEmpty()) continue;
            int target = Math.min(cfg.maxNpcs(), 4 + cfg.npcsPerPlayer() * here.size());
            int count = (int) npcs.values().stream().filter(n -> map.equals(n.map)).count();
            if (count >= target) continue;
            boolean first = count == 0;
            if (!first && now - lastSpawn.getOrDefault(map, 0L) < cfg.spawnSeconds() * 1000L) continue;
            int burst = first ? Math.min(target, 4) : 1;     // mapa novo começa com alguns; depois, um de cada vez
            for (int i = 0; i < burst; i++) spawnOne(map, here);
            lastSpawn.put(map, now);
        }
    }

    private void spawnOne(String map, List<Player> here) {
        List<TaxiSpots.Spot> all = spots.all(map);
        if (all.size() < 2) return;
        for (int tries = 0; tries < 60; tries++) {
            TaxiSpots.Spot s = all.get(random.nextInt(all.size()));
            boolean crowded = false;
            for (Npc n : npcs.values()) {
                if (map.equals(n.map) && Math.hypot(n.spot.x() - s.x(), n.spot.z() - s.z()) < 90) { crowded = true; break; }
            }
            if (crowded) continue;
            double near = Double.MAX_VALUE;
            for (Player p : here) {
                double[] at = position(p);
                near = Math.min(near, Math.hypot(at[0] - s.x(), at[1] - s.z()));
            }
            if (near < 60 || near > 1600) continue;              // sem aparecer na cara de ninguém, mas perto de alguém
            TaxiSpots.Spot dest = null;
            for (int k = 0; k < 40; k++) {
                TaxiSpots.Spot d = all.get(random.nextInt(all.size()));
                double dist = Math.hypot(d.x() - s.x(), d.z() - s.z());
                if (dist >= 350 && rules.plannedMeters(dist) <= cfg.maxRideMeters() * 0.85) { dest = d; break; }
            }
            if (dest == null) continue;
            Npc n = new Npc();
            n.id = nextNpc++;
            n.map = map;
            n.spot = s;
            n.dest = dest;
            n.seed = random.nextInt(Integer.MAX_VALUE);
            n.straight = Math.hypot(dest.rx() - s.x(), dest.rz() - s.z());
            npcs.put(n.id, n);
            broadcast(npcMsg(n));
            return;
        }
    }

    // ------------------------------------------------------------------ mensagens
    private ObjectNode obj(String type) { return json.createObjectNode().put("t", type); }

    private ObjectNode npcMsg(Npc n) {
        ObjectNode out = obj("taxi_npc");
        out.set("npc", npcJson(n));
        return out;
    }

    private ObjectNode npcJson(Npc n) {
        ObjectNode o = json.createObjectNode().put("id", n.id).put("map", n.map).put("x", n.spot.x()).put("z", n.spot.z()).put("f", n.spot.f())
                .put("rx", n.spot.rx()).put("rz", n.spot.rz()).put("seed", n.seed).put("st", n.state).put("at", n.spot.street());
        if (n.driverId != null) o.put("d", n.driverId);
        o.put("dn", n.dest.street()).put("dx", n.dest.rx()).put("dz", n.dest.rz()).put("m", Math.round(rules.plannedMeters(n.straight)));
        return o;
    }

    private ObjectNode requestJson(Request r) {
        return json.createObjectNode().put("id", r.id).put("map", r.map).put("name", r.passengerName).put("pid", r.passengerId)
                .put("x", Math.round(r.x * 10) / 10.0).put("z", Math.round(r.z * 10) / 10.0).put("dn", r.destName)
                .put("dx", r.dx).put("dz", r.dz).put("m", Math.round(rules.plannedMeters(r.straight)));
    }

    private ObjectNode driverJson(String id) {
        Integer level = drivers.get(id);
        return obj("taxi_driver").put("id", id).put("on", level != null).put("lvl", level == null ? 0 : level)
                .put("busy", ridesByDriver.containsKey(id));
    }

    private ObjectNode rideJson(Ride r) {
        ObjectNode o = json.createObjectNode().put("id", r.id).put("phase", r.phase == Phase.PICKUP ? "pickup" : "ride")
                .put("kind", r.kind()).put("map", r.map).put("driverId", r.driverId).put("driverName", r.driverName)
                .put("passengerName", r.passengerName).put("pickupName", r.pickupName == null ? "" : r.pickupName).put("destName", r.destName)
                .put("px", r.px).put("pz", r.pz).put("dx", r.dx).put("dz", r.dz)
                .put("meters", Math.round(r.planned)).put("seconds", Math.round(rules.estimatedSeconds(r.planned)))
                .put("level", r.level).put("fare", rules.fare(r.level, r.planned))
                .put("xp", rules.maxXp(r.planned)).put("coinsPerKm", rules.coinsPerKm(r.level));
        if (r.passengerId != null) o.put("passengerId", r.passengerId);
        if (r.npcId >= 0) o.put("npc", r.npcId);
        return o;
    }

    private void sendRide(Ride ride) {
        ObjectNode msg = obj("taxi_ride");
        msg.set("ride", rideJson(ride));
        sendTo(ride.driverId, msg);
        if (ride.passengerId != null) sendTo(ride.passengerId, msg);
    }

    private void broadcast(ObjectNode msg) {
        String text = msg.toString();
        for (Player p : room.players()) p.send(text);
    }

    private void broadcastToDrivers(ObjectNode msg) {
        String text = msg.toString();
        for (String id : drivers.keySet()) {
            Player p = player(id);
            if (p != null) p.send(text);
        }
    }

    private void sendTo(String id, ObjectNode msg) {
        Player p = player(id);
        if (p != null) p.send(msg.toString());
    }

    private Ride rideOf(String id) {
        Ride r = ridesByDriver.get(id);
        return r != null ? r : ridesByPassenger.get(id);
    }

    private Player player(String id) {
        for (Player p : room.players()) if (p.userId().equals(id)) return p;
        return null;
    }

    /** Onde o jogador está (a pé: a pessoa; dirigindo: o carro). */
    static double[] position(Player p) {
        double[] v = p.stateValues();
        if (v == null || v.length < 2) return null;
        if ((p.stateFlags() & ON_FOOT) != 0) return v.length >= 5 ? new double[] {v[3], v[4]} : null;
        return new double[] {v[0], v[1]};
    }

    private static double speed(Player p) {
        double[] v = p.stateValues();
        return v == null || v.length < 5 || (p.stateFlags() & ON_FOOT) != 0 ? 0 : Math.hypot(v[3], v[4]);
    }
}
