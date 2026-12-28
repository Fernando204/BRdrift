import { surface } from '../../surfaces.js';
import { Mesh, BoxGeometry, CylinderGeometry, PlaneGeometry, MeshStandardMaterial } from 'three';
import { Mapper, put } from './RestKit.js';
import { stationIn } from './RestLayout.js';
import { ISLAND_TOP, CURB_REACH, inTriangle, triangleCurbNormal, pushCapsule } from './Islands.js';
import { createCanvasTexture } from '../../textures.js';
import { TUBE_LENGTH } from '../city/Tunnel.js';
import { Route } from './HighwayRoutes.js';

/**
 * Trevo de acesso a uma cidade da Rodovia do Mar (Jua, Tupi, Maracá e Pitanga), no lugar das antigas rotatórias:
 * um trevo "trompete". A rodovia passa direto, sem nada no caminho; quem entra ou sai usa só as alças.
 *
 * Referencial local (a, b): a ao longo da rodovia a partir da saída (a = s - E, sentido da ida) e b para a esquerda
 * da ida (b = l). A cidade (o túnel) fica à direita da ida, em b = -MOUTH. Tudo é convertido por hw.world(E + a, b),
 * então as alças paralelas acompanham a curvatura da ponte. Mão de direção brasileira: a ida (+a) usa b < 0, a volta
 * (-a) usa b > 0.
 *
 * Movimentos (nenhum cruza outro em nível):
 *  - P1 ida → cidade: faixa de desaceleração à direita, alça paralela, curva para a direita (R 135 m) até o
 *    entroncamento junto ao túnel, onde converge com a faixa que desce do viaduto;
 *  - P2 cidade → ida: sai do entroncamento à direita, curva (R 135 m), alça paralela e faixa de aceleração;
 *  - haste: pista de mão dupla que sobe do entroncamento e passa por cima das duas pistas da rodovia (5,8 m);
 *  - P4 cidade → volta: no fim da haste, laço de 270° à direita (R 45 m) que desce até o lado da volta, passa por
 *    baixo da própria haste e vira faixa de aceleração da volta;
 *  - P3 volta → cidade: faixa de desaceleração da volta, alça que contorna o laço por fora (sobe aos poucos) e chega
 *    ao fim da haste pela faixa de quem desce para a cidade.
 * As faixas auxiliares (desaceleração/aceleração) alargam a própria ponte: auxWidth() alimenta a mureta externa da
 * rodovia (HighwayMap.outerFace) e NOSES dá as pontas onde a mureta da ponte começa ou acaba.
 *
 * Física: piso (com o nível, como os viadutos do posto), muretas e obstáculos são consultados no mundo, por uma grade.
 * NPCs: routes() monta as rotas dos quatro movimentos (e as variantes que vêm da faixa da esquerda), com os pontos de
 * convergência ("merges") onde quem entra espera uma brecha na faixa de destino.
 *
 * O mesmo trevo serve à Ilha do Drift (DriftComplex.js), que não tem túnel: a saída pode pedir uma faixa de
 * desaceleração mais longa (`decel`), outras distâncias nos pórticos de aviso (`notices`) e dizer por onde o trânsito
 * passeia lá dentro (`visits`), em vez de sumir na boca do túnel.
 */
export const FACE = 11.2;                       // face das muretas da ponte
const HALF = 3.5, W = 2 * HALF;                 // alças: uma faixa de 3,8 m com acostamentos (7 m)
export const AUX = FACE + HALF;                 // eixo das faixas auxiliares e das alças paralelas (|b|)
const STEM = 4.7;                               // haste: mão dupla, 9,4 m
export const LANE = 2.35;                       // eixo de cada mão da haste
export const MOUTH = 205;                       // boca do túnel (|b|)
const VIA_Y = 5.8;                              // piso da haste sobre a rodovia
const JUNC = 150;                               // o entroncamento (no nível do mar) vai de b = -150 à boca
const R1 = JUNC - AUX, A1 = -11.5;              // curvas P1/P2 (R 135,3 m) e o eixo delas no entroncamento
const PAR = 60, AUX_LEN = 150, TAPER = 70;      // alça paralela, faixa auxiliar cheia e afunilamento
const LOOP_R = 45, BS = AUX + LOOP_R;           // laço; BS: fim da haste (59,7)
const R4 = 70, R5 = 50, R6 = 45, A3 = 176;      // alça P3 em volta do laço
const N1 = A1 - R1 - PAR, N3 = A3 + PAR, N4 = -60;
const ROAD_Y = 0.04, PAINT_Y = 0.008, WATER = -7, ISLAND_EDGE = MOUTH - 33;   // a ilha do túnel começa 33 m antes da boca
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Faixas auxiliares: lado (-1 ida, +1 volta), ponta (a) e para onde a faixa se estende a partir dela. */
const SPANS = [
  { side: -1, nose: N1, away: -1, exit: true },  // desaceleração da ida (antes da saída)
  { side: -1, nose: -N1, away: 1 },             // aceleração da ida
  { side: 1, nose: N3, away: 1, exit: true },   // desaceleração da volta (a volta anda para -a)
  { side: 1, nose: N4, away: -1 },              // aceleração da volta
];
/** Pontas da mureta da ponte, por lado: { [-1]: [a...], [1]: [a...] }. */
export const NOSES = { [-1]: [N1, -N1], [1]: [N3, N4] };
/** Até onde (|a|) o trevo vai, para os testes de proximidade. */
export const reach = (decel = AUX_LEN) => Math.max(-N1, N3) + Math.max(decel, AUX_LEN) + TAPER + 10;

/** Largura da faixa auxiliar do trevo em a (local), do lado `side`; decel: comprimento da faixa de desaceleração. */
export function auxWidth(a, side, decel = AUX_LEN) {
  let w = 0;
  for (const S of SPANS) {
    if (S.side !== side) continue;
    const u = (a - S.nose) * S.away, len = S.exit ? decel : AUX_LEN;
    if (u <= 0 || u >= len + TAPER) continue;
    w += u <= len ? W : W * (1 - smooth((u - len) / TAPER));
  }
  return w;
}

// ------------------------------------------------------------------ traçados em (a, b)
const seg = (a0, b0, a1, b1, step = 3) => {
  const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / step)), out = [];
  for (let i = 0; i <= n; i++) out.push({ a: a0 + (a1 - a0) * i / n, b: b0 + (b1 - b0) * i / n });
  return out;
};
const arc = (ca, cb, R, t0, t1, step = 3) => {
  const r0 = t0 * Math.PI / 180, r1 = t1 * Math.PI / 180, n = Math.max(2, Math.ceil(R * Math.abs(r1 - r0) / step)), out = [];
  for (let i = 0; i <= n; i++) { const t = r0 + (r1 - r0) * i / n; out.push({ a: ca + R * Math.cos(t), b: cb + R * Math.sin(t) }); }
  return out;
};
const join = (...lists) => lists.reduce((acc, l) => acc.concat(acc.length ? l.slice(1) : l), []);
/** Curva em S ao longo de b (a muda suave de a0 para a1). */
const sAlongB = (a0, b0, a1, b1, step = 3) => {
  const n = Math.max(2, Math.ceil(Math.abs(b1 - b0) / step)), out = [];
  for (let i = 0; i <= n; i++) { const t = i / n; out.push({ a: a0 + (a1 - a0) * smooth(t), b: b0 + (b1 - b0) * t }); }
  return out;
};

/** Os traçados do trevo (todos no sentido em que se anda; a haste no sentido +b). */
function layout() {
  const loopLen = LOOP_R * Math.PI * 1.5;
  const P3 = join(seg(N3, AUX, A3, AUX), arc(A3, AUX + R4, R4, -90, -180), arc(A3 - R4 - R5, AUX + R4, R5, 0, 90),
    seg(A3 - R4 - R5, AUX + R4 + R5, R6 - LANE, AUX + R4 + R5), arc(R6 - LANE, AUX + R4 + R5 - R6, R6, 90, 180), seg(-LANE, AUX + R4 + R5 - R6, -LANE, BS));
  return [
    { id: 'P1', name: 'ida → cidade', pts: join(seg(N1, -AUX, A1 - R1, -AUX), arc(A1 - R1, -JUNC, R1, 90, 0)), y: () => 0, hwLeft: true },
    { id: 'P2', name: 'cidade → ida', pts: join(arc(R1 - A1, -JUNC, R1, 180, 90), seg(R1 - A1, -AUX, -N1, -AUX)), y: () => 0, hwLeft: true },
    {
      id: 'stem', name: 'haste', pts: seg(0, -JUNC, 0, BS), half: STEM, flare: true,
      y: (d, p) => (p.b < -45 ? VIA_Y * smooth((p.b + JUNC) / (JUNC - 45)) : VIA_Y),
    },
    {
      id: 'P4', name: 'cidade → volta (laço)', pts: join(arc(LANE + LOOP_R, BS, LOOP_R, 180, -90), seg(LANE + LOOP_R, AUX, N4, AUX)),
      y: d => (d < loopLen ? VIA_Y * (1 - smooth(d / loopLen)) : 0), hwLeft: true, clipWith: 'P3',
    },
    { id: 'P3', name: 'volta → cidade', pts: P3, y: null, hwLeft: true, clipWith: 'P4', climbFrom: PAR + R4 * Math.PI / 2 },
  ];
}

/**
 * Traçados em (a, b) com a altura e a meia largura de cada ponto (sem o mundo): para os testes de geometria
 * (nenhuma alça cruza outra ou a rodovia sem desnível).
 */
export function layoutAB() {
  return layout().map(def => {
    let d = 0;
    const pts = def.pts.map((p, i) => { if (i) d += Math.hypot(p.a - def.pts[i - 1].a, p.b - def.pts[i - 1].b); return { ...p, d }; });
    const L = d;
    return {
      id: def.id, L,
      pts: pts.map(p => ({
        a: p.a, b: p.b, d: p.d,
        y: def.y ? def.y(p.d, p) : VIA_Y * smooth((p.d - def.climbFrom) / (L - def.climbFrom)),
        half: (def.half ?? HALF) + (def.flare ? (HALF + LANE - STEM) * smooth((p.b - (BS - 25)) / 25) : 0),
      })),
    };
  });
}
export const LAYOUT = { JUNC, BS, MOUTH, LANE, VIA_Y, N1, N3, N4 };

/** Junção junto ao túnel (nível do mar): o contorno (estreita até a boca do túnel: não é convexo) e as duas ilhas (canteiros) entre a haste e as alças. */
const JUNCTION = [[-15, -JUNC], [15, -JUNC], [15, -170], [5, -199], [5, -MOUTH - 1], [-5, -MOUTH - 1], [-5, -199], [-15, -170]];
const GORES = [[[-7.9, -JUNC - 0.6], [-4.85, -JUNC - 0.6], [-6.0, -168]], [[7.9, -JUNC - 0.6], [4.85, -JUNC - 0.6], [6.0, -168]]];
const PARAPET = [[-0.15, 0], [-0.05, 0.08], [0.1, 0.33], [0.25, 1.05], [0.4, 1.05], [0.4, -1.0]];
const CELL = 12;
const key = (i, j) => i * 73856093 ^ j * 19349663;

let yellowMat = null;
const speedMats = new Map();
function speedSign(v) {
  if (!speedMats.has(v)) {
    const tex = createCanvasTexture(128, 128, g => {
      g.fillStyle = '#fff', g.beginPath(), g.arc(64, 64, 62, 0, Math.PI * 2), g.fill();
      g.strokeStyle = '#d3151b', g.lineWidth = 13, g.beginPath(), g.arc(64, 64, 54, 0, Math.PI * 2), g.stroke();
      g.fillStyle = '#111', g.font = 'bold 50px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle', g.fillText(String(v), 64, 67);
    });
    speedMats.set(v, new MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  }
  return speedMats.get(v);
}

export class Interchange {
  /** @param exit Exit (id, name, info, s, tunnel; opcionais: decel, notices, visits); kit: o da HighwayMap (Buf, mat, sign...). */
  constructor(exit, hw, kit) {
    this.exit = exit, this.hw = hw, this.kit = kit;
    this.E = exit.s;
    this.decel = exit.decel ?? AUX_LEN;
    this.M = new Mapper(hw, exit.s);
    this.paths = layout().map(def => this.#path(def));
    this.byId = Object.fromEntries(this.paths.map(p => [p.id, p]));
    this.#clip();
    this.#parapets();
    this.junction = JUNCTION.map(([a, b]) => this.M.xz(a, b));
    this.gores = GORES.map(t => t.map(([a, b]) => this.M.xz(a, b)));
    this.walls = [];          // [x0, z0, x1, z1, y, meia espessura]
    this.solids = [];         // [x0, z0, x1, z1, raio, y] (postes, amortecedores)
    this.#collisionWalls();
    this.#index();
  }

  // ------------------------------------------------------------------ geometria
  /** Traçado → pontos com mundo (x, z, h), distância, altura, meias larguras e parapeitos. */
  #path(def) {
    const pts = def.pts, n = pts.length, M = this.M;
    const P = { id: def.id, name: def.name, n, a: [], b: [], x: [], z: [], h: [], psi: [], d: [], y: [], hl: [], hr: [], parL: [], parR: [], hwLeft: !!def.hwLeft, clipWith: def.clipWith };
    let d = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (i) d += Math.hypot(p.a - pts[i - 1].a, p.b - pts[i - 1].b);
      const w = M.xz(p.a, p.b);
      P.a.push(p.a), P.b.push(p.b), P.x.push(w.x), P.z.push(w.z), P.d.push(d);
    }
    for (let i = 0; i < n; i++) {
      const j = Math.min(i + 1, n - 1), k = Math.max(i - 1, 0);
      P.h.push(Math.atan2(P.x[j] - P.x[k], P.z[j] - P.z[k]));
      P.psi.push(Math.atan2(P.b[j] - P.b[k], P.a[j] - P.a[k]));
    }
    P.L = d;
    const climbFrom = def.climbFrom;
    for (let i = 0; i < n; i++) {
      const di = P.d[i];
      P.y.push(def.y ? def.y(di, pts[i]) : VIA_Y * smooth((di - climbFrom) / (d - climbFrom)));
      let half = def.half ?? HALF;
      if (def.flare) half += (HALF + LANE - STEM) * smooth((pts[i].b - (BS - 25)) / 25);   // o fim da haste abre para as duas alças
      P.hl.push(half), P.hr.push(half);
    }
    return P;
  }

  /** As duas alças que se separam no fim da haste não se sobrepõem: o lado de dentro de cada uma vai até o meio. */
  #clip() {
    for (const P of this.paths) {
      if (!P.clipWith) continue;
      const O = this.byId[P.clipWith];
      P.sep = [];
      for (let i = 0; i < P.n; i++) {
        let best = Infinity;
        for (let j = 0; j < O.n - 1; j++) {
          const r = segAB(P.a[i], P.b[i], O.a[j], O.b[j], O.a[j + 1], O.b[j + 1]);
          if (r < best) best = r;
        }
        P.sep.push(best);
        if (best < 2 * HALF + 1) P.hl[i] = Math.max(0.05, Math.min(P.hl[i], best / 2));
      }
    }
  }

  /** Parapeitos: por fora sempre; por dentro, longe da ponte (onde a mureta dela não serve) e fora do "V" das separações. */
  #parapets() {
    for (const P of this.paths) {
      for (let i = 0; i < P.n; i++) {
        const lb = P.b[i] + Math.cos(P.psi[i]) * P.hl[i];   // borda esquerda (em b)
        let left = true;
        if (P.hwLeft && Math.abs(lb) < FACE + 0.6) left = false;
        if (P.sep && P.sep[i] < 2 * HALF + 1) left = false;
        P.parL.push(left), P.parR.push(true);
      }
      if (P.id === 'stem') P.parL = P.parL.map(() => true);
    }
  }

  /** Muretas de colisão (no nível de cada trecho) e os obstáculos finos. */
  #collisionWalls() {
    for (const P of this.paths) {
      for (const side of [-1, 1]) {
        const flags = side > 0 ? P.parL : P.parR;
        for (let i = 0; i < P.n - 1; i++) {
          const e0 = this.#edge(P, i, side, -0.12), e1 = this.#edge(P, i + 1, side, -0.12);
          const y = (P.y[i] + P.y[i + 1]) / 2;
          if (flags[i] && flags[i + 1]) this.walls.push([e0.x, e0.z, e1.x, e1.z, y, 0.3]);
          else if (side > 0 && P.hwLeft && Math.abs(P.b[i]) < AUX + 2 && Math.abs(P.b[i + 1]) < AUX + 2 && !(P.sep && P.sep[i] < 2 * HALF + 1)) {
            // ao lado da ponte: a mureta dela separa a alça da rodovia (aqui só a colisão do lado da alça)
            const f0 = this.#edge(P, i, side, -0.15), f1 = this.#edge(P, i + 1, side, -0.15);
            this.walls.push([f0.x, f0.z, f1.x, f1.z, 0, 0.28]);
          }
        }
      }
    }
    // contorno do entroncamento (menos a frente, aberta para a haste e as alças) e o das ilhas fica livre (canteiros baixos)
    const J = this.junction;
    const edges = [[1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 0]];
    for (const [i, j] of edges) this.walls.push([J[i].x, J[i].z, J[j].x, J[j].z, 0, 0.3]);
    // amortecedores na frente das pontas da mureta que ficam de frente para o trânsito (nas saídas)
    for (const S of SPANS) {
      if (!S.exit) continue;
      const p = this.M.xz(S.nose + S.away * 0.9, S.side * FACE);
      this.solids.push([p.x, p.z, p.x, p.z, 0.55, 0]);
    }
  }

  /** Ponto da borda (side: +1 esquerda, -1 direita) do ponto i, deslocado `off` para fora. */
  #edge(P, i, side, off = 0) {
    const h = P.h[i], nx = Math.cos(h) * side, nz = -Math.sin(h) * side, w = (side > 0 ? P.hl[i] : P.hr[i]) + off;
    return { x: P.x[i] + nx * w, z: P.z[i] + nz * w, nx, nz };
  }

  /** Grades (mundo) dos trechos e das muretas para as consultas por quadro. */
  #index() {
    this.grid = new Map();
    this.wallGrid = new Map();
    const add = (grid, x0, z0, x1, z1, item) => {
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const k = key(i, j), l = grid.get(k);
          l ? l.push(item) : grid.set(k, [item]);
        }
      }
    };
    this.paths.forEach((P, pi) => {
      for (let i = 0; i < P.n - 1; i++) {
        const m = Math.max(P.hl[i], P.hr[i], P.hl[i + 1], P.hr[i + 1]) + 1.5;
        add(this.grid, Math.min(P.x[i], P.x[i + 1]) - m, Math.min(P.z[i], P.z[i + 1]) - m, Math.max(P.x[i], P.x[i + 1]) + m, Math.max(P.z[i], P.z[i + 1]) + m, [pi, i]);
      }
    });
    for (const w of this.walls) add(this.wallGrid, Math.min(w[0], w[2]) - 3, Math.min(w[1], w[3]) - 3, Math.max(w[0], w[2]) + 3, Math.max(w[1], w[3]) + 3, w);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const P of this.paths) for (let i = 0; i < P.n; i++) x0 = Math.min(x0, P.x[i]), x1 = Math.max(x1, P.x[i]), z0 = Math.min(z0, P.z[i]), z1 = Math.max(z1, P.z[i]);
    for (const p of this.junction) x0 = Math.min(x0, p.x), x1 = Math.max(x1, p.x), z0 = Math.min(z0, p.z), z1 = Math.max(z1, p.z);
    this.bb = [x0 - 12, x1 + 12, z0 - 12, z1 + 12];
  }

  // ------------------------------------------------------------------ consultas
  #hit = { y: 0, lat: 0, pi: -1, i: 0, t: 0 };
  /** Trecho sob (x, z) no nível `level` (com `slack` m a mais de largura): { y, pi, i } ou null. */
  #on(x, z, level, slack = 0, anyLevel = false) {
    const b = this.bb;
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) return null;
    const list = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    let best = null, bestDy = Infinity;
    for (const [pi, i] of list) {
      const P = this.paths[pi], ax = P.x[i], az = P.z[i], dx = P.x[i + 1] - ax, dz = P.z[i + 1] - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, len = Math.sqrt(L2);
      const lat = ((x - px) * dz - (z - pz) * dx) / len;            // + = esquerda de quem anda no sentido do traçado
      // cada ponto é de um trecho só (entre as linhas transversais das pontas): se um trecho passasse por cima do vizinho, a
      // altura ficaria presa na dele e mudaria de uma vez, como um degrau atravessado na rampa. Só as pontas do traçado têm folga
      const at = stationIn(x, z, ax, az, P.h[i], P.x[i + 1], P.z[i + 1], P.h[i + 1]), over = Math.max(-at, at - 1);
      if (over > 0 && (over * len > 1.5 || (at < 0 ? i > 0 : i < P.n - 2))) continue;
      const k = Math.max(0, Math.min(1, at));
      const hl = P.hl[i] + (P.hl[i + 1] - P.hl[i]) * t, hr = P.hr[i] + (P.hr[i + 1] - P.hr[i]) * t;
      if (lat > hl + slack || -lat > hr + slack) continue;
      const y = P.y[i] + (P.y[i + 1] - P.y[i]) * k, dy = Math.abs(y - level);
      if (!anyLevel && dy > 2.6) continue;
      if (dy < bestDy) bestDy = dy, best = this.#hit, best.y = y, best.lat = lat, best.pi = pi, best.i = i, best.t = k;
    }
    return best;
  }

  /** Dentro do entroncamento (nível do mar)? 0 = não, 1 = asfalto, 2 = canteiro. Com `slack`, vale também perto da borda. */
  #inJunction(x, z, slack = 0) {
    const J = this.junction;
    let inside = false, near = Infinity;
    for (let k = 0, j = J.length - 1; k < J.length; j = k++) {   // par-ímpar (o contorno não é convexo)
      const p = J[k], q = J[j];
      if ((p.z > z) !== (q.z > z) && x < (q.x - p.x) * (z - p.z) / (q.z - p.z) + p.x) inside = !inside;
      if (slack > 0) near = Math.min(near, distSeg(x, z, p, q));
    }
    if (!inside && !(near < slack)) return 0;
    for (const g of this.gores) if (inTriangle(x, z, g)) return 2;
    return 1;
  }

  /** Piso (out.height, out.onRoad) se (x, z) está no trevo no nível `level`; senão false. */
  surface(x, z, level, out) {
    const b = this.bb;
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) return false;
    const h = this.#on(x, z, level);
    if (h) return out.onRoad = true, out.height = h.y + ROAD_Y, true;
    if (level < 2.6) {
      const j = this.#inJunction(x, z);
      if (j) return out.onRoad = j === 1, out.height = j === 2 ? ISLAND_TOP : ROAD_Y, true;
    }
    return false;
  }

  /** O ponto pertence ao trevo (qualquer nível, com folga)? (limites do mapa) */
  contains(x, z, slack = 3) {
    return !!this.#on(x, z, 0, slack, true) || !!this.#inJunction(x, z, slack);
  }

  curbNormal(x, z, out) {
    for (const g of this.gores) if (triangleCurbNormal(x, z, g, CURB_REACH, out)) return true;
    return false;
  }

  /** Muretas do trevo (no nível do corpo). true se o corpo está no trevo (a ponte não testa as dela). */
  collide(body, extent, pushDir) {
    const level = body.groundY ?? body.y ?? 0;
    if (!this.#on(body.x, body.z, level, 1.2) && !(level < 2.6 && this.#inJunction(body.x, body.z, 1.2))) return false;
    const list = this.wallGrid.get(key(Math.floor(body.x / CELL), Math.floor(body.z / CELL)));
    if (list) {
      for (const w of list) {
        if (Math.abs(level - w[4]) > 2.2) continue;
        const dx = w[2] - w[0], dz = w[3] - w[1], L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((body.x - w[0]) * dx + (body.z - w[1]) * dz) / L2)), cx = w[0] + dx * t, cz = w[1] + dz * t;
        let ex = body.x - cx, ez = body.z - cz, d = Math.hypot(ex, ez);
        const wallH = Math.atan2(dx, dz), ext = body.h === undefined ? extent(0) : extent(body.h - wallH);
        const need = ext + w[5];
        if (d >= need) continue;
        if (d < 1e-4) ex = -dz, ez = dx, d = Math.hypot(ex, ez) || 1;
        pushDir(body, ex / d, ez / d, need - d);
      }
    }
    for (const s of this.solids) if (Math.abs(level - s[5]) < 2.2) pushCapsule(body, s[0], s[1], s[2], s[3], s[4], extent, pushDir);
    return true;
  }

  // ------------------------------------------------------------------ construção
  build(group) {
    const { Buf, mat } = this.kit;
    const B = { road: new Buf(), paint: new Buf(), yellow: new Buf(), conc: new Buf(), metal: new Buf(), lamp: new Buf(), stripes: new Buf(), grass: new Buf() };
    this.box = new BoxGeometry(1, 1, 1), this.col = new CylinderGeometry(1, 1, 1, 12);
    for (const P of this.paths) this.#buildPath(B, P);
    this.#buildAux(B);
    this.#buildJunction(B);
    this.#piers(B);
    this.#lamps(B);
    this.#signs(B, group);
    yellowMat ??= surface(new MeshStandardMaterial({ color: 0xf2c31b, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 'pintura');
    for (const [b, m, opts] of [[B.road, mat.ringRoad, { up: true, cast: false }], [B.paint, mat.paint, { up: true, cast: false }], [B.yellow, yellowMat, { up: true, cast: false }],
      [B.grass, mat.grass, { up: true, cast: false }], [B.conc, mat.concrete], [B.metal, mat.metal], [B.lamp, mat.lamp], [B.stripes, mat.stripes]]) {
      const mesh = b.mesh(m, opts);
      if (mesh) group.add(mesh);
    }
    this.box.dispose(), this.col.dispose();
  }

  /** Ponto i deslocado `o` m para a esquerda do traçado (negativo: direita), na altura do piso + dy. */
  #at(P, i, o, dy = 0) {
    const h = P.h[i];
    return { x: P.x[i] + Math.cos(h) * o, y: P.y[i] + dy, z: P.z[i] - Math.sin(h) * o };
  }

  /** Faixa entre dois deslocamentos laterais (funções de i), na altura do piso + dy. */
  #band(Bf, P, oL, oR, dy, from = 0, to = P.n - 1, skip = null) {
    let prev = -1;
    for (let i = from; i <= to; i++) {
      if (skip && skip(i)) { prev = -1; continue; }
      const l = this.#at(P, i, oL(i), dy), r = this.#at(P, i, oR(i), dy);
      const il = Bf.vert(l.x, l.y, l.z, l.x / 8, l.z / 8), ir = Bf.vert(r.x, r.y, r.z, r.x / 8, r.z / 8);
      if (prev >= 0) Bf.upTri(prev, prev + 1, il), Bf.upTri(prev + 1, ir, il);
      prev = il;
    }
  }

  #buildPath(B, P) {
    // asfalto
    this.#band(B.road, P, i => P.hl[i], i => -P.hr[i], ROAD_Y);
    // linhas de bordo (acompanham a borda, inclusive o "V" das separações) e, na haste, a faixa dupla amarela
    const lineW = 0.15;
    this.#band(B.paint, P, i => P.hl[i] - 0.4, i => P.hl[i] - 0.4 - lineW, ROAD_Y + PAINT_Y);
    this.#band(B.paint, P, i => -(P.hr[i] - 0.4 - lineW), i => -(P.hr[i] - 0.4), ROAD_Y + PAINT_Y);
    if (P.id === 'stem') for (const o of [0.2, -0.08]) this.#band(B.yellow, P, () => o, () => o - 0.12, ROAD_Y + PAINT_Y);
    // parapeitos
    for (const side of [-1, 1]) {
      const flags = side > 0 ? P.parL : P.parR;
      let run = [];
      const flush = () => { if (run.length > 1) this.#extrude(B.conc, run); run = []; };
      for (let i = 0; i < P.n; i++) {
        if (!flags[i]) { flush(); continue; }
        const e = this.#edge(P, i, side);
        run.push({ x: e.x, z: e.z, nx: e.nx, nz: e.nz, y: P.y[i], u: P.d[i] / 4 });
      }
      flush();
    }
    // laje: laterais e fundo (sobre o mar; no aterro do túnel o chão é o morro)
    const bottom = y => (y > 1.4 ? y - 1.0 : -2);
    const overSea = i => P.b[i] > -ISLAND_EDGE;
    for (const side of [-1, 1]) {
      for (let i = 0; i < P.n - 1; i++) {
        if (!overSea(i)) continue;
        const a = this.#edge(P, i, side, 0.4), b = this.#edge(P, i + 1, side, 0.4), C = B.conc, base = C.count;
        C.vert(a.x, P.y[i] + 0.02, a.z, 0, 0), C.vert(a.x, bottom(P.y[i]), a.z, 0, 1), C.vert(b.x, P.y[i + 1] + 0.02, b.z, 1, 0), C.vert(b.x, bottom(P.y[i + 1]), b.z, 1, 1);
        C.i.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    {
      const C = B.conc;
      let prev = -1;
      for (let i = 0; i < P.n; i++) {
        if (!overSea(i)) { prev = -1; continue; }
        const l = this.#at(P, i, P.hl[i] + 0.4), r = this.#at(P, i, -(P.hr[i] + 0.4)), yb = bottom(P.y[i]);
        const il = C.vert(l.x, yb, l.z, 0, 0), ir = C.vert(r.x, yb, r.z, 1, 0);
        if (prev >= 0) C.i.push(prev, prev + 1, il, prev + 1, ir, il);
        prev = il;
      }
    }
    // setas no começo das alças
    if (P.id !== 'stem') for (const d of [12, 70]) this.#arrow(B.paint, P, this.#index_at(P, d));
  }

  #index_at(P, d) {
    let i = 0;
    while (i < P.n - 1 && P.d[i] < d) i++;
    return i;
  }

  /** Perfil [o, y] puxado ao longo de [{x, z, nx, nz, y, u}] (o: para fora). */
  #extrude(Bf, path) {
    let v = 0;
    for (let j = 0; j < PARAPET.length - 1; j++) {
      const [o0, y0] = PARAPET[j], [o1, y1] = PARAPET[j + 1], v1 = v + Math.hypot(o1 - o0, y1 - y0) / 4;
      let prev = -1;
      for (const q of path) {
        const a = Bf.vert(q.x + q.nx * o0, q.y + y0, q.z + q.nz * o0, q.u, v);
        Bf.vert(q.x + q.nx * o1, q.y + y1, q.z + q.nz * o1, q.u, v1);
        if (prev >= 0) Bf.i.push(prev, prev + 1, a, prev + 1, a + 1, a);
        prev = a;
      }
      v = v1;
    }
  }

  /** Seta pintada no sentido do traçado. */
  #arrow(Bf, P, i) {
    const c = this.#at(P, i, 0, ROAD_Y + PAINT_Y + 0.002), h = P.h[i], f = { x: Math.sin(h), z: Math.cos(h) }, l = { x: Math.cos(h), z: -Math.sin(h) };
    const at = (u, v) => ({ x: c.x + f.x * u + l.x * v, z: c.z + f.z * u + l.z * v });
    const tri = pts => { const ids = pts.map(p => Bf.vert(p.x, c.y, p.z, 0, 0)); Bf.upTri(ids[0], ids[1], ids[2]); if (ids.length === 4) Bf.upTri(ids[0], ids[2], ids[3]); };
    tri([at(-2.2, -0.18), at(-2.2, 0.18), at(1, 0.18), at(1, -0.18)]);
    tri([at(1, -0.75), at(1, 0.75), at(2.6, 0)]);
  }

  /** Faixas auxiliares da ponte: asfalto, linha tracejada (entre o acostamento e a faixa), bordo, laje e amortecedores. */
  #buildAux(B) {
    const M = this.M, hw = this.hw;
    for (const S of SPANS) {
      const as = [], len = S.exit ? this.decel : AUX_LEN;
      for (let u = 0; u <= len + TAPER + 1e-6; u += 5) as.push(S.nose + S.away * Math.max(0.01, u));
      const w = as.map(a => auxWidth(a, S.side, this.decel)), sd = S.side;
      const pt = (a, b) => M.xz(a, b);
      let prev = -1;
      as.forEach((a, i) => {   // asfalto de FACE - 0.1 até FACE + w
        const p = pt(a, sd * (FACE - 0.1)), q = pt(a, sd * (FACE + w[i] + 0.05));
        const ia = B.road.vert(p.x, ROAD_Y, p.z, p.x / 8, p.z / 8), ib = B.road.vert(q.x, ROAD_Y, q.z, q.x / 8, q.z / 8);
        if (prev >= 0) B.road.upTri(prev, ia, prev + 1), B.road.upTri(prev + 1, ia, ib);
        prev = ia;
      });
      // bordo externo, tracejado da faixa (contínuo nos últimos 50 m antes da ponta) e laje
      const line = (bOf, from, to, dashed) => {
        for (let i = from; i < to; i++) {
          if (dashed && i % 2) continue;
          const a0 = as[i], a1 = as[i + 1], b0 = bOf(i), b1 = bOf(i + 1);
          if (Math.abs(b0) < FACE + 0.2 && Math.abs(b1) < FACE + 0.2 && bOf !== inner) continue;
          const p0 = pt(a0, b0 - sd * 0.08), p1 = pt(a0, b0 + sd * 0.08), p2 = pt(a1, b1 - sd * 0.08), p3 = pt(a1, b1 + sd * 0.08), base = B.paint.count;
          for (const p of [p0, p1, p2, p3]) B.paint.vert(p.x, ROAD_Y + PAINT_Y, p.z, 0, 0);
          B.paint.upTri(base, base + 1, base + 2), B.paint.upTri(base + 1, base + 3, base + 2);
        }
      };
      const inner = () => sd * (FACE - 0.05);
      const outer = i => sd * (FACE + w[i] - 0.35);
      line(outer, 0, as.length - 1, false);
      line(inner, 0, 10, false);
      line(inner, 10, as.length - 1, true);
      const C = B.conc;
      for (let i = 0; i < as.length - 1; i++) {
        if (w[i] < 0.05 && w[i + 1] < 0.05) continue;
        const o0 = pt(as[i], sd * (FACE + w[i] + 0.4)), o1 = pt(as[i + 1], sd * (FACE + w[i + 1] + 0.4)), n0 = pt(as[i], sd * (FACE + 0.3)), n1 = pt(as[i + 1], sd * (FACE + 0.3));
        const base = C.count;
        for (const [p, y] of [[o0, 0.02], [o0, -2], [o1, 0.02], [o1, -2]]) C.vert(p.x, y, p.z, 0, 0);
        C.i.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        const b2 = C.count;
        for (const p of [n0, o0, n1, o1]) C.vert(p.x, -2, p.z, 0, 0);
        C.i.push(b2, b2 + 1, b2 + 2, b2 + 1, b2 + 3, b2 + 2);
      }
      // amortecedor zebrado na frente da ponta da mureta (saídas: a ponta fica de frente para quem vem)
      if (S.exit) {
        const z = pt(S.nose + S.away * 0.9, sd * FACE);
        B.stripes.add(this.box, put(z.x, 0.5, z.z, M.heading(S.nose), 0.9, 1, 1.6));
      }
      void hw;
    }
  }

  /** Entroncamento junto ao túnel: asfalto, laje (sobre o mar), canteiros, linhas e muretas do contorno. */
  #buildJunction(B) {
    const J = this.junction, M = this.M;
    const c = J.reduce((s, p) => ({ x: s.x + p.x / J.length, z: s.z + p.z / J.length }), { x: 0, z: 0 });
    const i0 = B.road.vert(c.x, ROAD_Y, c.z, c.x / 8, c.z / 8), ids = J.map(p => B.road.vert(p.x, ROAD_Y, p.z, p.x / 8, p.z / 8));
    for (let k = 0; k < ids.length; k++) B.road.upTri(i0, ids[k], ids[(k + 1) % ids.length]);
    // piso dentro do túnel (até o fundo, de parede a parede); o trevo da Ilha do Drift não tem túnel
    const lineEnd = this.exit.visits ? -MOUTH - 1 : -MOUTH - TUBE_LENGTH;
    if (!this.exit.visits) {
      const [p, q, r, t] = [[-5, -MOUTH - 1], [5, -MOUTH - 1], [-5, lineEnd], [5, lineEnd]].map(([a, b]) => { const w = M.xz(a, b); return B.road.vert(w.x, ROAD_Y, w.z, w.x / 8, w.z / 8); });
      B.road.upTri(p, q, r), B.road.upTri(q, t, r);
    }
    // muretas do contorno
    const edgePath = (a0, b0, a1, b1, nx) => {
      const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / 4)), out = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + (a1 - a0) * i / n, b = b0 + (b1 - b0) * i / n, p = M.xz(a, b), h = M.heading(a);
        const ea = (b1 - b0), eb = -(a1 - a0), el = Math.hypot(ea, eb) || 1;   // normal para fora no plano (a, b)
        const na = ea / el * nx, nb = eb / el * nx;
        out.push({ x: p.x, z: p.z, nx: Math.sin(h) * na + Math.cos(h) * nb, nz: Math.cos(h) * na - Math.sin(h) * nb, y: 0, u: (a + b) / 4 });
      }
      return out;
    };
    for (const [[a0, b0], [a1, b1], s] of [[JUNCTION[1], JUNCTION[2], -1], [JUNCTION[2], JUNCTION[3], -1], [JUNCTION[3], JUNCTION[4], -1], [JUNCTION[6], JUNCTION[7], -1], [JUNCTION[7], JUNCTION[0], -1], ...(this.exit.visits ? [[JUNCTION[5], JUNCTION[6], -1]] : [])]) {   // (nos túneis, o último trecho some na boca)
      this.#extrude(B.conc, edgePath(a0, b0, a1, b1, s));
    }
    // laje sob a parte sobre o mar
    for (const [[a0, b0], [a1, b1]] of [[JUNCTION[1], JUNCTION[2]], [JUNCTION[7], JUNCTION[0]]]) {
      const p = M.xz(a0, b0), q = M.xz(a1, b1), base = B.conc.count;
      for (const [w, y] of [[p, 0.02], [p, -2], [q, 0.02], [q, -2]]) B.conc.vert(w.x, y, w.z, 0, 0);
      B.conc.i.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    {
      const quad = [M.xz(-15, -JUNC), M.xz(15, -JUNC), M.xz(15, -ISLAND_EDGE), M.xz(-15, -ISLAND_EDGE)], base = B.conc.count;
      for (const p of quad) B.conc.vert(p.x, -2, p.z, 0, 0);
      B.conc.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    // canteiros (meio-fio baixo, gramado): dá para subir, como as calçadas
    for (const g of this.gores) {
      const n0 = B.conc.count;
      for (const p of g) B.conc.vert(p.x, ISLAND_TOP, p.z, 0, 0);
      B.conc.upTri(n0, n0 + 1, n0 + 2);
      for (let k = 0; k < 3; k++) {
        const p = g[k], q = g[(k + 1) % 3], i = B.conc.count;
        B.conc.vert(p.x, 0, p.z, 0, 0), B.conc.vert(q.x, 0, q.z, 1, 0), B.conc.vert(q.x, ISLAND_TOP, q.z, 1, 0.2), B.conc.vert(p.x, ISLAND_TOP, p.z, 0, 0.2);
        B.conc.i.push(i, i + 1, i + 2, i, i + 2, i + 3, i, i + 2, i + 1, i, i + 3, i + 2);
      }
      const cc = { x: (g[0].x + g[1].x + g[2].x) / 3, z: (g[0].z + g[1].z + g[2].z) / 3 };
      const gi = g.map(p => { const dx = p.x - cc.x, dz = p.z - cc.z, d = Math.hypot(dx, dz) || 1, k = Math.max(0, 1 - 0.25 / d); return B.grass.vert(cc.x + dx * k, ISLAND_TOP + 0.01, cc.z + dz * k, 0, 0); });
      B.grass.upTri(gi[0], gi[1], gi[2]);
    }
    // linhas: eixo duplo amarelo até a boca, bordos e as faixas de convergência/divergência das alças
    const lineAB = (Bf, a0, b0, a1, b1, w, dash = 0) => {
      const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / 1.5));
      for (let i = 0; i < n; i++) {
        if (dash && Math.floor(i * 1.5 / dash) % 2) continue;
        const t0 = i / n, t1 = (i + 1) / n, pa = { a: a0 + (a1 - a0) * t0, b: b0 + (b1 - b0) * t0 }, pb = { a: a0 + (a1 - a0) * t1, b: b0 + (b1 - b0) * t1 };
        const ea = pb.a - pa.a, eb = pb.b - pa.b, el = Math.hypot(ea, eb) || 1, na = -eb / el * w / 2, nb = ea / el * w / 2;
        const ps = [M.xz(pa.a + na, pa.b + nb), M.xz(pa.a - na, pa.b - nb), M.xz(pb.a + na, pb.b + nb), M.xz(pb.a - na, pb.b - nb)], base = Bf.count;
        for (const p of ps) Bf.vert(p.x, ROAD_Y + PAINT_Y, p.z, 0, 0);
        Bf.upTri(base, base + 1, base + 2), Bf.upTri(base + 1, base + 3, base + 2);
      }
    };
    for (const o of [0.14, -0.14]) lineAB(B.yellow, o, -JUNC, o, lineEnd, 0.12);
    for (const s of [-1, 1]) {
      lineAB(B.paint, s * 14.6, -JUNC, s * 14.6, -170, 0.15);
      lineAB(B.paint, s * 14.6, -170, s * 4.65, -198.6, 0.15);
      lineAB(B.paint, s * 4.65, -198.6, s * 4.65, lineEnd, 0.15);
      lineAB(B.paint, s * 4.8, -168, s * 4.8, -192, 0.15, 3);                     // convergência (P1) e divergência (P2)
    }
    // poste com a placa de direção para quem sai da cidade (à direita, antes da divisão)
    this.signPost = M.xz(17.5, -184);
  }

  /** Pilares: travessa sob a laje e duas colunas até o fundo, onde não há pista embaixo. */
  #piers(B) {
    for (const P of this.paths) {
      let next = 8;
      for (let i = 0; i < P.n; i++) {
        if (P.d[i] < next || P.b[i] < -ISLAND_EDGE) continue;
        const elevated = P.y[i] > 1.6, top = elevated ? P.y[i] - 1.0 : -2, bottom = WATER - 5;
        const half = Math.min(P.hl[i], P.hr[i]) - 1.1, cols = [this.#at(P, i, half), this.#at(P, i, -half)];
        if (cols.some(c => !this.#clearBelow(c.x, c.z, P.y[i]))) { next = P.d[i] + 3; continue; }
        next = P.d[i] + (elevated ? 24 : 36);
        const c = this.#at(P, i, 0);
        B.conc.add(this.box, put(c.x, top - 0.55, c.z, P.h[i], (P.hl[i] + P.hr[i]) - 1.0, 1.1, 2.0));
        for (const q of cols) B.conc.add(this.col, put(q.x, (top - 1.1 + bottom) / 2, q.z, P.h[i], 0.95, top - 1.1 - bottom, 0.95));
      }
    }
  }

  /** Nada (pista da rodovia, faixa auxiliar ou alça mais baixa) embaixo de (x, z)? */
  #clearBelow(x, z, y) {
    const p = this.hw.project(x, z), a = p.s - this.E, side = p.l < 0 ? -1 : 1;
    if (Math.abs(p.l) < (y > 1.6 ? FACE + 1.2 + auxWidth(a, side, this.decel) : FACE + 0.6)) return false;
    const h = this.#on(x, z, y - 5.8, 1.6);
    if (h && h.y < y - 1.5) return false;
    if (this.#inJunction(x, z, 1.5) && y > 1.5) return false;
    return true;
  }

  /** Nada por cima de (x, z) até `top` m acima de y? (postes) */
  #clearAbove(x, z, y, top) {
    const list = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return true;
    for (const [pi, i] of list) {
      const P = this.paths[pi];
      if (P.y[i] < y + 1.5 || P.y[i] > y + top) continue;
      const dx = P.x[i] - x, dz = P.z[i] - z;
      if (Math.hypot(dx, dz) < Math.max(P.hl[i], P.hr[i]) + 4) return false;
    }
    return true;
  }

  /** Postes com braço sobre a pista, na borda direita (a cada ~42 m; na haste, alternando os lados). */
  #lamps(B) {
    for (const P of this.paths) {
      let next = 10, k = 0;
      for (let i = 0; i < P.n; i++) {
        if (P.d[i] < next) continue;
        const side = P.id === 'stem' ? (k % 2 ? 1 : -1) : -1;
        const flags = side > 0 ? P.parL : P.parR;
        const e = this.#edge(P, i, side, 0.2), base = P.y[i] + 1.05;
        if (!flags[i] || !this.#clearAbove(e.x, e.z, P.y[i], 9.5)) { next = P.d[i] + 4; continue; }
        next = P.d[i] + 42, k++;
        const arm = this.#at(P, i, side * ((side > 0 ? P.hl[i] : P.hr[i]) - 1.4), 0), head = this.#at(P, i, side * ((side > 0 ? P.hl[i] : P.hr[i]) - 2.6), 0);
        B.metal.add(this.box, put(e.x, base + 3.9, e.z, P.h[i], 0.2, 7.8, 0.2));
        const mx = (e.x + head.x) / 2, mz = (e.z + head.z) / 2, yaw = Math.atan2(head.x - e.x, head.z - e.z), len = Math.hypot(head.x - e.x, head.z - e.z);
        B.metal.add(this.box, put(mx, base + 7.8, mz, yaw, 0.12, 0.12, len));
        B.lamp.add(this.box, put(head.x, base + 7.7, head.z, yaw, 0.5, 0.2, 1.0));
        this.hw.lamps?.add(head.x, base + 7.6, head.z, 27);
        void arm;
      }
    }
  }

  /** Pórticos de aviso (1 km e 500 m, ou `exit.notices`) nos dois sentidos, placas de saída nas pontas, de direção no entroncamento e de velocidade. */
  #signs(B, group) {
    const { hw, M } = this, E = this.E, name = this.exit.name.toUpperCase(), box = this.box;
    const km = d => (d >= 1000 ? Math.round(d / 1000) + ' km' : d + ' m');
    for (const dir of [1, -1]) {   // 1: ida (placa de frente para quem vem de -s, sobre b < 0); -1: volta
      for (const d of this.exit.notices ?? [1000, 500]) {
        const s = E - dir * d, p = hw.world(s, 0);
        for (const side of [-1, 1]) {
          const q = hw.world(s, side * 11.35);
          B.metal.add(box, put(q.x, 1.05 + 3.3, q.z, p.h, 0.35, 6.6, 0.35));
        }
        B.metal.add(box, put(p.x, 7.55, p.z, p.h, 23.2, 0.45, 0.45));
        const c = hw.world(s, -dir * 5.5), f = hw.world(s - dir * 0.17, -dir * 5.5), h = dir > 0 ? p.h + Math.PI : p.h;
        B.metal.add(box, put(c.x, 6.1, c.z, h, 9.0, 2.9, 0.3));
        const panel = new Mesh(new PlaneGeometry(8.6, 2.6), this.kit.sign(`SAÍDA · ${name}`, `${km(d)}  ·  ${this.exit.info}`));
        panel.position.set(f.x, 6.1, f.z), panel.rotation.y = h;
        group.add(panel);
      }
    }
    // placa na ponta de cada saída ("SAÍDA" + cidade), num poste no começo da mureta da ponte
    const gore = (S, facing) => {
      const p = M.xz(S.nose - S.away * 2.5, S.side * (FACE + 0.3)), h = M.heading(S.nose) + facing;
      B.metal.add(box, put(p.x, 1.6, p.z, h, 0.12, 3.2, 0.12));
      const m = new Mesh(new PlaneGeometry(2.4, 1.0), this.kit.sign('SAÍDA ↗', this.exit.name));
      const f = { x: Math.sin(h) * 0.08, z: Math.cos(h) * 0.08 };
      m.position.set(p.x + f.x, 3.0, p.z + f.z), m.rotation.y = h;
      group.add(m);
      this.solids.push([p.x, p.z, p.x, p.z, 0.12, 0]);
    };
    gore(SPANS[0], Math.PI), gore(SPANS[2], 0);
    // direção no entroncamento, para quem sai do túnel: em frente (haste → laço → volta) ou à direita (P2 → ida)
    {
      // a placa olha para -b (para quem vem do túnel); as pernas ficam de lado
      const p = this.signPost, H = M.heading(0), yaw = Math.atan2(-Math.cos(H), Math.sin(H));
      const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
      for (const off of [-1.8, 1.8]) {
        const q = { x: p.x + lx * off, z: p.z + lz * off };
        B.metal.add(box, put(q.x, 1.7, q.z, yaw, 0.14, 3.4, 0.14));
        this.solids.push([q.x, q.z, q.x, q.z, 0.12, 0]);
      }
      B.metal.add(box, put(p.x, 4.0, p.z, yaw, 4.8, 1.7, 0.1));
      const m = new Mesh(new PlaneGeometry(4.6, 1.5), this.kit.sign('↑ Salto de Pirapora', '↗ Retorno · km 25'));
      m.position.set(p.x + fx * 0.07, 4.0, p.z + fz * 0.07), m.rotation.y = yaw;
      group.add(m);
    }
    // velocidade: 60 nas curvas grandes, 40 no laço e na alça da volta
    const speed = (P, d, v) => {
      const i = this.#index_at(P, d), e = this.#edge(P, i, -1, 0.2), h = P.h[i] + Math.PI, y0 = P.y[i] + 1.05;
      B.metal.add(box, put(e.x, y0 + 0.9, e.z, h, 0.08, 1.8, 0.08));
      const m = new Mesh(new PlaneGeometry(0.8, 0.8), speedSign(v));
      m.position.set(e.x + Math.sin(h) * 0.05, y0 + 1.95, e.z + Math.cos(h) * 0.05), m.rotation.y = h;
      group.add(m);
    };
    speed(this.byId.P1, 8, 60), speed(this.byId.P2, 4, 60), speed(this.byId.P4, 6, 40), speed(this.byId.P3, 20, 40);
  }

  // ------------------------------------------------------------------ mapas
  drawMap(g, P, width) {
    for (const p of this.paths) {
      g.beginPath();
      for (let i = 0; i < p.n; i += 2) { const [x, y] = P(p.x[i], p.z[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      const [x, y] = P(p.x[p.n - 1], p.z[p.n - 1]);
      g.lineTo(x, y);
      g.lineWidth = p.id === 'stem' ? width : width * 0.75;
      g.stroke();
    }
    g.beginPath();
    const a = this.M.xz(0, -JUNC), b = this.M.xz(0, -MOUTH);
    g.moveTo(...P(a.x, a.z)), g.lineTo(...P(b.x, b.z));
    g.lineWidth = width;
    g.stroke();
  }

  // ------------------------------------------------------------------ trânsito (NPCs)
  /**
   * Rotas dos quatro movimentos (mais as variantes de quem está na faixa da esquerda e muda de faixa antes), com os
   * limites de velocidade e as convergências: quem entra na rodovia (ou desce para o túnel pela alça P1) só segue
   * se a faixa de destino estiver livre perto do ponto de entrada.
   */
  routes() {
    const hw = this.hw, E = this.E, M = this.M, out = [], id = this.exit.id;
    const V = { hw: 26, aux: 20, par: 19, big: 16, loop: 11, ramp: 12, stem: 14, junc: 9, tunnel: 7 };
    const P = this.byId;
    const run = (list, s0, s1, l, v, step = 10) => {
      const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / step));
      for (let i = 0; i <= n; i++) { const w = hw.world(s0 + (s1 - s0) * i / n, l); list.push({ x: w.x, z: w.z, y: ROAD_Y, v }); }
    };
    const shift = (list, s0, s1, l0, l1, v) => {
      const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 5));
      for (let i = 0; i <= n; i++) { const t = i / n, w = hw.world(s0 + (s1 - s0) * t, l0 + (l1 - l0) * smooth(t)); list.push({ x: w.x, z: w.z, y: ROAD_Y, v }); }
    };
    const path = (list, Pa, vOf, lane = 0, reverse = false) => {
      const idx = [...Array(Pa.n).keys()];
      if (reverse) idx.reverse();
      for (const i of idx) { const w = this.#at(Pa, i, lane); list.push({ x: w.x, z: w.z, y: Pa.y[i] + ROAD_Y, v: vOf(Pa.d[i], i) }); }
    };
    const local = (list, pts, v) => { for (const [a, b] of pts) { const w = M.xz(a, b); list.push({ x: w.x, z: w.z, y: ROAD_Y, v }); } };
    const sLocal = (list, a0, b0, a1, b1, v) => { for (const p of sAlongB(a0, b0, a1, b1, 2)) { const w = M.xz(p.a, p.b); list.push({ x: w.x, z: w.z, y: ROAD_Y, v }); } };
    const make = (name, list, weight, merges = []) => {
      const clean = dedupe(list), r = new Route(`${id}: ${name}`, clean, { kind: 'lane', weight, spawn: [60, 260] });
      clean.forEach((p, i) => { if (p.dwell) r.dwells.push({ at: r.acc[i], wait: p.dwell, back: r.acc[clean.findIndex(q => q.tag === 'back')], exit: r.acc[clean.findIndex(q => q.brk)] }); });   // vaga: entra, espera e sai de ré
      r.merges = merges.map(m => ({ at: r.acc[nearestIdx(clean, m.gx, m.gz)], x: m.x, z: m.z, h: m.h, y: m.y, win: m.win }));
      return r;
    };
    const hwAt = (s, l) => hw.world(s, l);
    const p1Speed = d => (d < PAR ? V.par : V.big);
    const p2Speed = d => (d > P.P2.L - PAR ? V.par : V.big);
    const p3Speed = d => (d < PAR ? V.par : d < PAR + R4 * Math.PI / 2 + 5 ? V.ramp : V.ramp + 2);
    const p4Speed = d => (d < LOOP_R * Math.PI * 1.5 ? V.loop : V.par);
    // convergência no entroncamento: a faixa de quem desce da haste (a = -LANE, rumo -b)
    const juncMerge = (() => { const p = M.xz(-LANE, -180), q = M.xz(-LANE, -181); return { x: p.x, z: p.z, h: Math.atan2(q.x - p.x, q.z - p.z), y: ROAD_Y, win: [10, 2.5, 10] }; })();
    const gate = (a, b) => { const w = M.xz(a, b); return { gx: w.x, gz: w.z }; };

    // os trechos entre a rodovia e a boca (o que vem depois dela, o túnel ou o complexo, entra no fim)
    const inIda = l0 => {
      const L = [];
      if (l0 > -5) run(L, E - 1150, E - 780, l0, V.hw), shift(L, E - 780, E - 640, l0, -6.8, V.hw), run(L, E - 640, E - 430, -6.8, V.hw);
      else run(L, E - 1150, E - 430, -6.8, V.hw);
      shift(L, E - 430, E - 340, -6.8, -AUX, V.aux), run(L, E - 340, E + N1, -AUX, V.aux, 6);
      path(L, P.P1, p1Speed);
      local(L, [[A1, -JUNC - 6]], V.junc), sLocal(L, A1, -162, -LANE, -192, V.junc), local(L, [[-LANE, -MOUTH + 4]], V.tunnel);
      return L;
    };
    const inVolta = l0 => {
      const L = [];
      if (l0 < 5) run(L, E + 1150, E + 820, l0, V.hw), shift(L, E + 820, E + 680, l0, 6.8, V.hw), run(L, E + 680, E + 470, 6.8, V.hw);
      else run(L, E + 1150, E + 470, 6.8, V.hw);
      shift(L, E + 470, E + 380, 6.8, AUX, V.aux), run(L, E + 380, E + N3, AUX, V.aux, 6);
      path(L, P.P3, p3Speed);
      path(L, P.stem, () => V.stem, LANE, true);
      local(L, [[-LANE, -170], [-LANE, -190], [-LANE, -MOUTH + 4]], V.junc);
      return L;
    };
    const outIda = L => {
      local(L, [[LANE, -MOUTH + 4]], V.tunnel), sLocal(L, LANE, -192, -A1, -162, V.junc), local(L, [[-A1, -JUNC - 6]], V.junc);
      path(L, P.P2, p2Speed);
      run(L, E - N1, E - N1 + 40, -AUX, V.aux, 5), shift(L, E - N1 + 40, E - N1 + 130, -AUX, -6.8, V.aux), run(L, E - N1 + 130, E + 1150, -6.8, V.hw);
      return L;
    };
    const outVolta = L => {
      local(L, [[LANE, -MOUTH + 4], [LANE, -185], [LANE, -165]], V.junc);
      path(L, P.stem, () => V.stem, -LANE);
      path(L, P.P4, p4Speed);
      run(L, E + N4, E + N4 - 25, AUX, V.aux, 5), shift(L, E + N4 - 25, E + N4 - 115, AUX, 6.8, V.aux), run(L, E + N4 - 115, E - 1150, 6.8, V.hw);
      return L;
    };
    const juncIda = { ...juncMerge, ...gate(A1, -162) };
    const mergeAt = (s, l, sg, turn) => { const m = hwAt(s, l), h = hw.frame(s).h, g = hwAt(sg, Math.sign(l) * AUX); return { x: m.x, z: m.z, h: h + turn, y: ROAD_Y, win: [18, 2.6, 22], gx: g.x, gz: g.z }; };
    const mergeIda = mergeAt(E - N1 + 95, -6.8, E - N1 + 40, 0), mergeVolta = mergeAt(E + N4 - 80, 6.8, E + N4 - 25, Math.PI);

    if (this.exit.visits) {          // sem túnel: entra, passeia (com a parada na vaga) e volta para a rodovia
      for (const v of this.exit.visits()) {
        const L = v.from === 'ida' ? inIda(-6.8) : inVolta(6.8);
        L.push(...v.pts);
        (v.to === 'ida' ? outIda : outVolta)(L);
        out.push(make(`${v.from} → ${v.name} → ${v.to}`, L, v.weight, [...(v.from === 'ida' ? [juncIda] : []), v.to === 'ida' ? mergeIda : mergeVolta]));
      }
      return out;
    }
    const inTunnel = (L, v) => (local(L, [[-LANE, -MOUTH - 14]], v), L), fromTunnel = v => { const L = []; return local(L, [[LANE, -MOUTH - 14]], v), L; };   // (até dentro do túnel)
    // ida → cidade (da faixa da direita e da esquerda)
    for (const [l0, w] of [[-6.8, 1.0], [-3.2, 0.5]]) out.push(make(`ida → cidade (${l0 > -5 ? 'faixa da esquerda' : 'faixa da direita'})`, inTunnel(inIda(l0), V.tunnel), w, [juncIda]));
    out.push(make('cidade → ida', outIda(fromTunnel(V.tunnel)), 1.2, [mergeIda]));
    // volta → cidade (da faixa da direita e da esquerda): desaceleração, alça em volta do laço, haste descendo
    for (const [l0, w] of [[6.8, 0.9], [3.2, 0.45]]) out.push(make(`volta → cidade (${l0 < 5 ? 'faixa da esquerda' : 'faixa da direita'})`, inTunnel(inVolta(l0), V.junc), w));
    // cidade → volta: haste subindo, laço descendo, faixa de aceleração da volta
    out.push(make('cidade → volta', outVolta(fromTunnel(V.junc)), 1.0, [mergeVolta]));
    return out;
  }
}

/** Distância de (x, z) ao segmento p-q do mundo. */
function distSeg(x, z, p, q) {
  const dx = q.x - p.x, dz = q.z - p.z, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / L2));
  return Math.hypot(x - p.x - dx * t, z - p.z - dz * t);
}

/** Distância de (a, b) ao segmento (a0, b0)-(a1, b1). */
function segAB(a, b, a0, b0, a1, b1) {
  const da = a1 - a0, db = b1 - b0, L2 = da * da + db * db || 1, t = Math.max(0, Math.min(1, ((a - a0) * da + (b - b0) * db) / L2));
  return Math.hypot(a - a0 - da * t, b - b0 - db * t);
}

/** Tira pontos repetidos (menos de 0,3 m) de uma rota. */
function dedupe(list) {
  const out = [];
  for (const p of list) {
    const q = out[out.length - 1];
    if (q && !p.dwell && !p.brk && !p.tag && Math.hypot(p.x - q.x, p.z - q.z) < 0.3) { q.v = Math.min(q.v, p.v); continue; }
    out.push(p);
  }
  return out;
}

function nearestIdx(list, x, z) {
  let best = Infinity, bi = 0;
  list.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) best = d, bi = i; });
  return bi;
}
