import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PARKING_SITE, LEVELS, TOP, STOREY, levelY, DECK, HELIX, LOT, floorsAt, pickFloor, ceilingOf, parkingSolids, solidAtHeight,
  parkingCourses, parkingBays, rampHeight, RAMP_MAX_SLOPE, toWorld, toLocal,
} from '../src/environment/parking/ParkingLayout.js';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { garageSites } from '../src/environment/garage/GarageLayout.js';

const SERVER = JSON.parse(readFileSync(new URL('../server/src/main/resources/races.json', import.meta.url), 'utf8'));
const D = JSON.parse(readFileSync(new URL('../assets/maps/salto_de_pirapora/salto_de_pirapora.json', import.meta.url), 'utf8'));
const net = new RoadNetwork(D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) })), D.larguras);
const SOLIDS = parkingSolids();

/** Distância (positiva: fora) de um ponto local ao obstáculo. */
function gap(o, u, v) {
  if (o.r !== undefined) return Math.hypot(u - o.u, v - o.v) - o.r;
  const ca = Math.cos(o.a), sa = Math.sin(o.a), du = u - o.u, dv = v - o.v;
  const lu = du * ca + dv * sa, lv = -du * sa + dv * ca, ex = Math.abs(lu) - o.hu, ey = Math.abs(lv) - o.hv;
  return ex > 0 || ey > 0 ? Math.hypot(Math.max(ex, 0), Math.max(ey, 0)) : Math.max(ex, ey);
}

test('estacionamento: 7 níveis (térreo, 5 pisos e cobertura) e vagas de verdade', () => {
  assert.equal(LEVELS, 7);
  assert.ok(levelY(TOP) > 24);
  const bays = parkingBays();
  assert.ok(bays.length > 100, `${bays.length} vagas`);
  for (const b of bays) for (const o of SOLIDS) if (solidAtHeight(o, levelY(b.k))) assert.ok(gap(o, b.u, b.v) > 0.3, `vaga ${b.k}/${b.u} encostada`);
});

test('estacionamento: rampas suaves (até 10%) e sem degrau entre um ponto e outro', () => {
  assert.ok(RAMP_MAX_SLOPE <= 0.101, `inclinação ${RAMP_MAX_SLOPE}`);
  for (let k = 0; k < TOP; k++) {
    for (let u = -24; u < 24; u += 0.25) {
      const d = Math.abs(rampHeight(k, u + 0.25) - rampHeight(k, u));
      assert.ok(d / 0.25 <= RAMP_MAX_SLOPE + 1e-6, `rampa ${k} em ${u}`);
    }
    assert.ok(Math.abs(rampHeight(k, k % 2 ? 24 : -24) - levelY(k)) < 1e-9 && Math.abs(rampHeight(k, k % 2 ? -24 : 24) - levelY(k + 1)) < 1e-9);
  }
});

test('estacionamento: o piso é escolhido pela altura (rampas e espiral sobrepostas não se confundem)', () => {
  // no meio da faixa A há as rampas 0, 2 e 4 umas sobre as outras
  const list = floorsAt(0, -6.5);
  assert.ok(Math.abs(pickFloor(list, rampHeight(0, 0)) - rampHeight(0, 0)) < 1e-9);
  assert.ok(Math.abs(pickFloor(list, rampHeight(2, 0) + 0.2) - rampHeight(2, 0)) < 1e-9);
  // teto em cima do 3º piso, na circulação: a laje do 4º
  assert.ok(Math.abs(ceilingOf(floorsAt(0, 13.75), levelY(3)) - (levelY(4) - 0.32)) < 1e-9);
  // espiral: 6 voltas, uma a cada andar
  const h = floorsAt(HELIX.cu + HELIX.lane, HELIX.cv);
  assert.ok(h.length >= TOP, `${h.length} voltas`);
  // fora do prédio não há piso
  assert.equal(pickFloor(floorsAt(DECK.u0 - 20, 0), 0), null);
});

test('estacionamento: os percursos das provas são contínuos, têm piso e não encostam nas paredes do andar', () => {
  const c = parkingCourses();
  for (const [id, course] of Object.entries(c)) {
    for (let i = 0; i < course.pts.length; i++) {
      const [u, v, y] = course.pts[i];
      const f = pickFloor(floorsAt(u, v), y + 0.05);
      assert.ok(f !== null && Math.abs(f - y) < 0.12, `${id}: sem piso no ponto ${i}`);
      if (i) {
        const p = course.pts[i - 1], run = Math.hypot(u - p[0], v - p[1]);
        assert.ok(Math.abs(y - p[2]) <= Math.max(0.12, run * 0.11), `${id}: degrau no ponto ${i}`);
      }
      for (const o of SOLIDS) if (solidAtHeight(o, y)) assert.ok(gap(o, u, v) > 0.95, `${id}: ponto ${i} (${u.toFixed(1)}, ${v.toFixed(1)}, ${y.toFixed(1)}) encosta`);
    }
  }
  const lap = c.circuit.pts, a = lap[0], b = lap.at(-1);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 2 && Math.abs(a[2] - b[2]) < 0.01, 'a volta fecha');
  assert.ok(Math.max(...lap.map(q => q[2])) > levelY(TOP) - 0.01, 'a volta passa pela cobertura');
});

test('estacionamento: no terreno não passa rua, e fica longe das garagens', () => {
  for (let u = LOT.u0; u <= HELIX.cu + HELIX.r1; u += 3) {
    for (let v = LOT.v0 + 1; v <= DECK.v1; v += 3) {
      const inHelix = Math.hypot(u - HELIX.cu, v - HELIX.cv) <= HELIX.r1;
      if (u > DECK.u1 + 2.5 && !inHelix) continue;
      const p = toWorld(u, v), q = net.nearest(p.x, p.z);
      assert.ok(!q || q[0] > q[2][4] + 0.5, `rua dentro do terreno em (${u}, ${v})`);
    }
  }
  // a frente do pátio encosta na calçada da avenida
  const front = toWorld(-9, LOT.v0 - 3.5), q = net.nearest(front.x, front.z);
  assert.ok(q[0] < q[2][4] + 4, 'o pátio dá para a avenida');
  for (const site of garageSites('salto')) {
    const l = toLocal(site.x, site.z);
    assert.ok(Math.hypot(l.u, l.v) > 120, site.id);
  }
  const r = toLocal(PARKING_SITE.x, PARKING_SITE.z);
  assert.ok(Math.abs(r.u) < 1e-6 && Math.abs(r.v) < 1e-6);
});

test('provas do prédio: o servidor (sem altura) conta os checkpoints na ordem certa, sem pular andar', () => {
  for (const def of RACES.filter(r => r.indoor)) {
    const track = new RaceTrack(def), srv = SERVER.find(r => r.id === def.id), cps = srv.checkpoints, n = cps.length;
    // carro andando pela linha a 15 m/s, pacotes a 12 Hz (como o servidor recebe)
    const step = 15 / 12, total = track.total, p = {};
    let next = 0, worstEarly = 0;
    const real = track.checkpoints();
    for (let s = 0; s <= total + 0.01 && next < n * track.laps; s += step) {
      track.sample(Math.min(s, total), p);
      const c = cps[next % n];
      if (Math.hypot(p.x - c[0], p.z - c[1]) <= c[2]) {
        const lapS = Math.floor(next / n) * track.lap + real[next % n].s;
        worstEarly = Math.max(worstEarly, lapS - s);
        assert.ok(lapS - s < 12, `${def.id}: checkpoint ${next} contado ${(lapS - s).toFixed(1)} m antes`);
        next++;
      }
    }
    assert.equal(next, n * track.laps, `${def.id}: todos os checkpoints`);
  }
});
