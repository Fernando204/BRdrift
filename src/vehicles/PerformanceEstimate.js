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
 * @param setup { turbo: 0..3, nitroKit: bool, parts, boost } (a configuração completa entra na chave do cache)
 * @param nitro true: nitro apertado do começo ao fim (cilindro sem fim; mostra o potencial)
 * @returns { zeroTo100 (s ou null), topSpeed (km/h), quarterMile (s ou null) }
 */
export function estimatePerformance(config, setup = {}, { nitro = false, maxSeconds = 80 } = {}) {
  const key = `${config.name}|${setupKey({ ...setup, nitroKit: setup.nitroKit || nitro })}|${nitro ? 1 : 0}|${maxSeconds}`;
  if (cache.has(key)) return cache.get(key);
  const ctrl = new VehicleController(config), dt = GAME.physicsStep;
  ctrl.tuning = tuningFor(config, { ...setup, nitroKit: setup.nitroKit || nitro });
  ctrl.engineOn = true;
  ctrl.nitroOn = nitro;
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
