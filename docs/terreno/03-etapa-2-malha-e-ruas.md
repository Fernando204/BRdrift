# Relevo de Salto de Pirapora — etapa 2: malha do terreno e ruas

Com `?terreno=1`, Salto de Pirapora agora tem relevo de verdade. O gramado plano dá lugar a uma malha do terreno, e todo o chão da cidade fica assentado sobre ela sem frestas: asfalto, meios-fios, calçadas, pinturas, praças e pisos de lote. A física também anda sobre o relevo.

Como previsto no plano, **prédios, árvores, extras (boate, postos, edifício-garagem...) e marcadores continuam na cota antiga (y = 0)**. Nos vales eles flutuam e nos morros ficam enterrados até as etapas 4 e 5. Por isso tudo segue só no modo de teste.

![Ruas sobre o relevo (só o chão)](etapa2_ruas_sobre_o_relevo.jpg)

## O que entrou

| Arquivo | Mudança |
|---|---|
| `src/environment/maps/terrain/TerrainMesh.js` (novo) | Malha do terreno nas regiões de 400 m do mapa. Perto: grade de 4 m com os mesmos pontos e a mesma diagonal da consulta de altura, 2 cm abaixo, montada sob demanda (~4 ms por quadro, no máximo 40 na memória). Longe: grade de 16 m no menor valor em volta, 25 cm abaixo (nunca cobre ruas). Saias de 3 m contra frestas entre os dois. Gramado com tom de terra nas encostas acima de ~35% |
| `src/environment/maps/city/MeshBuckets.js` | `drape()`: com relevo, cada balde do chão é posto sobre o terreno ao montar as malhas (detalhes abaixo). Os criadores (`StreetSurfaces`, `Curbs`, pisos de lote) continuam escrevendo na altura local, como no mapa plano, e não mudaram |
| `src/environment/maps/CityMap.js` | Cria a `TerrainMesh`; os baldes do chão recebem o terreno; sem miolo de quadra elevado (o chão entre os lotes é a malha do relevo). As consultas de piso (`surfaceUnder`, `surfaceHeight`, `pavedAt`, `ceilingAt`) somam a base do terreno por último, e os extras escolhem o andar em coordenadas locais (`refY − terreno`). O mobiliário urbano recebe a base. Pinturas e textos do chão ganham o "decalque" |
| `src/environment/maps/city/cityMaterials.js` | `pullTowardCamera()`: na hora de desenhar, a pintura é aproximada 6 cm da câmera, para ficar por cima do asfalto mesmo onde os dois ficaram rentes. Posição, sombras e física não mudam; mapas planos não usam |
| `src/environment/Environment.js`, `World.js`, `textures.js` | `setGroundVisible()`: o gramado plano some nos mapas com relevo; a textura de grama virou `createGrassTexture()`, compartilhada |
| `tools/gerar_terreno.py` | Leito das ruas mais coerente (abaixo) |
| `test/TerrainDrape.test.js` (novo) | 5 testes de coerência |

## Drapeamento do chão (`MeshBuckets.drape`)

1. Cada triângulo é dividido pela **aresta mais longa** (bissecção de Rivara) enquanto alguma aresta se afastar do terreno mais de **3 cm**. O terreno é amostrado a cada 2 m ao longo da aresta, e arestas com menos de 2 m não são divididas. O asfalto fica 4 cm acima do terreno, então esse erro nunca o põe por baixo.
2. Os pontos médios são compartilhados entre os triângulos vizinhos. Numa aresta que se afasta do terreno, o ponto vai para o terreno. Numa aresta que não precisa ser dividida, ele fica na reta entre as pontas, e o vizinho continua encostado: não abre fresta, nem entre baldes diferentes (meio-fio × calçada).
3. Cada vértice sobe a altura do terreno ali, e as normais voltadas para cima viram a normal do terreno.
4. Rede de segurança: se um balde passar de 3× os vértices originais, ele para de dividir e avisa no console. Na cidade inteira o aviso não dispara.

A primeira versão dividia a aresta que falhava, não a mais longa, e ia a milhões de triângulos. Na raiz disso estavam três defeitos do leito das ruas no gerador, corrigidos nesta etapa.

## Mudanças no gerador (`tools/gerar_terreno.py`)

| Mudança | Por quê |
|---|---|
| Cota do leito = perfil **no ponto projetado** no eixo da via, interpolado (`projetar`) | Com a cota da amostra de 1 m mais próxima, o leito numa rampa ficava serrilhado (±5 cm em 10%). Cordas de 8 m no eixo com desvio acima de 2 cm caíram de 26,9% para 10,2% |
| Onde leitos de vias diferentes se sobrepõem, **média dos perfis com peso linear** (1 − d/W) | A regra "via mais próxima" deixava degraus nas esquinas e nas pistas duplas. Com peso linear, entre dois eixos paralelos o chão é um plano |
| Leito plano até **6 m além da calçada** (`LEITO_FOLGA`), e os platôs dos lotes não invadem esse leito | Toda célula de 4 m que toca a calçada fica plana. O degrau até o platô do lote cai no recuo do lote |
| **Praças e canteiros** (`areas`) viram planos com rampa até 5%, como o Calçadão | Antes eram terreno ondulado sob um piso plano |
| Poça artificial = o condicionamento **acrescenta** mais de 0,5 m a uma depressão sobre a rua | A várzea do Pirapora já tem depressões rasas naturais. A maior acrescida ficou em 0,49 m |

Verificações da etapa 0, todas OK de novo:
- Pior ponto de referência: −6,5 m do SRTM.
- Datum de 625,97 m; topo oeste a +63,4 m; saída norte a −52,2 m.
- 1.216 cruzamentos com rampa ≤ 3% e 0 cm de degrau.
- Os dois vales drenam para o norte.
- Nenhuma via acima da rampa máxima.

Com o leito mais largo, o gerador marca agora:
- 7.461 registros de muro (máximo de 10,2 m);
- 790 células de conflito de talude.

Esses números são o insumo da etapa 4. O heightmap tem 1,82 MB.

## Física

O piso é calculado na altura local, como sempre, e o relevo entra por último. A altura que a física usa sobe e desce com o terreno.

Teste no jogo: o Chevette lançado a 11,6 m/s na Av. Lydia David Haddad (9%). A altura do carro acompanhou o asfalto o tempo todo, a velocidade caiu para 7,4 m/s em ~3 s de subida, e a suspensão inclinou a carroceria em −0,093 rad para uma rampa de 0,097 rad.

Ainda é a física antiga: a altura do piso tem o filtro com atraso (5 a 8 cm nessa subida) e a gravidade entra só pelo termo de degrau por roda. A etapa 3 resolve as duas coisas.

![Carro na ladeira](etapa2_carro_na_ladeira.jpg)

## Validação

- `npm test`: **276 testes** passam (271 de antes + 5 novos). Os novos cobrem:
  - Malha de perto × consulta de altura: ≤ 2 cm em 10 mil pontos de 4 regiões.
  - Malha de longe abaixo do terreno: < 0,2% dos pontos acima.
  - Saias e faces para cima.
  - Troca de LOD.
  - Asfalto drapeado: < 0,1% dos pontos abaixo da malha do terreno, mais de 90% dos vértices exatamente sobre o terreno e crescimento ≤ 4×.
- **Camadas**, medidas em toda a cidade:
  - O asfalto fica 4 cm (mediana) acima do terreno, e 1% fica abaixo de 1,4 cm.
  - A pintura ficava rente ou abaixo do asfalto em 12% dos pontos. Era a razão do decalque.
- **No jogo** (`npm run build`, modo offline, `?debug&terreno=1`):
  - Sem avisos nem erros no console.
  - Montagem do mapa: a etapa "lotes", onde o drapeamento roda, passou de 0,5 s para ~2,0 s.
  - Piso no mapa inteiro: 2,34 M triângulos, contra 1,28 M no plano.
- **Custo de desenho, mesma câmera fixa a 3,5 m do chão, trânsito parado.** Cada quadro tem 3 passadas: sombra, cenário e carro.

| Vista | Plano | Com relevo | Diferença |
|---|---|---|---|
| Início (Rua Francisco de Barros Leite) | 516 chamadas / 1,66 M triângulos | 522 / 1,82 M | +6 / +165 mil (+10%) |
| Ladeira (Av. Lydia David Haddad) | 202 / 0,29 M | 207 / 0,42 M | +5 / +130 mil |
| Vale (Jd. Paulistano) | 546 / 1,73 M | 550 / 1,91 M | +4 / +183 mil (+10,5%) |

  - Na vista do início, a malha do terreno custa 8 chamadas e 89 mil triângulos, e o piso drapeado ~75 mil a mais que o plano.
  - O total fica perto do orçamento do plano (+170 mil triângulos); a etapa 7 otimiza.
- **Sem a flag:** Salto, Enseada do Sol e o Circuito ficam iguais. O gramado plano continua, nada de relevo é baixado, e a física e as consultas devolvem os mesmos valores (`TerrainField.FLAT`).

![Cruzamento numa encosta](etapa2_cruzamento_em_encosta.jpg)

## O que fica para as próximas etapas

![Prédios na cota antiga](etapa2_predios_na_cota_antiga.jpg)

- **Etapa 3 (física):**
  - Gravidade e transferência de carga pela rampa.
  - Altura do piso sem atraso (o filtro atual atrasa 5 a 8 cm numa subida de 9% a 11 m/s).
  - Sombra do sol no y do jogador.
  - Câmera que não atravesse morros.
  - Marcas de pneu.
- **Etapa 4 (construções):** prédios, árvores rurais, peças dos lotes, embasamentos, muros de arrimo e o shader das janelas. É o que aparece flutuando nas capturas.
- **Etapa 5 (extras):** postos, boate, oficina, residência, garagens, concessionária, edifício-garagem, restaurantes, centros de carga, largadas, túneis, floresta e marcadores. Hoje o piso dos extras já acompanha o terreno, mas a geometria deles não.
- **Etapa 7 (otimização):**
  - Custo do piso drapeado (por exemplo, tolerância maior longe da câmera).
  - Tempo de montagem (+1,5 s).

## Decisão que mudou em relação ao plano

O plano (seção 11) previa a malha do terreno deslocada na GPU, com uma textura de altura. Ficou uma geometria por região montada na CPU, com o material padrão.

- **Por quê:** corte de visibilidade, sombras e iluminação funcionam sem shader especial, e a coerência com a consulta de altura é testável no Node.
- **Custo:** com a malha de perto sob demanda (no máximo 40 regiões) e a de longe para todas as 484, a memória fica dentro do orçamento, e o custo de desenho é o medido acima. Se a etapa 7 pedir, a troca para a GPU fica restrita à `TerrainMesh`.
