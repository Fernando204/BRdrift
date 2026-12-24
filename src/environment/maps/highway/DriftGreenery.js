import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from 'three';
import { INNER_TREES, seeded } from './DriftLayout.js';
import { LEAF, MASK_AREA } from './DriftGround.js';

/**
 * Vegetação da Ilha do Drift: árvores (duas formas), palmeiras e touceiras de grama.
 * As copas são um miolo fechado e escuro com cachos de folhas (recorte, sem transparência) em volta; a normal de cada cacho
 * aponta para fora da copa, então ela recebe luz como um volume. Cada espécie tem a versão de perto e a de longe.
 */
const { PI, sin, cos } = Math, TAU = PI * 2;

/** Malha com normal, UV do atlas da folhagem e cor por vértice (a sombra dentro da copa). */
class LeafBuf {
  constructor() { this.p = [], this.n = [], this.uv = [], this.c = [], this.i = []; }
  vert(p, n, u, v, k) { this.p.push(...p), this.n.push(...n), this.uv.push(u, v), this.c.push(k, k, k); return this.p.length / 3 - 1; }
  /** Tubo pelos pontos [x, y, z, raio], com casca. */
  tube(pts, sides, k = 1) {
    const [u0, v0, u1, v1] = LEAF.bark;
    let last = -1;
    pts.forEach(([x, y, z, r], j) => {
      const first = this.p.length / 3;
      for (let s = 0; s <= sides; s++) { const a = s / sides * TAU; this.vert([x + sin(a) * r, y, z + cos(a) * r], [sin(a), 0.15, cos(a)], u0 + (u1 - u0) * s / sides, v0 + (v1 - v0) * (j % 2), k * (0.72 + 0.28 * Math.min(1, j))); }
      if (last >= 0) for (let s = 0; s < sides; s++) this.i.push(last + s, last + s + 1, first + s, last + s + 1, first + s + 1, first + s);
      last = first;
    });
  }
  /** Miolo da copa: um volume irregular de folhagem fechada. */
  blob([x, y, z, r], rand, center, shade) {
    const g = new IcosahedronGeometry(r, 0), P = g.attributes.position, seen = new Map(), [u0, v0, u1, v1] = LEAF.dense, corner = [[0, 0], [1, 0], [0.5, 1]];
    for (let i = 0; i < P.count; i++) {
      const q = [P.getX(i), P.getY(i), P.getZ(i)], key = q.map(t => t.toFixed(2)).join(), f = seen.get(key) ?? 0.84 + rand() * 0.3, t = corner[i % 3];
      seen.set(key, f);
      const w = [x + q[0] * f, y + q[1] * f * 0.86, z + q[2] * f];
      this.i.push(this.vert(w, dir(w, center), u0 + (u1 - u0) * t[0], v0 + (v1 - v0) * t[1], shade * (0.72 + 0.3 * (q[1] + r) / (2 * r))));
    }
    g.dispose();
  }
  /** Cacho de folhas: um quadrado de lado s em `at`, de frente para `n`, girado `a`. */
  card(at, n, s, a, center, k) {
    const t = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], x = unit(cross(t, n)), y = cross(n, x), [u0, v0, u1, v1] = LEAF.cluster, ids = [];
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = i * cos(a) - j * sin(a), q = i * sin(a) + j * cos(a), w = at.map((o, m) => o + (x[m] * p + y[m] * q) * s / 2);
      ids.push(this.vert(w, dir(w, center), i < 0 ? u0 : u1, j < 0 ? v0 : v1, k));
    }
    this.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  geometry() {
    const g = new BufferGeometry();
    for (const [name, data, size] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.uv, 2], ['color', this.c, 3]]) g.setAttribute(name, new Float32BufferAttribute(data, size));
    g.setIndex(this.i), g.computeBoundingSphere();
    return g;
  }
}
const unit = v => { const d = Math.hypot(...v) || 1; return v.map(q => q / d); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dir = (p, c) => unit([p[0] - c[0], p[1] - c[1] + 0.35, p[2] - c[2]]);

/** As duas formas de árvore: tronco (com a curva), galhos e volumes da copa [x, y, z, raio]. */
const SHAPES = {
  tree: { seed: 77, trunk: [[0, -0.5, 0, 0.27], [0.04, 0.35, 0, 0.19], [0.12, 1.5, 0.05, 0.15], [0.05, 3.1, 0, 0.1]], blobs: [[0, 3.75, 0, 1.6], [1.15, 3.2, 0.55, 1.1], [-1.05, 3.35, -0.55, 1.15], [0.15, 4.85, -0.1, 1.05]] },
  tall: { seed: 41, trunk: [[0, -0.5, 0, 0.24], [-0.05, 0.4, 0.03, 0.16], [-0.14, 2, 0.1, 0.13], [0.02, 3.8, 0, 0.08]], blobs: [[0.1, 3.5, 0.1, 1.2], [-0.35, 4.6, -0.15, 1.25], [0.5, 4.2, -0.6, 0.85], [0.1, 5.7, 0.1, 0.95]] },
};
export function treeGeometry(kind, far = false) {
  const B = new LeafBuf();
  if (kind === 'palm') {
    const T = far ? 2 : 5, bend = t => sin(t * 1.4) * 0.5, X = bend(1), H = 6.25;
    B.tube(Array.from({ length: T + 1 }, (_, k) => { const t = k / T; return [bend(t), t * H - (k ? 0 : 0.5), 0, k ? 0.17 - 0.06 * t : 0.27]; }), far ? 3 : 6, 1.1);
    const [u0, v0, u1, v1] = LEAF.frond, rand = seeded(15), n = far ? 8 : 12, vm = (v0 + v1) / 2;
    for (let f = 0; f < n; f++) {
      const a = (f + rand() * 0.5) / n * TAU, up = f % 3 === 0 ? 0.55 : f % 3 === 1 ? 0.15 : -0.35, L = 2.9 + rand() * 0.5, S = far ? 2 : 4, W = 0.62;
      const col = 0.75 + rand() * 0.25, at = (t, w, fold) => { const r = t * L * (1 - 0.12 * t), y = H + 0.05 + (0.9 + up) * t - (2.2 + rand() * 0) * t * t - fold; return [X + sin(a) * r + cos(a) * w, y, cos(a) * r - sin(a) * w]; };
      let last = null;
      for (let j = 0; j <= S; j++) {
        const t = j / S, u = u0 + (u1 - u0) * (0.02 + t * 0.97), nrm = unit([sin(a) * 0.55, 1, cos(a) * 0.55]), k = col * (0.6 + 0.45 * t);
        const row = far ? [B.vert(at(t, -W, 0.12), nrm, u, v0, k), B.vert(at(t, W, 0.12), nrm, u, v1, k)]
          : [B.vert(at(t, -W, 0.24), nrm, u, v0, k), B.vert(at(t, 0, 0), nrm, u, vm, k), B.vert(at(t, W, 0.24), nrm, u, v1, k)];
        if (last) for (let q = 0; q < row.length - 1; q++) B.i.push(last[q], row[q], row[q + 1], last[q], row[q + 1], last[q + 1]);
        last = row;
      }
    }
    return B.geometry();
  }
  const S = SHAPES[kind], rand = seeded(S.seed), mid = S.blobs.reduce((s, b) => s.map((q, i) => q + b[i] / S.blobs.length), [0, 0, 0]);
  B.tube(far ? [S.trunk[0], S.trunk[3]] : S.trunk, far ? 3 : 6);
  if (!far) for (const b of S.blobs.slice(0, 3)) { const y = b[1] - b[3] * 1.35; B.tube([[S.trunk[2][0], y - 0.35, S.trunk[2][2], 0.08], [b[0] * 0.85, b[1] - 0.2, b[2] * 0.85, 0.035]], 3, 0.85); }
  for (const b of S.blobs) {
    B.blob([b[0], b[1], b[2], b[3] * (far ? 0.84 : 0.68)], rand, mid, 1);
    const n = far ? 4 : 13;
    for (let k = 0; k < n; k++) {                                        // cachos espalhados pela casca do volume (espiral de Fibonacci)
      const h = 1 - (k + 0.5) / n * 1.75, q = Math.sqrt(Math.max(0, 1 - h * h)), a = k * 2.4 + rand() * 0.8, d = [sin(a) * q, h, cos(a) * q], r = b[3] * (0.78 + rand() * 0.18);
      const at = [b[0] + d[0] * r, b[1] + d[1] * r * 0.86, b[2] + d[2] * r], tilt = unit([d[0] + (rand() - 0.5) * 0.9, d[1] + (rand() - 0.5) * 0.9, d[2] + (rand() - 0.5) * 0.9]);
      B.card(at, tilt, b[3] * (far ? 1.55 : 1.05 + rand() * 0.35), rand() * TAU, mid, 0.62 + 0.38 * Math.min(1, Math.max(0, (at[1] - 2) / 3.2)) + rand() * 0.12);
    }
  }
  return B.geometry();
}

const TREE_NEAR = 95;                            // m da câmera
export function greenery(cx) {
  const M = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3(), c = new Color(), rand = seeded(3303);
  const lists = { tree: [], tall: [], palm: [] }, add = (kind, ...t) => lists[kind === 'tree' && rand() < 0.42 ? 'tall' : kind].push(t);
  for (const t of INNER_TREES) add(t.kind, t.u, 0, t.v, t.s);
  // mata dos morros da ilha, em volta da cerca
  const wild = seeded(3303);
  for (const [u, y, v, k] of cx.hills) if (wild() < (k === 1 ? 0.25 : 0.5)) add(wild() < 0.16 ? 'palm' : 'tree', u + (wild() - 0.5) * 5, y - 0.45, v + (wild() - 0.5) * 5, 0.8 + wild() * 0.95);
  // duas malhas instanciadas por espécie (a completa, para as árvores perto da câmera, e a simples): quem vai em qual é
  // refeito quando a câmera anda; nenhuma projeta sombra
  const sets = Object.entries(lists).map(([kind, trees]) => {
    const list = trees.map(([u, y, v, k]) => ({
      u, v, m: M.compose(p.set(u, y, v), q.setFromAxisAngle(up, rand() * TAU), s.set(k * (0.92 + rand() * 0.16), k * (0.86 + rand() * 0.34), k * (0.92 + rand() * 0.16))).toArray(),
      c: c.setRGB(0.72 + rand() * 0.3, 0.7 + rand() * 0.18, 0.62 + rand() * 0.18).toArray(),
    }));
    const lod = [false, true].map(far => {
      const inst = new InstancedMesh(treeGeometry(kind, far), cx.mat.foliage, list.length);
      list.forEach((t, i) => { inst.setMatrixAt(i, M.fromArray(t.m)), inst.setColorAt(i, c.fromArray(t.c)); });
      inst.computeBoundingSphere(), inst.receiveShadow = inst.castShadow = false;   // (calculada com todas: vale para qualquer divisão)
      return cx.add(inst);
    });
    return { list, lod };
  });
  let cu = Infinity, cv = 0;
  cx.updaters.push(cam => {
    if (Math.hypot(cam.u - cu, cam.v - cv) < 14) return;
    cu = cam.u, cv = cam.v;
    for (const { list, lod } of sets) {
      const n = [0, 0];
      for (const t of list) {
        const k = Math.hypot(t.u - cu, t.v - cv) < TREE_NEAR ? 0 : 1, i = n[k]++;
        lod[k].instanceMatrix.array.set(t.m, i * 16), lod[k].instanceColor.array.set(t.c, i * 3);
      }
      lod.forEach((mesh, k) => { mesh.count = n[k], mesh.visible = n[k] > 0, mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; });
    }
  });
  tufts(cx);
}

// ------------------------------------------------------------------ touceiras
const TUFT = { cell: 4, reach: 62, max: 900 };
/** Tufos de grama só em volta da câmera: uma malha instanciada pequena, que muda de lugar conforme ela anda. */
function tufts(cx) {
  const rand = seeded(717), pos = [], nrm = [], col = [], { kinds, cell } = cx.maps, { u: u0, v: v0, size } = MASK_AREA, N = Math.round(size / cell), n = Math.floor(size / TUFT.cell);
  for (let k = 0; k < 11; k++) {                                         // lâminas de um triângulo, abertas em leque
    const a = k * 2.4, r = 0.03 + rand() * 0.2, h = 0.11 + rand() * 0.17, lean = 0.05 + rand() * 0.1, x = sin(a) * r, z = cos(a) * r, w = 0.014, t = 0.8 + rand() * 0.4;
    pos.push(x - cos(a) * w, 0, z + sin(a) * w, x + cos(a) * w, 0, z - sin(a) * w, x + sin(a) * lean, h, z + cos(a) * lean);
    for (let j = 0; j < 3; j++) nrm.push(0, 1, 0), col.push(...(j < 2 ? [0.055, 0.1, 0.03] : [0.17, 0.25, 0.075]).map(q => q * t));
  }
  const g = new BufferGeometry();
  for (const [name, data] of [['position', pos], ['normal', nrm], ['color', col]]) g.setAttribute(name, new Float32BufferAttribute(data, 3));
  const spots = new Array(n * n).fill(null), grass = (i, j) => { const k = kinds[j * N + i]; return k === 'grama' || k === 'miolo'; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = u0 + (i + rand()) * TUFT.cell, v = v0 + (j + rand()) * TUFT.cell, a = Math.floor((u - u0) / cell), b = Math.floor((v - v0) / cell), turn = rand() * TAU, k = 0.7 + rand() * 0.9;
    if (a < 1 || b < 1 || a > N - 2 || b > N - 2 || ![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([x, y]) => grass(a + x, b + y))) continue;
    spots[j * n + i] = [u, v, sin(turn) * k, cos(turn) * k, k];
  }
  const mesh = new InstancedMesh(g, cx.mat.tufts, TUFT.max), A = mesh.instanceMatrix.array;
  mesh.count = 0, mesh.visible = false, mesh.castShadow = false, mesh.receiveShadow = true, mesh.boundingSphere = new Sphere();
  cx.add(mesh, 'near');
  let cu = Infinity, cv = 0;
  cx.updaters.push((cam, camera) => {
    if (Math.hypot(cam.u - cu, cam.v - cv) < 5) return;
    cu = cam.u, cv = cam.v;
    let c = 0;
    const i0 = Math.floor((cu - u0) / TUFT.cell), j0 = Math.floor((cv - v0) / TUFT.cell), R = Math.ceil(TUFT.reach / TUFT.cell);
    if (camera.position.y < 40) for (let j = Math.max(0, j0 - R); j <= Math.min(n - 1, j0 + R); j++) for (let i = Math.max(0, i0 - R); i <= Math.min(n - 1, i0 + R); i++) {
      const t = spots[j * n + i];
      if (!t || c >= TUFT.max || Math.hypot(t[0] - cu, t[1] - cv) > TUFT.reach) continue;
      A.set([t[3], 0, -t[2], 0, 0, t[4], 0, 0, t[2], 0, t[3], 0, t[0], 0.004, t[1], 1], c++ * 16);
    }
    mesh.count = c, mesh.visible = c > 0, mesh.instanceMatrix.needsUpdate = true, mesh.boundingSphere.center.set(cu, 0, cv), mesh.boundingSphere.radius = TUFT.reach + 2;
  });
}
