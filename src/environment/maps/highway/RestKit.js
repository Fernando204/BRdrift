import { Matrix4, Quaternion, Vector3 } from 'three';
import { S0 } from './RestLayout.js';

/**
 * Ferramentas de geometria do complexo: conversão (a, b) → mundo e malhas planas (faixas de rua, linhas, discos).
 * Tudo é escrito em `Buf` (ver HighwayMap.js): vértices, UV e índices acumulados e depois uma malha por material.
 * O UV das ruas é em coordenadas do mundo (x/8, z/8), assim peças vizinhas do mesmo material emendam sem costura.
 */
const _m = new Matrix4(), _v = new Vector3(), _q = new Quaternion(), _s = new Vector3(), _up = new Vector3(0, 1, 0);

export class Mapper {
  /** s0: o a = 0 na ponte (o posto usa S0; cada trevo das cidades, o s da saída). */
  constructor(hw, s0 = S0) {
    this.hw = hw;
    this.s0 = s0;
    this.tmp = { x: 0, z: 0, h: 0 };
  }
  /** (a, b) → {x, z} do mundo. */
  xz(a, b, out = { x: 0, z: 0 }) {
    const p = this.hw.world(this.s0 + a, b, this.tmp);
    out.x = p.x, out.z = p.z;
    return out;
  }
  /** Rumo (como o do carro) de quem anda para +a em a. */
  heading(a) {
    return this.hw.frame(this.s0 + a).h;
  }
  /** Direção de +b (esquerda de quem anda para +a) em a, no mundo. */
  left(a) {
    const h = this.heading(a);
    return { x: Math.cos(h), z: -Math.sin(h) };
  }
  /** Caminho [{a, b, ...}] → [{x, z, h, ...}] com o rumo de cada ponto pelo trajeto. */
  path(pts) {
    const out = pts.map(p => ({ ...p, ...this.xz(p.a, p.b) }));
    for (let i = 0; i < out.length; i++) {
      const p = out[Math.max(i - 1, 0)], n = out[Math.min(i + 1, out.length - 1)];
      out[i].h = Math.atan2(n.x - p.x, n.z - p.z);
    }
    return out;
  }
  /** Inverso aproximado: (x, z) do mundo → { a, b } (pelo eixo da ponte). */
  local(x, z, out = { a: 0, b: 0 }) {
    const p = this.hw.project(x, z);
    out.a = p.s - this.s0, out.b = p.l;
    return out;
  }
}

/** Matriz de um objeto girado para o rumo h, com escala (lado, altura, ao longo). */
export function put(x, y, z, h, sx, sy, sz) {
  return _m.compose(_v.set(x, y, z), _q.setFromAxisAngle(_up, h), _s.set(sx, sy, sz));
}

/** Faixa plana ao longo de pts [{x, z}] com meia largura `half` (número ou i => número), na altura y (ou p.y). */
export function ribbon(B, pts, half, y = 0.05, { uvScale = 1 / 8, yOf = null } = {}) {
  let prev = -1;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len, dz /= len;
    const w = typeof half === 'function' ? half(i) : half, py = yOf ? yOf(p, i) : y;
    const lx = p.x + dz * w, lz = p.z - dx * w, rx = p.x - dz * w, rz = p.z + dx * w;   // esquerda e direita de quem anda
    const il = B.vert(lx, py, lz, lx * uvScale, lz * uvScale), ir = B.vert(rx, py, rz, rx * uvScale, rz * uvScale);
    if (prev >= 0) B.upTri(prev, prev + 1, il), B.upTri(prev + 1, ir, il);
    prev = il;
  }
}

/** Linha (contínua ou tracejada) a `off` m à esquerda de pts, com largura `width`. */
export function stripe(B, pts, off, width, y, { dash = 0, gap = 0 } = {}) {
  const line = [];
  let acc = 0, on = true, cut = dash;
  const flush = () => { if (line.length > 1) ribbon(B, line.splice(0), width / 2, y); else line.length = 0; };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len, dz /= len;
    if (i) acc += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    if (dash) {
      if (on && acc > cut) on = false, cut = acc + gap, flush();
      else if (!on && acc > cut) on = true, cut = acc + dash;
      if (!on) continue;
    }
    line.push({ x: p.x + dz * off, z: p.z - dx * off });
  }
  flush();
}

/** Polígono convexo (ou estrela a partir do primeiro ponto) plano. */
export function fan(B, ring, y, uvScale = 1 / 8) {
  const c = { x: 0, z: 0 };
  for (const p of ring) c.x += p.x / ring.length, c.z += p.z / ring.length;
  const i0 = B.vert(c.x, y, c.z, c.x * uvScale, c.z * uvScale);
  const ids = ring.map(p => B.vert(p.x, y, p.z, p.x * uvScale, p.z * uvScale));
  for (let i = 0; i < ids.length; i++) B.upTri(i0, ids[i], ids[(i + 1) % ids.length]);
}

/** Coroa circular (r0 .. r1) em volta de (cx, cz). */
export function annulus(B, cx, cz, r0, r1, y, n = 48, uvScale = 1 / 8) {
  const base = B.count;
  for (let k = 0; k <= n; k++) {
    const t = k / n * Math.PI * 2, s = Math.sin(t), c = Math.cos(t);
    for (const r of [r0, r1]) B.vert(cx + s * r, y, cz + c * r, (cx + s * r) * uvScale, (cz + c * r) * uvScale);
    if (k) {
      const a = base + (k - 1) * 2, b = base + k * 2;
      B.upTri(a, a + 1, b), B.upTri(a + 1, b + 1, b);
    }
  }
}

/** Retângulo plano de tamanho (la ao longo do rumo h, wb de lado) centrado em (x, z). */
export function rectXZ(B, x, z, h, la, wb, y, uv = null) {
  const fx = Math.sin(h), fz = Math.cos(h), lx = Math.cos(h), lz = -Math.sin(h), base = B.count;
  const c = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [i, j] of c) {
    const px = x + lx * wb / 2 * i + fx * la / 2 * j, pz = z + lz * wb / 2 * i + fz * la / 2 * j;
    B.vert(px, y, pz, uv ? (i < 0 ? uv[0] : uv[2]) : px / 8, uv ? (j < 0 ? uv[1] : uv[3]) : pz / 8);
  }
  B.upTri(base, base + 1, base + 2), B.upTri(base + 1, base + 3, base + 2);
}

/** Distância de (x, z) ao segmento a-b e o parâmetro t (0..1). */
export function segDist(x, z, a, b, out = { d: 0, t: 0 }) {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0;
  out.t = t, out.d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
  return out;
}
