import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry,
  DoubleSide,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBatcher, canvasTexture, radialGlowTexture, noise } from '../club/ClubGeometry.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import { siteRect } from '../maps/terrain/sites.js';
import { mulberry32 } from '../club/ClubLayout.js';
import {
  RESIDENCE_LAYOUT as L, RES_LOT_Y as Y0, GATES, GATE_LINE, GARAGE_BAYS, GARAGE_COVER, CAMERA_CEILING,
  residenceWorldPoint, residenceToLocal, residenceBlocks, residenceFloorAt, residenceSolids, gateLeafSegment, gateLeafAngle,
  pushOutOfLocalRect, pushOutOfSegment, localDirection, worldVector, nearResidence,
} from './ResidenceLayout.js';

const PI = Math.PI, HALF = PI / 2;
const B = L.building, G = L.garage, T = L.tower, LV = L.levels;
const FRONT = B.v1;                                    // plano da fachada (sobre a garagem)
const FFL = level => LV.first + (level - 1) * LV.step;  // piso acabado do andar (1 ou 2)
const WINDOW_U = [[-4.55, -3.05], [1.45, 2.95]];       // janelas da fachada (esquerda e direita)
const SMALL_U = [-1.1, -0.5];                          // aberturas do volume da escada
/** Varandas da lateral direita (alternadas entre os andares, como no prédio de referência). */
const BALCONIES = [
  { level: 1, v0: -5.2, v1: -3.2 }, { level: 1, v0: -12.0, v1: -10.0 },
  { level: 2, v0: -6.4, v1: -4.4, panel: true }, { level: 2, v0: -13.2, v1: -11.2 },
];
const PERSON_R = 0.32;
const GATE_SPEED = 0.55;                               // fração por segundo (≈ 1,8 s para abrir)

/**
 * Residência do protagonista por fora: um "extra" do CityMap (como a boate e a oficina). Prédio de
 * três pavimentos com fachada bege desgastada, volume central cinza da escada com as aberturas
 * pequenas, janelas de veneziana branca, varandas laterais com guarda-corpo escuro e lajes
 * projetadas, platibanda com a caixa da escada acima dela, antena parabólica; no térreo, a garagem
 * aberta (pilares, vigas, piso cerâmico bege, parede cinza com a porta de alumínio) atrás de portões
 * de barras verticais pendurados numa treliça, a rampa de acesso, o corredor lateral e os muros.
 *
 * Funciona de verdade: os portões abrem e fecham (folhas giram nas dobradiças e colidem), o carro
 * entra, estaciona nas vagas e sai; a pé dá para ir do portão social até a porta de alumínio. A
 * colisão é feita aqui mesmo (collide), com o raio certo para pessoa e um carro de três círculos,
 * em vez dos retângulos genéricos do mapa (que valem 1,05 m para tudo e não deixariam passar pelo
 * portão social). Interiores não são desenhados daqui: escadaria e apartamento são cenários próprios.
 */
export class ResidenceExterior {
  constructor(map) {
    this.map = map;
    this.x = L.x;
    this.z = L.z;
    this.lighting = new ExteriorLighting();
    this.root = new Group();
    this.root.name = 'Residência do protagonista (exterior)';
    this.root.position.set(L.x, 0, L.z);
    this.root.rotation.y = L.rotation;
    this.detail = [];
    this.solids = residenceSolids();
    this.gates = {
      car: { open: 0, target: 0, pivots: [] },
      walk: { open: 0, target: 0, pivots: [] },
    };
    this.carHalf = [0.86, 2.2];       // meia largura e meio comprimento do carro do jogador (o manager atualiza)
    this.segments = [];               // folhas dos portões na posição atual (para a colisão)
    this.#updateSegments();
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r, rect) {
    return residenceBlocks(x, z, r, rect);
  }

  /** Rebaixo do meio-fio em frente ao portão da garagem (a rampa do lote começa rente ao asfalto). */
  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada (TerrainField.addSite). */
  terrainSites() {
    return [siteRect('residência', residenceWorldPoint, { ...L.footprint, v1: 0 }, this.driveways()[0])];
  }

  driveways() {
    const p = residenceWorldPoint(-2.35, L.sidewalk);   // meio-fio: frente do lote (v = 0) + calçada
    return [[p.x, p.z, 3.0, 0, 100]];
  }

  surface(x, z, out) {
    const y = residenceFloorAt(x, z);
    if (y === null) return;
    out.onRoad = true;
    out.height = Math.max(out.height, y);
  }

  *buildSteps() {
    const chunk = this.map.chunks.at(L.x, L.z);
    this.root.position.y = this.map.siteY?.(L.x, L.z) ?? 0;   // relevo: na cota do sítio
    chunk.group.add(this.root);
    this.m = this.#materials();
    yield;
    yield;
    this.#ground();
    yield;
    this.#walls();
    yield;
    this.#shell();
    yield;
    this.#facade();
    yield;
    this.#sides();
    yield;
    this.#roof();
    yield;
    this.#garage();
    yield;
    this.#gates();
    for (const mesh of this.detail) chunk.detail.push(mesh);
    this.lighting.setNight(false);
  }

  /** As folhas dos portões giram: voltam a ter matrizes atualizadas. */
  unfreeze() {
    for (const g of Object.values(this.gates)) for (const p of g.pivots) p.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = true; });
  }

  setNight(night) {
    this.lighting.setNight(night);
  }

  /** Pessoas (círculo) e o carro (três círculos ao longo do comprimento) contra paredes, pilares e portões. */
  collide(body) {
    if (!nearResidence(body.x, body.z, 34)) return;
    const local = residenceToLocal(body.x, body.z);
    if (local.u < -10 || local.u > 10 || local.v < -28 || local.v > 7) return;
    const car = body.grounded === undefined;   // o estado do carro não tem "grounded"; o corpo a pé tem
    const acc = this.#acc;
    acc.u = local.u, acc.v = local.v;
    if (car) {
      const dir = localDirection(body.h), r = this.carHalf[0] + 0.02, off = Math.max(0, this.carHalf[1] - this.carHalf[0]);
      for (let pass = 0; pass < 2; pass++) {
        for (const s of this.solids) this.#pushCar(acc, dir, r, off, s, false);
        for (const s of this.segments) this.#pushCar(acc, dir, r, off, s, true);
      }
    } else {
      const p = this.#out;
      for (const s of this.solids) if (pushOutOfLocalRect(acc.u, acc.v, PERSON_R, s, p) > 0) acc.u += p.u, acc.v += p.v;
      for (const s of this.segments) if (pushOutOfSegment(acc.u, acc.v, PERSON_R, s, p) > 0) acc.u += p.u, acc.v += p.v;
    }
    const du = acc.u - local.u, dv = acc.v - local.v;
    if (!du && !dv) return;
    const w = worldVector(du, dv), len = Math.hypot(w.x, w.z);
    body.x += w.x;
    body.z += w.z;
    const nx = w.x / len, nz = w.z / len, vn = body.vx * nx + body.vz * nz;
    if (vn < 0) {
      body.vx = (body.vx - (car ? 1.3 : 1) * vn * nx) * (car ? 0.8 : 1);
      body.vz = (body.vz - (car ? 1.3 : 1) * vn * nz) * (car ? 0.8 : 1);
      if (car) body.r *= 0.6;
    }
  }

  /** O círculo do carro que mais entra no obstáculo dita o empurrão (o carro anda inteiro). */
  #pushCar(acc, dir, r, off, obstacle, segment) {
    const out = this.#out;
    let best = 0, bu = 0, bv = 0;
    for (let i = -1; i <= 1; i++) {
      const u = acc.u + dir.u * off * i, v = acc.v + dir.v * off * i;
      const pen = segment ? pushOutOfSegment(u, v, r, obstacle, out) : pushOutOfLocalRect(u, v, r, obstacle, out);
      if (pen > best) best = pen, bu = out.u, bv = out.v;
    }
    acc.u += bu, acc.v += bv;
  }

  #out = { u: 0, v: 0 };
  #acc = { u: 0, v: 0 };

  /**
   * Câmera perto do prédio: dentro da garagem não sobe acima da laje (senão entraria nos apartamentos,
   * que por fora são uma casca). O teto é medido do piso do lote: com relevo, soma a cota do sítio.
   */
  constrainCamera(camera) {
    const p = camera.position, top = this.root.position.y + CAMERA_CEILING;
    if (!nearResidence(p.x, p.z, 30) || p.y <= top) return;
    const { u, v } = residenceToLocal(p.x, p.z), C = GARAGE_COVER;
    if (u > C.u0 && u < C.u1 && v > C.v0 && v < C.v1) {
      p.y = top;
      camera.updateMatrixWorld();
    }
  }

  // ------------------------------------------------------------------ portões
  /** Abre (true) ou fecha (false) o portão de carro ('car') ou o social ('walk'). */
  setGate(id, open) {
    const g = this.gates[id];
    if (g) g.target = open ? 1 : 0;
  }

  gateOpen(id) {
    return this.gates[id]?.target === 1;
  }

  /** Anima as folhas (chamado a cada quadro pelo ResidenceManager). */
  tick(dt) {
    let moved = false;
    for (const [id, g] of Object.entries(this.gates)) {
      if (g.open === g.target) continue;
      const step = GATE_SPEED * dt;
      g.open = g.target > g.open ? Math.min(g.target, g.open + step) : Math.max(g.target, g.open - step);
      const eased = g.open * g.open * (3 - 2 * g.open);
      GATES[id].leaves.forEach((leaf, i) => {
        const p = g.pivots[i];
        if (!p) return;
        p.rotation.y = gateLeafAngle(leaf, eased);
      });
      moved = true;
    }
    if (moved) this.#updateSegments();
    return moved;
  }

  #updateSegments() {
    this.segments.length = 0;
    for (const [id, g] of Object.entries(this.gates)) {
      const eased = g.open * g.open * (3 - 2 * g.open);
      for (const leaf of GATES[id].leaves) this.segments.push(gateLeafSegment(leaf, eased));
    }
  }

  /** Ícone no minimapa e no mapa do GPS: casinha laranja com "4". */
  drawMapTop(g, P2, k) {
    const c = residenceWorldPoint(-0.8, -8), [x, y] = P2(c.x, c.z), r = Math.max(5, 8 * k * 4);
    g.fillStyle = '#ff8a1f';
    g.strokeStyle = '#ffffff';
    g.lineWidth = Math.max(1.2, r * 0.16);
    g.beginPath();
    g.moveTo(x, y - r * 1.05);
    g.lineTo(x + r, y - r * 0.1);
    g.lineTo(x + r * 0.72, y - r * 0.1);
    g.lineTo(x + r * 0.72, y + r * 0.85);
    g.lineTo(x - r * 0.72, y + r * 0.85);
    g.lineTo(x - r * 0.72, y - r * 0.1);
    g.lineTo(x - r, y - r * 0.1);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = `bold ${Math.round(r * 1.05)}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('4', x, y + r * 0.38);
  }

  dispose() {}

  // ------------------------------------------------------------------ materiais (compartilhados por tudo)
  #materials() {
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    const rand = mulberry32(161);
    const plaster = (base, spots, size = 512) => canvasTexture(size, size, (g, w, h) => {
      noise(g, w, h, base, size * 14, 0.035, 2);
      for (let k = 0; k < spots; k++) {          // manchas e retoques de pintura (fachada velha)
        const x = rand() * w, y = rand() * h, rx = 20 + rand() * 90, ry = 10 + rand() * 60;
        const grad = g.createRadialGradient(x, y, 2, x, y, Math.max(rx, ry));
        const dark = rand() > 0.35;
        grad.addColorStop(0, dark ? 'rgba(70,55,35,0.06)' : 'rgba(255,250,235,0.06)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x - rx * 1.5, y - ry * 1.5, rx * 3, ry * 3);
      }
      g.strokeStyle = 'rgba(60,50,40,0.10)';      // trincas finas no reboco
      g.lineWidth = 1;
      for (let k = 0; k < 6; k++) {
        let x = rand() * w, y = rand() * h;
        g.beginPath(), g.moveTo(x, y);
        for (let s = 0; s < 5; s++) x += (rand() - 0.5) * 40, y += rand() * 30, g.lineTo(x, y);
        g.stroke();
      }
    });
    const beige = plaster('#d9c59f', 40);
    const grey = plaster('#8f918e', 12, 256);
    const white = plaster('#e7e4db', 20, 256);
    const shutter = canvasTexture(128, 256, (g, w, h) => {     // veneziana branca (palhetas horizontais)
      g.fillStyle = '#f1f0ea', g.fillRect(0, 0, w, h);
      for (let y = 6; y < h - 6; y += 9) {
        g.fillStyle = 'rgba(120,120,115,0.55)', g.fillRect(6, y + 6, w - 12, 2);
        g.fillStyle = 'rgba(255,255,255,0.8)', g.fillRect(6, y, w - 12, 2);
      }
      g.strokeStyle = '#d9d8d0', g.lineWidth = 6, g.strokeRect(3, 3, w - 6, h - 6);
    }, { wrap: false });
    const glass = canvasTexture(64, 128, (g, w, h) => {         // vidro com o reflexo do céu
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#5d6d78'), grad.addColorStop(0.45, '#2c353c'), grad.addColorStop(1, '#1b2126');
      g.fillStyle = grad, g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,0.08)', g.fillRect(w * 0.15, 0, w * 0.12, h);
    }, { wrap: false });
    const tiles = canvasTexture(256, 256, (g, w, h) => {        // cerâmica bege da garagem (45 × 45 cm)
      const n = 4, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const k = rand();
        g.fillStyle = `rgb(${212 + k * 22 | 0},${176 + k * 22 | 0},${138 + k * 18 | 0})`;
        g.fillRect(i * s, j * s, s, s);
        for (let q = 0; q < 160; q++) {
          const c = rand() * 40 - 20;
          g.fillStyle = `rgba(${160 + c | 0},${120 + c | 0},${90 + c | 0},0.10)`;
          g.fillRect(i * s + rand() * s, j * s + rand() * s, 3, 3);
        }
      }
      g.strokeStyle = '#c9c1b2', g.lineWidth = 2;
      for (let k = 0; k <= n; k++) g.beginPath(), g.moveTo(0, k * s), g.lineTo(w, k * s), g.moveTo(k * s, 0), g.lineTo(k * s, h), g.stroke();
    });
    const concrete = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#a3a198', 9000, 0.07, 2);
      g.strokeStyle = 'rgba(70,70,65,0.35)', g.lineWidth = 1.5;
      g.beginPath(), g.moveTo(0, h * 0.6), g.lineTo(w * 0.3, h * 0.55), g.lineTo(w * 0.55, h * 0.7), g.lineTo(w, h * 0.62), g.stroke();
    });
    const aluminium = canvasTexture(128, 256, (g, w, h) => {    // porta de alumínio: vidro canelado em cima, venezianas embaixo
      g.fillStyle = '#c8ccce', g.fillRect(0, 0, w, h);
      const bands = [[18, 44], [52, 78], [86, 112], [120, 146]];
      for (const [a, b] of bands) {
        const grad = g.createLinearGradient(0, a, 0, b);
        grad.addColorStop(0, '#3b4247'), grad.addColorStop(1, '#262c30');
        g.fillStyle = grad, g.fillRect(12, a, w - 24, b - a);
        g.fillStyle = 'rgba(255,255,255,0.12)';
        for (let x = 14; x < w - 12; x += 5) g.fillRect(x, a, 1.5, b - a);
      }
      for (let y = 156; y < h - 10; y += 8) {
        g.fillStyle = '#e1e4e6', g.fillRect(12, y, w - 24, 4);
        g.fillStyle = '#9aa0a4', g.fillRect(12, y + 4, w - 24, 2);
      }
    }, { wrap: false });
    const grime = canvasTexture(128, 256, (g, w, h) => {        // escorrido de sujeira (embaixo de peitoris e lajes)
      g.clearRect(0, 0, w, h);
      for (let k = 0; k < 14; k++) {
        const x = rand() * w, len = h * (0.3 + rand() * 0.7), width = 3 + rand() * 10;
        const grad = g.createLinearGradient(0, 0, 0, len);
        grad.addColorStop(0, 'rgba(60,48,32,0.22)'), grad.addColorStop(1, 'rgba(60,48,32,0)');
        g.fillStyle = grad, g.fillRect(x, 0, width, len);
      }
      const top = g.createLinearGradient(0, 0, 0, h * 0.25);
      top.addColorStop(0, 'rgba(60,48,32,0.16)'), top.addColorStop(1, 'rgba(60,48,32,0)');
      g.fillStyle = top, g.fillRect(0, 0, w, h * 0.25);
    }, { wrap: false, anisotropy: 2 });
    const dirt = canvasTexture(256, 64, (g, w, h) => {          // sujeira de respingo no pé das paredes
      g.clearRect(0, 0, w, h);
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(60,48,32,0)'), grad.addColorStop(1, 'rgba(60,48,32,0.35)');
      g.fillStyle = grad, g.fillRect(0, 0, w, h);
      for (let k = 0; k < 400; k++) g.fillStyle = `rgba(60,48,32,${rand() * 0.25})`, g.fillRect(rand() * w, h * 0.4 + rand() * h * 0.6, 2, 2);
    });
    const decal = map => new MeshStandardMaterial({
      map, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const glow = radialGlowTexture();
    const night = this.lighting;
    return {
      beige: std(0xffffff, { map: beige }),
      beigeDark: std(0xc9b48c, { map: beige }),
      grey: std(0xffffff, { map: grey }),
      white: std(0xffffff, { map: white }),
      trim: std(0xf0efe9, { roughness: 0.6 }),
      shutter: std(0xffffff, { map: shutter, roughness: 0.55 }),
      glass: std(0xffffff, { map: glass, roughness: 0.12, metalness: 0.35 }),
      litGlass: night.emissive(0xffd9a0, { day: 0, night: 0.9, base: 0xffffff, map: glass, roughness: 0.12, metalness: 0.3 }),
      railing: std(0x26282a, { roughness: 0.5, metalness: 0.55 }),
      galvanized: std(0xaeb3b6, { roughness: 0.42, metalness: 0.65 }),
      // garagem: um pouco de emissão faz o papel da luz rebatida sob a laje (sem luzes novas na cidade)
      ceiling: std(0x6c6c6a, { roughness: 0.95, emissive: 0x8a8984 }),   // laje de concreto pintada: a luz de baixo (gramado) não a deixa verde
      garageWall: std(0xc9cbc9, { map: grey, roughness: 0.9, emissive: 0x262827, emissiveMap: grey }),
      tiles: std(0xffffff, { map: tiles, roughness: 0.42, emissive: 0x262626, emissiveMap: tiles }),
      concrete: std(0xffffff, { map: concrete, roughness: 0.95 }),
      roof: std(0x6e6c68, { roughness: 0.95 }),
      aluminium: std(0xffffff, { map: aluminium, roughness: 0.35, metalness: 0.55 }),
      alFrame: std(0xc7cbcd, { roughness: 0.35, metalness: 0.6 }),
      granite: std(0x6d6862, { roughness: 0.45 }),
      panel: std(0xf4f4f0, { roughness: 0.3, transparent: true, opacity: 0.82 }),
      mat: std(0x4a3426, { roughness: 1 }),
      yellow: std(0xd8b02a, { roughness: 0.7 }),
      tank: std(0x2e5f9c, { roughness: 0.5 }),
      dish: std(0xd8d8d4, { roughness: 0.4, metalness: 0.2, side: DoubleSide }),
      lamp: night.emissive(0xfff1d6, { day: 0.05, night: 2.2, base: 0xf4f1ea }),
      lampGlow: night.glow(0xffe2b8, glow, 0.38),
      grime: decal(grime),
      dirt: decal(dirt),
      sign: std(0x1f4f8f, { roughness: 0.5 }),
      signText: new MeshBasicMaterial({ map: bayText(), transparent: true }),
    };
  }

  #flush(batcher, { shadow = false, detail = false, nightOnly = false, parent = this.root } = {}) {
    const meshes = batcher.build(parent, () => ({ castShadow: shadow, receiveShadow: !nightOnly }));
    for (const mesh of meshes) {
      if (detail) this.detail.push(mesh);
      if (nightOnly) this.lighting.addNightOnly(mesh);
    }
    return meshes;
  }

  // ------------------------------------------------------------------ piso: garagem, frente, corredor e rampa
  #ground() {
    const m = this.m, b = new MeshBatcher(), y = Y0;
    floorQuad(b, m.tiles, G.u0, G.v0, 3.65, G.v1, y, 0.9);                      // garagem (cerâmica)
    floorQuad(b, m.concrete, -5.3, G.v1, 5.3, 0, y, 3);                           // frente, sob os portões
    floorQuad(b, m.concrete, 3.65, L.passage.v0, 5.3, G.v1, y, 3);              // corredor lateral
    floorQuad(b, m.concrete, -5.3, -16.3, 3.65, G.v0 - 0.25, y, 3);              // piso sob o térreo fechado (não aparece)
    // rampa: da soleira (no nível do lote) até a calçada, com a borda baixa na frente
    const R = L.ramp, low = 0.035;
    rampQuad(b, m.concrete, R.u0, R.u1, R.v0, R.v1, y, low);
    b.plane(m.concrete, R.u1 - R.u0, low, (R.u0 + R.u1) / 2, low / 2, R.v1, 0, 0, 0);
    for (const u of [R.u0, R.u1]) sideWedge(b, m.concrete, u, R.v0, R.v1, y, low, u === R.u0 ? -1 : 1);
    // degrau do lote para a calçada (fora da rampa)
    b.plane(m.concrete, 5.5 - R.u1, y, (R.u1 + 5.5) / 2, y / 2, 0.001, 0, 0, 0);
    b.plane(m.concrete, R.u0 + 5.5, y, (R.u0 - 5.5) / 2, y / 2, 0.001, 0, 0, 0);
    // trinca entre a cerâmica da garagem e o concreto da frente (como no vídeo)
    b.span(m.granite, G.u0, y, G.v1 - 0.015, 3.65, y + 0.006, G.v1 + 0.015);
    this.#flush(b);
  }

  // ------------------------------------------------------------------ muros, pilares da frente, mureta e gradil
  #walls() {
    const m = this.m, b = new MeshBatcher(), bars = new MeshBatcher(), gl = GATE_LINE, lot = L.lot;
    const H = 2.55, HR = 2.6;
    // muro esquerdo: frente (até a fachada) e fundos (depois do prédio); o meio é a empena do prédio
    b.span(m.white, -5.5, 0, gl - 0.2, -5.3, H, G.v1);
    b.span(m.white, -5.5, 0, lot.v0, -5.3, 2.4, B.v0);
    // muro direito (o muro branco alto do corredor lateral), do portão aos fundos
    b.span(m.white, 5.3, 0, lot.v0, 5.5, HR, gl + 0.1);
    b.span(m.white, -5.5, 0, lot.v0, 5.5, 2.4, lot.v0 + 0.2);                    // fundos
    for (const [u0, u1, v0, v1, h] of [[-5.55, -5.25, lot.v0, gl + 0.12, 2.42], [5.25, 5.55, lot.v0, gl + 0.12, HR]]) b.span(m.trim, u0, h, v0, u1, h + 0.05, v1);   // pingadeiras
    // pilares da frente (alvenaria) e a mureta do gradil
    for (const [u0, u1] of [[-5.5, -5.05], [0.35, 0.65], [1.65, 1.95]]) {
      b.span(m.beige, u0, 0, gl - 0.16, u1, H, gl + 0.16);
      b.span(m.trim, u0 - 0.03, H, gl - 0.19, u1 + 0.03, H + 0.06, gl + 0.19);
    }
    b.span(m.beige, 1.95, 0, gl - 0.1, 5.3, 0.72, gl + 0.1);
    b.span(m.trim, 1.92, 0.72, gl - 0.13, 5.3, 0.77, gl + 0.13);
    b.span(m.beige, 5.3, 0, gl - 0.16, 5.55, HR, gl + 0.16);
    this.#flush(b, { shadow: true });
    // gradil fixo sobre a mureta (barras verticais galvanizadas) e a treliça que segura os portões
    for (let u = 2.02; u < 5.28; u += 0.11) bars.cylinder(m.galvanized, 0.011, 0.011, 2.2 - 0.77, u, 0.77, gl, 5);
    bars.span(m.galvanized, 1.95, 2.17, gl - 0.025, 5.3, 2.23, gl + 0.025);
    bars.span(m.galvanized, 1.95, 1.0, gl - 0.02, 5.3, 1.04, gl + 0.02);
    const t0 = -5.05, t1 = 1.65, yb = 2.24, yt = 2.52;
    bars.span(m.galvanized, -5.3, yb, gl - 0.03, 1.95, yb + 0.05, gl + 0.03);
    bars.span(m.galvanized, -5.3, yt, gl - 0.03, 1.95, yt + 0.05, gl + 0.03);
    const step = 0.32, rise = yt - yb + 0.02, len = Math.hypot(step, rise), ang = Math.atan2(rise, step);
    for (let u = t0, k = 0; u + step <= t1 + 0.01; u += step, k++) {
      bars.add(m.galvanized, new BoxGeometry(len, 0.025, 0.025), u + step / 2, (yb + yt + 0.05) / 2, gl, 0, 0, k % 2 ? ang : -ang);
      bars.span(m.galvanized, u - 0.012, yb, gl - 0.012, u + 0.012, yt + 0.05, gl + 0.012);
    }
    this.#flush(bars, { detail: true });
    // sujeira no pé dos muros
    const d = new MeshBatcher();
    d.plane(m.dirt, -lot.v0 + gl, 0.5, 5.299, Y0 + 0.25, (lot.v0 + gl) / 2, 0, -HALF, 0);
    d.plane(m.dirt, 3.2, 0.45, 3.65, Y0 + 0.22, gl - 0.101, 0, PI, 0);
    this.#flush(d, { detail: true });
  }

  // ------------------------------------------------------------------ volume do prédio: fachada, laterais, fundos
  #shell() {
    const m = this.m, b = new MeshBatcher(), grime = new MeshBatcher(), top = LV.parapet;
    const fl = [FFL(1), FFL(2)];
    const frontHoles = [];
    for (const f of fl) for (const [u0, u1] of WINDOW_U) frontHoles.push([u0, u1, f + 1.0, f + 2.2]);
    // fachada (bege) dos dois lados do volume da escada, da viga da garagem até a platibanda
    wall(b, m.beige, 'front', FRONT, B.u0, T.u0, 2.45, top, frontHoles, 3);
    wall(b, m.beige, 'front', FRONT, T.u1, B.u1, 2.45, top, frontHoles, 3);
    // lateral esquerda (empena na divisa: sem janelas) e fundos
    wall(b, m.beige, 'left', B.u0, B.v0, B.v1, 0, top, [], 3);
    const backHoles = [];
    for (const f of [0.15, ...fl]) for (const [u0, u1] of [[-4.3, -2.9], [1.2, 2.6]]) backHoles.push([u0, u1, f + 1.05, f + 2.15]);
    wall(b, m.beige, 'back', B.v0, B.u0, B.u1, 0, top, backHoles, 3);
    // lateral direita: térreo fechado (atrás da garagem) e os andares, com as portas das varandas
    const sideHoles = [];
    for (const bal of BALCONIES) {
      const c = (bal.v0 + bal.v1) / 2, f = FFL(bal.level);
      sideHoles.push([c - 0.45, c + 0.45, f, f + 2.1]);
    }
    for (const f of fl) sideHoles.push([-8.3, -7.7, f + 1.55, f + 2.1], [-15.2, -14.3, f + 1.0, f + 2.1]);
    wall(b, m.beige, 'right', B.u1, B.v0, B.v1, 2.45, top, sideHoles, 3);
    wall(b, m.beige, 'right', B.u1, B.v0, G.v0, 0, 2.45, [[-13.5, -12.4, 1.15, 2.15]], 3);
    // frisos (faixas) na altura das lajes, na fachada
    for (const y of [2.75, FFL(2) - 0.12]) {
      b.span(m.beigeDark, B.u0, y, FRONT, T.u0, y + 0.12, FRONT + 0.05);
      b.span(m.beigeDark, T.u1, y, FRONT, B.u1, y + 0.12, FRONT + 0.05);
    }
    this.#flush(b, { shadow: true });
    // janelas: fachada, fundos e lateral
    const win = new MeshBatcher(), lit = new Set(['front-1-0', 'front-2-0', 'front-2-1']);   // à noite: o apto 4 (2º andar) e um vizinho
    fl.forEach((f, i) => WINDOW_U.forEach(([u0, u1], k) => {
      venetianWindow(win, m, 'front', FRONT, u0, u1, f + 1.0, f + 2.2, { lit: lit.has(`front-${i + 1}-${k}`), closed: (i + k) % 3 === 1 ? 0.75 : 0.5 });
      grime.plane(m.grime, u1 - u0 + 0.2, 1.1, (u0 + u1) / 2, f + 1.0 - 0.6, FRONT + 0.012, 0, 0, 0);
    }));
    for (const [u0, u1, y0, y1] of backHoles) venetianWindow(win, m, 'back', B.v0, u0, u1, y0, y1, { closed: 0.5 });
    venetianWindow(win, m, 'right', B.u1, -13.5, -12.4, 1.15, 2.15, { closed: 1 });
    for (const f of fl) {
      smallWindow(win, m, 'right', B.u1, -8.3, -7.7, f + 1.55, f + 2.1);
      venetianWindow(win, m, 'right', B.u1, -15.2, -14.3, f + 1.0, f + 2.1, { closed: 0.5 });
    }
    this.#flush(win, { detail: false });
    // sujeira: pé da empena e embaixo dos frisos
    grime.plane(m.dirt, -B.v0 + B.v1, 0.6, B.u0 - 0.012, 0.3, (B.v0 + B.v1) / 2, 0, -HALF, 0);
    for (const [u0, u1] of [[B.u0, T.u0], [T.u1, B.u1]]) grime.plane(m.grime, u1 - u0, 0.8, (u0 + u1) / 2, FFL(2) - 0.52, FRONT + 0.012, 0, 0, 0);
    this.#flush(grime, { detail: true });
  }

  // ------------------------------------------------------------------ volume central cinza (escada) na fachada
  #facade() {
    const m = this.m, b = new MeshBatcher(), win = new MeshBatcher(), fr = T.front, top = LV.tower;
    const holes = [1, 2].map(level => [SMALL_U[0], SMALL_U[1], FFL(level) + 1.25, FFL(level) + 2.05]);
    holes.push([-1.25, -0.35, 9.75, 10.05]);                                   // ventilação da caixa d'água
    wall(b, m.grey, 'front', fr, T.u0, T.u1, 2.45, top, holes, 2);
    for (const [u, face] of [[T.u0, 'left'], [T.u1, 'right']]) wall(b, m.grey, face, u, FRONT, fr, 2.45, top, [], 2);
    // acima da laje: a caixa da escada (com a caixa d'água) continua para trás
    const back = -6.0;
    for (const [u, face] of [[T.u0, 'left'], [T.u1, 'right']]) wall(b, m.grey, face, u, back, FRONT, LV.roof, top, [], 2);
    wall(b, m.grey, 'back', back, T.u0, T.u1, LV.roof, top, [], 2);
    b.span(m.trim, T.u0 - 0.06, top, back - 0.06, T.u1 + 0.06, top + 0.08, fr + 0.06);   // laje de cobertura da caixa
    this.#flush(b, { shadow: true });
    for (const [u0, u1, y0, y1] of holes.slice(0, 2)) smallWindow(win, m, 'front', fr, u0, u1, y0, y1, { bars: true });
    win.span(m.galvanized, -1.25, 9.75, fr - 0.05, -0.35, 10.05, fr - 0.04);
    for (let y = 9.78; y < 10.04; y += 0.06) win.span(m.alFrame, -1.25, y, fr - 0.04, -0.35, y + 0.025, fr + 0.01);
    this.#flush(win);
  }

  // ------------------------------------------------------------------ varandas da lateral direita
  #sides() {
    const m = this.m, b = new MeshBatcher(), rail = new MeshBatcher(), win = new MeshBatcher(), grime = new MeshBatcher();
    const u0 = B.u1, u1 = B.u1 + 1.05;
    for (const bal of BALCONIES) {
      const f = FFL(bal.level), c = (bal.v0 + bal.v1) / 2;
      b.span(m.beige, u0, f - 0.16, bal.v0, u1, f, bal.v1);                       // laje da varanda
      b.span(m.tiles, u0, f, bal.v0, u1 - 0.02, f + 0.008, bal.v1);
      b.span(m.beige, u0, f + 2.72, bal.v0 - 0.12, u1 + 0.1, f + 2.86, bal.v1 + 0.12);   // laje projetada acima
      // guarda-corpo escuro: montantes, corrimão e barras verticais (frente e dois lados)
      const h = f + 1.02;
      rail.span(m.railing, u1 - 0.05, h, bal.v0, u1, h + 0.04, bal.v1);
      for (const v of [bal.v0, bal.v1]) rail.span(m.railing, u0, h, v - (v === bal.v0 ? 0 : 0.04), u1, h + 0.04, v + (v === bal.v0 ? 0.04 : 0));
      for (const [pu, pv] of [[u1 - 0.025, bal.v0 + 0.02], [u1 - 0.025, bal.v1 - 0.02], [u1 - 0.025, c]]) rail.span(m.railing, pu - 0.02, f, pv - 0.02, pu + 0.02, h, pv + 0.02);
      for (let v = bal.v0 + 0.1; v < bal.v1 - 0.05; v += 0.11) rail.cylinder(m.railing, 0.01, 0.01, 1.0, u1 - 0.025, f + 0.02, v, 5);
      for (let u = u0 + 0.12; u < u1 - 0.05; u += 0.11) for (const v of [bal.v0 + 0.02, bal.v1 - 0.02]) rail.cylinder(m.railing, 0.01, 0.01, 1.0, u, f + 0.02, v, 5);
      if (bal.panel) rail.plane(m.panel, bal.v1 - bal.v0 - 0.1, 0.8, u1 + 0.005, f + 0.55, c, 0, HALF, 0);
      // porta de correr de vidro (aceso à noite no 2º andar: o apartamento 4)
      glassDoor(win, m, 'right', u0, c - 0.45, c + 0.45, f, f + 2.1, bal.level === 2);
      grime.plane(m.grime, bal.v1 - bal.v0 + 0.2, 0.9, u0 + 0.012, f - 0.6, c, 0, HALF, 0);
    }
    this.#flush(b, { shadow: true });
    this.#flush(rail, { detail: true });
    this.#flush(win);
    this.#flush(grime, { detail: true });
  }

  // ------------------------------------------------------------------ cobertura: laje, platibanda, antena
  #roof() {
    const m = this.m, b = new MeshBatcher(), y = LV.roof, top = LV.parapet, t = 0.15;
    floorQuad(b, m.roof, B.u0, B.v0, B.u1, FRONT, y, 4);
    // faces internas da platibanda e o rufo (pingadeira) por cima
    b.plane(m.beige, B.v1 - B.v0, top - y, B.u0 + t, (y + top) / 2, (B.v0 + B.v1) / 2, 0, HALF, 0);
    b.plane(m.beige, B.v1 - B.v0, top - y, B.u1 - t, (y + top) / 2, (B.v0 + B.v1) / 2, 0, -HALF, 0);
    b.plane(m.beige, B.u1 - B.u0, top - y, (B.u0 + B.u1) / 2, (y + top) / 2, FRONT - t, 0, PI, 0);
    b.plane(m.beige, B.u1 - B.u0, top - y, (B.u0 + B.u1) / 2, (y + top) / 2, B.v0 + t, 0, 0, 0);
    b.span(m.trim, B.u0 - 0.04, top, B.v0 - 0.04, B.u0 + t, top + 0.05, FRONT + 0.04);
    b.span(m.trim, B.u1 - t, top, B.v0 - 0.04, B.u1 + 0.04, top + 0.05, FRONT + 0.04);
    b.span(m.trim, B.u0, top, FRONT - t, B.u1, top + 0.05, FRONT + 0.04);
    b.span(m.trim, B.u0, top, B.v0 - 0.04, B.u1, top + 0.05, B.v0 + t);
    this.#flush(b, { shadow: true });
    // antena parabólica na platibanda da direita e a caixa d'água azul atrás da caixa da escada
    const d = new MeshBatcher();
    d.cylinder(m.railing, 0.025, 0.025, 0.9, 3.55, y, -2.2, 6);
    const dish = new SphereGeometry(0.42, 16, 6, 0, PI * 2, 0, 0.55);
    d.add(m.dish, dish, 3.35, y + 0.95, -2.0, -0.9, 0.6, 0, 1, 0.55, 1);
    d.add(m.railing, new CylinderGeometry(0.012, 0.012, 0.45, 5), 3.18, y + 0.95, -1.85, 0.9, 0.6, 0);
    d.cylinder(m.tank, 0.62, 0.55, 0.95, -0.8, y, -7.4, 18);
    d.cylinder(m.tank, 0.66, 0.66, 0.08, -0.8, y + 0.95, -7.4, 18);
    this.#flush(d, { detail: true });
  }

  // ------------------------------------------------------------------ garagem (pilotis)
  #garage() {
    const m = this.m, b = new MeshBatcher(), y = Y0, H = G.ceiling;
    // laje (forro) e vigas
    b.plane(m.ceiling, B.u1 - G.u0, G.v1 - G.v0, (G.u0 + B.u1) / 2, H, (G.v0 + G.v1) / 2, HALF, 0, 0);
    b.span(m.ceiling, B.u0, 2.45, G.v1 - 0.25, B.u1, H, G.v1);                    // viga da frente
    b.span(m.ceiling, G.u0, 2.45, -4.95, B.u1, H, -4.7);                           // viga do meio
    b.span(m.ceiling, 3.65, 2.45, G.v0, B.u1, H, G.v1);                            // viga sobre os pilares
    // pilares (alvenaria pintada)
    for (const [u0, v0, u1, v1] of this.solids.slice(-4)) b.span(m.white, u0, y, v0, u1, 2.45, v1);
    // parede cinza do fundo (com o vão da porta) e parede clara da esquerda
    const D = L.door;
    wall(b, m.garageWall, 'front', G.v0, G.u0, 3.65, y, H, [[D.u0, D.u1, y, y + D.height]], 2);
    wall(b, m.white, 'right', G.u0, G.v0, G.v1, y, H, [], 2);
    this.#flush(b);
    // porta de alumínio (vidro canelado em cima, venezianas embaixo), batente, maçaneta e capacho
    const door = new MeshBatcher(), cu = (D.u0 + D.u1) / 2, dv = G.v0;
    door.plane(m.aluminium, D.u1 - D.u0, D.height, cu, y + D.height / 2, dv - 0.03, 0, 0, 0);
    for (const [u0, u1, y0, y1] of [[D.u0 - 0.05, D.u0, y, y + D.height + 0.05], [D.u1, D.u1 + 0.05, y, y + D.height + 0.05], [D.u0 - 0.05, D.u1 + 0.05, y + D.height, y + D.height + 0.05]]) {
      door.span(m.alFrame, u0, y0, dv - 0.06, u1, y1, dv + 0.02);
    }
    door.span(m.railing, D.u0 + 0.06, y + 1.0, dv - 0.02, D.u0 + 0.09, y + 1.18, dv + 0.03);
    door.span(m.mat, cu - 0.4, y, dv + 0.08, cu + 0.4, y + 0.015, dv + 0.55);
    // interruptor, luminárias (acesas à noite) e as placas das vagas
    door.span(m.trim, D.u1 + 0.2, y + 1.15, dv, D.u1 + 0.28, y + 1.27, dv + 0.015);
    for (const [u, v] of [[-2.2, -2.9], [-2.2, -6.7], [2.2, -4.0]]) {
      door.cylinder(m.trim, 0.14, 0.16, 0.05, u, H - 0.05, v, 12);
      door.add(m.lamp, new SphereGeometry(0.09, 10, 6), u, H - 0.1, v);
    }
    for (const bay of GARAGE_BAYS) {
      door.plane(m.sign, 0.62, 0.26, bay.u, 1.75, dv + 0.012, 0, 0, 0);
      door.plane(m.signText, 0.6, 0.24, bay.u, 1.75, dv + 0.014, 0, 0, 0);
      const tex = bay.id === 'AP 4' ? 1 : 0;
      setSignUv(door.last, tex);
      for (const s of [-0.55, 0.55]) door.span(m.yellow, bay.u + s - 0.22, y, dv + 0.45, bay.u + s + 0.22, y + 0.1, dv + 0.62);   // batentes de roda
    }
    this.#flush(door);
    // brilho das luminárias no piso (só à noite)
    const fx = new MeshBatcher();
    for (const [u, v] of [[-2.2, -2.9], [-2.2, -6.7], [2.2, -4.0]]) fx.floor(m.lampGlow, 4.2, 4.2, u, y + 0.01, v);
    this.#flush(fx, { nightOnly: true });
  }

  // ------------------------------------------------------------------ portões (folhas que giram nas dobradiças)
  #gates() {
    const m = this.m;
    for (const [id, def] of Object.entries(GATES)) {
      for (const leaf of def.leaves) {
        const pivot = new Group();
        pivot.position.set(leaf.u, 0, GATE_LINE);
        const mesh = new Mesh(gateLeafGeometry(leaf, def.height), m.galvanized);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        pivot.add(mesh);
        this.root.add(pivot);
        this.gates[id].pivots.push(pivot);
      }
    }
  }
}

// ---------------------------------------------------------------------- geometria auxiliar
/**
 * Mapeia (a, y, d) de uma parede para o (x, y, z) do grupo: a corre ao longo da parede, d entra nela.
 * front: parede virada para +v em v = c; back: para -v; right: para +u em u = c; left: para -u.
 */
function toXZ(face, c, a, d) {
  if (face === 'front') return [a, c - d];
  if (face === 'back') return [a, c + d];
  if (face === 'right') return [c - d, a];
  return [c + d, a];
}
const FACE_RY = { front: 0, back: PI, right: HALF, left: -HALF };

/** Caixa entre (a0, y0, d0) e (a1, y1, d1) numa parede. */
function faceSpan(b, mat, face, c, a0, y0, d0, a1, y1, d1) {
  const [x0, z0] = toXZ(face, c, a0, d0), [x1, z1] = toXZ(face, c, a1, d1);
  b.span(mat, Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1));
}

/** Plano numa parede (d = recuo para dentro), virado para fora dela. */
function facePlane(b, mat, face, c, a0, a1, y0, y1, d = 0) {
  const [x, z] = toXZ(face, c, (a0 + a1) / 2, d);
  b.plane(mat, Math.abs(a1 - a0), y1 - y0, x, (y0 + y1) / 2, z, 0, FACE_RY[face], 0);
}

/**
 * Parede com vãos retangulares ([a0, a1, y0, y1]): faixas horizontais entre as alturas dos vãos e, em
 * cada faixa, os trechos entre eles. UV em metros, alinhado ao mundo (sem emendas na textura).
 */
function wall(b, mat, face, c, a0, a1, y0, y1, holes, tile) {
  const ys = [y0, y1];
  for (const h of holes) for (const y of [h[2], h[3]]) if (y > y0 && y < y1) ys.push(y);
  ys.sort((p, q) => p - q);
  for (let i = 0; i + 1 < ys.length; i++) {
    const ya = ys[i], yb = ys[i + 1];
    if (yb - ya < 1e-4) continue;
    const cuts = holes.filter(h => h[2] <= ya + 1e-6 && h[3] >= yb - 1e-6).map(h => [Math.max(a0, h[0]), Math.min(a1, h[1])]).filter(h => h[1] > h[0]).sort((p, q) => p[0] - q[0]);
    let a = a0;
    for (const [h0, h1] of [...cuts, [a1, a1]]) {
      if (h0 - a > 1e-4) panel(b, mat, face, c, a, h0, ya, yb, tile);
      a = Math.max(a, h1);
    }
  }
}

/** Retângulo de parede com UV alinhado ao mundo. */
function panel(b, mat, face, c, a0, a1, y0, y1, tile) {
  const geo = new PlaneGeometry(a1 - a0, y1 - y0), uv = geo.attributes.uv;
  const flip = face === 'back' || face === 'left' ? -1 : 1;   // de fora, essas paredes correm ao contrário
  for (let i = 0; i < uv.count; i++) {
    const s = uv.getX(i), t = uv.getY(i);
    const a = flip > 0 ? a0 + s * (a1 - a0) : a1 - s * (a1 - a0);
    uv.setXY(i, a * flip / tile, (y0 + t * (y1 - y0)) / tile);
  }
  const [x, z] = toXZ(face, c, (a0 + a1) / 2, 0);
  const ry = FACE_RY[face];
  // PlaneGeometry corre em +x; virado para 'back'/'left' o eixo inverte: o centro já está certo
  b.add(mat, geo, x, (y0 + y1) / 2, z, 0, ry, 0);
}

/** Piso plano (virado para cima) entre (u0, v0) e (u1, v1), UV em metros. */
function floorQuad(b, mat, u0, v0, u1, v1, y, tile) {
  const geo = new PlaneGeometry(u1 - u0, v1 - v0), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (u0 + uv.getX(i) * (u1 - u0)) / tile, (v0 + uv.getY(i) * (v1 - v0)) / tile);
  b.add(mat, geo, (u0 + u1) / 2, y, (v0 + v1) / 2, -HALF, 0, 0);
}

/** Rampa: plano inclinado do nível do lote (v0) até a calçada (v1). */
function rampQuad(b, mat, u0, u1, v0, v1, yTop, yLow) {
  const geo = new PlaneGeometry(u1 - u0, v1 - v0);
  geo.rotateX(-HALF);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const lz = pos.getZ(i), k = (lz + (v1 - v0) / 2) / (v1 - v0);   // 0 em v0, 1 em v1
    pos.setY(i, yTop + (yLow - yTop) * k);
    uv.setXY(i, (u0 + uv.getX(i) * (u1 - u0)) / 3, (v0 + uv.getY(i) * (v1 - v0)) / 3);
  }
  geo.computeVertexNormals();
  b.add(mat, geo, (u0 + u1) / 2, 0, (v0 + v1) / 2);
}

/** Lateral da rampa (triângulo vertical entre a rampa e a calçada). */
function sideWedge(b, mat, u, v0, v1, yTop, yLow, side) {
  const geo = new PlaneGeometry(1, 1), pos = geo.attributes.position;
  const pts = side > 0
    ? [[v1, yLow], [v0, yTop], [v1, 0.018], [v0, 0.018]]
    : [[v0, yTop], [v1, yLow], [v0, 0.018], [v1, 0.018]];
  pts.forEach(([v, y], i) => pos.setXYZ(i, 0, y, v));
  geo.computeVertexNormals();
  b.add(mat, geo, u, 0, 0);
}

/**
 * Janela de veneziana (como as do prédio): requadro, caixilho branco, duas folhas de veneziana (uma
 * parte cobrindo o vão conforme `closed`) e o vidro, peitoril de granito. lit: vidro aceso à noite.
 */
function venetianWindow(b, m, face, c, a0, a1, y0, y1, { closed = 0.5, lit = false } = {}) {
  const depth = 0.14, f = 0.05, w = a1 - a0;
  // requadro (laterais do vão) no material da parede
  faceSpan(b, m.beige, face, c, a0 - 0.001, y0, 0, a0 + 0.02, y1, depth);
  faceSpan(b, m.beige, face, c, a1 - 0.02, y0, 0, a1 + 0.001, y1, depth);
  faceSpan(b, m.beige, face, c, a0, y1 - 0.02, 0, a1, y1 + 0.001, depth);
  // caixilho
  faceSpan(b, m.trim, face, c, a0, y0, depth - 0.06, a0 + f, y1, depth);
  faceSpan(b, m.trim, face, c, a1 - f, y0, depth - 0.06, a1, y1, depth);
  faceSpan(b, m.trim, face, c, a0, y1 - f, depth - 0.06, a1, y1, depth);
  faceSpan(b, m.trim, face, c, a0, y0, depth - 0.06, a1, y0 + f, depth);
  // vidro ao fundo e a veneziana (folha correndo na frente dele)
  facePlane(b, lit ? m.litGlass : m.glass, face, c, a0 + f, a1 - f, y0 + f, y1 - f, depth - 0.01);
  const sw = (w - 2 * f) * closed;
  facePlane(b, m.shutter, face, c, a0 + f, a0 + f + sw, y0 + f, y1 - f, depth - 0.04);
  if (closed < 1) faceSpan(b, m.trim, face, c, a0 + f + sw - 0.02, y0 + f, depth - 0.05, a0 + f + sw + 0.02, y1 - f, depth - 0.03);
  // peitoril
  faceSpan(b, m.granite, face, c, a0 - 0.06, y0 - 0.05, -0.05, a1 + 0.06, y0, depth);
}

/** Janelinha (basculante, ou a da escada com grade vertical). */
function smallWindow(b, m, face, c, a0, a1, y0, y1, { bars = false } = {}) {
  const depth = 0.12, f = 0.04;
  faceSpan(b, face === 'front' && bars ? m.grey : m.beige, face, c, a0, y0, 0, a0 + 0.02, y1, depth);
  faceSpan(b, face === 'front' && bars ? m.grey : m.beige, face, c, a1 - 0.02, y0, 0, a1, y1, depth);
  faceSpan(b, face === 'front' && bars ? m.grey : m.beige, face, c, a0, y1 - 0.02, 0, a1, y1, depth);
  for (const [p0, p1, q0, q1] of [[a0, a0 + f, y0, y1], [a1 - f, a1, y0, y1], [a0, a1, y1 - f, y1], [a0, a1, y0, y0 + f]]) faceSpan(b, m.trim, face, c, p0, q0, depth - 0.05, p1, q1, depth);
  facePlane(b, m.glass, face, c, a0 + f, a1 - f, y0 + f, y1 - f, depth - 0.01);
  if (bars) for (let a = a0 + 0.1; a < a1 - 0.06; a += 0.1) faceSpan(b, m.trim, face, c, a - 0.012, y0 + f, depth - 0.07, a + 0.012, y1 - f, depth - 0.05);
  faceSpan(b, m.granite, face, c, a0 - 0.04, y0 - 0.04, -0.03, a1 + 0.04, y0, depth);
}

/** Porta de correr de vidro da varanda (caixilho de alumínio branco). */
function glassDoor(b, m, face, c, a0, a1, y0, y1, lit) {
  const depth = 0.1, f = 0.05, mid = (a0 + a1) / 2;
  facePlane(b, lit ? m.litGlass : m.glass, face, c, a0, a1, y0, y1, depth);
  for (const [p0, p1, q0, q1] of [[a0, a0 + f, y0, y1], [a1 - f, a1, y0, y1], [a0, a1, y1 - f, y1], [mid - 0.03, mid + 0.03, y0, y1]]) faceSpan(b, m.trim, face, c, p0, q0, depth - 0.05, p1, q1, depth);
  faceSpan(b, m.beige, face, c, a0, y1 - 0.02, 0, a1, y1, depth);
  for (const a of [a0, a1]) faceSpan(b, m.beige, face, c, a - (a === a0 ? 0 : 0.02), y0, 0, a + (a === a0 ? 0.02 : 0), y1, depth);
}

/** Folha de portão de barras verticais (galvanizado), com a dobradiça na origem; cresce para leaf.dir. */
function gateLeafGeometry(leaf, height) {
  const parts = [], s = leaf.dir, len = leaf.len, y0 = Y0 + 0.05, y1 = Y0 + 0.05 + height - 0.18;
  const box = (x0, ya, x1, yb, d = 0.04) => {
    const g = new BoxGeometry(Math.abs(x1 - x0), yb - ya, d);
    g.translate((x0 + x1) / 2, (ya + yb) / 2, 0);
    parts.push(g);
  };
  box(0, y0, s * 0.05, y1);                         // montante da dobradiça
  box(s * (len - 0.05), y0, s * len, y1);           // montante da ponta
  box(0, y0, s * len, y0 + 0.05);                   // travessa de baixo
  box(0, y1 - 0.05, s * len, y1);                   // travessa de cima
  box(0, y0 + 0.85, s * len, y0 + 0.89, 0.03);      // travessa do meio
  for (let x = 0.12; x < len - 0.08; x += 0.105) {
    const g = new CylinderGeometry(0.011, 0.011, y1 - y0 - 0.1, 5);
    g.translate(s * x, (y0 + y1) / 2, 0);
    parts.push(g);
  }
  box(s * (len - 0.2), y0 + 0.95, s * (len - 0.05), y0 + 1.15, 0.07);   // fechadura
  const merged = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g), false);
  parts.forEach(g => g.dispose());
  return merged;
}

/** Placas "AP 3" / "AP 4" das vagas: uma textura com as duas, uma em cima da outra. */
function bayText() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = 'bold 78px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('VAGA AP 3', w / 2, h * 0.25, w * 0.92);
    g.fillText('VAGA AP 4', w / 2, h * 0.75, w * 0.92);
  }, { wrap: false });
}

/** Usa a metade de cima (0: AP 3) ou de baixo (1: AP 4) da textura das placas. */
function setSignUv(geo, k) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) + (k ? 0 : 1)) / 2);
}
