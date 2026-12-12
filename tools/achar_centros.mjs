// Procura terrenos para os centros logísticos (ver src/freight/FreightSites.js): lista, por cidade, os trechos de rua largos com um
// terreno livre de LxP metros ao lado, do mais perto da boca do túnel ao mais longe. Uso: node tools/achar_centros.mjs <cidade> [L] [P]
import { readFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
const J = p => JSON.parse(readFileSync(p, 'utf8'));
const MAPS = { salto: 'salto_de_pirapora', praia: 'enseada_do_sol', jua: 'jua', tupi: 'tupi', maraca: 'maraca', pitanga: 'pitanga' };
const LIMIT = { salto: 3200, praia: 1700, jua: 800, tupi: 800, maraca: 800, pitanga: 800 };
const TUN = { salto: [[3110, 0, 'E'], [-2450, 1920, 'NW']], praia: [[0, -1240]], jua: [[707, 20]], tupi: [[-683.88, -183.24]], maraca: [[-707, -60]], pitanga: [[-708, 0]] };
const FEATURES = { salto: [[469.9, 78.2, 90], [232.6, -992.7, 120], [437.4, 173.7, 70], [-1561, 2571, 120], [-637.9, 278.4, 100], [-36.3, 421.1, 70], [644.5, -71.8, 70], [-559.4, -366, 70]], praia: [[407.4, 453.5, 70], [-465.5, 123, 70], [810.5, 14, 70]] };
const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const [city, W = 64, Dd = 46] = process.argv.slice(2);
const D = J(`assets/maps/${MAPS[city]}/${MAPS[city]}.json`);
let roads = D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i }));
const net = new RoadNetwork(roads, D.larguras);
const walk = D.calcada;
const lim = LIMIT[city];
const postos = D.postos || [];
const marcos = (D.marcos || []).map(m => [m.x, m.z, Math.max(m.r || 0, m.w || 0, m.d || 0) / (m.r ? 1 : 2) + 25]);
const aguas = (D.aguas || []).map(a => a.pts);
const costa = D.litoral?.costa;
const orla = x => { if (!costa) return -1e9; for (let i = 0; i < costa.length - 1; i++) if (x >= costa[i][0] && x <= costa[i + 1][0]) { const t = (x - costa[i][0]) / (costa[i + 1][0] - costa[i][0]); return costa[i][1] + t * (costa[i + 1][1] - costa[i][1]); } return costa[costa.length - 1][1]; };
const R = () => false;
const free = (x, z) => {
  if (Math.hypot(x, z) > lim - 70) return R("limite");
  const p = net.nearest(x, z); if (p && p[0] - p[2][4] < walk + 0.8) return R("rua");
  for (const q of postos) if (Math.hypot(q.x - x, q.z - z) < 50) return R("posto");
  for (const [mx, mz, r] of marcos) if (Math.hypot(mx - x, mz - z) < r) return R("marco");
  for (const poly of aguas) if (inPoly(x, z, poly)) return R("agua");
  for (const [fx, fz, r] of FEATURES[city] || []) if (Math.hypot(fx - x, fz - z) < r + 50) return false;
  if (costa && (z > orla(x) - 60 || z < -380 || Math.abs(x) > 1100)) return false;
  if (Math.hypot(D.inicio[0] - x, D.inicio[1] - z) < 25) return false;
  return true;
};
const out = [];
for (const s of net.segments) {
  const [x0, z0, x1, z1, hw, name, type] = s, len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 6 || hw < 3.3) continue;
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
  for (const side of [-1, 1]) {
    const a = Math.atan2(uz * side, ux * side), c = Math.cos(a), sn = Math.sin(a), vx = -sn, vz = c;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, off = hw + walk, ox = mx + vx * off, oz = mz + vz * off;
    let ok = true;
    for (let u = -W / 2; u <= W / 2 && ok; u += 4) for (let v = 1.5; v <= +Dd + 4 && ok; v += 4) ok = free(ox + c * u + vx * v, oz + sn * u + vz * v);
    if (!ok) continue;
    const td = Math.min(...(TUN[city] || [[0, 0]]).map(t => Math.hypot(t[0] - ox, t[1] - oz)));
    out.push({ x: +ox.toFixed(1), z: +oz.toFixed(1), a: +a.toFixed(4), street: D.nomes[name], hw, td: Math.round(td), r: Math.round(Math.hypot(ox, oz)) });
  }
}
console.log(city, 'candidatos', out.length);
out.sort((p, q) => p.td - q.td);
const picked = [];
for (const o of out) if (picked.every(p => Math.hypot(p.x - o.x, p.z - o.z) > 150)) picked.push(o);
for (const o of picked.slice(0, 14)) console.log(JSON.stringify(o));
