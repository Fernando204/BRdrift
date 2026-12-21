# Etapa 6 — Trânsito, rivais, carreta, prazos e recordes

Com `?terreno=1`, o trânsito, os rivais das corridas, os jogadores remotos e a carreta do caminhão andam e se
inclinam com as rampas. Simulei com a física do jogo os prazos de entrega, táxi e frete nas rotas reais de Salto:
o relevo quase não muda os tempos, então os prazos e o servidor continuam como estão. Sem a flag, tudo fica como antes.

![Carro do trânsito numa subida](etapa6_transito.jpg)

## O que mudou

| Parte | Como ficou |
|---|---|
| Trânsito (`TrafficSystem`) | Pela rampa na direção do carro: na subida, cruzeiro × (1 − 1,5 × rampa) e aceleração menor; na descida, até 20% mais devagar e freando menos (a gravidade empurra). As distâncias de parada usam essa frenagem. Inclinação (frente-trás e de lado) por quatro amostras do terreno sob as rodas. |
| Rivais das corridas e jogadores remotos | O terreno entra sem atraso na altura; só o piso local (meio-fio, rampas, andares) passa pelo filtro de antes, como no carro do jogador. Assim a suspensão por roda (que dá a pose na rampa) não desliga nas ladeiras. |
| Perfil das corridas (`RaceTrack.setGrade`) | A rampa de cada trecho entra no perfil de velocidade (tempo dos rivais no treino e alvo das medalhas): subida tira aceleração, descida soma, a frenagem conta com a rampa. |
| Recordes locais | Com relevo, o recorde do treino fica numa chave própria (`corrida-recorde-<corrida>@relevo`) e não se mistura com o do mapa plano. |
| Carreta | Inclinada do pino-rei (na altura do cavalo) até o eixo de trás, no terreno, e de lado pelo terreno sob o eixo. A massa dela já entrava na física do caminhão, então a gravidade na rampa vale para o conjunto. |

![Caminhão com a carreta numa rua de 13%](etapa6_carreta.jpg)

## Números

### Trânsito

- Teste (rua reta, cruzeiro 12 m/s): plano 12,0 m/s; subida de 10% 10,2 m/s (85%); descida de 8% 11,4 m/s.
  Inclinação de 5,71° e 4,57°, igual à rampa.
- No jogo, 8 carros em volta da Rua Benedita de Barros Leite Santos (rampas de até 12,3%), 265 amostras: a
  inclinação ficou no máximo 1,21° fora da rampa (95% abaixo de 0,7°; critério do plano: 2°).

### Corridas

| Corrida | Extensão | Desnível | Rampa máx. | Referência do Chevette (plano → relevo) |
|---|---|---|---|---|
| Salto Centro | 4,2 km | 17 m | 10,6% | 211,8 → 211,1 s |
| Salto Rodovia | 2,3 km | 38 m | 11,5% | 91,8 → 89,5 s |
| Salto Anel | 4,4 km | 46 m | 14,6% | 175,3 → 177,9 s |

- Os rivais terminam as 3 corridas (o ritmo deles chega à chegada em todas).
- No jogo, corrida da Rodovia com 5 rivais: em 2.205 amostras, a altura deles bateu com o piso (erro ~0) e a
  suspensão nunca desligou. Quando parei de medir, 4 tinham cruzado a chegada e o quinto estava a 48 m dela.

### Prazos (ferramenta nova: `node tools/relevo_prazos.mjs`)

O Chevette com a física do jogo, a até 50 km/h na cidade, nas mesmas rotas, no plano e no relevo real.

| Medida | Plano | Relevo |
|---|---|---|
| Entregas: 210 rotas, tempo no relevo ÷ no plano | — | 0,97 a 1,02 (mediana 1,00) |
| Folga do prazo normal (prazo ÷ tempo), mínimo | 1,50 | 1,49 |
| Folga do VIP, mínimo | 1,27 | 1,27 |
| Folga do expresso: rotas com ≥ 15% | 70,0% | 69,0% |
| Táxi: eficiência (previsto ÷ real), mediana | 1,08 | 1,08 |
| Frete carga ↔ descarga (6,3 km, rampa máx. 14,3%), média do caminhão carregado | 48,2 a 48,3 km/h | 47,7 a 47,9 km/h |

- O relevo muda o tempo das entregas em -3% a +2%: a 50 km/h, o Chevette não sente as subidas da cidade (ele faz
  96 km/h numa de 10%).
- O expresso já é apertado no mapa plano (30% das rotas abaixo de 15% de folga a 50 km/h); a 80 km/h todas passam,
  nos dois casos. O relevo não muda isso.
- O caminhão carregado sobe a rota de frete com folga sobre os 35 km/h do prazo.
- Decisão: os prazos ficam como estão, e o servidor (que tem cópia das regras) não precisa mudar.

Testes: 292 passam; 2 novos em `test/TerrainTraffic.test.js` (trânsito na rampa e perfil das corridas).

## Para a etapa 7 (ativação)

- O servidor decide o tempo dos rivais nas corridas online (`RoomRace.java`) sem as rampas, e guarda os recordes de
  Salto do mapa plano: na ativação, os recordes online de Salto precisam de uma versão nova, e o modelo dos rivais,
  das rampas.
- Rodar `node tools/relevo_prazos.mjs` de novo se o relevo ou as regras mudarem.
