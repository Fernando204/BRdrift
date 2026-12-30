package br.com.cargame.gym;

import org.springframework.data.mongodb.repository.MongoRepository;

public interface GymProfileRepository extends MongoRepository<GymProfile, String> {
}
