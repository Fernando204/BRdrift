import { CPU_CANVAS } from '../textures.js';
import {
  Group, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, DoubleSide,
  AdditiveBlending, CanvasTexture, SRGBColorSpace, InstancedMesh, Matrix4, Quaternion, Vector3, Color,
} from 'three';
import { MeshBatcher, neonTextTexture, radialGlowTexture } from '../club/ClubGeometry.js';
import { buildStaticCar } from '../club/ClubParking.js';
import { ParkedCarsLod } from '../../vehicles/CarLod.js';
import { VEHICLES } from '../../vehicles/vehicles.config.js';
import { siteRect } from '../maps/terrain/sites.js';
import {
  PARKING_SITE, LEVELS, TOP, BASE_Y, STOREY, SLAB, PARAPET, levelY, DECK, BLOCK, STRIP, MEDIAN, HELIX, LINK, ENTRANCE,
  LOT, COLUMNS_U, AISLE, AISLE_N, AISLE_S, LANE_A, LANE_B, rampHeight, rampStrip, stripOpen, floorsAt, pickFloor,
  ceilingOf, parkingSolids, solidAtHeight, parkingBays, toLocal, toWorld, helixHeight,
} from './ParkingLayout.js';
import * as TX from './ParkingTextures.js';

const LEVEL_CODES = ['T', 'P1', 'P2', 'P3', 'P4', 'P5', 'C'];
const LEVEL_NAMES = ['TÉRREO', '1º PISO', '2º PISO', '3º PISO', '4º PISO', '5º PISO', 'COBERTURA'];
const ACCENTS = ['#ff2e88', '#19e3ff', '#ffd400', '#7cff3a', '#ff6a00', '#a64dff', '#ffffff'];
const GRAFFITI = ['DRIFT', 'VERTICAL', 'BR', 'SPIN', 'TURBO', 'R4CHA', 'PIRAPORA', 'NOS', 'ZN', 'GIRO', 'XPT', 'ROLÊ'];
const TAU = Math.PI * 2;
const CELL = 8;
const PARKED = 8;             // carros estacionados de enfeite (2 por andar, do térreo ao 3º)
const VIEW = 220;             // m: além disso os carros estacionados não são desenhados
// modelos dos estacionados: os mais leves (os outros carros do jogo têm 170 a 370 mil triângulos cada)
const PARKED_MODELS = ['mustang', 'mustang_rtr', 'porsche', 'mustang', 'porsche', 'gol_g5', 'saveiro', 'mustang_rtr'];

/**
 * Edifício-garagem VERTICAL PARK (um "extra" do CityMap). Não é cenário separado: é dirigível e explorável no mundo
 * aberto. A forma e a circulação estão em ParkingLayout (rampas em tesoura, curvas de 180°, a espiral de 6 voltas);
 * aqui ficam a geometria (concreto aparente, lajes, pilares, muretas, faixas, vagas, placas, LED e neon, grafites,
 * marcas de pneu, letreiro, mirante na cobertura), os ganchos de piso por andar (surface com a altura de quem
 * pergunta), colisão por andar, o teto (para a câmera) e o ícone no mapa. Tudo fundido por material.
 */
export class ParkingStructure {
  constructor(map) {
    this.map = map;
    this.site = PARKING_SITE;
    this.solids = parkingSolids();
    this.grid = new Map();
    for (const o of this.solids) this.#index(o);
    this.floors = [];
    this.local = {};
    this.root = null;
    this.night = false;
    this.cars = { plan: [], lods: [], ready: false, source: null, acquired: [], near: true };
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  /** Construções e árvores geradas não nascem no terreno do prédio (pátio, prédio e espiral). */
  blocks(x, z, r) {
    const p = toLocal(x, z, this.local), m = r + 3;
    return (p.u > LOT.u0 - m && p.u < DECK.u1 + m && p.v > LOT.v0 - m && p.v < DECK.v1 + m)
      || Math.hypot(p.u - HELIX.cu, p.v - HELIX.cv) < HELIX.r1 + 1 + m;
  }

  /** Rebaixo do meio-fio na frente do portão. */
  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada (TerrainField.addSite). */
  terrainSites() {
    // do pátio da frente (v = LOT.v0, junto à calçada) ao fundo, com a espiral do lado
    return [siteRect('edifício-garagem', (u, v) => toWorld(u, v), { u0: LOT.u0, u1: HELIX.cu + HELIX.r1 + 1, v0: LOT.v0, v1: DECK.v1 + 1 }, this.driveways()[0])];
  }

  driveways() {
    const p = toWorld((ENTRANCE.u0 + ENTRANCE.u1) / 2, LOT.v0 - 1.3);
    return [[p.x, p.z, 7.5, 0, 100]];
  }

  /** Piso: o andar mais alto até 1 m acima de quem pergunta (refY); pátio na altura do térreo. */
  surface(x, z, out, refY) {
    const p = toLocal(x, z, this.local);
    if (p.u < LOT.u0 - 1 || p.u > HELIX.cu + HELIX.r1 + 1 || p.v < LOT.v0 - 1 || p.v > DECK.v1 + 1) return;
    if (p.v < DECK.v0 && p.u >= LOT.u0 && p.u <= LOT.u1 && p.v >= LOT.v0) {
      if ((refY ?? 0) < BASE_Y + 1.5) out.onRoad = true, out.height = Math.max(out.height, BASE_Y), out.kind = 3;
      return;
    }
    const h = pickFloor(floorsAt(p.u, p.v, this.floors), refY);
    if (h === null) return;
    out.onRoad = true;
    out.height = h;
    out.kind = 3;
  }

  /** Teto acima de quem está em refY (a câmera de fora não atravessa a laje). */
  ceiling(x, z, refY) {
    const p = toLocal(x, z, this.local);
    if (p.u < DECK.u0 - 1 || p.u > HELIX.cu + HELIX.r1 + 1 || p.v < DECK.v0 - 1 || p.v > DECK.v1 + 1) return Infinity;
    return ceilingOf(floorsAt(p.u, p.v, this.floors), refY);
  }

  /** Paredes, muretas, pilares e carros estacionados do andar de quem colide (carro: duas pontas; pessoa: círculo). */
  collide(body) {
    const p = toLocal(body.x, body.z, this.local);
    if (p.u < LOT.u0 - 6 || p.u > HELIX.cu + HELIX.r1 + 6 || p.v < LOT.v0 - 6 || p.v > DECK.v1 + 6) return;
    const car = body.groundY !== undefined && body.h !== undefined, S = this.root?.position.y || 0;   // relevo: cota do sítio
    const y = car ? body.groundY - S : body.y !== undefined ? body.y - S : BASE_Y;
    if (car) {
      const fu = Math.sin(body.h), fz = Math.cos(body.h);
      // pontas do carro (frente e traseira) em coordenadas locais
      const lf = toLocal(body.x + fu * 1.25, body.z + fz * 1.25, {}), lr = toLocal(body.x - fu * 1.25, body.z - fz * 1.25, {});
      this.#pushPoint(body, lf, 0.95, y);
      this.#pushPoint(body, lr, 0.95, y);
    } else {
      this.#pushPoint(body, p, 0.42, y);
    }
  }

  #pushPoint(body, q, R, y) {
    const list = this.grid.get(cellKey(Math.floor(q.u / CELL), Math.floor(q.v / CELL)));
    const extra = this.cars.ready ? this.cars.rects : null;
    for (const set of [list, extra]) {
      if (!set) continue;
      for (const o of set) {
        if (!solidAtHeight(o, y)) continue;
        let nu = 0, nv = 0, pen = 0;
        if (o.r !== undefined) {
          const du = q.u - o.u, dv = q.v - o.v, d = Math.hypot(du, dv), min = o.r + R;
          if (d >= min || d < 1e-6) continue;
          nu = du / d, nv = dv / d, pen = min - d;
        } else {
          const ca = Math.cos(o.a), sa = Math.sin(o.a), du = q.u - o.u, dv = q.v - o.v;
          const lu = du * ca + dv * sa, lv = -du * sa + dv * ca;
          if (Math.abs(lu) > o.hu + R || Math.abs(lv) > o.hv + R) continue;
          const cu = Math.max(-o.hu, Math.min(o.hu, lu)), cv = Math.max(-o.hv, Math.min(o.hv, lv));
          let eu = lu - cu, ev = lv - cv;
          const d = Math.hypot(eu, ev);
          if (d > 1e-5) {
            if (d >= R) continue;
            eu /= d, ev /= d, pen = R - d;
          } else {
            const pu = o.hu - Math.abs(lu), pv = o.hv - Math.abs(lv);
            if (pu < pv) eu = Math.sign(lu) || 1, ev = 0, pen = pu + R;
            else eu = 0, ev = Math.sign(lv) || 1, pen = pv + R;
          }
          nu = eu * ca - ev * sa, nv = eu * sa + ev * ca;
        }
        // de volta para o mundo: u = (cos, -sin), v = (sin, cos) do referencial do terreno
        const c = Math.cos(PARKING_SITE.rotation), s = Math.sin(PARKING_SITE.rotation);
        const nx = nu * c + nv * s, nz = -nu * s + nv * c;
        body.x += nx * pen, body.z += nz * pen;
        q.u += nu * pen, q.v += nv * pen;
        if (body.vx !== undefined) {
          const vn = body.vx * nx + body.vz * nz;
          if (vn < 0) {
            body.vx = (body.vx - 1.3 * vn * nx) * 0.82, body.vz = (body.vz - 1.3 * vn * nz) * 0.82;
            if (body.r !== undefined) body.r *= 0.6;
          }
        }
      }
    }
  }

  #index(o) {
    const ext = o.r !== undefined ? o.r : Math.hypot(o.hu, o.hv);
    for (let i = Math.floor((o.u - ext - 2) / CELL); i <= Math.floor((o.u + ext + 2) / CELL); i++)
      for (let j = Math.floor((o.v - ext - 2) / CELL); j <= Math.floor((o.v + ext + 2) / CELL); j++) {
        const k = cellKey(i, j);
        this.grid.has(k) ? this.grid.get(k).push(o) : this.grid.set(k, [o]);
      }
  }

  // ------------------------------------------------------------------ construção
  *buildSteps() {
    const m = yield* this.#materials();
    yield;
    const root = this.root = new Group();
    root.name = 'Vertical Park';
    root.position.set(PARKING_SITE.x, this.map.siteY?.(PARKING_SITE.x, PARKING_SITE.z) ?? 0, PARKING_SITE.z);   // relevo: cota do sítio
    root.rotation.y = PARKING_SITE.rotation;
    const B = {
      main: new MeshBatcher(),     // concreto, lajes, rampas, espiral, pilares
      detail: new MeshBatcher(),   // pintura, placas, luminárias, grafites, mobiliário
    };
    yield;
    this.#lot(B, m);
    for (let k = 0; k < LEVELS; k++) yield, this.#level(B, m, k);
    for (let k = 0; k < TOP; k++) yield, this.#ramp(B, m, k);
    yield;
    this.#spine(B, m);
    yield;
    this.#core(B, m);
    yield;
    this.#helix(B, m);
    yield;
    this.#roof(B, m);
    yield;
    this.#facade(B, m);
    const chunk = this.map.chunks.at(PARKING_SITE.x, PARKING_SITE.z);
    B.main.build(root, mat => ({
      castShadow: mat === m.wall || mat === m.floor || mat === m.ceil,
      receiveShadow: mat !== m.led && !mat.blending,
    }));
    yield;
    const detail = new Group();
    detail.name = 'Vertical Park (detalhes)';
    B.detail.build(detail, mat => ({ receiveShadow: !!mat.isMeshStandardMaterial && !mat.transparent, renderOrder: mat.transparent ? 2 : 0 }));
    root.add(detail);
    yield;
    this.#scoreboard(root, m);
    this.cars.group = new Group();
    this.cars.group.name = 'Vertical Park (carros estacionados)';
    root.add(this.cars.group);
    this.cars.plan = planParked(20261209);
    this.cars.rects = this.cars.plan.map(c => ({ u: c.u, v: c.v, hu: c.half[0], hv: c.half[1], a: 0, y0: levelY(c.k) - 0.5, y1: levelY(c.k) + 1.6 }));
    chunk.group.add(root);
    for (const mesh of detail.children) chunk.detail.push(mesh);
    this.setNight(false);
  }

  /** Os carros estacionados (modelos do cache do jogo) e quem pergunta se a vaga está livre. */
  connect(source) {
    if (this.cars.source || !source) return;
    this.cars.source = source;
    this.#loadCars();
  }

  /** Centro do prédio no mundo (para quem quer saber se o jogador está perto). */
  get center() { return toWorld(0, 0); }

  /** Placar com os recordes das provas do prédio: rows [{ name, holder, value }]. */
  setRecords(rows) {
    this.records = rows;
    this.#drawBoard();
  }

  setNight(night) {
    this.night = night;
    const m = this.m;
    if (!m) return;
    m.glow.opacity = night ? 0.55 : 0;
    m.glow.visible = night;
    for (const mat of m.neon) mat.color.copy(mat.userData.on).multiplyScalar(night ? 1 : 0.55);
    m.sign.emissiveIntensity = night ? 1.6 : 0.35;
    m.signHalo.opacity = night ? 0.85 : 0;
    m.signHalo.visible = night;
    this.#drawBoard();
  }

  update(t, camera) {
    if (!this.root || !camera) return;
    const c = toWorld(0, 0), d = Math.hypot(camera.position.x - c.x, camera.position.z - c.z), near = d < VIEW;
    if (near !== this.cars.near) this.cars.near = near, this.cars.group.visible = near;
    if (this.m && this.night) this.m.signHalo.opacity = 0.75 + Math.sin(t * 2.1) * 0.1;
  }

  /** Mapas: terreno cinza (embaixo das ruas) e o ícone "P" com a espiral. */
  drawMap(g, P2) {
    g.fillStyle = 'rgba(70,74,82,.9)';
    g.beginPath();
    for (const [u, v] of [[DECK.u0, DECK.v0], [DECK.u1, DECK.v0], [DECK.u1, DECK.v1], [DECK.u0, DECK.v1]]) {
      const w = toWorld(u, v), [x, y] = P2(w.x, w.z);
      g.lineTo(x, y);
    }
    g.closePath(), g.fill();
    const c = toWorld(HELIX.cu, HELIX.cv), [hx, hy] = P2(c.x, c.z), e = toWorld(HELIX.cu + HELIX.r1, HELIX.cv), [ex, ey] = P2(e.x, e.z);
    g.beginPath(), g.arc(hx, hy, Math.hypot(ex - hx, ey - hy), 0, TAU), g.fill();
  }

  drawMapTop(g, P2, k) {
    const c = toWorld(0, 0), [x, y] = P2(c.x, c.z), r = Math.max(7, 9 * k * 4);
    g.fillStyle = '#1f5fbf', g.strokeStyle = '#ffffff', g.lineWidth = Math.max(1.5, r * 0.16);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.3), g.fill(), g.stroke();
    g.fillStyle = '#ffffff', g.font = `900 ${Math.round(r * 1.35)}px Arial`, g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillText('P', x - r * 0.12, y + r * 0.08);
    g.strokeStyle = '#ff2e88', g.lineWidth = Math.max(1.2, r * 0.13);
    g.beginPath(), g.arc(x + r * 0.55, y - r * 0.5, r * 0.32, 0, Math.PI * 1.6), g.stroke();
  }

  dispose() {
    this.root?.removeFromParent();
    for (const lod of this.cars.lods) lod.dispose();
    this.cars.lods = [];
    for (const id of this.cars.acquired) this.cars.source?.release(id);
    this.cars.acquired = [];
    const seen = new Set();
    for (const mat of Object.values(this.m || {}).flat()) {
      if (!mat || seen.has(mat) || !mat.dispose) continue;
      seen.add(mat);
      mat.map?.dispose();
      mat.dispose();
    }
  }

  // ------------------------------------------------------------------ partes
  /** Pátio asfaltado entre a calçada e o prédio, guarita e cancela. */
  #lot(B, m) {
    const y = BASE_Y - 0.005;
    B.main.add(m.asphalt, quad([LOT.u0, y, LOT.v0], [LOT.u1, y, LOT.v0], [LOT.u1, y, LOT.v1], [LOT.u0, y, LOT.v1], [0, 1, 0], 4));
    const mid = (ENTRANCE.u0 + ENTRANCE.u1) / 2;
    B.detail.add(m.arrow, quad(...rectAt(mid - 1.3, (LOT.v0 + LOT.v1) / 2 - 2, 2.6, 4, BASE_Y + 0.012, Math.PI / 2), [0, 1, 0], 0, true));
    B.detail.add(m.textEntrada, quad(...rectAt(mid + 2.2, (LOT.v0 + LOT.v1) / 2, 5, 2.5, BASE_Y + 0.012, Math.PI), [0, 1, 0], 0, true));
    // guarita (vidro escuro), cancela levantada e a placa
    const gu = ENTRANCE.u1 + 1.6, gv = DECK.v0 - 2.9;
    B.main.add(m.wall, tiledBox(2, 2.6, 2.6, 4), gu, BASE_Y + 1.3, gv);
    B.detail.add(m.glass, tiledBox(2.04, 1.1, 2.64, 4), gu, BASE_Y + 1.75, gv);
    B.detail.add(m.metal, tiledBox(2.4, 0.15, 3, 4), gu, BASE_Y + 2.68, gv);
    B.detail.add(m.hazard, tiledBox(0.12, 0.12, 4.4, 1), ENTRANCE.u1 + 0.4, BASE_Y + 1.1 + 2.1, gv + 0.6, 1.2, 0, 0);
    B.detail.add(m.metal, tiledBox(0.35, 1.1, 0.35, 4), ENTRANCE.u1 + 0.4, BASE_Y + 0.55, gv + 2.3);
  }

  /** Laje do andar k (com o vão das rampas), pintura do piso, pilares, muretas, luminárias e placas. */
  #level(B, m, k) {
    const y = levelY(k);
    for (const r of slabRects(k)) {
      B.main.add(m.floor, quad([r[0], y, r[1]], [r[2], y, r[1]], [r[2], y, r[3]], [r[0], y, r[3]], [0, 1, 0], 4));
      if (k > 0) {
        const yb = y - SLAB;
        B.main.add(m.ceil, quad([r[0], yb, r[1]], [r[2], yb, r[1]], [r[2], yb, r[3]], [r[0], yb, r[3]], [0, -1, 0], 4));
      }
    }
    if (k > 0) for (const e of slabEdges(k)) B.main.add(m.wall, wallQuad(e[0], e[1], e[2], e[3], y - SLAB, y, e[4]));
    // muretas das bordas (com os vãos do portão e da espiral) e o LED de cada andar na face de fora
    const T = 0.25, H = PARAPET;
    const wall = (u0, v0, u1, v1) => B.main.add(m.wall, tiledBox(Math.abs(u1 - u0), H, Math.abs(v1 - v0), 4), (u0 + u1) / 2, y + H / 2, (v0 + v1) / 2);
    if (k === 0) wall(DECK.u0, DECK.v0 - T, ENTRANCE.u0, DECK.v0), wall(ENTRANCE.u1, DECK.v0 - T, DECK.u1, DECK.v0);
    else wall(DECK.u0, DECK.v0 - T, DECK.u1, DECK.v0);
    wall(DECK.u0, DECK.v1, DECK.u1, DECK.v1 + T);
    wall(DECK.u0 - T, DECK.v0, DECK.u0, DECK.v1);
    wall(DECK.u1, DECK.v0, DECK.u1 + T, LINK.v0), wall(DECK.u1, LINK.v1, DECK.u1 + T, DECK.v1);
    if (k > 0) {
      const neon = m.neon[k % m.neon.length];
      B.detail.add(neon, tiledBox(DECK.u1 - DECK.u0, 0.08, 0.04, 4), 0, y - SLAB / 2, DECK.v0 - T - 0.03);
      B.detail.add(neon, tiledBox(0.04, 0.08, DECK.v1 - DECK.v0, 4), DECK.u0 - T - 0.03, y - SLAB / 2, 0);
    }
    // corrimão metálico em cima das muretas
    B.detail.add(m.metal, tiledBox(DECK.u1 - DECK.u0, 0.06, 0.06, 4), 0, y + H + 0.35, DECK.v1 + T / 2);
    if (k > 0) B.detail.add(m.metal, tiledBox(DECK.u1 - DECK.u0, 0.06, 0.06, 4), 0, y + H + 0.35, DECK.v0 - T / 2);
    // muretas das faixas das rampas no andar (o vão) e das pontas fechadas
    for (const [v0, v1] of [[STRIP.A[0] - T, STRIP.A[0]], [STRIP.B[1], STRIP.B[1] + T]]) {
      if (k === TOP && v1 <= STRIP.A[0]) continue;
      B.main.add(m.wall, tiledBox(BLOCK.u1 - BLOCK.u0, H, T, 4), 0, y + H / 2, (v0 + v1) / 2);
      B.detail.add(m.hazard, tiledBox(BLOCK.u1 - BLOCK.u0, 0.1, T + 0.02, 1), 0, y + H + 0.05, (v0 + v1) / 2);
    }
    if (k === TOP) {
      B.main.add(m.wall, tiledBox(BLOCK.u1 - BLOCK.u0, H, T, 4), 0, y + H / 2, STRIP.B[0] - T / 2);
      B.detail.add(m.hazard, tiledBox(BLOCK.u1 - BLOCK.u0, 0.1, T + 0.02, 1), 0, y + H + 0.05, STRIP.B[0] - T / 2);
    }
    for (const [strip, end] of [['A', 0], ['A', 1], ['B', 0], ['B', 1]]) {
      if ((k === TOP && strip === 'A') || stripOpen(strip, end, k) || (k === 0 && strip === 'B')) continue;
      const s = STRIP[strip], u = end ? BLOCK.u1 : BLOCK.u0;
      B.main.add(m.wall, tiledBox(T, H, s[1] - s[0], 4), u, y + H / 2, (s[0] + s[1]) / 2);
      B.detail.add(m.hazard, tiledBox(T + 0.02, 0.4, s[1] - s[0], 1), u, y + H - 0.2, (s[0] + s[1]) / 2);
    }
    if (k < TOP) {
      // pilares (faixa zebrada embaixo, placa do andar em alguns)
      const h = STOREY - SLAB;
      for (const u of COLUMNS_U) for (const side of [-1, 1]) {
        const v = side * (AISLE + 0.3);
        B.main.add(m.wall, tiledBox(0.6, h, 0.6, 4), u, y + h / 2, v);
        B.detail.add(m.hazard, tiledBox(0.63, 0.9, 0.63, 1), u, y + 0.45, v);
        if (u % 16 === 0) {
          const face = v - side * 0.31;
          B.detail.add(m.levelBig[k], quad(...vface(u, face, 0.9, y + 1.9, 0.9, 0, -side), [0, 0, -side], 0, true));
        }
      }
      // vigas na borda das vagas
      for (const side of [-1, 1]) B.main.add(m.wall, tiledBox(DECK.u1 - DECK.u0, 0.55, 0.45, 4), 0, y + STOREY - SLAB - 0.275, side * (AISLE + 0.3));
      // vagas pintadas
      for (const b of parkingBays()) if (b.k === k) B.detail.add(m.bay, quad(...rectAt(b.u, b.v, 2.6, 5, y + 0.012, 0), [0, 1, 0], 0, true));
      // luminárias (LED) no teto deste andar e a mancha de luz no piso (só de noite)
      const lights = [];
      for (let u = -32; u <= 32; u += 8) lights.push([u, AISLE_N], [u, AISLE_S]);
      for (const u of [-30, 30]) for (const v of [-9, 0, 9]) lights.push([u, v]);
      for (const [u, v] of lights) {
        B.detail.add(m.led, tiledBox(1.4, 0.06, 0.28, 4), u, y + STOREY - SLAB - 0.04, v);
        B.detail.add(m.glow, quad(...rectAt(u, v, 6, 6, y + 0.03, 0), [0, 1, 0], 0, true));
      }
      // placas penduradas: o caminho que sobe e o da espiral
      // em cima da entrada da rampa que sobe (virada para quem chega) e na saída para a espiral
      const up = k % 2 === 0 ? [BLOCK.u0 - 0.5, LANE_A, -1] : [BLOCK.u1 + 0.5, LANE_B, 1];
      B.detail.add(m.signUp[k + 1], quad(...vface(up[0], up[1], 4, y + STOREY - SLAB - 0.75, 1, up[2], 0), [up[2], 0, 0], 0, true));
      B.detail.add(m.signHelix, quad(...vface(DECK.u1 - 3, 0, 4, y + STOREY - SLAB - 0.75, 1, -1, 0), [-1, 0, 0], 0, true));
    }
    // pintura: nome do andar na chegada da rampa e setas
    const arrive = k % 2 ? [BLOCK.u1 + 6.5, 0, Math.PI / 2] : [BLOCK.u0 - 6.5, 0, -Math.PI / 2];
    if (k > 0) B.detail.add(m.paintLevel[k], quad(...rectAt(arrive[0], arrive[1], 6, 3, y + 0.013, arrive[2]), [0, 1, 0], 0, true));
    for (const [u, v, a] of [[0, AISLE_N, Math.PI / 2], [0, AISLE_S, -Math.PI / 2], [-16, AISLE_N, Math.PI / 2], [16, AISLE_S, -Math.PI / 2]]) {
      B.detail.add(m.arrow, quad(...rectAt(u, v, 2.6, 4, y + 0.013, a), [0, 1, 0], 0, true));
    }
    // marcas de pneu nas curvas de 180° (as mais usadas)
    for (const u of [BLOCK.u1 + 3.5, BLOCK.u0 - 3.5]) B.detail.add(m.tire, quad(...rectAt(u, 0, 13, 13, y + 0.011, u > 0 ? -Math.PI / 2 : Math.PI / 2), [0, 1, 0], 0, true));
    // grafites nas vigas internas (de frente para a circulação)
    if (k < TOP) {
      const gi = (k * 3) % m.graffiti.length;
      B.detail.add(m.graffiti[gi], quad(...vface(-12, AISLE + 0.06, 5, y + STOREY - SLAB - 1.2, 1.2, 0, -1), [0, 0, -1], 0, true));
      B.detail.add(m.graffiti[(gi + 1) % m.graffiti.length], quad(...vface(12, -AISLE - 0.06, 5, y + STOREY - SLAB - 1.2, 1.2, 0, 1), [0, 0, 1], 0, true));
    }
  }

  /** Rampa k: piso inclinado com concordâncias, parte de baixo, laterais, mureta de fora com LED e setas. */
  #ramp(B, m, k) {
    const [s0, s1] = rampStrip(k), outer = k % 2 ? s1 : s0, dir = k % 2 ? -1 : 1;
    for (let u = BLOCK.u0; u < BLOCK.u1 - 1e-6; u += 1) {
      const a = rampHeight(k, u), b = rampHeight(k, u + 1);
      B.main.add(m.floor, quad([u, a, s0], [u + 1, b, s0], [u + 1, b, s1], [u, a, s1], [0, 1, 0], 4));
      B.main.add(m.ceil, quad([u, a - SLAB, s0], [u + 1, b - SLAB, s0], [u + 1, b - SLAB, s1], [u, a - SLAB, s1], [0, -1, 0], 4));
      for (const v of [s0, s1]) B.main.add(m.wall, quad([u, a - SLAB, v], [u + 1, b - SLAB, v], [u + 1, b, v], [u, a, v], [0, 0, v === s0 ? -1 : 1], 4));
      // mureta de fora (segue a rampa) com o LED na borda de cima
      const w0 = outer + (outer < 0 ? 0 : -0.24), w1 = w0 + 0.24;
      for (const v of [w0, w1]) B.main.add(m.wall, quad([u, a, v], [u + 1, b, v], [u + 1, b + PARAPET, v], [u, a + PARAPET, v], [0, 0, v === w0 ? -1 : 1], 4));
      B.main.add(m.wall, quad([u, a + PARAPET, w0], [u + 1, b + PARAPET, w0], [u + 1, b + PARAPET, w1], [u, a + PARAPET, w1], [0, 1, 0], 4));
      B.detail.add(m.neon[(k + 1) % m.neon.length], quad([u, a + PARAPET + 0.01, w0 + 0.08], [u + 1, b + PARAPET + 0.01, w0 + 0.08], [u + 1, b + PARAPET + 0.01, w1 - 0.08], [u, a + PARAPET + 0.01, w1 - 0.08], [0, 1, 0], 0));
    }
    // setas no piso da rampa (seguindo a inclinação) e a faixa zebrada no começo
    for (const u of [-14, 0, 14]) {
      const corners = rectAt(u, (s0 + s1) / 2, 2.6, 4, 0, dir > 0 ? 0 : Math.PI).map(q => [q[0], rampHeight(k, q[0]) + 0.02, q[2]]);
      B.detail.add(m.arrowRamp, quadUV(corners, [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 0]));
    }
    const base = dir > 0 ? BLOCK.u0 : BLOCK.u1, yb = levelY(k) + 0.015;
    B.detail.add(m.hazard, quad([base - 0.4, yb, s0], [base + 0.4, yb, s0], [base + 0.4, yb, s1], [base - 0.4, yb, s1], [0, 1, 0], 1));
    // grafite na parede central de cada rampa
    const gi = (k * 5 + 2) % m.graffiti.length, n = k % 2 ? 1 : -1, gv = n > 0 ? MEDIAN[1] + 0.02 : MEDIAN[0] - 0.02, mid = rampHeight(k, 0);
    B.detail.add(m.graffiti[gi], quad(...vface(-6, gv, 9, mid + 2.3, 4.2, 0, n), [0, 0, n], 0, true));
    // luminárias embaixo da rampa de cima (a 8,4 m) e no meio da rampa
    for (const u of [-18, -6, 6, 18]) B.detail.add(m.led, tiledBox(0.28, 0.06, 1.6, 4), u, rampHeight(k, u) + 2 * STOREY - SLAB - 0.04, (s0 + s1) / 2);
  }

  /** Parede central entre as faixas (do térreo à cobertura) e as linhas de LED de cada andar. */
  #spine(B, m) {
    const h = levelY(TOP) - BASE_Y - SLAB;
    for (const v of MEDIAN) {
      const n = v < 0 ? -1 : 1;
      B.main.add(m.wall, quad([BLOCK.u0, BASE_Y, v], [BLOCK.u1, BASE_Y, v], [BLOCK.u1, BASE_Y + h, v], [BLOCK.u0, BASE_Y + h, v], [0, 0, n], 4));
      for (let k = 1; k < TOP; k++) B.detail.add(m.neon[k % m.neon.length], tiledBox(BLOCK.u1 - BLOCK.u0, 0.07, 0.03, 4), 0, levelY(k) + 0.6, v + n * 0.02);
    }
    for (const u of [BLOCK.u0, BLOCK.u1]) {
      const n = u < 0 ? -1 : 1;
      B.main.add(m.wall, quad([u, BASE_Y, MEDIAN[0]], [u, BASE_Y, MEDIAN[1]], [u, BASE_Y + h, MEDIAN[1]], [u, BASE_Y + h, MEDIAN[0]], [n, 0, 0], 4));
      for (let k = 0; k < TOP; k++) {   // placa do andar na ponta da parede central (vista nas curvas de 180°)
        B.detail.add(m.levelBig[k], quad(...vface(u + n * 0.02, 0, 3.2, levelY(k) + 2.1, 3.2, n, 0), [n, 0, 0], 0, true));
      }
    }
  }

  /** Térreo: miolo de serviço embaixo da rampa 1 (escada, elevadores, sanitários) com grafites e o placar. */
  #core(B, m) {
    const h = levelY(1) - SLAB - BASE_Y - 0.3, y0 = BASE_Y;
    B.main.add(m.wall, quad([BLOCK.u0, y0, STRIP.B[1]], [BLOCK.u1, y0, STRIP.B[1]], [BLOCK.u1, y0 + h, STRIP.B[1]], [BLOCK.u0, y0 + h, STRIP.B[1]], [0, 0, 1], 4));
    for (const u of [BLOCK.u0, BLOCK.u1]) {
      const n = u < 0 ? -1 : 1;
      B.main.add(m.wall, quad([u, y0, MEDIAN[1]], [u, y0, STRIP.B[1]], [u, y0 + h, STRIP.B[1]], [u, y0 + h, MEDIAN[1]], [n, 0, 0], 4));
    }
    for (const [u, label] of [[-14, m.doorStairs], [-4, m.doorLift], [8, m.doorWc]]) {
      B.detail.add(m.door, quad(...vface(u, STRIP.B[1] + 0.02, 2.2, y0 + 1.1, 2.2, 0, 1), [0, 0, 1], 0, true));
      B.detail.add(label, quad(...vface(u, STRIP.B[1] + 0.03, 2.2, y0 + 2.6, 0.55, 0, 1), [0, 0, 1], 0, true));
    }
    B.detail.add(m.graffiti[0], quad(...vface(16, STRIP.B[1] + 0.02, 12, y0 + 1.9, 3.4, 0, 1), [0, 0, 1], 0, true));
    B.detail.add(m.graffiti[6], quad(...vface(BLOCK.u1 + 0.02, 4, 10, y0 + 1.9, 3.4, 1, 0), [1, 0, 0], 0, true));
  }

  /** A espiral: pista (6 voltas), parte de baixo, mureta de fora com LED, núcleo, pilares em volta, luzes. */
  #helix(B, m) {
    const { cu, cv, r0, r1 } = HELIX, total = HELIX.turns * TAU, n = Math.ceil(HELIX.turns * 72), gap = Math.asin(LINK.v1 / r1) + 0.02;
    const at = (psi, r, dy = 0) => {
      const phi = Math.PI + psi, y = helixHeight(psi) + dy;
      return [cu + r * Math.cos(phi), y, cv + r * Math.sin(phi)];
    };
    const arcLen = psi => psi * HELIX.lane;
    for (let i = 0; i < n; i++) {
      const a = total * i / n, b = total * (i + 1) / n, la = arcLen(a) / 4, lb = arcLen(b) / 4;
      B.main.add(m.floor, quadUV([at(a, r0), at(b, r0), at(b, r1), at(a, r1)], [[0, la], [0, lb], [2, lb], [2, la]], [0, 1, 0]));
      B.main.add(m.ceil, quadUV([at(a, r0, -SLAB), at(b, r0, -SLAB), at(b, r1, -SLAB), at(a, r1, -SLAB)], [[0, la], [0, lb], [2, lb], [2, la]], [0, -1, 0]));
      B.main.add(m.wall, quadUV([at(a, r1, -SLAB), at(b, r1, -SLAB), at(b, r1), at(a, r1)], [[la, 0], [lb, 0], [lb, 0.1], [la, 0.1]], outward(a, b)));
      const pa = ((a % TAU) + TAU) % TAU, pb = ((b % TAU) + TAU) % TAU;
      const open = (pa < gap || pa > TAU - gap || pb < gap || pb > TAU - gap);
      if (!open) {
        const ro = r1 + 0.24;
        B.main.add(m.wall, quadUV([at(a, r1), at(b, r1), at(b, r1, PARAPET), at(a, r1, PARAPET)], [[la, 0], [lb, 0], [lb, 0.27], [la, 0.27]], inward(a, b)));
        B.main.add(m.wall, quadUV([at(a, ro, -SLAB), at(b, ro, -SLAB), at(b, ro, PARAPET), at(a, ro, PARAPET)], [[la, 0], [lb, 0], [lb, 0.35], [la, 0.35]], outward(a, b)));
        B.main.add(m.wall, quadUV([at(a, r1, PARAPET), at(b, r1, PARAPET), at(b, ro, PARAPET), at(a, ro, PARAPET)], [[la, 0], [lb, 0], [lb, 0.06], [la, 0.06]], [0, 1, 0]));
        B.detail.add(m.neon[2], quadUV([at(a, ro + 0.01, PARAPET - 0.12), at(b, ro + 0.01, PARAPET - 0.12), at(b, ro + 0.01, PARAPET - 0.04), at(a, ro + 0.01, PARAPET - 0.04)], [[0, 0], [1, 0], [1, 1], [0, 1]], outward(a, b)));
      }
      // linha central de LED embaixo da volta de cima e faixa amarela no meio da pista
      B.detail.add(m.neon[1], quadUV([at(a, HELIX.lane - 0.06, -SLAB - 0.01), at(b, HELIX.lane - 0.06, -SLAB - 0.01), at(b, HELIX.lane + 0.06, -SLAB - 0.01), at(a, HELIX.lane + 0.06, -SLAB - 0.01)], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, -1, 0]));
      if (i % 2 === 0) B.detail.add(m.lane, quadUV([at(a, r0 + 0.6, 0.012), at(b, r0 + 0.6, 0.012), at(b, r0 + 0.75, 0.012), at(a, r0 + 0.75, 0.012)], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 0]));
    }
    // núcleo de concreto (com grafites) e pilares em volta
    const coreH = levelY(TOP) + PARAPET + 2 - BASE_Y;
    B.main.add(m.wallCore, new CylinderGeometry(r0, r0, coreH, 40, 1, false), cu, BASE_Y + coreH / 2, cv);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI + 0.6 + i * (TAU - 1.2) / 5, nx = Math.cos(a), nz = Math.sin(a), gu = cu + (r0 + 0.05) * nx, gv = cv + (r0 + 0.05) * nz;
      B.detail.add(m.graffiti[(i * 2 + 3) % m.graffiti.length], quad(...vface(gu, gv, 5, helixHeight((a - Math.PI) + TAU * (1 + i % 4)) + 2.2, 2.5, nx, nz), [nx, 0, nz], 0, true));
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.PI + gap + 0.15 + i * (TAU - 2 * gap - 0.3) / 11, pu = cu + (r1 + 0.9) * Math.cos(a), pv = cv + (r1 + 0.9) * Math.sin(a);
      B.main.add(m.wall, tiledBox(0.6, levelY(TOP) - BASE_Y, 0.6, 4), pu, BASE_Y + (levelY(TOP) - BASE_Y) / 2, pv);
    }
    // ligações (lajes curtas entre cada andar e a espiral)
    for (let k = 0; k < LEVELS; k++) {
      const pts = [];
      for (const u of [LINK.u0, (LINK.u0 + LINK.u1) / 2, LINK.u1]) for (const v of [LINK.v0, 0, LINK.v1]) {
        const list = floorsAt(u + (u === LINK.u0 ? 0.01 : 0), v);
        pts.push([u, pickFloor(list, levelY(k) + 0.05, 0.6) ?? levelY(k), v]);
      }
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        const p = (i, j) => pts[i * 3 + j];
        B.main.add(m.floor, quad(p(a, b), p(a + 1, b), p(a + 1, b + 1), p(a, b + 1), [0, 1, 0], 4));
        if (k > 0) B.main.add(m.ceil, quad(...[p(a, b), p(a + 1, b), p(a + 1, b + 1), p(a, b + 1)].map(q => [q[0], q[1] - SLAB, q[2]]), [0, -1, 0], 4));
      }
      for (const v of [LINK.v0 - 0.15, LINK.v1 + 0.15]) B.main.add(m.wall, tiledBox(LINK.u1 - LINK.u0, PARAPET, 0.3, 4), (LINK.u0 + LINK.u1) / 2, levelY(k) + PARAPET / 2, v);
    }
    // batentes: no térreo depois da saída e na cobertura antes da entrada
    for (const [da, k] of [[0.16, 0], [-0.16, TOP]]) {
      const a = Math.PI + da, rm = (r0 + r1) / 2;
      B.main.add(m.hazard, tiledBox(0.4, PARAPET + 0.4, r1 - r0, 1), cu + rm * Math.cos(a), levelY(k) + (PARAPET + 0.4) / 2, cv + rm * Math.sin(a), 0, Math.PI / 2 - a, 0);
    }
  }

  /** Cobertura: postes de luz, mirante com bancos e grade, caixa d'água e o letreiro. */
  #roof(B, m) {
    const y = levelY(TOP);
    for (const [u, v] of [[-34, -20], [-12, -20], [12, -20], [34, -20], [-34, 20], [0, 20], [34, 20], [34, 0]]) {
      B.main.add(m.metal, tiledBox(0.22, 7, 0.22, 4), u, y + 3.5, v);
      B.detail.add(m.metal, tiledBox(1.6, 0.2, 0.5, 4), u + (v === 0 ? -0.7 : 0), y + 7, v - Math.sign(v || 1) * 0.7);
      B.detail.add(m.led, tiledBox(1.3, 0.05, 0.36, 4), u + (v === 0 ? -0.7 : 0), y + 6.88, v - Math.sign(v || 1) * 0.7);
      B.detail.add(m.glow, quad(...rectAt(u, v - Math.sign(v || 1) * 4, 12, 12, y + 0.03, 0), [0, 1, 0], 0, true));
    }
    // mirante (lado norte, longe das provas): piso elevado, grade e bancos
    const d = { u0: -32, u1: -8, v0: 14, v1: 21 };
    B.main.add(m.wood, tiledBox(d.u1 - d.u0, 0.45, d.v1 - d.v0, 4), (d.u0 + d.u1) / 2, y + 0.225, (d.v0 + d.v1) / 2);
    B.detail.add(m.metal, tiledBox(d.u1 - d.u0, 0.06, 0.06, 4), (d.u0 + d.u1) / 2, y + 1.45, d.v0);
    for (let u = d.u0; u <= d.u1; u += 2) B.detail.add(m.metal, tiledBox(0.06, 1, 0.06, 4), u, y + 0.95, d.v0);
    for (const u of [-28, -20, -12]) B.detail.add(m.wood, tiledBox(3, 0.45, 0.6, 4), u, y + 0.45 + 0.225, 19);
    B.detail.add(m.textMirante, quad(...rectAt(-20, 16.5, 8, 2, y + 0.46, Math.PI / 2), [0, 1, 0], 0, true));
    // caixa d'água e casa de máquinas
    B.main.add(m.wall, tiledBox(6, 3.2, 5, 4), 30, y + 1.6, 18);
    B.main.add(m.metal, new CylinderGeometry(1.6, 1.6, 2.4, 20), 30, y + 4.4, 18);
    // pintura da cobertura: faixa de largada geral, setas e o "C" grande
    B.detail.add(m.levelBigFloor, quad(...rectAt(0, -16, 12, 6, y + 0.013, 0), [0, 1, 0], 0, true));
    for (const u of [-10, 10]) B.detail.add(m.arrow, quad(...rectAt(u, LANE_A, 2.6, 4, y + 0.013, -Math.PI / 2), [0, 1, 0], 0, true));
  }

  /** Letreiro VERTICAL PARK (neon, no alto da frente), aletas verticais e a placa da entrada. */
  #facade(B, m) {
    const y = levelY(TOP) + PARAPET;
    // estrutura do letreiro e as letras (tubo e halo)
    B.main.add(m.metal, tiledBox(30, 0.25, 0.25, 4), -6, y + 0.2, DECK.v0 - 0.6);
    for (const u of [-20, -6, 8]) B.main.add(m.metal, tiledBox(0.2, 5, 0.2, 4), u, y + 2.4, DECK.v0 - 0.6);
    B.detail.add(m.sign, quad(...vface(-6, DECK.v0 - 0.75, 28, y + 2.7, 7, 0, -1), [0, 0, -1], 0, true));
    B.detail.add(m.signHalo, quad(...vface(-6, DECK.v0 - 0.85, 30, y + 2.7, 8.5, 0, -1), [0, 0, -1], 0, true));
    // aletas verticais na frente
    for (let u = -32; u <= 32; u += 8) B.main.add(m.wall, tiledBox(0.35, levelY(TOP) + PARAPET - BASE_Y, 1.2, 4), u, BASE_Y + (levelY(TOP) + PARAPET - BASE_Y) / 2, DECK.v0 - 0.85);
    // placa do portão
    B.detail.add(m.signGate, quad(...vface((ENTRANCE.u0 + ENTRANCE.u1) / 2, DECK.v0 - 0.3, 9, BASE_Y + 3.4, 1.4, 0, -1), [0, 0, -1], 0, true));
    B.main.add(m.wall, tiledBox(ENTRANCE.u1 - ENTRANCE.u0, 0.5, 0.5, 4), (ENTRANCE.u0 + ENTRANCE.u1) / 2, BASE_Y + 3.9, DECK.v0 - 0.1);
  }

  #scoreboard(root, m) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024, canvas.height = 640;
    this.board = { canvas, texture: new CanvasTexture(canvas) };
    this.board.texture.colorSpace = SRGBColorSpace;
    const mat = new MeshBasicMaterial({ map: this.board.texture });
    m.board = mat;
    const b = new MeshBatcher();
    // na parede oeste do miolo do térreo: quem desce a circulação norte para a curva de 180° vê o placar
    b.add(mat, quad(...vface(BLOCK.u0 - 0.03, 4, 7.5, BASE_Y + 2.45, 4.7, -1, 0), [-1, 0, 0], 0, true));
    b.add(m.metal, tiledBox(0.2, 5.1, 7.9, 4), BLOCK.u0 - 0.12, BASE_Y + 2.45, 4);
    b.build(root);
    this.#drawBoard();
  }

  #drawBoard() {
    if (!this.board) return;
    const rows = this.records?.length ? this.records : [{ name: 'Corra para aparecer aqui', holder: '', value: '' }];
    TX.drawScoreboard(this.board.canvas.getContext('2d', CPU_CANVAS), this.board.canvas.width, this.board.canvas.height, rows.slice(0, 6), this.night);
    this.board.texture.needsUpdate = true;
  }

  // ------------------------------------------------------------------ carros estacionados
  async #loadCars() {
    const c = this.cars, ids = [...new Set(c.plan.map(p => p.id))], models = new Map();
    await Promise.all(ids.map(async id => {
      try {
        const gltf = await c.source.acquire(id);
        c.acquired.push(id);
        models.set(id, gltf);
      } catch (err) {
        console.warn('Carro estacionado do Vertical Park não carregou:', id, err);
      }
    }));
    if (!this.root) return;
    const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(1, 1, 1), _c = new Color(), UP = new Vector3(0, 1, 0);
    for (const [id, gltf] of models) {
      const list = c.plan.filter(p => p.id === id), meshes = [];
      for (const part of buildStaticCar(gltf, VEHICLES[id])) {
        const mesh = new InstancedMesh(part.geometry, part.material, list.length);
        mesh.castShadow = false;                 // sem sombra projetada: metade do custo (e a laje já faz sombra)
        mesh.receiveShadow = true;
        if (part.material.transparent) mesh.renderOrder = 2;
        list.forEach((p, i) => {
          _m.compose(_p.set(p.u, levelY(p.k), p.v), _q.setFromAxisAngle(UP, p.yaw), _s);
          mesh.setMatrixAt(i, _m);
          if (part.paint) mesh.setColorAt(i, _c.set(p.color));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.matrixAutoUpdate = false;
        c.group.add(mesh);
        mesh.updateMatrixWorld(true);
        meshes.push(mesh);
      }
      c.lods.push(new ParkedCarsLod(meshes));
    }
    c.ready = true;
  }

  // ------------------------------------------------------------------ materiais
  /** Uma textura por etapa: juntas, elas levavam mais de 100 ms. */
  *#materials() {
    if (this.m) return this.m;
    const std = (map, extra = {}) => new MeshStandardMaterial({ map, roughness: 0.85, ...extra });
    const paint = (map, extra = {}) => new MeshStandardMaterial({
      map, transparent: true, forceSinglePass: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, ...extra,
    });
    const neonMat = hex => {
      const mat = new MeshBasicMaterial({ color: hex });
      mat.userData.on = new Color(hex);
      return mat;
    };
    const each = function* (list, make) {
      const out = [];
      for (const [k, v] of list.entries()) yield, out.push(make(v, k));
      return out;
    };
    const one = function* (make) { yield; return make(); };
    const wallTex = TX.wallConcrete(), coreTex = wallTex.clone();
    coreTex.repeat.set(Math.PI * 2 * HELIX.r0 / 4, (levelY(TOP) + 3) / 4);
    coreTex.needsUpdate = true;
    yield;
    const floorTex = TX.floorConcrete();
    yield;
    const signTex = neonTextTexture('VERTICAL PARK', { width: 2048, height: 512, size: 300, color: '#ff2e88', lines: ['VERTICAL', 'PARK'] });
    yield;
    const haloTex = neonTextTexture('VERTICAL PARK', { width: 2048, height: 512, size: 300, color: '#ff2e88', lines: ['VERTICAL', 'PARK'], mode: 'halo' });
    yield;
    const arrowTex = TX.arrowPaint();
    const m = {
      floor: std(floorTex, { roughness: 0.72, side: DoubleSide }),
      ceil: yield* one(() => std(TX.ceilingConcrete(), { roughness: 0.95, side: DoubleSide })),
      wall: std(wallTex, { side: DoubleSide }),
      wallCore: std(coreTex),
      asphalt: std(floorTex, { color: 0x55585c, roughness: 0.92 }),
      hazard: yield* one(() => std(TX.hazard(), { roughness: 0.6 })),
      metal: new MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.45, metalness: 0.7 }),
      wood: new MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.8 }),
      glass: new MeshStandardMaterial({ color: 0x1b2a33, roughness: 0.1, metalness: 0.5 }),
      led: new MeshBasicMaterial({ color: 0xf4f7ff }),
      glow: yield* one(() => new MeshBasicMaterial({ map: radialGlowTexture(), color: 0xfff1d6, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })),
      neon: ACCENTS.map(neonMat),
      bay: yield* one(() => paint(TX.bayPaint())),
      arrow: paint(arrowTex),
      arrowRamp: paint(arrowTex),
      lane: new MeshBasicMaterial({ color: 0xe8b81a }),
      tire: yield* one(() => paint(TX.tireMarks(), { roughness: 0.9 })),
      textEntrada: yield* one(() => paint(TX.textPaint('ENTRADA'))),
      textMirante: yield* one(() => paint(TX.textPaint('MIRANTE', 'rgba(255,212,0,.9)'))),
      paintLevel: yield* each(LEVEL_NAMES, (n, k) => paint(TX.textPaint(LEVEL_CODES[k] === 'C' ? 'COBERTURA' : LEVEL_CODES[k], ACCENTS[k], LEVEL_CODES[k] === 'C' ? 90 : 170))),
      levelBigFloor: yield* one(() => paint(TX.textPaint('COBERTURA', 'rgba(255,255,255,.85)', 92))),
      levelBig: yield* each(LEVEL_NAMES, (n, k) => new MeshBasicMaterial({ map: TX.levelSign(LEVEL_CODES[k], n, ACCENTS[k]) })),
      signUp: yield* each(LEVEL_NAMES, (n, k) => new MeshBasicMaterial({ map: TX.directionSign(k === TOP ? 'SOBE · COBERTURA' : 'SOBE · ' + LEVEL_CODES[k], k % 2 ? '◀' : '▶', ACCENTS[k]) })),
      signHelix: yield* one(() => new MeshBasicMaterial({ map: TX.directionSign('ESPIRAL · DESCE', '▼', '#ff2e88') })),
      signGate: yield* one(() => new MeshBasicMaterial({ map: TX.directionSign('VERTICAL PARK · ENTRADA', '▲', '#19e3ff') })),
      sign: new MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.35, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
      signHalo: new MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, forceSinglePass: true }),
      door: new MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.5 }),
      doorStairs: yield* one(() => new MeshBasicMaterial({ map: TX.directionSign('ESCADA', '⇅', '#2bd96b') })),
      doorLift: yield* one(() => new MeshBasicMaterial({ map: TX.directionSign('ELEVADORES', '⇵', '#19e3ff') })),
      doorWc: yield* one(() => new MeshBasicMaterial({ map: TX.directionSign('SANITÁRIOS', '●', '#ffd400') })),
      graffiti: yield* each(GRAFFITI, (w, i) => paint(TX.graffiti(w, 1000 + i * 77), { polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.8, side: DoubleSide })),
    };
    return (this.m = m);
  }
}

// ---------------------------------------------------------------------- lajes
/** Retângulos [u0, v0, u1, v1] da laje do andar k (o prédio inteiro menos o vão das rampas). */
function slabRects(k) {
  const { u0, u1, v0, v1 } = DECK;
  if (k === TOP) {
    return [[u0, v0, u1, STRIP.B[0]], [u0, STRIP.B[1], u1, v1], [u0, STRIP.B[0], BLOCK.u0, STRIP.B[1]], [BLOCK.u1, STRIP.B[0], u1, STRIP.B[1]]];
  }
  return [[u0, v0, u1, STRIP.A[0]], [u0, STRIP.B[1], u1, v1], [u0, STRIP.A[0], BLOCK.u0, STRIP.B[1]], [BLOCK.u1, STRIP.A[0], u1, STRIP.B[1]]];
}

/** Bordas da laje que ficam à vista (bordas de fora e do vão das rampas): [u0, v0, u1, v1, normal]. */
function slabEdges(k) {
  const { u0, u1, v0, v1 } = DECK, e = [[u0, v0, u1, v0, [0, 0, -1]], [u0, v1, u1, v1, [0, 0, 1]], [u0, v0, u0, v1, [-1, 0, 0]], [u1, v0, u1, v1, [1, 0, 0]]];
  const hole = k === TOP ? [BLOCK.u0, STRIP.B[0], BLOCK.u1, STRIP.B[1]] : [BLOCK.u0, STRIP.A[0], BLOCK.u1, STRIP.B[1]];
  e.push([hole[0], hole[1], hole[2], hole[1], [0, 0, 1]], [hole[0], hole[3], hole[2], hole[3], [0, 0, -1]]);
  return e;
}

// ---------------------------------------------------------------------- geometria
/** Quadrilátero com UV em metros (÷ size); a normal (dica) escolhe o sentido. size 0: UV 0..1. flip: espelha u. */
function quad(a, b, c, d, normal, size = 4, unit = false) {
  let uv;
  if (unit || !size) uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  else if (Math.abs(normal[1]) > 0.5) uv = [a, b, c, d].map(p => [p[0] / size, p[2] / size]);   // projeta no plano da face
  else if (Math.abs(normal[0]) > 0.5) uv = [a, b, c, d].map(p => [p[2] / size, p[1] / size]);
  else uv = [a, b, c, d].map(p => [p[0] / size, p[1] / size]);
  return quadUV([a, b, c, d], uv, normal);
}

function quadUV(corners, uv, normal) {
  let [a, b, c, d] = corners, [ua, ub, uc, ud] = uv;
  const n = cross(sub(b, a), sub(d, a));
  if (n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] < 0) [b, d] = [d, b], [ub, ud] = [ud, ub];
  const nn = cross(sub(b, a), sub(d, a)), len = Math.hypot(...nn) || 1;
  const N = [nn[0] / len, nn[1] / len, nn[2] / len];
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
  g.setAttribute('normal', new Float32BufferAttribute([...N, ...N, ...N, ...N], 3));
  g.setAttribute('uv', new Float32BufferAttribute([...ua, ...ub, ...uc, ...ud], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** Parede vertical de (u0, v0) a (u1, v1), de y0 a y1. */
function wallQuad(u0, v0, u1, v1, y0, y1, normal) {
  return quad([u0, y0, v0], [u1, y0, v1], [u1, y1, v1], [u0, y1, v0], normal, 4);
}

/**
 * Cantos de uma pintura deitada no piso (centro u, v): o alto da imagem aponta para a direção a (quem anda nessa
 * direção lê a pintura de pé); w atravessado, l ao longo de a. Normal para cima, sem espelhar.
 */
function rectAt(u, v, w, l, y, a) {
  const fx = Math.cos(a), fz = Math.sin(a), rx = -fz, rz = fx, hw = w / 2, hl = l / 2;
  const p = (x, z) => [u + rx * x + fx * z, y, v + rz * x + fz * z];
  return [p(-hw, -hl), p(hw, -hl), p(hw, hl), p(-hw, hl)];
}

/** Cantos de um plano de pé (centro u, v, y; largura × altura) virado para a normal (nx, nz), sem espelhar. */
function vface(u, v, w, y, h, nx, nz) {
  const wx = nz, wz = -nx, hw = w / 2, hh = h / 2;
  return [[u - wx * hw, y - hh, v - wz * hw], [u + wx * hw, y - hh, v + wz * hw], [u + wx * hw, y + hh, v + wz * hw], [u - wx * hw, y + hh, v - wz * hw]];
}

/** Caixa com UV em metros (÷ size) em todas as faces. */
function tiledBox(w, h, d, size) {
  const g = new BufferGeometry(), P = [], N = [], U = [], I = [];
  const face = (corners, n, du, dv) => {
    const base = P.length / 3;
    for (const c of corners) P.push(...c), N.push(...n);
    U.push(0, 0, du / size, 0, du / size, dv / size, 0, dv / size);
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const x = w / 2, y = h / 2, z = d / 2;
  face([[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]], [1, 0, 0], d, h);
  face([[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]], [-1, 0, 0], d, h);
  face([[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]], [0, 1, 0], w, d);
  face([[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]], [0, -1, 0], w, d);
  face([[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [0, 0, 1], w, h);
  face([[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]], [0, 0, -1], w, h);
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const outward = (a, b) => { const m = Math.PI + (a + b) / 2; return [Math.cos(m), 0, Math.sin(m)]; };
const inward = (a, b) => { const o = outward(a, b); return [-o[0], 0, -o[2]]; };
const cellKey = (i, j) => i * 100003 + j;

/** Carros estacionados: modelos e cores sorteados com semente fixa (todos veem os mesmos), 2 por andar do térreo ao 3º. */
function planParked(seed) {
  let s = seed >>> 0;
  const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const ids = PARKED_MODELS.filter(id => VEHICLES[id]?.model);
  const out = [];
  for (let i = 0; i < PARKED && ids.length; i++) {
    const level = parkingBays().filter(b => b.k === Math.floor(i / 2) && !out.some(o => o.k === b.k && Math.abs(o.u - b.u) < 6));
    const b = level[Math.floor(rand() * level.length)];
    if (!b) continue;
    const id = ids[i % ids.length], config = VEHICLES[id], colors = config.colors?.length ? config.colors : ['#8a8d91'];
    const half = config.bodyHalfSize || [0.9, 2.2];
    // de frente para a circulação (alguns de ré): o carro olha para +z local com giro 0
    const reversed = rand() < 0.3, yaw = (b.side > 0 ? Math.PI : 0) + (reversed ? Math.PI : 0);
    out.push({ id, k: b.k, u: b.u, v: b.v, half: [half[0] + 0.1, half[1] + 0.1], yaw, color: colors[Math.floor(rand() * colors.length)] });
  }
  return out;
}
