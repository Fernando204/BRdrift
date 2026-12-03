/**
 * Interiores da residência do protagonista: medidas e consultas da escadaria (áreas comuns) e do
 * apartamento 4. Sem Three.js (os testes usam direto). Cada interior é um cenário próprio, com o seu
 * referencial: x para a direita, z para a frente do prédio (a rua), y para cima.
 *
 * Escadaria (como no vídeo de referência): porta de alumínio no fundo da garagem → corredor do térreo
 * (porta do apto 1, vaso de planta, interruptor) → escada em U de lances com piso cerâmico bege nos
 * degraus e espelhos, rodapé cerâmico acompanhando os degraus, sem corrimão, paredes branca e creme.
 * Cada andar tem um patamar com as portas dos apartamentos (madeira escura) e cada meio-patamar tem a
 * janela de caixilho branco com grade vertical (as aberturas pequenas do volume cinza da fachada).
 *
 *   z ↑ (rua)
 *     |  [meio-patamar ......................]  z 1,96 → 3,1  (janela na parede da frente)
 *     |  [lance U sobe →z] | parede | [lance D sobe →-z]  [corredor do térreo, só no térreo]
 *     |  [patamar do andar (portas) ..........]  z -1,5 → 0
 *       x: 0 ........ 1,05  1,19 ........ 2,24  2,39 .......... 3,99
 */
export const FLOOR_HEIGHT = 2.9;                 // de piso a piso
export const RISE = FLOOR_HEIGHT / 16;           // 16 degraus por andar (8 por lance)
export const TREAD = 0.28;
export const RUN = 7 * TREAD;                    // projeção de um lance (7 pisadas + o patamar)
export const STAIR_LEVELS = 3;                   // térreo, 1º e 2º andar

export const STAIRS = Object.freeze({
  up: Object.freeze({ x0: 0, x1: 1.05 }),        // lance que sobe para a frente (do andar ao meio-patamar)
  core: Object.freeze({ x0: 1.05, x1: 1.19 }),   // parede entre os lances
  down: Object.freeze({ x0: 1.19, x1: 2.24 }),   // lance que sobe para trás (do meio-patamar ao andar de cima)
  landing: Object.freeze({ x0: 0, x1: 2.24, z0: -1.5, z1: 0 }),
  mid: Object.freeze({ x0: 0, x1: 2.24, z0: RUN, z1: 3.1 }),
  corridor: Object.freeze({ x0: 2.24, x1: 3.99, z0: -1.5, z1: 3.1 }),   // só no térreo
  ceiling: 2.75,                                  // pé-direito do térreo e de cada patamar
  top: 2 * FLOOR_HEIGHT + 2.75,                  // forro da caixa da escada
  wall: 0.15,
});

/** Portas da escadaria: lado da parede, posição e o que é. */
export const STAIR_DOORS = Object.freeze([
  Object.freeze({ id: 'entrada', level: 0, wall: 'front', x0: 2.74, x1: 3.64, kind: 'aluminio' }),
  Object.freeze({ id: '1', level: 0, wall: 'corridorRight', z0: 0.3, z1: 1.2, kind: 'madeira', pull: true }),
  Object.freeze({ id: '2', level: 1, wall: 'back', x0: 0.15, x1: 1.0, kind: 'madeira', wreath: true }),
  Object.freeze({ id: '3', level: 1, wall: 'right', z0: -1.35, z1: -0.5, kind: 'madeira' }),
  Object.freeze({ id: '4', level: 2, wall: 'back', x0: 0.15, x1: 1.0, kind: 'madeira', mine: true }),
]);

/** Onde o jogador aparece ao entrar pela porta de alumínio (de frente para o corredor). */
export const STAIRS_SPAWN = Object.freeze({ x: 3.19, y: 0, z: 2.35, h: Math.PI });
/** Junto à porta de alumínio, por dentro: SAIR. */
export const STAIRS_EXIT_ZONE = Object.freeze({ x0: 2.39, x1: 3.99, z0: 1.75, z1: 3.1, y1: 1 });
/** Diante da porta do apartamento 4: ENTRAR. */
export const APT4_DOOR_ZONE = Object.freeze({ x0: 0, x1: 1.35, z0: -1.5, z1: -0.3, y0: 2 * FLOOR_HEIGHT - 0.4, y1: 2 * FLOOR_HEIGHT + 0.6 });
/** Diante da porta do apto 4, de frente para ela (volta do apartamento sem posição guardada). */
export const APT4_DOOR_OUTSIDE = Object.freeze({ x: 0.58, y: 2 * FLOOR_HEIGHT, z: -0.75, h: Math.PI });

const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

/** Altura de cada superfície pisável em (x, z) (pode haver várias, uma em cada andar). */
export function stairSurfaces(x, z, out = []) {
  out.length = 0;
  const S = STAIRS;
  if (inBox(S.corridor, x, z)) out.push(0);
  const inLanding = inBox(S.landing, x, z), inMid = inBox(S.mid, x, z);
  const inUp = x >= S.up.x0 && x <= S.up.x1 && z >= 0 && z < RUN;
  const inDown = x >= S.down.x0 && x <= S.down.x1 && z >= 0 && z < RUN;
  for (let n = 0; n < STAIR_LEVELS; n++) {
    const base = n * FLOOR_HEIGHT;
    if (inLanding) out.push(base);
    if (n === STAIR_LEVELS - 1) break;       // o último andar não tem lances para cima
    if (inMid) out.push(base + 8 * RISE);
    if (inUp) out.push(base + Math.min(7, Math.floor(z / TREAD) + 1) * RISE);
    if (inDown) out.push(base + 8 * RISE + Math.min(7, Math.floor((RUN - z) / TREAD) + 1) * RISE);
  }
  return out;
}

const _surfaces = [];
export const STEP_UP = 0.45;

/**
 * Piso sob os pés de quem está na altura y: a superfície mais alta que dá para alcançar (até um degrau
 * acima). Com y, a escada em U funciona com andares empilhados no mesmo (x, z).
 */
export function stairFloorAt(x, z, y) {
  const list = stairSurfaces(x, z, _surfaces);
  let best = -Infinity, lowest = Infinity;
  for (const h of list) {
    if (h <= y + STEP_UP && h > best) best = h;
    if (h < lowest) lowest = h;
  }
  if (best > -Infinity) return best;
  if (lowest < Infinity) return lowest;
  return Math.max(0, Math.floor((y + STEP_UP) / FLOOR_HEIGHT) * FLOOR_HEIGHT);
}

/** Andar (0, 1 ou 2) de quem está na altura y. */
export const stairLevel = y => Math.max(0, Math.min(STAIR_LEVELS - 1, Math.round(y / FLOOR_HEIGHT)));

/**
 * Paredes da escadaria [x0, z0, x1, z1, y0, y1]: só barram quem está na faixa de altura delas (o
 * corredor do térreo não existe nos andares de cima; o fechamento sob o lance só existe embaixo).
 */
export const STAIR_WALLS = Object.freeze([
  [-0.15, -1.65, 0, 3.25, 0, 9],                          // parede externa da esquerda
  [1.05, 0, 1.19, RUN, 0, 9],                             // parede entre os lances
  [-0.15, 3.1, 2.39, 3.25, 0, 9],                         // frente (janelas dos meios-patamares)
  [-0.15, -1.65, 4.14, -1.5, 0, 9],                       // fundo dos patamares (portas 2 e 4)
  [2.24, -1.5, 2.39, 3.25, 2.75, 9],                      // direita, nos andares (porta 3 no 1º)
  [2.24, 0, 2.39, 3.25, 0, 2.75],                         // direita, no térreo (corredor | sob a escada)
  [3.99, -1.5, 4.14, 3.25, 0, 2.75],                      // corredor: parede da porta do apto 1
  [2.39, 3.1, 4.14, 3.25, 0, 2.75],                       // corredor: frente com a porta de alumínio
  [1.19, 0, 2.24, 0.1, 0, 1.35],                          // fechamento sob o lance (térreo)
  [0, 0, 1.05, 0.12, 2 * FLOOR_HEIGHT - 0.2, 9],          // último andar: parede sobre o vão do lance
].map(w => Object.freeze(w)));

/** A parede vale para quem está em y (corpo de y + 0,05 a y + 1,75)? */
export const wallAt = (w, y) => y + 1.75 > w[4] && y + 0.05 < w[5];

/** Teto sobre (x, z) para quem está em y (a câmera em 3ª pessoa não passa dele). */
export function stairCeilingAt(x, z, y) {
  const S = STAIRS;
  if (inBox(S.corridor, x, z) && y < 1) return S.ceiling;
  const level = stairLevel(y);
  if (level === STAIR_LEVELS - 1) return S.top;
  return (level + 1) * FLOOR_HEIGHT - 0.2;
}

// ---------------------------------------------------------------------- apartamento 4
/**
 * Apartamento 4 (planta de 8,4 × 7,9 m, pé-direito 2,6 m). A porta de entrada fica no fundo (z = 0),
 * vinda do patamar, e dá num hall que leva à sala, ao banheiro e ao quarto; a frente (z = 7,9) tem as
 * janelas de veneziana da sala e do quarto. Simples, sem luxo: piso cerâmico, paredes pintadas.
 *
 *   z 7,9 ┌──────── janela ───────────┬──── janela ──────┐
 *         │  SALA                     │  QUARTO          │
 *         │  sofá, rack com TV,       │  cama, criados,  │
 *         │  mesa de centro, estante  │  escrivaninha    │
 *   z 3,5 ├─ serviço ─┬─ balcão ┐     │  guarda-roupa    │
 *         │ tanque,   ⌐ COZINHA │ hall⌐──────────────────┤ z 2,5
 *         │ máquina   │ pia,    │     ⌐  BANHEIRO        │
 *         │           │ fogão   │     │  box, vaso, pia  │
 *   z 0   └───────────┴─────────┴─▭───┴──────────────────┘
 *         x 0       1,6       4,3   5,42               8,4
 */
export const APARTMENT = Object.freeze({
  width: 8.4,
  depth: 7.9,
  height: 2.6,
  wall: 0.15,
  partition: 0.12,
  service: Object.freeze({ x0: 0, x1: 1.6, z0: 0, z1: 3.4 }),
  kitchen: Object.freeze({ x0: 1.72, x1: 4.3, z0: 0, z1: 3.4 }),
  hall: Object.freeze({ x0: 4.42, x1: 5.42, z0: 0, z1: 3.52 }),
  bath: Object.freeze({ x0: 5.54, x1: 8.4, z0: 0, z1: 2.5 }),
  living: Object.freeze({ x0: 0, x1: 5.42, z0: 3.52, z1: 7.9 }),
  bedroom: Object.freeze({ x0: 5.54, x1: 8.4, z0: 2.62, z1: 7.9 }),
  /** Porta de entrada (parede do fundo) e vãos das portas internas. */
  entry: Object.freeze({ x0: 4.47, x1: 5.37 }),
  serviceDoor: Object.freeze({ z0: 2.3, z1: 3.1 }),     // divisória x = 1,6 (cozinha | serviço)
  bathDoor: Object.freeze({ z0: 1.4, z1: 2.2 }),        // divisória x = 5,42 (hall | banheiro)
  bedroomDoor: Object.freeze({ z0: 2.7, z1: 3.5 }),     // divisória x = 5,42 (hall | quarto)
  /** Balcão americano entre a cozinha e a sala (a passagem fica entre ele e o hall). */
  counter: Object.freeze({ x0: 1.72, x1: 3.2, z0: 3.28, z1: 3.64, height: 1.05 }),
  windows: Object.freeze({
    living: Object.freeze({ x0: 1.6, x1: 3.6 }),        // frente
    bedroom: Object.freeze({ x0: 6.4, x1: 7.9 }),       // frente
    kitchen: Object.freeze({ x0: 2.6, x1: 3.5 }),       // fundo, sobre a pia
    service: Object.freeze({ z0: 0.5, z1: 1.5 }),       // lateral esquerda
    bath: Object.freeze({ z0: 0.35, z1: 0.95 }),        // lateral direita (no box)
  }),
});

/** Onde o jogador aparece ao entrar (junto à porta, de frente para a sala). */
export const APARTMENT_SPAWN = Object.freeze({ x: 4.92, y: 0, z: 0.8, h: 0 });
/** Junto à porta de entrada, por dentro: SAIR. */
export const APARTMENT_EXIT_ZONE = Object.freeze({ x0: 4.42, x1: 5.42, z0: 0, z1: 1.3 });

/** Paredes do apartamento [x0, z0, x1, z1] (externas e divisórias, com os vãos das portas internas). */
export function apartmentWalls() {
  const A = APARTMENT, W = A.wall, P = A.partition, E = A.entry, D = A.depth;
  return [
    [-W, -W, 0, D + W],                                // lateral esquerda
    [A.width, -W, A.width + W, D + W],                 // lateral direita
    [-W, D, A.width + W, D + W],                       // frente
    [-W, -W, E.x0, 0], [E.x1, -W, A.width + W, 0],     // fundo
    [E.x0, -W, E.x1, -0.02],                           // porta de entrada (fechada: sai-se pelo SAIR)
    [1.6, 0, 1.6 + P, A.serviceDoor.z0], [1.6, A.serviceDoor.z1, 1.6 + P, 3.4],
    [0, 3.4, 1.6 + P, 3.4 + P],                        // serviço | sala
    [4.3, 0, 4.3 + P, 3.4],                            // cozinha | hall
    [5.42, 0, 5.42 + P, A.bathDoor.z0], [5.42, A.bathDoor.z1, 5.42 + P, A.bedroomDoor.z0],
    [5.42, A.bedroomDoor.z1, 5.42 + P, D],             // hall e sala | banheiro e quarto
    [5.42 + P, 2.5, A.width, 2.5 + P],                 // banheiro | quarto
  ];
}

/**
 * Móveis sólidos [x0, z0, x1, z1] (o jogador contorna; tapetes, quadros e luminárias não contam).
 * Ficam aqui para os testes garantirem que dá para andar por todos os cômodos.
 */
export const APARTMENT_FURNITURE = Object.freeze({
  sofa: [0.05, 4.6, 0.95, 6.8],
  coffeeTable: [1.5, 5.25, 2.1, 6.15],
  rack: [4.98, 4.8, 5.42, 6.6],
  shelf: [3.95, 7.52, 5.35, 7.9],
  plant: [0.1, 7.45, 0.5, 7.85],
  fridge: [1.74, 0, 2.44, 0.72],
  sinkCounter: [2.44, 0, 3.74, 0.62],
  stove: [3.74, 0, 4.3, 0.62],
  kitchenTable: [3.55, 1.45, 4.3, 2.2],
  counter: [1.72, 3.28, 3.2, 3.64],
  tank: [0, 0.2, 0.62, 0.8],
  washer: [0, 1.0, 0.64, 1.64],
  shower: [7.35, 0, 8.4, 1.1],
  toilet: [6.2, 0, 6.62, 0.7],
  bathSink: [7.92, 1.35, 8.4, 2.15],
  wardrobe: [6.4, 2.62, 8.4, 3.22],
  bed: [6.5, 4.4, 8.4, 5.8],
  nightstandA: [7.95, 3.9, 8.4, 4.35],
  nightstandB: [7.95, 5.85, 8.4, 6.3],
  desk: [5.6, 7.3, 6.95, 7.9],
});

/** Cadeiras e o botijão de gás (círculos [x, z, raio]). */
export const APARTMENT_CIRCLES = Object.freeze([
  [3.3, 1.82, 0.2], [3.92, 2.45, 0.2],     // cadeiras da mesa da cozinha
  [6.25, 6.85, 0.3],                       // cadeira da escrivaninha
  [0.24, 3.14, 0.2],                       // botijão de gás (canto da área de serviço)
]);

/**
 * Folhas das portas internas, abertas a 90° para dentro do cômodo e encostadas no lado da dobradiça
 * ([x0, z0, x1, z1]; a passagem que sobra tem 0,76 m).
 */
export const APARTMENT_DOOR_LEAVES = Object.freeze({
  service: Object.freeze([0.8, 3.065, 1.6, 3.1]),       // dobradiça em (1,6; 3,1), abre para a área de serviço
  bath: Object.freeze([5.54, 2.165, 6.34, 2.2]),        // dobradiça em (5,54; 2,2), abre para o banheiro
  bedroom: Object.freeze([5.54, 2.7, 6.34, 2.735]),     // dobradiça em (5,54; 2,7), abre para o quarto
});

/** Teto do apartamento (câmera em 3ª pessoa). */
export const APARTMENT_CEILING = APARTMENT.height;
