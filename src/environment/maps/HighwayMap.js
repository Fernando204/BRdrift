import { isArena } from './arena/arenas.config.js';
import {
  Group, Mesh, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, MeshBasicMaterial, DoubleSide,
  BoxGeometry, CylinderGeometry, ConeGeometry, PlaneGeometry, Matrix4, Vector3, Quaternion, Color,
  AdditiveBlending,
} from 'three';
import { createCanvasTexture, noiseFill } from '../textures.js';
import { disposeObject3D, freezeStatic } from '../../utils/Helpers.js';
import { seededRandom } from '../../utils/MathUtils.js';
import { TerrainField } from './terrain/TerrainField.js';
import { drawPlayers } from '../../ui/PlayerMarkers.js';
import { Tunnel, TUBE_LENGTH } from './city/Tunnel.js';
import { SeaWater, SEA_Y } from './city/SeaWater.js';
import { EXITS, JUNCTIONS, Exit, exitAuxWidth, exitNoses } from './ExitRamps.js';
import { drawStationMap } from './highway/RestMap.js';
import { buildHighwayRoutes } from './highway/HighwayRoutes.js';
import { ISLAND_TOP, CURB_REACH, circleCurbNormal, pushCapsule } from './highway/Islands.js';
import { RestComplex } from './highway/RestComplex.js';
import { EndTunnel, END } from './highway/EndTunnel.js';
import { LampField } from '../LampField.js';
import { lightPool, surface, weather } from '../surfaces.js';
import { TreeField, leafTint } from '../flora.js';
import { DriftComplex } from './highway/DriftComplex.js';
import { S0 as REST_S0, leftStrip, rightStrip, NOSE_A, NOSE_B, DECEL, ACCEL } from './highway/RestLayout.js';
const DECEL_NOSE = DECEL.nose, ACCEL_NOSE = ACCEL.nose;

/**
 * Rodovia do Mar: 25 km de ponte sobre o mar para acelerar. Duas pistas de duas faixas (uma em cada
 * sentido) separadas por mureta, acostamentos, postes no canteiro central, marcos de quilômetro,
 * pórticos com placas, um trecho estaiado no meio e, no fim, um retorno (rotatória com farol). As quatro cidades saem
 * por trevos (highway/Interchange.js): a rodovia passa direto, com faixas de desaceleração e aceleração e um viaduto.
 * Do outro lado do retorno um último trecho de ponte leva ao Túnel da Aurora (highway/EndTunnel.js), para Monte Aurora.
 * No km 1,7 um trevo igual leva à Ilha do Drift (highway/DriftComplex.js).
 * Chega-se a ela pelo Túnel do Mar, que sai de Salto de Pirapora (ver maps.config.js); o túnel daqui,
 * de quatro faixas, leva de volta para lá.
 *
 * Referencial da rodovia: s ao longo do eixo (0 = boca do túnel, L = fim da ponte) e l para a esquerda
 * de quem vai em direção ao retorno (vetor (cos h, -sen h)). Mão de direção brasileira: a ida (s
 * crescente) usa as faixas com l < 0 e a volta as com l > 0. O eixo é guardado de 10 em 10 m; a
 * projeção de um ponto nele é uma busca binária em z (o rumo nunca passa de ~20° de +z).
 *
 * O tabuleiro fica na altura 0 (o asfalto a 4 cm, como nas cidades) e o mar 7 m abaixo, com as ondas da
 * Enseada do Sol. A geometria é feita em trechos de 400 m, desenhados só perto da câmera, e as muretas
 * são colisões exatas (pela distância ao eixo), não caixas.
 *
 * Ilhas (das rotatórias, os triângulos e a do farol) são calçadas, não paredes: meio-fio de 15 cm que o carro sobe e
 * desce (altura do piso e normal do meio-fio, ver highway/Islands.js); sólido só o que está em cima delas.
 */
export const HIGHWAY_LENGTH = 25000;
const L = HIGHWAY_LENGTH, STEP = 10, N = L / STEP;
// seção transversal (distância ao eixo, m): mureta central, acostamento interno, 2 faixas, acostamento externo, mureta
const MEDIAN = 0.4, INNER = 1.4, LANE = 3.6, EDGE = INNER + 2 * LANE, ROAD = 11.1, FACE = 11.2, DECK = 11.6;
const LANES = [-6.8, -3.2, 3.2, 6.8];
const ROAD_Y = 0.04, WATER = -7, DECK_DEPTH = 2;
export const START_Z = -12450;
const SHORE_S = 220, SHORE_Z = START_Z + SHORE_S;   // até a linha d'água o eixo é reto, rumo +z
const APRON = 27, FUNNEL_END = 95, APRON_W = 32.5;   // largo diante do túnel, que afunila até a largura da ponte
const MEDIAN_START = 45, MEDIAN_END = L - 14;
const RING = { r: 40, face: 39.4, island: 13 };        // retorno: anel de asfalto em volta da ilha do farol
const RING_S = L + 30;                                // centro do retorno, no prolongamento do eixo
const RING_ENTRY = RING_S - Math.sqrt(RING.face ** 2 - FACE ** 2);   // ~L - 7,8: as muretas laterais encontram a do anel
const RING_EXIT = 2 * RING_S - RING_ENTRY;             // o mesmo do outro lado: onde começa o trecho até o Túnel da Aurora
const SEG = 400, PIER_EVERY = 50, LAMP_EVERY = 60;
const STAY_TOWERS = [12200, 12800], STAY_H = 78, STAY_LEG = 13.8;   // trecho estaiado (vão livre entre as torres)
const NO_FISHING = [620, 5250, 9000, 12500, 18600, 23000];   // placas "Proibido pescar" nas duas muretas
const GANTRIES = [400, 5000, 10000, 15000, 20000, 24000];
const CAR = [0.95, 2.25];     // meia largura e meio comprimento do carro (colisão com as muretas)
const BODY_R = 0.45;          // pessoa a pé
const LAND_TREES = 1100, ISLANDS = 18;
/** Uso das faixas (a textura vai de mureta a mureta): trilhos dos pneus, óleo no meio, areia fina no acostamento. */
const LANE_WEAR = `float a = abs(vMapUv.x - 0.5) * 22.2, m = vMapUv.y * 12.0, faixa = a < 5.0 ? a - 3.2 : a - 6.8;
vec4 r = sRuido(vec2(a * 0.045, m * 0.0043));
float t = (abs(faixa) - 0.85) / 0.36, o = faixa / 0.3, uso = 1.0 - smoothstep(8.4, 9.0, a);
c *= 1.0 - exp(-t * t) * (0.08 + 0.22 * r.g) * uso;
c = mix(c, vec3(0.024), exp(-o * o) * smoothstep(0.35, 0.95, r.a) * 0.34 * uso);
c = sPoeira(c, (smoothstep(9.2, 11.1, a) * 0.42 + (1.0 - smoothstep(0.5, 1.4, a)) * 0.35) * (0.25 + nB.g));`;
/** Concreto da ponte: fuligem e areia no pé das muretas, limo e maré nos pilares. */
const BRIDGE_WEAR = `c = mix(c, vec3(0.13, 0.118, 0.095), (1.0 - smoothstep(0.02, 0.3, vSp.y)) * step(-0.05, vSp.y) * 0.45);
c = mix(c, vec3(0.055, 0.062, 0.04), smoothstep(-4.9, -6.5, vSp.y + sRuido(vSp.xz * 0.11).g) * 0.75);`;
const DRIFT_REACH = 330;       // até onde (em s) a Ilha do Drift e o trevo dela podem estar

const PARAPET = [[-0.15, 0], [-0.05, 0.08], [0.1, 0.33], [0.25, 1.05], [0.4, 1.05], [0.4, -DECK_DEPTH]];   // o: a partir da face
const MEDIAN_PROFILE = [[-0.4, 0], [-0.32, 0.08], [-0.2, 0.33], [-0.09, 0.9], [0.09, 0.9], [0.2, 0.33], [0.32, 0.08], [0.4, 0]];

/** Mureta central: contínua do túnel até o retorno (os trevos passam por cima, nada a interrompe). */
const MEDIAN_RANGES = [[MEDIAN_START, MEDIAN_END]];
/** Sob o viaduto de um trevo (os postes do canteiro e os marcos ficam de fora). */
const underOverpass = s => JUNCTIONS.some(e => Math.abs(s - e.s) < 14);
/** Trecho com faixa auxiliar de um trevo (a mureta da ponte está mais para fora). */
const inAux = s => exitAuxWidth(s, -1) > 0 || exitAuxWidth(s, 1) > 0;
/** A mureta central existe em s? (ela para antes de cada rotatória; +0,7 m nas pontas: os amortecedores zebrados) */
const onMedian = s => MEDIAN_RANGES.some(([a, b]) => s > a - 0.7 && s < b + 0.7);
const GRASS_Y = ISLAND_TOP + 0.01;   // gramado da ilha do farol, logo acima do meio-fio

const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Rumo do eixo em s: reto nos primeiros 700 m e nos últimos 600 m; no meio, curvas longas (raio > 2 km). */
export function headingAt(s) {
  const w = smooth((s - 700) / 900) * (1 - smooth((s - (L - 1500)) / 900)), u = s - 700;
  return w * (0.22 * Math.sin(2 * Math.PI * u / 11000) + 0.07 * Math.sin(2 * Math.PI * u / 3700 + 0.6));
}
/** Muretas laterais: face interna a FACE do eixo, abrindo em funil até o largo diante do túnel. */
function outerFace(s, side = 1) {
  if (s < APRON) return Infinity;
  return FACE + (APRON_W - FACE) * (1 - smooth((s - APRON) / (FUNNEL_END - APRON))) + (side < 0 ? rightExtra(s) : leftExtra(s));   // faixas auxiliares dos trevos e do posto
}
/** Largura da faixa extra à direita (trevos das cidades e viadutos do posto). */
function rightExtra(s) {
  return exitAuxWidth(s, -1) + rightStrip(s - REST_S0);
}
/** Largura da faixa extra à esquerda (trevos das cidades e faixas do posto). */
function leftExtra(s) {
  return exitAuxWidth(s, 1) + leftStrip(s - REST_S0);
}

const _v = new Vector3(), _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _up = new Vector3(0, 1, 0);

/** Malha montada aos poucos (posições, UV e índices), por material. */
class Buf {
  constructor() { this.p = []; this.uv = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(x, y, z, u = 0, v = 0) { this.p.push(x, y, z); this.uv.push(u, v); return this.count - 1; }
  /** Triângulo com a face para cima, qualquer que seja a ordem dada. */
  upTri(a, b, c) {
    const P = this.p, ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
    uz * vx - ux * vz >= 0 ? this.i.push(a, b, c) : this.i.push(a, c, b);
  }
  /** Copia uma geometria-modelo transformada (caixas, cilindros); `rect` remapeia o UV para um pedaço da textura. */
  add(template, matrix, rect = null) {
    const pos = template.attributes.position, uv = template.attributes.uv, base = this.count;
    for (let k = 0; k < pos.count; k++) {
      _v.fromBufferAttribute(pos, k).applyMatrix4(matrix);
      this.p.push(_v.x, _v.y, _v.z);
      const u = uv ? uv.getX(k) : 0, v = uv ? uv.getY(k) : 0;
      rect ? this.uv.push(rect[0] + u * (rect[2] - rect[0]), rect[1] + v * (rect[3] - rect[1])) : this.uv.push(u, v);
    }
    const idx = template.index;
    if (idx) for (let k = 0; k < idx.count; k++) this.i.push(base + idx.getX(k));
    else for (let k = 0; k < pos.count; k++) this.i.push(base + k);
  }
  mesh(material, { up = false, cast = true } = {}) {
    if (!this.i.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i);
    if (up) {
      const n = new Float32Array(this.p.length);
      for (let k = 1; k < n.length; k += 3) n[k] = 1;
      g.setAttribute('normal', new Float32BufferAttribute(n, 3));
    } else g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new Mesh(g, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Perfil [o, y] puxado ao longo de um caminho [{x, z, nx, nz, u}] (o: deslocamento na direção (nx, nz)). */
function extrude(B, path, profile) {
  let v = 0;
  for (let j = 0; j < profile.length - 1; j++) {
    const [o0, y0] = profile[j], [o1, y1] = profile[j + 1], v1 = v + Math.hypot(o1 - o0, y1 - y0) / 4;
    let prev = -1;
    for (const q of path) {
      const a = B.vert(q.x + q.nx * o0, y0, q.z + q.nz * o0, q.u, v);
      B.vert(q.x + q.nx * o1, y1, q.z + q.nz * o1, q.u, v1);
      if (prev >= 0) B.i.push(prev, prev + 1, a, prev + 1, a + 1, a);
      prev = a;
    }
    v = v1;
  }
}

/** Matriz de um objeto em (x, y, z), girado para o rumo h, com escala (lado, altura, ao longo). */
function placed(x, y, z, h, sx, sy, sz) {
  return _m.compose(_v.set(x, y, z), _q.setFromAxisAngle(_up, h), _s.set(sx, sy, sz));
}

export class HighwayMap {
  /** Em etapas, no ritmo do pacer (ver Pacer.js). */
  static async create(_assets, config, _environment, pacer) {
    const map = new HighwayMap(config);
    try { await pacer.run(map.#build(), 'rodovia'); }
    catch (err) { map.dispose(); throw err; }
    return map;
  }

  constructor(config) {
    this.id = config.id;
    this.terrain = TerrainField.FLAT;            // sem relevo de DEM: os viadutos e morros das ilhas são geometria própria
    this.title = config.title || config.name;
    this.credit = config.attribution || '';
    this.welcome = 'Rodovia do Mar: Ilha do Drift no km 1,7 e Monte Aurora no fim, km 25';
    this.returnHint = 'volte para a rodovia';
    this.bodyClass = 'cidade';          // HUD da cidade: nome do lugar e, no lugar do tempo, o quilômetro
    this.fogFar = 1100;
    this.groundScale = 14;              // gramado do continente até a boca do túnel (o resto some no mar)
    this.half = 14000;
    // combustível: gasta como na cidade; não há posto na ponte, então o guincho leva ao posto de Salto
    this.usesFuel = true;
    this.reserveHint = 'Na reserva: o Posto Maré Alta fica no km 10, à esquerda da ponte';
    this.assetUrls = [];
    this.group = new Group();
    this.rects = [];                    // obstáculos retangulares (paredes e encostas do túnel)
    this.flora = new TreeField(this.group);   // árvores do continente, das ilhas e do posto
    this.lamps = new LampField();       // lâmpadas que iluminam os carros (CityLight.js)
    this.viewDistance = 700;
    this.#axis();
  }

  *#build() {
    yield;
    yield* this.#materials();

    // túnel de quatro faixas na encosta, de frente para a ponte; quem chega sai na faixa da direita
    const f0 = this.frame(0);
    this.tunnel = new Tunnel(this, {
      x: f0.x, z: f0.z, h: f0.h + Math.PI, width: 24, archHeight: 6, arrivalLane: -LANES[0], depth: TUBE_LENGTH,
      to: 'salto', name: 'Túnel do Mar', destination: 'Salto de Pirapora',
    });
    this.tunnels = [this.tunnel];
    this.tunnel.build();
    yield 'trechos';

    this.segments = [];
    for (let s0 = -72; s0 < RING_ENTRY; s0 = s0 < 0 ? SEG : s0 + SEG) {
      this.#buildSegment(s0, Math.min(s0 < 0 ? SEG : s0 + SEG, RING_ENTRY));
      yield;
    }
    this.ring = this.#buildRing();
    yield 'saidas';
    // as quatro saídas para as cidades (alças, ilhas e túneis)
    const kit = { hw: this, Buf, extrude, placed, PARAPET, mat: this.mat, FACE, ROAD, DECK, DECK_DEPTH, WATER, ROAD_Y, sign: (t, s) => this.#signMaterial(t, s) };
    this.exits = [];
    for (const def of EXITS) {
      const ex = new Exit(this, def, kit);
      this.exits.push(ex), this.tunnels.push(ex.tunnel);
      yield* ex.build();
      yield;
    }
    this.end = new EndTunnel(this, kit, RING_S, RING_EXIT - RING_S).build();   // depois do retorno: Túnel da Aurora (Monte Aurora)
    this.tunnels.push(this.end.tunnel);
    yield 'posto';
    this.rest = new RestComplex(this, kit);   // posto, restaurante, anéis e viadutos à esquerda da ponte (km 10)
    yield* this.rest.build();
    this.stations = this.rest.stations;
    yield 'ilha do drift';
    this.driftway = new DriftComplex(this, kit);   // Ilha do Drift: pista, arquibancadas e oficina (km 1,7, à direita da ida)
    yield* this.driftway.build();
    this.workshop = this.driftway.workshop;
    yield 'paisagem';
    this.land = this.#buildLand();
    yield;
    this.islands = this.#buildIslands();
    yield;
    this.#buildSea();
    yield 'arvores';
    yield* this.flora.buildSteps();
    weather(this.group);
    yield;
    freezeStatic(this.group);
    this.sea.near.matrixAutoUpdate = this.sea.near.matrixWorldAutoUpdate = true;   // acompanha a câmera
  }

  // ------------------------------------------------------------------ eixo
  #axis() {
    this.X = new Float64Array(N + 1);
    this.Z = new Float64Array(N + 1);
    this.H = new Float64Array(N + 1);
    this.Z[0] = START_Z;
    for (let i = 0; i <= N; i++) {
      this.H[i] = headingAt(i * STEP);
      if (i === N) break;
      const h = headingAt((i + 0.5) * STEP);
      this.X[i + 1] = this.X[i] + Math.sin(h) * STEP;
      this.Z[i + 1] = this.Z[i] + Math.cos(h) * STEP;
    }
    const c = this.world(RING_S, 0);
    this.ringCenter = { x: c.x, z: c.z };
    // pontas da mureta do anel, onde ela encontra as muretas da ponte (a abertura do retorno fica entre elas)
    this.ringPosts = [RING_ENTRY, RING_EXIT].flatMap(s => [-1, 1].map(side => ({ ...this.world(s, side * FACE) })));
  }

  #f = { x: 0, z: 0, h: 0 };
  /** Ponto do eixo em s (fora de [0, L] continua reto) e o rumo ali. */
  frame(s, out = this.#f) {
    if (s <= 0 || s >= L) {
      const i = s <= 0 ? 0 : N, d = s - i * STEP, h = this.H[i];
      out.x = this.X[i] + Math.sin(h) * d, out.z = this.Z[i] + Math.cos(h) * d, out.h = h;
      return out;
    }
    const k = s / STEP, i = Math.floor(k), t = k - i;
    out.x = this.X[i] + (this.X[i + 1] - this.X[i]) * t;
    out.z = this.Z[i] + (this.Z[i + 1] - this.Z[i]) * t;
    out.h = this.H[i] + (this.H[i + 1] - this.H[i]) * t;
    return out;
  }

  /** Ponto (s, l) da rodovia no mundo. */
  world(s, l, out = { x: 0, z: 0, h: 0 }) {
    const f = this.frame(s);
    out.x = f.x + l * Math.cos(f.h), out.z = f.z - l * Math.sin(f.h), out.h = f.h;
    return out;
  }

  #p = { s: 0, l: 0 };
  /** (x, z) no referencial da rodovia: s ao longo do eixo e l para a esquerda de quem vai para o retorno. */
  project(x, z, out = this.#p) {
    const X = this.X, Z = this.Z;
    let i;
    if (z <= Z[0]) i = 0;
    else if (z >= Z[N]) i = N - 1;
    else {
      let lo = 0, hi = N;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Z[m] <= z) lo = m; else hi = m; }
      i = Math.min(lo, N - 1);
    }
    let tx = 0, tz = 1, t = 0, len = STEP;
    for (let k = 0; k < 24; k++) {   // (longe do eixo, como na Ilha do Drift, são precisos mais passos)
      const dx = X[i + 1] - X[i], dz = Z[i + 1] - Z[i];
      len = Math.hypot(dx, dz), tx = dx / len, tz = dz / len;
      t = (x - X[i]) * tx + (z - Z[i]) * tz;
      if (t < 0 && i > 0) i--;
      else if (t > len && i < N - 1) i++;
      else break;
    }
    out.s = (i + t / len) * STEP;
    out.l = (x - X[i]) * tz - (z - Z[i]) * tx;
    return out;
  }

  // ------------------------------------------------------------------ materiais e texturas
  *#materials() {
    const ROAD_TEX_W = 1024;
    yield;
    const road = createCanvasTexture(ROAD_TEX_W, 512, (g, w, h) => {
      noiseFill(g, w, h, '#595754', 16000, 0.05);
      const X = l => (l + ROAD) / (2 * ROAD) * w;
      g.fillStyle = 'rgba(18,18,20,.07)';   // trilhas dos pneus, um pouco mais escuras
      for (const c of LANES) for (const o of [-0.85, 0.85]) g.fillRect(X(c + o - 0.35), 0, X(0.7) - X(0), h);
      const line = (l, color, dashed) => {
        const x0 = X(l - 0.075), x1 = X(l + 0.075);
        g.fillStyle = color;
        g.fillRect(x0, 0, x1 - x0, dashed ? h / 3 : h);   // tracejada: 4 m pintados a cada 12 m
      };
      for (const side of [-1, 1]) {
        line(side * (INNER + 0.08), '#e6b422', false);   // bordo junto ao canteiro (amarelo)
        line(side * (INNER + LANE), '#f2f2ee', true);    // divisão das faixas
        line(side * (EDGE - 0.08), '#f2f2ee', false);    // bordo do acostamento
      }
      line(-0.18, '#e6b422', false), line(0.18, '#e6b422', false);   // eixo duplo (só aparece sem a mureta, na saída do túnel)
    });
    yield;
    const plainAsphalt = createCanvasTexture(256, 256, (g, w, h) => noiseFill(g, w, h, '#595754', 4e3, 0.05));
    yield;
    const concrete = createCanvasTexture(256, 256, (g, w, h) => {
      noiseFill(g, w, h, '#b3b0a8', 6e3, 0.1);
      g.strokeStyle = 'rgba(0,0,0,.13)', g.lineWidth = 2;
      g.beginPath(), g.moveTo(0, 1), g.lineTo(w, 1), g.stroke();   // juntas a cada 4 m
    });
    yield;
    const stripes = createCanvasTexture(64, 64, (g, w, h) => {
      for (let k = -2; k < 6; k++) {
        g.fillStyle = k % 2 ? '#1c1c1c' : '#f2c31b';
        g.beginPath(), g.moveTo(k * 16, h), g.lineTo(k * 16 + 16, h), g.lineTo(k * 16 + 16 + h, 0), g.lineTo(k * 16 + h, 0), g.fill();
      }
    });
    yield;
    const pool = createCanvasTexture(128, 128, (g, w, h) => {
      const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      r.addColorStop(0, 'rgba(255,214,150,.9)'), r.addColorStop(0.45, 'rgba(255,196,120,.35)'), r.addColorStop(1, 'rgba(255,190,110,0)');
      g.fillStyle = r, g.fillRect(0, 0, w, h);
    });
    this.kmAtlas = createCanvasTexture(512, 512, (g) => {
      for (let k = 0; k <= 25; k++) {
        const x = (k % 4) * 128, y = Math.floor(k / 4) * 64;
        g.fillStyle = '#0b6a39', g.fillRect(x + 2, y + 2, 124, 60);
        g.strokeStyle = '#fff', g.lineWidth = 3, g.strokeRect(x + 7, y + 7, 114, 50);
        g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
        g.font = 'bold 19px system-ui,sans-serif', g.fillText('KM', x + 64, y + 21);
        g.font = 'bold 25px system-ui,sans-serif', g.fillText(String(k), x + 64, y + 43);
      }
    });
    const offset = (n, extra = {}) => ({ polygonOffset: true, polygonOffsetFactor: n, polygonOffsetUnits: n, ...extra });
    this.mat = {
      road: surface(new MeshStandardMaterial({ map: road, roughness: 0.93, ...offset(-2) }), 'asfalto', { wear: 0.36, key: 'pista', extra: LANE_WEAR }),
      ringRoad: surface(new MeshStandardMaterial({ map: plainAsphalt, roughness: 0.93, ...offset(-3) }), 'asfalto', { wear: 0.5 }),
      paint: surface(new MeshStandardMaterial({ color: 0xf0efe8, roughness: 0.75, ...offset(-4) }), 'pintura'),
      concrete: surface(new MeshStandardMaterial({ map: concrete, roughness: 0.94, side: DoubleSide }), 'desgaste', { wear: 1, key: 'ponte', extra: BRIDGE_WEAR }),
      metal: new MeshStandardMaterial({ color: 0x8e959c, metalness: 0.55, roughness: 0.45, side: DoubleSide }),
      cable: new MeshStandardMaterial({ color: 0xe4e7ea, metalness: 0.35, roughness: 0.4 }),
      stripes: new MeshStandardMaterial({ map: stripes, roughness: 0.6 }),
      lamp: new MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffd58a, emissiveIntensity: 0.15, roughness: 0.4 }),
      pool: lightPool(new MeshBasicMaterial({ map: pool, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.6, ...offset(-6) })),
      km: new MeshStandardMaterial({ map: this.kmAtlas, emissive: 0xffffff, emissiveMap: this.kmAtlas, emissiveIntensity: 0, roughness: 0.5 }),
      grass: surface(new MeshStandardMaterial({ roughness: 1 }), 'grama'),
      terrain: surface(new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 'morro'),
    };
    this.mat.pool.visible = false;   // poças de luz dos postes: só à noite
    this.signs = [];                 // materiais das placas (acendem um pouco à noite)
  }

  /** Placa verde com duas linhas de texto (pórticos e retorno). */
  #signMaterial(title, sub) {
    const tex = createCanvasTexture(512, 160, (g, w, h) => {
      g.fillStyle = '#0b6a39', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff', g.lineWidth = 5, g.strokeRect(9, 9, w - 18, h - 18);
      g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
      const fit = (text, size, y) => {
        do g.font = `bold ${size}px system-ui,sans-serif`; while (g.measureText(text).width > w - 50 && (size -= 2) > 12);
        g.fillText(text, w / 2, y);
      };
      fit(title, 54, 58), fit(sub, 38, 116);
    });
    const mat = new MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.5 });
    this.signs.push(mat);
    return mat;
  }

  /** Placa branca com o peixe e o anzol riscados: "Proibido pescar". */
  #noFishingMaterial() {
    const tex = createCanvasTexture(384, 486, (g, w, h) => {
      g.fillStyle = '#f7f7f3', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#c01818', g.lineWidth = 12, g.strokeRect(12, 12, w - 24, h - 24);
      const x = w / 2, y = 176;
      g.fillStyle = '#16181a', g.strokeStyle = '#16181a';
      g.beginPath(), g.ellipse(x - 8, y + 26, 66, 31, 0, 0, 7), g.fill();
      g.beginPath(), g.moveTo(x + 44, y + 26), g.lineTo(x + 92, y - 6), g.lineTo(x + 92, y + 58), g.fill();
      g.fillStyle = '#f7f7f3', g.beginPath(), g.arc(x - 46, y + 18, 6, 0, 7), g.fill();
      g.lineWidth = 8, g.beginPath(), g.moveTo(x - 82, y - 92), g.lineTo(x - 82, y + 14), g.arc(x - 68, y + 14, 14, Math.PI, 0, true), g.stroke();
      g.strokeStyle = '#c01818', g.lineWidth = 24, g.beginPath(), g.arc(x, y, 128, 0, 7), g.stroke();
      g.beginPath(), g.moveTo(x - 90, y - 90), g.lineTo(x + 90, y + 90), g.stroke();
      g.fillStyle = '#c01818', g.textAlign = 'center', g.textBaseline = 'middle', g.font = 'bold 62px system-ui,sans-serif';
      g.fillText('PROIBIDO', x, 362, w - 60), g.fillText('PESCAR', x, 428, w - 60);
    });
    const mat = new MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.5 });
    this.signs.push(mat);
    return mat;
  }

  // ------------------------------------------------------------------ trechos da ponte
  /** s de a até b, de 10 em 10 m (de 4 em 4 perto do túnel, onde as muretas fazem o funil), com as pontas. */
  #rows(a, b) {
    const out = [a];
    for (let s = a; ;) {
      const step = s < 130 ? 4 : STEP;
      s = (Math.floor(s / step + 1e-6) + 1) * step;
      if (s >= b - 0.5) break;
      out.push(s);
    }
    out.push(b);
    return out;
  }

  /** Caminho ao longo da rodovia a uma distância l(s) do eixo, com a normal apontando para `side` (±1 em l). */
  #path(rows, lOf, side) {
    return rows.map(s => {
      const f = this.frame(s), c = Math.cos(f.h), sn = Math.sin(f.h), l = lOf(s);
      return { x: f.x + l * c, z: f.z - l * sn, nx: side * c, nz: -side * sn, u: s / 4 };
    });
  }

  #buildSegment(s0, s1) {
    const group = new Group(), B = { road: new Buf(), concrete: new Buf(), metal: new Buf(), lamp: new Buf(), pool: new Buf(), km: new Buf(), cable: new Buf(), stripes: new Buf() };
    const box = this.box ??= new BoxGeometry(1, 1, 1), col = this.column ??= new CylinderGeometry(1, 1, 1, 14), wire = this.wire ??= new CylinderGeometry(1, 1, 1, 6, 1, true);
    const plate = this.plate ??= new PlaneGeometry(1, 1);
    const P = (s, l, out = {}) => this.world(s, l, out);

    // asfalto (com as faixas pintadas na textura); dentro do túnel ele vai de parede a parede
    let prev = -1;
    for (const s of this.#rows(s0, s1 >= RING_ENTRY ? s1 + 0.6 : s1)) {
      const w = s < 0 ? 12 : ROAD, u = w / ROAD / 2 + 0.5;
      const a = P(s, -w), b = P(s, w), ia = B.road.vert(a.x, ROAD_Y, a.z, 1 - u, s / 12), ib = B.road.vert(b.x, ROAD_Y, b.z, u, s / 12);
      if (prev >= 0) B.road.upTri(prev, ia, prev + 1), B.road.upTri(prev + 1, ia, ib);
      prev = ia;
    }

    // muretas laterais (funil perto do túnel), mureta central e fundo do tabuleiro
    const clip = (a, b) => (Math.max(s0, a) < Math.min(s1, b) ? this.#rows(Math.max(s0, a), Math.min(s1, b)) : null);
    let rows;
    for (const side of [-1, 1]) {   // a mureta é cortada nas pontas das faixas auxiliares (posto e trevos): de um lado da ponta ela está na largura da faixa
      const rest = side < 0 ? [REST_S0 + NOSE_A, REST_S0 + NOSE_B] : [REST_S0 + ACCEL_NOSE, REST_S0 + DECEL_NOSE];
      const cuts = [APRON, ...rest, ...exitNoses(side), RING_ENTRY].sort((a, b) => a - b);
      for (let k = 0; k < cuts.length - 1; k++) {
        rows = clip(cuts[k], cuts[k + 1]);
        if (!rows) continue;
        const first = rows[0], last = rows[rows.length - 1], c0 = cuts[k], c1 = cuts[k + 1];
        // na ponta vale a largura do lado de dentro do trecho
        const face = s => side * outerFace(s === first && s === c0 ? s + 1e-3 : s === last && s === c1 ? s - 1e-3 : s, side);
        extrude(B.concrete, this.#path(rows, face, side), PARAPET);
      }
    }
    if (s0 <= APRON && s1 > APRON) for (const side of [-1, 1]) {   // ponta das muretas no largo do túnel
      const p = P(APRON + 0.2, side * (APRON_W + 0.12));
      B.concrete.add(box, placed(p.x, 0.5, p.z, p.h, 0.62, 1.1, 0.5));
    }
    for (const [a, b] of MEDIAN_RANGES) {
      rows = clip(a, b);
      if (rows) extrude(B.concrete, this.#path(rows, () => 0, 1), MEDIAN_PROFILE);
    }
    rows = clip(SHORE_S - 25, RING_ENTRY);
    if (rows) extrude(B.concrete, this.#path(rows, () => 0, 1), [[-DECK, -DECK_DEPTH], [DECK, -DECK_DEPTH]]);
    for (const s of MEDIAN_RANGES.flat().filter(v => v !== MEDIAN_START && v !== MEDIAN_END).concat([MEDIAN_START, MEDIAN_END])) {     // amortecedores zebrados nas pontas da mureta central
      if (s < s0 || s >= s1) continue;
      const p = P(s, 0);
      B.stripes.add(box, placed(p.x, 0.5, p.z, p.h, 0.85, 1, 1.4));
    }
    if (s0 <= SHORE_S && s1 > SHORE_S) {             // encontro da ponte com a terra
      const p = P(SHORE_S + 2, 0);
      B.concrete.add(box, placed(p.x, -6.5, p.z, p.h, DECK * 2 + 1, 9, 2.5));
    }

    // pilares: travessa sob o tabuleiro e duas colunas até o fundo (no vão estaiado não há)
    for (let s = SHORE_S + 30; s < RING_ENTRY - 12; s += PIER_EVERY) {
      if (s < s0 || s >= s1 || (s > STAY_TOWERS[0] - 30 && s < STAY_TOWERS[1] + 30)) continue;
      const p = P(s, 0), top = -DECK_DEPTH - 1.3, bottom = WATER - 5;
      B.concrete.add(box, placed(p.x, -DECK_DEPTH - 0.65, p.z, p.h, DECK * 2 - 1.5, 1.3, 2.4));
      for (const l of [-6, 6]) {
        const q = P(s, l);
        B.concrete.add(col, placed(q.x, (top + bottom) / 2, q.z, p.h, 1.05, top - bottom, 1.05));
      }
    }

    // postes de dois braços no canteiro central, com as poças de luz no asfalto (à noite)
    for (let s = MEDIAN_START + 20; s < MEDIAN_END - 10; s += LAMP_EVERY) {
      if (s < s0 || s >= s1 || underOverpass(s)) continue;
      const p = P(s, 0);
      B.metal.add(box, placed(p.x, 0.9 + 5.1, p.z, p.h, 0.26, 10.2, 0.26));
      for (const side of [-1, 1]) {
        const arm = P(s, side * 2.3), head = P(s, side * 4.5);
        B.metal.add(box, placed(arm.x, 10.95, arm.z, p.h, 4.6, 0.16, 0.16));
        B.lamp.add(box, placed(head.x, 10.8, head.z, p.h, 1.1, 0.22, 0.5));
        this.lamps.add(head.x, 10.7, head.z, 36);
        const base = B.pool.count;
        for (const [dl, ds] of [[-6, -7.5], [6, -7.5], [-6, 7.5], [6, 7.5]]) {
          const c = P(s + ds, side * 5.2 + dl);
          B.pool.vert(c.x, ROAD_Y + 0.01, c.z, dl > 0 ? 1 : 0, ds > 0 ? 1 : 0);
        }
        B.pool.upTri(base, base + 1, base + 2), B.pool.upTri(base + 1, base + 3, base + 2);
      }
    }

    // marcos de quilômetro sobre as muretas, um para cada sentido (de frente para quem vem)
    for (let k = 1; k < 25; k++) {
      const s = k * 1000;
      if (s < s0 || s >= s1 || underOverpass(s) || inAux(s)) continue;
      const u = (k % 4) * 0.25, v = 1 - Math.floor(k / 4) * 0.125;
      const rect = [u + 2 / 512, v - 62 / 512, u + 126 / 512, v - 2 / 512];
      for (const side of [-1, 1]) {       // -1: ida (placa de frente para -s); +1: volta
        const p = P(s, side * 11.38), back = P(s - side * 0.03, side * 11.38), h = side < 0 ? p.h + Math.PI : p.h;
        B.metal.add(box, placed(p.x, 1.05 + 0.6, p.z, p.h, 0.07, 1.2, 0.07));
        B.metal.add(box, placed(back.x, 2.05, back.z, h, 0.95, 0.5, 0.02));
        const front = P(s + side * 0.02, side * 11.38);
        B.km.add(plate, placed(front.x, 2.05, front.z, h, 0.9, 0.45, 1), rect);
      }
    }

    // proibido pescar: a ponte não tem onde parar com segurança (e o mapa não tem waterAt: a ação não aparece)
    for (const s of NO_FISHING) {
      if (s < s0 || s >= s1 || underOverpass(s) || inAux(s)) continue;
      for (const side of [-1, 1]) {
        const p = P(s, side * 11.45), h = side < 0 ? p.h + Math.PI : p.h, f = P(s + side * 0.06, side * 11.45);
        B.metal.add(box, placed(p.x, 1.05 + 1.25, p.z, p.h, 0.09, 2.5, 0.09));
        B.metal.add(box, placed(p.x, 2.85, p.z, h, 1.56, 1.96, 0.05));
        const panel = new Mesh(new PlaneGeometry(1.5, 1.9), this.mat.noFishing ||= this.#noFishingMaterial());
        panel.position.set(f.x, 2.85, f.z), panel.rotation.y = h;
        group.add(panel);
      }
    }

    // pórticos com placas sobre as duas pistas
    for (const s of GANTRIES) {
      if (s < s0 || s >= s1) continue;
      const p = P(s, 0), toEnd = Math.round((L - s) / 1000), toTunnel = Math.max(1, Math.round(s / 1000));
      for (const side of [-1, 1]) {
        const q = P(s, side * 11.35);
        B.metal.add(box, placed(q.x, 1.05 + 3.3, q.z, p.h, 0.35, 6.6, 0.35));
      }
      B.metal.add(box, placed(p.x, 7.55, p.z, p.h, 23.2, 0.45, 0.45));
      const out = s < 1000 ? this.#signMaterial('RODOVIA DO MAR', `Monte Aurora ${toEnd} km`)
        : s > L - 2000 ? this.#signMaterial(`MONTE AURORA ${toEnd} km`, 'Túnel da Aurora  ·  Retorno') : this.#signMaterial(`MONTE AURORA ${toEnd} km`, 'Rodovia do Mar');
      const back = s < 1000 ? this.#signMaterial('TÚNEL DO MAR', 'Salto de Pirapora') : this.#signMaterial('SALTO DE PIRAPORA', `Túnel do Mar ${toTunnel} km`);
      for (const [side, mat] of [[-1, out], [1, back]]) {
        const c = P(s, side * 5), h = side < 0 ? p.h + Math.PI : p.h, f = P(s + side * 0.17, side * 5);
        B.metal.add(box, placed(c.x, 6.1, c.z, h, 7.5, 2.5, 0.3));
        const panel = new Mesh(new PlaneGeometry(7.2, 2.25), mat);
        panel.position.set(f.x, 6.1, f.z), panel.rotation.y = h;
        group.add(panel);
      }
    }

    // torres do trecho estaiado (pórtico em H fora do tabuleiro) e os cabos em leque
    for (const st of STAY_TOWERS) {
      if (st < s0 || st >= s1) continue;
      const p = P(st, 0);
      B.concrete.add(box, placed(p.x, WATER + 0.5, p.z, p.h, STAY_LEG * 2 + 8, 7, 11));
      for (const side of [-1, 1]) {
        const q = P(st, side * STAY_LEG);
        B.concrete.add(box, placed(q.x, (WATER - 2 + STAY_H) / 2, q.z, p.h, 2.4, STAY_H - WATER + 2, 3.4));
        for (let k = 0; k < 10; k++) {
          const top = P(st, side * STAY_LEG), y0 = STAY_H - 6 - k * 2.4;
          for (const dir of [-1, 1]) {
            const d = P(st + dir * (30 + (9 - k) * 26), side * 11.85);
            const a = _a.set(top.x, y0, top.z), b = _b.set(d.x, 0.7, d.z), len = a.distanceTo(b);
            _dir.subVectors(b, a).normalize();
            _m.compose(_v.addVectors(a, b).multiplyScalar(0.5), _q.setFromUnitVectors(_up, _dir), _s.set(0.11, len, 0.11));
            B.cable.add(wire, _m);
          }
        }
      }
      for (const y of [30, STAY_H - 3]) B.concrete.add(box, placed(p.x, y, p.z, p.h, STAY_LEG * 2 + 2.4, 2.6, 2.8));
    }

    for (const [name, opts] of [['road', { up: true, cast: false }], ['concrete'], ['metal'], ['lamp'], ['pool', { up: true, cast: false }], ['km'], ['cable'], ['stripes']]) {
      const mesh = B[name].mesh(this.mat[name], opts);
      if (mesh) group.add(mesh);
    }
    this.group.add(group);
    this.segments.push({ s0, s1, group });
  }

  // ------------------------------------------------------------------ retorno no fim da ponte
  #buildRing() {
    const group = new Group(), C = this.ringCenter, back = this.frame(L).h + Math.PI;
    const road = new Buf(), concrete = new Buf(), paint = new Buf(), grass = new Buf();
    const dir = a => [Math.sin(a), Math.cos(a)];
    // anel de asfalto (um pouco acima do fim da pista, para não brigar com ela) e as linhas de bordo
    const A = 96, radii = [RING.island, 20, 27, 34, RING.r];
    for (let k = 0; k <= A; k++) {
      const [sx, cz] = dir(k / A * Math.PI * 2);
      for (const r of radii) { const x = C.x + sx * r, z = C.z + cz * r; road.vert(x, ROAD_Y + 0.004, z, x / 8, z / 8); }
      for (const r of [RING.island + 0.6, RING.face - 0.7]) for (const o of [-0.075, 0.075]) paint.vert(C.x + sx * (r + o), ROAD_Y + 0.008, C.z + cz * (r + o));
      if (k) {
        const n = radii.length, a0 = (k - 1) * n, a1 = k * n;
        for (let j = 0; j < n - 1; j++) road.upTri(a0 + j, a1 + j, a0 + j + 1), road.upTri(a0 + j + 1, a1 + j, a1 + j + 1);
        for (let j = 0; j < 2; j++) { const b0 = (k - 1) * 4 + j * 2, b1 = k * 4 + j * 2; paint.upTri(b0, b1, b0 + 1), paint.upTri(b0 + 1, b1, b1 + 1); }
      }
    }
    // mureta do anel (aberta onde a pista chega e, do outro lado, onde ela segue para o Túnel da Aurora), meio-fio e gramado da ilha, fundo do tabuleiro
    const open = Math.asin(FACE / RING.face);
    for (const from of [0, Math.PI]) {
      const arc = [];
      for (let k = 0; k <= 45; k++) {
        const a = from + open + (Math.PI - 2 * open) * k / 45, [sx, cz] = dir(back + a);
        arc.push({ x: C.x + sx * RING.face, z: C.z + cz * RING.face, nx: sx, nz: cz, u: a * RING.face / 4 });
      }
      extrude(concrete, arc, PARAPET);
    }
    const circle = [];
    for (let k = 0; k <= 64; k++) { const a = k / 64 * Math.PI * 2, [sx, cz] = dir(a); circle.push({ x: C.x + sx * RING.island, z: C.z + cz * RING.island, nx: sx, nz: cz, u: a * RING.island / 4 }); }
    extrude(concrete, circle, [[0, 0], [0, ISLAND_TOP], [-0.3, ISLAND_TOP]]);   // meio-fio com altura de calçada
    const c0 = grass.vert(C.x, GRASS_Y, C.z), b0 = concrete.count;
    concrete.vert(C.x, -DECK_DEPTH, C.z);
    for (let k = 0; k <= 64; k++) {
      const [sx, cz] = dir(k / 64 * Math.PI * 2);
      grass.vert(C.x + sx * (RING.island - 0.3), GRASS_Y, C.z + cz * (RING.island - 0.3));
      concrete.vert(C.x + sx * (RING.face + 0.4), -DECK_DEPTH, C.z + cz * (RING.face + 0.4));
      if (k) grass.upTri(c0, c0 + k, c0 + k + 1), concrete.upTri(b0, b0 + k, b0 + k + 1);
    }
    const col = this.column;
    for (let k = 0; k < 6; k++) {
      const [sx, cz] = dir(back + Math.PI / 6 + k * Math.PI / 3);
      concrete.add(col, placed(C.x + sx * 26, (WATER - 5 - DECK_DEPTH) / 2, C.z + cz * 26, 0, 1.2, -DECK_DEPTH - WATER + 5, 1.2));
    }
    concrete.add(col, placed(C.x, (WATER - 5 - DECK_DEPTH) / 2, C.z, 0, 4, -DECK_DEPTH - WATER + 5, 4));
    for (const [b, mat, opts] of [[road, this.mat.ringRoad, { up: true, cast: false }], [paint, this.mat.paint, { up: true, cast: false }], [grass, this.mat.grass, { up: true, cast: false }], [concrete, this.mat.concrete]]) {
      const mesh = b.mesh(mat, opts);
      if (mesh) group.add(mesh);
    }

    // farol no meio da ilha
    const stripes = createCanvasTexture(64, 256, (g, w, h) => {
      for (let k = 0; k < 6; k++) g.fillStyle = k % 2 ? '#f4f1ea' : '#c8262b', g.fillRect(0, k * h / 6, w, h / 6);
    });
    const tower = new Mesh(new CylinderGeometry(1.6, 2.4, 22, 20), new MeshStandardMaterial({ map: stripes, roughness: 0.6 }));
    tower.position.set(C.x, GRASS_Y + 11, C.z);
    tower.castShadow = true;
    const gallery = new Mesh(new CylinderGeometry(2.5, 2.5, 0.35, 20), this.mat.metal);
    gallery.position.set(C.x, GRASS_Y + 22.2, C.z);
    this.lantern = new MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffd27a, emissiveIntensity: 0.3, roughness: 0.3 });
    const lantern = new Mesh(new CylinderGeometry(1.3, 1.3, 2.2, 16), this.lantern);
    lantern.position.set(C.x, GRASS_Y + 23.5, C.z);
    const roof = new Mesh(new ConeGeometry(1.9, 1.7, 16), new MeshStandardMaterial({ color: 0xa82024, roughness: 0.6 }));
    roof.position.set(C.x, GRASS_Y + 25.45, C.z);
    group.add(tower, gallery, lantern, roof);

    // placa do retorno na beira da ilha, de frente para quem chega
    const [bx, bz] = dir(back);
    const sign = new Mesh(new PlaneGeometry(6.4, 2), this.#signMaterial('↺  RETORNO', 'Salto de Pirapora 25 km'));
    sign.position.set(C.x + bx * (RING.island - 1.2), 3.2, C.z + bz * (RING.island - 1.2));
    sign.rotation.y = back;
    const board = new Mesh(new BoxGeometry(6.7, 2.3, 0.2), this.mat.metal);
    board.position.set(C.x + bx * (RING.island - 1.42), 3.2, C.z + bz * (RING.island - 1.42));
    board.rotation.y = back;
    group.add(sign, board);
    // sólidos da ilha (ela mesma é calçada): a base do farol e os dois postes da placa [ax, az, bx, bz, raio]
    this.ringSolids = [[C.x, C.z, C.x, C.z, 2.4]];
    for (const side of [-1, 1]) {
      const post = new Mesh(new BoxGeometry(0.16, 2.6, 0.16), this.mat.metal);
      post.position.set(C.x + bx * (RING.island - 1.55) + Math.cos(back) * side * 2.8, 1.6, C.z + bz * (RING.island - 1.55) - Math.sin(back) * side * 2.8);
      group.add(post);
      this.ringSolids.push([post.position.x, post.position.z, post.position.x, post.position.z, 0.1]);
    }
    this.group.add(group);
    return group;
  }

  // ------------------------------------------------------------------ terra firme, morros e ilhas
  /** Morro (ou ilha) em grade radial: altura de `base(x, z)` na borda até `peak` no meio, com cores pela altura e inclinação. */
  #mound(cx, cz, r, peak, rand, base, sand = false) {
    const rings = 10, sectors = 36, pos = [], colors = [], idx = [], c = new Color();
    const grass = new Color(0x4f7a37), dark = new Color(0x2f5226), rock = new Color(0x857d70), sandC = new Color(0xcdb98e);
    const heights = [];
    for (let k = 0; k <= rings; k++) {
      const f = (1 - (k / rings) ** 2) ** 2;
      for (let j = 0; j < (k ? sectors : 1); j++) {
        const a = j / sectors * Math.PI * 2 + (k % 2) * 0.05, rr = r * k / rings * (k && k < rings ? 0.9 + rand() * 0.2 : 1);
        const x = cx + Math.sin(a) * rr, z = cz + Math.cos(a) * rr, b = base(x, z);
        const y = b + (peak - b) * f + (k && k < rings ? (rand() - 0.5) * peak * 0.05 : 0);
        pos.push(x, y, z);
        heights.push(y);
      }
    }
    for (let v = 0; v < heights.length; v++) {
      const k = v ? Math.ceil(v / sectors) : 0, y = heights[v], inner = k > 1 ? heights[v - sectors] : heights[0];
      const steep = (inner - y) / (r / rings) > 0.85;
      if (sand && y < WATER + 1.6) c.copy(sandC).lerp(rock, rand() * 0.25);
      else c.copy(steep ? rock : grass).lerp(dark, rand() * 0.45);
      colors.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < sectors; j++) idx.push(0, 1 + j, 1 + (j + 1) % sectors);
    for (let k = 1; k < rings; k++) for (let j = 0; j < sectors; j++) {
      const a = 1 + (k - 1) * sectors + j, b = 1 + (k - 1) * sectors + (j + 1) % sectors, d = a + sectors, e = b + sectors;
      idx.push(a, d, b, b, d, e);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new Mesh(g, this.mat.terrain);
    mesh.receiveShadow = true;
    return mesh;
  }

  #buildLand() {
    const group = new Group(), rand = seededRandom(9031);
    // costão: da beira do gramado o terreno desce em rocha até o fundo do mar
    const rows = [[-30, -0.12, 0x56773d], [5, -0.12, 0x6d7a55], [12, -1.8, 0x7e776b], [22, -4.5, 0x6a6358], [34, WATER + 0.3, 0xa99a7a], [52, WATER - 5, 0x8a7d63]];
    const pos = [], colors = [], idx = [], c = new Color(), cols = [];
    for (let x = -3600; x <= 3600; x += 60) cols.push(x);
    for (const x of cols) for (let r = 0; r < rows.length; r++) {
      const [dz, y, hex] = rows[r], j = r > 1 && r < 5 ? 1 : 0;
      pos.push(x + (j ? (rand() - 0.5) * 30 : 0), y + (j ? (rand() - 0.5) * 1.6 : 0), SHORE_Z + dz + (j ? (rand() - 0.5) * 6 : 0));
      c.setHex(hex).multiplyScalar(0.85 + rand() * 0.3);
      colors.push(c.r, c.g, c.b);
    }
    const R = rows.length;
    for (let i = 0; i < cols.length - 1; i++) for (let r = 0; r < R - 1; r++) {
      const a = i * R + r, b = a + 1, d = a + R, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const coast = new Mesh(g, this.mat.terrain);
    coast.receiveShadow = true;
    group.add(coast);

    // morros do continente (os da beira descem até o mar)
    const coastBase = (x, z) => -1 + (WATER - 3 + 1) * smooth((z - (SHORE_Z - 20)) / 40);
    const hills = [[-430, START_Z - 40, 190, 60], [450, START_Z - 70, 200, 52], [-1150, START_Z + 30, 330, 85],
      [1250, START_Z - 20, 360, 95], [-2200, START_Z + 80, 450, 110], [2300, START_Z + 60, 480, 120], [-700, START_Z - 380, 300, 90], [800, START_Z - 420, 320, 100]];
    for (const [x, z, r, peak] of hills) group.add(this.#mound(x, z, r, peak, rand, coastBase));
    const hillHeight = (x, z) => {
      let y = 0;
      for (const [hx, hz, r, peak] of hills) {
        const d = Math.hypot(x - hx, z - hz);
        if (d < r) { const f = (1 - (d / r) ** 2) ** 2, b = coastBase(x, z); y = Math.max(y, b + (peak - b) * f); }
      }
      return y;
    };

    // mata no continente (fora da estrada e do morro do túnel)
    let n = 0;
    for (let tries = 0; n < LAND_TREES && tries < LAND_TREES * 6; tries++) {
      const x = (rand() - 0.5) * 2600, z = START_Z - 560 + rand() * (SHORE_Z - 30 - (START_Z - 560));
      if (Math.abs(x) < 48 || this.tunnel.blocks(x, z, 4)) continue;
      this.#plant(x, hillHeight(x, z) - 0.8, z, rand, group);
      n++;
    }
    this.group.add(group);
    return group;
  }

  /** Uma árvore da mata (some junto com `group`). */
  #plant(x, y, z, rand, group) {
    const v = rand(), t = rand(), k = 1.1 + rand() * 0.8;
    this.flora.add(v < 0.16 ? 'palm' : v < 0.5 ? 'tree' : v < 0.8 ? 'tall' : 'wide', x, y, z, k, t * 6.28, leafTint(t, v), k * (0.92 + 0.22 * t), group);
  }

  /** Ilhas espalhadas dos dois lados da ponte, a algumas centenas de metros. */
  #buildIslands() {
    const rand = seededRandom(5521), list = [];
    for (let k = 0; k < ISLANDS; k++) {
      const s = 1100 + k * (L - 2200) / ISLANDS + rand() * 700, side = k % 2 ? 1 : -1;
      const r = 50 + rand() * 170, peak = 6 + rand() * 50, d = DECK + 60 + r + rand() * 650;
      const p = this.world(s, side * d);
      if (this.exits.some(ex => Math.hypot(p.x - ex.tunnel.x, p.z - ex.tunnel.z) < 420 + r || Math.abs(s - ex.s) < 700 + r) || Math.abs(s - REST_S0) < 1100 + r) continue;   // longe dos trevos e das ilhas dos túneis
      const mesh = this.#mound(p.x, p.z, r, peak, rand, () => WATER - 3, true);
      const D = this.driftway;
      if (Math.hypot(p.x - D.center.x, p.z - D.center.z) < D.radius + r + 60) { mesh.geometry.dispose(); continue; }   // no lugar da Ilha do Drift (feita e descartada: o sorteio das outras não muda)
      this.group.add(mesh);
      // mata em cima (mesma curva de altura do morro), com um sorteio à parte
      const wild = seededRandom(700 + k), trees = Math.round(r * r / 260);
      for (let i = 0; i < trees; i++) {
        const a = wild() * Math.PI * 2, q = Math.sqrt(wild()) * 0.72, y = WATER - 3 + (peak - WATER + 3) * (1 - q * q) ** 2;
        if (y > WATER + 2.5) this.#plant(p.x + Math.sin(a) * q * r, y - 1.1, p.z + Math.cos(a) * q * r, wild, mesh);
      }
      list.push({ x: p.x, z: p.z, r, mesh });
    }
    return list;
  }

  #buildSea() {
    const far = new PlaneGeometry(36000, 32000, 12, 12);
    far.rotateX(-Math.PI / 2), far.translate(0, 0, SHORE_Z - 50 + 16000);
    this.sea = new SeaWater(() => SHORE_Z + 8, far, { level: WATER - SEA_Y, alwaysNear: true, amp: 0.55 });
    this.seaClip = this.sea.clip;   // o gramado do continente acaba na linha d'água
    this.group.add(this.sea.far, this.sea.near);
  }

  // ------------------------------------------------------------------ por quadro
  /** Rotas do trânsito (faixas da ponte, posto e entradas das cidades): montadas na primeira vez que o trânsito pede. */
  trafficRoutes() { return this.routes ??= buildHighwayRoutes(this); }

  updateLife(dt, game, focus) {
    this.rest?.updateLife(dt, game, focus);
    this.driftway?.updateLife(dt, game, focus);
  }

  updateView(camera, focus) {
    const cam = camera.position, s = this.project(cam.x, cam.z).s, reach = this.viewDistance + SEG / 2;
    for (const seg of this.segments) seg.group.visible = seg.s1 > s - reach && seg.s0 < s + reach;
    this.ring.visible = this.end.group.visible = s > L - reach - 100;
    for (const ex of this.exits) ex.update(s);
    this.rest.update(s);
    this.driftway.updateView(camera, s, this.viewDistance);
    this.land.visible = s < SHORE_S + reach + 2500;
    for (const isl of this.islands) isl.mesh.visible = Math.hypot(isl.x - cam.x, isl.z - cam.z) < this.viewDistance + isl.r + 200;
    this.sea.update(performance.now() / 1000, camera);
    this.flora.update(cam.x, cam.z);
    void focus;
  }

  setDetail({ viewDistance, lodDistance }) {
    if (lodDistance) this.flora.setDetail(lodDistance);
    if (viewDistance) this.viewDistance = viewDistance;
  }

  setNight(night) {
    this.mat.lamp.emissiveIntensity = night ? 3 : 0.15;
    this.mat.pool.visible = night;
    this.mat.km.emissiveIntensity = night ? 0.45 : 0;
    for (const m of this.signs) m.emissiveIntensity = night ? 0.45 : 0;
    this.lantern.emissiveIntensity = night ? 4 : 0.3;
    this.sea.setNight(night);
    this.rest.setNight(night);
    this.driftway.setNight(night);
    for (const t of this.tunnels) t.setNight(night);
  }

  // ------------------------------------------------------------------ túnel
  tunnelAt(state) {
    return this.tunnels.find(t => t.contains(state)) || null;
  }

  /** Quem chega por uma das cidades reaparece na pista de volta, em frente à saída; os demais, na boca do túnel. */
  tunnelArrival(from) {
    if (isArena(from)) return this.driftway.arrival;
    const ex = this.exits.find(e => e.id === from);
    if (from === this.end.id) return this.end.tunnel.arrival();
    return ex ? ex.arrival() : this.tunnel.arrival();
  }

  /** Largada dos desafios do Guru e o painel que leva às arenas (Ilha do Drift). */
  get startLine() { return this.driftway.startLine; }
  atTerminal(x, z) { return this.driftway.atTerminal(x, z); }

  addObstacle(o) {
    this.rects.push(o);
  }

  // ------------------------------------------------------------------ piso, colisões e limites
  #surface = { onRoad: false, height: 0, distance: 0 };

  #surfaceAt(x, z, out, y = 0) {
    const p = this.project(x, z);
    if (Math.abs(p.s - REST_S0) < 560 && this.rest.surface(x, z, y, out, p)) return out;   // plataforma do posto e viadutos
    for (const ex of this.exits) if (Math.abs(p.s - ex.s) < 260 && ex.surface(x, z, y, out)) return out;   // alças, viaduto e entroncamento do trevo
    if (Math.abs(p.s - this.driftway.s) < DRIFT_REACH && this.driftway.surface(x, z, y, out)) return out;   // Ilha do Drift
    let road;
    if (p.s > RING_EXIT - 1) {                        // trecho até o Túnel da Aurora
      out.onRoad = this.end.onRoad(p), out.height = ROAD_Y;
      return out;
    }
    if (p.s > RING_ENTRY - 2) {
      const d = Math.hypot(x - this.ringCenter.x, z - this.ringCenter.z);
      if (d < RING.island) return out.onRoad = false, out.height = ISLAND_TOP, out;   // ilha do farol
      road = (d <= RING.r && d >= RING.island) || (p.s <= RING_ENTRY + 0.5 && Math.abs(p.l) <= ROAD);
    } else {
      road = p.s >= -72 && Math.abs(p.l) <= ROAD;
      if (!road && p.s > APRON) {   // faixas auxiliares (trevos e posto)
        const extra = p.l < 0 ? rightExtra(p.s) : leftExtra(p.s);
        road = extra > 0.3 && Math.abs(p.l) <= FACE + extra - 0.15;
      }
    }
    out.onRoad = road;
    out.height = road || p.s > SHORE_S - 10 ? ROAD_Y : 0;   // fora do asfalto: gramado em terra, tabuleiro na ponte
    return out;
  }

  surfaceUnder(state, out) {
    out.distance = 0;
    return this.#surfaceAt(state.x, state.z, out, state.groundY ?? 0);
  }

  /** Altura do piso em (x, z); y (opcional) escolhe o andar quando há um viaduto por cima da pista. */
  surfaceHeight(x, z, y = 0) {
    return this.#surfaceAt(x, z, this.#surface, y).height;
  }

  isOnRoad(x, z) {
    return this.#surfaceAt(x, z, this.#surface).onRoad;
  }

  /** Normal do meio-fio das ilhas mais perto (até ~1,2 m dele), para a física das rodas e a suspensão. */
  curbNormal(x, z, out) {
    const p = this.project(x, z);
    for (const ex of this.exits) if (Math.abs(p.s - ex.s) < 260 && ex.curbNormal(x, z, out)) return true;
    if (Math.abs(p.s - this.driftway.s) < 260 && this.driftway.curbNormal(x, z, out)) return true;
    if (p.s > RING_ENTRY - 2) return circleCurbNormal(x, z, this.ringCenter.x, this.ringCenter.z, RING.island, CURB_REACH, out);
    if (Math.abs(p.s - REST_S0) < 560) return this.rest.curbNormal(x, z, out);
    return false;
  }

  forEachObstacleNear() {}

  /** Carro: a caixa dele (pelo ângulo com o eixo) contra as muretas; pessoa: um círculo. */
  collideVehicle(state, _surface, half) {
    this.#collide(state, d => Math.abs(CAR[0] * Math.cos(d)) + Math.abs(CAR[1] * Math.sin(d)), 1.05, half);
  }

  collideBody(body) {
    this.#collide(body, () => BODY_R, BODY_R);
  }

  #collide(body, extent, radius, half) {
    const p = this.project(body.x, body.z), s = p.s, l = p.l;
    if (Math.abs(s - REST_S0) < 560 && this.rest.collide(body, extent, radius, p, (b, nx, nz, d) => this.#pushDir(b, nx, nz, d))) return;   // em cima do viaduto ou na plataforma: valem as muretas do posto
    const onSide = l < -(FACE + 0.2);   // à direita da mureta: só pela alça de uma das saídas
    if (s < 200 || onSide || s > RING_EXIT) for (const o of this.rects) pushOutOfRect(body, o, radius);   // boca e encostas dos túneis
    for (const ex of this.exits) if (Math.abs(s - ex.s) < 260 && ex.collide(body, extent, this.#pushFn)) return;   // alças, viaduto e entroncamento do trevo
    if (Math.abs(s - this.driftway.s) < DRIFT_REACH && this.driftway.collide(body, extent, radius, this.#pushFn, half)) return;   // Ilha do Drift
    if (Math.abs(l) > FACE + 8 && s > 200 && !(s > RING_ENTRY && s < RING_EXIT)) return;   // longe da ponte e do anel do retorno (perto do túnel de uma cidade: só as encostas valem)
    if (s < RING_ENTRY) {
      const f = this.frame(s), ext = extent(body.h === undefined ? 0 : body.h - f.h), limL = outerFace(s) - ext, limR = outerFace(s, -1) - ext;
      if (l > limL) this.#push(body, f.h, l - limL, -1);
      else if (l < -limR) this.#push(body, f.h, -limR - l, 1);
      if (onMedian(s)) {   // (nas rotatórias ela acaba: entre os sentidos ficam os triângulos, que são calçadas)
        const m = MEDIAN - 0.08 + ext;
        if (Math.abs(l) < m) this.#push(body, f.h, m - Math.abs(l), l >= 0 ? 1 : -1);
      }
      if (s < RING_ENTRY - 3) return;
    }
    if (s > RING_EXIT) {                               // trecho até o Túnel da Aurora: as muretas dele
      const h = this.frame(s).h;
      return this.end.collide(p, extent(body.h === undefined ? 0 : body.h - h), (depth, side) => this.#push(body, h, depth, side));
    }
    // retorno: mureta do anel (menos a abertura por onde a ponte chega: lá quem segura são as da ponte),
    // as duas pontas dela e, na ilha do farol (que é calçada), o farol e os postes da placa
    const C = this.ringCenter, dx = body.x - C.x, dz = body.z - C.z, d = Math.hypot(dx, dz) || 1e-3, nx = dx / d, nz = dz / d;
    const r = body.h === undefined ? radius : extent(body.h - Math.atan2(nz, -nx));   // de lado para a mureta: meia largura
    const opening = Math.abs(l) < FACE;            // dos dois lados: a ponte e o trecho do Túnel da Aurora
    if (s >= RING_ENTRY && !opening && d > RING.face - r) this.#pushDir(body, -nx, -nz, d - (RING.face - r));
    for (const e of this.ringPosts) {
      const ex = body.x - e.x, ez = body.z - e.z, de = Math.hypot(ex, ez);
      if (de < radius && de > 1e-4) this.#pushDir(body, ex / de, ez / de, radius - de);
    }
    if (d < RING.island + 4) for (const c of this.ringSolids) pushCapsule(body, c[0], c[1], c[2], c[3], c[4], extent, this.#pushFn);
  }

  /** Empurra para o lado `side` (±1 em l) e tira a velocidade contra a mureta. */
  #push(body, h, depth, side) {
    this.#pushDir(body, side * Math.cos(h), -side * Math.sin(h), depth);
  }

  #pushFn = (b, nx, nz, d) => this.#pushDir(b, nx, nz, d);

  #pushDir(body, nx, nz, depth) {
    body.x += nx * depth;
    body.z += nz * depth;
    if (body.vx === undefined) return;
    const vn = body.vx * nx + body.vz * nz;
    if (vn >= 0) return;
    // tira a componente contra a mureta (com um pouco de rebote) e raspa a que corre ao longo dela
    const k = 0.985 - Math.min(0.3, -vn * 0.012);
    body.vx = (body.vx - 1.25 * vn * nx) * k;
    body.vz = (body.vz - 1.25 * vn * nz) * k;
    if (body.r) body.r *= 0.7;
  }

  limit() {}

  /** Fora da área jogável (só acontece se algo pular as muretas): a Boundary leva de volta. */
  isOutside(x, z) {
    const p = this.project(x, z);
    if (p.s < -80) return true;
    if (Math.abs(p.s - REST_S0) < 560 && this.rest.contains(p, x, z)) return false;   // plataforma e viadutos do posto
    if (p.s > RING_ENTRY - 1) {
      const d = Math.hypot(x - this.ringCenter.x, z - this.ringCenter.z);
      return d > RING.r + 1.5 && !this.end.contains(p) && !(p.s < RING_ENTRY + 1 && Math.abs(p.l) < DECK + 1);
    }
    if (this.exits.some(ex => Math.abs(p.s - ex.s) < 260 && ex.contains(x, z))) return false;   // alças, viaduto e entroncamento do trevo
    if (Math.abs(p.s - this.driftway.s) < DRIFT_REACH && this.driftway.contains(x, z)) return false;   // Ilha do Drift
    for (const ex of this.exits) {                      // o túnel da cidade (e o trecho até ele): sem isso, entrar nele seria "fim do mapa"
      const q = ex.tunnel.local(x, z);
      if (q.d > -60 && q.d < 100 && Math.abs(q.l) < ex.tunnel.W / 2 + 6) return false;
    }
    return Math.abs(p.l) > (p.s < APRON ? APRON_W + 2 : outerFace(p.s, p.l < 0 ? -1 : 1) + 1.5);
  }

  /**
   * Largada: saindo do túnel, na faixa da direita. "Voltar à pista": a faixa mais perto, na pista do
   * sentido em que o carro estava virado.
   */
  spawn(state, nearCurrent) {
    if (!nearCurrent) {
      const p = this.world(20, LANES[0]);
      state.x = p.x, state.z = p.z, state.h = p.h;
      return;
    }
    if (this.driftway.inside(state.x, state.z, 2)) return this.driftway.respawn(state);   // na Ilha do Drift: a pista ou a avenida dela
    const q = this.project(state.x, state.z), s = Math.min(Math.max(q.s, 40), RING_ENTRY - 40), l0 = q.l;
    const h = this.frame(s).h, forward = Math.cos(state.h - h) >= 0;
    const lanes = forward ? [LANES[0], LANES[1]] : [LANES[2], LANES[3]];
    const p = this.world(s, Math.abs(l0 - lanes[0]) < Math.abs(l0 - lanes[1]) ? lanes[0] : lanes[1]);
    state.x = p.x, state.z = p.z, state.h = forward ? h : h + Math.PI;
  }

  updateProgress() {}
  shiftTimers() {}
  resetLaps() {}

  /** No lugar do tempo de volta: o quilômetro em que o jogador está. */
  timerText(_now, focus) {
    if (this.driftway.inside(focus.x, focus.z)) return this.driftway.placeName(focus);
    const km = Math.min(Math.max(this.project(focus.x, focus.z).s, 0), L) / 1000;
    const text = 'Rodovia do Mar · km ' + km.toFixed(1).replace('.', ',');
    return text;
  }

  // ------------------------------------------------------------------ minimapa
  #mini = { x: 0, z: 0, s: 1, out: [0, 0], fn: null };
  #miniW = { x: 0, z: 0, h: 0 };

  /** Minimapa circular girando com o jogador (~520 m de diâmetro): mar, terra firme, ponte, retorno e túnel. */
  drawMinimap(g, canvas, focus, remote) {
    const W = canvas.width, sc = W / 520, mp = this.#mini;
    mp.x = focus.x, mp.z = focus.z, mp.s = sc;
    mp.fn ||= (x, z) => (mp.out[0] = (x - mp.x) * mp.s, mp.out[1] = (z - mp.z) * mp.s, mp.out);
    const P = mp.fn;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(), g.arc(W / 2, W / 2, W / 2 - 2, 0, 7), g.clip();
    g.translate(W / 2, W / 2);
    g.rotate(-Math.PI / 2 - Math.atan2(Math.cos(focus.h), Math.sin(focus.h)));
    g.fillStyle = 'rgba(20,70,104,.78)', g.fillRect(-W * 2, -W * 2, W * 4, W * 4);
    if (focus.z < SHORE_Z + 500) {
      const [x0, y0] = P(-4000, SHORE_Z - 4000), x1 = (4000 - mp.x) * sc, y1 = (SHORE_Z - mp.z) * sc;
      g.fillStyle = 'rgba(46,80,40,.9)', g.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    g.fillStyle = 'rgba(214,196,150,.85)';
    for (const isl of this.islands) {
      if (Math.hypot(isl.x - focus.x, isl.z - focus.z) > 300 + isl.r) continue;
      const [x, y] = P(isl.x, isl.z);
      g.beginPath(), g.arc(x, y, isl.r * sc * 0.8, 0, 7), g.fill();
    }
    const s0 = this.project(focus.x, focus.z).s, a = Math.max(-70, s0 - 420), b = Math.min(RING_ENTRY, s0 + 420);
    if (a < b) {
      const w = this.#miniW, line = (l) => {
        g.beginPath();
        for (let s = a; ; s = Math.min(s + 10, b)) {
          const p = this.world(s, l, w), [x, y] = P(p.x, p.z);
          s === a ? g.moveTo(x, y) : g.lineTo(x, y);
          if (s >= b) break;
        }
        g.stroke();
      };
      g.lineJoin = 'round', g.lineCap = 'butt';
      g.strokeStyle = '#d7dadf', g.lineWidth = Math.max(4, DECK * 2 * sc), line(0);
      g.strokeStyle = '#ffd84a', g.lineWidth = Math.max(1, 0.9 * sc), line(0);
    }
    if (Math.abs(s0 - REST_S0) < 760) drawStationMap(this.rest, g, P, sc);
    for (const ex of this.exits) {
      if (Math.abs(s0 - ex.s) > 900) continue;
      g.strokeStyle = '#d7dadf', ex.drawMap(g, P, Math.max(3, 9.4 * sc));
      ex.tunnel.drawMapTop(g, P, sc / 4);
    }
    if (Math.abs(s0 - this.driftway.s) < 1100) this.driftway.drawMap(g, P, sc);
    if (s0 > L - 500) {
      const [x, y] = P(this.ringCenter.x, this.ringCenter.z);
      g.fillStyle = '#d7dadf', g.beginPath(), g.arc(x, y, RING.r * sc, 0, 7), g.fill();
      g.fillStyle = '#3f7a3a', g.beginPath(), g.arc(x, y, RING.island * sc, 0, 7), g.fill();
    }
    if (s0 > L - 700) {
      g.strokeStyle = '#d7dadf', g.lineWidth = Math.max(4, DECK * 2 * sc), this.end.drawMap(g, P);
      this.end.tunnel.drawMapTop(g, P, sc / 4);
    }
    if (s0 < 600) this.tunnel.drawMapTop(g, P, sc / 4);
    drawPlayers(g, remote, P, { size: 7, radius: W / 2 - 8 });
    g.restore();
    g.fillStyle = '#ff4d3a';
    g.beginPath(), g.moveTo(W / 2, W / 2 - 8), g.lineTo(W / 2 + 5.5, W / 2 + 6), g.lineTo(W / 2 - 5.5, W / 2 + 6), g.closePath(), g.fill();
  }

  // ------------------------------------------------------------------ mapa em tela cheia (tecla M)
  fullMapBackground = '#173f5c';      // o mar (a GpsMap pinta o fundo antes de chamar drawFullMap)
  fullMapMinScale = 0.012;            // px por metro: dá para ver a ponte inteira

  /** Texto do topo do mapa (sem GPS: aqui só há uma estrada). */
  fullMapInfo(focus) {
    return (this.driftway.inside(focus.x, focus.z) ? 'Você está na ' : 'Você está no ') + this.timerText(0, focus).replace('Rodovia do Mar · ', '') +
      ' · arraste para mover · roda do mouse ou pinça para zoom · M ou Esc fecha';
  }

  /** Vista inicial do mapa: a ponte inteira, do túnel ao retorno. */
  fullMapView(W, H) {
    let x0 = Infinity, x1 = -Infinity, z0 = START_Z - 150, z1 = this.ringCenter.z + END.mouth + 200;
    for (let i = 0; i <= N; i += 10) x0 = Math.min(x0, this.X[i]), x1 = Math.max(x1, this.X[i]);
    x0 -= 300, x1 += 300;
    const s = Math.min(W * 0.85 / (x1 - x0), (H - 150) / (z1 - z0));
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, s: Math.max(this.fullMapMinScale, s) };
  }

  /** Mapa em tela cheia: continente, ilhas, a ponte com os quilômetros, o túnel, o retorno e os jogadores. */
  drawFullMap(g, project, scale, focus, remote) {
    const out = [0, 0], P = (x, z) => project(x, z, out), w = this.#miniW;
    const at = (s, l = 0) => { const p = this.world(s, l, w); return [...P(p.x, p.z)]; };
    g.save();
    g.lineCap = g.lineJoin = 'round';
    // continente (z menor que a linha d'água fica para cima na tela) e ilhas
    const yShore = P(0, SHORE_Z)[1];
    g.fillStyle = '#2e5028';
    g.fillRect(-5e4, yShore - 5e4, 1e5, 5e4);
    for (const isl of this.islands) {
      const [x, y] = P(isl.x, isl.z), r = Math.max(1.5, isl.r * 0.8 * scale);
      g.fillStyle = '#d6c496', g.beginPath(), g.arc(x, y, r, 0, 7), g.fill();
      if (r > 4) g.fillStyle = '#4f7d3f', g.beginPath(), g.arc(x, y, r * 0.6, 0, 7), g.fill();
    }
    // a ponte: contorno escuro, tabuleiro claro e, de perto, a mureta central amarela
    const step = scale < 0.1 ? 100 : scale < 1 ? 20 : 10;
    const line = () => {
      g.beginPath();
      for (let s = -60; ; s = Math.min(s + step, RING_ENTRY)) {
        const [x, y] = at(s);
        s === -60 ? g.moveTo(x, y) : g.lineTo(x, y);
        if (s >= RING_ENTRY) break;
      }
      g.stroke();
    };
    const deckW = Math.max(3, DECK * 2 * scale);
    g.strokeStyle = '#0c2436', g.lineWidth = deckW + 3, line();
    g.strokeStyle = '#e3e5e8', g.lineWidth = deckW, line();
    if (deckW > 8) g.strokeStyle = '#ffd84a', g.lineWidth = Math.max(1, 0.9 * scale), line();
    // trecho final e o Túnel da Aurora
    g.strokeStyle = '#0c2436', g.lineWidth = deckW + 3, this.end.drawMap(g, P);
    g.strokeStyle = '#e3e5e8', g.lineWidth = deckW, this.end.drawMap(g, P);
    // retorno com a ilha do farol
    const [rx, ry] = P(this.ringCenter.x, this.ringCenter.z), rr = Math.max(4, RING.r * scale);
    g.fillStyle = '#0c2436', g.beginPath(), g.arc(rx, ry, rr + 1.5, 0, 7), g.fill();
    g.fillStyle = '#e3e5e8', g.beginPath(), g.arc(rx, ry, rr, 0, 7), g.fill();
    if (RING.island * scale > 2) g.fillStyle = '#4f7d3f', g.beginPath(), g.arc(rx, ry, RING.island * scale, 0, 7), g.fill();
    // torres do trecho estaiado
    for (const s of STAY_TOWERS) {
      const a = at(s, -DECK - 1), b = at(s, DECK + 1);
      g.strokeStyle = '#5b636b', g.lineWidth = Math.max(2, 3 * scale), g.beginPath(), g.moveTo(...a), g.lineTo(...b), g.stroke();
    }
    this.tunnel.drawMapTop(g, (x, z) => [...P(x, z)], scale);
    this.end.tunnel.drawMapTop(g, (x, z) => [...P(x, z)], scale);
    drawStationMap(this.rest, g, P, scale, { labels: true });   // Posto Maré Alta
    for (const ex of this.exits) {
      g.strokeStyle = '#0c2436', ex.drawMap(g, P, Math.max(3, 9.4 * scale) + 3);
      g.strokeStyle = '#e3e5e8', ex.drawMap(g, P, Math.max(3, 9.4 * scale));
      ex.tunnel.drawMapTop(g, (x, z) => [...P(x, z)], scale);
    }
    this.driftway.drawMap(g, (x, z) => [...P(x, z)], scale, { labels: true });
    // quilômetros e nomes, do lado direito da ponte
    g.font = '600 12px system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.lineWidth = 3, g.strokeStyle = 'rgba(8,20,30,.85)';
    const label = (text, s, color = '#fff', dx = 0) => {
      const [x, y] = at(s);
      g.fillStyle = color;
      g.strokeText(text, x + deckW / 2 + 8 + dx, y), g.fillText(text, x + deckW / 2 + 8 + dx, y);
    };
    const kmStep = scale < 0.03 ? 5 : scale < 0.08 ? 2 : 1;
    for (let k = kmStep; k < 25; k += kmStep) {
      const [x, y] = at(k * 1000);
      g.fillStyle = '#fff', g.beginPath(), g.arc(x, y, 2.5, 0, 7), g.fill();
      label('km ' + k, k * 1000, '#dfe7ee');
    }
    g.font = '700 13px system-ui, sans-serif';
    label('Túnel do Mar → Salto de Pirapora', 0, '#ffd84a', 6);
    for (const ex of this.exits) {
      const q = ex.tunnel, [x, y] = P(q.x, q.z);
      g.fillStyle = '#ffd84a';
      g.strokeText(ex.name, x + 12, y), g.fillText(ex.name, x + 12, y);
    }
    this.driftway.drawLabel(g, P, scale);
    label('Ponte estaiada', (STAY_TOWERS[0] + STAY_TOWERS[1]) / 2, '#ffffff', 40);
    label('Retorno (farol) · km 25', RING_S - 14 / scale, '#ffd84a', rr - deckW / 2);
    label('Túnel da Aurora → Monte Aurora', RING_S + END.mouth + 8 / scale, '#ffd84a', 6);
    g.restore();
    drawPlayers(g, remote, P, { size: 10, labels: true });
    const [cx, cy] = P(focus.x, focus.z), fx = Math.sin(focus.h), fz = Math.cos(focus.h);
    g.fillStyle = '#ff4d3a', g.strokeStyle = '#fff', g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx + fx * 11, cy + fz * 11), g.lineTo(cx - fx * 7 + fz * 7, cy - fz * 7 - fx * 7), g.lineTo(cx - fx * 3, cy - fz * 3), g.lineTo(cx - fx * 7 - fz * 7, cy - fz * 7 + fx * 7);
    g.closePath(), g.fill(), g.stroke();
  }

  /** Guardado fora da cena: os refletores da Ilha não podem iluminar os carros de outro mapa. */
  sleep() { this.driftway?.setCarLight(false); }
  wake() { this.driftway?.setCarLight(true); }

  /** Em etapas: o que a câmera na chegada vai precisar. */
  *settle(camera, focus) {
    this.updateView(camera, focus);
    yield;
  }

  dispose() {
    this.rest?.dispose();
    this.driftway?.dispose();
    for (const geo of [this.box, this.column, this.wire, this.plate]) geo?.dispose();
    disposeObject3D(this.group);
    this.segments = this.islands = [];
  }
}

const _a = new Vector3(), _b = new Vector3(), _dir = new Vector3();

/** Círculo contra retângulo girado [x, z, cos, sin, meia largura, meia profundidade] (o mesmo teste da cidade). */
function pushOutOfRect(body, o, R) {
  const dx = body.x - o[0], dz = body.z - o[1], lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
  if (Math.abs(lx) > o[4] + R || Math.abs(lz) > o[5] + R) return;
  const cx = Math.max(-o[4], Math.min(o[4], lx)), cz = Math.max(-o[5], Math.min(o[5], lz));
  let ex = lx - cx, ez = lz - cz, pen;
  const dd = Math.hypot(ex, ez);
  if (dd > 1e-4) {
    if (dd >= R) return;
    ex /= dd, ez /= dd, pen = R - dd;
  } else {
    const px = o[4] - Math.abs(lx), pz = o[5] - Math.abs(lz);
    if (px < pz) ex = Math.sign(lx) || 1, ez = 0, pen = px + R;
    else ex = 0, ez = Math.sign(lz) || 1, pen = pz + R;
  }
  const nx = ex * o[2] - ez * o[3], nz = ex * o[3] + ez * o[2];
  body.x += nx * pen;
  body.z += nz * pen;
  if (body.vx === undefined) return;
  const vn = body.vx * nx + body.vz * nz;
  if (vn < 0) body.vx = (body.vx - 1.3 * vn * nx) * 0.8, body.vz = (body.vz - 1.3 * vn * nz) * 0.8, body.r && (body.r *= 0.6);
}
