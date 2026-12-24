import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { GAME } from '../src/utils/Constants.js';
import { clearTerrain } from '../src/core/Camera.js';

// Física no relevo (etapa 3, docs/terreno/): a gravidade e a transferência de carga pela rampa entram SEM mudar
// nada no plano. A trajetória de referência foi gravada com a física de antes do relevo
// (GRAVAR_TRAJETORIA=1 node --test test/SlopePhysics.test.js) e tem de se repetir bit a bit.

const FIXTURE = new URL('./fixtures/trajetoria-plana.json', import.meta.url);
const DT = GAME.physicsStep;

/** Mapa plano com meios-fios de 15 cm (faixas x de 3,5 a 5 m e z de 40 a 41,5 m): exercita o piso por roda (#wheelSteps). */
const PLANO = {
  height: (x, z) => ((x > 3.5 && x < 5) || (z > 40 && z < 41.5) ? 0.19 : 0.04),
  surfaceUnder(s, out) { out.onRoad = true; out.distance = 0; out.height = this.height(s.x, s.z); return out; },
  surfaceHeight(x, z) { return this.height(x, z); },
  forEachObstacleNear() {},
  collideVehicle() {},
  updateProgress() {},
};

/** Comandos ao longo do tempo: acelera, curva, drift com freio de mão, freia, passa no meio-fio, ziguezague. */
function commands(t) {
  const c = { accel: 0, brake: 0, handbrake: 0, steer: 0 };
  const u = t % 15;
  if (u < 4) c.accel = 1;
  else if (u < 6) c.accel = 1, c.steer = 0.6;
  else if (u < 7.5) c.accel = 0.8, c.handbrake = 1, c.steer = -0.8;
  else if (u < 9) c.accel = 1, c.steer = 0.5 * Math.sin(t * 3);
  else if (u < 11) c.brake = 1;
  else c.accel = 0.7, c.steer = 0.4 * Math.sin(t * 2);
  return c;
}

/** 30 s de comandos; amostra o estado a cada 0,25 s. */
function trajectory(car, drift) {
  const ctrl = new VehicleController(VEHICLES[car]);
  ctrl.engineOn = true;
  ctrl.driftMode = drift;
  const s = ctrl.state;
  const out = [];
  let k = 0;
  for (let t = 0; t < 30; t += DT, k++) {
    PhysicsSystem.step(ctrl, commands(t), PLANO, DT);
    if (k % 30 === 0) out.push([s.x, s.z, s.h, s.vx, s.vz, s.r, s.groundY, s.pitch, s.roll, ctrl.rpm, ctrl.gear, s.slipRear, ctrl.brakeTemp]);
  }
  return out;
}

const CASOS = [['chevette', false], ['chevette', true], ['mustang', true], ['civic', false]];

if (process.env.GRAVAR_TRAJETORIA) {
  const data = Object.fromEntries(CASOS.map(([car, drift]) => [`${car}${drift ? '-drift' : ''}`, trajectory(car, drift)]));
  writeFileSync(FIXTURE, JSON.stringify(data));
}

test('no plano, a física é a mesma de antes do relevo (trajetória de 30 s bit a bit)', { skip: !existsSync(FIXTURE) }, () => {
  const ref = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  for (const [car, drift] of CASOS) {
    const key = `${car}${drift ? '-drift' : ''}`;
    const got = trajectory(car, drift);
    assert.equal(got.length, ref[key].length, key);
    for (let i = 0; i < got.length; i++) assert.deepEqual(got[i], ref[key][i], `${key}: diverge em ${(i * 30 * DT).toFixed(2)} s`);
  }
});

// ---------------------------------------------------------------------------------------------- rampas
/** Ladeira reta com rampa p: a altura cai p por metro em +z (rumo 0 = de frente para a descida). */
function ladeira(p) {
  const terrain = { active: true, heightAt: (_x, z) => -p * z, gradientAt(_x, _z, out) { out.gx = 0; out.gz = -p; return out; } };
  return {
    terrain,
    surfaceUnder(s, out) { const b = terrain.heightAt(s.x, s.z); out.onRoad = true; out.distance = 0; out.base = b; out.height = b + 0.04; return out; },
    surfaceHeight(x, z) { return terrain.heightAt(x, z) + 0.04; },
    forEachObstacleNear() {},
    collideVehicle() {},
    updateProgress() {},
  };
}

/** Carro "de laboratório": sem motor engatado (ponto morto), sem rolagem nem arrasto. */
function semAtrito(speed) {
  const physics = { ...VEHICLES.chevette.physics, rollingResistance: 0, aeroDrag: 0 };
  assert.equal(physics.gearRatios[1], 0, 'ponto morto = relação 0');
  return {
    physics, driftMode: false, gear: 0, manual: true, rpm: 900, throttle: 0, shiftTimer: 0, autoShiftTimer: 0, steerInput: 0,
    setGear(g) { this.gear = g; },
    state: { x: 0, z: 0, h: 0, vx: 0, vz: speed, r: 0, vf: speed, ax: 0, ay: 0, steer: 0, pitch: 0, roll: 0, slipFront: 0, slipRear: 0,
      brake: false, reverse: false, tc: false, esc: false, escCut: 1, fyRear: 0, slipAngleFront: 0, slipAngleRear: 0 },
  };
}
const NADA = { accel: 0, brake: 0, handbrake: 0, steer: 0 };

test('energia: descendo 100 m de uma rampa de 10% sem atrito, ½mv² ganha m·g·Δh (±2%)', () => {
  const p = 0.1, map = ladeira(p), ctrl = semAtrito(5), s = ctrl.state;
  while (s.z < 100) PhysicsSystem.step(ctrl, NADA, map, DT);
  // o modelo integra no plano: a velocidade ao longo da rampa é a horizontal x sqrt(1 + p²)
  // as rodas também ganham rotação: 4 · ½ · I · ω² entra na conta como massa a mais
  const wheels = 1 + 4 * (ctrl.engine?.wheelInertia ?? 0.9) / (ctrl.physics.wheelRadius ** 2 * ctrl.physics.mass);
  const v2 = (s.vx * s.vx + s.vz * s.vz) * (1 + p * p), gain = 0.5 * wheels * (v2 - 25 * (1 + p * p)), expected = 9.81 * p * s.z;
  assert.ok(Math.abs(gain / expected - 1) < 0.02, `ganho ${gain.toFixed(2)} x esperado ${expected.toFixed(2)} (J/kg)`);
  // e sem a rampa ser contada duas vezes pelo piso por roda (o ganho seria o dobro)
});

test('piso sem atraso: a 20 m/s numa descida de 14%, o carro fica colado no asfalto', () => {
  const map = ladeira(0.14), ctrl = semAtrito(20), s = ctrl.state;
  for (let i = 0; i < 600; i++) {
    const x = s.x, z = s.z;                 // o piso é consultado onde o carro estava no começo do passo
    PhysicsSystem.step(ctrl, NADA, map, DT);
    assert.ok(Math.abs(s.groundY - map.surfaceHeight(x, z)) < 1e-9, `passo ${i}: ${s.groundY} x ${map.surfaceHeight(x, z)}`);
  }
});

test('freio de mão segura o carro parado numa rampa de 15% (de frente para cima e para baixo); sem freio, ele desce', () => {
  for (const h of [0, Math.PI]) {
    const ctrl = new VehicleController(VEHICLES.chevette), s = ctrl.state;
    s.h = h;
    for (let t = 0; t < 10; t += DT) PhysicsSystem.step(ctrl, { ...NADA, handbrake: 1 }, ladeira(0.15), DT);
    assert.ok(Math.hypot(s.x, s.z) < 0.05, `rumo ${h.toFixed(2)}: andou ${Math.hypot(s.x, s.z).toFixed(3)} m em 10 s`);
    const solto = new VehicleController(VEHICLES.chevette);
    solto.state.h = h;
    solto.engineOn = true;                     // desligado, a trava P do automático seguraria (test/EngineOff.test.js)
    for (let t = 0; t < 10; t += DT) PhysicsSystem.step(solto, NADA, ladeira(0.15), DT);
    assert.ok(solto.state.z > 1, `rumo ${h.toFixed(2)}: sem freio desceu só ${solto.state.z.toFixed(2)} m`);
  }
});

test('transferência de carga: parado na rampa de 10% a traseira (de frente para cima) ganha m·g·senθ·h/L (±1%)', () => {
  const p = 0.1, sin = p / Math.hypot(1, p), cos = 1 / Math.hypot(1, p);
  for (const [h, sign] of [[Math.PI, 1], [0, -1]]) {
    const ctrl = new VehicleController(VEHICLES.chevette), s = ctrl.state, P = ctrl.physics;
    s.h = h;
    for (let t = 0; t < 3; t += DT) PhysicsSystem.step(ctrl, { ...NADA, handbrake: 1 }, ladeira(p), DT);
    const staticRear = P.mass * 9.81 * P.cgToFront / P.wheelbase, expected = P.mass * 9.81 * sin * (P.transferHeight ?? 0.35) / P.wheelbase;
    const got = s.loadR - staticRear * cos;
    assert.ok(Math.abs(got / (sign * expected) - 1) < 0.01, `rumo ${h.toFixed(2)}: ${got.toFixed(1)} N x ${(sign * expected).toFixed(1)} N`);
  }
  // descendo solto, sem freio, quase não há transferência (a gravidade age no centro de massa)
  const ctrl = semAtrito(10), s = ctrl.state, P = ctrl.physics;
  for (let t = 0; t < 2; t += DT) PhysicsSystem.step(ctrl, NADA, ladeira(p), DT);
  const staticRear = P.mass * 9.81 * P.cgToRear / P.wheelbase;
  assert.ok(Math.abs(s.loadF - staticRear * cos) < 0.05 * P.mass * 9.81 * sin * 0.35 / P.wheelbase + 1, `transferência descendo solto: ${(s.loadF - staticRear * cos).toFixed(1)} N`);
});

test('subida de 10%: acelerando a fundo, o carro anda mais devagar e o câmbio automático segura marchas mais baixas', () => {
  const run = map => {
    const ctrl = new VehicleController(VEHICLES.chevette), s = ctrl.state;
    ctrl.engineOn = true;
    s.h = Math.PI;                                    // de frente para a subida (rampa cai em +z)
    s.vz = -15, s.vf = 15;
    let gears = 0, n = 0;
    for (let t = 0; t < 12; t += DT, n++) { PhysicsSystem.step(ctrl, { ...NADA, accel: 1 }, map, DT); if (t > 6) gears += ctrl.gear; }
    return { v: Math.hypot(s.vx, s.vz), gear: gears / (n / 2) };
  };
  const flat = run(ladeira(0)), up = run(ladeira(0.1));
  assert.ok(up.v < flat.v - 5, `plano ${flat.v.toFixed(1)} m/s x subida ${up.v.toFixed(1)} m/s`);
  assert.ok(up.gear < flat.gear, `marcha média: plano ${flat.gear.toFixed(2)} x subida ${up.gear.toFixed(2)}`);
});

test('câmera: sobe o necessário para ela e a linha até o alvo passarem acima de um morro; no plano não mexe', () => {
  const morro = (x, _z) => (x > -5 && x < 0 ? 10 : 0);
  const cam = { x: -8, y: 2, z: 0 };
  const lift = clearTerrain(cam, 0, 1, 0, morro);
  assert.ok(lift > 0);
  for (const t of [0.4, 0.7, 1]) {
    const x = cam.x * t, y = 1 + (cam.y - 1) * t;
    if (x > -5 && x < 0) assert.ok(y >= 10.6 - 1e-9, `em ${t}: ${y}`);
  }
  const plano = { x: -6, y: 2.5, z: 0 };
  assert.equal(clearTerrain(plano, 0, 1.1, 0, () => 0), 0);
  assert.equal(plano.y, 2.5);
});

test('de lado numa rampa de 15% o freio de mão segura; solto, numa de 1% o rolamento segura e numa de 5% ele desce', () => {
  const lado = new VehicleController(VEHICLES.chevette);
  lado.state.h = Math.PI / 2;                          // de lado para a descida
  for (let t = 0; t < 10; t += DT) PhysicsSystem.step(lado, { ...NADA, handbrake: 1 }, ladeira(0.15), DT);
  assert.ok(Math.hypot(lado.state.x, lado.state.z) < 0.05, `de lado andou ${Math.hypot(lado.state.x, lado.state.z).toFixed(3)} m`);
  const solto = p => {
    const ctrl = new VehicleController(VEHICLES.chevette);
    ctrl.manual = true, ctrl.gear = 0;                 // ponto morto: só a resistência ao rolamento segura
    for (let t = 0; t < 10; t += DT) PhysicsSystem.step(ctrl, NADA, ladeira(p), DT);
    return ctrl.state.z;
  };
  assert.ok(solto(0.01) < 0.05, `1%: andou ${solto(0.01).toFixed(3)} m`);
  assert.ok(solto(0.05) > 5, `5%: desceu só ${solto(0.05).toFixed(2)} m em 10 s`);
});
