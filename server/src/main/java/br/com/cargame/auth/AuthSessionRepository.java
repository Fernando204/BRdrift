package br.com.cargame.auth;

import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface AuthSessionRepository extends MongoRepository<AuthSession, String> {
    List<AuthSession> findByUserId(String userId);
}
