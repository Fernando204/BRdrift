# Carregamento e transições (2026-12-28)

Medido no Chrome com placa de vídeo, limite de 100 quadros/s, no mesmo PC e com o mesmo roteiro nas duas versões ("antes" = commit 9a61509). Cada linha é uma ou duas passagens, então diferenças de até uns 15% são ruído. Os tempos do "antes" variaram bastante entre dias (a rodovia ficou entre 8 e 12 s).

## Problemas encontrados

| Causa | Efeito |
|---|---|
| O destino só começava a ser montado depois de o carro entrar no túnel | 3 a 12 s de tela de viagem |
| Descartar o mapa antigo apagava os shaders que o novo usaria | recompilação em toda viagem |
| Luzes da oficina, da rodovia e das arenas mudavam a contagem de luzes da cena | o Three.js recompilava todos os materiais (8 s na oficina, 6 s na rodovia) |
| Garagem compilada sem os carros; carros da loja e de outros jogadores compilados no quadro em que apareciam | travadas de 0,2 a 5 s |
| Etapas de montagem inteiras num só quadro, texturas de ruído com milhares de `fillRect` | quadros longos |
| Texturas iguais recriadas a cada cidade; nenhum mapa recente guardado | trabalho repetido |
| Esperas fixas na viagem (gravação do combustível, tempo mínimo de tela) | até 2 s à toa |
| O jogo desenhava o mapa antigo atrás da tela de viagem opaca | tempo tirado da montagem |
| O `dispose` dos extras tirava a raiz do mapa antes de soltar as geometrias (estacionamento, cargas) | cerca de 160 geometrias perdidas por volta |

## O que foi feito (`src/core/streaming/`)

- **MapStreamer**: prevê o próximo mapa pela distância, direção e velocidade até o túnel (e pelo rumo do avião), monta em segundo plano e guarda os últimos mapas. Limite: 2 mapas/850 MB com 8 GB de RAM ou mais, 1 mapa/400 MB com 4 GB, nenhum abaixo disso. O descarte é feito aos poucos.
- **Pacer**: divide a montagem em fatias por quadro (as etapas viraram geradores). Se o jogador chega antes, termina em ritmo acelerado.
- **GpuWarmer** e **ShaderBank**: compilam os shaders e enviam malhas e texturas antes de aparecerem, primeiro o que está perto da chegada; os shaders sobrevivem à troca de mapa.
- **Errands**: fila única dos interiores e carros, em três prioridades (agora, em breve, depois).
- **Garagem, oficina, prédio, boate, lojas, outros jogadores**: preparados na aproximação; um carro só aparece quando está pronto.
- **Texturas compartilhadas** entre cidades (`sharedTexture`) e luzes que não mudam mais a contagem da cena.

Uma cidade nova entra no sistema com `stream: true` em `maps.config.js`.

## Antes e depois

| Transição | Antes | Depois | Maior travada antes | depois |
|---|---|---|---|---|
| Túnel Salto → Enseada | 3.095 ms | 149 ms | 1.142 ms | 0 |
| Túnel Enseada → Salto | 4.163 ms | 145 ms | 567 ms | 0 |
| Túnel → Rodovia do Mar | 8.150 ms | 208 ms | 5.746 ms | 0 |
| Garagem, entrar com o carro (1ª / 2ª) | 4.637 / 1.571 ms | 740 / 677 ms | 2.569 / 678 ms | 31 / 13 ms |
| Garagem, todos os carros visíveis | 8.054 / 2.079 ms | 2.413 / 1.178 ms | | |
| Garagem, entrar a pé | 2.211 / 1.061 ms | 683 / 651 ms | 1.264 / 227 ms | 17 / 12 ms |
| Garagem, sair a pé | 763 / 675 ms | 746 / 685 ms | 83 / 14 ms | 45 / 18 ms |
| Garagem, sair com outro carro | 2.045 / 827 ms | 926 / 734 ms | 825 / 151 ms | 195 / 49 ms |
| Oficina, entrar | 15.359 / 871 ms | 804 / 700 ms | 8.226 / 99 ms (dia anterior) | 40 / 28 ms |
| Oficina, sair (é a animação) | 4.817 ms | 4.819 ms | 87 ms (dia anterior) | 25 ms |
| Apartamento, entrar | 917 ms | 653 ms | 244 ms | 12 ms |
| Prédio, entrar | 688 ms | 653 a 702 ms | 122 ms | 136 a 195 ms |
| Boate, entrar de noite (1ª vez, tudo preparado) | 2.148 a 2.201 ms | 669 ms | 622 a 652 ms | 20 a 23 ms |
| Voo preparado (Juá) | 1.863 ms | 1.100 ms | 149 ms | 23 ms |
| Voo sem preparo (Enseada) | 3.363 ms | 2.307 ms | | |

Os túneis de "depois" são com o destino já preparado. O caso sem preparo está na próxima seção.

### Cidades grandes sem preparo

Viagem por túnel sem nada preparado nem guardado, quatro passagens de cada versão, alternadas ("antes" é a versão com o preparo em segundo plano, mas sem estes ajustes):

| Destino | Antes | Depois |
|---|---|---|
| Monte Aurora | 4,8 a 5,8 s | 2,7 a 3,6 s |
| Itaverá | 4,8 a 5,7 s | 3,1 a 3,9 s |

- Cerca de 0,9 s iam no envio de 200 texturas da cidade inteira. Agora vai antes o que está perto ou à frente da chegada; o resto segue com o jogador já dirigindo (até uns 14 s), do mais perto para o mais longe.
- A montagem começa enquanto a tela escurece, e não depois.
- Consultas repetidas da montagem ficaram mais baratas: pegadas dos marcos numa grade, pilares das largadas calculados uma vez, busca de vias sem criar objetos.
- Guincho, provas, disputas e voos põem o jogador longe do túnel: neles vai tudo antes (guincho: Aurora 3,9 a 5,0 s, Itaverá 4,2 a 4,8 s).
- As cidades saem idênticas: mesma soma de colisões, árvores e vértices em Aurora, Itaverá e Juá.
- Saindo do túnel a 90 km/h, o pior quadro ficou igual (147 a 155 ms contra 162 ms em Aurora; 153 contra 164 ms em Itaverá), logo na chegada.

- **Descer do carro à noite** (Salto e Itaverá, partida iniciada pelo menu): o gramado do relevo só ganha malha com o jogo rodando e ficava fora do preparo dos shaders; a versão sem faróis compilava na hora. Agora entra no preparo (`CityMap.unseenMaterials`): pior quadro de 155 a 162 ms para 27 a 40 ms.
- **Salto para longe logo depois de chegar** (largada, guincho dentro da cidade): o jogo percebe o salto de mais de 150 m com a cidade ainda indo para a GPU, escurece, prepara o novo lugar e clareia. A 4 km do túnel de Aurora: antes, 1,98 e 2,02 s congelado; agora, pior quadro de 0,17 e 0,15 s e tela preta por 0,3 a 0,8 s. Com a cidade já inteira na GPU, nada escurece.

Dirigindo enquanto o destino é preparado: 92 a 100 quadros/s (antes, sem preparar nada, 100). Pior quadro 58 a 68 ms, com um caso isolado de 154 ms na volta da rodovia. Preparo completo: 8 a 10 s na maioria dos mapas, 22,5 s em Aurora.

Loja de carros: os 7 carros levam mais para aparecer todos (7,5 s contra 1,3 s), mas o jogo fica a 57 quadros/s em vez de 15.

## Memória

24 viagens seguidas por 6 cidades: o heap repete os mesmos valores a cada volta (Juá 527, 530 e 534 MB; Itaverá 1.111, 1.115, 1.118 e 1.115 MB), shaders estáveis em 426 e texturas nos mesmos números. Não há sinal de vazamento.

O uso é **maior** que antes, porque os mapas recentes ficam guardados: pico medido de 1.118 MB contra 589 MB. É o preço de voltar sem espera. O navegador não informa a memória de vídeo em bytes; foram acompanhadas as contagens de geometrias, texturas e shaders.

## Web Worker

Avaliado e não adotado. Ler o maior JSON (Aurora, 3,6 MB) custa 7,5 ms no Node; receber o mesmo objeto de um worker custa 11,8 ms. O restante da montagem cria objetos do Three.js, que precisam ficar na linha principal. Só valeria com geometrias geradas direto em buffers transferíveis.

## O que falta

- Boate: o público agora é criado na aproximação (`ClubCrowd.openSteps`), uma pessoa por vez, e as danças são assadas um clipe por vez. O preparo completo leva cerca de 6,5 s. Quem entra 1,5 s depois de chegar ainda espera como antes (3,7 s contra 3,4 s, uma medição).
- Prédio: um quadro de 135 a 195 ms na entrada, também com a tela escura.
- Aurora e Itaverá sem preparo ainda levam cerca de 3 s, quase tudo montagem no processador.
- Início do jogo: não melhorou (8,8 s contra 8,2 s).
- Não testados: celular ou app Android, PC fraco, e dois jogadores reais (só um carro remoto simulado).

A linha da boate compara a versão final com a que ainda criava o público na entrada, em duas passagens de cada uma.
