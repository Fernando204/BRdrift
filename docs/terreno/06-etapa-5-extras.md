# Etapa 5 — Extras, postos, túneis, floresta e marcadores

Com `?terreno=1`, os 27 terrenos especiais de Salto (extras, postos e túneis) ficam cada um plano na cota da
entrada, e tudo o que estava em y = 0 (prédios, pátios, andares, carros expostos, mecânico, largadas, portais,
GPS) sobe para essa cota. Sem a flag, e nos outros mapas, nada muda: sem sítios, cota 0 nos extras, o mesmo número
de peças; Enseada do Sol carrega normalmente.

![Posto Bravus no platô](etapa5_posto.jpg)

## Como funciona

| Parte | Como ficou |
|---|---|
| Sítio (`TerrainField.addSite`) | Retângulo plano na cota do relevo no ponto da entrada (o meio-fio ou a calçada em frente). Dentro dele, `heightAt` devolve a cota e o gradiente é zero: pisos, rampas e andares de cada extra funcionam como no mapa plano, só que lá em cima. `rawHeightAt` é o relevo sem os sítios. |
| Malha do terreno | Cada triângulo que encosta num sítio é cortado pelas quatro bordas do retângulo; só a parte de fora fica, com as alturas do relevo. As calçadas e ruas em volta não mudam. |
| Piso e bordas | Piso de grama na cota do sítio, debaixo dos pisos dos extras. Bordas como as dos lotes: abaixo do chão de fora, embasamento na frente ou muro de arrimo; acima, um caso novo: muro de arrimo segurando a calçada, em degraus de 4 m que acompanham a rua. Degraus da frente acima de 0,3 m barram o carro (só se entra pela entrada). |
| Extras | Cada um descreve o terreno com `terrainSites()` e o grupo 3D sobe para a cota (`map.siteY`). |
| Alturas absolutas | Oficina (carro no elevador, câmera, luzes, mecânico), concessionária (carros expostos e vendedor), edifício-garagem (colisão por andar), restaurantes (piso, luzes do salão, clientes sentados), centros de carga (pátio, pilhas, ponte rolante), postos. |
| Corrida dentro do edifício-garagem | As alturas dos 5 percursos somam a cota do sítio (grid, portais e checkpoints por andar). |
| Túneis | O tubo é um sítio (sem terreno dentro). A boca fica na cota da estrada, com sapata de concreto até abaixo do terreno; as partes baixas do morro ficam sob o relevo em volta, as altas cobrem o tubo. |
| Floresta e cancelas | O paredão de mata começa 1,5 m abaixo do terreno em cada ponto do anel; as cancelas ficam na cota da rua. |
| Marcadores | Faixa do GPS com pontos a cada 4 m sobre o terreno; marcador do GPS e dos fretes no chão; faixa e portais das corridas de rua no terreno. |

![Túnel da Serra](etapa5_tunel.jpg)
![Frente do edifício-garagem: o muro segura a calçada em degraus](etapa5_edificio_garagem_frente.jpg)

## Cotas dos sítios

| Sítio | Cota (m) | Variação da calçada ao longo da frente |
|---|---|---|
| Edifício-garagem (frente de 109 m) | -14,0 | -4,4 a +3,8 m |
| Restaurante Cantina Nona | -8,7 | ±1,5 m |
| Postos (7) | -25,0 a +17,4 | até ±1,3 m |
| Garagens dos jogadores (3) | -28,2, -5,9 e -4,2 | até ±0,8 m |
| Centros de carga e descarga | 10,8 e 28,0 | até ±0,8 m |
| Boate, oficina, residência, concessionária | -37,8, 1,9, 22,3 e 3,2 | até ±0,4 m |
| Túneis da Serra e do Mar | 20,7 e 33,7 | (na estrada) |

## Números

- Dentro de cada sítio, o piso que o carro e o jogador pisam é a cota + o piso local do extra (3 a 12 cm), como no
  mapa plano.
- Corrida dentro do edifício-garagem: nos 5 percursos, o piso encontrado pela altura bate com a do percurso
  (até 7 cm, da suavização do traçado).
- Entrando de carro pela entrada: postos Bravus e Trevão, garagem 3 e centro de carga, sem degrau (piso 3 a 4 cm
  acima da cota, como a rua).
- Desenho: início 607 chamadas / 1,99 mi triângulos (etapa 4: 605 / 1,98 mi); ladeira e vale iguais.
- 36.680 muros de arrimo (+230 dos sítios). Os testes passam (290; 3 novos em `test/TerrainSites.test.js`: sítio
  no `TerrainField`, malha recortada sem nada dentro e com a área certa fora, bordas com muro em degraus).

![Edifício-garagem visto de trás](etapa5_edificio_garagem.jpg)
![Restaurante Cantina Nona no próprio terreno](etapa5_restaurante.jpg)

## Limitações e o que fica para a etapa 6

- Trânsito, rivais das corridas de rua, carreta e caminhão dos fretes ainda usam o filtro antigo de altura.
- Nos sítios largos em ladeira, a parte de baixo da frente fica acima da calçada (embasamento); a parte de cima,
  abaixo (muro segurando a calçada). Só a entrada fica no nível.
- No túnel aparece uma faixa clara onde o morro encosta no terreno, à esquerda da estrada.
- A montagem dos lotes levou de 2,2 a 2,8 s nesta sessão, com o painel do navegador escondido; na etapa 4 medi
  1,6 s. Fica para a etapa 7 medir com o jogo visível.
