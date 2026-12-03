import { PlaneGeometry, BoxGeometry } from 'three';

/**
 * Peças de arquitetura dos interiores da residência (escadaria e apartamento 4): planos de parede com
 * vãos, pisos e forros com a textura em metros, caixas com UV em metros e o teste do segmento
 * olho → câmera contra paredes (câmera em 3ª pessoa).
 */
const PI = Math.PI, HALF = PI / 2;
/** A textura da cerâmica dos pisos (4 × 4 peças de 45 cm) se repete a cada 1,8 m. */
export const TILE = 1.8;

export const FACES = {
  px: { ry: HALF, at: (c, a) => [c + 0.001, a] },     // virada para +x (parede em x = c)
  nx: { ry: -HALF, at: (c, a) => [c - 0.001, a] },
  pz: { ry: 0, at: (c, a) => [a, c + 0.001] },        // virada para +z (parede em z = c)
  nz: { ry: PI, at: (c, a) => [a, c - 0.001] },
};

/**
 * Plano de parede de a0 a a1 (ao longo dela) e de y0 a y1, com a textura em metros: scale é quantos
 * metros cobre uma repetição da textura (um número, ou [na horizontal, na vertical]).
 */
export function wallPlane(b, mat, face, c, a0, a1, y0, y1, scale = 2) {
  if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4) return;
  const F = FACES[face], [x, z] = F.at(c, (a0 + a1) / 2), [su, sv] = Array.isArray(scale) ? scale : [scale, scale];
  const geo = new PlaneGeometry(a1 - a0, y1 - y0), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (a0 + uv.getX(i) * (a1 - a0)) / su, (y0 + uv.getY(i) * (y1 - y0)) / sv);
  b.add(mat, geo, x, (y0 + y1) / 2, z, 0, F.ry, 0);
}

/** Parede com vãos [a0, a1, y0, y1]. */
export function wallHoles(b, mat, face, c, a0, a1, y0, y1, holes, scale = 2) {
  const ys = [y0, y1, ...holes.flatMap(h => [h[2], h[3]])].filter(y => y >= y0 && y <= y1).sort((p, q) => p - q);
  for (let i = 0; i + 1 < ys.length; i++) {
    const ya = ys[i], yb = ys[i + 1];
    if (yb - ya < 1e-4) continue;
    const cuts = holes.filter(h => h[2] <= ya + 1e-6 && h[3] >= yb - 1e-6).sort((p, q) => p[0] - q[0]);
    let a = a0;
    for (const [h0, h1] of [...cuts, [a1, a1]]) {
      wallPlane(b, mat, face, c, a, h0, ya, yb, scale);
      a = Math.max(a, h1);
    }
  }
}

export function floor(b, mat, x0, z0, x1, z1, y, tile = TILE) {
  const geo = new PlaneGeometry(x1 - x0, z1 - z0), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / tile, (z0 + uv.getY(i) * (z1 - z0)) / tile);
  b.add(mat, geo, (x0 + x1) / 2, y, (z0 + z1) / 2, -HALF, 0, 0);
}

export function ceiling(b, mat, x0, z0, x1, z1, y) {
  b.add(mat, new PlaneGeometry(x1 - x0, z1 - z0), (x0 + x1) / 2, y, (z0 + z1) / 2, HALF, 0, 0);
}

/** Caixa com o UV de cada face em metros (cerâmica no tamanho certo em degraus de qualquer medida). */
export function tiledBox(w, h, d, tile) {
  const geo = new BoxGeometry(w, h, d), uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];   // +x, -x, +y, -y, +z, -z
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile);
  }
  return geo;
}


/** (a ao longo da parede, o para fora do cômodo) → [x, z], para a parede `face` em c. */
export const OUT = {
  nz: (c, a, o) => [a, c + o],
  pz: (c, a, o) => [a, c - o],
  px: (c, a, o) => [c - o, a],
  nx: (c, a, o) => [c + o, a],
};

/** Caixa no referencial de uma parede (a ao longo dela, y, o para fora: o < 0 fica no cômodo). */
export function wallBox(b, mat, face, c, a0, a1, y0, y1, o0, o1) {
  const [xa, za] = OUT[face](c, a0, o0), [xb, zb] = OUT[face](c, a1, o1);
  b.span(mat, Math.min(xa, xb), y0, Math.min(za, zb), Math.max(xa, xb), y1, Math.max(za, zb));
}

/** Plano w × h virado para dentro do cômodo, centrado em (a, y), afastado o da parede (o < 0: no cômodo). */
export function wallPanel(b, mat, face, c, a, y, o, w, h) {
  const [x, z] = OUT[face](c, a, o);
  b.plane(mat, w, h, x, y, z, 0, FACES[face].ry, 0);
}

/** Fração (0–1) do segmento olho → câmera até entrar na caixa [x0, z0, x1, z1] (1 se não entra). */
export function segmentHit(x, z, dx, dz, x0, z0, x1, z1) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x, dx, x0, x1], [z, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return 1;
      continue;
    }
    let a = (lo - p) / d, c = (hi - p) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a), t1 = Math.min(t1, c);
    if (t0 > t1) return 1;
  }
  return t0 > 0 ? t0 : 1;
}
