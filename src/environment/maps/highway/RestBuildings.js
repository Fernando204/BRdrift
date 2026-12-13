import { Mesh, MeshStandardMaterial, SphereGeometry, InstancedMesh, Matrix4, Color, DoubleSide, CylinderGeometry, ConeGeometry, Vector3, Quaternion } from 'three';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { seededRandom } from '../../../utils/MathUtils.js';
import { CANOPY, SHOP, RESTAURANT, AVENUE_B, PLATFORM, S0, FACE, RING, pumpBays, CAR_LOT } from './RestLayout.js';
import { put } from './RestKit.js';

/**
 * Prédios do complexo Maré Alta: cobertura com 12 vagas de bomba (3 ilhas, 6 bombas de dois lados), loja de
 * conveniência, restaurante com interior (balcão, caixa, cozinha, mesas), totem, postes e paisagismo.
 * A identidade é azul-marinho com laranja (os postos da cidade são verde-petróleo).
 * Tudo é somado em poucas malhas por material (Buf) e os objetos repetitivos (árvores) são instanciados.
 */
const NAVY = '#0b2f6b', ORANGE = '#f28a1c', WHITE = '#f4f2ec';

export function buildBuildings(cx) {
  const { M, B, box, cyl, plane, hw } = cx;
  const { Buf } = cx.kit;
  const std = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const tex = (w, h, draw) => createCanvasTexture(w, h, draw);
  const litTex = (t, day, night) => cx.glow(new MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, roughness: 0.55 }), day, night);
  cx.extra = [];
  const mk = (name, material, opts = {}) => (cx.B[name] = new Buf(), cx.extra.push({ buf: cx.B[name], material, opts }), cx.B[name]);

  // ---------------------------------------------------------------- materiais
  const fascia = tex(1024, 96, (g, w, h) => {
    g.fillStyle = NAVY, g.fillRect(0, 0, w, h);
    g.fillStyle = ORANGE, g.fillRect(0, h - 14, w, 14);
    g.fillStyle = '#fff', g.font = 'bold 54px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillText('POSTO  MARÉ ALTA  ·  COMBUSTÍVEL  ·  24 H', w / 2, h / 2 - 6);
  });
  const pumpTex = tex(128, 256, (g, w, h) => {
    g.fillStyle = '#eceae4', g.fillRect(0, 0, w, h);
    g.fillStyle = NAVY, g.fillRect(0, 0, w, 46);
    g.fillStyle = ORANGE, g.fillRect(0, 46, w, 6);
    g.fillStyle = '#fff', g.font = 'bold 21px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillText('MARÉ ALTA', w / 2, 24);
    g.fillStyle = '#10151b', g.fillRect(14, 66, w - 28, 70);
    g.fillStyle = '#7dff9a', g.font = 'bold 26px monospace', g.fillText('00,00', w / 2, 90), g.font = 'bold 18px monospace', g.fillText('0,000 L', w / 2, 118);
    g.fillStyle = '#c9ccd0', g.fillRect(24, 152, w - 48, 22);
    g.fillStyle = '#2a2f36', g.fillRect(40, 192, w - 80, 48);
  });
  const totemTex = tex(256, 1024, (g, w, h) => {
    g.fillStyle = NAVY, g.fillRect(0, 0, w, h);
    g.fillStyle = ORANGE, g.fillRect(0, 232, w, 10), g.fillRect(0, 880, w, 10);
    g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
    g.font = 'bold 66px system-ui,sans-serif', g.fillText('MARÉ', w / 2, 80), g.fillText('ALTA', w / 2, 150);
    g.strokeStyle = ORANGE, g.lineWidth = 8, g.beginPath();
    for (let x = 30; x <= 226; x += 4) g.lineTo(x, 200 + Math.sin(x / 14) * 9);
    g.stroke();
    const rows = [['GASOLINA', '5,89'], ['ETANOL', '3,99'], ['DIESEL S10', '6,09'], ['DIESEL S500', '5,95']];
    rows.forEach(([n, p], i) => {
      const y = 290 + i * 120;
      g.fillStyle = '#10151b', g.fillRect(14, y - 44, w - 28, 104);
      g.fillStyle = '#fff', g.font = 'bold 28px system-ui,sans-serif', g.fillText(n, w / 2, y - 18);
      g.fillStyle = '#ffd84a', g.font = 'bold 54px monospace', g.fillText(p, w / 2, y + 28);
    });
    g.fillStyle = '#fff', g.font = 'bold 34px system-ui,sans-serif', g.fillText('RESTAURANTE', w / 2, 940), g.fillText('LOJA · BANHO', w / 2, 988);
  });
  cx.totemTex = totemTex;
  const shopSign = tex(512, 80, (g, w, h) => {
    g.fillStyle = ORANGE, g.fillRect(0, 0, w, h);
    g.fillStyle = NAVY, g.font = 'bold 44px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillText('CONVENIÊNCIA  24 H', w / 2, h / 2 + 2);
  });
  const restSign = tex(1024, 200, (g, w, h) => {
    g.fillStyle = '#1b0f0a', g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffcf6b', g.lineWidth = 8, g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#ffcf6b', g.textAlign = 'center', g.textBaseline = 'middle';
    g.font = 'bold 40px system-ui,sans-serif', g.fillText('RESTAURANTE', w / 2, 56);
    g.fillStyle = '#fff', g.font = 'bold 84px Georgia,serif', g.fillText('Sabor do Mar', w / 2, 130);
  });
  const menu = tex(512, 640, (g, w, h) => {
    g.fillStyle = '#17120e', g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9a441', g.lineWidth = 6, g.strokeRect(12, 12, w - 24, h - 24);
    g.textAlign = 'center', g.fillStyle = '#ffcf6b', g.font = 'bold 44px Georgia,serif', g.fillText('CARDÁPIO', w / 2, 70);
    g.textAlign = 'left', g.fillStyle = '#f4ead6', g.font = '28px system-ui,sans-serif';
    const items = [['Prato feito', '28'], ['Feijoada completa', '38'], ['Moqueca de peixe', '62'], ['Filé à parmegiana', '44'], ['Frango grelhado', '32'], ['Buffet por kg', '79'], ['Suco natural', '9'], ['Pudim da casa', '12']];
    items.forEach(([n, p], i) => { g.fillText(n, 36, 140 + i * 56), g.textAlign = 'right', g.fillText('R$ ' + p, w - 36, 140 + i * 56), g.textAlign = 'left'; });
  });
  const tile = tex(256, 256, (g, w, h) => {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) g.fillStyle = (i + j) % 2 ? '#e3ddd0' : '#c8bda9', g.fillRect(i * 32, j * 32, 32, 32);
    noiseFill(g, w, h, 'rgba(0,0,0,0)', 800, 0.04);
  });
  const stainless = tex(64, 64, (g, w, h) => { noiseFill(g, w, h, '#b9bec4', 400, 0.05); });
  const windowTex = tex(256, 128, (g, w, h) => {
    g.fillStyle = 'rgba(160,200,225,1)', g.fillRect(0, 0, w, h);
  });
  void windowTex;

  const mats = {
    white: std(0xf0eee8, { roughness: 0.6 }), navy: std(0x0b2f6b, { roughness: 0.55 }), orange: std(0xf28a1c, { roughness: 0.55 }),
    wood: std(0x8a5a35, { roughness: 0.7 }), dark: std(0x2a2f36, { roughness: 0.6 }), roofDark: std(0x6c6f73, { roughness: 0.9 }),
    steel: new MeshStandardMaterial({ map: stainless, color: 0xffffff, metalness: 0.7, roughness: 0.35 }),
    leaf: std(0x2f6b2f, { roughness: 1 }), cream: std(0xe9dfc9, { roughness: 0.8 }),
    floor: new MeshStandardMaterial({ map: tile, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    glass: new MeshStandardMaterial({ color: 0x8fc2e6, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide }),
    fascia: litTex(fascia, 0, 0.7), totem: litTex(totemTex, 0, 0.8), pumpFace: litTex(pumpTex, 0, 0.5),
    shopSign: litTex(shopSign, 0, 0.9), restSign: litTex(restSign, 0.1, 1.0), menu: litTex(menu, 0.05, 0.8),
    // interior aceso: o mesmo tom, com um brilho próprio à noite (sem luzes reais: custa nada)
    glowWall: cx.glow(std(0xf2e6cf, { roughness: 0.85, emissive: 0xf2e6cf }), 0, 0.35),
    glowFloor: cx.glow(new MeshStandardMaterial({ map: tile, roughness: 0.7, emissive: 0xffe6c0, emissiveMap: tile, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0, 0.45),
    glowWood: cx.glow(std(0x8a5a35, { roughness: 0.7, emissive: 0x8a5a35 }), 0, 0.3),
    glowCounter: cx.glow(std(0x2b3a4a, { roughness: 0.5, emissive: 0x2b3a4a }), 0, 0.3),
    ceilLamp: cx.glow(std(0xfff1d0, { roughness: 0.4, emissive: 0xffe1a0 }), 0.1, 2.2),
  };
  const buf = {};
  for (const [k, m] of Object.entries(mats)) {
    const opts = k === 'glass' ? { cast: false } : k === 'floor' || k === 'glowFloor' ? { up: true, cast: false } : {};
    buf[k] = mk('b_' + k, m, opts);
  }
  mk('b_glassPlanes', mats.glass, { cast: false });

  // ---------------------------------------------------------------- helpers
  const pos = (a, b) => M.xz(a, b);
  const H = a => M.heading(a);
  /** Caixa centrada em (a, b), do chão (y0) até y1; la ao longo da ponte, wb de lado; rot gira em torno do centro. */
  const bx = (Bf, a, b, y0, y1, la, wb, rot = 0) => { const p = pos(a, b); Bf.add(box, put(p.x, (y0 + y1) / 2, p.z, H(a) + rot, wb, y1 - y0, la)); };
  const cylAt = (Bf, a, b, y0, y1, r) => { const p = pos(a, b); Bf.add(cyl, put(p.x, (y0 + y1) / 2, p.z, 0, r, y1 - y0, r)); };
  /** Plano (cartaz) em (a, b, y) voltado para `face`: 'a+', 'a-', 'b+', 'b-'. */
  const sign = (a, b, y, w, h, face, material) => {
    const p = pos(a, b), rot = { 'a+': 0, 'a-': Math.PI, 'b+': Math.PI / 2, 'b-': -Math.PI / 2 }[face];
    const m = new Mesh(plane, material);
    m.scale.set(w, h, 1), m.position.set(p.x, y, p.z), m.rotation.y = H(a) + rot;
    cx.group.add(m);
    return m;
  };
  /** Obstáculo retangular (colisão) do mesmo tamanho de uma caixa. */
  const solid = (a, b, la, wb, rot = 0) => {
    const p = pos(a, b), h = H(a) + rot;
    cx.rects.push([p.x, p.z, Math.cos(h), -Math.sin(h), wb / 2, la / 2]);
  };
  const solidAt = (a, b, la, wb) => solid(a, b, la, wb);

  // ================================================================ COBERTURA E BOMBAS
  const C = CANOPY, bays = pumpBays();
  cx.bays = bays;
  // laje, fachada com letreiro nos 4 lados, painéis de luz e colunas
  bx(buf.white, C.a, C.b, C.h, C.h + 0.9, C.len, C.wid);
  bx(buf.roofDark, C.a, C.b, C.h + 0.9, C.h + 1.0, C.len - 1, C.wid - 1);
  sign(C.a, C.b - C.wid / 2 - 0.02, C.h + 0.45, C.len, 0.9, 'b-', mats.fascia);
  sign(C.a, C.b + C.wid / 2 + 0.02, C.h + 0.45, C.len, 0.9, 'b+', mats.fascia);
  sign(C.a - C.len / 2 - 0.02, C.b, C.h + 0.45, C.wid, 0.9, 'a-', mats.fascia);
  sign(C.a + C.len / 2 + 0.02, C.b, C.h + 0.45, C.wid, 0.9, 'a+', mats.fascia);
  bx(buf.orange, C.a, C.b - C.wid / 2 - 0.05, C.h - 0.05, C.h + 0.05, C.len + 0.2, 0.2);
  for (const dv of [-12, -4, 4, 12]) bx(B.lamp, C.a, C.b + dv, C.h - 0.08, C.h - 0.02, C.len - 4, 0.8);   // calhas de luz sob a cobertura
  for (const vi of C.islands) {
    const lenI = 30;
    bx(buf.orange, C.a, C.b + vi, 0.0, 0.22, lenI, 1.4);              // ilha elevada
    bx(buf.navy, C.a, C.b + vi, 0.22, 0.28, lenI + 0.2, 1.5);          // guarda de pintura
    solid(C.a, C.b + vi, lenI, 1.4);
    for (const side of [-1, 1]) { cylAt(buf.white, C.a + side * (C.len / 2 - 5), C.b + vi, 0.2, C.h, 0.36); cx.circles.push([pos(C.a + side * (C.len / 2 - 5), C.b + vi).x, pos(C.a + side * (C.len / 2 - 5), C.b + vi).z, 0.45]); }
    for (const u of C.pumpU) {
      bx(buf.white, C.a + u, C.b + vi, 0.22, 1.72, 0.95, 0.52);
      bx(buf.navy, C.a + u, C.b + vi, 1.72, 1.86, 1.0, 0.58);
      for (const side of [-1, 1]) sign(C.a + u, C.b + vi + side * 0.265, 1.0, 0.86, 1.4, side < 0 ? 'b-' : 'b+', mats.pumpFace);
      bx(buf.dark, C.a + u + 0.62, C.b + vi, 0.9, 1.1, 0.16, 0.2);   // suporte do bico
    }
  }
  // luzes no chão (poças), só à noite: uma por quadrante da cobertura
  for (const da of [-24, 0, 24]) for (const dv of [-8, 8]) {
    const p = pos(C.a + da, C.b + dv), h = H(C.a + da), n = B.pool.count;
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const ox = Math.cos(h) * i * 13 + Math.sin(h) * j * 13, oz = -Math.sin(h) * i * 13 + Math.cos(h) * j * 13;
      B.pool.vert(p.x + ox, 0.07, p.z + oz, i > 0 ? 1 : 0, j > 0 ? 1 : 0);
    }
    B.pool.upTri(n, n + 1, n + 2), B.pool.upTri(n + 1, n + 3, n + 2);
  }

  // ================================================================ LOJA DE CONVENIÊNCIA (face sul)
  const S = SHOP;
  bx(buf.white, S.a, S.b, 0, S.h, S.len, S.wid);
  bx(buf.roofDark, S.a, S.b, S.h, S.h + 0.35, S.len + 0.8, S.wid + 0.8);
  bx(buf.navy, S.a, S.b - S.wid / 2 - 0.01, 2.9, 3.9, S.len + 0.1, 0.12);
  sign(S.a, S.b - S.wid / 2 - 0.1, 3.4, S.len - 4, 0.9, 'b-', mats.shopSign);
  sign(S.a, S.b - S.wid / 2 - 0.08, 1.4, S.len - 3, 2.2, 'b-', mats.glass);
  bx(buf.dark, S.a, S.b - S.wid / 2 - 0.05, 0, 0.9, S.len - 2.5, 0.1);
  for (let k = -3; k <= 3; k++) bx(buf.dark, S.a + k * (S.len - 3) / 6, S.b - S.wid / 2 - 0.08, 0.9, 2.5, 0.12, 0.12);
  // marquise sobre a entrada e porta
  bx(buf.orange, S.a, S.b - S.wid / 2 - 1.6, 3.4, 3.55, 12, 3.2);
  solid(S.a, S.b, S.len, S.wid);
  // prateleiras iluminadas atrás do vidro (um painel por vão)
  bx(buf.glowWall, S.a, S.b - S.wid / 2 + 0.6, 0.3, 2.4, S.len - 3, 0.3);

  // ================================================================ RESTAURANTE
  const R = RESTAURANT, T = 0.35, doorW = 4.4;
  const ra = R.a, rb = R.b, hl = R.len / 2, hs = R.wid / 2;
  cx.restaurant = { a: ra, b: rb, hl, hs, door: pos(ra + hl + 1.5, rb), doorH: H(ra) + Math.PI / 2 * 1, seats: [], tables: [] };
  // piso interno (ladrilho) e piso externo (calçada e terraço)
  const floorPos = pos(ra, rb);
  const fh = H(ra);
  cx.B.plaza; // (a calçada vem do piso geral)
  {
    const p = floorPos, f = { x: Math.sin(fh), z: Math.cos(fh) }, l = { x: Math.cos(fh), z: -Math.sin(fh) }, base = buf.floor.count;
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = p.x + l.x * hs * i * 0.97 + f.x * hl * j * 0.97, z = p.z + l.z * hs * i * 0.97 + f.z * hl * j * 0.97;
      buf.floor.vert(x, 0.06, z, (i + 1) * hs / 2, (j + 1) * hl / 2);
    }
    buf.floor.upTri(base, base + 1, base + 2), buf.floor.upTri(base + 1, base + 3, base + 2);
    const g2 = buf.glowFloor, base2 = g2.count;
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = p.x + l.x * hs * i * 0.97 + f.x * hl * j * 0.97, z = p.z + l.z * hs * i * 0.97 + f.z * hl * j * 0.97;
      g2.vert(x, 0.062, z, (i + 1) * hs / 2, (j + 1) * hl / 2);
    }
    g2.upTri(base2, base2 + 1, base2 + 2), g2.upTri(base2 + 1, base2 + 3, base2 + 2);
  }
  // paredes: cada face = faixa baixa + faixa alta + vidros + montantes. O vão da porta fica na face leste (a = ra + hl).
  const wallH = R.h, sill = 0.9, head = 3.7;
  const faceWall = (aa, bb, la, wb, glassFace) => {
    // faixa baixa e alta de parede + vidro entre elas
    const along = la > wb;   // a parede corre ao longo de a (norte/sul) ou de b (leste/oeste)
    bx(buf.white, aa, bb, 0, sill, la, wb);
    bx(buf.white, aa, bb, head, wallH, la, wb);
    if (glassFace) {
      const gl = along ? la : wb;
      const p = pos(aa, bb), h = H(aa) + (along ? 0 : Math.PI / 2) + (glassFace > 0 ? 0 : Math.PI);
      void gl;
      const m = new Mesh(plane, mats.glass);
      m.scale.set(along ? la : wb, head - sill, 1), m.position.set(p.x, (sill + head) / 2, p.z), m.rotation.y = h + (along ? 0 : 0);
      cx.group.add(m);
    }
  };
  // norte e sul (ao longo de a)
  for (const sgn of [-1, 1]) {
    const bb = rb + sgn * (hs - T / 2);
    faceWall(ra, bb, R.len, T, 1);
    // montantes
    for (let u = -hl + 4; u < hl; u += 5) bx(buf.dark, ra + u, bb, sill, head, 0.25, T + 0.05);
    solid(ra, bb, R.len, T);
  }
  // oeste (cozinha): parede inteira com cartaz do cardápio e janelas altas
  bx(buf.white, ra - hl + T / 2, rb, 0, wallH, T, R.wid);
  solid(ra - hl + T / 2, rb, T, R.wid);
  // leste (entrada): duas laterais de parede e vidro, porta no meio
  for (const sgn of [-1, 1]) {
    const len = hs - doorW / 2, cb = rb + sgn * (doorW / 2 + len / 2), ae = ra + hl - T / 2;
    bx(buf.white, ae, cb, 0, sill, T, len), bx(buf.white, ae, cb, head, wallH, T, len);
    const p = pos(ae, cb), m = new Mesh(plane, mats.glass);
    m.scale.set(len, head - sill, 1), m.position.set(p.x, (sill + head) / 2, p.z), m.rotation.y = H(ae) + Math.PI / 2;
    cx.group.add(m);
    for (let v = -len / 2 + 2.5; v < len / 2; v += 5) bx(buf.dark, ae, cb + v, sill, head, T + 0.05, 0.22);
    solid(ae, cb, T, len);
  }
  // vão da porta: verga e portas de vidro abertas
  bx(buf.white, ra + hl - T / 2, rb, 2.9, wallH, T, doorW);
  bx(buf.dark, ra + hl - T / 2, rb - doorW / 2, 0, 2.9, 0.2, 0.18), bx(buf.dark, ra + hl - T / 2, rb + doorW / 2, 0, 2.9, 0.2, 0.18);
  // marquise e letreiro sobre a entrada
  bx(buf.navy, ra + hl + 1.6, rb, 3.3, 3.5, 3.4, doorW + 6);
  sign(ra + hl + 0.05, rb, 4.9, 11, 2.1, 'a+', mats.restSign);
  bx(buf.white, ra + hl, rb, 3.5, wallH, 0.05, 12);
  // laje do teto (placa dupla face) e platibanda
  bx(buf.roofDark, ra, rb, wallH, wallH + 0.4, R.len + 1.2, R.wid + 1.2);
  bx(buf.white, ra, rb, wallH + 0.4, wallH + 1.0, R.len + 1.2, 0.3);
  // luminárias de teto (acendem à noite) e pendentes sobre as mesas
  for (let u = -hl + 8; u < hl - 4; u += 8) for (const v of [-11, -3, 5, 13]) bx(buf.ceilLamp, ra + u, rb + v, wallH - 0.12, wallH - 0.02, 3.2, 0.5);
  // interior: balcão de atendimento, caixa, cozinha, buffet e mesas
  const wx = (u, v) => pos(ra + u, rb + v);
  // cozinha atrás da divisória (u = -hl + 11) com janela de passagem
  const kitchenU = -hl + 11;
  bx(buf.white, ra + kitchenU, rb - 8, 0, 3.6, 0.3, 18), solid(ra + kitchenU, rb - 8, 0.3, 18);
  bx(buf.white, ra + kitchenU, rb + 13, 0, 3.6, 0.3, 8), solid(ra + kitchenU, rb + 13, 0.3, 8);
  bx(buf.white, ra + kitchenU, rb + 4.4, 2.3, 3.6, 0.3, 4.2);       // sobre a janela de passagem
  bx(buf.steel, ra + kitchenU, rb + 4.4, 0.9, 1.0, 1.0, 4.2);       // bancada de passagem
  cx.rects.push([wx(kitchenU, 4.4).x, wx(kitchenU, 4.4).z, Math.cos(fh), -Math.sin(fh), 2.1, 0.5]);
  for (const dv of [-12, -4, 11]) { bx(buf.steel, ra - hl + 4, rb + dv, 0, 1.0, 5, 1.2); solid(ra - hl + 4, rb + dv, 5, 1.2); }   // bancadas inox
  bx(buf.steel, ra - hl + 1.3, rb - 6, 0, 2.0, 0.8, 5), solid(ra - hl + 1.3, rb - 6, 0.8, 5);                                     // geladeiras
  bx(buf.dark, ra - hl + 5.5, rb - 4, 0, 0.9, 2.2, 2.4), bx(buf.steel, ra - hl + 5.5, rb - 4, 2.1, 2.9, 2.6, 2.8), solid(ra - hl + 5.5, rb - 4, 2.6, 2.8);   // fogão e coifa
  // balcão em L com o caixa (a "frente de loja" da cozinha), a 3 m da divisória
  bx(buf.glowCounter, ra + kitchenU + 3.5, rb - 4, 0, 1.1, 0.9, 19), bx(buf.cream, ra + kitchenU + 3.5, rb - 4, 1.1, 1.18, 1.1, 19.2), solid(ra + kitchenU + 3.5, rb - 4, 0.9, 19);
  bx(buf.glowCounter, ra + kitchenU + 7, rb - 13.4, 0, 1.1, 7.5, 0.9), bx(buf.cream, ra + kitchenU + 7, rb - 13.4, 1.1, 1.18, 7.7, 1.1), solid(ra + kitchenU + 7, rb - 13.4, 7.5, 0.9);
  // caixa registradora e leitor
  bx(buf.dark, ra + kitchenU + 3.5, rb - 11, 1.18, 1.38, 0.5, 0.5), bx(buf.dark, ra + kitchenU + 3.5, rb - 11, 1.38, 1.7, 0.1, 0.45);
  bx(buf.steel, ra + kitchenU + 3.5, rb - 6, 1.18, 1.3, 2.4, 1.0);   // buffet (cuba de inox)
  // buffet por quilo (ilha) com vidro
  bx(buf.glowCounter, ra + kitchenU + 12, rb + 6, 0, 1.0, 1.4, 12), bx(buf.steel, ra + kitchenU + 12, rb + 6, 1.0, 1.15, 1.2, 11.6), solid(ra + kitchenU + 12, rb + 6, 1.4, 12);
  bx(buf.glowWood, ra + kitchenU + 12, rb + 6, 1.15, 1.9, 0.08, 11.6);
  // cardápio grande na parede norte e relógio
  sign(ra - 10, rb + hs - T - 0.05, 2.5, 3, 3.6, 'b-', mats.menu);
  sign(ra + 14, rb + hs - T - 0.05, 2.5, 3, 3.6, 'b-', mats.menu);
  // mesas e cadeiras: grade de 4 lugares; guarda posição de cada cadeira para os clientes sentarem
  const tableU = [kitchenU + 20, kitchenU + 28, kitchenU + 36, kitchenU + 44].filter(u => u < hl - 3);
  const tableV = [-12, -4, 4, 12];
  for (const u of tableU) for (const v of tableV) {
    const a = ra + u, b = rb + v;
    if (u === tableU[0] && v === 4) { /* corredor de entrada */ }
    bx(buf.glowWood, a, b, 0.72, 0.78, 1.6, 1.0);
    cylAt(buf.dark, a, b, 0, 0.72, 0.07);
    solid(a, b, 1.7, 1.1);
    cx.restaurant.tables.push({ a, b, ...pos(a, b) });
    for (const [da, db, face] of [[-1.1, 0, 0], [1.1, 0, Math.PI], [0, -0.85, -Math.PI / 2], [0, 0.85, Math.PI / 2]]) {
      const ca = a + da, cb = b + db;
      bx(buf.dark, ca, cb, 0, 0.45, 0.45, 0.45);
      bx(buf.dark, ca + (da === 0 ? 0 : Math.sign(da) * 0.2), cb + (db === 0 ? 0 : Math.sign(db) * 0.2), 0.45, 0.95, da === 0 ? 0.45 : 0.06, db === 0 ? 0.45 : 0.06);
      const p = pos(ca, cb);
      cx.restaurant.seats.push({ x: p.x, z: p.z, h: H(ca) + (da !== 0 ? (da < 0 ? Math.PI / 2 : -Math.PI / 2) : (db < 0 ? 0 : Math.PI)), face, table: cx.restaurant.tables.length - 1 });
    }
    bx(buf.ceilLamp, a, b, 3.3, 3.4, 0.8, 0.8);   // pendente
    bx(buf.dark, a, b, 3.4, wallH, 0.04, 0.04);
  }
  // vasos de planta e quadros
  for (const [u, v] of [[hl - 2, -hs + 2], [hl - 2, hs - 2], [kitchenU + 4, hs - 2]]) {
    cylAt(buf.dark, ra + u, rb + v, 0, 0.5, 0.35); cylAt(buf.leaf, ra + u, rb + v, 0.5, 1.7, 0.45);
    cx.circles.push([wx(u, v).x, wx(u, v).z, 0.45]);
  }
  // pontos de serviço para os NPCs (mundo)
  const rp = (u, v, extra = 0) => ({ ...wx(u, v), h: H(ra) + extra });
  cx.restaurant.spots = {
    cashier: rp(kitchenU - 0.3 + 0 + 1.2 + 0, -11, Math.PI / 2), clerk: rp(kitchenU + 5.7, -11, -Math.PI / 2),
    cooks: [rp(-hl + 7, -9, 0), rp(-hl + 3, 11, Math.PI / 2), rp(-hl + 7, 4.4, Math.PI / 2)],
    waiter: [rp(kitchenU + 6, 4.4), rp(kitchenU + 12, 14), rp(kitchenU + 24, 14), rp(kitchenU + 24, -14), rp(kitchenU + 12, -14), rp(kitchenU + 6, -10)],
    door: rp(hl - 1, 0), buffet: rp(kitchenU + 14, 0, 0),
  };
  // área externa: calçada em volta, mesas com sombreiro na frente
  const terr = cx.B.plaza;
  void terr;
  for (let k = 0; k < 4; k++) {
    const a = ra + hl + 7 + (k % 2) * 6, b = rb - 8 + Math.floor(k / 2) * 16 + 4;
    cylAt(buf.dark, a, b, 0, 0.75, 0.06); cylAt(buf.white, a, b, 0.75, 0.8, 0.55);
    cylAt(buf.dark, a, b, 0.8, 2.6, 0.04);
    const p = pos(a, b), cone = new Mesh(new ConeGeometry(1.7, 0.5, 12), mats.orange);
    cone.position.set(p.x, 2.8, p.z), cone.castShadow = true;
    cx.group.add(cone);
    cx.circles.push([p.x, p.z, 0.7]);
    for (const [da, db] of [[-0.9, 0], [0.9, 0], [0, -0.9], [0, 0.9]]) bx(buf.dark, a + da, b + db, 0, 0.45, 0.4, 0.4);
  }
  cx.restaurant.rect = { a0: ra - hl, a1: ra + hl, b0: rb - hs, b1: rb + hs };

  // ================================================================ TOTEM e PLACAS
  const totem = (a, b) => {
    cylAt(buf.dark, a, b, 0, 15.5, 0.4);
    bx(buf.navy, a, b, 8.5, 18.2, 0.55, 3.5);
    sign(a + 0.3, b, 13.3, 3.2, 9.4, 'a+', mats.totem);
    sign(a - 0.3, b, 13.3, 3.2, 9.4, 'a-', mats.totem);
    const p = pos(a, b);
    cx.circles.push([p.x, p.z, 0.55]);
    cx.totems = (cx.totems || 0) + 1;
  };
  totem(-18, 21), totem(94, 21);

  // ================================================================ POSTES DE LUZ
  const lamp = (a, b, dir = 1) => {
    const p = pos(a, b), h = H(a);
    B.metal.add(box, put(p.x, 4.2, p.z, h, 0.2, 8.4, 0.2));
    const hb = pos(a, b + dir * 1.3);
    B.metal.add(box, put((p.x + hb.x) / 2, 8.3, (p.z + hb.z) / 2, h, 1.35, 0.12, 0.12));
    B.lamp.add(box, put(hb.x, 8.2, hb.z, h, 0.5, 0.18, 1.0));
    cx.circles.push([p.x, p.z, 0.3]);
    const n = B.pool.count;
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.pool.vert(hb.x + Math.cos(h) * i * 10 + Math.sin(h) * j * 10, 0.07, hb.z - Math.sin(h) * i * 10 + Math.cos(h) * j * 10, i > 0 ? 1 : 0, j > 0 ? 1 : 0);
    B.pool.upTri(n, n + 1, n + 2), B.pool.upTri(n + 1, n + 3, n + 2);
  };
  for (let a = -120; a <= 120; a += 30) lamp(a, AVENUE_B + 5.5, -1), lamp(a + 15, AVENUE_B - 5.5, 1);
  for (let a = CAR_LOT.a0 + 6; a < CAR_LOT.a1; a += 24) lamp(a, 36.3, -1), lamp(a + 12, 45.5, 1);
  for (let a = -100; a <= 100; a += 28) lamp(a, 150, 1), lamp(a + 14, 226, -1);
  for (const s of [-1, 1]) for (let b = 24; b < 78; b += 18) lamp(s * RING.a + 7.5, b, 1);
  for (let b = 100; b <= 140; b += 20) lamp(-100, b, 1), lamp(6, b, 1);

  // ================================================================ ÁRVORES E CANTEIROS
  const rand = seededRandom(4021), trees = [];
  // zonas onde não cresce árvore: ruas, pátios, prédios e o caminho dos viadutos
  const no = [[-390, 390, 11, 19], ...[-1, 1].map(s => [s * RING.a - 9, s * RING.a + 9, 16, 70]), [-136, 136, 78, 94], [-103, -89, 78, 232], [97, 111, 78, 232], [-5, 9, 78, 130],
    [48, 62, 20, 86], [-47, 53, 20, 68], [-100, 9, 94, 134], [8, 52, 98, 126], [-114, -28, 26, 66], [-112, 132, 146, 230]];
  const blocked = (a, b) => {
    if (no.some(([a0, a1, b0, b1]) => a > a0 && a < a1 && b > b0 && b < b1)) return true;
    for (const s of [-1, 1]) if (Math.hypot(a - s * RING.a, b - AVENUE_B) < RING.r + 2.5) return true;
    const p = pos(a, b);
    return cx.vias.some(v => v.pts.some((q, i) => i % 2 === 0 && Math.abs(q.x - p.x) < 9 && Math.abs(q.z - p.z) < 9));
  };
  const place = (a, b) => { if (!blocked(a, b)) trees.push([a, b]); };
  for (let a = -300; a <= 300; a += 17) place(a + (rand() - 0.5) * 4, PLATFORM.b1 - 5 + (rand() - 0.5) * 4);
  for (let b = 40; b < PLATFORM.b1; b += 22) place(PLATFORM.a0 + 8, b), place(PLATFORM.a1 - 8, b);
  for (let a = -200; a < 200; a += 10) place(a, 72), place(a, 99.5);
  for (let a = -148; a < 148; a += 12) place(a, 21);
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) { const t = k / 5 * Math.PI * 2, cc = pos(s * RING.a, AVENUE_B); trees.push([s * RING.a + Math.sin(t) * 3.6, AVENUE_B + Math.cos(t) * 3.6]); void cc; }
  const trunkMat = std(0x5a3b22, { roughness: 1 }), crownMat = std(0xffffff, { roughness: 0.9 });
  const n = trees.length;
  const trunks = new InstancedMesh(new CylinderGeometry(0.18, 0.28, 3, 6), trunkMat, n), crowns = new InstancedMesh(new SphereGeometry(1.9, 8, 6), crownMat, n);
  const m4 = new Matrix4(), col = new Color(), tp = new Vector3(), tq = new Quaternion(), ts = new Vector3();
  trees.forEach(([a, b], i) => {
    const p = pos(a, b), sc = 0.8 + rand() * 0.6;
    m4.compose(tp.set(p.x, 1.5 * sc, p.z), tq, ts.set(sc, sc, sc));
    trunks.setMatrixAt(i, m4);
    m4.compose(tp.set(p.x, 4.2 * sc, p.z), tq, ts.set(sc * 1.1, sc, sc * 1.1));
    crowns.setMatrixAt(i, m4);
    crowns.setColorAt(i, col.setHSL(0.27 + rand() * 0.07, 0.5, 0.2 + rand() * 0.1));
    cx.circles.push([p.x, p.z, 0.45 * sc]);
  });
  for (const m of [trunks, crowns]) m.instanceMatrix.needsUpdate = true, m.receiveShadow = m.castShadow = false, m.computeBoundingSphere();
  crowns.instanceColor.needsUpdate = true;
  cx.group.add(trunks, crowns);
  cx.trees = [trunks, crowns];

  // canteiros de grama: faixas entre as ruas (sem colisão, só visual)
  const lawn = (a0, a1, b0, b1) => {
    const mid = cx.line(a0, (b0 + b1) / 2, a1, (b0 + b1) / 2, 14);
    const pts = M.path(mid), half = (b1 - b0) / 2;
    let prev = -1;
    pts.forEach(p => {
      const l = M.left(0), lx = Math.cos(p.h) * half, lz = -Math.sin(p.h) * half;
      void l;
      const i0 = B.grass.vert(p.x + lx, 0.045, p.z + lz, 0, 0), i1 = B.grass.vert(p.x - lx, 0.045, p.z - lz, 1, 1);
      if (prev >= 0) B.grass.upTri(prev, prev + 1, i0), B.grass.upTri(prev + 1, i1, i0);
      prev = i0;
    });
  };
  lawn(-130, 130, 69, 75), lawn(-130, 130, 97, 102);
  lawn(-300, -170, 150, 228), lawn(170, 300, 150, 228);
  lawn(-300, -170, 24, 60), lawn(170, 300, 24, 60);
}
