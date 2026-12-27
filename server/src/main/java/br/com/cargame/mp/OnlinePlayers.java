package br.com.cargame.mp;

import java.util.Collection;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;
import org.springframework.stereotype.Component;

/** Quem está conectado agora (uma conexão ativa por conta), dentro ou fora de uma sala. */
@Component
public class OnlinePlayers {
    private final Map<String, Player> byUser = new ConcurrentHashMap<>();
    private volatile Consumer<Player> evictor = p -> { };

    public Player get(String userId) { return userId == null ? null : byUser.get(userId); }
    public Collection<Player> all() { return byUser.values(); }
    Player put(Player p) { return byUser.put(p.userId(), p); }
    void remove(Player p) { byUser.remove(p.userId(), p); }

    /** Tira o jogador da sala em que está (expulso da competição). Quem sabe fazer isso é o GameSocketHandler. */
    void onEvict(Consumer<Player> evictor) { this.evictor = evictor; }
    void evict(Player p) { evictor.accept(p); }

    public void send(String userId, String json) {
        Player p = get(userId);
        if (p != null) p.send(json);
    }
}
