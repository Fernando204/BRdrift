/**
 * Tunagem de desempenho: turbo (três níveis) e nitro, aplicados na física de verdade. A cada passo,
 * PhysicsSystem multiplica o torque do motor pelo fator calculado aqui, então o ganho passa pelo câmbio,
 * pelo controle de tração e pelo limite de aderência dos pneus como o torque original.
 *
 * Os parâmetros de cada carro ficam em vehicles.config.js (config.tuning): potência de ficha, tração,
 * pressão de cada nível do turbo, ganho por bar, giro em que o turbo começa a encher, limite do motor
 * (maxTorqueMul) e o nitro (cilindro, vazão e ganho).
 *
 * Turbo: a pressão segue um alvo que depende do giro (o turbo só enche acima de spoolRpm), do acelerador e
 * da carga (em ponto morto quase não enche), com atraso (turbo maior = mais atraso e enche mais tarde).
 * Soltar o acelerador com pressão alta abre a válvula de alívio (blow-off): ctrl.blowOffs conta os alívios
 * para o som. O manômetro mostra a pressão e, sem acelerar, o vácuo do coletor.
 *
 * Nitro: com o botão apertado (e acelerando, como o interruptor de borboleta toda aberta dos kits reais)
 * o ganho entra aos poucos (~0,35 s) e sai rápido ao soltar. Também enche o turbo mais depressa.
 */
export const TURBO_LEVELS = [
  { level: 0, name: 'Sem turbo', short: 'Original' },
  { level: 1, name: 'Turbo básico', short: 'Básico', lag: 0.3, spoolExtra: 0 },
  { level: 2, name: 'Turbo intermediário', short: 'Intermediário', lag: 0.36, spoolExtra: 150 },
  { level: 3, name: 'Turbo avançado', short: 'Avançado', lag: 0.42, spoolExtra: 300 },
];

/** Faixa de giro (rpm) entre o turbo começar a encher e chegar à pressão total. */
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
 * @param setup { turbo: 0..3, nitroKit: bool }
 * @returns null para carros sem config.tuning (a física fica como a original)
 */
export function tuningFor(config, setup = {}) {
  const t = config?.tuning;
  if (!t) return null;
  const level = Math.max(0, Math.min(3, Math.trunc(Number(setup.turbo) || 0)));
  const lv = TURBO_LEVELS[level];
  const kitBar = level ? t.turbo.bar[level - 1] : 0, stockBar = t.turbo.stockBar || 0;
  return {
    level,
    kitBar,
    stockBar,
    maxBar: kitBar + stockBar,
    gainPerBar: t.turbo.gainPerBar,
    spoolStart: t.turbo.spoolRpm + (lv.spoolExtra || 0),
    lag: lv.lag ?? STOCK_LAG,
    nitroKit: !!setup.nitroKit,
    nitroGain: t.nitro.gain,
    maxMul: t.maxTorqueMul,
    fwd: t.drivetrain === 'FWD',
    gauge: kitBar + stockBar > 0,     // tem turbo (de fábrica ou do kit): mostra o manômetro
  };
}

/** Multiplicador de torque com o turbo cheio (e o nitro, se pedido), já limitado pelo motor. */
export function peakMultiplier(tuning, nitro = false) {
  if (!tuning) return 1;
  return Math.min(tuning.maxMul, 1 + tuning.gainPerBar * tuning.kitBar + (nitro && tuning.nitroKit ? tuning.nitroGain : 0));
}

/** Potência (cv) e torque (N·m) de pico com a tunagem; a base é a ficha do carro. */
export function peakFigures(config, tuning, nitro = false) {
  const mul = peakMultiplier(tuning, nitro);
  return { powerCv: Math.round((config.tuning?.powerCv ?? 0) * mul), torque: Math.round(config.physics.maxTorque * mul), mul };
}

/**
 * Avança o turbo e o nitro por um passo da física e devolve o multiplicador do torque do motor.
 * @param ctrl     VehicleController (lê tuning, nitroOn; atualiza boostFrac, manifold, nitroLevel, blowOffs)
 * @param throttle 0..1
 * @param rpm      giro do motor neste passo
 * @param engaged  há marcha engatada (carga no motor)
 */
export function powerMultiplier(ctrl, throttle, rpm, engaged, dt) {
  const T = ctrl.tuning;
  // nitro: entra aos poucos e corta rápido
  const want = ctrl.nitroOn && T.nitroKit ? 1 : 0;
  const tauN = want > ctrl.nitroLevel ? NITRO_RISE : NITRO_FALL;
  ctrl.nitroLevel += (want - ctrl.nitroLevel) * (1 - Math.exp(-dt / tauN));
  if (!want && ctrl.nitroLevel < 1e-3) ctrl.nitroLevel = 0;

  if (T.gauge) {
    const spool = smooth((rpm - T.spoolStart) / SPOOL_RANGE);
    const target = spool * throttle * (engaged ? 1 : 0.25);
    const before = ctrl.boostFrac;
    // o nitro aquece os gases do escape: o turbo enche mais depressa com ele ligado
    const tau = target > before ? T.lag * (1 - 0.45 * ctrl.nitroLevel) : BOOST_DROP;
    ctrl.boostFrac += (target - before) * (1 - Math.exp(-dt / tau));
    // aliviou o pedal (gatilho analógico quase solto também conta; booleano false vira 0)
    if (throttle < LIFT && ctrl.lastThrottle >= LIFT && before * T.maxBar > BLOW_OFF_MIN) {
      ctrl.blowOffs++;
      ctrl.blowOffBar = before * T.maxBar;
    }
    const vacuumTarget = throttle ? 0 : VACUUM * Math.min(1, rpm / 2500);
    ctrl.vacuum += (vacuumTarget - ctrl.vacuum) * (1 - Math.exp(-dt / 0.15));
    ctrl.manifold = ctrl.boostFrac * T.maxBar + ctrl.vacuum;
  } else {
    ctrl.boostFrac = 0;
    ctrl.manifold = 0;
  }
  ctrl.lastThrottle = throttle;
  const mul = Math.min(T.maxMul, 1 + T.gainPerBar * T.kitBar * ctrl.boostFrac + T.nitroGain * ctrl.nitroLevel);
  ctrl.torqueMul = mul;
  return mul;
}
