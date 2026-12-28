package br.com.cargame.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Regras de conta e segurança (application.yml, prefixo "game.auth"). */
@ConfigurationProperties(prefix = "game.auth")
public record AuthProperties(String publicUrl, String clientIpHeader, int confirmHours, int resetMinutes, int unconfirmedDays,
                             int historyDays, Limits limits) {

    public record Limits(int loginPerIp, int loginPerAccountAndIp, int loginPerAccount, int signupPerIp, int mailCooldownSeconds,
                         int mailPerAddress, int mailPerIp, int tokenPerIp, int passwordCheck) {}

    /** Endereço público sem a barra final. */
    public String baseUrl() {
        return publicUrl.strip().replaceAll("/+$", "");
    }
}
