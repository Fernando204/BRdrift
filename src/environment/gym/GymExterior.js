import { BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, MeshStandardMaterial, TorusGeometry } from 'three';
import { MeshBatcher, canvasTexture, noise, radialGlowTexture } from '../club/ClubGeometry.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import { mulberry32 } from '../club/ClubLayout.js';
import { LAMP } from '../LampField.js';
import { siteRect } from '../maps/terrain/sites.js';
import { GYM_FLOOR_Y as Y0, GYM_SITE as S, GYM_SITES, STYLES, gymFrame } from './GymSites.js';
import { BRAND, FONT, drawBrand } from './GymMaterials.js';

const B = S.building, D = S.door, H = B.height, FRONT = B.v1, W = B.u1 - B.u0, DEEP = B.v1 - B.v0;
const GLASS = 7.6;            // meia largura da frente de vidro
const SILL = 0.35, GLASS_TOP = 4.7;

/** Haltere de perfil (ícone do mapa, totem, mural): cabe num quadrado de lado 2 em volta da origem. */
export function drawDumbbell(g, x, y, s, color) {
  g.save(), g.translate(x, y), g.scale(s, s), g.fillStyle = color;
  g.fillRect(-0.5, -0.09, 1, 0.18);
  for (const k of [-1, 1]) g.fillRect(k * 0.55 - 0.13, -0.52, 0.26, 1.04), g.fillRect(k * 0.8 - 0.09, -0.36, 0.18, 0.72), g.fillRect(k * 0.94 - 0.05, -0.08, 0.1, 0.16);
  g.restore();
}

/**
 * Academia Ferro & Giz por fora (um "extra" do CityMap): a mesma planta nas oito cidades, com revestimento, desenho da frente,
 * cor e mural próprios (STYLES). O interior é outra cena (GymInterior): a frente de vidro mostra um salão raso pintado.
 * Sem luzes novas: letreiros e vitrine são emissivos, e as lâmpadas da marquise iluminam os carros pelo LampField.
 */
export class GymExterior {
  constructor(map, city) {
    this.map = map;
    this.city = city;
    this.site = GYM_SITES[city];
    this.style = STYLES[city];
    this.street = this.site.street;
    this.frame = gymFrame(this.site);
    this.door = this.frame.door;
    this.lighting = new ExteriorLighting();
    this.root = new Group();
    this.root.name = `Academia Ferro & Giz (${city})`;
    this.root.position.set(this.site.x, 0, this.site.z);
    this.root.rotation.y = this.site.rotation;
  }

  /** Uma vaga livre de frente para o prédio ({ x, z, h }). */
  get parkingSpot() {
    const s = S.spots[2];
    return { ...this.frame.toWorld(s.u, s.v), h: this.frame.heading(0, -1) };
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r, rect) { return this.frame.blocks(x, z, r + 1, rect); }

  surface(x, z, out) {
    const y = this.frame.floorAt(x, z);
    if (y === null) return;
    out.onRoad = true;
    out.height = Math.max(out.height, y);
  }

  terrainSites() { return [siteRect('academia', this.frame.toWorld, { ...S.footprint, v1: 0 }, this.driveways()[0])]; }

  driveways() {
    const p = this.frame.toWorld(0, this.site.sidewalk);
    return [[p.x, p.z, 13, 0, 100]];
  }

  *buildSteps() {
    const { x, z } = this.site, map = this.map, chunk = map.chunks.at(x, z);
    this.root.position.y = map.siteY?.(x, z) ?? 0;
    chunk.group.add(this.root);
    this.detail = [];
    yield;
    this.#materials();
    yield;
    this.#ground();
    yield;
    this.#body();
    yield;
    this.#front();
    yield;
    this.#details();
    for (const mesh of this.detail) chunk.detail.push(mesh);
    this.detail = null;
    this.lighting.setNight(false);
    const y = this.root.position.y, { toWorld, rect } = this.frame;
    for (const [u, v, h, r] of [[-7.5, FRONT + 2, 3.6, 15], [0, FRONT + 2, 3.4, 15], [7.5, FRONT + 2, 3.6, 15], [S.totem.u, S.totem.v, 3.4, 9]]) {
      const p = toWorld(u, v);
      map.lamps.add(p.x, y + h, p.z, r, LAMP.LED);
    }
    map.addObstacle([...rect(B.u0, B.v0, B.u1, B.v1), y + H]);
    if (this.style.front === 'torre') map.addObstacle([...rect(-B.u1 - 0.1, FRONT - 3, -9, FRONT + 1), y + 11]);
    for (const [u, v, r] of [[S.totem.u, S.totem.v, 0.6], [S.bikes.u, S.bikes.v, 0.7], [-3.2, FRONT + 0.9, 0.45], [3.2, FRONT + 0.9, 0.45]]) {
      const p = toWorld(u, v);
      map.addCircle([p.x, p.z, r]);
    }
  }

  setNight(night) { this.lighting.setNight(night); }
  dispose() {}

  /** Ícone no minimapa e no GPS: quadrado de ferro com um haltere na cor da unidade. */
  drawMapTop(g, P2, k) {
    const c = this.frame.toWorld(0, -20), [x, y] = P2(c.x, c.z), r = Math.max(7, 40 * k);
    g.fillStyle = '#16181a', g.strokeStyle = '#f1eee6', g.lineWidth = Math.max(1.5, r * 0.15);
    g.beginPath(), g.rect(x - r, y - r, r * 2, r * 2), g.fill(), g.stroke();
    drawDumbbell(g, x, y, r * 0.78, BRAND.placa);
  }

  // ------------------------------------------------------------------ materiais
  #skin() {
    const rand = mulberry32(this.city.length * 97 + this.city.charCodeAt(1)), kind = this.style.skin;
    return canvasTexture(512, 512, (g, w, h) => {
      const px = (a, b) => a + rand() * (b - a);
      if (kind === 'tijolo') {
        g.fillStyle = '#5b463c', g.fillRect(0, 0, w, h);
        const warm = this.city === 'maraca' ? [[172, 104, 74], [160, 92, 66], [184, 118, 84]] : [[128, 66, 50], [140, 76, 56], [116, 60, 48]];
        for (let r = 0; r < 16; r++) for (let c = -1; c < 8; c++) {
          const [a, b, d] = warm[(rand() * 3) | 0], v = px(-10, 10);
          g.fillStyle = `rgb(${a + v},${b + v},${d + v})`, g.fillRect(c * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 28);
        }
        noiseOver(g, w, h, rand, 4000, 0.14);
      } else if (kind === 'madeira') {
        for (let i = 0; i < 16; i++) {
          const v = px(-14, 14);
          g.fillStyle = `rgb(${122 + v},${84 + v},${54 + v})`, g.fillRect(i * 32, 0, 29, h), g.fillStyle = '#2a1d14', g.fillRect(i * 32 + 29, 0, 3, h);
          for (let k = 0; k < 9; k++) g.fillStyle = `rgba(50,28,14,${px(0.05, 0.2)})`, g.fillRect(i * 32 + px(1, 27), 0, px(0.6, 1.8), h);
        }
      } else if (kind === 'chapa') {
        for (let x = 0; x < w; x++) { const s = Math.sin(x / w * Math.PI * 32), v = 74 + s * 20; g.fillStyle = `rgb(${v},${v + 7},${v + 14})`, g.fillRect(x, 0, 1, h); }
        noiseOver(g, w, h, rand, 1500, 0.06), g.fillStyle = 'rgba(0,0,0,.35)', g.fillRect(0, h - 3, w, 3);
      } else if (kind === 'pedra') {
        g.fillStyle = '#8f7f6a', g.fillRect(0, 0, w, h);
        for (let r = 0; r < 8; r++) for (let x = -px(0, 60); x < w;) {
          const wide = px(70, 190), v = px(-16, 18);
          g.fillStyle = `rgb(${190 + v},${170 + v},${140 + v})`, g.fillRect(x + 1.5, r * 64 + 1.5, wide - 3, 61);
          x += wide;
        }
        noiseOver(g, w, h, rand, 9000, 0.1);
      } else {
        noise(g, w, h, kind === 'claro' ? '#e4e0d6' : '#8b8d8c', 9000, kind === 'claro' ? 0.025 : 0.05, 2);
        g.strokeStyle = kind === 'claro' ? 'rgba(90,86,78,.35)' : 'rgba(30,32,34,.5)', g.lineWidth = 2;
        for (const [x, y] of [[0, 0], [256, 0], [0, 256], [256, 256]]) g.strokeRect(x, y, 256, 256);
        if (kind === 'cimento') for (const x of [40, 216, 296, 472]) for (const y of [40, 216, 296, 472]) g.fillStyle = 'rgba(20,22,24,.55)', g.beginPath(), g.arc(x, y, 6, 0, 7), g.fill();
      }
    });
  }

  #materials() {
    const { accent, phrase, skin } = this.style, Lt = this.lighting;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.7, ...extra }), offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const light = new Color(accent).getHSL({}).l > 0.6;
    const sign = canvasTexture(1024, 192, (g, w, h) => {
      g.fillStyle = '#121416', g.fillRect(0, 0, w, h);
      drawBrand(g, w / 2 + 70, h / 2 + 6, 128, { placa: accent });
      drawDumbbell(g, 118, h / 2, 74, accent);
    }, { wrap: false });
    const totem = canvasTexture(256, 768, (g, w, h) => {
      g.fillStyle = '#121416', g.fillRect(0, 0, w, h), g.fillStyle = accent, g.fillRect(0, 0, w, 236), drawDumbbell(g, w / 2, 118, 86, '#121416');
      g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = BRAND.giz, g.font = `800 82px ${FONT}`, g.fillText('FERRO', w / 2, 312), g.fillText('GIZ', w / 2, 470);
      g.fillStyle = accent, g.font = `800 70px ${FONT}`, g.fillText('&', w / 2, 391);
      g.fillStyle = BRAND.giz, g.font = `600 34px ${FONT}`, ['MUSCULAÇÃO', 'CALISTENIA', 'CARDIO'].forEach((t, i) => g.fillText(t, w / 2, 572 + i * 46));
      g.fillStyle = accent, g.fillRect(0, h - 44, w, 44), g.fillStyle = '#121416', g.font = `800 30px ${FONT}`, g.fillText('24 HORAS', w / 2, h - 21);
    }, { wrap: false });
    const mural = canvasTexture(1024, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = accent, g.beginPath(), g.moveTo(0, 360), g.lineTo(w, 180), g.lineTo(w, 470), g.lineTo(0, 512), g.fill();
      g.save(), g.translate(w * 0.36, 335), g.rotate(-0.17), g.scale(1.25, 1), drawDumbbell(g, 0, 0, 215, 'rgba(18,20,22,.92)'), g.restore();
      g.textAlign = 'left', g.textBaseline = 'alphabetic', g.font = `800 176px ${FONT}`;
      g.fillStyle = skin === 'claro' || skin === 'pedra' ? '#16181a' : BRAND.giz, g.fillText(phrase[0], 34, 164, w - 70), g.textAlign = 'right', g.fillStyle = light ? '#16181a' : BRAND.giz, g.fillText(phrase[1], w - 30, 440, w * 0.42);
    }, { wrap: false });
    // o salão visto pela vitrine: teto com LEDs, espelho, barra fixa e aparelhos em silhueta
    const hall = canvasTexture(1024, 320, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#33383b'), sky.addColorStop(0.55, '#5b6062'), sky.addColorStop(0.75, '#3a3e41'), sky.addColorStop(1, '#17191b');
      g.fillStyle = sky, g.fillRect(0, 0, w, h);
      g.fillStyle = '#7d8385', g.fillRect(90, 92, 330, 132), g.fillRect(604, 92, 330, 132), g.fillStyle = 'rgba(255,255,255,.12)', g.beginPath(), g.moveTo(180, 92), g.lineTo(260, 92), g.lineTo(190, 224), g.lineTo(110, 224), g.fill();
      for (let i = 0; i < 9; i++) { const x = w / 2 + (i - 4) * 74; g.strokeStyle = '#fff4d8', g.lineWidth = 6, g.beginPath(), g.moveTo(x, 84), g.lineTo(w / 2 + (i - 4) * 150, 0), g.stroke(); }
      g.fillStyle = accent, g.fillRect(0, 84, w, 7);
      g.fillStyle = '#101214';
      for (let i = 0; i < 5; i++) g.fillRect(330 + i * 90, 126, 8, 128);
      g.fillRect(326, 124, 372, 8);
      for (const x of [60, 160, 260]) g.fillRect(x, 236, 74, 12), g.fillRect(x + 8, 178, 6, 70), g.fillRect(x + 4, 176, 34, 12), g.fillRect(x, 248, 74, 6);
      for (const x of [742, 842]) g.fillRect(x, 226, 78, 11), g.fillRect(x + 8, 236, 7, 28), g.fillRect(x + 62, 236, 7, 28), g.fillRect(x - 26, 190, 130, 5), g.fillRect(x - 26, 172, 9, 40), g.fillRect(x + 95, 172, 9, 40);
      g.fillStyle = accent; for (const x of [742, 842]) g.fillRect(x + 4, 222, 70, 5);
    }, { wrap: false });
    const yard = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#4b4c4c', 8000, 0.11));
    const path = canvasTexture(256, 256, (g, w, h) => { noise(g, w, h, '#a2a19c', 5000, 0.05, 2), g.strokeStyle = 'rgba(40,40,40,.4)', g.lineWidth = 3, g.strokeRect(0, 0, w, h); });
    const glow = radialGlowTexture();
    this.m = {
      skin: std(0xffffff, { map: this.#skin(), roughness: skin === 'chapa' ? 0.45 : 0.88, metalness: skin === 'chapa' ? 0.45 : 0 }),
      dark: std(0x1c1f21, { roughness: 0.55, metalness: 0.35 }), steel: std(0x6c7275, { roughness: 0.4, metalness: 0.7 }), accent: Lt.emissive(accent, { base: accent, day: 0.06, night: 0.5, roughness: 0.45 }),
      led: Lt.emissive(accent, { base: accent, day: 0.35, night: 2.2 }), white: Lt.emissive(0xfff3da, { base: 0xf4efe2, day: 0.3, night: 1.9 }),
      roof: std(0x666563, { roughness: 0.92 }), curb: std(0xb4b2ab, { roughness: 0.85 }), plant: std(0x4c7a34, { roughness: 0.95 }), pot: std(0x2a2d30, { roughness: 0.7 }), rubber: std(0x202224, { roughness: 0.95 }),
      yard: std(0xffffff, { map: yard, roughness: 0.94, ...offset(-1) }), path: std(0xffffff, { map: path, roughness: 0.85, ...offset(-2) }),
      paint: std(0xeae7dd, { roughness: 0.8, ...offset(-3) }), paintAccent: std(accent, { roughness: 0.8, ...offset(-3) }),
      glass: std(0x9fb2b8, { roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0.26, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
      sign: Lt.emissive(0xffffff, { map: sign, base: 0xffffff, day: 0.18, night: 1.5 }), totem: Lt.emissive(0xffffff, { map: totem, base: 0xffffff, day: 0.1, night: 1.1 }),
      hall: Lt.emissive(0xffffff, { map: hall, base: 0xffffff, day: 0.3, night: 2.1, roughness: 0.9 }), inner: Lt.emissive(0x7b7c7a, { base: 0x55585a, day: 0.12, night: 1.1, roughness: 0.9 }),
      mural: std(0xffffff, { map: mural, transparent: true, roughness: 0.9, ...offset(-2) }), glow: Lt.glow(0xffe2b4, glow, 0.7), glowAccent: Lt.glow(accent, glow, 0.35),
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
    const m = this.m, b = new MeshBatcher(), p = new MeshBatcher(), L = S.lot, walk = this.site.sidewalk;
    b.floor(m.yard, L.u1 - L.u0, L.v1 - FRONT, 0, Y0, (FRONT + L.v1) / 2, 0, 4);
    b.floor(m.roof, L.u1 - L.u0, B.v1 - L.v0, 0, Y0 - 0.002, (B.v1 + L.v0) / 2, 0, 0);
    b.floor(m.yard, 25, walk - 0.2, 0, Y0, 0.4 + (walk - 0.2) / 2, 0, 4);
    this.#flush(b);
    p.floor(m.path, 3.6, -FRONT, 0, Y0 + 0.004, FRONT / 2, 0, 1.8), p.floor(m.path, W, 2.5, 0, Y0 + 0.004, FRONT + 1.25, 0, 1.8);
    for (const s of [-1, 1]) p.floor(m.paintAccent, 0.12, -FRONT, s * 1.74, Y0 + 0.008, FRONT / 2);
    const lines = new Set(S.spots.flatMap(s => [s.u - S.spotW / 2, s.u + S.spotW / 2 + (s.u === 8.9 ? 0.0001 : 0)].map(u => +u.toFixed(2))));
    for (const u of lines) p.floor(m.paint, 0.1, S.spotV1 - S.spotV0, u, Y0 + 0.008, (S.spotV0 + S.spotV1) / 2);
    this.#flush(p);
    const stops = new MeshBatcher();
    for (const s of S.spots) stops.box(m.rubber, 1.7, 0.12, 0.16, s.u, Y0 + 0.06, S.spotV0 + 0.45), stops.box(m.accent, 0.22, 0.122, 0.162, s.u - 0.5, Y0 + 0.06, S.spotV0 + 0.45), stops.box(m.accent, 0.22, 0.122, 0.162, s.u + 0.5, Y0 + 0.06, S.spotV0 + 0.45);
    this.#flush(stops, { detail: true });
  }

  #body() {
    const m = this.m, b = new MeshBatcher(), midV = (B.v0 + B.v1) / 2, top = H + 0.6;
    for (const s of [-1, 1]) b.plane(m.skin, DEEP, top, s * B.u1, top / 2, midV, 0, s * Math.PI / 2, 0, 3);
    b.plane(m.skin, W, top, 0, top / 2, B.v0, 0, Math.PI, 0, 3);
    for (const s of [-1, 1]) b.plane(m.skin, B.u1 - GLASS, top, s * (B.u1 + GLASS) / 2, top / 2, FRONT, 0, 0, 0, 3);
    b.plane(m.skin, GLASS * 2, top - GLASS_TOP, 0, (top + GLASS_TOP) / 2, FRONT, 0, 0, 0, 3);
    b.floor(m.roof, W, DEEP, 0, H, midV);
    b.span(m.dark, B.u0 - 0.08, top, FRONT - 0.2, B.u1 + 0.08, top + 0.12, FRONT + 0.08), b.span(m.dark, B.u0 - 0.08, top, B.v0 - 0.08, B.u1 + 0.08, top + 0.12, B.v0 + 0.2);
    for (const s of [-1, 1]) b.span(m.dark, s * B.u1 - 0.1, top, B.v0, s * B.u1 + 0.1, top + 0.12, FRONT);
    for (const s of [-1, 1]) b.span(m.dark, s * B.u1 - 0.03, 0, B.v0, s * B.u1 + 0.05, 0.5, FRONT);               // rodapé
    b.span(m.dark, B.u0, 0, B.v0 - 0.05, B.u1, 0.5, B.v0 + 0.02);
    // cobertura: claraboias e condensadoras
    for (const v of [-16, -20.5, -25]) b.span(m.steel, -4, H, v - 0.7, 4, H + 0.35, v + 0.7), b.span(m.white, -3.7, H + 0.35, v - 0.5, 3.7, H + 0.4, v + 0.5);
    for (const [u, v] of [[8.5, -16], [8.5, -19], [-9, -25]]) b.span(m.curb, u - 0.9, H, v - 0.6, u + 0.9, H + 1, v + 0.6), b.cylinder(m.dark, 0.42, 0.42, 0.06, u, H + 1.02, v, 18);
    this.#flush(b, { shadow: true });
    const art = new MeshBatcher();
    for (const s of [-1, 1]) art.plane(m.mural, 11, 5.5, s * (B.u1 + 0.02), 4, midV, 0, s * Math.PI / 2, 0);
    this.#flush(art);
  }

  #front() {
    const m = this.m, frame = new MeshBatcher(), glass = new MeshBatcher(), back = new MeshBatcher(), sign = new MeshBatcher(), G = GLASS, depth = 1.7, top = GLASS_TOP;
    // salão raso atrás do vidro
    back.plane(m.hall, G * 2, top, 0, top / 2, FRONT - depth), back.floor(m.inner, G * 2, depth, 0, 0.05, FRONT - depth / 2);
    for (const s of [-1, 1]) back.plane(m.inner, depth, top, s * G, top / 2, FRONT - depth / 2, 0, -s * Math.PI / 2, 0);
    for (const u of [-5.6, -3.4, 3.4, 5.6]) {                          // esteiras viradas para a rua
      const v = FRONT - 0.95;
      back.span(m.dark, u - 0.38, 0.06, v - 0.7, u + 0.38, 0.24, v + 0.65), back.span(m.dark, u - 0.34, 0.24, v + 0.45, u - 0.28, 1.35, v + 0.52), back.span(m.dark, u + 0.28, 0.24, v + 0.45, u + 0.34, 1.35, v + 0.52);
      back.span(m.dark, u - 0.36, 1.3, v + 0.36, u + 0.36, 1.52, v + 0.56), back.span(m.led, u - 0.2, 1.36, v + 0.35, u + 0.2, 1.48, v + 0.355);
    }
    for (const u of [-6, -2, 2, 6]) back.span(m.white, u - 1.2, top - 0.1, FRONT - 0.95, u + 1.2, top - 0.04, FRONT - 0.8);
    this.#flush(back);
    for (const u of [-G, -5.6, -3.6, -D.half, D.half, 3.6, 5.6, G]) frame.span(m.dark, u - 0.05, 0, FRONT - 0.1, u + 0.05, top, FRONT + 0.06);
    for (const [u0, u1] of [[-G, -D.half], [D.half, G]]) frame.span(m.dark, u0, 0, FRONT - 0.1, u1, SILL, FRONT + 0.05), frame.span(m.dark, u0, D.height, FRONT - 0.08, u1, D.height + 0.07, FRONT + 0.04);
    frame.span(m.dark, -G, top - 0.12, FRONT - 0.1, G, top, FRONT + 0.06), frame.span(m.accent, -D.half - 0.1, D.height, FRONT - 0.1, D.half + 0.1, D.height + 0.18, FRONT + 0.1);
    for (const s of [-1, 1]) frame.span(m.accent, s * D.half - 0.1, 0, FRONT - 0.1, s * D.half + 0.1, D.height, FRONT + 0.1), frame.span(m.steel, s * 0.16 - 0.02, 0.95, FRONT + 0.04, s * 0.16 + 0.02, 1.75, FRONT + 0.09);
    frame.span(m.dark, -0.03, 0, FRONT - 0.03, 0.03, D.height, FRONT + 0.03);
    this.#variant(frame, sign);
    this.#flush(frame, { shadow: true });
    this.#flush(sign);
    glass.plane(m.glass, G * 2, top, 0, top / 2, FRONT);
    this.#flush(glass, { renderOrder: 2 });
  }

  /** O desenho da frente que dá a cara de cada unidade, e onde vai o letreiro. */
  #variant(b, sign) {
    const m = this.m, F = FRONT;
    const board = (u, y, v, w) => { const h = w * 0.1875; b.span(m.dark, u - w / 2 - 0.1, y - h / 2 - 0.1, v - 0.14, u + w / 2 + 0.1, y + h / 2 + 0.1, v - 0.02), sign.plane(m.sign, w, h, u, y, v); };
    const marquee = (y, out, u = GLASS + 0.8) => { b.span(m.dark, -u, y, F, u, y + 0.2, F + out), b.span(m.led, -u, y + 0.05, F + out, u, y + 0.14, F + out + 0.04); for (const x of [-5.4, -1.8, 1.8, 5.4]) b.span(m.white, x - 0.7, y - 0.03, F + out / 2 - 0.08, x + 0.7, y, F + out / 2 + 0.08); };
    switch (this.style.front) {
      case 'portico': {                                   // moldura de aço inteira, com o letreiro em cima
        const u = GLASS + 0.9;
        for (const s of [-1, 1]) b.span(m.accent, s * u - 0.35, 0, F, s * u + 0.35, 6.9, F + 1.5);
        b.span(m.accent, -u - 0.35, 6.3, F, u + 0.35, 6.9, F + 1.5), b.span(m.dark, -u + 0.35, 4.72, F, u - 0.35, 6.3, F + 1.1);
        for (const x of [-5.4, -1.8, 1.8, 5.4]) b.span(m.white, x - 0.7, 4.69, F + 0.5, x + 0.7, 4.72, F + 0.66);
        board(0, 5.5, F + 1.15, 7.8);
        break;
      }
      case 'brise':                                       // lâminas verticais no alto
        marquee(4.75, 1.7);
        for (let i = 0; i <= 38; i++) { const u = B.u0 + 0.35 + i * (W - 0.7) / 38; if (Math.abs(u) > 5) b.span(i % 3 ? m.dark : m.accent, u - 0.06, 5.1, F + 0.1, u + 0.06, 8.5, F + 0.5); }
        for (const y of [5.3, 8.2]) b.span(m.steel, B.u0 + 0.2, y, F, B.u1 - 0.2, y + 0.1, F + 0.12);
        board(0, 6.6, F + 0.42, 9.2);
        break;
      case 'marquise':                                    // marquise larga com tirantes e faixa inclinada
        marquee(4.4, 2.7, B.u1 - 0.3);
        for (const u of [-11, -6.4, 6.4, 11]) b.add(m.steel, new CylinderGeometry(0.035, 0.035, 3.35, 8), u, 5.65, F + 1.25, -0.88, 0, 0);
        for (let i = 0; i < 9; i++) for (const s of [-1, 1]) b.add(m.accent, new BoxGeometry(0.22, 2.6, 0.06), s * (6.7 + i * 0.75), 6.75, F + 0.04, 0, 0, 0.5);
        board(0, 6.6, F + 0.2, 10.4);
        break;
      default: {                                          // torre de canto com letreiro vertical
        const u0 = -B.u1 - 0.1, u1 = -9, T = 11;
        b.span(m.dark, u0, 0, F - 3, u1, T, F + 1), b.span(m.accent, u1 - 0.35, 0.4, F + 1, u1 - 0.2, T, F + 1.05), b.span(m.accent, u0 - 0.03, T, F - 3.04, u1 + 0.04, T + 0.18, F + 1.04);
        const w = 3.1;
        sign.plane(m.totem, w, w * 3, (u0 + u1 - 0.3) / 2, 5.9, F + 1.02);
        marquee(4.75, 2.1, GLASS + 0.6);
        board(1.8, 6.5, F + 0.2, 10);
      }
    }
  }

  #details() {
    const m = this.m, b = new MeshBatcher(), fx = new MeshBatcher(), t = S.totem, k = S.bikes, rand = mulberry32(5);
    b.span(m.dark, t.u - 0.6, 0, t.v - 0.18, t.u + 0.6, 4, t.v + 0.18);
    for (const s of [-1, 1]) b.plane(m.totem, 1.14, 3.42, t.u, 2.18, t.v + s * 0.19, 0, s < 0 ? Math.PI : 0, 0);
    for (let i = 0; i < 4; i++) b.add(m.steel, new TorusGeometry(0.4, 0.03, 8, 18, Math.PI), k.u - 0.75 + i * 0.5, 0.42, k.v, 0, Math.PI / 2, 0), [-1, 1].forEach(s => b.cylinder(m.steel, 0.03, 0.03, 0.42, k.u - 0.75 + i * 0.5, 0.21, k.v + s * 0.4, 8));
    for (const s of [-1, 1]) {                             // floreiras ao lado da porta
      b.span(m.pot, s * 3.2 - 0.5, 0, FRONT + 0.6, s * 3.2 + 0.5, 0.62, FRONT + 1.2);
      for (let i = 0; i < 7; i++) b.add(m.plant, new IcosahedronGeometry(0.2 + rand() * 0.12, 1), s * 3.2 - 0.36 + i * 0.12, 0.72 + rand() * 0.22, FRONT + 0.9 + (rand() - 0.5) * 0.25);
    }
    for (const s of [-1, 1]) for (const v of [-15, -20, -25]) b.span(m.white, s * (B.u1 + 0.06) - 0.06, 6.95, v - 0.35, s * (B.u1 + 0.06) + 0.06, 7.05, v + 0.35);
    this.#flush(b, { shadow: true, detail: true });
    for (const u of [-7, 0, 7]) fx.floor(m.glow, 7, 6, u, Y0 + 0.02, FRONT + 2.6);
    fx.floor(m.glowAccent, 4, 4, t.u, Y0 + 0.02, t.v);
    this.#flush(fx, { nightOnly: true, renderOrder: 3 });
  }
}

function noiseOver(g, w, h, rand, count, alpha) {
  for (let i = 0; i < count; i++) g.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${rand() * alpha})` : `rgba(255,255,255,${rand() * alpha * 0.6})`, g.fillRect(rand() * w, rand() * h, 2, 2);
}
