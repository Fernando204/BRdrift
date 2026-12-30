import {
  Group, Mesh, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, BoxGeometry, CylinderGeometry, PlaneGeometry, Color,
} from 'three';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { surface } from '../../surfaces.js';
import { seededRandom } from '../../../utils/MathUtils.js';
import {
  S0, PLATFORM, FACE, F_WIDTH, STRIP_CENTER, AVENUE_B, RING, ROAD_W, VIA_W, DECEL, ACCEL, leftStrip, rightStrip, RIGHT_TAPER, NOSE_A, NOSE_B,
  buildViaductA, mirrorReverse, stationIn, CAR_LOT, CAR_ROWS, TRUCK_LOT, carStalls, truckStalls, RESTAURANT, SHOP, CANOPY,
} from './RestLayout.js';
import { Mapper, put, ribbon, stripe, fan, annulus, segDist } from './RestKit.js';
import { ISLAND_TOP, CURB_REACH, circleCurbNormal, curbBand } from './Islands.js';
import { buildBuildings } from './RestBuildings.js';
import { HighwayStations } from './RestStations.js';
import { RestCrowd } from './RestCrowd.js';

/**
 * Complexo "Maré Alta" (ver RestLayout.js): aterro à esquerda da ponte, ruas, dois anéis, dois viadutos, posto, loja,
 * restaurante e estacionamentos. Este arquivo monta o chão (aterro, asfalto, faixas), os viadutos A e B e responde às
 * perguntas de física (altura do piso, "estou na pista?", colisões) para o HighwayMap.
 */
const ASPHALT_Y = 0.05, PAINT_Y = 0.058, SLAB_Y = 0.03, PAINT2_Y = 0.062;
const PARAPET_Y = [[-0.15, 0], [-0.05, 0.08], [0.1, 0.33], [0.25, 1.05], [0.4, 1.05], [0.4, -1.0]];   // como o da ponte, mas fininho por baixo
const CAR = [0.95, 2.25];
const BRIDGE_PARAPET = 1.0;   // laje do viaduto acima disso (m): já passa do topo da mureta da ponte (1,05 m)
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class RestComplex {
  constructor(hw, kit) {
    this.hw = hw, this.kit = kit;
    this.M = new Mapper(hw);
    this.group = new Group();
    this.group.name = 'Posto Maré Alta';
    this.walls = [];       // segmentos de mureta [x0, z0, x1, z1, y, meia espessura]
    this.rects = [];       // prédios e ilhas [x, z, cos, sin, hs, hl]
    this.circles = [];     // colunas e árvores [x, z, r] (as ilhas dos anéis são calçadas: ver surface)
    this.vias = [];        // viadutos: pontos {x, z, h, y, a, b, d}
    this.nights = [];      // materiais que acendem à noite [{ mat, day, night }]
    this.signs = [];
    this.stations = null;
    this.nA = 0;
    const A = buildViaductA(), B = mirrorReverse(A);
    this.viaA = A, this.viaB = B;
    this.noseA = A.pts[0].a, this.noseB = B.pts[B.pts.length - 1].a;   // pontas da separação (a)
  }

  /** Em etapas (o mapa chama logo depois de criar). */
  *build() {
    this.#materials();
    yield;
    yield* this.#build();
    this.stations = new HighwayStations(this);
    this.crowd = new RestCrowd(this);
    if (this.totemTex) this.stations.totemTextures.push(this.totemTex);
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    const hw = this.hw, std = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    const offset = (n, extra = {}) => ({ polygonOffset: true, polygonOffsetFactor: n, polygonOffsetUnits: n, ...extra });
    const pavers = createCanvasTexture(256, 256, (g, w, h) => {
      noiseFill(g, w, h, '#b9b6ad', 5000, 0.08);
      g.strokeStyle = 'rgba(70,66,58,.35)', g.lineWidth = 2;
      for (let i = 0; i <= 8; i++) g.beginPath(), g.moveTo(i * w / 8, 0), g.lineTo(i * w / 8, h), g.moveTo(0, i * h / 8), g.lineTo(w, i * h / 8), g.stroke();
    });
    this.mat = {
      asphalt: hw.mat.ringRoad,
      plaza: surface(new MeshStandardMaterial({ map: pavers, roughness: 0.94, ...offset(-1) }), 'piso'),
      paint: hw.mat.paint,
      yellow: surface(new MeshStandardMaterial({ color: 0xe6b422, roughness: 0.75, ...offset(-5) }), 'pintura'),
      red: surface(new MeshStandardMaterial({ color: 0xc23a2c, roughness: 0.75, ...offset(-5) }), 'pintura'),
      concrete: hw.mat.concrete,
      metal: hw.mat.metal,
      lamp: hw.mat.lamp,
      pool: hw.mat.pool,
      grass: surface(new MeshStandardMaterial({ roughness: 1, ...offset(-2) }), 'grama'),
      curb: std(0xc9c6bd, { roughness: 0.9 }),
      terrain: hw.mat.terrain,
      stripes: hw.mat.stripes,
    };
  }

  // ------------------------------------------------------------------ construção
  *#build() {
    const { Buf } = this.kit;
    const names = ['asphalt', 'plaza', 'paint', 'yellow', 'red', 'curb', 'grass', 'concrete', 'metal', 'lamp', 'pool', 'stripes'];
    this.B = Object.fromEntries(names.map(n => [n, new Buf()]));
    this.box = new BoxGeometry(1, 1, 1);
    this.cyl = new CylinderGeometry(1, 1, 1, 14);
    this.plane = new PlaneGeometry(1, 1);

    this.#platform();
    yield;
    this.#roads();
    yield;
    this.#viaducts();
    yield;
    this.#signage();
    yield;
    yield* buildBuildings(this);
    yield;

    const opts = { asphalt: { up: true, cast: false }, plaza: { up: true, cast: false }, paint: { up: true, cast: false }, yellow: { up: true, cast: false }, red: { up: true, cast: false },
      grass: { up: true, cast: false }, pool: { up: true, cast: false }, curb: {}, concrete: {}, metal: {}, lamp: {}, stripes: {} };
    for (const [name, b] of Object.entries(this.B)) {
      if (!this.mat[name]) continue;
      const mesh = b.mesh(this.mat[name], opts[name]);
      if (mesh) this.group.add(mesh);
    }
    for (const e of this.extra) {
      const mesh = e.buf.mesh(e.material, e.opts);
      if (mesh) this.group.add(mesh);
    }
    this.hw.group.add(this.group);
  }

  /** Atalho: caminho (a, b)[] -> mundo. */
  P(list) { return this.M.path(list); }

  /** Linha reta em (a, b) amostrada de `step` em `step`. */
  line(a0, b0, a1, b1, step = 6) {
    const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / step)), out = [];
    for (let i = 0; i <= n; i++) out.push({ a: a0 + (a1 - a0) * i / n, b: b0 + (b1 - b0) * i / n });
    return out;
  }

  // ------------------------------------------------------------------ aterro
  #platform() {
    const { M, B } = this, { a0, a1, b0, b1 } = PLATFORM;
    // piso: faixa do mesmo comprimento da plataforma, acompanhando a curva da ponte
    const mid = this.line(a0, (b0 + b1) / 2, a1, (b0 + b1) / 2, 20);
    ribbon(B.plaza, M.path(mid), (b1 - b0) / 2, SLAB_Y, {});
    // encosta de pedra em volta (oeste, norte e leste), do piso até o fundo do mar
    const rand = seededRandom(7711), pos = [], colors = [], idx = [], c = new Color();
    const rock = new Color(0x8a857a), dark = new Color(0x5e5a52), sand = new Color(0xc9b88a);
    const ring = [];   // pontos do contorno [a, b, na, nb]
    for (let b = FACE + 0.4; b < b1; b += 14) ring.push([a0, b, -1, 0]);
    for (let a = a0; a < a1; a += 14) ring.push([a, b1, 0, 1]);
    for (let b = b1; b > FACE + 0.4; b -= 14) ring.push([a1, b, 1, 0]);
    ring.push([a1, FACE + 0.4, 1, 0]);
    const tmp = { x: 0, z: 0 }, side = M.left(0);
    void side;
    ring.forEach(([a, b, na, nb], i) => {
      const f = M.left(a), fw = { x: Math.sin(M.heading(a)), z: Math.cos(M.heading(a)) };   // direções de +b e +a no mundo
      const nx = f.x * nb + fw.x * na, nz = f.z * nb + fw.z * na;
      const base = M.xz(a, b, tmp), bx = base.x, bz = base.z;
      const rows = [[0, -0.2, rock], [9, -4.2, dark], [22, -11.5, sand]];
      for (const [out, y, col] of rows) {
        pos.push(bx + nx * (out + (out ? (rand() - 0.5) * 3 : 0)), y, bz + nz * (out + (out ? (rand() - 0.5) * 3 : 0)));
        c.copy(col).lerp(dark, 0.15 + rand() * 0.35), colors.push(c.r, c.g, c.b);
      }
      void i;
    });
    for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < 2; k++) {
      const a = i * 3 + k, b = (i + 1) * 3 + k, d = i * 3 + k + 1, e = (i + 1) * 3 + k + 1;
      idx.push(a, d, b, b, d, e);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(colors, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const skirt = new Mesh(g, surface(new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: 2 }), 'morro'));
    skirt.receiveShadow = true;
    this.group.add(skirt);

    // muretas e guarda-corpos do contorno (colisão): oeste, norte e leste
    const edge = (aa0, bb0, aa1, bb1) => this.#wall(this.line(aa0, bb0, aa1, bb1, 25), 0, 0.3);
    edge(a0, b0 + 0.5, a0, b1), edge(a0, b1, a1, b1), edge(a1, b1, a1, b0 + 0.5);
    // mureta da ponte entre as faixas de desaceleração e de aceleração (a via marginal fica atrás dela)
    this.#wall(this.line(ACCEL.nose, FACE + 0.2, DECEL.nose, FACE + 0.2, 25), 0, 0.22);
    // barreira externa das faixas de desaceleração e aceleração
    const strip = (from, to) => {
      const pts = [];
      for (let a = from; (from < to ? a <= to : a >= to); a += from < to ? 6 : -6) pts.push({ a, b: FACE + leftStrip(a) + 0.2 });
      this.#wall(pts, 0, 0.22);
    };
    strip(ACCEL.end, ACCEL.nose), strip(DECEL.nose, DECEL.start);
    // a via marginal tem meio-fio na borda interna (b = 16,1): baixo, não é obstáculo
  }

  /** Registra uma mureta (lista de {a, b}) para colisão, num nível de altura y (0 = chão). */
  #wall(list, y = 0, half = 0.25) {
    const pts = this.M.path(list);
    for (let i = 0; i < pts.length - 1; i++) this.walls.push([pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z, y, half]);
  }

  // ------------------------------------------------------------------ ruas
  /** Asfalto + faixas de uma rua [{a,b}] de largura w. */
  #street(list, w, { yellow = false, edge = true, dashed = true, oneWay = false } = {}) {
    const { B } = this, pts = this.P(list);
    ribbon(B.asphalt, pts, w / 2, ASPHALT_Y);
    if (edge) for (const o of [w / 2 - 0.4, -(w / 2 - 0.4)]) stripe(B.paint, pts, o, 0.15, PAINT_Y);
    if (!oneWay && dashed) stripe(yellow ? B.yellow : B.paint, pts, 0, 0.14, PAINT_Y, { dash: 3, gap: 6 });
    return pts;
  }

  #roads() {
    const { B, M } = this, R = RING.r, A = RING.a, AV = AVENUE_B;
    // --- via marginal F (mão única, sentido de Salto) e as faixas de desaceleração e aceleração
    const F = this.P(this.line(DECEL.nose, STRIP_CENTER, ACCEL.nose, STRIP_CENTER, 8));
    ribbon(B.asphalt, F, F_WIDTH / 2, ASPHALT_Y);
    stripe(B.paint, F, F_WIDTH / 2 - 0.15, 0.14, PAINT_Y);
    stripe(B.paint, F, -(F_WIDTH / 2 - 0.15), 0.14, PAINT_Y);
    const laneStrip = (from, to) => {
      const pts = [];
      for (let a = from; (from < to ? a <= to : a >= to); a += from < to ? 6 : -6) pts.push({ a, w: leftStrip(a) });
      const ws = pts.map(p => p.w), world = this.P(pts.map(p => ({ a: p.a, b: FACE + 0.05 + p.w / 2 })));
      ribbon(B.asphalt, world, i => Math.max(0.02, ws[i] / 2 + 0.05), ASPHALT_Y);
      stripe(B.paint, this.P(pts.map(p => ({ a: p.a, b: FACE + p.w - 0.3 }))), 0, 0.15, PAINT_Y);   // bordo externo
    };
    laneStrip(DECEL.start, DECEL.nose), laneStrip(ACCEL.nose, ACCEL.end);
    // --- faixas extras à direita da ponte (pista de saída para o viaduto A e de entrada vinda do B): a ponte só tem o tabuleiro
    // até a mureta, então cada faixa leva a sua própria laje (lado e fundo), o asfalto e a linha de borda
    const sm = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
    const rightLane = (from, to, widthOf) => {
      const as = [], step = to > from ? 6 : -6;
      for (let a = from; step > 0 ? a < to : a > to; a += step) as.push(a);
      as.push(to);
      const w = as.map(widthOf), P = bs => this.P(as.map((a, i) => ({ a, b: bs(i) })));
      ribbon(B.asphalt, P(i => -(FACE + 0.05 + w[i] / 2)), i => Math.max(0.02, w[i] / 2 + 0.05), ASPHALT_Y);
      stripe(B.paint, P(i => -(FACE + w[i] - 0.3)), 0, 0.15, PAINT_Y);
      const inner = P(() => -(FACE - 0.3)), outer = P(i => -(FACE + w[i] + 0.1)), C = B.concrete, Y0 = 0.02, Y1 = -2;
      const quad = (p0, y0, p1, y1, p2, y2, p3, y3) => {
        const n = C.count;
        for (const [p, y] of [[p0, y0], [p1, y1], [p2, y2], [p3, y3]]) C.vert(p.x, y, p.z, 0, 0);
        C.i.push(n, n + 1, n + 2, n + 1, n + 3, n + 2, n, n + 2, n + 1, n + 1, n + 2, n + 3);   // as duas faces
      };
      for (let i = 0; i < as.length - 1; i++) {
        quad(outer[i], Y0, outer[i], Y1, outer[i + 1], Y0, outer[i + 1], Y1);       // lado externo
        quad(inner[i], Y1, outer[i], Y1, inner[i + 1], Y1, outer[i + 1], Y1);       // fundo
      }
    };
    rightLane(NOSE_A - RIGHT_TAPER, NOSE_A, a => VIA_W * sm((a - (NOSE_A - RIGHT_TAPER)) / RIGHT_TAPER));
    rightLane(NOSE_B, NOSE_B + RIGHT_TAPER, a => VIA_W * (1 - sm((a - NOSE_B) / RIGHT_TAPER)));
    for (const [a, h] of [[NOSE_A + 0.9, 0], [NOSE_B - 0.9, 0]]) {   // zebrado na ponta da mureta entre a pista e o viaduto
      const p = M.xz(a, -FACE);
      B.stripes.add(this.box, put(p.x, 0.5, p.z, M.heading(a) + h, 0.9, 1, 1.6));
    }
    // zebrado do nariz (início da mureta) nas duas pontas
    for (const a of [DECEL.nose - 1, ACCEL.nose + 1]) {
      const p = M.xz(a, FACE + 2.3), h = M.heading(a);
      B.stripes.add(this.box, put(p.x, 0.5, p.z, h, 0.9, 1, 1.6));
    }

    // --- anéis RW (a = -150) e RE (a = +150): faixa de rolagem em volta da ilha
    this.rings = [];
    for (const s of [-1, 1]) {
      const c = M.xz(s * A, AV);
      this.rings.push({ x: c.x, z: c.z, a: s * A, b: AV, id: s < 0 ? 'RW' : 'RE' });
      annulus(B.asphalt, c.x, c.z, RING.island, R + 0.2, ASPHALT_Y);
      annulus(B.paint, c.x, c.z, R - 0.75, R - 0.6, PAINT_Y, 64);
      annulus(B.paint, c.x, c.z, RING.island + 0.5, RING.island + 0.65, PAINT_Y, 64);
      // ilha central: calçada (meio-fio de 15 cm, dá para subir) com gramado
      annulus(B.curb, c.x, c.z, RING.island - 0.05, RING.island + 0.05, 0.2, 48);
      curbBand(B.curb, c.x, c.z, RING.island + 0.05, ASPHALT_Y - 0.01, 0.2, 64);
      annulus(B.grass, c.x, c.z, 0, RING.island - 0.1, ISLAND_TOP, 40);
    }

    // --- conectores F → anel (mão dupla) com curvas de raio 8 nas duas esquedas
    for (const s of [-1, 1]) {
      const a = s * A, list = this.line(a, STRIP_CENTER + F_WIDTH / 2 - 0.3, a, AV - R + 0.8, 6);
      this.#street(list, ROAD_W);
      this.#fillets(a, STRIP_CENTER + F_WIDTH / 2 - 0.2, ROAD_W / 2, 9, 1);
    }

    // --- avenida entre os anéis (mão dupla)
    this.#street(this.line(-A + R - 0.8, AV, A - R + 0.8, AV, 8), ROAD_W);

    // --- vias de serviço: oeste (S1) e leste (S2) levam do eixo da avenida ao pátio de caminhões; S4 recolhe a saída das bombas
    const yardB = (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2;
    this.s1 = -96, this.s2 = 104, this.s4 = 2;
    this.#street(this.line(this.s1, AV, this.s1, yardB, 8), ROAD_W);
    this.#street(this.line(this.s2, AV, this.s2, yardB, 8), ROAD_W);
    for (const s of [this.s1, this.s2]) this.#fillets(s, AV + ROAD_W / 2, ROAD_W / 2, 8, 1);
    this.#street(this.line(this.s4, AV, this.s4, CANOPY.b, 8), ROAD_W);
    this.#fillets(this.s4, AV + ROAD_W / 2, ROAD_W / 2, 8, 1);
    // pátio de manobra dos caminhões (asfalto largo, de lado a lado)
    const yard = this.P(this.line(TRUCK_LOT.a0, yardB, TRUCK_LOT.a1, yardB, 8));
    ribbon(B.asphalt, yard, 7.2, ASPHALT_Y);
    stripe(B.paint, yard, 6.7, 0.15, PAINT_Y), stripe(B.paint, yard, -6.7, 0.15, PAINT_Y);
    // acesso ao estacionamento de carros (mão dupla), saindo da avenida para o sul
    this.carAccess = CAR_LOT.a1 + 4;
    this.#street(this.line(this.carAccess, AV, this.carAccess, CAR_LOT.b0 + 2, 8), ROAD_W);
    this.#fillets(this.carAccess, AV - ROAD_W / 2, ROAD_W / 2, 8, -1);

    this.#lots();
    this.#apron();
  }

  /** Curvas de concordância (raio r) nos dois cantos onde uma rua de meia largura `half` sai de outra em b (dir: 1 sobe, -1 desce). */
  #fillets(a, b, half, r, dir) {
    for (const side of [-1, 1]) {
      const corner = this.M.xz(a + side * half, b), ring = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8 * Math.PI / 2;
        ring.push(this.M.xz(a + side * (half + r - r * Math.cos(t)), b + dir * (r - r * Math.sin(t))));
      }
      const i0 = this.B.asphalt.vert(corner.x, ASPHALT_Y, corner.z, corner.x / 8, corner.z / 8);
      const ids = ring.map(q => this.B.asphalt.vert(q.x, ASPHALT_Y, q.z, q.x / 8, q.z / 8));
      for (let i = 0; i < ids.length - 1; i++) this.B.asphalt.upTri(i0, ids[i], ids[i + 1]);
    }
  }

  // ------------------------------------------------------------------ vagas e pátios
  #lots() {
    const { B, M } = this, lot = CAR_LOT;
    // estacionamento de carros: asfalto e linhas das vagas (2,7 x 5,4 m), fileiras de costas uma para a outra
    ribbon(B.asphalt, this.P(this.line(lot.a0, (lot.b0 + lot.b1) / 2, lot.a1, (lot.b0 + lot.b1) / 2, 12)), (lot.b1 - lot.b0) / 2, ASPHALT_Y);
    for (const [back, dir] of CAR_ROWS) {
      for (let a = lot.a0 + 2; a <= lot.a1 - 2 + 1e-6; a += 2.7) this.#line2(B.paint, M.xz(a, back), M.xz(a, back + dir * 5.4), 0.1, PAINT_Y);
      this.#line2(B.paint, M.xz(lot.a0 + 2, back + dir * 5.4), M.xz(lot.a1 - 2 + 0.0, back + dir * 5.4), 0.1, PAINT_Y);
    }
    this.#arrows(lot.a0 + 8, 31.4, 1), this.#arrows(lot.a1 - 8, 31.4, -1), this.#arrows(lot.a0 + 8, 50.2, 1), this.#arrows(lot.a1 - 8, 50.2, -1);
    // vagas de caminhão (24 m): asfalto das duas fileiras e as linhas divisórias
    const ts = truckStalls(), first = ts[0], last = ts[ts.length / 2 - 1];
    const x0 = first.a - first.w / 2, x1 = last.a + last.w / 2;
    for (const side of [-1, 1]) {
      const s = ts.find(t => t.side === side), b0 = s.b - s.d / 2, b1 = s.b + s.d / 2;
      ribbon(B.asphalt, this.P(this.line(x0 - 2, s.b, x1 + 2, s.b, 10)), s.d / 2, ASPHALT_Y);
      for (let a = x0; a <= x1 + 1e-6; a += first.w) this.#line2(B.paint, M.xz(a, b0), M.xz(a, b1), 0.13, PAINT_Y);
      this.#line2(B.paint, M.xz(x0, s.b - side * s.d / 2), M.xz(x1, s.b - side * s.d / 2), 0.13, PAINT_Y);
    }
    this.truckStalls = ts;
  }

  /** Linha reta entre dois pontos do mundo (faixa fina). */
  #line2(Bf, p, q, w, y) {
    const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) || 1, nx = -dz / len * w / 2, nz = dx / len * w / 2, base = Bf.count;
    Bf.vert(p.x + nx, y, p.z + nz, 0, 0), Bf.vert(p.x - nx, y, p.z - nz, 1, 0), Bf.vert(q.x + nx, y, q.z + nz, 0, 1), Bf.vert(q.x - nx, y, q.z - nz, 1, 1);
    Bf.upTri(base, base + 1, base + 2), Bf.upTri(base + 1, base + 3, base + 2);
  }

  /** Seta de sentido pintada no chão (dir = 1: para +a, -1: para -a). */
  #arrows(a, b, dir) {
    const { M, B } = this, p = M.xz(a, b), h = M.heading(a) + (dir > 0 ? 0 : Math.PI);
    const f = { x: Math.sin(h), z: Math.cos(h) }, l = { x: Math.cos(h), z: -Math.sin(h) };
    const at = (u, v) => ({ x: p.x + f.x * u + l.x * v, z: p.z + f.z * u + l.z * v });
    const shaft = [at(-2, -0.2), at(-2, 0.2), at(1, 0.2), at(1, -0.2)], head = [at(1, -0.9), at(1, 0.9), at(2.8, 0)];
    fan(B.paint, shaft, PAINT2_Y), fan(B.paint, head, PAINT2_Y);
  }

  /** Pátio asfaltado do posto: as 6 pistas de abastecimento (uma de cada lado de cada ilha). */
  #apron() {
    const { B } = this, c = CANOPY, a0 = this.s1 - 4, a1 = this.s4 + 4;
    const mid = this.P(this.line(a0, c.b, a1, c.b, 10));
    ribbon(B.asphalt, mid, 17, ASPHALT_Y);
    stripe(B.paint, mid, 16.6, 0.15, PAINT_Y), stripe(B.paint, mid, -16.6, 0.15, PAINT_Y);
    this.laneB = [];
    for (const vi of c.islands) this.laneB.push(c.b + vi - c.bay, c.b + vi + c.bay);
    for (const lb of this.laneB) this.#arrows(this.s1 + 12, lb, 1);
  }

  // ------------------------------------------------------------------ viadutos
  #viaducts() {
    const { B, M } = this;
    for (const [id, path] of [['A', this.viaA], ['B', this.viaB]]) {
      const pts = M.path(path.pts);
      // altura do piso
      pts.forEach((p, i) => { p.y = path.pts[i].y; p.d = path.pts[i].d; });
      this.vias.push({ id, pts, total: path.total });
      ribbon(B.asphalt, pts, VIA_W / 2, 0, { yOf: p => ASPHALT_Y + p.y });
      this.#viaLines(pts);
      this.#viaBody(id, pts);
    }
  }

  #viaLines(pts) {
    // linhas pintadas com altura da pista: usa a fita com yOf
    const { B } = this;
    const lines = [[VIA_W / 2 - 0.45, B.paint], [-(VIA_W / 2 - 0.45), B.paint]];
    for (const [off, buf] of lines) this.#rib(buf, pts, off, 0.15);
    this.#rib(B.paint, pts, 0, 0.14, true);
  }

  #rib(Bf, pts, off, w, dashed = false) {
    const seg = [];
    let acc = 0, on = true, cut = 3;
    const flush = () => { if (seg.length > 1) ribbon(Bf, seg.splice(0), w / 2, 0, { yOf: p => PAINT_Y + p.y }); else seg.length = 0; };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
      let dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len, dz /= len;
      if (i) acc += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      if (dashed) {
        if (on && acc > cut) on = false, cut = acc + 6, flush();
        else if (!on && acc > cut) on = true, cut = acc + 3;
        if (!on) continue;
      }
      seg.push({ x: p.x + dz * off, z: p.z - dx * off, y: p.y });
    }
    flush();
  }

  /** Laje, parapeitos e pilares de um viaduto. */
  #viaBody(id, pts) {
    const { B } = this, hwid = VIA_W / 2, total = pts[pts.length - 1].d;
    // perto da ponta da separação a laje já nasce fora da ponte (sem rampa para esconder): corpo e parapeito desde o início
    const NOSE_LEN = 70, nearNose = p => (id === 'A' ? p.d < NOSE_LEN : p.d > total - NOSE_LEN);
    // parapeitos dos dois lados (onde o piso está acima de 0,45 m) e as muretas de colisão
    for (const side of [-1, 1]) {
      let run = [], wallRun = [];
      const edge = [];
      pts.forEach(p => {
        const q = { x: p.x + Math.cos(p.h) * side * hwid, z: p.z - Math.sin(p.h) * side * hwid, nx: Math.cos(p.h) * side, nz: -Math.sin(p.h) * side, y: p.y, u: p.d / 4 };
        // perto da ponta, o lado voltado para a pista da ponte encosta na mureta dela: enquanto a laje está abaixo do topo
        // dela (1,05 m), ela é o parapeito (não duplica o desenho); acima, parapeito próprio. A colisão vale o trecho todo:
        // antes esse lado ficava aberto e, com a rampa já a vários metros, quem encostava nele caía na pista lá embaixo
        const bridgeSide = nearNose(p) && Math.abs(this.M.local(q.x, q.z).b) <= FACE + 0.6;
        q.keep = bridgeSide ? p.y > BRIDGE_PARAPET : nearNose(p) || p.y > 0.45;
        q.wall = bridgeSide || q.keep;
        edge.push(q);
      });
      for (const q of edge) {
        if (q.keep) run.push(q);
        else if (run.length) this.#extrudeY(B.concrete, run, PARAPET_Y), run = [];
        if (q.wall) wallRun.push(q);
        else if (wallRun.length) this.#parapetWall(wallRun), wallRun = [];
      }
      if (run.length) this.#extrudeY(B.concrete, run, PARAPET_Y);
      if (wallRun.length) this.#parapetWall(wallRun);
    }
    // laje: faces laterais e fundo
    const sides = [-1, 1].map(side => pts.map(p => ({ x: p.x + Math.cos(p.h) * side * (hwid + 0.1), z: p.z - Math.sin(p.h) * side * (hwid + 0.1), y: p.y })));
    const bottom = y => (y > 1.4 ? y - 1.0 : -2);
    for (const e of sides) {
      for (let i = 0; i < e.length - 1; i++) {
        const a = e[i], b = e[i + 1];
        if (a.y < 0.45 && b.y < 0.45 && !(nearNose(pts[i]) && Math.abs(this.M.local(a.x, a.z).b) > FACE + 0.6)) continue;
        const base = B.concrete.count;
        B.concrete.vert(a.x, a.y, a.z, 0, 0), B.concrete.vert(a.x, bottom(a.y), a.z, 0, 1), B.concrete.vert(b.x, b.y, b.z, 1, 0), B.concrete.vert(b.x, bottom(b.y), b.z, 1, 1);
        B.concrete.i.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (a.y < 0.45 && b.y < 0.45 && !nearNose(a)) continue;
      const wl = (p, s) => ({ x: p.x + Math.cos(p.h) * s * hwid, z: p.z - Math.sin(p.h) * s * hwid });
      const base = B.concrete.count, pa = wl(a, -1), pb = wl(a, 1), pc = wl(b, -1), pd = wl(b, 1);
      B.concrete.vert(pa.x, bottom(a.y), pa.z, 0, 0), B.concrete.vert(pb.x, bottom(a.y), pb.z, 1, 0), B.concrete.vert(pc.x, bottom(b.y), pc.z, 0, 1), B.concrete.vert(pd.x, bottom(b.y), pd.z, 1, 1);
      B.concrete.i.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    // pilares: travessa sob a laje e duas colunas até o fundo (mar) ou o aterro; nunca sobre a pista da ponte nem na faixa marginal
    let nextPier = 14;
    for (const p of pts) {
      if (p.d < nextPier || p.y < 1.8) continue;
      nextPier = p.d + 22;
      const l = this.M.local(p.x, p.z);
      if (Math.abs(l.b) < 14.5 || (l.b > 9 && l.b < 19 && Math.abs(l.a) < 395)) { nextPier = p.d + 4; continue; }
      const onLand = l.b > FACE + 1 && Math.abs(l.a) < PLATFORM.a1, bottomY = onLand ? -0.6 : -12, top = p.y - 1.0;
      B.concrete.add(this.box, put(p.x, top - 0.55, p.z, p.h, VIA_W - 1.0, 1.1, 2.2));
      for (const s of [-3.2, 3.2]) {
        const cx = p.x + Math.cos(p.h) * s, cz = p.z - Math.sin(p.h) * s;
        B.concrete.add(this.cyl, put(cx, (top - 1.1 + bottomY) / 2, cz, p.h, 1.0, top - 1.1 - bottomY, 1.0));
        if (onLand) this.circles.push([cx, cz, 0.7, p.y]);
      }
    }
    void id;
  }

  /** Muretas de colisão dos parapeitos de um trecho elevado (cada segmento guarda a altura y em que vale). */
  #parapetWall(run) {
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i], b = run[i + 1];
      this.walls.push([a.x - a.nx * 0.12, a.z - a.nz * 0.12, b.x - b.nx * 0.12, b.z - b.nz * 0.12, (a.y + b.y) / 2, 0.3]);
    }
  }

  /** extrude() da ponte, mas com altura própria por ponto (viadutos em rampa). */
  #extrudeY(Bf, path, profile) {
    let v = 0;
    for (let j = 0; j < profile.length - 1; j++) {
      const [o0, y0] = profile[j], [o1, y1] = profile[j + 1], v1 = v + Math.hypot(o1 - o0, y1 - y0) / 4;
      let prev = -1;
      for (const q of path) {
        const a = Bf.vert(q.x + q.nx * o0, q.y + y0, q.z + q.nz * o0, q.u, v);
        Bf.vert(q.x + q.nx * o1, q.y + y1, q.z + q.nz * o1, q.u, v1);
        if (prev >= 0) Bf.i.push(prev, prev + 1, a, prev + 1, a + 1, a);
        prev = a;
      }
      v = v1;
    }
  }

  // ------------------------------------------------------------------ placas nos pórticos de aviso
  #signage() {
    const { hw, box } = this, B = this.B;
    const gantry = (s, title, sub, dirSign) => {
      const p = hw.world(s, 0), h = p.h;
      for (const side of [-1, 1]) {
        const q = hw.world(s, side * 11.35);
        B.metal.add(box, put(q.x, 1.05 + 3.3, q.z, h, 0.35, 6.6, 0.35));
      }
      B.metal.add(box, put(p.x, 7.55, p.z, h, 23.2, 0.45, 0.45));
      const side = dirSign, c = hw.world(s, side * 5), hh = side < 0 ? h + Math.PI : h, f = hw.world(s + side * 0.17, side * 5);
      B.metal.add(box, put(c.x, 6.1, c.z, hh, 8.5, 2.7, 0.3));
      const panel = new Mesh(this.plane, this.kit.sign(title, sub));
      panel.scale.set(8.2, 2.45, 1), panel.position.set(f.x, 6.1, f.z), panel.rotation.y = hh;
      this.group.add(panel);
    };
    // quem vai para o retorno (lado -1 da placa) e quem volta (lado +1)
    for (const d of [1000, 400]) {
      gantry(S0 + this.noseA - d, 'POSTO MARÉ ALTA', `Saída à direita · ${d >= 1000 ? d / 1000 + ' km' : d + ' m'}  ·  restaurante`, -1);
      gantry(S0 + DECEL.start + d, 'POSTO MARÉ ALTA', `Saída à direita · ${d >= 1000 ? d / 1000 + ' km' : d + ' m'}  ·  restaurante`, 1);
    }
  }

  // ------------------------------------------------------------------ por quadro
  update(s) {
    this.group.visible = Math.abs(s - S0) < 1500;
  }

  setNight(night) {
    for (const n of this.nights) n.mat.emissiveIntensity = night ? n.night : n.day;
    this.stations?.setNight(night);
  }

  /** Material que acende à noite (janelas, letreiros). */
  glow(mat, day, night) {
    this.nights.push({ mat, day, night });
    mat.emissiveIntensity = day;
    return mat;
  }

  // ------------------------------------------------------------------ física

  /** Viaduto mais perto de (x, z) no nível y: { y, lat, d } ou null. */
  viaductAt(x, z, level = 0, slack = 0) {
    let best = null;
    for (const v of this.vias) {
      const pts = v.pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        if (Math.abs(x - a.x) > 12 + Math.abs(b.x - a.x) || Math.abs(z - a.z) > 12 + Math.abs(b.z - a.z)) continue;
        const r = segDist(x, z, a, b);
        if (r.d > VIA_W / 2 + slack) continue;
        const at = stationIn(x, z, a.x, a.z, a.h, b.x, b.z, b.h);
        if (at < 0 ? i > 0 : at > 1 && i < pts.length - 2) continue;   // é do trecho vizinho
        const y = a.y + (b.y - a.y) * Math.max(0, Math.min(1, at));
        if (Math.abs(y - level) > 2.6) continue;
        if (!best || r.d < best.lat) best = { y, lat: r.d, h: a.h, id: v.id };
      }
    }
    return best;
  }

  /** O ponto está na plataforma (a, b) ou nas faixas/viadutos? Devolve altura via out. */
  surface(x, z, level, out, p) {
    const via = this.viaductAt(x, z, level, 0);
    if (via) return out.onRoad = true, out.height = via.y + ASPHALT_Y, true;
    const a = p.s - S0, b = p.l;
    if (a > PLATFORM.a0 && a < PLATFORM.a1 && b > FACE && b < PLATFORM.b1) {
      for (const r of this.rings) {   // ilhas dos anéis: calçadas (meio-fio de 15 cm)
        if (Math.hypot(x - r.x, z - r.z) < RING.island + 0.05) return out.onRoad = false, out.height = ISLAND_TOP, true;
      }
      out.onRoad = true, out.height = 0.04;
      return true;
    }
    return false;
  }

  /** Normal do meio-fio das ilhas dos anéis (até ~1,2 m dele), para a física das rodas. */
  curbNormal(x, z, out) {
    for (const r of this.rings) if (circleCurbNormal(x, z, r.x, r.z, RING.island + 0.05, CURB_REACH, out)) return true;
    return false;
  }

  /** O ponto (projetado em p) pertence ao complexo? (limites do mapa e "fora da pista") */
  contains(p, x, z) {
    const a = p.s - S0;
    if (a > PLATFORM.a0 - 2 && a < PLATFORM.a1 + 2 && p.l > 0 && p.l < PLATFORM.b1 + 1) return true;
    return !!this.viaductAt(x, z, 0, 3) || !!this.viaductAt(x, z, VIA_W, 3) || this.#nearVia(x, z);
  }

  #nearVia(x, z) {
    for (const v of this.vias) for (let i = 0; i < v.pts.length; i += 2) {
      const q = v.pts[i];
      if (Math.abs(q.x - x) < 14 && Math.abs(q.z - z) < 14) return true;
    }
    return false;
  }

  /**
   * Colisões do complexo. Retorna true quando o corpo está "dentro" dele (plataforma ou viaduto): quem chama então
   * pula as muretas da ponte (a mureta da ponte já é uma das muretas daqui).
   */
  collide(body, extent, radius, p, pushDir) {
    const level = body.groundY ?? body.y ?? 0, a = p.s - S0;
    const via = this.viaductAt(body.x, body.z, level, 1.5);
    const onPlat = a > PLATFORM.a0 - 1 && a < PLATFORM.a1 + 1 && p.l > FACE + 0.3 && p.l < PLATFORM.b1 + 4;
    if (!via && !onPlat) return false;
    // muretas (parapeitos dos viadutos só valem no nível deles)
    const margin = 3.2;
    for (const w of this.walls) {
      if (Math.abs(level - w[4]) > 2.2 && !(w[4] === 0 && level < 1.2)) continue;
      const minx = Math.min(w[0], w[2]) - margin, maxx = Math.max(w[0], w[2]) + margin, minz = Math.min(w[1], w[3]) - margin, maxz = Math.max(w[1], w[3]) + margin;
      if (body.x < minx || body.x > maxx || body.z < minz || body.z > maxz) continue;
      const dx = w[2] - w[0], dz = w[3] - w[1], L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((body.x - w[0]) * dx + (body.z - w[1]) * dz) / L2)), cx = w[0] + dx * t, cz = w[1] + dz * t;
      let ex = body.x - cx, ez = body.z - cz, d = Math.hypot(ex, ez);
      const wallH = Math.atan2(dx, dz), ext = body.h === undefined ? radius : extent(body.h - wallH);
      const need = ext + w[5];
      if (d >= need) continue;
      if (d < 1e-4) { ex = -dz, ez = dx, d = Math.hypot(ex, ez) || 1; }
      pushDir(body, ex / d, ez / d, need - d);
    }
    if (level < 2.2) {
      for (const o of this.rects) pushRect(body, o, radius);
      for (const c of this.circles) {
        if (c[3] !== undefined && level > c[3] / 2) continue;   // pilar de viaduto: só barra quem está embaixo dele, não quem passa por cima
        const dx = body.x - c[0], dz = body.z - c[1];
        if (Math.abs(dx) > c[2] + 3 || Math.abs(dz) > c[2] + 3) continue;
        const d = Math.hypot(dx, dz), need = c[2] + radius;
        if (d < need && d > 1e-4) pushDir(body, dx / d, dz / d, need - d);
      }
    }
    return true;
  }

  /** Gente do restaurante (só com o jogador perto). */
  updateLife(dt, game, focus) { this.crowd?.update(dt, game, focus); }

  dispose() {
    this.crowd?.dispose();
    for (const g of [this.box, this.cyl, this.plane]) g?.dispose();
  }
}

/** Círculo contra retângulo girado [x, z, cos, sin, meia largura, meia profundidade] (o mesmo teste da cidade). */
function pushRect(body, o, R) {
  const dx = body.x - o[0], dz = body.z - o[1];
  if (Math.abs(dx) > 40 || Math.abs(dz) > 40) return;
  const lx = dx * o[2] + dz * o[3], lz = -dx * o[3] + dz * o[2];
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

export { CAR, smooth, RESTAURANT, SHOP, carStalls, rightStrip };
