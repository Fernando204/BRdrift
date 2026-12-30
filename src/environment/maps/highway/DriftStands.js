import { InstancedMesh, Matrix4, DynamicDrawUsage, Color } from 'three';
import { ColorBuf, BRAND } from './DriftKit.js';
import { STANDS, SECTORS, STAND, SEATS_X, rowY, rowZ, standPoint } from './DriftLayout.js';

/**
 * Arquibancadas da Ilha do Drift: módulos retos de concreto (degraus, frente, laterais e fundo com pilares, porta e
 * número do setor), assentos coloridos, escada no meio, guarda-corpos e, nos setores A e B, cobertura em balanço com
 * tesouras de aço e luminárias. Uma malha por setor e material (o que está fora da vista ou da sombra é descartado).
 *
 * Os assentos têm dois níveis de detalhe: de longe, faixas com a textura dos assentos; os módulos mais perto da câmera
 * ganham os assentos de verdade (instâncias, encaixadas por cima das faixas).
 */
const HALF = STAND.width / 2, CONCRETE = '#b9b5ab', DARK = '#8f8c85', STEP = '#cfcbc0', STEEL = '#9aa2aa', FRAME = '#3a4049';
const NEAR_MODULES = 4, NEAR = 46;

export function* buildStands(cx) {
  const { Buf } = cx.kit;
  for (const S of SECTORS) {
    const list = STANDS.filter(m => m.sector === S.id), solid = new ColorBuf(), steel = new ColorBuf(), seats = new Buf(), lamps = new cx.kit.Buf();
    for (const m of list) buildModule(cx, m, S, solid, steel, seats, lamps, m === list[0], m === list[list.length - 1]), yield;
    cx.add(solid.mesh(cx.mat.solid));
    cx.add(seats.mesh(cx.mat.seats, { cast: false }));
    cx.add(steel.mesh(cx.mat.steel, { cast: S.roof }), 'mid');
    if (S.roof) cx.add(lamps.mesh(cx.mat.lamp, { cast: false }), 'mid');
    yield 'ilha: arquibancada';
  }
  yield 'ilha: assentos';
  nearSeats(cx);
  yield;
}

function buildModule(cx, m, S, solid, steel, seats, lamps, first, last) {
  const A = solid.at(m.u, m.v, m.phi), T = steel.at(m.u, m.v, m.phi), n = m.rows, D = m.depth, H = 0.95;
  const z0 = k => rowZ(k) - 0.3, z1 = k => rowZ(k) + 0.52, stair = STAND.aisle / 2;
  // frente: parede até a primeira fileira, com uma faixa na cor da casa
  const y0 = rowY(0);
  A.quad([HALF, 0, 0], [-HALF, 0, 0], [-HALF, 0.5, 0], [HALF, 0.5, 0], DARK);
  A.quad([HALF, 0.5, 0], [-HALF, 0.5, 0], [-HALF, y0 + 0.28, 0], [HALF, y0 + 0.28, 0], S.roof ? BRAND.blue : '#2a5fae');
  A.quad([-HALF, y0 + 0.28, 0.14], [HALF, y0 + 0.28, 0.14], [HALF, y0 + 0.28, 0], [-HALF, y0 + 0.28, 0], STEP);
  A.quad([-HALF, y0, 0.14], [HALF, y0, 0.14], [HALF, y0 + 0.28, 0.14], [-HALF, y0 + 0.28, 0.14], CONCRETE);
  A.quad([-HALF, y0, z0(0) + 0.01], [HALF, y0, z0(0) + 0.01], [HALF, y0, 0.14], [-HALF, y0, 0.14], CONCRETE);
  for (let k = 0; k < n; k++) {
    const y = rowY(k), a = z0(k), b = k === n - 1 ? D - 0.18 : z1(k), shade = k % 2 ? CONCRETE : '#b2aea4';
    if (k) A.quad([HALF, y - STAND.rise, a], [-HALF, y - STAND.rise, a], [-HALF, y, a], [HALF, y, a], DARK);
    A.quad([-HALF, y, b], [HALF, y, b], [HALF, y, a], [-HALF, y, a], shade);
    // laterais em tiras até o chão
    A.quad([HALF, 0, b], [HALF, 0, a], [HALF, y, a], [HALF, y, b], '#aca89e'), A.quad([-HALF, 0, a], [-HALF, 0, b], [-HALF, y, b], [-HALF, y, a], '#aca89e');
    // escada: um degrau intermediário por fileira, com a quina amarela
    if (k < n - 1) A.box(0, y, b - 0.2, stair * 2 - 0.12, STAND.rise / 2, 0.4, STEP), A.box(0, y + STAND.rise / 2 - 0.03, b - 0.39, stair * 2 - 0.12, 0.035, 0.05, BRAND.yellow);
    // faixas de assentos (8 por textura)
    for (const s of [-1, 1]) {
      const x0 = s * stair, x1 = s * (stair + SEATS_X.length / 2 * STAND.seat), [l, r] = s < 0 ? [x1, x0] : [x0, x1], U = SEATS_X.length / 16;
      const V = (x, yy, z, u, v) => { const p = standPoint(m, x, z); return seats.vert(p.u, yy, p.v, u, v); };
      const i = V(l, y + 0.4, a + 0.42, 0, 0); V(r, y + 0.4, a + 0.42, U, 0), V(r, y + 0.38, a + 0.74, U, 0.6), V(l, y + 0.38, a + 0.74, 0, 0.6), V(r, y + 0.78, a + 0.8, U, 1), V(l, y + 0.78, a + 0.8, 0, 1);
      seats.i.push(i, i + 2, i + 1, i, i + 3, i + 2, i + 3, i + 4, i + 2, i + 3, i + 5, i + 4);
    }
  }
  A.quad([HALF, 0, z0(0)], [HALF, 0, 0], [HALF, y0 + 0.28, 0], [HALF, y0, z0(0)], '#aca89e'), A.quad([-HALF, 0, 0], [-HALF, 0, z0(0)], [-HALF, y0, z0(0)], [-HALF, y0 + 0.28, 0], '#aca89e');
  // fundo: parede com pilares, faixa do setor, porta e janelas
  const top = m.height + H, zb = D;
  A.box(0, 0, zb - 0.09, STAND.width, top, 0.18, '#c6c2b7');
  A.quad([-HALF, 0, zb + 0.012], [HALF, 0, zb + 0.012], [HALF, 0.9, zb + 0.012], [-HALF, 0.9, zb + 0.012], '#6d7076');
  A.quad([-HALF, top - 1.15, zb + 0.012], [HALF, top - 1.15, zb + 0.012], [HALF, top - 0.2, zb + 0.012], [-HALF, top - 0.2, zb + 0.012], S.roof ? BRAND.red : BRAND.blue);
  for (const x of [-HALF + 0.3, -4.75, 4.75, HALF - 0.3]) A.box(x, 0, zb + 0.18, 0.5, top, 0.36, '#a9a59b');
  A.box(0, 0, zb + 0.03, 2.9, 2.75, 0.08, FRAME), A.box(0, 0.04, zb + 0.05, 2.5, 2.5, 0.09, '#15171b');
  for (const x of [-2.9, 2.9, -7, 7]) A.box(x, 2.5, zb + 0.04, 1.7, 0.85, 0.09, '#24303a');
  cx.signBuf.panel(...wallAt(m, 0, 3.35, zb + 0.09), 3.6, 1.2, m.phi, cx.signs['stand' + S.id]);
  if (m.index % 2) cx.signBuf.panel(...wallAt(m, 0, top - 0.68, zb + 0.03), 7.2, 0.86, m.phi, cx.signs['sp' + m.index % cx.sponsors]);
  // guarda-corpos: frente, laterais das pontas e corrimão da escada
  const rail = (a, b) => T.bar(a, b, 0.05, STEEL);
  for (let x = -HALF + 0.1; x <= HALF; x += 1.88) rail([x, y0 + 0.28, 0.07], [x, y0 + 1.02, 0.07]);
  for (const y of [y0 + 0.66, y0 + 1.02]) rail([-HALF, y, 0.07], [HALF, y, 0.07]);
  for (const [x, on] of [[-HALF + 0.06, first ? 1 : 0], [HALF - 0.06, last ? 1 : 0]]) {
    if (!on && m.index % 2) continue;
    for (const o of [0.55, 1]) rail([x, y0 + o, 0.3], [x, rowY(n - 1) + o, z0(n - 1) + 0.3]);
    for (let k = 0; k < n; k += 2) rail([x, rowY(k), z0(k) + 0.3], [x, rowY(k) + 1, z0(k) + 0.3]);
  }
  for (let k = 1; k < n - 1; k += 3) { const x = -stair + 0.03, b = Math.min(k + 2, n - 1); rail([x, rowY(k), z0(k) + 0.2], [x, rowY(k) + 0.95, z0(k) + 0.2]), rail([x, rowY(b), z0(b) + 0.2], [x, rowY(b) + 0.95, z0(b) + 0.2]), rail([x, rowY(k) + 0.95, z0(k) + 0.2], [x, rowY(b) + 0.95, z0(b) + 0.2]); }
  if (S.roof) roof(cx, m, A, T, lamps, top);
}
const wallAt = (m, x, y, z) => { const p = standPoint(m, x, z); return [p.u, y, p.v]; };

/** Cobertura em balanço: pilares atrás, vigas treliçadas e a telha com testeira. */
function roof(cx, m, A, T, lamps, top) {
  const D = m.depth, yb = top + 2.7, yf = yb + 1.3, zf = -1.2, zr = D + 1.6, slope = z => yb + (yf - yb) * (zr - z) / (zr - zf);
  A.quad([-HALF - 0.25, slope(zr) + 0.12, zr], [HALF + 0.25, slope(zr) + 0.12, zr], [HALF + 0.25, slope(zf) + 0.12, zf], [-HALF - 0.25, slope(zf) + 0.12, zf], '#e8e9ea');
  A.quad([-HALF - 0.25, slope(zf), zf], [HALF + 0.25, slope(zf), zf], [HALF + 0.25, slope(zr), zr], [-HALF - 0.25, slope(zr), zr], '#efdde8');
  A.box(0, yf - 0.62, zf - 0.03, STAND.width + 0.5, 0.92, 0.1, BRAND.dark, 0, true), A.box(0, yf - 0.7, zf - 0.05, STAND.width + 0.5, 0.08, 0.14, BRAND.red, 0, true);
  A.box(0, slope(zr) - 0.16, zr, STAND.width + 0.5, 0.3, 0.12, BRAND.dark, 0, true);
  const mid = m.index % 3 === 0 ? 'logoWide' : 'sp' + (m.index * 3) % cx.sponsors, p = wallAt(m, 0, yf - 0.16, zf - 0.09);
  cx.signBuf.panel(...p, mid === 'logoWide' ? 6.1 : 4.4, 0.76, m.phi + Math.PI, cx.signs[mid]);
  for (const x of [-7.2, 0, 7.2]) {
    T.box(x, 0, D + 0.55, 0.36, slope(D + 0.55) - 0.1, 0.36, '#59616b');
    const a = [x, slope(D + 0.4) - 0.9, D + 0.4];
    T.bar([x, slope(zr) - 0.1, zr], [x, slope(zf) - 0.12, zf + 0.1], 0.2, '#59616b');
    T.bar(a, [x, slope(1.4) - 0.2, 1.4], 0.14, '#59616b');
    for (let k = 0; k < 5; k++) { const z = D - k * (D - 1.8) / 5, zz = z - (D - 1.8) / 10, yl = a[1] + (slope(1.4) - 0.2 - a[1]) * (a[2] - z) / (a[2] - 1.4); T.bar([x, yl, z], [x, slope(zz) - 0.12, zz], 0.08, '#6d7680'); }
  }
  // luminárias sob a cobertura
  for (const x of [-3.6, 3.6]) for (const z of [2.5, D - 2.5]) {
    const y = slope(z) - 0.06, i = lamps.count;
    for (const [dx, dz] of [[-1.1, -0.12], [1.1, -0.12], [1.1, 0.12], [-1.1, 0.12]]) { const q = standPoint(m, x + dx, z + dz); lamps.vert(q.u, y, q.v); }
    lamps.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
}

/** Assento de verdade (concha com encosto) e as instâncias nos módulos mais perto da câmera. */
function nearSeats(cx) {
  const b = new ColorBuf(), W = '#ffffff';
  b.box(0, 0.42, 0.33, 0.47, 0.05, 0.4, W).box(0, 0.46, 0.55, 0.45, 0.38, 0.05, W).box(0, 0.02, 0.36, 0.08, 0.4, 0.08, '#4a4f57');
  const geo = b.geometry(), per = SEATS_X.length * 12, inst = new InstancedMesh(geo, cx.mat.solid, per * NEAR_MODULES), M = new Matrix4(), c = new Color();
  const palette = ['#1f55b5', '#1f55b5', '#1f55b5', '#e9e9e4', '#1f55b5', '#ffc91f', '#1f55b5', '#1a4796'].map(h => new Color(h));
  inst.instanceMatrix.setUsage(DynamicDrawUsage), inst.boundingSphere = cx.bounds, inst.receiveShadow = true, inst.count = 0;
  inst.setColorAt(0, palette[0]);
  cx.near.add(inst);
  let shown = '';
  const order = STANDS.map(m => ({ m, d: 0 }));
  cx.updaters.push(cam => {
    for (const o of order) { const p = standPoint(o.m, 0, o.m.depth / 2); o.d = Math.hypot(p.u - cam.u, p.v - cam.v); }
    const list = order.filter(o => o.d < NEAR).sort((a, q) => a.d - q.d).slice(0, NEAR_MODULES), sig = list.map(o => o.m.index).sort().join();
    if (sig === shown) return;
    shown = sig;
    let i = 0;
    for (const { m } of list) for (let k = 0; k < m.rows; k++) SEATS_X.forEach((x, j) => {
      const p = standPoint(m, x, rowZ(k) - 0.3 + 0.24);
      M.makeRotationY(m.phi).setPosition(p.u, rowY(k), p.v), inst.setMatrixAt(i, M), inst.setColorAt(i, c.copy(palette[j % 14 % 8]).offsetHSL(0, 0, ((j * 7 + k * 3) % 5 - 2) * 0.008)), i++;
    });
    inst.count = i, inst.visible = i > 0;
    inst.instanceMatrix.needsUpdate = true, inst.instanceColor.needsUpdate = true;
  });
}
