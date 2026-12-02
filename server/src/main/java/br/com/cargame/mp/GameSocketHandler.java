package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.garage.ProfileService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/**
 * Protocolo (JSON, campo "t"):
 *   cliente -> servidor: join {room, password?} · s {p:[números], f:int} · seat {driver} · unseat · map {map} · look · leave · ping
 *   servidor -> cliente: welcome {you, time, room, players} · join {player} · leave {id} · s {id, p, f}
 *                        · seat/unseat {driver, passenger} · map {id, map} · look {id, look} · error {code, message} · kicked {message} · pong {time}
 * Estado "s": 9 números dirigindo (carro) ou 8 a pé (carro estacionado + personagem: posição, direção do
 * corpo e velocidade); os bits de f dizem se está a pé, no ar, com a porta aberta etc. O servidor não
 * interpreta os números, só limita a quantidade e arredonda.
 * O servidor só repassa o estado de cada carro aos outros jogadores da sala que estão no mesmo mapa
 * (pelo túnel dá para ir de Salto de Pirapora à Enseada do Sol sem sair da sala); a aparência (carro,
 * pintura, altura) vem sempre do banco, então ninguém mostra uma pintura que não comprou.
 */
@Component
public class GameSocketHandler extends TextWebSocketHandler {
    private static final int MAX_STATE_VALUES = 12;
    private static final int MAX_MESSAGES_PER_SECOND = 40;
    /** Mapas ligados pelo túnel: dentro de uma sala, dá para ir de um ao outro. */
    private static final Set<String> TUNNEL_MAPS = Set.of("salto", "praia");

    private final RoomService rooms;
    private final ProfileService profiles;
    private final ObjectMapper json;
    private final Map<String, Player> online = new ConcurrentHashMap<>();

    public GameSocketHandler(RoomService rooms, ProfileService profiles, ObjectMapper json) {
        this.rooms = rooms;
        this.profiles = profiles;
        this.json = json;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession raw) {
        String userId = (String) raw.getAttributes().get(SocketAuthInterceptor.USER_ATTR);
        WebSocketSession session = new ConcurrentWebSocketSessionDecorator(raw, 5_000, 256 * 1024);
        Player player = new Player(userId, profiles.username(userId), session, profiles.selectedLook(userId));
        Player previous = online.put(userId, player);
        if (previous != null) {   // a mesma conta entrou de outro lugar: derruba a conexão antiga
            leave(previous);
            previous.send(obj("kicked").put("message", "Sua conta entrou em outra janela.").toString());
            closeQuietly(previous.session());
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws IOException {
        Player player = online.get((String) session.getAttributes().get(SocketAuthInterceptor.USER_ATTR));
        if (player == null || !sameSession(player, session)) return;   // conexão antiga, já substituída
        if (!player.allowMessage(MAX_MESSAGES_PER_SECOND)) return;
        JsonNode msg;
        try {
            msg = json.readTree(message.getPayload());
        } catch (IOException e) {
            return;
        }
        String type = msg.path("t").asText();
        try {
            switch (type) {
                case "join" -> join(player, msg.path("room").asText(), msg.path("password").asText(null));
                case "s" -> relayState(player, msg);
                case "seat" -> requestPassengerSeat(player, msg.path("driver").asText());
                case "unseat" -> leavePassengerSeat(player);
                case "map" -> changeMap(player, msg.path("map").asText());
                case "look" -> refreshLook(player);
                case "leave" -> leave(player);
                case "ping" -> player.send(obj("pong").put("time", System.currentTimeMillis()).toString());
                default -> { }
            }
        } catch (ApiException e) {
            player.send(obj("error").put("code", e.code()).put("message", e.getMessage()).toString());
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        String userId = (String) session.getAttributes().get(SocketAuthInterceptor.USER_ATTR);
        Player player = online.get(userId);
        if (player != null && sameSession(player, session)) {
            online.remove(userId);
            leave(player);
        }
    }

    private void join(Player player, String roomId, String password) {
        Room room = rooms.checkJoin(roomId, password);
        if (player.room() == room) return;
        leave(player);
        player.look(profiles.selectedLook(player.userId()));
        if (!room.add(player)) throw ApiException.badRequest("room_full", "A sala está cheia.");
        player.room(room);
        player.map(room.map());                  // todo mundo entra no mapa da sala
        player.state(0, null);
        // time: relógio do servidor (ms), para o ciclo de dia e noite ser igual para todos
        ObjectNode welcome = obj("welcome").put("you", player.userId()).put("time", System.currentTimeMillis());
        welcome.set("room", json.valueToTree(rooms.info(room, player.userId())));
        ArrayNode list = welcome.putArray("players");
        for (Player other : room.players()) if (other != player) list.add(describe(other));
        player.send(welcome.toString());
        ObjectNode joined = obj("join");
        joined.set("player", describe(player));
        broadcast(room, player, joined.toString());
    }

    private void relayState(Player player, JsonNode msg) {
        Room room = player.room();
        JsonNode p = msg.path("p");
        if (room == null || !p.isArray() || p.size() > MAX_STATE_VALUES) return;
        int flags = msg.path("f").asInt(0);
        double[] state = new double[p.size()];
        for (int i = 0; i < p.size(); i++) {
            JsonNode v = p.get(i);
            double d = v.asDouble();
            if (!Double.isFinite(d)) return;
            state[i] = d;
        }
        player.state(flags, state);
        if ((flags & 128) != 0) broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        ObjectNode out = obj("s").put("id", player.userId()).put("f", flags);
        ArrayNode values = out.putArray("p");
        for (double d : state) values.add(Math.round(d * 1000) / 1000.0);
        String text = out.toString();
        for (Player other : room.players()) if (other != player && Objects.equals(other.map(), player.map())) other.send(text);
    }

    private void requestPassengerSeat(Player passenger, String driverId) {
        Room room = passenger.room();
        Player driver = room == null ? null : room.players().stream()
                .filter(p -> p.userId().equals(driverId)).findFirst().orElse(null);
        double[] passengerState = passenger.stateValues();
        double[] driverState = driver == null ? null : driver.stateValues();
        if (room == null || driver == null || !Objects.equals(passenger.map(), driver.map())
                || driverState == null || passengerState == null
                || (driver.stateFlags() & (128 | 1024)) != 0 || (passenger.stateFlags() & 128) == 0
                || passengerState.length < 5 || driverState.length < 3
                || Math.hypot(passengerState[3] - driverState[0], passengerState[4] - driverState[1]) > 5
                || !room.claimPassenger(driverId, passenger.userId())) {
            passenger.send(obj("seat_error").put("message", "O banco do passageiro não está disponível.").toString());
            return;
        }
        broadcast(room, null, obj("seat").put("driver", driverId).put("passenger", passenger.userId()).toString());
    }

    private void leavePassengerSeat(Player passenger) {
        Room room = passenger.room();
        if (room == null) return;
        String driverId = room.releasePassenger(passenger.userId());
        if (driverId != null) broadcastUnseat(room, driverId, passenger.userId());
    }

    private void broadcastUnseat(Room room, String driverId, String passengerId) {
        if (passengerId == null) return;
        broadcast(room, null, obj("unseat").put("driver", driverId).put("passenger", passengerId).toString());
    }

    /** Atravessou o túnel: a partir de agora vê (e é visto por) quem está no mesmo mapa. */
    private void changeMap(Player player, String map) {
        Room room = player.room();
        if (room == null || map.equals(player.map())) return;
        if (!TUNNEL_MAPS.contains(map) || !TUNNEL_MAPS.contains(player.map()))
            throw ApiException.badRequest("invalid_map", "Esse mapa não é ligado pelo túnel.");
        broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        String driverId = room.releasePassenger(player.userId());
        if (driverId != null) broadcastUnseat(room, driverId, player.userId());
        player.map(map);
        broadcast(room, player, obj("map").put("id", player.userId()).put("map", map).toString());
    }

    /** Depois de passar na oficina ou trocar de carro: recarrega a aparência do banco e avisa a sala. */
    private void refreshLook(Player player) {
        player.look(profiles.selectedLook(player.userId()));
        Room room = player.room();
        if (room == null) return;
        broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        ObjectNode out = obj("look").put("id", player.userId());
        out.set("look", json.valueToTree(player.look()));
        broadcast(room, player, out.toString());
    }

    private void leave(Player player) {
        Room room = player.room();
        if (room == null) return;
        broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        String driverId = room.releasePassenger(player.userId());
        if (driverId != null) broadcastUnseat(room, driverId, player.userId());
        room.remove(player.userId());
        player.room(null);
        broadcast(room, player, obj("leave").put("id", player.userId()).toString());
        rooms.afterLeave(room);
    }

    private void broadcast(Room room, Player except, String text) {
        for (Player p : room.players()) if (p != except) p.send(text);
    }

    private ObjectNode describe(Player p) {
        ObjectNode node = json.createObjectNode().put("id", p.userId()).put("name", p.username()).put("map", p.map());
        String driverId = p.room() == null ? null : p.room().passengerDriver(p.userId());
        if (driverId != null) node.put("seatDriverId", driverId);
        node.set("look", json.valueToTree(p.look()));
        return node;
    }

    private ObjectNode obj(String type) {
        return json.createObjectNode().put("t", type);
    }

    private static boolean sameSession(Player player, WebSocketSession session) {
        return player.session().getId().equals(session.getId());
    }

    private static void closeQuietly(WebSocketSession session) {
        try {
            session.close(CloseStatus.POLICY_VIOLATION);
        } catch (IOException ignored) {
            // já fechada
        }
    }
}
