// Gera server/src/main/resources/taxi-spots.json e assets/maps/pontos-taxi.json: pontos de embarque/destino do táxi de cada cidade (mapa -> pontos).
// Uso: node tools/gerar_pontos_taxi.mjs
// O servidor é quem sorteia e controla os passageiros; ele não carrega o mapa, então os pontos (calçadas
// espalhadas pela cidade, frente dos postos de combustível e a calçada da boate) vêm deste catálogo.
import { readFileSync, writeFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';
import { placeCityExtras } from '../src/environment/maps/citySites.js';
import { CLUB_LAYOUT, clubWorldPoint, clubHeading } from '../src/environment/club/ClubLayout.js';

// ---------------------------------------------------------------------------------------------------------------
const MAPS = [   // id do mapa no jogo, pasta de assets, raio jogável (m), lado da quadra (m), seed
  { id: 'salto', dir: 'salto_de_pirapora', limit: 3000, block: 130, centro: 450, seed: 20261204, extras: true },
  { id: 'jua', dir: 'jua', limit: 740, block: 45, centro: 200, seed: 20261215 },
  { id: 'tupi', dir: 'tupi', limit: 740, block: 45, centro: 200, seed: 20261216 },
  { id: 'maraca', dir: 'maraca', limit: 740, block: 45, centro: 200, seed: 20261217 },
  { id: 'pitanga', dir: 'pitanga', limit: 740, block: 45, centro: 200, seed: 20261218 },
  { id: 'praia', dir: 'enseada_do_sol', limit: 0, block: 45, centro: 200, seed: 20261219 },
  { id: 'aurora', dir: 'aurora', limit: 2650, block: 150, centro: 760, seed: 20261222, extras: true },
  { id: 'itavera', dir: 'itavera', limit: 2500, block: 140, centro: 620, seed: 20261228, extras: true, min: 5 },
];

const out = {};
for (const M of MAPS) {
const D = JSON.parse(readFileSync(`assets/maps/${M.dir}/${M.dir}.json`, 'utf8'));
const roads = D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) }));
const net = new RoadNetwork(roads, D.larguras);
const side = D.calcada, LIMIT = M.limit || (D.meia - 60);   // dentro da área jogável (floresta depois)

let seed = M.seed;
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const name = n => D.nomes[n] || 'Rua sem nome';

const spots = [];
const add = (kind, x, z, f, rx, rz, street) => spots.push({ id: spots.length, kind, x: r1(x), z: r1(z), f: r3(f), rx: r1(rx), rz: r1(rz), street });

// calçadas: no máximo um ponto por quadra de 130 m (espalhados), só em ruas de verdade (sem terra)
const cells = new Map();
for (const s of net.segments) {
  if (s[6] === 7 || (s[6] > 5 && s[6] !== 10)) continue;
  const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz);
  if (L < (M.min || 14)) continue;                 // ruas em curva têm trechos curtos (Itaverá)
  const t = 0.25 + rand() * 0.5, cx = s[0] + dx * t, cz = s[1] + dz * t;
  if (Math.hypot(cx, cz) > LIMIT) continue;
  const key = Math.floor(cx / M.block) + ',' + Math.floor(cz / M.block);
  if (cells.has(key)) continue;
  const nx = dz / L, nz = -dx / L, sign = rand() < 0.5 ? 1 : -1, hw = s[4];
  // calçada da classe da via (ruas urbanas) ou acostamento (estradas)
  const side = !D.calcadas ? D.calcada : D.vias?.[s[7] * 2 + 1] === 0 ? 1.3 : D.calcadas[s[6]];
  const px = cx + nx * sign * (hw + side * 0.55), pz = cz + nz * sign * (hw + side * 0.55);
  if (net.isOnRoad(px, pz) || net.isOnRoad(r1(px), r1(pz))) continue;
  cells.set(key, true);
  const centro = Math.hypot(cx, cz) < M.centro;
  add(centro ? 'centro' : 'calcada', px, pz, Math.atan2(-nx * sign, -nz * sign),
    cx + nx * sign * hw * 0.55, cz + nz * sign * hw * 0.55, name(s[5]));
}

if (M.extras) {
placeCityExtras(M.id);
// postos: dois pontos na calçada da frente de cada um
for (const p of D.postos || POSTOS) {
  const ux = Math.cos(p.a), uz = Math.sin(p.a), vx = -Math.sin(p.a), vz = Math.cos(p.a);
  for (const u of [-9, 9]) {
    const x = p.x + ux * u - vx * 1.0, z = p.z + uz * u - vz * 1.0;
    add('posto', x, z, Math.atan2(-vx, -vz), p.x + ux * u - vx * (side + 3.2), p.z + uz * u - vz * (side + 3.2), p.rua);
  }
}

// boate: calçada da fachada (o carro para no pátio, na frente)
for (const u of [-6, 6]) {
  const a = clubWorldPoint(u, -15.7), b = clubWorldPoint(u, -11);
  add('boate', a.x, a.z, clubHeading(0, 1), b.x, b.z, `${CLUB_LAYOUT.street} (Astral Night Club)`);
}

}

out[M.id] = spots;
  const count = k => spots.filter(s => s.kind === k).length;
console.log(M.id, `${spots.length} pontos:`, ['centro', 'calcada', 'posto', 'boate'].map(k => k + '=' + count(k)).join(' '));
const bad = spots.filter(s => s.kind !== 'boate' && net.isOnRoad(s.x, s.z));
console.log('pontos em cima da rua:', bad.length, bad.map(s => s.street + ' ' + s.kind).slice(0, 6));
}
writeFileSync('server/src/main/resources/taxi-spots.json', JSON.stringify(out));
// a mesma lista para o táxi jogado sem internet no app (net/offline/OfflineTaxi.js); o índice é o id do ponto
writeFileSync('assets/maps/pontos-taxi.json', JSON.stringify(Object.fromEntries(Object.entries(out).map(([map, list]) => [map, list.map(s => [s.x, s.z, s.f, s.rx, s.rz, s.street])]))));
