package br.com.cargame.mail;

import br.com.cargame.auth.EmailAddress;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Entrega com novas tentativas. Chame de uma tarefa em segundo plano: pode demorar. */
@Service
public class Mailer {
    private static final Logger log = LoggerFactory.getLogger(Mailer.class);
    private static final long[] WAIT_MS = {2_000, 8_000};
    private final MailTransport transport;

    public Mailer(MailTransport transport) {
        this.transport = transport;
    }

    public boolean available() { return transport.available(); }

    public void send(String to, Mail mail) {
        for (int attempt = 0; ; attempt++) {
            try {
                transport.deliver(to, mail);
                return;
            } catch (Exception e) {
                // só o tipo do erro: a mensagem do servidor SMTP pode trazer endereços
                log.warn("E-mail \"{}\" para {} falhou (tentativa {}): {}", mail.subject(), EmailAddress.mask(to), attempt + 1, e.getClass().getSimpleName());
                if (attempt >= WAIT_MS.length) {
                    log.error("E-mail \"{}\" não foi entregue. Confira as variáveis CARGAME_SMTP_*.", mail.subject());
                    return;
                }
                try {
                    Thread.sleep(WAIT_MS[attempt]);
                } catch (InterruptedException stop) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
        }
    }
}
