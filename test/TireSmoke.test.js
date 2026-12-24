// Fumaça dos pneus: nasce do atrito de cada roda (TireHeat), sem mexer na física, e cabe num conjunto fixo de partículas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { TireHeat, smokeBits, smokeFromBits } from '../src/vehicles/TireHeat.js';
import { TireSmoke } from '../src/environment/effects/TireSmoke.js';
import { GAME } from '../src/utils/Constants.js';

const DT = GAME.physicsStep;
const FLAT = { surfaceUnder(_s, o) { o.onRoad = true; o.distance = 0; o.height = 0; return o; }, forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {} };
const OFF = { accel: 0, brake: 0, handbrake: 0, steer: 0 };
function car(id, kmh, gear, drift = true) {
  const c = new VehicleController(VEHICLES[id]);
  c.engineOn = c.manual = true, c.driftMode = drift, c.gear = gear;
  c.state.vz = c.state.vf = kmh / 3.6;
  return c;
}
/** Roda `secs` e devolve o calor dos pneus; hold: segura o carro parado (burnout). */
function run(c, input, secs, heat = new TireHeat(), each) {
  for (let t = 0; t < secs; t += DT) {
    PhysicsSystem.step(c, { ...OFF, ...input }, FLAT, DT);
    heat.update(c, DT);
    each?.(c, heat, t);
  }
  return heat;
}
const max = h => Math.max(...h.level);

test('curva comum, reta e freada com ABS não fazem fumaça', () => {
  let peak = 0;
  const watch = (_c, h) => { peak = Math.max(peak, max(h)); };
  run(car('chevette', 50, 2, false), { accel: 0.4, steer: 0.5 }, 3, undefined, watch);
  run(car('mustang_rtr', 80, 3, false), { accel: 0.5, steer: 0.3 }, 3, undefined, watch);
  run(car('civic', 90, 3, false), { brake: 1 }, 2, undefined, watch);
  assert.ok(peak < 0.05, `fumaça ${peak.toFixed(2)}`);
});

test('burnout: só as rodas motrizes, engrossando com o tempo', () => {
  const c = car('mustang_rtr', 0, 1), h = new TireHeat(), stop = q => { q.state.vx *= 0.8, q.state.vz *= 0.8, q.state.r *= 0.8; };
  run(c, { accel: 1 }, 0.35, h, stop);
  const early = h.level[2];
  run(c, { accel: 1 }, 2, h, stop);
  assert.ok(h.level[2] > 0.8 && h.level[3] > 0.8, `traseiras ${h.level[2].toFixed(2)}`);
  assert.ok(early < h.level[2] * 0.7, `começo ${early.toFixed(2)}`);
  assert.ok(h.level[0] < 0.02 && h.level[1] < 0.02, 'dianteiras paradas não queimam');
  assert.ok(h.vz[2] < -3, 'a borracha raspa para trás');
  // recuperou a aderência: some aos poucos, sem cortar
  const before = h.level[2];
  run(c, {}, 0.12, h);
  assert.ok(h.level[2] > 0.05 && h.level[2] < before, `logo depois ${h.level[2].toFixed(2)}`);
  run(c, {}, 1.5, h);
  assert.equal(max(h), 0);
});

test('quanto mais o carro escorrega, mais fumaça', () => {
  // o mesmo carro atravessado em ângulos diferentes, sem deixar a física endireitar
  const at = deg => {
    const c = car('chevette', 0, 3), h = new TireHeat(), a = deg * Math.PI / 180, v = 16;
    PhysicsSystem.step(c, OFF, FLAT, DT);
    for (let t = 0; t < 1.5; t += DT) {
      Object.assign(c.state, { h: 0, r: 0, vx: Math.sin(a) * v, vz: Math.cos(a) * v, steer: a });
      c.state.omega.fill(Math.cos(a) * v / c.physics.wheelRadius);
      h.update(c, DT);
    }
    return Math.max(h.level[2], h.level[3]);
  };
  const [grip, light, mid, hard] = [6, 13, 24, 45].map(at);
  assert.ok(grip < 0.02, `6°: ${grip.toFixed(2)}`);
  assert.ok(light > 0.02 && light < 0.35, `13°: ${light.toFixed(2)}`);
  assert.ok(mid > light * 1.5 && hard > mid * 1.15, `24°: ${mid.toFixed(2)}, 45°: ${hard.toFixed(2)}`);
});

test('ler o calor dos pneus não muda a física', () => {
  const run2 = heat => { const c = car('mustang_rtr', 60, 2), h = heat ? new TireHeat() : null; for (let i = 0; i < 400; i++) { PhysicsSystem.step(c, { ...OFF, accel: 1, steer: 0.6 }, FLAT, DT); h?.update(c, DT); } return JSON.stringify(c.state); };
  assert.equal(run2(true), run2(false));
});

test('os bits da sala guardam a fumaça sem tocar nos outros', () => {
  const bits = smokeBits([0.1, 0.4, 0.5, 1]), back = smokeFromBits(bits | 0x3fffff);
  assert.equal(bits & 0x3fffff, 0);
  assert.ok(bits > 0 && bits < 2 ** 27);
  assert.ok(back.rear === 1 && Math.abs(back.front - 1 / 3) < 1e-9);
  assert.equal(smokeBits([0, 0, 0, 0]), 0);
});

test('partículas: conjunto fixo, nascem junto ao pneu e somem; vários carros dividem o limite', () => {
  const scene = new Scene(), smoke = new TireSmoke(scene), camera = { position: { x: 0, z: 0 } }, contacts = VEHICLES.chevette.tireContacts;
  const cars = Array.from({ length: 10 }, (_, i) => ({ x: i * 6, z: 0, h: 0, vx: 0, vz: 12, groundY: 1 }));
  const burn = { level: [0, 0, 1, 1], rub: [0, 0, 20, 20], vx: [0, 0, 0, 0], vz: [0, 0, -9, -9] };
  const capacity = smoke.dies.length, born = smoke.attrs[0].array;
  let peak = 0;
  for (let t = 0; t < 5; t += 1 / 60) {
    const seen = smoke.time;
    for (const s of cars) s.z += s.vz / 60, smoke.emitCar(s, contacts, s, burn, () => true, 1 / 60);
    for (let i = 0; i < capacity; i++) {
      if (born[i * 4 + 3] !== Math.fround(seen)) continue;
      const near = Math.min(...cars.flatMap(s => contacts.filter(c => c[2]).map(c => Math.hypot(born[i * 4] - s.x - c[0], born[i * 4 + 2] - s.z - c[1]))));
      assert.ok(near < 0.5, `nasceu a ${near.toFixed(2)} m do pneu`);
      assert.equal(born[i * 4 + 1], 1);
    }
    smoke.update(1 / 60, camera);
    peak = Math.max(peak, smoke.alive);
  }
  assert.ok(peak > capacity * 0.4 && peak <= capacity, `${peak} vivas`);
  assert.equal(scene.children.length, 1);
  for (let t = 0; t < 5; t += 0.1) smoke.update(0.1, camera);
  assert.equal(smoke.alive, 0);
  assert.equal(smoke.mesh.visible, false);
});
