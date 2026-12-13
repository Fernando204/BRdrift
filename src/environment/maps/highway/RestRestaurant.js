import { Mesh, ConeGeometry } from 'three';
import { RESTAURANT } from './RestLayout.js';

/**
 * Restaurante "Sabor do Mar": volume baixo com torre de entrada revestida de ripado de madeira, paredes de reboco sobre
 * rodapé de pedra, esquadrias de alumínio em módulos de 6 m, marquise sobre a porta, telhado plano com platibanda e
 * rufos. Entrada pela face leste (a = -50). Interior: salão com piso de madeira, forro com vigas, balcão do caixa,
 * buffet, mesas (as posições das cadeiras e dos pontos de serviço dos NPCs vão em cx.restaurant) e cozinha com piso
 * de porcelanato. Referencial (a, b); as caixas e vãos vêm de RestArch.js.
 */
export function buildRestaurant(cx, A) {
  const R = RESTAURANT, { B, box, cyl, solid, sign, wall, bays, roof, props, mats, bx } = A;
  const T = 0.35, doorW = 4.4, wallH = R.h;
  const ra = R.a, rb = R.b, hl = R.len / 2, hs = R.wid / 2;
  const a0 = ra - hl, a1 = ra + hl, b0 = rb - hs, b1 = rb + hs;
  const fh = A.H(ra), wx = (u, v) => A.pos(ra + u, rb + v);
  const solidC = (a, b, la, wb) => solid(a - la / 2, a + la / 2, b - wb / 2, b + wb / 2);
  cx.restaurant = { a: ra, b: rb, hl, hs, door: A.pos(a1 + 1.5, rb), doorH: fh + Math.PI / 2, seats: [], tables: [] };

  // ---------------------------------------------------------------- casca: paredes com vãos
  const base = { t: T, h: wallH, core: 'plaster', skin: 'stucco', skinT: 0.1, plinth: 0.9 };
  const kitchen = 11;   // a cozinha ocupa os primeiros 11 m (a oeste) e só tem janelas altas
  const longWin = [...bays(1.0, kitchen - 0.5, 3.2, 1.6, 3.3, 4.3, { pane: 1.6, transom: 0 }), ...bays(kitchen + 1, R.len - 0.8, 6, 4.4, 0.9, 3.6)];
  wall({ ...base, from: [a0, b1 - T / 2], to: [a1, b1 - T / 2], out: 1, openings: longWin });   // norte
  wall({ ...base, from: [a0, b0 + T / 2], to: [a1, b0 + T / 2], out: -1, openings: longWin });  // sul
  const eastLen = R.wid - 2 * T, doorU = rb - doorW / 2 - (b0 + T);
  wall({ ...base, skin: 'slats', from: [a1 - T / 2, b0 + T], to: [a1 - T / 2, b1 - T], out: 1,
    openings: [...bays(1.0, doorU - 0.8, 3.1, 2.7, 0.9, 3.5), { u0: doorU, u1: doorU + doorW, sill: 0, head: 3.1, kind: 'door' }, ...bays(doorU + doorW + 0.8, eastLen - 1.0, 3.1, 2.7, 0.9, 3.5)] });   // leste
  wall({ ...base, from: [a0 + T / 2, b0 + T], to: [a0 + T / 2, b1 - T], out: -1, openings: bays(4, 30, 7, 1.8, 3.3, 4.3, { pane: 1.8, transom: 0 }) });   // oeste (cozinha)
  // pilastras de pedra nos cantos e rufos/calhas descendo pelas quinas
  for (const [ca, cb] of [[a0, b0], [a1, b0], [a0, b1], [a1, b1]]) {
    box(B.stone, ca - 0.3, ca + 0.3, cb - 0.3, cb + 0.3, 0, wallH);
    box(B.concrete, ca - 0.34, ca + 0.34, cb - 0.34, cb + 0.34, wallH, wallH + 0.08);
  }
  for (const [ca, cb] of [[a0 + 0.1, b0 - 0.4], [a0 + 0.1, b1 + 0.4]]) cyl(B.frame, ca, cb, 0.1, wallH + 0.2, 0.05);
  roof({ a0: a0 - 0.1, a1: a1 + 0.1, b0: b0 - 0.1, b1: b1 + 0.1, y: wallH, th: 0.35, parapet: 0.7, pt: 0.3 });

  // ---------------------------------------------------------------- entrada: torre de ripado, marquise e colunas
  const ec = rb, ew = 6.2;     // eixo e meia largura da marquise
  box(B.concrete, a1 - 0.1, a1 + 3.5, ec - ew, ec + ew, 3.5, 3.72, { bottom: true });
  box(B.navy, a1 + 3.5, a1 + 3.7, ec - ew - 0.2, ec + ew + 0.2, 3.4, 3.8), box(B.orange, a1 + 3.5, a1 + 3.72, ec - ew - 0.2, ec + ew + 0.2, 3.4, 3.46);
  for (const s of [-1, 1]) {
    box(B.slats, a1 + 2.9, a1 + 3.4, ec + s * (ew - 0.3) - 0.25, ec + s * (ew - 0.3) + 0.25, 0, 3.5);      // colunas revestidas de ripado
    box(B.stone, a1 + 2.85, a1 + 3.45, ec + s * (ew - 0.3) - 0.3, ec + s * (ew - 0.3) + 0.3, 0, 0.5);
    const p = A.pos(a1 + 3.15, ec + s * (ew - 0.3));
    cx.circles.push([p.x, p.z, 0.45]);
  }
  for (const v of [-4, -1.5, 1.5, 4]) box(B.ledPanel, a1 + 1.4, a1 + 1.9, ec + v - 0.25, ec + v + 0.25, 3.475, 3.5);   // luz embutida sob a marquise
  box(B.slats, a1 - 0.1, a1 + 1.3, ec - 4.6, ec + 4.6, 3.72, 7.4);                                                    // torre de entrada
  box(B.concrete, a1 - 0.14, a1 + 1.36, ec - 4.7, ec + 4.7, 7.4, 7.5);
  box(B.stone, a1 - 0.1, a1 + 1.3, ec - 4.6, ec - 4.3, 3.72, 7.4), box(B.stone, a1 - 0.1, a1 + 1.3, ec + 4.3, ec + 4.6, 3.72, 7.4);
  sign(a1 + 1.31, ec, 5.55, 8.2, 2.05, 'a+', mats.restSign);
  box(B.brass, a1 + 1.3, a1 + 1.34, ec - 4.0, ec + 4.0, 4.1, 4.16);
  for (const s of [-1, 1]) {   // arandelas de parede ao lado da porta
    box(B.dark, a1 + 0.0, a1 + 0.14, ec + s * 3.3 - 0.07, ec + s * 3.3 + 0.07, 2.5, 2.8), box(B.ledStrip, a1 + 0.14, a1 + 0.2, ec + s * 3.3 - 0.05, ec + s * 3.3 + 0.05, 2.55, 2.75);
  }
  // iluminação de fachada nas pilastras: aplique entre as janelas da face leste e das laterais
  for (const bb of [b0 + 2.4, b1 - 2.4]) box(B.ledStrip, a1 + 0.0, a1 + 0.05, bb - 0.05, bb + 0.05, 2.5, 3.1);
  // calçada de acesso, vasos, bancos e lixeiras
  box(B.concrete, a1 + 0.0, a1 + 4.2, b0 - 0.5, b1 + 0.5, 0, 0.07);
  props.planter(a1 + 3.8, b0 + 2.2, 0.8, 1.6), props.planter(a1 + 3.8, b1 - 2.2, 0.8, 1.6);
  props.bin(a1 + 0.9, ec - 5.2), props.bin(a1 + 0.9, ec + 5.2);
  props.bench(a1 + 0.6, b0 + 8, 'b', 1.8), props.bench(a1 + 0.6, b1 - 8, 'b', 1.8);
  // letreiro vertical "Sabor do Mar" na quina da frente (lâmina): placa fina de ripado com o nome
  box(B.slats, a1 + 0.0, a1 + 0.15, b0 + 0.3, b0 + 0.9, 3.0, wallH + 1.2);

  // ---------------------------------------------------------------- interior: pisos, forro, rodapé e lambri
  const ia0 = a0 + T, ia1 = a1 - T, ib0 = b0 + T, ib1 = b1 - T, kitchenU = -hl + 11, ceilY = 4.6;
  A.floor(B.floorKitchen, ia0, ra + kitchenU, ib0, ib1, 0.06);
  A.floor(B.floorRest, ra + kitchenU, ia1, ib0, ib1, 0.06);
  box(B.ceiling, ia0, ia1, ib0, ib1, ceilY, ceilY + 0.08, { bottom: true });
  for (let u = -hl + 14; u < hl - 3; u += 6) box(B.wood, ra + u - 0.14, ra + u + 0.14, ib0 + 0.2, ib1 - 0.2, ceilY - 0.28, ceilY);   // vigas de madeira
  for (let u = -hl + 14; u < hl - 3; u += 3) for (const v of [-11, -3, 5, 13]) box(B.ledPanel, ra + u - 0.7, ra + u + 0.7, rb + v - 0.12, rb + v + 0.12, ceilY - 0.03, ceilY);
  for (let u = -hl + 2.5; u < -hl + 10; u += 4) for (const v of [-10, 0, 10]) box(B.ledPanel, ra + u - 0.6, ra + u + 0.6, rb + v - 0.3, rb + v + 0.3, ceilY - 0.03, ceilY);   // cozinha
  for (const [x0, x1, z0, z1] of [[ia0, ia1, ib0, ib0 + 0.1], [ia0, ia1, ib1 - 0.1, ib1], [ia0, ia0 + 0.1, ib0, ib1]]) box(B.dark, x0, x1, z0, z1, 0.06, 0.2);   // rodapé
  box(B.slats, ra + kitchenU + 0.4, ia1, ib0, ib0 + 0.04, 0.2, 1.1), box(B.slats, ra + kitchenU + 0.4, ia1, ib1 - 0.04, ib1, 0.2, 1.1);   // lambri de madeira
  box(B.slats, ia1 - 0.04, ia1, ib0, rb - doorW / 2, 0.2, 1.1), box(B.slats, ia1 - 0.04, ia1, rb + doorW / 2, ib1, 0.2, 1.1);

  // ---------------------------------------------------------------- cozinha atrás da divisória (u = -hl + 11), com janela de passagem
  bx(B.plaster, ra + kitchenU, rb - 8, 0.06, 3.9, 0.3, 18), solidC(ra + kitchenU, rb - 8, 0.3, 18);
  bx(B.plaster, ra + kitchenU, rb + 13, 0.06, 3.9, 0.3, 8), solidC(ra + kitchenU, rb + 13, 0.3, 8);
  bx(B.plaster, ra + kitchenU, rb + 4.4, 2.3, 3.9, 0.3, 4.2);
  box(B.frame, ra + kitchenU - 0.17, ra + kitchenU + 0.17, rb + 2.3, rb + 6.5, 2.3, 2.36);                              // moldura da janela de passagem
  bx(B.steel, ra + kitchenU, rb + 4.4, 0.9, 1.0, 1.0, 4.2);                                                              // bancada de passagem
  solid(ra + kitchenU - 0.5, ra + kitchenU + 0.5, rb + 2.3, rb + 6.5);
  for (const dv of [-12, -4, 11]) { bx(B.steel, ra - hl + 4, rb + dv, 0.06, 1.0, 5, 1.2); solidC(ra - hl + 4, rb + dv, 5, 1.2); }
  bx(B.steel, ra - hl + 1.3, rb - 6, 0.06, 2.0, 0.8, 5), solidC(ra - hl + 1.3, rb - 6, 0.8, 5);                         // geladeiras
  bx(B.dark, ra - hl + 5.5, rb - 4, 0.06, 0.9, 2.2, 2.4), bx(B.steel, ra - hl + 5.5, rb - 4, 2.1, 2.9, 2.6, 2.8), solidC(ra - hl + 5.5, rb - 4, 2.6, 2.8);   // fogão e coifa
  cyl(B.steel, ra - hl + 5.5, rb - 4, 2.9, wallH + 0.9, 0.3);                                                           // duto de exaustão
  // balcão em L com o caixa, buffet por quilo
  bx(B.counter, ra + kitchenU + 3.5, rb - 4, 0.06, 1.1, 0.9, 19), bx(B.cream, ra + kitchenU + 3.5, rb - 4, 1.1, 1.18, 1.1, 19.2), solidC(ra + kitchenU + 3.5, rb - 4, 0.9, 19);
  bx(B.counter, ra + kitchenU + 7, rb - 13.4, 0.06, 1.1, 7.5, 0.9), bx(B.cream, ra + kitchenU + 7, rb - 13.4, 1.1, 1.18, 7.7, 1.1), solidC(ra + kitchenU + 7, rb - 13.4, 7.5, 0.9);
  bx(B.dark, ra + kitchenU + 3.5, rb - 11, 1.18, 1.38, 0.5, 0.5), bx(B.dark, ra + kitchenU + 3.5, rb - 11, 1.38, 1.7, 0.1, 0.45);   // caixa registradora
  bx(B.steel, ra + kitchenU + 3.5, rb - 6, 1.18, 1.3, 2.4, 1.0);
  bx(B.counter, ra + kitchenU + 12, rb + 6, 0.06, 1.0, 1.4, 12), bx(B.steel, ra + kitchenU + 12, rb + 6, 1.0, 1.15, 1.2, 11.6), solidC(ra + kitchenU + 12, rb + 6, 1.4, 12);
  for (let v = -5; v <= 5; v += 2.5) { bx(B.dark, ra + kitchenU + 12, rb + 6 + v, 1.15, 1.3, 0.9, 1.9), bx(B.cream, ra + kitchenU + 12, rb + 6 + v, 1.3, 1.34, 0.8, 1.8); }   // cubas do buffet
  A.quad(B.glassDoor, ra + kitchenU + 11.5, rb + 0.3, ra + kitchenU + 11.5, rb + 11.7, 1.34, 1.95);                       // protetor de vidro
  bx(B.wood, ra + kitchenU + 12, rb + 6, 1.95, 2.0, 1.3, 11.8);
  sign(ra - 10, rb + hs - T - 0.05, 2.7, 3, 3.6, 'b-', mats.menu);
  sign(ra + 14, rb + hs - T - 0.05, 2.7, 3, 3.6, 'b-', mats.menu);
  sign(ra - 10, b0 + T + 0.05, 2.7, 3, 3.6, 'b+', mats.menu);

  // ---------------------------------------------------------------- mesas e cadeiras (grade de 4 lugares; posição de cada cadeira para os clientes)
  const tableU = [kitchenU + 20, kitchenU + 28, kitchenU + 36, kitchenU + 44].filter(u => u < hl - 3), tableV = [-12, -4, 4, 12];
  for (const u of tableU) for (const v of tableV) {
    const a = ra + u, b = rb + v;
    box(B.wood, a - 0.8, a + 0.8, b - 0.5, b + 0.5, 0.72, 0.78);
    box(B.brass, a - 0.82, a + 0.82, b - 0.52, b + 0.52, 0.7, 0.72);
    cyl(B.dark, a, b, 0.06, 0.72, 0.07), box(B.dark, a - 0.35, a + 0.35, b - 0.35, b + 0.35, 0.06, 0.09);
    box(B.white, a - 0.06, a + 0.06, b - 0.06, b + 0.06, 0.78, 0.9);   // vaso com flor
    solidC(a, b, 1.7, 1.1);
    cx.restaurant.tables.push({ a, b, ...A.pos(a, b) });
    for (const [da, db, face] of [[-1.1, 0, 0], [1.1, 0, Math.PI], [0, -0.85, -Math.PI / 2], [0, 0.85, Math.PI / 2]]) {
      const ca = a + da, cb = b + db;
      bx(B.dark, ca, cb, 0.06, 0.45, 0.45, 0.45);
      bx(B.dark, ca + (da === 0 ? 0 : Math.sign(da) * 0.2), cb + (db === 0 ? 0 : Math.sign(db) * 0.2), 0.45, 0.95, da === 0 ? 0.45 : 0.06, db === 0 ? 0.45 : 0.06);
      const p = A.pos(ca, cb);
      cx.restaurant.seats.push({ x: p.x, z: p.z, h: fh + (da !== 0 ? (da < 0 ? Math.PI / 2 : -Math.PI / 2) : (db < 0 ? 0 : Math.PI)), face, table: cx.restaurant.tables.length - 1 });
    }
    bx(B.ledPanel, a, b, 3.35, 3.45, 0.8, 0.8);          // pendente
    bx(B.dark, a, b, 3.45, ceilY, 0.04, 0.04);
  }
  // vasos e decoração: plantas altas nos cantos, quadros nas paredes
  for (const [u, v] of [[hl - 2, -hs + 2], [hl - 2, hs - 2], [kitchenU + 4, hs - 2], [kitchenU + 4, -hs + 2]]) {
    cyl(B.dark, ra + u, rb + v, 0.06, 0.5, 0.35), cyl(B.leaf, ra + u, rb + v, 0.5, 1.8, 0.45);
    const p = wx(u, v);
    cx.circles.push([p.x, p.z, 0.45]);
  }
  for (const u of [-hl + 18, -hl + 32, -hl + 46]) { box(B.frame, ra + u - 0.9, ra + u + 0.9, ib1 - 0.06, ib1 - 0.02, 2.2, 3.4), box(B.counter, ra + u - 0.82, ra + u + 0.82, ib1 - 0.08, ib1 - 0.06, 2.28, 3.32); }

  // pontos de serviço para os NPCs (mundo)
  const rp = (u, v, extra = 0) => ({ ...wx(u, v), h: fh + extra });
  cx.restaurant.spots = {
    cashier: rp(kitchenU - 0.3 + 1.2, -11, Math.PI / 2), clerk: rp(kitchenU + 5.7, -11, -Math.PI / 2),
    cooks: [rp(-hl + 7, -9, 0), rp(-hl + 3, 11, Math.PI / 2), rp(-hl + 7, 4.4, Math.PI / 2)],
    waiter: [rp(kitchenU + 6, 4.4), rp(kitchenU + 12, 14), rp(kitchenU + 24, 14), rp(kitchenU + 24, -14), rp(kitchenU + 12, -14), rp(kitchenU + 6, -10)],
    door: rp(hl - 1, 0), buffet: rp(kitchenU + 14, 0, 0),
  };
  cx.restaurant.rect = { a0, a1, b0, b1 };

  // ---------------------------------------------------------------- terraço (deck de madeira com mesas e sombreiros, lado norte)
  const da0 = a0 + 8, da1 = a1 - 14, db0 = b1 + 0.4, db1 = b1 + 6.4;
  box(B.wood, da0, da1, db0, db1, 0, 0.1);
  for (const s of [da0 + 1, da1 - 1]) box(B.dark, s - 0.04, s + 0.04, db0, db1, 0.1, 1.0);   // guarda-corpo (só visual)
  box(B.dark, da0, da1, db1 - 0.04, db1, 0.9, 1.0);
  for (let k = 0; k < 5; k++) {
    const a = da0 + 5 + k * 8, b = db0 + 3.2;
    cyl(B.dark, a, b, 0.1, 0.82, 0.05), cyl(B.cream, a, b, 0.82, 0.88, 0.55), cyl(B.dark, a, b, 0.88, 2.7, 0.035);
    const p = A.pos(a, b), cone = new Mesh(new ConeGeometry(1.8, 0.5, 12), mats.orange);
    cone.position.set(p.x, 2.95, p.z), cone.castShadow = true;
    cx.group.add(cone);
    cx.circles.push([p.x, p.z, 0.7]);
    for (const [da, db] of [[-0.95, 0], [0.95, 0], [0, -0.95], [0, 0.95]]) bx(B.dark, a + da, b + db, 0.1, 0.55, 0.42, 0.42);
  }
}
