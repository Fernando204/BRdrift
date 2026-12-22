/**
 * Auto Mecânica Pirapora (oficina física, Salto de Pirapora): medidas, referencial do terreno e
 * consultas geométricas (sem Three.js: os testes usam direto).
 *
 * Fica num lote vazio da Rua Belarmino Cerqueira César, uma das avenidas comerciais da cidade (o lote
 * foi escolhido por não ter nenhuma construção nem árvore geradas e não encostar em rua, posto ou boate;
 * ver test/Workshop.test.js). Mesmo referencial da boate: origem na frente do terreno, junto à calçada;
 * u corre ao longo da rua; v aponta para a rua (+) e para o fundo do terreno (-).
 */
// (o lugar — x, z, rotation, street, name — é o da oficina do mapa atual: placeWorkshop, chamado por maps/citySites.js; aqui, o de Salto)
export const WORKSHOP_LAYOUT = Object.seal({
  x: 437.421,     // recuado 1,1 m em 2026-12 (pista mais larga: a frente fica depois do acostamento)
  z: 173.702,
  rotation: -2.1501,
  street: 'Rua Belarmino Cerqueira César',
  name: 'Auto Mecânica Pirapora',
  sidewalk: 0,     // largura da calçada em frente (0: a rua tem acostamento, sem meio-fio para rebaixar)
  /** Terreno inteiro (nada gerado pelo mapa pode ficar aqui). */
  footprint: Object.freeze({ u0: -13.3, u1: 13.3, v0: -31.5, v1: 0.4 }),
  /** Piso pavimentado: pátio na frente e o galpão. */
  lot: Object.freeze({ u0: -13, u1: 13, v0: -31, v1: 0.4 }),
  /** Galpão (paredes com 0,25 m) e o portão de enrolar, aberto, no meio da fachada. */
  building: Object.freeze({ u0: -10, u1: 10, v0: -30, v1: -12, height: 6.2, wall: 0.25 }),
  gate: Object.freeze({ u0: -3.3, u1: 3.3, height: 4.2 }),
  /** Elevador automotivo de duas colunas, no meio do galpão. */
  lift: Object.freeze({ u: 0, v: -21.5, postU: 1.85, rise: 0.62 }),
  /** Escritório envidraçado no canto da frente (à direita de quem entra). */
  office: Object.freeze({ u0: 5.6, u1: 9.75, v0: -16.4, v1: -12.25 }),
});

export const WORKSHOP_FLOOR_Y = 0.04;

/** O carro (centro) aqui, devagar, mostra "ENTRAR NA OFICINA": no pátio, diante do portão. */
export const ENTRY_ZONE = Object.freeze({ u0: -4.2, u1: 4.2, v0: -11.6, v1: -1.5 });
/** Onde o carro se alinha antes de entrar, onde fica no elevador e onde é deixado ao sair (de ré). */
export const GATE_POINT = Object.freeze({ u: 0, v: -9.4 });
export const LIFT_POINT = Object.freeze({ u: 0, v: -21.5 });
export const EXIT_POINT = Object.freeze({ u: 0, v: -6.2 });

/** Vagas do pátio (3 de cada lado da faixa que leva ao portão), de frente para a fachada. */
export const WORKSHOP_BAYS = Object.freeze([-1, 1].flatMap(side => [0, 1, 2].map(i => Object.freeze({
  u: side * (5.4 + i * 2.6), v: -8.2, side,
}))));

/**
 * Referencial de uma oficina no mundo ({ x, z } = frente do terreno, `rotation` do lote). Toda oficina física do jogo usa
 * as mesmas medidas internas (portão, elevador, pontos de entrada e saída acima); o que muda é só onde ela fica. Assim o
 * mesmo WorkshopManager e o mesmo mecânico servem a qualquer uma (o mapa informa a sua em `map.workshop.frame`).
 */
export function createWorkshopFrame({ x, z, rotation, name }) {
  const COS = Math.cos(rotation), SIN = Math.sin(rotation);
  const frame = {
    x, z, rotation, name,
    /** Ponto do terreno (u, v) no mundo. */
    worldPoint: (u, v) => ({ x: x + u * COS + v * SIN, z: z - u * SIN + v * COS }),
    /** Ponto do mundo no referencial do terreno. */
    toLocal: (px, pz) => { const dx = px - x, dz = pz - z; return { u: dx * COS - dz * SIN, v: dx * SIN + dz * COS }; },
    /** Rumo no mundo (como o do carro) de uma direção (du, dv) do terreno. */
    heading: (du, dv) => Math.atan2(du * COS + dv * SIN, -du * SIN + dv * COS),
    near: (px, pz) => Math.abs(px - x) < 60 && Math.abs(pz - z) < 60,
    /** O carro está diante do portão, devagar? (ver atWorkshopEntry) */
    atEntry(state, speed = 0) {
      if (!frame.near(state.x, state.z) || speed > 4) return false;
      const { u, v } = frame.toLocal(state.x, state.z);
      return inRect(ENTRY_ZONE, u, v);
    },
  };
  /** Rumo de quem entra pelo portão (para o fundo do galpão). */
  frame.headingInto = frame.heading(0, -1);
  return Object.freeze(frame);
}

/** A oficina da cidade: as funções abaixo são as do referencial dela (a do mapa atual; PIRAPORA_FRAME é sempre a de Salto). */
export const PIRAPORA_FRAME = createWorkshopFrame(WORKSHOP_LAYOUT);
export let CITY_FRAME = PIRAPORA_FRAME;
let COS = Math.cos(WORKSHOP_LAYOUT.rotation), SIN = Math.sin(WORKSHOP_LAYOUT.rotation);

/** Ponto do terreno (u, v) no mundo. */
export function workshopWorldPoint(u, v) { return CITY_FRAME.worldPoint(u, v); }

/** Ponto do mundo no referencial do terreno. */
export function workshopToLocal(x, z) { return CITY_FRAME.toLocal(x, z); }

/** Rumo no mundo (como o do carro) de uma direção (du, dv) do terreno. */
export function workshopHeading(du, dv) { return CITY_FRAME.heading(du, dv); }

/** Rumo de quem entra pelo portão (para o fundo do galpão). */
export let HEADING_INTO_SHOP = PIRAPORA_FRAME.headingInto;

/** Muda a oficina de lugar: { x, z, rotation, street, name, sidewalk } (cada cidade tem a sua; ver maps/citySites.js). */
export function placeWorkshop(site) {
  Object.assign(WORKSHOP_LAYOUT, site);
  CITY_FRAME = createWorkshopFrame(WORKSHOP_LAYOUT);
  COS = Math.cos(site.rotation), SIN = Math.sin(site.rotation);
  HEADING_INTO_SHOP = CITY_FRAME.headingInto;
}

/** Obstáculo retangular no formato do CityMap ([x, z, cos, sin, meia largura, meia profundidade]). */
export function workshopRect(u0, v0, u1, v1) {
  const c = workshopWorldPoint((u0 + u1) / 2, (v0 + v1) / 2);
  return [c.x, c.z, COS, -SIN, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2];
}

const near = (x, z) => CITY_FRAME.near(x, z);
function inRect(r, u, v, m = 0) { return u > r.u0 - m && u < r.u1 + m && v > r.v0 - m && v < r.v1 + m; }

/** Terreno inteiro com margem: casas e árvores geradas não podem ficar aqui. */
export function workshopBlocks(x, z, margin = 0) {
  if (!near(x, z)) return false;
  const { u, v } = workshopToLocal(x, z);
  return inRect(WORKSHOP_LAYOUT.footprint, u, v, margin);
}

/** Altura do piso em (x, z), ou null fora do terreno pavimentado. */
export function workshopFloorAt(x, z) {
  if (!near(x, z)) return null;
  const { u, v } = workshopToLocal(x, z);
  return inRect(WORKSHOP_LAYOUT.lot, u, v) ? WORKSHOP_FLOOR_Y : null;
}

/**
 * O carro está diante do portão, devagar e mais ou menos de frente (ou de ré) para ele? É quando aparece
 * o botão ENTRAR NA OFICINA. (state: x, z, h e velocidade em m/s.)
 */
export function atWorkshopEntry(state, speed = 0) {
  return CITY_FRAME.atEntry(state, speed);
}

/**
 * Paredes e equipamentos do galpão como retângulos (u0, v0, u1, v1) do terreno: a fachada tem o vão do
 * portão, então dá para entrar a pé e de carro; colunas do elevador, bancadas e móveis são sólidos.
 */
export function workshopSolids() {
  const B = WORKSHOP_LAYOUT.building, G = WORKSHOP_LAYOUT.gate, W = B.wall, Lf = WORKSHOP_LAYOUT.lift, O = WORKSHOP_LAYOUT.office;
  return [
    [B.u0, B.v0, B.u1, B.v0 + W],                 // fundos
    [B.u0, B.v0, B.u0 + W, B.v1],                 // lateral esquerda
    [B.u1 - W, B.v0, B.u1, B.v1],                 // lateral direita
    [B.u0, B.v1 - W, G.u0, B.v1],                 // fachada, à esquerda do portão
    [G.u1, B.v1 - W, B.u1, B.v1],                 // fachada, à direita do portão
    [Lf.u - Lf.postU - 0.2, Lf.v - 0.25, Lf.u - Lf.postU + 0.2, Lf.v + 0.25],   // colunas do elevador
    [Lf.u + Lf.postU - 0.2, Lf.v - 0.25, Lf.u + Lf.postU + 0.2, Lf.v + 0.25],
    [B.u0 + W, -27.6, B.u0 + 1.05, -17.4],        // bancada (parede esquerda)
    [-6.4, B.v0 + W, 5.6, B.v0 + 0.95],           // prateleiras de peças (fundos)
    [B.u1 - 1.25, -28.5, B.u1 - W, -23.0],        // rack de pneus (parede direita)
    [B.u1 - 1.0, -21.6, B.u1 - W, -19.4],         // compressor
    [O.u0, O.v0, O.u1, O.v0 + 0.12],              // vidro do escritório (fundo)
    [O.u0, O.v0, O.u0 + 0.12, O.v1 - 1.2],        // vidro do escritório (lado; a porta fica junto à fachada)
  ];
}
