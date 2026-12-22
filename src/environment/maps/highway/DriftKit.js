import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, MeshBasicMaterial, Color, DoubleSide, AdditiveBlending, CanvasTexture, SRGBColorSpace, ClampToEdgeWrapping } from 'three';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { seeded } from './DriftLayout.js';

/**
 * Ferramentas de desenho da Ilha do Drift: materiais, malhas acumuladas (cor por vértice ou textura) e o atlas de placas.
 * Tudo é escrito no referencial do complexo (x = u, z = v; ver DriftLayout.js) e vira uma malha por material, então o
 * complexo inteiro cabe em poucas chamadas de desenho.
 *
 * Luz da noite: os refletores não são luzes de verdade (cada luz a mais pesaria em todos os pixels do mapa). Os
 * materiais daqui somam a própria cor × `lit` ao brilho; à noite só esse número muda (nada recompila).
 */
export const lit = { value: 0 };
/** Luz do céu para os materiais simples (Lambert não lê o mapa de ambiente da cena): público e bandeiras. */
export const sky = { value: 0.34 };

/** MeshStandardMaterial iluminado pelos refletores à noite; k: quanto ele recebe (a pista mais, o entorno menos). */
export function litMaterial(params, k = 1) {
  const m = new MeshStandardMaterial({ roughness: 0.85, ...params });
  m.onBeforeCompile = shader => patchLit(shader, k);
  m.customProgramCacheKey = () => 'drift-lit-' + k;
  return m;
}
export function patchLit(shader, k, ambient = false) {
  shader.uniforms.uLit = lit;
  if (ambient) shader.uniforms.uSky = sky;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform float uLit;${ambient ? ' uniform float uSky;' : ''}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * (uLit * ${k.toFixed(2)}${ambient ? ' + uSky' : ''});`);
}

const _c = new Color();
/** Malha com cor por vértice: caixas, prismas e cilindros num referencial local que se move com `at(u, v, rumo)`. */
export class ColorBuf {
  constructor() { this.p = [], this.c = [], this.i = []; this.at(0, 0, 0); }
  get count() { return this.p.length / 3; }
  /** Origem e rumo das próximas peças (x: à esquerda de quem olha para z; z: para a frente do rumo). */
  at(u, v, rot = 0, y = 0) { this.u = u, this.v = v, this.s = Math.sin(rot), this.k = Math.cos(rot), this.y = y; return this; }
  vert(x, y, z, color) {
    this.p.push(this.u + x * this.k + z * this.s, this.y + y, this.v - x * this.s + z * this.k);
    _c.set(color), this.c.push(_c.r, _c.g, _c.b);
    return this.count - 1;
  }
  /** Quadrilátero a-b-c-d (anti-horário visto de fora). */
  quad(a, b, c, d, color) {
    const n = this.count;
    for (const q of [a, b, c, d]) this.vert(q[0], q[1], q[2], color);
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
    return this;
  }
  tri(a, b, c, color) {
    const n = this.count;
    for (const q of [a, b, c]) this.vert(q[0], q[1], q[2], color);
    this.i.push(n, n + 1, n + 2);
    return this;
  }
  /** Caixa w × h × d com a base em y0, centrada em (x, z) e girada `ry` sobre ela mesma. */
  box(x, y0, z, w, h, d, color, ry = 0, bottom = false) {
    const s = Math.sin(ry), k = Math.cos(ry), hw = w / 2, hd = d / 2, P = (a, y, b) => [x + a * k + b * s, y, z - a * s + b * k], y1 = y0 + h;
    this.quad(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, hd), P(-hw, y1, hd), color);
    this.quad(P(hw, y0, -hd), P(-hw, y0, -hd), P(-hw, y1, -hd), P(hw, y1, -hd), color);
    this.quad(P(hw, y0, hd), P(hw, y0, -hd), P(hw, y1, -hd), P(hw, y1, hd), color);
    this.quad(P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, hd), P(-hw, y1, -hd), color);
    this.quad(P(-hw, y1, hd), P(hw, y1, hd), P(hw, y1, -hd), P(-hw, y1, -hd), color);
    if (bottom) this.quad(P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0, hd), P(-hw, y0, hd), color);
    return this;
  }
  /** Tronco de cone de pé. */
  cyl(x, y0, z, r0, r1, h, color, seg = 8, cap = true) {
    const R = (r, k, y) => { const t = k / seg * Math.PI * 2; return [x + Math.sin(t) * r, y, z + Math.cos(t) * r]; };
    for (let k = 0; k < seg; k++) {
      this.quad(R(r0, k, y0), R(r0, k + 1, y0), R(r1, k + 1, y0 + h), R(r1, k, y0 + h), color);
      if (cap && r1 > 0.02) this.tri([x, y0 + h, z], R(r1, k, y0 + h), R(r1, k + 1, y0 + h), color);
    }
    return this;
  }
  /** Barra (perfil quadrado) entre dois pontos quaisquer. */
  bar(a, b, t, color) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, f = d.map(q => q / l);
    const up = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]], rl = Math.hypot(...r) || 1;
    const R = r.map(q => q / rl * t / 2), U = [R[1] * f[2] - R[2] * f[1], R[2] * f[0] - R[0] * f[2], R[0] * f[1] - R[1] * f[0]];
    const P = (o, i, j) => [o[0] + R[0] * i + U[0] * j, o[1] + R[1] * i + U[1] * j, o[2] + R[2] * i + U[2] * j], S = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = S[k], [i1, j1] = S[(k + 1) % 4];
      this.quad(P(a, i0, j0), P(a, i1, j1), P(b, i1, j1), P(b, i0, j0), color);
    }
    return this;
  }
  /** Contorno [z, y] (anti-horário com z para a direita e y para cima) puxado de x0 a x1, com as tampas. */
  prism(x0, x1, outline, color, sideColor = color) {
    const n = outline.length;
    for (let k = 0; k < n; k++) {
      const [z0, y0] = outline[k], [z1, y1] = outline[(k + 1) % n];
      this.quad([x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [x0, y0, z0], Array.isArray(color) ? color[k] : color);
    }
    for (let k = 1; k < n - 1; k++) {
      const A = outline[0], B = outline[k], C = outline[k + 1];
      this.tri([x1, A[1], A[0]], [x1, C[1], C[0]], [x1, B[1], B[0]], sideColor), this.tri([x0, A[1], A[0]], [x0, B[1], B[0]], [x0, C[1], C[0]], sideColor);
    }
    return this;
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
  mesh(material, { cast = true, receive = true } = {}) {
    if (!this.i.length) return null;
    const m = new Mesh(this.geometry(), material);
    m.castShadow = cast, m.receiveShadow = receive;
    return m;
  }
}

/** Painéis com um pedaço do atlas (placas, faixas, letreiros), de pé ou deitados. */
export class PanelBuf {
  constructor() { this.p = [], this.uv = [], this.n = [], this.i = []; }
  get count() { return this.p.length / 3; }
  /** Painel w × h com o centro em (u, y, v), de frente para `yaw`; tilt: inclina o topo para trás. */
  panel(u, y, v, w, h, yaw, rect, tilt = 0) {
    const s = Math.sin(yaw), c = Math.cos(yaw), st = Math.sin(tilt), ct = Math.cos(tilt), n = this.count;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = i * w / 2, yy = j * h / 2 * ct, z = -j * h / 2 * st;
      this.p.push(u + x * c + z * s, y + yy, v - x * s + z * c);
      this.n.push(s * ct, st, c * ct);
      this.uv.push(i < 0 ? rect[0] : rect[2], j < 0 ? rect[1] : rect[3]);
    }
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
    return this;
  }
  /** Deitado no chão (y), lendo de quem olha para o rumo `rot`. */
  floor(u, y, v, w, h, rot, rect) {
    const s = Math.sin(rot), c = Math.cos(rot), n = this.count;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {   // direita de quem olha para rot = (-c, s)
      const x = i * w / 2, z = j * h / 2;
      this.p.push(u - x * c + z * s, y, v + x * s + z * c);
      this.n.push(0, 1, 0);
      this.uv.push(i < 0 ? rect[0] : rect[2], j < 0 ? rect[1] : rect[3]);
    }
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
    return this;
  }
  mesh(material, { cast = false, receive = true } = {}) {
    if (!this.i.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    const m = new Mesh(g, material);
    m.castShadow = cast, m.receiveShadow = receive;
    return m;
  }
}

/** Atlas de desenhos num canvas só (prateleiras): `add` devolve o retângulo de UV. */
export class Atlas {
  constructor(size = 2048) {
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.g = this.canvas.getContext('2d');
    this.x = this.y = this.row = 0;
    this.rects = {};
  }
  add(name, w, h, draw) {
    if (this.x + w > this.size) this.x = 0, this.y += this.row + 4, this.row = 0;
    const { g, x, y, size } = this;
    if (y + h > size) console.warn('Atlas do drift cheio:', name);
    g.save(), g.translate(x, y), g.beginPath(), g.rect(0, 0, w, h), g.clip(), draw(g, w, h), g.restore();
    this.x += w + 4, this.row = Math.max(this.row, h);
    return this.rects[name] = [(x + 1) / size, 1 - (y + h - 1) / size, (x + w - 1) / size, 1 - (y + 1) / size];
  }
  texture() {
    const t = new CanvasTexture(this.canvas);
    t.colorSpace = SRGBColorSpace, t.wrapS = t.wrapT = ClampToEdgeWrapping, t.anisotropy = 8;
    return t;
  }
}

/** Texto centralizado que encolhe até caber. */
export function fitText(g, text, x, y, maxW, size, font = '900 {}px "Arial Black", Arial, sans-serif') {
  do g.font = font.replace('{}', size); while (g.measureText(text).width > maxW && (size -= 2) > 8);
  g.textAlign = 'center', g.textBaseline = 'middle';
  g.fillText(text, x, y);
  return size;
}

export const BRAND = Object.freeze({ red: '#d8232a', dark: '#14161b', yellow: '#ffc91f', blue: '#1b4fa8', white: '#f5f5f2' });
/** Patrocinadores (inventados) das faixas do muro: [nome, fundo, letra]. */
const SPONSORS = [['PNEUS TRAÇÃO', '#ffc91f', '#14161b'], ['TURBO SERRA', '#d8232a', '#ffffff'], ['ÓLEO BRAVO', '#0e7a3c', '#ffffff'], ['POSTO MARÉ ALTA', '#1c3f7c', '#ffffff'],
  ['DRIFT GARAGE', '#14161b', '#ffc91f'], ['RÁDIO PIRAPORA', '#f5f5f2', '#d8232a'], ['FREIOS TITÃ', '#e8590c', '#ffffff'], ['ILHA DO DRIFT', '#d8232a', '#ffc91f']];

/** Logotipo do complexo (fumaça + letras) num retângulo. */
export function drawLogo(g, w, h, { bg = BRAND.dark, sub = 'COMPLEXO DE DRIFT' } = {}) {
  if (bg) {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, bg), grad.addColorStop(1, '#2a2e37');
    g.fillStyle = grad, g.fillRect(0, 0, w, h);
  }
  g.fillStyle = BRAND.red, g.beginPath(), g.moveTo(0, h * 0.78), g.lineTo(w, h * 0.7), g.lineTo(w, h * 0.76), g.lineTo(0, h * 0.84), g.fill();
  g.save(), g.translate(w / 2, h * (sub ? 0.38 : 0.45)), g.transform(1, 0, -0.18, 1, 0, 0);
  g.fillStyle = BRAND.white;
  fitText(g, 'ILHA DO DRIFT', 0, 0, w * 0.86, h * 0.44);
  g.restore();
  if (sub) g.fillStyle = BRAND.yellow, fitText(g, sub, w / 2, h * 0.9, w * 0.7, h * 0.13, 'bold {}px Arial, sans-serif');
}

function buildSigns() {
  const A = new Atlas(2048), R = {};
  const board = (name, w, h, bg, fg, lines, opts = {}) => {
    R[name] = A.add(name, w, h, (g) => {
      g.fillStyle = bg, g.fillRect(0, 0, w, h);
      if (opts.border) g.strokeStyle = opts.border, g.lineWidth = h * 0.05, g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
      g.fillStyle = fg;
      lines.forEach((t, i) => fitText(g, t, w / 2, h * (i + 0.5 + (lines.length > 1 ? (i ? -0.04 : 0.04) : 0.04)) / lines.length, w * 0.9, h * (opts.size ?? 0.62) / lines.length, opts.font));
    });
  };
  R.logo = A.add('logo', 1024, 256, (g, w, h) => drawLogo(g, w, h));
  R.logoWide = A.add('logoWide', 1000, 128, (g, w, h) => drawLogo(g, w, h, { sub: null }));
  SPONSORS.forEach(([t, bg, fg], i) => board('sp' + i, 500, 84, bg, fg, [t]));
  board('garage', 1024, 200, '#14161b', '#ffc91f', ['DRIFT GARAGE'], { size: 0.8 });
  board('garageSub', 1000, 84, '#d8232a', '#ffffff', ['PREPARAÇÃO · SUSPENSÃO · TURBO · RODAS'], { font: 'bold {}px Arial, sans-serif', size: 0.6 });
  for (const s of 'ABCDE') board('stand' + s, 250, 84, '#1b4fa8', '#ffffff', ['SETOR ' + s]);
  for (const [k, t] of [['acesso', 'ACESSO'], ['pista', '↑ PISTA'], ['oficina', 'OFICINA →'], ['estac', '← ESTACIONAMENTO'], ['praca', 'PRAÇA · ARQUIBANCADAS'], ['saida', 'SAÍDA ↓'], ['equipes', 'EQUIPES'], ['servico', 'ACESSO DE SERVIÇO'], ['wc', 'SANITÁRIOS'], ['controle', 'DIREÇÃO DE PROVA'], ['largada', 'LARGADA']]) {
    board(k, 380, 84, k === 'largada' ? '#f5f5f2' : '#0b6a39', k === 'largada' ? '#14161b' : '#ffffff', [t], { border: k === 'largada' ? null : '#ffffff', size: 0.5, font: 'bold {}px Arial, sans-serif' });
  }
  for (const [k, t, bg] of [['ft0', 'BURGER BOX', '#8e1f1a'], ['ft1', 'PASTEL & CALDO DE CANA', '#12543c'], ['ft2', 'AÇAÍ DA ILHA', '#5a1d73']]) board(k, 380, 84, bg, '#fff3c9', [t]);
  board('regras', 250, 170, '#f5f5f2', '#14161b', ['CAPACETE E CINTO', 'RESPEITE A SINALIZAÇÃO', 'BOA PISTA!'], { font: 'bold {}px Arial, sans-serif', size: 0.7, border: '#d8232a' });
  for (const n of ['1', '2', '3', '4']) board('zona' + n, 160, 84, '#ffc91f', '#14161b', ['ZONA ' + n]);
  R.checker = A.add('checker', 256, 64, (g, w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) g.fillStyle = (i + j) % 2 ? '#111' : '#f5f5f2', g.fillRect(i * w / 16, j * h / 4, w / 16, h / 4); });
  R.solidDark = A.add('solidDark', 16, 16, (g, w, h) => { g.fillStyle = '#14161b', g.fillRect(0, 0, w, h); });
  return { texture: A.texture(), rects: R };
}

/** Pinturas do chão (com transparência): zonas, setas, símbolo de vaga, letreiro gigante do miolo. */
function buildDecals() {
  const A = new Atlas(1024), R = {};
  const text = (name, w, h, t, color, skew = 0) => { R[name] = A.add(name, w, h, g => { g.fillStyle = color, g.save(), g.translate(w / 2, h / 2), g.transform(1, 0, skew, 1, 0, 0), fitText(g, t, 0, h * 0.04, w * 0.92, h * 0.86), g.restore(); }); };
  text('ilha', 1000, 190, 'ILHA DO DRIFT', '#f2f2ec', -0.2);
  for (const n of ['1', '2', '3', '4']) text('zona' + n, 330, 110, 'ZONA ' + n, '#ffd23f');
  text('donut', 330, 110, '360°', '#f2f2ec');
  R.arrow = A.add('arrow', 90, 220, (g, w, h) => { g.fillStyle = '#f2f2ec', g.fillRect(w * 0.4, h * 0.3, w * 0.2, h * 0.7), g.beginPath(), g.moveTo(w / 2, 0), g.lineTo(w * 0.95, h * 0.36), g.lineTo(w * 0.05, h * 0.36), g.fill(); });
  R.hatch = A.add('hatch', 256, 200, (g, w, h) => { g.strokeStyle = '#ffd23f', g.lineWidth = 9; for (let k = -4; k < 12; k++) g.beginPath(), g.moveTo(k * 34, h), g.lineTo(k * 34 + h * 0.8, 0), g.stroke(); g.lineWidth = 12, g.strokeRect(6, 6, w - 12, h - 12); });
  R.cadeirante = A.add('cadeirante', 128, 128, (g, w, h) => { g.fillStyle = '#1d5fc0', g.fillRect(0, 0, w, h), g.strokeStyle = g.fillStyle = '#fff', g.lineWidth = 9, g.beginPath(), g.arc(56, 78, 28, 0.2, 4.4), g.stroke(), g.beginPath(), g.arc(52, 24, 10, 0, 7), g.fill(), g.beginPath(), g.moveTo(54, 38), g.lineTo(58, 68), g.lineTo(84, 68), g.lineTo(98, 98), g.stroke(); });
  return { texture: A.texture(), rects: R };
}

/** Todos os materiais e texturas do complexo (uma vez por mapa). */
export function createDriftMaterials(hw) {
  const off = n => ({ polygonOffset: true, polygonOffsetFactor: n, polygonOffsetUnits: n });
  const rand = seeded(91), base = '#45474c';
  // pista: x atravessa a pista, y corre por 40 m; borracha acumulada nas linhas de drift, emendas e remendos
  const track = createCanvasTexture(1024, 1024, (g, w, h) => {
    noiseFill(g, w, h, base, 42000, 0.085);
    for (const [c, s, a] of [[0.24, 0.13, 0.2], [0.66, 0.16, 0.24], [0.86, 0.06, 0.16]]) {
      const gr = g.createLinearGradient((c - s) * w, 0, (c + s) * w, 0);
      gr.addColorStop(0, 'rgba(14,14,17,0)'), gr.addColorStop(0.5, `rgba(14,14,17,${a})`), gr.addColorStop(1, 'rgba(14,14,17,0)');
      g.fillStyle = gr, g.fillRect(0, 0, w, h);
    }
    for (let k = 0; k < 46; k++) {                                       // riscos finos, emendando em cima e embaixo
      const x = (0.12 + rand() * 0.8) * w, y = rand() * h, len = (0.25 + rand() * 0.6) * h, dx = (rand() - 0.5) * 70, a = 0.1 + rand() * 0.22;
      g.strokeStyle = `rgba(12,12,14,${a})`, g.lineWidth = 5 + rand() * 6;
      for (const o of [0, -h]) for (const p of [0, 50]) g.beginPath(), g.moveTo(x + p, y + o), g.quadraticCurveTo(x + p + dx * 0.2, y + o + len / 2, x + p + dx, y + o + len), g.stroke();
    }
    g.strokeStyle = 'rgba(20,20,22,.35)', g.lineWidth = 2, g.beginPath(), g.moveTo(w / 2, 0), g.lineTo(w / 2, h), g.stroke();
    for (let k = 0; k < 7; k++) g.fillStyle = `rgba(${k % 2 ? '96,98,102' : '52,54,58'},.22)`, g.fillRect(rand() * w * 0.9, rand() * h * 0.9, 40 + rand() * 90, 60 + rand() * 90);
  });
  const plain = createCanvasTexture(512, 512, (g, w, h) => noiseFill(g, w, h, base, 16000, 0.09));
  const street = createCanvasTexture(512, 512, (g, w, h) => {
    noiseFill(g, w, h, '#54565b', 16000, 0.1);
    g.strokeStyle = 'rgba(25,25,28,.4)', g.lineWidth = 2;
    for (let k = 0; k < 5; k++) { let x = rand() * w, y = rand() * h; g.beginPath(), g.moveTo(x, y); for (let j = 0; j < 7; j++) g.lineTo(x += (rand() - 0.5) * 60, y += rand() * 30); g.stroke(); }
  });
  const escape = createCanvasTexture(256, 512, (g, w, h) => {
    noiseFill(g, w, h, '#6b6e75', 9000, 0.09);
    g.fillStyle = 'rgba(38,92,176,.62)';
    for (let k = -1; k < 5; k++) g.beginPath(), g.moveTo(0, k * 128), g.lineTo(w, k * 128 + 64), g.lineTo(w, k * 128 + 104), g.lineTo(0, k * 128 + 40), g.fill();
    g.fillStyle = 'rgba(240,240,236,.7)', g.fillRect(w - 10, 0, 10, h);
    for (let k = 0; k < 2600; k++) g.fillStyle = `rgba(80,82,88,${rand() * 0.5})`, g.fillRect(rand() * w, rand() * h, 3, 3);
  });
  const gravel = createCanvasTexture(256, 256, (g, w, h) => { noiseFill(g, w, h, '#b9a57e', 9000, 0.16); });
  const kerb = createCanvasTexture(32, 128, (g, w, h) => { g.fillStyle = '#c9232a', g.fillRect(0, 0, w, h / 2), g.fillStyle = '#efeee8', g.fillRect(0, h / 2, w, h / 2); for (let k = 0; k < 260; k++) g.fillStyle = 'rgba(30,30,32,.22)', g.fillRect(rand() * w, rand() * h, 2, 5); });
  const grass = createCanvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#56813f', g.fillRect(0, 0, w, h);
    for (let k = 0; k < 26; k++) {                                       // manchas que emendam nas bordas
      const x = rand() * w, y = rand() * h, r = 60 + rand() * 90, c = rand() < 0.5 ? '112,140,74' : '64,104,50';
      for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        gr.addColorStop(0, `rgba(${c},.28)`), gr.addColorStop(1, `rgba(${c},0)`), g.fillStyle = gr, g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
    for (let k = 0; k < 9000; k++) g.fillStyle = `hsla(${80 + rand() * 30},${28 + rand() * 18}%,${26 + rand() * 20}%,.7)`, g.fillRect(rand() * w, rand() * h, 2, 2 + rand() * 3);
  });
  const pavers = createCanvasTexture(512, 512, (g, w, h) => {
    noiseFill(g, w, h, '#a9a498', 9000, 0.09);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 8; j++) g.fillStyle = `rgba(${rand() < 0.5 ? '120,96,84' : '190,186,176'},${rand() * 0.3})`, g.fillRect(j * 64 + (i % 2) * 32, i * 32, 62, 30);
    g.strokeStyle = 'rgba(70,64,56,.45)', g.lineWidth = 2;
    for (let i = 0; i <= 16; i++) { g.beginPath(), g.moveTo(0, i * 32), g.lineTo(w, i * 32), g.stroke(); for (let j = 0; j < 8; j++) { const x = j * 64 + (i % 2) * 32; g.beginPath(), g.moveTo(x, i * 32), g.lineTo(x, i * 32 + 32), g.stroke(); } }
  });
  const mesh = createCanvasTexture(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h), g.strokeStyle = 'rgba(205,210,216,.95)', g.lineWidth = 4, g.beginPath(), g.moveTo(0, 0), g.lineTo(w, h), g.moveTo(w, 0), g.lineTo(0, h), g.stroke(); });
  // assentos vistos de longe: cada um é um retângulo colorido com uma folga (x: 8 assentos)
  const seats = createCanvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#3a3d44', g.fillRect(0, 0, w, h);
    const colors = ['#1f55b5', '#1f55b5', '#1f55b5', '#e9e9e4', '#1f55b5', '#ffc91f', '#1f55b5', '#1a4796'];
    colors.forEach((c, i) => { g.fillStyle = c, g.fillRect(i * 32 + 3, 4, 26, h - 8), g.fillStyle = 'rgba(255,255,255,.14)', g.fillRect(i * 32 + 3, 4, 26, 8); });
  });
  const tires = createCanvasTexture(64, 128, (g, w, h) => { g.fillStyle = '#16171a', g.fillRect(0, 0, w, h); for (let k = 0; k < 4; k++) g.fillStyle = '#050506', g.fillRect(0, k * 32, w, 5), g.fillStyle = 'rgba(255,255,255,.07)', g.fillRect(0, k * 32 + 12, w, 5); for (const k of [0, 2]) g.fillStyle = '#d9d9d6', g.fillRect(0, k * 32 + 6, w, 25), g.fillStyle = 'rgba(20,20,22,.35)', g.fillRect(0, k * 32 + 16, w, 3); });   // dois pneus de cada pilha são pintados (a cor vem da instância)
  const glow = createCanvasTexture(128, 128, (g, w, h) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'), r.addColorStop(0.4, 'rgba(255,255,255,.35)'), r.addColorStop(1, 'rgba(255,255,255,0)'), g.fillStyle = r, g.fillRect(0, 0, w, h); });
  const signs = buildSigns(), decals = buildDecals();
  const mat = {
    grass: litMaterial({ map: grass, roughness: 1 }, 0.55),
    beds: litMaterial({ map: grass, roughness: 1, ...off(-2.5) }, 0.55),
    track: litMaterial({ map: track, roughness: 0.86, ...off(-2) }),
    plain: litMaterial({ map: plain, roughness: 0.88, ...off(-2) }),
    street: litMaterial({ map: street, roughness: 0.92, ...off(-1.5) }, 0.55),
    escape: litMaterial({ map: escape, roughness: 0.9, ...off(-2) }),
    gravel: litMaterial({ map: gravel, roughness: 1, ...off(-1) }, 0.8),
    pavers: litMaterial({ map: pavers, roughness: 0.93, ...off(-1) }, 0.6),
    kerb: litMaterial({ map: kerb, roughness: 0.7, ...off(-4) }),
    paint: litMaterial({ color: 0xf0efe8, roughness: 0.65, ...off(-4) }),
    yellow: litMaterial({ color: 0xf2c31b, roughness: 0.65, ...off(-4) }),
    marks: new MeshBasicMaterial({ color: 0x0b0b0d, vertexColors: true, transparent: true, depthWrite: false, ...off(-3) }),
    solid: litMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 }, 0.8),
    soft: litMaterial({ vertexColors: true, roughness: 0.9, side: DoubleSide }, 0.8),
    steel: litMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5 }, 0.8),
    concrete: hw.mat.concrete,
    seats: litMaterial({ map: seats, roughness: 0.6, side: DoubleSide }, 0.9),
    mesh: litMaterial({ map: mesh, transparent: true, side: DoubleSide, forceSinglePass: true, depthWrite: false, roughness: 0.6 }, 0.8),
    tires: litMaterial({ map: tires, roughness: 0.95 }, 1.2),
    signs: new MeshStandardMaterial({ map: signs.texture, emissive: 0xffffff, emissiveMap: signs.texture, emissiveIntensity: 0, roughness: 0.5 }),
    decals: litMaterial({ map: decals.texture, transparent: true, depthWrite: false, roughness: 0.8, ...off(-4) }),
    glass: new MeshStandardMaterial({ color: 0x29404f, roughness: 0.08, metalness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 0 }),
    lamp: new MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf2ff, emissiveIntensity: 0.12, roughness: 0.3 }),
    flood: new MeshBasicMaterial({ color: 0xdfeaff, map: glow, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, ...off(-6) }),
    halo: new MeshBasicMaterial({ color: 0xdce8ff, map: glow, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide, forceSinglePass: true }),
    terrain: hw.mat.terrain,
  };
  mat.flood.visible = mat.halo.visible = false;
  /** Noite: refletores (lit), placas, janelas, lâmpadas e brilhos. */
  const setNight = night => {
    lit.value = night ? 0.62 : 0, sky.value = night ? 0.03 : 0.34;
    mat.signs.emissiveIntensity = night ? 0.62 : 0;
    mat.glass.emissiveIntensity = night ? 0.5 : 0;
    mat.lamp.emissiveIntensity = night ? 4 : 0.12;
    mat.flood.visible = mat.halo.visible = night;
  };
  return { mat, signs: signs.rects, decals: decals.rects, sponsors: SPONSORS.length, setNight, glow };
}
