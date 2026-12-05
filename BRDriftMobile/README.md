# BR Drift Online — app Android

App Android nativo (Java) que roda o **BR Drift Online** numa WebView em tela cheia, com
**modo online** (o site `https://brdrift-online.onrender.com`) e **modo offline** de verdade (o jogo
inteiro vem dentro do APK).

```
BRDriftMobile/
├── app/
│   ├── build.gradle                 ← SDK, dependência (androidx.webkit) e a tarefa syncGameAssets
│   ├── proguard-rules.pro
│   └── src/
│       ├── main/
│       │   ├── AndroidManifest.xml  ← paisagem, tela cheia, sem recriar a Activity
│       │   ├── java/com/brdrift/mobile/
│       │   │   ├── MainActivity.java   ← WebView, online/offline, tela cheia, Voltar, ciclo de vida
│       │   │   └── GameBridge.java     ← window.BRDriftApp (o jogo pede "Jogar online")
│       │   ├── res/                  ← tela de carregamento, ícone adaptativo, temas, textos
│       │   └── assets/game/          ← cópia do jogo (gerada no build, fora do git)
│       └── debug/                    ← só no debug: http liberado para o servidor local
├── build.gradle, settings.gradle, gradle.properties
└── gradlew / gradlew.bat (Gradle 8.7)
```

## Requisitos

- Android Studio **Koala (2024.1)** ou mais novo (AGP 8.5, Gradle 8.7, **JDK 17** — o que vem no Android Studio).
- Android SDK 35 (Android 15). O app roda do **Android 7.0 (API 24)** em diante, com WebGL 2.
- Node.js, para compilar o jogo (`npm run build` na pasta do jogo).

## Abrir e compilar

1. Na pasta do jogo (a raiz deste repositório), compile o JavaScript:
   ```powershell
   npm run build
   ```
2. No Android Studio: **File › Open** e escolha a pasta `BRDriftMobile`. Espere o Gradle sincronizar.
3. **Run ▶** num celular (depuração USB) ou emulador.

A cada build, a tarefa `syncGameAssets` copia o jogo para `app/src/main/assets/game`:
`index.html`, `src/styles/*.css`, `dist/game.js` e os binários de `assets/` (modelos GLB, mapas
JSON). As cópias `assets/**/*.js` em base64 (só servem para abrir por `file://`) ficam de fora.
A pasta do jogo é `brdrift.gameDir` em `gradle.properties` (padrão `../..`). Se o projeto Android
for copiado para outro lugar sem o jogo, o build usa a cópia que já estiver em `assets/game`.

## Gerar o APK

APK de teste (assinado com a chave de debug, instala direto no celular):

```powershell
.\gradlew.bat assembleDebug
```

Sai em `app\build\outputs\apk\debug\app-debug.apk` (~36 MB).

Versão de loja (release, com R8):

1. Crie uma chave uma vez (guarde-a fora do repositório):
   ```powershell
   keytool -genkeypair -v -keystore brdrift-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias brdrift
   ```
2. Crie `BRDriftMobile/keystore.properties` (já está no `.gitignore`):
   ```properties
   storeFile=brdrift-release.jks
   storePassword=...
   keyAlias=brdrift
   keyPassword=...
   ```
3. Gere o APK ou o pacote para a Play Store:
   ```powershell
   .\gradlew.bat assembleRelease
   ```
   ```powershell
   .\gradlew.bat bundleRelease
   ```

No Android Studio dá para fazer o mesmo em **Build › Generate Signed App Bundle / APK**.

## Como o app funciona

| Situação | O que acontece |
|---|---|
| Abriu com internet | Carrega a versão online. Depois de 6 s sem resposta (o servidor gratuito do Render dorme), a tela explica a espera e mostra **Jogar offline**. Sem resposta em 75 s, abre a versão offline sozinho. |
| Abriu sem internet | Abre direto a versão offline, com um aviso. |
| Servidor respondeu com erro (5xx) | Tenta de novo a cada 4 s até o limite; depois, versão offline. |
| Internet caiu durante o jogo online | Aviso discreto no topo com **Jogar offline**. Some quando a conexão volta. |
| Na versão offline | O menu mostra o cartão **Jogar online › Conectar**, que volta para a versão online se houver internet. |
| Botão Voltar | Faz o mesmo que o Esc do jogo (fecha mapa, peixaria, oficina; pausa e continua). Sem nada para fechar, um segundo toque em 2 s sai do app. |
| App em segundo plano | O jogo pausa e o som para. A WebView e a partida continuam na memória. |
| Processo da WebView morreu (falta de memória) | Uma WebView nova é criada e o jogo reabre, sem fechar o app. |

A versão offline é servida em `https://appassets.androidplatform.net/assets/game/` pelo
`WebViewAssetLoader` (androidx.webkit): é uma origem https de verdade, então `fetch` dos modelos
e mapas funciona igual ao site, sem `file://` e sem liberar acesso a arquivos.

O app se identifica no user agent (`BRDriftApp/1.0.0`). O jogo usa isso para ligar os controles de
toque desde o início, entrar direto no modo offline na cópia local e atender o botão Voltar
(`src/platform/AppBridge.js`).

### Publicar o jogo atualizado no Render

O modo online abre **o que está publicado** em `brdrift-online.onrender.com`. Os controles de toque
novos, o HUD compacto e a integração com o app (Voltar, pausa em segundo plano, cartão
"Jogar online") estão no código do jogo (`index.html`, `src/`), então só aparecem no modo online
depois de publicar esta versão no Render. Até lá o app funciona com o site antigo, mas com o HUD
antigo e com o Voltar só no "toque duas vezes para sair". O modo offline já usa o código novo,
porque a cópia vai dentro do APK.

A versão publicada antes deste app também tem três falhas de toque corrigidas aqui: ◀ ▶ não viravam o
carro (o jogo só lia as teclas A/D), a 1ª pessoa a pé não girava com o dedo e os botões só acendiam
~130 ms depois do toque. O `render.yaml` tem `autoDeploy: true`: enviar o commit para a branch `main`
do GitHub publica a versão nova.

### Configuração da WebView (desempenho)

- WebView nativa, sem frameworks; uma só, criada uma vez (só é recriada se o processo dela cair).
- Aceleração por hardware da janela; nenhuma camada extra na WebView (`LAYER_TYPE_HARDWARE` copiaria
  cada quadro do WebGL).
- `configChanges` no manifesto: girar, teclado, tema escuro, tamanho da janela etc. não recriam a
  Activity nem recarregam o jogo. A exceção proposital é a densidade ("Tamanho da tela" nas
  configurações do Android): a WebView não refaz a escala com a página aberta, então nesse caso a
  Activity é recriada e o jogo reabre (o login continua).
- Os arquivos offline são lidos na thread de rede da WebView (`shouldInterceptRequest`), nunca na
  thread principal. Os GLB ficam sem compressão zip no APK (já vêm comprimidos com meshopt).
- `textZoom` 100 (fonte grande do sistema não desmonta o HUD), zoom desligado, toque longo desligado
  (segurar o acelerador não abre seleção de texto), tela sempre ligada durante o jogo.
- Login preservado: cookies gravados (`CookieManager.flush()`) sempre que o app sai da tela.

## Controles no celular

O centro da tela fica livre. Botões de vidro semitransparentes com borda fina e ícones em linha,
sem fundo sólido; ao tocar, encolhem um pouco e clareiam. Cada polegar controla uma zona, e um dedo
pode deslizar de um botão para o vizinho sem soltar (ex.: ◀ → ▶).

| Onde | Botões | Antes |
|---|---|---|
| Esquerda, embaixo | ◀ ▶ direção (grandes) | iguais |
| Direita, embaixo | acelerador (alto, na ponta), freio/ré, freio de mão acima do freio, N₂O acima do acelerador (só com o kit) | iguais |
| Ao lado do freio | + e − da marcha (só no câmbio manual) | − A + sempre visíveis |
| Topo, ao lado do minimapa | câmera, mapa GPS (só na cidade), voltar à pista, faróis, **⋯** | 11 botões numa fila |
| Dentro do **⋯** | setas, pisca-alerta, câmbio A/M, dia/noite, pintura | na fila do topo |
| Direita, no meio | ações do momento: entrar/sair do carro, dar partida, porta, oficina, boate, prédio… | iguais |
| Embaixo, no centro | painel compacto: conta-giros, marcha, velocímetro, combustível, turbo e nitro | painéis grandes à direita |

Saíram só os dois atalhos repetidos: 🚪 (entrar/sair) e 🔑 (partida), que já aparecem como ações
do momento à direita, com o nome escrito ("Entrar no carro", "Dar partida"). Menu, Modo normal/drift,
Modo táxi, Chamar táxi, Edição e Peixes continuam no canto superior esquerdo, menores.

**Câmera:** arrastar o dedo no meio da tela gira a câmera, sempre no sentido do dedo (para a direita,
olha para a direita). Em **1ª pessoa a pé** o arrasto gira a mira e ◀ ▶ viram o personagem (em 3ª
pessoa eles andam para o lado, como A/D). No banco do carro, a olhada em volta volta sozinha para a
frente depois de um instante.

**Resposta ao toque:** todo botão acende no instante em que o dedo encosta (realce feito pelo jogo, em
~15 ms). O `:active` do CSS não serve no Android: ele só aparece ~130 ms depois do toque e some em
toques rápidos, o que dava a sensação de atraso no HUD antigo.

## Limitações do modo offline

O modo offline é o **Treino solo** completo do jogo, mas nada que dependa do servidor existe nele:

- **Sem conta**: login, moedas, loja, ranking, carreira de taxista e garagem salva ficam só online.
- **Sem multiplayer**: sala global, salas privadas, outros jogadores, carona e **Modo Táxi** (os
  passageiros e corridas vêm do servidor).
- **Sem economia**: combustível, nitro pago e peças compradas são da conta online. Offline, o turbo,
  o nitro, a cor e a suspensão são grátis e ficam só no aparelho (como no site sem servidor).
- **Pesca**: dá para pilotar o barco, mas guardar e vender peixes pede a conta online.
- **Progresso separado**: opções e preferências da versão offline ficam no armazenamento da origem
  local (`appassets.androidplatform.net`); as da versão online, no do site. Uma não vê a outra.
- **Atualizações**: a cópia offline é a do momento em que o APK foi gerado. A versão online mostra
  sempre o que está publicado no Render.

Funciona offline: os três mapas (Circuito, Salto de Pirapora, Enseada do Sol), todos os carros,
dirigir, drift com pontuação, câmeras, faróis, dia e noite, GPS, oficina (cor e suspensão),
entrar e sair do carro a pé, boate, prédio e barco.

## Testar a versão online com o servidor do computador

O build de debug aceita outro endereço online e libera `http` só para `localhost`/`10.0.2.2`:

```powershell
adb reverse tcp:8080 tcp:8080
```
```powershell
.\gradlew.bat assembleDebug -Pbrdrift.onlineUrl=http://localhost:8080/
```

Com o build de debug, `chrome://inspect` no Chrome do computador mostra a WebView do app
(console, elementos, desempenho).

## O que foi testado

Emulador Android 15 (API 35, x86_64, WebView 124, tela 1080×2400 a 420 dpi = 915×412 no CSS):

- **Offline**: sem acesso ao servidor, o app abre sozinho a cópia local; Treino solo no Circuito,
  a pé e de carro, partida, câmera, barra "⋯", Voltar (pausa/continua) e app em segundo plano
  (volta pausado, mesma partida, sem recarregar).
- **Online** (servidor local com banco de teste, `-Pbrdrift.onlineUrl` + `adb reverse`): login, sala
  global em Salto de Pirapora com táxi, moedas, combustível no painel, mapa GPS (Voltar fecha).
  Internet cortada no meio da partida → aviso "Jogar offline" → versão offline → internet de volta →
  **Conectar** → online de novo, ainda logado.
- **Direção e câmera no toque**: ◀ ▶ viram o carro (acelerando a ~50 km/h, 52° em 1,2 s); arrastar a tela
  gira a 1ª pessoa a pé e no carro; em 1ª pessoa a pé ◀ ▶ giram a visão sem andar de lado.
- **Multitoque**: acelerador + direção ao mesmo tempo; polegar deslizando de ◀ para ▶ sem soltar;
  soltar só a direção mantém o acelerador; soltar tudo libera tudo. Andar a pé com os botões.
- **Telas**: 915×412 (celular 20:9), 640×360 (celular pequeno 16:9), 800×600 e 1024×768 (4:3),
  1280×800 (tablet), com câmbio manual e kit de nitro ligados: nenhum botão se sobrepõe.
- **Release**: `assembleRelease` com R8 e lint passa; a ponte `BRDriftApp` continua funcionando.
- O endereço real `brdrift-online.onrender.com` não respondia na máquina dos testes
  (`ERR_NAME_NOT_RESOLVED`); o caminho online foi validado com o servidor local, que é o mesmo código.
