package br.com.cargame.social;

import java.security.SecureRandom;
import java.util.regex.Pattern;

/**
 * ID público do jogador: BR-XXXX-XXXX, sorteado pelo servidor uma única vez por conta (ProfileService.migrate) e nunca
 * trocado. Sem letras que se confundem (I, L, O, 0, 1), para dar para ditar. 31^8 combinações e índice único no banco.
 */
public final class PlayerIds {
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final Pattern VALID = Pattern.compile("BR-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}");
    private static final SecureRandom RANDOM = new SecureRandom();

    private PlayerIds() {}

    public static String random() {
        StringBuilder b = new StringBuilder("BR-");
        for (int i = 0; i < 8; i++) {
            if (i == 4) b.append('-');
            b.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return b.toString();
    }

    /** Aceita como a pessoa digitou ou colou (minúsculas, espaços, sem traços, sem o BR); null se não é um ID. */
    public static String normalize(String text) {
        if (text == null || text.length() > 40) return null;
        String s = text.toUpperCase().replaceAll("[^A-Z0-9]", "");
        if (s.length() == 10 && s.startsWith("BR")) s = s.substring(2);
        if (s.length() != 8) return null;
        String id = "BR-" + s.substring(0, 4) + "-" + s.substring(4);
        return VALID.matcher(id).matches() ? id : null;
    }
}
