# Ilha do Drift: desempenho antes e depois

Pacote anterior (sem o complexo) e pacote com ele, um logo depois do outro, na mesma máquina e janela: 1280×720, carro
parado, câmera de perseguição, trânsito desligado. O tempo é o do quadro inteiro, esperando a GPU terminar
(`readPixels`), mediana de 48 quadros; por isso o FPS aqui é menor que o do jogo em uso normal, e serve só para comparar.
A variação entre duas medições iguais é de ~1 ms (à noite, até 2 ms).

## Rodovia do Mar, de dia

| Ponto | antes | depois | chamadas | triângulos |
|---|---|---|---|---|
| km 0,4 (ida) | 17,9 ms (56) | 17,7 ms (56) | 243 → 250 | 996 mil → 1019 mil |
| km 1,2 (ida, chegando) | 17,6 ms (57) | 18,9 ms (53) | 242 → 290 | 980 mil → 1105 mil |
| km 1,7 (ida, no trevo) | 17,1 ms (58) | 18,6 ms (54) | 237 → 269 | 976 mil → 1133 mil |
| km 2,3 (volta, chegando) | 17,2 ms (58) | 18,2 ms (55) | 241 → 289 | 978 mil → 1104 mil |
| km 7,7 (ida, longe) | 18,0 ms (56) | 17,7 ms (56) | 259 → 259 | 1016 mil → 1016 mil |

## Rodovia do Mar, à noite

| Ponto | antes | depois | chamadas | triângulos |
|---|---|---|---|---|
| km 0,4 (ida) | 19,9 ms (50) | 19,5 ms (51) | 246 → 253 | 996 mil → 1019 mil |
| km 1,2 (ida, chegando) | 19,3 ms (52) | 20,5 ms (49) | 245 → 296 | 980 mil → 1106 mil |
| km 1,7 (ida, no trevo) | 21,2 ms (47) | 20,9 ms (48) | 240 → 274 | 976 mil → 1119 mil |
| km 2,3 (volta, chegando) | 20,1 ms (50) | 20,7 ms (48) | 244 → 295 | 978 mil → 1104 mil |
| km 7,7 (ida, longe) | 21,2 ms (47) | 19,8 ms (51) | 262 → 262 | 1016 mil → 1016 mil |

## Dentro do complexo (não existia antes)

| Ponto | dia | noite | chamadas (dia / noite) | triângulos (dia / noite) |
|---|---|---|---|---|
| pórtico, olhando para dentro | 22,0 ms (45) | 25,2 ms (40) | 375 / 403 | 1542 mil / 1568 mil |
| diante da oficina | 23,1 ms (43) | 24,1 ms (41) | 395 / 402 | 1404 mil / 1403 mil |
| pista, reta sul | 21,2 ms (47) | 23,8 ms (42) | 304 / 311 | 1376 mil / 1380 mil |
| pista, lado leste | 20,3 ms (49) | 22,2 ms (45) | 272 / 275 | 1238 mil / 1238 mil |
| estacionamento | 21,7 ms (46) | 22,9 ms (44) | 289 / 297 | 1218 mil / 1224 mil |

Para comparar: no mesmo teste, a largada em Salto de Pirapora leva 28,0 ms (36) de dia e 26,7 ms (37) à noite, com 665
chamadas e 3,0 milhões de triângulos. Do total de cada ponto, o carro do jogador sozinho responde por ~760 mil
triângulos.

## O que mantém o custo baixo

- O que é fixo é somado em uma malha por região; carros parados, pneus, assentos, árvores e público são instanciados.
- Público em três níveis de detalhe (~690, ~440 e ~90 triângulos por pessoa), animado no shader; no máximo 6 personagens
  com esqueleto, só na praça e por perto.
- Árvores a mais de 95 m da câmera usam uma versão simples (~118 triângulos em vez de ~240).
- Nenhuma luz a mais no cenário: a luz da noite é somada nos materiais. A única luz nova ilumina só o carro e os
  personagens, dentro do complexo.
- Mobiliário, telas e gradis somem além de ~690 m, e os detalhes finos, de 460 m; carros em exposição só abaixo de 110 m,
  fundidos em uma malha por material e sem sombra projetada.
- `frustumCulled = false` faz a malha ser desenhada também na passada de sombra (a câmera dela não vê nada): tirar isso do
  público e dos assentos economizou cerca de 150 mil triângulos por quadro na pista.

## Visual do chão, das árvores e das muretas (2026-12-24)

Tempo mediano por quadro em 1280×720, de dia, só com o cenário (mesmas câmeras, antes → depois):

| Ponto | ms | chamadas | triângulos |
|---|---|---|---|
| reta | 7,0 → 6,5 | 237 → 241 | 766 mil → 781 mil |
| asfalto de perto | 6,2 → 6,5 | 208 → 212 | 704 mil → 720 mil |
| pátio de 360° | 5,0 → 5,0 | 62 → 65 | 377 mil → 393 mil |
| gramado | 5,0 → 5,4 | 107 → 110 | 492 mil → 511 mil |
| mureta | 5,3 → 5,4 | 71 → 75 | 456 mil → 469 mil |
| vista aérea | 7,1 → 7,1 | 200 → 203 | 741 mil → 750 mil |
| via de serviço e morros | 4,1 → 4,7 | 58 → 63 | 344 mil → 361 mil |

- O desgaste sai de um ruído de 256² e um mapa do terreno de 384², comuns a todos os pisos, somados no shader.
- Os pisos são desenhados por último (`ORDER` em `DriftTrack.js`): a grama escondida sob a pista não é calculada. Só isso
  devolveu de 0,2 a 0,8 ms por quadro.
- Folhas usam recorte (`alphaTest`), sem transparência; as touceiras de grama são uma malha instanciada só em volta da câmera.
