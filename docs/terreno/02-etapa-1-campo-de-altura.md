# Relevo de Salto de Pirapora — etapa 1: campo de altura

O jogo agora carrega o relevo real de Salto de Pirapora, mas **só com `?terreno=1` na URL** e ainda **sem nenhum efeito visual ou de física**: o mapa fica igual. Quem vai usar o campo de altura são as próximas etapas (malha e ruas na 2, física na 3).

## O que entrou

| Arquivo | Mudança |
|---|---|
| `src/environment/maps/terrain/TerrainField.js` (novo) | Campo de altura: `heightAt`, `gradientAt`, `normalAt`, `slopeAt`, `fineWeight`, `checkLots` e `lotHeight`; carregamento (`load`, `fromPacked`, `inflate`); `terrainRequested()` (a flag); `TerrainField.FLAT` (objeto nulo, terreno plano) |
| `src/core/AssetManager.js` | `loadArrayBuffer(url)`: binário cru, com cache, e cópia embutida em `file://` |
| `src/environment/maps/maps.config.js` | `terrain: { meta, heights, verticalScale: 1 }` **só** em `salto` |
| `src/environment/maps/CityMap.js` | Com `terrain` na configuração e a flag, carrega o relevo antes de montar o mapa; `map.terrain` sempre existe (`FLAT` sem relevo); os arquivos entram em `assetUrls` (liberados ao trocar de mapa); `buildTimes.terreno` |
| `src/environment/maps/TrackMap.js`, `HighwayMap.js` | `terrain = TerrainField.FLAT`: todo mapa responde às mesmas consultas |
| `tools/gerar_terreno.py` | A assinatura dos lotes virou `mapa.soma_lotes` = Σ v · (i mod 97 + 1), que o JavaScript recalcula igual; o heightmap saiu idêntico byte a byte |
| `test/Terrain.test.js` (novo) | 9 testes (abaixo) |

## Como o campo responde

- **Altura.** Cada célula da grade de 4 m é dividida em dois triângulos pela diagonal (i, j)–(i+1, j+1). A malha do terreno (etapa 2) tem de usar a **mesma diagonal**, para a física consultar exatamente o que aparece na tela.
- **Grade grossa.** Fora de ±3300 m vale a grade de 32 m. Na faixa de 32 m junto da borda da fina, as duas se misturam linearmente (`fineWeight`). Sem isso havia um degrau de até 1,7 m na emenda, que agora é contínua. A malha da etapa 2 deve fazer a mesma mistura.
- **Gradiente** (para a gravidade e a pose dos carros). É a média bilinear dos gradientes dos vértices: suave entre os triângulos. Comparado com a diferença finita em 8 m, o erro tem mediana de 0,0001 e p95 de 0,011. O erro máximo, 0,15, aparece nos degraus entre platôs de lotes.
- **Lotes.** `checkLots(D.lotes)` confere a quantidade e a soma de conferência. Só então `lotHeight(k)` devolve a cota do platô; senão devolve NaN e o jogo avisa no console que o mapa foi gerado de novo sem o relevo.
- **Custo.** ~37 ns por `heightAt` e ~52 ns por `gradientAt` (1 milhão de chamadas no Node). Memória: 5,6 MB (`Uint16Array` das duas grades).

## Validação

- `npm test`: 271 testes passam (262 de antes + 9 novos).
  - Objeto nulo.
  - Flag.
  - Decodificação: o Calçadão em 0,000 e os 17 pontos a ≤ 5,5 cm do gerador.
  - Continuidade: degrau < 1 mm nas bordas das células, na diagonal e na emenda fina/grossa.
  - Vértices iguais às amostras.
  - Gradiente e normal.
  - Escala vertical.
  - Lotes: o ida e volta codificar e decodificar dá a mesma grade, e um lote mexido é recusado.
  - Só Salto com `terrain`.
- **No jogo, servidor local com `npm run build` e modo offline:**
  - Com `?debug&terreno=1`, em Salto: o relevo carrega em 59 ms, os lotes conferem e as alturas batem com o gerador. Calçadão 0,00; topo oeste +63,44; vale do Rio Pirapora −30,72; saída norte −52,09; cava −85,71. A imagem é a mesma de antes.
  - Ao ir para a Enseada do Sol, os dois arquivos saem do cache. Ao voltar, carregam de novo.
  - Com `?debug` (sem a flag): nenhum arquivo de relevo é baixado, e Salto, Enseada do Sol e Circuito continuam planos.
  - Modo `file://`: as cópias embutidas (`*.terrain.bin.js`, `*.terrain.json.js`) têm os mesmos bytes dos originais.
  - Console: só o 404 de `/api/me`, porque estava sem o servidor.

## Para a etapa 2

- A malha do terreno usa a grade fina com a diagonal (i, j)–(i+1, j+1) e mistura com a grossa na faixa de 32 m da borda.
- `CityMap.#ground` passa a somar `terrain.heightAt(x, z)`. Ruas, calçadas e pinturas recebem a mesma base.
