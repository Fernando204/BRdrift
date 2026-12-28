/**
 * Luz pré-calculada dos hangares e da loja de aviões: traça raios na mesma malha do jogo e grava, por vértice, o céu que chega
 * pelas aberturas, a luz das luminárias e a dos refletores, com sombras de contato e três rebatidas (ver Obra.js).
 *
 *   node tools/assar_luz_aeroporto.mjs            os dois
 *   node tools/assar_luz_aeroporto.mjs loja 64    só um, com menos raios (rascunho)
 *
 * Saída: assets/maps/aeroporto/{hangar,loja}.luz.bin. Rodar sempre que HangarModel.js ou ShopModel.js mudarem.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MAT, LUZ_MAX, assinatura } from '../src/environment/airport/Obra.js';
import { buildHangar, hangarColors, W as HW, D as HD } from '../src/environment/airport/HangarModel.js';
import { buildShop, shopColors } from '../src/environment/airport/ShopModel.js';
import { HANGAR } from '../src/environment/airport/AirportLayout.js';

const NEUTRO = { hangar: '#8d979c', trim: '#5d6a74', accent: '#4c7288' };
const OBRAS = {
  hangar: { build: () => buildHangar(hangarColors(NEUTRO)), door: (x, y, z) => Math.abs(x) < HANGAR.door / 2 && y < HANGAR.doorH && z >= HD },
  loja: { build: () => buildShop(shopColors(NEUTRO)), door: () => false },
};
const only = OBRAS[process.argv[2]] ? [process.argv[2]] : Object.keys(OBRAS), RAYS = +(process.argv[3] || (OBRAS[process.argv[2]] ? 256 : process.argv[2])) || 256;

for (const name of only) {
  const t0 = Date.now(), O = OBRAS[name], bufs = O.build();
  // ------------------------------------------------ junta as malhas
  const N = bufs.reduce((s, b) => s + b.count, 0), T = bufs.reduce((s, b) => s + b.i.length / 3, 0);
  const P = new Float64Array(N * 3), C = new Float64Array(N), kind = new Uint8Array(N), inside = new Uint8Array(N), I = new Int32Array(T * 3), lights = bufs.flatMap(b => b.lights);
  let v = 0, f = 0;
  for (const b of bufs) {
    for (const k of b.i) I[f++] = k + v;
    for (let i = 0; i < b.count; i++, v++) {
      P[v * 3] = b.p[i * 3], P[v * 3 + 1] = b.p[i * 3 + 1], P[v * 3 + 2] = b.p[i * 3 + 2];
      inside[v] = b.t[i] >= 32 ? 1 : 0, kind[v] = b.t[i] % 32;
      C[v] = Math.min(0.8, b.c[i * 3] * 0.3 + b.c[i * 3 + 1] * 0.59 + b.c[i * 3 + 2] * 0.11) * 0.9;
    }
  }
  const Nr = new Float64Array(N * 3), Mid = new Float64Array(N * 3), cnt = new Float64Array(N), TN = new Float64Array(T * 3);
  for (let t = 0; t < T; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, e = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], g = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) TN[t * 3 + k] = n[k] / l;
    for (const q of [a, b, c]) { for (let k = 0; k < 3; k++) Nr[q + k] += n[k], Mid[q + k] += (P[a + k] + P[b + k] + P[c + k]) / 3; cnt[q / 3]++; }
  }
  // de onde os raios saem: um pouco para dentro da face (na quina exata o vértice encosta na peça vizinha) e acima dela
  const From = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) {
    const l = Math.hypot(Nr[i * 3], Nr[i * 3 + 1], Nr[i * 3 + 2]) || 1, d = [0, 1, 2].map(k => Mid[i * 3 + k] / (cnt[i] || 1) - P[i * 3 + k]), dl = Math.hypot(...d) || 1, push = Math.min(0.09, dl * 0.35);
    for (let k = 0; k < 3; k++) Nr[i * 3 + k] /= l, From[i * 3 + k] = P[i * 3 + k] + d[k] / dl * push + Nr[i * 3 + k] * 0.012;
  }
  // ------------------------------------------------ árvore de caixas
  // (pinturas do piso não fazem sombra: ficam a um dedo dele)
  const paint = t => [0, 1, 2].every(k => P[I[t * 3 + k] * 3 + 1] < 0.075) && TN[t * 3 + 1] > 0.9 && ![MAT.piso, MAT.calcada].includes(kind[I[t * 3]]);
  const order = Int32Array.from({ length: T }, (_, i) => i).filter(t => !paint(t)), cen = new Float64Array(T * 3), nodes = [];
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) cen[t * 3 + k] = (P[I[t * 3] * 3 + k] + P[I[t * 3 + 1] * 3 + k] + P[I[t * 3 + 2] * 3 + k]) / 3;
  const build = (a, b) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cl = [1e9, 1e9, 1e9], ch = [-1e9, -1e9, -1e9];
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { const t = order[i]; for (let j = 0; j < 3; j++) { const q = P[I[t * 3 + j] * 3 + k]; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q; } const c = cen[t * 3 + k]; if (c < cl[k]) cl[k] = c; if (c > ch[k]) ch[k] = c; }
    const id = nodes.length, n = { lo, hi, a, b, l: -1, r: -1 };
    nodes.push(n);
    if (b - a <= 4) return id;
    const ax = [0, 1, 2].sort((p, q) => ch[q] - cl[q] - ch[p] + cl[p])[0];
    order.subarray(a, b).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]);
    const m = (a + b) >> 1;
    n.l = build(a, m), n.r = build(m, b);
    return id;
  };
  build(0, order.length);
  const M = nodes.length, box = new Float64Array(M * 6), link = new Int32Array(M * 4);
  nodes.forEach((n, i) => { box.set(n.lo, i * 6), box.set(n.hi, i * 6 + 3), link.set([n.l, n.r, n.a, n.b], i * 4); });
  const stack = new Int32Array(64), hit = { t: 0, tri: -1, u: 0, v: 0 };
  /** Raio mais próximo (any: qualquer obstáculo serve). */
  const cast = (ox, oy, oz, dx, dy, dz, far, any) => {
    let sp = 0, best = far, tri = -1, bu = 0, bv = 0;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    stack[sp++] = 0;
    while (sp) {
      const n = stack[--sp], q = n * 6;
      let a = (box[q] - ox) * ix, b = (box[q + 3] - ox) * ix, lo = Math.min(a, b), hi = Math.max(a, b);
      a = (box[q + 1] - oy) * iy, b = (box[q + 4] - oy) * iy, lo = Math.max(lo, Math.min(a, b)), hi = Math.min(hi, Math.max(a, b));
      a = (box[q + 2] - oz) * iz, b = (box[q + 5] - oz) * iz, lo = Math.max(lo, Math.min(a, b)), hi = Math.min(hi, Math.max(a, b));
      if (hi < Math.max(lo, 0) || lo > best) continue;
      const l = link[n * 4];
      if (l >= 0) { stack[sp++] = l, stack[sp++] = link[n * 4 + 1]; continue; }
      for (let i = link[n * 4 + 2]; i < link[n * 4 + 3]; i++) {
        const t = order[i], A = I[t * 3] * 3, B = I[t * 3 + 1] * 3, D = I[t * 3 + 2] * 3;
        const e1x = P[B] - P[A], e1y = P[B + 1] - P[A + 1], e1z = P[B + 2] - P[A + 2], e2x = P[D] - P[A], e2y = P[D + 1] - P[A + 1], e2z = P[D + 2] - P[A + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det, sx = ox - P[A], sy = oy - P[A + 1], sz = oz - P[A + 2], u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, w = (dx * qx + dy * qy + dz * qz) * inv;
        if (w < 0 || u + w > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d < 1e-4 || d >= best) continue;
        best = d, tri = t, bu = u, bv = w;
        if (any) return true;
      }
    }
    if (any) return false;
    hit.t = best, hit.tri = tri, hit.u = bu, hit.v = bv;
    return tri >= 0;
  };
  // ------------------------------------------------ luz direta das luminárias
  const E = [0, 1, 2, 3].map(() => new Float64Array(N));                       // r, g, b, a
  for (let i = 0; i < N; i++) {
    const o = i * 3, n = [Nr[o], Nr[o + 1], Nr[o + 2]];
    for (const L of lights) {
      const nx = Math.max(1, Math.min(6, Math.round(L.sx / 0.6))), nz = Math.max(1, Math.min(6, Math.round(L.sz / 0.6)));
      let sum = 0;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const x = L.p[0] + ((a + 0.5) / nx - 0.5) * L.sx, z = L.p[2] + ((b + 0.5) / nz - 0.5) * L.sz;
        let dx = x - From[o], dy = L.p[1] - From[o + 1], dz = z - From[o + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-6; dx /= d, dy /= d, dz /= d;
        const cs = dx * n[0] + dy * n[1] + dz * n[2], cl = -(dx * L.n[0] + dy * L.n[1] + dz * L.n[2]);
        if (cs <= 0 || cl <= 0) continue;
        const e = L.power / (nx * nz) * (L.cone + 1) / (2 * Math.PI) * cl ** L.cone * cs / (d * d + 0.04);
        if (e < 2e-4 || cast(From[o], From[o + 1], From[o + 2], dx, dy, dz, d - 0.02, true)) continue;
        sum += e;
      }
      E[L.channel === 'a' ? 3 : 2][i] += sum;
    }
  }
  // ------------------------------------------------ meia esfera: céu e rebatidas (os acertos ficam guardados)
  const dirs = Array.from({ length: RAYS }, (_, k) => { const r = Math.sqrt((k + 0.5) / RAYS), a = k * 2.399963; return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)]; });
  const HT = new Int32Array(N * RAYS).fill(-1), HU = new Float32Array(N * RAYS), HV = new Float32Array(N * RAYS), sky = [new Float64Array(N), new Float64Array(N)];
  const buried = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    const o = i * 3, nx = Nr[o], ny = Nr[o + 1], nz = Nr[o + 2], ux = Math.abs(ny) > 0.9 ? 1 : 0, uy = ux ? 0 : 1;
    let tx = uy * nz, ty = -ux * nz, tz = ux * ny - uy * nx; const tl = Math.hypot(tx, ty, tz); tx /= tl, ty /= tl, tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    for (let k = 0; k < RAYS; k++) {
      const [a, b, c] = dirs[k], dx = tx * a + bx * b + nx * c, dy = ty * a + by * b + ny * c, dz = tz * a + bz * b + nz * c;
      const g = dy < -1e-6 ? -From[o + 1] / dy : 1e9;                          // chão de fora
      if (cast(From[o], From[o + 1], From[o + 2], dx, dy, dz, Math.max(0.001, Math.min(g, 400)), false)) {
        const t = hit.tri;
        if (TN[t * 3] * dx + TN[t * 3 + 1] * dy + TN[t * 3 + 2] * dz > 0) { buried[i]++; continue; }                 // avesso: escuro
        if (kind[I[t * 3]] === MAT.translucido) { sky[0][i] += inside[i] ? 0.42 : 0.5; continue; }
        HT[i * RAYS + k] = t, HU[i * RAYS + k] = hit.u, HV[i * RAYS + k] = hit.v;
        continue;
      }
      const s = dy < 0 ? (inside[i] ? 0.42 : 1) : 1;
      let ch = 0;
      if (inside[i]) { const q = (HD + 0.05 - From[o + 2]) / dz; if (dz > 0 && O.door(From[o] + dx * q, From[o + 1] + dy * q, HD + 0.05)) ch = 1; }
      sky[ch][i] += s;
    }
  }
  for (const c of [0, 1]) for (let i = 0; i < N; i++) E[c][i] = sky[c][i] / RAYS;
  // rebatidas: a luz de cada face atingida × a cor dela
  let last = E.map(e => Float64Array.from(e));
  for (let bounce = 0; bounce < 4; bounce++) {
    const next = E.map(() => new Float64Array(N));
    for (let i = 0; i < N; i++) for (let k = 0; k < RAYS; k++) {
      const t = HT[i * RAYS + k];
      if (t < 0) continue;
      const u = HU[i * RAYS + k], w = HV[i * RAYS + k], a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2], q = C[a] / RAYS;
      for (let h = 0; h < 4; h++) next[h][i] += q * (last[h][a] * (1 - u - w) + last[h][b] * u + last[h][c] * w);
    }
    for (let h = 0; h < 4; h++) for (let i = 0; i < N; i++) E[h][i] += next[h][i];
    last = next;
  }
  // vértice enterrado noutra peça (o piso sob uma base, a parede atrás do friso): herda a luz dos vizinhos, um pouco mais escura,
  // para a sombra de contato acabar rente à peça e não em dentes
  let hidden = Uint8Array.from(buried, n => n > RAYS * 0.3 ? 1 : 0);
  for (let step = 0; step < 3; step++) {
    const sum = E.map(() => new Float64Array(N)), n = new Uint16Array(N), next = Uint8Array.from(hidden);
    for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { const a = I[t * 3 + k]; if (hidden[a]) for (const b of [I[t * 3 + (k + 1) % 3], I[t * 3 + (k + 2) % 3]]) if (!hidden[b]) { n[a]++; for (let h = 0; h < 4; h++) sum[h][a] += E[h][b]; } }
    for (let i = 0; i < N; i++) if (n[i]) { next[i] = 0; for (let h = 0; h < 4; h++) E[h][i] = sum[h][i] / n[i] * 0.72; }
    hidden = next;
  }
  // translúcidos por dentro: claros por si mesmos
  for (let i = 0; i < N; i++) if (kind[i] === MAT.translucido && inside[i]) E[0][i] = Math.max(E[0][i], 0.75);
  // ------------------------------------------------ arquivo
  const out = Buffer.alloc(8 + 4 * bufs.length + N * 4);
  out.writeUInt32BE(0x4c555a31, 0), out.writeUInt32BE(assinatura(bufs), 4), bufs.forEach((b, i) => out.writeUInt32BE(b.count, 8 + i * 4));
  for (let i = 0; i < N; i++) for (let h = 0; h < 4; h++) out[8 + 4 * bufs.length + i * 4 + h] = Math.min(255, Math.round(Math.sqrt(Math.max(0, E[h][i]) / LUZ_MAX) * 255));
  mkdirSync('assets/maps/aeroporto', { recursive: true });
  writeFileSync(`assets/maps/aeroporto/${name}.luz.bin`, out);
  const mean = (h, ins) => { let s = 0, n = 0; for (let i = 0; i < N; i++) if (inside[i] === ins && Nr[i * 3 + 1] > 0.9) s += E[h][i], n++; return (s / n).toFixed(3); };
  console.log(name, `${N} vértices, ${T} triângulos, ${lights.length} luzes, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(out.length / 1024).toFixed(0)} KB`, 'piso dentro r g b a:', [0, 1, 2, 3].map(h => mean(h, 1)).join(' '), '| fora:', [0, 1, 2, 3].map(h => mean(h, 0)).join(' '));
}
