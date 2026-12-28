package br.com.cargame.auth;

import br.com.cargame.auth.AuthToken.Purpose;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Background;
import br.com.cargame.common.Retry;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * Cadastro, confirmação de e-mail, login e recuperação de senha.
 *
 * Dois tipos de conta: as novas nascem com e-mail, entram por ele e só depois de confirmar; as antigas (só usuário e
 * senha) continuam entrando como sempre e, se confirmarem um e-mail, passam a poder usar os dois.
 */
@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final Pattern USERNAME = Pattern.compile("^[A-Za-z0-9_.-]{3,20}$");
    private static final Duration QUARTER = Duration.ofMinutes(15), HOUR = Duration.ofHours(1);
    private static final String SLOW_DOWN = "Muitas tentativas. Espere um pouco e tente de novo.";

    private final UserAccountRepository users;
    private final SessionService sessions;
    private final AuthTokens tokens;
    private final AccountMails mails;
    private final AccessLog accessLog;
    private final RateLimiter limits;
    private final Background background;
    private final AuthProperties props;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    /** Hash usado quando o usuário não existe, para o login levar o mesmo tempo nos dois casos. */
    private final String dummyHash;

    AuthService(UserAccountRepository users, SessionService sessions, AuthTokens tokens, AccountMails mails, AccessLog accessLog,
                RateLimiter limits, Background background, AuthProperties props) {
        this.users = users;
        this.sessions = sessions;
        this.tokens = tokens;
        this.mails = mails;
        this.accessLog = accessLog;
        this.limits = limits;
        this.background = background;
        this.props = props;
        this.dummyHash = encoder.encode("senha-que-nao-existe");
    }

    public record Login(UserAccount user, String token) {}
    /** O que a página do link mostra antes de confirmar: de quem é a conta e qual endereço. */
    public record LinkInfo(String kind, String username, String email) {}
    public record Confirmed(String username, String email, boolean alreadyDone) {}

    // ------------------------------------------------------------------ cadastro e confirmação
    /**
     * Cria a conta à espera de confirmação. Um e-mail que já tem dono recebe a mesma resposta (quem avisa é um e-mail
     * para o dono) e nunca é confirmado duas vezes: o índice único decide.
     *
     * Sem envio de e-mails configurado, a conta nasce só com usuário e senha, já liberada, e o e-mail é ignorado (um
     * endereço não confirmado não prova nada). Quando o envio existir, ela pode vincular um e-mail em Conta, como as antigas.
     * Devolve se falta confirmar o e-mail.
     */
    public boolean register(String username, String email, String password, String confirmation, ClientInfo client) {
        String name = username == null ? "" : username.trim();
        if (!USERNAME.matcher(name).matches())
            throw ApiException.badRequest("invalid_username", "O nome deve ter de 3 a 20 caracteres: letras, números, ponto, hífen ou _.");
        boolean byEmail = mails.available();
        String address = byEmail ? EmailAddress.parse(email) : null;
        PasswordRules.check(password, confirmation, name, address);
        limits.hit("signup:ip:" + client.ip(), props.limits().signupPerIp(), HOUR, "Muitas contas criadas desta rede. Tente mais tarde.");
        if (users.existsByUsernameKey(name.toLowerCase(Locale.ROOT))) throw usernameTaken();
        if (byEmail) mails.reserve(address, client);
        String hash = encoder.encode(password);
        UserAccount user;
        try {
            user = users.save(byEmail ? UserAccount.withEmail(name, hash, address) : new UserAccount(name, hash));
        } catch (DuplicateKeyException e) {   // dois cadastros do mesmo nome ao mesmo tempo: o índice único decide
            throw usernameTaken();
        }
        accessLog.record(user.getId(), AccessEvent.Type.SIGNUP, null, client);
        if (byEmail) mails.signup(user);
        return byEmail;
    }

    /** Há envio de e-mails? Dele dependem a confirmação do cadastro, a recuperação de senha e o vínculo de e-mail. */
    public boolean mailAvailable() { return mails.available(); }

    private static ApiException usernameTaken() {
        return ApiException.conflict("username_taken", "Esse nome de usuário já está em uso.");
    }

    public void resendConfirmation(String email, ClientInfo client) {
        String address = EmailAddress.parse(email);
        mails.reserve(address, client);
        mails.resendSignup(address);
    }

    /** Confere um link sem gastar. */
    public LinkInfo inspect(String token, ClientInfo client) {
        limitTokens(client);
        AuthToken t = tokens.check(token, Purpose.values());
        UserAccount u = owner(t);
        return new LinkInfo(t.purpose == Purpose.RESET_PASSWORD ? "reset" : "confirm", u.getUsername(), EmailAddress.mask(t.email));
    }

    public Confirmed confirmEmail(String token, ClientInfo client) {
        limitTokens(client);
        // abriu o mesmo link de novo e o endereço já é dessa conta: conta como sucesso, sem gastar nada
        var again = tokens.find(token).filter(t -> t.usedAt != null && t.purpose != Purpose.RESET_PASSWORD);
        if (again.isPresent()) {
            var done = users.findById(again.get().userId).filter(u -> EmailAddress.key(again.get().email).equals(u.getEmailKey()));
            if (done.isPresent()) return new Confirmed(done.get().getUsername(), EmailAddress.mask(done.get().getEmail()), true);
        }
        AuthToken t = tokens.consume(token, Purpose.CONFIRM_SIGNUP, Purpose.CONFIRM_EMAIL);
        String[] previous = new String[1];
        UserAccount user;
        try {
            user = Retry.onConflict(() -> {
                UserAccount u = owner(t);
                if (!EmailAddress.key(t.email).equals(u.getPendingEmailKey()))
                    throw ApiException.badRequest("used_token", "Este link foi trocado por um mais novo.");
                previous[0] = u.getEmail();
                u.confirmEmail(t.email);
                return users.save(u);
            });
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("email_taken", "Este e-mail já foi confirmado em outra conta.");
        }
        accessLog.record(user.getId(), previous[0] == null ? AccessEvent.Type.EMAIL_CONFIRMED : AccessEvent.Type.EMAIL_CHANGED, null, client);
        if (previous[0] != null) {   // trocou de e-mail: o endereço antigo é avisado, e só a sessão que pediu continua
            tokens.cancel(user.getId(), Purpose.RESET_PASSWORD);
            mails.emailChanged(user.getUsername(), previous[0], user.getEmail());
            sessions.revokeOthers(user.getId(), t.sessionId, client);
        }
        return new Confirmed(user.getUsername(), EmailAddress.mask(user.getEmail()), false);
    }

    private UserAccount owner(AuthToken t) {
        return users.findById(t.userId).orElseThrow(() -> ApiException.badRequest("invalid_token", "Este link não é válido. Peça um novo."));
    }

    private void limitTokens(ClientInfo client) {
        limits.hit("token:ip:" + client.ip(), props.limits().tokenPerIp(), QUARTER, SLOW_DOWN);
    }

    // ------------------------------------------------------------------ login
    public Login login(String identifier, String password, ClientInfo client) {
        String key = identifier == null ? "" : identifier.trim().toLowerCase(Locale.ROOT);
        var l = props.limits();
        String byIp = "login:ip:" + client.ip(), byBoth = "login:conta-ip:" + key + "|" + client.ip(), byAccount = "login:conta:" + key;
        limits.hit(byIp, l.loginPerIp(), QUARTER, SLOW_DOWN);
        limits.hit(byBoth, l.loginPerAccountAndIp(), QUARTER, SLOW_DOWN);
        limits.hit(byAccount, l.loginPerAccount(), HOUR, SLOW_DOWN);

        boolean byEmail = key.contains("@");
        UserAccount owner = (byEmail ? users.findByEmailKey(key) : users.findByUsernameKey(key)).orElse(null);
        // sem conta, compara com um hash qualquer: o tempo é o mesmo. Os cadastros à espera entram na conferência mesmo
        // quando o endereço já tem dono, para esse caso responder igual ao de um endereço livre
        UserAccount user = passwordMatches(owner, password) ? owner : !byEmail ? null
                : users.findTop3ByPendingEmailKeyAndEmailSignupTrueAndEmailKeyIsNullOrderByCreatedAtDesc(key).stream()
                        .filter(u -> passwordMatches(u, password)).findFirst().orElse(null);
        if (user == null) {
            if (owner != null) background.run("login recusado", () -> accessLog.record(owner.getId(), AccessEvent.Type.LOGIN_FAILED, null, client));
            throw new ApiException(HttpStatus.UNAUTHORIZED, "bad_credentials", "Usuário, e-mail ou senha incorretos.");
        }
        for (String k : List.of(byIp, byBoth, byAccount)) limits.refund(k);
        // daqui em diante quem pergunta sabe a senha: dizer o que falta não revela nada a estranhos
        if (user.isEmailSignup() && !byEmail)
            throw ApiException.forbidden("use_email", "Esta conta entra com o e-mail do cadastro, não com o nome de usuário.");
        if (user.awaitingConfirmation())
            throw ApiException.forbidden("email_not_verified", "Confirme seu e-mail para entrar. O link está na sua caixa de entrada.");

        boolean newDevice = accessLog.isNewDevice(user.getId(), client);
        var opened = sessions.open(user.getId(), client);
        // a senha mudou enquanto este login era conferido: a sessão recém-aberta não pode sobreviver à troca
        if (users.findById(user.getId()).filter(u -> u.getPasswordHash().equals(user.getPasswordHash())).isEmpty()) {
            sessions.revoke(user.getId(), opened.session().getPublicId(), client);
            throw ApiException.unauthorized("A senha acabou de mudar. Entre de novo.");
        }
        accessLog.record(user.getId(), AccessEvent.Type.LOGIN, opened.session().getPublicId(), client);
        if (newDevice) mails.newDevice(user, client);
        return new Login(user, opened.token());
    }

    /** Confere a senha; sem conta, compara com um hash qualquer para gastar o mesmo tempo. */
    private boolean passwordMatches(UserAccount user, String password) {
        String p = password == null || password.length() > 200 ? "" : password;
        return encoder.matches(p, user == null ? dummyHash : user.getPasswordHash()) && user != null;
    }

    // ------------------------------------------------------------------ senha
    public void forgotPassword(String email, ClientInfo client) {
        String address = EmailAddress.parse(email);
        mails.reserve(address, client);
        mails.resetPassword(address, client);
    }

    /** Senha nova pelo link do e-mail: encerra todas as sessões. */
    public void resetPassword(String token, String password, String confirmation, ClientInfo client) {
        limitTokens(client);
        AuthToken peek = tokens.check(token, Purpose.RESET_PASSWORD);
        PasswordRules.check(password, confirmation, owner(peek).getUsername(), peek.email);   // senha recusada não gasta o link
        AuthToken t = tokens.consume(token, Purpose.RESET_PASSWORD);
        String hash = encoder.encode(password);
        UserAccount user = Retry.onConflict(() -> {
            UserAccount u = owner(t);
            if (!EmailAddress.key(t.email).equals(u.getEmailKey()))   // a conta trocou de e-mail depois do pedido
                throw ApiException.badRequest("invalid_token", "Este link não é mais válido. Peça um novo.");
            u.changePassword(hash);
            u.setPendingEmail(null);   // uma troca de e-mail pedida por um invasor não sobrevive à recuperação
            return users.save(u);
        });
        tokens.cancel(user.getId(), Purpose.CONFIRM_EMAIL, Purpose.RESET_PASSWORD);
        accessLog.record(user.getId(), AccessEvent.Type.PASSWORD_RESET, null, client);
        sessions.revokeOthers(user.getId(), null, client);
        mails.passwordChanged(user, client);
    }

    /** Troca de senha com a conta aberta: encerra as outras sessões e renova o token desta. Devolve o token novo. */
    public String changePassword(AuthSession session, String current, String password, String confirmation, ClientInfo client) {
        UserAccount before = requirePassword(session.getUserId(), current);
        PasswordRules.check(password, confirmation, before.getUsername(), before.getEmail());
        if (encoder.matches(password, before.getPasswordHash()))
            throw ApiException.badRequest("invalid_password", "A senha nova precisa ser diferente da atual.");
        String hash = encoder.encode(password);
        UserAccount user = Retry.onConflict(() -> {
            UserAccount u = users.findById(session.getUserId()).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
            u.changePassword(hash);
            return users.save(u);
        });
        tokens.cancel(user.getId(), Purpose.RESET_PASSWORD);
        accessLog.record(user.getId(), AccessEvent.Type.PASSWORD_CHANGED, session.getPublicId(), client);
        sessions.revokeOthers(user.getId(), session.getPublicId(), client);
        mails.passwordChanged(user, client);
        return sessions.rotate(session, client).token();
    }

    /** Ações sensíveis pedem a senha atual, com limite próprio de erros. */
    UserAccount requirePassword(String userId, String password) {
        String key = "senha-atual:" + userId;
        limits.hit(key, props.limits().passwordCheck(), QUARTER, SLOW_DOWN);
        UserAccount u = users.findById(userId).orElseThrow(() -> ApiException.unauthorized("Sessão inválida."));
        if (!passwordMatches(u, password)) throw ApiException.badRequest("wrong_password", "A senha atual está incorreta.");
        limits.refund(key);
        return u;
    }

    // ------------------------------------------------------------------ limpeza
    /**
     * Cadastros novos que nunca confirmaram o e-mail (e por isso nunca entraram no jogo): libera o nome de usuário.
     * Contas antigas não têm emailSignup e nunca chegam aqui; a conferência no laço é uma segunda trava.
     */
    @Scheduled(fixedDelay = 6 * 3_600_000, initialDelay = 120_000)
    public void purgeUnconfirmed() {
        Instant limit = Instant.now().minus(Duration.ofDays(props.unconfirmedDays()));
        int removed = 0;
        for (UserAccount u : users.findTop200ByEmailSignupTrueAndEmailKeyIsNullAndCreatedAtBefore(limit)) {
            if (!u.awaitingConfirmation() || !u.getCars().isEmpty() || u.getCoins() != 0) continue;
            try {
                users.delete(u);   // com @Version: se confirmou neste instante, não apaga
            } catch (org.springframework.dao.OptimisticLockingFailureException e) {
                continue;
            }
            tokens.forget(u.getId());
            accessLog.forget(u.getId());
            removed++;
        }
        if (removed > 0) log.info("Cadastros nunca confirmados removidos: {}", removed);
    }
}
