# Atualização gráfica de todos os cenários (2026-12-27)

A Ilha do Drift foi a referência de qualidade. O que ela tinha de melhor virou base comum a todos os mapas, sem trocar traçado, relevo, colisões, física nem os sistemas de corrida, drift e trânsito.

## A base comum

- **`environment/surfaces.js`**: uma única textura de ruído (256²) e funções de GLSL. `surface(material, tipo)` dá a um material comum o desgaste do tipo dele (grama, morro, terra, asfalto, piso, areia, pintura, desgaste); `weather(grupo)` faz isso com tudo o que é opaco e fosco num grupo. O desgaste sai da posição no mundo: nada se repete e a memória não cresce.
- **`environment/flora.js`**: oito espécies (árvore, alta, copa larga, florida, pinheiro, coqueiro, palmeira-imperial, arbusto). `TreeField` guarda as árvores de um mapa: de perto ~240 triângulos, no meio ~110, de longe 4 (dois quadros com o retrato da própria árvore, todas as espécies numa só chamada por região).
- **`environment/shadowChunks.js` + `Lighting.js`**: sombra do sol em dois alcances. O de perto (±35 m) é refeito a cada quadro e anda de texel em texel, para não tremer; o de longe (±130 m) só tem o cenário parado e é refeito a cada 22 m, 2,5 s ou giro do sol. A sombra não acaba mais numa linha a 35 m. Em qualidade baixa só existe o de perto.

## O que mudou em cada lugar

| Onde | Mudança |
|---|---|
| Salto, Jua, Tupi, Maracá, Pitanga, Monte Aurora | Asfalto novo e velho com trilhos de pneu, óleo, trincas, remendos e sujeira na guia; pintura gasta; calçadas e guias com manchas; terra e acostamento que se desfazem na grama; gramado com variação; fachadas com escorridos, barro no pé, cortinas e persianas; telhados e lajes com limo e fuligem; todas as árvores e arbustos |
| Enseada do Sol | O mesmo, e as caixas de janela escura viraram as fachadas das outras cidades (casa, loja, prédio); morros com mata; coqueiros; areia |
| Rodovia do Mar | Faixas com uso, acostamento com areia, muretas e pilares de concreto com fuligem e limo, mar sem os borrões de espuma, mata no continente e nas ilhas, paisagismo do posto Maré Alta |
| Ilha do Drift | Usa a base comum (que nasceu dela); ganhou a sombra de longe |
| Circuito | Linha de borracha, zebras gastas, bosque com quatro espécies (420 → 620 árvores) e sombra delas |
| Arenas | Muros, zebras e construções com desgaste; na Sakura, cerejeiras e pinheiros novos |
| Oficinas, garagens, postos, centrais, estacionamentos, boate, concessionária, autódromo | Desgaste nas paredes, pisos e telhados foscos |
| Luz | Luz ambiente menos azul (a sombra era azul-marinho); noite com luar mais forte e poças de luz maiores, que mostram o grão do piso |

## O que compensou o custo

- Superfícies foscas (aspereza acima de 0,84) leem o mapa do céu uma vez, não duas; faces de costas para o sol não consultam a sombra.
- Árvores distantes: uma chamada por região para todas as espécies. Tronco e copa eram malhas separadas.
- O gramado deixou de ter textura própria.

## Medições

Tempo de GPU por quadro em milissegundos (relógio da própria placa, menor valor estável de 40 quadros; 1920×1080, qualidade média, GPU integrada AMD, trânsito desligado). Cada par foi medido em sequência, com só um Chrome aberto. Outros programas usavam a máquina em parte do tempo: por isso o menor valor, e não a média.

| Mapa | Antes → depois, por cena |
|---|---|
| Salto | denso 6,8 → 7,0; aérea 8,5 → 8,8; largada 7,1 → 7,7; posto 6,1 → 6,3; **mata 6,4 → 8,2** |
| Jua | aérea 8,6 → 8,8; denso 7,6 → 7,4; mata 6,5 → 6,9; posto 5,8 → 5,5; largada 8,0 → 7,9 |
| Monte Aurora | aérea 6,7 → 7,4; denso 6,0 → 5,9; mata 6,8 → 7,7; posto 6,1 → 6,1; largada 6,6 → 7,5 |
| Tupi | aérea 6,1 → 6,9; denso 5,5 → 5,8; mata 5,9 → 6,8; posto 6,0 → 5,7 |
| Maracá | aérea 6,0 → 6,4; denso 6,6 → 6,9; mata 6,9 → 8,2; posto 5,5 → 5,3 |
| Pitanga | aérea 7,4 → 8,4; denso 6,9 → 7,2; mata 7,0 → 7,7; largada 6,9 → 7,1 |
| Enseada do Sol | aérea 5,0 → 5,9; denso 9,3 → 9,7; praia 4,8 → 4,6; largada 5,4 → 5,7 |
| Rodovia do Mar | km 1 3,8 → 4,0; mar 3,4 → 3,8; trevo 4,2 → 4,5; posto 3,8 → 4,4; túnel 4,1 → 4,8 |
| Ilha do Drift | 4,9 → 5,0; 5,0 → 5,0; 4,7 → 4,5; 5,4 → 5,5 |
| Circuito | aérea 2,3 → 3,2; curva 3,6 → 4,2; largada 3,6 → 4,3 |
| Arenas (largada) | Inferno 4,3 → 4,7; Neon 5,8 → 6,4; Show 4,8 → 4,6; Órbita 5,0 → 5,3; Sakura 6,7 → 5,3 (o par da Sakura foi medido com a máquina ocupada: trate como empate) |

Ou seja: quase tudo entre empate e +1 ms. O maior aumento é na mata fechada vista de perto (até +1,8 ms), onde as folhas enchem a tela; a cena mais pesada fica abaixo de 10 ms. A Enseada, o mar, o circuito e as cidades pequenas foram medidos antes ou depois do último ajuste (ordem de desenho das árvores), que só reduz o custo.

- **Dirigindo 1.500 quadros** (média / percentil 99 / quadros acima de 25 ms): Salto 6,1 / 11,5 / 2 → 6,8 / 13,8 / 2; rodovia 5,3 / 10,9 → 5,7 / 11,4. Nenhum acima de 50 ms em Salto.
- **Oito carros do trânsito à vista** (Jua): desenhados sem erro (584 → 642 chamadas); os tempos variaram demais entre as rodadas para comparar.
- **Memória** ao repetir circuito → Jua → Sakura (geometrias / texturas no circuito): 142/45, 173/48, 180/48 → 147/48, 178/51, 186/51. O crescimento por volta é o mesmo de antes.
- **Carga**: Salto 6,9 → 7,8 s; Aurora 8,2–10,9 → 9,3–9,6 s; rodovia 15,7–18,3 → 18,6 s (a primeira depois da atualização é mais longa: os shaders são novos).
- **Toque** (844×390): Jua e rodovia carregam e desenham com os controles.

## Não testado

- Celular ou tablet de verdade e o aplicativo Android; qualidade alta e baixa com medição; placa de vídeo dedicada.
- Partida on-line com vários jogadores; interiores (oficina por dentro, garagens, boate, apartamento) além da vista de fora.
- Comparação de tempo com muitos carros (ver acima).

## Limites conhecidos

- Nos cruzamentos cada via fica 1,2 mm acima da outra (até 6 mm), para não tremer; em Salto a emenda entre asfalto novo e velho ainda aparece como um remendo de borda irregular em alguns cruzamentos.
- `test/TerrainDrape.test.js` passou a conhecer essas camadas (antes exigia uma altura só).
