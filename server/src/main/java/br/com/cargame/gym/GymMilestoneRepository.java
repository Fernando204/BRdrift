package br.com.cargame.gym;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface GymMilestoneRepository extends MongoRepository<GymMilestone, String> {
    List<GymMilestone> findAllByOrderByRepsDesc(Pageable page);
}
