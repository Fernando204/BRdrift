package br.com.cargame.mail;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;

/**
 * E-mails da conta com a identidade do jogo (asfalto e placa amarela). Tabelas e estilos embutidos, sem imagens de fora:
 * é o que os leitores de e-mail aceitam, e abre inteiro no celular. Todo texto variável passa por HtmlUtils.htmlEscape.
 */
@Component
public class MailTemplates {
    private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm", Locale.forLanguageTag("pt-BR"))
            .withZone(ZoneId.of("America/Sao_Paulo"));
    private static final String IGNORE = "Se não foi você, ignore este e-mail: nada muda sem abrir o link.";

    /** button e link: null quando o e-mail é só um aviso. */
    private record Content(String subject, String title, List<String> paragraphs, String button, String link, String note) {}

    public Mail confirmSignup(String username, String link, int hours) {
        return render(new Content("Confirme seu e-mail no BRdrift", "Falta só confirmar",
                List.of("Olá, " + username + ". Sua conta no BRdrift foi criada.", "Confirme que este e-mail é seu para entrar no jogo."),
                "Confirmar e-mail", link, "O link vale por " + hours + " horas e só pode ser usado uma vez. " + IGNORE));
    }

    public Mail confirmEmail(String username, String link, int hours) {
        return render(new Content("Confirme seu novo e-mail no BRdrift", "Confirme este e-mail",
                List.of("O piloto " + username + " pediu para usar este endereço na conta do BRdrift.",
                        "Depois de confirmar, você também pode entrar com o e-mail e recuperar a senha por ele. Moedas, carros e progresso continuam iguais."),
                "Confirmar e-mail", link, "O link vale por " + hours + " horas e só pode ser usado uma vez. " + IGNORE));
    }

    public Mail resetPassword(String username, String link, int minutes) {
        return render(new Content("Crie uma nova senha no BRdrift", "Nova senha",
                List.of("Recebemos um pedido para trocar a senha da conta " + username + "."),
                "Criar nova senha", link, "O link vale por " + minutes + " minutos e só pode ser usado uma vez. " + IGNORE));
    }

    /** Alguém tentou se cadastrar com um e-mail que já tem conta: quem avisa é o e-mail, nunca a tela. */
    public Mail alreadyRegistered(String username, String home) {
        return render(new Content("Você já tem uma conta no BRdrift", "Este e-mail já tem conta",
                List.of("Alguém tentou criar uma conta no BRdrift com este e-mail, mas ele já é da conta " + username + ".",
                        "Entre com este e-mail e a sua senha. Se esqueceu a senha, use \"Esqueci minha senha\" na tela de entrada."),
                "Abrir o jogo", home, "Se não foi você, não precisa fazer nada: sua conta não mudou."));
    }

    public Mail alreadyLinked(String username, String home) {
        return render(new Content("Este e-mail já está em uma conta do BRdrift", "E-mail já em uso",
                List.of("Alguém tentou colocar este e-mail em outra conta do BRdrift, mas ele já é da conta " + username + ".",
                        "Um e-mail só pode ficar em uma conta."),
                "Abrir o jogo", home, "Se não foi você, não precisa fazer nada: sua conta não mudou."));
    }

    public Mail passwordChanged(String username, Instant at, String device, String home) {
        return render(new Content("Sua senha do BRdrift foi alterada", "Senha alterada",
                List.of("A senha da conta " + username + " foi alterada em " + WHEN.format(at) + " (horário de Brasília)" + from(device) + ".",
                        "Por segurança, as outras sessões abertas foram encerradas."),
                "Abrir o jogo", home, "Não foi você? Use \"Esqueci minha senha\" agora mesmo para recuperar a conta."));
    }

    public Mail emailChanged(String username, Instant at, String newAddressMasked, String home) {
        return render(new Content("O e-mail da sua conta BRdrift mudou", "E-mail alterado",
                List.of("O e-mail da conta " + username + " mudou para " + newAddressMasked + " em " + WHEN.format(at) + " (horário de Brasília).",
                        "Este endereço não serve mais para entrar nem para recuperar a senha."),
                "Abrir o jogo", home, "Não foi você? Entre com seu nome de usuário ou com o novo e-mail e troque a senha. Se não conseguir, fale com a equipe do jogo."));
    }

    public Mail newDevice(String username, Instant at, String device, String ip, String home) {
        return render(new Content("Novo acesso à sua conta BRdrift", "Novo acesso",
                List.of("A conta " + username + " entrou em um aparelho ou navegador novo em " + WHEN.format(at) + " (horário de Brasília)" + from(device) + ".",
                        "Endereço IP: " + (ip == null ? "não identificado" : ip) + "."),
                "Abrir o jogo", home, "Foi você? Então está tudo certo. Se não foi, troque a senha: isso encerra as outras sessões."));
    }

    private static String from(String device) {
        return device == null || device.isBlank() ? "" : ", em " + device;
    }

    private static Mail render(Content c) {
        return new Mail(c.subject(), text(c), html(c));
    }

    private static String text(Content c) {
        StringBuilder b = new StringBuilder("BRdrift\n\n").append(c.title()).append("\n\n");
        for (String p : c.paragraphs()) b.append(p).append("\n\n");
        if (c.link() != null) b.append(c.button()).append(":\n").append(c.link()).append("\n\n");
        return b.append(c.note()).append("\n").toString();
    }

    private static String html(Content c) {
        StringBuilder body = new StringBuilder();
        for (String p : c.paragraphs())
            body.append("<p style=\"margin:0 0 14px;font-size:16px;line-height:1.5;color:#d9d7d0\">").append(esc(p)).append("</p>");
        String action = c.link() == null ? "" : """
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 22px"><tr><td bgcolor="#ffc400" style="border-radius:2px">
                <a href="%1$s" style="display:inline-block;padding:15px 30px;font:bold 17px Arial,sans-serif;color:#14130f;text-decoration:none;text-transform:uppercase">%2$s</a>
                </td></tr></table>
                <p style="margin:0 0 18px;font-size:13px;line-height:1.5;color:#b3b9b8">Se o botão não abrir, copie este endereço no navegador:<br>
                <a href="%1$s" style="color:#ffd84d;word-break:break-all">%1$s</a></p>
                """.formatted(esc(c.link()), esc(c.button()));
        return """
                <!DOCTYPE html>
                <html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
                <meta name="color-scheme" content="dark"><title>%1$s</title></head>
                <body style="margin:0;padding:0;background:#0d0f10">
                <div style="display:none;max-height:0;overflow:hidden">%2$s</div>
                <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" bgcolor="#0d0f10"><tr><td align="center" style="padding:28px 14px">
                <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Arial,Helvetica,sans-serif">
                <tr><td style="padding:0 0 18px"><span style="display:inline-block;padding:6px 10px;background:#ffc400;color:#14130f;font:bold 26px Arial,sans-serif">BR</span><span style="display:inline-block;padding:6px 8px;color:#f4f2ec;font:bold 26px Arial,sans-serif">DRIFT</span></td></tr>
                <tr><td bgcolor="#1b1f21" style="padding:32px 28px;border-top:6px solid #ffc400">
                <h1 style="margin:0 0 18px;font:bold 28px/1.15 Arial,sans-serif;color:#f4f2ec;text-transform:uppercase">%3$s</h1>
                %4$s%5$s
                <p style="margin:0;padding-top:18px;border-top:1px dashed #596164;font-size:13px;line-height:1.5;color:#b3b9b8">%6$s</p>
                </td></tr>
                <tr><td style="padding:18px 4px;font-size:12px;line-height:1.5;color:#8b9392">E-mail automático do BRdrift. Nunca pedimos sua senha por e-mail.</td></tr>
                </table></td></tr></table></body></html>
                """.formatted(esc(c.subject()), esc(c.paragraphs().get(0)), esc(c.title()), body, action, esc(c.note()));
    }

    private static String esc(String s) {
        return HtmlUtils.htmlEscape(s, "UTF-8");
    }
}
