package br.com.cargame.gym;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/** Cada vez que o recorde do servidor na barra caiu (coleção "gym_milestones"): a história do recorde. */
@Document("gym_milestones")
public class GymMilestone {
    @Id
    private String id;          // o número de repetições: cada marca tem um só dono, o primeiro
    private int reps;
    private String userId;
    private String username;
    private String city;
    private Instant at = Instant.now();

    protected GymMilestone() {}

    public GymMilestone(int reps, String userId, String username, String city) {
        this.id = Integer.toString(reps);
        this.reps = reps;
        this.userId = userId;
        this.username = username;
        this.city = city;
    }

    public int getReps() { return reps; }
    public String getUserId() { return userId; }
    public String getUsername() { return username; }
    public String getCity() { return city; }
    public Instant getAt() { return at; }
}
