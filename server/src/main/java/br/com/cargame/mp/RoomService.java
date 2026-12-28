package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.config.GameProperties;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

/** Salas multiplayer: a global, sempre aberta, e as privadas (com senha), removidas quando ficam vazias. */
@Service
public class RoomService {
    public static final String GLOBAL_ID = "global";
    private static final Duration EMPTY_ROOM_KEPT = Duration.ofMinutes(5);
    private static final Set<String> MAPS = Set.of("circuito", "salto", "praia", "itavera", "inferno", "orbita", "neon", "show", "sakura");
    /** Mapas das salas de convidados: os das salas e os que têm pista de competição (Ilha do Drift e Monte Aurora). */
    private static final Set<String> GUEST_MAPS = Set.of("circuito", "salto", "praia", "rodovia", "aurora", "itavera", "jua", "tupi", "maraca", "pitanga",
            "inferno", "orbita", "neon", "show", "sakura");
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final Map<String, Room> rooms = new ConcurrentHashMap<>();
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    private final GameProperties.Rooms config;

    public RoomService(GameProperties props) {
        this.config = props.rooms();
        rooms.put(GLOBAL_ID, new Room(GLOBAL_ID, "Sala global", config.globalMap(), config.globalMaxPlayers(), null, null));
    }

    public record RoomInfo(String id, String name, String map, int players, int maxPlayers, boolean isPrivate, boolean mine) {}

    public List<RoomInfo> list(String viewerId) {
        return rooms.values().stream().filter(r -> !r.inviteOnly())
                .sorted(Comparator.comparing((Room r) -> !r.id().equals(GLOBAL_ID)).thenComparing(Room::createdAt))
                .map(r -> info(r, viewerId)).toList();
    }

    public RoomInfo info(Room r, String viewerId) {
        return new RoomInfo(r.id(), r.name(), r.map(), r.size(), r.maxPlayers(), r.isPrivate(), viewerId != null && viewerId.equals(r.ownerId()));
    }

    /** Cria uma sala privada; cada jogador mantém no máximo uma (a anterior, se vazia, é substituída). */
    public Room create(String ownerId, String name, String password, String map) {
        String n = name == null ? "" : name.trim();
        if (n.length() < 3 || n.length() > 24) throw ApiException.badRequest("invalid_room", "O nome da sala deve ter de 3 a 24 caracteres.");
        if (password == null || password.length() < 3 || password.length() > 32)
            throw ApiException.badRequest("invalid_room_password", "A senha da sala deve ter de 3 a 32 caracteres.");
        if (!MAPS.contains(map)) throw ApiException.badRequest("invalid_map", "Mapa desconhecido.");
        for (Room r : rooms.values()) {
            if (ownerId.equals(r.ownerId()) && !r.inviteOnly()) {
                if (r.size() > 0) throw ApiException.conflict("room_exists", "Você já tem uma sala aberta: " + r.name());
                rooms.remove(r.id());
            }
        }
        String id;
        do id = randomId(); while (rooms.containsKey(id));
        Room room = new Room(id, n, map, config.privateMaxPlayers(), encoder.encode(password), ownerId);
        rooms.put(id, room);
        return room;
    }

    /** Sala só para convidados: a sessão que um jogador abre para os amigos ou a de uma competição. */
    public Room createForGuests(String ownerId, String name, String map, int maxPlayers) {
        if (!GUEST_MAPS.contains(map)) throw ApiException.badRequest("invalid_map", "Mapa desconhecido.");
        rooms.values().removeIf(r -> r.inviteOnly() && r.size() == 0 && ownerId.equals(r.ownerId()));
        String id;
        do id = randomId(); while (rooms.containsKey(id));
        Room room = new Room(id, name, map, Math.min(maxPlayers, config.privateMaxPlayers()), null, ownerId, true);
        room.allow(ownerId);
        rooms.put(id, room);
        return room;
    }

    boolean alive(Room room) { return rooms.get(room.id()) == room; }

    /** Valida a entrada (sala existe, senha, lotação). A inclusão em si é feita pelo handler do WebSocket. */
    public Room checkJoin(String roomId, String password) { return checkJoin(roomId, password, null); }

    /** Quem foi convidado (Room.allow) entra sem senha. */
    public Room checkJoin(String roomId, String password, String userId) {
        Room room = rooms.get(roomId);
        if (room == null) throw ApiException.notFound("room_not_found", "Sala não encontrada.");
        if (room.inviteOnly() && !room.invited(userId)) throw ApiException.notFound("room_not_found", "Sala não encontrada.");
        if (room.passwordHash() != null && !room.invited(userId) && (password == null || !encoder.matches(password, room.passwordHash())))
            throw ApiException.badRequest("wrong_password", "Senha da sala incorreta.");
        if (room.size() >= room.maxPlayers()) throw ApiException.badRequest("room_full", "A sala está cheia.");
        return room;
    }

    /**
     * Ao sair o último jogador, a sala privada é removida. Se ele caiu (lost), ela fica guardada vazia por
     * alguns minutos (cleanup), para ele voltar sozinho quando a internet voltar.
     */
    public void afterLeave(Room room, boolean lost) {
        if (!lost && room.isPrivate() && room.size() == 0) rooms.remove(room.id());
    }

    /** Remove salas privadas vazias há mais de 5 minutos: nunca usadas, ou de quem perdeu a conexão e não voltou. */
    @Scheduled(fixedDelay = 30_000)
    public void cleanup() {
        Instant limit = Instant.now().minus(EMPTY_ROOM_KEPT);
        rooms.values().removeIf(r -> r.isPrivate() && r.size() == 0 && r.emptySince() != null && r.emptySince().isBefore(limit));
    }

    private static String randomId() {
        StringBuilder sb = new StringBuilder(6);
        for (int i = 0; i < 6; i++) sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        return sb.toString();
    }
}
