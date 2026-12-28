// Gera as pistas das competições entre amigos:
//   src/social/circuits.data.js              (o jogo: traçado, larguras e barreiras de cada pista)
//   server/src/main/resources/circuits.json  (o servidor: checkpoints e tempo de referência por carro)
// Uso: node tools/gerar_circuitos.mjs   (depois de tools/gerar_corridas.mjs, se as ruas mudarem)
//
// Cada pista tem a sua regra de fechamento, tirada da geometria real do mapa (nada é espalhado ao acaso):
//   arenas     o campo do piso diz onde a borda da pista se abre para outra área (atalhos, miolo, acesso aos boxes)
//   show       o ginásio é um salão aberto: um muro liga os dois palcos e o traçado vira um oval; a saída é fechada
//   circuito   gramado aberto: barreira por dentro das curvas (corte) e pneus por fora das fechadas
//   ilha       bocas das ligações do miolo, o portão da pista e o portão de serviço
//   autódromo  entradas da via dos boxes e do acesso (o resto já tem muro)
//   ruas       boca de cada rua que encosta no percurso, na largura dela
//   prédio     nenhuma: as muretas do edifício já fecham o caminho
// As barreiras só existem no jogo durante uma corrida; no drift o cenário fica como é (src/social/RaceBarriers.js).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { RACES } from '../src/systems/race/races.data.js';
import { accelerationCurve } from '../src/vehicles/PerformanceEstimate.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { ARENAS } from '../src/environment/maps/arena/arenas.config.js';
import { buildLayout } from '../src/environment/maps/arena/ArenaLayout.js';
import { CONTROL_POINTS } from '../src/environment/maps/TrackMap.js';
import { headingAt, START_Z } from '../src/environment/maps/HighwayMap.js';
import { DRIFT_EXIT, ring, polar, surfaceKind } from '../src/environment/maps/highway/DriftLayout.js';
import { CatmullRomCurve3, Vector3 } from 'three';

const { hypot, sin, cos, min, PI } = Math;
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const FILES = {
  salto: 'assets/maps/salto_de_pirapora/salto_de_pirapora.json',
  praia: 'assets/maps/enseada_do_sol/enseada_do_sol.json',
  aurora: 'assets/maps/aurora/aurora.json',
  itavera: 'assets/maps/itavera/itavera.json',
};

// ------------------------------------------------------------------ utilidades
const WALL = 'm', TIRES = 'p';                         // muro de concreto e pilha de pneus
/** Trechos marcados numa volta de pontos -> cadeias de segmentos emendados. */
function chains(points, marked, kind, step = 1) {
  const n = points.length, out = [];
  for (let i = 0; i < n; i += step) {
    const j = min(i + step, n) % n;
    if (!marked[i] && !marked[j]) continue;
    const a = points[i], b = points[j];
    if (hypot(b[0] - a[0], b[1] - a[1]) > 0.3) out.push([r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1]), typeof kind === 'function' ? kind(i) : kind]);
  }
  return out;
}
/** Ponto ao lado da linha: side 1 = esquerda de quem anda no rumo h. */
const beside = (p, d) => [p.x + cos(p.h) * d, p.z - sin(p.h) * d];

// ------------------------------------------------------------------ circuito de asfalto
function asphalt() {
  const c = new CatmullRomCurve3(CONTROL_POINTS.map(p => new Vector3(p[0], 0, p[1])), true, 'centripetal');
  const P = c.getSpacedPoints(600).slice(0, 600);
  const def = { pts: P.flatMap(p => [r1(p.x), r1(p.z)]), hw: P.map(() => 7), smooth: 0, cpSpacing: 110 };
  const t = new RaceTrack({ ...def, kind: 'circuit', laps: 1 }), barriers = [];
  const near = (i, test) => { for (let k = -4; k <= 4; k++) if (test(t.k[(i + k + t.n) % t.n])) return true; return false; };
  for (const side of [1, -1]) {
    const pts = [], inner = [], outer = [];
    for (let i = 0; i < t.n; i++) {
      pts.push(beside({ x: t.x[i], z: t.z[i], h: t.h[i] }, side * 9.9));
      inner.push(near(i, k => k * side > 1 / 85));       // k > 0 vira para a esquerda (o rumo cresce)
      outer.push(near(i, k => k * side < -1 / 62));
    }
    barriers.push(...chains(pts, inner, WALL, 2), ...chains(pts, outer, TIRES, 2));
  }
  return { ...def, barriers };
}

// ------------------------------------------------------------------ arenas
function arena(id) {
  const spec = ARENAS[id], L = buildLayout(spec), n = L.line.length;
  const i0 = L.line.reduce((b, p, i) => (hypot(p.x - L.start.x, p.z - L.start.z) < hypot(L.line[b].x - L.start.x, L.line[b].z - L.start.z) ? i : b), 0);
  const line = [...L.line.slice(i0), ...L.line.slice(0, i0)], barriers = [];
  let half = spec.half;
  if (id === 'show') {                                 // salão aberto: os dois palcos viram as cabeceiras do oval
    half = 10;
    for (let x = -24; x < 24; x += 4) barriers.push([x, 0, x + 4, 0, WALL]);
    for (let x = -9; x < 9; x += 3) barriers.push([x, 49.6, x + 3, 49.6, WALL]);
  } else for (const side of [1, -1]) {
    const off = half + 0.55, pts = line.map(p => beside(p, side * off));
    const open = line.map((p, i) => {
      const [x, z] = beside(p, side * (off + 0.5)), q = pts[i];
      return L.field.at(x, z) < 0.35 && line.every(o => hypot(o.x - q[0], o.z - q[1]) > half + 0.25);
    });
    barriers.push(...chains(pts, open, WALL));
  }
  return { pts: line.flatMap(p => [r1(p.x), r1(p.z)]), hw: line.map(() => half), smooth: 0, cpSpacing: 100, barriers, title: spec.name };
}

// ------------------------------------------------------------------ Ilha do Drift
function island() {
  let x = 0, z = START_Z;                              // o eixo da rodovia, como em HighwayMap.#axis
  for (let i = 0; i < DRIFT_EXIT.s / 10; i++) { const h = headingAt((i + 0.5) * 10); x += sin(h) * 10, z += cos(h) * 10; }
  const rot = headingAt(DRIFT_EXIT.s) - PI / 2, c = cos(rot), s = sin(rot), world = p => [x + p.u * c + p.v * s, z - p.u * s + p.v * c];
  const N = 380, phi = i => PI - 0.35 - i / N * PI * 2;     // larga antes do portão, no sentido da linha de largada do complexo
  const pts = [], hw = [], edge = { in: [], out: [] }, open = { in: [], out: [] };
  for (let i = 0; i < N; i++) {
    const a = phi(i), inside = polar(a, ring.ri(a) - 2.2), out = polar(a, ring.rb(a) + 1.2);
    pts.push(...world(polar(a, ring.rc(a))).map(r1)), hw.push(r1(ring.hw(a)));
    edge.in.push(world(polar(a, ring.ri(a) - 0.5))), edge.out.push(world(polar(a, ring.rb(a) - 0.5)));
    open.in.push(surfaceKind(inside.u, inside.v) === 'pista');
    open.out.push(surfaceKind(out.u, out.v) === 'rua');
  }
  return { pts, hw, smooth: 0, cpSpacing: 100, barriers: [...chains(edge.in, open.in, WALL), ...chains(edge.out, open.out, TIRES)] };
}

// ------------------------------------------------------------------ ruas e autódromo
const networks = {};
function network(map) {
  if (networks[map]) return networks[map];
  const D = JSON.parse(readFileSync(FILES[map], 'utf8'));
  const roads = D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) }));
  return (networks[map] = { roads, net: new RoadNetwork(roads, D.larguras), widths: D.larguras });
}
/** Distância de um ponto ao percurso, já descontada a meia largura dele. */
function corridor(track, from, to) {
  const P = [];
  for (let s = from; s <= to; s += 2) P.push(track.sample(s, {}));
  return (x, z) => { let best = Infinity, at = null; for (const p of P) { const d = hypot(p.x - x, p.z - z) - p.w; if (d < best) best = d, at = p; } return { d: best, at }; };
}
/** Fecha a boca de cada rua que encosta no percurso: anda por ela até sair do corredor da corrida e atravessa a barreira. */
function streets(race) {
  const { roads, net, widths } = network(race.map), track = new RaceTrack(race), barriers = [];
  const from = track.closed ? 0 : track.minS, to = track.closed ? track.lap : track.maxS, dist = corridor(track, from, to), seen = new Set();
  const raw = (x, z) => {                              // distância ao percurso antes da suavização
    const P = race.pts, m = P.length / 2;
    let best = Infinity;
    for (let i = 0; i < (track.closed ? m : m - 1); i++) {
      const j = (i + 1) % m, ax = P[i * 2], az = P[i * 2 + 1], dx = P[j * 2] - ax, dz = P[j * 2 + 1] - az, t = Math.max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = min(best, hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  const walk = (e, node, depth) => {
    if (seen.has(e)) return;
    seen.add(e);
    const E = net.edges[e], back = E.a !== node, hw = widths[roads[e].c], half = hw + 1.8;
    const point = d => {
      const s = back ? E.L - d : d;
      let k = 0;
      for (; k < E.acc.length - 2 && E.acc[k + 1] < s; k++);
      const L = E.acc[k + 1] - E.acc[k] || 1, t = (s - E.acc[k]) / L, P = E.P, q = (back ? -1 : 1) / L;
      return { x: P[k * 2] + (P[k * 2 + 2] - P[k * 2]) * t, z: P[k * 2 + 1] + (P[k * 2 + 3] - P[k * 2 + 1]) * t, tx: (P[k * 2 + 2] - P[k * 2]) * q, tz: (P[k * 2 + 3] - P[k * 2 + 1]) * q };
    };
    for (let d = 0; d < min(E.L, 90); d += 0.5) {
      const p = point(d), a = [p.x - p.tz * half, p.z + p.tx * half], b = [p.x + p.tz * half, p.z - p.tx * half];
      if ([[p.x, p.z], a, b].some(q => dist(...q).d < 1.6)) continue;
      const h = dist(p.x, p.z).at.h, flip = (b[0] - a[0]) * sin(h) + (b[1] - a[1]) * cos(h) < 0, [u, v] = flip ? [b, a] : [a, b];
      barriers.push([r1(u[0]), r1(u[1]), r1(v[0]), r1(v[1]), WALL]);
      return;
    }
    const end = back ? E.a : E.b;                      // trecho curto, todo dentro do corredor (ilhas, alças): segue adiante
    if (depth < 4 && E.L < 90) for (const next of net.adjacency[end]) if (next !== e) walk(next, end, depth + 1);
  };
  for (let n = 0; n < net.adjacency.length; n++) {
    const x = net.nodeXY[n * 2], z = net.nodeXY[n * 2 + 1];
    if (raw(x, z) > 1.5 && dist(x, z).d > 0) continue;       // (a suavização corta as esquinas: vale também o percurso original)
    for (const e of net.adjacency[n]) {
      const E = net.edges[e], back = E.a !== n;           // a própria rua do percurso não é fechada
      let on = 0, count = 0;
      for (let d = min(4, E.L / 2); d <= min(E.L, 40); d += 4, count++) {
        const s = back ? E.L - d : d;
        let k = 0;
        for (; k < E.acc.length - 2 && E.acc[k + 1] < s; k++);
        const t = (s - E.acc[k]) / (E.acc[k + 1] - E.acc[k] || 1), P = E.P, pt = [P[k * 2] + (P[k * 2 + 2] - P[k * 2]) * t, P[k * 2 + 1] + (P[k * 2 + 3] - P[k * 2 + 1]) * t], q = dist(...pt);
        if (q.d < -q.at.w * 0.6 || raw(...pt) < 1) on++;
      }
      if (on < count) walk(e, n, 0);
    }
  }
  if (!track.closed) {                                 // atrás do grid da arrancada
    const p = track.sample(track.minS + 4), w = p.w + 1.5, a = beside(p, w), b = beside(p, -w);
    barriers.push([r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1]), TIRES]);
  }
  return { barriers };
}

// ------------------------------------------------------------------ catálogo
const PLACES = { circuito: 'Circuito', rodovia: 'Ilha do Drift', salto: 'Salto de Pirapora', praia: 'Enseada do Sol', aurora: 'Monte Aurora', itavera: 'Itaverá' };
const LIST = [
  { id: 'circuito', map: 'circuito', name: 'Circuito de Asfalto', laps: 3, drift: true, blurb: 'Pista de asfalto com zebras no meio do bosque.',
    closed: 'Barreiras por dentro das curvas, para ninguém cortar pela grama, e pneus por fora das fechadas.', build: asphalt },
  { id: 'inferno', map: 'inferno', laps: 3, drift: true, closed: 'Fecha a ligação do meio, o largo da lava e os acessos dos boxes.', build: () => arena('inferno') },
  { id: 'orbita', map: 'orbita', laps: 3, drift: true, closed: 'Fecha as três passarelas do reator e os acessos dos boxes.', build: () => arena('orbita') },
  { id: 'neon', map: 'neon', laps: 3, drift: true, closed: 'Fecha a praça do meio e as ruas dos boxes.', build: () => arena('neon') },
  { id: 'show', map: 'show', laps: 5, drift: true, closed: 'Um muro liga os dois palcos e o salão vira um oval. A saída fica fechada.', build: () => arena('show') },
  { id: 'sakura', map: 'sakura', laps: 3, drift: true, closed: 'Fecha o largo do castelo por dentro do laço e os acessos dos boxes.', build: () => arena('sakura') },
  { id: 'ilha', map: 'rodovia', name: 'Anel da Ilha do Drift', laps: 4, drift: true, blurb: 'O anel largo da Ilha do Drift, com as arquibancadas em volta.',
    closed: 'Fecha o grampo, o S e o pátio do miolo, o portão da pista e o de serviço.', build: island },
  ...RACES.filter(r => r.mode === 'race').map(r => ({
    id: r.id, map: r.map, name: r.name, laps: r.laps, blurb: r.blurb, kind: r.kind, base: r.id, drift: r.id === 'aurora-gp',
    closed: r.indoor ? 'As muretas do prédio já fecham o caminho.' : r.id === 'aurora-gp' ? 'Fecha as entradas da via dos boxes; o resto já tem muro.' : 'Fecha a boca das ruas que cruzam o percurso.',
    build: () => (r.indoor ? { barriers: [] } : streets(r)),
  })),
];

const client = [], server = [], curves = Object.entries(VEHICLES).map(([id, config]) => [id, accelerationCurve(config)]);
for (const { build, base, drift = false, ...meta } of LIST) {
  const { barriers, title, ...shape } = build(), spec = ARENAS[meta.id], kind = meta.kind || 'circuit', race = base && RACES.find(r => r.id === base);
  const info = { ...meta, kind, name: meta.name || title, blurb: meta.blurb || spec.blurb, place: spec ? spec.place : PLACES[meta.map], race: true, drift };
  const def = { ...race, ...shape, kind }, one = new RaceTrack({ ...def, laps: 1 }), two = kind === 'circuit' ? new RaceTrack({ ...def, laps: 2 }) : one;
  // nenhuma barreira pode entrar no asfalto do percurso
  const dist = corridor(one, one.closed ? 0 : one.minS + 12, one.closed ? one.lap : one.maxS);
  for (const [a, b, c, d] of barriers) for (const t of [0, 0.5, 1]) {
    const q = dist(a + (c - a) * t, b + (d - b) * t);
    if (q.d < 0.1) throw new Error(`${meta.id}: barreira em cima da pista em ${r1(a)}, ${r1(b)} (${q.d.toFixed(2)} m)`);
  }
  const par = {}, flying = {};
  for (const [car, c] of curves) par[car] = r3(one.parTime(c)), flying[car] = kind === 'circuit' ? r3(two.parTime(c) - one.parTime(c)) : par[car];
  const start = one.sample(0);
  client.push({ ...info, length: Math.round(one.lap), ...(base ? { base } : shape), barriers });
  server.push({
    id: meta.id, map: meta.map, name: info.name, kind, laps: meta.laps, lap: r1(one.lap), start: [r1(start.x), r1(start.z)],
    checkpoints: one.checkpoints().map(c => [r1(c.x), r1(c.z), r1(c.r)]), par, flying, race: true, drift,
  });
  const m = barriers.reduce((v, b) => v + hypot(b[2] - b[0], b[3] - b[1]), 0);
  console.log(`${meta.id.padEnd(26)} ${kind.padEnd(7)} ${Math.round(one.lap)} m · ${one.checkpoints().length} checkpoints · ${barriers.length} trechos de barreira (${Math.round(m)} m) · chevette ${par.chevette.toFixed(1)} s`);
}

mkdirSync('src/social', { recursive: true });
writeFileSync('src/social/circuits.data.js',
  '// Gerado por tools/gerar_circuitos.mjs: não edite à mão (o servidor tem a cópia em server/src/main/resources/circuits.json).\n' +
  `export const CIRCUITS = ${JSON.stringify(client)};\n`);
writeFileSync('server/src/main/resources/circuits.json', JSON.stringify(server));
console.log(`${client.length} pistas gravadas`);
