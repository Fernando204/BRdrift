import { ARENAS } from '../environment/maps/arena/arenas.config.js';

/** Desenhos dos mapas que não são arenas (circuito: a pista; cidades: um pedaço da malha de ruas). */
const PLACES = {
  circuito: { box: '-225 -205 440 415', path: 'M0-170C60-185 130-160 175-115S215-55 185-25 120 0 120 35 160 80 135 115 105 190 65 180-10 195-45 150-40 100-75 80-130 85-155 60-205 10-195-30-170-95-135-120-95-105-60-105-35-162 0-170Z' },
  salto: { box: '-170 -160 340 320', path: 'M-150-70 150-110M-150 0 150-40M-140 70 150 30M-130 135 140 100M-100-130-70 150M-25-140 0 150M50-150 75 140M125-150 140 130M-150-120-25-10' },
  praia: { box: '-170 -160 340 320', path: 'M-150-120C-60-60-90 20-10 60S90 90 150 140M-110-140C-20-70-45 0 25 35S110 60 150 100M-70-150-150-60M-20-70-85-5M15 15-30 75M75 50 40 110M-10-150 60 20M60-150 120 60' },
  itavera: { box: '-170 -160 340 320', path: 'M-150-20C-95-60-50 20 5-10S95-60 150-25M-20-150C15-95-35-60 5-10S-30 85 25 150M-115-105C-40-150 75-135 120-85S145 65 75 115-85 130-125 60-150-65-115-105ZM-70-60C-20-85 45-75 70-35S60 60 5 70-80 45-85 0-90-45-70-60Z' },
};

/** Enquadramento: o traçado com folga. */
export function frame(a) {
  const X = a.line.map(p => p[0]), Z = a.line.map(p => p[1]), x = Math.min(...X), z = Math.min(...Z), w = Math.max(...X) - x, h = Math.max(...Z) - z, m = Math.max(w, h) * 0.16;
  return [x - m, z - m, w + 2 * m, h + 2 * m].map(v => v.toFixed(0)).join(' ');
}

/** Traçado da pista a partir do eixo dela. */
export function outline(a) {
  return 'M' + a.line.filter((_, i) => i % 2 === 0).map(([x, z]) => `${x.toFixed(0)} ${z.toFixed(0)}`).join('L') + 'Z';
}

/** Miniatura (SVG) do traçado de um mapa. */
export function trackSvg(id) {
  const a = ARENAS[id], { box, path } = a ? { box: frame(a), path: outline(a) } : PLACES[id] || PLACES.salto;
  return `<svg class="tracado" viewBox="${box}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="${path}"/></svg>`;
}
