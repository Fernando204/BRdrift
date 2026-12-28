# Contas e login: desenvolvimento e produção

## O que muda para os jogadores

- **Contas antigas** (só usuário e senha) continuam entrando do mesmo jeito. Um aviso no menu convida a adicionar um e-mail, sem bloquear nada. Depois de confirmar, a conta entra com o usuário ou com o e-mail e passa a poder recuperar a senha.
- **Contas novas** precisam de e-mail confirmado e entram só com ele.
- Quem está logado na hora da publicação continua logado: a sessão antiga é convertida no primeiro uso.
- Conta antiga sem e-mail e com a senha esquecida não tem recuperação automática, porque não há como provar quem é o dono.

## Antes de publicar

O `main` publica sozinho no Render (`autoDeploy: true`). **O e-mail pode ficar para depois.** Sem ele, conta nova pede só usuário e senha e entra na hora; a recuperação de senha e o vínculo de e-mail ficam desativados e somem das telas. Quem esquecer a senha nesse período não tem como recuperá-la.

Ao configurar o e-mail, tudo volta sozinho: cadastros novos passam a exigir confirmação, e as contas criadas sem e-mail continuam entrando pelo usuário e são convidadas a adicionar um. Para ligar o envio:

1. Escolha um provedor SMTP e verifique nele o domínio ou o remetente (SPF e DKIM; sem isso os e-mails caem no spam).
2. **Porta:** o plano gratuito do Render [bloqueia as portas 25, 465 e 587](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports). Use um provedor que aceite a **2525** ou passe para um plano pago.
3. No painel do Render, em Environment, preencha as variáveis abaixo. Senhas ficam só lá, nunca no repositório.
4. Faça uma cópia do banco (comando na seção "Voltar atrás").

| Variável | Para quê | Exemplo |
|---|---|---|
| `CARGAME_SMTP_HOST` | servidor SMTP; definir esta variável liga o envio | `smtp.provedor.com` |
| `CARGAME_SMTP_PORT` | porta | `2525` |
| `CARGAME_SMTP_USERNAME`, `CARGAME_SMTP_PASSWORD` | credenciais do provedor | |
| `CARGAME_MAIL_FROM` | remetente verificado | `BRdrift <nao-responda@seudominio.com.br>` |
| `CARGAME_SMTP_STARTTLS` | criptografia; deixe ligada em produção (padrão `true`) | `true` |
| `CARGAME_SMTP_SSL` | só para a porta 465 (aí `STARTTLS=false`) | `false` |
| `CARGAME_SMTP_AUTH` | usuário e senha (padrão `true`) | `true` |
| `CARGAME_PUBLIC_URL` | endereço usado nos links. Opcional: o padrão é o `RENDER_EXTERNAL_URL`. Defina se houver domínio próprio | `https://jogo.exemplo.com` |
| `CARGAME_CLIENT_IP_HEADER` | cabeçalho com o IP do visitante. Vazio no Render: `CF-Connecting-IP`; `none`: nenhum | |
| `CARGAME_MAIL_MODE` | `smtp`, `log` (mostra no console; nunca em produção) ou `off`. Vazio: `smtp` se houver `CARGAME_SMTP_HOST`; senão, `off` | |

Prazos e limites (validade dos links, tentativas, retenção do histórico) ficam em `server/src/main/resources/application.yml`, em `game.session` e `game.auth`.

## Cookies, domínio e CORS

- O cookie `CG_SESSION` é `HttpOnly`, `SameSite=Lax` e `Secure` com HTTPS. Vence após 30 dias sem uso e, em qualquer caso, aos 90 dias.
- Jogo, API e WebSocket ficam na mesma origem, então **não há CORS para configurar**. Se o jogo for para outro domínio, mude `CARGAME_PUBLIC_URL`; as pessoas precisam entrar de novo, porque o cookie é do domínio antigo.
- Alterações só são aceitas vindas do próprio jogo (`Origin`, `Sec-Fetch-Site` ou o cabeçalho `X-BRdrift`).

## Banco de dados

Não há script de migração: os campos novos são opcionais e os documentos antigos são lidos como estão. Na primeira subida o servidor cria sozinho:

| Coleção | O que entra |
|---|---|
| `users` | `email`, `emailKey` (índice único esparso), `pendingEmail`, `pendingEmailKey`, `emailVerifiedAt`, `passwordChangedAt`, `emailSignup` |
| `sessions` | id público, aparelho, criação, último uso e validade |
| `auth_tokens` | links dos e-mails (só o hash), apagados por TTL |
| `access_events` | histórico de acesso, apagado por TTL após 180 dias |
| `rate_limits` | contadores de tentativas, apagados por TTL |

Só cadastros **novos** que nunca confirmaram o e-mail são apagados (após 7 dias, para liberar o nome). Contas antigas nunca entram nessa limpeza.

**Privacidade (LGPD):** o histórico guarda IP e navegador do dono da conta, visíveis só para ele, por 6 meses. O registro do servidor tem o IP cortado e nenhum e-mail. Vale citar isso na política de privacidade do jogo.

## Depois de publicar

1. Abra o site com uma conta antiga e confira moedas e carros.
2. Crie uma conta de teste e entre (com e-mail configurado, confirme antes pelo link).
3. Com e-mail configurado, peça uma recuperação de senha e use o link.
4. **IP:** em Conta, confira se o IP da sessão é o seu. Depois entre com um cabeçalho falso; o histórico deve mostrar o IP verdadeiro, nunca `1.2.3.4`:

```powershell
curl.exe -s -X POST https://SEU-ENDERECO/api/auth/login -H "Content-Type: application/json" -H "X-BRdrift: 1" -H "CF-Connecting-IP: 1.2.3.4" -H "X-Forwarded-For: 1.2.3.4" -d '{\"login\":\"CONTA_DE_TESTE\",\"password\":\"SENHA_DE_TESTE\"}'
```

Se aparecer `1.2.3.4`, defina `CARGAME_CLIENT_IP_HEADER=none` e repita o teste. Até isso ser conferido, trate o IP e os limites por IP como não confirmados.

## Voltar atrás

A versão anterior do servidor grava o documento inteiro do jogador e **descarta os campos que não conhece**. Se ela voltar ao ar, cada conta que jogar perde o e-mail e as marcas novas. Moedas, carros e progresso não são afetados. Por isso, antes de voltar:

```powershell
mongodump --uri "SUA_URI" --db cargame --collection users --out copia-users
```

- Com a versão antiga no ar, as contas criadas por e-mail entram com o **nome de usuário** e a mesma senha, inclusive as que ainda não tinham confirmado.
- Ao publicar de novo a versão nova, recoloque os campos de e-mail a partir da cópia, casando pelo `_id`. Não restaure a coleção inteira: isso apagaria o progresso feito nesse meio-tempo.
- Durante uma troca de versão as duas podem ficar no ar por instantes. Publique num horário de pouco movimento.

## Desenvolvimento

Sem nenhuma variável, o envio fica desligado, como no Render sem SMTP. Com `CARGAME_MAIL_MODE=log`, os e-mails aparecem no console do servidor. Para vê-los prontos, use o capturador local, que não entrega nada a ninguém:

```powershell
node tools/capturar_emails.mjs 2525
```

```powershell
cd server; $env:CARGAME_SMTP_HOST='localhost'; $env:CARGAME_SMTP_PORT='2525'; $env:CARGAME_SMTP_AUTH='false'; $env:CARGAME_SMTP_STARTTLS='false'; $env:CARGAME_MAIL_FROM='BRdrift <jogo@exemplo.com>'; mvn spring-boot:run
```

Os testes de conta usam o banco `cargame_auth_unit_test`: `cd server; mvn test`.
