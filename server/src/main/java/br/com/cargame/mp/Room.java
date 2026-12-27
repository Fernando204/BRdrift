package br.com.cargame.mp;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

/** Uma sala: a global (sem senha), uma privada (com senha, criada por um jogador) ou uma só para convidados. */
public class Room {
    private final String id;
    private final String name;
    private final String map;
    private final int maxPlayers;
    private final String passwordHash;   // null na sala global
    private final String ownerId;
    private final boolean inviteOnly;
    private final Set<String> guests = ConcurrentHashMap.newKeySet();   // entram sem senha (convite de um amigo ou competição)
    private final int clubSeed = ThreadLocalRandom.current().nextInt(1, Integer.MAX_VALUE);
    private final Instant createdAt = Instant.now();
    private volatile Instant emptySince = Instant.now();
    private final Map<String, Player> players = new ConcurrentHashMap<>();
    private final Map<String, String> passengerByDriver = new ConcurrentHashMap<>();
    private final Map<String, String> driverByPassenger = new ConcurrentHashMap<>();
    private final Map<String, Integer> boatPassengers = new LinkedHashMap<>();
    private String clubHostId;
    private JsonNode clubSnapshot;
    private String boatPilotId;
    private JsonNode boatState;

    public Room(String id, String name, String map, int maxPlayers, String passwordHash, String ownerId) {
        this(id, name, map, maxPlayers, passwordHash, ownerId, false);
    }

    public Room(String id, String name, String map, int maxPlayers, String passwordHash, String ownerId, boolean inviteOnly) {
        this.inviteOnly = inviteOnly;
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
    public boolean isPrivate() { return passwordHash != null || inviteOnly; }
    /** Fora da lista de salas: só entra quem foi convidado. */
    public boolean inviteOnly() { return inviteOnly; }
    void allow(String userId) { guests.add(userId); }
    void disallow(String userId) { guests.remove(userId); }
    boolean invited(String userId) { return userId != null && guests.contains(userId); }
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

    synchronized int claimBoatSeat(String playerId) {
        if (!players.containsKey(playerId)) return Integer.MIN_VALUE;
        if (playerId.equals(boatPilotId)) return -1;
        Integer existingSeat = boatPassengers.get(playerId);
        if (existingSeat != null) return existingSeat;
        if (boatPilotId == null) {
            boatPilotId = playerId;
            return -1;
        }
        if (boatPassengers.size() >= 3) return Integer.MIN_VALUE;
        for (int seat = 0; seat < 3; seat++) {
            if (!boatPassengers.containsValue(seat)) {
                boatPassengers.put(playerId, seat);
                return seat;
            }
        }
        return Integer.MIN_VALUE;
    }

    synchronized boolean leaveBoat(String playerId) {
        if (playerId.equals(boatPilotId)) {
            boatPilotId = null;
            boatPassengers.clear();
            boatState = null;
            return true;
        }
        return boatPassengers.remove(playerId) != null;
    }

    synchronized String boatPilotId() {
        return boatPilotId;
    }

    synchronized Map<String, Integer> boatPassengers() {
        return new LinkedHashMap<>(boatPassengers);
    }

    synchronized JsonNode boatState() {
        return boatState == null ? null : boatState.deepCopy();
    }

    synchronized boolean boatState(String playerId, JsonNode state) {
        if (!playerId.equals(boatPilotId)) return false;
        boatState = state.deepCopy();
        return true;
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
