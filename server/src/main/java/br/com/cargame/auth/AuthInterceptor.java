package br.com.cargame.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * Protege as rotas da API: lê o cookie de sessão e guarda o id do usuário na requisição.
 * Sem sessão válida, responde 401. Também resolve parâmetros {@link CurrentUser}: o id (String) ou a sessão (AuthSession).
 */
@Component
public class AuthInterceptor implements HandlerInterceptor, HandlerMethodArgumentResolver {
    static final String USER_ATTR = "cargame.userId", SESSION_ATTR = "cargame.session";

    private final SessionService sessions;
    private final SessionCookies cookies;
    private final ClientInfoResolver clients;

    public AuthInterceptor(SessionService sessions, SessionCookies cookies, ClientInfoResolver clients) {
        this.sessions = sessions;
        this.cookies = cookies;
        this.clients = clients;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        String token = cookies.read(request);
        var found = sessions.resolve(token, clients.of(request));
        if (!found.valid()) {
            response.setStatus(401);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write(found.expired() ? "{\"error\":\"session_expired\",\"message\":\"Sua sessão expirou. Entre na sua conta de novo.\"}"
                    : "{\"error\":\"unauthorized\",\"message\":\"Faça login para continuar.\"}");
            return false;
        }
        if (found.renewed()) response.addHeader(HttpHeaders.SET_COOKIE, cookies.create(token, request).toString());
        request.setAttribute(USER_ATTR, found.session().getUserId());
        request.setAttribute(SESSION_ATTR, found.session());
        return true;
    }

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.hasParameterAnnotation(CurrentUser.class) && (parameter.getParameterType() == String.class || parameter.getParameterType() == AuthSession.class);
    }

    @Override
    public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer mav, NativeWebRequest request, WebDataBinderFactory binder) {
        return request.getNativeRequest(HttpServletRequest.class).getAttribute(parameter.getParameterType() == String.class ? USER_ATTR : SESSION_ATTR);
    }
}
