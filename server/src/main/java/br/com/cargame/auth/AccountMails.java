package br.com.cargame.auth;

import br.com.cargame.auth.AuthToken.Purpose;
import br.com.cargame.common.ApiException;
import br.com.cargame.common.Background;
import br.com.cargame.mail.MailTemplates;
import br.com.cargame.mail.Mailer;
import java.time.Duration;
import java.time.Instant;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Os e-mails da conta. Tudo que depende de o endereço existir (ou já ter dono) acontece em segundo plano, depois da
 * resposta: nem o conteúdo nem o tempo dela dizem se há uma conta com aquele e-mail.
 */
@Service
class AccountMails {
    private static final Duration HOUR = Duration.ofHours(1);

    private final UserAccountRepository users;
    private final AuthTokens tokens;
    private final AccessLog accessLog;
    private final RateLimiter limits;
    private final Mailer mailer;
    private final MailTemplates templates;
    private final Background background;
    private final AuthProperties props;

    AccountMails(UserAccountRepository users, AuthTokens tokens, AccessLog accessLog, RateLimiter limits, Mailer mailer,
                 MailTemplates templates, Background background, AuthProperties props) {
        this.users = users;
        this.tokens = tokens;
        this.accessLog = accessLog;
        this.limits = limits;
        this.mailer = mailer;
        this.templates = templates;
        this.background = background;
        this.props = props;
    }

    boolean available() { return mailer.available(); }

    /** Antes de aceitar um pedido que envia e-mail: há como enviar e o limite deixa? O limite não depende de a conta existir. */
    void reserve(String email, ClientInfo client) {
        if (!available())
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "mail_unavailable", "O envio de e-mails ainda não está disponível no jogo.");
        var l = props.limits();
        String key = EmailAddress.key(email);
        limits.hit("mail:ip:" + client.ip(), l.mailPerIp(), HOUR, "Muitos e-mails pedidos desta rede. Tente mais tarde.");
        limits.hit("mail:cooldown:" + key, 1, Duration.ofSeconds(l.mailCooldownSeconds()), "Já enviamos um e-mail para esse endereço. Espere um pouco para pedir outro.");
        limits.hit("mail:to:" + key, l.mailPerAddress(), HOUR, "Muitos e-mails para esse endereço. Tente de novo mais tarde.");
    }

    /** Confirmação de cadastro; se o endereço já tem dono, quem recebe o aviso é ele. */
    void signup(UserAccount account) {
        String userId = account.getId(), username = account.getUsername(), email = account.getPendingEmail();
        background.run("confirmação de cadastro", () -> sendSignup(userId, username, email));
    }

    private void sendSignup(String userId, String username, String email) {
        var owner = users.findByEmailKey(EmailAddress.key(email));
        if (owner.isPresent()) {
            mailer.send(owner.get().getEmail(), templates.alreadyRegistered(owner.get().getUsername(), home()));
            return;
        }
        String token = tokens.create(userId, Purpose.CONFIRM_SIGNUP, email, null, Duration.ofHours(props.confirmHours()));
        mailer.send(email, templates.confirmSignup(username, link("confirmar", token), props.confirmHours()));
    }

    /** Novo link para um cadastro à espera. Sem cadastro à espera, não faz nada (e a tela não conta). */
    void resendSignup(String email) {
        background.run("reenvio de confirmação", () -> latestSignup(email));
    }

    private void latestSignup(String email) {
        users.findTop3ByPendingEmailKeyAndEmailSignupTrueAndEmailKeyIsNullOrderByCreatedAtDesc(EmailAddress.key(email)).stream().findFirst()
                .ifPresent(u -> sendSignup(u.getId(), u.getUsername(), u.getPendingEmail()));
    }

    /** Vincular ou trocar o e-mail de uma conta que já está aberta. */
    void link(UserAccount account, String sessionId) {
        String userId = account.getId(), username = account.getUsername(), email = account.getPendingEmail();
        background.run("confirmação de e-mail", () -> {
            tokens.cancel(userId, Purpose.CONFIRM_EMAIL);   // o link do endereço anterior não vale mais
            var owner = users.findByEmailKey(EmailAddress.key(email));
            if (owner.isPresent()) {
                mailer.send(owner.get().getEmail(), templates.alreadyLinked(owner.get().getUsername(), home()));
                return;
            }
            String token = tokens.create(userId, Purpose.CONFIRM_EMAIL, email, sessionId, Duration.ofHours(props.confirmHours()));
            mailer.send(email, templates.confirmEmail(username, link("confirmar", token), props.confirmHours()));
        });
    }

    /** Nova senha: só para e-mail confirmado. Num cadastro ainda à espera, reenvia a confirmação. */
    void resetPassword(String email, ClientInfo client) {
        background.run("recuperação de senha", () -> {
            var found = users.findByEmailKey(EmailAddress.key(email));
            if (found.isEmpty()) {
                latestSignup(email);
                return;
            }
            UserAccount u = found.get();
            accessLog.record(u.getId(), AccessEvent.Type.PASSWORD_RESET_REQUESTED, null, client);
            String token = tokens.create(u.getId(), Purpose.RESET_PASSWORD, u.getEmail(), null, Duration.ofMinutes(props.resetMinutes()));
            mailer.send(u.getEmail(), templates.resetPassword(u.getUsername(), link("senha", token), props.resetMinutes()));
        });
    }

    void passwordChanged(UserAccount u, ClientInfo client) {
        if (u.getEmail() == null) return;
        String to = u.getEmail();
        var mail = templates.passwordChanged(u.getUsername(), Instant.now(), describe(client), home());
        background.run("aviso de senha alterada", () -> mailer.send(to, mail));
    }

    void emailChanged(String username, String oldAddress, String newAddress) {
        var mail = templates.emailChanged(username, Instant.now(), EmailAddress.mask(newAddress), home());
        background.run("aviso de e-mail alterado", () -> mailer.send(oldAddress, mail));
    }

    void newDevice(UserAccount u, ClientInfo client) {
        if (u.getEmail() == null) return;
        String to = u.getEmail();
        var mail = templates.newDevice(u.getUsername(), Instant.now(), describe(client), client.ip(), home());
        background.run("aviso de novo acesso", () -> mailer.send(to, mail));
    }

    private static String describe(ClientInfo c) {
        return Stream.of(c.browser(), c.device(), c.os()).filter(x -> x != null).collect(Collectors.joining(", "));
    }

    private String home() { return props.baseUrl() + "/"; }

    /** O token vai depois do "#": o navegador não o manda ao servidor, então ele não aparece em registros nem no Referer. */
    private String link(String action, String token) {
        return props.baseUrl() + "/conta.html#" + action + "=" + token;
    }
}
