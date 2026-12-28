import { AIRPORTS } from '../environment/airport/airports.config.js';
import { RUNWAY } from '../environment/airport/AirportLayout.js';

/** Carta de voo: rumo de uma cidade para a outra (o mesmo do jogo: 0 = sul, +z) e quem está à frente de quem decola. */
export function headingTo(from, to) {
  const a = AIRPORTS[from].chart, b = AIRPORTS[to].chart;
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

/** Cidade mais alinhada com o rumo (entre duas quase na mesma direção, a mais perto). */
export function destinationFor(from, heading) {
  const a = AIRPORTS[from].chart, dx = Math.sin(heading), dz = Math.cos(heading);
  let best = null, score = -Infinity;
  for (const id in AIRPORTS) {
    if (id === from) continue;
    const b = AIRPORTS[id].chart, x = b[0] - a[0], z = b[1] - a[1], d = Math.hypot(x, z), s = (x * dx + z * dz) / d - d * 0.03;
    if (s > score) score = s, best = id;
  }
  return best;
}

/**
 * Onde o avião aparece ao chegar de `from`: na aproximação da cabeceira mais próxima do lado de onde vem, alinhado com a
 * pista, dentro do espaço aéreo. `height`: altura mínima (rampa de uns 4,5°: potência baixa e reto para a pista).
 */
export function arrivalPoint(layout, from) {
  const h = headingTo(from, layout.id), limit = layout.site.airspace - 420;
  let best = null;
  for (const t of layout.thresholds) {
    const dx = Math.sin(t.h), dz = Math.cos(t.h);
    for (let D = 2100; D >= 1000; D -= 100) {
      const x = t.x - dx * D, z = t.z - dz * D;
      if (Math.hypot(x, z) > limit) continue;
      const s = Math.cos(t.h - h) + D / 1400;
      if (!best || s > best.s) best = { s, x, z, h: t.h, height: Math.round(Math.max(110, D * 0.08)), end: t.end, distance: D };
      break;
    }
  }
  if (best) return best;
  const c = layout.toWorld(0, RUNWAY.v), a = Math.atan2(-c.x, -c.z);        // sem aproximação reta: do centro da cidade para a pista
  return { x: 0, z: 0, h: a + Math.PI, height: 200, distance: Math.hypot(c.x, c.z) };
}
