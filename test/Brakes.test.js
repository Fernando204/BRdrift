import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { tuningFor } from '../src/vehicles/Tuning.js';
import { chassisFor } from '../src/vehicles/Chassis.js';
import { estimateBraking, estimatePerformance, estimateGrip } from '../src/vehicles/PerformanceEstimate.js';
import { GAME } from '../src/utils/Constants.js';

// Freios: o freio de pé é progressivo (pressão com tempo de resposta, força pelos componentes, limite do pneu
// por eixo, fadiga com o calor) e o freio de mão age só na traseira, travando as rodas quando passa do que o pneu
// aguenta: freia o carro e solta a traseira (drift). Os dois têm comportamentos diferentes de propósito.

const CARS = Object.keys(VEHICLES);
const FLAT = {
  surfaceUnder(_s, out) { out.onRoad = true; out.distance = 0; out.height = 0; return out; },
  forEachObstacleNear() {},
  collideVehicle() {},
  updateProgress() {},
};
const FULL = { brakeDiscs: 2, brakePads: 1, brakeCalipers: 2, brakeSystem: 2 };

function rig(car, setup = {}, kmh = 80) {
  const ctrl = new VehicleController(VEHICLES[car]);
  ctrl.tuning = tuningFor(VEHICLES[car], setup);
  ctrl.engineOn = true;
  ctrl.manual = true;
  ctrl.gear = 3;
  ctrl.state.vz = ctrl.state.vf = kmh / 3.6;
  return ctrl;
}
const step = (ctrl, input, seconds) => { for (let t = 0; t < seconds; t += GAME.physicsStep) PhysicsSystem.step(ctrl, { accel: 0, brake: 0, handbrake: 0, steer: 0, ...input }, FLAT, GAME.physicsStep); };

test('freio de pé: cada melhoria (pinças, pastilhas, discos) encurta a frenagem 100–0 até o limite dos pneus', () => {
  for (const car of CARS) {
    const steps = [{}, { brakeCalipers: 1 }, { brakeCalipers: 1, brakePads: 1 }, { brakeCalipers: 2, brakePads: 1, brakeDiscs: 2 }, { ...FULL, tires: 3 }];
    const d = steps.map(parts => estimateBraking(VEHICLES[car], { parts }).stop100);
    for (let i = 1; i < d.length; i++) assert.ok(d[i] <= d[i - 1] + 0.05, `${car}: ${d.map(x => x.toFixed(1))}`);
    assert.ok(d[0] - d[3] > 1 || d[0] < 33, `${car}: freio de série já no limite (${d[0].toFixed(1)} m)`);
    assert.ok(d[4] < d[3] - 0.5, `${car}: pneu melhor freia mais (${d[3].toFixed(1)} → ${d[4].toFixed(1)})`);
    // força de frenagem cresce com os componentes
    assert.ok(chassisFor(VEHICLES[car], { parts: FULL }).brakes.force > 2.2 * chassisFor(VEHICLES[car], {}).brakes.force);
  }
});

test('freio de pé: progressivo (a pressão sobe com a resposta do sistema), nunca instantâneo', () => {
  const ctrl = rig('civic', {}, 100);
  step(ctrl, { brake: 1 }, 0.04);
  const early = ctrl.brakePress;
  assert.ok(early > 0.2 && early < 0.4, `${early}`);
  step(ctrl, { brake: 1 }, 0.5);
  assert.ok(ctrl.brakePress > 0.97);
  const fast = rig('civic', { parts: { brakeSystem: 1 } }, 100);
  step(fast, { brake: 1 }, 0.04);
  assert.ok(fast.brakePress > early + 0.1, `flexíveis de aço respondem mais rápido (${early.toFixed(2)} → ${fast.brakePress.toFixed(2)})`);
});

test('freio de pé: o carro mais pesado (motor trocado) para em mais metros com os mesmos freios', () => {
  const light = estimateBraking(VEHICLES.chevette, {}).stop100;
  const heavy = estimateBraking(VEHICLES.chevette, { engine: 'bugatti_w16_80', parts: { clutch: 3 } }).stop100;
  assert.ok(heavy > light + 4, `${light.toFixed(1)} → ${heavy.toFixed(1)} m`);
});

test('fadiga: freadas seguidas esquentam os discos e a pastilha original perde atrito; a esportiva e os discos grandes não', () => {
  const stock = estimateBraking(VEHICLES.mustang, {}), sport = estimateBraking(VEHICLES.mustang, { parts: { brakePads: 1, brakeDiscs: 2 } });
  assert.ok(stock.brakeTemp > 380, `${stock.brakeTemp} °C`);
  assert.ok(stock.fadeStop > stock.stop100 + 3, `frio ${stock.stop100.toFixed(1)} · quente ${stock.fadeStop.toFixed(1)} m`);
  assert.ok(sport.fadeStop - sport.stop100 < 0.5, 'sem fadiga com pastilha esportiva e disco grande');
});

test('freio de mão: freia o carro de verdade (sem pedal) em todos os carros', () => {
  for (const car of CARS) {
    const ctrl = rig(car, {}, 80);
    ctrl.gear = 0;
    step(ctrl, { handbrake: 1 }, 2);
    const decel = (80 / 3.6 - ctrl.state.vf) / 2;
    assert.ok(decel > 2.5, `${car}: ${decel.toFixed(2)} m/s²`);
    const b = estimateBraking(VEHICLES[car], {});
    assert.ok(b.hb80 < 80, `${car}: 80–0 só no freio de mão em ${b.hb80.toFixed(1)} m`);
  }
});

test('freio de mão: só nas rodas de trás; o original não trava em reta, o hidráulico trava em qualquer velocidade', () => {
  for (const car of ['saveiro', 'civic', 'mustang', 'mustang_rtr']) {
    assert.equal(estimateBraking(VEHICLES[car], {}).hbLocked, false, `${car}: original em reta`);
    for (const level of [2, 3]) assert.equal(estimateBraking(VEHICLES[car], { parts: { handbrake: level } }).hbLocked, true, `${car}: nível ${level}`);
  }
  const fast = rig('civic', { parts: { handbrake: 2 } }, 150);
  step(fast, { handbrake: 1 }, 0.5);               // a roda tem inércia: leva um instante para parar de girar
  assert.ok(fast.state.rearLocked, 'hidráulico trava a 150 km/h');
  assert.ok(fast.state.slipRear === 1, 'traseira marcando o asfalto');
});

test('freio de mão: em curva o original solta a traseira (o pneu já trabalha de lado) e o carro gira com o volante', () => {
  const ctrl = rig('chevette', {}, 60);
  step(ctrl, { steer: 0.6 }, 1.2);               // entra na curva (pneus trabalhando de lado)
  const before = ctrl.state.r;
  let locked = false;
  for (let t = 0; t < 0.8; t += GAME.physicsStep) {
    PhysicsSystem.step(ctrl, { accel: 0, brake: 0, handbrake: 1, steer: 0.6 }, FLAT, GAME.physicsStep);
    locked ||= ctrl.state.rearLocked;
  }
  assert.ok(locked, 'traseira travou');
  assert.ok(Math.abs(ctrl.state.r) > Math.abs(before) * 1.3, `guinada ${before.toFixed(2)} → ${ctrl.state.r.toFixed(2)} rad/s`);
  assert.ok(Math.abs(Math.atan2(ctrl.state.vx * Math.cos(ctrl.state.h) - ctrl.state.vz * Math.sin(ctrl.state.h), ctrl.state.vf)) > 0.15, 'carro de lado (deriva)');
});

test('freio de mão e freio de pé são diferentes: o pé para mais curto e reto, a mão freia só atrás', () => {
  for (const car of ['chevette', 'golf_gti', 'porsche']) {
    const b = estimateBraking(VEHICLES[car], {});
    const footFrom80 = b.stop100 * (80 / 100) ** 2;
    assert.ok(b.hb80 > footFrom80 * 1.3, `${car}: pé ${footFrom80.toFixed(1)} m · mão ${b.hb80.toFixed(1)} m`);
  }
  const C = chassisFor(VEHICLES.chevette, {});
  assert.ok(C.brakes.bias > 0.5 && C.handbrake.force > 0);
});

test('freio de mão com tração traseira abre a embreagem (o motor não briga com o freio); na dianteira a tração continua', () => {
  const rwd = rig('mustang_rtr', { parts: { handbrake: 2 } }, 50);
  rwd.gear = 2;
  step(rwd, { accel: 1, handbrake: 1 }, 0.3);
  assert.equal(rwd.enginePower, 0, 'sem tração com o freio de mão puxado');
  const fwd = rig('civic', { parts: { handbrake: 2 } }, 50);
  fwd.gear = 2;
  step(fwd, { accel: 1, handbrake: 1 }, 0.3);
  assert.ok(fwd.enginePower > 0, 'tração dianteira continua puxando');
});

test('pneus e suspensão mudam a aderência e a transferência de peso', () => {
  const c = VEHICLES.astra;
  assert.ok(estimateGrip(c, { parts: { tires: 3 } }) > estimateGrip(c, {}) * 1.2);
  assert.ok(estimateGrip(c, { parts: { tires: 4 } }) < estimateGrip(c, {}));
  assert.ok(estimateGrip(c, { parts: { suspension: 3 } }) > estimateGrip(c, {}));
  const low = chassisFor(c, { lowering: 1 }), stock = chassisFor(c, {}), coil = chassisFor(c, { parts: { suspension: 2 } });
  assert.ok(low.physics.transferHeight < stock.physics.transferHeight, 'rebaixado: centro de gravidade mais baixo');
  assert.ok(coil.physics.transferHeight < stock.physics.transferHeight && coil.suspension.roll < 1);
  assert.equal(stock.physics.transferHeight, 0.35, 'de fábrica, a calibração original');
  // slick acelera e freia melhor que o pneu de rua (carro com sobra de motor)
  const v8 = { engine: 'gm_ls3_62', parts: { clutch: 2 } };
  assert.ok(estimatePerformance(VEHICLES.chevette, { ...v8, parts: { clutch: 2, tires: 3 } }).zeroTo100 < estimatePerformance(VEHICLES.chevette, v8).zeroTo100);
});

test('tudo junto: motor, turbo, embreagem, câmbio, freios, pneus e suspensão num carro só', () => {
  const setup = {
    engine: 'toyota_2jzgte', turbo: 2,
    parts: { injectors: 2, fuelPump: 1, ecu: 2, intercooler: 2, pistons: 2, rods: 1, crank: 1, clutch: 2, gearbox: 2, finalDrive: 1, ...FULL, handbrake: 2, tires: 3, suspension: 2 },
    lowering: 1,
  };
  for (const car of CARS) {
    const stock = estimatePerformance(VEHICLES[car], {}), full = estimatePerformance(VEHICLES[car], setup);
    const bs = estimateBraking(VEHICLES[car], {}), bf = estimateBraking(VEHICLES[car], setup);
    // o caminhão de 8 t anda menos com um 3.0 do que com o diesel original: aí só a frenagem tem de melhorar
    if (car !== 'actros') assert.ok(full.zeroTo100 < stock.zeroTo100, `${car}: 0–100 ${stock.zeroTo100} → ${full.zeroTo100}`);
    else assert.ok(Number.isFinite(full.topSpeed) && full.topSpeed > 60, `caminhão anda: ${full.topSpeed}`);
    assert.ok(bf.stop100 < bs.stop100, `${car}: 100–0 ${bs.stop100} → ${bf.stop100}`);
    assert.ok(bf.hbLocked);
  }
});
