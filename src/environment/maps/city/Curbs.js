import { MeshBuckets } from './MeshBuckets.js';
import { finish } from '../../../core/streaming/Pacer.js';

/** Alturas: asfalto um pouco acima do gramado (y = 0); a calçada fica a `meio-fio` acima do asfalto. */
export const ROAD_Y = 0.04;
const CELL = 8;              // m: grade das consultas de altura
const REACH = 4.0;           // m: cada trecho entra nas células até essa distância (calçada mais larga + folga)
const GUTTER = 0.32;         // largura da sarjeta (m)
const CURB_TOP = 0.14;       // largura do topo do meio-fio (m)
const FLARE_RAMP = 0.7;      // abas laterais das rampas de acessibilidade (m)
const FLARE_DRIVE = 0.45;    // abas dos rebaixos de garagem (m)
const key = (i, j) => i * 100003 + j;

/**
 * Meios-fios e calçadas elevadas das ruas urbanas (dados de tools/urbanismo.py).
 *
 * Cada meio-fio é uma polilinha com o asfalto à esquerda e a calçada à direita. Por vértice:
 * altura do meio-fio (pelo tipo da via), largura da calçada, piso (concreto, bloquete, pedra portuguesa)
 * e o rebaixo: fator k da altura junto ao meio-fio (0 = rente ao asfalto) e o comprimento da rampa até a
 * altura cheia. Rampas de acessibilidade nas faixas de pedestres e rebaixos de garagem viram vértices a
 * mais, com abas laterais.
 *
 * A mesma estrutura responde às consultas de altura (física por roda, pedestres): o trecho de meio-fio
 * mais próximo diz se o ponto está no asfalto, na calçada (com a altura da rampa ali) ou além dela.
 */
export class Curbs {
  /**
   * @param D      dados do mapa (meiosfios, rebaixos, meiofio, calcadas)
   * @param extra  rebaixos a mais [x, z, meia largura, k, rampa] (entradas dos postos, da boate...)
   */
  constructor(D, extra = []) {
    if (D) finish(this.#read(D, extra));
  }

  /** O mesmo, em etapas (gerador que devolve os meios-fios prontos). */
  static *create(D, extra = []) {
    const curbs = new Curbs(null);
    yield* curbs.#read(D, extra);
    return curbs;
  }

  *#read(D, extra) {
    let slice = 0;
    const HC = D.meiofio, SW = D.calcadas;
    this.maxSidewalk = Math.max(...Object.values(SW));
    // ---------------------------------------------------------------- polilinhas
    const curves = [];
    for (const rec of D.meiosfios) {
      if (!(++slice & 63)) yield;
      const closed = rec[0] === 1, nk = rec[1];
      const keys = [];
      for (let q = 0; q < nk; q++) keys.push([rec[2 + q * 3], rec[3 + q * 3], rec[4 + q * 3]]);
      let p = 2 + nk * 3, cx = rec[p], cz = rec[p + 1];
      const xs = [cx / 100], zs = [cz / 100];
      for (p += 2; p < rec.length; p += 2) cx += rec[p], cz += rec[p + 1], xs.push(cx / 100), zs.push(cz / 100);
      const n = xs.length, cls = new Uint8Array(n), piso = new Uint8Array(n);
      keys.forEach(([i, c, pi], q) => {
        const end = q + 1 < keys.length ? keys[q + 1][0] : n;
        cls.fill(c, i, end), piso.fill(pi, i, end);
      });
      if (closed && n > 2 && Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]) < 0.05) xs.pop(), zs.pop();
      curves.push({ closed, xs, zs, cls: Array.from(cls.subarray(0, xs.length)), piso: Array.from(piso.subarray(0, xs.length)) });
    }

    // ---------------------------------------------------------------- rebaixos (rampas e garagens)
    const R = D.rebaixos, drops = [];
    for (let k = 0; k < R.length; k += 5) drops.push([R[k] / 10, R[k + 1] / 10, R[k + 2] / 10, R[k + 3] / 100, R[k + 4] / 10]);
    for (const e of extra) drops.push(e);
    const tmp = new CurveIndex(curves);
    yield* tmp.index();
    for (const [x, z, hw, k, len] of drops) {
      if (!(++slice & 255)) yield;
      const hit = tmp.nearest(x, z, 2.5);
      if (!hit) continue;
      const c = curves[hit.curve];
      (c.drops ||= []).push({ s: hit.s, hw, k, len, flare: k < 0.05 && hw < 2 ? FLARE_RAMP : FLARE_DRIVE });
    }

    // ---------------------------------------------------------------- vértices finais (com os rebaixos)
    const X = [], Z = [], S = [], HCa = [], SWa = [], K = [], L = [], P = [], first = [], count = [], closedA = [];
    for (const c of curves) {
      if (!(++slice & 31)) yield;
      const n = c.xs.length, acc = [0];
      for (let i = 1; i < n; i++) acc.push(acc[i - 1] + Math.hypot(c.xs[i] - c.xs[i - 1], c.zs[i] - c.zs[i - 1]));
      const total = acc[n - 1] + (c.closed ? Math.hypot(c.xs[0] - c.xs[n - 1], c.zs[0] - c.zs[n - 1]) : 0);
      // pontos de quebra dos rebaixos (a polilinha ganha vértices ali)
      const breaks = [];
      for (const d of c.drops || []) for (const s of [d.s - d.hw - d.flare, d.s - d.hw, d.s + d.hw, d.s + d.hw + d.flare]) {
        let t = s;
        if (c.closed) t = ((t % total) + total) % total;
        else if (t <= 0.02 || t >= total - 0.02) continue;
        breaks.push(t);
      }
      const all = acc.map((s, i) => [s, i, -1]);
      for (const s of breaks) all.push([s, -1, s]);
      all.sort((a, b) => a[0] - b[0]);
      const profile = s => {   // [k, rampa] no comprimento s
        let k = 1, len = 1;
        for (const d of c.drops || []) {
          let ds = Math.abs(s - d.s);
          if (c.closed) ds = Math.min(ds, total - ds);
          if (ds >= d.hw + d.flare) continue;
          const f = ds <= d.hw ? d.k : d.k + (1 - d.k) * (ds - d.hw) / d.flare;
          if (f < k) k = f, len = d.len;
        }
        return [k, len];
      };
      first.push(X.length);
      closedA.push(c.closed);
      let last = -1e9;
      for (const [s, i] of all) {
        if (s - last < 0.03) continue;   // quebra em cima de um vértice existente
        last = s;
        let x, z, seg;
        if (i >= 0) x = c.xs[i], z = c.zs[i], seg = i;
        else {
          seg = Math.max(0, upper(acc, s) - 1);
          const j = seg + 1 < n ? seg + 1 : 0, l = (seg + 1 < n ? acc[seg + 1] : total) - acc[seg], t = l > 0 ? (s - acc[seg]) / l : 0;
          x = c.xs[seg] + (c.xs[j] - c.xs[seg]) * t, z = c.zs[seg] + (c.zs[j] - c.zs[seg]) * t;
        }
        const [k, len] = profile(s);
        X.push(x), Z.push(z), S.push(s), HCa.push(HC[c.cls[seg]] ?? 0.15), SWa.push(SW[c.cls[seg]] ?? 2.4), K.push(k), L.push(Math.max(0.3, len)), P.push(c.piso[seg]);
      }
      count.push(X.length - first[first.length - 1]);
    }
    const N = X.length;
    yield;
    this.X = Float32Array.from(X), this.Z = Float32Array.from(Z), this.S = Float32Array.from(S);
    this.HC = Float32Array.from(HCa), this.SW = Float32Array.from(SWa), this.K = Float32Array.from(K), this.L = Float32Array.from(L);
    this.P = Uint8Array.from(P);
    this.first = Int32Array.from(first), this.count = Int32Array.from(count), this.closed = closedA;

    // normais (para a calçada) por vértice: bissetriz dos trechos vizinhos, com o fator de "miter"
    this.NX = new Float32Array(N), this.NZ = new Float32Array(N), this.M = new Float32Array(N);
    this.curveOf = new Int32Array(N);
    const segA = [], segB = [];
    for (let c = 0; c < first.length; c++) {
      if (!(++slice & 127)) yield;
      const f = first[c], n = count[c], cl = closedA[c];
      for (let q = 0; q < n; q++) {
        const i = f + q;
        this.curveOf[i] = c;
        const prev = q > 0 ? i - 1 : cl ? f + n - 1 : -1, next = q < n - 1 ? i + 1 : cl ? f : -1;
        let ax = 0, az = 0, bx = 0, bz = 0;
        if (prev >= 0) { const l = Math.hypot(X[i] - X[prev], Z[i] - Z[prev]) || 1; ax = (X[i] - X[prev]) / l, az = (Z[i] - Z[prev]) / l; }
        if (next >= 0) { const l = Math.hypot(X[next] - X[i], Z[next] - Z[i]) || 1; bx = (X[next] - X[i]) / l, bz = (Z[next] - Z[i]) / l; }
        if (prev < 0) ax = bx, az = bz;
        if (next < 0) bx = ax, bz = az;
        // normal à direita de cada trecho: (-dz, dx)
        let nx = -(az + bz), nz = ax + bx;
        const l = Math.hypot(nx, nz);
        if (l < 1e-6) nx = -bz, nz = bx; else nx /= l, nz /= l;
        this.NX[i] = nx, this.NZ[i] = nz;
        this.M[i] = Math.min(2, 1 / Math.max(0.5, nx * -bz + nz * bx));
        if (next >= 0) segA.push(i), segB.push(next);
      }
    }
    this.segA = Int32Array.from(segA), this.segB = Int32Array.from(segB);

    // grade de consulta
    const cells = new Map();
    for (let s = 0; s < segA.length; s++) {
      if (!(++slice & 1023)) yield;
      const a = segA[s], b = segB[s];
      const i0 = Math.floor((Math.min(X[a], X[b]) - REACH) / CELL), i1 = Math.floor((Math.max(X[a], X[b]) + REACH) / CELL);
      const j0 = Math.floor((Math.min(Z[a], Z[b]) - REACH) / CELL), j1 = Math.floor((Math.max(Z[a], Z[b]) + REACH) / CELL);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const h = key(i, j), l = cells.get(h);
          l ? l.push(s) : cells.set(h, [s]);
        }
    }
    this.cells = new Map();
    for (const [h, l] of cells) {
      if (!(++slice & 2047)) yield;
      this.cells.set(h, Int32Array.from(l));
    }
  }

  /**
   * Onde está o ponto em relação ao meio-fio mais próximo. Preenche `out`:
   * zone 0 = longe de meio-fio, 1 = asfalto, 2 = calçada, 3 = além da calçada; height (m, só para 1 e 2);
   * off = distância com sinal ao meio-fio (+ para o lado da calçada).
   */
  query(x, z, out) {
    out.zone = 0;
    const list = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return out;
    const X = this.X, Z = this.Z;
    let best = Infinity, bs = -1, bt = 0, braw = 0;
    for (let q = 0; q < list.length; q++) {
      const s = list[q], a = this.segA[s], b = this.segB[s];
      const ax = X[a], az = Z[a], dx = X[b] - ax, dz = Z[b] - az, L2 = dx * dx + dz * dz;
      const raw = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0, t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
      const ex = x - ax - dx * t, ez = z - az - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) best = d2, bs = s, bt = t, braw = raw;
    }
    if (bs < 0) return out;
    const a = this.segA[bs], b = this.segB[bs], d = Math.sqrt(best);
    // ponta de um meio-fio aberto: além dela não há calçada
    const c = this.curveOf[a];
    if (!this.closed[c] && ((braw < -0.02 && a === this.first[c]) || (braw > 1.02 && b === this.first[c] + this.count[c] - 1))) return out;
    let nx, nz;
    if (bt <= 0) nx = this.NX[a], nz = this.NZ[a];
    else if (bt >= 1) nx = this.NX[b], nz = this.NZ[b];
    else {
      const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1;
      nx = -dz / l, nz = dx / l;
    }
    const px = X[a] + (X[b] - X[a]) * bt, pz = Z[a] + (Z[b] - Z[a]) * bt;
    const off = (x - px) * nx + (z - pz) * nz >= 0 ? d : -d;
    out.off = off;
    out.nx = nx, out.nz = nz;
    if (off < 0) {
      out.zone = 1;
      out.height = ROAD_Y;
      return out;
    }
    const sw = this.SW[a] + (this.SW[b] - this.SW[a]) * bt, hc = this.HC[a] + (this.HC[b] - this.HC[a]) * bt;
    out.sw = sw;
    out.top = ROAD_Y + hc;            // altura da calçada cheia ali
    if (off > sw) {
      out.zone = 3;
      return out;
    }
    const k = this.K[a] + (this.K[b] - this.K[a]) * bt, len = this.L[a] + (this.L[b] - this.L[a]) * bt;
    out.zone = 2;
    out.height = ROAD_Y + hc * (k + (1 - k) * Math.min(1, off / len));
    return out;
  }

  /**
   * Malhas: sarjeta, face e topo do meio-fio e a borda externa da calçada (concreto, `curb`), o piso da
   * calçada (`piso0..2`) e o "avental" de asfalto entre o meio-fio arredondado das esquinas e as faixas
   * das ruas (`apron` -> chave do asfalto da rua mais próxima).
   * @param apron (x, z, nx, nz) => [largura, chave do material, uv(x, z) => [u, v] na UV da via encontrada]
   */
  build(buckets, apron) { finish(this.buildSteps(buckets, apron)); }

  /** O mesmo, em etapas. */
  *buildSteps(buckets, apron) {
    const X = this.X, Z = this.Z, vtx = MeshBuckets.vertex, quad = MeshBuckets.quad;
    // cada balde guarda os anéis já emitidos (vértice da polilinha -> primeiro índice do anel)
    // (sem arrays nem funções temporárias por anel: a montagem cria ~1,2 milhão de vértices)
    const emit = (b, i, kind) => {
      const ring = b.rings || (b.rings = new Map());
      let base = ring.get(i);
      if (base !== undefined) return base;
      const x = X[i], z = Z[i], nx = this.NX[i], nz = this.NZ[i], m = this.M[i];
      const hc = this.HC[i], sw = this.SW[i], k = this.K[i], len = this.L[i], s = this.S[i];
      const dx = nx * m, dz = nz * m;   // deslocamento por metro para dentro da calçada
      if (kind === 'curb') {
        const u = s / 1.5, top = rampY(hc, k, len, 0.02), t14 = rampY(hc, k, len, CURB_TOP), tsw = rampY(hc, k, len, sw);
        base = vtx(b, x - dx * GUTTER, ROAD_Y + 0.007, z - dz * GUTTER, 0, 1, 0, u, 0, 150, 150, 146);
        vtx(b, x, ROAD_Y + 0.007, z, 0, 1, 0, u, 0.32, 150, 150, 146);
        vtx(b, x, ROAD_Y - 0.01, z, -nx, 0, -nz, u, 0, 168, 166, 160);
        vtx(b, x + dx * 0.02, top, z + dz * 0.02, -nx, 0, -nz, u, 0.15, 196, 194, 188);
        vtx(b, x + dx * 0.02, top, z + dz * 0.02, 0, 1, 0, u, 0.2, 222, 220, 214);
        vtx(b, x + dx * CURB_TOP, t14, z + dz * CURB_TOP, 0, 1, 0, u, 0.34, 222, 220, 214);
        vtx(b, x + dx * sw, tsw, z + dz * sw, nx, 0, nz, u, 0.2, 150, 148, 140);
        vtx(b, x + dx * sw, -0.06, z + dz * sw, nx, 0, nz, u, 0, 120, 118, 110);
      } else if (kind === 'piso') {
        // ladrilhos alinhados ao meio-fio (u ao longo, v para dentro); o piso tátil das rampas é uma placa à parte
        // (cor por vértice aqui borrava o amarelo por metros, até o próximo vértice da polilinha)
        const lo = Math.min(len, sw - 0.05);
        base = vtx(b, x + dx * CURB_TOP, rampY(hc, k, len, CURB_TOP), z + dz * CURB_TOP, 0, 1, 0, s, CURB_TOP);
        vtx(b, x + dx * lo, rampY(hc, k, len, lo), z + dz * lo, 0, 1, 0, s, lo);
        vtx(b, x + dx * sw, rampY(hc, k, len, sw), z + dz * sw, 0, 1, 0, s, sw);
      }
      ring.set(i, base);
      return base;
    };
    // borda do avental na via e junto à guia, por vértice da polilinha (a largura sai de uma busca na rede)
    // (uma busca na rede por vértice: largura, piso e UV da via servem ao vértice e ao trecho que começa nele)
    const apronInfo = new Array(X.length);
    const apronAt = i => apronInfo[i] || (apronInfo[i] = apron(X[i], Z[i], this.NX[i], this.NZ[i]));
    const apronEdge = i => {
      const x = X[i], z = Z[i], nx = this.NX[i], nz = this.NZ[i], m = this.M[i];
      const w = apronAt(i)[0];
      return [[x - nx * w, z - nz * w], [x + nx * 0.01 * m, z + nz * 0.01 * m]];
    };
    const PISO = ['piso0', 'piso1', 'piso2'];
    for (let s = 0; s < this.segA.length; s++) {
      if (!(s & 127)) yield;
      const a = this.segA[s], b = this.segB[s];
      const mx = (X[a] + X[b]) / 2, mz = (Z[a] + Z[b]) / 2;
      // meio-fio, sarjeta e borda
      const bc = buckets.at(mx, mz, 'curb', true);
      const ca = emit(bc, a, 'curb'), cb = emit(bc, b, 'curb');
      quad(bc, ca, ca + 1, cb + 1, cb);              // sarjeta
      quad(bc, ca + 2, ca + 3, cb + 3, cb + 2);      // face do meio-fio (para o asfalto)
      quad(bc, ca + 4, ca + 5, cb + 5, cb + 4);      // topo do meio-fio
      quad(bc, ca + 6, ca + 7, cb + 7, cb + 6);      // borda externa (para dentro da quadra)
      // piso da calçada
      const bp = buckets.at(mx, mz, PISO[this.P[a]] || 'piso0', true);
      const pa = emit(bp, a, 'piso'), pb = emit(bp, b, 'piso');
      quad(bp, pa, pa + 1, pb + 1, pb);
      quad(bp, pa + 1, pa + 2, pb + 2, pb + 1);
      // avental (do lado da rua), com o piso da via que ele encosta: quatro vértices por trecho, todos com a
      // UV dessa via (lateral, ao longo), para o paralelepípedo e o concreto continuarem sem emenda até a guia
      const [, apronKey, uvOf] = apronAt(a);
      const ba = buckets.at(mx, mz, apronKey);
      const ea = apronEdge(a), eb = apronEdge(b), i0 = ba.count;
      for (const [px, pz] of [ea[0], ea[1], eb[1], eb[0]]) {
        const [u, v] = uvOf ? uvOf(px, pz) : [0, 0];
        vtx(ba, px, ROAD_Y, pz, 0, 1, 0, u, v);
      }
      quad(ba, i0, i0 + 1, i0 + 2, i0 + 3);
    }
    // piso tátil de alerta (amarelo) no pé de cada rampa de pedestre: placa nítida sobre a parte rebaixada,
    // acompanhando a inclinação da rampa (só nos trechos com as duas pontas rebaixadas; entrada de carro não tem)
    const YEL = [255, 212, 70];   // multiplica a textura do meio-fio (concreto claro com juntas): placas de 30 cm
    const pad = (i, o) => {
      const m = this.M[i], k = this.K[i], hc = this.HC[i];
      return [X[i] + this.NX[i] * o * m, ROAD_Y + hc * (k + (1 - k) * Math.min(1, o / this.L[i])) + 0.005, Z[i] + this.NZ[i] * o * m];
    };
    for (let s = 0; s < this.segA.length; s++) {
      if (!(s & 2047)) yield;
      const a = this.segA[s], b = this.segB[s];
      if (this.K[a] >= 0.05 || this.K[b] >= 0.05 || this.L[a] >= 3 || this.L[b] >= 3) continue;
      const o0 = CURB_TOP + 0.05, o1 = Math.min(CURB_TOP + 0.6, Math.min(this.SW[a], this.SW[b]) - 0.3);
      if (o1 - o0 < 0.2) continue;
      const bk = buckets.at((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2, 'curb', true), ua = this.S[a] / 0.6, ub = this.S[b] / 0.6;
      const i0 = vtx(bk, ...pad(a, o0), 0, 1, 0, ua, 0, ...YEL);
      vtx(bk, ...pad(a, o1), 0, 1, 0, ua, 0.3, ...YEL);
      vtx(bk, ...pad(b, o1), 0, 1, 0, ub, 0.3, ...YEL);
      vtx(bk, ...pad(b, o0), 0, 1, 0, ub, 0, ...YEL);
      quad(bk, i0, i0 + 1, i0 + 2, i0 + 3);
    }
  }
}

/** Altura da calçada a `o` m da guia, com o rebaixo (k = altura relativa na guia, rampa de `len` m). */
function rampY(hc, k, len, o) {
  return ROAD_Y + hc * (k + (1 - k) * Math.min(1, Math.max(0, o) / len));
}

/** Índice do primeiro elemento de `arr` (crescente) maior que v. */
function upper(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (arr[m] <= v) lo = m + 1; else hi = m;
  }
  return lo;
}

/** Busca do ponto mais próximo nas polilinhas cruas (só na carga, para encaixar os rebaixos). */
class CurveIndex {
  constructor(curves) {
    this.curves = curves;
    this.cells = new Map();
    this.acc = curves.map(c => {
      const acc = [0];
      for (let i = 1; i < c.xs.length; i++) acc.push(acc[i - 1] + Math.hypot(c.xs[i] - c.xs[i - 1], c.zs[i] - c.zs[i - 1]));
      return acc;
    });
  }

  *index() {
    for (const [ci, c] of this.curves.entries()) {
      if (!(ci & 31)) yield;
      const n = c.xs.length, m = c.closed ? n : n - 1;
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % n;
        const i0 = Math.floor((Math.min(c.xs[i], c.xs[j]) - 3) / 16), i1 = Math.floor((Math.max(c.xs[i], c.xs[j]) + 3) / 16);
        const j0 = Math.floor((Math.min(c.zs[i], c.zs[j]) - 3) / 16), j1 = Math.floor((Math.max(c.zs[i], c.zs[j]) + 3) / 16);
        for (let a = i0; a <= i1; a++)
          for (let b = j0; b <= j1; b++) {
            const h = key(a, b), l = this.cells.get(h);
            l ? l.push(ci, i) : this.cells.set(h, [ci, i]);
          }
      }
    }
  }

  nearest(x, z, maxDist) {
    const l = this.cells.get(key(Math.floor(x / 16), Math.floor(z / 16)));
    if (!l) return null;
    let best = maxDist, hit = null;
    for (let q = 0; q < l.length; q += 2) {
      const c = this.curves[l[q]], i = l[q + 1], j = (i + 1) % c.xs.length;
      const ax = c.xs[i], az = c.zs[i], dx = c.xs[j] - ax, dz = c.zs[j] - az, L2 = dx * dx + dz * dz;
      const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) best = d, hit = { curve: l[q], s: this.acc[l[q]][i] + t * Math.sqrt(L2) };
    }
    return hit;
  }
}
