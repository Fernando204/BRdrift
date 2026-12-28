/**
 * Aviões do jogo. Os ids são os mesmos do servidor (server/src/main/resources/aviation.json), que manda no nome, no preço e
 * nas cores à venda; aqui ficam o modelo, a física, o som e a câmera.
 *
 * Para acrescentar um avião: modelo por script (blender/scripts/avioes), `node tools/optimize_glb.mjs`, uma entrada aqui e
 * outra no JSON do servidor. test/Aviation.test.js confere se os dois lados combinam e se o avião decola e pousa na pista.
 *
 * Medidas em metros no referencial do modelo: x para a esquerda do piloto, y para cima, z para a frente, y = 0 no chão.
 * Física: massa (kg), área da asa (m²), `cla` = inclinação da curva de sustentação (1/rad), `cl0`, `stall` = ângulo de estol
 * (graus), `cd0` e `k` = arrasto parasita e induzido. Com hélice, o empuxo é o menor entre `static` e potência/velocidade.
 */
const rad = d => d * Math.PI / 180;

export const AIRCRAFT = {
  sabia: {
    url: 'assets/models/aircraft/sabia.glb', category: 'monomotor', ref: 'Cessna 172S',
    length: 8.28, span: 11, height: 2.8, radius: 5.6,
    mass: 1100, area: 16.2, cla: 4.9, cl0: 0.33, stall: rad(16), flapCl: 0.38, cd0: 0.034, k: 0.052,
    engine: { type: 'prop', static: 3300, power: 116000, spool: 1.6, props: ['Helice'], rpm: 2500 },
    cg: [0, 1.15, 0.12], inertia: [1700, 2600, 1500],
    pitchRate: rad(42), rollRate: rad(62), yawRate: rad(16), respond: [4.2, 3.6, 2.6], level: 0.55, maxG: 3.8,
    gear: { retract: false, wheels: [{ node: 'Roda_N', p: [0, 0, 1.62], steer: 1 }, { node: 'Roda_E', p: [1.27, 0, -0.42], brake: 1 }, { node: 'Roda_D', p: [-1.27, 0, -0.42], brake: 1 }], radius: 0.2, travel: 0.16, sink: 4.2, slow: 0.8, steer: rad(24) },
    hull: [[0, 1.2, 2.6], [5.4, 2.3, 0], [-5.4, 2.3, 0], [0, 1.35, -5.3], [0, 2.7, -5.2], [0, 0.72, 0.4], [0, 2.3, 0]],
    speeds: { stall: 25, rotate: 29, cruise: 52, max: 63 }, runway: 420,
    camera: { distance: 13.5, height: 3.6 }, sound: { kind: 'prop', base: 41, blades: 2, gain: 0.9, tone: 0.75 },
    specs: { motor: '180 cv, hélice de 2 pás', lugares: 4, trem: 'Fixo, com bequilha no nariz' }, bars: { velocidade: 0.34, manobra: 0.45, estabilidade: 0.95 },
  },
  carcara: {
    url: 'assets/models/aircraft/carcara.glb', category: 'esportivo', ref: 'Extra 330LT',
    length: 7, span: 8, height: 2.62, radius: 4.4, taildragger: true,
    mass: 870, area: 10.7, cla: 5.1, cl0: 0.04, stall: rad(17.5), flapCl: 0, cd0: 0.0225, k: 0.058,
    engine: { type: 'prop', static: 6100, power: 226000, spool: 3.2, props: ['Helice'], rpm: 2700 },
    cg: [0, 1.22, 0.2], inertia: [1000, 1500, 520],
    pitchRate: rad(105), rollRate: rad(235), yawRate: rad(34), respond: [8, 9, 5], level: 0, maxG: 9,
    gear: { retract: false, wheels: [{ node: 'Roda_N', p: [0, 0.905, -4.58], steer: -1 }, { node: 'Roda_E', p: [0.98, 0, 0.72], brake: 1 }, { node: 'Roda_D', p: [-0.98, 0, 0.72], brake: 1 }], radius: 0.19, travel: 0.14, sink: 4.6, slow: 1.4, steer: rad(22) },
    hull: [[0, 1.33, 2.4], [4, 1.05, -0.4], [-4, 1.05, -0.4], [0, 1.4, -4.8], [0, 2.6, -4.6], [0, 0.82, -0.4], [0, 2.3, -0.6]],
    speeds: { stall: 29, rotate: 33, cruise: 92, max: 112 }, runway: 360,
    camera: { distance: 11.5, height: 2.9 }, sound: { kind: 'prop', base: 45, blades: 3, gain: 1.1, tone: 1.15 },
    specs: { motor: '315 cv, hélice de 3 pás', lugares: 2, trem: 'Fixo, com bequilha na cauda' }, bars: { velocidade: 0.68, manobra: 1, estabilidade: 0.4 },
  },
  albatroz: {
    url: 'assets/models/aircraft/albatroz.glb', category: 'executivo', ref: 'Embraer Phenom 300E',
    length: 15.6, span: 15.9, height: 5.1, radius: 8.6,
    mass: 7600, area: 28.5, cla: 5, cl0: 0.3, stall: rad(15.5), flapCl: 0.5, cd0: 0.030, k: 0.045,
    engine: { type: 'jet', static: 41000, falloff: 270, spool: 0.62, props: ['Fan_E', 'Fan_D'], rpm: 5200 },
    cg: [0, 1.55, -0.1], inertia: [62000, 88000, 36000],
    pitchRate: rad(24), rollRate: rad(52), yawRate: rad(9), respond: [2.6, 2.4, 1.6], level: 0.3, maxG: 3.2,
    gear: { retract: true, wheels: [{ node: 'Roda_N', leg: 'Trem_N', p: [0, 0, 5], steer: 1 }, { node: 'Roda_E', leg: 'Trem_E', p: [1.42, 0, -0.55], brake: 1 }, { node: 'Roda_D', leg: 'Trem_D', p: [-1.42, 0, -0.55], brake: 1 }], radius: 0.25, travel: 0.22, sink: 4.4, slow: 2.6, steer: rad(28), limit: 125 },
    hull: [[0, 1.5, 6.9], [7.8, 1.9, -1.8], [-7.8, 1.9, -1.8], [0, 2.3, -8], [0, 5.1, -8], [0, 0.82, 1], [0, 2.8, 2], [1.9, 2.3, -4.3], [-1.9, 2.3, -4.3]],
    speeds: { stall: 46, rotate: 53, cruise: 135, max: 165 }, runway: 760,
    camera: { distance: 23, height: 5.6 }, sound: { kind: 'jet', base: 96, blades: 20, gain: 1.15, tone: 1 },
    specs: { motor: '2 turbofans de 1.580 kgf', lugares: 8, trem: 'Retrátil' }, bars: { velocidade: 1, manobra: 0.35, estabilidade: 0.8 },
  },
};

export const AIRCRAFT_IDS = Object.keys(AIRCRAFT);
export const aircraftConfig = id => AIRCRAFT[id] || null;
