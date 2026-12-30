import { ShapeUtils, Vector2 } from 'three';
import { MeshBuckets } from './MeshBuckets.js';
import { finish } from '../../../core/streaming/Pacer.js';
import { ROAD_Y } from './Curbs.js';

const vtx = MeshBuckets.vertex, quad = MeshBuckets.quad, tri = MeshBuckets.tri;
const YELLOW = [242, 190, 40], WHITE = [240, 240, 234];
const PAINT_Y = ROAD_Y + 0.008;   // acima das camadas das vias de paralelepípedo/concreto (até 6 mm)

/**
 * Faixas de rolamento (asfalto por tipo de pavimento), acostamentos das estradas, pinturas
 * (eixo, faixas, bordas, zebras, linhas de retenção e "PARE") e praças/canteiros.
 */
export class StreetSurfaces {
  constructor(map, D, roads, curbs) {
    this.map = map;
    this.D = D;
    this.roads = roads;
    this.curbs = curbs;
  }

  /** Asfalto das vias e acostamento das estradas rurais. */
  buildRoads(buckets) { finish(this.roadSteps(buckets)); }

  /** O mesmo, em etapas (como os outros *Steps daqui). */
  *roadSteps(buckets) {
    let slice = 0;
    const L = this.D.larguras, layer = alignedLayers(this.roads);
    for (const r of this.roads) {
      if (!(++slice & 7)) yield;
      const hw = L[r.c];
      if (r.c === 9) continue;                       // viaduto: o tabuleiro é de Viaducts.js
      if (r.c === 7) { ribbon(buckets, r.P, hw, 0.034 + layer.get(r) * 0.0008, 'pav3', false); continue; }
      const aligned = r.pav === 2 || r.pav === 4;
      // o desenho do piso e os trilhos dos pneus seguem a via: onde duas vias se sobrepõem (cruzamentos), cada uma
      // fica numa camada 1,2 mm acima da outra; no mesmo plano as duas texturas brigavam (z-fighting)
      ribbon(buckets, r.P, hw, ROAD_Y + layer.get(r) * 0.0012, 'pav' + r.pav, aligned);
      if (!r.urban) ribbon(buckets, r.P, hw + 1.3, ROAD_Y - 0.012, 'shoulder', false);
    }
  }

  /** Sinalização horizontal (some no LOD distante). */
  buildMarkings(buckets) { finish(this.markingSteps(buckets)); }

  *markingSteps(buckets) {
    let slice = 0;
    const L = this.D.larguras;
    for (const r of this.roads) {
      if (!(++slice & 15)) yield;
      if (r.c === 10) {                              // canteiro central: duas pistas, cada uma com duas faixas
        const line = polyline(r.P), s0 = r.trim0 + 0.5, s1 = line.total - r.trim1 - 0.5, hw = L[10];
        if (s1 - s0 > 6) for (const e of [-1, 1]) {
          paint(buckets, line, s0, s1, e * (hw + 1.7) / 2, 0.11, WHITE, 8);
          paint(buckets, line, s0 + 3, s1 - 3, e * 2.05, 0.1, YELLOW, 0);
        }
        continue;
      }
      if (r.c >= 7 || r.pav === 2 || r.pav === 3) continue;   // terra e paralelepípedo não têm pintura (a da pista do autódromo é de Autodrome.js)
      const hw = L[r.c], line = polyline(r.P), s0 = r.trim0 + 0.5, s1 = line.total - r.trim1 - 0.5;
      if (s1 - s0 < 6) continue;
      if (r.urban) {
        if (r.c <= 1) {
          paint(buckets, line, s0, s1, -0.11, 0.11, YELLOW, 0);
          paint(buckets, line, s0, s1, 0.11, 0.11, YELLOW, 0);
          if (hw >= 5.9) for (const o of [-hw / 2, hw / 2]) paint(buckets, line, s0, s1, o, 0.11, WHITE, 8);
        } else if (r.c === 2 || r.c === 3 || r.c === 6) {
          if (line.total > 24) paint(buckets, line, s0, s1, 0, 0.11, YELLOW, r.c === 2 ? 6 : 5);
        }
      } else if (r.c <= 3 || r.c === 6) {
        paint(buckets, line, s0, s1, 0, 0.12, YELLOW, r.c <= 1 ? 0 : 8);
        for (const o of [-(hw - 0.3), hw - 0.3]) paint(buckets, line, 0, line.total, o, 0.12, WHITE, 0);
      }
    }
    // faixas de pedestres (zebras): listras no sentido da via, atravessando-a
    const F = this.D.faixas || [];
    for (let k = 0; k < F.length; k += 5) {
      if (!(++slice & 63)) yield;
      const x = F[k] / 10, z = F[k + 1] / 10, a = F[k + 2] / 10 * Math.PI / 180, hw = F[k + 3] / 10, w = F[k + 4] / 10;
      const ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
      const n = Math.max(3, Math.floor((2 * hw - 0.5) / 0.9)), start = -(n - 1) / 2 * 0.9;
      const b = buckets.at(x, z, 'paint', true);
      for (let i = 0; i < n; i++) {
        const c = start + i * 0.9;
        rect(b, x + vx * c, z + vz * c, ux, uz, w / 2, 0.22, PAINT_Y + 0.001, WHITE);
      }
    }
    // linhas de retenção e "PARE"
    const T = this.D.retencao || [];
    for (let k = 0; k < T.length; k += 5) {
      if (!(++slice & 63)) yield;
      const x = T[k] / 10, z = T[k + 1] / 10, a = T[k + 2] / 10 * Math.PI / 180, hl = T[k + 3] / 10, pare = T[k + 4];
      const dx = Math.cos(a), dz = Math.sin(a);
      // a linha atravessa a meia pista (perpendicular à via), 40 cm de espessura
      rect(buckets.at(x, z, 'paint', true), x, z, dx, dz, 0.2, hl - 0.15, PAINT_Y + 0.001, WHITE);
      if (!pare) continue;
      // texto antes da linha (para quem chega), letras esticadas no sentido da via
      const cx = x + dx * 2.6, cz = z + dz * 2.6, rx = dz, rz = -dx, W = Math.min(2 * hl - 0.6, 2.4), H = 2.6;
      const b = buckets.at(cx, cz, 'words');
      const p = (u, v) => [cx + rx * (u - 0.5) * W + dx * (0.5 - v) * H, cz + rz * (u - 0.5) * W + dz * (0.5 - v) * H];
      const i0 = vtx(b, ...xyz(p(0, 0)), 0, 1, 0, 0.0, 0);
      vtx(b, ...xyz(p(1, 0)), 0, 1, 0, 0.25, 0);
      vtx(b, ...xyz(p(1, 1)), 0, 1, 0, 0.25, 1);
      vtx(b, ...xyz(p(0, 1)), 0, 1, 0, 0.0, 1);
      // face para cima: confere pelo produto vetorial
      const A = p(0, 0), B = p(1, 0), C = p(1, 1);
      const up = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) > 0;
      up ? quad(b, i0, i0 + 1, i0 + 2, i0 + 3) : quad(b, i0, i0 + 3, i0 + 2, i0 + 1);
    }
  }

  /**
   * Praças e canteiros (na altura da calçada), caminhos das praças e o largo do coreto/chafariz,
   * cada um com a lateral até o chão (#skirts).
   * Registra as áreas para a consulta de altura (`plates`).
   */
  buildPlazas(buckets, plates) { finish(this.plazaSteps(buckets, plates)); }

  *plazaSteps(buckets, plates) {
    let slice = 0;
    const q = {}, lawns = [], paved = [];
    for (const rec of this.D.areas || []) {
      if (!(++slice & 7)) yield;
      const pts = [];
      let x = rec[1], z = rec[2];
      pts.push(x / 10, z / 10);
      for (let k = 3; k < rec.length; k += 2) x += rec[k], z += rec[k + 1], pts.push(x / 10, z / 10);
      if (pts.length >= 4 && Math.hypot(pts[0] - pts[pts.length - 2], pts[1] - pts[pts.length - 1]) < 0.05) pts.length -= 2;
      if (pts.length < 6) continue;
      // altura: a da calçada em volta (mediana das bordas)
      const hs = [];
      for (let k = 0; k < pts.length; k += 2) {
        this.curbs.query(pts[k], pts[k + 1], q);
        if (q.zone >= 2 && q.top) hs.push(q.top);
      }
      hs.sort((a, b) => a - b);
      const h = (hs.length ? hs[hs.length >> 1] : ROAD_Y + 0.15) - 0.004;
      const grown = grow(pts, 0.35);
      plates.addPolygon(grown, h, false);
      fillPolygon(buckets, grown, h, 'grama');
      lawns.push([Array.from({ length: grown.length / 2 }, (_, k) => [grown[k * 2], grown[k * 2 + 1]]), h]);
    }
    // caminhos (retângulos de pedra portuguesa)
    const C = this.D.caminhos || [];
    for (let k = 0; k < C.length; k += 5) {
      const x = C[k] / 10, z = C[k + 1] / 10, a = C[k + 2] / 10 * Math.PI / 180, hl = C[k + 3] / 10, hw = C[k + 4] / 10;
      const h = plates.heightAt(x, z);
      if (h === null) continue;
      rect(buckets.at(x, z, 'pracaPiso'), x, z, Math.cos(a), Math.sin(a), hl, hw, h + 0.006, null);
    }
    // largos redondos (coreto e chafariz)
    const M = this.D.mobiliario || [];
    for (let k = 0; k < M.length; k += 5) {
      const t = M[k];
      if (t !== 11 && t !== 12) continue;
      const x = M[k + 1] / 10, z = M[k + 2] / 10, h = plates.heightAt(x, z);
      if (h === null) continue;
      disc(buckets.at(x, z, 'pracaPiso'), x, z, t === 11 ? 7 : 5.5, h + 0.007, 28);
    }
    // calçadões do OpenStreetMap (triângulos prontos)
    for (const t of this.D.pracas || []) {
      yield;
      const edges = [];
      const b = buckets.at(t[0] / 10, t[1] / 10, 'pracaPiso');
      for (let k = 0; k < t.length; k += 6) {
        const P = [[t[k] / 10, t[k + 1] / 10], [t[k + 2] / 10, t[k + 3] / 10], [t[k + 4] / 10, t[k + 5] / 10]];
        const up = (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]) - (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) > 0;
        const ids = P.map(([px, pz]) => vtx(b, px, ROAD_Y + 0.15, pz, 0, 1, 0, 0, 0));
        up ? tri(b, ids[0], ids[1], ids[2]) : tri(b, ids[0], ids[2], ids[1]);
        plates.addPolygon(P.flat(), ROAD_Y + 0.15, true);
        edges.push(P);
      }
      paved.push(edges);
    }
    for (const edges of paved) this.#skirts(buckets, plates, edges, ROAD_Y + 0.15), yield;
    for (const [P, h] of lawns) {
      if (!(++slice & 7)) yield;
      this.#skirts(buckets, plates, [P], h);
    }
  }

  /**
   * Lateral dos pisos elevados (praças, calçadões, gramados): em cada aresta de fora de `polys` desce uma borda de concreto
   * até dentro do chão, como a borda externa das calçadas. Onde encosta em outro piso ou numa calçada não aparece: não é feita.
   */
  #skirts(buckets, plates, polys, h) {
    const count = new Map(), q = {}, id = ([x, z]) => Math.round(x * 10) + ',' + Math.round(z * 10);
    for (const P of polys) P.forEach((a, i) => {
      const b = P[(i + 1) % P.length], ka = id(a), kb = id(b), k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      count.set(k, count.has(k) ? null : [P, a, b]);          // aresta de dois triângulos do mesmo piso: fica por dentro
    });
    for (const e of count.values()) {
      if (!e) continue;
      const [P, [ax, az], [bx, bz]] = e, L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ccw = P.reduce((s, [x, z], i) => { const [u, v] = P[(i + 1) % P.length]; return s + x * v - u * z; }, 0) > 0 ? 1 : -1;
      const nx = (bz - az) / L * ccw, nz = -(bx - ax) / L * ccw, n = Math.max(1, Math.ceil(L / 4));   // trechos de até 4 m
      for (let i = 0; i < n; i++) {
        const x0 = ax + (bx - ax) * i / n, z0 = az + (bz - az) * i / n, x1 = ax + (bx - ax) * (i + 1) / n, z1 = az + (bz - az) * (i + 1) / n;
        const mx = (x0 + x1) / 2 + nx * 0.12, mz = (z0 + z1) / 2 + nz * 0.12, it = plates.at(mx, mz);
        if (it && !it.abs && it.h >= h - 0.02) continue;
        this.curbs.query(mx, mz, q);
        if (q.zone === 2 && q.height >= h - 0.02) continue;
        const b = buckets.at(mx, mz, 'curb', true), u = L / n / 1.5, i0 = b.count;
        vtx(b, x0, h, z0, nx, 0, nz, 0, 0.2, 172, 169, 160), vtx(b, x1, h, z1, nx, 0, nz, u, 0.2, 172, 169, 160);
        vtx(b, x1, -0.3, z1, nx, 0, nz, u, 0, 118, 114, 105), vtx(b, x0, -0.3, z0, nx, 0, nz, 0, 0, 118, 114, 105);
        (z1 - z0) * nx - (x1 - x0) * nz > 0 ? quad(b, i0, i0 + 1, i0 + 2, i0 + 3) : quad(b, i0, i0 + 3, i0 + 2, i0 + 1);
      }
    }
  }
}

/**
 * Miolo das quadras na altura da calçada: cada meio-fio fechado em volta de uma quadra vira um piso de
 * grama logo abaixo da calçada (os quintais, recuos e terrenos ficam no nível da calçada, sem degrau na
 * borda de dentro). Pula quadras com praça/canteiro (já têm piso) e as que encostam num posto ou num extra
 * (boate, oficina, residência: têm o próprio chão), via reject(x, z).
 * @returns quantas quadras ganharam piso
 */
export function buildBlocks(curbs, buckets, plates, reject) { return finish(blockSteps(curbs, buckets, plates, reject)); }

export function* blockSteps(curbs, buckets, plates, reject) {
  const { X, Z, HC, NX, NZ, first, count, closed } = curbs;
  let made = 0;
  for (let c = 0; c < first.length; c++) {
    if (!(c & 7)) yield;
    const f = first[c], n = count[c];
    if (!closed[c] || n < 4) continue;
    const pts = [];
    let hc = 0;
    for (let i = f; i < f + n; i++) pts.push(X[i], Z[i]), hc = Math.max(hc, HC[i]);
    if (Math.hypot(pts[0] - pts[pts.length - 2], pts[1] - pts[pts.length - 1]) < 0.05) pts.length -= 2;
    // a calçada (normal do meio-fio) precisa estar do lado de dentro: senão é o asfalto que está dentro
    if (!inside(pts, X[f] + NX[f] * 0.4, Z[f] + NZ[f] * 0.4)) continue;
    const contour = [];
    for (let k = 0; k < pts.length; k += 2) contour.push(new Vector2(pts[k], pts[k + 1]));
    const tris = ShapeUtils.triangulateShape(contour, []);
    let bad = false;
    for (const [i, j, k] of tris) {
      const x = (contour[i].x + contour[j].x + contour[k].x) / 3, z = (contour[i].y + contour[j].y + contour[k].y) / 3;
      if (plates.at(x, z) || reject(x, z)) { bad = true; break; }
    }
    if (bad) continue;
    const h = ROAD_Y + hc - 0.012;
    plates.addPolygon(pts, h, false);
    fillPolygon(buckets, pts, h, 'quadra', contour, tris);
    made++;
  }
  return made;
}

/** Piso retangular (terreno, estacionamento) e faixas pintadas soltas (vagas); abs: y absoluto (lote com relevo). */
export function plateRect(buckets, x, z, a, hu, hv, y, key, abs = false) {
  rect(buckets.at(x, z, key, false, abs), x, z, Math.cos(a), Math.sin(a), hu, hv, y, null);
}

export function paintRect(buckets, x, z, ux, uz, hu, hv, y, abs = false) {
  rect(buckets.at(x, z, 'paint', true, abs), x, z, ux, uz, hu, hv, y, WHITE);
}

/**
 * Saia vertical (alturas absolutas) de (x0, z0) a (x1, z1), de yTop a yBottom, com a face para o lado (nx, nz):
 * a borda de um piso de lote acima do terreno. UV em metros (ao longo, altura).
 */
export function skirtQuad(buckets, x0, z0, x1, z1, yTop, yBottom, nx, nz, key) {
  const b = buckets.at((x0 + x1) / 2, (z0 + z1) / 2, key, false, true), L = Math.hypot(x1 - x0, z1 - z0), i0 = b.count;
  vtx(b, x0, yTop, z0, nx, 0, nz, 0, yTop);
  vtx(b, x1, yTop, z1, nx, 0, nz, L, yTop);
  vtx(b, x1, yBottom, z1, nx, 0, nz, L, yBottom);
  vtx(b, x0, yBottom, z0, nx, 0, nz, 0, yBottom);
  // de frente para (nx, nz): o triângulo 0-1-2 tem a normal (dz, 0, -dx); se ela aponta para o outro lado, 0-3-2-1
  if ((z1 - z0) * nx - (x1 - x0) * nz > 0) quad(b, i0, i0 + 1, i0 + 2, i0 + 3);
  else quad(b, i0, i0 + 3, i0 + 2, i0 + 1);
}

// ---------------------------------------------------------------------- áreas planas (consulta de altura)
/** Polígonos e retângulos girados com altura própria (praças, estacionamentos), numa grade. */
export class Plates {
  constructor() {
    this.items = [];
    this.cells = new Map();
  }

  #index(item, x0, z0, x1, z1) {
    const id = this.items.length;
    this.items.push(item);
    for (let i = Math.floor(x0 / 32); i <= Math.floor(x1 / 32); i++)
      for (let j = Math.floor(z0 / 32); j <= Math.floor(z1 / 32); j++) {
        const h = i * 100003 + j, l = this.cells.get(h);
        l ? l.push(id) : this.cells.set(h, [id]);
      }
  }

  /** Polígono [x0, z0, x1, z1, ...] na altura h; paved = piso de rua (aderência de asfalto). */
  addPolygon(pts, h, paved) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < pts.length; k += 2) x0 = Math.min(x0, pts[k]), x1 = Math.max(x1, pts[k]), z0 = Math.min(z0, pts[k + 1]), z1 = Math.max(z1, pts[k + 1]);
    this.#index({ poly: Float32Array.from(pts), h, paved, x0, z0, x1, z1 }, x0, z0, x1, z1);
  }

  /** Retângulo girado (centro, ângulo do eixo u, meias medidas) na altura h; abs: h absoluto (piso de lote com relevo). */
  addRect(x, z, a, hu, hv, h, paved, abs = false) {
    const r = Math.hypot(hu, hv);
    this.#index({ x, z, c: Math.cos(a), s: Math.sin(a), hu, hv, h, paved, abs }, x - r, z - r, x + r, z + r);
  }

  /** Item sob o ponto (ou null). */
  at(x, z) {
    const l = this.cells.get(Math.floor(x / 32) * 100003 + Math.floor(z / 32));
    if (!l) return null;
    for (let q = l.length - 1; q >= 0; q--) {    // o último posto por cima vence (terreno sobre a quadra)
      const it = this.items[l[q]];
      if (it.poly) {
        if (x < it.x0 || x > it.x1 || z < it.z0 || z > it.z1) continue;
        if (inside(it.poly, x, z)) return it;
      } else {
        const dx = x - it.x, dz = z - it.z;
        if (Math.abs(dx * it.c + dz * it.s) <= it.hu && Math.abs(-dx * it.s + dz * it.c) <= it.hv) return it;
      }
    }
    return null;
  }

  heightAt(x, z) {
    const it = this.at(x, z);
    return it ? it.h : null;
  }
}

function inside(P, x, z) {
  let c = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Afasta as bordas de um polígono em `d` metros (para encaixar por baixo da calçada). */
function grow(P, d) {
  const n = P.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += P[i * 2] * P[j * 2 + 1] - P[j * 2] * P[i * 2 + 1];
  }
  const sgn = area > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n;
    let ax = P[i * 2] - P[a * 2], az = P[i * 2 + 1] - P[a * 2 + 1], bx = P[b * 2] - P[i * 2], bz = P[b * 2 + 1] - P[i * 2 + 1];
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    ax /= la, az /= la, bx /= lb, bz /= lb;
    // normal para fora: no sentido anti-horário (área > 0 em x-z) fica à direita... conforme o sinal
    let nx = (az + bz) * sgn, nz = -(ax + bx) * sgn;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l, nz /= l;
    const m = Math.min(2, 1 / Math.max(0.5, nx * bz * sgn - nz * bx * sgn));
    out.push(P[i * 2] + nx * d * m, P[i * 2 + 1] + nz * d * m);
  }
  return out;
}

function fillPolygon(buckets, P, h, key, contour = null, tris = null) {
  const n = P.length / 2;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) cx += P[i * 2], cz += P[i * 2 + 1];
  contour ||= Array.from({ length: n }, (_, i) => new Vector2(P[i * 2], P[i * 2 + 1]));
  tris ||= ShapeUtils.triangulateShape(contour, []);
  const b = buckets.at(cx / n, cz / n, key);
  const base = b.count;
  for (const v of contour) vtx(b, v.x, h, v.y, 0, 1, 0, v.x, v.y);
  for (const [i, j, k] of tris) {
    const A = contour[i], B = contour[j], C = contour[k];
    const up = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y) > 0;
    up ? tri(b, base + i, base + j, base + k) : tri(b, base + i, base + k, base + j);
  }
}

// ---------------------------------------------------------------------- primitivas
const xyz = ([x, z], y = PAINT_Y) => [x, y, z];

/** Polilinha com comprimento acumulado e normais (com "miter") por vértice. */
function polyline(P) {
  const n = P.length / 2, acc = new Float64Array(n), nx = new Float64Array(n), nz = new Float64Array(n), m = new Float64Array(n);
  for (let k = 1; k < n; k++) acc[k] = acc[k - 1] + Math.hypot(P[k * 2] - P[k * 2 - 2], P[k * 2 + 1] - P[k * 2 - 1]);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    let d0x = P[k * 2] - P[a * 2], d0z = P[k * 2 + 1] - P[a * 2 + 1], d1x = P[b * 2] - P[k * 2], d1z = P[b * 2 + 1] - P[k * 2 + 1];
    const l0 = Math.hypot(d0x, d0z) || 1, l1 = Math.hypot(d1x, d1z) || 1;
    d0x /= l0, d0z /= l0, d1x /= l1, d1z /= l1;
    if (k === 0) d0x = d1x, d0z = d1z;
    if (k === n - 1) d1x = d0x, d1z = d0z;
    let tx = d0x + d1x, tz = d0z + d1z;
    const tl = Math.hypot(tx, tz);
    tl < 1e-6 ? (tx = d1x, tz = d1z) : (tx /= tl, tz /= tl);
    nx[k] = -tz, nz[k] = tx;                                   // à direita de quem anda na polilinha
    m[k] = Math.min(2.5, 1 / Math.max(0.4, tx * d1x + tz * d1z));
  }
  return { P, n, acc, nx, nz, m, total: acc[n - 1] };
}

/** Ponto a `s` m do início e `o` m para a direita. */
function along(line, s, o) {
  const { P, acc, n } = line;
  let k = 0;
  while (k < n - 2 && acc[k + 1] < s) k++;
  const l = acc[k + 1] - acc[k] || 1, t = Math.max(0, Math.min(1, (s - acc[k]) / l));
  const x = P[k * 2] + (P[k * 2 + 2] - P[k * 2]) * t, z = P[k * 2 + 1] + (P[k * 2 + 3] - P[k * 2 + 1]) * t;
  const dx = (P[k * 2 + 2] - P[k * 2]) / l, dz = (P[k * 2 + 3] - P[k * 2 + 1]) / l;
  return [x - dz * o, z + dx * o];
}

/**
 * Faixa pintada entre s0 e s1, deslocada `o` m para a direita, com largura `w`.
 * dash = período do tracejado (m; 0 = contínua).
 */
function paint(buckets, line, s0, s1, o, w, color, dash) {
  const { P, acc, n } = line;
  const pts = [[s0, ...along(line, s0, 0)]];
  for (let k = 1; k < n - 1; k++) if (acc[k] > s0 && acc[k] < s1) pts.push([acc[k], P[k * 2], P[k * 2 + 1], k]);
  pts.push([s1, ...along(line, s1, 0)]);
  const off = (q, side) => {
    const [, x, z, k] = q;
    let nx, nz, m = 1;
    if (k !== undefined) nx = line.nx[k], nz = line.nz[k], m = line.m[k];
    else {
      const [ax, az] = along(line, q[0], 0), [bx, bz] = along(line, q[0] + 0.05, 0), l = Math.hypot(bx - ax, bz - az) || 1;
      nx = -(bz - az) / l, nz = (bx - ax) / l;
    }
    const d = (o + side * w / 2) * m;
    return [x + nx * d, z + nz * d];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const A = pts[i], B = pts[i + 1];
    if (B[0] - A[0] < 0.01) continue;
    const b = buckets.at((A[1] + B[1]) / 2, (A[2] + B[2]) / 2, 'paint', true);
    const va = dash ? A[0] / dash : 0.75, vb = dash ? B[0] / dash : 0.75;   // (a parte pintada da textura é v > 0,5)
    const [lx0, lz0] = off(A, -1), [rx0, rz0] = off(A, 1), [lx1, lz1] = off(B, -1), [rx1, rz1] = off(B, 1);
    const i0 = vtx(b, lx0, PAINT_Y, lz0, 0, 1, 0, 0, va, ...color);
    vtx(b, rx0, PAINT_Y, rz0, 0, 1, 0, 1, va, ...color);
    vtx(b, rx1, PAINT_Y, rz1, 0, 1, 0, 1, vb, ...color);
    vtx(b, lx1, PAINT_Y, lz1, 0, 1, 0, 0, vb, ...color);
    quad(b, i0, i0 + 1, i0 + 2, i0 + 3);
  }
}

/** Retângulo plano centrado em (x, z), eixo u = (ux, uz), meias medidas hu (ao longo de u) e hv. */
function rect(b, x, z, ux, uz, hu, hv, y, color) {
  const vx = -uz, vz = ux, c = color || [255, 255, 255];
  const P = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([u, v]) => [x + ux * u + vx * v, z + uz * u + vz * v, u, v]);
  const i0 = b.count;
  for (const [px, pz, u, v] of P) vtx(b, px, y, pz, 0, 1, 0, color ? 0.5 : 0, color ? 0.75 : 0, ...c);   // (sem cor: a UV vem do mundo)
  // (u, v) = (1,0) x (0,1) em x-z: v = (-uz, ux) fica à esquerda de u -> sequência 0,3,2,1 é anti-horária vista de cima
  quad(b, i0, i0 + 3, i0 + 2, i0 + 1);
}

function disc(b, x, z, r, y, S) {
  const c = vtx(b, x, y, z, 0, 1, 0, 0, 0);
  for (let s = 0; s <= S; s++) {
    const t = s / S * Math.PI * 2;
    vtx(b, x + Math.cos(t) * r, y, z + Math.sin(t) * r, 0, 1, 0, Math.cos(t) * r, Math.sin(t) * r);
  }
  for (let s = 0; s < S; s++) tri(b, c, c + 2 + s, c + 1 + s);
}

/**
 * Faixa de rolamento ao longo da polilinha (juntas em "miter", discos nas pontas e curvas), repartida
 * por região. UV: (lateral, ao longo) em metros nos pisos com desenho (aligned); nos outros a lateral vai de -1 a 1,
 * de borda a borda (trilhos dos pneus e sujeira no shader).
 */
/**
 * Camada (1, 2, 3...) de cada via: vias que se tocam num nó (ou que ficam a
 * menos de 1 m nas pontas) nunca dividem a mesma camada (coloração gulosa das arestas). A camada 0 fica
 * para o avental junto às guias.
 */
function alignedLayers(roads) {
  const key = (x, z) => Math.round(x) + ',' + Math.round(z), at = new Map(), layer = new Map();
  const list = roads;
  const ends = r => [[r.P[0], r.P[1]], [r.P[r.P.length - 2], r.P[r.P.length - 1]]];
  for (const r of list) for (const [x, z] of ends(r)) {
    const k = key(x, z), l = at.get(k);
    l ? l.push(r) : at.set(k, [r]);
  }
  for (const r of list) {
    const used = new Set();
    for (const [x, z] of ends(r)) for (const o of at.get(key(x, z)) || []) if (layer.has(o)) used.add(layer.get(o));
    let c = 1;
    while (used.has(c)) c++;
    layer.set(r, Math.min(c, 5));
  }
  return layer;
}

function ribbon(buckets, P, hw, y, key, aligned) {
  const line = polyline(P), n = line.n, cache = new Map();
  const ring = (b, k) => {
    let m = cache.get(b);
    if (!m) cache.set(b, m = new Map());
    let base = m.get(k);
    if (base !== undefined) return base;
    const x = P[k * 2], z = P[k * 2 + 1], d = hw * line.m[k], nx = line.nx[k], nz = line.nz[k], s = line.acc[k];
    base = vtx(b, x - nx * d, y, z - nz * d, 0, 1, 0, aligned ? -hw : -1, s);
    vtx(b, x + nx * d, y, z + nz * d, 0, 1, 0, aligned ? hw : 1, s);
    m.set(k, base);
    return base;
  };
  for (let k = 0; k < n - 1; k++) {
    const b = buckets.at((P[k * 2] + P[k * 2 + 2]) / 2, (P[k * 2 + 1] + P[k * 2 + 3]) / 2, key);
    const a = ring(b, k), c = ring(b, k + 1);
    quad(b, a, a + 1, c + 1, c);
  }
  for (let k = 0; k < n; k++) {
    let bend = false;
    if (k > 0 && k < n - 1) {
      const d0x = P[k * 2] - P[k * 2 - 2], d0z = P[k * 2 + 1] - P[k * 2 - 1], d1x = P[k * 2 + 2] - P[k * 2], d1z = P[k * 2 + 3] - P[k * 2 + 1];
      bend = (d0x * d1x + d0z * d1z) / ((Math.hypot(d0x, d0z) * Math.hypot(d1x, d1z)) || 1) < 0.985;
    }
    if (k !== 0 && k !== n - 1 && !bend) continue;
    const x = P[k * 2], z = P[k * 2 + 1], b = buckets.at(x, z, key), S = 14;
    // UV do disco nos eixos da via (lateral = normal, ao longo = tangente), como a faixa: sem pedras giradas
    const nx = line.nx[k], nz = line.nz[k], s0 = line.acc[k];
    const c = vtx(b, x, y, z, 0, 1, 0, 0, s0);
    for (let s = 0; s <= S; s++) {
      const t = s / S * Math.PI * 2, ox = Math.cos(t) * hw, oz = Math.sin(t) * hw;
      vtx(b, x + ox, y, z + oz, 0, 1, 0, (ox * nx + oz * nz) / (aligned ? 1 : hw), s0 + ox * nz - oz * nx);
    }
    for (let s = 0; s < S; s++) tri(b, c, c + 2 + s, c + 1 + s);
  }
}
