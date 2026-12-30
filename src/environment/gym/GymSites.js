/**
 * Academias Ferro & Giz por fora: o lugar de cada uma nas oito cidades, a planta do terreno e as consultas geométricas (sem
 * Three.js). O prédio tem a mesma planta em todas; o que muda de cidade para cidade é o estilo da fachada (STYLES).
 *
 * Referencial igual ao das garagens e da loja de motos: origem na frente do lote, junto à calçada; u ao longo da rua; v para a
 * rua (+) e para o fundo (-). Os lugares saíram de tools/achar_academias.mjs.
 */
const site = (x, z, rotation, street, sidewalk) => Object.freeze({ x, z, rotation, street, sidewalk });
export const GYM_SITES = Object.freeze({
  salto: site(-144.243, -332.802, 2.77074, 'Rua Elias dos Santos', 2.6),
  praia: site(309, 291.8, 3.14159, 'Rua dos Guarás', 2.6),
  jua: site(-19.097, 227.821, 3.12741, 'Rua das Palmeiras', 2.6),
  tupi: site(-327.381, -176.565, -2.06126, 'Avenida Tupi', 3),
  maraca: site(123.592, 166.74, 3.11175, 'Rua da Maré', 2.6),
  pitanga: site(-88, -8, 0, 'Estrada do Mar', 3),
  aurora: site(-748.753, -3.994, 3.00341, 'Avenida Oeste', 3.2),
  itavera: site(347.135, -625.365, -1.875, 'Rua Basalto', 2.6),
});

export const GYM_SITE = Object.freeze({
  /** Terreno reservado: construções e árvores geradas pelo mapa não entram aqui. */
  footprint: Object.freeze({ u0: -14.6, u1: 14.6, v0: -29.6, v1: 0.4 }),
  lot: Object.freeze({ u0: -14.2, u1: 14.2, v0: -29.2, v1: 0.4 }),
  building: Object.freeze({ u0: -13.4, u1: 13.4, v0: -28.8, v1: -11.4, height: 7.6 }),
  /** Porta de vidro, no meio da fachada. */
  door: Object.freeze({ u: 0, half: 1.5, height: 2.9 }),
  /** Vagas de frente para a fachada, dos dois lados da passagem até a porta. */
  spots: Object.freeze([-11.6, -8.9, -6.2, 6.2, 8.9].map(u => Object.freeze({ u, v: -5.9 }))),
  spotW: 2.6, spotV0: -8.6, spotV1: -3.3,
  totem: Object.freeze({ u: 12.6, v: -2.4 }),
  bikes: Object.freeze({ u: 12.3, v: -7.4 }),
});
export const GYM_FLOOR_Y = 0.04;

/** Personalidade de cada unidade: cor de destaque, revestimento, desenho da frente e frase da parede lateral. */
export const STYLES = Object.freeze({
  salto: { accent: '#ffc400', skin: 'tijolo', front: 'portico', phrase: ['FORÇA', 'NA RAIZ'] },
  praia: { accent: '#19b3b0', skin: 'claro', front: 'brise', phrase: ['MARÉ', 'DE FERRO'] },
  jua: { accent: '#ff7a1a', skin: 'cimento', front: 'marquise', phrase: ['SOL', 'E SUOR'] },
  tupi: { accent: '#5fbf3a', skin: 'madeira', front: 'brise', phrase: ['RAIZ', 'FORTE'] },
  maraca: { accent: '#e2502c', skin: 'tijolo', front: 'marquise', phrase: ['RITMO', 'E BARRA'] },
  pitanga: { accent: '#d8324a', skin: 'claro', front: 'portico', phrase: ['NO', 'LIMITE'] },
  aurora: { accent: '#4aa3ff', skin: 'chapa', front: 'torre', phrase: ['ANTES', 'DO SOL'] },
  itavera: { accent: '#c9a26a', skin: 'pedra', front: 'torre', phrase: ['PEDRA', 'E FERRO'] },
});

const inRect = (r, u, v, m = 0) => u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m;

/** Contas do terreno da academia de uma cidade. */
export function gymFrame(s) {
  const c = Math.cos(s.rotation), n = Math.sin(s.rotation), G = GYM_SITE;
  const toWorld = (u, v) => ({ x: s.x + u * c + v * n, z: s.z - u * n + v * c });
  const toLocal = (x, z) => { const dx = x - s.x, dz = z - s.z; return { u: dx * c - dz * n, v: dx * n + dz * c }; };
  const rect = (u0, v0, u1, v1) => { const p = toWorld((u0 + u1) / 2, (v0 + v1) / 2); return [p.x, p.z, c, -n, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2]; };
  const near = (x, z) => Math.abs(x - s.x) < 60 && Math.abs(z - s.z) < 60;
  const F = G.footprint, own = rect(F.u0, F.v0, F.u1, F.v1);
  return {
    toWorld, toLocal, rect,
    heading: (du, dv) => Math.atan2(du * c + dv * n, -du * n + dv * c),
    /** Terreno da academia (margem em m). `lot`: retângulo girado do lote que quer nascer ali. */
    blocks(x, z, margin = 0, lot = null) {
      if (!near(x, z)) return false;
      if (lot) return overlap(own, lot);
      const p = toLocal(x, z);
      return inRect(F, p.u, p.v, margin);
    },
    floorAt(x, z) {
      if (!near(x, z)) return null;
      const p = toLocal(x, z);
      return inRect(G.lot, p.u, p.v) ? GYM_FLOOR_Y : null;
    },
    door: toWorld(G.door.u, G.building.v1 + 1.1),
  };
}

/** Dois retângulos girados [x, z, cos, sin, meia largura, meia profundidade] se sobrepõem (mais de 0,2 m)? */
function overlap(A, B) {
  for (const [ax, az] of [[A[2], A[3]], [-A[3], A[2]], [B[2], B[3]], [-B[3], B[2]]]) {
    const reach = R => Math.abs((R[2] * ax + R[3] * az) * R[4]) + Math.abs((-R[3] * ax + R[2] * az) * R[5]);
    if (Math.abs((A[0] - B[0]) * ax + (A[1] - B[1]) * az) >= reach(A) + reach(B) - 0.2) return false;
  }
  return true;
}
