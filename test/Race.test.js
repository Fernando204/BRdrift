import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack, RivalPace, TRACK } from '../src/systems/race/RaceTrack.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { accelerationCurve } from '../src/vehicles/PerformanceEstimate.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { garageSites } from '../src/environment/garage/GarageLayout.js';

const SERVER = JSON.parse(readFileSync(new URL('../server/src/main/resources/races.json', import.meta.url), 'utf8'));
const MAPS = { salto: '../assets/maps/salto_de_pirapora/salto_de_pirapora.json', praia: '../assets/maps/enseada_do_sol/enseada_do_sol.json', aurora: '../assets/maps/aurora/aurora.json', itavera: '../assets/maps/itavera/itavera.json' };
const networks = {};
const network = map => networks[map] ||= (() => {
  const D = JSON.parse(readFileSync(new URL(MAPS[map], import.meta.url), 'utf8'));
  return new RoadNetwork(D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) })), D.larguras);
})();

const STREET = RACES.filter(r => !r.indoor);

test('corridas: percursos de rua em cada cidade e 5 provas em cada edifício-garagem; o servidor tem a mesma lista', () => {
  assert.equal(STREET.filter(r => r.map === 'salto').length, 3);
  assert.equal(STREET.filter(r => r.map === 'praia').length, 3);
  assert.equal(STREET.filter(r => r.map === 'aurora').length, 4);
  assert.equal(STREET.filter(r => r.map === 'itavera').length, 8);
  for (const map of ['salto', 'aurora', 'itavera']) assert.equal(RACES.filter(r => r.indoor && r.map === map).length, 5);
  assert.deepEqual(SERVER.map(r => r.id), RACES.map(r => r.id));
  for (const r of RACES) assert.equal(SERVER.find(x => x.id === r.id).mode, r.mode, r.id);
});

test('corridas: checkpoints, distância, voltas e prêmios do servidor batem com o percurso do jogo', () => {
  for (const def of RACES) {
    const track = new RaceTrack(def), srv = SERVER.find(r => r.id === def.id), cps = track.checkpoints();
    assert.equal(srv.laps, track.laps, def.id);
    assert.ok(Math.abs(srv.length - track.total) < 0.2, `${def.id}: ${srv.length} x ${track.total}`);
    assert.deepEqual(srv.prize, def.prize, def.id);
    assert.equal(srv.checkpoints.length, cps.length, def.id);
    cps.forEach((c, i) => {
      const [x, z, r] = srv.checkpoints[i];
      assert.ok(Math.hypot(x - c.x, z - c.z) < 0.2 && Math.abs(r - c.r) < 0.2, `${def.id} checkpoint ${i}`);
    });
    const start = track.sample(0);
    assert.ok(Math.hypot(srv.start[0] - start.x, srv.start[1] - start.z) < 0.2, def.id + ': largada');
    assert.ok(def.prize[0] > def.prize[1] && def.prize[1] > def.prize[2], def.id + ': prêmios em ordem');
  }
});

test('corridas: tempo de referência de cada carro (o do servidor) é o que o jogo calcula', () => {
  for (const def of RACES) {
    const track = new RaceTrack(def), srv = SERVER.find(r => r.id === def.id);
    for (const id of Object.keys(VEHICLES)) {
      const par = track.parTime(accelerationCurve(VEHICLES[id]));
      assert.ok(Math.abs(par - srv.par[id]) < 0.05, `${def.id} ${id}: ${par} x ${srv.par[id]}`);
    }
    assert.ok(srv.par.porsche < srv.par.chevette, def.id + ': Porsche mais rápido que o Chevette');
    const avg = track.total / srv.par.chevette, [lo, hi] = def.indoor ? [6, 20] : [12, 45];   // no prédio: curvas fechadas
    assert.ok(avg > lo && avg < hi, `${def.id}: média do Chevette ${avg.toFixed(1)} m/s`);
  }
});

test('corridas: a linha, o grid e os checkpoints ficam no asfalto', () => {
  for (const def of STREET) {
    const track = new RaceTrack(def), net = network(def.map), p = {};
    const off = (x, z) => {
      const q = net.nearest(x, z), ground = q ? q[0] - q[2][4] : Infinity;
      return ground > -0.8 && net.halfWidths[9] ? Math.min(ground, net.project(x, z, true).d - net.halfWidths[9]) : ground;   // em cima de um viaduto
    };
    for (let s = track.minS; s <= (track.closed ? track.lap : track.maxS); s += 4) {
      track.sample(s, p);
      assert.ok(off(p.x, p.z) < 0.5, `${def.id}: linha fora do asfalto em s=${s}`);
    }
    const slots = [];
    for (let i = 0; i < TRACK.SLOTS; i++) {
      const g = track.gridSlot(i);
      assert.ok(g.s < 0, `${def.id}: vaga ${i} atrás da linha`);
      assert.ok(off(g.x, g.z) < -0.8, `${def.id}: vaga ${i} dentro da rua`);
      for (const o of slots) assert.ok(Math.hypot(o.x - g.x, o.z - g.z) > 2.5, `${def.id}: vagas ${i} encostadas`);
      slots.push(g);
    }
    for (const c of track.checkpoints()) assert.ok(off(c.x, c.z) < 0.5, `${def.id}: checkpoint fora da rua`);
  }
});

test('corridas: as largadas não ficam na frente das garagens nem umas das outras', () => {
  const starts = STREET.map(def => ({ def, p: new RaceTrack(def).sample(0) }));
  for (const a of starts) {
    for (const site of garageSites(a.def.map)) assert.ok(Math.hypot(site.x - a.p.x, site.z - a.p.z) > 45, `${a.def.id} x ${site.id}`);
    for (const b of starts) if (a !== b && a.def.map === b.def.map) assert.ok(Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) > 120, `${a.def.id} x ${b.def.id}`);
  }
});

test('piloto NPC: sai da vaga, nunca anda para trás e cruza a chegada no tempo que o servidor sorteou', () => {
  for (const def of RACES) {
    const track = new RaceTrack(def), curve = accelerationCurve(VEHICLES.civic);
    const finish = track.parTime(accelerationCurve(VEHICLES.chevette)) * 1.1;
    const pace = new RivalPace(track, curve, 3, finish, 1234);
    assert.equal(pace.at(-1), track.gridSlot(3).s);
    let prev = -Infinity;
    for (let t = 0; t <= finish + 20; t += 0.25) {
      const s = pace.at(t);
      assert.ok(s >= prev - 1e-6, `${def.id}: voltou em t=${t}`);
      prev = s;
    }
    assert.ok(Math.abs(pace.at(finish - 1e-3) - track.total) < 3, `${def.id}: chegada no tempo`);
    assert.ok(pace.at(finish + 30) - track.total < 95, `${def.id}: para logo depois da chegada`);
  }
});

test('pista: projeção acha a distância de corrida (com voltas) e respeita o trecho pedido', () => {
  const def = RACES.find(r => r.kind === 'circuit' && r.laps > 1), track = new RaceTrack(def);
  const s = track.lap + 150, p = track.point(s, 1.5);
  const proj = track.project(p.x, p.z, s - 20);
  assert.ok(Math.abs(proj.s - s) < 2.5 && proj.d < 2, `${proj.s} x ${s}`);
  const limited = track.project(p.x, p.z, 0, -10, 100);      // fora do trecho: fica longe e no limite
  assert.ok(limited.d > 20);
});
