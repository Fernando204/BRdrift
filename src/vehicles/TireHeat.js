import { clamp } from '../utils/MathUtils.js';
import { GRAVITY } from '../utils/Constants.js';
import { ALPHA_PEAK, KAPPA_PEAK, SLIP_FLOOR } from './TireModel.js';

/**
 * Quanto cada pneu está queimando borracha (0..1), só para o desenho da fumaça: lê o que a física calculou (rotação e
 * deriva de cada roda, carga nos eixos) e não muda nada nela.
 *
 * O que faz fumaça é o calor do atrito: velocidade com que a borracha raspa no chão (m/s) × carga na roda, contando só
 * depois do pico de aderência (ρ > 1; numa curva comum o pneu trabalha abaixo dele e não raspa). A superfície do pneu leva
 * um instante para esquentar e outro para esfriar: um toque de derrapagem quase não aparece, uma derrapada longa engrossa,
 * e ao recuperar a aderência a fumaça some aos poucos em vez de cortar.
 *
 * Rodas: 0 e 1 dianteiras, 2 e 3 traseiras; pares à esquerda (como em state.omega).
 */
const HEAT_UP = 0.5, COOL_DOWN = 0.4;        // s
const HALF = 9;                               // m/s de borracha raspando em que o pneu chega à metade do calor
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class TireHeat {
  constructor() {
    this.heat = new Float64Array(4);
    this.level = new Float64Array(4);        // 0..1: fumaça de cada roda
    this.rub = new Float64Array(4);          // m/s: borracha raspando (já descontada a parte abaixo do pico)
    this.vx = new Float64Array(4);           // velocidade da banda de rodagem em relação ao chão, no mundo (m/s)
    this.vz = new Float64Array(4);
  }

  reset() {
    for (const a of [this.heat, this.level, this.rub, this.vx, this.vz]) a.fill(0);
  }

  update(ctrl, dt) {
    const K = ctrl.state, P = ctrl.physics, W = K.omega;
    if (!W) return void this.reset();
    const sh = Math.sin(K.h), ch = Math.cos(K.h), track = P.trackWidth || 1.45, stiff = ctrl.chassis?.tires.stiff ?? 1;
    const vLong = K.vx * sh + K.vz * ch, vLat = K.vx * ch - K.vz * sh, quarter = P.mass * GRAVITY / 4;
    const side = P.mass * (K.ayLoad || 0) * (P.cgHeight || 0.5) / track / 2;
    for (let i = 0; i < 4; i++) {
      const front = i < 2, lat = i % 2 ? -track / 2 : track / 2, steer = front ? -(K.steer || 0) : 0;
      const R = (front ? P.wheelRadiusFront : P.wheelRadiusRear) ?? P.wheelRadius;
      const vl = vLong - K.r * lat, vt = vLat + K.r * (front ? P.cgToFront : -P.cgToRear), cs = Math.cos(steer), sn = Math.sin(steer);
      const vx = vl * cs + vt * sn, vy = vt * cs - vl * sn, den = Math.max(Math.abs(vx), SLIP_FLOOR);
      const over = vx - W[i] * R;                                     // + roda travando, − roda patinando
      const rho = Math.hypot(over / den / KAPPA_PEAK, vy / den / ALPHA_PEAK) * stiff;
      const load = clamp(((front ? K.loadF : K.loadR) / 2 - (i % 2 ? -side : side)) / quarter || 1, 0, 2);
      const rub = Math.hypot(over, vy) * smooth(1, 1.8, rho) * load;
      this.rub[i] = rub;
      const want = Math.min(1, 1.45 * rub / (rub + HALF));
      this.heat[i] += (want - this.heat[i]) * (1 - Math.exp(-dt / (want > this.heat[i] ? HEAT_UP / (1 + rub / 12) : COOL_DOWN)));
      // o calor que sobra ainda solta um fio de fumaça depois que o pneu para de raspar
      const level = this.heat[i] ** 1.5 * (0.45 + 0.55 * Math.min(1, rub / 4));
      this.level[i] = level < 0.015 ? 0 : level;
      const al = over * cs - vy * sn, at = over * sn + vy * cs;       // referencial da roda → do carro
      this.vx[i] = sh * al + ch * at, this.vz[i] = ch * al - sh * at;
    }
  }
}

/**
 * Fumaça nos bits do estado enviado à sala, para os outros verem a sua: 3 bits para as rodas de trás e 2 para as da frente
 * (o servidor só repassa).
 */
const REAR_SHIFT = 22, FRONT_SHIFT = 25;
export function smokeBits(level) {
  const rear = Math.round(Math.max(level[2], level[3]) * 7), front = Math.round(Math.max(level[0], level[1]) * 3);
  return (clamp(rear, 0, 7) << REAR_SHIFT) | (clamp(front, 0, 3) << FRONT_SHIFT);
}
export const smokeFromBits = flags => ({ rear: ((flags >> REAR_SHIFT) & 7) / 7, front: ((flags >> FRONT_SHIFT) & 3) / 3 });
