# Auditoria técnica (2026-12-27)

Mesmo jogo, mesmo visual e mesma física; correções e otimizações internas. Medido no Ryzen 5 5600GT (vídeo integrado), 1280×720, sem limite de quadros, `?bench=`.

## Bugs corrigidos

| Onde | O que acontecia |
|---|---|
| `AudioSystem.init` | Da 2ª partida em diante o áudio continuava suspenso até dar a partida no motor (ou pausar e continuar). |
| `RaceSystem.#join` | Ao largar uma corrida antes do 1º checkpoint e entrar em outra, o 1º portal não aparecia. |
| `Game.#bindInput` | Com a Central de Fretes aberta, o Esc pausava o jogo em vez de fechar o painel, e as outras teclas agiam no carro. |
| `HUD.setDestination` | Refazia o DOM a cada quadro com o GPS ligado: o `innerHTML` lido volta com outras aspas e nunca era igual. |
| `Refueling`, `FishShop` | Boné, viseira, bico da bomba, avental e touca não eram liberados quando o NPC sumia. |
| `RemotePlayers.updateLabels` | Nome do jogador online na altura fixa de 2 m: ficava enterrado no relevo e nos andares do estacionamento. |
| `ClubManager`, `ResidenceManager`, `GarageManager` | Usavam o `compileAsync` do Three.js, que nunca termina se um material é descartado no meio; agora usam `Renderer.compile()`. |
| `RaceSystem.#scoreboard` | A resposta do servidor podia chegar depois da troca de mapa e escrever num prédio já liberado. |
| `TrafficSystem.setMap` | As ruas da cidade anterior ficavam na memória em mapas sem trânsito. |

## Otimizações

- `Gauges`: a face dos mostradores (arcos, traços, números) é desenhada uma vez numa tela à parte; por quadro, só ponteiros e textos.
- `TerrainMesh.update`: sem listas nem funções novas por região a cada quadro; a visibilidade só é escrita quando a malha muda.
- `CityMap.hooks`: listas prontas de quem responde a cada gancho (`surface`, `collide`, `update`...). Um extra novo entra em `features` **antes** delas, no construtor.
- `RestaurantDistrict.surface`: o alcance de cada terreno é calculado uma vez.
- `SkidMarks`: só desenha as marcas que existem (antes, sempre 10 mil triângulos por passada).
- `GpsRoute`: parado, com o mesmo destino, não recalcula a rota.
- `CharacterAnimator`: a lista de animações é montada uma vez.
- Código morto removido: importações, variáveis e 17 funções/exportações sem uso.

## Medições

Três rodadas alternadas (o computador variou entre elas; compare dentro do par):

| Salto | FPS original → novo | CPU do mundo (ms) |
|---|---|---|
| 1 | 92,6 → 101,0 | 1,58 → 1,14 |
| 2 | 73,9 → 98,1 | 1,88 → 1,10 |
| 3 | 63,1 → 69,1 | 2,11 → 1,30 |

Alocação em Salto: 352 → 304 KB por quadro. Triângulos no circuito: 158.470 → 138.470. Geometrias retidas após 12 idas e voltas ao posto: +70 → +21 (e +1 nas 6 últimas).

## O que ainda pesa

`updateMatrixWorld` e `projectObject` do Three.js (percorrer a cena) e a primeira entrada na oficina (~9 s de tela escura, compilando shaders). São mudanças de arquitetura, fora desta auditoria.
