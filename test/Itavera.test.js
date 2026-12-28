import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'node:zlib';
import { CITY_SITES, placeCityExtras } from '../src/environment/maps/citySites.js';
import { CLUB_LAYOUT, clubWorldPoint } from '../src/environment/club/ClubLayout.js';
import { RESIDENCE_LAYOUT, residenceWorldPoint } from '../src/environment/residence/ResidenceLayout.js';
import { DEALER_LAYOUT, dealerWorldPoint } from '../src/environment/dealer/DealerLayout.js';
import { WORKSHOP_LAYOUT, workshopWorldPoint } from '../src/environment/workshop/WorkshopLayout.js';
import { PARKING_SITE, toWorld as parkingWorld, LOT, DECK, HELIX } from '../src/environment/parking/ParkingLayout.js';
import { FREIGHT_SITES } from '../src/freight/FreightSites.js';
import { GARAGE_SITES } from '../src/environment/garage/GarageLayout.js';
import { MOTO_SHOP_LAYOUT, motoShopWorldPoint } from '../src/environment/motoshop/MotoShopLayout.js';
import { restaurantsIn } from '../src/delivery/DeliveryRules.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { TerrainField } from '../src/environment/maps/terrain/TerrainField.js';
import { MAPS } from '../src/environment/maps/maps.config.js';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const D = json('../assets/maps/itavera/itavera.json');
const net = new RoadNetwork(D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i })), D.larguras, new Set(D.aneis));
const terrain = (() => {
  const bytes = unzipSync(readFileSync(new URL('../assets/maps/itavera/itavera.terrain.bin', import.meta.url)));
  const T = TerrainField.fromPacked(json('../assets/maps/itavera/itavera.terrain.json'), new Uint8Array(bytes));
  T.setDecks(D.viadutos);
  return T;
})();
after(() => placeCityExtras('salto'));

test('Itaverá: cidade grande na escolha de mapas, ligada a Salto pelos dois lados do túnel', () => {
  assert.ok(D.lotes.length / 11 > 15000, 'construções');
  assert.equal(D.tunel.para, 'salto');
  assert.ok(MAPS.salto.tunnel.some(t => t.to === 'itavera'));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /data-map="itavera"/);
  assert.match(html, /option value="itavera"/);
  const kinds = new Set();
  for (let k = 5; k < D.lotes.length; k += 11) kinds.add(D.lotes[k]);
  for (let t = 0; t <= 17; t++) assert.ok(kinds.has(t), 'tipo de lote ' + t);
});

test('todas as ruas estão ligadas e, respeitando a mão das rotatórias, dá para ir e voltar de qualquer uma', () => {
  const N = net.adjacency.length;
  const reach = forward => {
    const seen = new Uint8Array(N), stack = [net.edges[0].a];
    seen[stack[0]] = 1;
    while (stack.length) {
      const v = stack.pop();
      for (const e of net.adjacency[v]) {
        const E = net.edges[e];
        if (E.oneWay && (forward ? E.a : E.b) !== v) continue;
        const u = E.a === v ? E.b : E.a;
        if (!seen[u]) seen[u] = 1, stack.push(u);
      }
    }
    return seen;
  };
  const go = reach(true), back = reach(false);
  net.edges.forEach((E, i) => assert.ok(go[E.a] && go[E.b] && back[E.a] && back[E.b], `rua ${D.nomes[E.n]} (${i}) isolada`));
  assert.ok(D.aneis.length > 40, 'rotatórias de mão única');
});

test('traçado sem retas longas: só trechos curtos ficam mais de 700 m sem virar', () => {
  for (const E of net.edges) {
    let run = 0, h = null;
    for (let k = 2; k < E.P.length; k += 2) {
      const dx = E.P[k] - E.P[k - 2], dz = E.P[k + 1] - E.P[k - 1], a = Math.atan2(dx, dz);
      if (h === null || Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h))) > 0.05) h = a, run = 0;
      run += Math.hypot(dx, dz);
      assert.ok(run < 700, D.nomes[E.n]);
    }
  }
});

test('relevo: a cidade tem morros e vale, e nenhuma rua passa de 18% nem tem degrau', () => {
  let lo = Infinity, hi = -Infinity;
  for (const [i, E] of net.edges.entries()) {
    if (net.roads[i].c === 9) continue;
    let py = null, px, pz;
    for (let s = 0; s <= E.L; s += 6) {
      let k = 0;
      while (k < E.acc.length - 2 && E.acc[k + 1] < s) k++;
      const t = (s - E.acc[k]) / (E.acc[k + 1] - E.acc[k] || 1), x = E.P[k * 2] + (E.P[k * 2 + 2] - E.P[k * 2]) * t, z = E.P[k * 2 + 1] + (E.P[k * 2 + 3] - E.P[k * 2 + 1]) * t;
      if (Math.hypot(x, z) > 2750) continue;
      const y = terrain.heightAt(x, z);
      lo = Math.min(lo, y), hi = Math.max(hi, y);
      if (py !== null) assert.ok(Math.abs(y - py) / (Math.hypot(x - px, z - pz) || 1) < 0.2, `${D.nomes[E.n]} em ${x.toFixed(0)}, ${z.toFixed(0)}: ${((y - py) / 6 * 100).toFixed(0)}%`);
      py = y, px = x, pz = z;
    }
  }
  assert.ok(hi - lo > 50, `desnível das ruas: ${(hi - lo).toFixed(0)} m`);
});

test('viadutos: emendam nas ruas sem degrau, sobem suave e deixam passar caminhão por baixo', () => {
  assert.equal(D.viadutos.length, 4);
  for (const v of D.viadutos) {
    const P = v.pts, n = P.length / 3;
    for (const i of [0, n - 1]) assert.ok(Math.abs(P[i * 3 + 1] - terrain.heightAt(P[i * 3], P[i * 3 + 2])) < 0.35, `${v.nome}: degrau na ponta`);
    let clear = Infinity;
    for (let i = 1; i < n; i++) {
      const L = Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 2] - P[i * 3 - 1]);
      assert.ok(Math.abs(P[i * 3 + 1] - P[i * 3 - 2]) / L < 0.11, v.nome + ': rampa');
      const q = net.nearest(P[i * 3], P[i * 3 + 2]);
      if (q && q[0] < q[2][4] && i > 3 && i < n - 4) clear = Math.min(clear, P[i * 3 + 1] - terrain.heightAt(P[i * 3], P[i * 3 + 2]));
    }
    assert.ok(clear > 5.2, `${v.nome}: vão livre ${clear.toFixed(1)} m`);
  }
  // quem está em cima fica em cima; quem passa por baixo, embaixo
  const v = D.viadutos[0].pts, m = Math.floor(v.length / 6) * 3, x = v[m], y = v[m + 1], z = v[m + 2];
  assert.ok(Math.abs(terrain.heightAt(x, z, y) - y) < 0.05);
  assert.ok(terrain.heightAt(x, z, terrain.heightAt(x, z)) < y - 5);
});

test('nenhum extra encosta em rua e cada um dá para a rua dele', () => {
  placeCityExtras('itavera');
  const extras = {
    boate: [CLUB_LAYOUT, clubWorldPoint, CLUB_LAYOUT.footprint], casa: [RESIDENCE_LAYOUT, residenceWorldPoint, RESIDENCE_LAYOUT.footprint],
    concessionária: [DEALER_LAYOUT, dealerWorldPoint, DEALER_LAYOUT.footprint], oficina: [WORKSHOP_LAYOUT, workshopWorldPoint, WORKSHOP_LAYOUT.footprint],
    'loja de motos': [MOTO_SHOP_LAYOUT, motoShopWorldPoint, MOTO_SHOP_LAYOUT.footprint],
    estacionamento: [PARKING_SITE, parkingWorld, { u0: LOT.u0, u1: HELIX.cu + HELIX.r1, v0: LOT.v0, v1: DECK.v1 }],
  };
  for (const [name, [L, world, f]] of Object.entries(extras)) {
    const parking = L === PARKING_SITE;
    for (let u = f.u0; u <= f.u1; u++) for (let v = f.v0 + (parking ? 0.6 : 0); v <= f.v1 - (parking ? 0 : 0.6); v++) {
      const p = world(u, v), q = net.nearest(p.x, p.z);
      assert.ok(!q || q[0] - q[2][4] > 1, `${name}: rua em ${u}, ${v}`);
      assert.ok(!terrain.deckAt(p.x, p.z, 1), `${name}: debaixo de um viaduto`);
    }
    const front = world(0, parking ? LOT.v0 - 1 : f.v1 + 0.5), q = net.nearest(front.x, front.z);
    assert.equal(D.nomes[q[2][5]], L.street, name);
    assert.ok(q[0] - q[2][4] < L.sidewalk + 1, `${name}: longe da calçada`);
  }
});

test('os serviços ficam espalhados pela cidade', () => {
  const S = CITY_SITES.itavera, F = FREIGHT_SITES.itavera;
  const all = [...Object.entries(S), ['carga', F.carga], ['descarga', F.descarga], ...GARAGE_SITES.itavera.map(g => [g.id, g]),
    ...restaurantsIn('itavera').map(r => [r.id, r.site]), ...D.postos.map(p => ['posto ' + p.id, p])];
  assert.equal(all.length, 6 + 2 + 3 + 12 + 9);
  for (const [a, p] of all) for (const [b, q] of all) if (a !== b) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 90, `${a} perto de ${b}: ${Math.hypot(p.x - q.x, p.z - q.z).toFixed(0)} m`);
  const quad = [0, 0, 0, 0];
  for (const [, p] of all) quad[(p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0)]++;
  assert.ok(Math.min(...quad) >= 5, 'quadrantes: ' + quad);
});

test('corridas: regiões diferentes, pouco trecho em comum e a altura segue os viadutos sem pular', () => {
  const list = RACES.filter(r => r.map === 'itavera' && !r.indoor), cells = new Map(), size = new Map();
  let decks = 0;
  for (const def of list) {
    const t = new RaceTrack(def);
    t.setGrade((x, z, ref) => terrain.heightAt(x, z, ref));
    const mine = new Set();
    for (let i = 4; i < t.n - 4; i++) {                   // sem meia-volta no meio da rua
      assert.ok(Math.hypot(t.x[i + 4] - t.x[i - 4], t.z[i + 4] - t.z[i - 4]) > 6, `${def.id}: volta sobre si mesma em ${t.x[i].toFixed(0)}, ${t.z[i].toFixed(0)}`);
    }
    for (let i = 0; i < t.n; i++) {
      if (i) assert.ok(Math.abs(t.ground[i] - t.ground[i - 1]) < 0.6, `${def.id}: degrau em ${t.x[i].toFixed(0)}, ${t.z[i].toFixed(0)}`);
      const d = terrain.deckAt(t.x[i], t.z[i]);
      if (d && Math.abs(d.y - t.ground[i]) < 0.05) decks++;
      mine.add(Math.floor(t.x[i] / 15) + ',' + Math.floor(t.z[i] / 15));
    }
    for (const k of mine) (cells.get(k) || cells.set(k, []).get(k)).push(def.id);
    size.set(def.id, mine.size);
  }
  assert.ok(decks * 2 > 900, 'metros de viaduto nas corridas: ' + decks * 2);
  for (const def of list) {
    const shared = [...cells.values()].filter(l => l.length > 1 && l.includes(def.id)).length;
    assert.ok(shared / size.get(def.id) < 0.35, `${def.id}: ${(shared / size.get(def.id) * 100).toFixed(0)}% em comum com outras`);
  }
});
