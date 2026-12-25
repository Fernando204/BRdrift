import { corners, curve, ellipse } from './ArenaLayout.js';

/**
 * As arenas de drift: só dados (sem Three.js). Cada uma tem o traçado (formas em metros, ver ArenaLayout.js), os lugares das
 * arquibancadas e dos boxes, a entrada e o clima; o desenho fica em themes/<theme>.js e só é montado quando alguém entra nela.
 *
 * Para acrescentar uma: uma entrada aqui, um tema em themes/index.js e o id nas listas MAPS do servidor (GameSocketHandler, RoomService, PositionService, TrailerController).
 * line: eixo da pista; half: meia largura dela; areas/holes: o que soma e o que tira; stands: { t: 0..1 na linha, side, w, rows }.
 */
const { PI, sin, cos } = Math;

/** Arquibancada em anel do ginásio: módulos nas duas retas (com o corredor dos boxes livre) e nas duas pontas redondas. */
const SHOW_BOWL = [
  ...[-20, 0, 20].map(x => ({ at: [x, -53, 0], w: 19.6, rows: 18 })), ...[-20.5, 20.5].map(x => ({ at: [x, 53, PI], w: 19, rows: 18 })),
  ...[-1, 1].flatMap(side => [-2, -1, 0, 1, 2].map(k => { const a = k * PI / 5; return { at: [side * (30 + cos(a) * 53), sin(a) * 53, Math.atan2(-side * cos(a), -sin(a))], w: 33, rows: 18 }; })),
];

export const ARENAS = Object.freeze({
  inferno: {
    id: 'inferno', theme: 'inferno', name: 'Arena Inferno', place: 'Caldeira do vulcão', color: '#ff5a1f', color2: '#ffb347',
    blurb: 'Ruínas de tijolo negro dentro de uma cratera viva. Curvas de raio longo em volta de um lago de lava.',
    feel: 'Raios longos · velocidade', half: 9.5, start: 0.02,
    line: curve([[-124, 6], [-108, -56], [-58, -86], [-4, -70], [42, -94], [100, -80], [124, -32], [98, 14], [118, 58], [84, 92], [26, 76], [-20, 46], [-62, 66], [-106, 58]], true),
    areas: [
      { path: curve([[-4, -70], [52, -30], [98, 14]], false), half: 8 }, { disc: [52, -30, 23] },
      { rect: [4, 116, 48, 11, 3] }, { path: curve([[-106, 58], [-78, 98], [-40, 116]], false), half: 7 }, { path: curve([[44, 116], [76, 108], [92, 86]], false), half: 7 },
      { path: [[-44, 118], [-96, 128], [-152, 128]], half: 6.5 },
    ],
    pits: [{ x: 6, z: 127, rot: PI, n: 11, w: 7, d: 10 }],
    gate: { x: -138, z: 128, rot: PI / 2 },
    guru: [-32, 124.5, PI], kiosk: null,
    stands: [{ t: 0.075, w: 30, rows: 10 }, { t: 0.165, w: 30, rows: 11 }, { t: 0.245, w: 26, rows: 11 }, { t: 0.40, w: 34, rows: 11 }, { t: 0.475, w: 28, rows: 10 }, { t: 0.575, w: 24, rows: 10 }, { t: 0.985, w: 28, rows: 10 }],
  },
  orbita: {
    id: 'orbita', theme: 'space', name: 'Estação Órbita', place: 'Órbita de Kaiana', color: '#5b8cff', color2: '#b06bff',
    blurb: 'Um anel suspenso no vazio, com o planeta embaixo e a galáxia em volta. O miolo gira em torno do reator.',
    feel: 'Curva constante · precisão', half: 9.5, start: 0.03,
    line: ellipse(0, 0, 118, 84),
    areas: [
      { disc: [-22, 0, 27] }, { path: [[-118, 0], [-22, 0]], half: 7.5 }, { path: curve([[-22, 0], [30, -34], [74, -66]], false), half: 7.5 }, { path: curve([[-22, 0], [30, 34], [74, 66]], false), half: 7.5 },
      { rect: [-6, 122, 50, 11, 4] }, { path: curve([[-74, 65], [-66, 96], [-44, 118]], false), half: 7 }, { path: curve([[62, 71], [56, 98], [34, 118]], false), half: 7 },
      { path: [[40, 124], [98, 128], [150, 128]], half: 6.5 },
    ],
    holes: [{ disc: [-22, 0, 5.4] }],
    pits: [{ x: -8, z: 133, rot: PI, n: 11, w: 7, d: 10 }],
    gate: { x: 137, z: 128, rot: -PI / 2 },
    guru: [34, 129.5, PI],
    stands: [{ t: 0.12, w: 28, rows: 10 }, { t: 0.2, w: 30, rows: 11 }, { t: 0.28, w: 30, rows: 11 }, { t: 0.38, w: 28, rows: 10 }, { t: 0.5, w: 34, rows: 12 }, { t: 0.62, w: 28, rows: 10 }, { t: 0.72, w: 30, rows: 11 }, { t: 0.8, w: 28, rows: 11 }],
  },
  neon: {
    id: 'neon', theme: 'neon', name: 'Distrito Neon', place: 'Setor 9, zona portuária', color: '#ff2fb3', color2: '#27e0ff',
    blurb: 'Rua molhada entre prédios de letreiro. Esquinas de 90° em sequência e uma praça aberta no meio.',
    feel: 'Esquinas de 90° · transição', half: 9, start: 0.03,
    line: corners([[-124, -72], [-30, -72], [-30, -22], [42, -22], [42, -78], [122, -78], [122, 12], [78, 12], [78, 72], [-22, 72], [-22, 32], [-72, 32], [-72, 78], [-124, 78]], 19),
    areas: [
      { rect: [27, 25, 23, 45, 6] },
      { rect: [22, 111, 48, 11, 3] }, { path: curve([[-98, 78], [-72, 104], [-26, 111]], false), half: 7 }, { path: curve([[62, 111], [82, 100], [78, 62]], false), half: 7 },
      { path: [[60, 114], [104, 118], [150, 118]], half: 6.5 },
    ],
    pits: [{ x: 20, z: 122, rot: PI, n: 11, w: 7, d: 10 }],
    gate: { x: 137, z: 118, rot: -PI / 2 },
    guru: [62, 119, PI],
    stands: [{ t: 0.075, w: 38, rows: 10 }, { t: 0.115, w: 22, rows: 10 }, { t: 0.395, w: 34, rows: 11 }, { t: 0.465, w: 30, rows: 11 }, { t: 0.93, w: 38, rows: 11 }, { t: 0.985, w: 36, rows: 11 }, { t: 0.555, w: 24, rows: 9 }],
  },
  show: {
    id: 'show', theme: 'show', name: 'Drift Show Arena', place: 'Ginásio da Capital', color: '#ff2d4d', color2: '#8a4dff',
    blurb: 'Casa cheia, luz apagada e um oval inteiro para jogar o carro de lado, com dois palcos redondos para dar a volta.',
    feel: 'Oval aberto · oito e 360°', half: 0, start: 0.0, reverse: false,
    line: ellipse(0, 0, 58, 31),
    areas: [{ rect: [0, 0, 80, 50, 50] }, { path: [[0, 40], [0, 92]], half: 8 }, { rect: [0, 96, 44, 11, 3] }, { path: [[38, 98], [80, 104], [122, 104]], half: 6.5 }],
    holes: [{ disc: [-35, 0, 11.5] }, { disc: [35, 0, 11.5] }],
    pits: [{ x: 0, z: 107, rot: PI, n: 11, w: 7, d: 9 }],
    gate: { x: 109, z: 104, rot: -PI / 2 },
    guru: [-41.5, 100, PI / 2],
    stands: SHOW_BOWL,
  },
  sakura: {
    id: 'sakura', theme: 'sakura', name: 'Castelo das Cerejeiras', place: 'Vale de Hanami', color: '#ff9ec4', color2: '#ffd27a',
    blurb: 'Fim de tarde na estrada do castelo: esses largos entre muros de pedra, portais e cerejeiras em flor.',
    feel: 'Esses em sequência · ritmo', half: 8.5, start: 0.55,
    line: curve([[-128, 18], [-112, -44], [-66, -68], [-30, -34], [10, -8], [48, -36], [62, -84], [112, -88], [136, -40], [112, 6], [70, 30], [84, 74], [42, 96], [-8, 66], [-48, 42], [-84, 74], [-122, 66]], true),
    areas: [
      { disc: [98, -42, 34] },
      { rect: [-34, 118, 48, 11, 3] }, { path: curve([[-122, 66], [-104, 104], [-70, 118]], false), half: 7 }, { path: curve([[4, 118], [30, 114], [52, 94]], false), half: 7 },
      { path: [[-74, 120], [-116, 128], [-158, 128]], half: 6.5 },
    ],
    holes: [{ disc: [98, -42, 8.5] }],
    pits: [{ x: -34, z: 129, rot: PI, n: 11, w: 7, d: 10 }],
    gate: { x: -145, z: 128, rot: PI / 2 },
    guru: [-74, 126, PI * 0.8],
    stands: [{ t: 0.085, w: 28, rows: 9 }, { t: 0.02, w: 30, rows: 9 }, { t: 0.415, w: 28, rows: 10 }, { t: 0.49, w: 30, rows: 10 }, { t: 0.545, w: 24, rows: 9 }, { t: 0.66, w: 24, rows: 9 }, { t: 0.225, w: 24, rows: 8 }],
  },
});

export const ARENA_IDS = Object.freeze(Object.keys(ARENAS));
export const isArena = id => Object.hasOwn(ARENAS, id);
