# Amizades, convites e competições entre amigos: plano técnico

## O que já existia e será reaproveitado

| Área | Hoje | Uso aqui |
|---|---|---|
| Autenticação | cookie `CG_SESSION`, `@CurrentUser` nas rotas `/api/**`, o mesmo cookie no WebSocket | igual, sem nada novo |
| Banco | MongoDB, `users` com `@Version` e `Retry.onConflict`; conversão de contas antigas em `ProfileService.migrate` | o ID do jogador entra pela mesma conversão; coleções novas `friendships` e `competitions` |
| Tempo real | um WebSocket `/ws` (JSON, campo `t`), com ping do cliente a cada 5 s | mesma conexão, agora aberta logo depois do login |
| Salas | `RoomService`/`Room` (global e com senha) | terceira forma: sala **só por convite** (fora da lista pública) |
| Corridas | `RoomRace` mede checkpoints pelos estados do carro, com volta depois de queda; `RaceSystem` faz grid, semáforo, portais, HUD | o mesmo motor corre a prova dos amigos, sem NPCs e sem prêmio |
| Drift | `DriftScoring` (cliente) | as mesmas regras, recalculadas no servidor (`DriftJudge`) a partir dos estados recebidos |
| Colisão com muros | `DriftCollision` (grade espacial) | barreiras das corridas |
| Interface | placa amarela, faixa, zebra (`main.css`) | as mesmas classes e variáveis |

## Conflitos identificados

1. **O WebSocket só abria ao entrar numa sala e uma conexão nova derrubava a anterior.** Com a conexão aberta já no menu, abrir o jogo em outra aba tiraria o jogador da partida. A conexão nova passa a ficar *em espera* enquanto a antiga estiver numa sala ou competição e só assume quando pede para entrar numa sala.
2. **O servidor não percebia conexões mortas.** Presença exige isso: o servidor manda ping do próprio protocolo (o navegador responde mesmo com a aba em segundo plano) e fecha quem não dá sinal.
3. **`RoomRace` paga moedas e grava recordes.** Provas entre amigos teriam voltas e adversários combinados: ficam fora de prêmios e recordes.
4. **Reescrita de contas em andamento em outra cópia do projeto** (auth, `GameSocketHandler`, `Interface.js`, `index.html`). O código novo fica em arquivos próprios, com ganchos pequenos nos compartilhados.
5. **Trânsito das cidades**: já é retirado durante as corridas (`traffic.setRaceActive`), então os fechamentos de rua não atrapalham ninguém.

## Servidor

- `social/`: `Friendship` (um documento por par de jogadores: situação, bloqueios e histórico), `FriendService` (regras e limites), `PlayerDirectory` (busca e dados públicos), `SocialController` (REST), `Competition` (resultado gravado).
- `mp/OnlinePlayers`: quem está conectado. `mp/SocialHub`: presença e convites. `mp/PartyHub` + `mp/Party`: sala de preparação, corrida e drift. `mp/DriftJudge`: pontuação.
- `race/CircuitCatalog`: `circuits.json`, gerado.

Presença: só muda quando algo muda (entrou, saiu, mapa, carro, atividade); as mudanças são agrupadas em 1 s e enviadas apenas aos amigos conectados. Queda de conexão tem 8 s de tolerância. A lista de amigos é lida do banco uma vez por conexão.

Convites: em memória, 60 s de validade, só entre amigos, um por vez para cada pessoa e com limite de frequência.

## Traçados

`tools/gerar_circuitos.mjs` monta, para cada pista, linha, sentido, largada, checkpoints, tempos de referência e barreiras a partir da geometria do próprio mapa, e grava `src/social/circuits.data.js` e `server/src/main/resources/circuits.json`. As barreiras só viram objetos 3D (e colisão) quando a corrida começa e são descartadas no fim. Competições de drift nunca as carregam.
