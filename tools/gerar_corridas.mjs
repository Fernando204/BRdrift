// Gera os percursos das corridas de rua:
//   src/systems/race/races.data.js        (o jogo: linha do percurso, larguras, largada e chegada)
//   server/src/main/resources/races.json  (o servidor: checkpoints, distância, prêmios e tempo de referência por carro)
// Uso: node tools/gerar_corridas.mjs
// Cada corrida é uma lista de pontos de passagem; a rota entre eles segue as ruas do mapa, preferindo as
// avenidas (custo maior nas ruas residenciais). No circuito, o 1º ponto é a linha de largada/chegada; na
// arrancada, o 1º ponto fica antes da largada (grid) e o último depois da chegada (área para parar).
import { readFileSync, writeFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { RaceTrack, TRACK } from '../src/systems/race/RaceTrack.js';
import { accelerationCurve } from '../src/vehicles/PerformanceEstimate.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { parkingCourses, toWorld, levelY } from '../src/environment/parking/ParkingLayout.js';

const MAPS = {
  salto: 'assets/maps/salto_de_pirapora/salto_de_pirapora.json',
  praia: 'assets/maps/enseada_do_sol/enseada_do_sol.json',
};

const RACES = [
  {
    id: 'salto-centro', map: 'salto', name: 'Circuito do Centro', kind: 'circuit', laps: 3,
    blurb: 'Três voltas pelas ruas do centro: Vicente Ferreira, Belarmino e Francisco de Barros Leite.',
    wp: [[230, 89], [468, 40], [300, 330], [200, 418], [110, 360], [40, 120], [150, 90]],
  },
  {
    id: 'salto-rodovia', map: 'salto', name: 'Arrancada da Rodovia', kind: 'sprint',
    blurb: 'Da Rodovia João Guimarães até o centro, pé embaixo nas retas.',
    wp: [[2470, -152], [2350, -155], [1700, -62], [1000, 78], [633, -92], [541, -94], [468, 40], [380, 50], [200, 90]],
  },
  {
    id: 'salto-anel', map: 'salto', name: 'Anel Viário', kind: 'circuit', laps: 1,
    blurb: 'Uma volta grande: Rodovia João Leme dos Santos, Avenida Vicente Leme dos Santos e o centro.',
    wp: [[-98, -220], [-111, -416], [-152, -645], [-115, -741], [-362, -681], [-689, -577], [-821, -379], [-933, -39],
      [-977, 159], [-770, 234], [-454, 484], [-187, 669], [-116, 716], [132, 430], [61, 178], [-4, 10], [-62, -105]],
  },
  {
    id: 'praia-beiramar', map: 'praia', name: 'Avenida Beira-Mar', kind: 'sprint',
    blurb: 'A orla inteira, de ponta a ponta, com o mar do lado.',
    wp: [[-1200, 573], [-1100, 555], [0, 445], [1100, 555], [1230, 579]],
  },
  {
    id: 'praia-palmeiras', map: 'praia', name: 'Circuito das Palmeiras', kind: 'circuit', laps: 2,
    blurb: 'Duas voltas: Avenida das Palmeiras, Avenida Central e a orla.',
    wp: [[-480, 170], [-120, 170], [0, 300], [-200, 449], [-575, 474], [-575, 300], [-560, 170]],
  },
  {
    id: 'praia-serra', map: 'praia', name: 'Subida da Serra', kind: 'sprint',
    blurb: 'Da praia até o alto da serra pela Avenida Central e a Estrada da Serra.',
    wp: [[0, 440], [0, 100], [0, -405], [60, -600], [-10, -790], [-55, -880], [-35, -980], [15, -1070]],
  },
];

// provas do edifício-garagem VERTICAL PARK (percursos de ParkingLayout, com altura): mode 'race' (com NPCs, prêmio pela
// colocação), 'timeattack' (sem NPCs, medalha pelo tempo: múltiplos do tempo de referência do carro) e 'drift' (sem
// NPCs, medalha pelos pontos de drift do percurso)
const PARKING = [
  {
    id: 'vertical-circuito', name: 'Circuito Vertical', kind: 'circuit', laps: 3, mode: 'race', course: 'circuit',
    blurb: 'Três voltas pelo Vertical Park: as rampas em tesoura até a cobertura, com uma curva de 180° em cada andar, e a espiral de 6 voltas de volta ao térreo.',
  },
  {
    id: 'vertical-timeattack', name: 'Time Attack Vertical', kind: 'circuit', laps: 1, mode: 'timeattack', course: 'circuit',
    startOn: { level: 2, u: 8 }, medals: [1.1, 1.22, 1.38],
    blurb: 'Uma volta inteira contra o relógio, sem pilotos NPC, largando no meio da rampa do 2º piso. Ouro, prata e bronze pelo tempo do seu carro.',
  },
  {
    id: 'vertical-subida', name: 'Subida Vertical', kind: 'sprint', mode: 'race', course: 'subida',
    blurb: 'Do térreo à cobertura atravessando todos os andares: rampas de 48 m e uma curva de 180° em cada piso.',
  },
  {
    id: 'vertical-descida', name: 'Descida da Espiral', kind: 'sprint', mode: 'race', course: 'descida',
    blurb: 'Da cobertura ao térreo pelas 6 voltas da espiral: curva sem fim, descendo o tempo todo.',
  },
  {
    id: 'vertical-drift', name: 'Desafio de Drift: Espiral', kind: 'sprint', mode: 'drift', course: 'drift', medals: [15000, 9000, 4000],
    blurb: 'Desça a espiral de lado. Vale a soma dos pontos de drift do percurso: 4.000 bronze, 9.000 prata, 15.000 ouro. Bateu, perdeu o drift.',
  },
];

const r1 = v => Math.round(v * 10) / 10;
const r3 = v => Math.round(v * 1000) / 1000;
// custo por tipo de via: avenidas e estradas valem a distância; ruas residenciais, 2,6 vezes; serviço e terra, 6
const WEIGHT = c => (c <= 1 ? 1 : c === 2 ? 1.3 : c === 6 ? 1.2 : c === 3 ? 2.6 : 6);

const networks = {};
function network(map) {
  if (networks[map]) return networks[map];
  const D = JSON.parse(readFileSync(MAPS[map], 'utf8'));
  const roads = D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) }));
  return (networks[map] = { D, roads, net: new RoadNetwork(roads, D.larguras) });
}

/** Rota mais barata (Dijkstra com o custo por tipo de via). Pontos e meia largura de cada ponto. */
function route({ D, roads, net }, from, to) {
  const o = net.project(...from), d = net.project(...to);
  const pts = [], hw = [];
  const stretch = (e, a, b) => {
    const A = net.edges[e], P = A.P, ac = A.acc, n = ac.length, w = D.larguras[roads[e].c];
    const point = dist => {
      let k = 0;
      for (; k < n - 2 && ac[k + 1] < dist; k++);
      const L = ac[k + 1] - ac[k] || 1, t = Math.max(0, Math.min(1, (dist - ac[k]) / L));
      pts.push(P[k * 2] + (P[k * 2 + 2] - P[k * 2]) * t, P[k * 2 + 1] + (P[k * 2 + 3] - P[k * 2 + 1]) * t), hw.push(w);
    };
    point(a);
    if (a <= b) { for (let k = 1; k < n - 1; k++) if (ac[k] > a && ac[k] < b) pts.push(P[k * 2], P[k * 2 + 1]), hw.push(w); }
    else for (let k = n - 2; k > 0; k--) if (ac[k] < a && ac[k] > b) pts.push(P[k * 2], P[k * 2 + 1]), hw.push(w);
    point(b);
  };
  if (o.e === d.e) { stretch(o.e, o.pos, d.pos); return { pts, hw }; }
  const N = net.adjacency.length, g = new Float64Array(N).fill(Infinity), via = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const eo = net.edges[o.e], ed = net.edges[d.e], wo = WEIGHT(roads[o.e].c), wd = WEIGHT(roads[d.e].c);
  g[eo.a] = o.pos * wo;
  g[eo.b] = (eo.L - o.pos) * wo;
  const open = [eo.a, eo.b];
  let best = Infinity, end = -1;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (g[open[i]] < g[open[bi]]) bi = i;
    const v = open.splice(bi, 1)[0];
    if (done[v]) continue;
    done[v] = 1;
    if (g[v] >= best) break;
    if (v === ed.a && g[v] + d.pos * wd < best) best = g[v] + d.pos * wd, end = v;
    if (v === ed.b && g[v] + (ed.L - d.pos) * wd < best) best = g[v] + (ed.L - d.pos) * wd, end = v;
    for (const e of net.adjacency[v]) {
      const A = net.edges[e], u = A.a === v ? A.b : A.a, ng = g[v] + A.L * WEIGHT(roads[e].c);
      if (ng < g[u]) g[u] = ng, via[u] = e, open.push(u);
    }
  }
  if (end < 0) throw new Error(`sem rota de ${from} até ${to}`);
  const chain = [];
  for (let v = end; via[v] >= 0;) {
    const e = via[v], A = net.edges[e];
    chain.push([e, v]);
    v = A.a === v ? A.b : A.a;
  }
  let start = end;
  for (const [e] of chain) { const A = net.edges[e]; start = A.a === start ? A.b : A.a; }
  stretch(o.e, o.pos, start === eo.a ? 0 : eo.L);
  for (let k = chain.length - 1; k >= 0; k--) {
    const [e, v] = chain[k], A = net.edges[e];
    v === A.b ? stretch(e, 0, A.L) : stretch(e, A.L, 0);
  }
  stretch(d.e, end === ed.a ? 0 : ed.L, d.pos);
  return { pts, hw };
}

/** Junta as rotas entre os pontos de passagem e tira pontos repetidos (a menos de 0,5 m). */
function buildPath(def) {
  const map = network(def.map), wps = def.kind === 'circuit' ? [...def.wp, def.wp[0]] : def.wp;
  const pts = [], hw = [];
  for (let i = 0; i < wps.length - 1; i++) {
    const r = route(map, wps[i], wps[i + 1]);
    for (let k = 0; k < r.pts.length; k += 2) {
      const x = r.pts[k], z = r.pts[k + 1], n = pts.length;
      if (n && Math.hypot(x - pts[n - 2], z - pts[n - 1]) < 0.5) continue;
      pts.push(x, z), hw.push(r.hw[k / 2]);
    }
  }
  if (def.kind === 'circuit' && Math.hypot(pts[0] - pts.at(-2), pts[1] - pts.at(-1)) < 0.5) pts.length -= 2, hw.length -= 1;
  let L = 0;
  for (let k = 2; k < pts.length; k += 2) L += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
  return { pts: pts.map(r1), hw, L };
}

/** Percurso de uma prova do prédio em coordenadas do mundo, com altura e largura de cada ponto. */
function parkingData(def, courses) {
  const c = courses[def.course];
  let pts = c.pts;
  if (def.startOn) {                                  // volta que larga em outro ponto do circuito
    const y0 = levelY(def.startOn.level), y1 = levelY(def.startOn.level + 1);
    const i = pts.findIndex(q => q[2] > y0 + 0.5 && q[2] < y1 - 0.5 && Math.abs(q[0] - def.startOn.u) < 0.6);
    if (i < 0) throw new Error('largada não encontrada: ' + def.id);
    pts = [...pts.slice(i), ...pts.slice(0, i)];
  }
  const out = { pts: [], hw: [], y: [] };
  for (const [u, v, y, w] of pts) {
    const p = toWorld(u, v);
    out.pts.push(r1(p.x), r1(p.z)), out.hw.push(w), out.y.push(Math.round(y * 100) / 100);
  }
  return {
    id: def.id, map: 'salto', name: def.name, blurb: def.blurb, kind: def.kind, laps: def.laps || 1, mode: def.mode, indoor: true,
    ...out, smooth: 1, cpSpacing: 45, cpRadius: 6.5,
    ...(c.startAt !== undefined ? { startAt: r1(c.startAt), endAt: r1(c.endAt) } : {}),
    ...(def.medals ? { medals: def.medals } : {}),
  };
}

const client = [], server = [];
const curves = Object.fromEntries(Object.entries(VEHICLES).map(([id, config]) => [id, accelerationCurve(config)]));
const courses = parkingCourses();
for (const def of [...RACES, ...PARKING]) {
  let data;
  if (def.course) data = parkingData(def, courses);
  else {
    const path = buildPath(def);
    data = {
      id: def.id, map: def.map, name: def.name, blurb: def.blurb, kind: def.kind, laps: def.laps || 1, mode: 'race',
      pts: path.pts, hw: path.hw,
    };
    if (def.kind === 'sprint') {
      data.startAt = TRACK.PRE + 15;
      data.endAt = r1(path.L - TRACK.RUNOFF);
    }
  }
  const track = new RaceTrack(data);
  // prêmio do 1º lugar ~ 850 moedas por km + 400 (2º: metade, 3º: um quarto)
  const km = track.total / 1000, base = Math.round((85 * km + 40) / 10) * 10;
  data.prize = [base, Math.round(base / 20) * 10, Math.round(base / 40) * 10].map(p => p * 10);
  client.push(data);
  const par = {};
  for (const [id, curve] of Object.entries(curves)) par[id] = r3(track.parTime(curve));
  const start = track.sample(0);
  server.push({
    id: def.id, map: data.map, name: def.name, kind: def.kind, mode: data.mode, laps: track.laps, lap: r1(track.lap), length: r1(track.total),
    prize: data.prize, start: [r1(start.x), r1(start.z)], ...(data.medals ? { medals: data.medals } : {}),
    checkpoints: track.checkpoints().map(c => [r1(c.x), r1(c.z), r1(c.r)]),
    par,
  });
  const fast = Object.entries(par).sort((a, b) => a[1] - b[1]);
  console.log(`${def.id.padEnd(16)} ${def.kind.padEnd(7)} ${track.laps}x ${Math.round(track.lap)} m = ${(km).toFixed(2)} km, ` +
    `${track.checkpoints().length} checkpoints/volta, prêmio ${data.prize.join('/')}, ` +
    `ref. ${fast[0][0]} ${fast[0][1].toFixed(1)} s · ${fast.at(-1)[0]} ${fast.at(-1)[1].toFixed(1)} s`);
}

writeFileSync('src/systems/race/races.data.js',
  '// Gerado por tools/gerar_corridas.mjs: não edite à mão (o servidor tem a cópia em server/src/main/resources/races.json).\n' +
  `export const RACES = ${JSON.stringify(client)};\n`);
writeFileSync('server/src/main/resources/races.json', JSON.stringify(server));
console.log(`${client.length} corridas gravadas`);
