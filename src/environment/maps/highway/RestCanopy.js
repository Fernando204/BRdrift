import { LAMP } from '../../LampField.js';
import { CANOPY, pumpBays } from './RestLayout.js';

/**
 * Cobertura das bombas: estrutura de aço (pilares com base, capitel e mísula; vigas mestras sobre as linhas de pilares e
 * vigas secundárias sobre as ilhas), forro branco com painéis de LED embutidos, telhado metálico com platibanda e
 * fachada azul-marinho com o logotipo iluminado e filete laranja. Três ilhas elevadas, seis bombas de dois lados.
 * Referencial (a, b): a = ao longo da ponte; centro em CANOPY.a, CANOPY.b.
 */
export function buildCanopy(cx, A) {
  const C = CANOPY, bays = pumpBays(), { B, box, cyl, solid, sign, mats } = A;
  cx.bays = bays;
  const a0 = C.a - C.len / 2, a1 = C.a + C.len / 2, b0 = C.b - C.wid / 2, b1 = C.b + C.wid / 2, Y = C.h;   // Y: face inferior do forro
  const colA = [C.a - (C.len / 2 - 5), C.a + (C.len / 2 - 5)];

  // ---- forro, estrutura aparente e telhado
  box(B.ceiling, a0, a1, b0, b1, Y, Y + 0.06, { bottom: true });
  for (const ca of colA) {   // vigas mestras (I) sobre as linhas de pilares, de ponta a ponta no sentido b
    box(B.white, ca - 0.05, ca + 0.05, b0 + 0.3, b1 - 0.3, Y - 0.62, Y);                          // alma
    box(B.white, ca - 0.22, ca + 0.22, b0 + 0.3, b1 - 0.3, Y - 0.7, Y - 0.62);                    // mesa inferior
  }
  for (const vi of C.islands) {   // vigas secundárias sobre cada ilha (sentido a), ligando os pilares aos balanços
    box(B.white, a0 + 0.3, a1 - 0.3, C.b + vi - 0.05, C.b + vi + 0.05, Y - 0.3, Y);
    box(B.white, a0 + 0.3, a1 - 0.3, C.b + vi - 0.16, C.b + vi + 0.16, Y - 0.34, Y - 0.3);
  }
  box(B.seam, a0 - 0.4, a1 + 0.4, b0 - 0.4, b1 + 0.4, Y + 0.06, Y + 0.56, { bottom: false });   // telhado de chapa trapezoidal
  box(B.concrete, a0 - 0.4, a1 + 0.4, b0 - 0.4, b0 - 0.3, Y + 0.56, Y + 0.7), box(B.concrete, a0 - 0.4, a1 + 0.4, b1 + 0.3, b1 + 0.4, Y + 0.56, Y + 0.7);
  box(B.concrete, a0 - 0.4, a0 - 0.3, b0 - 0.4, b1 + 0.4, Y + 0.56, Y + 0.7), box(B.concrete, a1 + 0.3, a1 + 0.4, b0 - 0.4, b1 + 0.4, Y + 0.56, Y + 0.7);

  // ---- fachada (faixa azul-marinho com filete laranja) e logotipos
  const fy0 = Y - 0.28, fy1 = Y + 1.22, e = 0.4;
  box(B.navy, a0 - e, a1 + e, b0 - e, b0 - e + 0.3, fy0, fy1), box(B.navy, a0 - e, a1 + e, b1 + e - 0.3, b1 + e, fy0, fy1);
  box(B.navy, a0 - e, a0 - e + 0.3, b0 - e, b1 + e, fy0, fy1), box(B.navy, a1 + e - 0.3, a1 + e, b0 - e, b1 + e, fy0, fy1);
  box(B.orange, a0 - e - 0.03, a1 + e + 0.03, b0 - e - 0.03, b1 + e + 0.03, fy0, fy0 + 0.12);
  box(B.white, a0 - e - 0.06, a1 + e + 0.06, b0 - e - 0.06, b1 + e + 0.06, fy1, fy1 + 0.1);
  for (const ca of [C.a - 22, C.a, C.a + 22]) {
    sign(ca, b0 - e - 0.04, (fy0 + fy1) / 2 + 0.06, 6, 1.2, 'b-', mats.logo);
    sign(ca, b1 + e + 0.04, (fy0 + fy1) / 2 + 0.06, 6, 1.2, 'b+', mats.logo);
  }
  sign(a0 - e - 0.04, C.b, (fy0 + fy1) / 2 + 0.06, 6, 1.2, 'a-', mats.logo);
  sign(a1 + e + 0.04, C.b, (fy0 + fy1) / 2 + 0.06, 6, 1.2, 'a+', mats.logo);

  // ---- iluminação embutida: fileiras de painéis de LED sobre cada pista e filetes sob a fachada
  const lanes = C.islands.flatMap(vi => [C.b + vi - C.bay, C.b + vi + C.bay]);
  for (const lb of lanes) for (let a = a0 + 3.4; a < a1 - 2; a += 5.8) box(B.ledPanel, a - 1.2, a + 1.2, lb - 0.28, lb + 0.28, Y - 0.025, Y);
  for (const bb of [b0 - 0.1, b1 + 0.1]) box(B.ledStrip, a0, a1, bb - 0.05, bb + 0.05, Y - 0.04, Y);
  // poças de luz no chão (à noite): uma por quadrante da cobertura
  for (const da of [-24, 0, 24]) for (const dv of [-8, 8]) {
    const p = A.pos(C.a + da, C.b + dv), h = A.H(C.a + da), n = cx.B.pool.count;
    cx.hw.lamps.add(p.x, Y, p.z, 20, LAMP.LED);
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const ox = Math.cos(h) * i * 13 + Math.sin(h) * j * 13, oz = -Math.sin(h) * i * 13 + Math.cos(h) * j * 13;
      cx.B.pool.vert(p.x + ox, 0.07, p.z + oz, i > 0 ? 1 : 0, j > 0 ? 1 : 0);
    }
    cx.B.pool.upTri(n, n + 1, n + 2), cx.B.pool.upTri(n + 1, n + 3, n + 2);
  }

  // ---- pilares: base de concreto, luva azul com filete laranja, fuste branco, capitel e mísula até a viga
  for (const ca of colA) for (const vi of C.islands) {
    const cb = C.b + vi;
    box(B.concrete, ca - 0.6, ca + 0.6, cb - 0.55, cb + 0.55, 0, 0.3);
    box(B.navy, ca - 0.42, ca + 0.42, cb - 0.32, cb + 0.32, 0.3, 1.5);
    box(B.orange, ca - 0.435, ca + 0.435, cb - 0.335, cb + 0.335, 1.5, 1.6);
    box(B.white, ca - 0.38, ca + 0.38, cb - 0.28, cb + 0.28, 1.6, Y - 1.1);
    box(B.white, ca - 0.55, ca + 0.55, cb - 0.42, cb + 0.42, Y - 1.1, Y - 0.85);     // mísula (aumenta a seção perto da viga)
    box(B.white, ca - 0.75, ca + 0.75, cb - 0.55, cb + 0.55, Y - 0.85, Y - 0.7);     // capitel (chapa)
    for (const [da, db] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(B.steel, ca + da * 0.62 - 0.03, ca + da * 0.62 + 0.03, cb + db * 0.42 - 0.03, cb + db * 0.42 + 0.03, Y - 0.82, Y - 0.72);   // parafusos
    for (const [da, db] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(B.dark, ca + da * 1.05 - 0.07, ca + da * 1.05 + 0.07, cb + db * 0.62 - 0.07, cb + db * 0.62 + 0.07, 0, 0.9);   // balizadores
    const p = A.pos(ca, cb);
    cx.circles.push([p.x, p.z, 0.9]);
  }

  // ---- ilhas das bombas: corpo de concreto com extremidades arredondadas, capa azul e balizadores
  for (const vi of C.islands) {
    const lenI = 30, cb = C.b + vi;
    box(B.concrete, C.a - lenI / 2, C.a + lenI / 2, cb - 0.7, cb + 0.7, 0, 0.2);
    for (const s of [-1, 1]) cyl(B.concrete, C.a + s * lenI / 2, cb, 0, 0.2, 0.7);
    box(B.navy, C.a - lenI / 2, C.a + lenI / 2, cb - 0.72, cb + 0.72, 0.2, 0.25);
    for (const s of [-1, 1]) cyl(B.navy, C.a + s * lenI / 2, cb, 0.2, 0.25, 0.72);
    box(B.orange, C.a - lenI / 2, C.a + lenI / 2, cb - 0.74, cb - 0.69, 0.08, 0.2), box(B.orange, C.a - lenI / 2, C.a + lenI / 2, cb + 0.69, cb + 0.74, 0.08, 0.2);
    solid(C.a - lenI / 2 - 0.7, C.a + lenI / 2 + 0.7, cb - 0.7, cb + 0.7);
    for (const s of [-1, 1]) {   // balizadores de aço nas pontas
      for (const d of [-0.45, 0.45]) { cyl(B.steel, C.a + s * (lenI / 2 + 1.2), cb + d, 0, 0.95, 0.08); cyl(B.orange, C.a + s * (lenI / 2 + 1.2), cb + d, 0.7, 0.85, 0.085); }
    }
    // bombas: base, corpo, cabeça azul com faixa laranja, visor, bico no suporte e mangueira
    for (const u of C.pumpU) {
      const pa = C.a + u;
      box(B.navy, pa - 0.5, pa + 0.5, cb - 0.29, cb + 0.29, 0.25, 0.34);
      box(B.white, pa - 0.46, pa + 0.46, cb - 0.25, cb + 0.25, 0.34, 1.62);
      box(B.navy, pa - 0.5, pa + 0.5, cb - 0.29, cb + 0.29, 1.62, 1.9);
      box(B.orange, pa - 0.51, pa + 0.51, cb - 0.3, cb + 0.3, 1.58, 1.64);
      box(B.dark, pa - 0.36, pa + 0.36, cb - 0.255, cb + 0.255, 1.18, 1.46);          // visor (parte do desenho do cartaz cobre)
      for (const side of [-1, 1]) {
        sign(pa, cb + side * 0.262, 1.0, 0.86, 1.4, side < 0 ? 'b-' : 'b+', mats.pumpFace);
        box(B.dark, pa + 0.5, pa + 0.66, cb + side * 0.3 - 0.07, cb + side * 0.3 + 0.07, 0.85, 1.2);   // suporte do bico
        box(B.steel, pa + 0.5, pa + 0.6, cb + side * 0.3 - 0.03, cb + side * 0.3 + 0.03, 1.2, 1.32);
        cyl(B.dark, pa + 0.56, cb + side * 0.36, 0.4, 0.9, 0.025);                        // mangueira
      }
    }
  }
  // linhas de separação das pistas de abastecimento (tracejadas, no asfalto)
  for (const bb of [C.b - 3.5, C.b + 3.5, C.b - 10.5, C.b + 10.5]) for (let a = a0 + 2; a < a1 - 4; a += 6) A.floor(cx.B.paint, a, a + 3, bb - 0.06, bb + 0.06, 0.058);
}
