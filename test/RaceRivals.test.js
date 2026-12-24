import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Scene } from 'three';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { RaceRivals, KEEP_MS } from '../src/systems/race/RaceRivals.js';

const SERVER = JSON.parse(readFileSync(new URL('../server/src/main/resources/races.json', import.meta.url)));
const flush = () => new Promise(resolve => setImmediate(resolve));

function createRivals() {
  const log = { acquired: [], released: [] };
  const game = {
    scene: new Scene(),
    world: { map: null },
    vehicles: {
      assets: null,
      acquireModel: async id => (log.acquired.push(id), { scene: new Group() }),
      releaseModel: id => log.released.push(id),
    },
  };
  return { rivals: new RaceRivals(game), log };
}

const track = new RaceTrack(RACES.find(r => r.kind === 'circuit'));
const event = { id: 'e1', npcs: [1, 2, 3].map(slot => ({ slot, name: 'NPC' + slot, carId: 'chevette', color: '#ff0000', finishMs: 90000 })) };
const quiet = () => mock.method(console, 'warn', () => {});

test('monta um carro de NPC por quadro, não todos de uma vez', async () => {
  quiet();
  const { rivals, log } = createRivals();
  rivals.ensure(event, track);
  await flush();
  assert.equal(log.acquired.length, 3);
  const step = () => rivals.update(1 / 60, () => 0, [], false);
  // o modelo de teste não tem as peças de um carro de verdade: a montagem falha, é tratada e o modelo é devolvido
  step();
  assert.equal(log.released.length, 1);
  step();
  assert.equal(log.released.length, 2);
  step();
  assert.equal(log.released.length, 3);
  step();
  assert.equal(log.released.length, 3);
  mock.restoreAll();
});

test('NPC removido antes da montagem devolve o modelo e não monta nada', async () => {
  quiet();
  const { rivals, log } = createRivals();
  rivals.ensure({ id: 'e2', npcs: event.npcs.slice(0, 1) }, track);
  await flush();
  rivals.remove(null, { now: true });
  rivals.update(1 / 60, () => 0, [], false);
  assert.deepEqual(log.released, ['chevette']);
  assert.equal(rivals.list.length, 0);
  mock.restoreAll();
});

test('preload guarda o modelo por KEEP_MS e não carrega duas vezes', async () => {
  const { rivals, log } = createRivals();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    rivals.preload(['chevette', 'desconhecido']);
    rivals.preload(['chevette']);                 // já a caminho: nada de novo
    await flush();
    rivals.preload(['chevette']);                 // já guardado: nada de novo
    assert.equal(log.acquired.length, 1);
    mock.timers.tick(KEEP_MS - 1);
    assert.equal(log.released.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(log.released, ['chevette']);
  } finally {
    mock.timers.reset();
  }
});

test('flush solta os modelos guardados na hora e cancela os temporizadores', async () => {
  const { rivals, log } = createRivals();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    rivals.preload(['chevette']);
    await flush();
    rivals.flush();
    assert.deepEqual(log.released, ['chevette']);
    mock.timers.tick(KEEP_MS * 2);
    assert.equal(log.released.length, 1);         // sem liberação em dobro
  } finally {
    mock.timers.reset();
  }
});

test('NPCs andam sem pulos: velocidade contínua, desvio suave e chegada no tempo certo', () => {
  for (const id of ['praia-serra', 'salto-rodovia', 'vertical-subida']) {
    const t0 = new RaceTrack(RACES.find(r => r.id === id)), { rivals } = createRivals();
    const par = SERVER.find(r => r.id === id).par.golf_gti, pace = t0.total / par, npcs = [1, 2, 3, 4, 5].map(slot => ({ slot, name: 'N' + slot, carId: 'golf_gti', color: '#fff', finishMs: par * 1000 * (1.02 + slot * 0.04) }));
    rivals.ensure({ id, npcs }, t0);
    const dt = 1 / 60, me = { x: 0, z: 0, vx: 0, vz: 0 }, p = {}, arrived = new Map();
    let last = null;
    for (let t = -0.5; t < par * 1.3; t += dt) {
      // um jogador no meio do grid, ziguezagueando no ritmo dos rivais
      t0.point(Math.max(0, t) * pace, Math.sin(t * 0.6) * 1.5, p);
      me.x = p.x, me.z = p.z, me.vx = Math.sin(p.h) * pace, me.vz = Math.cos(p.h) * pace;
      rivals.update(dt, () => t, [me], false);
      const now = rivals.list.map(r => ({ s: r.s, lat: r.lat, latV: r.latV, vf: r.vf, x: r.proxy.state.x, z: r.proxy.state.z }));
      if (last) {
        now.forEach((c, i) => {
          const q = last[i], where = `${id} NPC ${i} em ${t.toFixed(1)} s`;
          assert.ok(c.s >= q.s - 1e-6, where + ': andou para trás');
          assert.ok(Math.abs(c.latV - q.latV) <= 5 * dt + 1e-6 || t <= dt, where + ': desvio brusco');
          assert.ok(Math.hypot(c.x - q.x, c.z - q.z) <= (Math.max(c.vf, q.vf) * 1.7 + 3) * dt, where + ': pulou');
          assert.ok(Math.abs(c.vf - q.vf) / dt < 20, `${where}: tranco de ${(Math.abs(c.vf - q.vf) / dt).toFixed(0)} m/s²`);
          if (c.s >= t0.total && !arrived.has(i)) arrived.set(i, t);
        });
      }
      last = now;
    }
    npcs.forEach((n, i) => assert.ok(Math.abs(arrived.get(i) - n.finishMs / 1000) < 0.05, `${id} NPC ${i} chegou em ${arrived.get(i)}, era ${n.finishMs / 1000}`));
  }
});
