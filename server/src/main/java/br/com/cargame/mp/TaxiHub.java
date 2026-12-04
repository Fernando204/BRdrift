package br.com.cargame.mp;

import br.com.cargame.taxi.TaxiService;
import br.com.cargame.taxi.TaxiSpots;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Um RoomTaxi por sala, o relógio de 1 s que o move e a fila que grava os pagamentos fora da sala. */
@Component
public class TaxiHub {
    private final Map<Room, RoomTaxi> byRoom = new ConcurrentHashMap<>();
    private final ObjectMapper json;
    private final TaxiSpots spots;
    private final TaxiService service;
    private final ExecutorService settler = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "taxi-settle");
        t.setDaemon(true);
        return t;
    });
    private final Random random = new Random();

    public TaxiHub(ObjectMapper json, TaxiSpots spots, TaxiService service) {
        this.json = json;
        this.spots = spots;
        this.service = service;
    }

    public RoomTaxi of(Room room) {
        return byRoom.computeIfAbsent(room, r -> new RoomTaxi(r, json, spots, service, settler, System::currentTimeMillis, random));
    }

    public void drop(Room room) {
        byRoom.remove(room);
    }

    @Scheduled(fixedDelay = 1000)
    public void tick() {
        for (RoomTaxi taxi : byRoom.values()) {
            try {
                taxi.tick();
            } catch (RuntimeException e) {
                // um erro numa sala não pode parar o relógio das outras
            }
        }
    }
}
