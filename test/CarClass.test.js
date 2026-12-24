import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASSES, carNote, classBand, classOf, parForNote, rivalCars, rivalPar } from '../src/systems/race/CarClass.js';
import { CLASS_DATA } from '../src/systems/race/classes.data.js';
import { RACES } from '../src/systems/race/races.data.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

const server = JSON.parse(readFileSync(new URL('../server/src/main/resources/classes.json', import.meta.url)));
const races = JSON.parse(readFileSync(new URL('../server/src/main/resources/races.json', import.meta.url)));

test('classes.json do servidor é a mesma tabela do jogo e as notas dos exemplos conferem', () => {
  const { examples, ...table } = server;
  assert.deepEqual(table, CLASS_DATA);
  for (const x of examples) assert.equal(carNote(x.carId, x), x.note, JSON.stringify(x));
});

test('a nota acompanha a física: 90% das preparações a menos de 70 pontos', () => {
  const off = server.examples.filter(x => !x.nitroKit && x.carId !== 'actros' && Math.abs(x.note - x.physics) > 70);
  assert.ok(off.length <= server.examples.length * 0.1, off.length + ' fora');
});

test('todo carro e todo percurso estão na tabela (rode tools/gerar_classes.mjs)', () => {
  assert.deepEqual(Object.keys(CLASS_DATA.cars).sort(), Object.keys(VEHICLES).sort());
  for (const r of RACES) {
    const t = CLASS_DATA.ladder[r.id];
    assert.ok(t, r.id);
    for (let i = 1; i < t.length; i++) assert.ok(t[i] <= t[i - 1], r.id + ': nota maior, tempo menor');
  }
});

test('preparar o carro sobe a nota e pode mudar a classe', () => {
  assert.equal(classOf(carNote('chevette')), 'D');
  assert.ok(carNote('chevette', { turbo: 3 }) > carNote('chevette') + 60);
  assert.equal(classOf(carNote('chevette', { turbo: 3 })), 'C');
  assert.equal(classOf(0), 'D');
  assert.equal(classOf(999), 'S');
  assert.ok(carNote('carro-que-nao-existe', { engine: 'nenhum', turbo: 99, parts: { nada: 3 } }) >= 0);
});

test('rivais: carros da classe e ritmo perto do seu, original ou preparado', () => {
  for (const c of CLASSES) assert.ok(rivalCars(c.id).length >= 3 && !rivalCars(c.id).includes('actros'), c.id);
  for (const r of races) for (const id of Object.keys(VEHICLES)) {
    for (const setup of [{}, { turbo: 3 }]) {
      const note = carNote(id, setup), mine = parForNote(r.id, id, r.par[id], note), rival = rivalPar(r.id, id, r.par[id], note);
      assert.ok(Math.abs(rival / mine - 1) < 0.065, `${r.id} ${id}: ${rival} x ${mine}`);
      const [lo, hi] = classBand(classOf(note));
      if (note > (lo + hi) / 2) assert.ok(rival >= mine - 1e-9, 'acima do meio da classe: vantagem');
    }
  }
});
