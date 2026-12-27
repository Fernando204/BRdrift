package br.com.cargame.social;

import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface FriendshipRepository extends MongoRepository<Friendship, String> {
    List<Friendship> findByMembers(String userId);
}
