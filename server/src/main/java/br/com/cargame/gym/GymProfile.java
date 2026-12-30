package br.com.cargame.gym;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.Version;
import org.springframework.data.mongodb.core.mapping.Document;

/** O que um jogador já treinou (coleção "gym_profiles", um documento por conta). Nada aqui muda carro nenhum. */
@Document("gym_profiles")
public class GymProfile {
    /** Um exercício: séries feitas, repetições somadas, melhor série, segundos e metros (cardio). */
    public static class Total {
        public long sets, reps, best, seconds, meters;
    }

    @Id
    private String userId;
    @Version
    private Long version;
    private Map<String, Total> exercises = new LinkedHashMap<>();
    private long matches, wins, losses, draws;

    protected GymProfile() {}

    public GymProfile(String userId) { this.userId = userId; }

    public String getUserId() { return userId; }
    public Map<String, Total> getExercises() { return exercises; }
    public long getMatches() { return matches; }
    public long getWins() { return wins; }
    public long getLosses() { return losses; }
    public long getDraws() { return draws; }

    /** Soma uma série; true se foi a melhor (mais de zero repetições, ou a maior distância em cardio). */
    boolean add(String exercise, int reps, long seconds, long meters) {
        Total t = exercises.computeIfAbsent(exercise, k -> new Total());
        long value = meters > 0 ? meters : reps;
        boolean record = value > t.best;
        t.sets++;
        t.reps += reps;
        t.seconds += seconds;
        t.meters += meters;
        if (record) t.best = value;
        return record;
    }

    long best(String exercise) {
        Total t = exercises.get(exercise);
        return t == null ? 0 : t.best;
    }

    /** outcome: "win", "loss" ou "draw". */
    void match(String outcome) {
        matches++;
        switch (outcome) {
            case "win" -> wins++;
            case "draw" -> draws++;
            default -> losses++;
        }
    }
}
