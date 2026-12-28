package br.com.cargame.auth;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface AccessEventRepository extends MongoRepository<AccessEvent, String> {
    Page<AccessEvent> findByUserIdOrderByAtDescIdDesc(String userId, Pageable page);
    boolean existsByUserIdAndType(String userId, AccessEvent.Type type);
    boolean existsByUserIdAndTypeAndClientDeviceAndClientBrowserAndClientOs(String userId, AccessEvent.Type type, String device, String browser, String os);
    void deleteByUserId(String userId);
}
