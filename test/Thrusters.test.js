import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { estimatePerformance } from '../src/vehicles/PerformanceEstimate.js';
import { THRUSTER_LEVELS, thrustersFor, thrusterCruise, thrusterStep } from '../src/vehicles/Thrusters.js';
import { tuningFor } from '../src/vehicles/Tuning.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';

const truck = VEHICLES.actros;
const coupled = { ...truck, name: truck.name + ' (carreta)', physics: { ...truck.physics, ...truck.trailer.coupledPhysics } };

test('só o caminhão aceita os ultra propulsores', () => {
  assert.ok(thrustersFor(truck, 1));
  assert.equal(thrustersFor(truck, 0), null);
  assert.equal(thrustersFor(VEHICLES.chevette, 4), null);
  assert.equal(tuningFor(VEHICLES.chevette, { thrusters: 4 }).thrusters, null);
  assert.equal(thrustersFor(truck, 9).level, 4);          // nível inválido fica no máximo
});

test('cada nível leva o caminhão exatamente à velocidade máxima dele, com e sem carreta', () => {
  const stock = estimatePerformance(truck, {});
  for (const cfg of [truck, coupled]) {
    for (const lv of THRUSTER_LEVELS.slice(1)) {
      const r = estimatePerformance(cfg, { thrusters: lv.level }, { thrusters: true, maxSeconds: 120 });
      assert.ok(Math.abs(r.topSpeed - lv.topSpeedKmh) < 1.5, `${cfg.name} N${lv.level}: ${r.topSpeed}`);
      assert.ok(r.zeroTo100 < stock.zeroTo100 / 2, 'muito mais força que o motor');
    }
  }
  // ligados mas desligados pela tecla: só o motor
  assert.ok(Math.abs(estimatePerformance(truck, { thrusters: 4 }).topSpeed - stock.topSpeed) < 0.5);
});

test('o consumo de diesel cresce muito a cada nível', () => {
  let prev = null;
  for (const lv of THRUSTER_LEVELS.slice(1)) {
    const c = thrusterCruise(truck, lv.level);
    assert.ok(c.kmL < truck.fuel.highwayKmL, 'gasta mais que o motor na estrada');
    if (prev) assert.ok(c.lph > prev.lph * 2 && c.kmL < prev.kmL * 0.6, `N${lv.level}`);
    assert.ok(thrusterCruise(truck, lv.level, true).kmL < c.kmL, 'com a carreta gasta mais');
    prev = c;
  }
});

test('só empurram ligados, com o motor ligado e acelerando; desligados não gastam nada', () => {
  const ctrl = new VehicleController(truck), T = thrustersFor(truck, 2), dt = 1 / 60;
  ctrl.engineOn = true;
  for (let i = 0; i < 60; i++) thrusterStep(ctrl, T, truck.physics, 10, 1, true, dt);
  assert.equal(ctrl.thrust, 0);
  assert.equal(ctrl.thrustFuelLph, 0);
  ctrl.thrustersOn = true;
  thrusterStep(ctrl, T, truck.physics, 10, 0, true, dt);
  assert.equal(ctrl.thrust, 0);
  assert.ok(ctrl.thrustFuelLph > 0, 'chama-piloto');
  for (let i = 0; i < 120; i++) thrusterStep(ctrl, T, truck.physics, 10, 1, true, dt);
  assert.ok(ctrl.thrust > truck.physics.mass * T.accel * 0.95);
  ctrl.thrustersBlocked = true;                // corrida/táxi
  for (let i = 0; i < 60; i++) thrusterStep(ctrl, T, truck.physics, 10, 1, true, dt);
  assert.ok(ctrl.thrust < 1);
});
