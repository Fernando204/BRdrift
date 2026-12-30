import {
  BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, MeshStandardMaterial, RGBAFormat, SRGBColorSpace, Sphere,
} from 'three';
import { seeded } from './surfaces.js';
import { CPU_CANVAS, sharedTexture } from './textures.js';
import { ShadowCasters } from './maps/city/ShadowCasters.js';
import { finish } from '../core/streaming/Pacer.js';

/**
 * Árvores de todos os mapas (nasceram na Ilha do Drift). As copas são um miolo fechado e escuro com cachos de folhas
 * (recorte, sem transparência) em volta; a normal de cada cacho aponta para fora da copa, então ela recebe luz como um volume.
 *
 * Três versões de cada espécie: de perto (~240 triângulos), do meio (~110) e a de longe, dois quadros cruzados com a própria
 * árvore desenhada neles (4 triângulos). O TreeField escolhe qual aparece pela distância da câmera.
 */
const { PI, sin, cos } = Math, TAU = PI * 2;

/** Quadros do atlas da folhagem (768 x 512): [u0, v0, u1, v1]; com folga, senão os vizinhos opacos riscam a borda nos mipmaps. */
const T3 = 1 / 3;
export const LEAF = Object.freeze({
  cluster: [0.012, 0.52, T3 - 0.012, 0.985], frond: [T3, 0.52, 2 * T3, 0.985], bloom: [2 * T3 + 0.012, 0.52, 0.988, 0.985],
  bark: [0.007, 0.01, T3 - 0.007, 0.49], dense: [T3 + 0.007, 0.01, 2 * T3 - 0.007, 0.49], needle: [2 * T3 + 0.012, 0.015, 0.99, 0.48],
  bloomCore: [2 * T3 + 0.12, 0.68, 1 - 0.12, 0.82],
});

/** Atlas das folhas (uma textura para o jogo todo). */
export const foliageTexture = () => sharedTexture('folhagem', leafTexture);

function leafTexture() {
  const c = document.createElement('canvas'), S = 256, rand = seeded(909), g = c.getContext('2d', CPU_CANVAS);
  c.width = S * 3, c.height = S * 2;
  const leaf = (x, y, r, a, light) => {
    g.save(), g.translate(x, y), g.rotate(a);
    g.fillStyle = `hsl(${84 + rand() * 26},${34 + rand() * 18}%,${light}%)`;
    g.beginPath(), g.moveTo(-r, 0), g.quadraticCurveTo(0, -r * 0.62, r, 0), g.quadraticCurveTo(0, r * 0.62, -r, 0), g.fill();
    g.strokeStyle = 'rgba(190,205,130,.28)', g.lineWidth = 1, g.beginPath(), g.moveTo(-r, 0), g.lineTo(r, 0), g.stroke(), g.restore();
  };
  // cacho de folhas, com galhos finos e borda irregular
  g.save(), g.beginPath(), g.rect(0, 0, S, S), g.clip();
  g.strokeStyle = '#4a3a24', g.lineWidth = 3;
  for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28 + rand() * 0.4; g.beginPath(), g.moveTo(S / 2, S / 2), g.lineTo(S / 2 + Math.cos(a) * 88, S / 2 + Math.sin(a) * 88), g.stroke(); }
  for (let k = 0; k < 330; k++) { const a = rand() * 6.28, q = Math.sqrt(rand()) * (88 + 26 * Math.sin(a * 5 + 1)); leaf(S / 2 + Math.cos(a) * q, S / 2 + Math.sin(a) * q, 8 + rand() * 8, a + (rand() - 0.5) * 1.8, 21 + k / 330 * 20 + rand() * 9); }
  g.restore();
  // folha de palmeira: nervura no meio e folíolos inclinados
  g.save(), g.translate(S, 0), g.beginPath(), g.rect(0, 0, S, S), g.clip();
  for (const s of [-1, 1]) for (let k = 0; k < 44; k++) {
    const x = 6 + k * 5.6, l = (S * 0.47) * Math.sin(Math.min(1, 0.25 + k / 44 * 0.9) * Math.PI) ** 0.7 * (0.85 + rand() * 0.15) + 4;
    g.fillStyle = `hsl(${86 + rand() * 18},${38 + rand() * 12}%,${20 + rand() * 12}%)`;
    g.beginPath(), g.moveTo(x - 2.6, S / 2), g.lineTo(x + l * 0.42, S / 2 + s * l), g.lineTo(x + 2.8, S / 2), g.fill();
  }
  g.fillStyle = '#8f9a52', g.fillRect(0, S / 2 - 3, S - 4, 6), g.restore();
  // casca: sulcos na vertical, que emendam dos lados
  g.save(), g.translate(0, S), g.beginPath(), g.rect(0, 0, S, S), g.clip(), g.fillStyle = '#75614a', g.fillRect(0, 0, S, S);
  for (let k = 0; k < 420; k++) { const x = rand() * S, y = rand() * S, v = 34 + rand() * 90; g.fillStyle = `rgba(${v + 14},${v},${v - 16},.5)`; for (const o of [-S, 0, S]) g.fillRect(x + o, y, 2 + rand() * 4, 14 + rand() * 46); }
  g.restore();
  // folhagem fechada (o miolo da copa)
  g.save(), g.translate(S, S), g.beginPath(), g.rect(0, 0, S, S), g.clip(), g.fillStyle = '#26371a', g.fillRect(0, 0, S, S);
  for (let k = 0; k < 760; k++) leaf(rand() * S, rand() * S, 8 + rand() * 8, rand() * 6.28, 18 + k / 760 * 17 + rand() * 9);
  g.restore();
  // cacho florido (ipês): quase branco, a cor vem da árvore
  g.save(), g.translate(S * 2, 0), g.beginPath(), g.rect(0, 0, S, S), g.clip();
  for (let k = 0; k < 360; k++) {
    const a = rand() * 6.28, q = Math.sqrt(rand()) * (90 + 22 * Math.sin(a * 5 + 2)), v = 62 + k / 360 * 26 + rand() * 9;
    g.fillStyle = `hsl(45,14%,${v}%)`, g.beginPath(), g.ellipse(S / 2 + Math.cos(a) * q, S / 2 + Math.sin(a) * q, 5 + rand() * 6, 4 + rand() * 4, rand() * 3, 0, 7), g.fill();
  }
  g.restore();
  // ramo de pinheiro: o galho corre da esquerda para a direita, com as agulhas inclinadas para a ponta
  g.save(), g.translate(S * 2, S), g.beginPath(), g.rect(0, 0, S, S), g.clip();
  for (const s of [-1, 1]) for (let k = 0; k < 150; k++) {
    const x = rand() * S * 0.94, l = (S * 0.44) * Math.min(1, 0.35 + x / S) * Math.sqrt(Math.max(0.02, 1 - x / S)) * (0.7 + rand() * 0.5);
    g.strokeStyle = `hsl(${96 + rand() * 22},${26 + rand() * 12}%,${13 + rand() * 17}%)`, g.lineWidth = 3 + rand() * 3;
    g.beginPath(), g.moveTo(x, S / 2), g.lineTo(Math.min(S - 3, x + l * 0.75), S / 2 + s * l), g.stroke();
  }
  g.fillStyle = '#4a3a26', g.fillRect(0, S / 2 - 3, S * 0.9, 6), g.restore();
  // os pontos vazios levam o verde das folhas (num canvas virariam preto e escureceriam o contorno nos mipmaps)
  const W = S * 3, H = S * 2, src = g.getImageData(0, 0, W, H).data, data = new Uint8Array(src.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = (y * W + x) * 4, b = ((H - 1 - y) * W + x) * 4, empty = src[a + 3] < 24;
    data[b] = empty ? 74 : src[a], data[b + 1] = empty ? 98 : src[a + 1], data[b + 2] = empty ? 44 : src[a + 2], data[b + 3] = src[a + 3];
  }
  const t = new DataTexture(data, W, H, RGBAFormat);
  t.colorSpace = SRGBColorSpace, t.magFilter = LinearFilter, t.minFilter = LinearMipmapLinearFilter, t.generateMipmaps = true, t.anisotropy = 4, t.needsUpdate = true;
  return t;
}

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
  blob([x, y, z, r], rand, center, shade, frame) {
    const g = new IcosahedronGeometry(r, 0), P = g.attributes.position, seen = new Map(), [u0, v0, u1, v1] = frame, corner = [[0, 0], [1, 0], [0.5, 1]];
    for (let i = 0; i < P.count; i++) {
      const q = [P.getX(i), P.getY(i), P.getZ(i)], key = q.map(t => t.toFixed(2)).join(), f = seen.get(key) ?? 0.84 + rand() * 0.3, t = corner[i % 3];
      seen.set(key, f);
      const w = [x + q[0] * f, y + q[1] * f * 0.86, z + q[2] * f];
      this.i.push(this.vert(w, dir(w, center), u0 + (u1 - u0) * t[0], v0 + (v1 - v0) * t[1], shade * (0.72 + 0.3 * (q[1] + r) / (2 * r))));
    }
    g.dispose();
  }
  /** Cacho de folhas: um quadrado de lado s em `at`, de frente para `n`, girado `a`. */
  card(at, n, s, a, center, k, frame = LEAF.cluster) {
    const t = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], x = unit(cross(t, n)), y = cross(n, x), [u0, v0, u1, v1] = frame, ids = [];
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = i * cos(a) - j * sin(a), q = i * sin(a) + j * cos(a), w = at.map((o, m) => o + (x[m] * p + y[m] * q) * s / 2);
      ids.push(this.vert(w, dir(w, center), i < 0 ? u0 : u1, j < 0 ? v0 : v1, k));
    }
    this.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  /** Ramo de pinheiro: do tronco para fora no rumo `a`, caindo `drop` até a ponta (tip: largura dela). */
  spray(a, y, r, w, drop, k, tip = 1) {
    const [u0, v0, u1, v1] = LEAF.needle, nrm = unit([sin(a) * 0.8, 0.75, cos(a) * 0.8]), ids = [];
    for (const [t, j] of [[0, -1], [1, -1], [1, 1], [0, 1]]) ids.push(this.vert([sin(a) * r * t + cos(a) * w * j / 2 * (t ? tip : 1), y - drop * t, cos(a) * r * t - sin(a) * w * j / 2 * (t ? tip : 1)], nrm, t ? u1 : u0, j < 0 ? v0 : v1, k * (0.62 + 0.42 * t)));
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

/** As formas de árvore: tronco (com a curva), galhos e volumes da copa [x, y, z, raio]. */
const SHAPES = {
  tree: { seed: 77, trunk: [[0, -0.5, 0, 0.27], [0.04, 0.35, 0, 0.19], [0.12, 1.5, 0.05, 0.15], [0.05, 3.1, 0, 0.1]], blobs: [[0, 3.75, 0, 1.6], [1.15, 3.2, 0.55, 1.1], [-1.05, 3.35, -0.55, 1.15], [0.15, 4.85, -0.1, 1.05]] },
  tall: { seed: 41, trunk: [[0, -0.5, 0, 0.24], [-0.05, 0.4, 0.03, 0.16], [-0.14, 2, 0.1, 0.13], [0.02, 3.8, 0, 0.08]], blobs: [[0.1, 3.5, 0.1, 1.2], [-0.35, 4.6, -0.15, 1.25], [0.5, 4.2, -0.6, 0.85], [0.1, 5.7, 0.1, 0.95]] },
  // sibipiruna: copa larga e baixa, em patamares
  wide: { seed: 63, trunk: [[0, -0.5, 0, 0.3], [0.03, 0.4, 0, 0.21], [-0.1, 1.7, 0.08, 0.17], [0.05, 3.2, 0, 0.11]], blobs: [[0, 4.35, 0, 1.35], [1.9, 3.85, 0.4, 1.2], [-1.75, 4.0, 0.75, 1.25], [0.25, 3.95, -1.85, 1.15], [-0.35, 3.8, 1.95, 1.05]] },
  // ipê florido: copa aberta sem folhas verdes (a cor vem da árvore)
  bloom: { seed: 29, leaf: 'bloom', trunk: [[0, -0.5, 0, 0.23], [0.05, 0.4, 0.02, 0.15], [-0.12, 1.9, 0.08, 0.12], [0.06, 3.7, 0, 0.07]], blobs: [[0.05, 4.7, 0, 1.3], [1.15, 4.05, 0.4, 1.0], [-1.1, 4.2, 0.3, 1.05], [0, 4.05, -1.15, 0.95]] },
  bush: { seed: 88, bush: true, trunk: [[0, -0.3, 0, 0.08], [0, 0.1, 0, 0.07], [0, 0.3, 0, 0.05], [0, 0.6, 0, 0.03]], blobs: [[0, 0.5, 0, 0.62], [0.45, 0.38, 0.2, 0.42], [-0.38, 0.4, -0.25, 0.46]] },
};
export function treeGeometry(kind, far = false) {
  const B = new LeafBuf();
  if (kind === 'pine') {
    const L = far ? 6 : 9, N = far ? 5 : 7, rand = seeded(52);
    B.tube([[0, -0.5, 0, 0.26], [0, far ? 4 : 2.4, 0, 0.16], ...(far ? [] : [[0, 7.4, 0, 0.04]])], far ? 3 : 6);
    for (let l = 0; l < L; l++) {
      const t = l / L, y = 1.9 + 6.3 * t, r = 2.15 * (1 - t) ** 0.85 + 0.35;
      for (let k = 0; k < N; k++) B.spray((k + (l % 2) * 0.5 + rand() * 0.3) / N * TAU, y + rand() * 0.35, r * (0.85 + rand() * 0.3), r * (far ? 1.35 : 0.95) + 0.25, r * (0.32 + rand() * 0.16), 0.82 + t * 0.3 + rand() * 0.12);
    }
    for (let k = 0; k < 3; k++) B.spray(k / 3 * TAU, 7.3, 0.05, 0.9, -1.7, 1, 0.08);        // a ponta
    return B.geometry();
  }
  if (kind === 'palm' || kind === 'royal') {
    // palm: coqueiro, tronco curvo; royal: palmeira-imperial, tronco alto, reto e claro
    const royal = kind === 'royal', T = far ? 2 : 5, bend = t => (royal ? 0 : sin(t * 1.4) * 0.5), X = bend(1), H = royal ? 10.5 : 6.25;
    B.tube(Array.from({ length: T + 1 }, (_, k) => { const t = k / T; return [bend(t), t * H - (k ? 0 : 0.5), 0, k ? (royal ? 0.24 - 0.09 * t : 0.17 - 0.06 * t) : (royal ? 0.33 : 0.27)]; }), far ? 3 : 6, royal ? 1.55 : 1.1);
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
  if (!far && !S.bush) for (const b of S.blobs.slice(0, 3)) { const y = b[1] - b[3] * 1.35; B.tube([[S.trunk[2][0], y - 0.35, S.trunk[2][2], 0.08], [b[0] * 0.85, b[1] - 0.2, b[2] * 0.85, 0.035]], 3, 0.85); }
  for (const b of S.blobs) {
    B.blob([b[0], b[1], b[2], b[3] * (far ? 0.84 : 0.68)], rand, mid, 1, LEAF[S.leaf === 'bloom' ? 'bloomCore' : 'dense']);
    const n = far ? 4 : S.bush ? 9 : S.blobs.length > 4 ? 11 : 13;
    for (let k = 0; k < n; k++) {                                        // cachos espalhados pela casca do volume (espiral de Fibonacci)
      const h = 1 - (k + 0.5) / n * 1.75, q = Math.sqrt(Math.max(0, 1 - h * h)), a = k * 2.4 + rand() * 0.8, d = [sin(a) * q, h, cos(a) * q], r = b[3] * (0.78 + rand() * 0.18);
      const at = [b[0] + d[0] * r, b[1] + d[1] * r * 0.86, b[2] + d[2] * r], tilt = unit([d[0] + (rand() - 0.5) * 0.9, d[1] + (rand() - 0.5) * 0.9, d[2] + (rand() - 0.5) * 0.9]);
      B.card(at, tilt, b[3] * (far ? 1.55 : 1.05 + rand() * 0.35), rand() * TAU, mid, 0.62 + 0.38 * Math.min(1, Math.max(0, S.bush ? at[1] : (at[1] - 2) / 3.2)) + rand() * 0.12, LEAF[S.leaf || 'cluster']);
    }
  }
  return B.geometry();
}

// ------------------------------------------------------------------ árvore de longe: quadros com o retrato dela
/** Espécies na ordem das células do atlas de retratos; [meia largura, altura] do quadro em metros (na escala 1). */
const PORTRAIT = { tree: [2.75, 6.4], tall: [2.35, 7.1], palm: [3.9, 7.6], wide: [3.7, 6.2], bloom: [2.7, 6.5], pine: [2.75, 9.2], royal: [3.6, 12], bush: [1.05, 1.35] };
const SPECIES = Object.keys(PORTRAIT), CELL_W = 128, CELL_H = 256, COLS = SPECIES.length, SUPER = 2;

/** Atlas dos retratos: cada árvore de perto desenhada de lado, uma vez, por um rasterizador simples na CPU. */
const portraitTexture = () => sharedTexture('retratos-das-arvores', drawPortraits);
function drawPortraits() {
  const src = foliageTexture().image, W = CELL_W * COLS, H = CELL_H, data = new Uint8Array(W * H * 4);
  const lin = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.2), w = CELL_W * SUPER, h = CELL_H * SUPER;
  SPECIES.forEach((kind, cell) => {
    const g = treeGeometry(kind), P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color, I = g.index.array, [hw, top] = PORTRAIT[kind];
    const z = new Float32Array(w * h).fill(-1e9), rgb = new Float32Array(w * h * 3);
    const X = i => (P.getX(i) / hw * 0.5 + 0.5) * w, Y = i => P.getY(i) / top * h;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]], ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c), area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-3) continue;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(h - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(w - 1, Math.max(ax, bx, cx)); x++) {
        const px = x + 0.5, py = y + 0.5, k1 = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area, k2 = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area, k0 = 1 - k1 - k2;
        if (k0 < 0 || k1 < 0 || k2 < 0) continue;
        const mix = (A, q) => A.array[a * A.itemSize + q] * k0 + A.array[b * A.itemSize + q] * k1 + A.array[c * A.itemSize + q] * k2, depth = mix(P, 2), at = y * w + x;
        if (depth <= z[at]) continue;
        const u = Math.min(src.width - 1, Math.floor(mix(U, 0) * src.width)), v = Math.min(src.height - 1, Math.floor(mix(U, 1) * src.height)), s = (v * src.width + u) * 4;
        if (src.data[s + 3] < 107) continue;
        const shade = mix(C, 0) * (0.72 + 0.28 * Math.max(0, mix(N, 1)) + 0.12 * mix(N, 2));   // o volume da copa fica no retrato
        z[at] = depth;
        for (let q = 0; q < 3; q++) rgb[at * 3 + q] = lin[src.data[s + q]] * shade;
      }
    }
    g.dispose();
    // média dos vazios: a cor da copa (nos mipmaps o contorno não escurece)
    const mean = [0, 0, 0]; let n = 0;
    for (let i = 0; i < w * h; i++) if (z[i] > -1e8) n++, mean[0] += rgb[i * 3], mean[1] += rgb[i * 3 + 1], mean[2] += rgb[i * 3 + 2];
    for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) {
      const c = [0, 0, 0]; let full = 0;
      for (let j = 0; j < SUPER; j++) for (let i = 0; i < SUPER; i++) {
        const at = (y * SUPER + j) * w + x * SUPER + i;
        if (z[at] > -1e8) full++, c[0] += rgb[at * 3], c[1] += rgb[at * 3 + 1], c[2] += rgb[at * 3 + 2];
      }
      const o = (y * W + cell * CELL_W + x) * 4;
      for (let q = 0; q < 3; q++) data[o + q] = 255 * Math.min(1, (full ? c[q] / full : mean[q] / n) ** (1 / 2.2));
      data[o + 3] = 255 * full / (SUPER * SUPER);
    }
  });
  const portraits = new DataTexture(data, W, H, RGBAFormat);
  portraits.colorSpace = SRGBColorSpace, portraits.magFilter = LinearFilter, portraits.minFilter = LinearMipmapLinearFilter, portraits.generateMipmaps = true, portraits.anisotropy = 2, portraits.needsUpdate = true;
  return portraits;
}

/** Dois quadros cruzados de 1 m de meia largura e 1 m de altura; as normais abrem para os lados, como na copa. */
function portraitGeometry() {
  const p = [], n = [], uv = [], i = [];
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const b = p.length / 3;
    for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) p.push(s * dx, y, s * dz), n.push(...unit([s * dx * 0.55, 0.45 + y * 0.5, s * dz * 0.55])), uv.push((s + 1) / 2, y);
    i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new BufferGeometry();
  for (const [name, data, size] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2]]) g.setAttribute(name, new Float32BufferAttribute(data, size));
  return g.setIndex(i), g;
}

/** A normal vem da copa, não da face; e o recorte engrossa nos mipmaps (senão as copas somem de longe). */
const CROWN_NORMAL = 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;';
const cutout = (w, h) => `#include <map_fragment>
{ vec2 tx = vMapUv * vec2(${w.toFixed(1)}, ${h.toFixed(1)}); vec2 a = dFdx(tx), b = dFdy(tx); diffuseColor.a *= 1.0 + 0.3 * max(0.0, 0.5 * log2(max(dot(a, a), dot(b, b)))); }`;

function leafMaterial(light) {
  const m = new MeshStandardMaterial({ map: foliageTexture(), alphaTest: 0.42, vertexColors: true, side: DoubleSide, roughness: 1 });
  m.onBeforeCompile = sh => {
    // a cor da árvore tinge a copa, não a casca
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (uv.x < 0.333 && uv.y < 0.5) vColor.rgb = color.rgb;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', CROWN_NORMAL).replace('#include <map_fragment>', cutout(768, 512));
    light?.(sh);
  };
  m.customProgramCacheKey = () => 'flora-folhas' + (light ? '-luz' : '');
  return m;
}

/** uFlora: (x, z) de onde a divisão foi feita e o raio (m) dentro do qual a árvore de longe se recolhe. */
function portraitMaterial(uFlora, light) {
  const m = new MeshStandardMaterial({ map: portraitTexture(), alphaTest: 0.4, side: DoubleSide, roughness: 1 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uFlora = uFlora;
    sh.vertexShader = 'attribute float aCell;\nuniform vec3 uFlora;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((aCell + mix(0.01, 0.99, uv.x)) / ${COLS.toFixed(1)}, mix(0.004, 0.996, uv.y));`)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nif (distance(instanceMatrix[3].xz, uFlora.xy) < uFlora.z) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', CROWN_NORMAL).replace('#include <map_fragment>', cutout(CELL_W * COLS, CELL_H))
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, smoothstep(0.12, 0.4, vMapUv.y));');
    light?.(sh);
  };
  m.customProgramCacheKey = () => 'flora-retratos' + (light ? '-luz' : '');
  return m;
}

// ------------------------------------------------------------------ o conjunto de um mapa
const GRID = 40, STEP = 9;   // m: célula da busca e quanto a câmera anda até refazer a divisão
/**
 * As árvores de um mapa. add() planta; build() cria uma malha de retratos por região (some com ela) e duas malhas por
 * espécie que acompanham a câmera; update() refaz quem vai em qual. Coordenadas do mundo.
 */
export class TreeField {
  /** light(shader): acrescenta a luz própria do lugar aos materiais (arenas). */
  constructor(parent, { shadows = 0, light = null } = {}) {
    this.parent = parent, this.light = light;
    this.trees = [];
    this.regions = new Map();       // grupo -> índices
    this.uFlora = { value: { x: 0, y: 0, z: 0 } };
    this.near = 54, this.mid = 112;
    this.shadowRadius = shadows;
    this.lastX = Infinity, this.lastZ = Infinity;
  }

  /** kind: espécie (SHAPES, palm, royal, pine); s: escala; turn: rumo; color: [r, g, b] que multiplica a folhagem; sy: estica. */
  add(kind, x, y, z, s, turn, color, sy = s, group = this.parent) {
    const c = cos(turn) * s, n = sin(turn) * s, i = this.trees.push({ kind, x, z, m: [c, 0, -n, 0, 0, sy, 0, 0, n, 0, c, 0, x, y, z, 1], color }) - 1;
    const list = this.regions.get(group);
    list ? list.push(i) : this.regions.set(group, [i]);
    return i;
  }

  /** onRegion(grupo, malha, total): para quem reduz a densidade das regiões distantes. */
  build(onRegion) { return finish(this.buildSteps(onRegion)); }

  /** O mesmo, em etapas. */
  *buildSteps(onRegion = null) {
    if (!this.trees.length) return this;
    const far = portraitMaterial(this.uFlora, this.light), quads = portraitGeometry(), leaf = leafMaterial(this.light);
    const rand = seeded(4407);
    for (const [group, list] of this.regions) {
      yield;
      // embaralhadas: quem desenha só uma parte da região mostra um subconjunto espalhado
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      const g = new BufferGeometry();
      for (const k in quads.attributes) g.setAttribute(k, quads.attributes[k]);
      g.setIndex(quads.index);
      const n = list.length, cells = new Float32Array(n), colors = new Float32Array(n * 3), mesh = new InstancedMesh(g, far, n), M = mesh.instanceMatrix.array;
      list.forEach((id, i) => {
        const t = this.trees[id], [w, h] = PORTRAIT[t.kind];
        M.set(t.m, i * 16), cells[i] = SPECIES.indexOf(t.kind), colors.set(t.color, i * 3);
        for (let q = 0; q < 3; q++) M[i * 16 + q] *= w, M[i * 16 + 4 + q] *= h, M[i * 16 + 8 + q] *= w;
      });
      g.setAttribute('aCell', new InstancedBufferAttribute(cells, 1));
      mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
      mesh.name = 'arvores_longe', mesh.renderOrder = 1.2, /* depois de prédios e relevo: a folhagem coberta nem é calculada */ mesh.receiveShadow = true, mesh.castShadow = false, mesh.computeBoundingSphere();
      group.add(mesh), onRegion?.(group, mesh, n);
    }
    this.cells = new Map();
    for (let i = 0; i < this.trees.length; i++) {
      if (!(i & 2047)) yield;
      const t = this.trees[i], k = Math.floor(t.x / GRID) * 100003 + Math.floor(t.z / GRID), l = this.cells.get(k);
      l ? l.push(i) : this.cells.set(k, [i]);
    }
    const count = {};
    for (const t of this.trees) count[t.kind] = (count[t.kind] || 0) + 1;
    this.sets = {};
    for (const kind in count) this.sets[kind] = [320, 900].map((max, k) => {
      const cap = Math.min(max, count[kind]), mesh = new InstancedMesh(treeGeometry(kind, k === 1), leaf, cap);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mesh.name = 'arvores_perto', mesh.count = 0, mesh.visible = false, mesh.receiveShadow = true, mesh.castShadow = false, mesh.boundingSphere = new Sphere();
      this.parent.add(mesh);
      return mesh;
    });
    yield;
    if (this.shadowRadius) this.casters = yield* ShadowCasters.create(this.shadowKinds(), this.parent, this.shadowRadius);
    return this;
  }

  /** Quem projeta sombra, no formato do ShadowCasters: a copa simples, com o recorte das folhas. */
  shadowKinds() {
    const out = {};
    for (const t of this.trees) (out['arvore_' + t.kind] ||= { kind: t.kind, matrices: [], x: [], z: [] }), out['arvore_' + t.kind].matrices.push(...t.m), out['arvore_' + t.kind].x.push(t.x), out['arvore_' + t.kind].z.push(t.z);
    for (const o of Object.values(out)) o.geometry = this.sets[o.kind][1].geometry, o.material = this.sets[o.kind][1].material, o.matrices = new Float32Array(o.matrices), o.x = new Float32Array(o.x), o.z = new Float32Array(o.z);
    return out;
  }

  /** Alcance de cada versão pela distância de LOD das opções gráficas. */
  setDetail(lodDistance) {
    this.near = lodDistance * 0.17, this.mid = lodDistance * 0.35, this.lastX = Infinity;
  }

  update(x, z, focus = null) {
    if (focus) this.casters?.update(focus.x, focus.z);
    if (!this.sets || (Math.abs(x - this.lastX) < STEP && Math.abs(z - this.lastZ) < STEP)) return;
    this.lastX = x, this.lastZ = z;
    const sets = this.sets, R = this.mid, near2 = this.near ** 2, mid2 = R * R;
    let reach = R;
    for (const kind in sets) sets[kind][0].count = sets[kind][1].count = 0;
    const found = [];
    for (let i = Math.floor((x - R) / GRID); i <= Math.floor((x + R) / GRID); i++) for (let j = Math.floor((z - R) / GRID); j <= Math.floor((z + R) / GRID); j++) {
      const list = this.cells.get(i * 100003 + j);
      if (list) for (const id of list) { const t = this.trees[id], d = (t.x - x) ** 2 + (t.z - z) ** 2; if (d < mid2) found.push([d, t]); }
    }
    // cabendo todas ou não, as mais perto entram primeiro; se faltar lugar, o raio dos retratos encolhe até a primeira que ficou de fora
    found.sort((a, b) => a[0] - b[0]);
    for (const [d, t] of found) {
      const [a, b] = sets[t.kind], mesh = d < near2 && a.count < a.instanceMatrix.count ? a : b;
      if (mesh.count >= mesh.instanceMatrix.count) { reach = Math.sqrt(d); break; }
      mesh.instanceMatrix.array.set(t.m, mesh.count * 16), mesh.instanceColor.array.set(t.color, mesh.count++ * 3);
    }
    const u = this.uFlora.value;
    u.x = x, u.y = z, u.z = reach;
    for (const kind in sets) for (const mesh of sets[kind]) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.boundingSphere.center.set(x, mesh.instanceMatrix.array[13] + 4, z), mesh.boundingSphere.radius = R + 60;
      for (const [a, k] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) a.clearUpdateRanges(), a.addUpdateRange(0, mesh.count * k), a.needsUpdate = true;
    }
  }
}

/** Verdes de uma árvore: variam em claridade e tom, sem sair do natural. v e t: sorteios de 0 a 1. */
export const leafTint = (v, t) => [0.68 + v * 0.42 + t * 0.12, 0.74 + v * 0.3, 0.6 + v * 0.26 - t * 0.12];
