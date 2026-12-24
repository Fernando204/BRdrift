import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { measureWheel, swapWheel, wrapWheel } from '../src/vehicles/WheelSwap.js';
import { axleRadii, rimSizes, tireLooks, wheelSetup } from '../src/vehicles/WheelSize.js';
import { isTire, TIRE_DESIGNS, tireGeometry } from '../src/vehicles/TireDesigns.js';
import { lodsOf } from '../src/vehicles/GeometryLods.js';
import { Session } from '../src/net/Session.js';

const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8'));
const { chevette, actros } = VEHICLES, near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const cylinder = (r, width, name) => {
  const mesh = new Mesh(new CylinderGeometry(r, r, width, 64).rotateZ(Math.PI / 2), new MeshStandardMaterial({ name }));
  return Object.assign(mesh, { name });
};
const wheel = (radius, flange, width) => new Group().add(cylinder(radius, width, 'Pneu'), cylinder(flange, width * 0.9, 'Aro'));
const sizeOf = o => { o.updateWorldMatrix(true, true); return new Box3().setFromObject(o).getSize(new Vector3()); };

test('todo modelo do catálogo tem desenho, e todo desenho está à venda', () => {
  assert.deepEqual(catalog.tireLooks.map(t => t.id).sort(), Object.keys(TIRE_DESIGNS).sort());
  assert.equal(isTire('toString'), false), assert.equal(isTire(null), false);
});

test('o pneu novo tem o raio e a largura do que saiu, em qualquer roda, aro e lado, e gira com ela', () => {
  const R = chevette.physics.wheelRadius, node = wheel(0.31, 0.2215, 0.2), design = { node, box: new Box3().setFromObject(node), flange: 0.2215 };
  for (const side of [1, -1]) for (const d of [null, design]) for (const rim of [null, ...rimSizes(chevette)]) for (const id of Object.keys(TIRE_DESIGNS)) {
    const own = wheel(R, chevette.wheelSize.flange, 0.157);
    own.position.set(0.66 * side, R, 0), new Group().add(own);
    const w = wrapWheel(own);
    measureWheel(w);
    own.rotation.x = 1.3;
    swapWheel(w, d, rim, chevette);
    const radius = w.radius, before = sizeOf(w.wheel.getObjectByName('Pneu'));
    swapWheel(w, d, rim, chevette, id);
    w.wheel.rotation.x = 0;
    const after = sizeOf(w.tire);
    assert.equal(w.radius, radius), near(after.x, before.x, 2e-4), near(after.y / 2, radius, 2e-4);
    let tires = 0;
    w.wheel.traverse(o => { if (o.isMesh && /Pneu/.test(o.material.name)) tires++; });
    assert.equal(tires, 1), assert.ok(w.tire.parent === w.wheel);
    swapWheel(w, null);
    assert.equal(w.wheel, own), assert.equal(own.visible, true), assert.equal(w.tire, null);
  }
});

test('modelo com pneu e aro no mesmo material: só a borracha sai', () => {
  const one = new MeshStandardMaterial({ name: 'Plastico_Preto' }), own = wheel(0.3, 0.2, 0.18);
  for (const m of own.children) m.material = one;
  own.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), one));
  own.position.set(0.7, 0.3, 0), new Group().add(own);
  const w = wrapWheel(own);
  measureWheel(w);
  swapWheel(w, null, null, { ...chevette, wheelSize: { ...chevette.wheelSize, flange: 0.2 } }, 'slick');
  near(sizeOf(w.tire).y / 2, 0.3, 2e-4);
  assert.ok(w.wheel.getObjectsByProperty('isMesh', true).length >= 3);
  own.traverse(o => o.isMesh && assert.ok(o.geometry.index.count > 0, 'a roda original não é tocada'));
});

test('malha: normais unitárias para fora, sem número inválido, e níveis de detalhe menores', () => {
  for (const id of Object.keys(TIRE_DESIGNS)) {
    const g = tireGeometry(id, { radius: 0.32, bead: 0.24, seat: 0.1, half: 0.115 }), { position: P, normal: N, uv } = g.attributes;
    for (let i = 0; i < P.count; i++) {
      near(Math.hypot(N.getX(i), N.getY(i), N.getZ(i)), 1, 1e-5);
      assert.ok(Number.isFinite(uv.getX(i) + uv.getY(i) + P.getX(i)) && uv.getY(i) > 0 && uv.getY(i) < 1);
    }
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), I = g.index;
    for (let i = 0; i < I.count; i += 3) {
      a.fromBufferAttribute(P, I.getX(i)), b.fromBufferAttribute(P, I.getX(i + 1)).sub(a), c.fromBufferAttribute(P, I.getX(i + 2)).sub(a);
      if (b.cross(c).length() > 1e-9) assert.ok(b.dot(n.fromBufferAttribute(N, I.getX(i))) > 0, id);
    }
    assert.ok(I.count / 3 < 9500);
    const lods = lodsOf(g);
    assert.ok(lods[2].length < lods[0].length && lods[4].length < lods[2].length);
  }
});

test('cada eixo tem o seu pneu; a traseira sem escolha segue a dianteira; o caminhão não troca', () => {
  assert.deepEqual(tireLooks(chevette, {}), { front: null, rear: null });
  assert.deepEqual(tireLooks(chevette, { tireLook: 'slick' }), { front: 'slick', rear: 'slick' });
  assert.deepEqual(tireLooks(chevette, { tireLook: 'slick', tireLookRear: 'original' }), { front: 'slick', rear: null });
  assert.equal(wheelSetup(chevette, { tireLookRear: 'drift' }).rear.tire, 'drift');
  assert.deepEqual(tireLooks(actros, { tireLook: 'slick' }), { front: null, rear: null });
});

test('é só visual: o raio da física não muda, e nada do carro que anda lê o modelo do pneu', () => {
  assert.deepEqual(axleRadii(chevette, { tireLook: 'slick', rimRear: 17 }), axleRadii(chevette, { rimRear: 17 }));
  for (const file of ['TireModel', 'Chassis', 'Tuning', 'ChassisParts', 'VehicleController'])
    assert.doesNotMatch(readFileSync(new URL(`../src/vehicles/${file}.js`, import.meta.url), 'utf8'), /tireLook|TireDesigns/);
});

test('preço: cada modelo uma vez por carro, valendo para os dois eixos', () => {
  const s = Object.create(Session.prototype);
  s.catalog = catalog;
  const cost = look => s.wheelItems({ carId: 'chevette', ...look }, wheelSetup(chevette, look)).reduce((n, [, p]) => n + p, 0);
  const price = id => catalog.tireLooks.find(t => t.id === id).price;
  assert.equal(cost({ tireLook: 'drift' }), price('drift'));
  assert.equal(cost({ tireLook: 'drift', tireLookRear: 'slick' }), price('drift') + price('slick'));
  assert.equal(cost({ tireLook: 'drift', tireLookRear: 'slick', tireLooksOwned: ['slick'] }), price('drift'));
  assert.equal(s.tiresFor('actros').length, 0), assert.equal(s.tiresFor('chevette').length, 5);
});
