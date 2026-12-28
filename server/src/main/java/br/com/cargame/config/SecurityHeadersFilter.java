package br.com.cargame.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Cabeçalhos de segurança. As respostas de conta não ficam em cache; a página dos links de e-mail só roda o próprio código. */
@Component
public class SecurityHeadersFilter extends OncePerRequestFilter {
    private static final String ACCOUNT_PAGE = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
            + "img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        String path = request.getRequestURI();
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "SAMEORIGIN");   // ninguém põe a tela de login dentro de outro site
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        if (path.equals("/conta.html")) {
            response.setHeader("Content-Security-Policy", ACCOUNT_PAGE);
            response.setHeader("Referrer-Policy", "no-referrer");
        }
        if (path.startsWith("/api/auth") || path.startsWith("/api/account") || path.equals("/api/me")) response.setHeader("Cache-Control", "no-store");
        chain.doFilter(request, response);
    }
}
