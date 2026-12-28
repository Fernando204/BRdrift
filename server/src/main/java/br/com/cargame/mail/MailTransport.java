package br.com.cargame.mail;

/** Entrega um e-mail (SMTP, console em desenvolvimento ou a caixa de saída dos testes). */
public interface MailTransport {
    /** false: este servidor não tem como enviar e-mails. */
    boolean available();

    /** Lança uma exceção se não conseguiu entregar. */
    void deliver(String to, Mail mail) throws Exception;
}
