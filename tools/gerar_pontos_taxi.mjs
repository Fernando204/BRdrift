// Gera server/src/main/resources/taxi-spots.json: pontos de embarque/destino do táxi de Salto de Pirapora.
// Uso: node tools/gerar_pontos_taxi.mjs
// O servidor é quem sorteia e controla os passageiros; ele não carrega o mapa, então os pontos (calçadas
// espalhadas pela cidade, frente dos postos de combustível e a calçada da boate) vêm deste catálogo.
import { readFileSync, writeFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { POSTOS } from '../src/environment/maps/city/postos.js';
import { CLUB_LAYOUT, clubWorldPoint, clubHeading } from '../src/environment/club/ClubLayout.js';

const D = JSON.parse(readFileSync('assets/maps/salto_de_pirapora/salto_de_pirapora.json', 'utf8'));
const roads = D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) }));
const net = new RoadNetwork(roads, D.larguras);
const side = D.calcada, LIMIT = 3000;   // dentro da área jogável (floresta a partir de 3200 m)

let seed = 20261204;
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const name = n => D.nomes[n] || 'Rua sem nome';

const spots = [];
const add = (kind, x, z, f, rx, rz, street) => spots.push({ id: spots.length, kind, x: r1(x), z: r1(z), f: r3(f), rx: r1(rx), rz: r1(rz), street });

// calçadas: no máximo um ponto por quadra de 130 m (espalhados), só em ruas de verdade (sem terra)
const cells = new Map();
for (const s of net.segments) {
  if (s[6] === 7 || s[6] > 5) continue;
  const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz);
  if (L < 14) continue;
  const t = 0.25 + rand() * 0.5, cx = s[0] + dx * t, cz = s[1] + dz * t;
  if (Math.hypot(cx, cz) > LIMIT) continue;
  const key = Math.floor(cx / 130) + ',' + Math.floor(cz / 130);
  if (cells.has(key)) continue;
  const nx = dz / L, nz = -dx / L, sign = rand() < 0.5 ? 1 : -1, hw = s[4];
  // calçada da classe da via (ruas urbanas) ou acostamento (estradas)
  const side = !D.calcadas ? D.calcada : D.vias?.[s[7] * 2 + 1] === 0 ? 1.3 : D.calcadas[s[6]];
  const px = cx + nx * sign * (hw + side * 0.55), pz = cz + nz * sign * (hw + side * 0.55);
  if (net.isOnRoad(px, pz) || net.isOnRoad(r1(px), r1(pz))) continue;
  cells.set(key, true);
  const centro = Math.hypot(cx, cz) < 450;
  add(centro ? 'centro' : 'calcada', px, pz, Math.atan2(-nx * sign, -nz * sign),
    cx + nx * sign * hw * 0.55, cz + nz * sign * hw * 0.55, name(s[5]));
}

// postos: dois pontos na calçada da frente de cada um
for (const p of POSTOS) {
  const ux = Math.cos(p.a), uz = Math.sin(p.a), vx = -Math.sin(p.a), vz = Math.cos(p.a);
  for (const u of [-9, 9]) {
    const x = p.x + ux * u - vx * 1.0, z = p.z + uz * u - vz * 1.0;
    add('posto', x, z, Math.atan2(-vx, -vz), p.x + ux * u - vx * (side + 3.2), p.z + uz * u - vz * (side + 3.2), p.rua);
  }
}

// boate: calçada da fachada (o carro para no pátio, na frente)
for (const u of [-6, 6]) {
  const a = clubWorldPoint(u, -15.7), b = clubWorldPoint(u, -11);
  add('boate', a.x, a.z, clubHeading(0, 1), b.x, b.z, 'Rua Sorocaba (Astral Night Club)');
}

writeFileSync('server/src/main/resources/taxi-spots.json', JSON.stringify(spots));
const count = k => spots.filter(s => s.kind === k).length;
console.log(`${spots.length} pontos:`, ['centro', 'calcada', 'posto', 'boate'].map(k => k + '=' + count(k)).join(' '));
const bad = spots.filter(s => s.kind !== 'boate' && net.isOnRoad(s.x, s.z));
console.log('pontos em cima da rua:', bad.length, bad.map(s => s.street + ' ' + s.kind).slice(0, 6));
