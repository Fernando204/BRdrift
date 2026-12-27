package br.com.cargame.social;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface CompetitionRepository extends MongoRepository<Competition, String> {
    List<Competition> findByPlayersOrderByAtDesc(String userId, Pageable page);
    long countByPlayersAndKind(String userId, String kind);
    long countByWinnerAndKind(String userId, String kind);
}
