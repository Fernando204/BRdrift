package br.com.cargame.auth;

import java.util.List;
import java.util.Optional;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface UserAccountRepository extends MongoRepository<UserAccount, String> {
    Optional<UserAccount> findByUsernameKey(String usernameKey);
    boolean existsByUsernameKey(String usernameKey);
    Optional<UserAccount> findByEmailKey(String emailKey);
    /** Cadastros à espera de confirmação neste endereço (pode haver mais de um: vale o primeiro que confirmar). */
    List<UserAccount> findTop3ByPendingEmailKeyAndEmailSignupTrueAndEmailKeyIsNullOrderByCreatedAtDesc(String pendingEmailKey);
    /** Cadastros que nunca foram confirmados. Contas antigas nunca entram aqui: não têm emailSignup. */
    List<UserAccount> findTop200ByEmailSignupTrueAndEmailKeyIsNullAndCreatedAtBefore(java.time.Instant limit);
    List<UserAccount> findTop20ByBestDriftGreaterThanOrderByBestDriftDesc(long min);
}
