package br.com.cargame.mp;

import br.com.cargame.garage.ProfileService.Look;
import java.io.IOException;
import java.util.Map;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/** Jogador conectado em uma sala. */
public class Player {
    private final String userId;
    private final String username;
    private final WebSocketSession session;   // já decorado para envio seguro entre threads
    private volatile Look look;
    private volatile Room room;
    private volatile String map;              // mapa em que o jogador está (muda ao atravessar o túnel)
    private volatile int stateFlags;
    private volatile double[] stateValues;
    private volatile Map<String, String> air;       // avião fora do hangar (modelo e pintura); null: nenhum
    private volatile double[] airState;             // último estado dele
    private int airTick;
    private volatile String playerId;         // ID público (social/PlayerIds)
    private volatile String soloMap;          // fora de uma sala: o mapa do treino solo (o jogo dele informa)
    private volatile String place;            // lugar dentro do mapa mostrado aos amigos
    private volatile long signalAt = System.currentTimeMillis();
    private long windowStart;
    private int messagesInWindow;

    public Player(String userId, String username, WebSocketSession session, Look look) {
        this.userId = userId;
        this.username = username;
        this.session = session;
        this.look = look;
    }

    public String userId() { return userId; }
    public String username() { return username; }
    public String playerId() { return playerId; }
    public void playerId(String playerId) { this.playerId = playerId; }
    public String soloMap() { return soloMap; }
    public void soloMap(String map) { this.soloMap = map; }
    public String place() { return place; }
    public void place(String place) { this.place = place; }
    /** Última notícia da conexão (mensagem do jogo ou resposta ao ping do servidor). */
    public long signalAt() { return signalAt; }
    public void signal() { signalAt = System.currentTimeMillis(); }
    public WebSocketSession session() { return session; }
    public Look look() { return look; }
    /** O veículo em uso é uma moto? (corridas e disputas são só de carro) */
    public boolean motorcycle() { return look != null && look.motorcycle(); }
    public void look(Look look) { this.look = look; }
    public Room room() { return room; }
    public void room(Room room) { this.room = room; }
    public String map() { return map; }
    public void map(String map) { this.map = map; }
    public int stateFlags() { return stateFlags; }
    public double[] stateValues() { return stateValues; }
    public void state(int flags, double[] values) {
        this.stateFlags = flags;
        this.stateValues = values;
    }

    public Map<String, String> air() { return air; }
    public double[] airState() { return airState; }
    public void air(Map<String, String> look) { this.air = look; this.airState = null; }
    public void airState(double[] state) { this.airState = state; }
    /** Conta os estados do avião: quem está longe recebe só um a cada tantos. */
    int nextAirTick() { return airTick = (airTick + 1) % 60; }

    public void send(String json) {
        if (!session.isOpen()) return;
        try {
            session.sendMessage(new TextMessage(json));
        } catch (IOException | IllegalStateException e) {
            // conexão caindo: o fechamento remove o jogador da sala
        }
    }

    /** Limite de mensagens por segundo (protege a sala de clientes que inundam a conexão). */
    public synchronized boolean allowMessage(int perSecond) {
        long now = System.currentTimeMillis();
        if (now - windowStart >= 1000) { windowStart = now; messagesInWindow = 0; }
        return ++messagesInWindow <= perSecond;
    }
}
