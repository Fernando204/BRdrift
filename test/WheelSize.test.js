import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { axleRadii, dropLimit, rimSizes, tireSize, wheelSetup } from '../src/vehicles/WheelSize.js';
import { measureWheel, swapWheel, wrapWheel } from '../src/vehicles/WheelSwap.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { tuningFor } from '../src/vehicles/Tuning.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';

const cars = Object.entries(VEHICLES).filter(([, c]) => c.wheelSize);
const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8'));
const { chevette, civic, actros } = VEHICLES;
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);

test('os aros do servidor são os do jogo, e o aro de fábrica está entre eles', () => {
  for (const [id, config] of Object.entries(VEHICLES)) {
    const car = catalog.cars.find(c => c.id === id);
    if (car) assert.deepEqual(car.rims || [], rimSizes(config), id);
  }
  for (const [id, c] of cars) assert.ok(rimSizes(c).includes(c.wheelSize.stock), id);
});

test('toda medida cabe no carro: raio a no máximo 4% do de fábrica, e o que cresce cabe no curso do para-lama', () => {
  for (const [id, c] of cars) {
    for (const rim of rimSizes(c)) {
      const t = tireSize(c, rim), grown = c.physics.wheelRadius * (t.ratio - 1);
      assert.ok(Math.abs(t.ratio - 1) <= 0.04, `${id} aro ${rim}: ${t.ratio}`);
      assert.ok(grown <= (c.suspension?.maxDrop ?? 0) + 1e-9, `${id} aro ${rim}: cresce ${grown}`);
    }
    near(tireSize(c, null).ratio, 1), near(tireSize(c, c.wheelSize.stock).ratio, 1);
  }
});

test('cada eixo tem o seu modelo e o seu aro; sem escolha na traseira ela segue a dianteira', () => {
  assert.deepEqual(wheelSetup(chevette, { wheels: 'malha' }), { front: { id: 'malha', rim: null, color: null, tire: null }, rear: { id: 'malha', rim: null, color: null, tire: null } });
  assert.deepEqual(wheelSetup(chevette, { wheels: 'multirraios', wheelsRear: 'tala_funda', rimFront: 15, rimRear: 17 }),
    { front: { id: 'multirraios', rim: 15, color: null, tire: null }, rear: { id: 'tala_funda', rim: 17, color: null, tire: null } });
  assert.deepEqual(wheelSetup(chevette, { wheels: 'malha', wheelsRear: 'original', rimFront: 22 }), { front: { id: 'malha', rim: null, color: null, tire: null }, rear: { id: null, rim: null, color: null, tire: null } });
  assert.deepEqual(wheelSetup(actros, { rimFront: 17 }).front, { id: null, rim: null, color: null, tire: null });
});

/** Carro com rodas de fábrica ou com os aros dados, já com o chassi da física. */
function controller(config, setup) {
  const ctrl = new VehicleController(config);
  if (setup) ctrl.tuning = tuningFor(config, setup);
  return ctrl;
}

test('o raio do eixo de tração vai para a física: mesmo rpm, outra velocidade', () => {
  assert.equal(controller(chevette, {}).physics.wheelRadius, chevette.physics.wheelRadius);
  // Chevette traciona atrás, Civic na frente
  for (const [config, driven] of [[chevette, 'rear'], [civic, 'front']]) {
    const setup = { rimFront: 13, rimRear: 17 }, radii = axleRadii(config, setup), P = controller(config, setup).physics;
    assert.ok(radii.rear > radii.front);
    near(P.wheelRadius, radii[driven]), near(P.wheelRadiusFront, radii.front), near(P.wheelRadiusRear, radii.rear);
  }
  const map = { surfaceUnder(_s, r) { r.onRoad = true, r.distance = 0; }, forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {} };
  const rpmAt = setup => {
    const ctrl = controller(chevette, setup), s = ctrl.state;
    ctrl.engineOn = true, ctrl.manual = true, ctrl.gear = 3, ctrl.rpm = 3500, s.vz = s.vf = 20;
    for (let i = 0; i < 60; i++) s.vz = s.vf = 20, s.vx = 0, PhysicsSystem.step(ctrl, { accel: false, brake: false, handbrake: false, steer: 0 }, map, 1 / 60);
    return ctrl.rpm;
  };
  const ratio = tireSize(chevette, 17).ratio;
  near(rpmAt({}) / rpmAt({ rimFront: 17, rimRear: 17 }), ratio, 0.004);      // pneu maior: menos giro na mesma velocidade
});

test('o pneu que cresceu ergue o centro de gravidade e tira do rebaixamento o que ocupou do para-lama', () => {
  const grown = chevette.physics.wheelRadius * (tireSize(chevette, 17).ratio - 1), max = chevette.suspension.maxDrop;
  near(dropLimit(chevette, grown), max - grown), near(dropLimit(chevette, -0.01), max);
  const P0 = controller(chevette, {}).physics, P1 = controller(chevette, { rimFront: 17, rimRear: 17 }).physics;
  near(P1.cgHeight - P0.cgHeight, grown);
});

/** Roda de teste: pneu (raio R, largura W) e aro (raio da aba f), com o eixo em x. */
function wheel(R, f, W) {
  const node = new Group();
  for (const [name, r, w] of [['Pneu', R, W], ['Aro', f, W * 0.9]]) {
    const m = new Mesh(new CylinderGeometry(r, r, w, 48).rotateZ(Math.PI / 2), new MeshStandardMaterial());
    m.name = name, node.add(m);
  }
  return node;
}
const radiusOf = (w, name) => {
  w.pivot.parent.updateMatrixWorld(true);
  const box = new Box3().setFromObject(w.wheel.getObjectByName(name)), s = box.getSize(new Vector3()), c = box.getCenter(new Vector3());
  return { radius: s.y / 2, width: s.x, y: c.y, outer: Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) };
};

test('a malha segue a medida: aro e pneu com o raio da física, centrados no cubo, sem sair do para-lama', () => {
  const { stock, flange } = chevette.wheelSize, R = chevette.physics.wheelRadius;
  const node = wheel(0.31, 0.2215, 0.2), design = { node, box: new Box3().setFromObject(node), flange: 0.2215 };
  for (const side of [1, -1]) {
    const root = new Group(), own = wheel(R, flange, 0.157);
    own.position.set(0.66 * side, R, 0), root.add(own);
    const w = wrapWheel(own);
    measureWheel(w);
    const face = radiusOf(w, 'Pneu').outer;
    for (const rim of rimSizes(chevette)) {
      for (const d of [null, design]) {
        swapWheel(w, d, rim, chevette);
        const t = tireSize(chevette, rim), tire = radiusOf(w, 'Pneu'), ring = radiusOf(w, 'Aro');
        near(tire.radius, R * t.ratio, 1e-6), near(w.radius, R * t.ratio, 1e-6), near(tire.y, R, 1e-6);
        near(tire.width, 0.157 * t.widthRatio, 1e-6), near(tire.outer, face, 1e-6);
        if (d) near(ring.radius, t.flange, 1e-3);
        else if (rim === stock) near(ring.radius, flange, 1e-6);
        assert.ok(ring.radius < tire.radius - 0.025, 'sobra flanco de pneu');
      }
    }
    swapWheel(w, null);
    assert.equal(w.wheel, own), assert.equal(own.visible, true), near(w.radius, w.fit.radius);
  }
});
