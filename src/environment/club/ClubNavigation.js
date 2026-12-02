import {
  INTERIOR as I, INTERIOR_WALLS, INTERIOR_SOLIDS, INTERIOR_CIRCLES, VIP_BOOTHS, VIP_POUFS, POUF, interiorFloorAt, mulberry32,
} from './ClubLayout.js';

/**
 * Navegação e "lugares" dos NPCs dentro da boate (sem Three.js: os testes usam direto).
 *
 * - Grafo de pontos de passagem (NAV_NODES/NAV_EDGES) pelo hall, salão, pista, bar, VIP (pela escada),
 *   frente do palco e banheiros. Toda aresta é conferida contra paredes, móveis e degraus (testes).
 * - findPath: caminho do ponto A ao B (direto se a reta estiver livre; senão pelo grafo, com Dijkstra).
 * - Lugares de cada atividade: vagas da pista de dança, balcão do bar, mesas altas, sofás e pufes do
 *   VIP, estações do bartender, cabine do DJ e banheiros.
 * - crowdSize: quantos frequentadores a boate tem na hora (varia de forma controlada).
 */
export const NPC_RADIUS = 0.26;

// ---------------------------------------------------------------------- grafo
/** [x, z] de cada ponto de passagem. */
export const NAV_NODES = Object.freeze({
  door: [0, -9.8], lobby: [0, -7.6], arch: [0, -6.5],
  hallS: [0, -4.2], hallSW: [-4.6, -4.1], hallSE: [4.6, -4.1],
  westS: [-6.5, -3.95], west: [-6.7, -2.8], swCorner: [-10.5, -3.6],
  vipStairsBottom: [-6.8, -1.4], vipStairsTop: [-8.7, -1.4],
  vipS: [-10.3, -1.3], vip1: [-10.3, 2.5], vip2: [-10.3, 6.3], vipN: [-10.3, 9.8],
  west2: [-6.8, 1.5], west3: [-6.9, 5.0], stageW: [-6.3, 7.0], stageFrontW: [-3.2, 6.9],
  stageFrontE: [3.2, 6.9], stageE: [6.3, 7.0], east3: [6.9, 5.5], east2: [6.9, 1.0], eastS: [6.9, -4.1],
  barS: [9.3, -4.6], bar1: [9.25, -1.75], bar2: [9.25, 1.55], bar3: [9.25, 4.8], barN: [9.6, 6.2],
  barInN: [12.6, 5.9], behindBarN: [12.8, 3.5], behindBarS: [12.8, -3.0],
  menOut: [-12.75, -3.8], menIn: [-12.75, -6.0], womenOut: [-8.25, -3.8], womenIn: [-8.3, -6.0],
});

export const NAV_EDGES = Object.freeze([
  ['door', 'lobby'], ['lobby', 'arch'], ['arch', 'hallS'], ['hallS', 'hallSW'], ['hallS', 'hallSE'],
  ['hallSW', 'westS'], ['westS', 'west'], ['westS', 'swCorner'], ['west', 'vipStairsBottom'],
  ['vipStairsBottom', 'vipStairsTop'], ['vipStairsTop', 'vipS'], ['vipS', 'vip1'], ['vip1', 'vip2'], ['vip2', 'vipN'],
  ['vipStairsBottom', 'west2'], ['west2', 'west3'], ['west3', 'stageW'], ['stageW', 'stageFrontW'],
  ['stageFrontW', 'stageFrontE'], ['stageFrontE', 'stageE'], ['stageE', 'east3'], ['east3', 'east2'], ['east2', 'eastS'],
  ['eastS', 'hallSE'], ['eastS', 'barS'], ['eastS', 'bar1'], ['east2', 'bar2'], ['barS', 'bar1'], ['bar1', 'bar2'],
  ['bar2', 'bar3'], ['bar3', 'barN'], ['barN', 'east3'], ['barN', 'barInN'], ['barInN', 'behindBarN'],
  ['behindBarN', 'behindBarS'], ['swCorner', 'menOut'], ['swCorner', 'womenOut'], ['menOut', 'menIn'], ['womenOut', 'womenIn'],
]);

const NODE_LIST = Object.entries(NAV_NODES).map(([id, [x, z]]) => ({ id, x, z }));
const ADJ = new Map(NODE_LIST.map(n => [n.id, []]));
for (const [a, b] of NAV_EDGES) {
  const A = NAV_NODES[a], B = NAV_NODES[b], d = Math.hypot(A[0] - B[0], A[1] - B[1]);
  ADJ.get(a).push([b, d]);
  ADJ.get(b).push([a, d]);
}

// ---------------------------------------------------------------------- geometria
const inBox = (x, z, x0, z0, x1, z1, r) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r;

/** O ponto (no piso, com o raio r) bate numa parede, móvel ou obstáculo redondo? */
export function blockedAt(x, z, r = NPC_RADIUS) {
  if (Math.abs(x) > I.halfX - r || Math.abs(z) > I.halfZ - r) return true;
  for (const w of INTERIOR_WALLS) if (inBox(x, z, w[0], w[1], w[2], w[3], r)) return true;
  const y = interiorFloorAt(x, z);
  for (const s of INTERIOR_SOLIDS) if ((s[4] === undefined || y < s[4]) && inBox(x, z, s[0], s[1], s[2], s[3], r)) return true;
  for (const c of INTERIOR_CIRCLES) if (Math.hypot(x - c[0], z - c[1]) < c[2] + r) return true;
  return false;
}

/** Dá para andar em linha reta de A a B? (sem obstáculo e sem degrau maior que 0,2 m no caminho) */
export function segmentClear(ax, az, bx, bz, r = NPC_RADIUS, step = 0.2) {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step));
  let lastY = interiorFloorAt(ax, az);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    if (i > 0 && i < n && blockedAt(x, z, r)) return false;
    const y = interiorFloorAt(x, z);
    if (Math.abs(y - lastY) > 0.2) return false;
    lastY = y;
  }
  return true;
}

/** Ponto do grafo mais perto de (x, z) que se alcança em linha reta (ou o mais perto, se nenhum). */
export function nearestNode(x, z) {
  let best = null, bestD = Infinity, any = null, anyD = Infinity;
  for (const n of NODE_LIST) {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < anyD) anyD = d, any = n;
    if (d < bestD && segmentClear(x, z, n.x, n.z)) bestD = d, best = n;
  }
  return best || any;
}

/**
 * Caminho de (ax, az) até (bx, bz): lista de pontos [x, z] (sem o ponto de partida). Direto quando a reta
 * está livre; senão vai ao ponto de passagem visível mais próximo, segue o grafo e sai no destino.
 */
export function findPath(ax, az, bx, bz) {
  if (segmentClear(ax, az, bx, bz)) return [[bx, bz]];
  const start = nearestNode(ax, az), goal = nearestNode(bx, bz);
  const dist = new Map([[start.id, 0]]), prev = new Map(), open = new Set([start.id]);
  while (open.size) {
    let cur = null, cd = Infinity;
    for (const id of open) if (dist.get(id) < cd) cd = dist.get(id), cur = id;
    open.delete(cur);
    if (cur === goal.id) break;
    for (const [next, w] of ADJ.get(cur)) {
      const nd = cd + w;
      if (nd < (dist.get(next) ?? Infinity)) dist.set(next, nd), prev.set(next, cur), open.add(next);
    }
  }
  const ids = [goal.id];
  while (ids[0] !== start.id && prev.has(ids[0])) ids.unshift(prev.get(ids[0]));
  const path = ids.map(id => [...NAV_NODES[id]]);
  // atalhos: pula pontos de passagem quando a reta até o seguinte já está livre
  const out = [];
  let px = ax, pz = az;
  for (let i = 0; i < path.length; i++) {
    const next = path[i + 1];
    if (next && segmentClear(px, pz, next[0], next[1])) continue;
    out.push(path[i]);
    px = path[i][0], pz = path[i][1];
  }
  if (!(out.length && out[out.length - 1][0] === bx && out[out.length - 1][1] === bz)) out.push([bx, bz]);
  return out;
}

// ---------------------------------------------------------------------- lugares
const heading = (dx, dz) => Math.atan2(dx, dz);

/** Entrada/saída dos NPCs (atrás do hall, junto à porta). */
export const CLUB_ENTRY = Object.freeze({ x: 0, z: -10.2 });

/** DJ: em pé no palco, atrás da cabine, de frente para a pista. */
export const DJ_SPOT = Object.freeze({ x: 0, z: 9.28, h: Math.PI });

/** Vagas na pista de dança: grade com sorteio, espaçadas (ninguém dança "dentro" do outro). */
export function danceSlots(seed = 11, spacing = 1.05) {
  const D = I.danceFloor, rand = mulberry32(seed), out = [];
  for (let z = D.z0 + 0.55; z <= D.z1 - 0.5; z += spacing) {
    for (let x = D.x0 + 0.55; x <= D.x1 - 0.5; x += spacing) {
      const p = [x + (rand() - 0.5) * 0.3, z + (rand() - 0.5) * 0.3];
      if (out.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) >= spacing * 0.8)) out.push(p);
    }
  }
  return out;
}

/** No balcão: entre as banquetas, de frente para o bar. */
export const BAR_SPOTS = Object.freeze(Array.from({ length: 7 }, (_, k) => Object.freeze({ x: 9.98, z: -2.85 + k * 1.1, h: heading(1, 0) })));

/** Em volta das mesas altas: [mesa, lugar] com o rosto para o centro da mesa. */
export const TABLE_SPOTS = Object.freeze([[8.2, -1], [8.2, 3], [-3.8, -5], [3.8, -5]].map(([tx, tz], t) =>
  Object.freeze([0, 2.1, 4.2].map(a => {
    const x = tx + Math.sin(a + t) * 0.72, z = tz + Math.cos(a + t) * 0.72;
    return Object.freeze({ table: t, x, z, h: heading(tx - x, tz - z) });
  }).filter(s => !blockedAt(s.x, s.z, 0.22)))));

/**
 * Lugares para sentar no VIP: 4 no sofá de cada camarote (pelve sobre o assento, de frente para a mesa)
 * e os 2 pufes. `stand`: onde a pessoa fica em pé antes de sentar; `seat`: onde fica a pelve.
 */
/** Sofá: assento de 0,45 m com almofada de encosto (a pelve fica a ~24 cm dela, os joelhos na beira). */
export const SOFA = Object.freeze({ front: -13.3, cushion: -13.98, pelvisX: -13.74, seatY: I.vip.y + 0.45 });
export const VIP_SEATS = Object.freeze(VIP_BOOTHS.flatMap((c, booth) => [
  ...[-1.02, -0.34, 0.34, 1.02].map((o, k) => Object.freeze({
    booth, kind: 'sofa', index: k, stand: [-12.95, c + o], seat: { x: SOFA.pelvisX, y: SOFA.seatY + 0.08, z: c + o },
    h: heading(1, 0), approach: [-12.1, c + (o < 0 ? -1.45 : 1.45)],
  })),
  ...VIP_POUFS.filter(p => Math.abs(p[1] - c) < 1.6).map(([x, z], k) => Object.freeze({
    booth, kind: 'pouf', index: k, stand: [x + 0.45, z], seat: { x: x + 0.06, y: I.vip.y + POUF.height + 0.08, z },
    h: heading(-12 - x, c - z), approach: [x + 0.7, z],
  })),
]));

/** Camarote do Guto (o do meio) e os lugares dele e das acompanhantes. */
export const GUTO_BOOTH = 1;
export const GUTO_SEATS = Object.freeze({
  // o Guto (coxas mais curtas que as dos corpos-base) senta um pouco mais à frente: canelas para fora do sofá
  guto: { x: SOFA.pelvisX + 0.11, y: SOFA.seatY + 0.08, z: VIP_BOOTHS[GUTO_BOOTH] - 0.05, h: heading(1, 0) },
  // duas no sofá (de lado para ele) e uma no pufe, de frente
  hosts: [
    { x: SOFA.pelvisX + 0.04, y: SOFA.seatY + 0.08, z: VIP_BOOTHS[GUTO_BOOTH] - 0.74, h: heading(1, 0) - 0.42 },
    { x: SOFA.pelvisX + 0.04, y: SOFA.seatY + 0.08, z: VIP_BOOTHS[GUTO_BOOTH] + 0.7, h: heading(1, 0) + 0.42 },
    { x: VIP_POUFS[GUTO_BOOTH * 2 + 1][0] + 0.06, y: I.vip.y + POUF.height + 0.08, z: VIP_POUFS[GUTO_BOOTH * 2 + 1][1], h: heading(-1, -0.45) },
  ],
});

/** Bartender: estações atrás do balcão (de frente para ele) e na bancada do fundo (de frente para ela). */
export const BARTENDER_STATIONS = Object.freeze([
  ...[-3.0, -1.4, 0.3, 1.9, 3.5].map(z => Object.freeze({ x: 11.95, z, h: heading(-1, 0), counter: true })),
  ...[-2.2, 1.2, 4.0].map(z => Object.freeze({ x: 13.7, z, h: heading(1, 0), counter: false })),
]);

/** Dentro de cada banheiro: onde a pessoa "some" por um tempo (pias). */
export const RESTROOM_SPOTS = Object.freeze([
  Object.freeze({ x: -12.4, z: -9.9, h: Math.PI, door: 'men' }),
  Object.freeze({ x: -8.2, z: -9.9, h: Math.PI, door: 'women' }),
]);

/** Caminho do DJ do salão até a cabine: escada lateral do palco e por trás da cabine. */
export const DJ_ROUTE = Object.freeze([[8.3, 8.55], [6.0, 8.55], [2.7, 9.75], [0.4, 9.7], [DJ_SPOT.x, DJ_SPOT.z]]);

/** Encosto do guarda-corpo do VIP (olhando a pista lá embaixo). */
export const VIP_RAIL_SPOTS = Object.freeze([-0.2, 2.2, 5.2, 7.8, 10.2].map(z => Object.freeze({ x: -8.5, z, h: heading(1, 0) })));

/**
 * Frequentadores (pista + circulando) por hora do dia: enche a partir das 21 h, pico de 0 h a 3 h,
 * esvazia até as 5 h. `hour` null (noite fixa, fora do modo online) = movimento médio.
 * quality: 'low' | 'medium' | 'high' (menos gente na qualidade baixa).
 */
export function crowdSize(hour, quality = 'medium') {
  let k = 0.7;
  if (hour !== null && hour !== undefined) {
    const h = (hour + 24) % 24, t = h >= 18 ? h - 24 : h;   // 18 h → -6 ... 6 h → 6
    if (t < -3) k = 0.35;
    else if (t < 0) k = 0.35 + (t + 3) / 3 * 0.65;
    else if (t <= 3) k = 1;
    else k = Math.max(0.3, 1 - (t - 3) / 2 * 0.7);
  }
  const max = quality === 'low' ? 14 : quality === 'high' ? 26 : 22;
  return Math.max(6, Math.round(max * k));
}
