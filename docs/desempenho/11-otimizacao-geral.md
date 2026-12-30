# Otimização geral (2026-12-30)

"Antes" é o jogo com as academias prontas e sem esta otimização; "depois" é o build final. Mesmo PC, mesmo roteiro, 1280×720, Chrome sem limite de quadros, versões alternadas. O PC tem vídeo integrado (Ryzen 5 5600GT, Radeon Graphics). De uma rodada para outra o resultado varia cerca de 10%.

**Resumo:** de 6% a 14% mais quadros em 7 das 8 cidades (Maracá empatou), 15% mais numa sala com 15 jogadores, primeira visita de 22 para 16 s e metade das travadas na largada. Nenhuma textura, malha, sombra ou efeito foi reduzido.

## 1. Gargalos encontrados, por impacto

| Causa | Efeito |
|---|---|
| O menu compilava os shaders do carro um por um, com a página parada | 2,2 + 6,3 + 2 s de tela congelada na primeira visita |
| O preparo de shaders desenhava uma cidade que tinha entrado na cena durante a espera | até 8 s parado para quem clicava em Jogar logo |
| Cinco voltas completas pela cena por quadro (matrizes, luzes, sombra, cidade, carros) | 1 a 5 ms por quadro, pior com muitos jogadores |
| Matrizes das ~350 peças de cada carro calculadas duas vezes por quadro | cresce com o número de carros |
| Peças de carro já substituídas pela versão fundida ainda eram percorridas e contadas | objetos e triângulos à toa |
| O material de sombra era reavaliado até 19 vezes por quadro | processador |
| Placas e letreiros desenhados em canvas acelerado | o Chrome parava o processo de vídeo por até 170 ms ao preparar uma cidade |
| Carros dos adversários criados e fundidos no primeiro segundo da contagem | 15 a 18 travadas na largada |
| Montagem do chão com relevo em fatias iguais, mesmo com o quadro já apertado | quadros longos logo depois de chegar |

A física (cerca de 0,2 ms por quadro) e a rede não eram gargalo. O cliente já só envia o que muda e o servidor já só repassa a quem está no mesmo mapa, então **o backend não foi alterado por desempenho**.

## 2. O que foi feito

- **Uma volta pela cena por quadro** (`src/core/SceneWalk.js`, `Renderer.js`, `World.js`): calcula as matrizes e separa luzes, carros e projetores de sombra de uma vez.
- **Sombras** (`src/core/ShadowKinds.js`): um material por tipo de malha; de 19 reavaliações para 2.
- **Carros** (`CarLod.js`, `CarBake.js`, `Vehicle.js`, `DisplayCars.js`, `GarageManager.js`): a fusão da lataria roda em fatias de 4 ms e o carro só entra em cena pronto. Um teste compara a fusão em fatias com a feita de uma vez: vértices, cores e índices idênticos.
- **Largada** (`RaceRivals.js`): adversários preparados em segundo plano; os cinco estão na pista 2,8 s depois do início, com 5 s de contagem.
- **Abertura** (`Showroom.js`, `Game.js`): os shaders do menu são pedidos todos em paralelo, e o preparo recomeça se a cidade mudar no meio.
- **Chão com relevo** (`MeshBuckets.js`, `TerrainMesh.js`, `CityMap.js`): contas reaproveitadas (malha idêntica) e ritmo menor quando o quadro está apertado.
- **Preparo das cidades** (`textures.js`, `ParkingStructure.js`, `RestaurantDistrict.js`, `DriftStands.js` e outros): texturas desenhadas uma vez passam pela CPU, uma por etapa.

Todos em `src/`. Nenhum sistema foi reescrito e nenhuma dependência foi adicionada.

## 3. Quadros por segundo

Rodadas entre parênteses. Tempos em ms por quadro; "lento" é o tempo do 1% de quadros mais lentos.

| Lugar | Quadros/s | Ganho | Processador | Vídeo | Lento | Objetos desenhados |
|---|---|---|---|---|---|---|
| Salto (4) | 121 → 138 | +14% | 7,7 → 6,7 | 5,8 → 5,5 | 13 → 10 | 351 → 320 |
| Salto, noite (1) | 119 → 128 | +8% | 7,8 → 7,1 | 6,7 → 6,4 | 11 → 11 | 363 → 335 |
| Enseada do Sol (2) | 124 → 131 | +6% | 7,3 → 7,0 | 5,9 → 5,8 | 13 → 13 | 360 → 328 |
| Jua (2) | 104 → 110 | +6% | 8,0 → 7,5 | 6,6 → 6,6 | 34 → 32 | 410 → 380 |
| Jua, noite (1) | 104 → 111 | +7% | 8,0 → 7,3 | 7,3 → 6,9 | 33 → 32 | 421 → 396 |
| Tupi (2) | 140 → 154 | +9% | 6,6 → 6,0 | 5,3 → 5,1 | 10 → 10 | 326 → 290 |
| Maracá (2) | 150 → 149 | empate | 6,2 → 6,2 | 4,4 → 4,8 | 12 → 11 | 221 → 188 |
| Pitanga (2) | 138 → 148 | +7% | 6,8 → 6,3 | 5,6 → 4,9 | 11 → 11 | 238 → 208 |
| Monte Aurora (2) | 125 → 138 | +10% | 7,3 → 6,6 | 6,2 → 5,9 | 11 → 10 | 407 → 382 |
| Itaverá (2) | 124 → 140 | +13% | 7,5 → 6,6 | 5,7 → 5,5 | 12 → 10 | 391 → 362 |
| Rodovia do Mar (1) | 226 → 297 | +31% | 3,7 → 2,7 | 2,7 → 2,8 | 8 → 15 | 94 → 87 |
| Ilha do Drift (1) | 125 → 142 | +14% | 6,5 → 5,7 | 4,8 → 4,5 | 33 → 24 | 168 → 161 |
| Circuito (1) | 368 → 367 | empate | 2,4 → 2,4 | 2,5 → 2,5 | 19 → 19 | 72 → 65 |
| 5 arenas (1 cada) | 255–385 → 309–399 | +1% a +32% | 2,3–3,3 → 2,2–2,8 | igual | ver abaixo | 70–109 → 68–107 |

Os triângulos caem cerca de 8% nas cidades porque as peças duplicadas dos carros deixaram de ser contadas; a imagem é a mesma (item 7). Nas arenas, com só uma rodada e poucos segundos, o quadro lento oscilou sem padrão (Sakura 6 → 37 numa rodada e 6 → 10 em outra; Neon 36 → 20): **não dá para afirmar melhora nem piora nesse número**. O mesmo vale para a Rodovia do Mar.

### Cenas pesadas e interiores

| Cena | Antes | Depois |
|---|---|---|
| Rua com 7 jogadores | 72 quadros/s | 80 |
| Rua com 15 jogadores | 52 | 60 |
| Corrida com 5 adversários | 80 | 86 |
| Saindo da garagem | 94 | 148 |
| Loja de carros aberta | 75 | 94 a 101 |
| Oficina | 98 | 102 |
| Boate cheia | 140 | 147 a 152 |
| Academia | 217 | 215 |
| Garagem, por dentro | 569 | 512 a 522 |
| Prédio, por dentro | cerca de 550 | 550 a 687 |

Os 7 e 15 jogadores são simulados num só cliente. A garagem ficou uns 9% abaixo, a mais de 500 quadros/s (0,2 ms por quadro).

## 4. Travadas

| Situação | Antes | Depois |
|---|---|---|
| Largada: quadros acima de 33 ms | 15 a 18 | 8 a 9 |
| Preparo de Salto dirigindo em Jua: pior quadro / acima de 33 ms | 170 ms / 9 | 40 ms / 2 |
| Preparo de Itaverá: pior quadro / acima de 33 ms | 70 ms / 5 | 40 ms / 2 |
| Preparo de Monte Aurora | 80 ms / 5 | 50 ms / 5 |
| Preparo da Rodovia, Enseada e Tupi | 40 a 70 ms / 1 a 5 | 50 a 60 ms / 2 a 5 (igual) |

No teste que abre a página direto na corrida, o pior quadro isolado subiu (82 a 99 → 125 a 148 ms): as paradas da abertura vieram juntas em vez de espalhadas (somadas, 583 → 403 ms). Largando com o jogo já aberto isso não aparece.

## 5. Carregamento

| Situação | Antes | Depois |
|---|---|---|
| Primeira visita, clicando em Jogar na hora | 22,3 s (parada de 6,3 s) | 15,8 s (maior parada 0,4 a 1,3 s) |
| Primeira visita, esperando o carro do menu | 22 s | 16 s |
| Carro aparece no menu na primeira visita | 3,7 s, e a tela congelava em seguida | 2,6 s |
| Com cache: menu / clicar e jogar | 1,0 s / 5,0 s | 0,9 s / 4,5 a 4,9 s |
| Túnel com a cidade preparada | não medido nesta rodada | 147 a 191 ms, pior quadro 20 ms |

"Primeira visita" é com o cache de shaders vazio; os arquivos vêm do próprio PC, então o tempo de download não está incluído.

## 6. Memória e permanência

- Seis voltas por Jua, Monte Aurora, Neon, Rodovia e Salto (30 trocas): 252 → 256 MB; texturas (111), programas (504) e elementos da página (1879) constantes. A versão anterior se comporta igual: não havia vazamento a corrigir.
- 30 trocas alternando Salto e Rodovia: nenhuma queda. A queda do Chrome anotada em trabalho anterior não se repetiu em nenhuma das versões, **mas a causa dela continua desconhecida**.
- 42 s dirigindo em Salto: memória estável, sem crescimento.

## 7. A imagem é a mesma

- Comparação ponto a ponto da nova volta pela cena com a antiga: **0 pixels diferentes** em Salto e Jua (dia e noite), Enseada, Tupi e Itaverá.
- Lado a lado, sem diferença visível: carro, portas abertas, câmera interna, caminhão, capô, moto, letreiros de restaurante e edifício-garagem.

## 8. Regressão

`npm test`: 654 de 654. Servidor: 197 de 197. No jogo, com contas de teste: login pela tela, compra de garagem, pintura, rodas, suspensão, neon, oficina, loja de carros, corrida, drift (pontuou igual: 1.019 e 1.037), amizade dos dois lados, dois jogadores se vendo (9 cm de erro parado), disputa de barra (6 × 4 nos dois clientes), prédio, boate, túnel e tudo gravado depois de recarregar.

## 9. Não testado e pendências

- Celular Android, PC fraco de verdade, volante e controle físicos.
- Muitos jogadores **reais** ao mesmo tempo (só dois clientes reais; 7 e 15 foram simulados).
- Memória da placa de vídeo: o navegador não informa. Usei número de texturas e geometrias.
- Sessão de horas seguidas; o mais longo foram alguns minutos.
- Convite de sessão entre amigos, lojas de motos e aviões, pesca, frete e entregas: cobertos só pelos testes automáticos.
- Preparo de cidade ainda tem de 2 a 5 quadros de 40 a 60 ms (aeroporto e complexo da Ilha).
- **Defeito anterior a este trabalho:** a pé na garagem do prédio em Salto, a câmera fica debaixo do chão. `ResidenceExterior.constrainCamera` usa altura fixa de 2,5 m sem somar a do terreno (cerca de 22 m).
