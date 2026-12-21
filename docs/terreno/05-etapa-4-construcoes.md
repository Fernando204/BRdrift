# Etapa 4 — Construções sobre o relevo

Os 14.750 lotes de Salto agora ficam cada um no seu platô, com piso próprio, muros de arrimo entre lotes em cotas
diferentes e embasamento de concreto na frente. Tudo continua atrás de `?terreno=1`. Sem a flag (e nos outros mapas),
as construções são as mesmas de antes: comparei a saída do `BuildingKit` com a do último commit em todos os lotes de
Salto, 4.333.361 números, nenhuma diferença.

![Lotes em platôs numa encosta](etapa4_platos_aereo.jpg)

## O problema que apareceu

Na grade de 4 m do relevo, o platô de um lote não fica plano: a grade não consegue fazer o degrau entre dois vizinhos
em cotas diferentes. Medido nos dados da etapa 3, em mais da metade dos lotes o chão passava 0,6 m acima ou abaixo da
cota do lote. Então o piso de cada lote passou a ser desenhado pelo jogo, numa cota única, e o gerador garante que o
terreno fique por baixo dele.

## O que mudou

### Gerador (`tools/gerar_terreno.py`, passo novo `platos_exatos`)

- Todo ponto da grade a até 5,66 m de um lote (que não seja rua nem praça) desce para 5 cm abaixo do platô.
- A cota final do lote é o maior valor entre a calçada em frente e o terreno lido como o jogo lê, na faixa de 4 m da
  frente e no miolo do lote (sem 1,5 m das laterais e do fundo). A subida tem teto de 1,2 m.
- Resultado: 185.583 pontos rebaixados (até 11,5 m, nos cortes junto a morros). A cota dos lotes subiu 0,07 / 0,28 /
  0,62 / 1,22 m (percentis 10 / 50 / 90 / 99), porque a calçada da própria rua sobe ao longo da frente; 345 lotes
  bateram no teto. As 6 verificações do gerador continuam OK. O arquivo segue com 1,81 MB.

### Jogo

| Peça | Como ficou |
|---|---|
| Prédios, casas, muros, portões, arbustos | Na cota do platô do lote (`Lot.base`). As janelas não mudaram: o shader já usa a altura local de cada peça. |
| Piso do lote | Retângulo de grama na cota do platô + calçada (como o miolo das quadras no mapa plano), em altura absoluta (sem drapear). Também vale para o carro e o jogador (`Plates` com altura absoluta). |
| Terrenos vazios e estacionamentos | Por cima do piso, na mesma cota. |
| Borda com degrau até 0,6 m | Saia de grama nas laterais e no fundo; embasamento de concreto na frente, junto à calçada. |
| Borda com degrau acima de 0,6 m | Muro de arrimo de concreto com capa, por dentro do lote, do terreno até 12 cm acima do piso, com obstáculo para o carro. Os trechos seguidos de uma borda viram uma peça só. |
| Árvores rurais e dos extras | Tronco no terreno; em encosta acima de 25%, 0,3 m enterrado. |
| Árvores de calçada, postes, placas | Já estavam no chão desde a etapa 2. |

O degrau de uma borda é medido até o chão visível do lado de fora: o piso do lote vizinho (encostado ou a até 1 m),
a calçada, a rua, a praça ou o terreno.

![Rua de 13% ao nível da calçada](etapa4_rua_13pct.jpg)
![Muros de arrimo entre lotes em terraços](etapa4_muros_de_arrimo.jpg)

## Números

| Medida | Plano | Relevo |
|---|---|---|
| Peças do kit de construções | 193.139 | 243.803 (+36.450 muros de arrimo, +~14.000 embasamentos) |
| Montagem dos lotes | 0,47 s | 1,6 s |
| Início (chamadas / triângulos) | 596 / 1,72 mi | 605 / 1,98 mi |
| Ladeira (-562, 620) | 474 / 1,48 mi | 481 / 1,70 mi |
| Vale (-662, -348) | 478 / 1,38 mi | 484 / 1,59 mi |

Câmera 3,5 m acima do chão, a 28 m do ponto, trânsito parado; mesmas posições nos dois casos.

- O terreno fura o piso em 0,28% dos pontos medidos, em 505 lotes (3,4%): esquinas com rua transversal íngreme, onde
  a subida bateu no teto. Lá aparece um barranco de grama junto à borda.
- 57 estacionamentos com piso absoluto: em 56 o carro fica na altura do piso; no outro, o centro cai sobre a rua e o
  asfalto tem prioridade, como deve.
- Dirigindo pela Rua Benedita de Barros Leite Santos (13%): de 29 a 65 km/h em 6 s, sem sair da faixa nem bater;
  descolamento máximo do piso 2,2 cm.
- Testes: 287 passam; 3 novos em `test/TerrainLots.test.js` (peças iguais às do plano mais a cota; muro de arrimo
  entre vizinhos com 2 m de desnível; terreno abaixo dos pisos nos dados reais).

## Limitações e o que fica para as próximas etapas

- Postos de combustível (7) e extras (garagens dos jogadores, oficina, boate, residência, concessionária, edifício
  garagem, restaurantes) continuam em y = 0. Entram na etapa 5, com a cota de sítio.
- Muros acima de 4 m não viram terraços (o plano previa): 5.828 bordas passam de 3 m, nos fundos de quarteirões entre
  ruas paralelas em cotas diferentes.
- Nos vãos entre lotes, o terreno rebaixado aparece como um barranco estreito junto aos muros.
- Lotes na parte de baixo de uma rua íngreme ficam acima da calçada; o portão da garagem não tem rampa.
