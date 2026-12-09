package br.com.cargame.race;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface RaceRecordRepository extends MongoRepository<RaceRecord, String> {
    List<RaceRecord> findByRaceIdOrderByMsAsc(String raceId, Pageable page);
    List<RaceRecord> findByRaceIdOrderByScoreDesc(String raceId, Pageable page);
    List<RaceRecord> findByUserId(String userId);
}
