package br.com.cargame.race;

import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import br.com.cargame.config.GameProperties;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

/**
 * Prêmios e recordes das corridas de rua. Quem mede a corrida (checkpoints e tempo) é a sala (RoomRace), pelos
 * estados do carro que o servidor já recebe; aqui só se paga (uma vez por corrida: id do evento + bloqueio otimista
 * do documento) e se guarda o melhor tempo de cada jogador em cada percurso.
 */
@Service
public class RaceService {
    private final UserAccountRepository users;
    private final RaceRecordRepository records;
    private final RaceCatalog catalog;
    private final GameProperties.Race config;

    public RaceService(UserAccountRepository users, RaceRecordRepository records, RaceCatalog catalog, GameProperties props) {
        this.users = users;
        this.records = records;
        this.catalog = catalog;
        this.config = props.race();
    }

    public GameProperties.Race config() { return config; }
    public RaceCatalog catalog() { return catalog; }

    /** Chegada medida pela sala. valid = falso: chegou, mas o tempo não confere (não paga nem vale recorde). */
    public record Settlement(String eventId, String userId, String raceId, String carId, long ms, int place, int prize, boolean valid, long score) {
        public Settlement(String eventId, String userId, String raceId, String carId, long ms, int place, int prize, boolean valid) {
            this(eventId, userId, raceId, carId, ms, place, prize, valid, 0);
        }
    }

    public record Result(long coins, long balance, long best, boolean record, long wins, long podiums, long finishes) {}

    public record Entry(String name, long ms, String carId, long score) {}

    public record Stats(long finishes, long wins, long podiums, long coins) {}

    /** Recordes de cada percurso, o melhor tempo do jogador em cada um e as estatísticas dele. */
    public record Records(Map<String, List<Entry>> top, Map<String, Long> mine, Stats stats) {}

    public Result settle(Settlement s) {
        return Retry.onConflict(() -> {
            UserAccount u = users.findById(s.userId()).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
            long coins = pay(u, s);
            users.save(u);   // @Version: o mesmo pagamento não entra duas vezes
            return record(u, s, coins);
        });
    }

    /** Paga o prêmio e soma as estatísticas na conta u, sem gravar. */
    public long pay(UserAccount u, Settlement s) {
        if (s.eventId().equals(u.getLastRaceEventId())) throw ApiException.conflict("race_paid", "Corrida já registrada.");
        long coins = s.valid() ? Math.max(0, s.prize()) : 0;
        u.setCoins(u.getCoins() + coins);
        u.setRaceCoins(u.getRaceCoins() + coins);
        if (s.valid()) {
            u.setRaceFinishes(u.getRaceFinishes() + 1);
            if (s.place() == 1) u.setRaceWins(u.getRaceWins() + 1);
            if (s.place() <= 3) u.setRacePodiums(u.getRacePodiums() + 1);
        }
        u.setLastRaceEventId(s.eventId());
        return coins;
    }

    /** Guarda o recorde do jogador no percurso, se for o melhor (a conta já foi gravada). */
    public Result record(UserAccount u, Settlement s, long coins) {
        boolean drift = catalog.find(s.raceId()).map(RaceCatalog.Race::drift).orElse(false);
        long best = drift ? s.score() : s.ms();
        boolean record = false;
        if (s.valid()) {
            RaceRecord rec = records.findById(RaceRecord.key(s.raceId(), s.userId())).orElse(null);
            boolean better = rec == null || (drift ? s.score() > rec.getScore() : s.ms() < rec.getMs());
            if (better) {
                if (rec == null) rec = new RaceRecord(s.raceId(), s.userId(), u.getUsername(), s.carId(), s.ms());
                else rec.improve(u.getUsername(), s.carId(), s.ms());
                rec.setScore(s.score());
                records.save(rec);
                record = true;
            } else best = drift ? rec.getScore() : rec.getMs();
        }
        return new Result(coins, u.getCoins(), best, record, u.getRaceWins(), u.getRacePodiums(), u.getRaceFinishes());
    }

    public Records records(String userId) {
        Map<String, List<Entry>> top = new LinkedHashMap<>();
        for (RaceCatalog.Race r : catalog.all()) {
            PageRequest page = PageRequest.of(0, config.recordsPerRace());
            List<RaceRecord> list = r.drift() ? records.findByRaceIdOrderByScoreDesc(r.id(), page) : records.findByRaceIdOrderByMsAsc(r.id(), page);
            top.put(r.id(), list.stream().map(x -> new Entry(x.getUsername(), x.getMs(), x.getCarId(), x.getScore())).toList());
        }
        Map<String, Long> mine = new LinkedHashMap<>();
        Stats stats = new Stats(0, 0, 0, 0);
        if (userId != null) {
            for (RaceRecord x : records.findByUserId(userId)) {
                boolean drift = catalog.find(x.getRaceId()).map(RaceCatalog.Race::drift).orElse(false);
                mine.put(x.getRaceId(), drift ? x.getScore() : x.getMs());
            }
            UserAccount u = users.findById(userId).orElse(null);
            if (u != null) stats = new Stats(u.getRaceFinishes(), u.getRaceWins(), u.getRacePodiums(), u.getRaceCoins());
        }
        return new Records(top, mine, stats);
    }
}
