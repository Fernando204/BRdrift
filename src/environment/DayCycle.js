/**
 * Ciclo de dia e noite do modo online: um dia inteiro (24 h no jogo) dura 20 minutos e é calculado
 * pelo relógio do servidor, então todos os jogadores veem a mesma hora (1 hora do jogo = 50 s).
 *
 *   05:00–06:30 amanhecer · 06:30–18:00 dia · 18:00–19:30 entardecer · 19:30–05:00 noite
 */
export const DAY_CYCLE_MS = 20 * 60 * 1000;

const SUNRISE = [5, 6.5], SUNSET = [18, 19.5];
/** Abaixo deste nível de luz o mapa fica "de noite" (janelas e postes acesos, faróis ligados). */
export const NIGHT_BELOW = 0.4;

/** Hora do jogo (0 ≤ h < 24) num instante do relógio do servidor (ms desde 1970). */
export function hourAt(serverMs) {
  const t = ((serverMs % DAY_CYCLE_MS) + DAY_CYCLE_MS) % DAY_CYCLE_MS;
  return t / DAY_CYCLE_MS * 24;
}

/** "18:42" */
export function clockText(hour) {
  const minutes = Math.floor(hour * 60) % 1440;
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Luz do dia numa hora:
 *   light: 0 (noite) a 1 (dia pleno);
 *   tint:  0 a 1, quanto do laranja do nascer/pôr do sol;
 *   sun:   [x, y, z] direção (normalizada) da luz principal: o sol cruza o céu de leste a oeste
 *          durante o dia e à noite vira a lua, parada no alto;
 *   glow:  direção (horizontal) do sol de verdade, para o brilho alaranjado no céu.
 */
export function daylight(hour) {
  const light = smooth(SUNRISE[0], SUNRISE[1], hour) * (1 - smooth(SUNSET[0], SUNSET[1], hour));
  const bell = (center, width) => Math.exp(-(((hour - center) / width) ** 2));
  const tint = Math.min(1, bell(6, 0.9) + bell(18.6, 0.9));
  // sol: nasce às 6 h a leste (+x), meio-dia no alto, se põe às 18 h a oeste; nunca rente ao chão
  // (sombras infinitas); à noite a luz vem da lua
  const a = Math.PI * Math.min(Math.max((hour - 6) / 12, 0), 1);
  const sun = [Math.cos(a), Math.max(Math.sin(a), 0.18) * 1.3, 0.45];
  const moon = [-0.35, 1, -0.3];
  const dir = sun.map((v, i) => moon[i] + (v - moon[i]) * light);
  const len = Math.hypot(...dir);
  return { light, tint, sun: dir.map(v => v / len), glow: [Math.cos(a), 0, 0.45] };
}
