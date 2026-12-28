package br.com.cargame.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * IP e aparelho de quem fez o pedido.
 *
 * O IP padrão é request.getRemoteAddr(): com forward-headers-strategy=native, o Tomcat só aceita X-Forwarded-For vindo
 * de um proxy em rede interna e lê a lista da direita para a esquerda, então o que o visitante escreve no cabeçalho
 * não vale. No Render o último endereço da lista é o da Cloudflare (o mesmo para muita gente): lá vale o cabeçalho
 * CF-Connecting-IP, que ela sempre reescreve. Outro proxy: CARGAME_CLIENT_IP_HEADER.
 */
@Component
public class ClientInfoResolver {
    private static final Pattern IP = Pattern.compile("[0-9A-Fa-f:.]{3,45}");
    private final String header;

    @Autowired
    public ClientInfoResolver(AuthProperties props) {
        this(props.clientIpHeader(), System.getenv("RENDER") != null);
    }

    ClientInfoResolver(String configured, boolean onRender) {
        String h = configured == null ? "" : configured.strip();
        this.header = h.equalsIgnoreCase("none") ? null : !h.isEmpty() ? h : onRender ? "CF-Connecting-IP" : null;
    }

    public ClientInfo of(HttpServletRequest request) {
        return ClientInfo.of(ip(request), request.getHeader("User-Agent"));
    }

    private String ip(HttpServletRequest request) {
        String v = header == null ? null : request.getHeader(header);
        return v != null && IP.matcher(v.strip()).matches() ? v.strip() : request.getRemoteAddr();
    }
}
