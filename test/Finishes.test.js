import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';
import { FINISHES, colorName, finishOf, paintMaterial } from '../src/vehicles/Finishes.js';
import { paintWheel, rimMaterial } from '../src/vehicles/WheelSwap.js';
import { wheelColors, wheelSetup } from '../src/vehicles/WheelSize.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

test('prateado, cromado e dourado são metal; outra cor devolve o brilho da pintura', () => {
  assert.deepEqual(FINISHES.map(f => f.name), ['Prateado', 'Cromado', 'Dourado']);
  const m = new MeshPhysicalMaterial({ metalness: 0.18, roughness: 0.3 });
  for (const f of FINISHES) {
    paintMaterial(m, f.hex.toUpperCase());
    assert.deepEqual([m.metalness, m.roughness], [f.metalness, f.roughness]);
    assert.equal('#' + m.color.getHexString(), f.hex, 'a cor guardada é a mesma que se lê de volta');
  }
  paintMaterial(m, '#c4161c');
  assert.deepEqual([m.metalness, m.roughness], [0.18, 0.3]);
  assert.equal(finishOf('#c4161c'), null);
  assert.equal(colorName('#c4161c'), '#c4161c');
  // nenhum carro já existente muda de brilho sozinho
  for (const v of Object.values(VEHICLES)) for (const c of v.colors) assert.equal(finishOf(c), null);
});

test('cor das rodas por eixo: a traseira segue a dianteira se não tiver a dela', () => {
  assert.deepEqual(wheelColors({}), { front: null, rear: null });
  assert.deepEqual(wheelColors({ wheelColor: '#e8ebee' }), { front: '#e8ebee', rear: '#e8ebee' });
  assert.deepEqual(wheelColors({ wheelColor: '#e8ebee', wheelColorRear: 'original' }), { front: '#e8ebee', rear: null });
  assert.equal(wheelSetup(VEHICLES.chevette, { wheelColorRear: '#d9a23a' }).rear.color, '#d9a23a');
});

test('pinta só o aro, sem mexer nas outras rodas, e volta à cor do modelo', () => {
  const box = n => new BoxGeometry(1, 1, 1, n), rim = new MeshStandardMaterial({ name: 'Aro_Prata', color: 0xc4c8cd, metalness: 0.95 });
  const parts = [['Aro_Preto', 1], ['Labio_Polido', 9], ['Pneu_Esportivo', 9]].map(([name, n]) => [new MeshStandardMaterial({ name }), n]);
  const wheel = () => { const g = new Group(); g.add(new Mesh(box(4), rim), ...parts.map(([m, n]) => new Mesh(box(n), m))); return { wheel: g }; };
  const a = wheel(), b = wheel();
  assert.equal(rimMaterial(a.wheel), 'Aro_Prata');
  paintWheel(a, '#d9a23a');
  assert.equal(a.wheel.children[0].material.color.getHexString(), 'd9a23a');
  assert.equal(b.wheel.children[0].material, rim, 'a outra roda, que divide o material, não muda');
  assert.deepEqual(a.wheel.children.slice(1).map(o => o.material), parts.map(p => p[0]));
  paintWheel(a, null);
  assert.equal(a.wheel.children[0].material, rim);
  const truck = { wheel: new Group() };
  truck.wheel.add(new Mesh(box(1), new MeshStandardMaterial({ name: 'da2458ad_dds' })));
  paintWheel(truck, '#d9a23a');
  assert.ok(!truck.paint, 'roda sem material de aro fica como é');
});
