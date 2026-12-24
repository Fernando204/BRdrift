import { WORKSHOP_LAYOUT, WORKSHOP_FLOOR_Y, createWorkshopFrame } from './WorkshopLayout.js';

/**
 * Drift Garage, a oficina da Ilha do Drift: medidas e colisão (sem Three.js: os testes usam direto).
 *
 * O box principal tem o mesmo portão, elevador e pontos da Auto Mecânica Pirapora (WorkshopLayout.js), então entrar,
 * subir no elevador, personalizar e sair funcionam com o mesmo WorkshopManager e o mesmo mecânico. Ao lado há a
 * recepção envidraçada e um segundo box, com outro elevador e um carro de drift em montagem.
 * u ao longo da fachada, v para a frente (+) e para o fundo (-), como na outra oficina.
 */
export const DRIFT_GARAGE = Object.freeze({
  name: 'Drift Garage',
  building: Object.freeze({ u0: -9.9, u1: 20, v0: -30, v1: -12, height: 6.4, wall: 0.25 }),
  gates: Object.freeze([WORKSHOP_LAYOUT.gate, Object.freeze({ u0: 11.8, u1: 18.4, height: 4.2 })]),
  lifts: Object.freeze([WORKSHOP_LAYOUT.lift, Object.freeze({ u: 15.1, v: -21.5, postU: 1.85, rise: 0 })]),
  /** Divisória baixa entre os boxes, com o rack de pneus dos dois lados. */
  rack: Object.freeze({ u0: 9.0, u1: 10.2, v0: -29.75, v1: -22.6 }),
  office: Object.freeze({ u0: 5.2, u1: 10.2, v0: -17, v1: -12.25 }),
  /** Carro em montagem no segundo elevador (altura) e o que espera a vez na frente do box. */
  liftCar: Object.freeze({ u: 15.1, v: -21.5, y: 1.05 }),
});

/** Onde fica o Guru do Drift: na frente da recepção, ao lado da pilha de pneus, longe do caminho dos dois portões. */
export const GURU_SPOT = Object.freeze({ u: 9.7, v: -10.7 });

/** Referencial no mundo: `site` { u, v, rot } no complexo e o referencial do complexo (DriftFrame). */
export function driftWorkshopFrame(site, complex) {
  const p = complex.world(site.u, site.v);
  return createWorkshopFrame({ x: p.x, z: p.z, rotation: complex.rot + site.rot, name: DRIFT_GARAGE.name });
}

/** Paredes, colunas e móveis como retângulos (u0, v0, u1, v1) da oficina. */
export function driftWorkshopSolids() {
  const { building: B, gates: [G, G2], lifts, rack: R, office: O } = DRIFT_GARAGE, W = B.wall;
  return [
    [B.u0, B.v0, B.u1, B.v0 + W], [B.u0, B.v0, B.u0 + W, B.v1], [B.u1 - W, B.v0, B.u1, B.v1],                     // fundos e laterais
    [B.u0, B.v1 - W, G.u0, B.v1], [G.u1, B.v1 - W, G2.u0, B.v1], [G2.u1, B.v1 - W, B.u1, B.v1],                   // fachada (dois portões)
    ...lifts.flatMap(L => [-1, 1].map(s => [L.u + s * L.postU - 0.2, L.v - 0.25, L.u + s * L.postU + 0.2, L.v + 0.25])),   // colunas
    [B.u0 + W, -27.6, B.u0 + 1.05, -17.4],                                                                       // bancada
    [-7.6, -16.2, -6.7, -15.6],                                                                                  // carrinho de ferramentas
    [-6.4, B.v0 + W, 5.6, B.v0 + 0.95],                                                                          // prateleiras de peças
    [-6.2, -27.2, -5, -26.5],                                                                                    // motor no cavalete
    [R.u0, R.v0, R.u1, R.v1],                                                                                    // rack de pneus
    [O.u0, O.v0, O.u1, O.v0 + 0.12], [O.u0, O.v0, O.u0 + 0.12, O.v1 - 1.2], [O.u1 - 0.12, O.v0, O.u1, O.v1],     // vidros da recepção
    [6.6, -15.7, 9.4, -14.9],                                                                                    // balcão
    [B.u1 - 1.05, -27.4, B.u1 - W, -17.4],                                                                       // bancada do segundo box
    [11.4, B.v0 + W, 17.6, B.v0 + 0.9],                                                                          // armários do fundo
    [18.2, -29.6, 19.6, -28.3],                                                                                  // compressor
    [11.0, -26.6, 12.1, -25.4],                                                                                  // máquina de montar pneus
  ];
}

/** Os mesmos retângulos no complexo: [{ u, v, hw, hd, rot, tag }] (ver DriftCollision). */
export function driftWorkshopRects(site) {
  const c = Math.cos(site.rot), s = Math.sin(site.rot);
  return driftWorkshopSolids().map(([u0, v0, u1, v1]) => {
    const x = (u0 + u1) / 2, z = (v0 + v1) / 2;
    return { u: site.u + x * c + z * s, v: site.v - x * s + z * c, hw: (u1 - u0) / 2, hd: (v1 - v0) / 2, rot: site.rot, tag: 'oficina' };
  });
}

export { WORKSHOP_FLOOR_Y };
