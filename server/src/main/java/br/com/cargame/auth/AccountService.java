package br.com.cargame.auth;

import br.com.cargame.auth.AuthToken.Purpose;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Retry;
import java.time.Instant;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;

/** Área da conta (com a sessão aberta): dados, e-mail vinculado. */
@Service
public class AccountService {
    private final UserAccountRepository users;
    private final AuthService auth;
    private final AuthTokens tokens;
    private final AccountMails mails;
    private final AccessLog accessLog;

    AccountService(UserAccountRepository users, AuthService auth, AuthTokens tokens, AccountMails mails, AccessLog accessLog) {
        this.users = users;
        this.auth = auth;
        this.tokens = tokens;
        this.mails = mails;
        this.accessLog = accessLog;
    }

    /** loginBy: "username", "both" ou "email" (contas novas entram só pelo e-mail). */
    public record Account(String username, String email, String pendingEmail, String emailStatus, String loginBy,
                          Instant createdAt, Instant passwordChangedAt) {}

    public Account account(String userId) {
        UserAccount u = user(userId);
        String loginBy = u.isEmailSignup() ? "email" : u.getEmail() != null ? "both" : "username";
        return new Account(u.getUsername(), u.getEmail(), u.getPendingEmail(), u.emailStatus(), loginBy, u.getCreatedAt(), u.getPasswordChangedAt());
    }

    /** Vincula ou troca o e-mail: pede a senha e só vale depois do link enviado ao endereço novo. */
    public Account changeEmail(AuthSession session, String email, String password, ClientInfo client) {
        String address = EmailAddress.parse(email);
        UserAccount u = auth.requirePassword(session.getUserId(), password);
        if (EmailAddress.key(address).equals(u.getEmailKey()))
            throw ApiException.badRequest("same_email", "Esse já é o e-mail da sua conta.");
        mails.reserve(address, client);
        UserAccount saved = update(u.getId(), x -> x.setPendingEmail(address));
        accessLog.record(u.getId(), AccessEvent.Type.EMAIL_CHANGE_REQUESTED, session.getPublicId(), client);
        mails.link(saved, session.getPublicId());
        return account(u.getId());
    }

    public void resendEmail(AuthSession session, ClientInfo client) {
        UserAccount u = user(session.getUserId());
        if (u.getPendingEmail() == null) throw ApiException.badRequest("no_pending_email", "Não há e-mail esperando confirmação.");
        mails.reserve(u.getPendingEmail(), client);
        mails.link(u, session.getPublicId());
    }

    /** Desiste do e-mail ainda não confirmado (o link enviado deixa de valer). */
    public Account cancelEmail(String userId) {
        update(userId, x -> x.setPendingEmail(null));
        tokens.cancel(userId, Purpose.CONFIRM_EMAIL);
        return account(userId);
    }

    private UserAccount update(String userId, Consumer<UserAccount> change) {
        return Retry.onConflict(() -> {
            UserAccount u = user(userId);
            change.accept(u);
            return users.save(u);
        });
    }

    private UserAccount user(String userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
    }
}
