package br.com.cargame.gym;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface GymRecordRepository extends MongoRepository<GymRecord, String> {
    List<GymRecord> findByCityOrderByRepsDescMsAsc(String city, Pageable page);
    long countByCityAndRepsGreaterThan(String city, int reps);
}
