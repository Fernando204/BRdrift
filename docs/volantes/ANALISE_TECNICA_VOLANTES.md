# BR-Drift — Análise técnica: suporte profissional a volantes

> **Status:** somente análise e planejamento. Nada do jogo foi alterado.
> **Fontes lidas:** `carGame.zip` (jogo antigo: `src/main.js`, `index.html`, `README.md`, `server/`) e o repositório BR-Drift (`src/`, `test/`, `index.html`, `README.md`).
> **Convenção de honestidade:** cada afirmação sobre código cita arquivo e linha. O que vem do meu conhecimento da Gamepad API (comportamento de navegadores/drivers) e **não** do código está marcado como **[validar]**: não tenho um volante físico aqui, então isso precisa ser confirmado com o seu hardware na Etapa 0.

---

## Resumo executivo

1. **O jogo antigo não tem "suporte a volantes" no sentido de reconhecer modelos.** Ele usa a **Gamepad API** do navegador, trata qualquer dispositivo como "o primeiro gamepad", e deixa o **jogador atribuir eixos/botões por captura** (mexe o volante → o jogo anota qual índice de eixo mudou). Não há banco de modelos, não há calibração de centro/limites persistida, não há curva. A decisão boa dele é a *captura interativa de eixo/botão*; o resto é frágil (detalhes na seção 1).
2. **O BR-Drift hoje só entende controle Xbox** (mapeamento `standard`): esterço = analógico esquerdo eixo 0, acelerador/freio = **botões** 7/6 (gatilhos), freio de mão = LB. Um volante com mapeamento não padrão **não funcionaria**: o jogo leria os eixos/botões errados.
3. **A infraestrutura que dá para aproveitar é boa:** o `InputSystem` já centraliza a leitura em **um poll por quadro**, já tem *fonte ativa* (teclado/gamepad), deadzone, `Settings` persistente e testes com `navigator` simulado. O ponto de entrada da física é estreito e limpo: `physicsInput = { accel, brake, handbrake, steer }` (`Game.js:1605-1625`).
4. **O maior obstáculo técnico para sensação de simulador não está no input, está na física:** `PhysicsSystem.js:38` aplica um **filtro passa-baixa** em `steer` (taxa 6/s ⇒ ~170 ms de atraso) pensado para teclado. Com volante isso mata o contra-esterço de drift. Além disso, o esterço é **normalizado por velocidade** (`steerLimit`, linha 86), o que é comportamento de arcade, não 1:1 com o volante.
5. **Recomendação:** novo módulo `src/input/wheel/` (núcleo puro, testável) integrado ao `InputSystem` como uma **terceira fonte (`'wheel'`)**, sem dependências novas, com **perfis por dispositivo** em `localStorage`, assistente de calibração, e **um modo de esterço "direto" opcional** no `PhysicsSystem`. Force feedback **fica fora do escopo v1** (a Gamepad API não envia FFB de volante — ver seção 9).

---

## 1. Como funciona o sistema antigo (carGame)

Tudo está em **um único arquivo**: `src/main.js` (~1700+ linhas de input/UI/física misturadas) mais o painel em `index.html:768-795` e `:823`.

### 1.1 Detecção e API

| Pergunta | Resposta (código) |
|---|---|
| API usada | **Gamepad API** (`navigator.getGamepads()`), `main.js:1200-1207`. Sem WebHID, sem drivers. |
| Eventos | `gamepadconnected` / `gamepaddisconnected` (`main.js:1646-1660`) — **só atualizam a UI**; a leitura real é por *polling* a cada quadro em `updateGamepadInput()` (`:1372`). |
| Qual dispositivo é usado | `getConnectedGamepad()` devolve **o primeiro `pad` não nulo** (`:1203-1206`). Não checa `pad.connected`, não prefere um modelo, não suporta vários. |
| Volante vs controle comum | **Não diferencia.** Qualquer gamepad é tratado como "volante" (o painel até se chama "Configuração do volante", `index.html:768`). |
| Reconhecimento de modelos | **Inexistente.** `pad.id` só é exibido na tela (`:1329-1330`) e usado como chave do cache de inferência (`:1307`). |

### 1.2 Mapeamento de eixos e botões

Em vez de tabela por modelo, há **duas camadas**:

1. **Inferência automática** (`inferGamepadDefaults`, `:1271-1296`), calculada **uma vez por `pad.id`** e cacheada (`:1307-1310`), usando os valores *no instante da conexão*:
   - eixo mais próximo de 0 (|v| < 0.2) → **direção**;
   - os dois eixos com maior |v| (≥ 0.2) → **acelerador** e **freio** (pressupõe que pedais "em repouso" ficam num extremo, ex.: −1);
   - os dois primeiros botões ativos naquele instante → marcha +/−.
   Isto é uma **heurística de estado instantâneo**, não de modelo. O comentário em `:1014-1020` mostra que ela já causou "trocas de marcha erráticas" e foi remendada com cache.
2. **Calibração manual por captura** (`beginCalibration`/`updateCalibration`, `:1505-1615`): o jogador clica "Configurar volante/acelerador/freio/marcha +/−"; o jogo tira um *snapshot* dos eixos/botões (`:1508-1511`) e, a cada quadro, procura o eixo com maior variação (`findSignificantAxis`, `:1443-1480`) ou o botão que ficou ativo e **não estava ativo no snapshot** (`findPressedButton`, `:1482-1503` — ótimo: evita capturar botão "grudado"). Ao capturar, grava e persiste.

A prioridade final (`getActiveGamepadConfig`, `:1298-1324`): valor calibrado salvo > inferido. `sanitizeGamepadConfig` (`:1056-1082`) impede que dois papéis usem o mesmo índice (anula o segundo).

Nenhum papel é fixo: o que existe de papéis é **steering, throttle, brake, shiftUp, shiftDown** (`:987-995`). Não há embreagem, freio de mão pelo volante (`controls.handbrake = keys.space`, `:1410`), nem outros botões.

### 1.3 Tratamento de valores

- **Direção:** `|v| < deadzone ? 0 : v * steeringSensitivity` (sensibilidade padrão **1.8**, `:988-989`, `:1399`), depois `clamp(-1,1)` (`:1407`). Consequência: **satura em ~55 % do curso** do volante (1/1.8). Não há centro calibrado (assume 0), nem limites, nem curva, nem ângulo de rotação.
- **Pedais (`normalizeAxisToUnit`, `:1041-1054`):** autocalibração **em memória** — guarda `min`/`max` já vistos por *índice de eixo* em `gamepadAxisRange` (`:1012`) e normaliza `(v−min)/(max−min)`; devolve 0 se o `span < 0.05` (ainda não houve movimento) ou abaixo da deadzone (0.05).
- **Botões:** `getButtonActivity` = max(value, pressed?1:0) (`:1223-1228`); limiar de acionamento **0.05** (`:1417-1418`) e borda de subida tratada em `main.js:1903-1910`.
- **Zona morta:** um único valor global `deadzone` (0.05) para os 3 eixos; **sem rescale** (um valor logo acima da zona morta salta de 0 para ~0.05).

### 1.4 Calibração, mínimos, máximos e centro

- **Não existe calibração de centro nem de limites do volante.**
- Pedais: o "min/max" é aprendido **na sessão**, **não é persistido** (`gamepadAxisRange` é uma variável de módulo) e **não é limpo na desconexão** (`:1652-1660` limpa só o cache de inferência).
- Persistência: `localStorage['car-game-gamepad-config-v1']` (`:985`, `:1119-1122`), **uma única configuração global** (não por dispositivo). Se ao ler o JSON a sanitização muda algo, a chave é **apagada** (`:1110-1112`).

### 1.5 Desconexão e reconexão

- Desconectou → `getConnectedGamepad()` devolve `null` → `controls` zerado e `gamepadActive=false` (`:1374-1388`) e o jogo volta ao teclado automaticamente (`:1894-1901`).
- Reconectou → a inferência é refeita (cache limpo), a **configuração global salva é reaplicada** mesmo que seja *outro* dispositivo.

### 1.6 Como o comando chega na física

`updateGamepadInput()` → `controls.{steering,throttle,brake,shiftUp,shiftDown}` → no passo de física (`:1891-1910`): escolhe teclado *ou* pad por eixo (`useGamepadFor*`), e usa `steeringInput` para girar **`carState.heading` diretamente com uma taxa** (`:2075-2080`: `heading += turnRate * |steer| * dir * dt`). Ou seja, a física antiga é **cinemática de arcade** (não há ângulo de esterço de roda nem pneu), então o valor do volante vira "velocidade de giro".

### 1.7 Limitações / decisões a melhorar (do jogo antigo)

| # | Problema | Evidência |
|---|---|---|
| 1 | **Pedais invertidos** (repouso em +1, pressionado em −1 — comum em volantes) ficam com valor **1 em repouso** após o autoaprendizado: `min` vira −1, repouso +1 ⇒ `(1−(−1))/2 = 1`. A captura de acelerador exige `current > 0.05` (`:1463`), que só aceita pedal que sobe. | `:1041-1054`, `:1462-1468` |
| 2 | Heurística de inferência é contraditória (assume pedal em repouso num extremo, mas normaliza supondo repouso = mínimo) e depende de **o que estava pressionado na conexão**. | `:1271-1296` |
| 3 | Sem identificação de modelo ⇒ **config única** para qualquer dispositivo. | `:985`, `:1056` |
| 4 | Sem calibração de centro/limites ⇒ volantes com folga/offset (centro ≠ 0) giram sozinhos; volantes com rotação menor que a esperada nunca chegam a ±1 (compensado só pela sensibilidade 1.8, que satura cedo). | `:1399` |
| 5 | Sem curva/linearidade; sem inversão de eixo; sem rotação configurável. | — |
| 6 | Range de pedal só em memória; não limpo na desconexão. | `:1012`, `:1652` |
| 7 | UI do painel é reescrita **todo quadro** enquanto visível (`innerHTML`). | `:1240-1268` |
| 8 | Tudo num único arquivo de ~1700 linhas, sem testes. | — |
| 9 | Não filtra `pad.connected`; vários dispositivos ⇒ pega o primeiro. | `:1203-1206` |

**O que vale reaproveitar como *conceito* (não como código):** (a) captura interativa por variação em relação a um snapshot; (b) ignorar botões já pressionados no snapshot; (c) cache por `pad.id`; (d) polling único por quadro.

---

## 2. Como funciona hoje o sistema de controles do BR-Drift

### 2.1 Cadeia completa do comando

```
navigator.getGamepads()           InputSystem.update()  (Game.js:1420, 1 vez/quadro)
        │                                 │
        ▼                                 ▼
 pad.axes / pad.buttons  ──►  this.axes[0..3] (deadzone)  /  trigger()/buttonDown()  (InputSystem.js:119-178)
                                          │
                                          ▼
                     InputSystem.value('accel'|'brake'|'left'|'right'|'hb')  (:104-116)
                                          │
                                          ▼
              Game.#stepPhysics → this.physicsInput = {accel, brake, handbrake, steer}  (Game.js:1605-1625)
                                          │   (subpassos de GAME.physicsStep = 8,5 ms, Constants.js:4)
                                          ▼
                       PhysicsSystem.step(ctrl, input, map, dt)  (PhysicsSystem.js:31)
```

### 2.2 `InputSystem` (`src/systems/InputSystem.js`)

- **Teclado/toque/gamepad no mesmo objeto.** `value(action)` = `max(teclado, pad)` (`:104-116`).
- **Mapa fixo "standard"**: `GAMEPAD_BUTTONS` (`:42-46`): a=0 … lt=6, rt=7, lb=4, leftStick=10… e `axes[0..3]` = leftX, leftY, rightX, rightY (`:160-163`). **Nenhuma camada de remapeamento**: se o dispositivo não é `standard`, tudo vira lixo.
- **Seleção do dispositivo** (`:119-131`): mantém o `index` atual; se não houver, prefere `/xbox|xinput/i` no `pad.id`, senão o primeiro conectado. **Isso é o mais próximo de "reconhecer modelo" que existe — e é só para Xbox.**
- Troca de fonte (`#setSource`, `:308-312`) por atividade: botão/eixo >0.08 ou gatilho >0.08 ⇒ `'gamepad'`; teclado/mouse ⇒ `'keyboard'`. `Game.js:266-269` reage atualizando ajuda/HUD.
- **Deadzone** (`applyDeadzone`, `:53-57`): *radial-por-eixo com rescale* (correto: remapeia o resto para 0..1). Padrão **0.16** (`:157`, `Settings.js:57`), faixa 0–0.5.
- Conexão/desconexão (`:284-300`).
- **Gatilhos lidos como botão analógico** (`trigger()`, `:165-169`): `buttons[7].value`. Em volante não padrão, pedais costumam ser **eixos**, não botões [validar].
- Rótulos de ajuda por fonte (`GAMEPAD_LABELS`, `:47-51`) — só Xbox.

### 2.3 Consumidores de input fora do carro

`GamepadNavigator.js` (menus: usa `leftY`/`leftX`, `a`/`b`/`lb`/`rb`/dpad); `FirstPersonController` (a pé: `movement()`); `Boating.js:143-144` (lê `value('accel'|'brake'|'left'|'right')`); `Game.js:1627-1659` (`#handleGamepad`: Start pausa, A liga motor, Y entra/sai, X/B reduzem/aumentam marcha **só se manual**, RS troca câmera); `Game.js:1661-1675` (câmera com analógico direito). **Atenção:** se um volante entrar com mapeamento `standard` falso ou os eixos 0/1 virarem "leftX/leftY", os menus e a navegação a pé passam a ser controlados pelo volante — hoje, qualquer pad já faz isso.

### 2.4 Configuração e UI atuais

- `Settings.js:56-59` + `save()` `:105-108`: `padCam`, `padDz`, `padInvY`, `padSteer` dentro da chave `opts`.
- UI: aba **Controles** (`index.html:159-180`, `Menu.js:45-68`, `:109-118`): sliders de câmera, zona morta, **sensibilidade da direção** (0.25–2, multiplica `leftX`, `Game.js:1616`), inverter Y, restaurar. Rebind de **teclas** (`ACTIONS`, `InputSystem.js:5-33`) persistido em `STORAGE_KEYS.bindings = 'binds'` (`Constants.js:14`). **Não existe rebind de botões do pad** nem de eixos.
- Testes: `test/GamepadInput.test.js` (simula `navigator.getGamepads`) — padrão a reproduzir.

### 2.5 Física do veículo (`PhysicsSystem.step`, `src/systems/PhysicsSystem.js`)

Modelo de bicicleta com pneus (Magic Formula simplificada), em subpassos de 8,5 ms:

| Aspecto | Onde | Observação para o volante |
|---|---|---|
| **Entrada de esterço** | `:38` `steerInput += (input.steer − steerInput) * min(1, dt*(input.steer ? 6 : 10))` | **Filtro passa-baixa** (~160–170 ms de constante de tempo com input ≠ 0; ~100 ms ao soltar). Bom p/ teclado; **ruim p/ volante**. |
| Ângulo de roda | `:84-95` `steerLimit = min(0.6, 0.17 + 28/(v²+30))`; `steer = -steerInput*steerLimit*(hb?0.65:1) + contra-esterço automático`; clamp ±0.55 | O **curso útil encolhe com a velocidade** (normalização de arcade). No drift, `steerLimit` cresce com o ângulo de deriva (`:91`). Há **contra-esterço automático** (0.3 normal, `0.9*(1−userSteer)` no drift, `:93`). |
| Acelerador | `:73-81`, `:104-114` | `throttle = accel` analógico (0..1) ⇒ torque proporcional **já funciona** com pedal analógico. |
| Freio | `:139` `brakeForce = −dir*longFade*braking*11e3` | `braking = brake` analógico, 60/40 frente/trás (`:141-142`) ⇒ proporcional **já funciona**. |
| Ré (auto) | `:56-57`, `:74-76` | Em câmbio automático, o **freio engata a ré** quando parado (`brake && !accel && vLong<1.5`). Um pedal de freio com ruído em repouso pode disparar isso. |
| Câmbio | `ctrl.gear` (−1 ré, 0 neutro, 1…N), `ctrl.manual`, `setGear/shiftUp/shiftDown` (`VehicleController.js:89-110`); troca = `shiftTimer` (corte de torque, `:91`) | Existe **troca sequencial**; **não existe embreagem** (nenhuma ocorrência de "clutch"/"embreagem" no `EngineModel`/`Tuning`/`PhysicsSystem` além do comentário em `:90`). `engaged = ratio !== 0 && shiftTimer <= 0` (`:106`). |
| Freio de mão | `:52` `hb` **binário**; efeitos em `:142` (1500 N na traseira), `:147` (grip traseiro ×0.6/0.75), `:188-189`, `:92` (esterço ×0.65) | Alavanca analógica **não** é suportada pela física. |
| Transferência de carga | `:98-99` (`mass*ax*0.35/wb`, clamp ±2 kN) | Já acoplada a `K.ax`. |
| Aderência/derrapagem | `:140-155`: círculo de atrito, `slipLoss`, `tireDrift` (modo drift) vs. Pacejka-like (normal), relaxamento do pneu `:151` | Esterço mais "bruto" ⇒ mais slip. O volante é tão sensível quanto o dedo do jogador. |
| TC / ESC | `:121-131`, `:168-185` (só modo normal) | Atuam sobre `steer`/`yaw`; **precisam ser reavaliados** com volante (ESC compara yaw com referência baseada em `steer`). |
| Suspensão visual/rodas | `Vehicle.js:653-657` | Roda dianteira usa `K.steer*1.2`; volante 3D: `-K.steer/0.45*2.8` rad com mola amortecida. **Já mostra o volante do carro girando** — com volante físico ficará consistente. |
| Colisão | `CollisionSystem.vehicleVsObstacles`, `map.collideVehicle` (`:206-207`) | Independe do input. |
| Multiplayer | `Game.js:760` envia `s.steer`; `RemotePlayers.js:381` interpola | O input bruto **não é enviado** ⇒ volante não muda o protocolo. O servidor (Spring Boot) valida corridas por tempo/velocidade entre checkpoints (`mp/RoomRace.java:31, 245`) e plausibilidade de táxi (`RoomTaxi.java:352`); **não vê o dispositivo**. |

**Loop:** `GameLoop.tick` (rAF, `dt` ≤ 0.05) → `Game.frame` → `input.update()` → `#handleGamepad` → `#stepPhysics` (n subpassos com o **mesmo** `physicsInput`, `Game.js:1618-1620`). Ou seja, o input é amostrado **uma vez por quadro de render** e mantido constante nos subpassos.

**Build:** esbuild gera um único `dist/game.js` (`package.json`), sem dependências de runtime além de Three. Testes: `node --test` (`test/`).

---

## 3. Componentes que precisarão ser modificados

| Arquivo | Mudança | Risco |
|---|---|---|
| `src/systems/InputSystem.js` | Delegar leitura/seleção de dispositivo a um `DeviceRegistry`; nova fonte `'wheel'`; `value()` e `label()` passam a consultar `wheel` quando ativo; `axes[]`/`trigger()` continuam para gamepad padrão. | Médio (arquivo central; cobrir com os testes existentes). |
| `src/core/Game.js` | `#stepPhysics` (`:1605-1625`): obter `steer/accel/brake/handbrake/clutch` do `WheelInput` quando a fonte for volante; `#handleGamepad` (`:1627`): botões do volante (câmbio, partida, câmera…); `onGamepadChange` (`:261`): texto "Volante conectado". | Baixo-médio. |
| `src/systems/PhysicsSystem.js` | (a) `:38`: modo de esterço **direto** (sem passa-baixa ou com constante bem menor); (b) opcional `input.steerMode` + razão de esterço; (c) freio de mão analógico e embreagem (etapas finais). | **Alto** — é a física calibrada ("mude com cuidado", comentário `:11`). Alterações **sob flag**, comportamento atual intacto por padrão. |
| `src/core/Settings.js` | Pouca coisa (preferência global `inputPreference`); perfis de volante vão em **chave própria**. | Baixo. |
| `src/utils/Constants.js` | `STORAGE_KEYS.wheel = 'wheel'`. | Baixo. |
| `src/ui/Menu.js` + `index.html` (aba Controles) + CSS | Seção "Volante" (ou botão abrindo painel dedicado). | Baixo. |
| `src/ui/GamepadNavigator.js` | Não deixar o volante navegar menus por acidente (usar só pads `standard`/ou opt-in). | Baixo. |
| `README.md` | Documentar suporte e limites. | — |
| `test/` | Novos testes; `GamepadInput.test.js` deve continuar passando. | — |

---

## 4. Novos módulos e arquivos

Sem bibliotecas novas. Tudo ES modules, empacotado pelo esbuild existente.

```
src/input/wheel/
  DeviceRegistry.js     enumera pads, classifica, escolhe o ativo, reconexão, chave estável do dispositivo
  deviceId.js           parse de pad.id (Chrome/Firefox) → { vendor, product, name, mapping }
  profiles.data.js      perfis embutidos por vendor:product + perfil genérico (dados, sem lógica)
  AxisChannel.js        pipeline puro: bruto → inversão → calibração → deadzone → curva → saída
  curves.js             linear, exponencial, "S"/personalizada (funções puras)
  Calibration.js        máquina de estados do assistente (centro, limites, pedais, botões)
  ProfileStore.js       leitura/gravação/migração versionada em localStorage (via storage)
  WheelInput.js         fachada por quadro: devolve { steer, throttle, brake, clutch, handbrake, buttons{} }
  index.js              exporta a API pública
src/ui/WheelSettings.js painel de configuração + medidores ao vivo
src/styles/wheel.css    estilos do painel (ou dentro de interface.css)
test/
  AxisChannel.test.js  curves.test.js  DeviceRegistry.test.js  Calibration.test.js
  WheelInput.test.js   ProfileStore.test.js  PhysicsSteer.test.js
docs/volantes/          este documento + guia de usuário (depois)
tools/wheel-probe.html  (opcional, Etapa 0) página de captura bruta para coletar dados de modelos reais
```

---

## 5. Arquitetura proposta e fluxo de dados

### 5.1 Camadas

```
┌───────────────────────── (1) Aquisição ─────────────────────────┐
│ navigator.getGamepads()  — 1 chamada por quadro (Game.frame)    │
└──────────────┬──────────────────────────────────────────────────┘
               ▼
┌───────────────────────── (2) Dispositivos ──────────────────────┐
│ DeviceRegistry: lista de pads → classifica cada um:             │
│   'wheel' | 'gamepad' | 'unknown'                               │
│ chave estável: "vendor:product" (+ nº de eixos/botões)          │
│ escolhe wheel ativo; mantém controle Xbox para menus/câmera     │
└──────────────┬──────────────────────────────────────────────────┘
               ▼
┌───────────────────────── (3) Perfil ────────────────────────────┐
│ ProfileStore: perfil do usuário (se houver) > perfil embutido   │
│ (profiles.data.js) > perfil genérico "a calibrar"               │
│ define: papéis→eixos/botões, inversão, repouso, rotação, curvas │
└──────────────┬──────────────────────────────────────────────────┘
               ▼
┌───────────────────────── (4) Condicionamento ───────────────────┐
│ AxisChannel × N (steer, throttle, brake, clutch, handbrake…)    │
│ bruto → [inversão] → [calibração min/centro/max] → deadzone     │
│      → [saturação] → [curva] → saída normalizada                │
│ botões: debounce/borda de subida, limiar por botão              │
└──────────────┬──────────────────────────────────────────────────┘
               ▼
┌───────────────────────── (5) Fachada ───────────────────────────┐
│ WheelInput.read() → { steer −1..1 (fração do curso),            │
│   steerDeg, throttle 0..1, brake 0..1, clutch 0..1,             │
│   handbrake 0..1, buttons, edges }                              │
└──────────────┬──────────────────────────────────────────────────┘
               ▼
┌───────────────────────── (6) Integração ────────────────────────┐
│ InputSystem (fonte 'wheel') → Game.#stepPhysics                 │
│   physicsInput = { accel, brake, handbrake, steer,              │
│                    steerDirect:true, clutch }                   │
│ PhysicsSystem.step(...)                                          │
└─────────────────────────────────────────────────────────────────┘
```

### 5.2 Princípios

- **Núcleo puro** (3–5): funções sem DOM/`navigator`, recebendo `(rawValue, config)`; testáveis em Node como o `applyDeadzone` atual.
- **Um poll por quadro**; nenhum `Array.from`, `map` ou criação de objeto no caminho quente (objetos de saída reutilizados, como `movementInput` em `InputSystem.js:85`). Fora de partida (menus), o poll continua leve.
- **Papéis, não índices:** o resto do jogo nunca enxerga "eixo 2"; só `steer/throttle/brake/…`.
- **Gamepad padrão continua exatamente como está** — o volante entra como outra fonte e **não altera** o caminho Xbox.
- **Perfil = dados serializáveis versionados** (`version: 1`) com migração.

### 5.3 Estrutura de um perfil (proposta)

```jsonc
{
  "version": 1,
  "key": "046d:c24f",            // vendor:product (ou fallback por nome+contagem de eixos)
  "label": "nome mostrado no pad.id",
  "kind": "wheel",
  "axes": {
    "steer":    { "index": 0, "invert": false, "min": -1, "center": 0, "max": 1,
                  "deadzone": 0.00, "saturation": 1.0, "curve": { "type":"expo", "k": 0.0 },
                  "rotationDeg": 900, "gameRotationDeg": 540 },
    "throttle": { "index": 2, "invert": true,  "rest": 1, "full": -1, "deadzone": 0.02, "curve": {...} },
    "brake":    { "index": 3, "invert": true,  "rest": 1, "full": -1, "deadzone": 0.02, "curve": {...} },
    "clutch":   { "index": 1, "invert": true,  "rest": 1, "full": -1 },
    "handbrake":{ "kind": "button", "index": 7 }
  },
  "pedalMode": "separate",       // "separate" | "combined" (um eixo: + acelera / − freia)
  "buttons": { "shiftUp": 4, "shiftDown": 5, "ignition": 9, "camera": 3, "nitro": 0, "...": null },
  "calibratedAt": 0
}
```

*Os valores acima são **exemplos de formato**, não dados de nenhum modelo real.* Só entram em `profiles.data.js` modelos que eu **medir** (Etapa 0).

---

## 6. Estratégia de compatibilidade entre volantes

**Premissa do enunciado respeitada: nenhum mapeamento é assumido.** Hierarquia de resolução:

1. **Perfil do usuário** (calibrado por ele) para aquele dispositivo — sempre vence.
2. **Perfil embutido** só para modelos **verificados** no hardware real (vendor:product). No início, a lista é **vazia**; cresce a cada modelo testado.
3. **Perfil genérico não calibrado:** o jogo **não adivinha** — entra em "volante detectado, calibre para usar" (diferente do antigo, que inferia a partir do estado instantâneo). Os papéis ficam sem atribuição até o assistente rodar (leva ~30 s).

**Classificação wheel × controle:**
- `pad.mapping === 'standard'` ⇒ gamepad (hoje o Xbox) **[validar]**.
- Não `standard` + heurística (eixos ≥ 3, botões ≥ 10, nome com wheel/racing/driving/G29/T300/…, ou vendor conhecido) ⇒ **candidato a volante**.
- **O usuário sempre pode sobrescrever** ("usar este dispositivo como volante/controle"), e o resultado fica no perfil. A heurística só **sugere**.
- Hardware que se apresenta como `standard` mesmo sendo volante (alguns drivers/modos) [validar]: a tela de seleção de dispositivo permite forçar "volante".

**Identificação estável:** `pad.id` varia por navegador [validar]: Chrome costuma trazer `"Nome (… Vendor: xxxx Product: yyyy)"`; Firefox `"xxxx-yyyy-Nome"`. `deviceId.js` extrai `vendor`/`product` com ambos os formatos; se falhar, usa `nome + nº de eixos + nº de botões`. **`pad.index` nunca é a chave** (muda entre conexões).

**Vários dispositivos:** o `DeviceRegistry` mantém **um volante ativo** e **um gamepad ativo** (menus/câmera/botões auxiliares) — corrige a limitação de "primeiro pad".

**Particularidades que o pipeline precisa cobrir** (todas **[validar]** por modelo):
- Pedais com repouso em +1 ou −1 ou 0; escalas parciais (0..1 ou −1..1).
- Pedais **combinados** num eixo (acelerador+freio) em modelos antigos.
- Eixo "fantasma" (pedal/embreagem ausente fica parado num valor fixo) — não deve ser tratado como pedal pressionado ⇒ o assistente só aceita eixo que **varie**.
- Resolução variável do eixo de direção (passos grosseiros ⇒ pode exigir filtro leve).
- Volantes que expõem D-pad como **eixo** (hat) em vez de botões 12–15.
- Botões numerados diferentes entre navegadores/SO.

---

## 7. Estratégia de calibração e configuração

### 7.1 Pipeline de cada eixo (`AxisChannel`)

**Direção (bipolar):**
`raw → (invert) → centro: v' = (raw − center) / (raw>center ? max−center : center−min)` (assimétrico: lida com offset de centro e curso diferente por lado) `→ deadzone interna (com rescale, como o `applyDeadzone` existente) → saturação externa (permite atingir 100 % antes do batente) → curva → ±1`.

**Pedais (unipolares):**
`raw → (invert) → (raw − rest)/(full − rest) → clamp 0..1 → deadzone → saturação → curva`. **`rest` e `full` são lidos de dois pontos medidos** (pedal solto / pedal no fundo), o que resolve diretamente o defeito nº 1 do jogo antigo (polaridade).

**Curvas:** linear; expo (`y = sign(x)·|x|^γ` ou mistura linear/cúbica); opcionalmente pontos livres. Cada canal tem a sua (acelerador progressivo ≠ freio ≠ direção).

### 7.2 Assistente de calibração (`Calibration.js`)

Máquina de estados, reaproveitando a **ideia** do antigo (snapshot + variação) porém com rigor:

1. **Detectar** — "Solte tudo e não toque": amostra ~0.5 s ⇒ valor de repouso por eixo + ruído (σ).
2. **Direção** — "Gire todo para a esquerda, depois todo para a direita, depois centralize": o eixo candidato é o de **maior excursão** (> limiar relativo ao ruído); registra `min`, `max`, e **centro = leitura com as mãos fora**. Se a excursão total for menor que a esperada, mostra **graus estimados** (se `rotationDeg` conhecido) ou "curso detectado".
3. **Acelerador** — "Pise até o fundo e solte": captura `rest`/`full` e **polaridade automática** (sinal da variação). Exclui o eixo da direção.
4. **Freio** — idem. 5. **Embreagem** (opcional, "pular"). 6. **Freio de mão** (botão **ou** eixo, opcional).
7. **Botões** — para cada ação (marcha +/−, partida, câmera, nitro, pisca…): "Pressione o botão para *X*" com captura por borda de subida **ignorando botões já ativos no snapshot** (ideia preservada do antigo, `main.js:1491-1495`); detecta conflito e pergunta se quer trocar.
8. **Teste ao vivo** e **Salvar** (por dispositivo).

Regras: nenhuma captura é aceita se o mesmo eixo já estiver atribuído (com opção "trocar"); cancelar a qualquer momento não corrompe o perfil existente; aborta se o dispositivo desconectar.

### 7.3 Configuração exposta ao jogador

Por dispositivo: papéis→eixo/botão; **inverter** cada eixo; **centro/limites** (recalibrar); **zona morta** por canal; **sensibilidade/saturação**; **curva**; **graus de rotação do jogo** (ex.: usar 540° mesmo num volante de 900° — "soft lock"; **o hardware não é alterado**); modo de pedal (separado/combinado); alvo do freio de mão; tabela de botões. **Restaurar padrão**, **exportar/importar perfil (JSON)**, **perfil por carro (opcional futuro)**.

### 7.4 UI (`WheelSettings.js`)

- Dentro da aba **Controles** existente: bloco "Volante" com estado do dispositivo (nome, tipo detectado, "usar como volante/controle"), botão **Calibrar**, e **medidores ao vivo** (volante com ângulo em graus, barras de acelerador/freio/embreagem, LEDs dos botões numerados) — satisfaz "identificação visual" e "teste em tempo real".
- **Os medidores só atualizam quando a aba está visível**, escrevendo em elementos fixos (`style.transform`/`textContent`), **sem `innerHTML` por quadro** (defeito nº 7 do antigo). Sem alocação por quadro.
- Reuso do estilo/classes existentes (`.row`, `.distance-control`, `.controller-settings`) para consistência.

---

## 8. Estratégia de integração com a física

> Princípio: **não reescrever** o `PhysicsSystem`. Introduzir um **modo de esterço direto sob flag**, mantendo teclado/Xbox idênticos.

### 8.1 Direção (o ponto mais importante)

Problemas hoje para um volante (todos em `PhysicsSystem.js`):
1. **Atraso do filtro** `:38` (≈170 ms): o volante já tem a inércia da mão/hardware; somar o filtro atrasa correções de drift.
2. **`steerLimit` dependente de velocidade** `:86`: o mesmo ângulo de volante gera menos ângulo de roda a alta velocidade (arcade). Simuladores reais usam **razão de esterço fixa** (volante→roda) e deixam o pneu/yaw limitarem.
3. **Contra-esterço automático** `:93` brigaria com o jogador *e* com a mão no volante: no volante, **deveria ser reduzido/desligável** (o volante físico "sabe" onde está; o carro "ajudando" sem FFB cria dessincronia entre o volante físico e a roda).

Proposta (sob `input.steerMode === 'direct'`):
- `steerInput` = comando do volante **sem passa-baixa** (ou com constante pequena, ~15–25 ms, só para suavizar quantização do eixo — **valor a calibrar em jogo**).
- `steer_roda = steerInput × δmax_do_carro × atenuação(v)`, onde `δmax` é o ângulo de roda máximo (hoje 0.55–0.6 rad, `:94`) e `atenuação(v)` é **opcional e configurável** (0 = 1:1 puro; 1 = o comportamento arcade atual), padrão a definir por modo (normal × drift) em playtest.
- **Velocidade vs. esterço:** continuidade garantida porque `steerLimit` é função contínua; a transição entre arcade/direto é um interpolador `mix`, não um `if` abrupto (atende "ausência de mudanças bruscas").
- **Contra-esterço automático:** parâmetro `assist` (0..1) multiplicando o termo `:93`; padrão menor para volante.
- **Rotação do volante:** `steerInput = clamp(ângulo_do_volante / (gameRotationDeg/2))`. Ex.: volante de 900° configurado a 540° ⇒ ±270° = 100 %. O jogador escolhe conforme preferência (drift costuma preferir menor rotação) — **configurável, sem valor imposto**.
- **TC/ESC** (`:121-131`, `:168-185`): continuam no modo normal; reavaliar o limiar do ESC (`ref` usa `steer`), pois comandos mais rápidos produzem `yaw` mais rápido que o do teclado. Possível necessidade de `escStrength` menor com volante — **medir**.

### 8.2 Acelerador e freio

- Já proporcionais (`throttle`, `braking` analógicos). Trabalho é **condicionamento** (curva, deadzone, polaridade) e **tratamento de ré/auto** (`:56-57`): sugerir **histerese e limiar mínimo de freio** para não engatar ré por ruído de pedal; e botão/paddle dedicado de **ré** como alternativa em volante.
- Freio-motor/ECU não mudam.

### 8.3 Embreagem, câmbio, freio de mão

- **Câmbio sequencial (paddles):** mapear para `ctrl.shiftUp()/shiftDown()` (`VehicleController.js:98-110`) — **custo baixo**; já ativa o modo manual.
- **Câmbio H (opcional):** botões "marcha 1..N / R / N" ⇒ `ctrl.setGear(n)`; respeitar a proteção da ré (`:105-108`: só engata a ré parado).
- **Embreagem:** a física **não possui**. Duas fases: (1) pedal mapeado apenas como **corte de torque durante troca manual** (usa o `shiftTimer`/`engaged`, `:106`); (2) embreagem real = fator `clutch ∈ [0,1]` que multiplica `drive` e desacopla a inércia do motor em `massLong` (`:160`) — **mudança de física real**, deixada para uma etapa posterior e atrás de flag, porque afeta o motor modelado calibrado (`EngineModel`). **Não será prometida na v1.**
- **Freio de mão:** hoje binário. v1: botão ⇒ `handbrake=true` (igual ao hoje). Alavanca analógica (v2): `hb ∈ [0,1]` escalando `1500 N`, `0.6/0.75` do grip e `0.65` do esterço — alteração de poucas linhas, mas **precisa de playtest** para não quebrar o drift (a mecânica mais importante do jogo).

### 8.4 Frequência de amostragem

O poll ocorre por quadro de render; os subpassos de 8,5 ms (`Game.js:1618`) usam o mesmo valor. Em 60 Hz isso é 16,7 ms de granularidade; aceitável para v1. Melhoria opcional: **interpolar linearmente o `steer` entre o valor do quadro anterior e o atual nos subpassos** (suaviza degraus a 30–45 FPS sem filtro de atraso). Fica como ajuste da Etapa 7.

---

## 9. Possíveis problemas e soluções

| # | Problema | Solução |
|---|---|---|
| 1 | **Force feedback.** A Gamepad API só tem `vibrationActuator` (rumble de gamepad). **Não existe FFB de volante via Gamepad API** [validar por navegador]. | **Fora do escopo v1; não prometer.** Alternativa futura isolada: WebHID por fabricante (Chrome, permissão do usuário, protocolo proprietário, risco alto). Compensar com feedback visual/sonoro (volante 3D já gira, `Vehicle.js:657`) e centragem por driver/hardware do próprio volante. |
| 2 | Volante **não aparece** até o usuário mexer/pressionar algo (política de privacidade dos navegadores) [validar]. | Mensagem "Mexa o volante ou pressione um botão para ativá-lo". |
| 3 | `pad.id`/ordem de eixos **mudam entre Chrome/Firefox/Edge/WebView Android** [validar]. | Chave por vendor/product + fallback; perfis são do usuário; assistente não depende de índices. App Android (WebView, `AppBridge.js`) precisa ser **testado à parte** (volante USB/OTG/BT no Android é incerto). |
| 4 | **Eixos fantasma** e pedais ausentes. | Só aceitar eixo que **varie** acima do ruído medido na detecção. |
| 5 | **Deriva do centro / folga.** | Centro calibrado + deadzone interna pequena configurável (padrão de volante ≪ 0.16 do controle; **valor a definir em teste**). |
| 6 | Resolução baixa do eixo ⇒ degraus. | Filtro leve opcional (constante curta); interpolação nos subpassos. |
| 7 | **Conflito de fontes** (volante + teclado + Xbox) e menus controlados pelo volante. | `DeviceRegistry` separa volante × gamepad; `GamepadNavigator` ignora o volante; fonte ativa por atividade com histerese. |
| 8 | Físico: volante **mais rápido que o teclado** ⇒ ESC/TC atuando demais ou carro instável. | Modo direto sob flag; parâmetros `assist`/`escStrength`; playtest nos **dois modos** (normal/drift), como o próprio código exige (`PhysicsSystem.js:11`). |
| 9 | Regressão do **controle Xbox** e do teclado. | Testes existentes (`GamepadInput.test.js`, `PhysicsSystem.test.js`, `Settings.test.js`) como rede de segurança + novos testes de caracterização **antes** de mexer. |
| 10 | Desempenho. | 1 poll/quadro; sem alocação no loop; UI só quando visível; medir no `DiagnosticsPanel` (`monitor`) o custo de `input.update()`. |
| 11 | Perfil corrompido/versão antiga. | `ProfileStore` com `version`, validação e *fallback* sem apagar dados (diferente de `main.js:1110-1112`, que apaga a chave). |
| 12 | Multiplayer/anticheat. | Sem mudança de protocolo (envia `steer` já resultante); servidor valida por tempo/velocidade; volante não adiciona vantagem de input não permitida pela física. |
| 13 | Dispositivo desconecta durante a corrida. | Zerar pedais, **manter freio leve/neutro** configurável, pausar opcional, e reconectar sem perder perfil. |
| 14 | Sem hardware de teste aqui. | **Etapa 0** com o seu volante; o assistente e os perfis são desenhados para não depender de modelos conhecidos. Simulação por mocks em testes. |

**Perguntas em aberto (precisam da sua resposta antes da Etapa 2):**
1. Quais **modelos** de volante você tem/quer suportar primeiro? (e se tem pedais separados/câmbio H)
2. O alvo inclui o **app Android** (WebView) ou só navegador desktop?
3. Preferência de comportamento padrão: **esterço 1:1 puro** ou **híbrido** (parte da normalização de arcade atual)?

---

## 10. Plano de implementação em etapas

> Cada etapa termina com testes `npm test` verdes e é revertível. Etapas 3→4 mudam comportamento só com volante conectado.

**Etapa 0 — Coleta de dados reais (sem alterar o jogo)**
- Criar `tools/wheel-probe.html`: mostra `pad.id`, `mapping`, todos os eixos/botões brutos, repouso/extremos. Você roda com o(s) seu(s) volante(s) nos navegadores que usa.
- Saída: tabela real "modelo × navegador × índices/polaridade/rotação". Define as premissas de verdade (resolve os **[validar]**).

**Etapa 1 — Núcleo puro + testes**
- `curves.js`, `AxisChannel.js`, `deviceId.js`, `ProfileStore.js` (+ migração). Testes com valores simulados (centro deslocado, pedal invertido, eixo ruidoso, curvas, assimetria).

**Etapa 2 — `DeviceRegistry`**
- Classificação, chave estável, escolha do ativo, reconexão. Testes com `navigator` simulado (padrão de `GamepadInput.test.js`): conectar/desconectar/trocar de dispositivo, vários pads.

**Etapa 3 — Integração no `InputSystem` (sem tocar na física)**
- Fonte `'wheel'`; `value()`/`label()`; `Game.#stepPhysics` e `#handleGamepad` leem o `WheelInput`. Direção ainda passa pelo filtro atual. Xbox/teclado intactos (testes de regressão).

**Etapa 4 — Assistente de calibração + painel**
- `Calibration.js`, `WheelSettings.js`, medidores ao vivo, perfis por dispositivo, restaurar/exportar/importar. Verificação em jogo (capturas de tela, como seu fluxo habitual).

**Etapa 5 — Esterço direto na física (flag)**
- Em `PhysicsSystem.step`: `steerMode:'direct'`, constante de suavização mínima, `assist`, atenuação por velocidade configurável, rotação de jogo. Testes de física (`PhysicsSystem.test.js` + novos: sem salto, simetria, continuidade na velocidade). Playtest **normal e drift**, afinando ESC/TC.

**Etapa 6 — Botões, câmbio e freio de mão**
- Paddles, H-shifter (opcional), ré dedicada, freio de mão por botão; histerese de ré no automático. Freio de mão analógico atrás de flag.

**Etapa 7 — Afinação e acabamento**
- Interpolação do `steer` nos subpassos, perfis embutidos dos modelos **medidos**, guia de usuário, README, teste no app Android (se no escopo), medição de desempenho.

**Etapa 8 (futura, opcional) — Embreagem real e/ou FFB via WebHID**
- Só após validação das anteriores; ambos têm risco alto (física calibrada / protocolos proprietários).

---

### Anexo A — Mapa de referências

**Jogo antigo (`carGame/`)**
- `src/main.js`: config/estado `:985-1024`; normalização `:1041-1054`; sanitização `:1056-1082`; storage `:1103-1124`; `getConnectedGamepad` `:1200-1207`; debug `:1230-1269`; inferência `:1271-1324`; leitura por quadro `:1372-1441`; captura de eixo/botão `:1443-1503`; calibração `:1505-1615`; eventos `:1646-1660`; consumo `:1891-1910`; esterço `:2075-2088`.
- `index.html`: painel `:768-795`, debug `:823`.

**BR-Drift**
- `src/systems/InputSystem.js` (todo); `src/core/Game.js:261-269, 1417-1424, 1605-1675`; `src/systems/PhysicsSystem.js:31-229`; `src/vehicles/VehicleController.js:89-110`; `src/vehicles/Vehicle.js:653-657`; `src/core/Settings.js:56-59, 105-108`; `src/ui/Menu.js:45-68, 109-118`; `index.html:159-180`; `src/utils/Constants.js:2-16`; `test/GamepadInput.test.js`.
