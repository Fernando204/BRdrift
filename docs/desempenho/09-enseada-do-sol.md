# Enseada do Sol reconstruída (2026-12-28)

A cidade passou para o mesmo sistema das outras (mapa versão 2). O formato antigo de construções saiu do `CityMap.js`: nenhum mapa o usa mais.

## O que mudou

- **Ruas:** os eixos e nomes originais continuam. Foram acrescentadas travessas no miolo das quadras de 115 m.
- **Construções:** cerca de 4.400 lotes (casas, sobrados, comércio, uso misto, prédios, torres na orla, galpões).
- **Orla:** calçadão de pedra portuguesa na altura da calçada, guia de concreto até a areia, quiosques novos, pérgolas, coqueiros.
- **Praças:** 11, mais a do pier e a feira.
- **Serviços:** garagens, posto, centrais de frete, restaurantes e peixaria nas mesmas ruas. O gerador grava os terrenos em `src/environment/maps/praia.sites.json` e para com erro se uma praça cair num deles.

## Medições (1920x1080, sem trânsito, qualidade alta)

GPU mínima por quadro, em ms. "Antes" e "depois" usam as mesmas câmeras.

| Vista | Antes | Depois | Triângulos antes | depois |
|---|---|---|---|---|
| Aérea | 6,5 | 10,4 | 393 mil | 1,00 mi |
| Orla | 6,4 | 8,6 | 567 mil | 1,03 mi |
| Orla do alto | 7,1 | 10,9 | 573 mil | 1,29 mi |
| Avenida Central | 5,7 | 9,2 | 574 mil | 1,33 mi |
| Bairro | 6,2 | 8,2 | 466 mil | 1,20 mi |
| Quadra do alto | 7,3 | 12,3 | 385 mil | 1,15 mi |
| Av. das Palmeiras | 5,3 | 8,6 | 551 mil | 1,29 mi |
| Norte | 6,0 | 8,9 | 355 mil | 0,80 mi |

Contra a Monte Aurora, com o carro parado em seis ruas de cada cidade:

| | Monte Aurora | Enseada |
|---|---|---|
| GPU mínima | 8,0 a 9,4 ms | 7,9 a 10,7 ms |
| Chamadas de desenho | 278 a 508 | 280 a 524 |
| Triângulos | 0,91 a 1,05 mi | 0,95 a 1,31 mi |

O FPS dessas medições variou com a carga da máquina (39 a 97 numa rodada, 88 a 100 em outra); a GPU mínima é o número comparável. A montagem do mapa subiu de cerca de 0,6 s para 1,2 a 1,9 s. O carregamento inteiro ficou em 14 a 21 s (antes 16,5 a 17,7 s), com uma primeira carga de 32 s.

## Verificado no jogo

Ruas sem obstáculo no asfalto (141 mil pontos), rede toda ligada, túnel ida e volta, as três corridas (largada e NPCs), entrega completa, frete carregado e descarregado, venda de peixe e abastecimento num servidor de teste, orla ao entardecer e à noite.

## Limites conhecidos

- 32 pares de construções vizinhas se invadem em até 0,8 m (24 na Monte Aurora): vem da grade de ocupação do `urbanismo.py`.

## Regerar

`python tools/gerar_praia.py`, depois `node tools/gerar_{fretes,entregas,pontos_taxi,corridas,circuitos,classes}.mjs`, `python tools/embed_assets.py` e `npm run build`.
