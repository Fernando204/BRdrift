package br.com.cargame.mail;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Envio de e-mails (application.yml, prefixo "game.mail"); o servidor SMTP fica em spring.mail. */
@ConfigurationProperties(prefix = "game.mail")
public record MailProperties(String mode, String from) {}
