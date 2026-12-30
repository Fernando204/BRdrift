// Procura terrenos para as academias (src/environment/gym/GymSites.js) nas oito cidades: frentes de rua perto do centro, longe dos
// outros estabelecimentos, de preferência em lotes vagos ou estacionamentos (as construções que caem no terreno não são montadas).
// Lista os melhores: lugar, rua, distância do centro, lotes que saem e o desnível do terreno.
// Uso: node tools/achar_academias.mjs <salto|praia|jua|tupi|maraca|pitanga|aurora|itavera> [quantos]
import { readFileSync } from 'node:fs';
import { inflateSync, gunzipSync } from 'node:zlib';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { TerrainField } from '../src/environment/maps/terrain/TerrainField.js';
import { withAirport } from '../src/environment/airport/AirportLayout.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';
import { CITY_SITES } from '../src/environment/maps/citySites.js';
import { FREIGHT_SITES } from '../src/freight/FreightSites.js';
import { GARAGE_SITES } from '../src/environment/garage/GarageLayout.js';
import { restaurantsIn } from '../src/delivery/DeliveryRules.js';
import { RACES } from '../src/systems/race/races.data.js';
import { GYM_SITE as M } from '../src/environment/gym/GymSites.js';

const [city = 'salto', want = 8] = process.argv.slice(2);
const FILE = { salto: 'salto_de_pirapora', praia: 'enseada_do_sol' }[city] || city, LIMIT = { salto: 1300, praia: 1300, aurora: 1600, itavera: 1500 }[city] || 620;
const J = p => JSON.parse(readFileSync(p, 'utf8'));
const { data: D, layout: airport } = withAirport(J(`assets/maps/${FILE}/${FILE}.json`), city);
let terrain = null;
if (city === 'salto' || city === 'itavera') {
  const packed = readFileSync(`assets/maps/${FILE}/${FILE}.terrain.bin`), buf = packed[0] === 0x1f ? gunzipSync(packed) : inflateSync(packed);
  terrain = TerrainField.fromPacked(J(`assets/maps/${FILE}/${FILE}.terrain.json`), buf);
  if (D.viadutos) terrain.setDecks(D.viadutos);
}
const net = new RoadNetwork(D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i })), D.larguras);
const center = { x: D.inicio?.[0] ?? 0, z: D.inicio?.[1] ?? 0 }, BIG = !!CITY_SITES[city], CLEAR = BIG ? 110 : 62;
const services = [
  ...Object.values(CITY_SITES[city] || {}), ...[].concat(D.tunel || []), ...Object.values(FREIGHT_SITES[city] || {}), ...(GARAGE_SITES[city] || []), ...(D.litoral?.peixaria ? [D.litoral.peixaria] : []),
  ...restaurantsIn(city).map(r => r.site), ...(D.postos || (city === 'salto' ? POSTOS : [])), ...RACES.filter(r => r.map === city && !r.indoor).map(r => ({ x: r.pts[0] / 10, z: r.pts[1] / 10 })),
];
const marks = (D.marcos || []).map(m => [m.x, m.z, Math.max(m.r || 0, (m.w || 0) / 2, (m.d || 0) / 2) + 10]);
const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const pairs = p => p.reduce((o, v, i) => (i % 2 ? o[o.length - 1].push(v / 10) : o.push([v / 10]), o), []);
const deltas = ([, x, z, ...d]) => { const o = [[x / 10, z / 10]]; for (let i = 0; i < d.length; i += 2) o.push([(x += d[i]) / 10, (z += d[i + 1]) / 10]); return o; };
const areas = [...(D.areas || []).map(deltas), ...(D.pracas || []).map(p => pairs(p.pts || p)), ...(D.aguas || []).map(a => a.pts || a)].filter(a => a.length > 2)
  .map(p => ({ p, x0: Math.min(...p.map(q => q[0])), x1: Math.max(...p.map(q => q[0])), z0: Math.min(...p.map(q => q[1])), z1: Math.max(...p.map(q => q[1])) }));

const T = D.lotes, lots = [];
for (let k = 0; k < T.length; k += 11) lots.push({ x: T[k] / 10, z: T[k + 1] / 10, a: T[k + 2] / 10 * Math.PI / 180, w: T[k + 3] / 10, d: T[k + 4] / 10, type: T[k + 5], floors: T[k + 6] });
const rectOf = L => [L.x, L.z, Math.cos(L.a), Math.sin(L.a), L.w / 2, L.d / 2];
function overlap(A, B, shrink = 0.2) {
  for (const [ax, az] of [[A[2], A[3]], [-A[3], A[2]], [B[2], B[3]], [-B[3], B[2]]]) {
    const p = R => [R[0] * ax + R[1] * az, Math.abs((R[2] * ax + R[3] * az) * R[4]) + Math.abs((-R[3] * ax + R[2] * az) * R[5])];
    const [a, e] = p(A), [b, f] = p(B);
    if (Math.abs(a - b) >= e + f - shrink) return false;
  }
  return true;
}
const FREE = { 10: 0, 11: 0.15 };                       // vago, estacionamento
const F = M.footprint, out = [];
for (const s of net.segments) {
  const [x0, z0, x1, z1, hw, name, type] = s, len = Math.hypot(x1 - x0, z1 - z0);
  if (type < 1 || type > 3 || len < 3 || !D.nomes[name]) continue;
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len, walk = D.calcadas[type];
  for (const side of [-1, 1]) for (let t = Math.min(1.5, len / 2); t < len; t += 5) {
    const nx = -uz * side, nz = ux * side;               // da rua para o terreno
    const x = x0 + ux * t + nx * (hw + walk), z = z0 + uz * t + nz * (hw + walk);
    if (Math.hypot(x, z) > LIMIT) continue;
    const away = Math.hypot(x - center.x, z - center.z);
    if (services.some(q => Math.hypot(q.x - x, q.z - z) < CLEAR) || marks.some(m => Math.hypot(m[0] - x, m[1] - z) < m[2] + 26)) continue;
    // eixo v (para a rua) = -n; rotation: v = (sin, cos)
    const rot = Math.atan2(-nx, -nz), C = Math.cos(rot), S = Math.sin(rot), w = (u, v) => [x + u * C + v * S, z - u * S + v * C];
    let ok = [F.u0, F.u1].every(u => { const q = net.nearest(...w(u, 0)); return q && Math.abs(q[0] - q[2][4] - walk) < 0.9 && q[2][5] === name; });
    for (let u = F.u0; u <= F.u1 && ok; u += 2) for (let v = F.v0; v <= F.v1; v += 2) {
      const [px, pz] = w(u, v), q = net.nearest(px, pz);
      if ((q && q[0] - q[2][4] < (v > -1 ? 1.2 : 3)) || areas.some(a => px > a.x0 && px < a.x1 && pz > a.z0 && pz < a.z1 && inPoly(px, pz, a.p)) || terrain?.deckAt?.(px, pz, 4) || airport?.reserved(px, pz, 6)) { ok = false; break; }
    }
    if (!ok) continue;
    const [cx, cz] = w(0, (F.v0 + F.v1) / 2), rect = [cx, cz, C, -S, (F.u1 - F.u0) / 2, (F.v1 - F.v0) / 2];
    const hit = lots.filter(L => Math.abs(L.x - cx) < 90 && Math.abs(L.z - cz) < 90 && overlap(rect, rectOf(L)));
    // dentro da cidade: com vizinhos dos dois lados da rua
    if (lots.filter(L => Math.abs(L.x - cx) < 75 && Math.abs(L.z - cz) < 75 && L.type !== 10).length < 9) continue;
    const cost = hit.reduce((a, L) => a + L.w * L.d * (FREE[L.type] ?? (1 + L.floors * 0.4)), 0);
    let lo = Infinity, hi = -Infinity;
    if (terrain) for (const [u, v] of [[F.u0, F.v0], [F.u1, F.v0], [F.u0, 0], [F.u1, 0], [0, F.v0], [0, 0]]) { const h = terrain.rawHeightAt(...w(u, v)); lo = Math.min(lo, h), hi = Math.max(hi, h); }
    const fall = terrain ? hi - lo : 0;
    if (fall > 1.6) continue;
    out.push({ x: +x.toFixed(3), z: +z.toFixed(3), rotation: +rot.toFixed(5), street: D.nomes[name], sidewalk: walk, away: Math.round(away), fall: +fall.toFixed(2), type, score: Math.round(cost + fall * 220 + type * 60 + away * (BIG ? 0.25 : 0.5)), hit: hit.map(L => `${L.type}:${L.w}x${L.d}`).join(' ') });
  }
}
const real = out.filter(o => o.hit);                    // terreno sem lote nenhum costuma ser beira de lago ou canteiro: só se não houver outro
if (real.length) out.splice(0, out.length, ...real);
out.sort((a, b) => a.score - b.score);
const pick = [];
for (const o of out) { if (pick.every(p => Math.hypot(p.x - o.x, p.z - o.z) > 150)) pick.push(o); if (pick.length >= +want) break; }
console.log(`${city}: ${out.length} lugares; centro em ${center.x}, ${center.z}`);
for (const p of pick) console.log(JSON.stringify(p));
