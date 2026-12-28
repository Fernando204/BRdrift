package br.com.cargame.auth;

import br.com.cargame.common.ApiException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;

/**
 * Regras para senhas NOVAS (cadastro, troca e recuperação). As senhas das contas antigas continuam valendo como estão:
 * o login nunca passa por aqui.
 */
public final class PasswordRules {
    static final int MIN = 8, LONG = 15, MAX_BYTES = 72;   // o BCrypt ignora o que passa de 72 bytes
    /** Senhas mais tentadas em ataques que passariam nas outras regras. */
    private static final Set<String> COMMON = Set.of("12345678a", "a12345678", "abc12345", "abcd1234", "1q2w3e4r", "1q2w3e4r5t",
            "q1w2e3r4", "qwerty123", "qwerty12", "qwert123", "password1", "password12", "password123", "passw0rd", "p@ssw0rd", "p@ssword1",
            "senha123", "senha1234", "senha12345", "senha@123", "minhasenha1", "mudar123", "mudar@123", "admin123", "admin1234",
            "iloveyou1", "eu123456", "teste123", "teste1234", "brasil123", "brasil10", "brasil2026", "flamengo1", "flamengo10",
            "corinthians1", "palmeiras1", "saopaulo1", "gabriel123", "123456789a", "a123456789", "123mudar", "aa123456", "1234qwer",
            "qwer1234", "asdf1234", "zxcvbnm1", "welcome1", "brdrift1", "brdrift123", "drift123", "drift1234");

    private PasswordRules() {}

    public static void check(String password, String confirmation, String username, String email) {
        if (password == null || password.length() < MIN) fail("A senha deve ter pelo menos 8 caracteres.");
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) fail("A senha é longa demais (máximo de 72 caracteres).");
        if (password.length() < LONG && (password.chars().noneMatch(Character::isLetter) || password.chars().allMatch(Character::isLetter)))
            fail("Misture letras com números ou símbolos (ou use uma frase com 15 caracteres ou mais).");
        String lower = password.toLowerCase(Locale.ROOT);
        if (COMMON.contains(lower) || password.chars().distinct().count() < 4) fail("Essa senha é fácil de adivinhar. Escolha outra.");
        if (contains(lower, username) || email != null && contains(lower, email.substring(0, email.indexOf('@'))))
            fail("A senha não pode conter o seu nome de usuário nem o seu e-mail.");
        if (!password.equals(confirmation)) throw ApiException.badRequest("password_mismatch", "As duas senhas não são iguais.");
    }

    private static boolean contains(String password, String part) {
        return part != null && part.length() >= 4 && password.contains(part.toLowerCase(Locale.ROOT));
    }

    private static void fail(String message) {
        throw ApiException.badRequest("invalid_password", message);
    }
}
