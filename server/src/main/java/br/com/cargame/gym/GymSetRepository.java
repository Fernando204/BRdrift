package br.com.cargame.gym;

import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface GymSetRepository extends MongoRepository<GymSet, String> {
    List<GymSet> findByUserIdOrderByAtDesc(String userId, Pageable page);
    long countByUserId(String userId);
    void deleteByUserIdAndAtBefore(String userId, Instant at);
}
