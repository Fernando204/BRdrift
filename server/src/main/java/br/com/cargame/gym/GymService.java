package br.com.cargame.gym;

import br.com.cargame.common.Retry;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

/**
 * Histórico, recordes e rankings das academias. Quem conta as repetições é o GymHub (pelo relógio e pelo modelo da barra que
 * roda no servidor); aqui só se guarda o que ele validou. Só estatística: nada disto mexe em carro, moedas ou física.
 */
@Service
public class GymService {
    static final int TOP = 10, HISTORY = 60, SHOWN = 20;

    private final GymProfileRepository profiles;
    private final GymRecordRepository records;
    private final GymSetRepository history;
    private final GymMilestoneRepository milestones;

    public GymService(GymProfileRepository profiles, GymRecordRepository records, GymSetRepository history, GymMilestoneRepository milestones) {
        this.profiles = profiles;
        this.records = records;
        this.history = history;
        this.milestones = milestones;
    }

    /** Série validada. ms: na barra, quando a última repetição valeu; nos outros, a duração. match: disputa, com a colocação. */
    public record Done(String userId, String username, String city, String exercise, int reps, long ms, long meters, Match match) {}
    public record Match(int place, int of, String outcome) {}
    /** O que mudou: melhor marca do jogador e se bateu o próprio recorde, o da cidade ou o do servidor. */
    public record Outcome(long best, boolean personal, boolean city, boolean server) {}

    /** you: a marca é de quem está consultando. */
    public record Entry(boolean you, String name, int reps, long ms, String city, Instant at) {}
    public record Ranking(List<Entry> server, List<Entry> city, List<Entry> history) {}
    public record SetView(String exercise, String city, int reps, long seconds, long meters, Integer place, Integer of, String outcome, Instant at) {}
    public record Me(Map<String, GymProfile.Total> exercises, long matches, long wins, long losses, long draws, int bestBar, long serverRank, List<SetView> history) {}

    public Outcome save(Done d) {
        boolean[] personal = new boolean[1];
        long[] best = new long[1];
        Retry.onConflict(() -> {
            GymProfile p = profiles.findById(d.userId()).orElseGet(() -> new GymProfile(d.userId()));
            personal[0] = (d.reps() > 0 || d.meters() > 0) && p.add(d.exercise(), d.reps(), d.ms() / 1000, d.meters());
            if (d.match() != null) p.match(d.match().outcome());
            best[0] = p.best(d.exercise());
            return profiles.save(p);
        });
        GymSet set = new GymSet(d.userId(), d.exercise(), d.city(), d.reps(), d.ms() / 1000, d.meters());
        if (d.match() != null) set.match(d.match().place(), d.match().of(), d.match().outcome());
        history.save(set);
        trim(d.userId());
        boolean city = false, server = false;
        if ("barra".equals(d.exercise()) && d.reps() > 0) {
            city = improve(d.city(), d);
            server = improve(GymRecord.ALL, d);
            if (server) milestone(d);
        }
        return new Outcome(best[0], personal[0], city, server);
    }

    /** Guarda a marca do jogador no quadro; true se ele passou a ser o primeiro com mais repetições que qualquer outro. */
    private boolean improve(String city, Done d) {
        int before = records.findByCityOrderByRepsDescMsAsc(city, PageRequest.of(0, 1)).stream().mapToInt(GymRecord::getReps).findFirst().orElse(0);
        GymRecord r = records.findById(GymRecord.key(city, d.userId())).orElse(null);
        if (r == null) r = new GymRecord(city, d.city(), d.userId(), d.username(), d.reps(), d.ms());
        else if (r.beats(d.reps(), d.ms())) r.improve(d.city(), d.username(), d.reps(), d.ms());
        else return false;
        records.save(r);
        return d.reps() > before;
    }

    private void milestone(Done d) {
        try {
            milestones.insert(new GymMilestone(d.reps(), d.userId(), d.username(), d.city()));
        } catch (DuplicateKeyException e) {
            // essa marca já tem dono
        }
    }

    private void trim(String userId) {
        if (history.countByUserId(userId) <= HISTORY + 20) return;
        List<GymSet> page = history.findByUserIdOrderByAtDesc(userId, PageRequest.of(0, HISTORY));
        history.deleteByUserIdAndAtBefore(userId, page.get(page.size() - 1).getAt());
    }

    public Ranking ranking(String city, String userId) {
        return new Ranking(top(GymRecord.ALL, userId), city == null ? List.of() : top(city, userId),
                milestones.findAllByOrderByRepsDesc(PageRequest.of(0, TOP)).stream()
                        .map(m -> new Entry(m.getUserId().equals(userId), m.getUsername(), m.getReps(), 0, m.getCity(), m.getAt())).toList());
    }

    private List<Entry> top(String city, String userId) {
        return records.findByCityOrderByRepsDescMsAsc(city, PageRequest.of(0, TOP)).stream()
                .map(r -> new Entry(r.getUserId().equals(userId), r.getUsername(), r.getReps(), r.getMs(), r.getWhere(), r.getAt())).toList();
    }

    public Me me(String userId) {
        GymProfile p = profiles.findById(userId).orElseGet(() -> new GymProfile(userId));
        int bar = records.findById(GymRecord.key(GymRecord.ALL, userId)).map(GymRecord::getReps).orElse(0);
        long rank = bar == 0 ? 0 : records.countByCityAndRepsGreaterThan(GymRecord.ALL, bar) + 1;
        List<SetView> last = history.findByUserIdOrderByAtDesc(userId, PageRequest.of(0, SHOWN)).stream()
                .map(s -> new SetView(s.getExercise(), s.getCity(), s.getReps(), s.getSeconds(), s.getMeters(), s.getPlace(), s.getOf(), s.getOutcome(), s.getAt())).toList();
        return new Me(new LinkedHashMap<>(p.getExercises()), p.getMatches(), p.getWins(), p.getLosses(), p.getDraws(), bar, rank, last);
    }
}
