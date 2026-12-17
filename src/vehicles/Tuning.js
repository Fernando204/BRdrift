import { engineFor, lookup, nitroTorque } from './engine/EngineModel.js';
import { TURBO_TEXT } from './engine/Parts.js';
import { thrustersFor } from './Thrusters.js';
import { chassisFor } from './Chassis.js';

/**
 * Tunagem de desempenho aplicada na física de verdade: a cada passo, PhysicsSystem pede o torque do motor
 * aqui, então o ganho passa pelo câmbio, pelo controle de tração e pelo limite de aderência dos pneus.
 *
 * O chassi efetivo (Chassis.js: peso e distribuição com o motor trocado, freios, pneus, transmissão e
 * suspensão) vai junto em tuning.chassis: o VehicleController passa a usar a física dele.
 *
 * Dois tipos de carro:
 *  - com motor modelado (config.engine, todos menos o caminhão; o caminhão também quando recebe outro motor
 *    na troca): o torque vem da curva
 *    calculada em engine/EngineModel.js para as peças instaladas (aspirado e com o turbo cheio em cada
 *    giro); aqui entram só as dinâmicas: o turbo enche com atraso até a pressão que a turbina sustenta
 *    naquele giro, o intercooler esquenta em puxadas longas e o nitro soma potência constante;
 *  - o caminhão com o diesel original: física antiga, o torque original × multiplicador do turbo e do nitro.
 *
 * Turbo: a pressão segue um alvo que depende do giro, do acelerador e da carga (em ponto morto quase não
 * enche), com atraso (turbo maior = mais atraso). Soltar o acelerador com pressão alta abre a válvula de
 * alívio (blow-off): ctrl.blowOffs conta os alívios para o som. O manômetro mostra a pressão e, sem acelerar,
 * o vácuo do coletor.
 *
 * Nitro: com o botão apertado (e acelerando, como o interruptor de borboleta toda aberta dos kits reais)
 * o ganho entra aos poucos (~0,35 s) e sai rápido ao soltar. Também enche o turbo mais depressa.
 */
export const TURBO_LEVELS = [
  { level: 0, name: TURBO_TEXT[0].name, short: 'Original' },
  { level: 1, name: TURBO_TEXT[1].name, short: 'Básico', lag: 0.3, spoolExtra: 0 },
  { level: 2, name: TURBO_TEXT[2].name, short: 'Intermediário', lag: 0.36, spoolExtra: 150 },
  { level: 3, name: TURBO_TEXT[3].name, short: 'Avançado', lag: 0.42, spoolExtra: 300 },
];

/** Faixa de giro (rpm) entre o turbo começar a encher e chegar à pressão total (física antiga). */
export const SPOOL_RANGE = 1500;
/** Constantes de tempo do nitro (s): entrada progressiva e corte ao soltar. */
export const NITRO_RISE = 0.35;
export const NITRO_FALL = 0.1;
/** Pressão mínima (bar) para a válvula de alívio "espirrar" ao tirar o pé. */
export const BLOW_OFF_MIN = 0.3;
const STOCK_LAG = 0.4;          // turbo de fábrica (sem kit)
const BOOST_DROP = 0.12;        // s: a pressão cai rápido ao soltar o acelerador
const VACUUM = -0.65;           // bar no coletor com a borboleta fechada
const LIFT = 0.05;              // acelerador abaixo disso conta como solto (válvula de alívio)

const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * Parâmetros prontos para a física a partir do carro e do que está instalado nele.
 * @param setup { engine: id do motor trocado, turbo: 0..3, nitroKit: bool, parts: {categoria: opção} (motor e chassi),
 *               boost: bar, thrusters: 0..4, lowering: 0..1 }
 * @returns null para carros sem config.tuning
 */
export function tuningFor(config, setup = {}) {
  const t = config?.tuning;
  if (!t) return null;
  const level = Math.max(0, Math.min(3, Math.trunc(Number(setup.turbo) || 0)));
  const engine = engineFor(config, setup);
  const fwd = t.drivetrain === 'FWD', nitroKit = !!setup.nitroKit;
  // ultra propulsores (caminhão): empuxo direto, fora da curva do motor (Thrusters.js)
  const thrusters = thrustersFor(config, setup.thrusters);
  const chassis = chassisFor(config, setup);
  if (engine) {
    const stockBar = engine.spec.turbo?.bar || 0;
    return {
      level, engine, chassis, nitroKit, fwd, thrusters,
      stockTorque: engineFor(config, {})?.peak.torque ?? config.physics.maxTorque,
      kitBar: level ? engine.boostTarget - stockBar : 0,
      stockBar,
      maxBar: engine.maxBar,
      lag: engine.lag,
      gauge: engine.gauge,
    };
  }
  const lv = TURBO_LEVELS[level];
  const kitBar = level ? t.turbo.bar[level - 1] : 0, stockBar = t.turbo.stockBar || 0;
  return {
    level,
    engine: null,
    chassis,
    kitBar,
    stockBar,
    maxBar: kitBar + stockBar,
    gainPerBar: t.turbo.gainPerBar,
    spoolStart: t.turbo.spoolRpm + (lv.spoolExtra || 0),
    lag: lv.lag ?? STOCK_LAG,
    nitroKit,
    nitroGain: t.nitro.gain,
    maxMul: t.maxTorqueMul,
    fwd,
    thrusters,
    gauge: kitBar + stockBar > 0,     // tem turbo (de fábrica ou do kit): mostra o manômetro
  };
}

/** Multiplicador de torque com o turbo cheio (e o nitro, se pedido), já limitado pelo motor (física antiga). */
export function peakMultiplier(tuning, nitro = false) {
  if (!tuning) return 1;
  if (tuning.engine) {
    const e = tuning.engine;
    return (nitro && tuning.nitroKit ? e.nitroPeak.torque : e.peak.torque) / tuning.stockTorque;
  }
  return Math.min(tuning.maxMul, 1 + tuning.gainPerBar * tuning.kitBar + (nitro && tuning.nitroKit ? tuning.nitroGain : 0));
}

/** Potência (cv) e torque (N·m) de pico com a tunagem. */
export function peakFigures(config, tuning, nitro = false) {
  const e = tuning?.engine || engineFor(config, {});
  if (e) {
    const n = nitro && tuning?.nitroKit, p = n ? e.nitroPeak : e.peak;
    return { powerCv: Math.round(p.powerCv), torque: Math.round(p.torque), powerRpm: p.powerRpm, torqueRpm: e.peak.torqueRpm, mul: 1 };
  }
  const mul = peakMultiplier(tuning, nitro);
  return { powerCv: Math.round((config.tuning?.powerCv ?? 0) * mul), torque: Math.round(config.physics.maxTorque * mul), mul };
}

/** Nitro: entra aos poucos e corta rápido. */
function updateNitro(ctrl, kit, dt) {
  const want = ctrl.nitroOn && kit ? 1 : 0;
  const tauN = want > ctrl.nitroLevel ? NITRO_RISE : NITRO_FALL;
  ctrl.nitroLevel += (want - ctrl.nitroLevel) * (1 - Math.exp(-dt / tauN));
  if (!want && ctrl.nitroLevel < 1e-3) ctrl.nitroLevel = 0;
}

/** Pressão do turbo rumo ao alvo (fração de maxBar), alívio ao tirar o pé e vácuo do coletor. */
function updateBoost(ctrl, maxBar, lag, target, throttle, rpm, dt) {
  const before = ctrl.boostFrac;
  // o nitro aquece os gases do escape: o turbo enche mais depressa com ele ligado
  const tau = target > before ? lag * (1 - 0.45 * ctrl.nitroLevel) : BOOST_DROP;
  ctrl.boostFrac += (target - before) * (1 - Math.exp(-dt / tau));
  // aliviou o pedal (gatilho analógico quase solto também conta; booleano false vira 0)
  if (throttle < LIFT && ctrl.lastThrottle >= LIFT && before * maxBar > BLOW_OFF_MIN) {
    ctrl.blowOffs++;
    ctrl.blowOffBar = before * maxBar;
  }
  const vacuumTarget = throttle ? 0 : VACUUM * Math.min(1, rpm / 2500);
  ctrl.vacuum += (vacuumTarget - ctrl.vacuum) * (1 - Math.exp(-dt / 0.15));
  ctrl.manifold = ctrl.boostFrac * maxBar + ctrl.vacuum;
}

/**
 * Física antiga: avança o turbo e o nitro por um passo e devolve o multiplicador do torque do motor.
 * @param ctrl     VehicleController (lê tuning, nitroOn; atualiza boostFrac, manifold, nitroLevel, blowOffs)
 * @param throttle 0..1
 * @param rpm      giro do motor neste passo
 * @param engaged  há marcha engatada (carga no motor)
 */
export function powerMultiplier(ctrl, throttle, rpm, engaged, dt) {
  const T = ctrl.tuning;
  updateNitro(ctrl, T.nitroKit, dt);
  if (T.gauge) {
    const spool = smooth((rpm - T.spoolStart) / SPOOL_RANGE);
    updateBoost(ctrl, T.maxBar, T.lag, spool * throttle * (engaged ? 1 : 0.25), throttle, rpm, dt);
  } else {
    ctrl.boostFrac = 0;
    ctrl.manifold = 0;
  }
  ctrl.lastThrottle = throttle;
  const mul = Math.min(T.maxMul, 1 + T.gainPerBar * T.kitBar * ctrl.boostFrac + T.nitroGain * ctrl.nitroLevel);
  ctrl.torqueMul = mul;
  return mul;
}

/**
 * Motor modelado: avança turbo, intercooler e nitro por um passo e devolve o torque do motor (N·m) com o
 * acelerador no fundo neste giro (a física multiplica pelo acelerador).
 * @param E  motor montado (EngineModel), o do ctrl.tuning ou o original do carro
 */
export function engineTorque(ctrl, E, throttle, rpm, engaged, dt) {
  const t = E.table;
  updateNitro(ctrl, !!ctrl.tuning?.nitroKit, dt);
  const na = lookup(t, t.na, rpm);
  let torque = na;
  if (E.gauge) {
    // pressão que a turbina sustenta neste giro (em regime) é o alvo; a pressão real chega com atraso
    const ss = lookup(t, t.boost, rpm);
    updateBoost(ctrl, E.maxBar, E.lag, ss / E.maxBar * throttle * (engaged ? 1 : 0.25), throttle, rpm, dt);
    const frac = ss > 0.01 ? Math.min(1, Math.max(0, ctrl.boostFrac * E.maxBar / ss)) : 0;
    // intercooler esquentando numa puxada longa (pressão alta por muitos segundos)
    if (E.soak) ctrl.icHeat += (Math.max(0, ctrl.boostFrac - 0.3) / 0.7 - ctrl.icHeat) * (1 - Math.exp(-dt / E.soakTime));
    torque += (lookup(t, t.full, rpm) - na) * frac * (1 - E.soak * ctrl.icHeat);
  } else {
    ctrl.boostFrac = 0;
    ctrl.manifold = 0;
  }
  ctrl.lastThrottle = throttle;
  if (ctrl.nitroLevel) torque += nitroTorque(E, rpm) * ctrl.nitroLevel;
  torque = Math.min(torque, E.torqueCap);
  ctrl.engineTorque = torque;
  ctrl.torqueMul = na > 1 ? torque / na : 1;
  return torque;
}
