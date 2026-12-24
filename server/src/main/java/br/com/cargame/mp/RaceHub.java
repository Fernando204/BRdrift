package br.com.cargame.mp;

import br.com.cargame.race.RaceService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Um RoomRace por sala, o relógio que move as largadas e a fila que grava os prêmios fora da sala. */
@Component
public class RaceHub {
    private final Map<Room, RoomRace> byRoom = new ConcurrentHashMap<>();
    private final ObjectMapper json;
    private final RaceService service;
    private final TaxiHub taxiHub;
    private final ExecutorService settler = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "race-settle");
        t.setDaemon(true);
        return t;
    });
    private final Random random = new Random();

    public RaceHub(ObjectMapper json, RaceService service, TaxiHub taxiHub) {
        this.json = json;
        this.service = service;
        this.taxiHub = taxiHub;
    }

    public RoomRace of(Room room) {
        return byRoom.computeIfAbsent(room, r -> new RoomRace(r, json, service.catalog(), service, service.config(), settler,
                System::currentTimeMillis, random, id -> taxiHub.of(r).hasRide(id)));
    }

    public void drop(Room room) {
        byRoom.remove(room);
    }

    @Scheduled(fixedDelay = 500)
    public void tick() {
        for (Map.Entry<Room, RoomRace> entry : byRoom.entrySet()) {
            RoomRace race = entry.getValue();
            try {
                race.tick();
                if (entry.getKey().isPrivate() && race.idle()) byRoom.remove(entry.getKey(), race);   // sala privada vazia e ninguém para voltar
            } catch (RuntimeException e) {
                // um erro numa sala não pode parar o relógio das outras
            }
        }
    }
}
