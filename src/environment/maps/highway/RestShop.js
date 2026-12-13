import { SHOP } from './RestLayout.js';

/**
 * Loja de conveniência (identidade própria: painéis brancos e azul-marinho, vitrines de piso a verga, marquise funda
 * com luz embutida e letreiro iluminado). A fachada com a porta de correr fica na face sul (b menor, voltada para a avenida);
 * dá para entrar: prateleiras, geladeiras de parede, balcão do caixa, freezer, café e comida quente. Referencial (a, b).
 */
export function buildShop(cx, A) {
  const S = SHOP, { B, box, cyl, solid, sign, wall, bays, roof, props, mats } = A;
  const a0 = S.a - S.len / 2, a1 = S.a + S.len / 2, b0 = S.b - S.wid / 2, b1 = S.b + S.wid / 2, T = 0.3, H = 4.6;
  const solidC = (a, b, la, wb) => solid(a - la / 2, a + la / 2, b - wb / 2, b + wb / 2);

  // ---- paredes (cada uma com os seus vãos)
  const doorU = S.len / 2, doorW = 3.6;
  const front = [
    ...bays(0.9, doorU - doorW / 2 - 0.4, 3.4, 3.1, 0.3, 2.8, { kind: 'store', pane: 1.55 }),
    { u0: doorU - doorW / 2, u1: doorU + doorW / 2, sill: 0, head: 2.8, kind: 'door' },
    ...bays(doorU + doorW / 2 + 0.4, S.len - 0.9, 3.4, 3.1, 0.3, 2.8, { kind: 'store', pane: 1.55 }),
  ];
  const common = { t: T, h: H, core: 'plaster', skin: 'panelWhite', skinT: 0.08 };
  wall({ ...common, from: [a0, b0 + T / 2], to: [a1, b0 + T / 2], out: -1, openings: front, sills: false });        // fachada (sul)
  wall({ ...common, from: [a0, b1 - T / 2], to: [a1, b1 - T / 2], out: 1, skin: 'panelNavy' });                    // fundos (norte)
  wall({ ...common, from: [a0 + T / 2, b0], to: [a0 + T / 2, b1], out: -1, openings: [{ u0: 0.8, u1: 7.2, sill: 0.35, head: 2.8, kind: 'store', pane: 2.1 }], sills: false });   // oeste: vitrine e painéis
  wall({ ...common, from: [a1 - T / 2, b0], to: [a1 - T / 2, b1], out: 1, openings: [{ u0: 0.8, u1: 7.2, sill: 0.35, head: 2.8, kind: 'store', pane: 2.1 }], sills: false });    // leste
  // cantoneiras azul-marinho nos quatro cantos
  for (const [ca, cb] of [[a0, b0], [a1, b0], [a0, b1], [a1, b1]]) box(B.panelNavy, ca - 0.17, ca + 0.17, cb - 0.17, cb + 0.17, 0, H);
  // cartazes nas laterais (painéis ao lado da vitrine) e luminárias de parede
  for (const k of [0, 1]) {
    sign(a0 - 0.12, b0 + 11 + k * 3, 1.9, 1.6, 2.4, 'a-', mats.poster);
    sign(a1 + 0.12, b0 + 11 + k * 3, 1.9, 1.6, 2.4, 'a+', mats.poster);
  }

  // ---- faixa do letreiro (acima das vitrines) e marquise funda com luz embutida
  box(B.panelNavy, a0 - 0.05, a1 + 0.05, b0 - 0.3, b0 - 0.05, 3.55, H + 0.05);
  box(B.panelOrange, a0 - 0.05, a1 + 0.05, b0 - 0.31, b0 - 0.05, 3.55, 3.63);
  for (const ca of [S.a - 8.2, S.a + 8.2]) sign(ca, b0 - 0.32, 4.12, 6.9, 1.08, 'b-', mats.shopSign);
  box(B.concrete, a0 - 0.1, a1 + 0.1, b0 - 3.4, b0 - 0.05, 3.0, 3.2, { bottom: true });                     // laje da marquise
  box(B.panelNavy, a0 - 0.1, a1 + 0.1, b0 - 3.4, b0 - 3.2, 3.2, 3.55), box(B.orange, a0 - 0.1, a1 + 0.1, b0 - 3.42, b0 - 3.4, 3.0, 3.55);
  box(B.panelNavy, a0 - 0.1, a0 + 0.1, b0 - 3.4, b0 - 0.05, 3.2, 3.55), box(B.panelNavy, a1 - 0.1, a1 + 0.1, b0 - 3.4, b0 - 0.05, 3.2, 3.55);
  for (const bb of [b0 - 1.0, b0 - 2.4]) box(B.ledStrip, a0 + 0.4, a1 - 0.4, bb - 0.06, bb + 0.06, 2.975, 3.0);
  for (let a = a0 + 2; a < a1; a += 4) box(B.ledPanel, a - 0.3, a + 0.3, b0 - 1.7 - 0.3, b0 - 1.7 + 0.3, 2.975, 3.0);
  for (const a of [a0 + 1.5, a0 + 7.5, a0 + 12.6, a0 + 21.4, a0 + 26.5, a1 - 1.5]) {   // pilares redondos de aço
    cyl(B.steel, a, b0 - 3.0, 0, 3.0, 0.09);
    cyl(B.navy, a, b0 - 3.0, 0, 0.5, 0.11);
    const p = A.pos(a, b0 - 3.0);
    cx.circles.push([p.x, p.z, 0.2]);
  }
  // calçada elevada em frente e itens externos
  box(B.concrete, a0 - 0.6, a1 + 0.6, b0 - 3.6, b0, 0, 0.07);
  props.bin(a0 + 3.0, b0 - 0.6), props.bin(a1 - 3.0, b0 - 0.6);
  props.planter(a0 - 0.2, b0 - 3.9, 1.2, 0.8), props.planter(a1 + 0.2, b0 - 3.9, 1.2, 0.8);
  props.bench(S.a + 7.5, b0 - 0.6, 'a', 1.8);
  box(B.panelWhite, a1 - 5.0, a1 - 3.6, b0 - 1.0, b0 - 0.3, 0, 1.0), box(B.fridgeInner, a1 - 4.95, a1 - 3.65, b0 - 0.95, b0 - 0.9, 0.55, 0.95);   // freezer de gelo
  solidC(a1 - 4.3, b0 - 0.65, 1.4, 0.7);

  // ---- telhado e equipamentos
  roof({ a0, a1, b0, b1, y: H, th: 0.3, parapet: 0.6, pt: 0.22 });
  for (const ca of [S.a - 8, S.a + 6]) {
    box(B.steel, ca - 1.3, ca + 1.3, S.b + 3 - 0.8, S.b + 3 + 0.8, H + 0.34, H + 1.3);
    cyl(B.dark, ca - 0.6, S.b + 3, H + 1.3, H + 1.38, 0.5), cyl(B.dark, ca + 0.6, S.b + 3, H + 1.3, H + 1.38, 0.5);
  }

  // ---- interior
  const ia0 = a0 + T, ia1 = a1 - T, ib0 = b0 + T, ib1 = b1 - T, cy = 3.65;
  A.floor(B.floorShop, ia0, ia1, ib0, ib1, 0.06);
  box(B.ceiling, ia0, ia1, ib0, ib1, cy, cy + 0.06, { bottom: true });
  for (let a = ia0 + 2.4; a < ia1 - 1; a += 3.6) for (let b = ib0 + 2.4; b < ib1 - 1; b += 3.6) box(B.ledPanel, a - 0.6, a + 0.6, b - 0.15, b + 0.15, cy - 0.025, cy);
  for (const [x0, x1, z0, z1] of [[ia0, ia1, ib0, ib0 + 0.1], [ia0, ia1, ib1 - 0.1, ib1], [ia0, ia0 + 0.1, ib0, ib1], [ia1 - 0.1, ia1, ib0, ib1]]) box(B.dark, x0, x1, z0, z1, 0.06, 0.18);   // rodapé
  // gôndolas (prateleiras de duas faces com produtos), em fileiras no sentido a
  const gondola = (ga0, ga1, gb) => {
    box(B.dark, ga0, ga1, gb - 0.3, gb + 0.3, 0.06, 0.2);
    box(B.products, ga0 + 0.05, ga1 - 0.05, gb - 0.28, gb + 0.28, 0.2, 1.62);
    box(B.white, ga0, ga1, gb - 0.31, gb + 0.31, 1.62, 1.7);
    box(B.white, ga0 - 0.04, ga0 + 0.04, gb - 0.31, gb + 0.31, 0.06, 1.7), box(B.white, ga1 - 0.04, ga1 + 0.04, gb - 0.31, gb + 0.31, 0.06, 1.7);
    solid(ga0, ga1, gb - 0.31, gb + 0.31);
  };
  for (const gb of [S.b - 2.2, S.b + 1.2, S.b + 4.6]) gondola(a0 + 4, a0 + 16, gb);
  // geladeiras de parede nos fundos: moldura, porta de vidro e interior iluminado
  for (let a = a0 + 1.4; a + 1.3 <= a0 + 22; a += 1.3) {
    box(B.fridgeInner, a + 0.04, a + 1.26, ib1 - 0.8, ib1 - 0.1, 0.3, 2.05);
    box(B.products, a + 0.06, a + 1.24, ib1 - 0.84, ib1 - 0.8, 0.35, 2.0);
    box(B.dark, a, a + 1.3, ib1 - 0.85, ib1, 0.06, 0.3), box(B.dark, a, a + 1.3, ib1 - 0.85, ib1, 2.05, 2.15), box(B.dark, a, a + 0.04, ib1 - 0.85, ib1, 0.3, 2.05);
    A.quad(B.glassDoor, a + 0.02, ib1 - 0.86, a + 1.28, ib1 - 0.86, 0.3, 2.05);
    box(B.steel, a + 0.58, a + 0.62, ib1 - 0.92, ib1 - 0.87, 0.7, 1.5);
  }
  solid(a0 + 1.4, a0 + 22.4, ib1 - 0.9, ib1);
  box(B.ledStrip, a0 + 1.4, a0 + 22.4, ib1 - 0.88, ib1 - 0.8, 2.15, 2.2);
  // prateleiras na parede oeste
  box(B.products, ia0, ia0 + 0.4, b0 + 8, b0 + 17, 0.2, 1.9), box(B.dark, ia0, ia0 + 0.4, b0 + 8, b0 + 17, 0.06, 0.2), solid(ia0, ia0 + 0.4, b0 + 8, b0 + 17);
  // balcão do caixa (à direita de quem entra), com registradora, expositor de cigarros e leitor
  const ca0 = S.a + 4, ca1 = S.a + 12, cb = b0 + 4.2;
  box(B.counter, ca0, ca1, cb - 0.5, cb + 0.5, 0.06, 1.05), box(B.cream, ca0 - 0.05, ca1 + 0.05, cb - 0.55, cb + 0.55, 1.05, 1.12);
  box(B.counter, ca0, ca0 + 1.0, cb + 0.5, cb + 2.4, 0.06, 1.05), box(B.cream, ca0 - 0.05, ca0 + 1.05, cb + 0.5, cb + 2.45, 1.05, 1.12);
  solid(ca0 - 0.05, ca1 + 0.05, cb - 0.55, cb + 0.55), solid(ca0 - 0.05, ca0 + 1.05, cb + 0.5, cb + 2.45);
  box(B.dark, ca0 + 2.2, ca0 + 2.8, cb - 0.25, cb + 0.25, 1.12, 1.3), box(B.dark, ca0 + 2.5, ca0 + 2.58, cb + 0.1, cb + 0.3, 1.3, 1.62);   // registradora e visor
  box(B.dark, ca0 + 3.5, ca0 + 3.9, cb - 0.15, cb + 0.1, 1.12, 1.18);
  box(B.products, ca0 + 1.2, ca1 - 1.0, cb + 0.9, cb + 1.2, 0.06, 2.1), solid(ca0 + 1.2, ca1 - 1.0, cb + 0.9, cb + 1.2);   // expositor atrás do caixa
  // café e comida quente (canto dos fundos, à direita)
  const fa0 = S.a + 5, fa1 = S.a + 14.5, fb0 = b1 - 5.2;
  box(B.counter, fa0, fa1, fb0, fb0 + 0.9, 0.06, 1.05), box(B.cream, fa0 - 0.05, fa1 + 0.05, fb0 - 0.05, fb0 + 0.95, 1.05, 1.1);
  box(B.steel, fa0 + 0.6, fa0 + 1.6, fb0 + 0.1, fb0 + 0.7, 1.1, 1.85);
  A.quad(B.glassDoor, fa0 + 3.0, fb0 + 0.05, fa0 + 6.0, fb0 + 0.05, 1.1, 1.8), box(B.steel, fa0 + 3.0, fa0 + 6.0, fb0 + 0.1, fb0 + 0.8, 1.1, 1.14);
  box(B.ledPanel, fa0 + 3.1, fa0 + 5.9, fb0 + 0.12, fb0 + 0.78, 1.78, 1.82);
  solid(fa0 - 0.05, fa1 + 0.05, fb0 - 0.05, fb0 + 0.95);
  // freezers de sorvete (baú com tampa de vidro)
  for (const fz of [0, 2.4]) {
    box(B.panelWhite, S.a + 5 + fz, S.a + 7 + fz, S.b + 0.6, S.b + 1.7, 0.06, 0.85), A.quad(B.glassDoor, S.a + 5.1 + fz, S.b + 0.7, S.a + 6.9 + fz, S.b + 0.7, 0.85, 0.9);
    box(B.fridgeInner, S.a + 5.1 + fz, S.a + 6.9 + fz, S.b + 0.7, S.b + 1.6, 0.8, 0.85), solid(S.a + 5 + fz, S.a + 7 + fz, S.b + 0.6, S.b + 1.7);
  }
  // placas penduradas sobre as gôndolas (cartazes de corredor)
  for (const gb of [S.b - 2.2, S.b + 1.2, S.b + 4.6]) { box(B.navy, S.a - 8.2, S.a - 8.1, gb - 0.02, gb + 0.02, 2.2, cy); box(B.orange, a0 + 9.4, a0 + 10.6, gb - 0.25, gb + 0.25, 2.2, 2.7); }
  // posições dos funcionários (mundo)
  cx.shop = { a: S.a, b: S.b, door: A.pos(S.a, b0 - 1.2), cashier: A.pos(ca0 + 3.0, cb + 1.3), rect: { a0, a1, b0, b1 } };
}
