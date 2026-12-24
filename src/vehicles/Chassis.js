import { engineFor, fmep } from './engine/EngineModel.js';
import { engineById, swapId, originalEngineInfo } from './engine/Engines.js';
import { chassisFx, gearRatiosFor } from './ChassisParts.js';
import { normalizeParts, setupKey } from './engine/Parts.js';
import { axleRadii, dropLimit, tireSize } from './WheelSize.js';
import { tireCurve, SLIDE } from './TireModel.js';
import { GRAVITY } from '../utils/Constants.js';

/**
 * Chassi efetivo do carro com o que está instalado: o que PhysicsSystem usa no lugar dos números de fábrica.
 * Calculado uma vez por configuração (com cache), nunca a cada quadro.
 *
 *  - Massa e distribuição: o motor trocado entra com o peso dele no lugar do original, no ponto do cofre
 *    (config.engineBay: z e y em relação ao centro de gravidade). O centro de gravidade anda para o lado do
 *    motor (Δz = Δm·z / m), sobe ou desce (média ponderada das alturas) e a inércia de guinada muda pelo
 *    teorema dos eixos paralelos (Δm·z² − m·Δz², mais o comprimento do motor). Motor acima do porte do cofre
 *    leva reforços (12 kg por porte). O rebaixamento baixa o centro de gravidade.
 *  - Transferência de carga: a física usa uma altura efetiva de 0,35 m (calibrada); ela muda na mesma
 *    proporção da altura do centro de gravidade e com a suspensão mais firme.
 *  - Sensibilidade dos pneus à carga: a força de um pneu cresce menos que a carga (F ∝ Fz^0,88). O eixo que
 *    ganhou peso ganha menos aderência que peso (motor pesado na frente: sai de frente; atrás: de traseira).
 *    Fica relativo à distribuição original: o carro de fábrica continua exatamente como era.
 *  - Freio de pé: força = força de fábrica × atrito da pastilha (0,38 original) × raio do disco × área dos
 *    pistões da pinça × pressão do sistema; resposta do sistema hidráulico; massa térmica e arrefecimento dos
 *    discos; temperatura de fadiga da pastilha. Balanço frente/trás de fábrica ou o ideal para o peso atual.
 *  - Freio de mão: força nas rodas traseiras, como fração do que o pneu traseiro de fábrica aguenta (o
 *    original fica abaixo disso: freia sem travar em reta; os hidráulicos travam) e tempo de resposta.
 *  - Pneus: aderência, rigidez (resposta), rolagem e aderência fora do asfalto do composto.
 *  - Transmissão: relações (câmbio e diferencial) e o torque que a embreagem transmite sem patinar (a de
 *    fábrica aguenta o motor original com a folga de config.tuning.maxTorqueMul).
 *  - Suspensão: rolagem/arfagem, resposta dos pneus, ganho de aderência pela cambagem controlada e o tranco
 *    em meio-fio e lombada.
 *  - Som e consumo do motor trocado (ver fuelScale).
 */
const ADAPT_KG = 12;          // reforços (subchassi, coxins, travessa) por porte de motor acima do cofre
const LOAD_SENSITIVITY = 0.12;
const BASE_TRANSFER = 0.35;   // m: altura efetiva da transferência longitudinal (a calibrada na física)
const PAD_MU = 0.38;          // atrito da pastilha original
const PAD_FADE = 380;         // °C: a pastilha original começa a perder atrito
export const HANDBRAKE_STOCK = 0.85;   // freio de mão original: fração da força que trava a traseira parada
const SPRUNG = 0.88;          // fração da massa que desce com o rebaixamento

/** Comprimento aproximado do motor (m) pela arquitetura, para a inércia própria dele. */
const LENGTH = { I4: 0.6, I5: 0.7, I6: 0.85, V6: 0.55, F6: 0.6, V8: 0.65, V10: 0.75, W12: 0.62, W16: 0.78 };
/** Som do motor por arquitetura (frequência base e faixa, como config.sound). */
const SOUND = {
  I4: { baseFrequency: 39, frequencyRange: 125 }, I5: { baseFrequency: 34, frequencyRange: 118 },
  I6: { baseFrequency: 33, frequencyRange: 112 }, V6: { baseFrequency: 32, frequencyRange: 108 },
  F6: { baseFrequency: 30, frequencyRange: 105 }, V8: { baseFrequency: 28, frequencyRange: 102 },
  V10: { baseFrequency: 36, frequencyRange: 140 }, W12: { baseFrequency: 30, frequencyRange: 108 },
  W16: { baseFrequency: 25, frequencyRange: 92 },
};

const cache = new Map();

/** Chassi efetivo (com cache por carro e configuração completa). */
export function chassisFor(config, setup = {}) {
  const key = config.name + '|' + setupKey(setup);
  let c = cache.get(key);
  if (!c) {
    c = build(config, setup);
    if (cache.size > 400) cache.clear();
    cache.set(key, c);
  }
  return c;
}

function build(config, setup) {
  const P0 = config.physics, parts = normalizeParts(setup.parts);
  const bay = config.engineBay || { z: P0.cgToFront * 0.8, y: 0.5, size: 2, transverse: false };
  const orig = originalEngineInfo(config);
  const sid = swapId(config, setup.engine), swap = sid ? engineById(sid) : null;
  const origSpec = config.engine || null;

  // ---- massa, centro de gravidade e inércia
  const engineKg = swap ? swap.weight : orig.weight;
  const over = swap ? Math.max(0, swap.size - bay.size) : 0;
  const adaptKg = over * ADAPT_KG;
  const dm = engineKg - orig.weight + adaptKg;
  const mass = Math.max(P0.mass * 0.5, P0.mass + dm);
  const dz = dm * bay.z / mass;
  const cgToFront = P0.cgToFront - dz, cgToRear = P0.cgToRear + dz;
  // pneus de cada eixo (aro escolhido na oficina): o do eixo de tração vale para o câmbio, a força no chão e o rpm
  const tyre = axleRadii(config, setup), fwd = config.tuning?.drivetrain === 'FWD';
  const grown = { front: tyre.front - P0.wheelRadius, rear: tyre.rear - P0.wheelRadius };
  const lift = (grown.front * P0.cgToRear + grown.rear * P0.cgToFront) / P0.wheelbase;      // quanto o centro de gravidade sobe
  const drop = Math.min((+setup.lowering || 0) * (config.suspension?.maxDrop || 0), dropLimit(config, Math.max(grown.front, grown.rear)));
  const cgHeight = (P0.cgHeight * P0.mass + bay.y * dm) / mass - drop * SPRUNG + lift;
  const len = e => LENGTH[e?.layout] ?? 0.6;
  const ownI = (kg, e) => kg * len(e) ** 2 / 12;
  const yawInertia = Math.max(P0.yawInertia * 0.5,
    P0.yawInertia + dm * bay.z ** 2 - mass * dz ** 2 + ownI(engineKg, swap || origSpec) - ownI(orig.weight, origSpec));

  // ---- suspensão
  const S = chassisFx(parts, 'suspension');
  const suspension = { roll: S.roll ?? 1, relax: S.relax ?? 1, camber: S.camber ?? 0, harsh: S.harsh ?? 1 };
  const transferHeight = BASE_TRANSFER * (cgHeight / P0.cgHeight) * (S.transfer ?? 1);

  // ---- pneus e sensibilidade à carga (relativa à distribuição de fábrica)
  const Tf = chassisFx(parts, 'tires');
  const tires = { mu: Tf.mu ?? 1, stiff: Tf.stiff ?? 1, crr: Tf.crr ?? 1, offroad: Tf.offroad ?? 1, curve: tireCurve(Tf.slide ?? SLIDE) };
  const front0 = P0.mass * P0.cgToRear, rear0 = P0.mass * P0.cgToFront;     // ∝ carga estática (÷ entre-eixos)
  const front = mass * cgToRear, rear = mass * cgToFront;
  const gripF = (front0 / front) ** LOAD_SENSITIVITY, gripR = (rear0 / rear) ** LOAD_SENSITIVITY;
  // equilíbrio de fábrica entre os eixos: o que leva mais peso por milímetro de pneu adere um pouco menos por newton (carro
  // de motor e tração na frente sai de frente; pneu traseiro mais largo segura a traseira). A média do carro continua 1
  const stockWidth = parseInt(config.wheelSize?.tires[config.wheelSize.stock], 10) || 200;
  const [widthF, widthR] = P0.tireWidth || [stockWidth, stockWidth];
  const pressF = (front0 / widthF) ** -LOAD_SENSITIVITY, pressR = (rear0 / widthR) ** -LOAD_SENSITIVITY;
  // aro da oficina com pneu mais largo (ou mais estreito) que o de fábrica: a mesma carga em mais borracha
  const wide = rim => (rim ? tireSize(config, rim).widthRatio ** LOAD_SENSITIVITY : 1);
  const mean = (pressF * front0 + pressR * rear0) / (front0 + rear0);

  // ---- freios
  const B0 = config.brakes || { force: P0.brakeForce ?? 11e3, bias: 0.6, text: '' };
  const discs = chassisFx(parts, 'brakeDiscs'), pads = chassisFx(parts, 'brakePads');
  const calipers = chassisFx(parts, 'brakeCalipers'), system = chassisFx(parts, 'brakeSystem');
  const padMu = pads.mu ?? PAD_MU;
  const brakeForce = B0.force * (padMu / PAD_MU) * (discs.radius ?? 1) * (calipers.clamp ?? 1) * (system.force ?? 1);
  // balanço ideal: os dois eixos chegam juntos ao limite numa freada de ~1 g com o peso de agora
  const ideal = Math.min(0.8, Math.max(0.45, (cgToRear + transferHeight) / P0.wheelbase));
  const brakes = {
    force: brakeForce,
    bias: system.idealBias ? ideal : B0.bias,
    idealBias: ideal,
    response: system.response ?? 0.12,
    heatCap: 7000 * (B0.force / 10000) * (discs.heat ?? 1),             // J/K
    cool: (discs.cool ?? 1) / 80,                                       // 1/s parado (~80 s; ~45 s a 100 km/h)
    fadeT: (pads.fadeT ?? PAD_FADE) + (system.fade ?? 0) + (discs.fade ?? 0),
    coldBite: pads.coldBite ?? 1,
    stockForce: B0.force,
  };

  // ---- freio de mão: força pela capacidade da traseira de fábrica (o hardware não muda com o peso)
  const H = chassisFx(parts, 'handbrake');
  const rearStatic0 = P0.mass * GRAVITY * P0.cgToFront / P0.wheelbase;
  // os hidráulicos têm força própria (cilindro e pinças dedicados): no mínimo H.min, mesmo onde o original é fraco
  const hbStock = B0.handbrake ?? HANDBRAKE_STOCK, hbRatio = Math.max(hbStock * (H.force ?? 1), H.min ?? 0);
  const handbrake = {
    ratio: hbRatio,
    force: hbRatio * 1.3 * 1.15 * rearStatic0,
    response: H.response ?? 0.15,
  };

  // ---- embreagem
  const stockEngine = engineFor(config, {});
  const stockTorque = stockEngine ? stockEngine.peak.torque : P0.maxTorque;
  const stockCap = stockTorque * (config.tuning?.maxTorqueMul ?? 1.6);
  const C = chassisFx(parts, 'clutch');
  const clutch = { cap: C.capMul ? Math.max(stockCap * C.capMul, C.capMin || 0) : stockCap, stockCap };

  const physics = {
    ...P0, mass, cgToFront, cgToRear, cgHeight, yawInertia,
    wheelRadius: fwd ? tyre.front : tyre.rear, wheelRadiusFront: tyre.front, wheelRadiusRear: tyre.rear,
    gearRatios: gearRatiosFor(P0, parts),
    brakeForce,
    transferHeight,
    transferMax: 2e3 * mass / P0.mass,
    diff: chassisFx(parts, 'differential').lock || P0.diff,
    steerLock: Math.min(60, (P0.steerLock ?? 39) + (chassisFx(parts, 'steering').lock ?? 0)),
  };

  const frontPct = cgToRear / P0.wheelbase, frontPct0 = P0.cgToRear / P0.wheelbase;
  return {
    physics, tires, brakes, handbrake, clutch, suspension,
    gripF, gripR, tireF: pressF / mean * wide(setup.rimFront), tireR: pressR / mean * wide(setup.rimRear),
    wheelInertia: config.engine?.wheelInertia ?? config.chassis?.wheelInertia ?? 0.9,
    sound: swap ? (swap.sound || SOUND[swap.layout] || config.sound) : config.sound,
    fuelScale: fuelScale(config, setup, swap),
    mass: { total: mass, stock: P0.mass, engineKg, stockEngineKg: orig.weight, adaptKg, over, dm, frontPct, frontPct0, cgHeight, yawInertia },
    swapped: !!swap,
  };
}

/** Eixo dianteiro do carro (peso na frente, fração) com o motor da configuração: para a lista de motores. */
export function frontWeight(config, setup) {
  return chassisFor(config, setup).mass.frontPct;
}

/**
 * Rendimento indicado aproximado do motor (do modelo: combustão × ciclo Otto pela taxa × acerto da ECU ×
 * mistura do sistema de alimentação), para a escala do consumo.
 */
function indicated(E) {
  const mix = E.carb && !E.fx.efi ? 0.9 : E.cis ? 0.94 : E.spec.fuelSystem === 'di' ? 1.05 : 1;
  return E.spec.eff * (1 - E.compression ** -0.3) * E.sparkEff * mix;
}

/** Potência de atrito + bombeamento por giro (relativa): cresce com a cilindrada e o atrito do motor. */
const frictionLoad = E => (fmep(E.spec, 2500, E.frictionScale) + 0.5) * E.vd;

/**
 * Escala do consumo em relação ao motor original do carro (FuelModel calibra a e b com o carro de fábrica):
 *  a (marcha lenta, atrito e bombeamento por giro) ∝ atrito × cilindrada ÷ rendimento;
 *  b (combustível por energia entregue) ∝ 1 ÷ rendimento.
 * Assim um 1.0 gasta pouco parado e um W16 bebe muito até em marcha lenta, e as peças que mudam a taxa ou o
 * acerto mexem no consumo. O caminhão (diesel original sem modelo) usa os dados de config.chassis.engine.
 */
function fuelScale(config, setup, swap) {
  const E = engineFor(config, setup);
  if (!E) return { a: 1, b: 1 };
  const E0 = engineFor(config, {});
  let eta0, load0;
  if (E0) eta0 = indicated(E0), load0 = frictionLoad(E0);
  else {
    const d = config.chassis?.engine || {};
    eta0 = d.eta ?? 0.42;
    load0 = (1.2 + 0.5) * (d.liters ?? 12.8) / 1000;      // ~1,2 bar de atrito médio num diesel grande
  }
  const eta = indicated(E), load = frictionLoad(E);
  return { a: (load / eta) / (load0 / eta0), b: eta0 / eta, swapped: !!swap };
}

/**
 * Física com a carreta engatada (caminhão): os números do conjunto (config.trailer.coupledPhysics) mais a
 * diferença do motor trocado e dos freios do cavalo.
 */
export function coupledPhysics(config, chassis) {
  const base = chassis.physics, cp = config.trailer?.coupledPhysics;
  if (!cp) return base;
  const P0 = config.physics, bay = config.engineBay || { z: 0, y: 1 };
  const dm = chassis.mass.dm, mass = cp.mass + dm;
  // posição do motor em relação ao centro de gravidade do conjunto (o eixo dianteiro é o mesmo)
  const z = cp.cgToFront - (P0.cgToFront - bay.z), dz = dm * z / mass;
  return {
    ...base, ...cp,
    mass, cgToFront: cp.cgToFront - dz, cgToRear: cp.cgToRear + dz,
    yawInertia: Math.max(cp.yawInertia * 0.5, cp.yawInertia + dm * z * z - mass * dz * dz),
    brakeForce: cp.brakeForce - (P0.brakeForce ?? chassis.brakes.stockForce) + chassis.brakes.force,
    transferHeight: base.transferHeight, transferMax: 2e3 * mass / P0.mass,
    gearRatios: base.gearRatios,
  };
}

/**
 * Atrito da pastilha agora (fator sobre a força nominal): cai um pouco com a velocidade de escorregamento,
 * acima da temperatura de fadiga cai bastante e a pastilha de competição fria morde menos.
 */
export function padFriction(B, temp, speed) {
  const slide = 1 - 0.08 * Math.min(1, speed / 50);
  const fade = temp > B.fadeT ? Math.max(0.6, 1 - (temp - B.fadeT) / 500) : 1;
  const cold = B.coldBite < 1 && temp < 150 ? B.coldBite + (1 - B.coldBite) * Math.max(0, temp - 50) / 100 : 1;
  return slide * fade * cold;
}
