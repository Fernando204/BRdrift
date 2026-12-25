import { BufferAttribute, Color, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, Euler } from 'three';
import { WALL_AT } from '../ArenaLayout.js';

/** Ajudas dos temas: lugares livres em volta da pista, terreno, pedras e repetição em instâncias. */
const { hypot, max, min, cos, sin, abs, floor, PI } = Math;
export const smooth = (a, b, v) => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

/** Ruído suave 2D em [0, 1], sempre igual para a mesma semente. */
export function noise2(seed = 1) {
  const h = (i, j) => { const s = sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return s - floor(s); }, f = t => t * t * (3 - 2 * t);
  const one = (x, y) => { const i = floor(x), j = floor(y), a = f(x - i), b = f(y - j); return lerp(lerp(h(i, j), h(i + 1, j), a), lerp(h(i, j + 1), h(i + 1, j + 1), a), b); };
  return (x, y, oct = 3) => { let s = 0, w = 0, k = 1; for (let o = 0; o < oct; o++) s += one(x, y) * k, w += k, x = x * 2.03 + 5.1, y = y * 2.03 + 9.7, k *= 0.5; return s / w; };
}

/** Distância até a coisa mais perto que não pode ser tapada: pista, arquibancadas (com o acesso atrás), boxes e pórtico. */
export function clearance(cx, x, z) {
  const { L } = cx;
  let d = L.field.at(x, z);
  const box = (o, hw, z0, z1) => { const dx = x - o.x, dz = z - o.z, c = cos(o.rot), s = sin(o.rot), lx = dx * c - dz * s, lz = dx * s + dz * c, qx = abs(lx) - hw, qz = max(z0 - lz, lz - z1); return hypot(max(qx, 0), max(qz, 0)) + min(max(qx, qz), 0); };
  for (const s of L.stands) d = min(d, box(s, s.w / 2, -s.depth - 1, 3));
  for (const p of L.pits) d = min(d, box(p, p.width / 2, -p.d - 1, 2));
  return min(d, box(L.gate, L.gate.half + 3, -10, 6));
}

/** Pontos ao longo da pista, a `off` metros do muro, para fora (side 1) ou para dentro (-1). fn(x, z, rumo para a pista, índice). */
export function along(cx, step, side, off, fn, { t0 = 0, gap = 1.5 } = {}) {
  const { L } = cx, n = L.line.length, area = L.line.reduce((s, p, i) => { const q = L.line[(i + 1) % n]; return s + p.z * q.x - q.z * p.x; }, 0), out = area > 0 ? -1 : 1, count = floor(L.length / step);
  for (let k = 0; k < count; k++) {
    const p = L.line[floor((k / count + t0) * n) % n], nx = cos(p.h) * side * out, nz = -sin(p.h) * side * out;
    let d = 1;
    while (d < 45 && L.field.at(p.x + nx * d, p.z + nz * d) < WALL_AT + off) d += 0.4;
    const x = p.x + nx * d, z = p.z + nz * d;
    if (d < 45 && clearance(cx, x, z) > min(gap, off * 0.8)) fn(x, z, Math.atan2(-nx, -nz), k);
  }
}

/** Sorteia lugares livres com folga r (e distância ao centro entre r0 e r1), sem sobrepor. */
export function scatterSpots(cx, count, { r = 6, near = 0, far = 190, tries = 30, gap = 1, taken = [] } = {}) {
  const b = cx.L.bounds, mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2, out = [];
  for (let k = 0; k < count * tries && out.length < count; k++) {
    const x = mx + (cx.rand() * 2 - 1) * far * 1.25, z = mz + (cx.rand() * 2 - 1) * far, d = clearance(cx, x, z);
    if (d < r || (near && d > near) || taken.some(o => hypot(o.x - x, o.z - z) < (o.r + r) * gap)) continue;
    const s = { x, z, r, d };
    out.push(s), taken.push(s);
  }
  return out;
}

/** Instâncias paradas: list de { x, y, z, s | [sx, sy, sz], ry, rx, rz, color }. */
export function instances(cx, geometry, material, list, { cast = true } = {}) {
  if (!list.length) return null;
  const m = new InstancedMesh(geometry, material, list.length), M = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3(), c = new Color();
  list.forEach((o, i) => {
    Array.isArray(o.s) ? s.set(...o.s) : s.setScalar(o.s ?? 1);
    m.setMatrixAt(i, M.compose(p.set(o.x, o.y || 0, o.z), q.setFromEuler(e.set(o.rx || 0, o.ry || 0, o.rz || 0)), s));
    if (o.color) m.setColorAt(i, c.set(o.color));
  });
  m.computeBoundingSphere(), m.castShadow = cast, m.receiveShadow = true;
  cx.group.add(m);
  return m;
}
/** As mesmas instâncias separadas em blocos, para o que está fora da vista não ser desenhado. */
export function instancesByCell(cx, geometry, material, list, { cell = 120, cast = true } = {}) {
  const groups = new Map();
  for (const o of list) { const k = floor(o.x / cell) + ',' + floor(o.z / cell); groups.has(k) ? groups.get(k).push(o) : groups.set(k, [o]); }
  return [...groups.values()].map(l => instances(cx, geometry, material, l, { cast }));
}

/** Pedra irregular (faces planas), raio ~1. */
export function rockGeometry(seed = 1, detail = 1, flat = 0.75) {
  const g = new IcosahedronGeometry(1, detail), p = g.attributes.position, n = noise2(seed);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.62 + 0.7 * n(x * 1.4 + z * 0.9 + 4, y * 1.4 + 7, 2);
    p.setXYZ(i, x * k, y * k * flat, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Terreno em grade: height(x, z) em metros e paint(x, z, y) → cor. */
export function terrain(cx, { size = 900, cells = 150, height, paint, material, warp = 1.6 }) {
  const b = cx.L.bounds, mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2, g = new PlaneGeometry(1, 1, cells, cells), p = g.attributes.position, col = new Float32Array(p.count * 3), c = new Color();
  g.rotateX(-PI / 2);
  for (let i = 0; i < p.count; i++) {
    // a malha é mais fina perto da pista e mais larga ao longe
    const w = v => { const t = v * 2; return Math.sign(t) * (abs(t) * 0.42 + 0.58 * abs(t) ** (1 + warp)) / 2 * size; }, x = mx + w(p.getX(i)), z = mz + w(p.getZ(i)), y = height(x, z);
    p.setXYZ(i, x, y, z), c.set(paint(x, z, y)), col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(col, 3)), g.computeVertexNormals(), g.computeBoundingSphere();
  const m = new Mesh(g, material);
  m.receiveShadow = true, m.renderOrder = 0.9;
  cx.group.add(m);
  return m;
}
export const centerOf = cx => { const b = cx.L.bounds; return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 }; };
