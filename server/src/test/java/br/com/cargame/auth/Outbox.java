package br.com.cargame.auth;

import br.com.cargame.mail.Mail;
import br.com.cargame.mail.MailTransport;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Caixa de saída dos testes: guarda os e-mails em vez de enviar. */
class Outbox implements MailTransport {
    record Sent(String to, Mail mail) {
        /** Token do link do e-mail (o que vem depois do "=" no #). */
        String token() {
            Matcher m = Pattern.compile("#(?:confirmar|senha)=([A-Za-z0-9_-]+)").matcher(mail.text());
            if (!m.find()) throw new AssertionError("e-mail sem link: " + mail.subject());
            return m.group(1);
        }
    }

    final List<Sent> sent = new CopyOnWriteArrayList<>();
    volatile boolean available = true;

    @Override public boolean available() { return available; }
    @Override public void deliver(String to, Mail mail) { sent.add(new Sent(to, mail)); }

    /** Espera o próximo e-mail para o endereço (o envio é em segundo plano) e o tira da caixa. */
    Sent take(String to) throws InterruptedException {
        for (int i = 0; i < 250; i++) {
            for (Sent s : sent) if (s.to().equals(to)) { sent.remove(s); return s; }
            Thread.sleep(20);
        }
        throw new AssertionError("nenhum e-mail para " + to + "; caixa: " + sent.stream().map(Sent::to).toList());
    }

    /** Confere que nada chega (dá tempo para o segundo plano terminar). */
    void nothing() throws InterruptedException {
        Thread.sleep(300);
        if (!sent.isEmpty()) throw new AssertionError("não devia enviar: " + sent.stream().map(s -> s.to() + " " + s.mail().subject()).toList());
    }
}
