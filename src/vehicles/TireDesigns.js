import { BufferAttribute, BufferGeometry, CanvasTexture, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { setLods } from './GeometryLods.js';

/**
 * Modelos de pneu de corrida (só o desenho: nada aqui chega à física). Cada um é um perfil próprio (flanco, ombro, sulcos
 * de verdade ao redor) e uma textura feita na hora com as letras, as marcas da borracha e o desenho da banda. As marcas são
 * inventadas.
 *
 * O pneu é construído na medida do que ele substitui (raio, largura e assento no aro: WheelSwap.js), então serve em qualquer roda.
 * A textura tem o flanco desenrolado em cima e a banda embaixo: a letra é desenhada reta e a malha a curva com o pneu. A mesma
 * faixa vale para os dois flancos, cada um lido por fora.
 */
const W = 2048, H = 512, HALF = H / 2, TAU = Math.PI * 2;
const SEGMENTS = 72, TREAD_START = 0.62;      // fração do quarto de curva do ombro em que o flanco vira banda
const FONT = '"Arial Black", "Roboto Black", Impact, "Segoe UI Black", sans-serif', SMALL = 'Arial, Roboto, sans-serif';

/**
 * tread: meia largura plana da banda (relativa à do pneu); square: quão quadrado é o ombro; crown: queda da banda até o ombro (m);
 * belly: altura do ponto mais largo do flanco; lip: friso que protege o aro (m); grooves: sulcos ao redor [posição, largura, fundo (m)].
 */
export const TIRE_DESIGNS = Object.freeze({
  slick: { tread: 0.9, square: 3.4, crown: 0.0015, belly: 0.5, lip: 0, grooves: [], draw: drawSlick },
  semi_slick: { tread: 0.85, square: 2.8, crown: 0.0025, belly: 0.46, lip: 0.001, grooves: [[-0.3, 0.011, 0.005], [0.3, 0.011, 0.005]], draw: drawSemiSlick },
  drift: { tread: 0.83, square: 2.5, crown: 0.003, belly: 0.3, lip: 0.0045, grooves: [[-0.46, 0.009, 0.006], [0, 0.007, 0.006], [0.46, 0.009, 0.006]], draw: drawDrift },
  street: { tread: 0.76, square: 2.05, crown: 0.0045, belly: 0.5, lip: 0.002, grooves: [[-0.62, 0.007, 0.007], [-0.2, 0.01, 0.007], [0.2, 0.01, 0.007], [0.62, 0.007, 0.007]], draw: drawStreet },
  custom: { tread: 0.84, square: 2.6, crown: 0.0025, belly: 0.4, lip: 0.003, grooves: [[-0.12, 0.013, 0.006], [0.5, 0.008, 0.006]], draw: drawCustom },
});

export const isTire = id => Object.hasOwn(TIRE_DESIGNS, id ?? '');

// ------------------------------------------------------------------ malha

/** Meio perfil + banda + meio perfil: [{ x, r, v }], do assento de fora (+x) ao de dentro; v é a linha da textura (0 em cima). */
function profile(design, { radius: R, bead, seat, half }) {
  const S = R - bead, xt = half * design.tread, top = R - design.crown, rb = bead + S * design.belly;
  const side = [{ x: seat - 0.03, r: bead - 0.002 }, { x: seat - 0.004, r: bead + 0.001 }, { x: seat, r: bead + 0.003 }];
  if (design.lip) side.push({ x: seat + design.lip + 0.002, r: bead + 0.004 }, { x: seat + design.lip + 0.002, r: bead + 0.009 }, { x: seat + 0.003, r: bead + 0.013 });
  const from = side[side.length - 1];
  for (let i = 1; i <= 5; i++) {
    const a = i / 5 * Math.PI / 2;
    side.push({ x: from.x + (half - from.x) * Math.sin(a), r: from.r + (rb - from.r) * (1 - Math.cos(a)) });
  }
  const shoulder = [], STEPS = 9;
  for (let i = 1; i <= STEPS; i++) {
    const a = i / STEPS * Math.PI / 2, p = { x: xt + (half - xt) * Math.cos(a) ** (2 / design.square), r: rb + (top - rb) * Math.sin(a) ** (2 / design.square) };
    if (i / STEPS <= TREAD_START) side.push(p);
    else shoulder.push(p);
  }
  shoulder.unshift({ ...side[side.length - 1] });
  // linhas da textura pelo comprimento do perfil, sem contar os sulcos
  let length = 0;
  side.forEach((p, i) => { p.s = length += i ? Math.hypot(p.x - side[i - 1].x, p.r - side[i - 1].r) : 0; });
  for (const p of side) p.v = HALF - 5 - p.s / length * (HALF - 10);
  length = 0;
  shoulder.forEach((p, i) => { p.s = length += i ? Math.hypot(p.x - shoulder[i - 1].x, p.r - shoulder[i - 1].r) : 0; });
  const total = 2 * (length + xt), row = s => HALF + 5 + s / total * (HALF - 10);
  for (const p of shoulder) p.v = row(p.s);
  const crown = x => R - design.crown * (x / xt) ** 2, at = (x, depth = 0) => ({ x, r: crown(x) - depth, v: row(length + xt - x) });
  const middle = [];
  for (let i = 1; i < 8; i++) {
    const x = xt * (1 - i / 4);
    if (!design.grooves.some(([p, w]) => Math.abs(p * xt - x) < w / 2 + 0.002)) middle.push([at(x)]);
  }
  for (const [p, w, d] of design.grooves) middle.push([at(p * xt + w / 2), at(p * xt + w * 0.32, d), at(p * xt - w * 0.32, d), at(p * xt - w / 2)]);
  middle.sort((a, b) => b[0].x - a[0].x);
  const mirror = (list, v) => [...list].reverse().map(p => ({ x: -p.x, r: p.r, v: v(p) }));
  return [side, [...shoulder, ...middle.flat(), ...mirror(shoulder, p => row(total - p.s))], mirror(side, p => p.v)];
}

const CREASE = Math.cos(0.6);

/** Vértices do perfil com normal: nas quinas (sulcos, friso) o ponto se repete, com a normal de cada lado. */
function rows(points, sign) {
  const n = points.slice(1).map((p, i) => {
    const q = points[i], dx = p.x - q.x, dr = p.r - q.r, l = Math.hypot(dx, dr) || 1;
    return [dr / l, -dx / l];
  });
  const out = [], strips = [];
  points.forEach((p, i) => {
    const a = n[i - 1], b = n[i], row = m => out.push({ ...p, n: m, sign }) - 1;
    if (a && b && a[0] * b[0] + a[1] * b[1] < CREASE) { strips.push([row(a), 'end']); strips.push([row(b), 'start']); return; }
    const m = a && b ? [a[0] + b[0], a[1] + b[1]] : a || b, l = Math.hypot(...m);
    strips.push([row([m[0] / l, m[1] / l]), 'both']);
  });
  return { out, strips };
}

const geometries = new Map();

/**
 * Malha do pneu centrada na origem, com o eixo em x.
 * @param fit { radius (de fora), bead (onde o flanco some no aro), seat (meia largura nesse ponto), half (meia largura) } em metros
 */
export function tireGeometry(id, fit) {
  const key = [id, ...['radius', 'bead', 'seat', 'half'].map(k => Math.round(fit[k] * 1e4))].join();
  if (geometries.has(key)) return geometries.get(key);
  const all = [], bands = [];
  profile(TIRE_DESIGNS[id], fit).forEach((points, part) => {
    const { out, strips } = rows(points, part === 2 ? 1 : -1), base = all.length;
    all.push(...out);
    for (let i = 1; i < strips.length; i++) if (strips[i][1] !== 'start') bands.push([base + strips[i - 1][0], base + strips[i][0]]);
  });
  const C = SEGMENTS + 1, count = all.length * C, position = new Float32Array(count * 3), normal = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  all.forEach(({ x, r, v, n, sign }, j) => {
    for (let k = 0; k < C; k++) {
      const a = k / SEGMENTS * TAU, c = Math.cos(a), s = Math.sin(a), i = j * C + k;
      position.set([x, r * c, r * s], i * 3);
      normal.set([n[0], n[1] * c, n[1] * s], i * 3);
      uv.set([sign * k / SEGMENTS, 1 - v / H], i * 2);      // visto de fora, o texto corre no sentido do relógio nos dois flancos
    }
  });
  const index = step => {
    const out = new (count < 65536 ? Uint16Array : Uint32Array)(bands.length * SEGMENTS / step * 6);
    let n = 0;
    for (const [a, b] of bands) for (let k = 0; k < SEGMENTS; k += step) {
      const p = a * C + k, q = b * C + k;
      out.set([p, q, p + step, q, q + step, p + step], n), n += 6;
    }
    return out;
  };
  const geometry = new BufferGeometry(), full = index(1), half = index(2), far = index(4);
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex(new BufferAttribute(full, 1));
  setLods(geometry, [full, full, half, far, far]);     // LOD_ERRORS: 0,3, 0,7, 3, 12 e 30 mm
  geometries.set(key, geometry);
  return geometry;
}

// ------------------------------------------------------------------ textura

const STEP = 1.16, skins = new Map();   // modelo + proporção -> { map, normalMap, users }

/** Quanto a letra estreita na textura para sair com a proporção certa neste pneu (em degraus: pneus parecidos dividem a textura). */
function letterScale({ radius, bead }) {
  const k = (radius - bead) / HALF / (Math.PI * (radius + bead) / W);
  return STEP ** Math.round(Math.log(k) / Math.log(STEP));
}

/** Material do pneu. Sem canvas (testes), só a cor. Devolva com releaseTire quando a roda sair do carro. */
export function tireMaterial(id, fit) {
  const material = new MeshStandardMaterial({ name: 'Pneu_' + id, color: 0xffffff, roughness: 0.9, metalness: 0 });
  if (typeof document === 'undefined') return material.color.setHex(0x1c1c1d), material;
  const scale = letterScale(fit), key = id + scale.toFixed(3);
  if (!skins.has(key)) skins.set(key, { ...paintSkin(id, scale), users: 0 });
  const skin = skins.get(key);
  skin.users++;
  material.map = skin.map, material.normalMap = skin.normalMap;
  material.userData.tireSkin = key;
  return material;
}

/** A última roda com esta textura saiu: ela deixa a placa de vídeo (e volta sozinha se for usada de novo). */
export function releaseTire(material) {
  const skin = skins.get(material.userData.tireSkin);
  delete material.userData.tireSkin;
  if (skin && --skin.users === 0) skin.map.dispose(), skin.normalMap.dispose();
}

function paintSkin(id, scale) {
  const canvas = () => Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
  const color = canvas(), relief = canvas(), pen = new Pen(color, relief, scale);
  color.fillStyle = '#1b1b1c', color.fillRect(0, 0, W, H);
  relief.fillStyle = 'rgb(128,128,128)', relief.fillRect(0, 0, W, H);
  // anéis finos do molde junto ao aro e ao ombro
  for (const y of [HALF - 14, HALF - 20, HALF - 26, 10, 15, 20]) pen.ring(y, 1.6, 22);
  TIRE_DESIGNS[id].draw(pen);
  grain(color);
  const wrap = t => Object.assign(t, { wrapS: RepeatWrapping, anisotropy: 8 });
  const map = wrap(new CanvasTexture(color.canvas)), normalMap = wrap(new CanvasTexture(normals(relief)));
  map.colorSpace = SRGBColorSpace;
  return { map, normalMap };
}

/** Borracha de verdade não tem um tom só: ruído fino e manchas largas, sem emenda. */
function grain(ctx) {
  const image = ctx.getImageData(0, 0, W, H), d = image.data;
  let seed = 7;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    seed = seed * 1664525 + 1013904223 >>> 0;
    const a = x / W * TAU, k = 1 + (seed / 2 ** 32 - 0.5) * 0.16 + 0.05 * Math.sin(a * 3 + y * 0.03) + 0.04 * Math.sin(a * 11 - y * 0.05), i = (y * W + x) * 4;
    d[i] *= k, d[i + 1] *= k, d[i + 2] *= k;
  }
  ctx.putImageData(image, 0, 0);
}

function normals(relief) {
  const source = relief.getImageData(0, 0, W, H).data, image = relief.createImageData(W, H), d = image.data;
  const at = (x, y) => source[(Math.max(0, Math.min(H - 1, y)) * W + (x + W) % W) * 4];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) / 64, ny = (at(x, y + 1) - at(x, y - 1)) / 64, l = Math.hypot(nx, ny, 1), i = (y * W + x) * 4;
    d[i] = (nx / l * 0.5 + 0.5) * 255, d[i + 1] = (ny / l * 0.5 + 0.5) * 255, d[i + 2] = (1 / l * 0.5 + 0.5) * 255, d[i + 3] = 255;
  }
  relief.putImageData(image, 0, 0);
  return relief.canvas;
}

/** Desenha ao mesmo tempo a cor e o relevo; x é a fração da volta (0..1) e y a linha da textura. */
class Pen {
  constructor(color, relief, scale) {
    this.color = color;
    this.relief = relief;
    this.scale = scale;
  }

  /** Repete o desenho nas duas pontas: a volta não tem emenda. */
  #both(x, reach, draw) {
    for (const shift of [0, -W, W]) if (x * W + shift + reach > 0 && x * W + shift - reach < W) draw(x * W + shift);
  }

  ring(y, height, up, paint = null) {
    this.relief.fillStyle = shade(up), this.relief.fillRect(0, y - height / 2, W, height);
    if (paint) this.color.fillStyle = paint, this.color.fillRect(0, y - height / 2, W, height);
  }

  /**
   * Texto em relevo com a proporção certa no pneu. arc: maior fração da volta que ele ocupa (só estreita se passar).
   * paint: cor da borracha da letra (null: só relevo); outline: letra vazada.
   */
  text(string, x, y, size, { paint = null, up = 46, arc = 0.24, slant = 0, small = false, outline = 0, spacing = 0 } = {}) {
    const font = `${small ? 700 : 900} ${size}px ${small ? SMALL : FONT}`;
    for (const ctx of [this.color, this.relief]) {
      const tint = ctx === this.color ? paint : shade(up);
      if (!tint) continue;
      ctx.font = font, ctx.textAlign = 'center', ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) ctx.letterSpacing = spacing + 'px';
      const width = ctx.measureText(string).width * this.scale, fit = this.scale * Math.min(1, arc * W / width);
      this.#both(x, width, px => {
        ctx.save();
        ctx.translate(px, y), ctx.scale(fit, 1), ctx.transform(1, 0, -slant, 1, 0, 0);
        ctx.fillStyle = ctx.strokeStyle = tint, ctx.lineWidth = outline, ctx.lineJoin = 'round';
        if (outline) ctx.strokeText(string, 0, 0);
        else ctx.fillText(string, 0, 0);
        ctx.restore();
      });
    }
  }

  /** Polígono; pontos [dx, y] com dx em alturas de textura (proporção certa no flanco) a partir de x. */
  shape(x, points, { paint = null, up = 0 } = {}, scale = this.scale) {
    const reach = Math.max(...points.map(p => Math.abs(p[0]))) * scale + 2;
    for (const ctx of [this.color, this.relief]) {
      const tint = ctx === this.color ? paint : up && shade(up);
      if (!tint) continue;
      ctx.fillStyle = tint;
      this.#both(x, reach, px => {
        ctx.beginPath();
        points.forEach(([dx, y], i) => ctx[i ? 'lineTo' : 'moveTo'](px + dx * scale, y));
        ctx.fill();
      });
    }
  }

  /** Fundo escuro dos sulcos ao redor, na linha em que a malha tem cada um. */
  grooves(id) {
    const { grooves, tread } = TIRE_DESIGNS[id];
    for (const [p, w] of grooves) this.color.fillStyle = '#0a0a0a', this.color.fillRect(0, line(p * tread) - w * 420, W, w * 840);
  }

  /** Corte na banda repetido `count` vezes: pontos [dx (passo), p (-1..1 na largura)]. */
  cuts(count, points, { up = -90, paint = '#0c0c0c', offset = 0 } = {}) {
    const pitch = W / count;
    for (let i = 0; i < count; i++) this.shape((i + offset) / count, points.map(([dx, p]) => [dx * pitch, line(p)]), { paint, up }, 1);
  }

  /** Dizeres do molde: medida, pressão, origem. */
  mould(lines, y, size = 13) {
    lines.forEach((l, i) => this.text(l, (i + 0.5) / lines.length, y, size, { small: true, up: 60, paint: '#2d2d2e', arc: 0.9 / lines.length, spacing: 1 }));
  }
}

const shade = up => { const v = Math.max(0, Math.min(255, 128 + up)); return `rgb(${v},${v},${v})`; };
const line = p => HALF + 5 + (1 - p) / 2 * (HALF - 10);                    // posição na largura da banda (+1 fora) -> linha da textura
const WHITE = '#d9d7cf', TREAD = '#222223';
const band = (pen, tint = TREAD) => { pen.color.fillStyle = tint, pen.color.fillRect(0, HALF, W, HALF); };

/** Slick de circuito: banda lisa com furos de medir desgaste e arrasto; marca grande e branca, faixa do composto. */
function drawSlick(pen) {
  band(pen, '#262626');
  for (let i = 0; i < 260; i++) {        // riscos do uso, no sentido do giro
    const y = HALF + 8 + (i * 97 % 240), x = (i * 0.61803) % 1, l = 40 + i * 37 % 160;
    pen.shape(x, [[-l, y], [l, y], [l * 0.7, y + 1.6]], { paint: i % 3 ? '#1d1d1e' : '#2f2f30', up: i % 3 ? -9 : 6 }, 1);
  }
  for (const p of [-0.62, -0.2, 0.2, 0.62]) pen.cuts(12, [[-0.02, p], [0, p + 0.018], [0.02, p], [0, p - 0.018]], { up: -110, offset: p > 0 ? 0 : 0.5 });
  pen.ring(34, 5, 18, '#c9a80c');
  for (const x of [0, 0.5]) pen.text('VORTAK', x, 116, 118, { paint: WHITE, arc: 0.3 });
  for (const x of [0.25, 0.75]) {
    pen.text('GP-S', x, 98, 74, { paint: WHITE, arc: 0.14, slant: 0.2 });
    pen.text('RACING SLICK', x, 156, 25, { paint: '#c9a80c', arc: 0.16, spacing: 2 });
  }
  pen.mould(['FOR RACING USE ONLY', 'COMPOUND S3 SOFT', 'NOT FOR HIGHWAY USE', 'VORTAK COMPETITION'], 204);
}

/** Semi-slick de track day: dois sulcos, cortes curtos em V no ombro; letra vazada amarela. */
function drawSemiSlick(pen) {
  band(pen);
  pen.grooves('semi_slick');
  pen.cuts(30, [[-0.3, 0.98], [0.02, 0.5], [0.12, 0.5], [-0.12, 0.98]]);
  pen.cuts(30, [[-0.3, -0.98], [0.02, -0.5], [0.12, -0.5], [-0.12, -0.98]], { offset: 0.5 });
  pen.cuts(15, [[-0.16, 0.12], [0.16, -0.12], [0.2, -0.12], [-0.12, 0.12]], { up: -50, paint: '#141414' });
  const yellow = '#d8b21a';
  for (const x of [0, 0.5]) {
    pen.text('TANGENTE', x, 108, 92, { paint: yellow, arc: 0.32, slant: 0.22, outline: 6, spacing: 8 });
    pen.shape(x, [[-300, 166], [300, 166], [292, 174], [-308, 174]], { paint: yellow, up: 30 });
  }
  for (const x of [0.25, 0.75]) {
    pen.text('R2', x, 104, 104, { paint: WHITE, arc: 0.1, slant: 0.22 });
    pen.text('SEMI-SLICK', x, 172, 24, { up: 70, paint: '#2b2b2c', arc: 0.15, spacing: 3 });
  }
  pen.mould(['TRACK DAY RADIAL', 'TREADWEAR 100  TRACTION AA', 'TUBELESS', 'ROTATION >>>'], 206);
}

/** Pneu de drift: friso que protege o aro, dentes no ombro, blocos grandes em flecha; marca vermelha entre faixas. */
function drawDrift(pen) {
  band(pen);
  pen.grooves('drift');
  for (const s of [1, -1]) {
    pen.cuts(26, [[-0.42, 0.98 * s], [0.06, 0.46 * s], [0.22, 0.46 * s], [-0.2, 0.98 * s]], { offset: s > 0 ? 0 : 0.5 });
    pen.cuts(26, [[0, 0.44 * s], [0.32, 0.02 * s], [0.42, 0.02 * s], [0.12, 0.44 * s]], { offset: s > 0 ? 0 : 0.5, up: -70 });
  }
  for (let i = 0; i < 120; i++) pen.shape(i / 120, [[-7, 6], [5, 6], [9, 42], [-3, 42]], { up: 34, paint: i % 2 ? '#202021' : null }, 0.8);
  const red = '#b3211c';
  for (const x of [0, 1 / 3, 2 / 3]) pen.text('DERRAPE', x, 104, 100, { paint: red, arc: 0.235, slant: -0.18 });
  for (const x of [1 / 6, 0.5, 5 / 6]) {
    pen.text('D90', x, 92, 56, { paint: WHITE, arc: 0.075, slant: -0.18 });
    for (const [k, dx] of [-46, -14, 18].entries()) pen.shape(x, [[dx, 132], [dx + 18, 132], [dx + 34, 146], [dx + 18, 160], [dx, 160], [dx + 16, 146]], { paint: k === 2 ? red : WHITE, up: 26 });
  }
  pen.ring(184, 4, 26, WHITE);
  pen.mould(['DRIFT COMPETITION', 'REINFORCED SIDEWALL', 'HIGH ANGLE COMPOUND', 'DERRAPE PNEUS'], 208);
}

/** Esportivo de rua: quatro sulcos, blocos e lamelas; letra discreta em relevo, só o contorno branco. */
function drawStreet(pen) {
  band(pen);
  pen.grooves('street');
  for (const s of [1, -1]) {
    pen.cuts(38, [[-0.12, 0.98 * s], [0.04, 0.63 * s], [0.18, 0.63 * s], [0.06, 0.98 * s]], { offset: s > 0 ? 0 : 0.4 });
    pen.cuts(38, [[-0.1, 0.6 * s], [0.22, 0.24 * s], [0.34, 0.24 * s], [0.04, 0.6 * s]], { offset: s > 0 ? 0.2 : 0.6 });
    pen.cuts(76, [[0, 0.95 * s], [0.12, 0.66 * s], [0.2, 0.66 * s], [0.08, 0.95 * s]], { up: -45, paint: '#161616', offset: 0.5 });
  }
  pen.cuts(76, [[-0.1, 0.14], [0.1, -0.14], [0.18, -0.14], [-0.02, 0.14]], { up: -55, paint: '#151515' });
  for (let i = 0; i < 240; i++) if (i % 60 > 26) pen.shape(i / 240, [[-1.5, 60], [1.5, 60], [1.5, 160], [-1.5, 160]], { up: 24 }, 1);
  for (const x of [0.055, 0.305, 0.555, 0.805]) {
    pen.text('ALTIVO', x, 92, 66, { paint: '#b9b8b2', arc: 0.17, outline: 3.5, spacing: 5 });
    pen.text('STREET SR', x, 146, 32, { up: 70, paint: '#2b2b2c', arc: 0.15, slant: 0.2, spacing: 2 });
  }
  pen.mould(['TREADWEAR 220  TRACTION A', 'RADIAL TUBELESS', 'MAX PRESS 350 KPA', 'OUTSIDE'], 200);
}

/** Pneu de exposição: flanco com grafismo laranja e turquesa em volta, marca branca e banda assimétrica em raio. */
function drawCustom(pen) {
  band(pen);
  pen.grooves('custom');
  pen.cuts(24, [[-0.3, 0.98], [0.1, 0.76], [-0.06, 0.74], [0.3, 0.55], [0.42, 0.55], [0.12, 0.76], [0.28, 0.78], [-0.14, 0.98]]);
  pen.cuts(24, [[-0.2, 0.42], [0.16, 0.18], [0.02, 0.15], [0.34, -0.02], [0.44, -0.02], [0.18, 0.18], [0.3, 0.21], [-0.08, 0.42]], { offset: 0.5 });
  pen.cuts(24, [[-0.34, -0.98], [0.22, -0.26], [0.32, -0.26], [-0.16, -0.98]]);
  const orange = '#d4581a', teal = '#15878a';
  for (let i = 0; i < 24; i++) {            // chamas em ângulo que nascem do ombro
    const l = [70, 44, 58, 36][i % 4];
    pen.shape(i / 24, [[-54, 26], [40, 26], [64 + l, 26 + l], [22, 26 + l * 0.52]], { paint: i % 2 ? teal : orange, up: 16 });
  }
  pen.ring(26, 6, 24, orange);
  for (const x of [0, 0.5]) {
    pen.text('BRASA', x, 134, 96, { paint: WHITE, arc: 0.26, slant: 0.16 });
  }
  for (const x of [0.25, 0.75]) {
    pen.text('CUSTOM RACING', x, 126, 40, { paint: orange, arc: 0.21, slant: 0.16, spacing: 2 });
    pen.text('SERIE LIMITADA', x, 162, 21, { paint: teal, arc: 0.15, spacing: 3 });
  }
  pen.ring(192, 5, 24, teal);
  pen.mould(['SHOW & TRACK', 'FEITO A MAO', 'BRASA CUSTOM WORKS', 'EDICAO 07'], 212);
}
