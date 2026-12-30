import { Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, TorusGeometry, Color, DoubleSide } from 'three';
import { MeshBatcher, canvasTexture, radialGlowTexture, noise } from '../club/ClubGeometry.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import { LAMP } from '../LampField.js';
import { siteRect } from '../maps/terrain/sites.js';
import {
  DEALER_LAYOUT as L, DEALER_FLOOR_Y, TURNTABLE_Y, DEALER_SPOTS, DEALER_FIXED_SPOTS, SPOT_RADIUS, dealerWorldPoint, dealerRect, dealerBlocks,
  dealerFloorAt, dealerSolids, spotRect,
} from './DealerLayout.js';

const B = L.building, Dr = L.door, D = L.desk, FRONT = B.v1, Y0 = DEALER_FLOOR_Y, H = B.height;
const CEILING_LIGHTS = [-11, -5.5, 0, 5.5, 11].flatMap(u => [-14.5, -19.5, -24.5, -28.5].map(v => [u, v]));

/**
 * DRIFT BR MOTORS por fora e por dentro (um "extra" do CityMap): pátio com duas bases de exposição viradas
 * para a rua, salão de vidro com quatro plataformas giratórias, balcão do vendedor com o logotipo,
 * cartazes, vasos, luminárias e o letreiro luminoso; totem na calçada. Os carros expostos e o vendedor
 * ficam no DealerManager (mudam com a vitrine do dia).
 *
 * O salão é aberto (sem cena própria, como a oficina): entra-se a pé pela porta de vidro. Sem luzes novas:
 * materiais do interior com um pouco de emissão e o letreiro e as luminárias acesos à noite.
 */
export class DealerExterior {
  constructor(map) {
    this.map = map;
    this.lighting = new ExteriorLighting();
    this.root = new Group();
    this.root.name = L.name;
    this.root.position.set(L.x, 0, L.z);
    this.root.rotation.y = L.rotation;
    this.turntables = [];       // grupos das plataformas do salão
    this.detail = [];
    this.spin = 0;
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r) {
    return dealerBlocks(x, z, r + 1);
  }

  surface(x, z, out) {
    const y = dealerFloorAt(x, z);
    if (y === null) return;
    out.onRoad = true;
    out.height = Math.max(out.height, y);
  }

  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada (TerrainField.addSite). */
  terrainSites() {
    return [siteRect('concessionária', dealerWorldPoint, { ...L.footprint, v1: 0 }, this.driveways()[0])];
  }

  driveways() {
    const p = dealerWorldPoint(0, L.sidewalk);
    return [[p.x, p.z, 9, 0, 100]];
  }

  *buildSteps() {
    const chunk = this.map.chunks.at(L.x, L.z);
    this.root.position.y = this.map.siteY?.(L.x, L.z) ?? 0;   // relevo: na cota do sítio
    chunk.group.add(this.root);
    yield;
    this.#ground();
    yield;
    this.#shell();
    yield;
    this.#facade();
    yield;
    this.#interior();
    yield;
    this.#spots();
    for (const mesh of this.detail) chunk.detail.push(mesh);
    this.lighting.setNight(false);
    for (const r of dealerSolids()) this.map.addObstacle(dealerRect(...r));
    for (const spot of [...DEALER_SPOTS, ...DEALER_FIXED_SPOTS]) this.map.addObstacle(spotRect(spot));
    // as lâmpadas do salão e do pátio iluminam os carros expostos e o vendedor
    for (const [u, v, h, r] of [[-7.5, -20.5, 5.4, 18], [7.5, -20.5, 5.4, 18], [0, -25, 5, 13], [0, -6, 4.6, 19]]) {
      const p = dealerWorldPoint(u, v);
      this.map.lamps.add(p.x, this.root.position.y + h, p.z, r, LAMP.LED);
    }
    const totem = dealerWorldPoint(-15.6, -0.9);
    this.map.addCircle([totem.x, totem.z, 0.5]);
  }


  setNight(night) {
    this.lighting.setNight(night);
  }

  /** Ângulo das plataformas do salão (redondas: quem mostra o giro são os carros, no DealerManager). */
  update(t) {
    this.spin = t * 0.12;
  }

  /** Ícone no minimapa e no GPS: quadrado vermelho com um carrinho e o cifrão. */
  drawMapTop(g, P2, k) {
    const c = dealerWorldPoint(0, -18), [x, y] = P2(c.x, c.z), r = Math.max(7, 10 * k * 4);
    g.fillStyle = '#c4161c';
    g.strokeStyle = '#ffffff';
    g.lineWidth = Math.max(1.5, r * 0.15);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
    g.fillStyle = '#ffffff';
    // carrinho de lado
    g.beginPath(), g.roundRect(x - r * 0.72, y - r * 0.02, r * 1.44, r * 0.42, r * 0.12), g.fill();
    g.beginPath(), g.moveTo(x - r * 0.42, y), g.lineTo(x - r * 0.25, y - r * 0.32), g.lineTo(x + r * 0.28, y - r * 0.32), g.lineTo(x + r * 0.46, y), g.closePath(), g.fill();
    g.fillStyle = '#c4161c';
    for (const s of [-1, 1]) g.beginPath(), g.arc(x + s * r * 0.4, y + r * 0.42, r * 0.17, 0, Math.PI * 2), g.fill();
    g.fillStyle = '#ffd23f';
    g.font = `bold ${Math.round(r * 0.75)}px Arial`;
    g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillText('$', x, y - r * 0.62);
  }

  dispose() {}

  // ------------------------------------------------------------------ materiais
  #materials() {
    if (this.m) return this.m;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.7, ...extra });
    const lit = (color, map = null, k = 0.3, extra = {}) => new MeshStandardMaterial({
      color, map, emissive: new Color(color).multiplyScalar(k), emissiveMap: map, roughness: 0.6, ...extra,
    });
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const asphalt = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#3a3b3f', 9000, 0.12));
    const pavers = canvasTexture(256, 256, (g, w, h) => {     // piso intertravado do pátio
      noise(g, w, h, '#8e8a84', 6000, 0.08);
      g.strokeStyle = 'rgba(40,36,32,.35)', g.lineWidth = 2;
      for (let r = 0; r < 8; r++) {
        g.beginPath(), g.moveTo(0, r * 32), g.lineTo(w, r * 32), g.stroke();
        for (let c = 0; c < 4; c++) { const x = c * 64 + (r % 2) * 32; g.beginPath(), g.moveTo(x, r * 32), g.lineTo(x, r * 32 + 32), g.stroke(); }
      }
    });
    const tiles = canvasTexture(512, 512, (g, w, h) => {      // porcelanato claro polido
      g.fillStyle = '#e9e9e6', g.fillRect(0, 0, w, h);
      for (let k = 0; k < 2600; k++) { const s = 200 + Math.random() * 40; g.fillStyle = `rgba(${s},${s},${s},.25)`, g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
      g.strokeStyle = 'rgba(0,0,0,.12)', g.lineWidth = 2;
      for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(0, k * 128), g.lineTo(w, k * 128), g.moveTo(k * 128, 0), g.lineTo(k * 128, h), g.stroke();
    });
    const panels = canvasTexture(256, 256, (g, w, h) => {     // fachada de ACM branco
      g.fillStyle = '#f1f2f3', g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,.14)', g.lineWidth = 3;
      g.strokeRect(0, 0, w, h), g.beginPath(), g.moveTo(0, h / 2), g.lineTo(w, h / 2), g.stroke();
    });
    const logo = (g, w, h, big) => {
      g.textAlign = 'left', g.textBaseline = 'middle';
      g.font = `900 ${big}px "Arial Black", Arial, sans-serif`;
      const a = 'DRIFT BR ', b = 'MOTORS', wa = g.measureText(a).width, wb = g.measureText(b).width;
      const scale = Math.min(1, (w * 0.92) / (wa + wb)), x0 = (w - (wa + wb) * scale) / 2;
      g.save(), g.translate(x0, h / 2), g.scale(scale, 1);
      g.fillStyle = '#ffffff', g.fillText(a, 0, 0);
      g.fillStyle = '#ff4a3d', g.fillText(b, wa, 0);
      g.restore();
    };
    const signTex = canvasTexture(1024, 160, (g, w, h) => {
      g.fillStyle = '#121418', g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff4a3d', g.fillRect(0, h - 10, w, 10);
      logo(g, w, h, 92);
    }, { wrap: false });
    const deskTex = canvasTexture(512, 128, (g, w, h) => {
      g.fillStyle = '#16181d', g.fillRect(0, 0, w, h);
      logo(g, w, h, 46);
    }, { wrap: false });
    const totemTex = canvasTexture(256, 768, (g, w, h) => {
      g.fillStyle = '#121418', g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff4a3d', g.fillRect(0, 0, w, 14), g.fillRect(0, h - 14, w, 14);
      g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillStyle = '#ffffff', g.font = '900 64px "Arial Black", Arial';
      g.fillText('DRIFT', w / 2, 130), g.fillText('BR', w / 2, 210);
      g.fillStyle = '#ff4a3d', g.font = '900 44px "Arial Black", Arial', g.fillText('MOTORS', w / 2, 290);
      g.fillStyle = '#d8dbe0', g.font = 'bold 30px Arial';
      ['SEMINOVOS', 'ESPORTIVOS', 'RAROS', 'TUNADOS'].forEach((t, i) => g.fillText(t, w / 2, 420 + i * 70));
    }, { wrap: false });
    const posterTex = (title, sub, color) => canvasTexture(256, 352, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, color), grad.addColorStop(1, '#111318');
      g.fillStyle = grad, g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff', g.textAlign = 'center', g.font = '900 40px "Arial Black", Arial';
      g.fillText(title, w / 2, 90);
      g.font = 'bold 22px Arial', g.fillText(sub, w / 2, 130);
      g.fillStyle = 'rgba(255,255,255,.85)';                    // silhueta de carro esportivo
      g.beginPath(), g.moveTo(30, 260), g.lineTo(70, 215), g.lineTo(165, 205), g.lineTo(215, 235), g.lineTo(230, 262), g.closePath(), g.fill();
      g.fillStyle = '#111318';
      for (const x of [75, 190]) g.beginPath(), g.arc(x, 262, 20, 0, 7), g.fill();
    }, { wrap: false });
    const Lt = this.lighting, glow = radialGlowTexture();
    this.m = {
      asphalt: std(0xffffff, { map: asphalt, roughness: 0.93, ...offset(-1) }),
      pavers: std(0xffffff, { map: pavers, roughness: 0.9, ...offset(-1) }),
      tiles: lit(0xffffff, tiles, 0.22, { roughness: 0.18, metalness: 0.05, ...offset(-1) }),
      paint: std(0xf2f0e8, { roughness: 0.6, ...offset(-2) }),
      panels: std(0xffffff, { map: panels, roughness: 0.45, metalness: 0.2 }),
      innerWall: lit(0xf3f3f1, null, 0.32, { roughness: 0.8 }),
      accent: lit(0xd8261c, null, 0.3, { roughness: 0.45 }),
      dark: std(0x1b1d22, { roughness: 0.4, metalness: 0.6 }),
      steel: lit(0xb8bec6, null, 0.2, { roughness: 0.3, metalness: 0.85 }),
      roof: std(0x8b8d90, { roughness: 0.9 }),
      ceiling: lit(0xf5f5f3, null, 0.35, { roughness: 0.8, side: DoubleSide }),
      glass: std(0x8fb6cc, { roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
      turntable: lit(0x2b2e34, null, 0.15, { roughness: 0.25, metalness: 0.6 }),
      ring: new MeshBasicMaterial({ color: new Color(1.4, 0.35, 0.28) }),   // aro de LED das plataformas
      base: std(0x9a9ca0, { roughness: 0.5, metalness: 0.3 }),
      desk: lit(0xf6f6f4, null, 0.3, { roughness: 0.3 }),
      deskLogo: lit(0xffffff, deskTex, 0.45, { roughness: 0.4 }),
      wood: lit(0x6b4a2e, null, 0.25, { roughness: 0.6 }),
      plant: lit(0x2e7d4a, null, 0.18, { roughness: 0.9 }),
      pot: lit(0x3a3d44, null, 0.2, { roughness: 0.5 }),
      screen: new MeshBasicMaterial({ color: new Color(0.3, 0.5, 0.85) }),
      posters: [posterTex('RAROS', 'Mustang · Porsche', '#a8170f'), posterTex('TUNADOS', 'rodas · turbo · nitro', '#1f4fb5'),
        posterTex('NOVOS', 'todo dia às 6h', '#1f7a4a')].map(t => lit(0xffffff, t, 0.4, { roughness: 0.8 })),
      lightPanel: new MeshBasicMaterial({ color: new Color(1.6, 1.62, 1.66) }),
      sign: Lt.emissive(0xffffff, { map: signTex, base: 0xffffff, day: 0.1, night: 1.5, roughness: 0.35 }),
      totem: Lt.emissive(0xffffff, { map: totemTex, base: 0xffffff, day: 0.06, night: 1.2, roughness: 0.4 }),
      lamp: Lt.emissive(0xfff3dc, { base: 0xcfcfcf, night: 3.0 }),
      glowWarm: Lt.glow(0xfff0d8, glow, 0.45),
      glowShow: Lt.glow(0xe8f0ff, glow, 0.35),
    };
    return this.m;
  }

  #flush(batcher, { shadow = false, detail = false, nightOnly = false, renderOrder = 0, parent = this.root } = {}) {
    const meshes = batcher.build(parent, () => ({ castShadow: shadow, receiveShadow: !nightOnly, renderOrder }));
    for (const mesh of meshes) {
      if (detail) this.detail.push(mesh);
      if (nightOnly) this.lighting.addNightOnly(mesh);
    }
    return meshes;
  }

  // ------------------------------------------------------------------ pátio
  #ground() {
    const m = this.#materials(), b = new MeshBatcher(), lines = new MeshBatcher(), Lt = L.lot;
    b.floor(m.pavers, Lt.u1 - Lt.u0, Lt.v1 - FRONT, 0, Y0, (FRONT + Lt.v1) / 2, 0, 4);
    b.floor(m.tiles, B.u1 - B.u0, B.v1 - B.v0, 0, Y0 + 0.004, (B.v0 + B.v1) / 2, 0, 5);
    b.floor(m.asphalt, Lt.u1 - Lt.u0, B.v0 - Lt.v0 + 0.01, 0, Y0, (Lt.v0 + B.v0) / 2, 0, 4);
    for (const s of [-1, 1]) b.floor(m.asphalt, Lt.u1 - B.u1, B.v1 - B.v0, s * (B.u1 + Lt.u1) / 2, Y0, (B.v0 + B.v1) / 2, 0, 4);
    this.#flush(b);
    // faixa de pedestres até a porta
    for (let k = 0; k < 6; k++) lines.floor(m.paint, 3.0, 0.45, 0, Y0 + 0.006, -1.4 - k * 1.5);
    this.#flush(lines, { detail: true });
  }

  // ------------------------------------------------------------------ paredes, laje e letreiro
  #shell() {
    const m = this.#materials(), b = new MeshBatcher(), inner = new MeshBatcher(), lights = new MeshBatcher();
    const W = B.wall, depth = B.v1 - B.v0, midV = (B.v0 + B.v1) / 2, width = B.u1 - B.u0;
    for (const s of [-1, 1]) b.plane(m.panels, depth, H, s * B.u1, H / 2, midV, 0, s * Math.PI / 2, 0, 3);
    b.plane(m.panels, width, H, 0, H / 2, B.v0, 0, Math.PI, 0, 3);
    b.span(m.roof, B.u0 - 0.3, H, B.v0 - 0.3, B.u1 + 0.3, H + 0.3, B.v1 + 1.6);              // laje com marquise na frente
    b.span(m.dark, B.u0 - 0.35, H + 0.3, B.v1 + 1.5, B.u1 + 0.35, H + 1.45, B.v1 + 1.7);       // testeira do letreiro
    b.span(m.accent, B.u0 - 0.35, H + 0.25, B.v1 + 1.45, B.u1 + 0.35, H + 0.32, B.v1 + 1.72);
    for (const u of [B.u0 + 0.3, -7.5, 7.5, B.u1 - 0.3]) b.cylinder(m.steel, 0.12, 0.12, H, u, 0, B.v1 + 1.35, 12);   // pilares da marquise
    this.#flush(b, { shadow: true });
    const sign = new MeshBatcher();
    sign.plane(m.sign, 17, 1.0, 0, H + 0.87, B.v1 + 1.72);
    this.#flush(sign);
    // dentro: paredes claras, faixa vermelha, forro com painéis de LED
    inner.plane(m.innerWall, width - 2 * W, H, 0, H / 2, B.v0 + W + 0.005, 0, 0, 0);
    for (const s of [-1, 1]) inner.plane(m.innerWall, depth - 2 * W, H, s * (B.u1 - W - 0.005), H / 2, midV, 0, -s * Math.PI / 2, 0);
    inner.plane(m.accent, width - 2 * W, 0.25, 0, 3.3, B.v0 + W + 0.01, 0, 0, 0);
    for (const s of [-1, 1]) inner.plane(m.accent, depth - 2 * W, 0.25, s * (B.u1 - W - 0.01), 3.3, midV, 0, -s * Math.PI / 2, 0);
    inner.floor(m.ceiling, width - 2 * W, depth - 2 * W, 0, H - 0.02, midV);
    this.#flush(inner);
    for (const [u, v] of CEILING_LIGHTS) lights.floor(m.lightPanel, 1.4, 1.4, u, H - 0.05, v);
    this.#flush(lights);
  }

  // ------------------------------------------------------------------ frente de vidro, porta e totem
  #facade() {
    const m = this.#materials(), frame = new MeshBatcher(), glass = new MeshBatcher(), fx = new MeshBatcher();
    // caixilhos verticais a cada 3 m e travessa no alto da porta
    for (let u = B.u0; u <= B.u1 + 1e-6; u += 3) {
      if (u > Dr.u0 + 0.01 && u < Dr.u1 - 0.01) continue;
      frame.span(m.dark, u - 0.06, 0, FRONT - 0.06, u + 0.06, H, FRONT + 0.06);
    }
    for (const u of [Dr.u0, Dr.u1]) frame.span(m.dark, u - 0.07, 0, FRONT - 0.07, u + 0.07, H, FRONT + 0.07);
    frame.span(m.dark, B.u0, Dr.height, FRONT - 0.06, B.u1, Dr.height + 0.1, FRONT + 0.06);
    frame.span(m.dark, B.u0, 0, FRONT - 0.07, B.u1, 0.12, FRONT + 0.07);
    this.#flush(frame, { shadow: true });
    for (const [u0, u1] of [[B.u0, Dr.u0], [Dr.u1, B.u1]]) glass.plane(m.glass, u1 - u0, H, (u0 + u1) / 2, H / 2, FRONT);
    glass.plane(m.glass, Dr.u1 - Dr.u0, H - Dr.height, 0, Dr.height + (H - Dr.height) / 2, FRONT);
    this.#flush(glass, { renderOrder: 2 });
    // totem na calçada do lote e arandelas da marquise (com o facho no pátio à noite)
    const totem = new MeshBatcher(), tp = { u: -15.6, v: -0.9 };
    totem.span(m.dark, tp.u - 0.45, 0, tp.v - 0.25, tp.u + 0.45, 4.6, tp.v + 0.25);
    totem.plane(m.totem, 0.86, 2.58, tp.u, 2.9, tp.v + 0.26);
    totem.plane(m.totem, 0.86, 2.58, tp.u, 2.9, tp.v - 0.26, 0, Math.PI, 0);
    for (const u of [-11, -4.5, 4.5, 11]) {
      totem.span(m.lamp, u - 0.6, H - 0.03, B.v1 + 0.5, u + 0.6, H, B.v1 + 0.9);
      fx.floor(m.glowWarm, 6, 6, u, Y0 + 0.012, B.v1 + 2.6);
    }
    for (const spot of DEALER_SPOTS) if (!spot.inside) fx.floor(m.glowShow, 7, 7, spot.u, Y0 + 0.015, spot.v);
    this.#flush(totem, { shadow: true });
    this.#flush(fx, { nightOnly: true, renderOrder: 3 });
  }

  // ------------------------------------------------------------------ balcão, cartazes, vasos
  #interior() {
    const m = this.#materials(), b = new MeshBatcher();
    // balcão: tampo branco, frente com o logotipo, computador
    b.span(m.desk, D.u0, 0, D.v0, D.u1, 1.05, D.v1);
    b.span(m.dark, D.u0 - 0.05, 1.05, D.v0 - 0.05, D.u1 + 0.05, 1.1, D.v1 + 0.05);
    b.plane(m.deskLogo, D.u1 - D.u0 - 0.3, 0.6, 0, 0.6, D.v1 + 0.005);
    b.span(m.dark, -0.95, 1.1, D.v0 + 0.25, -0.25, 1.55, D.v0 + 0.3);
    b.plane(m.screen, 0.64, 0.4, -0.6, 1.33, D.v0 + 0.31);
    // cadeiras do cliente
    for (const u of [-1.2, 1.2]) {
      b.span(m.dark, u - 0.28, 0.42, D.v1 + 0.7, u + 0.28, 0.5, D.v1 + 1.25);
      b.span(m.dark, u - 0.28, 0.5, D.v1 + 1.2, u + 0.28, 1.0, D.v1 + 1.27);
      b.cylinder(m.steel, 0.03, 0.03, 0.42, u, 0, D.v1 + 0.97, 6);
    }
    // cartazes no fundo e vasos nos cantos
    m.posters.forEach((poster, i) => b.plane(poster, 1.6, 2.2, -5 + i * 5, 2.2, B.v0 + B.wall + 0.02));
    for (const [u, v] of [[-14.2, -12], [14.2, -12], [-14.2, -29.7], [14.2, -29.7], [-3.6, -29.7], [3.6, -29.7]]) {
      b.cylinder(m.pot, 0.3, 0.24, 0.55, u, 0, v, 12);
      b.add(m.plant, new CylinderGeometry(0.02, 0.42, 1.5, 7), u, 1.3, v);
    }
    this.#flush(b, { shadow: true });
    this.circles = [[-14.2, -12, 0.35], [14.2, -12, 0.35], [-14.2, -29.7, 0.35], [14.2, -29.7, 0.35], [-3.6, -29.7, 0.35], [3.6, -29.7, 0.35]];
    for (const [u, v, r] of this.circles) {
      const p = dealerWorldPoint(u, v);
      this.map.addCircle([p.x, p.z, r]);
    }
  }

  // ------------------------------------------------------------------ plataformas (salão) e bases (pátio)
  #spots() {
    const m = this.#materials(), bases = new MeshBatcher();
    for (const spot of DEALER_SPOTS) {
      if (!spot.inside) {
        bases.cylinder(m.base, SPOT_RADIUS, SPOT_RADIUS + 0.1, 0.12, spot.u, Y0, spot.v, 40);
        continue;
      }
      const g = new Group();
      g.position.set(spot.u, Y0, spot.v);
      const disc = new Mesh(new CylinderGeometry(SPOT_RADIUS, SPOT_RADIUS, TURNTABLE_Y - Y0, 48), m.turntable);
      disc.position.y = (TURNTABLE_Y - Y0) / 2;
      disc.receiveShadow = true;
      const ring = new Mesh(new TorusGeometry(SPOT_RADIUS + 0.02, 0.03, 6, 64), m.ring);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = TURNTABLE_Y - Y0 - 0.01;
      g.add(disc, ring);
      this.root.add(g);
      this.turntables.push(g);
    }
    // vaga do caminhão: placa de asfalto retangular, mais baixa que as bases redondas
    for (const spot of DEALER_FIXED_SPOTS) bases.span(m.base, spot.base.u0, Y0, spot.base.v0, spot.base.u1, Y0 + 0.1, spot.base.v1);
    this.#flush(bases, { shadow: false });
  }
}
