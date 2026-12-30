import { Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, PlaneGeometry, CylinderGeometry, Shape, ShapeGeometry, DoubleSide } from 'three';
import { MeshBatcher, canvasTexture, radialGlowTexture, noise } from '../club/ClubGeometry.js';
import { disposeObject3D } from '../../utils/Helpers.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import { siteRect } from '../maps/terrain/sites.js';
import {
  GARAGE, GARAGE_FLOOR_Y, CAR_ZONE, garageSites, siteFrame, garageBlocks, garageFloorAt, garageSolids,
} from './GarageLayout.js';

const B = GARAGE.building, CD = GARAGE.carDoor, WD = GARAGE.walkDoor, LOT = GARAGE.lot;
const FRONT = B.v1, Y0 = GARAGE_FLOOR_Y, H = B.height, RISE = 1.5;
const OPEN_SPEED = 0.55;      // portão por segundo (0 → 1)

/**
 * Galpões das garagens por fora (um "extra" do CityMap, como a oficina): para cada terreno, pátio asfaltado,
 * galpão de blocos com telhado metálico de duas águas, portão de enrolar largo para os carros, porta de
 * pedestre com marquise, letreiro GARAGEM N, arandelas e a placa À VENDA (mostrada quando a garagem não é do
 * jogador). O portão abre e fecha (GarageManager: quando um carro sai).
 *
 * O galpão é sólido para a colisão: ninguém entra nele andando ou dirigindo; o botão do pátio leva ao
 * interior, que é um cenário próprio (GarageInterior). Geometria fundida por material.
 */
export class GarageExterior {
  constructor(map) {
    this.map = map;
    this.lighting = new ExteriorLighting();
    this.sites = garageSites(map.id).map(site => ({
      site, frame: siteFrame(site), root: null, door: null, open: 0, target: 0, sale: null, saleShown: true,
    }));
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r) {
    return this.sites.some(s => garageBlocks(s.site, x, z, r + 1));
  }

  surface(x, z, out) {
    for (const s of this.sites) {
      const y = garageFloorAt(s.site, x, z);
      if (y === null) continue;
      out.onRoad = true;
      out.height = Math.max(out.height, y);
      return;
    }
  }

  /** Rebaixo do meio-fio na frente de cada pátio (o carro entra rente ao asfalto). */
  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada (TerrainField.addSite). */
  terrainSites() {
    const drives = this.driveways();
    return this.sites.map((s, i) => siteRect('garagem ' + s.site.number, (u, v) => s.frame.toWorld(u, v), { ...GARAGE.footprint, v1: 0 }, drives[i]));
  }

  driveways() {
    return this.sites.map(s => {
      const p = s.frame.toWorld(0, s.site.sidewalk);
      return [p.x, p.z, 8.2, 0, 100];
    });
  }

  *buildSteps() {
    const m = this.#materials();
    for (const s of this.sites) {
      yield;
      const chunk = this.map.chunks.at(s.site.x, s.site.z);
      s.root = new Group();
      s.root.name = 'Garagem ' + s.site.id;
      s.root.position.set(s.site.x, this.map.siteY?.(s.site.x, s.site.z) ?? 0, s.site.z);   // relevo: na cota do sítio
      s.root.rotation.y = s.site.rotation;
      chunk.group.add(s.root);
      const detail = [];
      this.#ground(s, m, detail);
      this.#shell(s, m);
      this.#facade(s, m);
      this.#door(s, m);
      for (const mesh of detail) chunk.detail.push(mesh);
      for (const r of garageSolids()) this.map.addObstacle(s.frame.rect(...r));
    }
    this.lighting.setNight(false);
  }

  /** O portão se mexe depois de construído (o mapa congela as matrizes: atualizadas à mão). */
  unfreeze() {
    for (const s of this.sites) s.door?.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = true; });
  }

  setNight(night) {
    this.lighting.setNight(night);
  }

  /** Site pelo id do servidor. */
  get(id) {
    return this.sites.find(s => s.site.id === id) || null;
  }

  /** Portão dos carros aberto (true) ou fechado: anda aos poucos em update() (instant: na hora). */
  setDoor(id, open, instant = false) {
    const s = this.get(id);
    if (!s) return;
    s.target = open ? 1 : 0;
    if (instant && s.door) s.open = s.target, this.#poseDoor(s, s.open);
  }

  /** Placa À VENDA: aparece nas garagens que não são do jogador (offline, em nenhuma). */
  setForSale(id, forSale) {
    const s = this.get(id);
    if (!s || s.saleShown === forSale) return;
    s.saleShown = forSale;
    if (s.sale) s.sale.visible = forSale;
  }

  update(t) {
    const dt = Math.min(0.1, Math.max(0, t - (this.lastT ?? t)));
    this.lastT = t;
    for (const s of this.sites) {
      if (s.open === s.target) continue;
      s.open = s.open < s.target ? Math.min(s.target, s.open + OPEN_SPEED * dt) : Math.max(s.target, s.open - OPEN_SPEED * dt);
      this.#poseDoor(s, s.open);
    }
  }

  /** Ícone no minimapa e no mapa do GPS: quadrado verde com um galpão e o número. */
  drawMapTop(g, P2, k) {
    for (const s of this.sites) {
      const c = s.frame.toWorld(0, -13), [x, y] = P2(c.x, c.z), r = Math.max(6, 8 * k * 4);
      g.fillStyle = '#2f7d4f';
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1.5, r * 0.16);
      g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath(), g.moveTo(x - r * 0.72, y - r * 0.18), g.lineTo(x, y - r * 0.72), g.lineTo(x + r * 0.72, y - r * 0.18), g.closePath(), g.fill();
      g.fillRect(x - r * 0.5, y - r * 0.12, r * 1.0, r * 0.7);
      g.fillStyle = '#2f7d4f';
      for (let k2 = 0; k2 < 3; k2++) g.fillRect(x - r * 0.42, y + r * (0.0 + k2 * 0.2), r * 0.84, r * 0.07);
      g.fillStyle = '#ffd23f';
      g.font = `bold ${Math.round(r * 0.8)}px Arial`;
      g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText(String(s.site.number), x + r * 0.92, y - r * 0.78);
    }
  }

  dispose() {
    for (const s of this.sites) if (s.root) disposeObject3D(s.root);
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    if (this.m) return this.m;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const asphalt = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#3c3d41', 9000, 0.12));
    const blocks = canvasTexture(256, 256, (g, w, h) => {      // bloco pintado (bege claro)
      noise(g, w, h, '#ddd6c6', 3000, 0.05);
      g.strokeStyle = 'rgba(0,0,0,.10)', g.lineWidth = 2;
      for (let r = 0; r < 8; r++) {
        g.beginPath(), g.moveTo(0, r * 32), g.lineTo(w, r * 32), g.stroke();
        for (let c = 0; c < 4; c++) { const x = c * 64 + (r % 2) * 32; g.beginPath(), g.moveTo(x, r * 32), g.lineTo(x, r * 32 + 32), g.stroke(); }
      }
    });
    const metalRoof = canvasTexture(128, 128, (g, w, h) => {  // telha metálica ondulada
      for (let x = 0; x < w; x++) {
        const s = 150 + 50 * Math.sin(x / w * Math.PI * 8);
        g.fillStyle = `rgb(${s},${s + 4},${s + 8})`, g.fillRect(x, 0, 1, h);
      }
    });
    const rollup = canvasTexture(128, 256, (g, w, h) => {      // chapa ondulada do portão de enrolar
      for (let y = 0; y < h; y++) {
        const s = 170 + 45 * Math.sin(y / h * Math.PI * 28);
        g.fillStyle = `rgb(${s - 6},${s},${s + 6})`, g.fillRect(0, y, w, 1);
      }
      g.fillStyle = 'rgba(0,0,0,.35)', g.fillRect(w / 2 - 10, h - 34, 20, 10);   // puxador
    }, { wrap: false });
    const hazard = canvasTexture(128, 128, (g, w, h) => {     // faixas zebradas amarelo/preto
      g.fillStyle = '#f2c230', g.fillRect(0, 0, w, h);
      g.fillStyle = '#16161a';
      for (let k = -2; k < 6; k++) g.beginPath(), g.moveTo(k * 32, 0), g.lineTo(k * 32 + 16, 0), g.lineTo(k * 32 + 16 + h, h), g.lineTo(k * 32 + h, h), g.closePath(), g.fill();
    });
    const glow = radialGlowTexture();
    const L = this.lighting;
    const signs = new Map();
    for (const { site } of this.sites) {
      const tex = canvasTexture(1024, 192, (g, w, h) => {
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#1f6b43'), grad.addColorStop(1, '#14492d');
        g.fillStyle = grad, g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffd23f', g.fillRect(0, h - 12, w, 12), g.fillRect(0, 0, w, 8);
        g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = '#ffffff';
        g.font = '900 104px "Arial Black", Arial, sans-serif';
        g.fillText('GARAGEM ' + site.number, w / 2, h / 2 + 4);
      }, { wrap: false });
      signs.set(site.id, L.emissive(0xffffff, { map: tex, base: 0xffffff, day: 0.08, night: 1.4, roughness: 0.4 }));
    }
    const saleTex = canvasTexture(512, 160, (g, w, h) => {
      g.fillStyle = '#c4161c', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffffff', g.lineWidth = 8, g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#ffffff', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = '900 78px "Arial Black", Arial', g.fillText('À VENDA', w / 2, h * 0.42);
      g.font = 'bold 34px Arial', g.fillText('GARAGEM PARA 4 CARROS', w / 2, h * 0.78);
    }, { wrap: false });
    const walkTex = canvasTexture(128, 256, (g, w, h) => {     // porta de aço com visor
      g.fillStyle = '#2d4f3c', g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,.35)', g.lineWidth = 4, g.strokeRect(10, 10, w - 20, h - 20);
      g.fillStyle = '#9fc4d8', g.fillRect(34, 40, 60, 50);
      g.fillStyle = '#c9ced4', g.fillRect(w - 30, h / 2, 14, 8);
    }, { wrap: false });
    this.m = {
      asphalt: std(0xffffff, { map: asphalt, roughness: 0.93, ...offset(-1) }),
      paint: std(0xf2f0e8, { roughness: 0.6, ...offset(-2) }),
      yellowPaint: std(0xf2c230, { roughness: 0.6, ...offset(-2) }),
      blocks: std(0xffffff, { map: blocks, roughness: 0.9 }),
      band: std(0x1f6b43, { roughness: 0.55 }),
      bandYellow: std(0xf2c230, { roughness: 0.55 }),
      roof: std(0xffffff, { map: metalRoof, roughness: 0.45, metalness: 0.6, side: DoubleSide }),
      trim: std(0x24262b, { roughness: 0.4, metalness: 0.6 }),
      drum: std(0x9aa0a6, { roughness: 0.35, metalness: 0.8 }),
      hazard: std(0xffffff, { map: hazard, roughness: 0.6 }),
      door: std(0xffffff, { map: rollup, roughness: 0.45, metalness: 0.55, side: DoubleSide }),
      inside: new MeshBasicMaterial({ color: 0x15171b, side: DoubleSide }),   // escuro atrás do portão aberto
      walkDoor: std(0xffffff, { map: walkTex, roughness: 0.5, metalness: 0.4 }),
      sale: new MeshBasicMaterial({ map: saleTex }),
      lamp: L.emissive(0xfff3dc, { base: 0xcfcfcf, night: 3.0 }),
      glowWarm: L.glow(0xfff0d8, glow, 0.4),
      signs,
    };
    return this.m;
  }

  #flush(batcher, parent, { shadow = false, detail = null, nightOnly = false, renderOrder = 0 } = {}) {
    const meshes = batcher.build(parent, () => ({ castShadow: shadow, receiveShadow: !nightOnly, renderOrder }));
    for (const mesh of meshes) {
      if (detail) detail.push(mesh);
      if (nightOnly) this.lighting.addNightOnly(mesh);
    }
    return meshes;
  }

  // ------------------------------------------------------------------ pátio
  #ground(s, m, detail) {
    const b = new MeshBatcher(), lines = new MeshBatcher();
    b.floor(m.asphalt, LOT.u1 - LOT.u0, LOT.v1 - LOT.v0, 0, Y0, (LOT.v0 + LOT.v1) / 2, 0, 4);
    this.#flush(b, s.root);
    // faixa de manobra diante do portão (não estacione) e a linha amarela junto à fachada
    const y = Y0 + 0.006;
    for (const e of [CAR_ZONE.u0 + 0.1, CAR_ZONE.u1 - 0.1]) lines.floor(m.yellowPaint, 0.15, FRONT * -1 - 0.6, e, y, FRONT / 2 - 0.3);
    lines.floor(m.paint, CD.u1 - CD.u0, 0.3, 0, y, FRONT + 0.4);
    for (let k = 0; k < 5; k++) lines.floor(m.yellowPaint, 0.18, 1.6, CD.u0 + 0.7 + k * (CD.u1 - CD.u0 - 1.4) / 4, y, FRONT + 1.6, 0.6);
    this.#flush(lines, s.root, { detail });
  }

  // ------------------------------------------------------------------ paredes e telhado
  #shell(s, m) {
    const b = new MeshBatcher(), depth = B.v1 - B.v0, midV = (B.v0 + B.v1) / 2, width = B.u1 - B.u0;
    for (const side of [-1, 1]) {
      b.plane(m.blocks, depth, H, side * B.u1, H / 2, midV, 0, side * Math.PI / 2, 0, 2);
      b.span(m.band, side * B.u1, 0, B.v0, side * (B.u1 + 0.02), 0.6, B.v1);          // barrado verde embaixo
      b.span(m.band, side * B.u1, H - 0.6, B.v0, side * (B.u1 + 0.02), H - 0.2, B.v1);
    }
    b.plane(m.blocks, width, H, 0, H / 2, B.v0, 0, Math.PI, 0, 2);
    b.span(m.band, B.u0, 0, B.v0 - 0.02, B.u1, 0.6, B.v0);
    // telhado de duas águas com beiral, e as empenas (triângulos) na frente e no fundo
    for (const side of [-1, 1]) {
      const half = width / 2 + 0.45, len = Math.hypot(half, RISE), ang = Math.atan2(RISE, half);
      const roof = new PlaneGeometry(len, depth + 1.0).rotateX(-Math.PI / 2).rotateZ(-side * ang);
      b.add(m.roof, roof, side * half / 2, H + RISE / 2, midV);
    }
    const gable = new Shape([[-width / 2, 0], [width / 2, 0], [0, RISE]].map(([x, y]) => ({ x, y })));
    for (const v of [B.v0, B.v1]) b.add(m.blocks, new ShapeGeometry(gable), 0, H, v + (v === B.v0 ? -0.01 : 0.01), 0, v === B.v0 ? Math.PI : 0, 0);
    // calhas
    for (const side of [-1, 1]) b.span(m.trim, side * (B.u1 + 0.3), H - 0.05, B.v0 - 0.5, side * (B.u1 + 0.5), H + 0.1, B.v1 + 0.5);
    this.#flush(b, s.root, { shadow: true });
  }

  // ------------------------------------------------------------------ fachada: vãos, letreiro, porta, luzes
  #facade(s, m) {
    const b = new MeshBatcher(), sign = new MeshBatcher(), fx = new MeshBatcher();
    // parede da fachada com os dois vãos (portão e porta de pedestre)
    const walls = [[B.u0, CD.u0, 0, H], [CD.u1, WD.u0, 0, H], [WD.u1, B.u1, 0, H], [CD.u0, CD.u1, CD.height, H], [WD.u0, WD.u1, WD.height, H]];
    for (const [u0, u1, y0, y1] of walls) b.plane(m.blocks, u1 - u0, y1 - y0, (u0 + u1) / 2, (y0 + y1) / 2, FRONT, 0, 0, 0, 2);
    b.span(m.band, B.u0, 0, FRONT, CD.u0, 0.6, FRONT + 0.03);
    b.span(m.band, CD.u1, 0, FRONT, WD.u0, 0.6, FRONT + 0.03);
    b.span(m.band, WD.u1, 0, FRONT, B.u1, 0.6, FRONT + 0.03);
    b.span(m.band, B.u0, H - 0.6, FRONT, B.u1, H - 0.2, FRONT + 0.04);
    b.span(m.bandYellow, B.u0, H - 0.2, FRONT, B.u1, H - 0.08, FRONT + 0.04);
    // batentes zebrados do portão, tambor da porta de enrolar e o fundo escuro atrás do vão
    for (const e of [-1, 1]) b.span(m.hazard, (e < 0 ? CD.u0 - 0.22 : CD.u1), 0, FRONT - 0.04, (e < 0 ? CD.u0 : CD.u1 + 0.22), CD.height, FRONT + 0.1);
    b.span(m.trim, CD.u0 - 0.22, CD.height, FRONT - 0.04, CD.u1 + 0.22, CD.height + 0.12, FRONT + 0.1);
    b.add(m.drum, new CylinderGeometry(0.3, 0.3, CD.u1 - CD.u0 + 0.3, 18), 0, CD.height + 0.32, FRONT - 0.36, 0, 0, Math.PI / 2);
    b.plane(m.inside, CD.u1 - CD.u0, CD.height, 0, CD.height / 2, FRONT - 1.2);
    for (const u of [CD.u0, CD.u1]) b.plane(m.inside, 1.2, CD.height, u, CD.height / 2, FRONT - 0.6, 0, Math.PI / 2, 0);
    b.floor(m.inside, CD.u1 - CD.u0, 1.2, 0, CD.height, FRONT - 0.6);
    // porta de pedestre (aço verde com visor), marco e marquise
    b.plane(m.walkDoor, WD.u1 - WD.u0, WD.height, (WD.u0 + WD.u1) / 2, WD.height / 2, FRONT + 0.02);
    for (const u of [WD.u0, WD.u1]) b.span(m.trim, u - 0.06, 0, FRONT - 0.04, u + 0.06, WD.height + 0.06, FRONT + 0.08);
    b.span(m.trim, WD.u0 - 0.06, WD.height, FRONT - 0.04, WD.u1 + 0.06, WD.height + 0.08, FRONT + 0.08);
    b.span(m.trim, WD.u0 - 0.45, WD.height + 0.35, FRONT, WD.u1 + 0.45, WD.height + 0.43, FRONT + 0.9);
    // caixa do letreiro sobre o portão
    b.span(m.trim, -3.4, CD.height + 0.55, FRONT, 3.4, CD.height + 1.45, FRONT + 0.14);
    this.#flush(b, s.root, { shadow: true });
    sign.plane(m.signs.get(s.site.id), 6.6, 0.82, 0, CD.height + 1.0, FRONT + 0.15);
    // arandelas (portão, porta e cantos) e o facho delas no pátio, à noite
    const lamps = [[-4.0, 3.4], [4.0, 3.4], [(WD.u0 + WD.u1) / 2, WD.height + 0.3], [-6.6, 3.4]];
    for (const [u, y] of lamps) {
      sign.span(m.trim, u - 0.16, y, FRONT, u + 0.16, y + 0.12, FRONT + 0.3);
      sign.span(m.lamp, u - 0.13, y - 0.02, FRONT + 0.03, u + 0.13, y, FRONT + 0.27);
      fx.floor(m.glowWarm, 5, 5, u, Y0 + 0.012, FRONT + 2.3);
    }
    this.#flush(sign, s.root);
    this.#flush(fx, s.root, { nightOnly: true, renderOrder: 3 });
    // placa À VENDA num cavalete no canto do pátio, virada para a rua (o GarageManager mostra ou esconde)
    s.sale = new Group();
    const board = new Mesh(new PlaneGeometry(1.7, 0.56), m.sale);
    board.position.set(0, 1.75, 0.03);
    const back = new Mesh(new PlaneGeometry(1.76, 0.62), m.trim);
    back.position.set(0, 1.75, 0);
    back.rotation.y = Math.PI;
    s.sale.add(board, back);
    for (const e of [-0.75, 0.75]) {
      const post = new Mesh(new CylinderGeometry(0.035, 0.035, 2.05, 6), m.trim);
      post.position.set(e, 1.02, -0.02);
      post.castShadow = true;
      s.sale.add(post);
    }
    s.sale.position.set(-5.8, 0, -1.2);
    s.root.add(s.sale);
    const p = s.frame.toWorld(-5.8, -1.2);
    this.map.addCircle([p.x, p.z, 0.25]);
  }

  // ------------------------------------------------------------------ portão de enrolar (anima)
  #door(s, m) {
    const g = new Group();
    g.position.set(0, 0, FRONT + 0.03);
    const panel = new Mesh(new PlaneGeometry(CD.u1 - CD.u0, CD.height), m.door);
    panel.position.y = CD.height / 2;
    panel.castShadow = panel.receiveShadow = true;
    g.add(panel);
    s.root.add(g);
    s.door = g;
  }

  /** Portão aberto na fração k (0 fechado, 1 aberto): a chapa sobe e enrola no tambor. */
  #poseDoor(s, k) {
    const panel = s.door.children[0], h = CD.height * (1 - 0.95 * k);
    panel.scale.y = h / CD.height;
    panel.position.y = CD.height - h / 2;
    const uv = panel.geometry.attributes.uv, top = h / CD.height;
    // a textura não estica: aparece só a parte de baixo da chapa (a de cima já enrolou no tambor)
    uv.setY(0, top), uv.setY(1, top), uv.setY(2, 0), uv.setY(3, 0);
    uv.needsUpdate = true;
    panel.visible = k < 0.995;
    s.door.updateMatrixWorld(true);
  }
}
