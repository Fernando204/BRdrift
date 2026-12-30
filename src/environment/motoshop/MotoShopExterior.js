import { Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three';
import { MeshBatcher, canvasTexture, noise, radialGlowTexture } from '../club/ClubGeometry.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import { LAMP } from '../LampField.js';
import { siteRect } from '../maps/terrain/sites.js';
import {
  MOTO_SHOP_LAYOUT as L, MOTO_FLOOR_Y as Y0, MOTO_STAND_Y, MOTO_STAND_RADIUS as R, MOTO_SPOTS, motoShopBlocks, motoShopFloorAt, motoShopRect,
  motoShopSolids, motoShopWorldPoint,
} from './MotoShopLayout.js';

const B = L.building, Dr = L.door, D = L.desk, FRONT = B.v1, H = B.height, ORANGE = '#ff7a1a';
const TOTEM = { u: 10.9, v: -1.1 }, SHELF = { u0: 1.0, u1: 9.6, v: B.v0 + B.wall };

/** Moto de perfil (cartaz, letreiro, ícone do mapa): cabe num quadrado de lado 2 em volta da origem. */
export function drawBike(g, x, y, s, color) {
  g.save(), g.translate(x, y), g.scale(s, s);
  g.strokeStyle = g.fillStyle = color, g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 0.13;
  for (const wx of [-0.62, 0.62]) g.beginPath(), g.arc(wx, 0.34, 0.3, 0, 7), g.stroke();
  g.lineWidth = 0.12, g.beginPath(), g.moveTo(0.62, 0.34), g.lineTo(0.36, -0.38), g.lineTo(0.16, -0.42), g.stroke();   // garfo e guidão
  g.beginPath(), g.moveTo(0.42, -0.2), g.quadraticCurveTo(0.1, -0.34, -0.06, -0.08), g.lineTo(-0.72, -0.16), g.lineTo(-0.62, 0.04), g.lineTo(-0.2, 0.12), g.lineTo(-0.1, 0.36), g.lineTo(0.24, 0.36), g.closePath(), g.fill();
  g.beginPath(), g.moveTo(-0.62, 0.34), g.lineTo(-0.08, 0.22), g.stroke();
  g.restore();
}

/**
 * GARAGEM 2T por fora e por dentro (um "extra" do CityMap): galpão de tijolo com marquise de aço e letreiro laranja, mural de
 * moto na lateral, frente de vidro, piso de cimento, discos giratórios, capacetes na prateleira e o balcão. As motos expostas e
 * o vendedor são do MotoShopManager.
 *
 * Como a concessionária, o salão é aberto (sem cena própria) e sem luzes novas: o interior tem um pouco de emissão.
 */
export class MotoShopExterior {
  constructor(map) {
    this.map = map;
    this.lighting = new ExteriorLighting();
    this.root = new Group();
    this.root.name = L.name;
    this.root.position.set(L.x, 0, L.z);
    this.root.rotation.y = L.rotation;
    this.detail = [];
    this.spin = 0;
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r, rect) { return motoShopBlocks(x, z, r + 1, rect); }

  surface(x, z, out) {
    const y = motoShopFloorAt(x, z);
    if (y === null) return;
    out.onRoad = true;
    out.height = Math.max(out.height, y);
  }

  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada. */
  terrainSites() {
    return [siteRect('loja de motos', motoShopWorldPoint, { ...L.footprint, v1: 0 }, this.driveways()[0])];
  }

  driveways() {
    const p = motoShopWorldPoint(0, L.sidewalk);
    return [[p.x, p.z, 7, 0, 100]];
  }

  *buildSteps() {
    const chunk = this.map.chunks.at(L.x, L.z);
    this.root.position.y = this.map.siteY?.(L.x, L.z) ?? 0;
    chunk.group.add(this.root);
    yield;
    this.#ground();
    yield;
    this.#shell();
    yield;
    this.#facade();
    yield;
    this.#interior();
    for (const mesh of this.detail) chunk.detail.push(mesh);
    this.lighting.setNight(false);
    // as lâmpadas do salão e da marquise iluminam as motos (e o carro de quem chega)
    for (const [u, v, h, r] of [[-5, -13.4, 3.4, 18], [5, -13.4, 3.4, 18], [-4.2, -18.9, 3.2, 16], [2.4, -18.8, 3, 14], [-4.4, -1.6, 3.2, 15], [4.4, -1.6, 3.2, 15]]) {
      const p = motoShopWorldPoint(u, v);
      this.map.lamps.add(p.x, this.root.position.y + h, p.z, r, LAMP.LED);
    }
    for (const r of motoShopSolids()) this.map.addObstacle([...motoShopRect(...r), this.root.position.y + H]);
    for (const [u, v, r] of [...MOTO_SPOTS.map(s => [s.u, s.v, s.inside ? R - 0.2 : 1]), [TOTEM.u, TOTEM.v, 0.5]]) {
      const p = motoShopWorldPoint(u, v);
      this.map.addCircle([p.x, p.z, r]);
    }
  }

  setNight(night) { this.lighting.setNight(night); }
  update(t) { this.spin = t * 0.16; }
  dispose() {}

  /** Ícone no minimapa e no GPS: quadrado laranja com uma moto. */
  drawMapTop(g, P2, k) {
    const c = motoShopWorldPoint(0, -14), [x, y] = P2(c.x, c.z), r = Math.max(7, 10 * k * 4);
    g.fillStyle = ORANGE, g.strokeStyle = '#ffffff', g.lineWidth = Math.max(1.5, r * 0.15);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
    drawBike(g, x, y, r * 0.82, '#16130f');
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    if (this.m) return this.m;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.7, ...extra });
    const lit = (color, map = null, k = 0.3, extra = {}) => new MeshStandardMaterial({ color, map, emissive: new Color(color).multiplyScalar(k), emissiveMap: map, roughness: 0.6, ...extra });
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const brick = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#4a3630', g.fillRect(0, 0, w, h);
      const tones = ['#8d4a35', '#98523a', '#7f4231', '#a35c41', '#86462f'];
      for (let r = 0; r < 16; r++) for (let c = -1; c < 8; c++) {
        g.fillStyle = tones[(r * 7 + c * 13 + ((r * c) & 3) + 65) % tones.length];
        g.fillRect(c * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 28);
      }
      for (let k = 0; k < 5000; k++) g.fillStyle = `rgba(20,10,6,${Math.random() * 0.16})`, g.fillRect(Math.random() * w, Math.random() * h, 3, 2);
    });
    const concrete = canvasTexture(512, 512, (g, w, h) => {
      noise(g, w, h, '#77757a', 9000, 0.07, 2);
      g.strokeStyle = 'rgba(0,0,0,.25)', g.lineWidth = 2;
      g.strokeRect(0, 0, w, h), g.beginPath(), g.moveTo(w / 2, 0), g.lineTo(w / 2, h), g.moveTo(0, h / 2), g.lineTo(w, h / 2), g.stroke();
    });
    const yard = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#4a4948', 8000, 0.12));
    const check = canvasTexture(128, 64, (g, w, h) => {
      g.fillStyle = '#efece4', g.fillRect(0, 0, w, h), g.fillStyle = '#16130f';
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) if ((r + c) % 2) g.fillRect(c * 32, r * 32, 32, 32);
    });
    const name = (g, x, y, size, align = 'center') => {
      g.textBaseline = 'middle', g.textAlign = 'left', g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
      const a = 'GARAGEM ', wa = g.measureText(a).width, wb = g.measureText('2T').width, x0 = align === 'center' ? x - (wa + wb) / 2 : x;
      g.fillStyle = '#fff6ea', g.fillText(a, x0, y), g.fillStyle = ORANGE, g.fillText('2T', x0 + wa, y);
    };
    const signTex = canvasTexture(1024, 176, (g, w, h) => {
      g.fillStyle = '#16130f', g.fillRect(0, 0, w, h);
      g.fillStyle = ORANGE, g.fillRect(0, 0, w, 8), g.fillRect(0, h - 8, w, 8);
      name(g, 590, h / 2 + 4, 104), drawBike(g, 125, h / 2 + 2, 78, ORANGE);
    }, { wrap: false });
    const deskTex = canvasTexture(512, 128, (g, w, h) => { g.fillStyle = '#201a15', g.fillRect(0, 0, w, h), name(g, w / 2, h / 2, 54); }, { wrap: false });
    const totemTex = canvasTexture(256, 768, (g, w, h) => {
      g.fillStyle = '#16130f', g.fillRect(0, 0, w, h), g.fillStyle = ORANGE, g.fillRect(0, 0, w, 250);
      drawBike(g, w / 2, 128, 104, '#16130f');
      g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = '#fff6ea', g.font = '900 38px "Arial Black", Arial', g.fillText('GARAGEM', w / 2, 330);
      g.fillStyle = ORANGE, g.font = '900 120px "Arial Black", Arial', g.fillText('2T', w / 2, 430);
      g.fillStyle = '#d9cfc2', g.font = 'bold 30px Arial', ['MOTOCICLETAS', 'SCOOTERS', 'CUSTOM', 'ESPORTIVAS'].forEach((t, i) => g.fillText(t, w / 2, 550 + i * 50));
    }, { wrap: false });
    const mural = canvasTexture(1024, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = ORANGE, g.beginPath(), g.arc(w / 2, h / 2, 236, 0, 7), g.fill();
      drawBike(g, w / 2, h / 2 + 10, 300, '#16130f');
      g.fillStyle = '#fff6ea', g.font = '900 62px "Arial Black", Arial', g.textAlign = 'center', g.fillText('DUAS RODAS', w / 2, 480);
    }, { wrap: false });
    const poster = (title, sub, back) => canvasTexture(256, 352, (g, w, h) => {
      g.fillStyle = back, g.fillRect(0, 0, w, h), drawBike(g, w / 2, 200, 104, '#16130f');
      g.fillStyle = '#16130f', g.textAlign = 'center', g.font = '900 40px "Arial Black", Arial', g.fillText(title, w / 2, 66);
      g.font = 'bold 22px Arial', g.fillText(sub, w / 2, 318);
    }, { wrap: false });
    const Lt = this.lighting, glow = radialGlowTexture();
    return this.m = {
      brick: std(0xffffff, { map: brick, roughness: 0.92 }),
      brickIn: lit(0xffffff, brick, 0.44, { roughness: 0.92 }),
      concrete: lit(0xffffff, concrete, 0.3, { roughness: 0.34, ...offset(-1) }),
      yard: std(0xffffff, { map: yard, roughness: 0.93, ...offset(-1) }),
      check: lit(0xffffff, check, 0.25, { roughness: 0.5, ...offset(-2) }),
      steel: std(0x211d1a, { roughness: 0.45, metalness: 0.65 }),
      steelIn: lit(0x3a342f, null, 0.2, { roughness: 0.45, metalness: 0.6 }),
      orange: lit(0xff7a1a, null, 0.35, { roughness: 0.45 }),
      roof: std(0x5d5a57, { roughness: 0.85, metalness: 0.2 }),
      ceiling: lit(0x5a534d, null, 0.4, { roughness: 0.8, side: DoubleSide }),
      glass: std(0xa9b7ba, { roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
      wood: lit(0x7a5232, null, 0.28, { roughness: 0.65 }),
      deskLogo: lit(0xffffff, deskTex, 0.5, { roughness: 0.4 }),
      stand: lit(0x8b857d, null, 0.4, { roughness: 0.4 }),
      ring: new MeshBasicMaterial({ color: new Color(1.5, 0.6, 0.16) }),
      base: std(0x8d8983, { roughness: 0.6 }),
      rubber: lit(0x1a1a1a, null, 0.1, { roughness: 0.9 }),
      helmets: [0xc8241d, 0xf0ede4, 0x1d1f24, 0xff7a1a, 0x1f4fa3].map(c => lit(c, null, 0.25, { roughness: 0.2, metalness: 0.1 })),
      posters: [poster('CUSTOM', 'para a estrada', '#e8a04a'), poster('PISTA', 'até 294 km/h', '#d9d2c4')].map(t => lit(0xffffff, t, 0.4, { roughness: 0.8 })),
      mural: std(0xffffff, { map: mural, transparent: true, roughness: 0.9, ...offset(-2) }),
      lamp: new MeshBasicMaterial({ color: new Color(1.7, 1.45, 1.1) }),
      sign: Lt.emissive(0xffffff, { map: signTex, base: 0xffffff, day: 0.1, night: 1.5, roughness: 0.35 }),
      totem: Lt.emissive(0xffffff, { map: totemTex, base: 0xffffff, day: 0.06, night: 1.2, roughness: 0.4 }),
      glow: Lt.glow(0xffd2a0, glow, 0.45),
    };
  }

  #flush(batcher, { shadow = false, detail = false, nightOnly = false, renderOrder = 0 } = {}) {
    for (const mesh of batcher.build(this.root, () => ({ castShadow: shadow, receiveShadow: !nightOnly, renderOrder }))) {
      if (detail) this.detail.push(mesh);
      if (nightOnly) this.lighting.addNightOnly(mesh);
    }
  }

  // ------------------------------------------------------------------ construção
  #ground() {
    const m = this.#materials(), b = new MeshBatcher(), lines = new MeshBatcher(), Lt = L.lot;
    b.floor(m.yard, Lt.u1 - Lt.u0, Lt.v1 - Lt.v0, 0, Y0, (Lt.v0 + Lt.v1) / 2, 0, 4);
    b.floor(m.concrete, B.u1 - B.u0, B.v1 - B.v0, 0, Y0 + 0.006, (B.v0 + B.v1) / 2, 0, 5);
    b.floor(m.yard, 9, L.sidewalk - 0.2, 0, Y0, 0.4 + (L.sidewalk - 0.2) / 2, 0, 4);          // entrada até o asfalto
    this.#flush(b);
    lines.floor(m.check, 3.2, FRONT * -1 - 0.6, 0, Y0 + 0.008, FRONT / 2, 0, 1.6);        // tapete quadriculado até a porta
    this.#flush(lines, { detail: true });
    // cavaletes do pátio
    const pads = new MeshBatcher();
    for (const s of MOTO_SPOTS) if (!s.inside) pads.cylinder(m.base, R, R, 0.012, s.u, Y0 - 0.006, s.v, 40);
    this.#flush(pads);
  }

  #shell() {
    const m = this.#materials(), b = new MeshBatcher(), inner = new MeshBatcher(), art = new MeshBatcher();
    const W = B.wall, depth = B.v1 - B.v0, midV = (B.v0 + B.v1) / 2, width = B.u1 - B.u0, top = H + 0.7;
    for (const s of [-1, 1]) b.plane(m.brick, depth, top, s * B.u1, top / 2, midV, 0, s * Math.PI / 2, 0, 2);
    b.plane(m.brick, width, top, 0, top / 2, B.v0, 0, Math.PI, 0, 2);
    b.span(m.roof, B.u0, H, B.v0, B.u1, H + 0.2, B.v1);
    for (const s of [-1, 1]) b.span(m.steel, s * B.u1 - 0.12, top, B.v0 - 0.08, s * B.u1 + 0.12, top + 0.14, B.v1 + 0.1);   // rufos
    b.span(m.steel, B.u0, top, B.v0 - 0.1, B.u1, top + 0.14, B.v0 + 0.14);
    // pilares de tijolo na frente, viga de aço e marquise com tirantes
    for (const s of [-1, 1]) b.span(m.steel, s * B.u1 - 0.3, 0, FRONT - 0.3, s * B.u1 + 0.02, top, FRONT + 0.05);
    b.span(m.steel, B.u0, H - 0.25, FRONT - 0.2, B.u1, top + 0.55, FRONT + 0.05);
    b.span(m.steel, B.u0 + 0.6, 3.25, FRONT, B.u1 - 0.6, 3.4, FRONT + 2.2);
    b.span(m.orange, B.u0 + 0.6, 3.24, FRONT + 2.2, B.u1 - 0.6, 3.42, FRONT + 2.26);
    for (const u of [-7.5, -2.5, 2.5, 7.5]) b.add(m.steel, new CylinderGeometry(0.025, 0.025, 2.6, 6), u, 4.1, FRONT + 1.05, -0.98, 0, 0);
    this.#flush(b, { shadow: true });
    art.plane(m.sign, 11, 1.4, 0, H + 0.42, FRONT + 0.07);
    for (const s of [-1, 1]) art.plane(m.mural, 8, 4, s * (B.u1 + 0.02), 2.8, midV, 0, s * Math.PI / 2, 0);
    this.#flush(art);
    inner.plane(m.brickIn, width - 2 * W, H, 0, H / 2, B.v0 + W, 0, 0, 0, 2);
    for (const s of [-1, 1]) inner.plane(m.brickIn, depth - W, H, s * (B.u1 - W), H / 2, midV, 0, -s * Math.PI / 2, 0, 2);
    inner.floor(m.ceiling, width - 2 * W, depth - W, 0, H - 0.02, midV);
    for (let v = B.v0 + 2; v < B.v1; v += 3.4) inner.span(m.steelIn, B.u0 + W, H - 0.45, v - 0.07, B.u1 - W, H - 0.22, v + 0.07);
    for (const s of MOTO_SPOTS) if (s.inside) inner.cylinder(m.lamp, 0.12, 0.3, 0.2, s.u, H - 0.9, s.v, 16), inner.cylinder(m.steelIn, 0.02, 0.02, 0.7, s.u, H - 0.72, s.v, 6);
    for (const v of [-11, -15, -19]) inner.span(m.lamp, -1.4, H - 0.55, v - 0.05, 1.4, H - 0.48, v + 0.05);
    this.#flush(inner);
  }

  #facade() {
    const m = this.#materials(), frame = new MeshBatcher(), glass = new MeshBatcher(), totem = new MeshBatcher(), fx = new MeshBatcher(), top = H - 0.25;
    for (const u of [B.u0 + 0.35, -7.3, -4.4, Dr.u0, Dr.u1, 4.4, 7.3, B.u1 - 0.35]) frame.span(m.steel, u - 0.05, 0, FRONT - 0.08, u + 0.05, top, FRONT + 0.04);
    for (const y of [0, 1.1, Dr.height, 4]) for (const [u0, u1] of [[B.u0, Dr.u0], [Dr.u1, B.u1]]) frame.span(m.steel, u0, y, FRONT - 0.07, u1, y + (y ? 0.06 : 0.4), FRONT + 0.03);
    frame.span(m.steel, Dr.u0, Dr.height, FRONT - 0.07, Dr.u1, Dr.height + 0.1, FRONT + 0.03);
    this.#flush(frame, { shadow: true });
    for (const [u0, u1] of [[B.u0, Dr.u0], [Dr.u1, B.u1]]) glass.plane(m.glass, u1 - u0, top - 0.4, (u0 + u1) / 2, (top + 0.4) / 2, FRONT - 0.02);
    glass.plane(m.glass, Dr.u1 - Dr.u0, top - Dr.height, 0, (Dr.height + top) / 2, FRONT - 0.02);
    this.#flush(glass, { renderOrder: 2 });
    totem.span(m.steel, TOTEM.u - 0.45, 0, TOTEM.v - 0.2, TOTEM.u + 0.45, 4.2, TOTEM.v + 0.2);
    for (const s of [-1, 1]) totem.plane(m.totem, 0.84, 2.52, TOTEM.u, 2.75, TOTEM.v + s * 0.21, 0, s < 0 ? Math.PI : 0, 0);
    this.#flush(totem, { shadow: true });
    for (const u of [-6.2, 0, 6.2]) fx.floor(m.glow, 6, 6, u, Y0 + 0.02, FRONT + 3);
    this.#flush(fx, { nightOnly: true, renderOrder: 3 });
  }

  #interior() {
    const m = this.#materials(), b = new MeshBatcher();
    b.span(m.wood, D.u0, 0, D.v0, D.u1, 1.02, D.v1);
    b.span(m.steelIn, D.u0 - 0.06, 1.02, D.v0 - 0.06, D.u1 + 0.06, 1.08, D.v1 + 0.06);
    b.plane(m.deskLogo, 2.6, 0.65, 0, 0.55, D.v1 + 0.006);
    // prateleiras de capacetes no fundo, à direita, e pneus empilhados embaixo delas
    for (const y of [1.5, 2.15, 2.8]) {
      b.span(m.wood, SHELF.u0 + 2.2, y - 0.05, SHELF.v, SHELF.u1, y, SHELF.v + 0.42);
      for (let i = 0; i < 11; i++) {
        const u = SHELF.u0 + 2.6 + i * 0.58, hm = m.helmets[(i * 2 + Math.round(y * 3)) % m.helmets.length];
        b.add(hm, new SphereGeometry(0.155, 14, 10), u, y + 0.15, SHELF.v + 0.21), b.box(m.rubber, 0.2, 0.09, 0.04, u, y + 0.12, SHELF.v + 0.345);
      }
    }
    for (let i = 0; i < 5; i++) for (let k = 0; k < 3 + (i % 2); k++) b.cylinder(m.rubber, 0.31, 0.31, 0.13, SHELF.u0 + 3.2 + i * 1.15, k * 0.14, SHELF.v + 0.45, 18);
    m.posters.forEach((p, i) => { for (const s of [-1, 1]) b.plane(p, 1.3, 1.8, s * (B.u1 - B.wall - 0.02), 2.5, -13.4 - i * 4.4, 0, -s * Math.PI / 2, 0); });
    this.#flush(b, { detail: true });
    // discos giratórios (redondos: quem mostra o giro são as motos)
    const disc = new CylinderGeometry(R, R, MOTO_STAND_Y - Y0, 40), rim = new TorusGeometry(R + 0.02, 0.025, 6, 56);
    for (const s of MOTO_SPOTS) {
      if (!s.inside) continue;
      const base = new Mesh(disc, m.stand), ring = new Mesh(rim, m.ring);
      base.position.set(s.u, (Y0 + MOTO_STAND_Y) / 2, s.v), base.receiveShadow = true;
      ring.position.set(s.u, MOTO_STAND_Y - 0.01, s.v), ring.rotation.x = Math.PI / 2;
      this.root.add(base, ring);
      this.detail.push(base, ring);
    }
  }
}
