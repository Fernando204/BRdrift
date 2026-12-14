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
export function accelerationCurve(config, setup = {}) {
  const key = `curve|${config.name}|${setupKey(setup)}`;
  if (cache.has(key)) return cache.get(key);
  const ctrl = new VehicleController(config), dt = GAME.physicsStep;
  ctrl.tuning = tuningFor(config, setup);
  ctrl.engineOn = true;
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
