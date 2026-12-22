/**
 * Astral Night Club: medidas, referenciais e consultas geométricas compartilhadas pelos módulos da boate
 * (exterior, estacionamento, interior, interação). Nada aqui depende do Three.js: os testes usam direto.
 *
 * Referencial do terreno (exterior): origem na frente do terreno, junto à calçada da Rua Sorocaba
 * (a rua que sai da cidade para a SLR-403, sentido Sorocaba). u corre ao longo da rua; v aponta para a
 * rua (+) e para o fundo do terreno (-). O grupo 3D da boate usa rotation.y = rotation, então o (x, z)
 * local do grupo é exatamente (u, v).
 */
// (o lugar — x, z, rotation, street — é o da boate do mapa atual: placeClub, chamado por maps/citySites.js; aqui, o de Salto)
export const CLUB_LAYOUT = Object.seal({
  x: 232.625,     // recuado 2 m em 2026-12 (calçadas mais largas: a frente fica no fim da calçada)
  z: -992.746,
  rotation: 0.509,
  street: 'Rua Sorocaba',
  sidewalk: 3,
  /** Terreno inteiro: casas e árvores geradas pelo mapa não entram aqui. */
  footprint: Object.freeze({ u0: -18.5, u1: 18.5, v0: -40, v1: 0.5 }),
  /** Piso pavimentado: pátio de manobra, vagas e calçada da fachada. */
  lot: Object.freeze({ u0: -17.5, u1: 17.5, v0: -17, v1: 0.5 }),
  /** Calçada elevada em frente à fachada (de ponta a ponta do terreno). */
  walk: Object.freeze({ v0: -17, v1: -14.4 }),
  building: Object.freeze({ u0: -16, u1: 16, v0: -38.5, v1: -17, height: 7.6 }),
  /** Bloco central da fachada (mais alto, com o letreiro). */
  portal: Object.freeze({ u0: -8.5, u1: 8.5, height: 10.4 }),
  door: Object.freeze({ u: 0, v: -17, width: 2.4, height: 2.75 }),
});

export const CLUB_LOT_Y = 0.03;   // piso do estacionamento (igual ao dos postos)
export const CLUB_WALK_Y = 0.12;  // calçada da fachada

/** Vagas: 5 de cada lado da faixa de pedestres central, de frente para a fachada. */
export const BAY = Object.freeze({ width: 2.7, v0: -14.4, v1: -9.4, firstU: 3.85, perSide: 5 });
export const CLUB_BAYS = Object.freeze(
  [-1, 1].flatMap(side => Array.from({ length: BAY.perSide }, (_, i) => Object.freeze({
    index: (side < 0 ? 0 : BAY.perSide) + i,
    side,
    slot: i,
    u: side * (BAY.firstU + i * BAY.width),
    v: (BAY.v0 + BAY.v1) / 2,
  }))),
);

/** Onde o jogador precisa estar (a pé) para aparecer o botão ENTRAR: na calçada, em frente à porta. */
export const EXTERIOR_DOOR_ZONE = Object.freeze({ u0: -2.4, u1: 2.4, v0: -17, v1: -13.4 });

let COS = Math.cos(CLUB_LAYOUT.rotation), SIN = Math.sin(CLUB_LAYOUT.rotation);

/** Ponto do terreno (u, v) no mundo. */
export function clubWorldPoint(u, v) {
  return { x: CLUB_LAYOUT.x + u * COS + v * SIN, z: CLUB_LAYOUT.z - u * SIN + v * COS };
}

/** Ponto do mundo no referencial do terreno. */
export function clubToLocal(x, z) {
  const dx = x - CLUB_LAYOUT.x, dz = z - CLUB_LAYOUT.z;
  return { u: dx * COS - dz * SIN, v: dx * SIN + dz * COS };
}

/** Rumo no mundo (como o do carro e o do jogador) de uma direção (du, dv) do terreno. */
export function clubHeading(du, dv) {
  return Math.atan2(du * COS + dv * SIN, -du * SIN + dv * COS);
}

/** Rumo de quem olha da rua para a fachada. */
export let CLUB_HEADING_TO_BUILDING = clubHeading(0, -1);

/** Muda a boate de lugar: { x, z, rotation, street, sidewalk } (cada cidade tem a sua; ver maps/citySites.js). */
export function placeClub(site) {
  Object.assign(CLUB_LAYOUT, site);
  COS = Math.cos(site.rotation), SIN = Math.sin(site.rotation);
  CLUB_HEADING_TO_BUILDING = clubHeading(0, -1);
}

/**
 * Obstáculo retangular no formato do CityMap ([x, z, cos, sin, meia largura, meia profundidade])
 * a partir de um retângulo do terreno. O eixo "largura" do obstáculo é o u do terreno.
 */
export function clubRect(u0, v0, u1, v1) {
  const c = clubWorldPoint((u0 + u1) / 2, (v0 + v1) / 2);
  return [c.x, c.z, COS, -SIN, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
}

const inRect = (r, u, v, m) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;
const near = (x, z) => Math.abs(x - CLUB_LAYOUT.x) < 70 && Math.abs(z - CLUB_LAYOUT.z) < 70;

/** Ponto (com margem) sobre o piso pavimentado. */
export function clubLotAt(x, z, margin = 0) {
  if (!near(x, z)) return false;
  const { u, v } = clubToLocal(x, z);
  return inRect(CLUB_LAYOUT.lot, u, v, margin);
}

/** Terreno inteiro com margem: casas e árvores genéricas não podem ficar aqui. */
export function clubBlocks(x, z, margin = 0) {
  if (!near(x, z)) return false;
  const { u, v } = clubToLocal(x, z);
  return inRect(CLUB_LAYOUT.footprint, u, v, margin);
}

/** Altura do piso da boate em (x, z), ou null fora do terreno pavimentado. */
export function clubFloorAt(x, z) {
  if (!near(x, z)) return null;
  const { u, v } = clubToLocal(x, z), lot = CLUB_LAYOUT.lot, walk = CLUB_LAYOUT.walk;
  if (!inRect(lot, u, v, 0)) return null;
  return v < walk.v1 ? CLUB_WALK_Y : CLUB_LOT_Y;
}

/** O jogador a pé (posição no mundo) está diante da porta, do lado de fora? */
export function atExteriorDoor(x, z, y = 0) {
  if (!near(x, z) || y > 1.2) return false;
  const { u, v } = clubToLocal(x, z);
  return inRect(EXTERIOR_DOOR_ZONE, u, v, 0);
}

/**
 * Empurra um círculo (carro ou pessoa) para fora de um retângulo girado no formato do CityMap.
 * Mesma resposta de CityMap.collideBody (rebate a velocidade só se estiver indo contra o obstáculo).
 */
export function pushOutOfRect(body, o, R) {
  const dx = body.x - o[0], dz = body.z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
  if (Math.abs(lx) > o[4] + R || Math.abs(lz) > o[5] + R) return false;
  const cx = Math.max(-o[4], Math.min(o[4], lx)), cz = Math.max(-o[5], Math.min(o[5], lz));
  let ex = lx - cx, ez = lz - cz, pen;
  const dd = Math.hypot(ex, ez);
  if (dd > 1e-4) {
    if (dd >= R) return false;
    ex /= dd, ez /= dd, pen = R - dd;
  } else {
    const px = o[4] - Math.abs(lx), pz = o[5] - Math.abs(lz);
    if (px < pz) ex = Math.sign(lx) || 1, ez = 0, pen = px + R;
    else ex = 0, ez = Math.sign(lz) || 1, pen = pz + R;
  }
  const nx = ex * o[2] - ez * o[3], nz = ex * o[3] + ez * o[2];
  body.x += nx * pen;
  body.z += nz * pen;
  const vn = (body.vx || 0) * nx + (body.vz || 0) * nz;
  if (vn < 0) {
    body.vx = (body.vx - 1.3 * vn * nx) * 0.8;
    body.vz = (body.vz - 1.3 * vn * nz) * 0.8;
    if (body.r !== undefined) body.r *= 0.6;
  }
  return true;
}

// ---------------------------------------------------------------------- interior (cenário próprio)
/**
 * Interior: salão de 30 × 22 m com pé-direito de 6 m. x de -15 a 15, z de -11 (parede da entrada)
 * a 11 (palco). O jogador entra pela porta da parede sul, no hall de recepção.
 */
export const INTERIOR = Object.freeze({
  halfX: 15,
  halfZ: 11,
  height: 6,
  spawn: Object.freeze({ x: 0, z: -8.7, h: 0 }),          // logo depois da porta, olhando para o salão (+z)
  exitZone: Object.freeze({ x0: -1.7, x1: 1.7, z0: -11, z1: -9.3 }),
  lobby: Object.freeze({ x0: -6, x1: 6, z0: -11, z1: -6.5, ceiling: 3.2 }),
  restrooms: Object.freeze({ x0: -15, x1: -6, z0: -11, z1: -4.5, ceiling: 3 }),
  staff: Object.freeze({ x0: 6, x1: 15, z0: -11, z1: -6.5 }),
  danceFloor: Object.freeze({ x0: -5.5, x1: 5.5, z0: -3, z1: 6, y: 0.05 }),
  stage: Object.freeze({ x0: -6.5, x1: 6.5, z0: 7.5, z1: 11, y: 0.8 }),
  /** Escada do palco (sobe para -x): degraus de 0,2 m. */
  stageSteps: Object.freeze({ x0: 6.5, x1: 7.7, z0: 7.8, z1: 9.3 }),
  vip: Object.freeze({ x0: -15, x1: -8, z0: -2.5, z1: 11, y: 0.45 }),
  /** Escada do VIP (sobe para -x): degraus de 0,15 m. */
  vipSteps: Object.freeze({ x0: -8, x1: -7.2, z0: -2.2, z1: -0.6 }),
  bar: Object.freeze({ x0: 10.4, x1: 11.4, z0: -4, z1: 5 }),
});

const inBox = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** O jogador está diante da porta de saída, do lado de dentro? */
export function atInteriorExit(x, z) {
  const e = INTERIOR.exitZone;
  return x > e.x0 && x < e.x1 && z > e.z0 && z < e.z1;
}

/** Altura do piso do interior: palco, VIP, escadas e pista de LED; o resto é o piso do salão. */
export function interiorFloorAt(x, z) {
  const I = INTERIOR;
  if (inBox(I.vip, x, z)) return I.vip.y;
  if (inBox(I.vipSteps, x, z)) return x < (I.vipSteps.x0 + I.vipSteps.x1) / 2 ? 0.3 : 0.15;
  if (inBox(I.stage, x, z)) return I.stage.y;
  if (inBox(I.stageSteps, x, z)) {
    const k = (x - I.stageSteps.x0) / (I.stageSteps.x1 - I.stageSteps.x0);
    return k < 1 / 3 ? 0.6 : k < 2 / 3 ? 0.4 : 0.2;
  }
  if (inBox(I.danceFloor, x, z)) return I.danceFloor.y;
  return 0;
}

/**
 * Paredes do interior [x0, z0, x1, z1] (também barram a câmera em 3ª pessoa).
 * Hall: entre o hall e o salão há um arco (x de -2 a 2); banheiros com porta para o salão.
 */
export const INTERIOR_WALLS = Object.freeze([
  [-6.15, -11, -5.85, -4.5],                                    // banheiros | hall e salão
  [5.85, -11, 6.15, -6.5],                                      // hall | área de funcionários
  [-6, -6.65, -2, -6.35], [2, -6.65, 6, -6.35],                 // hall | salão (arco no meio)
  [6, -6.65, 15, -6.35],                                        // área de funcionários | salão
  [-15, -4.65, -13.3, -4.35], [-12.2, -4.65, -8.8, -4.35], [-7.7, -4.65, -6, -4.35],   // banheiros | salão (2 portas)
  [-10.65, -11, -10.35, -4.5],                                  // masculino | feminino
]);

/** Móveis e equipamentos sólidos [x0, z0, x1, z1, só abaixo desta altura (opcional)]. */
export const INTERIOR_SOLIDS = Object.freeze([
  [3.4, -10.2, 4.4, -7.4],                  // balcão da recepção
  [-5.85, -10, -5.2, -7.8],                 // banco do hall
  [-14.85, -10.85, -11, -10.3], [-14.85, -9.65, -13.3, -6.75], [-10.95, -9.6, -10.65, -7.8],   // masculino: pias, cabines, mictórios
  [-10.2, -10.85, -6.3, -10.3], [-7.7, -9.65, -6.15, -6.75],                                   // feminino: pias, cabines
  [10.4, -4, 11.4, 5], [14.2, -4.5, 14.85, 5.5],                                               // bar: balcão e bancada do fundo
  [6.6, 9.4, 7.6, 10.8], [-7.6, 9.4, -6.6, 10.8],                                              // subwoofers
  [-2, 8.3, 2, 9.1],                                                                           // cabine do DJ
  [-6.5, 7.5, 6.5, 11, 0.5],                                                                   // palco (sobe pela escada ou pulando)
  [-8.1, -2.6, -7.95, -2.2], [-8.1, -0.6, -7.95, 11], [-15, -2.6, -8.1, -2.45],               // guarda-corpo do VIP
  ...[0.6, 4.4, 8.2].flatMap(c => [
    [-14.9, c - 1.6, -13.3, c + 1.6], [-13.3, c - 1.6, -12.5, c - 1.25], [-13.3, c + 1.25, -12.5, c + 1.6],   // sofás do VIP
  ]),
]);

export const VIP_BOOTHS = Object.freeze([0.6, 4.4, 8.2]);
/** Pufes redondos de frente para cada sofá do VIP, do lado de fora da mesa [x, z]. */
export const VIP_POUFS = Object.freeze(VIP_BOOTHS.flatMap(c => [[-10.95, c - 0.85], [-10.95, c + 0.85]]));
export const POUF = Object.freeze({ radius: 0.27, height: 0.42 });

/** Obstáculos redondos [x, z, raio]: pés da treliça, banquetas, mesas, pufes. */
export const INTERIOR_CIRCLES = Object.freeze([
  [-5.85, -3.35, 0.22], [5.85, -3.35, 0.22], [-5.85, 6.35, 0.22], [5.85, 6.35, 0.22],
  ...Array.from({ length: 8 }, (_, k) => [9.85, -3.4 + k * 1.1, 0.22]),
  [8.2, -1, 0.35], [8.2, 3, 0.35], [-3.8, -5, 0.35], [3.8, -5, 0.35],
  [-12, 0.6, 0.55], [-12, 4.4, 0.55], [-12, 8.2, 0.55],
  ...VIP_POUFS.map(([x, z]) => [x, z, POUF.radius]),
]);

/** Sorteio determinístico (mulberry32): a mesma semente dá a mesma sequência. */
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
