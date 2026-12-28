package br.com.cargame.mail;

import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/**
 * Modos (CARGAME_MAIL_MODE): "smtp" envia; "log" mostra o e-mail no console, só para desenvolvimento; "off" não envia:
 * o cadastro pede só usuário e senha, e a recuperação de senha fica desativada. Vazio: smtp se houver servidor; senão, off.
 */
@Component
public class SmtpTransport implements MailTransport {
    private static final Logger log = LoggerFactory.getLogger(SmtpTransport.class);
    private final JavaMailSender sender;
    private final String mode, from;

    public SmtpTransport(JavaMailSender sender, MailProperties props, @Value("${spring.mail.host:}") String host) {
        this.sender = sender;
        this.from = props.from() == null ? "" : props.from().strip();
        this.mode = pickMode(props.mode(), !host.isBlank(), System.getenv("RENDER") != null);
        if (mode.equals("smtp") && (host.isBlank() || from.isEmpty()))
            throw new IllegalStateException("Para enviar e-mails, defina CARGAME_SMTP_HOST e CARGAME_MAIL_FROM.");
        if (mode.equals("smtp")) log.info("E-mails: envio por SMTP");
        else if (mode.equals("log")) log.warn("E-mails: modo de desenvolvimento, as mensagens só aparecem neste console");
        else log.warn("E-mails desligados: cadastro só com usuário e senha, sem recuperação de senha. Para ligar, defina CARGAME_SMTP_HOST e CARGAME_MAIL_FROM.");
    }

    /** Numa hospedagem, o modo "log" gravaria links de senha nos registros: lá, sem SMTP, o envio fica desligado. */
    static String pickMode(String configured, boolean hasHost, boolean onHost) {
        String m = configured == null ? "" : configured.strip().toLowerCase();
        if (m.isEmpty()) return hasHost ? "smtp" : "off";
        if (!m.equals("smtp") && !m.equals("log") && !m.equals("off"))
            throw new IllegalStateException("CARGAME_MAIL_MODE deve ser smtp, log ou off.");
        return m.equals("log") && onHost ? "off" : m;
    }

    @Override
    public boolean available() { return !mode.equals("off"); }

    @Override
    public void deliver(String to, Mail mail) throws Exception {
        if (mode.equals("log")) {
            log.info("\n--- E-MAIL (modo log) ---\nPara: {}\nAssunto: {}\n\n{}\n-------------------------", to, mail.subject(), mail.text());
            return;
        }
        if (mode.equals("off")) return;
        MimeMessage message = sender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
        helper.setFrom(from);
        helper.setTo(to);
        helper.setSubject(mail.subject());
        helper.setText(mail.text(), mail.html());
        message.setHeader("Auto-Submitted", "auto-generated");   // ninguém responde "estou de férias" para o jogo
        sender.send(message);
    }
}
