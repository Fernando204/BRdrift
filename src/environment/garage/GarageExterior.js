import { Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, PlaneGeometry, CylinderGeometry, Color, DoubleSide } from 'three';
import { MeshBatcher, canvasTexture, radialGlowTexture, noise } from '../club/ClubGeometry.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import {
  GARAGE, GARAGE_BAYS, GARAGE_FLOOR_Y, garageSites, siteFrame, garageBlocks, garageFloorAt, garageSolids,
} from './GarageLayout.js';

const B = GARAGE.building, DOOR = GARAGE.door, LOT = GARAGE.lot;
const FRONT = B.v1, Y0 = GARAGE_FLOOR_Y, H = B.height;
const OPEN_SPEED = 0.7;       // portões por segundo (0 → 1)

/**
 * Garagens do mapa por fora e por dentro (um "extra" do CityMap, como a oficina): para cada terreno, pátio
 * asfaltado, galpão de blocos com 4 boxes, portões de enrolar, letreiro com o número, luminárias e a placa
 * À VENDA (mostrada quando a garagem não é do jogador). Os portões abrem e fecham (GarageManager decide
 * quais) e os carros guardados aparecem lá dentro (também pelo GarageManager).
 *
 * O galpão é sólido para a colisão (ninguém entra nos boxes): o carro pego aparece no pátio, diante do
 * portão do box dele. Geometria fundida por material (poucas chamadas de desenho por garagem).
 */
export class GarageExterior {
  constructor(map) {
    this.map = map;
    this.lighting = new ExteriorLighting();
    this.sites = garageSites(map.id).map(site => ({
      site, frame: siteFrame(site), root: null, doors: [], open: [0, 0, 0, 0], target: [0, 0, 0, 0], sale: null, saleShown: true,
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
  driveways() {
    return this.sites.map(s => {
      const p = s.frame.toWorld(0, s.site.sidewalk);
      return [p.x, p.z, 8.2, 0, 100];
    });
  }

  build() {
    const m = this.#materials();
    for (const s of this.sites) {
      const chunk = this.map.chunks.at(s.site.x, s.site.z);
      s.root = new Group();
      s.root.name = 'Garagem ' + s.site.id;
      s.root.position.set(s.site.x, 0, s.site.z);
      s.root.rotation.y = s.site.rotation;
      chunk.group.add(s.root);
      const detail = [];
      this.#ground(s, m, detail);
      this.#shell(s, m);
      this.#facade(s, m, detail);
      this.#doors(s, m);
      for (const mesh of detail) chunk.detail.push(mesh);
      for (const r of garageSolids()) this.map.addObstacle(s.frame.rect(...r));
    }
    this.lighting.setNight(false);
  }

  /** Portões e placa À VENDA mudam depois de construídos (o mapa congela as matrizes: atualizadas à mão). */
  unfreeze() {
    for (const s of this.sites) for (const d of s.doors) d.traverse(o => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = true; });
  }

  setNight(night) {
    this.lighting.setNight(night);
  }

  /** Site pelo id do servidor. */
  get(id) {
    return this.sites.find(s => s.site.id === id) || null;
  }

  /** Portões que devem ficar abertos (true/false por box). Abrem e fecham aos poucos em update(). */
  setDoors(id, open) {
    const s = this.get(id);
    if (s) for (let i = 0; i < 4; i++) s.target[i] = open[i] ? 1 : 0;
  }

  /** Placa À VENDA: aparece nas garagens que não são do jogador (offline, em todas). */
  setForSale(id, forSale) {
    const s = this.get(id);
    if (!s || s.saleShown === forSale) return;
    s.saleShown = forSale;
    if (s.sale) s.sale.visible = forSale;
  }

  update(t) {
    const now = t, dt = Math.min(0.1, Math.max(0, now - (this.lastT ?? now)));
    this.lastT = now;
    for (const s of this.sites) {
      for (let i = 0; i < 4; i++) {
        const target = s.target[i], cur = s.open[i];
        if (cur === target) continue;
        const next = cur < target ? Math.min(target, cur + OPEN_SPEED * dt) : Math.max(target, cur - OPEN_SPEED * dt);
        s.open[i] = next;
        this.#poseDoor(s.doors[i], next);
      }
    }
  }

  /** Ícone no minimapa e no mapa do GPS: quadrado verde com um portão de garagem e o número. */
  drawMapTop(g, P2, k) {
    for (const s of this.sites) {
      const c = s.frame.toWorld(0, -12), [x, y] = P2(c.x, c.z), r = Math.max(6, 8 * k * 4);
      g.fillStyle = '#2f7d4f';
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1.5, r * 0.16);
      g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
      // telhado e portão de enrolar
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
    for (const s of this.sites) s.root?.removeFromParent();
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    if (this.m) return this.m;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    const lit = (color, map = null, k = 0.3, extra = {}) => new MeshStandardMaterial({
      color, map, emissive: new Color(color).multiplyScalar(k), emissiveMap: map, roughness: 0.8, ...extra,
    });
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const asphalt = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#3c3d41', 9000, 0.12));
    const concrete = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#9a9890', 7000, 0.07, 2);
      g.strokeStyle = 'rgba(0,0,0,.18)', g.lineWidth = 2;
      g.beginPath(), g.moveTo(0, 128), g.lineTo(w, 128), g.moveTo(128, 0), g.lineTo(128, h), g.stroke();
    });
    const blocks = canvasTexture(256, 256, (g, w, h) => {      // bloco pintado (bege claro)
      noise(g, w, h, '#ddd6c6', 3000, 0.05);
      g.strokeStyle = 'rgba(0,0,0,.10)', g.lineWidth = 2;
      for (let r = 0; r < 8; r++) {
        g.beginPath(), g.moveTo(0, r * 32), g.lineTo(w, r * 32), g.stroke();
        for (let c = 0; c < 4; c++) { const x = c * 64 + (r % 2) * 32; g.beginPath(), g.moveTo(x, r * 32), g.lineTo(x, r * 32 + 32), g.stroke(); }
      }
    });
    const rollup = canvasTexture(128, 256, (g, w, h) => {      // chapa ondulada do portão de enrolar
      for (let y = 0; y < h; y++) {
        const s = 170 + 45 * Math.sin(y / h * Math.PI * 28);
        g.fillStyle = `rgb(${s - 6},${s},${s + 6})`, g.fillRect(0, y, w, 1);
      }
      g.fillStyle = 'rgba(0,0,0,.35)', g.fillRect(w / 2 - 10, h - 34, 20, 10);   // puxador
    }, { wrap: false });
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
    const numberTex = canvasTexture(512, 128, (g, w, h) => {   // números dos boxes (1 a 4)
      g.fillStyle = '#16161a', g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd23f', g.font = '900 96px Arial', g.textAlign = 'center', g.textBaseline = 'middle';
      for (let i = 0; i < 4; i++) g.fillText(String(i + 1), (i + 0.5) * w / 4, h / 2 + 4);
    }, { wrap: false });
    const saleTex = canvasTexture(512, 160, (g, w, h) => {
      g.fillStyle = '#c4161c', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffffff', g.lineWidth = 8, g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#ffffff', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = '900 78px "Arial Black", Arial', g.fillText('À VENDA', w / 2, h * 0.42);
      g.font = 'bold 34px Arial', g.fillText('GARAGEM PARA 4 CARROS', w / 2, h * 0.78);
    }, { wrap: false });
    this.m = {
      asphalt: std(0xffffff, { map: asphalt, roughness: 0.93, ...offset(-1) }),
      concrete: lit(0xffffff, concrete, 0.12, { roughness: 0.85, ...offset(-1) }),
      paint: std(0xf2f0e8, { roughness: 0.6, ...offset(-2) }),
      yellowPaint: std(0xf2c230, { roughness: 0.6, ...offset(-2) }),
      blocks: std(0xffffff, { map: blocks, roughness: 0.9 }),
      innerWall: lit(0xffffff, blocks, 0.25, { roughness: 0.9 }),
      partition: lit(0xb9b4a8, null, 0.2, { roughness: 0.9 }),
      band: std(0x1f6b43, { roughness: 0.55 }),
      bandYellow: std(0xf2c230, { roughness: 0.55 }),
      roof: std(0x8b8d90, { roughness: 0.9 }),
      ceiling: lit(0x9a9ea4, null, 0.22, { roughness: 0.7, side: DoubleSide }),
      trim: std(0x24262b, { roughness: 0.4, metalness: 0.6 }),
      drum: std(0x9aa0a6, { roughness: 0.35, metalness: 0.8 }),
      door: std(0xffffff, { map: rollup, roughness: 0.45, metalness: 0.55, side: DoubleSide }),
      numbers: L.emissive(0xffffff, { map: numberTex, base: 0xffffff, day: 0.05, night: 0.9, roughness: 0.4 }),
      sale: new MeshBasicMaterial({ map: saleTex }),
      panelLight: new MeshBasicMaterial({ color: new Color(1.5, 1.52, 1.55) }),   // luminária do box (sempre acesa)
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

  // ------------------------------------------------------------------ pátio e piso dos boxes
  #ground(s, m, detail) {
    const b = new MeshBatcher(), lines = new MeshBatcher();
    b.floor(m.asphalt, LOT.u1 - LOT.u0, LOT.v1 - FRONT, 0, Y0, (FRONT + LOT.v1) / 2, 0, 4);
    b.floor(m.concrete, B.u1 - B.u0, B.v1 - B.v0, 0, Y0 + 0.003, (B.v0 + B.v1) / 2, 0, 4);
    b.floor(m.asphalt, LOT.u1 - LOT.u0, B.v0 - LOT.v0 + 0.01, 0, Y0, (LOT.v0 + B.v0) / 2, 0, 4);
    for (const side of [-1, 1]) b.floor(m.asphalt, LOT.u1 - B.u1, B.v1 - B.v0, side * (B.u1 + LOT.u1) / 2, Y0, (B.v0 + B.v1) / 2, 0, 4);
    this.#flush(b, s.root);
    // faixas de cada box no pátio e a faixa amarela de "não estacione" diante dos portões
    const y = Y0 + 0.006;
    for (const u of [-7.2, -3.6, 0, 3.6, 7.2]) lines.floor(m.paint, 0.1, 6.5, u, y, FRONT + 3.4);
    lines.floor(m.yellowPaint, B.u1 - B.u0, 0.18, 0, y, FRONT + 0.35);
    this.#flush(lines, s.root, { detail });
  }

  // ------------------------------------------------------------------ paredes, laje e boxes
  #shell(s, m) {
    const b = new MeshBatcher(), inner = new MeshBatcher(), W = B.wall, depth = B.v1 - B.v0, midV = (B.v0 + B.v1) / 2, width = B.u1 - B.u0;
    for (const side of [-1, 1]) {
      b.plane(m.blocks, depth, H, side * B.u1, H / 2, midV, 0, side * Math.PI / 2, 0, 2);
      b.span(m.band, side * B.u1, H - 0.7, B.v0, side * (B.u1 + 0.02), H - 0.25, B.v1);
    }
    b.plane(m.blocks, width, H, 0, H / 2, B.v0, 0, Math.PI, 0, 2);
    // laje com platibanda
    b.span(m.roof, B.u0 - 0.15, H, B.v0 - 0.15, B.u1 + 0.15, H + 0.25, B.v1 + 0.15);
    b.span(m.trim, B.u0 - 0.2, H + 0.25, B.v0 - 0.2, B.u1 + 0.2, H + 0.45, B.v0 + 0.05);
    b.span(m.trim, B.u0 - 0.2, H + 0.25, B.v1 - 0.05, B.u1 + 0.2, H + 0.45, B.v1 + 0.2);
    this.#flush(b, s.root, { shadow: true });
    // dentro: paredes, divisórias entre os boxes, forro e uma luminária por box
    const IH = H - 0.3;
    inner.plane(m.innerWall, width - 2 * W, IH, 0, IH / 2, B.v0 + W + 0.005, 0, 0, 0, 2);
    for (const side of [-1, 1]) inner.plane(m.innerWall, depth - 2 * W, IH, side * (B.u1 - W - 0.005), IH / 2, midV, 0, -side * Math.PI / 2, 0, 2);
    for (const u of [-3.6, 0, 3.6]) inner.span(m.partition, u - 0.08, 0, B.v0 + W, u + 0.08, IH, B.v1 - W);
    inner.floor(m.ceiling, width - 2 * W, depth - 2 * W, 0, IH, midV);
    for (const bay of GARAGE_BAYS) inner.floor(m.panelLight, 1.2, 0.35, bay.u, IH - 0.02, midV - 0.8);
    this.#flush(inner, s.root);
  }

  // ------------------------------------------------------------------ fachada: pilares, letreiro, números
  #facade(s, m, detail) {
    const b = new MeshBatcher(), sign = new MeshBatcher(), fx = new MeshBatcher();
    const edges = [B.u0, ...GARAGE_BAYS.flatMap(bay => [bay.u - DOOR.width / 2, bay.u + DOOR.width / 2]), B.u1];
    for (let i = 0; i < edges.length; i += 2) b.plane(m.blocks, edges[i + 1] - edges[i], DOOR.height, (edges[i] + edges[i + 1]) / 2, DOOR.height / 2, FRONT, 0, 0, 0, 2);
    b.plane(m.blocks, B.u1 - B.u0, H - DOOR.height, 0, DOOR.height + (H - DOOR.height) / 2, FRONT, 0, 0, 0, 2);
    // marcos dos portões, faixa verde e amarela no alto
    for (const bay of GARAGE_BAYS) {
      for (const e of [-1, 1]) b.span(m.trim, bay.u + e * DOOR.width / 2 - 0.08, 0, FRONT - 0.04, bay.u + e * DOOR.width / 2 + 0.08, DOOR.height + 0.08, FRONT + 0.08);
      b.span(m.trim, bay.u - DOOR.width / 2 - 0.08, DOOR.height, FRONT - 0.04, bay.u + DOOR.width / 2 + 0.08, DOOR.height + 0.1, FRONT + 0.08);
    }
    b.span(m.band, B.u0, H - 0.7, FRONT, B.u1, H - 0.25, FRONT + 0.05);
    b.span(m.bandYellow, B.u0, H - 0.25, FRONT, B.u1, H - 0.12, FRONT + 0.05);
    b.span(m.trim, -3.3, 3.05, FRONT, 3.3, 3.95, FRONT + 0.14);               // caixa do letreiro
    this.#flush(b, s.root, { shadow: true });
    sign.plane(m.signs.get(s.site.id), 6.4, 0.82, 0, 3.5, FRONT + 0.15);
    // números dos boxes: um pedaço da textura (1 a 4) acima de cada portão
    for (const bay of GARAGE_BAYS) {
      const plate = new PlaneGeometry(0.46, 0.34);
      const uv = plate.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (bay.index + uv.getX(k)) / 4);
      sign.add(m.numbers, plate, bay.u - DOOR.width / 2 + 0.4, DOOR.height + 0.35, FRONT + 0.06);
    }
    // arandelas entre os portões e o facho delas no pátio, à noite
    for (const u of [-7.2, -3.6, 0, 3.6, 7.2]) {
      sign.span(m.trim, u - 0.16, 2.88, FRONT, u + 0.16, 3.0, FRONT + 0.3);
      sign.span(m.lamp, u - 0.13, 2.86, FRONT + 0.03, u + 0.13, 2.88, FRONT + 0.27);
      fx.floor(m.glowWarm, 4.5, 4.5, u, Y0 + 0.012, FRONT + 2.2);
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
    s.sale.position.set(5.6, 0, -1.2);
    s.root.add(s.sale);
    const p = s.frame.toWorld(5.6, -1.2);
    this.map.addCircle([p.x, p.z, 0.25]);
  }

  // ------------------------------------------------------------------ portões de enrolar (um grupo por box)
  #doors(s, m) {
    for (const bay of GARAGE_BAYS) {
      const g = new Group();
      g.position.set(bay.u, 0, FRONT + 0.02);
      const panel = new Mesh(new PlaneGeometry(DOOR.width, DOOR.height), m.door);
      panel.position.y = DOOR.height / 2;
      panel.castShadow = true;
      panel.receiveShadow = true;
      panel.name = 'portao';
      const drum = new Mesh(new CylinderGeometry(0.2, 0.2, DOOR.width + 0.1, 14), m.drum);
      drum.rotation.z = Math.PI / 2;
      drum.position.set(0, DOOR.height + 0.2, -0.22);
      g.add(panel, drum);
      s.root.add(g);
      s.doors.push(g);
    }
  }

  /** Portão aberto na fração k (0 fechado, 1 aberto): a chapa sobe e enrola no tambor. */
  #poseDoor(g, k) {
    const panel = g.children[0], h = DOOR.height * (1 - 0.94 * k);
    panel.scale.y = h / DOOR.height;
    panel.position.y = DOOR.height - h / 2;
    const uv = panel.geometry.attributes.uv, top = h / DOOR.height;
    // a textura não estica: aparece só a parte de baixo da chapa (a de cima já enrolou no tambor)
    uv.setY(0, top), uv.setY(1, top), uv.setY(2, 0), uv.setY(3, 0);
    uv.needsUpdate = true;
    panel.visible = k < 0.995;
    g.updateMatrixWorld(true);
  }
}
