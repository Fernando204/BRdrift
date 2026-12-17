// Procura terrenos para os restaurantes (ver src/delivery/restaurants.data.json): lista, por cidade, as frentes de rua com
// 2 a 4 lotes comerciais vizinhos (cidades planejadas) ou um terreno livre (Enseada do Sol) de L x P metros junto à
// calçada, sem outra rua, praça, água, marco, posto, centro de frete, garagem ou outro ponto fixo por perto.
// Uso: node tools/achar_restaurantes.mjs <cidade> [quantos] [espaçamento m]
import { readFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';
import { FREIGHT_SITES } from '../src/freight/FreightSites.js';
import { GARAGE_SITES } from '../src/environment/garage/GarageLayout.js';
import { RACES } from '../src/systems/race/races.data.js';

const J = p => JSON.parse(readFileSync(p, 'utf8'));
const MAPS = { salto: 'salto_de_pirapora', praia: 'enseada_do_sol', jua: 'jua', tupi: 'tupi', maraca: 'maraca', pitanga: 'pitanga' };
const LIMIT = { salto: 3000, praia: 1500, jua: 700, tupi: 700, maraca: 700, pitanga: 700 };
// bocas de túnel e os pontos fixos de Salto (boate, oficina, concessionária, residência, edifício-garagem)
const TUN = { salto: [[3110, 0], [-2450, 1920]], praia: [[0, -1240]], jua: [[707, 20]], tupi: [[-683.88, -183.24]], maraca: [[-707, -60]], pitanga: [[-708, 0]] };
const FIXED = { salto: [[469.9, 78.2, 60], [232.6, -992.7, 70], [437.4, 173.7, 50], [-1561, 2571, 60], [-637.9, 278.4, 80]], praia: [] };

const [city = 'jua', want = 6, spacing = 0] = process.argv.slice(2);
const D = J(`assets/maps/${MAPS[city]}/${MAPS[city]}.json`);
const roads = D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i }));
const net = new RoadNetwork(roads, D.larguras);
const walkOf = c => D.calcadas ? D.calcadas[c] : D.calcada;
const lim = LIMIT[city];
const postos = D.postos || (city === 'salto' ? POSTOS : []);
const marcos = (D.marcos || []).map(m => [m.x, m.z, Math.max(m.r || 0, (m.w || 0) / 2, (m.d || 0) / 2) + 12]);
const aguas = (D.aguas || []).map(a => a.pts || a);
const costa = D.litoral?.costa;
const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const orla = x => { if (!costa) return 1e9; for (let i = 0; i < costa.length - 1; i++) if (x >= costa[i][0] && x <= costa[i + 1][0]) { const t = (x - costa[i][0]) / (costa[i + 1][0] - costa[i][0]); return costa[i][1] + t * (costa[i + 1][1] - costa[i][1]); } return costa[costa.length - 1][1]; };
const fixed = [
  ...Object.values(FREIGHT_SITES[city] || {}).map(s => [s.x - Math.sin(s.a) * 18, s.z + Math.cos(s.a) * 18, 60]),
  ...(GARAGE_SITES[city] || []).map(s => [s.x, s.z, 45]),
  ...(FIXED[city] || []),
  ...RACES.filter(r => r.map === city && !r.indoor).map(r => [r.pts[0] / (Math.abs(r.pts[0]) > 5000 ? 10 : 1), r.pts[1] / (Math.abs(r.pts[1]) > 5000 ? 10 : 1), 30]),
  ...(TUN[city] || []).map(([x, z]) => [x, z, 130]),
  [D.inicio[0], D.inicio[1], 45],
  ...postos.map(p => [p.x, p.z, 42]),
  ...marcos,
];

/** Ponto livre para o restaurante: longe dos fixos, fora da água, da praça, do mar; nenhuma rua (nem a calçada dela) aqui. */
function free(x, z) {
  if (Math.hypot(x, z) > lim - 40) return 'limite';
  const p = net.nearest(x, z);
  if (p && p[0] - p[2][4] < walkOf(p[2][6]) + 0.4) return 'rua';
  for (const [fx, fz, r] of fixed) if (Math.hypot(fx - x, fz - z) < r) return 'fixo';
  for (const poly of aguas) if (poly.length > 2 && inPoly(x, z, poly)) return 'agua';
  if (costa && z > orla(x) - 50) return 'mar';
  return null;
}

// ------------------------------------------------------------------------------------------------ lotes
const T = D.lotes || [];
const lots = [];
for (let k = 0; k < T.length; k += 11) {
  const a = T[k + 2] / 10 * Math.PI / 180;
  lots.push({ i: lots.length, x: T[k] / 10, z: T[k + 1] / 10, a, w: T[k + 3] / 10, d: T[k + 4] / 10, tipo: T[k + 5] });
}
const OK_TYPES = new Set([3, 4, 9, 10, 11, 1]);   // comércio, misto, mercado, vago, estacionamento, sobrado
const COMMERCE = new Set([3, 4, 9]);
const grid = new Map(), cell = 40, gk = (x, z) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
for (const L of lots) { const k = gk(L.x, L.z); grid.has(k) ? grid.get(k).push(L) : grid.set(k, [L]); }
const near = (x, z, r) => { const out = []; for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) for (const L of grid.get(i * 100003 + j) || []) if (Math.hypot(L.x - x, L.z - z) < r) out.push(L); return out; };

// retângulos girados [cx, cz, ux, uz, hu, hv] e sobreposição (SAT)
const rectOf = L => [L.x, L.z, Math.cos(L.a), Math.sin(L.a), L.w / 2, L.d / 2];
function overlap(A, B, shrink = 0.3) {
  const axes = [[A[2], A[3]], [-A[3], A[2]], [B[2], B[3]], [-B[3], B[2]]];
  for (const [ax, az] of axes) {
    const proj = R => { const c = R[0] * ax + R[1] * az, e = Math.abs((R[2] * ax + R[3] * az) * R[4]) + Math.abs((-R[3] * ax + R[2] * az) * R[5]); return [c - e, c + e]; };
    const [a0, a1] = proj(A), [b0, b1] = proj(B);
    if (a1 - shrink <= b0 || b1 - shrink <= a0) return false;
  }
  return true;
}

const out = [];
function consider(site, lotsUsed) {
  const { x, z, a, w, d } = site, c = Math.cos(a), s = Math.sin(a), vx = -s, vz = c;
  for (let u = -w / 2 + 0.6; u <= w / 2 - 0.6; u += 2) for (let v = 0.6; v <= d - 0.4; v += 2) {
    const why = free(x + c * u + vx * v, z + s * u + vz * v);
    if (why) return;
  }
  // rua da frente: logo antes da calçada
  const fp = net.nearest(x - vx * 1.2, z - vz * 1.2);
  if (!fp) return;
  const seg = fp[2], hw = seg[4], cls = seg[6];
  if (cls === 7 || cls > 5 || hw < 2.9) return;
  const off = fp[0];
  if (off > hw + walkOf(cls) + 3.2) return;                  // o terreno precisa encostar na calçada
  // o eixo da rua precisa correr ao longo da frente (não um cruzamento de lado)
  const sx = seg[2] - seg[0], sz = seg[3] - seg[1], sl = Math.hypot(sx, sz) || 1;
  if (Math.abs((sx * c + sz * s) / sl) < 0.94) return;
  const rect = [x + vx * d / 2, z + vz * d / 2, c, s, w / 2, d / 2];
  if (lotsUsed) {
    const used = new Set(lotsUsed.map(L => L.i));
    for (const L of near(rect[0], rect[1], 60)) if (!used.has(L.i) && overlap(rect, rectOf(L), 0.35)) return;
  }
  let commerce = 0;
  for (const L of near(x, z, 110)) if (COMMERCE.has(L.tipo)) commerce++;
  out.push({ x: +x.toFixed(2), z: +z.toFixed(2), a: +a.toFixed(4), w: +w.toFixed(1), d: +d.toFixed(1), street: D.nomes[seg[5]] || 'Rua sem nome',
    cls, hw, walk: walkOf(cls), commerce, r: Math.round(Math.hypot(x, z)), lots: lotsUsed?.map(L => L.i) || [] });
}

if (lots.length) {
  // frentes: lotes vizinhos com o mesmo rumo e a frente na mesma linha
  for (const L of lots) {
    if (!OK_TYPES.has(L.tipo)) continue;
    const c = Math.cos(L.a), s = Math.sin(L.a), vx = -s, vz = c;
    const fx = L.x - vx * L.d / 2, fz = L.z - vz * L.d / 2;
    // L é o primeiro da sequência (o vizinho em -u não entra): anda em +u juntando lotes
    const run = [L];
    let edge = L.w / 2, ok = true;
    for (let n = 0; n < 4 && ok; n++) {
      const last = run[run.length - 1];
      const nx = near(last.x, last.z, 30).find(M => M !== last && !run.includes(M) && Math.abs(Math.atan2(Math.sin(M.a - L.a), Math.cos(M.a - L.a))) < 0.03
        && Math.abs(((M.x - vx * M.d / 2) - fx) * vx + ((M.z - vz * M.d / 2) - fz) * vz) < 0.7
        && Math.abs(((M.x - L.x) * c + (M.z - L.z) * s) - (edge + M.w / 2)) < 1.3);
      if (!nx) break;
      if (!OK_TYPES.has(nx.tipo)) { ok = false; break; }
      run.push(nx);
      edge += nx.w;
      const W = edge + L.w / 2, depth = Math.max(...run.map(q => q.d)), dmin = Math.min(...run.map(q => q.d));
      if (run.length >= 2 && W >= 24 && W <= 42 && depth >= 15 && depth - dmin <= 4.5) {
        const mid = (edge - L.w / 2) / 2;   // centro da frente em u (a partir do centro de L)
        consider({ x: fx + c * mid, z: fz + s * mid, a: L.a, w: W, d: depth }, run.slice());
      }
    }
  }
} else {
  // cidade sem lotes (Enseada do Sol): terreno livre junto à calçada, como os centros de frete
  for (const sg of net.segments) {
    const [x0, z0, x1, z1, hw, , cls] = sg, len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 30 || cls === 7) continue;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    for (const side of [-1, 1]) {
      const a = Math.atan2(uz * side, ux * side), vx = -Math.sin(a), vz = Math.cos(a);
      const off = hw + walkOf(cls), mx = (x0 + x1) / 2 + vx * off, mz = (z0 + z1) / 2 + vz * off;
      consider({ x: mx, z: mz, a, w: 30, d: 24 }, null);
    }
  }
  // em volta: construções geradas (não podem ser muitas)
  const B = D.construcoes;
  for (const o of out) {
    let n = 0;
    for (let k = 0; k < B.length; k += 8) if (Math.hypot(B[k] / 10 - o.x, B[k + 1] / 10 - o.z) < 22) n++;
    o.commerce = 30 - n;
  }
}

console.error(city, 'candidatos', out.length);
out.sort((p, q) => q.commerce - p.commerce || p.r - q.r);
const space = +spacing || (city === 'salto' ? 420 : 170);
const picked = [];
for (const o of out) if (picked.every(p => Math.hypot(p.x - o.x, p.z - o.z) > space)) picked.push(o);
console.log(JSON.stringify(picked.slice(0, +want), null, 0).replace(/},{/g, '},\n{'));
