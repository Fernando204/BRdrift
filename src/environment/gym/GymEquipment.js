import {
  BoxGeometry, BufferAttribute, CatmullRomCurve3, Color, CylinderGeometry, Euler, Group, Matrix4, Mesh, PlaneGeometry, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BAR_Y, CRANK, DIP_X, DIP_Y, partsAt } from './GymPoses.js';

const PI = Math.PI, H = PI / 2;
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3(), UP = new Vector3(0, 1, 0);

/**
 * Montador de peças no espaço de um aparelho: as geometrias caem num MeshBatcher (o que é fixo vira uma malha por material na
 * academia inteira) ou numa malha única com cor por vértice (o que se move: uma chamada de desenho por aparelho).
 */
export class Kit {
  constructor(batch) {
    this.batch = batch;
    this.base = new Matrix4();
  }

  at(x, z, h = 0, y = 0) {
    this.base.makeRotationY(h).setPosition(x, y, z);
    return this;
  }

  put(material, geometry) {
    geometry.applyMatrix4(this.base);
    this.batch.add(material, geometry);
    return this;
  }

  /** Caixa com centro em (x, y, z). */
  box(m, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { return this.put(m, place(new BoxGeometry(w, h, d), x, y, z, rx, ry, rz)); }
  /** Estofado ou carenagem de cantos arredondados. */
  pad(m, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, r = 0.03) {
    return this.put(m, place(indexed(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.49, h * 0.49, d * 0.49))), x, y, z, rx, ry, rz));
  }
  cyl(m, r, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16, r2 = r) { return this.put(m, place(new CylinderGeometry(r, r2, h, seg), x, y, z, rx, ry, rz)); }
  torus(m, r, t, x, y, z, rx = 0, ry = 0, rz = 0) { return this.put(m, place(new TorusGeometry(r, t, 8, 24), x, y, z, rx, ry, rz)); }
  ball(m, r, x, y, z) { return this.put(m, place(new SphereGeometry(r, 14, 10), x, y, z)); }
  plane(m, w, d, x, y, z, rx = -H, ry = 0, rz = 0) { return this.put(m, place(new PlaneGeometry(w, d), x, y, z, rx, ry, rz)); }

  /** Tubo reto entre dois pontos; quadrado (perfil de aço) se `square`. */
  beam(m, a, b, t = 0.06, square = true) {
    const A = new Vector3(...a), B = new Vector3(...b), len = A.distanceTo(B);
    const g = square ? new BoxGeometry(t, len, t) : new CylinderGeometry(t / 2, t / 2, len, 12);
    _q.setFromUnitVectors(UP, B.clone().sub(A).normalize());
    return this.put(m, g.applyMatrix4(_m.compose(A.add(B).multiplyScalar(0.5), _q, _s.set(1, 1, 1))));
  }
  /** Tubo dobrado passando pelos pontos. */
  pipe(m, points, r = 0.018, n = 24) { return this.put(m, new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p)), false, 'catmullrom', 0.3), n, r, 10)); }
  shadow(m, x0, z0, x1, z1, grow = 0.22) { return this.plane(m, x1 - x0 + 2 * grow, z1 - z0 + 2 * grow, (x0 + x1) / 2, 0.006, (z0 + z1) / 2); }
}

function place(g, x, y, z, rx = 0, ry = 0, rz = 0) {
  return g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(1, 1, 1)));
}
function indexed(g) {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

/** Recebe peças como um MeshBatcher, mas junta tudo numa geometria com a cor de cada material nos vértices. */
class Painted {
  constructor() { this.list = []; }
  add(color, g) {
    const c = new Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new BufferAttribute(a, 3));
    this.list.push(g);
  }
  geometry() {
    const g = mergeGeometries(this.list, false);
    this.list.forEach(x => x.dispose());
    return g;
  }
}
function painted(draw) {
  const p = new Painted();
  draw(new Kit(p));
  return p.geometry();
}

// ---------------------------------------------------------------------- peças que se repetem
const BLACK = 0x1a1c1e, STEEL = 0xc9ced2, GOLD = 0xffc400, RED = 0xb9321f, GREY = 0x565c60;
/** Anilhas de um lado da barra a partir de x: [raio, espessura, cor]. */
const PLATES = { 20: [0.225, 0.045, 0x20262e], 15: [0.2, 0.04, GOLD], 10: [0.165, 0.036, RED], 5: [0.12, 0.03, GREY], 2.5: [0.095, 0.022, STEEL] };
function plate(k, kg, x, y = 0, z = 0) {
  const [r, t, c] = PLATES[kg];
  k.cyl(c, r, t, x, y, z, 0, 0, H, 28);
  k.cyl(BLACK, r * 0.72, t + 0.006, x, y, z, 0, 0, H, 24);
  k.cyl(c, r * 0.62, t + 0.009, x, y, z, 0, 0, H, 24);
  k.cyl(STEEL, 0.05, t + 0.014, x, y, z, 0, 0, H, 16);
}
/** Barra com anilhas, no eixo X, com o centro na origem. */
const barbell = (half, sleeve, plates) => painted(k => {
  k.cyl(STEEL, 0.014, half * 2, 0, 0, 0, 0, 0, H, 14);
  for (const s of [-1, 1]) {
    k.cyl(0x8c9296, 0.0145, 0.36, s * 0.36, 0, 0, 0, 0, H, 14);                       // recartilhado
    k.cyl(STEEL, 0.025, half - sleeve, s * (sleeve + (half - sleeve) / 2), 0, 0, 0, 0, H, 16);
    k.cyl(STEEL, 0.037, 0.022, s * sleeve, 0, 0, 0, 0, H, 18);
    let x = sleeve + 0.012;
    for (const kg of plates) x += PLATES[kg][1] / 2, plate(k, kg, s * x), x += PLATES[kg][1] / 2 + 0.003;
    k.cyl(BLACK, 0.034, 0.03, s * (x + 0.018), 0, 0, 0, 0, H, 12);
  }
});

const SHAPES = {
  supino: () => barbell(1.1, 0.66, [20, 10]),
  agachamento: () => barbell(1.1, 0.66, [20, 20, 5]),
  ombros: () => barbell(0.94, 0.62, [10, 5]),
  rosca: () => barbell(0.62, 0.42, [5, 2.5]),
  latbar: () => painted(k => {
    k.pipe(STEEL, [[-0.58, -0.09, 0], [-0.44, -0.01, 0], [-0.3, 0, 0], [0.3, 0, 0], [0.44, -0.01, 0], [0.58, -0.09, 0]], 0.014, 30);
    for (const s of [-1, 1]) k.cyl(BLACK, 0.018, 0.2, s * 0.38, 0, 0, 0, 0, H, 12);
    k.cyl(STEEL, 0.012, 0.09, 0, 0.05, 0);
    k.torus(STEEL, 0.022, 0.006, 0, 0.1, 0);
  }),
  cable: () => painted(k => k.cyl(BLACK, 0.004, 1, 0, 0.5, 0, 0, 0, 0, 6)),
  stack: () => painted(k => {
    for (let i = 0; i < 6; i++) k.box(i % 2 ? 0x3b4043 : 0x454b4e, 0.26, 0.034, 0.12, 0, i * 0.036, 0), k.box(GOLD, 0.02, 0.014, 0.004, -0.07, i * 0.036, -0.061);
    k.cyl(STEEL, 0.008, 0.5, 0, 0.42, 0);
  }),
  sled: () => painted(k => {                                                              // origem: centro da plataforma; normal −Z
    k.pad(0x24282b, 0.62, 0.5, 0.05, 0, 0, 0.04, 0, 0, 0, 0.02);
    for (let i = -3; i <= 3; i++) k.box(0x4a5054, 0.56, 0.012, 0.01, 0, i * 0.065, 0.012);
    k.box(GOLD, 0.62, 0.03, 0.055, 0, 0.255, 0.04);
    k.box(BLACK, 0.5, 0.08, 0.3, 0, -0.16, 0.22);
    for (const s of [-1, 1]) {
      k.cyl(STEEL, 0.024, 0.34, s * 0.46, -0.02, 0.2, 0, 0, H, 14);
      k.box(BLACK, 0.06, 0.32, 0.06, s * 0.3, -0.06, 0.2);
      plate(k, 20, s * 0.4, -0.02, 0.2), plate(k, 20, s * 0.45, -0.02, 0.2), plate(k, 15, s * 0.5, -0.02, 0.2);
    }
  }),
  crank: () => painted(k => {                                                             // eixo X, pedivela esquerda para cima
    k.cyl(GREY, 0.035, 0.2, 0, 0, 0, 0, 0, H, 14);
    k.box(STEEL, 0.02, CRANK.r, 0.032, 0.085, CRANK.r / 2, 0), k.box(STEEL, 0.02, CRANK.r, 0.032, -0.085, -CRANK.r / 2, 0);
  }),
  pedal: () => painted(k => { k.box(BLACK, 0.1, 0.022, 0.1, 0, 0, 0), k.box(GREY, 0.012, 0.05, 0.02, 0, 0.03, 0.045), k.box(GOLD, 0.1, 0.006, 0.02, 0, 0, -0.052); }),
  belt: () => painted(k => { for (let z = -0.8; z < 0.79; z += 0.2) k.box(0x5e666a, 0.46, 0.002, 0.012, 0, 0, z); }),
};
const PULLEY = [2.28, 0.14];
export const DECK_Y = 0.17;

/**
 * Parte móvel de um aparelho: `set(parts)` recebe as peças de GymPoses (partsAt) e as põe no lugar. Tudo parado custa só o
 * desenho: as matrizes só são refeitas quando alguém treina ali.
 */
class Mover {
  constructor(station, geometries, material) {
    this.ex = station.ex;
    this.root = new Group();
    this.root.position.set(station.x, 0, station.z);
    this.root.rotation.y = station.h;
    this.g = geometries, this.material = material;
    this.parts = {};
    BUILD[station.ex]?.(this);
    this.rest();
  }

  mesh(name, key = name) {
    const m = new Mesh(this.g(key), this.material);
    m.castShadow = m.receiveShadow = true;
    this.root.add(m);
    return this.parts[name] = m;
  }

  /** Posição de descanso: a do começo da entrada. */
  rest() { this.set(this.ex === 'esteira' ? { belt: [0] } : MOVING.has(this.ex) ? partsAt(this.ex, 'enter', 0) : {}); }

  set(p) {
    SET[this.ex]?.(this.parts, p);
    for (const o of Object.values(this.parts)) o.updateMatrix();     // (o interior congela as matrizes: ver freezeTree)
    this.root.updateMatrixWorld(true);
  }
}
const MOVING = new Set(['supino', 'agachamento', 'ombros', 'rosca', 'puxada', 'legpress', 'bicicleta']);
export const hasMover = ex => MOVING.has(ex) || ex === 'esteira';
const bar = key => m => m.mesh('bar', key), setBar = (o, { bar: [y, z] }) => { o.bar.position.set(0, y, z); };
const BUILD = {
  supino: bar('supino'), agachamento: bar('agachamento'), ombros: bar('ombros'), rosca: bar('rosca'),
  puxada: m => { m.mesh('bar', 'latbar'), m.mesh('cable'), m.mesh('stack'), m.mesh('rope', 'cable'); },
  legpress: m => m.mesh('sled'),
  bicicleta: m => { m.mesh('crank'), m.mesh('pl', 'pedal'), m.mesh('pr', 'pedal'); },
  esteira: m => m.mesh('belt'),
};
const SET = {
  supino: setBar, agachamento: setBar, ombros: setBar, rosca: setBar,
  puxada(o, { bar: [y, z] }) {
    o.bar.position.set(0, y, z);
    const top = PULLEY[0], y0 = y + 0.12, len = Math.hypot(top - y0, PULLEY[1] - z);
    o.cable.position.set(0, y0, z), o.cable.scale.set(1, len, 1), o.cable.rotation.x = Math.atan2(PULLEY[1] - z, top - y0);
    const lift = Math.max(0, 1.8 - y);
    o.stack.position.set(0, 0.72 + lift, 0.94);
    o.rope.position.set(0, 1.38 + lift, 0.94), o.rope.scale.set(1, 2.3 - 1.38 - lift, 1);
  },
  legpress(o, { sled: [d] }) {
    const D = Math.SQRT1_2, s = 0.845 + 0.075 - d;                    // do quadril à plataforma, ao longo do trilho
    o.sled.position.set(0, 0.45 + s * D, -0.42 + s * D), o.sled.rotation.x = -PI / 4;
  },
  bicicleta(o, { crank: [a] }) {
    const { y, z, r, x } = CRANK;
    o.crank.position.set(0, y, z), o.crank.rotation.x = a;
    o.pl.position.set(x + 0.01, y + r * Math.cos(a), z + r * Math.sin(a)), o.pl.rotation.x = 0.16 + 0.14 * Math.cos(a - 0.9);
    o.pr.position.set(-x - 0.01, y - r * Math.cos(a), z - r * Math.sin(a)), o.pr.rotation.x = 0.16 - 0.14 * Math.cos(a - 0.9);
  },
  esteira(o, { belt: [d] }) { o.belt.position.set(0, DECK_Y + 0.001, -(d % 0.2)); },
};

/** Fábrica das partes móveis: geometrias compartilhadas entre aparelhos iguais. */
export function moverFactory(material) {
  const cache = new Map();
  const g = key => { if (!cache.has(key)) cache.set(key, SHAPES[key]()); return cache.get(key); };
  return station => new Mover(station, g, material);
}

// ---------------------------------------------------------------------- partes fixas
const uprights = (k, m, x, z, h, t = 0.075) => { for (const s of [-1, 1]) k.beam(m, [s * x, 0, z], [s * x, h, z], t); };
const feet = (k, m, x, z0, z1) => { for (const s of [-1, 1]) k.box(m.frame, 0.075, 0.06, z1 - z0, s * x, 0.03, (z0 + z1) / 2), k.box(m.plastic, 0.085, 0.066, 0.04, s * x, 0.033, z0), k.box(m.plastic, 0.085, 0.066, 0.04, s * x, 0.033, z1); };
const hooks = (k, m, x, y, z, dir = 1) => {
  for (const s of [-1, 1]) {
    k.box(m.yellow, 0.05, 0.05, 0.1, s * x, y - 0.042, z + dir * 0.03);
    k.box(m.yellow, 0.05, 0.09, 0.02, s * x, y - 0.01, z - dir * 0.03);
  }
};
/** Torre com pilha de pesos: guias, carenagem e a pilha parada. */
function weightTower(k, m, x, z, h, w = 0.42) {
  for (const s of [-1, 1]) k.beam(m.frame, [x + s * w / 2, 0, z], [x + s * w / 2, h, z], 0.07), k.cyl(m.chrome, 0.011, h - 0.2, x + s * 0.08, h / 2, z, 0, 0, 0, 8);
  k.beam(m.frame, [x - w / 2 - 0.035, h, z], [x + w / 2 + 0.035, h, z], 0.07);
  k.box(m.frame, w + 0.07, 0.07, 0.36, x, 0.035, z);
  k.box(m.stack, 0.27, 0.6, 0.12, x, 0.38, z);
  k.box(m.glass, w, h - 0.5, 0.01, x, (h - 0.1) / 2 + 0.1, z - 0.09), k.box(m.glass, w, h - 0.5, 0.01, x, (h - 0.1) / 2 + 0.1, z + 0.09);
}

export const FIXED = {
  supino(k, m) {
    k.pad(m.pad, 0.3, 0.075, 1.36, 0, 0.415, -0.04, 0, 0, 0, 0.032);
    k.box(m.frame, 0.2, 0.02, 1.28, 0, 0.37, -0.04);
    k.beam(m.frame, [0, 0.34, -0.7], [0, 0.34, 0.55], 0.07);
    k.beam(m.frame, [0, 0, 0.48], [0, 0.34, 0.48], 0.07), k.box(m.frame, 0.5, 0.06, 0.075, 0, 0.03, 0.48);
    uprights(k, m.frame, 0.56, -0.5, 1.12), feet(k, m, 0.56, -0.86, -0.26);
    k.beam(m.frame, [-0.56, 0.3, -0.5], [0.56, 0.3, -0.5], 0.07);
    hooks(k, m, 0.56, 0.92, -0.42), hooks(k, m, 0.56, 1.06, -0.42);
    for (const s of [-1, 1]) for (const y of [0.32, 0.66]) k.cyl(m.chrome, 0.022, 0.2, s * 0.68, y, -0.5, 0, 0, H, 12), k.cyl(m.frame, 0.2, 0.04, s * 0.66, y, -0.5, 0, 0, H, 24);
    k.shadow(m.ao, -0.6, -0.85, 0.6, 0.6);
  },
  rosca(k, m) {
    for (const s of [-1, 1]) {
      k.beam(m.frame, [s * 0.36, 0, 0.56], [s * 0.36, 0.8, 0.5], 0.06), k.box(m.frame, 0.06, 0.05, 0.42, s * 0.36, 0.025, 0.58);
      k.box(m.yellow, 0.05, 0.03, 0.13, s * 0.36, 0.82, 0.45), k.box(m.yellow, 0.05, 0.05, 0.02, s * 0.36, 0.85, 0.39);
    }
    k.beam(m.frame, [-0.36, 0.42, 0.53], [0.36, 0.42, 0.53], 0.06), k.beam(m.frame, [-0.36, 0.06, 0.72], [0.36, 0.06, 0.72], 0.05);
    k.shadow(m.ao, -0.45, 0.4, 0.45, 0.78, 0.15);
  },
  ombros(k, m) {
    for (const s of [-1, 1]) {
      k.cyl(m.chrome, 0.018, 2.1, s * 0.76, 1.13, 0.12, 0, 0, 0, 14);
      k.beam(m.frame, [s * 0.76, 0, -0.55], [s * 0.76, 2.22, -0.55], 0.075), k.beam(m.frame, [s * 0.76, 2.2, -0.58], [s * 0.76, 2.2, 0.16], 0.075), k.box(m.frame, 0.075, 0.07, 0.95, s * 0.76, 0.035, -0.18);
      for (let y = 0.7; y < 2.0; y += 0.2) k.box(m.yellow, 0.03, 0.035, 0.03, s * 0.76, y, 0.165);
    }
    k.beam(m.frame, [-0.76, 2.2, -0.55], [0.76, 2.2, -0.55], 0.075), k.beam(m.frame, [-0.76, 0.1, -0.55], [0.76, 0.1, -0.55], 0.075);
    k.pad(m.pad, 0.36, 0.075, 0.36, 0, 0.445, -0.06), k.pad(m.pad, 0.3, 0.72, 0.07, 0, 0.86, -0.27, -0.1);
    k.beam(m.frame, [0, 0, -0.06], [0, 0.4, -0.06], 0.08), k.beam(m.frame, [0, 0.1, -0.55], [0, 0.1, 0.1], 0.07), k.beam(m.frame, [0, 0.38, -0.1], [0, 1.0, -0.33], 0.05);
    k.shadow(m.ao, -0.85, -0.65, 0.85, 0.25);
  },
  puxada(k, m) {
    weightTower(k, m, 0, 0.94, 2.3);
    k.beam(m.frame, [0, 2.3, 0.94], [0, 2.36, 0.08], 0.08);
    k.cyl(m.plastic, 0.07, 0.03, 0.02, 2.29, 0.2, 0, 0, H, 20), k.cyl(m.plastic, 0.07, 0.03, 0.02, 2.29, 0.86, 0, 0, H, 20);
    k.beam(m.frame, [0, 0.06, -0.2], [0, 0.06, 0.94], 0.08), k.box(m.frame, 0.5, 0.05, 0.08, 0, 0.025, -0.2);
    k.beam(m.frame, [0, 0, -0.05], [0, 0.42, -0.05], 0.07), k.pad(m.pad, 0.34, 0.075, 0.34, 0, 0.455, -0.06);
    k.beam(m.frame, [0, 0, 0.5], [0, 0.74, 0.42], 0.06), k.cyl(m.pad, 0.07, 0.5, 0, 0.73, 0.32, 0, 0, H, 18), k.beam(m.frame, [0, 0.72, 0.42], [0, 0.73, 0.32], 0.04);
    k.shadow(m.ao, -0.3, -0.25, 0.3, 1.1);
  },
  agachamento(k, m) {
    for (const s of [-1, 1]) {
      k.beam(m.frame, [s * 0.6, 0, 0.12], [s * 0.6, 2.3, 0.12], 0.08), k.beam(m.frame, [s * 0.6, 0, 0.95], [s * 0.6, 2.3, 0.95], 0.08);
      k.box(m.frame, 0.08, 0.07, 1.3, s * 0.6, 0.035, 0.42), k.beam(m.frame, [s * 0.6, 2.26, 0.12], [s * 0.6, 2.26, 0.95], 0.08);
      for (let y = 0.4; y < 2.2; y += 0.12) k.box(m.plastic, 0.083, 0.018, 0.018, s * 0.6, y, 0.12);
      k.box(m.yellow, 0.06, 0.05, 0.62, s * 0.6, 0.62, -0.2);                                    // apoio de segurança
      k.cyl(m.chrome, 0.022, 0.24, s * 0.74, 0.7, 0.95, 0, 0, H, 12), plateStack(k, m, s * 0.7, 0.7, 0.95);
    }
    hooks(k, m, 0.6, 1.385, 0.02);
    k.beam(m.frame, [-0.6, 2.26, 0.95], [0.6, 2.26, 0.95], 0.08), k.beam(m.frame, [-0.6, 0.2, 0.95], [0.6, 0.2, 0.95], 0.08), k.cyl(m.chrome, 0.017, 1.2, 0, 2.26, 0.12, 0, 0, H, 12);
    k.shadow(m.ao, -0.7, -0.1, 0.7, 1.05);
    k.box(m.wood, 2.3, 0.004, 1.9, 0, 0.004, -0.42);                                             // estrado
  },
  legpress(k, m) {
    const D = Math.SQRT1_2;
    k.pad(m.pad, 0.42, 0.09, 0.4, 0, 0.29, -0.36, 0.25), k.pad(m.pad, 0.4, 0.82, 0.09, 0, 0.6, -0.83, -0.86);
    k.beam(m.frame, [0, 0.06, -1.05], [0, 0.06, 1.25], 0.08), k.beam(m.frame, [0, 0.06, -0.5], [0, 0.26, -0.4], 0.08), k.beam(m.frame, [0, 0.06, -1.0], [0, 0.62, -0.93], 0.07);
    for (const s of [-1, 1]) {
      k.beam(m.chrome, [s * 0.24, 0.24, -0.02], [s * 0.24, 0.24 + 1.45 * D, -0.02 + 1.45 * D], 0.045, false);
      k.beam(m.frame, [s * 0.24, 0, 1.18], [s * 0.24, 1.28, 1.02], 0.07);
      k.beam(m.frame, [s * 0.24, 0.06, -0.02], [s * 0.24, 0.26, -0.02], 0.06);
      k.pipe(m.steel, [[s * 0.2, 0.24, -0.45], [s * 0.31, 0.27, -0.45], [s * 0.31, 0.36, -0.45], [s * 0.31, 0.46, -0.45]], 0.015, 12), k.cyl(m.plastic, 0.021, 0.12, s * 0.31, 0.41, -0.45);
    }
    k.box(m.frame, 0.6, 0.07, 0.08, 0, 0.035, 1.2), k.box(m.frame, 0.6, 0.07, 0.08, 0, 0.035, -1.05), k.box(m.frame, 0.56, 0.06, 0.08, 0, 1.26, 1.02);
    k.shadow(m.ao, -0.4, -1.1, 0.4, 1.25);
  },
  esteira(k, m) {
    k.box(m.belt, 0.48, 0.02, 1.7, 0, DECK_Y - 0.011, 0);
    for (const s of [-1, 1]) {
      k.pad(m.plastic, 0.13, 0.12, 1.8, s * 0.305, DECK_Y - 0.05, 0), k.box(m.grey, 0.07, 0.004, 1.7, s * 0.305, DECK_Y + 0.012, 0);
      k.beam(m.frame, [s * 0.35, 0.1, 0.68], [s * 0.33, 1.2, 0.82], 0.06);
      k.pipe(m.steel, [[s * 0.33, 1.08, 0.8], [s * 0.34, 1.02, 0.55], [s * 0.34, 0.98, 0.35]], 0.018, 12), k.cyl(m.plastic, 0.026, 0.24, s * 0.34, 0.99, 0.4, H - 0.12);
    }
    k.pad(m.plastic, 0.64, 0.2, 0.36, 0, DECK_Y - 0.02, 0.82, 0, 0, 0, 0.06), k.cyl(m.plastic, 0.05, 0.6, 0, DECK_Y - 0.05, -0.86, 0, 0, H);
    k.pad(m.plastic, 0.74, 0.3, 0.07, 0, 1.3, 0.84, -0.45), k.plane(m.ledScreen, 0.42, 0.2, 0, 1.327, 0.807, -0.45, PI, 0), k.box(m.yellow, 0.74, 0.012, 0.075, 0, 1.17, 0.78, -0.45);
    k.box(m.frame, 0.7, 0.05, 1.7, 0, 0.05, 0);
    k.shadow(m.ao, -0.38, -0.9, 0.38, 0.98);
  },
  bicicleta(k, m) {
    k.box(m.frame, 0.52, 0.05, 0.08, 0, 0.025, -0.56), k.box(m.frame, 0.52, 0.05, 0.08, 0, 0.025, 0.62), k.beam(m.frame, [0, 0.09, -0.56], [0, 0.12, 0.62], 0.07);
    k.beam(m.frame, [0, CRANK.y, CRANK.z], [0, 0.94, -0.26], 0.07), k.beam(m.frame, [0, CRANK.y, CRANK.z], [0, 0.1, -0.05], 0.09), k.beam(m.frame, [0, CRANK.y + 0.02, CRANK.z], [0, 0.42, 0.5], 0.08), k.beam(m.frame, [0, 0.12, 0.5], [0, 1.12, 0.36], 0.07);
    k.cyl(m.plastic, 0.23, 0.05, 0, 0.36, 0.5, 0, 0, H, 32), k.cyl(m.chrome, 0.2, 0.056, 0, 0.36, 0.5, 0, 0, H, 32), k.cyl(m.yellow, 0.06, 0.066, 0, 0.36, 0.5, 0, 0, H, 20);
    k.pad(m.plastic, 0.05, 0.16, 0.52, 0.05, 0.36, 0.24, 0, 0, 0, 0.024);
    k.pad(m.pad, 0.2, 0.06, 0.16, 0, 0.955, -0.33, 0, 0, 0, 0.028), k.pad(m.pad, 0.08, 0.05, 0.22, 0, 0.955, -0.18, 0, 0, 0, 0.024);
    k.pipe(m.plastic, [[0.21, 1.145, 0.5], [0.23, 1.145, 0.38], [0.2, 1.14, 0.3], [0, 1.13, 0.31], [-0.2, 1.14, 0.3], [-0.23, 1.145, 0.38], [-0.21, 1.145, 0.5]], 0.017, 36);
    k.pad(m.plastic, 0.2, 0.13, 0.03, 0, 1.26, 0.44, -0.5), k.plane(m.ledScreen, 0.15, 0.085, 0, 1.268, 0.424, -0.5, PI, 0);
    k.shadow(m.ao, -0.22, -0.58, 0.22, 0.66, 0.15);
  },
  paralelas(k, m) {
    for (const s of [-1, 1]) {
      k.cyl(m.chrome, 0.018, 1.0, s * DIP_X, DIP_Y - 0.018, 0.02, H, 0, 0, 14), k.cyl(m.plastic, 0.0185, 0.05, s * DIP_X, DIP_Y - 0.018, 0.5, H);
      for (const z of [-0.45, 0.45]) k.beam(m.frame, [s * 0.36, 0, z], [s * DIP_X, DIP_Y - 0.02, z], 0.06);
      k.box(m.frame, 0.07, 0.05, 1.15, s * 0.36, 0.025, 0), k.beam(m.frame, [s * 0.345, 0.35, -0.45], [s * 0.345, 0.35, 0.45], 0.05), k.box(m.yellow, 0.075, 0.055, 0.05, s * 0.36, 0.0275, 0.57), k.box(m.yellow, 0.075, 0.055, 0.05, s * 0.36, 0.0275, -0.57);
    }
    k.beam(m.frame, [-0.35, 0.05, -0.45], [0.35, 0.05, -0.45], 0.05);
    k.shadow(m.ao, -0.42, -0.6, 0.42, 0.6, 0.12);
  },
  flexao(k, m) { k.pad(m.matBlue, 0.95, 0.03, 2.0, 0, 0.004, -0.1, 0, 0, 0, 0.012), k.box(m.yellow, 0.95, 0.002, 0.04, 0, 0.0195, 0.82), k.box(m.yellow, 0.95, 0.002, 0.04, 0, 0.0195, -1.02); },
  abdominal(k, m) { k.pad(m.matBlue, 0.85, 0.03, 1.9, 0, 0.004, 0.0, 0, 0, 0, 0.012), k.box(m.yellow, 0.85, 0.002, 0.04, 0, 0.0195, 0.87), k.box(m.yellow, 0.85, 0.002, 0.04, 0, 0.0195, -0.87); },

  // ------------------------------------------------------------------ cenário
  remada(k, m) {
    weightTower(k, m, 0, 0.86, 2.0);
    k.beam(m.frame, [0, 0.3, -0.95], [0, 0.3, 0.8], 0.08), k.pad(m.pad, 0.3, 0.08, 0.8, 0, 0.4, -0.5), k.beam(m.frame, [0, 0, -0.85], [0, 0.3, -0.85], 0.07), k.box(m.frame, 0.45, 0.05, 0.08, 0, 0.025, -0.85);
    for (const s of [-1, 1]) k.pad(m.plastic, 0.14, 0.26, 0.03, s * 0.16, 0.34, 0.3, -0.5);
    k.pipe(m.steel, [[-0.12, 0.62, 0.42], [-0.1, 0.58, 0.5], [0, 0.56, 0.56], [0.1, 0.58, 0.5], [0.12, 0.62, 0.42]], 0.012, 16), k.beam(m.plastic, [0, 0.56, 0.56], [0, 0.56, 0.84], 0.008, false);
    k.shadow(m.ao, -0.25, -0.9, 0.25, 1.05);
  },
  crossover(k, m) {
    for (const s of [-1, 1]) {
      weightTower(k, m, s * 1.5, 0, 2.35, 0.4);
      k.cyl(m.plastic, 0.07, 0.03, s * 1.27, 2.1, 0.02, 0, 0, H, 20), k.beam(m.plastic, [s * 1.26, 2.03, 0.02], [s * 1.22, 1.5, 0.04], 0.008, false);
      k.torus(m.steel, 0.07, 0.009, s * 1.22, 1.42, 0.04), k.cyl(m.plastic, 0.016, 0.11, s * 1.22, 1.35, 0.04, 0, 0, H);
      k.shadow(m.ao, s * 1.5 - 0.25, -0.18, s * 1.5 + 0.25, 0.18);
    }
    k.beam(m.frame, [-1.5, 2.38, 0], [1.5, 2.38, 0], 0.09), k.box(m.yellow, 0.7, 0.1, 0.095, 0, 2.38, 0);
    for (const s of [-1, 1]) k.cyl(m.chrome, 0.016, 0.45, s * 0.5, 2.24, 0, 0, 0, H), k.beam(m.frame, [s * 0.5, 2.24, 0], [s * 0.5, 2.36, 0], 0.03);
  },
  extensora(k, m) {
    weightTower(k, m, -0.36, -0.3, 1.5, 0.34);
    k.pad(m.pad, 0.4, 0.09, 0.44, 0.08, 0.52, 0), k.pad(m.pad, 0.38, 0.6, 0.08, 0.08, 0.86, -0.27, -0.2), k.beam(m.frame, [0.08, 0, 0], [0.08, 0.48, 0], 0.09), k.box(m.frame, 0.75, 0.06, 0.09, -0.05, 0.03, 0.2), k.box(m.frame, 0.09, 0.06, 0.8, 0.08, 0.03, 0);
    k.beam(m.frame, [0.3, 0.48, 0.2], [0.3, 0.2, 0.36], 0.05), k.cyl(m.pad, 0.055, 0.36, 0.1, 0.2, 0.38, 0, 0, H), k.cyl(m.yellow, 0.07, 0.03, 0.3, 0.48, 0.2, 0, 0, H);
    k.shadow(m.ao, -0.5, -0.45, 0.3, 0.45);
  },
  flexora(k, m) {
    weightTower(k, m, 0, 0.8, 1.5, 0.36);
    k.pad(m.pad, 0.4, 0.09, 0.72, 0, 0.58, -0.45, -0.14), k.pad(m.pad, 0.4, 0.09, 0.5, 0, 0.56, 0.16, 0.16), k.beam(m.frame, [0, 0, -0.6], [0, 0.52, -0.6], 0.08), k.beam(m.frame, [0, 0, 0.3], [0, 0.5, 0.3], 0.08), k.beam(m.frame, [0, 0.06, -0.8], [0, 0.06, 0.8], 0.08);
    for (const s of [-1, 1]) k.beam(m.frame, [s * 0.24, 0.5, 0.36], [s * 0.24, 0.62, 0.6], 0.04);
    k.cyl(m.pad, 0.055, 0.44, 0, 0.66, 0.6, 0, 0, H), k.box(m.frame, 0.5, 0.05, 0.08, 0, 0.025, -0.75);
    k.shadow(m.ao, -0.25, -0.85, 0.25, 0.95);
  },
  triceps(k, m) {
    weightTower(k, m, 0, 0.36, 2.2, 0.4);
    k.beam(m.frame, [0, 2.2, 0.36], [0, 2.2, 0.05], 0.07), k.cyl(m.plastic, 0.06, 0.03, 0, 2.13, 0.06, 0, 0, H, 18), k.beam(m.plastic, [0, 2.08, 0], [0, 1.44, 0], 0.008, false);
    k.pipe(m.steel, [[-0.2, 1.33, 0], [-0.1, 1.41, 0], [0, 1.43, 0], [0.1, 1.41, 0], [0.2, 1.33, 0]], 0.013, 16);
    k.shadow(m.ao, -0.25, 0.15, 0.25, 0.6);
  },
  eliptico(k, m) {
    k.beam(m.frame, [0, 0.07, -0.85], [0, 0.07, 0.8], 0.09), k.box(m.frame, 0.56, 0.05, 0.08, 0, 0.025, -0.85), k.box(m.frame, 0.56, 0.05, 0.08, 0, 0.025, 0.8);
    k.pad(m.plastic, 0.16, 0.56, 0.6, 0, 0.42, 0.52, 0, 0, 0, 0.07), k.cyl(m.grey, 0.22, 0.18, 0, 0.42, 0.52, 0, 0, H, 28), k.beam(m.frame, [0, 0.6, 0.45], [0, 1.45, 0.34], 0.07);
    for (const s of [-1, 1]) {
      const d = s * 0.14;
      k.beam(m.steel, [s * 0.17, 0.42 + d, 0.5], [s * 0.17, 0.22 - d * 0.3, -0.75], 0.05), k.pad(m.plastic, 0.15, 0.05, 0.4, s * 0.17, 0.33 + d * 0.4, -0.12 + d, 0.08);
      k.pipe(m.steel, [[s * 0.17, 0.4 + d, 0.1 + d], [s * 0.26, 0.9, 0.2 + d * 0.4], [s * 0.27, 1.35, 0.14 - d * 0.6], [s * 0.24, 1.6, 0.04 - d]], 0.02, 20), k.cyl(m.plastic, 0.025, 0.2, s * 0.25, 1.52, 0.07 - d * 0.9, 0.35);
    }
    k.pad(m.plastic, 0.32, 0.2, 0.05, 0, 1.52, 0.33, -0.4), k.plane(m.ledScreen, 0.24, 0.13, 0, 1.53, 0.304, -0.4, PI, 0);
    k.shadow(m.ao, -0.26, -0.88, 0.26, 0.85);
  },
};
function plateStack(k, m, x, y, z) { k.cyl(m.plastic, 0.2, 0.05, x, y, z, 0, 0, H, 24), k.cyl(m.grey, 0.13, 0.056, x, y, z, 0, 0, H, 20), k.cyl(m.steel, 0.045, 0.06, x, y, z, 0, 0, H, 14); }

/** Estrutura da barra fixa: seis raias entre postes, travada na parede do fundo. */
export function pullupRig(k, m, xs, z) {
  const H0 = 3.0, back = -11.6, step = xs[1] - xs[0], posts = [xs[0] - step / 2, ...xs.map(x => x + step / 2)];
  k.at(0, 0, 0);
  for (const x of posts) {
    k.beam(m.frame, [x, 0, z], [x, H0, z], 0.09), k.beam(m.frame, [x, 0, back], [x, H0, back], 0.09), k.beam(m.frame, [x, H0 - 0.05, back], [x, H0 - 0.05, z], 0.08);
    k.beam(m.frame, [x, 0.35, back], [x, 0.35, z], 0.05), k.box(m.frame, 0.2, 0.012, 0.2, x, 0.006, z), k.box(m.frame, 0.2, 0.012, 0.2, x, 0.006, back);
    k.box(m.yellow, 0.095, 0.06, 0.095, x, 0.16, z), k.box(m.yellow, 0.095, 0.03, 0.095, x, 0.24, z);
  }
  const x0 = posts[0], x1 = posts.at(-1);
  k.beam(m.frame, [x0, H0 - 0.05, z], [x1, H0 - 0.05, z], 0.08), k.beam(m.frame, [x0, H0 - 0.05, back], [x1, H0 - 0.05, back], 0.08), k.beam(m.frame, [x0, 1.4, back], [x1, 1.4, back], 0.06);
  for (const x of xs) {
    k.cyl(m.chrome, 0.016, step - 0.09, x, BAR_Y, z, 0, 0, H, 16);
    for (const s of [-1, 1]) k.cyl(m.steel, 0.0168, 0.22, x + s * 0.31, BAR_Y, z, 0, 0, H, 16), k.cyl(m.yellow, 0.034, 0.03, x + s * (step / 2 - 0.055), BAR_Y, z, 0, 0, H, 16);
  }
}

/** Halter no eixo X; `kg` define o tamanho. */
export function dumbbell(k, m, kg, x, y, z, ry = 0) {
  const r = 0.038 + kg * 0.0017, w = 0.05 + kg * 0.0016, c = Math.cos(ry), s = Math.sin(ry);
  k.cyl(m.chrome, 0.013, 0.14, x, y, z, 0, ry, H, 8);
  for (const d of [-1, 1]) { const o = d * (0.06 + w / 2); k.cyl(m.plastic, r, w, x + o * c, y, z - o * s, 0, ry, H, 8), k.cyl(m.grey, r * 0.6, w + 0.004, x + o * c, y, z - o * s, 0, ry, H, 8); }
}
