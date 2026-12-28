package br.com.cargame;

import br.com.cargame.auth.CsrfInterceptor;
import br.com.cargame.auth.UserAccount;
import br.com.cargame.auth.UserAccountRepository;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/**
 * Contas prontas para os testes das regras do jogo. São contas antigas (só usuário e senha), gravadas direto no banco
 * como as de antes do e-mail; o teste entra pelo login de verdade. O cadastro novo é testado em AuthApiTest.
 */
@Component
public class TestAccounts {
    public static final String PASSWORD = "segredo1";
    private static final String HASH = new BCryptPasswordEncoder(4).encode(PASSWORD);
    private final UserAccountRepository users;

    public TestAccounts(UserAccountRepository users) {
        this.users = users;
    }

    public UserAccount legacy(String username) {
        return users.save(new UserAccount(username, HASH));
    }

    /** Cria a conta antiga e devolve o corpo do login dela, no formato que o jogo antigo mandava. */
    public String legacyLogin(String username) {
        legacy(username);
        return "{\"username\":\"" + username + "\",\"password\":\"" + PASSWORD + "\"}";
    }

    /** Os pedidos dos testes levam o cabeçalho do jogo (a proteção contra CSRF é testada em AuthApiTest). */
    @Configuration
    static class GameHeader {
        @Bean
        MockMvcBuilderCustomizer gameHeader() {
            return b -> b.defaultRequest(MockMvcRequestBuilders.get("/").header(CsrfInterceptor.HEADER, "1"));
        }
    }
}
