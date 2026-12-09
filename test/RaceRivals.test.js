import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Scene } from 'three';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { RaceRivals, KEEP_MS } from '../src/systems/race/RaceRivals.js';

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
