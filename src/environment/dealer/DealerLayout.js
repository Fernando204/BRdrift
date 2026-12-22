/**
 * Concessionária DRIFT BR MOTORS (Salto de Pirapora, Rua Belarmino Cerqueira César, perto da oficina):
 * medidas do terreno, do salão e das vagas de exposição, e consultas geométricas (sem Three.js).
 *
 * Um salão envidraçado com 4 carros em plataformas giratórias e o balcão do vendedor no fundo, e mais 2
 * carros expostos no pátio, de frente para a rua. A vitrine (os 6 carros) vem do servidor e muda a cada
 * dia do jogo (ver server DealerService); aqui só ficam o lugar e o prédio.
 *
 * Referencial igual ao da oficina e das garagens: origem na frente do lote, junto à calçada; u ao longo da
 * rua; v para a rua (+) e para o fundo (-). O lugar foi escolhido pelo mesmo critério das garagens (ver
 * test/Garage.test.js): nada de rua, calçada, posto ou outro extra no terreno.
 */
// (o lugar — x, z, rotation, street, sidewalk — é o da loja do mapa atual: placeDealer, chamado por maps/citySites.js; aqui, o de Salto)
export const DEALER_LAYOUT = Object.seal({
  map: 'salto',
  x: 469.935,
  z: 78.211,
  rotation: -1.76017,
  street: 'Rua Belarmino Cerqueira César',
  sidewalk: 3.2,
  name: 'DRIFT BR MOTORS',
  footprint: Object.freeze({ u0: -17.3, u1: 17.3, v0: -32.5, v1: 0.4 }),
  lot: Object.freeze({ u0: -17, u1: 17, v0: -32, v1: 0.4 }),
  /** Salão (paredes de 0,25 m; a frente é de vidro, com a porta no meio). */
  building: Object.freeze({ u0: -15, u1: 15, v0: -30.5, v1: -11, height: 6.4, wall: 0.25 }),
  door: Object.freeze({ u0: -1.7, u1: 1.7, height: 2.8 }),
  /** Balcão do vendedor (de frente para a porta) e onde o vendedor fica. */
  desk: Object.freeze({ u0: -2.4, u1: 2.4, v0: -25.6, v1: -24.6 }),
  seller: Object.freeze({ u: 0, v: -26.6 }),
});

export const DEALER_FLOOR_Y = 0.04;
/** Altura das plataformas giratórias do salão (o piso dos carros expostos dentro). */
export const TURNTABLE_Y = 0.16;

/**
 * Vagas da vitrine (na ordem do servidor: slot 0, 1...): u, v do centro do carro, para onde ele aponta
 * (ângulo no terreno: 0 = de frente para a rua) e se fica numa plataforma do salão.
 */
export const DEALER_SPOTS = Object.freeze([
  Object.freeze({ u: -10.6, v: -5.6, yaw: 0.55, inside: false }),
  Object.freeze({ u: 10.6, v: -5.6, yaw: -0.55, inside: false }),
  Object.freeze({ u: -8.6, v: -16.4, yaw: 0.8, inside: true }),
  Object.freeze({ u: 8.6, v: -16.4, yaw: -0.8, inside: true }),
  Object.freeze({ u: -8.8, v: -25.2, yaw: 2.3, inside: true }),
  Object.freeze({ u: 8.8, v: -25.2, yaw: -2.3, inside: true }),
]);

/**
 * Vagas dos carros FIXOS da vitrine (catalog.json, dealer.permanent: o caminhão), que vêm depois das sorteadas
 * (slot = número de vagas sorteadas + índice aqui). O cavalo mecânico fica no pátio, paralelo à rua, entre as duas
 * bases (u e v são a origem do modelo, o centro de gravidade, 0,5 m atrás do meio do cavalo). half é a caixa que ele
 * ocupa (meia largura, meio comprimento) e base a placa de asfalto desenhada embaixo. A carreta não fica exposta.
 */
export const DEALER_FIXED_SPOTS = Object.freeze([
  Object.freeze({ u: -0.5, v: -2.4, yaw: Math.PI / 2, inside: false, fixed: true, half: Object.freeze([1.35, 3.5]), base: Object.freeze({ u0: -4.8, u1: 4.8, v0: -4.4, v1: -0.4 }) }),
]);

/** Todas as vagas na ordem do servidor: as sorteadas e depois as fixas. */
export const ALL_DEALER_SPOTS = Object.freeze([...DEALER_SPOTS, ...DEALER_FIXED_SPOTS]);

/** Raio das plataformas giratórias e das bases do pátio. */
export const SPOT_RADIUS = 3.05;

let COS = Math.cos(DEALER_LAYOUT.rotation), SIN = Math.sin(DEALER_LAYOUT.rotation);

/** Muda a concessionária de lugar: { x, z, rotation, street, sidewalk } (cada cidade tem a sua; ver maps/citySites.js). */
export function placeDealer(site) {
  Object.assign(DEALER_LAYOUT, site);
  COS = Math.cos(site.rotation), SIN = Math.sin(site.rotation);
}

export function dealerWorldPoint(u, v) {
  const L = DEALER_LAYOUT;
  return { x: L.x + u * COS + v * SIN, z: L.z - u * SIN + v * COS };
}

export function dealerToLocal(x, z) {
  const dx = x - DEALER_LAYOUT.x, dz = z - DEALER_LAYOUT.z;
  return { u: dx * COS - dz * SIN, v: dx * SIN + dz * COS };
}

export function dealerHeading(du, dv) {
  return Math.atan2(du * COS + dv * SIN, -du * SIN + dv * COS);
}

/** Rumo do carro exposto na vaga (yaw: ângulo no terreno, 0 = de frente para a rua). */
export function spotHeading(spot) {
  return dealerHeading(Math.sin(spot.yaw), Math.cos(spot.yaw));
}

export function dealerRect(u0, v0, u1, v1) {
  const c = dealerWorldPoint((u0 + u1) / 2, (v0 + v1) / 2);
  return [c.x, c.z, COS, -SIN, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
}

const near = (x, z) => Math.abs(x - DEALER_LAYOUT.x) < 70 && Math.abs(z - DEALER_LAYOUT.z) < 70;
const inRect = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;

export function dealerBlocks(x, z, margin = 0) {
  if (!near(x, z)) return false;
  const { u, v } = dealerToLocal(x, z);
  return inRect(DEALER_LAYOUT.footprint, u, v, margin);
}

/** Altura do piso em (x, z), ou null fora do terreno. */
export function dealerFloorAt(x, z) {
  if (!near(x, z)) return null;
  const { u, v } = dealerToLocal(x, z);
  return inRect(DEALER_LAYOUT.lot, u, v) ? DEALER_FLOOR_Y : null;
}

/** A pé, diante do balcão (do lado do cliente)? É quando aparece FALAR COM O VENDEDOR. */
export function atDealerDesk(x, z) {
  if (!near(x, z)) return false;
  const { u, v } = dealerToLocal(x, z), D = DEALER_LAYOUT.desk;
  return u > D.u0 - 1.2 && u < D.u1 + 1.2 && v > D.v1 && v < D.v1 + 2.6;
}

/**
 * Paredes, balcão e carros expostos como retângulos (u0, v0, u1, v1) do terreno. A frente de vidro tem o
 * vão da porta: a pé dá para entrar no salão (de carro não: a porta é estreita).
 */
export function dealerSolids() {
  const B = DEALER_LAYOUT.building, W = B.wall, Dr = DEALER_LAYOUT.door, D = DEALER_LAYOUT.desk;
  return [
    [B.u0, B.v0, B.u1, B.v0 + W],                 // fundos
    [B.u0, B.v0, B.u0 + W, B.v1],                 // lateral esquerda
    [B.u1 - W, B.v0, B.u1, B.v1],                 // lateral direita
    [B.u0, B.v1 - W, Dr.u0, B.v1],                // vidro da frente, à esquerda da porta
    [Dr.u1, B.v1 - W, B.u1, B.v1],                // vidro da frente, à direita da porta
    [D.u0, D.v0, D.u1, D.v1],                     // balcão
  ];
}

/** Carro exposto como obstáculo girado ([x, z, cos, sin, meia largura, meia profundidade] do CityMap). */
export function spotRect(spot, half = spot.half || [1.0, 2.3]) {
  const c = dealerWorldPoint(spot.u, spot.v), h = spotHeading(spot);
  return [c.x, c.z, Math.cos(h), -Math.sin(h), half[0], half[1]];
}
