import { seeded } from '../highway/DriftLayout.js';

/**
 * Traçado das arenas de drift (sem Three.js: os testes usam direto).
 *
 * A área de dirigir é uma soma de formas simples (faixas ao longo de uma linha, discos e retângulos) menos os miolos. Dela sai
 * um campo de distâncias numa grade: negativo dentro, positivo fora, em metros até a borda. O resto vem do campo: o contorno
 * (piso, muros e colisão), as linhas pintadas, o emborrachado, o lugar das arquibancadas e o "voltar à pista". Uma arena nova é
 * só outra lista de formas (arenas.config.js) e um tema.
 *
 * x para a direita e z para baixo no mapa; rumos como no jogo (0 = +z, x = sen, z = cos).
 */
const { min, max, abs, hypot, sin, cos, atan2, PI, floor, ceil, round } = Math;
export const CELL = 2;                 // m da grade do campo
export const WALL_AT = 0.32;           // onde fica o eixo do muro, para fora da borda
export const SEAT = 0.56, ROW = 0.86, RISE = 0.44, STAND_BASE = 1.35;   // assento, fundura e altura de cada fileira, altura da primeira
export const WALL_HALF = 0.3;
const clamp = (v, a, b) => max(a, min(b, v));

// ------------------------------------------------------------------ linhas
/** Curva suave (Catmull-Rom) por [x, z]; closed: volta ao começo. */
export function curve(pts, closed, step = 2.5) {
  const n = pts.length, out = [], P = i => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [P(i - 1), P(i), P(i + 1), P(i + 2)], m = max(2, ceil(hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < m; k++) {
      const t = k / m, f = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  if (!closed) out.push([...pts[n - 1]]);
  return out;
}

/** Linha de esquinas: trechos retos com as quinas arredondadas no raio r. */
export function corners(pts, r, step = 2.5) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], la = hypot(a[0] - b[0], a[1] - b[1]), lc = hypot(c[0] - b[0], c[1] - b[1]), q = min(r, la / 2 - 0.5, lc / 2 - 0.5);
    const p = [b[0] + (a[0] - b[0]) / la * q, b[1] + (a[1] - b[1]) / la * q], s = [b[0] + (c[0] - b[0]) / lc * q, b[1] + (c[1] - b[1]) / lc * q], m = ceil(q * 1.6 / step);
    for (let k = 0; k <= m; k++) { const t = k / m, u = 1 - t; out.push([u * u * p[0] + 2 * u * t * b[0] + t * t * s[0], u * u * p[1] + 2 * u * t * b[1] + t * t * s[1]]); }
  }
  const full = [];                     // trechos retos também em passos curtos
  out.forEach((p, i) => { const q = out[(i + 1) % out.length], d = hypot(q[0] - p[0], q[1] - p[1]), m = max(1, round(d / step)); for (let k = 0; k < m; k++) full.push([p[0] + (q[0] - p[0]) * k / m, p[1] + (q[1] - p[1]) * k / m]); });
  return full;
}

/** Elipse (ou círculo) como linha fechada. */
export function ellipse(cx, cz, rx, rz, step = 2.5) {
  const n = ceil(PI * 2 * max(rx, rz) / step);
  return Array.from({ length: n }, (_, k) => { const a = k / n * PI * 2; return [cx + sin(a) * rx, cz + cos(a) * rz]; });
}

/** Pontos com rumo e distância acumulada, em passos iguais. */
function measure(pts) {
  const n = pts.length, acc = [0];
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; acc.push(acc[i] + hypot(b[0] - a[0], b[1] - a[1])); }
  const length = acc[n], N = round(length / 2), out = [];
  for (let k = 0, i = 0; k < N; k++) {
    const s = k / N * length;
    while (acc[i + 1] < s) i++;
    const a = pts[i], b = pts[(i + 1) % n], t = (s - acc[i]) / (acc[i + 1] - acc[i] || 1);
    out.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, s, h: 0 });
  }
  out.forEach((p, k) => { const a = out[(k + N - 1) % N], b = out[(k + 1) % N]; p.h = atan2(b.x - a.x, b.z - a.z); });
  return { line: out, length };
}

// ------------------------------------------------------------------ campo de distâncias
const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1); return hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
function shapeDistance(s, x, z) {
  if (s.disc) return hypot(x - s.disc[0], z - s.disc[1]) - s.disc[2];
  if (s.rect) {
    const [cx, cz, hw, hd, r = 0, rot = 0] = s.rect, c = cos(rot), n = sin(rot), dx = x - cx, dz = z - cz, qx = abs(dx * c - dz * n) - hw + r, qz = abs(dx * n + dz * c) - hd + r;
    return hypot(max(qx, 0), max(qz, 0)) + min(max(qx, qz), 0) - r;
  }
  let best = 1e9;
  const P = s.path, n = P.length;
  for (let i = 0; i < (s.closed ? n : n - 1); i++) best = min(best, segDist(x, z, P[i], P[(i + 1) % n]));
  return best - s.half;
}
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k / 4; };

class Field {
  constructor(shapes, holes, pits, bounds) {
    const { x0, z0, x1, z1 } = bounds;
    this.x0 = x0, this.z0 = z0, this.nx = ceil((x1 - x0) / CELL) + 1, this.nz = ceil((z1 - z0) / CELL) + 1;
    this.d = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = x0 + i * CELL, z = z0 + j * CELL;
      let d = 60;
      for (const s of shapes) d = smin(d, shapeDistance(s, x, z), s.blend ?? 7);
      for (const h of holes) d = max(d, -shapeDistance(h, x, z));
      for (const p of pits) d = min(d, shapeDistance({ rect: [p.cx, p.cz, p.hw, p.hd, 0, p.rot] }, x, z));
      this.d[j * this.nx + i] = d;
    }
  }
  at(x, z) {
    const u = (x - this.x0) / CELL, v = (z - this.z0) / CELL, i = floor(u), j = floor(v);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return 40;
    const a = u - i, b = v - j, k = j * this.nx + i, D = this.d;
    return (D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + this.nx] * (1 - a) + D[k + this.nx + 1] * a) * b;
  }
  /** Para fora da pista (normalizado). */
  normal(x, z, e = 1) {
    const dx = this.at(x + e, z) - this.at(x - e, z), dz = this.at(x, z + e) - this.at(x, z - e), l = hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  /** Contornos fechados onde o campo vale iso: [[x, z], ...], com a pista à esquerda ou à direita sempre do mesmo lado. */
  contours(iso, tolerance = 0.07) {
    const { nx, nz, d } = this, next = new Map(), pos = new Map();
    const cut = (i, j, horizontal) => {                 // corte na aresta da célula
      const k = (j * nx + i) * 2 + (horizontal ? 0 : 1);
      if (!pos.has(k)) {
        const a = d[j * nx + i] - iso, b = d[horizontal ? j * nx + i + 1 : (j + 1) * nx + i] - iso, t = clamp(a / (a - b), 0.001, 0.999);
        pos.set(k, [this.x0 + (i + (horizontal ? t : 0)) * CELL, this.z0 + (j + (horizontal ? 0 : t)) * CELL]);
      }
      return k;
    };
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const A = d[j * nx + i] < iso, B = d[j * nx + i + 1] < iso, C = d[(j + 1) * nx + i + 1] < iso, D = d[(j + 1) * nx + i] < iso, code = A | B << 1 | C << 2 | D << 3;
      if (!code || code === 15) continue;
      const T = () => cut(i, j, true), R = () => cut(i + 1, j, false), M = () => cut(i, j + 1, true), L = () => cut(i, j, false), link = (a, b) => next.set(a, b);
      if (code === 5) link(T(), L()), link(M(), R());
      else if (code === 10) link(R(), T()), link(L(), M());
      else ({ 1: () => link(T(), L()), 2: () => link(R(), T()), 3: () => link(R(), L()), 4: () => link(M(), R()), 6: () => link(M(), T()), 7: () => link(M(), L()), 8: () => link(L(), M()), 9: () => link(T(), M()), 11: () => link(R(), M()), 12: () => link(L(), R()), 13: () => link(T(), R()), 14: () => link(L(), T()) })[code]();
    }
    const out = [];
    while (next.size) {
      const first = next.keys().next().value, ring = [];
      for (let k = first; next.has(k);) { const n = next.get(k); next.delete(k), ring.push(pos.get(k)), k = n; }
      if (ring.length > 8) out.push(simplify(ring, tolerance));
    }
    return out;
  }
}

/** Douglas-Peucker num anel, sem trechos de mais de 9 m (a mureta acompanha o piso). */
function simplify(ring, tolerance) {
  const keep = new Uint8Array(ring.length), n = ring.length, far = floor(n / 2);
  keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const e = segDist(ring[i][0], ring[i][1], ring[a], ring[b % n]); if (e > worst) worst = e, at = i; }
    if (worst <= tolerance && hypot(ring[b % n][0] - ring[a][0], ring[b % n][1] - ring[a][1]) < 9) continue;
    if (at < 0 || worst <= tolerance) at = (a + b) >> 1;
    keep[at] = 1, stack.push([a, at], [at, b]);
  }
  return ring.filter((_, i) => keep[i]);
}

// ------------------------------------------------------------------ arena
const local = (o, x, z) => ({ x: o.x + x * cos(o.rot) + z * sin(o.rot), z: o.z - x * sin(o.rot) + z * cos(o.rot) });
/** Ponto de um objeto girado: x ao longo da frente, z para a frente dele (o mesmo de ColorBuf.at). */
export const place = local;

export function buildLayout(spec) {
  const { line, length } = measure(spec.line);
  // boxes: retângulo da fachada (x, z) para trás, com o rumo da frente
  const pits = spec.pits.map(p => {
    const w = p.w || 7, d = p.d || 10, rot = p.rot, back = local(p, 0, -d / 2);
    return { ...p, w, d, width: p.n * w, cx: back.x, cz: back.z, hw: p.n * w / 2, hd: d / 2 };
  });
  const shapes = [...(spec.half ? [{ path: spec.line, half: spec.half, closed: true }] : []), ...spec.areas], b = { x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 };
  const grow = (x, z, r) => { b.x0 = min(b.x0, x - r), b.x1 = max(b.x1, x + r), b.z0 = min(b.z0, z - r), b.z1 = max(b.z1, z + r); };
  for (const s of shapes) {
    if (s.disc) grow(s.disc[0], s.disc[1], s.disc[2] + 12);
    else if (s.rect) grow(s.rect[0], s.rect[1], hypot(s.rect[2], s.rect[3]) + 12);
    else for (const p of s.path) grow(p[0], p[1], s.half + 12);
  }
  for (const p of pits) grow(p.cx, p.cz, hypot(p.hw, p.hd) + 6);
  const field = new Field(shapes, spec.holes || [], pits, b);

  const inPit = (x, z, m) => pits.some(p => { const dx = x - p.cx, dz = z - p.cz, c = cos(p.rot), s = sin(p.rot); return abs(dx * c - dz * s) < p.hw + m && abs(dx * s + dz * c) < p.hd + m; });
  const rings = field.contours(WALL_AT);
  // muros: o contorno inteiro, menos onde a parede é a do prédio dos boxes
  const walls = [];
  rings.forEach((ring, r) => ring.forEach((a, i) => {
    const c = ring[(i + 1) % ring.length];
    if (!inPit((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, 0.9)) walls.push({ a, b: c, ring: r });
  }));

  const gate = { ...spec.gate, half: spec.gate.half || 6 };                    // rot: rumo de quem chega
  const start = line[round((spec.start || 0) * line.length) % line.length], dir = spec.reverse ? PI : 0;
  const stands = spec.stands.map((s, index) => placeStand(s, index, line, field));

  // sólidos dos boxes: fundo, laterais e divisórias
  const rects = [], circles = [];
  for (const p of pits) {
    const add = (x, z, hw, hd, tag) => { const q = local(p, x, z); rects.push({ u: q.x, v: q.z, hw, hd, rot: p.rot, tag }); };
    add(0, -p.d - 0.15, p.width / 2 + 0.3, 0.3, 'boxes');
    for (let k = 0; k <= p.n; k++) add(-p.width / 2 + k * p.w, -p.d / 2, 0.15, p.d / 2 + (k % p.n ? 0 : 0.35), 'boxes');
  }
  for (const s of stands) { const c = local(s, 0, -s.depth / 2); rects.push({ u: c.x, v: c.z, hw: s.w / 2, hd: s.depth / 2, rot: s.rot, tag: 'arquibancada' }); }
  for (const c of spec.posts || []) circles.push({ u: c[0], v: c[1], r: c[2], tag: 'obstáculo' });

  return {
    spec, field, line, length, rings, walls, pits, stands, gate, bounds: b, dir,
    start: { x: start.x, z: start.z, h: start.h + dir },
    spawn: (p => ({ ...p, h: gate.rot }))(local({ x: gate.x, z: gate.z, rot: gate.rot }, 0, 14)),
    solids: { rects, circles, walls: walls.map(({ a, b: c }) => [a[0], a[1], c[0], c[1], WALL_HALF, 'muro']) },
    nearest(x, z) { let best = null, d = 1e9; for (const p of line) { const q = (p.x - x) ** 2 + (p.z - z) ** 2; if (q < d) d = q, best = p; } return best; },
  };
}

/** Área com sinal: diz para que lado a linha gira. */
const area = line => line.reduce((sum, p, i) => { const q = line[(i + 1) % line.length]; return sum + p.z * q.x - q.z * p.x; }, 0);

/** Arquibancada em t (0..1) da linha, por fora dela (side 1) ou por dentro (-1), encostada no lado de fora do muro; rot: para onde o público olha. */
function placeStand(s, index, line, field) {
  if (s.at) { const [x, z, rot] = s.at, rows = s.rows || 8; return { index, rows, w: s.w, x, z, rot, depth: rows * ROW + 1.5, height: STAND_BASE + rows * RISE, fill: s.fill ?? 0.82, y: 0, kind: s.kind || 0 }; }
  const p = line[round(s.t * line.length) % line.length], side = (s.side ?? 1) * (area(line) > 0 ? -1 : 1), nx = cos(p.h) * side, nz = -sin(p.h) * side, rot = atan2(-nx, -nz) + (s.turn || 0), rows = s.rows || 8;
  let d = 4;
  const clear = q => { for (let k = -4; k <= 4; k++) for (const back of [0, 0.5, 1]) { const e = local({ x: p.x + nx * q, z: p.z + nz * q, rot }, k / 8 * (s.w + 1), -back * (rows * ROW + 1.5)); if (field.at(e.x, e.z) < (s.gap ?? 2.2)) return false; } return true; };
  while (d < 90 && !clear(d)) d += 0.25;
  return { index, rows, w: s.w, x: p.x + nx * d, z: p.z + nz * d, rot, depth: rows * ROW + 1.5, height: STAND_BASE + rows * RISE, fill: s.fill ?? 0.82, y: s.y || 0, kind: s.kind || 0 };
}

export const rowY = k => STAND_BASE + k * RISE;
export const rowZ = k => -(0.9 + k * ROW);          // frente do assento da fileira k

/** Público das arquibancadas no formato de DriftCrowd: { u, v, y, h, standing, seed, module }. */
export function arenaCrowd(stands, seed = 1, rowLift = 0) {
  const rand = seeded(seed * 7919 + 13), out = [];
  for (const s of stands) for (let k = 0; k < s.rows; k++) {
    const n = floor((s.w - 1) / SEAT), aisle = s.w > 16 ? 0.7 : 0;
    for (let i = 0; i < n; i++) {
      const x = -s.w / 2 + 0.5 + (i + 0.5) * SEAT;
      if (abs(x) < aisle || rand() > s.fill) continue;
      const standing = rand() < (k === s.rows - 1 ? 0.45 : 0.14), p = local(s, x + (rand() - 0.5) * 0.08, rowZ(k) - (standing ? 0.12 : 0.3));
      out.push({ u: p.x, v: p.z, y: s.y + rowY(k) + rowLift, h: s.rot + (rand() - 0.5) * 0.5, standing, seed: rand(), module: s.index });
    }
  }
  return out;
}

/** Equipe nos boxes e gente no pátio (de pé). */
export function pitCrew(pits, seed = 3) {
  const rand = seeded(seed * 104729 + 7), out = [];
  for (const p of pits) for (let k = 0; k < p.n; k++) for (const [x, z] of [[-p.w * 0.36, -2.2 - rand() * 2], [p.w * 0.37, -4 - rand() * 3], ...(rand() < 0.5 ? [[-p.w * 0.3, -p.d + 1.6]] : [])]) {
    const q = local(p, -p.width / 2 + (k + 0.5) * p.w + x, z);
    out.push({ u: q.x, v: q.z, y: 0.02, h: p.rot + (rand() - 0.5) * 2.4, standing: true, seed: rand(), module: -1 });
  }
  return out;
}
