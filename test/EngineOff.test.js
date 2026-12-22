import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { electricalState } from '../src/vehicles/VehicleElectrics.js';
import { GAME } from '../src/utils/Constants.js';

// Carro desligado: nenhum pedal vira força, o freio parado não engata a ré, a inércia continua e as luzes seguem o motor.

const DT = GAME.physicsStep, NADA = { accel: 0, brake: 0, handbrake: 0, steer: 0 };
/** Pista reta; com rampa, a altura cai `slope` por metro em +z. */
const pista = (slope = 0) => ({
  terrain: { active: slope !== 0, heightAt: (_x, z) => -slope * z, gradientAt(_x, _z, out) { out.gx = 0; out.gz = -slope; return out; } },
  surfaceUnder(s, out) { out.onRoad = true; out.distance = 0; out.base = -slope * s.z; out.height = out.base + 0.04; return out; },
  surfaceHeight(x, z) { return 0.04 - slope * z; },
  forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {},
});
const PLANO = pista();
const run = (ctrl, input, seconds, map = PLANO) => { for (let t = 0; t < seconds; t += DT) PhysicsSystem.step(ctrl, { ...NADA, ...input }, map, DT); return ctrl.state; };
const car = (id, on = false) => Object.assign(new VehicleController(VEHICLES[id]), { engineOn: on });

test('desligado e parado, nenhum pedal move o carro (o freio não engata a ré), no automático e no manual', () => {
  for (const id of Object.keys(VEHICLES)) for (const manual of [false, true]) {
    for (const input of [{ brake: 1 }, { accel: 1 }, { accel: 1, brake: 1 }, {}, { brake: 1, manualReverse: true }]) {
      const ctrl = car(id);
      ctrl.manual = manual;
      const s = run(ctrl, input, 5);
      assert.ok(Math.hypot(s.x, s.z) < 0.02 && Math.abs(s.vf) < 0.01, `${id} ${manual ? 'manual' : 'automático'} ${JSON.stringify(input)}: andou ${s.z.toFixed(3)} m`);
      assert.notEqual(ctrl.gear, -1, id);
      assert.ok(!s.reverse, id);
    }
  }
});

test('ligado, o freio parado continua engatando a ré (nada mudou na condução)', () => {
  for (const id of Object.keys(VEHICLES)) assert.ok(run(car(id, true), { brake: 1 }, 5).z < -1, id);
});

test('desligar de ré ou acelerando: os comandos de antes não continuam', () => {
  for (const input of [{ brake: 1 }, { accel: 1 }]) {
    const ctrl = car('civic', true);
    run(ctrl, input, 3);
    const before = Math.abs(ctrl.state.vf);
    ctrl.stopEngine();
    assert.equal(ctrl.throttle, 0);
    const s = run(ctrl, { accel: 1 }, 4);
    assert.ok(Math.abs(s.vf) < before, 'só desacelera');
    assert.ok(Math.abs(s.vf) > 0.3, 'e continua por inércia: não é travado');
    run(ctrl, { brake: 1 }, 6);
    assert.ok(Math.abs(s.vf) < 0.01, 'o freio para o carro e ele fica parado');
  }
});

test('por inércia a 20 m/s: desacelera aos poucos, e no manual com marcha o motor segura mais', () => {
  const speed = manual => {
    const ctrl = car('chevette', true);
    ctrl.manual = manual, ctrl.gear = 4, ctrl.state.vz = 20;
    ctrl.stopEngine();
    return run(ctrl, {}, 5).vf;
  };
  const auto = speed(false), geared = speed(true);
  assert.ok(auto > 16 && auto < 20, `automático ${auto}`);
  assert.ok(geared < auto - 0.5 && geared > 5, `manual ${geared}`);
});

test('na ladeira: a trava P segura o automático; no ponto morto do manual a gravidade leva o carro', () => {
  const map = pista(0.12), auto = car('gol_g5');
  assert.ok(Math.abs(run(auto, {}, 5, map).z) < 0.05);
  assert.ok(auto.parked);
  const loose = car('gol_g5');
  loose.manual = true, loose.gear = 0;
  assert.ok(run(loose, {}, 5, map).z > 1);
});

test('religar: o carro volta a andar normalmente e sai da trava P', () => {
  const ctrl = car('astra');
  run(ctrl, { brake: 1 }, 2);
  assert.ok(ctrl.parked);
  ctrl.engineOn = true;
  assert.ok(run(ctrl, { accel: 1 }, 3).z > 2);
  assert.ok(!ctrl.parked);
});

test('elétrica: farol, lanterna, ré, setas e neon seguem o motor; freio e alerta ficam na bateria; a escolha é guardada', () => {
  const ctrl = car('mustang', true);
  ctrl.lightsMode = 2, ctrl.indicators = 1, ctrl.blinkOn = true, ctrl.state.reverse = true, ctrl.state.brake = true;
  assert.deepEqual(electricalState(ctrl), { powered: true, lights: 2, neon: true, brake: true, reverse: true, left: true, right: false, cabin: false });
  ctrl.stopEngine();
  assert.deepEqual(electricalState(ctrl), { powered: false, lights: 0, neon: false, brake: true, reverse: false, left: false, right: false, cabin: false });
  assert.equal(ctrl.lightsMode, 2);
  ctrl.cycleLights();
  assert.equal(ctrl.lightsMode, 2, 'a chave não muda com o carro desligado');
  ctrl.indicators = 3;
  assert.ok(electricalState(ctrl).left && electricalState(ctrl).right);
  ctrl.engineOn = true;
  assert.equal(electricalState(ctrl).lights, 2);
  assert.ok(electricalState(ctrl).neon);
  ctrl.engineOn = false, ctrl.externalPower = true;
  assert.ok(electricalState(ctrl).neon, 'na oficina, a tomada alimenta');
});
