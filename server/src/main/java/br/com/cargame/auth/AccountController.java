package br.com.cargame.auth;

import br.com.cargame.common.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Conta e segurança do jogador logado. A conta vem sempre da sessão (nunca de um parâmetro), então não há como pedir
 * os dados de outra pessoa.
 */
@RestController
@RequestMapping("/api/account")
public class AccountController {
    private final AccountService accounts;
    private final AuthService auth;
    private final SessionService sessions;
    private final AccessLog accessLog;
    private final SessionCookies cookies;
    private final ClientInfoResolver clients;

    public AccountController(AccountService accounts, AuthService auth, SessionService sessions, AccessLog accessLog, SessionCookies cookies, ClientInfoResolver clients) {
        this.accounts = accounts;
        this.auth = auth;
        this.sessions = sessions;
        this.accessLog = accessLog;
        this.cookies = cookies;
        this.clients = clients;
    }

    public record EmailRequest(String email, String password) {}
    public record PasswordRequest(String currentPassword, String password, String passwordConfirm) {}
    public record SessionView(String id, boolean current, String device, String browser, String os, String ip, Instant createdAt, Instant lastSeenAt, Instant validUntil) {}
    public record EventView(String id, AccessEvent.Type type, Instant at, String device, String browser, String os, String ip, String userAgent, String sessionId, boolean currentSession) {}
    public record History(List<EventView> items, int page, int pages, long total) {}

    @GetMapping
    public AccountService.Account account(@CurrentUser String userId) {
        return accounts.account(userId);
    }

    @PostMapping("/email")
    public AccountService.Account changeEmail(@CurrentUser AuthSession session, @RequestBody EmailRequest body, HttpServletRequest request) {
        return accounts.changeEmail(session, body.email(), body.password(), clients.of(request));
    }

    @PostMapping("/email/resend")
    public ResponseEntity<Void> resend(@CurrentUser AuthSession session, HttpServletRequest request) {
        accounts.resendEmail(session, clients.of(request));
        return ResponseEntity.accepted().build();
    }

    @DeleteMapping("/email/pending")
    public AccountService.Account cancelEmail(@CurrentUser String userId) {
        return accounts.cancelEmail(userId);
    }

    @PostMapping("/password")
    public ResponseEntity<Void> changePassword(@CurrentUser AuthSession session, @RequestBody PasswordRequest body, HttpServletRequest request) {
        String token = auth.changePassword(session, body.currentPassword(), body.password(), body.passwordConfirm(), clients.of(request));
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookies.create(token, request).toString()).build();
    }

    @GetMapping("/sessions")
    public List<SessionView> sessions(@CurrentUser AuthSession current) {
        return sessions.list(current.getUserId()).stream().map(s -> {
            ClientInfo c = client(s.getClient());
            return new SessionView(s.getPublicId(), s.getPublicId().equals(current.getPublicId()), c.device(), c.browser(), c.os(), c.ip(),
                    s.getCreatedAt(), s.getLastSeenAt(), s.getValidUntil());
        }).toList();
    }

    @PostMapping("/sessions/{id}/revoke")
    public ResponseEntity<Void> revoke(@CurrentUser AuthSession current, @PathVariable String id, HttpServletRequest request) {
        if (id.equals(current.getPublicId())) throw ApiException.badRequest("current_session", "Para encerrar esta sessão, saia da conta.");
        if (!sessions.revoke(current.getUserId(), id, clients.of(request))) throw ApiException.notFound("session_not_found", "Essa sessão já foi encerrada.");
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/sessions/revoke-others")
    public Map<String, Integer> revokeOthers(@CurrentUser AuthSession current, HttpServletRequest request) {
        return Map.of("closed", sessions.revokeOthers(current.getUserId(), current.getPublicId(), clients.of(request)));
    }

    @GetMapping("/history")
    public History history(@CurrentUser AuthSession current, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        var list = accessLog.list(current.getUserId(), page, size);
        return new History(list.map(e -> {
            ClientInfo c = client(e.getClient());
            return new EventView(e.getId(), e.getType(), e.getAt(), c.device(), c.browser(), c.os(), c.ip(), c.userAgent(), e.getSessionId(),
                    current.getPublicId().equals(e.getSessionId()));
        }).getContent(), list.getNumber(), list.getTotalPages(), list.getTotalElements());
    }

    private static ClientInfo client(ClientInfo c) {
        return c == null ? new ClientInfo(null, null, null, null, null) : c;
    }
}
