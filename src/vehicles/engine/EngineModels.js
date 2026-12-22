import { Box3, Group } from 'three';
import { C, PartSet } from './EngineParts.js';

/**
 * Motores em 3D, montados de peças simples a partir da ficha do motor (layout, cilindros, turbo) e da aparência (EngineLooks.js).
 * Referencial do motor: virabrequim ao longo de z com as polias em +z, y para cima, origem no eixo do virabrequim; admissão em +x e
 * escape em -x (nos motores em linha). Medidas em metros, próximas das reais.
 *
 * Devolve { group, spin: [{ node, ratio }], box, ports } — ports são os pontos onde o cofre liga as mangueiras.
 */
export function buildEngineModel(spec, look, turbo, materials) {
  const p = new PartSet(), group = new Group(), spin = [];
  const kind = spec.layout[0], build = kind === 'F' ? boxer : kind === 'V' || kind === 'W' ? vee : inline;
  const ports = build(p, spec, look, turbo, spin, materials);
  group.add(p.build(materials));
  for (const s of spin) group.add(s.node);
  group.updateMatrixWorld(true);
  return { group, spin, ports, box: new Box3().setFromObject(group) };
}

/** Hélice (pás, cubo) que gira com o motor. */
export function fanBlades(materials, r, blades, color = C.black, depth = 0.03) {
  const p = new PartSet();
  p.rod('plastic', color, [0, 0, -depth / 2], [0, 0, depth / 2], r * 0.28);
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2, m = r * 0.62;
    p.box('plastic', color, [m, 0, 0], [r * 0.74, r * 0.34, 0.004], { r: 0, rot: [0.45, 0, 0] });
    p.lists.plastic.at(-1).rotateZ(a);
  }
  return p.build(materials);
}

function pulley(p, x, y, z, r, color = C.steel) {
  p.rod('metal', color, [x, y, z - 0.014], [x, y, z + 0.014], r, r, 22);
  p.rod('metal', C.iron, [x, y, z + 0.012], [x, y, z + 0.018], r * 0.55, r * 0.45);
}

/** Correia pelos pontos externos das polias (cada polia: [x, y, r], em ordem anti-horária). */
function belt(p, list, z) {
  list.forEach(([x, y, r], i) => {
    const [x2, y2, r2] = list[(i + 1) % list.length], l = Math.hypot(x2 - x, y2 - y), nx = (y2 - y) / l, ny = -(x2 - x) / l;
    const a = [x + nx * r, y + ny * r, z], b = [x2 + nx * r2, y2 + ny * r2, z];
    p.rod('plastic', C.rubber, a, b, 0.007, 0.007, 6);
  });
}

function alternator(p, x, y, z) {
  p.rod('metal', C.alu, [x, y, z - 0.13], [x, y, z - 0.025], 0.062, 0.066, 18);
  p.rod('metal', C.cast, [x, y, z - 0.1], [x, y, z - 0.055], 0.069, 0.069, 18);
  pulley(p, x, y, z, 0.03);
}

function turboUnit(p, [x, y, z], k = 1) {
  p.ring('metal', C.rust, [x, y, z - 0.055 * k], [0, 0, 1], 0.055 * k, 0.03 * k);
  p.rod('metal', C.rust, [x, y, z - 0.09 * k], [x, y, z - 0.02 * k], 0.045 * k);
  p.rod('metal', C.iron, [x, y, z - 0.03 * k], [x, y, z + 0.03 * k], 0.034 * k);
  p.ring('metal', C.alu, [x, y, z + 0.055 * k], [0, 0, 1], 0.055 * k, 0.027 * k);
  p.rod('metal', C.alu, [x, y, z + 0.02 * k], [x, y, z + 0.11 * k], 0.042 * k, 0.036 * k);
  p.rod('metal', C.steel, [x - 0.09 * k, y + 0.05 * k, z - 0.02 * k], [x - 0.09 * k, y + 0.05 * k, z + 0.04 * k], 0.028 * k);   // atuador da wastegate
  p.hose('metal', C.brass, [[x, y + 0.03 * k, z], [x + 0.03, y + 0.1 * k, z], [x + 0.1, y + 0.1 * k, z - 0.02]], 0.005, 6);         // linha de óleo
}

/** Filtro redondo sobre o carburador, com a borboleta de fixação e o bocal. */
function roundFilter(p, x, y, z, r, color) {
  p.rod('metal', color, [x, y, z], [x, y + 0.012, z], r, r, 32);
  p.rod('plastic', 0x8a7a55, [x, y + 0.012, z], [x, y + 0.05, z], r * 0.94, r * 0.94, 32);
  p.rod('metal', color, [x, y + 0.05, z], [x, y + 0.064, z], r, r * 0.95, 32);
  p.rod('metal', C.chrome, [x, y + 0.064, z], [x, y + 0.078, z], 0.01, 0.006, 8);
  p.box('metal', C.chrome, [x, y + 0.075, z], [0.035, 0.008, 0.006], { r: 0 });
  p.rod('metal', color, [x, y + 0.034, z + r * 0.8], [x + r * 0.35, y + 0.034, z + r * 1.6], 0.026, 0.03);
}

/** Tampa de válvulas de um cabeçote. put(x, y, z) leva do referencial do cabeçote ao do motor; rot é o giro dele. */
function valveCover(p, look, put, rot, w, L, h) {
  const col = look.coverColor, o = { rot };
  if (look.cover === 'twin') {
    for (const s of [-1, 1]) p.box('metal', col, put(s * w * 0.27, h * 0.45, 0), [w * 0.36, h * 0.9, L * 0.96], { ...o, r: 0.025 });
    p.box('plastic', C.black, put(0, h * 0.32, 0), [w * 0.2, h * 0.5, L * 0.9], o);
  } else if (look.cover === 'ribbed') {
    p.box('metal', col, put(0, h * 0.42, 0), [w * 0.86, h * 0.84, L * 0.96], { ...o, r: 0.02 });
    for (let i = -2; i <= 2; i++) p.box('metal', look.accent || col, put(i * w * 0.14, h * 0.88, 0), [w * 0.045, h * 0.12, L * 0.84], { ...o, r: 0 });
  } else if (look.cover === 'steel') {
    p.box('metal', col, put(0, h * 0.36, 0), [w * 0.8, h * 0.72, L * 0.95], { ...o, r: 0.03 });
    p.box('metal', col, put(0, h * 0.04, 0), [w * 0.94, h * 0.08, L * 0.99], { ...o, r: 0 });
    for (const z of [-0.32, 0, 0.32]) p.box('metal', C.steel, put(0, h * 0.74, z * L), [w * 0.12, h * 0.08, 0.02], { ...o, r: 0 });
  } else {
    p.box('plastic', col, put(0, h * 0.42, 0), [w, h * 0.84, L * 0.98], { ...o, r: 0.022 });
    p.box('plastic', 0x2a2c2f, put(0, h * 0.86, 0), [w * 0.62, h * 0.1, L * 0.8], { ...o, r: 0.01 });
    p.box('plastic', look.accent || C.grey, put(-w * 0.36, h * 0.86, 0), [w * 0.05, h * 0.08, L * 0.8], { ...o, r: 0 });
  }
}

const cylinders = (n, s) => Array.from({ length: n }, (_, i) => ((n - 1) / 2 - i) * s);

// ------------------------------------------------------------------ em linha (4, 5 e 6)

function inline(p, spec, look, turbo, spin, materials) {
  const n = spec.cylinders, k = look.diesel ? 1.55 : 1, s = look.diesel ? 0.165 : 0.092, L = n * s + 0.05, F = L / 2, zs = cylinders(n, s);
  const w = 0.2 * k, deck = 0.15 * k, head = deck + 0.1 * k, h = (look.cover === 'steel' ? 0.075 : 0.085) * k, top = head + h;
  const old = look.fan === 'belt' && !look.diesel;
  p.box('metal', C.black, [0, -0.13 * k, 0], [w * 1.05, 0.12 * k, L * 0.94]);                        // cárter
  p.box('metal', look.block, [0, 0.03 * k, 0], [w * 1.15, 0.24 * k, L], { r: 0.015 });               // bloco
  for (const z of zs) for (const x of [-1, 1]) p.rod('metal', C.steel, [x * w * 0.56, 0.06 * k, z], [x * w * 0.6, 0.06 * k, z], 0.017 * k);   // selos
  p.box('metal', C.steel, [0, deck + 0.002, 0], [w * 1.12, 0.006, L * 1.003], { r: 0 });             // junta
  p.box('metal', look.head, [0, deck + 0.05 * k, 0], [w * 1.02, 0.095 * k, L * 0.99], { r: 0.008 });  // cabeçote
  valveCover(p, look, (x, y, z) => [x, head + y, z], [0, 0, 0], w * (look.cover === 'plastic' ? 1.25 : 1), L, h);
  p.rod('plastic', C.black, [w * 0.2, top - 0.005, F * 0.6], [w * 0.2, top + 0.02 * k, F * 0.6], 0.024 * k);                             // óleo
  p.hose('metal', C.steel, [[w * 0.62, 0, -F * 0.3], [w * 0.75, deck, -F * 0.32], [w * 0.72, head + 0.05, -F * 0.34]], 0.004, 6);
  p.ring('plastic', C.yellow, [w * 0.72, head + 0.062, -F * 0.34], [0, 0, 1], 0.012, 0.004, 12);

  // frente: distribuição, polias, correia, alternador
  p.box(old ? 'metal' : 'plastic', old ? look.block : C.black, [0, 0.07 * k, F + 0.022], [w * 1.08, 0.36 * k, 0.045], { r: 0.02 });
  const zp = F + 0.066;
  pulley(p, 0, -0.05 * k, zp, 0.07 * k), pulley(p, 0, 0.11 * k, zp, 0.05 * k);
  alternator(p, w * 0.95, 0.06 * k, zp), pulley(p, -w * 0.75, 0.05 * k, zp, 0.035 * k);
  p.box('metal', C.iron, [-w * 0.75, 0.05 * k, zp - 0.08], [0.09, 0.1, 0.12]);                       // compressor / bomba
  belt(p, [[0, -0.05 * k, 0.07 * k], [-w * 0.75, 0.05 * k, 0.035 * k], [0, 0.11 * k, 0.05 * k], [w * 0.95, 0.06 * k, 0.03]].reverse(), zp);
  if (look.fan === 'belt') {
    const node = fanBlades(materials, look.diesel ? 0.3 : 0.17, look.diesel ? 9 : 6, look.diesel ? C.black : 0xb7a13a, 0.035);
    node.position.set(0, 0.11 * k, zp + 0.06);
    spin.push({ node, ratio: 1.05 });
  }
  p.rod('metal', C.alu, [w * 0.2, head - 0.02, F], [w * 0.2, head + 0.02, F + 0.07], 0.028 * k);      // caixa do termostato

  // trás: carcaça da embreagem, câmbio e motor de arranque
  p.rod('metal', C.cast, [0, 0, -F], [0, -0.01, -F - 0.13 * k], 0.165 * k, 0.11 * k, 20);
  p.box('metal', C.cast, [0, -0.03, -F - 0.24 * k], [0.17 * k, 0.18 * k, 0.24 * k], { r: 0.03 });
  p.rod('metal', C.iron, [-w * 0.75, -0.06 * k, -F - 0.02], [-w * 0.75, -0.06 * k, -F + 0.16], 0.036);

  // escape (-x)
  const ex = -w * 0.5, boosted = turbo > 0, tx = -w - 0.09 * k, ty = deck + 0.04 * k;
  for (const z of zs) p.hose('metal', boosted || old || look.diesel ? C.rust : C.steel, [[ex, deck + 0.05 * k, z], [ex - 0.05 * k, deck + 0.055 * k, z], [ex - 0.09 * k, deck + 0.02, z * 0.75], [ex - 0.1 * k, deck - 0.05 * k, z * 0.35]], 0.017 * k, 8);
  if (boosted) {
    p.rod('metal', C.rust, [ex - 0.08 * k, deck + 0.03 * k, -F * 0.75], [ex - 0.08 * k, deck + 0.03 * k, F * 0.75], 0.026 * k);
    turboUnit(p, [tx, ty, 0], (0.85 + 0.12 * turbo) * k);
    p.hose('metal', C.rust, [[tx, ty, -0.09 * k], [tx, ty - 0.04, -0.2 * k], [tx * 0.95, -0.12, -0.26 * k]], 0.032 * k, 10);
  } else {
    p.hose('metal', C.rust, [[ex - 0.1 * k, deck - 0.03 * k, 0], [ex - 0.1 * k, 0, -0.03], [ex - 0.08 * k, -0.16 * k, -0.08]], 0.03 * k, 10);
    if (!old) p.box('metal', C.steel, [ex - 0.115 * k, deck + 0.045 * k, 0], [0.012, 0.09, L * 0.62], { rot: [0, 0, 0.35] });    // defletor de calor
  }

  // admissão (+x)
  let airIn;
  const ix = w * 0.5;
  if (look.intake === 'carb') {
    const cx = ix + 0.08, r = look.filterR;
    p.box('metal', C.alu, [ix + 0.045, deck + 0.05, 0], [0.09, 0.05, L * 0.7], { r: 0.02 });
    p.box('metal', C.brass, [cx, head - 0.005, 0], [0.09, 0.075, 0.11]), p.rod('metal', C.steel, [cx, head + 0.03, 0], [cx, top, 0], 0.036);
    p.rod('metal', C.brass, [cx + 0.045, head, 0.03], [cx + 0.075, head, 0.03], 0.02);
    p.hose('plastic', C.rubber, [[cx + 0.05, head - 0.02, 0.05], [cx + 0.07, deck, F * 0.6], [ix + 0.04, 0.02, F * 0.8]], 0.006, 6);
    p.rod('metal', C.steel, [ix + 0.03, 0.0, F * 0.8], [ix + 0.07, 0.0, F * 0.8], 0.028);             // bomba de gasolina
    roundFilter(p, cx - 0.03, top - 0.002, 0, r, look.filter);
    airIn = null;
  } else if (look.intake === 'plastic') {
    const y = look.plenumTop ? head + 0.02 : deck + 0.05;
    p.box('plastic', 0x1c1d1f, [ix + 0.13, y, 0], [0.13, 0.12, L * 0.92], { r: 0.035 });
    for (const z of zs) p.hose('plastic', 0x242628, [[ix, deck + 0.05, z], [ix + 0.07, y + 0.05, z], [ix + 0.13, y + 0.068, z], [ix + 0.2, y + 0.02, z]], 0.024, 8);
    p.rod('metal', C.alu, [ix + 0.13, y, F * 0.88], [ix + 0.13, y, F + 0.08], 0.036);
    airIn = [ix + 0.13, y, F + 0.08];
  } else {
    const px = ix + 0.17 * k, y = head - 0.01 * k;
    p.rod('metal', C.alu, [px, y, -F * 0.9], [px, y, F * 0.9], 0.042 * k, 0.042 * k, 18);
    for (const z of zs) p.hose('metal', C.alu, [[ix, deck + 0.05 * k, z], [ix + 0.06 * k, deck + 0.05 * k, z], [ix + 0.12 * k, y - 0.02, z], [px, y, z]], 0.021 * k, 10);
    p.rod('metal', C.cast, [px, y, F * 0.9], [px, y, F * 0.9 + 0.07], 0.034 * k);
    airIn = [px, y, F * 0.9 + 0.07];
  }
  if (!look.diesel && look.intake !== 'carb') {      // flauta de combustível e bicos
    p.rod('metal', C.steel, [ix + 0.05, head + 0.012, -F * 0.85], [ix + 0.05, head + 0.012, F * 0.85], 0.008);
    for (const z of zs) p.rod('plastic', C.green, [ix + 0.05, head + 0.01, z], [ix + 0.03, deck + 0.06, z], 0.01, 0.007, 8);
  }
  if (look.diesel) {                                  // linhas de alta pressão e filtros
    p.rod('metal', C.steel, [ix + 0.05, head, -F * 0.9], [ix + 0.05, head, F * 0.9], 0.02);
    for (const z of zs) p.hose('metal', C.steel, [[ix + 0.05, head, z], [ix + 0.03, head + 0.06, z + 0.02], [ix - 0.04, head + 0.05, z + 0.02]], 0.007, 6);
    for (const z of [-0.12, 0.04]) p.rod('plastic', C.white, [ix + 0.12, -0.1, z], [ix + 0.12, 0.14, z], 0.055);
  }

  // ignição
  if (look.spark === 'distributor') {
    const dz = -F + 0.02, dx = ex - 0.02, dy = head + 0.0;
    p.rod('metal', C.alu, [dx + 0.05, dy - 0.02, dz - 0.04], [dx, dy, dz - 0.055], 0.03);
    p.rod('plastic', 0x5a1f16, [dx, dy - 0.01, dz - 0.055], [dx, dy + 0.045, dz - 0.055], 0.042, 0.034);
    zs.forEach((z, i) => p.hose('plastic', look.wires ?? 0x17181a, [[dx + (i - 1.5) * 0.012, dy + 0.045, dz - 0.055], [ex - 0.03 - i * 0.004, top + 0.012, dz + 0.03 + i * 0.01], [ex - 0.015, top + 0.004, (z + dz) / 2], [ex - 0.01, head + 0.03, z], [ex - 0.005, deck + 0.075, z]], 0.0055, 6));
  } else if (look.spark === 'coils') {
    for (const z of zs) {
      p.box('plastic', C.black, [0, top + 0.006, z], [0.034, 0.026, 0.05], { r: 0.006 });
      p.hose('plastic', C.rubber, [[0.015, top + 0.006, z], [w * 0.4, top + 0.008, z], [w * 0.55, head + 0.05, z]], 0.004, 5);
    }
    p.rod('plastic', C.rubber, [w * 0.56, head + 0.045, -F * 0.9], [w * 0.56, head + 0.045, F * 0.8], 0.009, 0.009, 8);
  }
  return {
    coolTop: [w * 0.2, head + 0.02, F + 0.07], coolLow: [-w * 0.3, 0.05 * k, F + 0.05], airIn: boosted ? [tx, ty, 0.12 * k] : airIn,
    boost: boosted ? [tx, ty - 0.08 * k, 0.05 * k] : null, throttle: airIn, heater: [w * 0.2, head - 0.03, -F],
  };
}

// ------------------------------------------------------------------ em V e em W (6 a 16)

function vee(p, spec, look, turbo, spin, materials) {
  const W = spec.layout[0] === 'W', n = spec.cylinders / 2, s = W ? 0.068 : 0.108, L = n * s + 0.06, F = L / 2, zs = cylinders(n, s);
  const tilt = spec.cylinders === 6 ? 0.56 : W ? 0.68 : Math.PI / 4, hw = W ? 0.2 : 0.15, old = look.intake === 'carb', sin = Math.sin(tilt), cos = Math.cos(tilt);
  p.box('metal', C.black, [0, -0.13, 0], [0.24, 0.1, L * 0.94]);
  p.box('metal', look.block, [0, 0, 0], [0.32, 0.2, L], { r: 0.03 });
  for (const side of [1, -1]) {
    const rot = [0, 0, -side * tilt], put = (x, y, z) => [side * (sin * y) + cos * x, cos * y - side * sin * x, z];
    p.box('metal', look.block, put(0, 0.12, 0), [hw * 1.08, 0.18, L * 0.99], { rot });
    p.box('metal', look.head, put(0, 0.25, 0), [hw * 1.1, 0.09, L * 0.98], { rot, r: 0.008 });
    valveCover(p, look, (x, y, z) => put(x, 0.295 + y, z), rot, hw, L, 0.075);
    if (look.spark === 'coils' && look.cover !== 'plastic') for (const z of zs) p.box('plastic', C.black, put(0, 0.378, z), [0.035, 0.022, 0.05], { rot, r: 0.005 });
    // escape para fora, juntando atrás
    const out = side * hw * 0.55, boosted = turbo > 0;
    for (const z of zs) p.hose('metal', old || boosted ? C.rust : C.steel, [put(out, 0.25, z), put(out + side * 0.05, 0.24, z), put(out + side * 0.075, 0.17, z - 0.03)], 0.018, 8);
    p.hose('metal', old || boosted ? C.rust : C.steel, [put(out + side * 0.075, 0.17, F * 0.8), put(out + side * 0.08, 0.16, 0), put(out + side * 0.075, 0.13, -F * 0.85), put(out + side * 0.05, -0.02, -F - 0.05)], 0.027, 10);
    if (boosted) {
      const at = put(out + side * 0.11, 0.12, F * 0.55);
      turboUnit(p, at, 0.8 + 0.08 * turbo);
      if (W) turboUnit(p, put(out + side * 0.11, 0.12, -F * 0.5), 0.8);
    }
    if (look.spark === 'distributor') zs.forEach((z, i) => p.hose('plastic', C.rubber, [[side * 0.02 + 0.005 * i, 0.33, F - 0.05], put(-side * 0.02, 0.385, F * 0.75 - i * 0.02), put(side * 0.045, 0.385, z + 0.02), put(out + side * 0.01, 0.27, z)], 0.0055, 6));
    p.rod('plastic', C.black, put(0, 0.36, side * F * 0.55), put(0, 0.395, side * F * 0.55), 0.022);
  }
  // vale: admissão
  let top, airIn;
  if (old) {
    p.box('metal', C.alu, [0, 0.215, 0], [0.24, 0.07, L * 0.8], { r: 0.02 });
    for (const z of zs) for (const x of [1, -1]) p.hose('metal', C.alu, [[0, 0.235, z * 0.4], [x * 0.07, 0.245, z * 0.8], [x * 0.125, 0.2, z]], 0.021, 8);
    p.box('metal', C.brass, [0, 0.285, 0], [0.14, 0.07, 0.15], { r: 0.015 });
    p.rod('metal', C.steel, [0, 0.31, 0], [0, 0.345, 0], 0.06);
    roundFilter(p, 0, 0.34, 0, look.filterR, look.filter);
    p.rod('metal', C.alu, [0, 0.2, F - 0.05], [0, 0.27, F - 0.05], 0.03), p.rod('plastic', 0x1a1a1b, [0, 0.27, F - 0.05], [0, 0.335, F - 0.05], 0.045, 0.036);
    top = 0.34, airIn = null;
  } else {
    p.box('plastic', 0x1b1c1e, [0, 0.31, 0], [W ? 0.2 : 0.26, 0.11, L * 0.9], { r: 0.04 });
    p.box('plastic', look.accent, [0, 0.367, 0], [0.05, 0.006, L * 0.6], { r: 0 });
    for (const z of zs) for (const x of [1, -1]) p.hose(W ? 'metal' : 'plastic', W ? C.alu : 0x26282b, [[x * 0.02, 0.362, z], [x * 0.09, 0.366, z], [x * 0.14, 0.31, z], [x * 0.12, 0.22, z]], Math.min(0.025, s * 0.3), 8);
    p.rod('metal', C.alu, [0, 0.31, F * 0.88], [0, 0.31, F + 0.06], 0.042);
    top = 0.37, airIn = [0, 0.31, F + 0.06];
  }
  // frente e trás
  p.box('metal', C.cast, [0, 0.05, F + 0.02], [0.3, 0.3, 0.05], { r: 0.03 });
  const zp = F + 0.07;
  pulley(p, 0, -0.06, zp, 0.08), pulley(p, 0, 0.12, zp, 0.06), alternator(p, 0.17, 0.17, zp), pulley(p, -0.17, 0.1, zp, 0.045);
  p.rod('metal', C.iron, [-0.17, 0.1, zp - 0.12], [-0.17, 0.1, zp - 0.02], 0.055);
  belt(p, [[0, -0.06, 0.08], [0.17, 0.17, 0.03], [0, 0.12, 0.06], [-0.17, 0.1, 0.045]], zp);
  if (look.fan === 'belt') {
    const node = fanBlades(materials, 0.21, 5, C.steel, 0.03);
    node.position.set(0, 0.12, zp + 0.06);
    spin.push({ node, ratio: 1 });
  }
  p.rod('metal', C.alu, [0.05, 0.2, F], [0.05, 0.25, F + 0.05], 0.027);
  p.rod('metal', C.cast, [0, 0, -F], [0, -0.01, -F - 0.16], 0.2, 0.12, 20);
  p.box('metal', C.cast, [0, -0.02, -F - 0.28], [0.18, 0.2, 0.26], { r: 0.03 });
  return { coolTop: [0.05, 0.25, F + 0.05], coolLow: [-0.08, 0.02, F + 0.05], airIn, throttle: airIn, boost: turbo > 0 ? [0.3, 0.1, F * 0.6] : null, heater: [-0.05, 0.22, -F], top };
}

// ------------------------------------------------------------------ boxer

function boxer(p, spec, look, turbo, spin, materials) {
  const s = 0.118, L = 3 * s + 0.06, F = L / 2, zs = cylinders(3, s);
  p.box('metal', look.block, [0, 0, 0], [0.2, 0.26, L], { r: 0.03 });
  for (const x of [1, -1]) {
    for (const z of zs) {
      for (let i = 0; i < 6; i++) p.rod('metal', C.cast, [x * (0.115 + i * 0.02), 0, z], [x * (0.123 + i * 0.02), 0, z], 0.055, 0.055, 16);   // aletas
      p.hose('metal', C.alu, [[x * 0.27, 0.05, z], [x * 0.26, 0.14, z], [x * 0.16, 0.2, z]], 0.021, 10);
      p.hose('metal', C.rust, [[x * 0.27, -0.05, z], [x * 0.28, -0.12, z], [x * 0.24, -0.16, z - 0.05]], 0.019, 8);
    }
    p.box('metal', look.head, [x * 0.265, 0, 0], [0.08, 0.13, L * 0.97], { r: 0.01 });
    p.box('metal', look.coverColor, [x * 0.325, 0, 0], [0.045, 0.14, L * 0.99], { r: 0.015 });
    p.rod('metal', C.rust, [x * 0.24, -0.16, -F], [x * 0.24, -0.16, F], 0.026);
    p.box('plastic', 0xa82018, [x * 0.19, 0.085, 0], [0.13, 0.02, L * 0.96], { r: 0.008 });                       // carenagem do ar de refrigeração
  }
  // turbina de refrigeração: a peça que identifica o motor
  const fz = F + 0.03, fy = 0.235, r = 0.123;
  p.ring('metal', C.alu, [0, fy, fz], [0, 0, 1], r + 0.008, 0.013, 32);
  p.rod('metal', C.alu, [0, fy, fz - 0.11], [0, fy, fz - 0.03], 0.06, 0.07, 20);
  p.hose('plastic', 0xa82018, [[-0.18, 0.12, fz - 0.06], [-0.1, 0.33, fz - 0.06], [0.1, 0.33, fz - 0.06], [0.18, 0.12, fz - 0.06]], 0.03, 10);
  const node = fanBlades(materials, r, 11, C.steel, 0.045);
  node.position.set(0, fy, fz);
  spin.push({ node, ratio: 1.3 });
  pulley(p, 0, -0.03, fz + 0.045, 0.065), pulley(p, 0, fy, fz + 0.045, 0.038);
  belt(p, [[0, -0.03, 0.065], [0, fy, 0.038]], fz + 0.045);
  // injeção CIS, distribuidor e cabos
  p.box('metal', C.alu, [0, 0.2, -0.05], [0.3, 0.06, L * 0.62], { r: 0.025 });
  p.box('metal', C.black, [-0.15, 0.255, -0.06], [0.12, 0.06, 0.14]);
  p.rod('metal', C.brass, [-0.15, 0.285, -0.06], [-0.15, 0.325, -0.06], 0.035);
  for (let i = 0; i < 6; i++) p.hose('metal', C.brass, [[-0.15 + 0.02 * Math.cos(i), 0.325, -0.06 + 0.02 * Math.sin(i)], [-0.05 + 0.02 * i, 0.345, -0.08], [(i % 2 ? 1 : -1) * 0.2, 0.2, zs[i >> 1]]], 0.0035, 5);
  p.rod('plastic', 0x20110c, [0.13, 0.13, F - 0.06], [0.15, 0.22, F - 0.04], 0.04, 0.033);
  for (let i = 0; i < 6; i++) p.hose('plastic', C.rubber, [[0.15, 0.22, F - 0.04], [0.1 - 0.02 * i, 0.27, F - 0.1], [(i % 2 ? 1 : -1) * 0.22, 0.16, zs[i >> 1] + 0.03], [(i % 2 ? 1 : -1) * 0.29, 0.06, zs[i >> 1] + 0.03]], 0.005, 6);
  if (turbo > 0) {
    // intercooler deitado sobre o motor e a turbina atrás, à esquerda
    p.box('metal', C.alu, [0.07, 0.36, -0.08], [0.42, 0.05, 0.2], { r: 0.008 });
    for (let i = 0; i < 12; i++) p.box('metal', C.cast, [-0.12 + i * 0.034, 0.387, -0.08], [0.006, 0.008, 0.18], { r: 0 });
    turboUnit(p, [-0.34, -0.12, F * 0.7], 1.05);
    p.hose('metal', C.alu, [[-0.34, -0.05, F * 0.85], [-0.36, 0.14, F * 0.8], [-0.26, 0.33, 0.06], [-0.15, 0.36, -0.06]], 0.032, 12);
  } else p.box('plastic', C.black, [0.08, 0.34, -0.06], [0.34, 0.1, 0.24], { r: 0.03 });
  // câmbio à frente (o motor fica pendurado atrás do eixo)
  p.rod('metal', C.cast, [0, -0.02, -F], [0, -0.04, -F - 0.16], 0.17, 0.11, 20);
  return { coolTop: null, coolLow: null, airIn: null, throttle: null, boost: null, heater: [0.1, 0.05, -F] };
}
