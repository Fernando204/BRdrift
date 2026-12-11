/**
 * Condicionamento puro de eixos de volante/controle (sem DOM nem navigator, testável em Node).
 *
 * Direção (bipolar):  bruto → centro/limites (assimétrico) → inversão → zona morta (com reescala)
 *                     → saturação → curva (gamma) → rotação do jogo → -1..1
 * Pedal (unipolar):   bruto → (repouso, fundo) → 0..1 → zona morta → saturação → curva → 0..1
 *
 * Nada aqui supõe qual índice é qual eixo: quem diz é o perfil do dispositivo.
 */
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Zona morta que remapeia o resto da faixa para 0..1 (e satura em `saturation` do curso). */
export function shape(x, deadzone = 0, saturation = 1, gamma = 1) {
  const m = Math.abs(x);
  const dz = clamp(deadzone, 0, 0.9);
  const top = clamp(saturation, dz + 0.05, 1);
  if (m <= dz) return 0;
  const u = clamp((m - dz) / (top - dz), 0, 1);
  const y = gamma === 1 ? u : Math.pow(u, clamp(gamma, 0.25, 4));
  return x < 0 ? -y : y;
}

export const DEFAULT_STEER = {
  index: 0, invert: false, min: -1, center: 0, max: 1,
  deadzone: 0.01, saturation: 1, gamma: 1,
  rotationDeg: 900,      // curso total do volante físico (graus, informado pelo jogador)
  gameRotationDeg: 900,  // curso usado no jogo: menor que o físico = esterço mais rápido
};

export const DEFAULT_PEDAL = {
  src: 'axis', index: 0, rest: -1, full: 1, invert: false,
  deadzone: 0.03, saturation: 1, gamma: 1,
};

/** Direção em -1..1 (positivo = direita) a partir do valor bruto do eixo. */
export function steerOutput(raw, cfg) {
  if (!cfg) return 0;
  const c = cfg.center;
  const span = raw >= c ? cfg.max - c : c - cfg.min;
  if (Math.abs(span) < 1e-3) return 0;
  let u = clamp((raw - c) / span, -1, 1);   // span é sempre o lado em que o valor está: assimetria tratada
  if (cfg.invert) u = -u;
  const ratio = cfg.gameRotationDeg > 0 ? cfg.rotationDeg / cfg.gameRotationDeg : 1;
  return clamp(shape(u, cfg.deadzone, cfg.saturation, cfg.gamma) * ratio, -1, 1);
}

/** Ângulo do volante em graus (-rotação/2 .. +rotação/2), só para exibição. */
export function steerDegrees(raw, cfg) {
  if (!cfg) return 0;
  const c = cfg.center;
  const span = raw >= c ? cfg.max - c : c - cfg.min;
  if (Math.abs(span) < 1e-3) return 0;
  const u = clamp((raw - c) / span, -1, 1) * (cfg.invert ? -1 : 1);
  return u * cfg.rotationDeg / 2;
}

/** Pedal em 0..1: `rest` é o valor solto e `full` o valor no fundo (qualquer polaridade). */
export function pedalOutput(raw, cfg) {
  if (!cfg) return 0;
  const rest = cfg.invert ? cfg.full : cfg.rest, full = cfg.invert ? cfg.rest : cfg.full;
  const span = full - rest;
  if (Math.abs(span) < 0.05) return 0;
  const u = clamp((raw - rest) / span, 0, 1);
  return shape(u, cfg.deadzone, cfg.saturation, cfg.gamma);
}

/** Lê a fonte (eixo ou botão analógico) de um pedal no `pad`. */
export function readSource(pad, cfg) {
  if (!pad || !cfg) return 0;
  if (cfg.src === 'button') {
    const b = pad.buttons?.[cfg.index];
    return b ? (b.value ?? (b.pressed ? 1 : 0)) : 0;
  }
  return pad.axes?.[cfg.index] || 0;
}

/**
 * Ligação de um comando: número = botão; {axis, value} = eixo parado num valor discreto (direcional/"hat"
 * de volantes, que muitos navegadores expõem como um eixo com um valor por direção, não como botões).
 */
export const HAT_TOLERANCE = 0.1;

export function bindingActive(pad, b) {
  if (b === undefined || b === null || !pad) return false;
  if (typeof b === 'number') {
    const x = pad.buttons?.[b];
    return !!x && (x.pressed || (x.value || 0) > 0.5);
  }
  const v = pad.axes?.[b.axis];
  return v !== undefined && Math.abs(v - b.value) < HAT_TOLERANCE;
}

export function sameBinding(a, b) {
  if (a === undefined || b === undefined) return false;
  if (typeof a === 'number' || typeof b === 'number') return a === b;
  return a.axis === b.axis && Math.abs(a.value - b.value) < HAT_TOLERANCE;
}

export function bindingLabel(b) {
  if (typeof b === 'number') return 'Botão ' + (b + 1);
  if (b && typeof b === 'object') return 'Direcional (E' + b.axis + ' = ' + (+b.value).toFixed(2) + ')';
  return '—';
}

export function sanitizeBinding(b) {
  if (Number.isInteger(b) && b >= 0 && b < 64) return b;
  if (b && typeof b === 'object' && Number.isInteger(b.axis) && b.axis >= 0 && b.axis < 64 && typeof b.value === 'number' && Number.isFinite(b.value)) {
    return { axis: b.axis, value: clamp(b.value, -4, 4) };
  }
  return null;
}

const num = (v, d, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const int = (v, d = null) => (Number.isInteger(v) && v >= 0 && v < 64 ? v : d);

export function sanitizeSteer(c) {
  if (!c || typeof c !== 'object' || int(c.index) === null) return null;
  const d = DEFAULT_STEER;
  let min = num(c.min, d.min, -1.5, 1.5), max = num(c.max, d.max, -1.5, 1.5);
  const center = num(c.center, d.center, -1.5, 1.5);
  if (max - center < 0.05) max = center + 0.05;
  if (center - min < 0.05) min = center - 0.05;
  return {
    index: int(c.index), invert: !!c.invert, min, center, max,
    deadzone: num(c.deadzone, d.deadzone, 0, 0.5), saturation: num(c.saturation, 1, 0.3, 1),
    gamma: num(c.gamma, 1, 0.25, 4),
    rotationDeg: num(c.rotationDeg, d.rotationDeg, 90, 2700),
    gameRotationDeg: num(c.gameRotationDeg, num(c.rotationDeg, d.rotationDeg, 90, 2700), 90, 2700),
  };
}

export function sanitizePedal(c) {
  if (!c || typeof c !== 'object' || int(c.index) === null) return null;
  const d = DEFAULT_PEDAL;
  return {
    src: c.src === 'button' ? 'button' : 'axis', index: int(c.index),
    rest: num(c.rest, d.rest, -1.5, 1.5), full: num(c.full, d.full, -1.5, 1.5), invert: !!c.invert,
    deadzone: num(c.deadzone, d.deadzone, 0, 0.5), saturation: num(c.saturation, 1, 0.3, 1),
    gamma: num(c.gamma, 1, 0.25, 4),
  };
}
