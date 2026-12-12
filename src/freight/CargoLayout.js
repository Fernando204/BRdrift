import { seededRandom } from '../utils/MathUtils.js';

/**
 * Onde cada peça da carga fica na carroceria da carreta (puro, sem Three.js: os testes conferem as medidas).
 *
 * Referencial: o da carreta (origem no pino-rei, no chão; z para a frente, negativo para trás; x para o lado; y para cima).
 * `deck` = { y: altura do piso, z0: início (mais perto do cavalo), z1: fim (traseira), half: meia largura útil }.
 * A carga ocupa duas baias em fila (cada uma de ~4,8 m: a medida das toras e vigas), com um vão entre elas.
 * 1 peça = 1 t, então são MAX_PIECES peças para a carga cheia. A ordem das peças é a da pilha: de baixo para cima
 * (camada por camada, as duas baias juntas); descarregar tira as últimas (as de cima), carregar põe as primeiras.
 */
export const MAX_PIECES = 28;
export const BAY_GAP = 0.22;

/** Variantes: forma da pilha em cada baia (peças por camada, de baixo para cima) e medidas de cada peça. */
export const VARIANTS = {
  // toras: empilhadas em pirâmide, deitadas no sentido do comprimento
  toras: { rows: [5, 4, 3, 2], shape: 'cylinder', d: 0.44, len: 4.7, hex: true, stakes: true },
  // madeira serrada: pacotes de tábuas empilhados em colunas de 2
  serrada: { rows: [2, 2, 2, 2, 2, 2, 2], shape: 'box', w: 1.06, h: 0.42, len: 4.7, stakes: true },
  // vigas em I deitadas: 7 por camada, 2 camadas, sobre caibros
  vigas: { rows: [7, 7], shape: 'beam', w: 0.3, h: 0.3, len: 4.7, dunnage: true },
  // feixes de barras de aço (vergalhão): pirâmide de feixes redondos
  barras: { rows: [5, 4, 3, 2], shape: 'bundle', d: 0.4, len: 4.7, hex: true, stakes: true },
};

export function bayLength(deck) {
  return (deck.z0 - deck.z1 - BAY_GAP) / 2;
}

/** Centro (z) de cada baia: a da frente e a de trás. */
export function bayCenters(deck) {
  const L = bayLength(deck);
  return [deck.z0 - L / 2, deck.z0 - L - BAY_GAP - L / 2];
}

/**
 * Lista das MAX_PIECES peças: [{ x, y, z, yaw, scale, bay, layer, kind }], y = centro da peça.
 * `seed` só varia as folgas (cada carga é um pouco diferente da outra), sem sair da baia.
 */
export function layoutPieces(variant, deck, seed = 1) {
  const V = VARIANTS[variant], rand = seededRandom(seed * 2654435761 + 7), centers = bayCenters(deck), out = [];
  const cell = V.shape === 'cylinder' || V.shape === 'bundle' ? V.d : V.w;
  const rowH = V.hex ? cell * 0.866 : V.shape === 'box' ? V.h : V.h;
  const perBay = V.rows.reduce((a, b) => a + b, 0);
  for (let layer = 0; layer < V.rows.length; layer++) {
    for (let bay = 0; bay < 2; bay++) {
      const n = V.rows[layer], width = n * cell;
      for (let i = 0; i < n; i++) {
        const jitter = V.shape === 'cylinder' || V.shape === 'bundle' ? (rand() - 0.5) * 0.008 : 0;
        const x = -width / 2 + cell * (i + 0.5);
        const base = deck.y + (V.dunnage ? 0.14 : 0) + (V.shape === 'cylinder' || V.shape === 'bundle' ? cell / 2 : V.h / 2);
        out.push({
          x: x + jitter, y: base + layer * rowH, z: centers[bay] + (rand() - 0.5) * 0.12, yaw: (rand() - 0.5) * 0.02,
          scale: V.shape === 'cylinder' ? 0.9 + rand() * 0.1 : 1, bay, layer, kind: variant,
        });
      }
    }
  }
  if (perBay * 2 !== MAX_PIECES) throw new Error(`variante ${variant}: ${perBay * 2} peças (precisa ${MAX_PIECES})`);
  return out;
}

/** Caixa (meias medidas em x e z) de uma peça: para os testes de "não sai da carroceria". */
export function pieceHalf(variant) {
  const V = VARIANTS[variant];
  return { x: (V.shape === 'cylinder' || V.shape === 'bundle' ? V.d : V.w) / 2, z: V.len / 2 };
}

/** Postes laterais (cavaletes) que seguram toras/barras/madeira: [{ x, z }] nas pontas de cada baia. */
export function stakePositions(deck) {
  const L = bayLength(deck), centers = bayCenters(deck), out = [];
  for (const c of centers) for (const dz of [-L / 2 + 0.12, L / 2 - 0.12]) for (const x of [-deck.half - 0.04, deck.half + 0.04]) out.push({ x, z: c + dz });
  return out;
}
