import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rollFish, castSpot, fishPrice, createFight, stepFight } from '../src/systems/FishRules.js';

// a lista de peixes é a do servidor (o jogo recebe pelo /api/catalog)
const FISH = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8')).fish;
const seeded = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test('perto da areia só saem peixes de praia; mar adentro aparecem os grandes', () => {
  const rnd = seeded(7), near = new Set(), far = new Set();
  for (let i = 0; i < 3000; i++) near.add(rollFish(FISH, 10, rnd).species), far.add(rollFish(FISH, 250, rnd).species);
  assert.deepEqual([...near].sort(), ['sardinha', 'tainha']);
  for (const id of ['dourado', 'garoupa', 'bonito']) assert.ok(far.has(id), id);
});

test('o peso fica dentro do que a espécie alcança e o preço é peso × preço do kg', () => {
  const rnd = seeded(3);
  for (let i = 0; i < 2000; i++) {
    const f = rollFish(FISH, 300, rnd), s = FISH.find(x => x.id === f.species);
    assert.ok(f.weightKg >= s.minKg && f.weightKg <= s.maxKg, `${f.species} ${f.weightKg}`);
  }
  const robalo = FISH.find(x => x.id === 'robalo'), sardinha = FISH.find(x => x.id === 'sardinha');
  assert.equal(fishPrice(robalo, 2), 30);
  assert.equal(fishPrice(sardinha, 0.01), 1);
});

test('dá para pescar até o maior peixe soltando nas corridas; segurando sempre a linha arrebenta', () => {
  for (const s of FISH) {
    const f = createFight(s, s.maxKg, seeded(11));
    let result = null;
    for (let t = 0; t < 120 && !result; t += 1 / 30) result = stepFight(f, 1 / 30, f.run <= 0 && f.tension < 0.75);
    assert.equal(result, 'landed', s.id);
    assert.ok(f.time > 3 && f.time < 60, `${s.id} levou ${f.time.toFixed(1)} s`);
  }
  const brave = FISH.find(x => x.id === 'dourado'), f = createFight(brave, brave.maxKg, seeded(5));
  let result = null;
  for (let t = 0; t < 120 && !result; t += 1 / 30) result = stepFight(f, 1 / 30, true);
  assert.equal(result, 'broke');
});

test('nos lagos só saem peixes de água doce, e no mar nenhum deles', () => {
  const rnd = seeded(9), fresh = new Set(FISH.filter(s => s.fresh).map(s => s.id));
  for (let i = 0; i < 1500; i++) {
    assert.ok(fresh.has(rollFish(FISH, 40, rnd, true).species));
    assert.ok(!fresh.has(rollFish(FISH, 300, rnd).species));
  }
});

test('da margem, a boia cai na água à frente; longe dela ou de costas não há onde pescar', () => {
  const water = (x, z) => (z > 0 ? { y: 0, distance: z, fresh: true } : null);   // lago para z > 0
  const s = castSpot(water, 0, -2, 0);
  assert.ok(s.z > 0 && Math.abs(s.x) < 1e-9 && Math.abs(s.distance - 7) < 1e-9);
  assert.ok(castSpot(water, 0, -2, 1.2).z > 0);
  assert.equal(castSpot(water, 0, -2, Math.PI), null);
  assert.equal(castSpot(water, 0, -12, 0), null);
});
