import { InstancedMesh, Matrix4, Color, Mesh, PlaneGeometry, MeshStandardMaterial, CanvasTexture, SRGBColorSpace, IcosahedronGeometry, Quaternion, Vector3, MeshLambertMaterial, BufferGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ColorBuf, PanelBuf, BRAND, drawLogo, fitText, patchLit } from './DriftKit.js';
import {
  FLOOR_Y, CENTER, ring, polar, seeded, TOWERS, SCREEN, GANTRY, CONTROL, PORTAL, BOOTHS, FOOD_TRUCKS, RESTROOM, PODIUM, TABLES, PLANTERS, TENTS, SUPPORT, PLINTH, FLAGS, LAMPS,
  INNER_TREES, parkedCars, wrap, GATE, BEDS, TOTEMS, GENERATORS, CONTAINER, POSTS,
} from './DriftLayout.js';

/**
 * Construções e mobiliário da Ilha do Drift (menos arquibancadas, ver DriftStands.js, e a oficina, ver
 * workshop/DriftWorkshop.js): pórtico e guarita da entrada, torre de controle, food trucks, mesas, sanitários, pódio,
 * tendas e veículos de apoio, torres de luz, telão, postes, bandeiras, carros estacionados e vegetação.
 * As peças fixas são somadas em poucas malhas por região; o que se repete muito (carros, árvores) é instanciado.
 */
const { PI, sin, cos } = Math;
const GREY = '#8d939a', DARKER = '#3a4049', WHITE = '#eceae3', GLASS = '#22323d', Y = FLOOR_Y;

export function buildFacilities(cx) {
  const P = {                                                            // uma malha por região: some junto com ela
    gate: new ColorBuf(), plaza: new ColorBuf(), paddock: new ColorBuf(), towers: new ColorBuf(), lamps: new ColorBuf(), track: new ColorBuf(),
  };
  const fx = { flood: new PanelBuf(), halo: new PanelBuf(), lamp: new ColorBuf(), glass: new ColorBuf() }, S = cx.signBuf, R = cx.signs;
  entrance(cx, P.gate, fx, S, R);
  control(cx, P.plaza, fx, S, R);
  plaza(cx, P.plaza, fx, S, R);
  paddock(cx, P.paddock, fx, S, R);
  lighting(cx, P, fx);
  trackside(cx, P.track, fx, S, R);
  for (const k of ['gate', 'plaza', 'paddock', 'track']) cx.add(P[k].mesh(cx.mat.solid), k === 'track' ? 'far' : 'mid');
  cx.add(P.towers.mesh(cx.mat.steel)), cx.add(P.lamps.mesh(cx.mat.steel, { cast: false }), 'mid');
  cx.add(fx.glass.mesh(cx.mat.glass, { cast: false }), 'mid'), cx.add(fx.lamp.mesh(cx.mat.lamp, { cast: false }));
  const flood = cx.add(fx.flood.mesh(cx.mat.flood, { receive: false })), halo = cx.add(fx.halo.mesh(cx.mat.halo, { receive: false }));
  flood.renderOrder = 3, halo.renderOrder = 6;
  flags(cx), parking(cx), greenery(cx), screen(cx);
}

const lampHead = (fx, u, y, v, w, d, rot = 0) => fx.lamp.at(u, v, rot).box(0, y, 0, w, 0.12, d, '#ffffff', 0, true);
const pool = (fx, u, v, r) => fx.flood.floor(u, Y + 0.03, v, r * 2, r * 2, 0, [0, 0, 1, 1]);

// ------------------------------------------------------------------ entrada
function entrance(cx, B, fx, S, R) {
  // pórtico: dois pilares inclinados e a viga com o nome, dos dois lados
  const { v, post, h } = PORTAL;
  for (const s of [-1, 1]) {
    B.at(s * post, v).prism(-0.55, 0.55, [[-0.9, 0], [0.9, 0], [0.55, h], [-0.55, h]], BRAND.dark, '#20242c');
    B.box(s * 0.57, 0, 0, 0.06, h, 0.5, BRAND.red).box(0, 0, 0, 1.6, 0.5, 2.3, GREY);
  }
  B.at(0, v).box(0, h - 0.2, 0, post * 2 + 3, 2.5, 0.9, BRAND.dark, 0, true).box(0, h + 2.3, 0, post * 2 + 3.3, 0.18, 1.1, BRAND.red).box(0, h - 0.36, 0, post * 2 + 3.3, 0.16, 1.1, BRAND.red, 0, true);
  S.panel(0, h + 1.05, v - 0.47, 9.2, 2.3, PI, R.logo), S.panel(0, h + 1.05, v + 0.47, 9.2, 2.3, 0, R.logo);
  for (const s of [-1, 1]) S.panel(s * 7.1, h + 1.05, v - 0.47, 4.4, 0.74, PI, R[s > 0 ? 'sp3' : 'sp0']);
  for (const x of [-5, 0, 5]) lampHead(fx, x, h - 0.42, v, 1.8, 0.4);
  pool(fx, 0, v, 13);
  // guarita com cancela aberta
  for (const b of BOOTHS) {
    B.at(b.u, b.v).box(0, Y, 0, b.hw * 2, 1.05, b.hd * 2, BRAND.blue).box(0, 2.5, 0, b.hw * 2 + 0.9, 0.22, b.hd * 2 + 1, BRAND.dark, 0, true);
    for (const x of [-1, 1]) for (const z of [-1, 1]) B.box(x * (b.hw - 0.08), 1.05, z * (b.hd - 0.08), 0.14, 1.5, 0.14, WHITE);
    fx.glass.at(b.u, b.v).box(0, 1.05, 0, b.hw * 2 - 0.12, 1.45, b.hd * 2 - 0.12, '#ffffff');
    for (const z of [-3.1, 3.1]) {
      const s = z < 0 ? -1 : 1, x = -b.hw - 0.95;
      B.at(b.u, b.v).box(x, Y, z, 0.34, 1.05, 0.34, BRAND.yellow);
      for (let k = 0; k < 7; k++) B.bar([x + s * 0.0, 1 + k * 0.62, z], [x, 1 + (k + 1) * 0.62, z + 0.04], 0.09, k % 2 ? '#f5f5f2' : BRAND.red);
    }
    S.panel(b.u, 2.15, b.v - b.hd - 0.02, 2.2, 0.48, PI, R.acesso);
  }
  // placas de direção no canteiro da avenida
  const totem = (u, vv, rot, names) => {
    B.at(u, vv, rot).box(0, 0, 0, 2.5, 0.25, 0.7, GREY).box(0, 0.25, 0, 2.3, 0.5 + names.length * 0.62, 0.22, BRAND.dark);
    names.forEach((n, i) => S.panel(u + sin(rot) * 0.13, 0.5 + (names.length - i - 0.5) * 0.62 + 0.1, vv + cos(rot) * 0.13, 2.1, 0.46, rot, R[n]));
  };
  for (const t of TOTEMS) totem(t.u, t.v, PI, t.signs);
  for (const p of POSTS) {                                                // placas em poste, com o verso fechado
    S.panel(p.u, p.y, p.v, p.w, p.h, p.rot, R[p.sign]);
    B.at(p.u, p.v, p.rot).box(0, 0, -0.09, 0.1, p.y + p.h / 2, 0.08, GREY).box(0, p.y - p.h / 2 - 0.03, -0.03, p.w + 0.06, p.h + 0.06, 0.04, DARKER, 0, true);
  }
  pool(fx, 0, 203, 15), pool(fx, 0, 194, 17);                             // a luz chega aos poucos na ponte do acesso
  // pedestal do carro em exposição
  B.at(PLINTH.u, PLINTH.v, PLINTH.rot).box(0, 0, 0, PLINTH.hw * 2, PLINTH.h - 0.1, PLINTH.hd * 2, BRAND.dark).box(0, PLINTH.h - 0.1, 0, PLINTH.hw * 2 + 0.16, 0.1, PLINTH.hd * 2 + 0.16, BRAND.red);
  S.panel(PLINTH.u + sin(PLINTH.rot + PI / 2) * (PLINTH.hw + 0.03), 0.34, PLINTH.v + cos(PLINTH.rot + PI / 2) * (PLINTH.hw + 0.03), 4.4, 0.5, PLINTH.rot + PI / 2, R.logoWide);
  S.panel(PLINTH.u - sin(PLINTH.rot + PI / 2) * (PLINTH.hw + 0.03), 0.34, PLINTH.v - cos(PLINTH.rot + PI / 2) * (PLINTH.hw + 0.03), 4.4, 0.5, PLINTH.rot - PI / 2, R.logoWide);
  pool(fx, PLINTH.u, PLINTH.v, 7);
  // portão da pista: pórtico baixo com o semáforo
  const gv = GATE.wall - 0.6;
  for (const s of [-1, 1]) B.at(s * (GATE.half + 1.15), gv).box(0, 0, 0, 0.5, 5.6, 0.5, DARKER);
  B.at(0, gv).box(0, 5.2, 0, GATE.half * 2 + 2.8, 0.9, 0.5, BRAND.dark, 0, true);
  S.panel(0, 5.65, gv - 0.27, 4.1, 0.8, PI, R.pista), S.panel(-5, 5.65, gv - 0.27, 3.4, 0.6, PI, R.sp0), S.panel(5, 5.65, gv - 0.27, 3.4, 0.6, PI, R.sp1), S.panel(0, 5.65, gv + 0.27, 3.6, 0.8, 0, R.saida);
}

// ------------------------------------------------------------------ torre de controle
function control(cx, B, fx, S, R) {
  const { u, v, hw, hd, h } = CONTROL, G = fx.glass;
  B.at(u, v).box(0, 0, 0, hw * 2, 3.4, hd * 2, WHITE).box(0, 3.4, 0, hw * 2 + 0.5, 0.35, hd * 2 + 0.5, BRAND.dark, 0, true);
  B.box(-1.4, 3.75, 0, hw * 2 - 3.6, 3.2, hd * 2 - 0.8, '#d9d6cd').box(-1.4, 6.95, 0, hw * 2 - 3, 0.3, hd * 2, BRAND.dark, 0, true);
  B.box(-1.4, 7.25, 0, 4.4, h - 11.3, 4.4, '#cfccc2');
  B.box(-1.4, h - 4.1, 0, 8.4, 0.4, 7.6, BRAND.dark, 0, true).box(-1.4, h - 3.7, 0, 8, 0.85, 7.2, WHITE).box(-1.4, h - 0.7, 0, 9, 0.35, 8.2, BRAND.dark, 0, true).box(-1.4, h - 0.35, 0, 9.1, 0.12, 8.3, BRAND.red);
  G.at(u, v).box(-1.4, h - 2.85, 0, 7.7, 2.15, 6.9, '#ffffff').box(-1.4, 4.4, 0, hw * 2 - 3.5, 1.7, hd * 2 - 0.7, '#ffffff').box(0, 0.9, 0, hw * 2 + 0.06, 1.7, hd * 2 - 1.6, '#ffffff');
  for (const x of [-4.1, -1.4, 1.3]) for (const z of [-1, 1]) B.box(-1.4 + (x + 1.4), h - 2.85, z * 3.47, 0.16, 2.15, 0.1, DARKER);
  for (const z of [-1, 1]) B.box(-0.2, 0, z * (hd + 0.03), 1.3, 2.3, 0.08, DARKER);
  // escada externa, antenas e o grande letreiro
  for (let k = 0; k < 17; k++) B.box(4.7, 0.2 + k * 0.2, -3.4 + k * 0.36, 1.3, 0.06, 0.34, GREY, 0, true);
  B.bar([5.35, 1.2, -3.5], [5.35, 4.6, 2.5], 0.06, GREY).bar([4.05, 1.2, -3.5], [4.05, 4.6, 2.5], 0.06, GREY);
  B.cyl(-3, h - 0.2, 1, 0.07, 0.03, 4.4, GREY, 6).cyl(0.6, h - 0.2, -1.6, 0.05, 0.03, 2.8, GREY, 6);
  S.panel(u - 1.4, h - 3.28, v - 3.63, 7.4, 0.72, PI, R.logoWide), S.panel(u - 1.4, h - 3.28, v + 3.63, 7.4, 0.72, 0, R.logoWide), S.panel(u, 2.95, v - hd - 0.03, 3.8, 0.66, PI, R.controle);
  pool(fx, u, v - 7, 8);
}

// ------------------------------------------------------------------ praça
function plaza(cx, B, fx, S, R) {
  // food trucks: furgão com janela, toldo e balcão
  FOOD_TRUCKS.forEach((t, i) => {
    const c = '#' + t.color.toString(16).padStart(6, '0'), A = B.at(t.u, t.v, t.rot);   // frente (balcão) = +z
    A.box(0.35, 0.5, 0, 5.4, 2.3, 2.3, c, 0, true).box(-2.95, 0.5, 0, 1.3, 1.5, 2.1, c, 0, true).box(0.35, 2.8, 0, 5.5, 0.12, 2.4, WHITE);
    A.box(-2.75, 1.15, 0, 1.2, 0.8, 2.14, GLASS).box(0.6, 1.25, 1.12, 3.2, 1.05, 0.1, '#3b2a1a').box(0.6, 1.14, 1.32, 3.4, 0.07, 0.5, '#c9ccd0', 0, true);
    for (let k = 0; k < 8; k++) A.quad([-1.2 + k * 0.45, 2.02, 2.5], [-1.2 + (k + 1) * 0.45, 2.02, 2.5], [-1.2 + (k + 1) * 0.45, 2.6, 1.16], [-1.2 + k * 0.45, 2.6, 1.16], k % 2 ? WHITE : BRAND.red), A.quad([-1.2 + (k + 1) * 0.45, 2.0, 2.5], [-1.2 + k * 0.45, 2.0, 2.5], [-1.2 + k * 0.45, 2.58, 1.16], [-1.2 + (k + 1) * 0.45, 2.58, 1.16], k % 2 ? '#cfcdc6' : '#a81a20');
    for (const x of [-2.4, 1.9]) for (const z of [-1, 1]) wheel(A, x, z * 1.02, 0.36, 0.24);
    S.panel(t.u + sin(t.rot) * 1.2, 2.66, t.v + cos(t.rot) * 1.2, 3.3, 0.5, t.rot, R['ft' + i]);
    fx.lamp.at(t.u, t.v, t.rot).box(0.6, 2.2, 1.1, 2.6, 0.06, 0.1, '#ffffff');
    pool(fx, t.u + sin(t.rot) * 2.6, t.v + cos(t.rot) * 2.6, 5);
    B.at(t.u + 3.9, t.v - 1.2).box(0, 0, 0, 0.55, 0.95, 0.55, i % 2 ? '#1f7a3f' : BRAND.blue).box(0, 0.95, 0, 0.6, 0.08, 0.6, DARKER);
  });
  // mesas com guarda-sol e bancos
  TABLES.forEach((t, i) => {
    const A = B.at(t.u, t.v), c = [BRAND.red, BRAND.yellow, BRAND.blue][i % 3];
    A.cyl(0, 0, 0, 0.3, 0.26, 0.06, GREY, 8).cyl(0, 0.05, 0, 0.045, 0.045, 0.68, GREY, 6).cyl(0, 0.72, 0, 0.55, 0.55, 0.05, '#e8e4da', 12).cyl(0, 0.75, 0, 0.03, 0.03, 1.6, '#d8d8d8', 6);
    for (let k = 0; k < 8; k++) { const a = k / 8 * PI * 2, b = (k + 1) / 8 * PI * 2; for (const f of [1, -1]) { const p = [[0, 2.62, 0], [sin(a) * 1.35, 2.12, cos(a) * 1.35], [sin(b) * 1.35, 2.12, cos(b) * 1.35]]; f > 0 ? A.tri(p[0], p[1], p[2], k % 2 ? c : WHITE) : A.tri(p[0], p[2], p[1], k % 2 ? c : '#d6d3ca'); } }
    for (const s of [-1, 1]) A.box(s * 0.78, 0.42, 0, 0.42, 0.05, 0.42, c, 0, true).box(s * 0.98, 0.47, 0, 0.05, 0.42, 0.4, c, 0, true).box(s * 0.78, 0, 0, 0.06, 0.42, 0.06, GREY);
  });
  // sanitários
  {
    const { u, v, hw, hd, h } = RESTROOM, A = B.at(u, v);
    A.box(0, 0, 0, hw * 2, h, hd * 2, WHITE).box(0, h, 0, hw * 2 + 0.7, 0.25, hd * 2 + 0.7, BRAND.dark, 0, true).box(0, 0, -hd - 0.02, hw * 2 + 0.02, 0.9, 0.06, BRAND.blue);
    for (const x of [-4.2, 4.2]) A.box(x, 0, -hd - 0.03, 1.2, 2.25, 0.1, DARKER).box(x, 0, -hd - 1.6, 2.2, 1.9, 0.12, '#cfccc2');
    for (const x of [-1.8, 0, 1.8]) A.box(x, 2.2, -hd - 0.02, 1.1, 0.5, 0.06, GLASS);
    S.panel(u, 3.02, v - hd - 0.06, 2.9, 0.6, PI, R.wc), pool(fx, u, v - hd - 3, 7);
  }
  // pódio com o painel de fundo
  {
    const { u, v, hw, hd, h } = PODIUM, A = B.at(u, v);
    A.box(0, 0, 0, hw * 2, h, hd * 2, BRAND.dark).box(0, h, 0, hw * 2 + 0.1, 0.05, hd * 2 + 0.1, '#4b5058').box(0, 0, -hd - 0.3, 2.2, h / 2, 0.6, GREY);
    for (const [x, hh, c] of [[0, 0.75, BRAND.yellow], [-1.5, 0.5, '#c9ccd0'], [1.5, 0.35, '#b4713a']]) A.box(x, h + 0.05, 0.3, 1.4, hh, 1.2, c);
    A.box(0, h, hd - 0.15, hw * 2, 3.8, 0.16, BRAND.dark);
    for (const x of [-1, 1]) A.box(x * hw, 0, hd - 0.15, 0.2, h + 4.1, 0.3, GREY);
    S.panel(u, h + 2.9, v + hd - 0.25, 7.2, 1.8, PI, R.logo);
    for (let k = 0; k < 6; k++) S.panel(u + (k % 3 - 1) * 3.3, h + 1.5 - Math.floor(k / 3) * 0.7, v + hd - 0.25, 3.1, 0.54, PI, R['sp' + k]);
    pool(fx, u, v - 3, 8);
  }
  // floreiras (barram os carros), bancos e lixeiras
  for (const [k, p] of PLANTERS.entries()) {
    const A = B.at(p.u, p.v);
    A.box(0, 0, 0, p.hw * 2, 0.55, p.hd * 2, '#a9a59b').box(0, 0.55, 0, p.hw * 2 - 0.16, 0.05, p.hd * 2 - 0.16, '#4a3a2a');
    for (let i = 0; i < 7; i++) {                                        // arbustos arredondados, uns floridos
      const x = (i - 3) * 0.52, z = ((i * 7) % 3 - 1) * 0.1, q = 0.3 + (i * k % 4) * 0.03, c = i % 3 ? (i % 2 ? '#41803a' : '#356f31') : ['#c8476a', '#d9a63a', '#c2563a'][k % 3];
      A.cyl(x, 0.58, z, q * 0.72, q, q * 0.55, c, 7, false).cyl(x, 0.58 + q * 0.55, z, q, q * 0.55, q * 0.5, c, 7);
    }
  }
  for (const b of BEDS) {
    const A = B.at(0, 0), c = '#b5b0a4', w = 0.22;                       // guias baixas, no nível do piso (sem degrau para a física)
    for (const [u, v, a, d] of [[(b.u0 + b.u1) / 2, b.v0, b.u1 - b.u0, w], [(b.u0 + b.u1) / 2, b.v1, b.u1 - b.u0, w], [b.u0, (b.v0 + b.v1) / 2, w, b.v1 - b.v0], [b.u1, (b.v0 + b.v1) / 2, w, b.v1 - b.v0]]) A.box(u, 0, v, a, 0.07, d, c);
    const bu = (b.u0 + b.u1) / 2, bv = b.v0 - 0.7;
    if (b.v0 < 292) for (const x of [-2.6, 2.6]) B.at(bu + x, bv).box(0, 0.4, 0, 1.9, 0.07, 0.45, '#9a6a3c', 0, true).box(-0.75, 0, 0, 0.09, 0.4, 0.4, DARKER).box(0.75, 0, 0, 0.09, 0.4, 0.4, DARKER);
  }
}

function wheel(B, x, z, r, w) {
  const n = 10, c = '#17181b';
  for (let k = 0; k < n; k++) {
    const a = k / n * PI * 2, b = (k + 1) / n * PI * 2, P = (t, zz, q = r) => [x + sin(t) * q, r + cos(t) * q, zz];
    B.quad(P(b, z - w / 2), P(a, z - w / 2), P(a, z + w / 2), P(b, z + w / 2), c);
    for (const s of [-1, 1]) { const zz = z + s * w / 2, p = [[x, r, zz], P(a, zz), P(b, zz)]; s > 0 ? B.tri(p[0], p[2], p[1], c) : B.tri(p[0], p[1], p[2], c); const q = [[x, r, zz + s * 0.01], P(a, zz + s * 0.01, r * 0.55), P(b, zz + s * 0.01, r * 0.55)]; s > 0 ? B.tri(q[0], q[2], q[1], '#a9afb5') : B.tri(q[0], q[1], q[2], '#a9afb5'); }
  }
}

// ------------------------------------------------------------------ pátio das equipes
function paddock(cx, B, fx, S, R) {
  TENTS.forEach((t, i) => {
    const c = [BRAND.red, BRAND.blue, '#1f7a3f'][i], A = B.at(t.u, t.v);
    for (const a of [-1, 1]) for (const b of [-1, 1]) A.box(a * t.hw, 0, b * t.hd, 0.1, t.h, 0.1, GREY);
    const E = [[-t.hw - 0.2, t.h, -t.hd - 0.2], [t.hw + 0.2, t.h, -t.hd - 0.2], [t.hw + 0.2, t.h, t.hd + 0.2], [-t.hw - 0.2, t.h, t.hd + 0.2]];
    for (let k = 0; k < 4; k++) {
      const p = E[k], q = E[(k + 1) % 4], top = k % 2 ? [k === 1 ? 3 : -3, t.h + 1.5, 0] : [3 * Math.sign(q[0]), t.h + 1.5, 0], top0 = [3 * Math.sign(p[0]), t.h + 1.5, 0];
      if (k % 2) A.tri(q, p, top, c), A.tri(p, q, top, c); else A.quad(q, p, top0, top, k ? c : WHITE), A.quad(p, q, top, top0, k ? c : WHITE);
      const lp = [p[0], t.h - 0.35, p[2]], lq = [q[0], t.h - 0.35, q[2]];
      A.quad(lq, lp, p, q, k % 2 ? WHITE : c), A.quad(lp, lq, q, p, k % 2 ? WHITE : c);
    }
    // material da equipe: bancada, caixa de ferramentas, pneus, galões
    A.box(-3.4, 0, -3.4, 3.4, 0.9, 0.7, '#4a4f57').box(-3.4, 0.9, -3.4, 3.5, 0.05, 0.8, '#9a6a3c').box(1.6, 0, -3.5, 1.1, 1.15, 0.6, c).box(-4.6, 0.95, -3.4, 0.6, 0.4, 0.4, BRAND.yellow);
    for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) A.cyl(3.6 + k * 0.75, 0.02 + j * 0.24, -3.4, 0.33, 0.33, 0.22, '#17181b', 9);
    for (let k = 0; k < 3; k++) A.box(4.8, 0, 1 + k * 0.45, 0.3, 0.42, 0.22, k % 2 ? BRAND.red : BRAND.blue);
    A.box(0, 0.02, 0.3, 5.2, 0.01, 6.2, '#5b6068');
    S.panel(t.u, t.h - 0.17, t.v + t.hd + 0.23, 3, 0.34, 0, R['sp' + (i * 2 + 1)]);
    pool(fx, t.u, t.v, 6), lampHead(fx, t.u, t.h + 0.2, t.v, 1.6, 0.16);
  });
  for (const s of SUPPORT) vehicle(B.at(s.u, s.v, s.rot), s, S, R);
  for (const { u, v } of GENERATORS) B.at(u, v).box(0, 0.25, 0, 2.6, 1.5, 1.3, BRAND.yellow, 0, true).box(0, 0, 0, 2.2, 0.25, 1, DARKER).cyl(0.9, 1.75, 0, 0.07, 0.07, 0.5, DARKER, 6);
}

/** Veículos de apoio e carretas (frente = +z). */
function vehicle(A, s, S, R) {
  const side = (y, z, w, h, name) => { for (const k of [-1, 1]) { const yaw = s.rot + k * PI / 2, d = s.hw + 0.02; S.panel(s.u + sin(yaw) * d + sin(s.rot) * z, y, s.v + cos(yaw) * d + cos(s.rot) * z, w, h, yaw, R[name]); } };
  const wheels = (zs, r = 0.45) => { for (const z of zs) for (const x of [-1, 1]) wheelZ(A, x * (s.hw - 0.13), z, r, 0.28); };
  const w = s.hw, dark = '#1b2730', cab = (z0, z1, y0, y1, c) => {        // cabine: frente inclinada, para-brisa e janelas laterais
    const m = y0 + (y1 - y0) * 0.5, lean = (y1 - m) * 0.32;
    A.prism(-w, w, [[z0, y0], [z1, y0], [z1, m], [z1 - lean, y1], [z0, y1]], c);
    A.quad([-w + 0.12, m + 0.04, z1 + 0.012], [w - 0.12, m + 0.04, z1 + 0.012], [w - 0.12, y1 - 0.14, z1 - lean + 0.055], [-w + 0.12, y1 - 0.14, z1 - lean + 0.055], dark);
    for (const k of [-1, 1]) {
      const x = k * (w + 0.012), q = [[x, m + 0.06, z0 + 0.35], [x, m + 0.06, z1 - 0.12], [x, y1 - 0.18, z1 - lean - 0.05], [x, y1 - 0.18, z0 + 0.35]];
      k > 0 ? A.quad(q[1], q[0], q[3], q[2], dark) : A.quad(q[0], q[1], q[2], q[3], dark);
      A.box(k * (w - 0.28), y0 + 0.18, z1 + 0.01, 0.34, 0.18, 0.05, '#f1f3f5').box(k * (w + 0.14), m + 0.1, z1 - 0.15, 0.16, 0.36, 0.08, '#17181b', 0, true);
    }
    A.box(0, y0 - 0.12, z1 + 0.02, w * 2, 0.24, 0.16, '#23262c', 0, true).box(0, y0 + 0.16, z1 + 0.012, w * 0.9, 0.24, 0.03, '#2a2d33');
  };
  const tail = (z, y) => { for (const k of [-1, 1]) A.box(k * (w - 0.2), y, z, 0.26, 0.14, 0.04, '#a3161c'); };
  if (s.kind === 'carreta') {
    const c = '#' + s.color.toString(16).padStart(6, '0');
    A.box(0, 1.05, -1.6, w * 2, 2.85, 11.6, '#e9e8e3', 0, true).box(0, 0.75, -1.6, 1, 0.3, 11.4, DARKER, 0, true).box(0, 1.05, -1.6, w * 2 + 0.02, 0.5, 11.62, c);
    cab(5.1, 7.5, 0.62, 3.15, c), A.box(0, 0.6, 4.6, 0.9, 0.4, 1.6, DARKER).prism(-w + 0.1, w - 0.1, [[5.1, 3.15], [6.7, 3.15], [5.1, 3.8]], c).cyl(w - 0.2, 0.9, 4.85, 0.08, 0.08, 2.9, '#c9ccd0', 8);
    for (const k of [-1, 1]) A.box(k * (w - 0.12), 0.55, 0.4, 0.06, 0.5, 5.2, '#c9ccd0', 0, true);
    A.box(0, 1.15, -7.42, 0.05, 2.65, 0.03, GREY), tail(-7.43, 0.86), wheels([6.5, 3.9, -4.6, -5.8], 0.5), side(2.75, -1.6, 7.4, 0.95, s.color === 0x20242b ? 'garage' : 'logoWide');
  } else if (s.kind === 'ambulancia') {                                   // furgão
    const c = '#f4f4f1';
    A.prism(-w, w, [[-2.8, 0.42], [2.75, 0.42], [2.8, 0.98], [2.05, 1.24], [1.2, 2.28], [0.75, 2.5], [-2.75, 2.5]], c);
    A.quad([-w + 0.1, 1.3, 2.03], [w - 0.1, 1.3, 2.03], [w - 0.1, 2.2, 1.29], [-w + 0.1, 2.2, 1.29], dark);
    for (const k of [-1, 1]) {
      const x = k * (w + 0.012), q = [[x, 1.32, 0.55], [x, 1.32, 1.8], [x, 2.12, 1.18], [x, 2.12, 0.55]];
      k > 0 ? A.quad(q[1], q[0], q[3], q[2], dark) : A.quad(q[0], q[1], q[2], q[3], dark);
      A.box(k * w, 1.0, -0.9, 0.03, 0.24, 3.7, BRAND.red).box(k * w, 1.62, -1.3, 0.03, 0.18, 0.6, BRAND.red).box(k * w, 1.41, -1.3, 0.03, 0.6, 0.18, BRAND.red).box(k * (w - 0.28), 0.68, 2.79, 0.36, 0.2, 0.05, '#dfe8ee').box(k * (w - 0.16), 1.2, -2.79, 0.14, 0.5, 0.04, '#a3161c');
    }
    A.box(0, 0.36, 2.8, w * 2, 0.22, 0.14, '#23262c', 0, true).box(0, 2.5, 0.35, 1.5, 0.17, 0.32, BRAND.red).box(0, 0.6, -2.79, 0.03, 1.7, 0.03, GREY).box(0, 1.7, -2.785, 1.5, 0.5, 0.02, dark), wheels([1.85, -1.85], 0.36);
  } else if (s.kind === 'guincho') {
    cab(1.5, 3.5, 0.6, 2.4, BRAND.yellow), A.box(0, 2.4, 2.3, 1.4, 0.16, 0.3, '#ff9d1f');
    A.box(0, 0.78, -1.1, w * 2, 0.16, 5, '#59616b', 0, true).box(0, 0.4, 0, 0.9, 0.38, 6.6, DARKER, 0, true).box(0, 0.94, 1.25, w * 2, 0.9, 0.12, '#3a4049').bar([-0.7, 0.94, -3.5], [-0.7, 0.5, -4.3], 0.12, '#59616b').bar([0.7, 0.94, -3.5], [0.7, 0.5, -4.3], 0.12, '#59616b').cyl(0, 0.94, 0.7, 0.18, 0.18, 0.3, DARKER, 10);
    for (const k of [-1, 1]) A.box(k * (w - 0.05), 0.94, -1.1, 0.08, 0.12, 5, BRAND.yellow); tail(-3.62, 0.62), wheels([2.5, -1.7, -2.7], 0.45);
  } else {
    cab(1.6, 3.7, 0.6, 2.6, BRAND.red), A.box(0, 2.6, 2.5, 1.7, 0.17, 0.36, '#3b7be0');
    A.box(0, 0.6, -1.15, w * 2, 2.15, 5.3, BRAND.red, 0, true).box(0, 1.15, -1.15, w * 2 + 0.03, 0.26, 5.32, '#f4f4f1').box(0, 2.75, -1.3, 0.62, 0.16, 5.2, '#c9ccd0');
    for (const k of [-1, 1]) for (let j = 0; j < 3; j++) A.box(k * w, 1.55, -2.9 + j * 1.7, 0.05, 1.05, 1.5, '#b9bdc2');
    for (let k = 0; k < 8; k++) A.box(0, 2.92, -3.7 + k * 0.7, 0.62, 0.05, 0.08, '#8d939a');
    tail(-3.83, 0.75), wheels([2.6, -2.1], 0.48);
  }
}
/** Roda de um veículo virado para +z (eixo em x). */
function wheelZ(B, x, z, r, w) {
  const n = 10, c = '#17181b', P = (t, xx, q = r) => [xx, r + cos(t) * q, z + sin(t) * q];
  for (let k = 0; k < n; k++) {
    const a = k / n * PI * 2, b = (k + 1) / n * PI * 2;
    B.quad(P(a, x - w / 2), P(b, x - w / 2), P(b, x + w / 2), P(a, x + w / 2), c);
    for (const s of [-1, 1]) for (const [q, col, o] of [[r, c, 0], [r * 0.55, '#a9afb5', 0.012]]) { const xx = x + s * (w / 2 + o), p = [[xx, r, z], P(a, xx, q), P(b, xx, q)]; s > 0 ? B.tri(p[0], p[1], p[2], col) : B.tri(p[0], p[2], p[1], col); }
  }
}

// ------------------------------------------------------------------ iluminação
function lighting(cx, P, fx) {
  // torres: treliça triangular, plataforma e um painel de refletores voltado para a pista
  for (const t of TOWERS) {
    const rot = t.phi + PI, B = P.towers.at(t.u, t.v, rot), w0 = 0.85, w1 = 0.42, n = 7, L = [[-1, -0.6], [1, -0.6], [0, 1]];
    B.box(0, 0, 0, 2.4, 0.5, 2.4, '#8f8c85');
    const at = (k, j) => { const f = k / n, w = w0 + (w1 - w0) * f; return [L[j][0] * w, 0.4 + f * (t.h - 1), L[j][1] * w]; };
    for (let j = 0; j < 3; j++) {
      B.bar(at(0, j), at(n, j), 0.15, '#9aa2aa');
      for (let k = 0; k < n; k++) B.bar(at(k, j), at(k + 1, (j + 1) % 3), 0.07, '#8b939b');
    }
    B.box(0, t.h - 0.8, 0, 6.4, 0.12, 1.3, '#59616b', 0, true).box(0, t.h - 0.7, 0.5, 6.6, 3.1, 0.14, '#3a4049');
    fx.lamp.at(t.u, t.v, rot);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) fx.lamp.quad([-2.95 + i * 1.02, t.h - 0.45 + j * 0.95, 0.6], [-2.95 + i * 1.02 + 0.78, t.h - 0.45 + j * 0.95, 0.6], [-2.95 + i * 1.02 + 0.78, t.h + 0.25 + j * 0.95, 0.68], [-2.95 + i * 1.02, t.h + 0.25 + j * 0.95, 0.68], '#ffffff');
    fx.halo.panel(t.u + sin(rot) * 1.3, t.h + 0.9, t.v + cos(rot) * 1.3, 17, 12, rot, [0, 0, 1, 1]);
    cx.lampAt(t.u + sin(rot), t.h + 0.6, t.v + cos(rot), 85);
    // facho na pista
    const p = polar(t.phi, ring.rc(t.phi) - 4);
    fx.flood.floor(p.u, Y + 0.03, p.v, 84, 62, t.phi, [0, 0, 1, 1]);
  }
  // postes das ruas
  for (const l of LAMPS) {
    const B = P.lamps.at(l.u, l.v, l.rot), arms = l.double ? [1, -1] : [1];
    B.cyl(0, 0, 0, 0.13, 0.08, 8.2, '#7d848c', 7).box(0, 0, 0, 0.42, 0.35, 0.42, '#8f8c85');
    for (const s of arms) {
      B.bar([0, 8.1, 0], [0, 8.4, s * 2], 0.09, '#7d848c');
      fx.lamp.at(l.u, l.v, l.rot).box(0, 8.32, s * 2.1, 0.34, 0.1, 0.8, '#ffffff', 0, true);
      const hu = l.u + sin(l.rot) * s * 2.2, hv = l.v + cos(l.rot) * s * 2.2;
      pool(fx, hu, hv, 9.5);
      cx.lampAt(hu, 8.3, hv, 27);
      fx.halo.panel(hu, 8.3, hv, 1.9, 1.9, l.rot, [0, 0, 1, 1]).panel(hu, 8.3, hv, 1.9, 1.9, l.rot + PI / 2, [0, 0, 1, 1]);
    }
  }
}

// ------------------------------------------------------------------ beira da pista
function trackside(cx, B, fx, S, R) {
  // pórtico de largada sobre o anel
  const g = GANTRY.phi, r0 = ring.ri(g) - 2.2, r1 = ring.rb(g) + 1.1, a = polar(g, r0), b = polar(g, r1), m = polar(g, (r0 + r1) / 2), L = r1 - r0;
  for (const p of [a, b]) B.at(p.u, p.v, g).box(0, 0, 0, 0.9, 7.6, 0.9, DARKER).box(0, 0, 0, 1.3, 0.6, 1.3, GREY);
  B.at(m.u, m.v, g).box(0, 6.6, 0, 1, 1.9, L + 0.9, BRAND.dark, 0, true).box(0, 8.5, 0, 1.2, 0.14, L + 1.1, BRAND.red);
  for (const s of [-1, 1]) {
    const o = 0.53, at = (d, y) => { const q = polar(g, (r0 + r1) / 2 + d); return [q.u + cos(g) * o * s, y, q.v - sin(g) * o * s]; };
    S.panel(...at(0, 7.55), 7.2, 1.7, g + s * PI / 2, R.logo), S.panel(...at(-s * 8.6, 7.55), 7.6, 1.1, g + s * PI / 2, R.checker), S.panel(...at(s * 8.6, 7.55), 7.6, 1.1, g + s * PI / 2, R.checker);
  }
  for (const d of [-9, 0, 9]) { const q = polar(g, (r0 + r1) / 2 + d); lampHead(fx, q.u, 6.44, q.v, 0.5, 2.6, g); }
  // placas das zonas de julgamento e de frenagem, atrás do muro
  [[2.35, 1], [1.35, 2], [-0.45, 3], [-2.35, 4]].forEach(([phi, n]) => {
    for (const o of [-0.17, 0.17]) { const q = polar(phi + o, ring.rb(phi + o) + 0.62), h = phi + o + PI; B.at(q.u, q.v, h).box(0, 0, -0.09, 0.1, 4.6, 0.1, GREY).box(0, 3.82, -0.03, 1.96, 1.06, 0.04, DARKER, 0, true); S.panel(q.u, 4.35, q.v, 1.9, 1, h, R['zona' + n]); }
  });
  // contêiner da equipe de pista na via de serviço
  B.at(CONTAINER.u, CONTAINER.v, CONTAINER.rot).box(0, 0, 0, 6, 2.6, 2.4, BRAND.blue).box(0, 2.6, 0, 6.1, 0.1, 2.5, DARKER);
  for (let k = 0; k < 11; k++) B.box(-2.7 + k * 0.54, 0.1, -1.23, 0.1, 2.4, 0.06, '#16407f');
}

// ------------------------------------------------------------------ bandeiras (balançam no shader)
function flags(cx) {
  const pole = new ColorBuf(), g = { p: [], uv: [], c: [], i: [] }, colors = [BRAND.red, BRAND.yellow, '#f5f5f2', BRAND.blue, '#1f7a3f'];
  FLAGS.forEach((f, k) => {
    pole.at(f.u, f.v).cyl(0, 0, 0, 0.07, 0.04, 7.6, '#c9ccd0', 6).box(0, 0, 0, 0.4, 0.12, 0.4, '#8f8c85');
    const n = 6, i0 = g.p.length / 3, c = new Color(colors[k % colors.length]);
    for (let j = 0; j <= n; j++) for (const y of [4.2, 7.4]) g.p.push(f.u + 0.06 + j / n * 1.25, y, f.v), g.uv.push(j / n, k), g.c.push(c.r, c.g, c.b);
    for (let j = 0; j < n; j++) { const a = i0 + j * 2; g.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  cx.add(pole.mesh(cx.mat.steel, { cast: false }), 'mid');
  const geo = new BufferGeometry(), time = cx.time;
  geo.setAttribute('position', new Float32BufferAttribute(g.p, 3)), geo.setAttribute('uv', new Float32BufferAttribute(g.uv, 2)), geo.setAttribute('color', new Float32BufferAttribute(g.c, 3));
  geo.setIndex(g.i), geo.computeVertexNormals(), geo.computeBoundingSphere();
  const m = new MeshLambertMaterial({ vertexColors: true, side: 2 });
  m.onBeforeCompile = s => {
    patchLit(s, 0.7, true), s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\n  transformed.z += sin(uv.x * 5.5 - uTime * 4.2 + uv.y * 1.7) * .22 * uv.x;\n  transformed.y -= uv.x * .18;');
  };
  m.defines = { USE_UV: '' };
  cx.add(new Mesh(geo, m), 'mid');
}

// ------------------------------------------------------------------ carros dos visitantes
/** Carro de poucos polígonos (frente = +z). A cor de cada um vem da instância; vidros, pneus e luzes são fixos. */
function parkedGeometry(kind) {
  const B = new ColorBuf(), W = '#ffffff', hw = 0.86, T = '#101114', hatch = kind === 0;
  const body = hatch ? [[-1.95, 0.3], [1.95, 0.3], [2.02, 0.55], [1.9, 0.72], [0.95, 0.86], [-1.9, 0.92], [-2.0, 0.6]] : [[-2.15, 0.3], [2.15, 0.3], [2.2, 0.55], [2.08, 0.7], [1.05, 0.84], [-1.35, 0.9], [-2.1, 0.88], [-2.2, 0.6]];
  B.prism(-hw, hw, body, W);
  const cab = hatch ? [[-1.86, 0.9], [0.92, 0.85], [0.22, 1.4], [-1.35, 1.44]] : [[-1.42, 0.88], [1.0, 0.84], [0.28, 1.36], [-0.85, 1.38]];
  B.prism(-0.76, 0.76, cab, T);                                           // vidros (o volume da cabine) e o teto pintado por cima
  const [r1, r0] = [cab[2], cab[3]];
  B.quad([-0.7, r1[1] + 0.012, r1[0]], [0.7, r1[1] + 0.012, r1[0]], [0.7, r0[1] + 0.012, r0[0]], [-0.7, r0[1] + 0.012, r0[0]], W);
  for (const s of [-1, 1]) {                                              // colunas
    const x = s * 0.765;
    for (const [z0, z1, w] of [[cab[1][0], r1[0], 0.09], [-0.35, -0.42, 0.1], [cab[0][0], r0[0], 0.16]]) { const y0 = 0.87, y1 = 1.4, q = [[x, y0, z0 + w], [x, y0, z0 - w], [x, y1, z1 - w], [x, y1, z1 + w]]; s > 0 ? B.quad(q[0], q[1], q[2], q[3], W) : B.quad(q[1], q[0], q[3], q[2], W); }
    for (const z of hatch ? [1.22, -1.2] : [1.32, -1.3]) wheelZ(B, s * 0.76, z, 0.3, 0.2);
    const f = hatch ? 1.99 : 2.17, t = hatch ? -1.98 : -2.17;
    B.box(s * 0.58, 0.52, f, 0.42, 0.13, 0.08, '#e8ecef').box(s * 0.62, 0.6, t, 0.32, 0.15, 0.08, '#a3161c').box(s * 0.95, 0.88, 0.75, 0.16, 0.1, 0.12, T);
  }
  B.box(0, 0.3, hatch ? 1.99 : 2.17, 1.5, 0.12, 0.1, '#23252a').box(0, 0.42, hatch ? -2.0 : -2.19, 0.5, 0.12, 0.04, '#d9d9d4');
  return B.geometry();
}

function parking(cx) {
  const cars = parkedCars(), M = new Matrix4(), c = new Color(), paints = ['#e8e8e4', '#c9ccd0', '#2a2c31', '#8d9298', '#a3161c', '#1d4f8f', '#f1f1ee', '#5b6068', '#c4451c', '#255c3a', '#d9b43a', '#7a1f2c'];
  for (const kind of [0, 1]) {
    const list = cars.filter(p => (p.seed * 97 | 0) % 2 === kind), inst = new InstancedMesh(parkedGeometry(kind), cx.mat.solid, list.length);
    list.forEach((p, i) => { M.makeRotationY(p.h).setPosition(p.u, Y - 0.005, p.v), inst.setMatrixAt(i, M), inst.setColorAt(i, c.set(paints[Math.floor(p.seed * 7919) % paints.length])); });
    inst.computeBoundingSphere(), inst.receiveShadow = true, inst.castShadow = false;
    cx.add(inst, 'mid');
  }
}

// ------------------------------------------------------------------ vegetação
/** Árvore ou palmeira; `far`: a versão simples, para as que estão longe da câmera. */
function treeGeometry(kind, far = false) {
  if (kind === 'palm') {
    const B = new ColorBuf();
    let px = 0, pz = 0;
    if (far) px = Math.sin(1.4) * 0.5, B.bar([0, 0, 0], [px, 6.25, 0], 0.26, '#826a47');
    else for (let k = 0; k < 5; k++) { const x = Math.sin(k * 0.28) * 0.5, n = Math.sin((k + 1) * 0.28) * 0.5; B.bar([x, k * 1.25, 0], [n, (k + 1) * 1.25, 0], 0.3 - k * 0.03, k % 2 ? '#8a6f4d' : '#7a6142'), px = n; }
    for (let k = 0; k < 9; k++) {
      const a = k / 9 * PI * 2, s = sin(a), c = cos(a), y = 6.25, P = (r, h, w) => [px + s * r + c * w, y + h, pz + c * r - s * w], col = k % 2 ? '#3f7d33' : '#4d8f3a';
      const p = [[0, 0.05, 0.05], [1.1, 0.5, 0.34], [2.2, 0.15, 0.3], [3.0, -0.75, 0.04]];
      if (far) p.splice(1, 1);
      for (let j = 0; j < p.length - 1; j++) { const [r0, h0, w0] = p[j], [r1, h1, w1] = p[j + 1]; B.quad(P(r0, h0, 0), P(r0, h0 - 0.12, w0), P(r1, h1 - 0.12, w1), P(r1, h1, 0), col), B.quad(P(r0, h0 - 0.12, -w0), P(r0, h0, 0), P(r1, h1, 0), P(r1, h1 - 0.12, -w1), col); }
    }
    return B.geometry();
  }
  const trunk = new ColorBuf().cyl(0, 0, 0, 0.2, 0.13, 2.4, '#6b4b2f', far ? 4 : 6, false).geometry().toNonIndexed(), parts = [trunk], rand = seeded(kind === 'bush' ? 5 : 77);
  for (const [x, y, z, r, k] of [[0, 3.6, 0, 1.75, 0.92], [0.9, 3.0, 0.5, 1.15, 0.8], [-0.8, 3.1, -0.55, 1.2, 1.02], [0.1, 4.6, -0.1, 1.15, 1.1]]) {
    const g = new IcosahedronGeometry(far ? r * 1.06 : r, far ? 0 : 1), p = g.attributes.position, seen = new Map(), col = [];
    for (let i = 0; i < p.count; i++) { const key = [p.getX(i), p.getY(i), p.getZ(i)].map(q => q.toFixed(2)).join(), f = seen.get(key) ?? 0.86 + rand() * 0.26; seen.set(key, f), p.setXYZ(i, x + p.getX(i) * f, y + p.getY(i) * f * 0.85, z + p.getZ(i) * f); const t = k * (0.8 + 0.25 * (p.getY(i) - y + r) / (2 * r)); col.push(0.105 * t, 0.235 * t, 0.06 * t); }
    g.setAttribute('color', new Float32BufferAttribute(col, 3)), g.deleteAttribute('uv'), g.computeVertexNormals();
    parts.push(g);
  }
  return mergeGeometries(parts);
}

const TREE_NEAR = 95;                            // m da câmera
function greenery(cx) {
  const M = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3(), c = new Color(), rand = seeded(3303);
  const lists = { tree: [], palm: [] };
  for (const t of INNER_TREES) lists[t.kind].push([t.u, 0, t.v, t.s]);
  // mata dos morros da ilha, em volta da cerca
  for (const [u, y, v, k] of cx.hills) if (rand() < (k === 1 ? 0.25 : 0.5)) lists[rand() < 0.16 ? 'palm' : 'tree'].push([u + (rand() - 0.5) * 5, y - 0.45, v + (rand() - 0.5) * 5, 0.95 + rand() * 0.75]);
  // duas malhas instanciadas por espécie (a completa, para as árvores perto da câmera, e a simples): quem vai em qual é
  // refeito quando a câmera anda; nenhuma projeta sombra
  const sets = ['tree', 'palm'].map(kind => {
    const list = lists[kind].map(([u, y, v, k]) => ({
      u, v, m: M.compose(p.set(u, y, v), q.setFromAxisAngle(up, rand() * 6.28), s.set(k, k * (0.9 + rand() * 0.25), k)).toArray(),
      c: c.setHSL(0.25 + rand() * 0.06, 0.12, 0.78 + rand() * 0.2).toArray(),
    }));
    const lod = [false, true].map(far => {
      const inst = new InstancedMesh(treeGeometry(kind, far), kind === 'palm' ? cx.mat.soft : cx.mat.solid, list.length);
      list.forEach((t, i) => { inst.setMatrixAt(i, M.fromArray(t.m)), inst.setColorAt(i, c.fromArray(t.c)); });
      inst.computeBoundingSphere(), inst.receiveShadow = inst.castShadow = false;   // (calculada com todas: vale para qualquer divisão)
      return cx.add(inst);
    });
    return { list, lod };
  });
  let cu = Infinity, cv = 0;
  cx.updaters.push(cam => {
    if (Math.hypot(cam.u - cu, cam.v - cv) < 14) return;
    cu = cam.u, cv = cam.v;
    for (const { list, lod } of sets) {
      const n = [0, 0];
      for (const t of list) {
        const k = Math.hypot(t.u - cu, t.v - cv) < TREE_NEAR ? 0 : 1, i = n[k]++;
        lod[k].instanceMatrix.array.set(t.m, i * 16), lod[k].instanceColor.array.set(t.c, i * 3);
      }
      lod.forEach((mesh, k) => { mesh.count = n[k], mesh.visible = n[k] > 0, mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; });
    }
  });
}

// ------------------------------------------------------------------ telão
/** Telão: a marca e, durante o drift do jogador, os pontos e o combo ao vivo (no máximo 4 desenhos por segundo, só com ele à vista). */
function screen(cx) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), { phi, r, w, h, y } = SCREEN, p = polar(phi, r), rot = wrap(phi + PI);
  c.width = 768, c.height = 432;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const mat = new MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.85, roughness: 0.4 }), face = new Mesh(new PlaneGeometry(w - 0.6, h - 0.6), mat), B = new ColorBuf();
  face.position.set(p.u + sin(rot) * 0.47, y + h / 2, p.v + cos(rot) * 0.47), face.rotation.y = rot;
  B.at(p.u, p.v, rot).box(0, y, 0, w, h, 0.9, '#1b1e24', 0, true).box(0, y + h, 0, w + 0.4, 0.3, 1.2, BRAND.red);
  for (const x of [-w / 2 + 1.6, w / 2 - 1.6]) B.box(x, 0, 0, 0.8, y + 0.1, 0.9, DARKER).bar([x, y + 1, -0.5], [x, 0.2, -2.6], 0.3, GREY);
  cx.add(B.mesh(cx.mat.solid)), cx.add(face, 'mid');
  let drawn = '', best = 0, last = 0;
  cx.screen = (now, drift, onTrack) => {
    if (now - last < 0.25 && now >= last) return;
    last = now;
    const live = drift?.active && onTrack, pts = live ? Math.round(drift.points) : 0;
    if (pts > best) best = pts;
    const logo = !live && (now % 12 < 7 || !best), sig = live ? 'L' + pts + '|' + drift.combo : logo ? 'logo' + (now % 12 < 7 ? 0 : 1) : 'M' + best;
    if (sig === drawn) return;
    drawn = sig;
    const W = c.width, H = c.height;
    if (logo) drawLogo(g, W, H, { sub: now % 12 < 7 ? 'BEM-VINDO À ILHA DO DRIFT' : 'ENTRE NA PISTA E FAÇA PONTOS' });
    else {
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, '#14161b'), gr.addColorStop(1, live ? '#571015' : '#1b2f57'), g.fillStyle = gr, g.fillRect(0, 0, W, H);
      g.fillStyle = BRAND.red, g.fillRect(0, 0, W, 64), g.fillStyle = '#fff', fitText(g, live ? 'DRIFT AO VIVO' : 'MELHOR DRIFT DO DIA', W / 2, 34, W * 0.9, 40);
      g.fillStyle = '#fff', fitText(g, (live ? pts : best).toLocaleString('pt-BR'), W / 2, 210, W * 0.92, 170);
      g.fillStyle = BRAND.yellow, fitText(g, live ? 'COMBO ×' + drift.combo.toLocaleString('pt-BR') : 'FAÇA O SEU NA PISTA', W / 2, 356, W * 0.9, 64);
    }
    tex.needsUpdate = true;
  };
  cx.screen(1, null, false);
}
