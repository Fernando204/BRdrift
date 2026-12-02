package br.com.cargame.mp;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.Collection;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

/** Uma sala: a global (sem senha) ou uma privada (com senha, criada por um jogador). */
public class Room {
    private final String id;
    private final String name;
    private final String map;
    private final int maxPlayers;
    private final String passwordHash;   // null na sala global
    private final String ownerId;
    private final int clubSeed = ThreadLocalRandom.current().nextInt(1, Integer.MAX_VALUE);
    private final Instant createdAt = Instant.now();
    private volatile Instant emptySince = Instant.now();
    private final Map<String, Player> players = new ConcurrentHashMap<>();
    private final Map<String, String> passengerByDriver = new ConcurrentHashMap<>();
    private final Map<String, String> driverByPassenger = new ConcurrentHashMap<>();
    private String clubHostId;
    private JsonNode clubSnapshot;

    public Room(String id, String name, String map, int maxPlayers, String passwordHash, String ownerId) {
        this.id = id;
        this.name = name;
        this.map = map;
        this.maxPlayers = maxPlayers;
        this.passwordHash = passwordHash;
        this.ownerId = ownerId;
    }

    public String id() { return id; }
    public String name() { return name; }
    public String map() { return map; }
    public int maxPlayers() { return maxPlayers; }
    public String passwordHash() { return passwordHash; }
    public String ownerId() { return ownerId; }
    public int clubSeed() { return clubSeed; }
    public boolean isPrivate() { return passwordHash != null; }
    public Instant createdAt() { return createdAt; }
    public Instant emptySince() { return emptySince; }
    public Collection<Player> players() { return players.values(); }
    public int size() { return players.size(); }

    boolean add(Player p) {
        synchronized (players) {
            if (players.size() >= maxPlayers) return false;
            players.put(p.userId(), p);
            emptySince = null;
            return true;
        }
    }

    void remove(String userId) {
        synchronized (players) {
            players.remove(userId);
            releasePassenger(userId);
            String passengerId = passengerByDriver.remove(userId);
            if (passengerId != null) driverByPassenger.remove(passengerId);
            if (players.isEmpty()) emptySince = Instant.now();
        }
    }

    synchronized boolean claimPassenger(String driverId, String passengerId) {
        if (driverId.equals(passengerId) || !players.containsKey(driverId) || !players.containsKey(passengerId)
                || passengerByDriver.containsKey(driverId) || driverByPassenger.containsKey(passengerId)) return false;
        passengerByDriver.put(driverId, passengerId);
        driverByPassenger.put(passengerId, driverId);
        return true;
    }

    synchronized String releasePassenger(String passengerId) {
        String driverId = driverByPassenger.remove(passengerId);
        if (driverId != null) passengerByDriver.remove(driverId, passengerId);
        return driverId;
    }

    synchronized String releaseDriver(String driverId) {
        String passengerId = passengerByDriver.remove(driverId);
        if (passengerId != null) driverByPassenger.remove(passengerId, driverId);
        return passengerId;
    }

    String passengerDriver(String passengerId) {
        return driverByPassenger.get(passengerId);
    }

    synchronized String clubHostId() {
        return clubHostId;
    }

    synchronized JsonNode clubSnapshot() {
        return clubSnapshot == null ? null : clubSnapshot.deepCopy();
    }

    synchronized String electClubHost() {
        if (clubHostId != null) {
            Player current = players.get(clubHostId);
            if (current != null && "club".equals(current.map())) return clubHostId;
        }
        clubHostId = players.values().stream()
                .filter(p -> "club".equals(p.map()))
                .map(Player::userId)
                .findFirst().orElse(null);
        clubSnapshot = null;
        return clubHostId;
    }

    synchronized boolean clubSnapshot(String playerId, JsonNode snapshot) {
        if (!playerId.equals(clubHostId)) return false;
        clubSnapshot = snapshot.deepCopy();
        return true;
    }

}
