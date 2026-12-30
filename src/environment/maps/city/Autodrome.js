import { AdditiveBlending, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { ColorBuf, PanelBuf, Atlas, fitText, litMaterial, lit } from '../highway/DriftKit.js';
import { ROAD_Y } from './Curbs.js';
import { LAMP } from '../../LampField.js';
import { FLOOR_Y } from './Town.js';
import { seededRandom } from '../../../utils/MathUtils.js';

/**
 * Autódromo de Monte Aurora (um "extra" do CityMap): tudo o que fica em volta da pista. O asfalto da pista, a via dos
 * boxes e o acesso são ruas do mapa (classes 8, 5 e 3, de tools/gerar_aurora.py); aqui ficam as linhas de borda, as
 * zebras, as caixas de brita, os muros com pneus nas curvas, o prédio dos boxes, a torre de controle, as arquibancadas
 * com público, os refletores, as placas e o pórtico da entrada. As largadas das provas são de race/RaceStarts.js.
 *
 * Referencial do autódromo: u ao longo da reta dos boxes e v para fora da cidade, com a origem no meio do terreno.
 * mundo = (cx + u cos a - v sen a, cz + u sen a + v cos a); o grupo 3D usa rotation.y = -a.
 */
const CELL = 220;                    // m: uma malha por material e por pedaço do terreno (o que está longe não é desenhado)
const WALL = 14;                     // m do eixo da pista até o muro
const WALL_H = 0.95;
const CLEAR = 5.2;                   // m: sem muro a menos disso da borda de outro trecho de pista ou rua
const STEP = 4;                      // m entre os pontos da pista
const KERB_R = 170;                  // m: curvas mais fechadas que isso têm zebra
const GRAVEL_R = 90;                 // e mais fechadas que isso, brita por fora e pneus no muro
const STAND_D = 15, ROWS = 9;        // arquibancada: fundo (m) e degraus
const POLE = 21;                     // m do eixo da pista até os refletores
const RED = '#cf2229', WHITE = '#f2f1ec', DARK = '#1b1e25', CONCRETE = '#b9b8b2', BLUE = '#1b4fa8', YELLOW = '#ffc91f';
const SEATS = ['#1b4fa8', '#d8232a', '#ffc91f', '#0e7a3c', '#e8590c'];
const PEOPLE = ['#e3e1da', '#c62828', '#1565c0', '#f9a825', '#2e7d32', '#37474f', '#ad1457', '#5d4037'];
const ADS = [['PNEUS TRAÇÃO', '#ffc91f', '#14161b'], ['TURBO SERRA', '#d8232a', '#ffffff'], ['ÓLEO BRAVO', '#0e7a3c', '#ffffff'],
  ['FREIOS TITÃ', '#e8590c', '#ffffff'], ['MONTE AURORA', '#1b4fa8', '#ffffff'], ['RÁDIO AURORA FM', '#f5f5f2', '#d8232a'],
  ['VERTICAL PARK', '#14161b', '#22d3ee'], ['DRIFT BR MOTORS', '#f5f5f2', '#14161b']];

/** Pista no referencial do autódromo: pontos, direção (tx, tz), normal para a esquerda (nx, nz) e curvatura (com sinal). */
export function trackLine(def) {
  const c = Math.cos(def.a), s = Math.sin(def.a), P = [];
  for (let k = 0; k < def.pista.length; k += 2) {
    const x = def.pista[k] / 10 - def.cx, z = def.pista[k + 1] / 10 - def.cz;
    P.push({ u: x * c + z * s, v: -x * s + z * c });
  }
  if (Math.hypot(P[0].u - P.at(-1).u, P[0].v - P.at(-1).v) < STEP / 2) P.pop();
  const n = P.length;
  let acc = 0;
  P.forEach((p, i) => {
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], L = Math.hypot(b.u - a.u, b.v - a.v) || 1;
    p.tx = (b.u - a.u) / L, p.tz = (b.v - a.v) / L, p.nx = p.tz, p.nz = -p.tx;
    p.s = acc, acc += Math.hypot(b.u - p.u, b.v - p.v);
  });
  P.forEach((p, i) => {
    const a = P[(i + n - 3) % n], b = P[(i + 3) % n];
    p.k = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) / (6 * STEP);   // > 0: vira para -n
  });
  P.length_ = acc;
  return P;
}

export class Autodrome {
  constructor(map, def) {
    this.map = map;
    this.def = def;
    this.name = def.nome;
    this.c = Math.cos(def.a), this.s = Math.sin(def.a);
    this.line = trackLine(def);
    this.length = def.comprimento;
    this.cells = new Map();
  }

  world(u, v) {
    return { x: this.def.cx + u * this.c - v * this.s, z: this.def.cz + u * this.s + v * this.c };
  }

  local(x, z) {
    const dx = x - this.def.cx, dz = z - this.def.cz;
    return { u: dx * this.c + dz * this.s, v: -dx * this.s + dz * this.c };
  }

  /** Ícone no mapa (o meio dos boxes) e o ponto da rua para onde o GPS leva (a entrada). */
  get place() { return { ...this.world(-20, -214), dest: this.world(150, -262) }; }

  // ------------------------------------------------------------------ ganchos do CityMap
  /** Nada gerado (casa, árvore) nasce em cima dos prédios, das arquibancadas ou da área de escape. */
  blocks(x, z, r) {
    const q = this.local(x, z);
    return q.u > -640 - r && q.u < 640 + r && q.v > -340 - r && q.v < 345 + r;
  }

  *buildSteps() {
    yield;
    this.#materials();
    yield;
    this.#edges();
    yield;
    this.#walls();
    yield;
    this.#pits();
    yield;
    this.#stands();
    yield;
    this.#lights();
    yield;
    this.#entrance();
    yield;
    this.#paddock();
    yield;
    this.#flush();
  }

  // ------------------------------------------------------------------ malhas por pedaço do terreno
  #cell(u, v) {
    const i = Math.floor(u / CELL), j = Math.floor(v / CELL), k = i * 1000 + j;
    let c = this.cells.get(k);
    if (!c) {
      c = { u: (i + 0.5) * CELL, v: (j + 0.5) * CELL, paint: new ColorBuf(), gravel: new ColorBuf(), solid: new ColorBuf(), detail: new ColorBuf(), lamp: new ColorBuf(), glass: new ColorBuf(), glow: new ColorBuf(), signs: new PanelBuf() };
      this.cells.set(k, c);
    }
    return c;
  }

  #flush() {
    const M = this.mat;
    for (const c of this.cells.values()) {
      const w = this.world(c.u, c.v), chunk = this.map.chunks.at(w.x, w.z);
      const put = (mesh, detail) => {
        if (!mesh) return;
        mesh.position.set(this.def.cx, 0, this.def.cz), mesh.rotation.y = -this.def.a;
        chunk.group.add(mesh);
        if (detail) chunk.detail.push(mesh);
      };
      put(c.gravel.mesh(M.gravel, { cast: false }));
      put(c.paint.mesh(M.paint, { cast: false }), true);
      put(c.solid.mesh(M.solid));
      put(c.detail.mesh(M.solid, { cast: false }), true);
      put(c.glass.mesh(M.glass, { cast: false }));
      put(c.lamp.mesh(M.lamp, { cast: false }));
      put(c.signs.mesh(M.signs));
      const glow = c.glow.mesh(M.glow, { cast: false, receive: false });
      if (glow) glow.renderOrder = 2;
      put(glow);
    }
    this.cells.clear();
  }

  #materials() {
    const off = n => ({ polygonOffset: true, polygonOffsetFactor: n, polygonOffsetUnits: n });
    const A = new Atlas(1024), R = this.rects = {};
    const board = (name, w, h, bg, fg, text, size = 0.62) => {
      R[name] = A.add(name, w, h, g => { g.fillStyle = bg, g.fillRect(0, 0, w, h), g.fillStyle = fg, fitText(g, text, w / 2, h * 0.54, w * 0.9, h * size); });
    };
    board('nome', 1020, 128, DARK, YELLOW, 'AUTÓDROMO DE MONTE AURORA');
    ADS.forEach(([t, bg, fg], i) => board('ad' + i, 500, 76, bg, fg, t));
    for (let k = 1; k <= 13; k++) board('box' + k, 96, 60, WHITE, DARK, String(k), 0.8);
    board('entrada', 500, 76, '#0b6a39', '#ffffff', 'BEM-VINDO AOS BOXES', 0.5);
    R.checker = A.add('checker', 256, 64, (g, w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) g.fillStyle = (i + j) % 2 ? '#111' : WHITE, g.fillRect(i * w / 16, j * h / 4, w / 16, h / 4); });
    this.texture = A.texture();
    this.mat = {
      paint: litMaterial({ vertexColors: true, roughness: 0.7, ...off(-4) }, 0.7),
      gravel: litMaterial({ vertexColors: true, roughness: 1, ...off(-1) }, 0.35),
      solid: litMaterial({ vertexColors: true, roughness: 0.8, side: 2 }, 0.45),
      glass: new MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.6, emissive: 0xffe2a8, emissiveIntensity: 0 }),
      lamp: new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0xfff4d8, emissiveIntensity: 0.05 }),
      signs: litMaterial({ map: this.texture, roughness: 0.6 }, 1),
      glow: new MeshBasicMaterial({ color: 0xffedc4, transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, visible: false, ...off(-6) }),
    };
  }

  // ------------------------------------------------------------------ pista: linhas, zebras, brita
  /** Faixa entre dois afastamentos do eixo (positivo: esquerda) de P[i] a P[i + 1], virada para cima. */
  #strip(buf, i, o0, o1, y0, y1, color) {
    const P = this.line, a = P[i], b = P[(i + 1) % P.length], lo = Math.min(o0, o1), hi = Math.max(o0, o1), yl = o0 < o1 ? y0 : y1, yh = o0 < o1 ? y1 : y0;
    const q = (p, o, y) => [p.u + p.nx * o, y, p.v + p.nz * o];
    buf.quad(q(a, lo, yl), q(b, lo, yl), q(b, hi, yh), q(a, hi, yh), color);
  }

  #edges() {
    const P = this.line, n = P.length, hw = this.def.largura, bend = i => Math.max(...[-4, -2, 0, 2, 4].map(d => Math.abs(P[(i + d + n) % n].k)));
    const clear = (p, o) => {                             // sem brita por cima de outra rua ou outro trecho
      const w = this.world(p.u + p.nx * o, p.v + p.nz * o), near = this.map.network.nearest(w.x, w.z);
      return !near || near[0] - near[2][4] > 1.5;
    };
    for (let i = 0; i < n; i++) {
      const p = P[i], c = this.#cell(p.u, p.v), b = bend(i), out = p.k > 0 ? 1 : -1;   // lado de fora da curva
      for (const side of [-1, 1]) {
        this.#strip(c.paint, i, side * (hw - 0.42), side * (hw - 0.22), ROAD_Y + 0.014, ROAD_Y + 0.014, WHITE);
        if (b > 1 / KERB_R) this.#strip(c.paint, i, side * (hw - 0.12), side * (hw + 1.15), ROAD_Y + 0.016, ROAD_Y + 0.07, i % 2 ? RED : WHITE);
      }
      if (b > 1 / GRAVEL_R && Math.abs(p.k) > 1 / 260 && clear(p, out * (hw + 6))) this.#strip(c.gravel, i, out * (hw + 1.3), out * (WALL - 0.5), ROAD_Y - 0.02, ROAD_Y - 0.01, i % 2 ? '#c2ad84' : '#bda77d');
      this.#strip(c.glow, i, -hw - 3, hw + 3, ROAD_Y + 0.03, ROAD_Y + 0.03, '#ffffff');
    }
  }

  // ------------------------------------------------------------------ muros, pneus e placas
  #walls() {
    const P = this.line, n = P.length, net = this.map.network, [pu0, pu1, pv] = this.def.murobox;
    this.walls = [];
    for (const side of [-1, 1]) {
      const pts = P.map(p => {
        const u = p.u + p.nx * side * WALL, v = p.v + p.nz * side * WALL, w = this.world(u, v), near = net.nearest(w.x, w.z);
        return { u, v, k: p.k * side, ok: !!near && near[0] - near[2][4] > CLEAR && !(Math.abs(v - pv) < 2.5 && u > pu0 - 1 && u < pu1 + 1) };
      });
      for (let i = 0; i < n; i += 2) {                                       // trechos de ~8 m
        const a = pts[i], m = pts[(i + 1) % n], b = pts[(i + 2) % n];
        if (!a.ok || !m.ok || !b.ok) continue;
        const L = Math.hypot(b.u - a.u, b.v - a.v);
        if (L < 1) continue;
        const cu = (a.u + b.u) / 2, cv = (a.v + b.v) / 2, yaw = Math.atan2(b.u - a.u, b.v - a.v), c = this.#cell(cu, cv);
        c.solid.at(cu, cv, yaw).box(0, 0, 0, 0.35, WALL_H, L + 0.12, (i >> 1) % 2 ? WHITE : CONCRETE);
        this.#solid(cu, cv, yaw, 0.18, L / 2);
        this.walls.push([cu, cv]);
        const inward = yaw + (this.#toTrack(a, b, P[(i + 1) % n]) > 0 ? Math.PI / 2 : -Math.PI / 2), fu = Math.sin(inward), fv = Math.cos(inward);
        if (m.k > 1 / GRAVEL_R) {                                            // por fora da curva: pneus na frente do muro
          for (let t = -L / 2 + 0.5, j = 0; t < L / 2 - 0.2; t += 1, j++) {
            const x = cu + fu * 0.62 + Math.sin(yaw) * t, z = cv + fv * 0.62 + Math.cos(yaw) * t;
            c.detail.at(x, z).cyl(0, 0, 0, 0.44, 0.44, 0.84, j % 4 < 2 ? '#24262b' : j % 8 < 4 ? RED : WHITE, 7);
          }
        } else if (i % 12 === 0) c.signs.panel(cu + fu * 0.24, 0.52, cv + fv * 0.24, Math.min(7, L - 0.4), 0.8, inward, this.rects['ad' + (i / 12) % ADS.length]);
      }
    }
    // muro dos boxes: mais alto, com a grade e as placas de patrocinador viradas para a reta
    const L = 20;
    for (let u = pu0; u < pu1 - 1; u += L) {
      const c = this.#cell(u, pv), m = u + Math.min(L, pu1 - u) / 2, l = Math.min(L, pu1 - u);
      c.solid.at(m, pv).box(0, 0, 0, l, 1.05, 0.4, WHITE).box(0, 1.05, 0, l, 0.08, 0.55, RED);
      c.detail.at(m, pv);
      for (let t = -l / 2; t <= l / 2; t += 4) c.detail.bar([t, 1.1, 0], [t, 2.5, 0], 0.07, '#7b828b');
      for (const y of [1.6, 2.05, 2.5]) c.detail.bar([-l / 2, y, 0], [l / 2, y, 0], 0.04, '#7b828b');
      c.signs.panel(m, 0.55, pv + 0.22, 9, 0.85, 0, this.rects['ad' + Math.round((u - pu0) / L) % ADS.length]);
      this.#solid(m, pv, Math.PI / 2, 0.24, l / 2);
    }
  }

  /** > 0 se a pista fica à esquerda (+90°) de quem anda de a para b. */
  #toTrack(a, b, p) {
    const du = b.u - a.u, dv = b.v - a.v;                                  // +90° em yaw: (sen, cos) -> (cos, -sen) = (dv, -du)
    return (p.u - a.u) * dv + (p.v - a.v) * -du;
  }

  /** Obstáculo do mapa: caixa centrada em (u, v), com o comprimento (meia medida hl) no rumo local yaw. */
  #solid(u, v, yaw, hw, hl) {
    const w = this.world(u, v), du = Math.sin(yaw), dv = Math.cos(yaw);
    const dx = du * this.c - dv * this.s, dz = du * this.s + dv * this.c;    // eixo do comprimento no mundo
    this.map.addObstacle([w.x, w.z, dx, dz, hl, hw]);
  }

  /** Caixa alinhada ao terreno do autódromo [u0, u1, v0, v1]. */
  #solidBox(u0, u1, v0, v1) { this.#solid((u0 + u1) / 2, (v0 + v1) / 2, Math.PI / 2, (v1 - v0) / 2, (u1 - u0) / 2); }

  // ------------------------------------------------------------------ boxes e torre
  #pits() {
    const [u0, u1, v0, v1] = this.def.boxes, N = 13, W = (u1 - u0) / N, y = FLOOR_Y, D = v1 - v0;
    for (let k = 0; k < N; k++) {
      const u = u0 + (k + 0.5) * W, c = this.#cell(u, v1), B = c.solid.at(u, (v0 + v1) / 2);
      B.box(0, y - 0.15, 0, W, 0.2, D, '#8f9298');                              // piso
      B.box(0, y, -D / 2 + 0.15, W, 4.4, 0.3, WHITE);                         // fundo
      B.box(-W / 2 + 0.2, y, 0, 0.4, 4.4, D, WHITE);                            // divisória
      if (k === N - 1) B.box(W / 2 - 0.2, y, 0, 0.4, 4.4, D, WHITE);
      B.box(0, y + 4.4, 0, W, 0.4, D + 2.4, DARK);                                // laje
      B.box(0, y + 3.9, D / 2 - 0.1, W, 0.5, 0.25, SEATS[k % SEATS.length]);         // faixa da equipe
      B.box(0, y, D / 2 - 0.2 - 7, W - 0.8, 2.6, 0.12, '#30343d');                      // painel da equipe no fundo do box
      B.box(-W / 2 + 1.1, y, -1, 1.1, 1.15, 3, SEATS[k % SEATS.length]).box(W / 2 - 1.2, y, 2, 0.8, 1.4, 1.6, '#c9ccd1');   // bancada e carrinho
      // andar de cima: camarotes envidraçados e o terraço
      B.box(0, y + 4.8, -2, W, 0.3, D - 4, '#d9d8d2').box(0, y + 8.1, -1.4, W, 0.35, D - 1.6, WHITE);
      B.box(0, y + 4.8, -D / 2 + 0.15, W, 3.3, 0.3, WHITE);
      B.box(0, y + 4.8, D / 2 + 1.05, W, 1, 0.08, '#9aa1aa');                             // guarda-corpo do terraço
      c.glass.at(u, (v0 + v1) / 2).box(0, y + 5.1, D / 2 - 4.1, W - 0.25, 3, 0.15, '#8fb4c8');
      c.signs.panel(u, y + 4.15, v1 + 0.05, 0.9, 0.5, 0, this.rects['box' + (k + 1)]);
      const box = this.world(u, v1 - 5);
      this.map.lamps?.add(box.x, y + 4.2, box.z, 11, LAMP.LED);
      c.lamp.at(u, v1 - 6).box(0, y + 4.28, 0, 3.4, 0.1, 0.3, '#ffffff', 0, true);
    }
    const cu = (u0 + u1) / 2, c = this.#cell(cu, v1);
    c.signs.panel(cu, FLOOR_Y + 10.1, v1 - 5.4, 26, 3.25, 0, this.rects.nome).panel(cu, FLOOR_Y + 10.1, v0 + 2, 26, 3.25, Math.PI, this.rects.nome);
    c.solid.at(cu, v1 - 7.5).box(0, FLOOR_Y + 8.45, 0, 26.4, 3.4, 0.3, DARK);
    c.solid.at(cu, v0 + 2.2).box(0, FLOOR_Y + 8.45, 0, 26.4, 3.4, 0.3, DARK);
    // dentro dos boxes dá para entrar de carro: sólidos só o fundo, as divisórias e o painel
    this.#solidBox(u0, u1, v0, v1 - 7);
    for (let k = 0; k <= N; k++) this.#solidBox(u0 + k * W - 0.2, u0 + k * W + 0.2, v1 - 7, v1);

    const [a0, a1, b0, b1] = this.def.torre, tu = (a0 + a1) / 2, tv = (b0 + b1) / 2, t = this.#cell(tu, tv);
    t.solid.at(tu, tv).box(0, 0, 0, a1 - a0 - 4, 19, b1 - b0 - 4, WHITE).box(0, 19, 0, a1 - a0 + 1, 0.5, b1 - b0 + 1, DARK).box(0, 23, 0, a1 - a0 + 1.6, 0.5, b1 - b0 + 1.6, RED);
    t.solid.box(0, 23.5, 0, 0.3, 7, 0.3, '#c3c7cc');
    for (let k = 0; k < 4; k++) t.glass.at(tu, tv).box(0, 3 + k * 4, 0, a1 - a0 - 3.8, 1.5, b1 - b0 - 3.8, '#7fa6bd');
    t.glass.box(0, 19.5, 0, a1 - a0, 3.5, b1 - b0, '#7fa6bd');
    t.signs.panel(tu, 21.2 - 4.1, b1 - 1.9, 9, 1.4, 0, this.rects.checker);
    this.#solidBox(a0 + 2, a1 - 2, b0 + 2, b1 - 2);
  }

  // ------------------------------------------------------------------ arquibancadas
  #stands() {
    const rand = seededRandom(4417), rise = 0.52, tread = (STAND_D - 2) / ROWS;
    this.def.arquibancadas.forEach((A, n) => {
      const parts = Math.ceil(A.w / 40), W = A.w / parts, rot = A.lado > 0 ? Math.PI : 0;     // z local: para a pista
      for (let q = 0; q < parts; q++) {
        const u = A.u - A.w / 2 + (q + 0.5) * W, c = this.#cell(u, A.v), B = c.solid.at(u, A.v, rot), front = STAND_D / 2;
        for (let r = 0; r < ROWS; r++) {
          const z = front - 1.2 - (r + 0.5) * tread, top = 1.3 + r * rise;
          B.box(0, 0, z, W, top, tread, r % 2 ? '#a9aaa8' : CONCRETE);
          B.box(0, top, z - tread * 0.22, W - 1.4, 0.4, 0.45, SEATS[n % SEATS.length]);
          const D = c.detail.at(u, A.v, rot);
          for (let x = -W / 2 + 1.1; x < W / 2 - 1; x += 0.75) {
            if (rand() > 0.34) continue;
            D.box(x, top + 0.4, z - tread * 0.2, 0.42, 0.62, 0.32, PEOPLE[Math.floor(rand() * PEOPLE.length)]);
            D.box(x, top + 1.03, z - tread * 0.2, 0.22, 0.25, 0.22, ['#e0b08c', '#8d5a3b', '#c98f66'][Math.floor(rand() * 3)]);
          }
        }
        B.box(0, 0, front - 1, W, 1.9, 0.15, BLUE);                                         // mureta da frente
        B.box(0, 0, -front + 0.5, W, 9.4, 0.3, WHITE);                                       // fundo
        for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) B.bar([x, 0, -front + 1.2], [x, 9.8, -front + 1.2], 0.4, '#5b636d').bar([x, 9.6, -front + 1], [x, 10.6, front - 1], 0.3, '#5b636d');
        B.quad([-W / 2, 9.9, -front], [-W / 2, 10.9, front], [W / 2, 10.9, front], [W / 2, 9.9, -front], q % 2 ? '#e7e6e0' : '#d3222a');   // cobertura
        c.lamp.at(u, A.v, rot).box(0, 10.3, 2, W * 0.5, 0.12, 0.3, '#ffffff', 0, true);
        const s = Math.sin(rot), k = Math.cos(rot);
        c.signs.panel(u + s * (front - 0.9), 1.1, A.v + k * (front - 0.9), 9, 1.3, rot, this.rects['ad' + (n * 3 + q) % ADS.length]);
      }
      this.#solidBox(A.u - A.w / 2, A.u + A.w / 2, A.v - STAND_D / 2, A.v + STAND_D / 2);
    });
  }

  // ------------------------------------------------------------------ refletores
  #lights() {
    const P = this.line, n = P.length, net = this.map.network, used = [];
    const inStand = (u, v) => this.def.arquibancadas.some(A => Math.abs(u - A.u) < A.w / 2 + 3 && Math.abs(v - A.v) < STAND_D / 2 + 3);
    const [bu0, , , bv1] = this.def.boxes, pu1 = this.def.patio[1];
    for (let i = 0; i < n; i += 9) {
      for (const side of [1, -1]) {
        const p = P[i], u = p.u + p.nx * side * POLE, v = p.v + p.nz * side * POLE, w = this.world(u, v), near = net.nearest(w.x, w.z);
        if (near && near[0] - near[2][4] < POLE - this.def.largura - 1.5) continue;
        if (inStand(u, v) || (v < bv1 + 4 && u > bu0 - 25 && u < pu1 + 5)) continue;
        if (used.some(q => Math.hypot(q[0] - u, q[1] - v) < 62)) continue;
        used.push([u, v]);
        const c = this.#cell(u, v), yaw = Math.atan2(p.u - u, p.v - v);
        c.solid.at(u, v, yaw).cyl(0, 0, 0, 0.35, 0.16, 19, '#8d949c', 7).box(0, 18.6, 0.2, 4.4, 1.9, 0.25, '#4b525b');
        for (const x of [-1.5, -0.5, 0.5, 1.5]) for (const y of [18.85, 19.7]) c.lamp.at(u, v, yaw).box(x, y, 0.42, 0.75, 0.6, 0.2, '#ffffff');
        this.map.addCircle([w.x, w.z, 0.45]);
        this.map.lamps?.add(w.x, 19.2, w.z, 62, LAMP.LED);
        break;
      }
    }
    this.poles = used;
  }

  // ------------------------------------------------------------------ entrada e paddock
  #entrance() {
    const u = 150, v = -296, c = this.#cell(u, v), B = c.solid.at(u, v);
    for (const x of [-9.5, 9.5]) {
      B.box(x, 0, 0, 1.6, 8.6, 1.6, WHITE).box(x, 0, 0, 2.2, 0.8, 2.2, DARK);
      const w = this.world(u + x, v);
      this.map.addCircle([w.x, w.z, 1.2]);
    }
    B.box(0, 6.2, 0, 22, 2.9, 0.9, DARK).box(0, 9.1, 0, 22, 0.25, 1.2, RED);
    c.signs.panel(u, 7.65, v - 0.48, 20.4, 2.55, Math.PI, this.rects.nome).panel(u, 7.65, v + 0.48, 13, 1.98, 0, this.rects.entrada);
  }

  #paddock() {
    const [u0, u1, v0, v1] = this.def.paddock, rand = seededRandom(733), y = FLOOR_Y;
    // carretas e tendas das equipes, em duas fileiras, com corredor no meio
    for (let k = 0, u = u0 + 14; u < u1 - 14; u += 24, k++) for (const v of [v0 + 12, v1 - 14]) {
      if (rand() < 0.15 || Math.abs(u - 150) < 24) continue;
      const c = this.#cell(u, v), color = SEATS[(k + (v > v0 + 20 ? 2 : 0)) % SEATS.length], B = c.solid.at(u, v);
      B.box(-5, y + 0.9, 0, 2.6, 3, 13, WHITE).box(-5, y + 1.6, 0, 2.64, 0.9, 13.04, color).box(-5, y + 0.4, 0, 2.2, 0.5, 12, '#2a2d33');
      for (const z of [-4.8, -3.6, 4.2]) B.box(-5, y, z, 2.6, 0.95, 0.95, '#1d1f23');
      for (const x of [-2.8, 5]) for (const z of [-4.5, 4.5]) B.box(x, y, z, 0.12, 2.8, 0.12, '#c3c7cc');
      B.box(1.1, y + 2.8, 0, 8.6, 0.15, 9.8, color).box(1.1, y, -4.4, 7.6, 2.8, 0.06, WHITE).box(3, y, -2.6, 2.4, 0.9, 0.9, '#7d848c');
      this.#solidBox(u - 6.4, u - 3.6, v - 6.5, v + 6.5);
      this.#solidBox(u - 2.8, u + 5, v - 4.7, v - 2.1);
    }
    // vagas do estacionamento do público
    const [p0, p1, q0, q1] = this.def.patio;
    for (let v = q0 + 8; v < q1 - 6; v += 17) for (let u = p0 + 8; u <= p1 - 8; u += 2.7) {
      const c = this.#cell(u, v).paint.at(u, v);
      c.quad([-0.05, y + 0.012, 5], [0.05, y + 0.012, 5], [0.05, y + 0.012, 0], [-0.05, y + 0.012, 0], WHITE);
    }
    for (const c of this.cells.values()) c.paint.at(0, 0), c.gravel.at(0, 0);
  }

  // ------------------------------------------------------------------ noite e mapa
  setNight(night) {
    lit.value = night ? 0.5 : 0;
    this.mat.lamp.emissiveIntensity = night ? 3.2 : 0.05;
    this.mat.glass.emissiveIntensity = night ? 0.45 : 0;
    this.mat.glow.visible = night;
  }

  /** Boxes, arquibancadas e paddock no minimapa e no mapa do GPS. */
  drawMap(g, P2) {
    const rect = (u0, u1, v0, v1, color) => {
      g.fillStyle = color, g.beginPath();
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], i) => { const w = this.world(u, v), [x, y] = P2(w.x, w.z); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath(), g.fill();
    };
    rect(-640, 640, -205, 340, '#4c7a42');
    rect(...this.def.paddock, '#8b8f96'), rect(...this.def.patio, '#767a81');
    rect(...this.def.boxes, '#e8e6df'), rect(...this.def.torre, '#d3222a');
    for (const A of this.def.arquibancadas) rect(A.u - A.w / 2, A.u + A.w / 2, A.v - STAND_D / 2, A.v + STAND_D / 2, '#2f63bb');
  }

  dispose() {
    for (const m of Object.values(this.mat || {})) m.dispose();
    this.texture?.dispose();
  }
}
