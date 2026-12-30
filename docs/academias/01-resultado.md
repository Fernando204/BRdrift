# Academias Ferro & Giz (2026-12-30)

Uma academia em cada uma das 8 cidades, com interior próprio, 12 exercícios, barra fixa e disputas entre jogadores.

## Onde ficam

| Cidade | Rua |
|---|---|
| Salto de Pirapora | Rua Elias dos Santos |
| Enseada do Sol | Rua dos Guarás |
| Jua | Rua das Palmeiras |
| Tupi | Avenida Tupi |
| Maracá | Rua da Maré |
| Pitanga | Estrada do Mar |
| Monte Aurora | Avenida Oeste |
| Itaverá | Rua Basalto |

A planta é a mesma; a fachada muda de cidade para cidade (`GymSites.STYLES`). O interior é um só, montado em segundo plano quando o jogador se aproxima. Quem está na mesma academia, da mesma cidade, se vê.

![Fachadas](fachadas.jpg)

## Exercícios

- **Calistenia:** barra fixa, paralelas, flexão de braços, abdominal.
- **Musculação:** supino reto, rosca direta, desenvolvimento de ombros, puxada na polia, agachamento, leg press.
- **Cardio:** esteira e bicicleta ergométrica.

![Exercícios](exercicios.jpg)

## Barra fixa

O jogador só diz quando puxa e quando solta. Uma repetição vale quando sai da suspensão completa, passa o queixo da barra e volta à suspensão completa. Puxar no ritmo gasta menos fôlego; quicar gasta mais.

O servidor roda o mesmo modelo (`PullupModel.java` e `PullupModel.js`) com os mesmos toques, e a contagem que vale é a dele. Não existe mensagem de "fiz uma repetição" para falsificar.

## Disputas

Duelo ou grupo, na mesma academia. Contagem, resultado, empate e queda de conexão são decididos no servidor.

![Disputa](disputa.jpg)

## Progressão

Ficam na conta: séries, repetições, melhor série, tempo e distância por exercício, e vitórias, derrotas e empates. Há placar da barra e o histórico do recorde do servidor. Nada disso muda carro nenhum.

## O que foi provado

| Prova | Resultado |
|---|---|
| Fachadas das 8 cidades, dia e noite | capturas conferidas |
| Os 12 exercícios | capturas conferidas |
| Duelo com dois Chromes de verdade | contagem e resultado iguais nos dois |
| Cliente que tenta fraudar repetições; queda no meio da disputa | recusado; tratada pelo servidor |
| 12 entradas e saídas seguidas | memória de 47,8 para 48,1 MB |
| Mesmo modelo em JavaScript e Java | vetores gerados e conferidos nos testes dos dois lados |

## O que não foi testado

- Aparelho Android de verdade (só toque emulado no Chrome).
- Controle e volante físicos na barra.
- Seis jogadores reais ao mesmo tempo na mesma academia.
- Computador fraco de verdade.

## Limite conhecido

Um robô com toques perfeitos faz o máximo que o modelo permite. O servidor impede inventar repetições, mas não distingue um robô de uma pessoa muito precisa.

## Como mudar

Ao mudar exercício, aparelho, cidade ou o modelo da barra, rode `node tools/gerar_academia.mjs` (refaz `gym.json` e os vetores do teste Java) e mude `PullupModel.java` do mesmo jeito. Para achar lugar numa cidade nova: `node tools/achar_academias.mjs <cidade>`.
