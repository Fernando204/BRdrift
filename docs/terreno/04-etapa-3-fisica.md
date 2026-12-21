# Etapa 3 — Física, câmera, sombra e marcas no relevo

Tudo continua atrás de `?terreno=1` e só vale para Salto de Pirapora. Nos mapas planos (as outras 5 cidades,
Circuito, Rodovia do Mar e o próprio Salto sem a flag) nenhum termo novo é calculado: a física é a mesma de antes
**bit a bit** (teste com trajetórias gravadas antes da mudança).

## O que mudou

### Física (`src/systems/PhysicsSystem.js`)

| Item | Como ficou |
|---|---|
| Gravidade na rampa | `a = −g·∇h / (1 + \|∇h\|²)` no plano (x, z) em que o modelo integra, decomposta em longitudinal e lateral do carro. A energia confere: ½v² ganho = g·Δh (±2%). |
| Carga normal | Cargas estáticas × cos θ. A transferência longitudinal usa a **força específica** (aceleração − gravidade): parado na ladeira a carga vai para o eixo de baixo; descendo solto, não há transferência. |
| Inclinação da carroceria | Também pela força específica; a inclinação da rampa vem da suspensão (já vinha da etapa 2). |
| Parado na ladeira | Freio de mão ou de pé (até o limite dos pneus) e a resistência ao rolamento seguram o peso; numa rampa mais forte que isso, ou acelerando, a gravidade age. De lado, parado, os pneus seguram o carro. |
| Piso sob o carro | O terreno entra **sem atraso**; só o piso local (meio-fio, rampas, andares dos extras) passa pelo filtro de antes. Se alguém de fora mudar `groundY` (elevador da oficina, vaga de largada), o filtro continua dali. |
| Degraus por roda | `#wheelSteps` usa só o piso local (sem o terreno): a rampa já entra como gravidade e não é contada duas vezes. |

### Câmera, sombra e marcas

- **Câmera** (`src/core/Camera.js`): a órbita do menu acompanha o chão do carro; na perseguição e a pé, `clearTerrain`
  sobe a câmera o necessário para ela e a linha até o alvo ficarem 0,6 m acima do terreno (vale estreito, pé de
  ladeira). No plano não mexe.
- **Sombra** (`src/environment/Lighting.js`, `Game.js`): a área de sombra (±35 m) acompanha a altura do chão do
  jogador.
- **Marcas de pneu** (`src/environment/effects/SkidMarks.js`): cada roda na altura do terreno embaixo dela, e a marca
  puxada 6 cm para a câmera ao desenhar (como as pinturas do chão). No plano, como sempre.

## Números

### Testes automáticos (`test/SlopePhysics.test.js`, 8 testes; suíte inteira: 284 passam)

- Plano: trajetórias de 30 s (Chevette normal e drift, Mustang drift, Civic) **iguais bit a bit** às gravadas antes.
- Energia descendo 100 m a 10% sem atrito: dentro de ±2%.
- Piso sem atraso a 20 m/s numa descida de 14%: o carro fica colado no asfalto (erro < 1e-9 m).
- Freio de mão a 15%, de frente para cima e para baixo: anda < 5 cm em 10 s; sem freio, desce.
- De lado numa rampa de 15% com freio de mão: anda < 5 cm. Solto em ponto morto: a 1% fica parado, a 5% desce.
- Transferência parado a 10%: m·g·sen θ·h/L (±1%), para o eixo de baixo; descendo solto, quase nada.
- Subida de 10% a fundo: mais devagar e em marchas mais baixas que no plano.
- Câmera: sobe sobre um morro entre ela e o alvo; no plano, 0 cm.

### Subidas (20 s a fundo, partindo de 54 km/h)

| Carro | Plano | 6% | 10% | 14% |
|---|---|---|---|---|
| Chevette | 129 km/h, 4ª | 110 km/h, 3ª | 96 km/h, 3ª | 86 km/h, 3ª |
| Gol G5 | 153 km/h, 4ª | 131 km/h, 4ª | 121 km/h, 3ª | 107 km/h, 3ª |
| Civic | 162 km/h, 3ª | 136 km/h, 3ª | 120 km/h, 3ª | 109 km/h, 3ª |
| Mustang | 173 km/h, 4ª | 156 km/h, 3ª | 145 km/h, 3ª | 132 km/h, 3ª |

- Frenagem 100–0 do Chevette: plano 43,9 m (3,0 s); descida de 10% 48,8 m (3,3 s).
- Chevette descendo 400 m a 10% em 4ª sem acelerar: de 54 para 80 km/h (o freio-motor não segura tudo).
- Custo: 1,32 → 1,83 µs por passo de física com o relevo real.

### No jogo (`?terreno=1`)

- **Rampa mais íngreme num raio de 1,5 km do centro (17,6%, x = 132, z = 1110)**: freio de mão segura, 0 cm em 6 s nos dois sentidos. Cargas de
  frente para a descida: dianteira 5258 N, traseira 4404 N; de frente para a subida: 4768 N / 4894 N. Soltando,
  desce (8,5–9,1 m em 3 s). Carroceria inclinada −0,172 rad (a rua: atan 0,176 = 0,174).
- **Rodovia João Leme (subida de até 6%)**, 14 s a fundo: de 29 a 102 km/h em 3ª; descolamento máximo do piso
  1,3 cm; câmera no mínimo 2,05 m acima do terreno; 1 reinício da suspensão (o do teletransporte, também no plano).
- **Marcas de pneu num zerinho a 10%**: entre −3,6 e +2,0 cm do piso, com 2,33 m de desnível entre elas.
- **Sombra no topo da cidade (+52,5 m)**: o carro fica no centro da área de sombra. Do jeito antigo ficaria em
  y = 34,5 de ±35 (na borda) e perderia a sombra acima de ~53 m (o topo oeste tem +63 m).
- Salto sem a flag: relevo desligado, `groundY` = 0,04, luz em y = 0, nenhum erro novo.

![Freio de mão na rampa de 17,6%](etapa3_freio_de_mao_17pct.jpg)
![Marcas de pneu na rampa](etapa3_marcas_na_rampa.jpg)

## Limitações e o que fica para as próximas etapas

- No câmbio automático, a tecla de freio parado vira ré (comportamento de sempre): com o pé no freio o carro não
  "segura" na ladeira, ele dá ré. Quem segura é o freio de mão.
- Jogadores remotos, rivais de corrida e trânsito ainda usam o filtro antigo de altura (etapa 6).
- Prédios, árvores e extras continuam em y = 0 (etapas 4 e 5).
