import { Mesh, MeshStandardMaterial, DoubleSide } from 'three';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { put } from './RestKit.js';

/**
 * Base arquitetônica do complexo (posto, loja e restaurante): materiais com textura, caixas com UV em metros e,
 * principalmente, `wall()`: uma parede com vãos de janela e porta. Tudo é derivado da geometria da parede:
 *
 *  - os trechos de parede (pilares entre vãos, peitoril e verga) são caixas que se encaixam sem sobreposição;
 *  - cada vão ganha a moldura de alumínio, os montantes e o vidro dentro do próprio vão (um plano na meia espessura);
 *  - o peitoril de pedra, o rodapé de pedra e o revestimento externo seguem a mesma lista de trechos;
 *  - a colisão (retângulos) é o contorno da parede menos as portas.
 *
 * Referencial: (a, b) como em RestLayout.js (a ao longo da ponte, b à esquerda); (a, b, y) é destro, então a face
 * externa de cada caixa é a de enrolamento anti-horário. Um canto (a, b) vira mundo por Mapper.xz (a acompanha a curva).
 */
const WALL_CORE_OVERLAP = 0.0;

export function createArch(cx) {
  const { M } = cx, { Buf } = cx.kit;
  const tmp = { x: 0, z: 0 };
  const P = (a, b) => { const p = M.xz(a, b, tmp); return [p.x, p.z]; };
  const H = a => M.heading(a);
  const T = (w, h, draw) => createCanvasTexture(w, h, draw);
  const std = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const lit = (mat, day, night) => cx.glow(mat, day, night);
  const rnd = (() => { let s = 91237; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

  // ---------------------------------------------------------------- texturas (tile = metros que a textura cobre)
  const tex = {
    stucco: T(256, 256, (g, w, h) => { noiseFill(g, w, h, '#d9c8a8', 12000, 0.07); g.fillStyle = 'rgba(110,90,60,.05)'; for (let i = 0; i < 40; i++) g.fillRect(rnd() * w, 0, 1 + rnd() * 2, h); }),
    stone: T(512, 512, (g, w, h) => {
      const rows = 8, rh = h / rows;
      for (let r = 0; r < rows; r++) {
        let x = -rnd() * 60;
        while (x < w) {
          const bw = 70 + rnd() * 90, v = 78 + rnd() * 26;
          g.fillStyle = `rgb(${v + 10},${v + 4},${v - 4})`, g.fillRect(x + 2, r * rh + 2, bw - 4, rh - 4);
          x += bw;
        }
      }
      noiseFill(g, w, h, 'rgba(0,0,0,0)', 5000, 0.12);
    }),
    slats: T(256, 256, (g, w, h) => {
      const n = 8, sw = w / n;
      for (let i = 0; i < n; i++) {
        const v = 100 + rnd() * 26;
        g.fillStyle = `rgb(${v + 30},${v - 8},${v - 52})`, g.fillRect(i * sw + 3, 0, sw - 6, h);
        g.fillStyle = 'rgba(60,30,10,.35)';
        for (let k = 0; k < 7; k++) g.fillRect(i * sw + 4 + rnd() * (sw - 10), 0, 1, h);
        g.fillStyle = '#26160c', g.fillRect(i * sw, 0, 3, h);
      }
    }),
    panel: T(256, 256, (g, w, h) => {
      g.fillStyle = '#f6f6f4', g.fillRect(0, 0, w, h);
      noiseFill(g, w, h, 'rgba(0,0,0,0)', 1200, 0.03);
      g.fillStyle = '#8f9196', g.fillRect(0, 0, w, 3), g.fillRect(0, 0, 3, h), g.fillRect(w / 2 - 1, 0, 3, h);
    }),
    porcelain: T(256, 256, (g, w, h) => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const v = 205 + rnd() * 12; g.fillStyle = `rgb(${v},${v - 5},${v - 16})`, g.fillRect(i * 64 + 1, j * 64 + 1, 62, 62); }
      g.fillStyle = '#9d9788';
      for (let i = 0; i <= 4; i++) g.fillRect(i * 64 - 1, 0, 2, h), g.fillRect(0, i * 64 - 1, w, 2);
      noiseFill(g, w, h, 'rgba(0,0,0,0)', 1500, 0.04);
    }),
    woodFloor: T(256, 256, (g, w, h) => {
      const n = 12, ph = h / n;
      for (let r = 0; r < n; r++) {
        let x = -rnd() * 128;
        while (x < w) {
          const bw = 110 + rnd() * 90, v = 108 + rnd() * 30;
          g.fillStyle = `rgb(${v + 34},${v - 4},${v - 52})`, g.fillRect(x + 1, r * ph + 1, bw - 2, ph - 2);
          x += bw;
        }
      }
      noiseFill(g, w, h, 'rgba(0,0,0,0)', 3000, 0.1);
    }),
    vinyl: T(256, 256, (g, w, h) => {
      g.fillStyle = '#dedcd6', g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const v = 214 + rnd() * 14; g.fillStyle = `rgb(${v},${v - 2},${v - 6})`, g.fillRect(i * 64 + 1, j * 64 + 1, 62, 62); }
      noiseFill(g, w, h, 'rgba(0,0,0,0)', 1400, 0.05);
    }),
    ceiling: T(128, 128, (g, w, h) => {
      g.fillStyle = '#efeee9', g.fillRect(0, 0, w, h);
      noiseFill(g, w, h, 'rgba(0,0,0,0)', 800, 0.05);
      g.fillStyle = '#b9b8b2', g.fillRect(0, 0, w, 2), g.fillRect(0, 0, 2, h);
    }),
    roof: T(128, 128, (g, w, h) => noiseFill(g, w, h, '#4d5054', 3000, 0.1)),
    seam: T(128, 128, (g, w, h) => {
      g.fillStyle = '#bfc4c9', g.fillRect(0, 0, w, h);
      g.fillStyle = '#8d939a';
      for (let i = 0; i < 4; i++) g.fillRect(i * 32, 0, 3, h);
    }),
    products: T(256, 128, (g, w, h) => {
      const cols = ['#d6322b', '#f2b01c', '#2b7fd0', '#3aa655', '#f26d1c', '#f4f2ec', '#7a3fa0', '#14367a'];
      g.fillStyle = '#d8d6d0', g.fillRect(0, 0, w, h);
      for (let r = 0; r < 4; r++) {
        g.fillStyle = '#b9b7b0', g.fillRect(0, r * 32 + 28, w, 4);
        for (let x = 2; x < w - 8; x += 12) {
          g.fillStyle = cols[Math.floor(rnd() * cols.length)];
          const ph = 14 + rnd() * 12;
          g.fillRect(x, r * 32 + 28 - ph, 9, ph);
        }
      }
    }),
    brass: T(64, 64, (g, w, h) => noiseFill(g, w, h, '#b88a3a', 300, 0.1)),
  };

  // textos e identidade (azul-marinho e laranja, como a cobertura)
  const NAVY = '#0b2f6b', ORANGE = '#f28a1c';
  const sprite = {
    fascia: T(1024, 96, (g, w, h) => {
      g.fillStyle = NAVY, g.fillRect(0, 0, w, h);
      g.fillStyle = ORANGE, g.fillRect(0, h - 14, w, 14);
      g.fillStyle = '#fff', g.font = 'bold 54px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText('POSTO  MARÉ ALTA  ·  COMBUSTÍVEL  ·  24 H', w / 2, h / 2 - 6);
    }),
    logo: T(640, 128, (g, w, h) => {
      g.fillStyle = NAVY, g.fillRect(0, 0, w, h);
      g.strokeStyle = ORANGE, g.lineWidth = 6, g.beginPath();
      for (let x = 18; x <= 150; x += 4) g.lineTo(x, 64 + Math.sin(x / 11) * 12);
      g.stroke();
      g.fillStyle = '#fff', g.font = 'bold 58px system-ui,sans-serif', g.textAlign = 'left', g.textBaseline = 'middle';
      g.fillText('MARÉ ALTA', 170, 60);
      g.fillStyle = ORANGE, g.font = 'bold 40px system-ui,sans-serif', g.textAlign = 'right', g.fillText('24 H', w - 24, 64);
    }),
    pump: T(128, 256, (g, w, h) => {
      g.fillStyle = '#eceae4', g.fillRect(0, 0, w, h);
      g.fillStyle = NAVY, g.fillRect(0, 0, w, 46);
      g.fillStyle = ORANGE, g.fillRect(0, 46, w, 6);
      g.fillStyle = '#fff', g.font = 'bold 21px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText('MARÉ ALTA', w / 2, 24);
      g.fillStyle = '#10151b', g.fillRect(14, 66, w - 28, 70);
      g.fillStyle = '#7dff9a', g.font = 'bold 26px monospace', g.fillText('00,00', w / 2, 90), g.font = 'bold 18px monospace', g.fillText('0,000 L', w / 2, 118);
      g.fillStyle = '#c9ccd0', g.fillRect(24, 152, w - 48, 22);
      g.fillStyle = '#2a2f36', g.fillRect(40, 192, w - 80, 48);
    }),
    totem: T(256, 1024, (g, w, h) => {
      g.fillStyle = NAVY, g.fillRect(0, 0, w, h);
      g.fillStyle = ORANGE, g.fillRect(0, 232, w, 10), g.fillRect(0, 880, w, 10);
      g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = 'bold 66px system-ui,sans-serif', g.fillText('MARÉ', w / 2, 80), g.fillText('ALTA', w / 2, 150);
      g.strokeStyle = ORANGE, g.lineWidth = 8, g.beginPath();
      for (let x = 30; x <= 226; x += 4) g.lineTo(x, 200 + Math.sin(x / 14) * 9);
      g.stroke();
      [['GASOLINA', '5,89'], ['ETANOL', '3,99'], ['DIESEL S10', '6,09'], ['DIESEL S500', '5,95']].forEach(([n, p], i) => {
        const y = 290 + i * 120;
        g.fillStyle = '#10151b', g.fillRect(14, y - 44, w - 28, 104);
        g.fillStyle = '#fff', g.font = 'bold 28px system-ui,sans-serif', g.fillText(n, w / 2, y - 18);
        g.fillStyle = '#ffd84a', g.font = 'bold 54px monospace', g.fillText(p, w / 2, y + 28);
      });
      g.fillStyle = '#fff', g.font = 'bold 34px system-ui,sans-serif', g.fillText('RESTAURANTE', w / 2, 940), g.fillText('LOJA · BANHO', w / 2, 988);
    }),
    shopSign: T(1024, 160, (g, w, h) => {
      g.fillStyle = '#f6f6f4', g.fillRect(0, 0, w, h);
      g.fillStyle = ORANGE, g.fillRect(0, 0, 36, h), g.fillRect(w - 36, 0, 36, h);
      g.fillStyle = NAVY, g.font = 'bold 76px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText('MARÉ ALTA', w * 0.3, h / 2 + 4);
      g.fillStyle = ORANGE, g.font = 'bold 44px system-ui,sans-serif', g.fillText('CONVENIÊNCIA 24 H', w * 0.7, h / 2 + 4);
    }),
    restSign: T(1024, 256, (g, w, h) => {
      g.fillStyle = '#1b1008', g.fillRect(0, 0, w, h);
      g.fillStyle = '#b88a3a', g.fillRect(0, 0, w, 6), g.fillRect(0, h - 6, w, 6);
      g.fillStyle = '#ffcf6b', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = 'bold 44px system-ui,sans-serif', g.fillText('RESTAURANTE', w / 2, 62);
      g.fillStyle = '#fff6e0', g.font = 'italic bold 118px Georgia,serif', g.fillText('Sabor do Mar', w / 2, 160);
    }),
    menu: T(512, 640, (g, w, h) => {
      g.fillStyle = '#17120e', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d9a441', g.lineWidth = 6, g.strokeRect(12, 12, w - 24, h - 24);
      g.textAlign = 'center', g.fillStyle = '#ffcf6b', g.font = 'bold 44px Georgia,serif', g.fillText('CARDÁPIO', w / 2, 70);
      g.textAlign = 'left', g.fillStyle = '#f4ead6', g.font = '28px system-ui,sans-serif';
      [['Prato feito', '28'], ['Feijoada completa', '38'], ['Moqueca de peixe', '62'], ['Filé à parmegiana', '44'], ['Frango grelhado', '32'], ['Buffet por kg', '79'], ['Suco natural', '9'], ['Pudim da casa', '12']]
        .forEach(([n, p], i) => { g.fillText(n, 36, 140 + i * 56), g.textAlign = 'right', g.fillText('R$ ' + p, w - 36, 140 + i * 56), g.textAlign = 'left'; });
    }),
    poster: T(256, 384, (g, w, h) => {
      g.fillStyle = ORANGE, g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff', g.textAlign = 'center', g.font = 'bold 54px system-ui,sans-serif', g.fillText('CAFÉ', w / 2, 90), g.fillText('+ PÃO', w / 2, 150);
      g.fillStyle = NAVY, g.font = 'bold 70px system-ui,sans-serif', g.fillText('R$ 9', w / 2, 270);
    }),
  };
  cx.totemTex = sprite.totem;

  // ---------------------------------------------------------------- materiais
  const mats = {
    stucco: std(0xffffff, { map: tex.stucco, roughness: 0.92 }),
    stone: std(0xffffff, { map: tex.stone, roughness: 0.95 }),
    slats: std(0xffffff, { map: tex.slats, roughness: 0.65 }),
    panelWhite: std(0xf3f2ee, { map: tex.panel, roughness: 0.4 }),
    panelNavy: std(0x14367a, { map: tex.panel, roughness: 0.4 }),
    panelOrange: std(0xf28a1c, { map: tex.panel, roughness: 0.45 }),
    plaster: lit(std(0xefe3cb, { roughness: 0.9, emissive: 0xf2e6cf }), 0.3, 0.3),
    plasterGreen: lit(std(0x5d7a63, { roughness: 0.9, emissive: 0x5d7a63 }), 0, 0.2),
    concrete: std(0xcfcdc7, { roughness: 0.9 }),
    frame: std(0x24272c, { metalness: 0.6, roughness: 0.42 }),
    steel: std(0xb7bcc2, { metalness: 0.75, roughness: 0.35 }),
    brass: std(0xffffff, { map: tex.brass, metalness: 0.8, roughness: 0.35 }),
    white: std(0xf1efe9, { roughness: 0.55 }),
    navy: std(0x0b2f6b, { roughness: 0.55 }),
    orange: std(0xf28a1c, { roughness: 0.55 }),
    dark: std(0x2a2f36, { roughness: 0.6 }),
    wood: lit(std(0x8a5a35, { roughness: 0.7, emissive: 0x8a5a35 }), 0, 0.3),
    counter: lit(std(0x2b3a4a, { roughness: 0.5, emissive: 0x2b3a4a }), 0, 0.3),
    cream: std(0xe9dfc9, { roughness: 0.6 }),
    leaf: std(0x2f6b2f, { roughness: 1 }),
    terracotta: std(0x9c5a3c, { roughness: 0.9 }),
    roofMem: std(0xffffff, { map: tex.roof, roughness: 0.95 }),
    seam: std(0xffffff, { map: tex.seam, metalness: 0.5, roughness: 0.4 }),
    ceiling: lit(std(0xffffff, { map: tex.ceiling, roughness: 0.9, emissive: 0xf4ecdc, emissiveMap: tex.ceiling }), 0.5, 0.5),
    floorRest: lit(new MeshStandardMaterial({ map: tex.woodFloor, roughness: 0.6, emissive: 0xffe6c0, emissiveMap: tex.woodFloor, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0.3, 0.35),
    floorKitchen: lit(new MeshStandardMaterial({ map: tex.porcelain, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex.porcelain, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0.3, 0.35),
    floorShop: lit(new MeshStandardMaterial({ map: tex.vinyl, roughness: 0.55, emissive: 0xffffff, emissiveMap: tex.vinyl, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0.3, 0.4),
    products: lit(std(0xffffff, { map: tex.products, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex.products }), 0, 0.5),
    fridgeInner: lit(std(0xdfeaf2, { roughness: 0.6, emissive: 0xcfe6ff }), 0.15, 0.9),
    ledPanel: lit(std(0xfff1d0, { roughness: 0.4, emissive: 0xffe9b8 }), 0.7, 2.4),
    ledStrip: lit(std(0xfff7e6, { roughness: 0.4, emissive: 0xfff0d0 }), 0.7, 2.8),
    glass: new MeshStandardMaterial({ color: 0x7fa6bd, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
    glassDoor: new MeshStandardMaterial({ color: 0x8db5c8, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
    fascia: lit(new MeshStandardMaterial({ map: sprite.fascia, emissiveMap: sprite.fascia, emissive: 0xffffff, roughness: 0.55 }), 0, 0.7),
    logo: lit(new MeshStandardMaterial({ map: sprite.logo, emissiveMap: sprite.logo, emissive: 0xffffff, roughness: 0.5 }), 0, 0.9),
    totem: lit(new MeshStandardMaterial({ map: sprite.totem, emissiveMap: sprite.totem, emissive: 0xffffff, roughness: 0.55 }), 0, 0.8),
    pumpFace: lit(new MeshStandardMaterial({ map: sprite.pump, emissiveMap: sprite.pump, emissive: 0xffffff, roughness: 0.55 }), 0, 0.5),
    shopSign: lit(new MeshStandardMaterial({ map: sprite.shopSign, emissiveMap: sprite.shopSign, emissive: 0xffffff, roughness: 0.5 }), 0.05, 1.1),
    restSign: lit(new MeshStandardMaterial({ map: sprite.restSign, emissiveMap: sprite.restSign, emissive: 0xffffff, roughness: 0.5 }), 0.1, 1.1),
    menu: lit(new MeshStandardMaterial({ map: sprite.menu, emissiveMap: sprite.menu, emissive: 0xffffff, roughness: 0.55 }), 0.05, 0.8),
    poster: lit(new MeshStandardMaterial({ map: sprite.poster, emissiveMap: sprite.poster, emissive: 0xffffff, roughness: 0.55 }), 0.1, 0.8),
  };
  const TILE = { stucco: 3, stone: 2.4, slats: 1.2, panelWhite: 2.4, panelNavy: 2.4, panelOrange: 2.4, floorRest: 2.4, floorKitchen: 3.2, floorShop: 2.4, ceiling: 1.2, roofMem: 3, seam: 2, products: 2.4, brass: 1 };

  // ---------------------------------------------------------------- malhas (uma por material)
  const bufs = {};
  /** Buf de um material; `up`: normais para cima (pisos); `cast`: projeta sombra. */
  const buf = (name, material = mats[name], opts = {}) => {
    if (bufs[name]) return bufs[name];
    const b = bufs[name] = new Buf();
    b.tile = TILE[name] ?? 2;
    cx.extra.push({ buf: b, material, opts: { cast: opts.cast ?? !/^glass|floor/.test(name), up: !!opts.up } });
    return b;
  };
  const B = new Proxy({}, { get: (_, name) => buf(name, mats[name], /^floor/.test(name) ? { up: true, cast: false } : {}) });

  const face = (Bf, k, pts, uvs) => {
    const i = Bf.count;
    for (let j = 0; j < 4; j++) Bf.vert(pts[j][0], pts[j][1], pts[j][2], uvs[j][0] * k, uvs[j][1] * k);
    Bf.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  /** Caixa alinhada a (a, b): de a0 a a1, b0 a b1, y0 a y1; UV em metros / tile do material. */
  function box(Bf, a0, a1, b0, b1, y0, y1, { bottom = false } = {}) {
    if (a1 < a0) [a0, a1] = [a1, a0];
    if (b1 < b0) [b0, b1] = [b1, b0];
    const k = 1 / (Bf.tile || 2), W = (a, b, y) => { const p = P(a, b); return [p[0], y, p[1]]; };
    face(Bf, k, [W(a1, b0, y0), W(a1, b1, y0), W(a1, b1, y1), W(a1, b0, y1)], [[b0, y0], [b1, y0], [b1, y1], [b0, y1]]);
    face(Bf, k, [W(a0, b0, y0), W(a0, b0, y1), W(a0, b1, y1), W(a0, b1, y0)], [[b0, y0], [b0, y1], [b1, y1], [b1, y0]]);
    face(Bf, k, [W(a0, b1, y0), W(a0, b1, y1), W(a1, b1, y1), W(a1, b1, y0)], [[a0, y0], [a0, y1], [a1, y1], [a1, y0]]);
    face(Bf, k, [W(a0, b0, y0), W(a1, b0, y0), W(a1, b0, y1), W(a0, b0, y1)], [[a0, y0], [a1, y0], [a1, y1], [a0, y1]]);
    face(Bf, k, [W(a0, b0, y1), W(a1, b0, y1), W(a1, b1, y1), W(a0, b1, y1)], [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]);
    if (bottom) face(Bf, k, [W(a0, b0, y0), W(a0, b1, y0), W(a1, b1, y0), W(a1, b0, y0)], [[a0, b0], [a0, b1], [a1, b1], [a1, b0]]);
  }
  /** Piso plano (normal para cima) em y. */
  function floor(Bf, a0, a1, b0, b1, y) {
    const k = 1 / (Bf.tile || 2), W = (a, b) => { const p = P(a, b); return [p[0], y, p[1]]; };
    face(Bf, k, [W(a0, b0), W(a1, b0), W(a1, b1), W(a0, b1)], [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]);
  }
  /** Retângulo vertical entre (a0, b0) e (a1, b1), de y0 a y1 (vidro, cartaz): dupla face. */
  function quad(Bf, a0, b0, a1, b1, y0, y1) {
    const i = Bf.count;
    for (const [a, b, y] of [[a0, b0, y0], [a1, b1, y0], [a1, b1, y1], [a0, b0, y1]]) { const p = P(a, b); Bf.vert(p[0], y, p[1], 0, 0); }
    Bf.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  /** Cilindro vertical (coluna, vaso) centrado em (a, b). */
  function cyl(Bf, a, b, y0, y1, r) {
    const p = M.xz(a, b);
    Bf.add(cx.cyl, put(p.x, (y0 + y1) / 2, p.z, 0, r, y1 - y0, r));
  }
  /** Colisão retangular (a0..a1 x b0..b1). */
  function solid(a0, a1, b0, b1) {
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, p = M.xz(ca, cb), h = H(ca);
    cx.rects.push([p.x, p.z, Math.cos(h), -Math.sin(h), Math.abs(b1 - b0) / 2, Math.abs(a1 - a0) / 2]);
  }
  /** Cartaz (plano com textura própria) em (a, b, y) voltado para `face` ('a+', 'a-', 'b+', 'b-'). */
  function sign(a, b, y, w, h, faceDir, material) {
    const p = M.xz(a, b), rot = { 'a+': 0, 'a-': Math.PI, 'b+': Math.PI / 2, 'b-': -Math.PI / 2 }[faceDir];
    const m = new Mesh(cx.plane, material);
    m.scale.set(w, h, 1), m.position.set(p.x, y, p.z), m.rotation.y = H(a) + rot;
    cx.group.add(m);
    return m;
  }

  // ---------------------------------------------------------------- parede com vãos
  /**
   * Parede reta entre `from` e `to` ([a, b]; alinhada a um eixo), espessura `t`, altura `h` a partir de `y0`.
   * `out` (+1 / -1) é o lado externo ao longo do eixo transversal (b se a parede corre em a; a se corre em b).
   * Camadas: miolo (`core`, visto por dentro), revestimento externo (`skin`, espessura `skinT`) e rodapé de pedra
   * (`plinth` m de altura, sempre por fora). `openings`: [{ u0, u1, sill, head, kind: 'window' | 'door' | 'store', pane }].
   */
  function wall(s) {
    const { from, to, t, h, y0 = 0, out = 1, core = 'plaster', skin = 'stucco', skinT = 0.1, plinth = 0, openings = [], solids = true, sills = true } = s;
    const alongA = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]);
    const len = alongA ? Math.abs(to[0] - from[0]) : Math.abs(to[1] - from[1]), dir = (alongA ? Math.sign(to[0] - from[0]) : Math.sign(to[1] - from[1])) || 1;
    const ops = [...openings].sort((p, q) => p.u0 - q.u0), yTop = y0 + h;
    // caixa em (u0..u1) x (n0..n1) x (ya..yb); n é o afastamento da linha de centro, positivo para fora
    const put3 = (Bf, u0, u1, n0, n1, ya, yb, o = {}) => {
      const v0 = dir > 0 ? u0 : -u0, v1 = dir > 0 ? u1 : -u1;
      const n_a = out * n0, n_b = out * n1;
      if (alongA) box(Bf, from[0] + v0, from[0] + v1, from[1] + n_a, from[1] + n_b, ya, yb, o);
      else box(Bf, from[0] + n_a, from[0] + n_b, from[1] + v0, from[1] + v1, ya, yb, o);
    };
    const qd = (Bf, u0, u1, n, ya, yb) => {
      const v0 = dir > 0 ? u0 : -u0, v1 = dir > 0 ? u1 : -u1;
      if (alongA) quad(Bf, from[0] + v0, from[1] + out * n, from[0] + v1, from[1] + out * n, ya, yb);
      else quad(Bf, from[0] + out * n, from[1] + v0, from[0] + out * n, from[1] + v1, ya, yb);
    };
    const layers = (u0, u1, ya, yb) => {
      if (u1 - u0 < 1e-3 || yb - ya < 1e-3) return;
      put3(B[core], u0, u1, -t / 2, t / 2, ya, yb);
      if (skin) put3(B[skin], u0, u1, t / 2, t / 2 + skinT, ya, yb);
      if (plinth > 0 && ya < y0 + plinth) put3(B.stone, u0, u1, t / 2, t / 2 + skinT + 0.04, ya, Math.min(yb, y0 + plinth));
    };
    let cur = 0;
    for (const o of ops) {
      layers(cur, o.u0, y0, yTop);                                  // pilar entre vãos
      layers(o.u0, o.u1, y0, y0 + o.sill);                          // peitoril
      layers(o.u0, o.u1, y0 + o.head, yTop);                        // verga
      cur = o.u1;
    }
    layers(cur, len, y0, yTop);
    // esquadrias: moldura, montantes, vidro e acessórios, tudo dentro do vão
    const fw = 0.065, fd = Math.min(t * 0.55, 0.16);
    for (const o of ops) {
      const door = o.kind === 'door', ya = y0 + o.sill, yb = y0 + o.head, w = o.u1 - o.u0;
      const F = B.frame;
      put3(F, o.u0, o.u0 + fw, -fd / 2, fd / 2, ya, yb), put3(F, o.u1 - fw, o.u1, -fd / 2, fd / 2, ya, yb);
      put3(F, o.u0, o.u1, -fd / 2, fd / 2, yb - fw, yb);
      if (!door) put3(F, o.u0, o.u1, -fd / 2, fd / 2, ya, ya + fw);
      const nPanes = Math.max(1, Math.round(w / (o.pane ?? 2.2)));
      for (let i = 1; i < nPanes; i++) { const u = o.u0 + w * i / nPanes; put3(F, u - 0.022, u + 0.022, -fd / 2, fd / 2, ya, yb); }
      const transom = o.transom ?? (o.kind === 'store' || door ? 0.5 : 0);
      if (transom) put3(F, o.u0, o.u1, -fd / 2, fd / 2, yb - transom - 0.03, yb - transom + 0.03);
      qd(B[door ? 'glassDoor' : 'glass'], o.u0 + fw, o.u1 - fw, 0, door ? ya + 0.02 : ya + fw, yb - fw);
      if (door) {   // folhas de correr: batente central, barras de empurrar, rodapé metálico e soleira
        const mid = (o.u0 + o.u1) / 2;
        put3(F, mid - 0.04, mid + 0.04, -fd / 2, fd / 2, ya, yb - transom);
        for (const side of [-1, 1]) {
          put3(B.steel, mid + side * 0.35 - 0.02, mid + side * 0.35 + 0.02, t / 2 - 0.02, t / 2 + 0.07, ya + 0.9, ya + 1.3);
          put3(F, o.u0 + fw, mid - 0.04, -fd / 2, fd / 2, ya, ya + 0.22), put3(F, mid + 0.04, o.u1 - fw, -fd / 2, fd / 2, ya, ya + 0.22);
        }
        put3(B.concrete, o.u0, o.u1, -t / 2, t / 2 + 0.7, y0, y0 + 0.04);
      } else if (sills) {   // peitoril de pedra, saliente
        put3(B.stone, o.u0 - 0.07, o.u1 + 0.07, t / 2 - 0.02, t / 2 + skinT + 0.12, ya - 0.07, ya);
      }
    }
    // colisão: o contorno menos as portas
    if (solids) {
      let c2 = 0;
      const doors = ops.filter(o => o.kind === 'door');
      const seg = (u0, u1) => {
        if (u1 - u0 < 0.05) return;
        const v0 = dir > 0 ? u0 : -u0, v1 = dir > 0 ? u1 : -u1;
        if (alongA) solid(from[0] + v0, from[0] + v1, from[1] - t / 2, from[1] + t / 2);
        else solid(from[0] - t / 2, from[0] + t / 2, from[1] + v0, from[1] + v1);
      };
      for (const d of doors) seg(c2, d.u0), c2 = d.u1;
      seg(c2, len);
    }
    return { len };
  }

  /** Vão de janelas regulares ao longo de [u0, u1] (módulo `bay`, vidro `w`); devolve a lista de vãos. */
  const bays = (u0, u1, bay, w, sill, head, extra = {}) => {
    const n = Math.max(1, Math.floor((u1 - u0) / bay)), start = u0 + ((u1 - u0) - n * bay) / 2 + (bay - w) / 2, out = [];
    for (let i = 0; i < n; i++) out.push({ u0: start + i * bay, u1: start + i * bay + w, sill, head, kind: 'window', ...extra });
    return out;
  };

  /** Telhado plano: laje, platibanda com cobertura (pingadeira), rufo e calha. */
  function roof({ a0, a1, b0, b1, y, th = 0.35, parapet = 0.7, pt = 0.25, drop = 0.18 }) {
    box(B.concrete, a0 - drop, a1 + drop, b0 - drop, b1 + drop, y, y + th, { bottom: true });
    box(B.roofMem, a0 + pt, a1 - pt, b0 + pt, b1 - pt, y + th, y + th + 0.04);
    const cap = (x0, x1, z0, z1) => { box(B.stucco, x0, x1, z0, z1, y + th, y + th + parapet); box(B.concrete, x0 - 0.06, x1 + 0.06, z0 - 0.06, z1 + 0.06, y + th + parapet, y + th + parapet + 0.07); };
    cap(a0, a1, b0, b0 + pt), cap(a0, a1, b1 - pt, b1), cap(a0, a0 + pt, b0 + pt, b1 - pt), cap(a1 - pt, a1, b0 + pt, b1 - pt);
    // rufo (chapa dobrada) na base da platibanda e calha na borda da laje
    box(B.frame, a0 - drop - 0.04, a1 + drop + 0.04, b0 - drop - 0.07, b0 - drop, y - 0.06, y + 0.06);
    box(B.frame, a0 - drop - 0.04, a1 + drop + 0.04, b1 + drop, b1 + drop + 0.07, y - 0.06, y + 0.06);
  }

  /** Lixeira (cilindro com tampa), vaso com arbusto e banco: pequenos itens de calçada. */
  const props = {
    bin: (a, b) => { cyl(B.dark, a, b, 0, 0.8, 0.28); cyl(B.steel, a, b, 0.8, 0.86, 0.3); cx.circles.push([...(({ x, z }) => [x, z])(M.xz(a, b)), 0.35]); },
    planter: (a, b, la = 1.4, wb = 0.7) => {
      box(B.concrete, a - la / 2, a + la / 2, b - wb / 2, b + wb / 2, 0, 0.55);
      box(B.leaf, a - la / 2 + 0.08, a + la / 2 - 0.08, b - wb / 2 + 0.08, b + wb / 2 - 0.08, 0.55, 1.05);
      solid(a - la / 2, a + la / 2, b - wb / 2, b + wb / 2);
    },
    bench: (a, b, along = 'a', len = 1.8) => {
      const [la, wb] = along === 'a' ? [len, 0.5] : [0.5, len];
      box(B.wood, a - la / 2, a + la / 2, b - wb / 2, b + wb / 2, 0.42, 0.5);
      for (const s of [-1, 1]) box(B.frame, a + (along === 'a' ? s * (len / 2 - 0.15) : 0) - 0.04, a + (along === 'a' ? s * (len / 2 - 0.15) : 0) + 0.04, b + (along === 'a' ? 0 : s * (len / 2 - 0.15)) - 0.04, b + (along === 'a' ? 0 : s * (len / 2 - 0.15)) + 0.04, 0, 0.42);
    },
  };

  const bx = (Bf, a, b, y0, y1, la, wb) => box(Bf, a - la / 2, a + la / 2, b - wb / 2, b + wb / 2, y0, y1);
  void WALL_CORE_OVERLAP;
  return { mats, B, buf, box, floor, quad, cyl, solid, sign, wall, bays, roof, props, bx, pos: (a, b) => M.xz(a, b), H, P };
}
