package br.com.cargame.auth;

import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

/** Registra e lista o histórico de acesso. O log do servidor recebe o mesmo evento, sem e-mail e com o IP cortado. */
@Service
public class AccessLog {
    private static final Logger log = LoggerFactory.getLogger("seguranca");
    static final int MAX_PAGE = 50;

    private final AccessEventRepository events;
    private final Duration keep;

    public AccessLog(AccessEventRepository events, AuthProperties props) {
        this.events = events;
        this.keep = Duration.ofDays(props.historyDays());
    }

    public void record(String userId, AccessEvent.Type type, String sessionId, ClientInfo client) {
        record(userId, type, sessionId, client, Instant.now());
    }

    void record(String userId, AccessEvent.Type type, String sessionId, ClientInfo client, Instant at) {
        events.save(new AccessEvent(userId, type, at, sessionId, client, at.plus(keep)));
        log.info("{} conta={} ip={}", type, userId, shortIp(client));
    }

    public Page<AccessEvent> list(String userId, int page, int size) {
        return events.findByUserIdOrderByAtDescIdDesc(userId, PageRequest.of(Math.max(0, Math.min(page, 10_000)), Math.max(1, Math.min(size, MAX_PAGE))));
    }

    /** A conta já entrou antes, mas nunca por este aparelho e navegador? (consultar antes de registrar o login) */
    boolean isNewDevice(String userId, ClientInfo c) {
        return events.existsByUserIdAndType(userId, AccessEvent.Type.LOGIN)
                && !events.existsByUserIdAndTypeAndClientDeviceAndClientBrowserAndClientOs(userId, AccessEvent.Type.LOGIN, c.device(), c.browser(), c.os());
    }

    void forget(String userId) {
        events.deleteByUserId(userId);
    }

    private static String shortIp(ClientInfo c) {
        if (c == null || c.ip() == null) return "-";
        String ip = c.ip();
        int cut = ip.contains(":") ? ip.indexOf(':', ip.indexOf(':') + 1) : ip.lastIndexOf('.');
        return cut > 0 ? ip.substring(0, cut) + ".x" : "-";
    }
}
