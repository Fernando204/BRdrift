import { Group, MeshStandardMaterial, MeshBasicMaterial, DoubleSide } from 'three';
import { ColorBuf, PanelBuf, BRAND, lit } from '../maps/highway/DriftKit.js';
import { DisplayCars } from '../DisplayCars.js';
import { WORKSHOP_FLOOR_Y as Y0 } from './WorkshopLayout.js';
import { DRIFT_GARAGE as D, GURU_SPOT, driftWorkshopFrame, driftWorkshopRects } from './DriftWorkshopLayout.js';

/**
 * Drift Garage: a oficina da Ilha do Drift. Só o prédio e o elevador ficam aqui; entrar, personalizar (pintura,
 * body-kit, rodas, suspensão, neon, turbo e nitro) e sair são do WorkshopManager, o mesmo da oficina da cidade, que lê
 * deste objeto `frame`, `root`, `liftHeight` e `setLift` (map.workshop).
 *
 * Desenho no referencial da oficina (x = u, z = v) com as malhas do complexo: fachada escura com letreiro, dois portões
 * abertos, recepção de vidro, dois elevadores, bancadas, painéis de ferramentas, pneus, motor no cavalete, peças de
 * carroceria e um carro de drift em montagem.
 */
const B = D.building, F = B.v1, [G1, G2] = D.gates, [L1, L2] = D.lifts, R = D.rack, O = D.office;
const PANEL = '#2a2e36', PANEL2 = '#343943', STEEL = '#8d949c', DARK = '#23262c', RUB = '#151618', WHITE = '#eceae4', WOOD = '#9a6a3c', RIM = ['#c9ccd0', '#d8a51f', '#1c1d20', '#c9232a'];
const { sin, cos, PI } = Math;

/** Material do interior: a luz do galpão (sempre acesa) soma um pouco da própria cor, de dia e de noite. */
function shopMaterial(params, day = 0.34) {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, ...params });
  m.onBeforeCompile = s => {
    s.uniforms.uLit = lit;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * (${day.toFixed(2)} + uLit * .45);`);
  };
  m.customProgramCacheKey = () => 'drift-shop-' + day;
  return m;
}

export class DriftWorkshop {
  constructor(cx, site) {
    this.cx = cx, this.site = site;
    this.frame = driftWorkshopFrame(site, cx.frame);
    this.guru = true;                                                    // o Guru do Drift atende aqui (DriftGuru)
    this.liftHeight = 0;
    this.root = new Group();                                             // cota do piso (WorkshopManager)
    this.materials = { shop: shopMaterial(), floor: shopMaterial({ roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }, 0.26), tube: new MeshBasicMaterial({ color: 0xffffff }) };
    this.materials.tube.color.setRGB(1.5, 1.55, 1.65);
    this.materials.glass = new MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    this.#build();
  }

  /** Buffer de cores no referencial da oficina. */
  #buf() { return new ColorBuf().at(this.site.u, this.site.v, this.site.rot); }
  /** Painel do atlas em (x, y, z) da oficina, virado para `yaw` (0 = fachada). */
  #sign(x, y, z, w, h, yaw, name, buf = this.cx.signBuf) {
    const { u, v, rot } = this.site, s = sin(rot), c = cos(rot);
    buf.panel(u + x * c + z * s, y, v - x * s + z * c, w, h, yaw + rot, this.cx.signs[name]);
  }

  #build() {
    const cx = this.cx, m = this.materials;
    const ext = this.#shell(), inn = this.#interior(), eq = this.#buf(), small = this.#buf(), tubes = this.#buf(), glass = this.#buf(), floor = this.#floor();
    this.#mainBay(eq, small), this.#secondBay(eq, small), this.#reception(eq, small, glass), this.#yard(ext, eq);
    for (const u of [-6.4, -2.2, 2.2, 7.7, 12.4, 17.6]) for (const v of [-26, -19.5, -14.6]) {
      if (u === 7.7 && v < -19) continue;
      inn.box(u, B.height - 0.62, v, 0.34, 0.08, 2.5, '#d9dde2'), tubes.box(u, B.height - 0.68, v, 0.2, 0.06, 2.35, '#ffffff', 0, true);
    }
    cx.add(ext.mesh(cx.mat.solid));
    cx.add(floor.mesh(m.floor, { cast: false }), 'mid'), cx.add(inn.mesh(m.shop, { cast: false }), 'mid');
    cx.add(eq.mesh(m.shop, { cast: false }), 'mid'), cx.add(tubes.mesh(m.tube, { cast: false, receive: false }), 'mid');
    cx.add(small.mesh(m.shop, { cast: false }), 'near');
    const g = cx.add(glass.mesh(m.glass, { cast: false }), 'near');
    g.renderOrder = 2;
    this.#lift();
    // luz que sai pelos portões, à noite
    const fx = new PanelBuf(), at = (x, z) => [this.site.u + x * cos(this.site.rot) + z * sin(this.site.rot), this.site.v - x * sin(this.site.rot) + z * cos(this.site.rot)];
    for (const [x, z, r] of [[0, F + 2, 13], [15.1, F + 2, 12], [7.6, F + 1.6, 9]]) { const [u, v] = at(x, z); fx.floor(u, Y0 + 0.03, v, r, r, 0, [0, 0, 1, 1]); }
    cx.add(fx.mesh(cx.mat.flood, { cast: false, receive: false }), 'mid').renderOrder = 3;
  }

  // ------------------------------------------------------------------ prédio
  #shell() {
    const b = this.#buf(), H = B.height, w = B.u1 - B.u0, d = B.v1 - B.v0, mu = (B.u0 + B.u1) / 2, mv = (B.v0 + B.v1) / 2;
    // paredes por fora: painéis metálicos escuros com uma faixa vermelha
    b.quad([B.u1, 0, F], [B.u1, 0, B.v0], [B.u1, H, B.v0], [B.u1, H, F], PANEL), b.quad([B.u0, 0, B.v0], [B.u0, 0, F], [B.u0, H, F], [B.u0, H, B.v0], PANEL);
    b.quad([B.u1, 0, B.v0], [B.u0, 0, B.v0], [B.u0, H, B.v0], [B.u1, H, B.v0], PANEL);
    for (const s of [-1, 1]) { const x = s < 0 ? B.u0 : B.u1; b.box(x, 3.9, mv, 0.06, 0.34, d + 0.06, BRAND.red); for (let k = 0; k <= 6; k++) b.box(x, 0, B.v0 + k * d / 6, 0.16, H, 0.22, PANEL2); }
    b.box(mu, 3.9, B.v0, w + 0.06, 0.34, 0.06, BRAND.red);
    for (let k = 1; k < 10; k++) b.box(B.u0 + k * w / 10, 0, B.v0, 0.22, H, 0.16, PANEL2);
    // fachada: vãos dos portões e da vitrine da recepção
    const wall = (u0, u1, y0, y1, c = PANEL) => { if (u1 - u0 > 0.01) b.quad([u0, y0, F], [u1, y0, F], [u1, y1, F], [u0, y1, F], c); }, win = [5.5, 9.9, 0.5, 3.4];
    wall(B.u0, G1.u0, 0, H), wall(G1.u0, G1.u1, G1.height, H), wall(G1.u1, win[0], 0, H), wall(win[0], win[1], 0, win[2]), wall(win[0], win[1], win[3], H), wall(win[1], G2.u0, 0, H), wall(G2.u0, G2.u1, G2.height, H), wall(G2.u1, B.u1, 0, H);
    for (const G of [G1, G2]) {
      for (const s of [-1, 1]) {
        const x = s < 0 ? G.u0 : G.u1;
        b.box(x + s * 0.16, 0, F, 0.34, G.height + 0.3, 0.4, BRAND.red);
        for (let k = 0; k < 6; k++) b.box(x + s * 0.16, 0.1 + k * 0.36, F + 0.205, 0.35, 0.18, 0.02, k % 2 ? '#16161a' : BRAND.yellow);
      }
      b.box((G.u0 + G.u1) / 2, G.height, F, G.u1 - G.u0 + 0.66, 0.3, 0.4, BRAND.red, 0, true);
      b.box((G.u0 + G.u1) / 2, G.height - 0.12, F - 0.42, G.u1 - G.u0, 0.5, 0.5, '#9aa0a6', 0, true);   // rolo da porta
    }
    // moldura da vitrine e porta da recepção
    for (const x of [win[0], 7, 8.45, win[1]]) b.box(x, win[2], F + 0.03, 0.1, win[3] - win[2], 0.12, '#c9ccd0');
    b.box(7.7, win[3], F + 0.03, 4.5, 0.12, 0.14, '#c9ccd0', 0, true).box(7.7, 3.62, F + 0.75, 5.2, 0.14, 1.5, BRAND.dark, 0, true).box(7.7, 3.6, F + 1.5, 5.2, 0.2, 0.06, BRAND.red, 0, true);
    // platibanda com o letreiro
    b.box(mu, H - 0.05, F + 0.16, w + 0.5, 1.75, 0.5, BRAND.dark, 0, true).box(mu, H + 1.7, F + 0.16, w + 0.6, 0.12, 0.6, BRAND.red);
    for (const x of [B.u0, B.u1]) b.box(x, H, mv, 0.3, 0.7, d, PANEL2);
    b.box(mu, H, B.v0, w + 0.3, 0.7, 0.3, PANEL2);
    b.quad([B.u0, H + 0.12, F], [B.u1, H + 0.12, F], [B.u1, H + 0.12, B.v0], [B.u0, H + 0.12, B.v0], '#777d85');
    for (const [x, z] of [[-4, -20], [4, -25], [14, -19]]) b.box(x, H + 0.1, z, 1.5, 0.8, 1.5, '#a7adb4').cyl(x, H + 0.9, z, 0.45, 0.45, 0.12, DARK, 10);
    this.#sign(2.2, H + 0.85, F + 0.43, 10.6, 1.4, 0, 'garage'), this.#sign(14.4, H + 0.85, F + 0.43, 8.6, 0.8, 0, 'garageSub'), this.#sign(-7.2, H + 0.85, F + 0.43, 4.2, 0.72, 0, 'sp2');
    this.#sign(B.u1 + 0.1, H - 1.4, mv, 9, 1.2, PI / 2, 'garage'), this.#sign(B.u0 - 0.1, H - 1.4, mv, 9, 1.2, -PI / 2, 'garage'), this.#sign(mu, H - 1.2, B.v0 - 0.12, 11, 1.4, PI, 'garage');
    this.#sign(-6.6, 2.5, F + 0.02, 5.2, 0.9, 0, 'sp5'), this.#sign(-6.6, 1.35, F + 0.02, 5.2, 0.9, 0, 'sp4');
    // arandelas
    for (const x of [-8.9, -4.2, 4.6, 10.8, 19.2]) b.box(x, 4.7, F + 0.2, 0.42, 0.24, 0.4, DARK, 0, true), this.cx.lampBuf.at(this.site.u, this.site.v, this.site.rot).box(x, 4.66, F + 0.2, 0.34, 0.04, 0.3, '#ffffff', 0, true);
    return b;
  }

  #floor() {
    const b = this.#buf(), W = B.wall, y = 0.012 + Y0, u0 = B.u0 + W, u1 = B.u1 - W, v0 = B.v0 + W;
    const tile = (a, c, z0, z1, color, yy = y) => b.quad([a, yy, z1], [c, yy, z1], [c, yy, z0], [a, yy, z0], color);
    // piso epóxi claro; em volta dos elevadores, xadrez de pista
    tile(u0, u1, v0, F, '#a4a8ad');
    for (const L of [L1, L2]) for (let i = -3; i < 3; i++) for (let j = -4; j < 4; j++) tile(L.u + i * 0.95, L.u + (i + 1) * 0.95, L.v + j * 0.95, L.v + (j + 1) * 0.95, (i + j) & 1 ? '#23252a' : '#d9dadb', y + 0.004);
    for (const L of [L1, L2]) for (const s of [-1, 1]) {
      tile(L.u + s * 3.1 - 0.07, L.u + s * 3.1 + 0.07, -25.6, F, BRAND.yellow, y + 0.006);
      if (s > 0) tile(L.u - 3.1, L.u + 3.1, -25.7, -25.56, BRAND.yellow, y + 0.006);
    }
    // faixas do pátio até o portão
    for (const G of [G1, G2]) for (const x of [G.u0 - 0.1, G.u1 + 0.1]) tile(x - 0.07, x + 0.07, F, -1.4, BRAND.yellow, y);
    for (let k = 0; k < 7; k++) tile(-3.2, 3.2, -2.1 - k * 0.001, -1.4, BRAND.yellow, y), k = 9;
    return b;
  }

  /** Paredes, forro e tesouras por dentro. */
  #interior() {
    const b = this.#buf(), W = B.wall, H = B.height, u0 = B.u0 + W, u1 = B.u1 - W, v0 = B.v0 + W, v1 = F - W, low = 1.3, C0 = '#4b5058', C1 = '#d9d8d3';
    const band = (f, y0, y1, c) => f(y0, y1, c);
    for (const [y0, y1, c] of [[0, low, C0], [low, low + 0.14, BRAND.red], [low + 0.14, H, C1]]) {
      band((a, z, k) => b.quad([u0, a, v1], [u0, a, v0], [u0, z, v0], [u0, z, v1], k), y0, y1, c), band((a, z, k) => b.quad([u1, a, v0], [u1, a, v1], [u1, z, v1], [u1, z, v0], k), y0, y1, c);
      b.quad([u0, y0, v0], [u1, y0, v0], [u1, y1, v0], [u0, y1, v0], c);
      for (const [a, e] of [[u0, G1.u0], [G1.u1, O.u0], [O.u1, G2.u0], [G2.u1, u1]]) b.quad([e, y0, v1], [a, y0, v1], [a, y1, v1], [e, y1, v1], c);
    }
    for (const G of [G1, G2]) b.quad([G.u1, G.height, v1], [G.u0, G.height, v1], [G.u0, H, v1], [G.u1, H, v1], C1);
    b.quad([O.u1, 3.4, v1], [O.u0, 3.4, v1], [O.u0, H, v1], [O.u1, H, v1], C1);
    b.quad([u0, H - 0.02, v0], [u1, H - 0.02, v0], [u1, H - 0.02, v1], [u0, H - 0.02, v1], '#8f7f8b');
    for (let v = B.v0 + 2.5; v < F - 1; v += 3.8) { b.bar([u0, H - 0.2, v], [u1, H - 0.2, v], 0.14, DARK), b.bar([u0, H - 0.75, v], [u1, H - 0.75, v], 0.1, DARK); for (let x = u0; x < u1 - 1; x += 1.6) b.bar([x, H - 0.75, v], [x + 0.8, H - 0.2, v], 0.06, STEEL), b.bar([x + 0.8, H - 0.2, v], [x + 1.6, H - 0.75, v], 0.06, STEEL); }
    return b;
  }

  // ------------------------------------------------------------------ peças que se repetem
  /** Pneu com roda, deitado (axis 'y') ou de pé com o eixo em x ('x') ou em z ('z'). */
  #tire(b, x, y, z, axis = 'y', rim = 0, r = 0.31, w = 0.23, n = 12) {
    const P = (t, q, o) => { const a = sin(t) * q, c = cos(t) * q; return axis === 'y' ? [x + a, y + o, z + c] : axis === 'x' ? [x + o, y + c, z + a] : [x + a, y + c, z + o]; }, flip = axis === 'y' ? 1 : axis === 'x' ? -1 : -1;
    const Q = (a, c, e, g, col) => (flip > 0 ? b.quad(a, c, e, g, col) : b.quad(c, a, g, e, col));
    for (let k = 0; k < n; k++) {
      const a = k / n * PI * 2, c = (k + 1) / n * PI * 2, h = w / 2;
      Q(P(a, r, -h * 0.8), P(c, r, -h * 0.8), P(c, r, h * 0.8), P(a, r, h * 0.8), RUB);
      for (const s of [-1, 1]) {
        const ring4 = [P(a, r, s * h * 0.8), P(c, r, s * h * 0.8), P(c, r * 0.64, s * h), P(a, r * 0.64, s * h)], disc = [P(a, r * 0.64, s * h), P(c, r * 0.64, s * h), P(c, r * 0.12, s * h * 0.55), P(a, r * 0.12, s * h * 0.55)];
        const col = k % 2 ? RIM[rim % 4] : rim < 0 ? '#0c0d0e' : '#2a2c30';
        s > 0 ? (Q(...ring4, '#1c1d20'), Q(...disc, col)) : (Q(ring4[1], ring4[0], ring4[3], ring4[2], '#1c1d20'), Q(disc[1], disc[0], disc[3], disc[2], col));
      }
    }
  }
  #stack(b, x, z, n, rim = -1) { for (let k = 0; k < n; k++) this.#tire(b, x + sin(k * 5 + x) * 0.03, Y0 + 0.13 + k * 0.24, z + cos(k * 3 + z) * 0.03, 'y', rim); }

  /** Painel perfurado com ferramentas (chaves, alicates, martelos), na parede: face virada para +x (s = 1) ou -x. */
  #pegboard(b, x, z0, z1, s) {
    const q = (z, y, w, h, c, o = 0.03) => b.box(x + s * o, y - h / 2, z, 0.03, h, w, c);
    b.box(x, 1.45, (z0 + z1) / 2, 0.03, 1.6, z1 - z0, '#c9a774').box(x, 3.02, (z0 + z1) / 2, 0.08, 0.08, z1 - z0 + 0.1, DARK);
    let k = 0;
    for (let z = z0 + 0.25; z < z1 - 0.2; z += 0.3, k++) {
      const t = k % 11, len = 0.26 + (k * 7 % 5) * 0.05;
      if (t < 4) q(z, 2.7 - len / 2, 0.05, len, '#a9afb6'), q(z, 2.72, 0.11, 0.09, '#a9afb6'), q(z, 2.7 - len, 0.1, 0.08, '#a9afb6');
      else if (t < 7) q(z, 2.62, 0.07, 0.16, [BRAND.red, BRAND.yellow, BRAND.blue][t - 4]), q(z, 2.44, 0.03, 0.22, '#c9ccd0');
      else if (t === 7) q(z, 2.4, 0.06, 0.46, WOOD), q(z, 2.68, 0.2, 0.11, '#4a4f57');
      else if (t < 10) q(z - 0.04, 2.45, 0.04, 0.3, BRAND.red), q(z + 0.05, 2.45, 0.04, 0.3, BRAND.red), q(z, 2.66, 0.08, 0.14, '#6d7278');
      else q(z, 2.5, 0.26, 0.26, '#3a3e45'), q(z, 2.5, 0.14, 0.14, '#c9a774', 0.05);
      if (k % 2) q(z, 1.95, 0.22, 0.18, [BRAND.blue, '#1f7a3f', BRAND.yellow][k % 3], 0.1); else q(z, 1.95, 0.05, 0.34, '#a9afb6'), q(z + 0.09, 1.95, 0.04, 0.26, '#a9afb6');
    }
  }
  /** Bancada com tampo de madeira, gavetas e o que está em cima. */
  #bench(b, sm, x0, x1, z0, z1, s) {
    const x = (x0 + x1) / 2, w = x1 - x0, z = (z0 + z1) / 2, d = z1 - z0, f = s > 0 ? x1 : x0;
    b.box(x, Y0, z, w, 0.84, d, DARK).box(x, 0.88, z, w + 0.06, 0.07, d + 0.1, WOOD);
    for (let k = 0; k < Math.floor(d / 1.2); k++) for (let j = 0; j < 3; j++) sm.box(f + s * 0.012, 0.2 + j * 0.22, z0 + 0.6 + k * 1.2, 0.02, 0.18, 1.04, j === 1 ? BRAND.red : '#b3191f'), sm.box(f + s * 0.03, 0.3 + j * 0.22, z0 + 0.6 + k * 1.2, 0.02, 0.025, 0.5, '#c9ccd0');
  }
  /** Motor em linha com turbina, no cavalete. */
  #engine(b, x, z) {
    b.box(x, Y0, z, 1.2, 0.07, 0.7, DARK).box(x - 0.5, Y0, z, 0.08, 0.9, 0.08, BRAND.red).box(x + 0.5, Y0, z, 0.08, 0.9, 0.08, BRAND.red);
    b.box(x, 0.72, z, 0.84, 0.42, 0.42, '#5b6067', 0, true).box(x, 1.14, z, 0.8, 0.14, 0.3, BRAND.red).box(x, 0.62, z, 0.7, 0.1, 0.34, '#34373c', 0, true).box(x - 0.46, 0.76, z, 0.08, 0.36, 0.36, '#3a3e45');
    for (let k = 0; k < 4; k++) b.cyl(x - 0.3 + k * 0.2, 1.28, z, 0.035, 0.035, 0.07, DARK, 6).bar([x - 0.3 + k * 0.2, 1.02, z + 0.2], [x - 0.05, 0.94, z + 0.42], 0.06, '#8c6a4a'), b.bar([x - 0.3 + k * 0.2, 1.05, z - 0.2], [x - 0.3 + k * 0.2, 1.08, z - 0.38], 0.07, '#c9ccd0');
    b.box(x, 1.0, z - 0.42, 0.76, 0.14, 0.12, '#c9ccd0', 0, true).cyl(x + 0.02, 0.84, z + 0.48, 0.13, 0.13, 0.16, '#a9afb6', 10).cyl(x - 0.2, 0.82, z + 0.5, 0.11, 0.11, 0.18, '#7a4a2a', 10);
  }

  // ------------------------------------------------------------------ box principal
  #mainBay(b, sm) {
    const x0 = B.u0 + B.wall;
    this.#bench(b, sm, x0, x0 + 0.8, -27.6, -17.4, 1), this.#pegboard(sm, x0 + 0.03, -27.4, -17.6, 1);
    // morsa, maleta, disco, turbina, cabeçote e latas na bancada
    sm.box(x0 + 0.55, 0.95, -20.2, 0.3, 0.2, 0.26, BRAND.blue).box(x0 + 0.72, 1.02, -20.2, 0.3, 0.05, 0.06, STEEL).box(x0 + 0.4, 0.95, -26.4, 0.4, 0.24, 0.7, BRAND.red).cyl(x0 + 0.45, 0.95, -24.6, 0.17, 0.17, 0.04, '#a9afb6', 14).cyl(x0 + 0.45, 0.99, -24.6, 0.08, 0.08, 0.05, DARK, 10);
    sm.cyl(x0 + 0.4, 0.95, -23.6, 0.12, 0.15, 0.16, '#c9ccd0', 12).cyl(x0 + 0.5, 0.95, -23.3, 0.1, 0.1, 0.14, '#7a4a2a', 12).box(x0 + 0.4, 0.95, -18.4, 0.3, 0.14, 0.6, '#c9ccd0');
    for (let k = 0; k < 6; k++) sm.cyl(x0 + 0.25 + (k % 2) * 0.16, 0.95, -22.2 + k * 0.16, 0.05, 0.05, 0.19, [BRAND.red, BRAND.yellow, BRAND.blue][k % 3], 8);
    // carrinho de ferramentas, motor, macaco e cavaletes (onde o mecânico trabalha)
    this.#chest(b, sm, -7.15, -15.9), this.#engine(b, -5.6, -26.85);
    b.box(3.48, Y0, -24.2, 0.34, 0.16, 1.2, BRAND.red).bar([3.48, 0.2, -23.6], [3.48, 0.95, -22.8], 0.04, DARK);
    for (const v of [-19, -18.4]) b.cyl(-3.9, Y0, v, 0.15, 0.05, 0.45, BRAND.red, 6);
    // prateleiras de peças no fundo
    const z = B.v0 + 0.6;
    for (const y of [0.1, 0.85, 1.6, 2.35]) {
      b.box(-0.4, y, z, 12, 0.05, 0.68, STEEL, 0, true);
      for (let x = -6.05, k = 0; x < 5.3; x += 0.66, k++) {
        const r = Math.abs(sin(x * 3.1 + y * 7)), yy = y + 0.05;
        if (r < 0.2) for (let j = 0; j < 4; j++) sm.cyl(x + 0.25, yy + j * 0.055, z, 0.16, 0.16, 0.045, j % 2 ? '#8d949c' : '#6d7278', 12);        // discos
        else if (r < 0.34) sm.cyl(x + 0.25, yy, z, 0.13, 0.15, 0.3, '#c9ccd0', 10), sm.cyl(x + 0.25, yy + 0.3, z, 0.08, 0.08, 0.06, BRAND.blue, 10);   // filtros
        else if (r < 0.48) for (const o of [0.12, 0.36]) sm.cyl(x + o, yy, z, 0.045, 0.045, 0.42, BRAND.yellow, 8).cyl(x + o, yy + 0.08, z, 0.09, 0.09, 0.28, BRAND.red, 8);   // coilovers
        else sm.box(x + 0.26, yy, z, 0.5, 0.24 + r * 0.26, 0.54, k % 4 ? '#b08a5a' : k % 8 ? BRAND.dark : '#c9a06a').box(x + 0.26, yy + 0.08, z + 0.275, 0.26, 0.1, 0.01, k % 3 ? WHITE : BRAND.red);
      }
    }
    for (let x = -6.35; x <= 5.7; x += 2.38) b.box(x, 0, z, 0.06, 2.75, 0.7, STEEL);
    // peças de carroceria na parede do fundo: aerofólio, capô, para-choque e saias
    const w = B.v0 + B.wall + 0.05;
    sm.box(-4.6, 3.75, w + 0.16, 2.9, 0.06, 0.34, '#16171a', 0, true); for (const x of [-6, -3.2]) sm.box(x, 3.6, w + 0.16, 0.05, 0.34, 0.4, BRAND.red); for (const x of [-5.2, -4]) sm.box(x, 3.4, w + 0.1, 0.05, 0.36, 0.16, STEEL);
    sm.box(0.2, 3.3, w, 1.6, 1.5, 0.06, '#e9e9e4').box(0.2, 3.75, w + 0.04, 0.7, 0.4, 0.05, '#16171a').box(3.3, 3.5, w + 0.12, 2.3, 0.5, 0.28, BRAND.blue, 0, true).box(3.3, 3.6, w + 0.27, 1.2, 0.2, 0.02, '#16171a');
    this.#sign(0, 5.25, B.v0 + B.wall + 0.03, 8.4, 1.0, 0, 'garage'), this.#sign(x0 + 0.03, 4.2, -22.5, 5.6, 0.96, PI / 2, 'sp1');
    // rack de pneus (divisória dos boxes) com pneus dos dois lados
    for (const y of [0.08, 0.98, 1.88]) b.box(9.6, y, -26.2, 1.1, 0.05, 7.1, STEEL, 0, true); for (const v of [-29.6, -26.2, -22.7]) for (const x of [9.08, 10.12]) b.box(x, 0, v, 0.06, 2.75, 0.06, STEEL);
    for (const y of [0.13, 1.03, 1.93]) for (let v = -29.3, k = 0; v < -22.9; v += 0.34, k++) this.#tire(sm, 9.6, y + 0.33, v, 'z', k % 5 ? -1 : k % 4, 0.33, 0.25, 10);
    this.#stack(b, 7.9, -28.6, 5), this.#stack(b, 7.1, -28.8, 4), this.#stack(b, 8.1, -20.2, 3, 1);
    for (const [x, v, c] of [[-8.9, -29.1, BRAND.blue], [-8.2, -29.2, BRAND.red], [-8.85, -28.4, BRAND.blue]]) b.cyl(x, Y0, v, 0.29, 0.29, 0.88, c, 14).cyl(x, 0.35, v, 0.3, 0.3, 0.05, DARK, 14, false);
    sm.cyl(x0 + 0.14, 0.35, -14, 0.08, 0.08, 0.5, BRAND.red, 10).box(x0 + 0.02, 1.6, -13.6, 0.03, 0.5, 0.36, '#c9232a');
  }

  #chest(b, sm, x, z) {
    b.box(x, Y0 + 0.12, z, 0.9, 0.92, 0.6, BRAND.red).box(x, 1.08, z, 0.94, 0.04, 0.64, DARK);
    for (let k = 0; k < 5; k++) sm.box(x, 0.26 + k * 0.155, z + 0.31, 0.8, 0.03, 0.03, '#c9ccd0');
    for (const a of [-0.36, 0.36]) for (const c of [-0.22, 0.22]) sm.cyl(x + a, Y0, z + c, 0.05, 0.05, 0.12, RUB, 8);
    sm.box(x - 0.2, 1.12, z, 0.3, 0.05, 0.12, STEEL, 0.4).box(x + 0.22, 1.12, z + 0.05, 0.06, 0.05, 0.34, STEEL, -0.3).cyl(x + 0.3, 1.12, z - 0.18, 0.05, 0.05, 0.18, BRAND.yellow, 8);
  }

  // ------------------------------------------------------------------ segundo box: carro de drift em montagem
  #secondBay(b, sm) {
    const x1 = B.u1 - B.wall;
    this.#bench(b, sm, x1 - 0.8, x1, -27.4, -17.4, -1), this.#pegboard(sm, x1 - 0.03, -27.2, -17.6, -1);
    sm.box(x1 - 0.42, 0.95, -25.6, 0.42, 0.3, 0.6, '#3a3e45').box(x1 - 0.42, 0.95, -24.2, 0.3, 0.16, 0.5, '#c9ccd0').cyl(x1 - 0.4, 0.95, -22.8, 0.13, 0.13, 0.05, STEEL, 12).box(x1 - 0.45, 0.95, -19.2, 0.36, 0.26, 0.5, BRAND.yellow);
    // segundo elevador (fixo, no alto)
    this.#posts(b, L2);
    const y = D.liftCar.y;
    for (const s of [-1, 1]) { const x = L2.u + s * L2.postU; b.box(x, y - 0.02, L2.v, 0.44, 0.4, 0.6, DARK); for (const d of [-1, 1]) b.bar([x, y + 0.02, L2.v], [L2.u + s * 0.62, y + 0.02, L2.v + d * 1.3], 0.11, BRAND.red), b.cyl(L2.u + s * 0.62, y + 0.05, L2.v + d * 1.3, 0.09, 0.09, 0.06, RUB, 10); }
    // máquina de montar pneus, compressor, armários, guincho de motor e santantônio
    b.box(11.55, Y0, -26, 0.8, 0.85, 0.9, BRAND.blue).cyl(11.55, 0.89, -25.9, 0.34, 0.3, 0.08, STEEL, 12).box(11.55, 0.85, -26.5, 0.16, 1.5, 0.16, DARK).box(11.55, 2.2, -26.2, 0.1, 0.1, 0.7, DARK, 0, true).bar([11.55, 2.2, -25.9], [11.55, 1.2, -25.9], 0.07, STEEL);
    this.#tire(sm, 11.55, 1.1, -25.9, 'y', 3);
    b.cyl(18.9, Y0 + 0.1, -28.95, 0.36, 0.36, 1.5, '#1f7a3f', 14).box(18.9, 1.64, -28.95, 0.5, 0.36, 0.36, DARK).bar([18.6, 1.4, -28.6], [18.6, 2.3, -28.6], 0.05, STEEL);
    for (let k = 0; k < 5; k++) { const x = 12 + k * 1.24; b.box(x, Y0, B.v0 + 0.57, 1.2, 1.95, 0.6, k % 2 ? BRAND.red : DARK), sm.box(x + 0.42, 1, B.v0 + 0.89, 0.04, 0.24, 0.03, '#c9ccd0').box(x, 1.65, B.v0 + 0.88, 0.7, 0.04, 0.02, '#111'); }
    this.#stack(b, 11.2, -19.2, 4, 1), this.#stack(b, 11.2, -18.4, 3, 1);
    const wv = B.v0 + B.wall + 0.05;
    this.#sign(15, 5.15, wv, 5.6, 0.96, 0, 'sp6'), sm.box(12.6, 2.6, wv + 0.14, 2.2, 0.5, 0.26, '#e9e9e4', 0, true).box(16.8, 2.5, wv + 0.02, 1.5, 1.3, 0.06, BRAND.yellow).box(16.8, 2.9, wv + 0.06, 0.6, 0.36, 0.04, '#16171a');
    // carrinho de solda
    b.box(18.4, Y0 + 0.12, -14.6, 0.5, 0.7, 0.8, BRAND.yellow).cyl(18.4, Y0 + 0.1, -15.2, 0.12, 0.12, 1.3, '#2b6b3a', 10).cyl(18.4, Y0 + 1.4, -15.2, 0.05, 0.05, 0.12, STEEL, 8);
    this.#chest(b, sm, 12.2, -15.3);
  }

  #posts(b, L) {
    for (const s of [-1, 1]) {
      const x = L.u + s * L.postU;
      b.box(x, Y0, L.v, 0.34, 3.86, 0.44, BRAND.blue).box(x, Y0, L.v, 0.62, 0.06, 0.8, DARK);
      for (let k = 0; k < 4; k++) b.box(x, 0.4 + k * 0.16, L.v, 0.36, 0.08, 0.46, k % 2 ? '#16161a' : BRAND.yellow);
    }
    b.box(L.u, 3.9, L.v, L.postU * 2 + 0.34, 0.2, 0.24, BRAND.blue, 0, true).box(L.u - L.postU + 0.24, 1.15, L.v + 0.28, 0.24, 0.36, 0.14, DARK);
  }

  // ------------------------------------------------------------------ elevador do box principal
  #lift() {
    const { cx, site } = this, posts = this.#buf(), arms = new ColorBuf();
    this.#posts(posts, L1);
    cx.add(posts.mesh(this.materials.shop, { cast: false }), 'mid');
    for (const s of [-1, 1]) {
      const x = s * L1.postU;
      arms.box(x, Y0 + 0.02, 0, 0.46, 0.4, 0.6, DARK);
      for (const d of [-1, 1]) arms.bar([x, Y0 + 0.07, 0], [s * 0.62, Y0 + 0.07, d * 1.3], 0.1, BRAND.red), arms.cyl(s * 0.62, Y0 + 0.1, d * 1.3, 0.09, 0.09, 0.05, RUB, 10);
    }
    const g = this.carriage = new Group();
    g.position.set(site.u + L1.u * cos(site.rot) + L1.v * sin(site.rot), 0, site.v - L1.u * sin(site.rot) + L1.v * cos(site.rot)), g.rotation.y = site.rot;
    g.add(arms.mesh(this.materials.shop, { cast: false }));
    cx.mid.add(g);
  }

  /** Altura do elevador (m); quem move é o WorkshopManager. O mapa congela as matrizes: atualiza à mão. */
  setLift(h) {
    if (h === this.liftHeight) return;
    this.liftHeight = h;
    const g = this.carriage;
    g.position.y = h, g.updateMatrix();
    g.matrixWorld.multiplyMatrices(g.parent.matrixWorld, g.matrix);
    for (const c of g.children) c.matrixWorld.multiplyMatrices(g.matrixWorld, c.matrix);
  }

  // ------------------------------------------------------------------ recepção
  #reception(b, sm, glass) {
    const y1 = 3.4, pane = (a, c) => glass.quad([a[0], 0.6, a[1]], [c[0], 0.6, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]], '#ffffff');
    pane([O.u0, O.v0], [O.u1, O.v0]), pane([O.u0, O.v0], [O.u0, O.v1 - 1.2]), pane([O.u1, O.v1], [O.u1, O.v0]), pane([5.5, F], [9.9, F]);
    b.box((O.u0 + O.u1) / 2, Y0, O.v0, O.u1 - O.u0, 0.58, 0.12, DARK).box(O.u0, Y0, (O.v0 + O.v1 - 1.2) / 2, 0.12, 0.58, O.v1 - 1.2 - O.v0, DARK).box(O.u1, Y0, (O.v0 + O.v1) / 2, 0.12, 0.58, O.v1 - O.v0, DARK);
    for (const [x, z] of [[O.u0, O.v0], [O.u0 + 1.65, O.v0], [O.u0 + 3.3, O.v0], [O.u1, O.v0], [O.u0, O.v1 - 1.2], [O.u0, O.v0 + 1.7], [O.u1, O.v0 + 1.6], [O.u1, O.v0 + 3.2]]) b.box(x, 0.6, z, 0.08, y1 - 0.6, 0.08, '#c9ccd0');
    b.box((O.u0 + O.u1) / 2, y1, (O.v0 + O.v1) / 2, O.u1 - O.u0 + 0.2, 0.16, O.v1 - O.v0 + 0.1, WHITE, 0, true);
    // balcão, computador, sofá, troféus e televisão
    b.box(8, Y0, -15.3, 2.8, 1.02, 0.7, BRAND.dark).box(8, 1.06, -15.3, 2.9, 0.06, 0.8, WOOD).box(8, 0.5, -14.94, 2.82, 0.1, 0.03, BRAND.red);
    sm.box(8.5, 1.14, -15.45, 0.06, 0.18, 0.06, DARK).box(8.5, 1.28, -15.45, 0.56, 0.36, 0.04, DARK).box(7.3, 1.12, -15.3, 0.34, 0.03, 0.24, WHITE).box(8.5, 0.55, -16.25, 0.5, 0.08, 0.5, RUB, 0, true).box(8.5, 0.62, -16.5, 0.5, 0.55, 0.07, RUB).box(8.5, Y0, -16.25, 0.08, 0.5, 0.08, STEEL);
    b.box(9.6, Y0, -13.2, 0.8, 0.42, 1.5, BRAND.red).box(9.92, 0.46, -13.2, 0.18, 0.45, 1.5, '#a81a20');
    for (let k = 0; k < 4; k++) sm.cyl(5.9 + k * 0.28, 0.62, O.v0 + 0.12, 0.05, 0.03, 0.05, DARK, 8).cyl(5.9 + k * 0.28, 0.67, O.v0 + 0.12, 0.03, 0.09, 0.2 + (k % 2) * 0.08, BRAND.yellow, 8);
    this.#sign(7.7, 2.75, O.v0 + 0.08, 3.2, 0.5, 0, 'garage');
  }

  // ------------------------------------------------------------------ pátio
  #yard(ext, eq) {
    // pneus empilhados e barris na frente, longe do caminho dos portões
    for (const [x, z, n] of [[-9.2, F + 0.7, 4], [-8.4, F + 0.8, 3], [10.9, F + 0.8, 3]]) this.#stack(eq, x, z, n, x > 0 ? 1 : -1);
    ext.box(-10.6, 0, -13.4, 0.9, 1.1, 1.7, '#1f7a3f').box(-10.6, 1.1, -13.4, 0.96, 0.08, 1.76, DARK);     // caçamba de sucata
    ext.box(-10.7, 0, -18.5, 1.1, 1.2, 2.6, '#6d7278');                                                    // gaiola de escapamentos velhos
    for (let k = 0; k < 7; k++) ext.bar([-10.9 + (k % 3) * 0.2, 1.22 + (k % 2) * 0.1, -19.6], [-10.7 + (k % 2) * 0.2, 1.3 + (k % 3) * 0.08, -17.3], 0.09, k % 2 ? '#8c6a4a' : STEEL);
  }

  solids() {
    const rects = driftWorkshopRects(this.site), at = (x, z, hw, hd) => { const { u, v, rot } = this.site; return { u: u + x * cos(rot) + z * sin(rot), v: v - x * sin(rot) + z * cos(rot), hw, hd, rot, tag: 'pátio da oficina' }; };
    return [...rects, at(-8.8, F + 0.75, 0.75, 0.4), at(10.9, F + 0.8, 0.34, 0.34), at(GURU_SPOT.u, GURU_SPOT.v, 0.22, 0.22), at(-10.65, -13.4, 0.5, 0.9), at(-10.7, -18.5, 0.55, 1.3)];
  }

  // ------------------------------------------------------------------ carros em manutenção
  /** Carros de verdade do jogo (poucos e só com o jogador por perto): no segundo elevador, na vaga do box e no pedestal. */
  updateCars(game, focus, extra = []) {
    const d = Math.hypot(focus.x - this.frame.x, focus.z - this.frame.z), on = this.carsOn ? d < 150 : d < 110;
    if (!this.display) { if (!on) return; this.display = new DisplayCars(game); }
    this.display.setNight(this.cx.night);
    if (on === this.carsOn) return;
    this.carsOn = on;
    if (!on) return this.display.clear();
    const c = D.liftCar, p = this.frame.worldPoint(c.u, c.v);
    this.display.set([{ key: 'elevador', carId: 'mustang', look: {}, shadow: false, x: p.x, z: p.z, h: this.frame.heading(0, 1), y: c.y - 0.02 }, ...extra]);
  }

  dispose() {
    this.display?.clear();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}
