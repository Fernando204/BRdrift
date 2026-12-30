package br.com.cargame.gym;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

/** Melhor tentativa de um jogador na barra: uma por cidade e uma geral (city = "*"). Coleção "gym_records". */
@Document("gym_records")
@CompoundIndex(name = "city_reps", def = "{'city': 1, 'reps': -1, 'ms': 1}")
public class GymRecord {
    public static final String ALL = "*";
    @Id
    private String id;          // cidade:jogador
    private String city;
    private String where;       // na geral: a cidade em que ela foi feita
    private String userId;
    private String username;
    private int reps;
    private long ms;            // quando a última repetição valeu: desempata
    private Instant at;

    protected GymRecord() {}

    public GymRecord(String city, String where, String userId, String username, int reps, long ms) {
        this.id = key(city, userId);
        this.city = city;
        this.userId = userId;
        improve(where, username, reps, ms);
    }

    public static String key(String city, String userId) { return city + ":" + userId; }

    public boolean beats(int reps, long ms) { return reps > this.reps || reps == this.reps && ms < this.ms; }

    public void improve(String where, String username, int reps, long ms) {
        this.where = where;
        this.username = username;
        this.reps = reps;
        this.ms = ms;
        this.at = Instant.now();
    }

    public String getCity() { return city; }
    public String getWhere() { return where; }
    public String getUserId() { return userId; }
    public String getUsername() { return username; }
    public int getReps() { return reps; }
    public long getMs() { return ms; }
    public Instant getAt() { return at; }
}
