package br.com.cargame.mp;

import br.com.cargame.race.CircuitCatalog.Circuit;
import br.com.cargame.social.Competition;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Uma competição entre amigos: quem está nela, as regras escolhidas e em que ponto está. Só o PartyHub mexe (com o lock dela). */
final class Party {
    static final String RACE = "race", DRIFT = "drift";
    static final int MIN_PLAYERS = 2, MAX_PLAYERS = 8;

    /** LOBBY: sala de preparação · LOADING: indo para a pista · RUN: valendo · BREAK: placar entre rodadas. */
    enum Phase { LOBBY, LOADING, RUN, BREAK }

    static final class Member {
        final String userId, playerId, name;
        String carId, classId;
        int note, rank;
        boolean ready, loaded, playing;
        long awaySince;
        String out;                                    // fora desta disputa (motivo)
        DriftJudge judge;                              // rodada em andamento
        final List<Long> rounds = new ArrayList<>();
        long best;                                     // melhor drift da competição

        Member(Player p) {
            userId = p.userId();
            playerId = p.playerId();
            name = p.username();
        }

        void clearRun() {
            loaded = playing = false;
            out = null;
            judge = null;
            rounds.clear();
            best = 0;
        }
    }

    final String id, kind;
    final Map<String, Member> members = new LinkedHashMap<>();
    final long createdAt;
    String hostId;
    Phase phase = Phase.LOBBY;

    // regras (o anfitrião escolhe; o servidor confere)
    Circuit circuit;
    int maxPlayers = MAX_PLAYERS;
    int laps = 3;
    boolean attack;                                    // corrida: vale a melhor volta, e não a chegada
    int maxClass = -1;                                 // -1: qualquer carro
    int rounds = 3, roundSeconds = 90;
    boolean solo;                                      // drift: um de cada vez
    String criterion = "soma";                         // soma | drift (melhor drift) | rodada (melhor rodada)

    // disputa em andamento
    Room room;
    long deadline, goAt, endAt;
    int round;                                         // 1..rounds
    final List<String> order = new ArrayList<>();      // drift individual: ordem de entrada
    int turn;
    volatile List<RoomRace.FriendRow> raceRows;        // chegada da corrida, deixada pelo RoomRace para o próximo tick
    List<Competition.Row> results;
    String resultMode;
    String resultTrack;

    Party(String id, String kind, Circuit circuit, long now) {
        this.id = id;
        this.kind = kind;
        this.circuit = circuit;
        this.createdAt = now;
    }

    boolean race() { return RACE.equals(kind); }
    boolean running() { return phase != Phase.LOBBY; }
    String mode() { return race() ? (attack ? "volta" : "corrida") : criterion; }
}
