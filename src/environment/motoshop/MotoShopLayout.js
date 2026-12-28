/**
 * Loja de motos GARAGEM 2T (uma em cada cidade com concessionária, longe dela): medidas do terreno, do galpão e dos
 * lugares de exposição, e consultas geométricas (sem Three.js).
 *
 * Um galpão de tijolo com portas de vidro, piso de cimento e os 5 modelos do catálogo em discos giratórios, um de cada;
 * na frente, sob a marquise, duas motos nos cavaletes viradas para a rua. As motos estão sempre à venda, pelo preço de
 * tabela (server/src/main/resources/catalog.json, motorcycles).
 *
 * Referencial igual ao da concessionária e das garagens: origem na frente do lote, junto à calçada; u ao longo da rua; v para
 * a rua (+) e para o fundo (-). Os lugares saíram de tools/achar_lojas_motos.mjs.
 */
// (o lugar — x, z, rotation, street, sidewalk — é o da loja do mapa atual: placeMotoShop, chamado por maps/citySites.js; aqui, o de Salto)
export const MOTO_SHOP_LAYOUT = Object.seal({
  map: 'salto',
  x: 1222.947,
  z: -1000.514,
  rotation: -0.6508,
  street: 'Rua Paulo Cezar Santos',
  sidewalk: 2.6,
  name: 'GARAGEM 2T',
  footprint: Object.freeze({ u0: -12.3, u1: 12.3, v0: -24.5, v1: 0.4 }),
  lot: Object.freeze({ u0: -12, u1: 12, v0: -24, v1: 0.4 }),
  building: Object.freeze({ u0: -10.5, u1: 10.5, v0: -23, v1: -7.5, height: 5, wall: 0.3 }),
  door: Object.freeze({ u0: -1.6, u1: 1.6, height: 2.9 }),
  /** Balcão do vendedor, no fundo, e onde ele fica. */
  desk: Object.freeze({ u0: -2, u1: 2, v0: -20.6, v1: -19.8 }),
  seller: Object.freeze({ u: 0, v: -21.5 }),
});

export const MOTO_FLOOR_Y = 0.04;
/** Altura dos discos giratórios do salão. */
export const MOTO_STAND_Y = 0.2;
export const MOTO_STAND_RADIUS = 1.45;

/** Exposição: índice do modelo no catálogo, lugar, para onde a moto aponta (0 = para a rua) e se está num disco do salão. */
export const MOTO_SPOTS = Object.freeze([
  Object.freeze({ model: 0, u: -7.6, v: -11.2, yaw: 0.9, inside: true }),
  Object.freeze({ model: 1, u: 7.6, v: -11.2, yaw: -0.9, inside: true }),
  Object.freeze({ model: 2, u: -7.6, v: -15.6, yaw: 1.2, inside: true }),
  Object.freeze({ model: 3, u: 7.6, v: -15.6, yaw: -1.2, inside: true }),
  Object.freeze({ model: 4, u: -7.2, v: -20.2, yaw: 1.4, inside: true }),
  Object.freeze({ model: 1, u: -6.2, v: -3.4, yaw: 0.75, inside: false }),
  Object.freeze({ model: 2, u: 6.2, v: -3.4, yaw: -0.75, inside: false }),
]);

let COS = Math.cos(MOTO_SHOP_LAYOUT.rotation), SIN = Math.sin(MOTO_SHOP_LAYOUT.rotation);

/** Muda a loja de lugar: { x, z, rotation, street, sidewalk, map } (cada cidade tem a sua; ver maps/citySites.js). */
export function placeMotoShop(site) {
  Object.assign(MOTO_SHOP_LAYOUT, site);
  COS = Math.cos(site.rotation), SIN = Math.sin(site.rotation);
}

export function motoShopWorldPoint(u, v) {
  const L = MOTO_SHOP_LAYOUT;
  return { x: L.x + u * COS + v * SIN, z: L.z - u * SIN + v * COS };
}

export function motoShopToLocal(x, z) {
  const dx = x - MOTO_SHOP_LAYOUT.x, dz = z - MOTO_SHOP_LAYOUT.z;
  return { u: dx * COS - dz * SIN, v: dx * SIN + dz * COS };
}

export function motoShopHeading(du, dv) {
  return Math.atan2(du * COS + dv * SIN, -du * SIN + dv * COS);
}

/** Rumo da moto exposta. */
export function motoSpotHeading(spot) {
  return motoShopHeading(Math.sin(spot.yaw), Math.cos(spot.yaw));
}

export function motoShopRect(u0, v0, u1, v1) {
  const c = motoShopWorldPoint((u0 + u1) / 2, (v0 + v1) / 2);
  return [c.x, c.z, COS, -SIN, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
}

const near = (x, z) => Math.abs(x - MOTO_SHOP_LAYOUT.x) < 60 && Math.abs(z - MOTO_SHOP_LAYOUT.z) < 60;
const inRect = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;

/**
 * Terreno da loja: nem construção nem árvore. Um lote (rect, o retângulo girado dele) só sai se entra de fato no terreno:
 * os vizinhos encostados ficam.
 */
export function motoShopBlocks(x, z, margin = 0, rect = null) {
  if (!near(x, z)) return false;
  const F = MOTO_SHOP_LAYOUT.footprint;
  if (rect) return overlap(motoShopRect(F.u0, F.v0, F.u1, F.v1), rect);
  const { u, v } = motoShopToLocal(x, z);
  return inRect(F, u, v, margin);
}

/** Dois retângulos girados [x, z, cos, sin, meia largura, meia profundidade] se sobrepõem (mais de 0,2 m)? */
function overlap(A, B) {
  for (const [ax, az] of [[A[2], A[3]], [-A[3], A[2]], [B[2], B[3]], [-B[3], B[2]]]) {
    const reach = R => Math.abs((R[2] * ax + R[3] * az) * R[4]) + Math.abs((-R[3] * ax + R[2] * az) * R[5]);
    if (Math.abs((A[0] - B[0]) * ax + (A[1] - B[1]) * az) >= reach(A) + reach(B) - 0.2) return false;
  }
  return true;
}

/** Altura do piso em (x, z), ou null fora do terreno. */
export function motoShopFloorAt(x, z) {
  if (!near(x, z)) return null;
  const { u, v } = motoShopToLocal(x, z);
  return inRect(MOTO_SHOP_LAYOUT.lot, u, v) ? MOTO_FLOOR_Y : null;
}

/** A pé, diante do balcão? */
export function atMotoShopDesk(x, z) {
  if (!near(x, z)) return false;
  const { u, v } = motoShopToLocal(x, z), D = MOTO_SHOP_LAYOUT.desk;
  return u > D.u0 - 1.2 && u < D.u1 + 1.2 && v > D.v1 && v < D.v1 + 2.6;
}

/** Moto exposta ao alcance de quem está a pé (olhar de perto e comprar por ela): a vaga, ou null. */
export function motoSpotNear(x, z) {
  if (!near(x, z)) return null;
  const { u, v } = motoShopToLocal(x, z);
  let best = null, bd = MOTO_STAND_RADIUS + 1.3;
  for (const s of MOTO_SPOTS) { const d = Math.hypot(s.u - u, s.v - v); if (d < bd) best = s, bd = d; }
  return best;
}

/** Paredes, balcão e discos como retângulos (u0, v0, u1, v1) do terreno; a frente de vidro tem o vão da porta. */
export function motoShopSolids() {
  const B = MOTO_SHOP_LAYOUT.building, W = B.wall, Dr = MOTO_SHOP_LAYOUT.door, D = MOTO_SHOP_LAYOUT.desk;
  return [
    [B.u0, B.v0, B.u1, B.v0 + W], [B.u0, B.v0, B.u0 + W, B.v1], [B.u1 - W, B.v0, B.u1, B.v1],
    [B.u0, B.v1 - W, Dr.u0, B.v1], [Dr.u1, B.v1 - W, B.u1, B.v1],
    [D.u0, D.v0, D.u1, D.v1],
  ];
}
