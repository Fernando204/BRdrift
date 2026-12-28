package br.com.cargame.auth;

import br.com.cargame.common.ApiException;
import java.util.Locale;
import java.util.regex.Pattern;

/** Formato, comparação e exibição de endereços de e-mail. */
public final class EmailAddress {
    // sem espaços, quebras de linha ou aspas: também impede injetar cabeçalhos no e-mail enviado
    private static final Pattern FORMAT = Pattern.compile(
            "^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+[A-Za-z]{2,63}$");

    private EmailAddress() {}

    /** Endereço limpo, ou erro 400 se o formato não vale. */
    public static String parse(String raw) {
        String v = raw == null ? "" : raw.strip();
        if (v.length() > 254 || v.indexOf('@') > 64 || !FORMAT.matcher(v).matches())
            throw ApiException.badRequest("invalid_email", "Digite um e-mail válido, como nome@exemplo.com.");
        return v;
    }

    /** Forma usada para comparar: "Fulano@Exemplo.com" e "fulano@exemplo.com" são o mesmo endereço. */
    public static String key(String address) {
        return address.strip().toLowerCase(Locale.ROOT);
    }

    /** "fulano@exemplo.com" vira "fu•••@exemplo.com" (telas abertas só com o link, sem entrar na conta). */
    public static String mask(String address) {
        if (address == null) return null;
        int at = address.indexOf('@');
        return address.substring(0, Math.min(at <= 3 ? 1 : 2, at)) + "•••" + address.substring(at);
    }
}
