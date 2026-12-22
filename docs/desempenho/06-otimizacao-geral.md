# Otimização geral: antes e depois

"Antes" é o commit `daff9b6`; "depois" é a versão com as mudanças descritas aqui. Mesma máquina (AMD Radeon integrada,
Chrome, ANGLE/Direct3D 11), qualidade média, uma versão por vez, carro parado, sem limite de quadros
(`--disable-frame-rate-limit`). Duas medições iguais variam uns 5 %. Resoluções, sombras, texturas e modelos são os mesmos.

## FPS (câmera de perseguição, Chevette)

| Ponto | 1280×720, dia | 1280×720, noite | 1920×1080, dia |
|---|---|---|---|
| Salto: largada | 65 → 123 | 56 → 113 | 54 → 113 |
| Salto: bairro | 57 → 122 | 59 → 110 | 52 → 108 |
| Enseada do Sol: largada | 87 → 169 | 74 → 163 | |
| Rodovia: km 5 | 96 → 264 | 99 → 354 | 94 → 232 |
| Rodovia: posto Maré Alta | 69 → 120 | | |
| Ilha do Drift: pista | 114 → 204 | 110 → 232 | |
| Circuito: largada | 149 → 418 | | |

Outros casos em Salto, na largada, 1280×720: Golf GTI 69 → 110; Gol G5 76 → 130; câmera de dentro 58 → 128; mais 7 carros
de outros jogadores por perto, à noite, 31 → 86; dentro de uma garagem com 2 carros, 100 → 251; boate, 142 → 151.

## Trabalho por quadro (dia, 1280×720)

| Ponto | chamadas de desenho | triângulos |
|---|---|---|
| Salto: largada | 766 → 379 | 3,85 → 1,21 milhões |
| Salto: bairro | 876 → 433 | 4,34 → 1,29 milhões |
| Enseada do Sol: largada | 594 → 225 | 2,64 → 0,73 milhões |
| Rodovia: km 5 | 495 → 80 | 2,96 → 0,37 milhões |
| Ilha do Drift: pista | 359 → 125 | 1,48 → 0,66 milhões |
| 7 carros de outros jogadores | 2086 → 554 | 6,70 → 1,44 milhões |

Materiais reavaliados pelo Three.js por quadro: 148 a 314 → 2 a 8 (18 a 49 nos interiores, que já eram leves).

## Travadas, carregamento e memória

| | antes | depois |
|---|---|---|
| pior quadro dirigindo por Salto (1.100 quadros) | 1.199 ms | 10 a 17 ms |
| pior quadro dirigindo pela Enseada do Sol | 12 ms | 6,5 ms |
| tela presa ao abrir Salto sem shaders em cache | 13,5 s | 1,8 s |
| maior tarefa ao montar Salto | 2.953 ms | 427 ms |
| texturas que sobram por volta entre mapas | +11 a +24 | 0 |
| memória JavaScript em Salto (após coleta) | 370 MB | 396 MB |

## O que mudou

1. **Número de luzes constante nas três passadas.** Mudava duas vezes por quadro, e isso fazia o Three.js reavaliar todos os
   materiais. Era o maior custo de CPU.
2. **Lentes sem *transmission*** (`vehicles/Lens.js`): ela redesenhava a cena inteira.
3. **Níveis de detalhe dos carros** pelo erro na tela, com o carro em poucas malhas (`vehicles/CarLod.js`, `CarBake.js`).
4. **Transparentes de dois lados** com `forceSinglePass`: eram desenhados duas vezes.
5. **Shaders** compilados em paralelo no carregamento; a partida só começa com eles prontos.
6. **Montagem da cidade** em blocos curtos.
7. **Vazamentos** de texturas e geometrias na troca de mapa (materiais dos prédios e da cidade, garagens).
8. **Pausa e mapa em tela cheia** a 30 quadros por segundo.

## Aparência

Comparação lado a lado, na mesma pose, das duas versões: 10 cenas (dia e noite), 8 carros de fora com pintura por peça, kits,
rodas trocadas, neon, rebaixamento, porta aberta e faróis, a câmera de dentro, a oficina, a garagem, a boate, o prédio, o
apartamento, o estacionamento e um restaurante. As diferenças foram o mar, as nuvens, as pessoas e as árvores sorteadas, e
pixels soltos nos contornos dos carros (menos de 1 %).

Uma diferença visível, a favor: na versão antiga, com a janela em 960×540 e o carro na Ilha do Drift, a ponta da lanterna do
Chevette saía preta (provavelmente efeito da *transmission* em baixa resolução); agora a lanterna sai inteira, como nas outras resoluções.
Em troca, o vermelho e o âmbar das lentes ficaram levemente mais claros de dia.
