package br.com.cargame.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.util.Set;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * Proteção contra CSRF: um pedido que muda algo só passa se vier das páginas do próprio jogo.
 *
 * O navegador informa a origem (Origin, Sec-Fetch-Site) e o JavaScript de outro site não consegue falsificá-la. Sem
 * nenhum dos dois (navegador muito antigo), exige o cabeçalho X-BRdrift, que um formulário de outro site não envia e
 * um fetch de outro site só enviaria com CORS, que este servidor não libera. Vale junto com o cookie SameSite=Lax.
 */
@Component
public class CsrfInterceptor implements HandlerInterceptor {
    public static final String HEADER = "X-BRdrift";
    private static final Set<String> SAFE = Set.of("GET", "HEAD", "OPTIONS");
    private final String publicOrigin;

    public CsrfInterceptor(AuthProperties props) {
        this.publicOrigin = origin(props.baseUrl());
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if (SAFE.contains(request.getMethod()) || sameOrigin(request)) return true;
        response.setStatus(403);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"error\":\"csrf\",\"message\":\"Pedido recusado: abra o jogo pelo endereço oficial e tente de novo.\"}");
        return false;
    }

    private boolean sameOrigin(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin != null) {
            String from = origin(origin);
            return from != null && (from.equals(publicOrigin) || from.equals(origin(request.getScheme() + "://" + request.getHeader("Host"))));
        }
        String site = request.getHeader("Sec-Fetch-Site");
        if (site != null) return site.equals("same-origin");
        return request.getHeader(HEADER) != null;
    }

    /** "esquema://host:porta" com a porta padrão explícita; null se não der para entender. */
    private static String origin(String url) {
        try {
            URI u = URI.create(url);
            if (u.getScheme() == null || u.getHost() == null) return null;
            int port = u.getPort() >= 0 ? u.getPort() : u.getScheme().equalsIgnoreCase("https") ? 443 : 80;
            return (u.getScheme() + "://" + u.getHost() + ":" + port).toLowerCase();
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
