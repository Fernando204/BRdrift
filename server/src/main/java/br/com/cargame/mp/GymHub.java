package br.com.cargame.mp;

import br.com.cargame.common.ApiException;
import br.com.cargame.gym.GymCatalog;
import br.com.cargame.gym.GymService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * As academias em uso: um GymFloor por cidade e sala (no treino solo, um só do jogador), o relógio delas e a fila que grava as
 * séries fora do salão.
 *
 * Mensagens: gym_enter {city} · gym_exit · gym_start {station} · gym_go · gym_in {k:[[ms, 1|0]…]} · gym_stop {ms, reps} ·
 * gym_challenge {to} · gym_answer {id, yes} · gym_open · gym_join {id} · gym_launch · gym_ready · gym_leave (cliente);
 * gym_room, gym_ok, gym_on, gym_in, gym_sync, gym_rep, gym_off, gym_done, gym_board, gym_invite, gym_invite_end, gym_match,
 * gym_match_end, gym_error (servidor).
 */
@Component
public class GymHub {
    private final Map<String, GymFloor> floors = new ConcurrentHashMap<>();
    private final Map<String, GymFloor> byUser = new ConcurrentHashMap<>();
    private final GymCatalog catalog;
    private final GymService service;
    private final SocialHub social;
    private final ObjectMapper json;
    private final ExecutorService writer = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "gym-save");
        t.setDaemon(true);
        return t;
    });

    public GymHub(GymCatalog catalog, GymService service, SocialHub social, ObjectMapper json) {
        this.catalog = catalog;
        this.service = service;
        this.social = social;
        this.json = json;
    }

    void handle(Player p, String type, JsonNode m) {
        if ("gym_enter".equals(type)) { enter(p, m.path("city").asText()); return; }
        if ("gym_exit".equals(type)) { left(p); return; }
        GymFloor floor = byUser.get(p.userId());
        if (floor == null) throw ApiException.badRequest("gym_outside", "Entre na academia primeiro.");
        floor.handle(p, type, m);
    }

    private void enter(Player p, String city) {
        Room room = p.room();
        if (!catalog.city(city) || room != null && !(GymCatalog.MAP + city).equals(p.map())) throw ApiException.badRequest("gym_city", "Você não está nessa academia.");
        String key = (room == null ? "solo:" + p.userId() : room.id()) + "/" + city;
        GymFloor before = byUser.get(p.userId());
        if (before != null && before != floors.get(key)) left(p);
        // dentro do compute: o salão não é descartado entre ser achado e receber o jogador
        floors.compute(key, (k, f) -> {
            GymFloor floor = f != null ? f : new GymFloor(city, catalog, json, System::currentTimeMillis, (d, who) -> save(d, who, k), social::blocked);
            floor.enter(p);
            byUser.put(p.userId(), floor);
            return floor;
        });
    }

    /** Saiu da academia (porta, túnel, sala) ou caiu. */
    void left(Player p) {
        GymFloor floor = byUser.get(p.userId());
        if (floor == null) return;
        floor.leave(p);
        byUser.remove(p.userId(), floor);
    }

    private void save(GymService.Done d, Player who, String key) {
        writer.execute(() -> {
            try {
                GymService.Outcome o = service.save(d);
                ObjectNode done = json.createObjectNode().put("t", "gym_done").put("ex", d.exercise()).put("reps", d.reps()).put("ms", d.ms()).put("meters", d.meters())
                        .put("best", o.best()).put("personal", o.personal()).put("cityRecord", o.city()).put("serverRecord", o.server()).put("match", d.match() != null);
                who.send(done.toString());
                GymFloor floor = floors.get(key);
                if (floor != null && "barra".equals(d.exercise())) floor.sendAll(json.createObjectNode().put("t", "gym_board").toString());   // placar da parede
            } catch (RuntimeException e) {
                who.send(json.createObjectNode().put("t", "gym_error").put("code", "gym_save").put("message", "Não deu para guardar essa série.").toString());
            }
        });
    }

    @Scheduled(fixedDelay = 100)
    public void tick() {
        for (String key : floors.keySet()) {
            floors.computeIfPresent(key, (k, f) -> {
                if (f.empty()) return null;
                try {
                    f.tick();
                } catch (RuntimeException e) {
                    // um erro num salão não pode parar o relógio dos outros
                }
                return f;
            });
        }
    }
}
