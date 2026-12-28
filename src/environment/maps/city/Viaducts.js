import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { MeshBuckets } from './MeshBuckets.js';
import { ROAD_Y } from './Curbs.js';

const vtx = MeshBuckets.vertex, quad = MeshBuckets.quad;
const WHITE = [240, 240, 234], YELLOW = [242, 190, 40];
const WALL = 0.42;            // espessura da mureta (m)
const RAIL = 0.92;            // altura da mureta acima do asfalto
const DEPTH = 1.25;           // do asfalto ao fundo da viga
const ABUTMENT = 3.6;         // vão (m) abaixo do qual o viaduto é um encontro fechado (aterro com paredes)
const SPAN = 26;              // distância entre pilares
const LAMP = 28;              // distância entre postes de luz
const PILLAR = 0.75, PILLAR_L = 3.1;   // raio e afastamento dos dois pilares
const CAR = 1.05, PERSON = 0.4;

/**
 * Viadutos (D.viadutos, tools/gerar_itavera.py): tabuleiro com asfalto, faixas e muretas, vigas, pilares e encontros
 * fechados onde o vão é baixo. A altura de quem anda em cima vem de TerrainField (setDecks); aqui ficam o desenho e as
 * colisões: em cima, as muretas; embaixo, os pilares e as paredes dos encontros.
 */
export class Viaducts {
  constructor(map, defs) {
    this.map = map;
    this.defs = defs;
    this.pillars = [];       // [x, z, raio, tabuleiro]
  }

  name(deck) {
    return this.defs[deck.id].nome;
  }

  /** Construções, árvores e postes gerados não entram debaixo nem rente ao tabuleiro. */
  blocks(x, z, r) {
    return !!this.map.terrain.deckAt(x, z, Math.min(3, 1 + r * 0.3));
  }

  /** Fundo do tabuleiro acima de quem está em (x, z, refY); Infinity: céu aberto ou em cima dele. */
  underside(x, z, refY) {
    const d = this.map.terrain.deckAt(x, z, WALL);
    return !d || refY === undefined || refY > d.y - 1.6 ? Infinity : d.y - DEPTH;
  }

  /** Trechos de cada tabuleiro: s do fim do primeiro encontro e do começo do segundo. */
  #layout() {
    const T = this.map.terrain;
    for (const d of T.decks) {
      const gap = i => d.pts[i * 3 + 1] - T.heightAt(d.pts[i * 3], d.pts[i * 3 + 2]);
      let a = 0, b = d.n - 1;
      while (a < d.n - 1 && gap(a) < ABUTMENT) a++;
      while (b > a && gap(b) < ABUTMENT) b--;
      d.a = a, d.b = b, d.sa = d.s[a], d.sb = d.s[b];
    }
  }

  /** Asfalto e pinturas: nos baldes do chão da cidade (mesmos materiais, nenhuma chamada de desenho a mais). */
  buildGround(buckets) {
    this.#layout();
    for (const d of this.map.terrain.decks) {
      const F = frames(d);
      const strip = (l0, l1, y, key, color, from, to, v) => {
        for (let i = 0; i < d.n - 1; i++) {
          if (d.s[i] < from || d.s[i + 1] > to) continue;
          const A = F[i], B = F[i + 1], b = buckets.at((A.x + B.x) / 2, (A.z + B.z) / 2, key, !!color, true);
          const c = color || [255, 255, 255];
          const p = (q, l, u, s) => vtx(b, q.x + q.nx * l, q.y + y, q.z + q.nz * l, 0, 1, 0, u, v ? s / v : 0.75, ...c);
          const i0 = p(A, l0, color ? 0 : l0 / d.half, d.s[i]);
          p(A, l1, color ? 1 : l1 / d.half, d.s[i]), p(B, l1, color ? 1 : l1 / d.half, d.s[i + 1]), p(B, l0, color ? 0 : l0 / d.half, d.s[i + 1]);
          quad(b, i0, i0 + 1, i0 + 2, i0 + 3);
        }
      };
      strip(-d.half - 0.05, d.half + 0.05, ROAD_Y + 0.004, 'pav1', null, 0, d.L, 1);
      const y = ROAD_Y + 0.012;
      for (const l of [-0.11, 0.11]) strip(l - 0.055, l + 0.055, y, 'paint', YELLOW, 0, d.L, 0);
      for (const e of [-1, 1]) {
        strip(e * d.half / 2 - 0.055, e * d.half / 2 + 0.055, y, 'paint', WHITE, 0, d.L, 8);
        strip(e * (d.half - 0.35) - 0.06, e * (d.half - 0.35) + 0.06, y, 'paint', WHITE, 0, d.L, 0);
      }
    }
  }

  build() {
    const T = this.map.terrain, net = this.map.network;
    const mat = this.material = new MeshStandardMaterial({ color: 0xb9b5ab, roughness: 0.92, vertexColors: true });
    for (const d of T.decks) {
      const F = frames(d), P = [], N = [], C = [];
      const face = (a, b, c, e, k = 1) => {      // quadrilátero a-b-c-e, frente para quem o vê no sentido anti-horário
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l, ny /= l, nz /= l;
        for (const q of [a, b, c, a, c, e]) P.push(...q), N.push(nx, ny, nz), C.push(k, k, k);
      };
      const at = (f, l, y) => [f.x + f.nx * l, f.y + y, f.z + f.nz * l];
      const H = d.half, W = H + WALL, top = ROAD_Y + RAIL;
      // perfil do tabuleiro, da mureta direita (l > 0), por baixo, até a esquerda
      const prof = [[H, ROAD_Y - 0.02, 1], [H + 0.12, ROAD_Y + 0.35, 1], [H + 0.18, top, 1], [W, top, 0.96], [W, -0.42, 0.82], [3.7, -0.5, 0.7], [3.3, -DEPTH, 0.62]];
      const ring = [...prof, ...prof.map(([l, y], i) => [-l, y, i ? prof[i - 1][2] : 1]).reverse()];
      ring.forEach((q, i) => { if (i >= prof.length) q[2] = prof[Math.max(0, 2 * prof.length - 2 - i)][2]; });
      for (let i = 0; i < d.n - 1; i++) {
        for (let k = 0; k < ring.length - 1; k++) {
          const [l0, y0, c] = ring[k], [l1, y1] = ring[k + 1];
          face(at(F[i], l0, y0), at(F[i + 1], l0, y0), at(F[i + 1], l1, y1), at(F[i], l1, y1), c);
        }
        // encontros: paredes até abaixo do chão
        if (i < d.a || i >= d.b) for (const e of [-1, 1]) {
          const foot = q => T.heightAt(q.x + q.nx * e * W, q.z + q.nz * e * W) - q.y - 0.6;
          const A = F[i], B = F[i + 1], l = e * (W - 0.06), qa = [at(A, l, -0.42), at(B, l, -0.42), at(B, l, Math.min(-0.42, foot(B))), at(A, l, Math.min(-0.42, foot(A)))];
          e > 0 ? face(qa[0], qa[1], qa[2], qa[3], 0.86) : face(qa[1], qa[0], qa[3], qa[2], 0.86);
        }
      }
      // pontas das muretas e o fechamento dos encontros debaixo do vão
      for (const [f, dir] of [[F[0], -1], [F[d.n - 1], 1]]) for (const e of [-1, 1]) {
        const q = [at(f, e * H, -0.4), at(f, e * W, -0.4), at(f, e * W, top), at(f, e * (H + 0.15), top)];
        e * dir < 0 ? face(q[0], q[1], q[2], q[3]) : face(q[1], q[0], q[3], q[2]);
      }
      if (d.b > d.a) for (const [i, dir] of [[d.a, 1], [d.b, -1]]) {
        const f = F[i], g = Math.min(T.heightAt(f.x + f.nx * W, f.z + f.nz * W), T.heightAt(f.x - f.nx * W, f.z - f.nz * W), T.heightAt(f.x, f.z)) - f.y - 0.6;
        const q = [at(f, -W, g), at(f, W, g), at(f, W, -0.42), at(f, -W, -0.42)];
        dir < 0 ? face(q[0], q[1], q[2], q[3], 0.8) : face(q[1], q[0], q[3], q[2], 0.8);
      }
      // pilares: dois por apoio, com travessa, fora das ruas de baixo
      const len = d.sb - d.sa, n = Math.max(0, Math.round(len / SPAN) - 1);
      for (let k = 1; k <= n; k++) {
        const s0 = d.sa + len * k / (n + 1);
        const spot = [0, 3, -3, 6, -6, 9, -9, 12, -12].map(o => pointAt(d, F, Math.max(d.sa + 3, Math.min(d.sb - 3, s0 + o)))).find(f => [-1, 1].every(e => {
          const p = net.nearest(f.x + f.nx * e * PILLAR_L, f.z + f.nz * e * PILLAR_L);
          return !p || p[0] > p[2][4] + PILLAR + 0.9 || (p[2][6] === 10 && p[0] < 0.85);
        }));
        if (!spot) continue;
        for (const e of [-1, 1]) {
          const x = spot.x + spot.nx * e * PILLAR_L, z = spot.z + spot.nz * e * PILLAR_L, y1 = spot.y - DEPTH - 0.6, y0 = T.heightAt(x, z) - 0.5;
          this.pillars.push([x, z, PILLAR, d]);
          for (let j = 0; j < 12; j++) {
            const a = j / 6 * Math.PI, b = (j + 1) / 6 * Math.PI, p = (t, y) => [x + Math.cos(t) * PILLAR, y, z + Math.sin(t) * PILLAR];
            face(p(b, y0), p(a, y0), p(a, y1), p(b, y1), 0.84);
          }
        }
        const ux = -spot.nz, uz = spot.nx, c = (u, l, y) => [spot.x + ux * u + spot.nx * l, spot.y + y, spot.z + uz * u + spot.nz * l];
        const L = 4.4, y0 = -DEPTH - 0.75, y1 = -DEPTH + 0.05;
        const box = [[-0.8, -L], [0.8, -L], [0.8, L], [-0.8, L]];
        box.forEach((q, j) => {
          const r = box[(j + 1) % 4];
          face(c(...r, y0), c(...q, y0), c(...q, y1), c(...r, y1), 0.8);
        });
        face(c(-0.8, -L, y0), c(0.8, -L, y0), c(0.8, L, y0), c(-0.8, L, y0), 0.6);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new Float32BufferAttribute(N, 3));
      g.setAttribute('color', new Float32BufferAttribute(C, 3));
      const mesh = new Mesh(g, mat);
      mesh.name = this.defs[d.id].nome;
      mesh.castShadow = mesh.receiveShadow = true;
      const mid = F[d.n >> 1];
      this.map.chunks.at(mid.x, mid.z).group.add(mesh);
    }
  }

  /** Iluminação: os postes da cidade em cima das muretas, alternando os lados. */
  lamps(furniture) {
    for (const d of this.map.terrain.decks) {
      const F = frames(d), n = Math.max(2, Math.round(d.L / LAMP));
      for (let k = 0; k < n; k++) {
        const s = d.L * (k + 0.5) / n, f = pointAt(d, F, s), e = k % 2 ? 1 : -1, l = e * (d.half + 0.3);
        const a = pointAt(d, F, Math.max(0, s - 3)), b = pointAt(d, F, Math.min(d.L, s + 3)), dx = b.x - a.x, dz = b.z - a.z, g = (b.y - a.y) / (dx * dx + dz * dz || 1);
        furniture.deckLamp(f.x + f.nx * l, f.y + ROAD_Y + RAIL - 0.25, f.z + f.nz * l, Math.atan2(-f.nx * e, -f.nz * e), { x: f.x, y: f.y + ROAD_Y, z: f.z, size: 9 }, g * dx, g * dz);
      }
    }
  }

  /** Muretas (em cima), pilares e paredes dos encontros (embaixo). */
  collide(body) {
    const d = this.map.terrain.deckAt(body.x, body.z, 2.4);
    if (!d) return;
    const D = d.deck, y = body.groundY ?? body.y ?? 0, R = body.h !== undefined && body.vx !== undefined && body.groundY !== undefined ? CAR : PERSON;
    const nx = -d.uz, nz = d.ux;       // para onde l cresce
    const push = (ax, az, k) => {
      body.x += ax * k, body.z += az * k;
      const vn = body.vx * ax + body.vz * az;
      if (vn < 0) body.vx = (body.vx - 1.25 * vn * ax) * 0.985, body.vz = (body.vz - 1.25 * vn * az) * 0.985, body.r !== undefined && (body.r *= 0.7);
    };
    const l = Math.abs(d.l), e = d.l < 0 ? -1 : 1;
    if (y > d.y - 1.6 && l < D.half + 0.3) {                  // em cima
      if (l > D.half - R) push(-nx * e, -nz * e, l - D.half + R);
      return;
    }
    if (y > d.y - 1.6 || d.s < D.sa || d.s > D.sb) {          // ao lado ou diante de um encontro
      const side = D.half + WALL + R - l;
      if (side <= 0) return;
      const front = d.s < D.sa ? D.sa - d.s : D.sb < d.s ? d.s - D.sb : Infinity;
      if (front < side) {
        const k = d.s < D.sa ? 1 : -1;
        push(d.ux * k, d.uz * k, front + 0.02);
      } else push(nx * e, nz * e, side);
      return;
    }
    for (const [px, pz, r, deck] of this.pillars) {
      if (deck !== D) continue;
      const dx = body.x - px, dz = body.z - pz, dd = Math.hypot(dx, dz) || 1e-3;
      if (dd < r + R) push(dx / dd, dz / dd, r + R - dd);
    }
  }
}

/** Seção em cada ponto do tabuleiro: posição e normal lateral (para onde l cresce: a mesma de TerrainField.deckAt). */
function frames(d) {
  const P = d.pts, out = [];
  for (let i = 0; i < d.n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(d.n - 1, i + 1), dx = P[b * 3] - P[a * 3], dz = P[b * 3 + 2] - P[a * 3 + 2], L = Math.hypot(dx, dz) || 1;
    out.push({ x: P[i * 3], y: P[i * 3 + 1], z: P[i * 3 + 2], nx: -dz / L, nz: dx / L });
  }
  return out;
}

function pointAt(d, F, s) {
  let i = 0;
  while (i < d.n - 2 && d.s[i + 1] < s) i++;
  const t = (s - d.s[i]) / (d.s[i + 1] - d.s[i]), A = F[i], B = F[i + 1], m = k => A[k] + (B[k] - A[k]) * t;
  return { x: m('x'), y: m('y'), z: m('z'), nx: m('nx'), nz: m('nz') };
}
