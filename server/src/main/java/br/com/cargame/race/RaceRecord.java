package br.com.cargame.race;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

/** Melhor tempo de um jogador num percurso (coleção "race_records": um documento por percurso e jogador). */
@Document("race_records")
@CompoundIndex(name = "race_ms", def = "{'raceId': 1, 'ms': 1}")
public class RaceRecord {
    @Id
    private String id;          // percurso:jogador
    private String raceId;
    private String userId;
    private String username;
    private String carId;
    private long ms;
    private long score;          // desafio de drift: pontos (maior é melhor)
    private Instant at;

    protected RaceRecord() {}

    public RaceRecord(String raceId, String userId, String username, String carId, long ms) {
        this.id = key(raceId, userId);
        this.raceId = raceId;
        this.userId = userId;
        this.username = username;
        this.carId = carId;
        this.ms = ms;
        this.at = Instant.now();
    }

    public static String key(String raceId, String userId) { return raceId + ":" + userId; }

    public String getId() { return id; }
    public String getRaceId() { return raceId; }
    public String getUserId() { return userId; }
    public String getUsername() { return username; }
    public String getCarId() { return carId; }
    public long getMs() { return ms; }
    public long getScore() { return score; }
    public void setScore(long score) { this.score = score; }
    public Instant getAt() { return at; }

    public void improve(String username, String carId, long ms) {
        this.username = username;
        this.carId = carId;
        this.ms = ms;
        this.at = Instant.now();
    }
}
