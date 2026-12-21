# Etapa 7 — Otimização e ativação

O relevo está **ligado por padrão** em Salto de Pirapora desde 21/12/2026, com a aprovação final. Com ele, o
carregamento do mapa custa de 0,6 a 0,9 s a mais (era 2,7 s no começo da etapa) e a montagem do relevo não trava mais
a entrada na partida. Três limites do plano não foram cumpridos: montagem, memória e, na subida, GPU e triângulos.

| Mapa plano | Com relevo |
|---|---|
| ![Bairro no mapa plano](etapa7_vista_plano.jpg) | ![O mesmo bairro com relevo](etapa7_vista_relevo.jpg) |

## O que mudou

| Parte | Como ficou |
|---|---|
| Chão das ruas e lotes (`MeshBuckets`, `CityMap`) | No carregamento, só as regiões a até 600 m da largada. As outras são montadas durante a partida, em fatias de 4 ms por quadro. A até 450 m do jogador a região sai inteira na hora. |
| Malha do terreno (`TerrainMesh`) | Três níveis: 4 m (até 250 m da câmera), 8 m (resto do LOD próximo) e 16 m (longe). Cada malha só é montada quando a região aparece; as da largada ficam prontas no primeiro quadro. |
| Consulta de altura (`TerrainField`) | Uma máscara de 64 m evita procurar o sítio (posto, extra ou túnel) onde não há nenhum. |
| Benchmark | `&trajeto=subida`: 464 m subindo 27 m até o centro, 1.800 quadros. |
| Ativação (`maps.config.js`) | `terrain.default: true` em Salto. `?terreno=0` mostra o mapa plano. |

![Subida do benchmark](etapa7_subida.jpg)

## Medições

Médias de rodadas alternadas no Chrome, 1280 × 720 (cidade: 3 de cada; subida: 2 de cada). A máquina estava com
carga de fundo (quadros de 24 a 26 ms também no mapa plano), então diferenças abaixo de ~1 ms são ruído.

| | Cidade, plano | Cidade, relevo | Subida, plano | Subida, relevo | Limite do plano |
|---|---|---|---|---|---|
| CPU (ms) | 13,4 | 13,7 (+0,3) | 13,6 | 12,9 (−0,6) | +0,3 ✓ |
| GPU (ms) | 10,9 | 11,2 (+0,3) | 9,9 | 11,2 (**+1,3**) | +0,5: cidade ✓, subida ✗ |
| Chamadas de desenho | 385 | 378 | 406 | 410 (+4) | +24 ✓ |
| Triângulos (milhões) | 1,16 | 1,27 (+0,11) | 0,98 | 1,23 (**+0,25**) | +0,17: cidade ✓, subida ✗ |

| | Plano | Relevo | Limite do plano |
|---|---|---|---|
| Montagem do mapa (s) | 2,7 a 3,2 | 3,7 a 3,8 (**+0,6 a +0,9**) | +0,3 ✗ |
| Memória: JS + geometrias (MB) | 67 + 119 | 74 + 148 (**+36**) | +20 ✗ |
| Arquivo de alturas (MB) | — | 1,81 | 2 ✓ |

Os 29 MB a mais de geometria: gramado dos lotes 6,7; asfalto 4,7; muros e bases 4,5; meio-fio 4,3; pintura 3,5;
calçada 2,2; malha do terreno 2,0; paralelepípedo 0,9.

### Entrada na partida

O benchmark monta o chão todo antes de medir, então esta parte foi medida entrando pelo menu, como um jogador.

| Primeiros 3 s | Plano | Relevo, antes | Relevo, depois |
|---|---|---|---|
| Quadro médio (ms) | 19 a 22 | 29 a 42 | 23 a 30 |
| Montagem do chão por quadro (ms) | 0 | 15 a 44 | 4 |

- Quadros acima de 50 ms em 3 entradas de cada, alternadas: 2 ou 3 com relevo (55 a 142 ms), 1 ou 2 no plano (60 a
  76 ms). Todos caem no primeiro quadro da partida ou na compilação dos shaders dos carros do trânsito, que aparecem
  pela primeira vez; nenhum na montagem do relevo. Essa compilação já existia no mapa plano e não foi mexida aqui.
- O chão todo fica pronto entre ~8 e ~15 s de partida, com 3 a 5 ms a mais por quadro até lá. Uma vista de 60 m de
  altura com 151 regiões por montar ficou igual à do mapa completo: o que falta está dentro da neblina.

![Malhas do terreno: vermelho, 4 m](etapa7_malhas.jpg)

Vista de 320 m com as malhas pintadas (vermelho 4 m, azul 8 m, verde 16 m): sem buracos entre elas. A de 8 m aparece
em 0 a 3 regiões por vez, então o ganho dela é pequeno.

## Ativação

- **Como voltar atrás:** `default: false` em `maps.config.js`, `npm run build` e publicar.
- **Se o arquivo de alturas não carregar:** o jogo avisa no console e abre Salto plano.
- **Conferido no jogo:** entrando pelo menu, sem nada no endereço, Salto abre com relevo e o carro sobe a rua com o
  chão 3 a 4 cm acima do terreno (a espessura do asfalto). Enseada do Sol, Jua, Tupi, Maracá, Pitanga, Circuito e
  Rodovia do Mar continuam planos. A troca Salto → outros mapas → Salto não deu erros.
- **Versão do mapa:** o jogo não troca versão de mapa com o servidor. O site entrega sempre o código atual, então a
  mistura só acontece com uma aba aberta desde antes da publicação: ela vê os outros carros na altura do mapa plano
  até recarregar. O servidor só guarda x, z e rumo.
- **Recordes no navegador:** já separados (`@relevo`).
- **Ranking online:** continua o mesmo, com tempos do mapa plano e do relevo juntos. A referência muda −0,3% no
  Centro, −2,5% na Rodovia e +1,5% no Anel. Tempo só é invalidado abaixo de 60% da referência.

![Salto aberto pelo menu, já com relevo](etapa7_ativado.jpg)

## Testes

293 testes passam. Novos ou alterados: os três níveis de malha, o interruptor, e o chão montado em fatias (tem de dar
exatamente as mesmas malhas que montar de uma vez).

## O que não foi feito

- **Android:** nem medido nem adaptado, a pedido. O app offline já copia o arquivo de alturas (`assets/**`), então
  o relevo vale para a próxima versão do APK também, sem medição num celular.
- **Publicação:** nada foi commitado nem enviado ao servidor.
