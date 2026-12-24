import { PhysicsSystem } from '../systems/PhysicsSystem.js';
import { VehicleController } from './VehicleController.js';
import { tuningFor } from './Tuning.js';
import { setupKey } from './engine/Parts.js';
import { GAME } from '../utils/Constants.js';

/**
 * Números de desempenho (0–100 km/h e velocidade máxima) medidos com a própria física do jogo: o carro
 * sai parado, em pista plana, no modo normal (controle de tração ligado) e câmbio automático, com o pé no
 * fundo. Assim a oficina mostra o "antes e depois" de verdade de cada peça, e os testes usam a mesma conta.
 */
const FLAT = {
  surfaceUnder(_state, out) { out.onRoad = true; out.distance = 0; out.height = 0; return out; },
  forEachObstacleNear() {},
  collideVehicle() {},
  updateProgress() {},
};
const cache = new Map();

/**
 * @param setup { turbo: 0..3, nitroKit: bool, parts, boost, thrusters } (a configuração completa entra na chave do cache)
 * @param nitro true: nitro apertado do começo ao fim (cilindro sem fim; mostra o potencial)
 * @param thrusters true: ultra propulsores ligados (o nível é o de setup.thrusters)
 * @returns { zeroTo100 (s ou null), topSpeed (km/h), quarterMile (s ou null) }
 */
export function estimatePerformance(config, setup = {}, { nitro = false, thrusters = false, maxSeconds = 80 } = {}) {
  const jets = thrusters ? setup.thrusters | 0 : 0;
  const key = `${config.name}|${setupKey({ ...setup, nitroKit: setup.nitroKit || nitro })}|${nitro ? 1 : 0}|${jets}|${maxSeconds}`;
  if (cache.has(key)) return cache.get(key);
  const ctrl = new VehicleController(config), dt = GAME.physicsStep;
  ctrl.tuning = tuningFor(config, { ...setup, nitroKit: setup.nitroKit || nitro, thrusters: jets });
  ctrl.engineOn = true;
  ctrl.nitroOn = nitro;
  ctrl.thrustersOn = jets > 0;
  const input = { accel: 1, brake: 0, handbrake: false, steer: 0 };
  let t = 0, zeroTo100 = null, quarterMile = null, top = 0, flat = 0, meters = 0;
  while (t < maxSeconds) {
    PhysicsSystem.step(ctrl, input, FLAT, dt);
    t += dt;
    const v = ctrl.state.vf;
    meters += v * dt;
    if (zeroTo100 === null && v * 3.6 >= 100) zeroTo100 = t;
    if (quarterMile === null && meters >= 402.3) quarterMile = t;
    if (v > top + 0.01) top = v, flat = 0;
    else if ((flat += dt) > 4 && zeroTo100 !== null) break;   // parou de ganhar velocidade
  }
  const result = { zeroTo100, topSpeed: top * 3.6, quarterMile };
  cache.set(key, result);
  return result;
}

/**
 * Aceleração em reta plana por faixa de velocidade (m/s² a cada 1 m/s, de 0 até a final), medida com a
 * mesma física: pé no fundo, câmbio automático, modo normal. As corridas usam para o tempo de referência
 * de cada carro num percurso (RaceTrack.profile) e para o ritmo dos pilotos NPC.
 * @returns { accel: Float32Array, top: m/s }
 */
export function accelerationCurve(config, setup = {}, { thrusters = false } = {}) {
  const key = `curve|${config.name}|${setupKey(setup)}|${thrusters ? setup.thrusters | 0 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const ctrl = new VehicleController(config), dt = GAME.physicsStep;
  ctrl.tuning = tuningFor(config, setup);
  ctrl.engineOn = true;
  ctrl.thrustersOn = thrusters;
  const input = { accel: 1, brake: 0, handbrake: false, steer: 0 };
  const bins = [];
  let t = 0, top = 0, flat = 0, lastBin = 0, lastT = 0;
  while (t < 90) {
    PhysicsSystem.step(ctrl, input, FLAT, dt);
    t += dt;
    const v = ctrl.state.vf, bin = Math.floor(v);
    if (bin > lastBin) {      // tempo para ganhar cada 1 m/s (inclui as trocas de marcha)
      for (let b = lastBin; b < bin; b++) bins[b] = 1 / Math.max(1e-3, (t - lastT) / (bin - lastBin));
      lastBin = bin, lastT = t;
    }
    if (v > top + 0.01) top = v, flat = 0;
    else if ((flat += dt) > 4) break;
  }
  const accel = new Float32Array(Math.max(1, bins.length));
  for (let b = 0; b < accel.length; b++) accel[b] = bins[b] ?? 0;
  const result = { accel, top };
  cache.set(key, result);
  return result;
}

/**
 * Frenagem medida com a física (pista plana, reta, ponto morto: só os freios e os pneus):
 *  - stop100: metros de 100 km/h até parar com o pedal no fundo (ABS);
 *  - hb80: metros de 80 km/h até parar só com o freio de mão; hbLocked: se a traseira travou;
 *  - fadeStop: metros de 100 a 0 depois de cinco freadas seguidas de 140 a 60 km/h (freio quente: fadiga);
 *  - brakeTemp: temperatura dos discos depois delas (°C).
 */
export function estimateBraking(config, setup = {}) {
  const key = `brake|${config.name}|${setupKey(setup)}`;
  if (cache.has(key)) return cache.get(key);
  const dt = GAME.physicsStep;
  const rig = (kmh) => {
    const ctrl = new VehicleController(config);
    ctrl.tuning = tuningFor(config, setup);
    ctrl.engineOn = true;
    ctrl.manual = true;
    ctrl.gear = 0;
    ctrl.state.vz = ctrl.state.vf = kmh / 3.6;
    return ctrl;
  };
  const stopFrom = (ctrl, input, minKmh = 0) => {
    let meters = 0, t = 0, locked = false;
    while (ctrl.state.vf > Math.max(0.3, minKmh / 3.6) && t < 60) {
      PhysicsSystem.step(ctrl, input, FLAT, dt);
      meters += Math.max(0, ctrl.state.vf) * dt;
      locked ||= !!ctrl.state.rearLocked;
      t += dt;
    }
    return { meters, locked, t };
  };
  const foot = { accel: 0, brake: 1, handbrake: 0, steer: 0 };
  const stop100 = stopFrom(rig(100), foot).meters;
  const hb = stopFrom(rig(80), { accel: 0, brake: 0, handbrake: 1, steer: 0 });
  // freio quente: cinco freadas fortes seguidas de 140 a 60 km/h, depois a de 100 a 0
  const hot = rig(140);
  for (let i = 0; i < 5; i++) {
    stopFrom(hot, foot, 60);
    hot.state.vz = 140 / 3.6;
    hot.state.vx = 0;
    hot.state.r = 0;
    hot.state.h = 0;
    hot.brakePress = 0;
    for (let t = 0; t < 2; t += dt) PhysicsSystem.step(hot, { accel: 0, brake: 0, handbrake: 0, steer: 0 }, FLAT, dt);
    hot.state.vz = 140 / 3.6;
  }
  hot.state.vz = 100 / 3.6;
  const brakeTemp = hot.brakeTemp;
  const fadeStop = stopFrom(hot, foot).meters;
  const result = { stop100, hb80: hb.meters, hbLocked: hb.locked, fadeStop, brakeTemp };
  cache.set(key, result);
  return result;
}

/**
 * Aderência lateral estimada (g) no asfalto: limite do eixo que satura primeiro, com o composto do pneu, a
 * sensibilidade à carga (peso novo) e a cambagem controlada pela suspensão.
 */
export function estimateGrip(config, setup = {}) {
  const c = tuningFor(config, setup)?.chassis;
  if (!c) return 1.15;
  return 1.15 * c.tires.mu * Math.min(c.gripF, c.gripR) * (1 + c.suspension.camber);
}
