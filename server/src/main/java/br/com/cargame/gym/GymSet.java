package br.com.cargame.gym;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

/** Uma série ou disputa feita (coleção "gym_history"; ficam as últimas GymService.HISTORY de cada jogador). */
@Document("gym_history")
@CompoundIndex(name = "user_at", def = "{'userId': 1, 'at': -1}")
public class GymSet {
    @Id
    private String id;
    private String userId;
    private String exercise;
    private String city;
    private int reps;
    private long seconds;
    private long meters;
    private Integer place;      // disputa: colocação e quantos eram; null: treino
    private Integer of;
    private String outcome;
    private Instant at = Instant.now();

    protected GymSet() {}

    public GymSet(String userId, String exercise, String city, int reps, long seconds, long meters) {
        this.userId = userId;
        this.exercise = exercise;
        this.city = city;
        this.reps = reps;
        this.seconds = seconds;
        this.meters = meters;
    }

    public GymSet match(int place, int of, String outcome) {
        this.place = place;
        this.of = of;
        this.outcome = outcome;
        return this;
    }

    public String getExercise() { return exercise; }
    public String getCity() { return city; }
    public int getReps() { return reps; }
    public long getSeconds() { return seconds; }
    public long getMeters() { return meters; }
    public Integer getPlace() { return place; }
    public Integer getOf() { return of; }
    public String getOutcome() { return outcome; }
    public Instant getAt() { return at; }
}
