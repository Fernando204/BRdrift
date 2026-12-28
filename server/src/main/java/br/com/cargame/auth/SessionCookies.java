package br.com.cargame.auth;

import br.com.cargame.config.GameProperties;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/**
 * Cookie da sessão: HttpOnly (o JavaScript não lê), SameSite=Lax e Secure em HTTPS. Em produção o endereço público é
 * https, e aí o cookie é sempre Secure, mesmo se o proxy deixar de informar o protocolo.
 */
@Component
public class SessionCookies {
    private final String name;
    private final Duration maxAge;
    private final boolean alwaysSecure;

    public SessionCookies(GameProperties props, AuthProperties auth) {
        this.name = props.session().cookieName();
        this.maxAge = Duration.ofDays(props.session().days());
        this.alwaysSecure = auth.baseUrl().startsWith("https://");
    }

    public String name() { return name; }

    public String read(HttpServletRequest request) {
        if (request.getCookies() == null) return null;
        for (Cookie c : request.getCookies()) if (name.equals(c.getName())) return c.getValue();
        return null;
    }

    public ResponseCookie create(String token, HttpServletRequest request) {
        return cookie(token, maxAge, request);
    }

    public ResponseCookie clear(HttpServletRequest request) {
        return cookie("", Duration.ZERO, request);
    }

    private ResponseCookie cookie(String value, Duration age, HttpServletRequest request) {
        return ResponseCookie.from(name, value).httpOnly(true).secure(alwaysSecure || request.isSecure()).sameSite("Lax").path("/").maxAge(age).build();
    }
}
