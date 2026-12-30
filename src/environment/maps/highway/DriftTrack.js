import { BufferGeometry, Float32BufferAttribute, Mesh, Color, InstancedMesh, CylinderGeometry, Matrix4 } from 'three';
import { ribbon, stripe } from './RestKit.js';
import { ColorBuf, PanelBuf, BRAND } from './DriftKit.js';
import {
  CENTER, FLOOR_Y, ring, polar, PAD, LINKS, linkMargin, spline, seeded, GATE, gateHalf, SERVICE_GATE, serviceGateHalf, SERVICE_R, SERVICE_HALF, SERVICE_ROAD,
  AVENUE, avenueHalf, BOULEVARD, LOT, LOT_ROWS, PADDOCK, WORKSHOP_LOT, PLAZA, PERIM, MOUTH, BARRIER_RUNS, GATE_WALLS, FENCE, TIRE_ZONES, TIRE_DEPTH, tireReach, INFIELD_TIRES,
  GANTRY, shorePoints, inGateGap, LOT_MEDIAN, BEDS, STAND_GATES,
} from './DriftLayout.js';

/**
 * Chão da Ilha do Drift: a ilha (praia, encosta e morros), gramado, ruas, a pista com zebras, área de escape e marcas de
 * pneu, os muros com pneus e tela, e a cerca. Tudo no referencial do complexo (x = u, z = v).
 */
const Y = FLOOR_Y, PAINT = Y + 0.008, { PI } = Math, TAU = PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const xz = p => ({ x: p.u, z: p.v });
const UP = { up: true, cast: false };
/** Chão por último, do que está por cima para o que está por baixo: a GPU descarta os pontos já cobertos sem calcular a cor deles. */
const ORDER = { kerb: 0.1, paint: 0.1, yellow: 0.1, track: 0.2, plain: 0.2, beds: 0.2, escape: 0.3, street: 0.3, gravel: 0.4, pavers: 0.5, grass: 0.6 };
const ground = (cx, name, mesh) => { if (mesh) mesh.renderOrder = ORDER[name], cx.far.add(mesh); };

export function* buildTrack(cx) {
  for (const part of [buildIsland, buildGround, buildRing, buildMarks, buildBarriers]) part(cx), yield 'ilha: ' + part.name;
}

// ------------------------------------------------------------------ ilha
/** Do gramado (na cerca) para fora: morro baixo com mato, encosta de pedra, areia e o fundo do mar. */
function buildIsland(cx) {
  const rand = seeded(6021), pts = shorePoints(), pos = [], colors = [], idx = [], c = new Color();
  const grass = new Color(0x4f7a37), dark = new Color(0x2f5226), rock = new Color(0x857d70), sand = new Color(0xd2bf95), wet = new Color(0xa3936c);
  const T = [[0, 0, 0], [0.06, 0.12, 0], [0.2, 0.62, 0], [0.4, 1, 0], [0.58, 0.86, 0], [0.76, 0.34, 0], [0.88, 0, -1.6], [1, 0, -5.9], [1.16, 0, -7.6], [1.45, 0, -12]];
  const n = pts.length, R = T.length;
  cx.hills = [];
  pts.forEach((p, i) => {
    const flat = p.hill === 0, wob = 1 + 0.09 * Math.sin(i * 0.61) + 0.06 * Math.sin(i * 1.37);
    T.forEach(([t, h, low], k) => {
      const jitter = k > 1 && !flat ? (rand() - 0.5) * 5 : 0, d = p.band * t * (k > 4 && !flat ? wob : 1);
      const y = k === 0 ? -0.05 : flat ? Math.min(-0.15, low) : h * p.hill * (0.8 + rand() * 0.4) + low + (k > 5 ? (rand() - 0.5) * 0.7 : 0);
      const u = p.u + p.nu * d + p.nv * jitter, v = p.v + p.nv * d - p.nu * jitter;
      pos.push(u, y, v);
      if (k >= 7) c.copy(sand).lerp(k === 7 ? sand : wet, k === 7 ? rand() * 0.2 : 0.4 + rand() * 0.3);
      else if (k === 6) c.copy(rock).lerp(dark, rand() * 0.3);
      else c.copy(grass).lerp(dark, rand() * (0.25 + 0.35 * t));
      colors.push(c.r, c.g, c.b);
      if (k >= 1 && k <= 5 && !flat) cx.hills.push([u, y, v, k]);
    });
  });
  for (let i = 0; i < n; i++) for (let k = 0; k < R - 1; k++) {
    const a = i * R + k, b = a + 1, d = ((i + 1) % n) * R + k, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)), g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.setIndex(idx), g.computeVertexNormals();
  const m = new Mesh(g, cx.mat.hill);
  m.receiveShadow = true;
  cx.far.add(m);
}

// ------------------------------------------------------------------ gramado, ruas e praça
function buildGround(cx) {
  const { Buf } = cx.kit, B = { grass: new Buf(), street: new Buf(), pavers: new Buf(), beds: new Buf(), paint: new Buf(), yellow: new Buf() };
  const G = 1 / 14, S = 1 / 9, K = 1 / 6;
  const rect = (Bf, u0, v0, u1, v1, y, uv, cell = 60) => {
    const nu = Math.max(1, Math.ceil((u1 - u0) / cell)), nv = Math.max(1, Math.ceil((v1 - v0) / cell)), i0 = Bf.count;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = lerp(u0, u1, i / nu), v = lerp(v0, v1, j / nv); Bf.vert(u, y, v, u * uv, v * uv); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = i0 + j * (nu + 1) + i, b = a + nu + 1; Bf.upTri(a, b, a + 1), Bf.upTri(a + 1, b, b + 1); }
  };
  // gramado: o retângulo da frente e o semicírculo do fundo, um pouco abaixo do asfalto
  const gy = 0.005;
  rect(B.grass, -PERIM.u - 0.5, PERIM.v0 - 0.5, PERIM.u + 0.5, CENTER.v, gy, G);
  {
    const N = 48, rows = [0, 60, 120, PERIM.r + 0.5], i0 = B.grass.count;
    for (let k = 0; k <= N; k++) for (const r of rows) { const p = polar(lerp(PI / 2, -PI / 2, k / N), r); B.grass.vert(p.u, gy, p.v, p.u * G, p.v * G); }
    for (let k = 0; k < N; k++) for (let j = 0; j < rows.length - 1; j++) { const a = i0 + k * rows.length + j, b = a + rows.length; B.grass.upTri(a, a + 1, b), B.grass.upTri(a + 1, b + 1, b); }
  }
  // praça e passeio em volta das arquibancadas (coroa do muro da pista até PLAZA.r1)
  const yp = 0.022;
  rect(B.pavers, -PLAZA.u, PLAZA.v0, PLAZA.u, PLAZA.v1 - 20, yp, K, 40);
  {
    const N = 120, i0 = B.pavers.count;
    for (let k = 0; k <= N; k++) { const phi = k / N * TAU; for (const r of [ring.rb(phi) + 0.2, PLAZA.r1]) { const p = polar(phi, r); B.pavers.vert(p.u, yp + 0.002, p.v, p.u * K, p.v * K); } }
    for (let k = 0; k < N; k++) { const a = i0 + k * 2; B.pavers.upTri(a, a + 1, a + 2), B.pavers.upTri(a + 1, a + 3, a + 2); }
    for (const s of [-1, 1]) {                                          // cantos entre a praça e o passeio
      const q = [[s * PLAZA.u, PLAZA.v1 - 20], [s * PLAZA.u, PLAZA.v1], [s * 96, PLAZA.v1], [s * 40, PLAZA.v1 - 20]].map(([u, v]) => B.pavers.vert(u, yp, v, u * K, v * K));
      B.pavers.upTri(q[0], q[1], q[2]), B.pavers.upTri(q[0], q[2], q[3]);
    }
  }
  for (const b of BEDS) rect(B.beds, b.u0, b.v0, b.u1, b.v1, 0.03, G);
  // ruas: avenida, bulevar, portões, serviço e pátios
  const line = (pts, half, y = Y) => ribbon(B.street, pts, half, y, { uvScale: S });
  const av = [];
  for (let v = MOUTH - 0.5; v <= BOULEVARD.v + 1; v += 3) av.push({ x: 0, z: v });
  line(av, i => avenueHalf(av[i].z));
  line([{ x: -BOULEVARD.u, z: BOULEVARD.v }, { x: -60, z: BOULEVARD.v }, { x: 60, z: BOULEVARD.v }, { x: BOULEVARD.u, z: BOULEVARD.v }], BOULEVARD.half);
  line(SERVICE_ROAD.map(xz), SERVICE_HALF, Y - 0.002);
  const gate = [];
  for (let v = GATE.v0 - 1; v < CENTER.v - ring.re(PI) + 6; v += 2.5) gate.push({ x: 0, z: v });
  line(gate, i => gateHalf(gate[i].z), Y + 0.001);
  const F = SERVICE_GATE.phi, sg = [];
  for (let r = ring.re(F) + 4; r < SERVICE_R; r += 2.5) sg.push({ x: Math.sin(F) * r, z: CENTER.v + Math.cos(F) * r, r });
  line(sg, i => serviceGateHalf(sg[i].r), Y + 0.001);
  rect(B.street, LOT.u0, LOT.v0, LOT.u1, LOT_MEDIAN.v0, Y, S), rect(B.street, LOT.u0, LOT_MEDIAN.v1, LOT.u1, LOT.v1, Y, S);
  rect(B.street, LOT.u0, LOT_MEDIAN.v0, LOT_MEDIAN.u0, LOT_MEDIAN.v1, Y, S), rect(B.street, LOT_MEDIAN.u1, LOT_MEDIAN.v0, LOT.u1, LOT_MEDIAN.v1, Y, S);
  rect(B.street, PADDOCK.u0, PADDOCK.v0, PADDOCK.u1, PADDOCK.v1, Y, S), rect(B.street, WORKSHOP_LOT.u0, WORKSHOP_LOT.v0, WORKSHOP_LOT.u1, WORKSHOP_LOT.v1, Y - 0.001, S);
  for (const [a, b] of LOT.throats) rect(B.street, a, LOT.v1, b, BOULEVARD.v - BOULEVARD.half + 0.1, Y, S);
  for (const [a, b] of PADDOCK.throats) rect(B.street, a, PADDOCK.v1, b, BOULEVARD.v - BOULEVARD.half + 0.1, Y, S);
  // curvas de concordância das esquinas
  const fillet = (u, v, su, sv, r) => {                                  // canto em (u, v), abrindo para (su, sv)
    const c = B.street.vert(u, Y, v, u * S, v * S), ids = [];
    for (let k = 0; k <= 7; k++) { const t = k / 7 * PI / 2, x = u + su * r * (1 - Math.sin(t)), z = v + sv * r * (1 - Math.cos(t)); ids.push(B.street.vert(x, Y, z, x * S, z * S)); }
    for (let k = 0; k < 7; k++) B.street.upTri(c, ids[k], ids[k + 1]);
  };
  const v0 = BOULEVARD.v - BOULEVARD.half;
  for (const s of [-1, 1]) fillet(s * AVENUE.half, v0, s, -1, 5), fillet(s * GATE.half, v0 + 2 * BOULEVARD.half, s, 1, 5);
  for (const [a, b] of [...LOT.throats, ...PADDOCK.throats]) fillet(a, v0, -1, -1, 3.5), fillet(b, v0, 1, -1, 3.5);

  // pintura: eixo duplo amarelo, bordos, faixas de pedestre, vagas
  const L = (Bf, pts, off, w, o) => stripe(Bf, pts, off, w, PAINT, o), P = (...a) => a.map(([u, v]) => ({ x: u, z: v }));
  for (const o of [0.14, -0.14]) L(B.yellow, P([0, MOUTH], [0, 230], [0, 259]), o, 0.12), L(B.yellow, P([12, BOULEVARD.v], [80, BOULEVARD.v], [148, BOULEVARD.v]), o, 0.12), L(B.yellow, P([-12, BOULEVARD.v], [-80, BOULEVARD.v], [-148, BOULEVARD.v]), o, 0.12);
  const serv = SERVICE_ROAD.map(xz);
  // bordos da via de serviço: o de fora começa depois das entradas do estacionamento e do pátio
  const past = serv.findIndex(p => p.z > 281), out = serv.slice(past, serv.length - past);
  L(B.paint, serv, 0.3 - SERVICE_HALF, 0.12), L(B.paint, out, SERVICE_HALF - 0.3, 0.12);
  L(B.paint, serv, 0, 0.12, { dash: 3, gap: 6 });
  for (const s of [-1, 1]) L(B.paint, P([s * 5.6, 220], [s * 5.6, 236], [s * 5.6, 256]), 0, 0.14), L(B.paint, P([s * 12, 271.65], [s * 148, 271.65]), 0, 0.14), L(B.paint, P([s * 5.6, 278], [s * 5.6, 305]), 0, 0.14);
  for (const [a, b] of [[28.5, 173.5], [-12, -48.5], [-65.5, -170.5]]) L(B.paint, P([a, 262.35], [b, 262.35]), 0, 0.14);   // o bordo de baixo abre nas entradas
  const zebra = (u, v, along, len, w = 3.2) => { for (let k = -len / 2 + 0.4; k < len / 2; k += 0.95) along ? L(B.paint, P([u + k, v - w / 2], [u + k, v + w / 2]), 0, 0.45) : L(B.paint, P([u - w / 2, v + k], [u + w / 2, v + k]), 0, 0.45); };
  zebra(20.5, 258, true, 8), zebra(38, BOULEVARD.v, false, 9.4), zebra(-28, BOULEVARD.v, false, 9.4), zebra(0, 259.5, true, 11), zebra(0, 276.5, true, 11), zebra(98, BOULEVARD.v, false, 9.4);
  for (const [i, row] of LOT_ROWS.entries()) {
    const f = row.back - row.dir * LOT.stallD;
    for (let u = LOT.su0; u <= LOT.su1 + 0.01; u += LOT.stallW) L(B.paint, P([u, row.back], [u, f]), 0, 0.1);
    void i;
  }
  for (const [u0, u1] of [[-140, -168]]) for (let u = u0 + 6; u >= u1; u -= 8) L(B.paint, P([u, 219], [u, 237]), 0, 0.12);
  for (const u of [-64.8, -74, -84.2, -95]) L(B.paint, P([u, 250.6], [u, 255.4]), 0, 0.12);

  for (const k in B) ground(cx, k, B[k].mesh(cx.mat[k], UP));
  const D = new PanelBuf(), dy = PAINT + 0.004, arrow = (u, v, rot) => D.floor(u, dy, v, 0.9, 2.6, rot, cx.decals.arrow);
  arrow(-3, 238, 0), arrow(3, 238, PI), arrow(-3, 292, 0), arrow(3, 292, PI), arrow(22.7, 250, PI), arrow(179.3, 250, 0), arrow(60, 244.5, PI / 2), arrow(130, 244.5, PI / 2), arrow(130, 225.5, -PI / 2), arrow(60, 225.5, -PI / 2);
  for (let k = 0; k < 3; k++) D.floor(LOT.su0 + (k + 0.5) * LOT.stallW, dy, 250.3, 1.9, 1.9, 0, cx.decals.cadeirante);
  D.floor(PAD.u + 78, dy, 452 - 22, 62, 12, 0, cx.decals.ilha);
  cx.decalBuf = D;
}

// ------------------------------------------------------------------ pista
function buildRing(cx) {
  const { Buf } = cx.kit, B = { track: new Buf(), plain: new Buf(), escape: new Buf(), gravel: new Buf(), kerb: new Buf(), paint: new Buf(), yellow: new Buf() };
  const N = 288;
  let len = 0, prev = null;
  const lens = [];
  for (let k = 0; k <= N; k++) { const p = polar(k / N * TAU, ring.rc(k / N * TAU)); if (prev) len += Math.hypot(p.u - prev.u, p.v - prev.v); lens.push(len), prev = p; }
  const tiles = Math.round(len / 40);                                   // a textura fecha a volta sem emenda
  const band = (Bf, r0, r1, uv, y = Y, skip = null) => {
    let last = -1;
    for (let k = 0; k <= N; k++) {
      const phi = k / N * TAU;
      if (skip && skip(phi)) { last = -1; continue; }
      const a = polar(phi, r0(phi)), b = polar(phi, r1(phi)), [u0, v0, u1, v1] = uv(phi, k, a, b), i = Bf.vert(a.u, y, a.v, u0, v0);
      Bf.vert(b.u, y, b.v, u1, v1);
      if (last >= 0) Bf.upTri(last, last + 1, i), Bf.upTri(last + 1, i + 1, i);
      last = i;
    }
  };
  const along = k => lens[k] / len * tiles, W = 1 / 7;
  band(B.track, phi => ring.ri(phi) - 0.05, ring.rc, (phi, k) => [0, along(k), 0.5, along(k)]);
  band(B.track, ring.rc, phi => ring.re(phi) + 0.05, (phi, k) => [0.5, along(k), 1, along(k)]);
  band(B.escape, phi => ring.re(phi) - 0.05, ring.ra, (phi, k) => [0, along(k) * 1.6, 1, along(k) * 1.6], Y - 0.002);
  band(B.gravel, phi => ring.ra(phi) - 0.05, phi => ring.rb(phi) + 0.3, (phi, k, a, b) => [a.u * W, a.v * W, b.u * W, b.v * W], Y - 0.004);
  // miolo: pátio e ligações
  {
    const i0 = B.plain.vert(PAD.u, Y - 0.003, PAD.v, PAD.u * W, PAD.v * W), ids = [];
    for (let k = 0; k <= 72; k++) { const t = k / 72 * TAU, u = PAD.u + Math.sin(t) * PAD.r, v = PAD.v + Math.cos(t) * PAD.r; ids.push(B.plain.vert(u, Y - 0.003, v, u * W, v * W)); }
    for (let k = 0; k < 72; k++) B.plain.upTri(i0, ids[k], ids[k + 1]);
    for (const l of LINKS) ribbon(B.plain, l.pts.map(xz), i => l.pts[i].half, Y - 0.003, { uvScale: W });
  }
  // zebras: bordo interno (menos nas bocas das ligações) e externo (menos nos portões)
  const mouth = phi => { const p = polar(phi, ring.ri(phi) - 0.6); return LINKS.some(l => linkMargin(l, p.u, p.v) < 0.4); };
  const gap = phi => inGateGap(phi) || inGateGap(phi + 0.02) || inGateGap(phi - 0.02);
  const blocks = Math.round(len / 2.5), kerbUv = (phi, k) => [0, lens[k] / len * blocks, 1, lens[k] / len * blocks];
  // perfil de zebra de autódromo: nasce rente ao asfalto, sobe 25 mm e termina num chanfro; nas pontas desce até o chão
  const KERB = [[0, 0], [0.45, 0.01], [0.9, 0.025], [1, -0.014]];
  const kerb = (track, out, skip) => {                                    // track/out: raio do lado da pista e do lado de fora
    let last = -1;
    for (let k = 0; k <= N; k++) {
      const phi = k / N * TAU, off = j => skip(phi + j / N * TAU);
      if (off(0)) { last = -1; continue; }
      const up = off(1) || off(-1) ? 0 : off(2) || off(-2) ? 0.6 : 1, i = B.kerb.count, v = lens[k] / len * blocks;
      for (const [x, h] of KERB) { const p = polar(phi, lerp(track(phi), out(phi), x)); B.kerb.vert(p.u, PAINT + h * (h > 0 ? up : 1), p.v, x, v); }
      if (last >= 0) for (let j = 0; j < KERB.length - 1; j++) B.kerb.upTri(last + j, last + j + 1, i + j), B.kerb.upTri(last + j + 1, i + j + 1, i + j);
      last = i;
    }
  };
  kerb(phi => ring.ri(phi) + 0.55, phi => ring.ri(phi) - 0.75, mouth), kerb(phi => ring.re(phi) - 0.35, phi => ring.re(phi) + 0.95, gap);
  band(B.paint, phi => ring.ri(phi) + 0.85, phi => ring.ri(phi) + 1.03, kerbUv, PAINT, mouth);
  band(B.paint, phi => ring.re(phi) - 0.83, phi => ring.re(phi) - 0.65, kerbUv, PAINT, gap);
  // bordas das ligações e do pátio
  const onAsphalt = (p, self) => {
    const d = Math.hypot(p.u - CENTER.u, p.v - CENTER.v), phi = Math.atan2(p.u - CENTER.u, p.v - CENTER.v);
    return d > ring.ri(phi) - 0.4 || (self !== 'pad' && Math.hypot(p.u - PAD.u, p.v - PAD.v) < PAD.r) || LINKS.some(l => l.id !== self && linkMargin(l, p.u, p.v) < 0.1);
  };
  const edge = (pts, self, w = 0.18, Bf = B.paint) => {
    let run = [];
    const flush = () => { if (run.length > 1) stripe(Bf, run, 0, w, PAINT); run = []; };
    for (const p of pts) onAsphalt(p, self) ? flush() : run.push(xz(p));
    flush();
  };
  for (const l of LINKS) for (const s of [-1, 1]) edge(l.pts.map((p, i) => { const a = l.pts[Math.max(i - 1, 0)], b = l.pts[Math.min(i + 1, l.pts.length - 1)], d = Math.hypot(b.u - a.u, b.v - a.v) || 1; return { u: p.u + s * (b.v - a.v) / d * (p.half - 0.35), v: p.v - s * (b.u - a.u) / d * (p.half - 0.35) }; }), l.id);
  const circle = (r, n = 96) => Array.from({ length: n + 1 }, (_, k) => ({ u: PAD.u + Math.sin(k / n * TAU) * r, v: PAD.v + Math.cos(k / n * TAU) * r }));
  edge(circle(PAD.r - 0.35), 'pad');
  stripe(B.yellow, circle(9).map(xz), 0, 0.22, PAINT, { dash: 2.4, gap: 1.6 }), stripe(B.paint, circle(20).map(xz), 0, 0.16, PAINT, { dash: 3, gap: 3 });
  // zonas de julgamento junto ao muro (as "zonas externas" do drift) e o letreiro de cada uma
  const D = cx.decalBuf, dy = PAINT + 0.004;
  [[2.35, 1], [1.35, 2], [-0.45, 3], [-2.35, 4]].forEach(([phi, n]) => {
    for (let k = -2; k <= 2; k++) { const a = phi + k * 0.062, r = ring.re(a) - 3.3, p = polar(a, r), q = polar(a + 0.01, ring.re(a + 0.01) - 3.3); D.floor(p.u, dy, p.v, 7.6, 4.6, Math.atan2(q.u - p.u, q.v - p.v) + PI / 2, cx.decals.hatch); }
    const p = polar(phi, ring.re(phi) - 8);
    D.floor(p.u, dy, p.v, 9, 3, phi, cx.decals['zona' + n]);
  });
  D.floor(PAD.u, dy, PAD.v - 14.5, 9.5, 3.2, 0, cx.decals.donut);    // no centro fica a árvore de Natal
  // largada: quadriculado de lado a lado
  {
    const g = GANTRY.phi, r0 = ring.ri(g) + 1.2, r1 = ring.re(g) - 1, n = Math.floor((r1 - r0) / 0.8);
    for (let j = 0; j < 3; j++) for (let i = j % 2; i < n; i += 2) {
      const da = 0.8 / ring.rc(g), a0 = g + (j - 1.5) * da, q = [polar(a0, r0 + i * 0.8), polar(a0, r0 + (i + 1) * 0.8), polar(a0 + da, r0 + i * 0.8), polar(a0 + da, r0 + (i + 1) * 0.8)].map(p => B.paint.vert(p.u, PAINT, p.v));
      B.paint.upTri(q[0], q[1], q[2]), B.paint.upTri(q[1], q[3], q[2]);
    }
  }
  for (const k in B) ground(cx, k, B[k].mesh(cx.mat[k], k === 'kerb' ? { cast: false } : UP));
}

// ------------------------------------------------------------------ marcas de pneu
/** Pares de riscos escuros que somem nas pontas: drifts no anel, círculos no pátio e a linha das ligações. */
function buildMarks(cx) {
  const rand = seeded(1313), pos = [], col = [], idx = [], uv = [];
  let id = 0;
  const mark = (pts, off, w, alpha) => {
    let prev = -1, run = 900 * id++;                                     // cada risco lê outro pedaço do ruído
    const n = pts.length;
    pts.forEach((p, i) => {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)], d = Math.hypot(b.u - a.u, b.v - a.v) || 1, nx = (b.v - a.v) / d, nz = -(b.u - a.u) / d;
      if (i) run += Math.hypot(p.u - a.u, p.v - a.v);
      const al = alpha * Math.min(1, i / 5, (n - 1 - i) / 5), q = pos.length / 3;
      for (const s of [-1, 1]) pos.push(p.u + nx * (off + s * w / 2), PAINT - 0.003, p.v + nz * (off + s * w / 2)), col.push(1, 1, 1, al), uv.push((s + 1) / 2, run);
      if (prev >= 0) idx.push(prev, q, prev + 1, prev + 1, q, q + 1);
      prev = q;
    });
  };
  const pair = (pts, gap, w, a) => { mark(pts, gap / 2, w, a), mark(pts, -gap / 2, w * (0.7 + rand() * 0.3), a * (0.6 + rand() * 0.4)); };
  for (let k = 0; k < 44; k++) {                                         // de um lado ao outro da pista, com o carro atravessado
    const phi0 = rand() * TAU, L = 0.3 + rand() * 0.75, a = (rand() - 0.5) * 1.5, b = (rand() - 0.5) * 1.6, n = Math.ceil(L * 118 / 4), dir = rand() < 0.7 ? 1 : -1;
    const pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, phi = phi0 + dir * L * t, s = lerp(a, b, t) + 0.25 * Math.sin(t * PI * (1 + (k % 3))); return polar(phi, ring.rc(phi) + Math.max(-0.86, Math.min(0.9, s)) * ring.hw(phi)); });
    pair(pts, 1.1 + rand() * 0.8, 0.22 + rand() * 0.14, 0.34 + rand() * 0.34);
  }
  for (let k = 0; k < 15; k++) {                                         // círculos do pátio
    const r = 5 + rand() * 24, du = (rand() - 0.5) * 14, dv = (rand() - 0.5) * 14, a0 = rand() * TAU, sweep = 1.5 + rand() * 6, n = Math.ceil(sweep * r / 2.2);
    if (Math.hypot(du, dv) + r > PAD.r - 1.5) continue;
    pair(Array.from({ length: n + 1 }, (_, i) => { const t = a0 + sweep * i / n, q = r + Math.sin(t * 0.7) * 1.4; return { u: PAD.u + du + Math.sin(t) * q, v: PAD.v + dv + Math.cos(t) * q }; }), 1.3, 0.26, 0.4 + rand() * 0.3);
  }
  for (const l of LINKS) for (let k = 0; k < 4; k++) {
    const i0 = Math.floor(rand() * l.pts.length * 0.35), i1 = Math.floor(l.pts.length * (0.65 + rand() * 0.35)), o = (rand() - 0.5) * 7, seg = l.pts.slice(i0, i1);
    if (seg.length < 8) continue;
    pair(seg.map((p, i) => { const a = seg[Math.max(i - 1, 0)], b = seg[Math.min(i + 1, seg.length - 1)], d = Math.hypot(b.u - a.u, b.v - a.v) || 1, off = o * Math.cos(i / seg.length * PI * 1.3); return { u: p.u + (b.v - a.v) / d * off, v: p.v - (b.u - a.u) / d * off }; }), 1.35, 0.24, 0.36 + rand() * 0.2);
  }
  // saída da oficina e do portão
  pair(spline([[-14, 246], [-8, 250], [-3.4, 258], [-3, 276], [-2, 300], [8, 330], [30, 345]], 3), 1.4, 0.22, 0.4);
  // frenagens: riscos retos e curtos antes das zonas de julgamento e na chegada ao portão
  for (const phi of [2.75, 1.75, -0.05, -1.95, PI - 0.2]) for (let k = 0; k < 4; k++) {
    const s = (rand() - 0.3) * 0.9, L = 0.1 + rand() * 0.12, p0 = phi + (rand() - 0.5) * 0.22, drift = (rand() - 0.5) * 0.12;
    pair(Array.from({ length: 13 }, (_, i) => { const a = p0 - L * i / 12; return polar(a, ring.rc(a) + (s + drift * i / 12) * ring.hw(a)); }), 1.45, 0.24, 0.5 + rand() * 0.35);
  }
  // escapadas: atravessam a zebra e correm rente à mureta antes de voltar
  for (let k = 0; k < 13; k++) {
    const phi0 = rand() * TAU, L = 0.16 + rand() * 0.16, reach = 0.45 + rand() * 0.45, dir = rand() < 0.7 ? 1 : -1;
    if (inGateGap(phi0) || inGateGap(phi0 + dir * L) || inGateGap(phi0 + dir * L / 2)) continue;
    pair(Array.from({ length: 19 }, (_, i) => { const t = i / 18, a = phi0 + dir * L * t; return polar(a, lerp(ring.re(a) - 3, ring.ra(a) - 1, Math.sin(t * PI) * reach)); }), 1.3 + rand() * 0.5, 0.24, 0.45 + rand() * 0.3);
  }
  // manchas: óleo nas vagas e nos pátios, borracha moída no pátio de 360° e na largada
  const stain = (u, v, r, alpha) => {
    const q = pos.length / 3, a0 = rand() * TAU, k = 0.6 + rand() * 0.8;
    pos.push(u, PAINT - 0.003, v), col.push(1, 1, 1, alpha), uv.push(2, 0);
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, w = r * (0.75 + rand() * 0.5), x = Math.sin(a) * w, z = Math.cos(a) * w * k; pos.push(u + x * Math.cos(a0) + z * Math.sin(a0), PAINT - 0.003, v - x * Math.sin(a0) + z * Math.cos(a0)), col.push(1, 1, 1, 0), uv.push(2, 0), idx.push(q, q + 1 + i, q + 1 + (i + 1) % 9); }
  };
  for (const row of LOT_ROWS) for (let u = LOT.su0 + LOT.stallW / 2; u < LOT.su1; u += LOT.stallW) if (rand() < 0.55) stain(u + (rand() - 0.5) * 0.7, row.back - row.dir * (1.2 + rand() * 1.1), 0.22 + rand() * 0.45, 0.45 + rand() * 0.4);
  for (let k = 0; k < 14; k++) stain(lerp(PADDOCK.u0 + 3, PADDOCK.u1 - 3, rand()), lerp(PADDOCK.v0 + 3, PADDOCK.v1 - 3, rand()), 0.3 + rand() * 0.8, 0.4 + rand() * 0.35);
  for (let k = 0; k < 10; k++) stain(lerp(WORKSHOP_LOT.u0 + 2, WORKSHOP_LOT.u1 - 2, rand()), lerp(WORKSHOP_LOT.v0 + 2, WORKSHOP_LOT.v1 - 2, rand()), 0.25 + rand() * 0.6, 0.45 + rand() * 0.35);
  for (let k = 0; k < 12; k++) { const a = GANTRY.phi + 0.02 + rand() * 0.08, p = polar(a, ring.rc(a) + (rand() - 0.5) * 1.5 * ring.hw(a)); stain(p.u, p.v, 0.4 + rand() * 0.9, 0.4 + rand() * 0.3); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)), g.setAttribute('color', new Float32BufferAttribute(col, 4)), g.setAttribute('aMark', new Float32BufferAttribute(uv, 2)), g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new Mesh(g, cx.mat.marks);
  m.renderOrder = 1;
  cx.near.add(m);
}

// ------------------------------------------------------------------ muros, pneus, telas e cerca
const WALL = [[0, 0], [0.03, 0.1], [0.14, 0.34], [0.2, 0.98], [0.5, 0.98], [0.5, 0]];
function buildBarriers(cx) {
  const { Buf } = cx.kit, solid = new ColorBuf(), steel = new ColorBuf(), signs = new PanelBuf(), mesh = new Buf(), rand = seeded(5005);
  const wall = { p: [], w: [], i: [] };
  /** Muro de concreto em blocos (cor, juntas e manchas no material `wall`): liso ao longo, com quinas no perfil, nas dobras e nas pontas. */
  const profile = (pts, inward, use) => {
    const vert = (q, al, y, k) => (wall.p.push(...q), wall.w.push(al, y, k), wall.p.length / 3 - 1);
    const rows = pts.map((p, i) => {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d * inward, nz = (b[0] - a[0]) / d * inward;
      return WALL.map(([o, y]) => [p[0] - nx * o, y, p[1] - nz * o]);
    });
    const turn = pts.map((p, i) => {
      if (!i || i === pts.length - 1) return 0;
      const a = pts[i - 1], b = pts[i + 1], t = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
      return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
    });
    let acc = 0;
    const al = pts.map((p, i) => i ? acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0);
    for (let j = 0; j < WALL.length - 1; j++) {
      const k = j < 3 ? use : 0, pair = i => [vert(rows[i][j], al[i], WALL[j][1], k), vert(rows[i][j + 1], al[i], WALL[j + 1][1], k)];
      let last = pair(0);
      for (let i = 1; i < rows.length; i++) {
        const [c, d] = pair(i), [a, b] = last;
        inward > 0 ? wall.i.push(a, c, d, a, d, b) : wall.i.push(c, a, b, c, b, d);
        last = turn[i] > 0.3 ? pair(i) : [c, d];
      }
    }
    for (const end of [0, rows.length - 1]) {                              // tampa das pontas (a meio bloco: sem junta em cima)
      const ids = rows[end].map((q, j) => vert(q, 2, WALL[j][1], 0)), flip = (end === 0) === (inward > 0);
      for (let j = 1; j < ids.length - 1; j++) flip ? wall.i.push(ids[0], ids[j], ids[j + 1]) : wall.i.push(ids[0], ids[j + 1], ids[j]);
    }
  };
  /** Tela de proteção: postes a cada ~6 m, inclinados para dentro no alto, e a malha entre eles. */
  const net = (pts, y0, y1, out, every = 2, color = '#7d848c') => {
    let last = -1, acc = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d, nz = (b[0] - a[0]) / d;
      if (i) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      const x = p[0] - nx * out, z = p[1] - nz * out, k = mesh.count;
      mesh.vert(x, y0, z, acc / 1.1, y0 / 1.1), mesh.vert(x, y1, z, acc / 1.1, y1 / 1.1);
      if (last >= 0) mesh.i.push(last, k, last + 1, last + 1, k, k + 1);
      last = k;
      if (i % every === 0) steel.at(x, z, Math.atan2(nx, nz)).box(0, y0 - 0.3, -0.05, 0.08, y1 - y0 + 0.35, 0.08, color);
    });
  };
  let sp = 0;
  for (const run of BARRIER_RUNS) {
    const pts = run.map(phi => { const p = polar(phi, ring.rb(phi)); return [p.u, p.v]; });
    profile(pts, -1, 1);                                                   // a face da frente olha para a pista
    net(pts, 0.98, 3.7, -0.35);
    for (let i = 3; i < run.length - 2; i += 3) {                        // faixas dos patrocinadores, na face voltada para a pista
      const phi = run[i], r = ring.rb(phi);
      if (TIRE_ZONES.some(z => Math.abs(Math.atan2(Math.sin(phi - (z.from + z.to) / 2), Math.cos(phi - (z.from + z.to) / 2))) < (z.to - z.from) / 2 + 0.03)) continue;
      const a = pts[i - 1], b = pts[i + 1], p = polar(phi, r - 0.03);
      signs.panel(p.u, 0.62, p.v, 5.6, 0.62, Math.atan2(b[1] - a[1], -(b[0] - a[0])), cx.signs['sp' + sp++ % cx.sponsors], 0.06);
    }
  }
  GATE_WALLS.forEach((w, k) => { profile(w, [-1, 1, 1, -1][k], 0.5); if (k < 2) net(w, 0.98, 2.9, k % 2 ? 0.25 : -0.25); });
  // gradis entre os módulos das arquibancadas
  for (const [u0, v0, u1, v1] of STAND_GATES) {
    const L = Math.hypot(u1 - u0, v1 - v0);
    solid.at((u0 + u1) / 2, (v0 + v1) / 2, Math.atan2(-(v1 - v0), u1 - u0)).box(0, 0, 0, L, 0.4, 0.2, '#b7b4ab').box(0, 2.36, 0, L, 0.08, 0.08, '#5d646c');
    net([[u0, v0], [u1, v1]], 0.4, 2.36, 0, 1, '#5d646c');
  }
  // cerca do complexo: mureta baixa e gradil
  profile(FENCE, 1, 0), net(FENCE, 0.9, 2.5, 0.25, 1, '#5d646c');
  for (const p of FENCE.length ? [FENCE[2], FENCE[FENCE.length - 3]] : []) solid.at(p[0], p[1]).box(0, 0, 0, 0.8, 3.1, 0.8, '#2a2e37').box(0, 3.1, 0, 1, 0.16, 1, BRAND.red);
  // pilhas de pneus (instâncias): vermelhas e brancas alternadas
  const spots = [];
  for (const z of TIRE_ZONES) {
    const n = Math.round((z.to - z.from) * ring.rb(z.from) / 0.72);
    for (let i = 0; i <= n; i++) { const phi = lerp(z.from, z.to, i / n); if (inGateGap(phi) || tireReach(z, phi) < 0.5) continue; for (let j = 0; j < 1; j++) { const p = polar(phi, ring.rb(phi) + TIRE_DEPTH / 2 - tireReach(z, phi) + (i % 2 ? 0.1 : -0.06)); spots.push([p.u, p.v, i % 6 < 3 ? (i % 6 < 2 ? '#e33a33' : '#f1f0ea') : '#33353a']); } }
  }
  for (const t of INFIELD_TIRES) for (let k = 0; k < 7; k++) { const a = k / 6 * TAU, r = k === 6 ? 0 : 0.72; spots.push([t.u + Math.sin(a) * r, t.v + Math.cos(a) * r, k % 2 ? '#e33a33' : '#f1f0ea']); }
  const geo = new CylinderGeometry(0.35, 0.37, 1.02, 10, 1, false), inst = new InstancedMesh(geo, cx.mat.tires, spots.length), M = new Matrix4(), c = new Color();
  spots.forEach(([u, v, color], i) => { M.makeRotationY(rand() * 6).setPosition(u, 0.51 + Y, v), inst.setMatrixAt(i, M), inst.setColorAt(i, c.set(color)); });
  inst.computeBoundingSphere(), inst.receiveShadow = true;
  cx.near.add(inst);

  const wg = new BufferGeometry();
  wg.setAttribute('position', new Float32BufferAttribute(wall.p, 3)), wg.setAttribute('aWall', new Float32BufferAttribute(wall.w, 3)), wg.setIndex(wall.i);
  wg.computeVertexNormals(), wg.computeBoundingSphere();
  const walls = new Mesh(wg, cx.mat.wall);
  walls.castShadow = walls.receiveShadow = true;
  cx.add(walls), cx.add(solid.mesh(cx.mat.solid)), cx.add(steel.mesh(cx.mat.steel, { cast: false }), 'mid');
  cx.signBuf = signs;
  const m = mesh.mesh(cx.mat.mesh, { cast: false });
  m.renderOrder = 2;
  cx.add(m, 'mid');
  void rand, WORKSHOP_LOT;
}
