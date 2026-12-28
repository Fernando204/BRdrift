package br.com.cargame.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import br.com.cargame.mail.Mail;
import br.com.cargame.mail.MailTemplates;
import java.time.Instant;
import org.junit.jupiter.api.Test;

/** Regras sem banco: reconhecer o aparelho, mascarar o e-mail e escapar o que vai para o HTML dos e-mails. */
class AuthRulesTest {
    private static void check(String ua, String device, String browser, String os) {
        ClientInfo c = ClientInfo.of("203.0.113.1", ua);
        assertEquals(device + "|" + browser + "|" + os, c.fingerprint(), ua);
    }

    @Test
    void reconheceAparelhos() {
        check("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", "Computador", "Edge", "Windows");
        check("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Computador", "Firefox", "Linux");
        check("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "iPhone", "Safari", "iOS");
        check("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", "Celular ou tablet Android", "Chrome", "Android 10");
        check("Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0", "Celular ou tablet Android", "Firefox", "Android 14");
        check("Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36", "SM-G991B", "Samsung Internet", "Android 13");
        assertNull(ClientInfo.of("1.1.1.1", null).browser());
        assertEquals(300, ClientInfo.of("1.1.1.1", "x".repeat(9000)).userAgent().length());
    }

    @Test
    void emailsEscapamOTextoEMascaramOEndereco() {
        Mail m = new MailTemplates().newDevice("<img src=x onerror=alert(1)>", Instant.now(), "\"Chrome\"<b>", "1.2.3.4", "https://jogo.example/");
        assertFalse(m.html().contains("<img") || m.html().contains("<b>"));
        assertTrue(m.html().contains("&lt;img"));
        assertEquals("a•••@x.com", EmailAddress.mask("ab@x.com"));
        assertEquals("fu•••@x.com", EmailAddress.mask("fulano@x.com"));
    }
}
