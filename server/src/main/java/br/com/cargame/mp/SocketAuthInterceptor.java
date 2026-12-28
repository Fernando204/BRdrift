package br.com.cargame.mp;

import br.com.cargame.auth.ClientInfoResolver;
import br.com.cargame.auth.SessionCookies;
import br.com.cargame.auth.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

/** O WebSocket usa o mesmo cookie de login: sem sessão válida, a conexão é recusada (401). */
@Component
public class SocketAuthInterceptor implements HandshakeInterceptor {
    static final String USER_ATTR = "userId", SESSION_ATTR = "sessionId";

    private final SessionService sessions;
    private final SessionCookies cookies;
    private final ClientInfoResolver clients;

    public SocketAuthInterceptor(SessionService sessions, SessionCookies cookies, ClientInfoResolver clients) {
        this.sessions = sessions;
        this.cookies = cookies;
        this.clients = clients;
    }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler handler, Map<String, Object> attributes) {
        if (!(request instanceof ServletServerHttpRequest servlet)) return false;
        HttpServletRequest http = servlet.getServletRequest();
        var found = sessions.resolve(cookies.read(http), clients.of(http));
        if (!found.valid()) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        attributes.put(USER_ATTR, found.session().getUserId());
        attributes.put(SESSION_ATTR, found.session().getPublicId());
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler handler, Exception exception) {}
}
