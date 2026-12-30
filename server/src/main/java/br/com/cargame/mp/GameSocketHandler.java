package br.com.cargame.mp;

import br.com.cargame.auth.SessionsClosed;
import br.com.cargame.aviation.AviationService;
import br.com.cargame.common.ApiException;
import br.com.cargame.garage.ProfileService;
import br.com.cargame.gym.GymCatalog;
import br.com.cargame.taxi.TaxiService;
import br.com.cargame.tuning.NitroService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.PongMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/**
 * Protocolo (JSON, campo "t"):
 *   cliente -> servidor: join {room, password?} · s {p:[números], f:int} · seat {driver} · unseat · map {map}
 *                        · boat_board · boat_leave · boat_state {p:[números]} · club_snapshot {agents} · look · leave · ping
 *   servidor -> cliente: welcome {you, time, room, players, boat} · join {player} · leave {id} · s {id, p, f}
 *                        · seat/unseat {driver, passenger} · map {id, map} · club_host {seed, host, agents?} · club_snapshot {id, agents}
 *                        · boat_seats {pilot, passengers, state?} · boat_state {id, p} · boat_error {message}
 *                        · look {id, look} · nitro {carId, charge, tank, active, empty} · error {code, message}
 *                        · kicked {message} · pong {time}
 * Corridas de rua (RoomRace): cliente -> race_open {race} · race_go · race_leave · race_score {points}; servidor -> race_world, race_event,
 * race_event_del, race_cp, race_finish, race_out, race_result, race_end, race_error.
 * Academias (treinos e disputas de barra): GymHub.
 * Amizades, convites e presença: SocialHub. Corridas e competições de drift entre amigos: PartyHub. A conexão abre logo
 * depois do login, também no menu: estar conectado é estar online.
 * Estado "s": 10 números dirigindo (carro) ou 9 a pé (carro estacionado + personagem: posição, direção do
 * corpo e velocidade); os bits de f dizem se está a pé, no ar, com a porta aberta etc. O servidor não
 * interpreta os números, só limita a quantidade e arredonda.
 * O servidor só repassa o estado de cada carro aos outros jogadores da sala que estão no mesmo mapa
 * (pelo túnel dá para ir de Salto de Pirapora à Enseada do Sol sem sair da sala); a aparência (carro,
 * pintura, altura) vem sempre do banco, então ninguém mostra uma pintura que não comprou.
 * Aviação: cliente -> air {on} (o avião que está fora do hangar, lido do banco) · air_state {p:[AIR_LIMITS]};
 *   servidor -> air {id, look|null} · air_state {id, p}. Quem está a mais de AIR_NEAR m do avião recebe um estado a cada AIR_FAR_EVERY.
 * Nitro: o bit 8192 das flags pede o nitro ligado; o NitroService conta o consumo pelo relógio do servidor
 * e tira o bit do pacote quando não há carga (os outros só veem a chama de quem tem nitro). Ao desligar,
 * acabar ou recusar, o jogador recebe "nitro" com o que ficou no cilindro.
 */
@Component
public class GameSocketHandler extends TextWebSocketHandler {
    private static final int MAX_STATE_VALUES = 16;   // 10 do carro + 4 da carreta (código, x, z, h)
    private static final int MAX_MESSAGES_PER_SECOND = 40;
    /** Sem mensagem nem resposta ao ping do servidor por este tempo: a conexão morreu. */
    private static final long SILENCE_MS = 50_000;
    private static final int MAX_CLUB_AGENTS = 40;
    private static final int MAX_BOAT_STATE_VALUES = 15;
    /** Avião: x, y, z, quaternion, velocidade (3), potência, trem, comandos (3), bits (no chão, piloto a bordo, estol). */
    private static final double[] AIR_LIMITS = {9000, 3500, 9000, 1.001, 1.001, 1.001, 1.001, 400, 400, 400, 1, 1, 1, 1, 1, 15};
    private static final double AIR_NEAR = 1800;
    private static final int AIR_FAR_EVERY = 6;
    private static final int BOAT_PILOT_FLAG = 2048;
    private static final int BOAT_PASSENGER_FLAG = 4096;
    private static final int ON_FOOT_FLAG = 128;
    /** Mapas ligados por túneis (Salto ↔ praia, Salto ↔ Rodovia do Mar, Ilha do Drift ↔ arenas): dentro de uma sala, dá para ir de um ao outro. */
    private static final Set<String> TUNNEL_MAPS = Set.of("salto", "praia", "rodovia", "jua", "tupi", "maraca", "pitanga", "aurora", "itavera",
            "inferno", "orbita", "neon", "show", "sakura");

    /** Cidades com a boate (o interior é o mesmo: quem entra por uma encontra quem entrou pela outra). */
    private static final Set<String> CLUB_MAPS = Set.of("salto", "aurora", "itavera");

    private final RoomService rooms;
    private final ProfileService profiles;
    private final ObjectMapper json;
    private final NitroService nitro;
    private final TaxiHub taxiHub;
    private final TaxiService taxiService;
    private final RaceHub raceHub;
    private final OnlinePlayers online;
    private final SocialHub social;
    private final PartyHub parties;
    private final AviationService aviation;
    private final GymHub gym;
    private final GymCatalog gyms;
    /**
     * Outra janela da mesma conta, enquanto a primeira está numa sala ou competição: não a derruba. Assume quando pedir para
     * entrar numa sala ou quando a primeira sair. Uma por conta.
     */
    private final Map<String, Player> standby = new ConcurrentHashMap<>();

    public GameSocketHandler(RoomService rooms, ProfileService profiles, ObjectMapper json, NitroService nitro,
                             TaxiHub taxiHub, TaxiService taxiService, RaceHub raceHub, OnlinePlayers online, SocialHub social, PartyHub parties,
                             AviationService aviation, GymHub gym, GymCatalog gyms) {
        this.rooms = rooms;
        this.profiles = profiles;
        this.json = json;
        this.nitro = nitro;
        this.taxiHub = taxiHub;
        this.taxiService = taxiService;
        this.raceHub = raceHub;
        this.online = online;
        this.social = social;
        this.parties = parties;
        this.aviation = aviation;
        this.gym = gym;
        this.gyms = gyms;
        online.onEvict(p -> leave(p));
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession raw) {
        String userId = (String) raw.getAttributes().get(SocketAuthInterceptor.USER_ATTR);
        WebSocketSession session = new ConcurrentWebSocketSessionDecorator(raw, 5_000, 256 * 1024);
        Player player = new Player(userId, profiles.username(userId), session, profiles.selectedLook(userId));
        player.playerId(profiles.playerId(userId));
        Player current = online.get(userId);
        boolean sameWindow = current != null && window(raw) != null && window(raw).equals(window(current.session()));   // voltou de uma queda
        if (current != null && !sameWindow && current.session().isOpen() && (current.room() != null || parties.of(userId) != null)) {
            Player waiting = standby.put(userId, player);
            if (waiting != null) kick(waiting);
            player.send(obj("hello").put("you", userId).put("playerId", player.playerId()).put("standby", true).put("time", System.currentTimeMillis()).toString());
            return;
        }
        activate(player);
    }

    /** Número que o jogo sorteia por janela (?w= no endereço do WebSocket): distingue uma reconexão de outra aba. */
    private static String window(WebSocketSession session) {
        String query = session.getUri() == null ? null : session.getUri().getQuery();
        return query != null && query.startsWith("w=") ? query : null;
    }

    /** A conexão passa a ser a da conta; a anterior, se houver, cai. */
    private void activate(Player player) {
        standby.remove(player.userId(), player);
        Player previous = online.put(player);
        if (previous != null && previous != player) {   // a mesma conta entrou de outro lugar: derruba a conexão antiga
            leave(previous, true);
            kick(previous);
        }
        social.connected(player);
    }

    private void kick(Player p) {
        p.send(obj("kicked").put("message", "Sua conta entrou em outra janela.").toString());
        closeQuietly(p.session());
    }

    /** Quem fechou o notebook ou perdeu a rede não avisa: o servidor pergunta (o navegador responde sozinho, mesmo em segundo plano) e fecha. */
    @Scheduled(fixedDelay = 15_000)
    public void checkConnections() {
        long now = System.currentTimeMillis();
        List<Player> all = new ArrayList<>(online.all());
        all.addAll(standby.values());
        for (Player p : all) {
            if (now - p.signalAt() > SILENCE_MS) {
                try {
                    p.session().close(CloseStatus.SESSION_NOT_RELIABLE);
                } catch (IOException ignored) {
                    // já fechada
                }
                gone(p, true);                             // sem rede, o aviso de fechamento pode demorar minutos
            } else {
                try {
                    if (p.session().isOpen()) p.session().sendMessage(new PingMessage());
                } catch (IOException | IllegalStateException ignored) {
                    // caindo: o fechamento cuida
                }
            }
        }
    }

    /** Saiu da conta, trocou a senha ou encerrou a sessão em outro aparelho: a conexão aberta por ela cai na hora. */
    @EventListener
    public void onSessionsClosed(SessionsClosed closed) {
        for (Player player : new Player[] {standby.get(closed.userId()), online.get(closed.userId())}) {   // a que espera primeiro: ela não pode assumir
            if (player == null || !closed.sessionIds().contains((String) player.session().getAttributes().get(SocketAuthInterceptor.SESSION_ATTR))) continue;
            gone(player, false);
            player.send(obj("kicked").put("message", closed.message()).put("session", true).toString());
            closeQuietly(player.session());
        }
    }

    @Override
    protected void handlePongMessage(WebSocketSession session, PongMessage message) {
        Player p = playerOf(session);
        if (p != null) p.signal();
    }

    private Player playerOf(WebSocketSession session) {
        String userId = (String) session.getAttributes().get(SocketAuthInterceptor.USER_ATTR);
        Player player = online.get(userId), waiting = standby.get(userId);
        return player != null && sameSession(player, session) ? player : waiting != null && sameSession(waiting, session) ? waiting : null;
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws IOException {
        Player player = playerOf(session);
        if (player == null) return;                       // conexão antiga, já substituída
        player.signal();
        if (!player.allowMessage(MAX_MESSAGES_PER_SECOND)) return;
        if (message.getPayloadLength() > 16_384) return;
        JsonNode msg;
        try {
            msg = json.readTree(message.getPayload());
        } catch (IOException e) {
            return;
        }
        String type = msg.path("t").asText();
        if (standby.get(player.userId()) == player) {     // em espera: só responde o ping, até querer entrar numa sala
            if ("ping".equals(type)) player.send(obj("pong").put("time", System.currentTimeMillis()).toString());
            if (!"join".equals(type) && !"takeover".equals(type)) return;
            activate(player);
        }
        try {
            switch (type) {
                case "join" -> join(player, msg.path("room").asText(), msg.path("password").asText(null));
                case "s" -> relayState(player, msg);
                case "seat" -> requestPassengerSeat(player, msg.path("driver").asText());
                case "unseat" -> leavePassengerSeat(player);
                case "map" -> changeMap(player, msg.path("map").asText());
                case "boat_board" -> requestBoatBoard(player);
                case "boat_leave" -> leaveBoat(player);
                case "boat_state" -> relayBoatState(player, msg);
                case "air" -> air(player, msg.path("on").asBoolean());
                case "air_state" -> relayAirState(player, msg);
                case "club_snapshot" -> relayClubSnapshot(player, msg);
                case "taxi_toggle" -> taxiToggle(player, msg.path("on").asBoolean());
                case "taxi_request" -> taxiRoom(player).request(player, msg.path("dx").asDouble(Double.NaN),
                        msg.path("dz").asDouble(Double.NaN), taxiService.coins(player.userId()));
                case "taxi_cancel_request" -> taxiRoom(player).cancelRequest(player);
                case "taxi_accept" -> taxiRoom(player).accept(player, msg.path("id").asText());
                case "taxi_board" -> taxiRoom(player).board(player);
                case "taxi_cancel" -> taxiRoom(player).cancel(player);
                case "race_open" -> raceRoom(player).open(player, msg.path("race").asText());
                case "race_go" -> raceRoom(player).go(player);
                case "race_leave" -> raceRoom(player).leave(player);
                case "race_resume" -> raceRoom(player).resume(player, msg.path("id").asText(), msg.path("from").asInt(),
                        times(msg.path("times")), msg.path("score").asLong(-1));
                case "race_score" -> raceRoom(player).score(player, msg.path("points").asLong(0));
                case "look" -> refreshLook(player);
                case "leave" -> leave(player);
                case "ping" -> player.send(obj("pong").put("time", System.currentTimeMillis()).toString());
                default -> {
                    if (type.startsWith("gym_")) gym.handle(player, type, msg);
                    else social.handle(player, type, msg);
                }
            }
        } catch (ApiException e) {
            String code = e.code() == null ? "" : e.code();
            String kind = code.startsWith("taxi_") ? "taxi_error" : code.startsWith("race_") ? "race_error"
                    : code.startsWith("gym_") ? "gym_error" : code.startsWith("invite_") || code.startsWith("party_") ? "social_error" : "error";
            player.send(obj(kind).put("code", code).put("message", e.getMessage()).toString());
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        Player player = playerOf(session);
        if (player != null) {
            // aba fechada (1001) ou saída normal (1000): foi embora; qualquer outra coisa é queda, e a sala dele espera
            boolean lost = status.getCode() != CloseStatus.NORMAL.getCode() && status.getCode() != CloseStatus.GOING_AWAY.getCode();
            // no meio de uma disputa entre amigos, recarregar a página também é queda: a vaga espera um pouco
            if (status.getCode() == CloseStatus.GOING_AWAY.getCode() && social.competing(player.userId())) lost = true;
            gone(player, lost);
        }
    }

    private void gone(Player player, boolean lost) {
        String userId = player.userId();
        if (standby.remove(userId, player) || online.get(userId) != player) return;
        online.remove(player);
        leave(player, lost);
        nitro.stop(userId, System.currentTimeMillis());
        social.disconnected(player, lost);
        Player waiting = standby.get(userId);
        if (waiting != null) activate(waiting);           // a outra janela da conta assume
    }

    private void join(Player player, String roomId, String password) {
        Room room = rooms.checkJoin(roomId, password, player.userId());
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
        welcome.set("club", clubInfo(room));
        welcome.set("boat", boatInfo(room));
        ArrayNode list = welcome.putArray("players");
        for (Player other : room.players()) if (other != player) list.add(describe(other));
        player.send(welcome.toString());
        sendTaxiWorld(player, room);
        raceHub.of(room).onJoin(player);
        ObjectNode joined = obj("join");
        joined.set("player", describe(player));
        broadcast(room, player, joined.toString());
        social.touch(player.userId());
    }

    private RoomTaxi taxiRoom(Player player) {
        Room room = player.room();
        if (room == null) throw ApiException.badRequest("taxi_room", "Entre em uma sala para usar o táxi.");
        return taxiHub.of(room);
    }

    private RoomRace raceRoom(Player player) {
        Room room = player.room();
        if (room == null) throw ApiException.badRequest("race_room", "Entre em uma sala para correr.");
        return raceHub.of(room);
    }

    private void taxiToggle(Player player, boolean on) {
        taxiRoom(player).toggle(player, on, on ? taxiService.career(player.userId()).level() : 0);
    }

    /** Quem entra (ou volta) recebe o táxi como está: passageiros, taxistas em serviço, a corrida em andamento e a carreira. */
    private void sendTaxiWorld(Player player, Room room) {
        player.send(taxiHub.of(room).world(player).toString());
        ObjectNode career = obj("taxi_profile");
        career.set("career", json.valueToTree(taxiService.career(player.userId())));
        player.send(career.toString());
    }

    private void relayState(Player player, JsonNode msg) {
        Room room = player.room();
        JsonNode p = msg.path("p");
        if (room == null || !p.isArray() || p.size() > MAX_STATE_VALUES) return;
        int flags = msg.path("f").asInt(0);
        flags = nitroFlag(player, flags);
        double[] state = new double[p.size()];
        for (int i = 0; i < p.size(); i++) {
            JsonNode v = p.get(i);
            double d = v.asDouble();
            if (!Double.isFinite(d)) return;
            state[i] = d;
        }
        player.state(flags, state);
        if ((flags & 128) != 0) broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        taxiHub.of(room).onState(player);
        raceHub.of(room).onState(player);
        parties.onState(player);
        ObjectNode out = obj("s").put("id", player.userId()).put("f", flags);
        ArrayNode values = out.putArray("p");
        for (double d : state) values.add(Math.round(d * 1000) / 1000.0);
        String text = out.toString();
        for (Player other : room.players()) if (other != player && Objects.equals(other.map(), player.map())) other.send(text);
    }

    /** Nitro pedido no pacote: o servidor conta o consumo e só deixa o bit seguir se houver carga. */
    private int nitroFlag(Player player, int flags) {
        boolean want = (flags & NitroService.FLAG) != 0 && (flags & ON_FOOT_FLAG) == 0;
        if (!want && !nitro.isActive(player.userId())) return flags & ~NitroService.FLAG;
        String carId = player.look().id() != null ? player.look().id() : player.look().carId();   // o carro em uso (pelo id)
        NitroService.Update u = nitro.update(player.userId(), carId, want, System.currentTimeMillis(), NitroService.SOCKET_MAX_GAP_MS);
        if (u.report()) {
            player.send(obj("nitro").put("carId", carId).put("charge", u.charge()).put("tank", u.tank())
                    .put("active", u.allowed()).put("empty", u.empty()).toString());
        }
        return u.allowed() ? flags : flags & ~NitroService.FLAG;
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
                || taxiHub.of(room).hasNpcOnboard(driverId)   // o banco do passageiro já tem o passageiro NPC do táxi
                || social.blocked(driverId, passenger.userId())
                || !room.claimPassenger(driverId, passenger.userId())) {
            passenger.send(obj("seat_error").put("message", "O banco do passageiro não está disponível.").toString());
            return;
        }
        broadcast(room, null, obj("seat").put("driver", driverId).put("passenger", passenger.userId()).toString());
        taxiHub.of(room).onSeat(driverId, passenger.userId());
    }

    private void leavePassengerSeat(Player passenger) {
        Room room = passenger.room();
        if (room == null) return;
        String driverId = room.releasePassenger(passenger.userId());
        if (driverId != null) {
            broadcastUnseat(room, driverId, passenger.userId());
            taxiHub.of(room).onUnseat(driverId, passenger.userId());
        }
    }

    private void requestBoatBoard(Player player) {
        Room room = player.room();
        if (room == null || !"praia".equals(player.map()) || (player.stateFlags() & 128) == 0
                || (player.stateFlags() & (BOAT_PILOT_FLAG | BOAT_PASSENGER_FLAG)) != 0
                || room.claimBoatSeat(player.userId()) == Integer.MIN_VALUE) {
            player.send(obj("boat_error").put("message", "Não há lugar disponível no barco.").toString());
            return;
        }
        broadcastBoatInfo(room);
    }

    private void leaveBoat(Player player) {
        Room room = player.room();
        if (room != null && room.leaveBoat(player.userId())) broadcastBoatInfo(room);
    }

    private void relayBoatState(Player player, JsonNode msg) {
        Room room = player.room();
        JsonNode values = msg.path("p");
        if (room == null || !"praia".equals(player.map()) || !values.isArray()
                || values.size() != MAX_BOAT_STATE_VALUES || !validBoatState(values)
                || !room.boatState(player.userId(), values)) {
            player.send(obj("boat_error").put("message", "Estado do barco inválido.").toString());
            return;
        }
        ObjectNode out = obj("boat_state").put("id", player.userId());
        ArrayNode state = out.putArray("p");
        for (JsonNode value : values) state.add(Math.round(value.asDouble() * 1000) / 1000.0);
        String text = out.toString();
        for (Player other : room.players()) {
            if (other != player && "praia".equals(other.map())) other.send(text);
        }
    }

    private static boolean validBoatState(JsonNode values) {
        double[] limits = {2000, 2000, 100, 100, 100, 100, 20, 100, 100, 100, 100, 100, 100, 1.2, 1.2};
        for (int i = 0; i < limits.length; i++) {
            JsonNode value = values.get(i);
            if (!value.isNumber() || !Double.isFinite(value.asDouble())
                    || Math.abs(value.asDouble()) > limits[i]) return false;
        }
        return true;
    }

    /** O avião do jogador entrou no mundo (ou saiu dele). O modelo e a pintura vêm do banco, como os dos carros. */
    private void air(Player player, boolean on) {
        Room room = player.room();
        player.air(on ? aviation.outLook(player.userId()) : null);
        if (room == null) return;
        ObjectNode out = obj("air").put("id", player.userId());
        out.set("look", json.valueToTree(player.air()));
        broadcast(room, player, out.toString());
    }

    private void relayAirState(Player player, JsonNode msg) {
        Room room = player.room();
        JsonNode p = msg.path("p");
        if (room == null || player.air() == null || !p.isArray() || p.size() != AIR_LIMITS.length) return;
        double[] state = new double[AIR_LIMITS.length];
        for (int i = 0; i < state.length; i++) {
            state[i] = p.get(i).asDouble(Double.NaN);
            if (!(Math.abs(state[i]) <= AIR_LIMITS[i])) return;      // NaN também cai aqui
            state[i] = Math.round(state[i] * 10_000) / 10_000.0;
        }
        player.airState(state);
        ObjectNode out = obj("air_state").put("id", player.userId());
        out.set("p", json.valueToTree(state));
        String text = out.toString();
        boolean everyone = player.nextAirTick() % AIR_FAR_EVERY == 0;
        for (Player other : room.players()) {
            if (other == player || !Objects.equals(other.map(), player.map())) continue;
            if (everyone || airDistance(other, state) < AIR_NEAR) other.send(text);
        }
    }

    /** Do avião a outro jogador: onde está o avião dele ou o personagem e o carro. */
    private static double airDistance(Player other, double[] plane) {
        double[] o = other.airState(), s = other.stateValues();
        if (o != null) return Math.hypot(o[0] - plane[0], o[2] - plane[2]);
        if (s == null || s.length < 2) return 0;
        int at = (other.stateFlags() & ON_FOOT_FLAG) != 0 && s.length >= 5 ? 3 : 0;
        return Math.hypot(s[at] - plane[0], s[at + 1] - plane[2]);
    }

    private void broadcastUnseat(Room room, String driverId, String passengerId) {
        if (passengerId == null) return;
        broadcast(room, null, obj("unseat").put("driver", driverId).put("passenger", passengerId).toString());
    }

    /** Atravessou o túnel: a partir de agora vê (e é visto por) quem está no mesmo mapa. */
    private void changeMap(Player player, String map) {
        Room room = player.room();
        if (room == null || map.equals(player.map())) return;
        String previousMap = player.map();
        boolean tunnel = TUNNEL_MAPS.contains(map) && TUNNEL_MAPS.contains(previousMap);
        boolean clubDoor = (CLUB_MAPS.contains(previousMap) && "club".equals(map))
                || ("club".equals(previousMap) && CLUB_MAPS.contains(map));
        // academia: a porta só liga a rua à academia da mesma cidade
        boolean gymDoor = map.equals(GymCatalog.cityOf(previousMap)) && gyms.city(map) || String.valueOf(previousMap).equals(GymCatalog.cityOf(map)) && gyms.city(previousMap);
        if (!tunnel && !clubDoor && !gymDoor)
            throw ApiException.badRequest("invalid_map", "Esse mapa não é ligado pelo túnel.");
        if (!"praia".equals(map) && room.leaveBoat(player.userId())) broadcastBoatInfo(room);
        broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        String driverId = room.releasePassenger(player.userId());
        if (driverId != null) broadcastUnseat(room, driverId, player.userId());
        gym.left(player);
        player.map(map);
        player.airState(null);
        taxiHub.of(room).onMapChange(player);
        raceHub.of(room).onMapChange(player);
        social.touch(player.userId());
        broadcast(room, player, obj("map").put("id", player.userId()).put("map", map).toString());
        if ("praia".equals(map)) player.send(boatInfo(room).toString());
        if ("club".equals(map) || "club".equals(previousMap)) {
            room.electClubHost();
            broadcastClubInfo(room);
        }
    }

    private void relayClubSnapshot(Player player, JsonNode msg) {
        Room room = player.room();
        JsonNode agents = msg.path("agents");
        if (room == null || !"club".equals(player.map()) || !agents.isArray()
                || agents.size() > MAX_CLUB_AGENTS || !validClubSnapshot(agents)
                || !room.clubSnapshot(player.userId(), agents)) {
            throw ApiException.badRequest("invalid_club_state", "Estado compartilhado da boate inválido.");
        }
        ObjectNode out = obj("club_snapshot").put("id", player.userId());
        out.set("agents", agents.deepCopy());
        String text = out.toString();
        for (Player other : room.players()) {
            if (other != player && "club".equals(other.map())) other.send(text);
        }
    }

    private static boolean validClubSnapshot(JsonNode agents) {
        Set<Integer> ids = new HashSet<>();
        for (JsonNode agent : agents) {
            JsonNode id = agent.path("id");
            if (!agent.isObject() || !id.isIntegralNumber() || id.asInt() < 0 || id.asInt() >= MAX_CLUB_AGENTS
                    || !ids.add(id.asInt()) || !finite(agent, "x", -30, 30) || !finite(agent, "y", 0, 10)
                    || !finite(agent, "z", -30, 30) || !finite(agent, "h", -100, 100)
                    || !finite(agent, "speed", 0, 10) || !finite(agent, "rate", 0, 5)
                    || !finite(agent, "phase", 0, 1)
                    || (agent.hasNonNull("pose") && (!agent.path("pose").isTextual() || agent.path("pose").asText().length() > 32))
                    || (agent.has("prop") && !agent.path("prop").isBoolean())) {
                return false;
            }
        }
        return true;
    }

    private static boolean finite(JsonNode node, String key, double min, double max) {
        JsonNode value = node.path(key);
        return value.isNumber() && Double.isFinite(value.asDouble()) && value.asDouble() >= min && value.asDouble() <= max;
    }

    private ObjectNode clubInfo(Room room) {
        ObjectNode info = obj("club_host").put("seed", room.clubSeed());
        String host = room.clubHostId();
        if (host != null) info.put("host", host);
        JsonNode snapshot = room.clubSnapshot();
        if (snapshot != null) info.set("agents", snapshot);
        return info;
    }

    private ObjectNode boatInfo(Room room) {
        ObjectNode info = obj("boat_seats");
        String pilot = room.boatPilotId();
        if (pilot != null) info.put("pilot", pilot);
        ArrayNode passengers = info.putArray("passengers");
        room.boatPassengers().forEach((id, seat) -> passengers.addObject().put("id", id).put("seat", seat));
        JsonNode state = room.boatState();
        if (state != null) info.set("state", state);
        return info;
    }

    private void broadcastBoatInfo(Room room) {
        String text = boatInfo(room).toString();
        for (Player player : room.players()) player.send(text);
    }

    private void broadcastClubInfo(Room room) {
        String text = clubInfo(room).toString();
        for (Player player : room.players()) player.send(text);
    }

    /** Depois de passar na oficina ou trocar de carro: recarrega a aparência do banco e avisa a sala. */
    private void refreshLook(Player player) {
        nitro.stop(player.userId(), System.currentTimeMillis());   // pode ter trocado de carro
        player.look(profiles.selectedLook(player.userId()));
        parties.lookChanged(player);
        social.touch(player.userId());
        Room room = player.room();
        if (room == null) return;
        broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        ObjectNode out = obj("look").put("id", player.userId());
        out.set("look", json.valueToTree(player.look()));
        broadcast(room, player, out.toString());
    }

    private void leave(Player player) {
        leave(player, false);
    }

    private void leave(Player player, boolean lost) {
        nitro.stop(player.userId(), System.currentTimeMillis());
        gym.left(player);
        Room room = player.room();
        if (room == null) return;
        if (room.leaveBoat(player.userId())) broadcastBoatInfo(room);
        broadcastUnseat(room, player.userId(), room.releaseDriver(player.userId()));
        String driverId = room.releasePassenger(player.userId());
        if (driverId != null) broadcastUnseat(room, driverId, player.userId());
        room.remove(player.userId());
        taxiHub.of(room).onLeave(player);
        raceHub.of(room).onLeave(player, lost);
        player.room(null);
        player.air(null);
        parties.leftRoom(player, room, lost);
        social.touch(player.userId());
        broadcast(room, player, obj("leave").put("id", player.userId()).toString());
        room.electClubHost();
        broadcastClubInfo(room);
        rooms.afterLeave(room, lost);
        if (room.isPrivate() && room.size() == 0) {
            taxiHub.drop(room);
            if (!lost) raceHub.drop(room);           // caiu: a corrida dele espera a volta (o RaceHub descarta depois)
        }
    }

    /** Tempos dos checkpoints passados sem conexão (ms desde a largada). */
    private static long[] times(JsonNode list) {
        long[] out = new long[Math.min(list.size(), 256)];
        for (int i = 0; i < out.length; i++) out[i] = list.get(i).asLong(0);
        return out;
    }

    private void broadcast(Room room, Player except, String text) {
        for (Player p : room.players()) if (p != except) p.send(text);
    }

    private ObjectNode describe(Player p) {
        ObjectNode node = json.createObjectNode().put("id", p.userId()).put("name", p.username()).put("map", p.map());
        String driverId = p.room() == null ? null : p.room().passengerDriver(p.userId());
        if (driverId != null) node.put("seatDriverId", driverId);
        node.set("look", json.valueToTree(p.look()));
        if (p.air() != null) {
            node.set("air", json.valueToTree(p.air()));
            if (p.airState() != null) node.set("airState", json.valueToTree(p.airState()));
        }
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
