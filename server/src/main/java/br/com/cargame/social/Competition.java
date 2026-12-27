package br.com.cargame.social;

import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

/** Resultado gravado de uma corrida ou competição de drift entre amigos (só o que o servidor mediu). */
@Document("competitions")
@CompoundIndex(name = "players_at", def = "{'players': 1, 'at': -1}")
public class Competition {
    /** ms, bestLap: corridas; score, best: drift. place 0: não completou (out diz por quê). */
    public record Row(String userId, String playerId, String name, String carId, int place, Long ms, Long bestLap, Long score, Long best, String out) {}

    @Id
    private String id;
    private String kind;
    private String track;
    private String mode;
    private String hostId;
    private List<String> players;
    private String winner;
    private List<Row> rows;
    private Instant at;

    protected Competition() {}

    public Competition(String kind, String track, String mode, String hostId, List<Row> rows, Instant at) {
        this.kind = kind;
        this.track = track;
        this.mode = mode;
        this.hostId = hostId;
        this.players = rows.stream().map(Row::userId).toList();
        this.winner = rows.stream().filter(r -> r.place() == 1).map(Row::userId).findFirst().orElse(null);
        this.rows = rows;
        this.at = at;
    }

    public String getId() { return id; }
    public String getKind() { return kind; }
    public String getTrack() { return track; }
    public String getMode() { return mode; }
    public String getHostId() { return hostId; }
    public List<String> getPlayers() { return players; }
    public String getWinner() { return winner; }
    public List<Row> getRows() { return rows; }
    public Instant getAt() { return at; }
}
