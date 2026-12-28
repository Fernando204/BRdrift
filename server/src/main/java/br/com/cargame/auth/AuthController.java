package br.com.cargame.auth;

import br.com.cargame.garage.ProfileService;
import br.com.cargame.garage.ProfileService.Profile;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Criar conta, confirmar o e-mail, entrar, sair, recuperar a senha e consultar o perfil logado. */
@RestController
@RequestMapping("/api")
public class AuthController {
    private static final Map<String, String> SENT = Map.of("status", "sent"), READY = Map.of("status", "ready");

    private final AuthService auth;
    private final SessionService sessions;
    private final SessionCookies cookies;
    private final ProfileService profiles;
    private final ClientInfoResolver clients;

    public AuthController(AuthService auth, SessionService sessions, SessionCookies cookies, ProfileService profiles, ClientInfoResolver clients) {
        this.auth = auth;
        this.sessions = sessions;
        this.cookies = cookies;
        this.profiles = profiles;
        this.clients = clients;
    }

    public record RegisterRequest(String username, String email, String password, String passwordConfirm) {}
    /** login: e-mail ou nome de usuário. username: mesmo campo no formato antigo (abas abertas antes da atualização). */
    public record LoginRequest(String login, String username, String password) {}
    public record EmailRequest(String email) {}
    public record TokenRequest(String token) {}
    public record ResetRequest(String token, String password, String passwordConfirm) {}

    /** email: o servidor envia e-mails? Sem isso, o cadastro pede só usuário e senha e não há recuperação de senha. */
    public record Options(boolean email) {}

    @GetMapping("/auth/options")
    public Options options() {
        return new Options(auth.mailAvailable());
    }

    /** 202 (sent): a conta existe, mas só entra depois de confirmar o e-mail. 201 (ready): já pode entrar com o usuário. */
    @PostMapping("/auth/register")
    public ResponseEntity<Map<String, String>> register(@RequestBody RegisterRequest body, HttpServletRequest request) {
        boolean confirm = auth.register(body.username(), body.email(), body.password(), body.passwordConfirm(), clients.of(request));
        return confirm ? ResponseEntity.status(HttpStatus.ACCEPTED).body(SENT) : ResponseEntity.status(HttpStatus.CREATED).body(READY);
    }

    @PostMapping("/auth/confirm/resend")
    public ResponseEntity<Map<String, String>> resend(@RequestBody EmailRequest body, HttpServletRequest request) {
        auth.resendConfirmation(body.email(), clients.of(request));
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(SENT);
    }

    @PostMapping("/auth/link")
    public AuthService.LinkInfo inspect(@RequestBody TokenRequest body, HttpServletRequest request) {
        return auth.inspect(body.token(), clients.of(request));
    }

    @PostMapping("/auth/confirm")
    public AuthService.Confirmed confirm(@RequestBody TokenRequest body, HttpServletRequest request) {
        return auth.confirmEmail(body.token(), clients.of(request));
    }

    @PostMapping("/auth/login")
    public ResponseEntity<Profile> login(@RequestBody LoginRequest body, HttpServletRequest request) {
        ClientInfo client = clients.of(request);
        var login = auth.login(body.login() != null ? body.login() : body.username(), body.password(), client);
        sessions.logout(cookies.read(request), client);   // entrou por cima de outra sessão deste navegador: ela acaba aqui
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookies.create(login.token(), request).toString())
                .body(profiles.profile(login.user().getId()));
    }

    @PostMapping("/auth/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request) {
        sessions.logout(cookies.read(request), clients.of(request));
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookies.clear(request).toString()).build();
    }

    @PostMapping("/auth/password/forgot")
    public ResponseEntity<Map<String, String>> forgot(@RequestBody EmailRequest body, HttpServletRequest request) {
        auth.forgotPassword(body.email(), clients.of(request));
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(SENT);
    }

    @PostMapping("/auth/password/reset")
    public ResponseEntity<Void> reset(@RequestBody ResetRequest body, HttpServletRequest request) {
        auth.resetPassword(body.token(), body.password(), body.passwordConfirm(), clients.of(request));
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookies.clear(request).toString()).build();
    }

    /** Sessão atual: 200 com o perfil, ou 401 (session_expired se ela venceu). */
    @GetMapping("/me")
    public Profile me(@CurrentUser String userId) {
        return profiles.profile(userId);
    }
}
