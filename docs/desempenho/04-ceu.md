# Céu com sol, lua, estrelas e nuvens: desempenho antes e depois

O domo do céu com cores por vértice (repintadas na CPU a cada mudança do ciclo) virou um único
`ShaderMaterial` (`src/environment/Sky.js`), sem texturas: gradiente, brilho do crepúsculo, disco do sol
com halo, lua com fase, estrelas procedurais e uma camada de nuvens (fbm de 4 oitavas). Continua sendo
**uma chamada de desenho**, desenhada depois dos opacos com teste de profundidade, então o shader só roda
nos pixels em que o céu aparece.

## Como foi medido

Mesma máquina (AMD Radeon integrada, ANGLE/Direct3D 11), 1280×720, pixel ratio 1, qualidade média,
sombras ligadas. Benchmark determinístico (`?bench=salto`, 600 quadros + 60 de aquecimento) com os quadros
avançados um a um (`__game.frame(1/60, …)`, painel do navegador oculto). "Antes" é o `dist/game.js` do commit
`59f5ac6`; as execuções de antes e depois foram alternadas no mesmo período.

## Benchmark (`?bench=salto` e `?bench=salto&noite=1`)

| Cenário | Versão | CPU (média) | CPU p95 | Render (CPU) | GPU | Draw calls |
|---|---|---|---|---|---|---|
| Cidade, dia | antes | 2,30 / 2,40 ms | 3,0 / 3,3 ms | 1,66 / 1,76 ms | 3,00 / 3,13 ms | 93 |
| Cidade, dia | depois | 2,26 / 2,32 ms | 3,1 / 3,3 ms | 1,62 / 1,70 ms | 3,13 / 3,13 ms | 93 |
| Cidade, noite | antes | 2,25 / 2,04 ms | 3,0 / 3,0 ms | 1,63 / 1,48 ms | 3,00 / 3,08 ms | 93 |
| Cidade, noite | depois | 2,27 / 2,22 ms | 3,3 / 3,1 ms | 1,64 / 1,61 ms | 3,24 / 3,15 ms | 93 |

(duas execuções de cada; triângulos ~106 mil nas duas versões, variando ±1 mil entre execuções por causa
das pessoas na rua.)

CPU igual dentro do ruído: o laço que repintava as cores dos vértices do domo saiu, e no lugar há só a
atualização de ~25 uniformes. GPU: +0,05 a +0,15 ms na câmera do benchmark, onde o céu ocupa uma faixa
pequena da tela.

## Pior caso: câmera olhando para cima (céu em ~75% da tela)

100 renderizações do quadro completo por medição (timer query), mediana de 5 medições:

| Cenário | antes | depois |
|---|---|---|
| Dia | 1,09 ms | 1,17 ms |
| Noite (estrelas e lua) | 1,17 ms | 1,28 ms |

O shader do céu custa ~0,1 ms por quadro em 720p com o céu quase na tela toda. Nessa medição a cena perde
a cidade (a câmera olha para o alto), por isso o tempo total é menor que o do benchmark.

## Detalhes que mantêm o custo baixo

- **Nada de texturas:** estrelas por hash numa grade 3D (uma célula por estrela), nuvens por ruído de valor.
- **Ramos por uniforme:** estrelas só à noite, lua só perto do disco (`dot > 0,99`), nuvens só acima do
  horizonte, sol só do lado dele. São ramos coerentes (todos os pixels tomam o mesmo caminho).
- **Sem `frustumCulled = false`:** a primeira versão desligava o recorte do domo e ganhava uma chamada de
  desenho a mais na passada só de sombras (a "sonda" do `Renderer` enxerga todas as camadas). Com o recorte
  normal, o domo, centrado na câmera, nunca entra nessa passada.
- O mapa de reflexos (`PMREMGenerator`) continua sendo gerado uma vez só, com o céu simples de antes.
