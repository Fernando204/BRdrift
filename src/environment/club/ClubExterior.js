import { Group, MeshStandardMaterial, CircleGeometry, IcosahedronGeometry, CylinderGeometry, BoxGeometry } from 'three';
import {
  MeshBatcher, canvasTexture, neonTextTexture, signTexture, radialGlowTexture, beamTexture, noise,
} from './ClubGeometry.js';
import { ExteriorLighting } from './ClubLighting.js';
import { ClubParking } from './ClubParking.js';
import { siteRect } from '../maps/terrain/sites.js';
import {
  CLUB_LAYOUT as L, CLUB_LOT_Y, CLUB_WALK_Y, BAY, clubWorldPoint, clubRect, clubBlocks, clubFloorAt,
} from './ClubLayout.js';

const B = L.building, W = L.walk, LOT = L.lot, D = L.door, P = L.portal;
const FRONT = B.v1;                                   // plano da fachada (v = -17)
const LAMPS = [-1.2, -7.6, -13.9].flatMap(v => [[-17.1, v], [17.1, v]]);
const UPLIGHTS = [-13.8, -10.2, 10.2, 13.8];
const CANOPY = { u0: -4.5, u1: 4.5, v0: FRONT, v1: -14.0, y0: 3.35, y1: 3.75 };
const CANOPY_POST_V = -14.6;                          // colunas da marquise, na calçada
const TOTEM = { u: 18.0, v0: -1.45, v1: 0.25, height: 8 };
const PLANTERS = [[-6.4, -2.6], [2.6, 6.4]];
const DUMPSTER = { u0: 12, u1: 14, v0: -39.75, v1: -38.65 };

/**
 * Astral Night Club por fora: prédio, fachada com letreiro de neon, entrada com marquise, calçada,
 * estacionamento e totem na beira da Rua Sorocaba. É um "extra" do mapa da cidade (como a peixaria e
 * o túnel): o CityMap chama os ganchos abaixo (terreno reservado, piso, obstáculos, noite, minimapa),
 * e tudo é liberado junto com o mapa.
 *
 * Geometria procedural fundida por material (poucas chamadas de desenho), materiais PBR com texturas
 * de canvas, e luz "falsa" (emissivos + brilhos aditivos): nenhuma luz dinâmica entra na cidade.
 */
export class ClubExterior {
  constructor(map) {
    this.map = map;
    this.x = L.x;
    this.z = L.z;
    this.lighting = new ExteriorLighting();
    this.root = new Group();
    this.root.name = 'Astral Night Club';
    this.root.position.set(L.x, 0, L.z);
    this.root.rotation.y = L.rotation;
    this.parking = new ClubParking(this.root);
    this.detail = [];   // malhas pequenas que somem no LOD distante do chunk
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  /** Rebaixo do meio-fio na frente inteira do estacionamento: a calçada fica rente ao asfalto e ao pátio. */
  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada (TerrainField.addSite). */
  terrainSites() {
    return [siteRect('boate', clubWorldPoint, { ...L.footprint, v1: 0 }, this.driveways()[0])];
  }

  driveways() {
    const p = clubWorldPoint(0, 0.5 + L.sidewalk);   // meio-fio: fim do lote + calçada
    return [[p.x, p.z, 16.5, 0, 100]];
  }

  /** Casas e árvores geradas não entram no terreno da boate. */
  blocks(x, z, r) {
    return clubBlocks(x, z, r + 1);
  }

  /** Piso: estacionamento (mesma altura dos postos) e calçada da fachada um pouco mais alta. */
  surface(x, z, out) {
    const y = clubFloorAt(x, z);
    if (y === null) return;
    out.onRoad = true;
    out.height = Math.max(out.height, y);
  }

  *buildSteps() {
    const chunk = this.map.chunks.at(L.x, L.z);
    this.root.position.y = this.map.siteY?.(L.x, L.z) ?? 0;   // relevo: na cota do sítio
    chunk.group.add(this.root);
    yield;
    this.#buildGround();
    yield;
    this.#buildBuilding();
    yield;
    this.#buildEntrance();
    yield;
    this.#buildLotFurniture();
    for (const mesh of this.detail) chunk.detail.push(mesh);
    this.lighting.setNight(false);
    yield;
    this.#addObstacles();
  }

  /** Carro ou pessoa contra os carros estacionados (as construções estão no índice do CityMap). */
  collide(body) {
    this.parking.collide(body);
  }

  setNight(night) {
    this.lighting.setNight(night);
    this.parking.setNight(night);
  }

  update(_t, camera) {
    this.parking.update(camera);
  }

  /** Ícone no minimapa e no mapa do GPS: quadrado roxo com uma nota musical. */
  drawMapTop(g, P2, k) {
    const c = clubWorldPoint(0, -24), [x, y] = P2(c.x, c.z), r = Math.max(6, 9 * k * 4);
    g.fillStyle = '#7a1fd1';
    g.strokeStyle = '#ff4fa3';
    g.lineWidth = Math.max(1.5, r * 0.18);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
    g.fillStyle = '#fff';
    g.font = `bold ${Math.round(r * 1.45)}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('♪', x, y + r * 0.08);
  }

  dispose() {
    this.parking.dispose();
  }

  // ------------------------------------------------------------------ obstáculos
  #addObstacles() {
    const map = this.map;
    map.addObstacle(clubRect(B.u0, B.v0, B.u1, B.v1));                               // prédio
    for (const s of [-1, 1]) map.addObstacle(clubRect(s * 7.9, FRONT, s * P.u1, FRONT + 0.4));   // pilares do pórtico
    for (const [u0, u1] of PLANTERS) map.addObstacle(clubRect(u0, -0.5, u1, 0.4));    // floreiras
    map.addObstacle(clubRect(TOTEM.u - 0.25, TOTEM.v0, TOTEM.u + 0.25, TOTEM.v1));   // totem
    map.addObstacle(clubRect(DUMPSTER.u0, DUMPSTER.v0, DUMPSTER.u1, DUMPSTER.v1));   // caçamba
    const circle = (u, v, r) => {
      const p = clubWorldPoint(u, v);
      map.addCircle([p.x, p.z, r]);
    };
    for (const s of [-1, 1]) circle(s * 4.2, CANOPY_POST_V, 0.12);                  // colunas da marquise
    for (const [u, v] of LAMPS) circle(u, v, 0.14);                                    // postes
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    if (this.m) return this.m;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const asphalt = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#2c2d31', 9000, 0.12);
      for (let k = 0; k < 40; k++) g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`, g.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 20, 2 + Math.random() * 8);
    });
    const tiles = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#8f8a83', 5000, 0.1);
      g.strokeStyle = 'rgba(40,36,32,.45)', g.lineWidth = 3;
      for (let k = 0; k <= 4; k++) g.beginPath(), g.moveTo(k * 64, 0), g.lineTo(k * 64, h), g.moveTo(0, k * 64), g.lineTo(w, k * 64), g.stroke();
    });
    const cladding = canvasTexture(256, 256, (g, w, h) => {      // painéis de ACM grafite com junta
      noise(g, w, h, '#2a2b31', 1800, 0.05, 1);
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, 'rgba(255,255,255,0.05)'), grad.addColorStop(1, 'rgba(0,0,0,0.08)');
      g.fillStyle = grad, g.fillRect(0, 0, w, h);
      g.fillStyle = '#0c0c0f';
      g.fillRect(0, 0, w, 5), g.fillRect(0, 0, 5, h);
    });
    const blocks = canvasTexture(256, 256, (g, w, h) => {        // parede lateral: bloco pintado
      noise(g, w, h, '#3b3a41', 4000, 0.06);
      g.strokeStyle = 'rgba(0,0,0,.28)', g.lineWidth = 2;
      for (let r = 0; r < 8; r++) {
        g.beginPath(), g.moveTo(0, r * 32), g.lineTo(w, r * 32), g.stroke();
        for (let c = 0; c < 4; c++) { const x = c * 64 + (r % 2) * 32; g.beginPath(), g.moveTo(x, r * 32), g.lineTo(x, r * 32 + 32), g.stroke(); }
      }
    });
    const halo = neonTextTexture('ASTRAL', { mode: 'halo', color: '#ff2d95' });
    const L2 = this.lighting;
    const lightbox = (lines, w, h, colors) => canvasTexture(w, h, (g) => {
      g.fillStyle = '#07070b', g.fillRect(0, 0, w, h);
      g.strokeStyle = colors[0], g.lineWidth = w * 0.04, g.strokeRect(w * 0.06, w * 0.06, w * 0.88, h - w * 0.12);
      g.textAlign = 'center', g.textBaseline = 'middle';
      lines.forEach(([text, y, size, color]) => {
        g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
        g.shadowColor = color, g.shadowBlur = size * 0.25, g.fillStyle = color;
        g.fillText(text, w / 2, y * h);
        g.shadowBlur = 0;
      });
    }, { wrap: false });
    const totemTex = lightbox([...'ASTRAL'].map((letter, i) => [letter, 0.09 + i * 0.113, 82, '#ff3b9a']).concat([['NIGHT', 0.8, 44, '#9ad8ff'], ['CLUB', 0.895, 44, '#9ad8ff']]), 256, 560, ['#7a2dff']);
    const glow = radialGlowTexture(), beam = beamTexture();
    this.m = {
      asphalt: std(0xffffff, { map: asphalt, roughness: 0.93, ...offset(-1) }),
      tiles: std(0xffffff, { map: tiles, roughness: 0.86 }),
      concrete: std(0x9a968f, { roughness: 0.9 }),
      paint: std(0xeeeae0, { roughness: 0.65, ...offset(-2) }),
      yellow: std(0xe2b21f, { roughness: 0.6 }),
      cladding: std(0xffffff, { map: cladding, roughness: 0.36, metalness: 0.55 }),
      blocks: std(0xffffff, { map: blocks, roughness: 0.88 }),
      trim: std(0x0d0d11, { roughness: 0.32, metalness: 0.7 }),
      glass: std(0x0a1017, { roughness: 0.05, metalness: 0.92, envMapIntensity: 1.3, ...offset(-1) }),
      chrome: std(0xe1e5ea, { roughness: 0.14, metalness: 1 }),
      roof: std(0x2a2a2f, { roughness: 0.95 }),
      carpet: std(0x7c0c1d, { roughness: 1, ...offset(-3) }),
      velvet: std(0x8c0f2c, { roughness: 0.75 }),
      plant: std(0x2f6a2b, { roughness: 0.9, flatShading: true }),
      soil: std(0x33241a, { roughness: 1 }),
      unit: std(0x9ba1a8, { roughness: 0.45, metalness: 0.6 }),
      dark: std(0x141417, { roughness: 0.6 }),
      dumpster: std(0x2d5a3a, { roughness: 0.6, metalness: 0.35 }),
      // controlados pelo horário (apagados de dia)
      neonPink: L2.emissive(0xff2d95, { base: 0x6a3550, night: 3.2 }),
      neonPurple: L2.emissive(0x9b3dff, { base: 0x45355e, night: 3 }),
      neonBlue: L2.emissive(0x2d8bff, { base: 0x354660, night: 2.8 }),
      lamp: L2.emissive(0xfff0d8, { base: 0xbdbdbd, night: 3.4 }),
      logo: L2.emissive(0xffffff, { base: 0x8c7884, map: neonTextTexture('ASTRAL', { color: '#ff2d95' }), night: 2.7, transparent: true, depthWrite: false, ...offset(-2) }),
      subtitle: L2.emissive(0xffffff, { base: 0x7c8794, map: neonTextTexture('• NIGHT CLUB •', { color: '#39a6ff', size: 92, stroke: 0.11, width: 1536, height: 128 }), night: 2.4, transparent: true, depthWrite: false, ...offset(-2) }),
      totem: L2.emissive(0xffffff, { map: totemTex, base: 0xffffff, day: 0.04, night: 1.7, roughness: 0.3 }),
      entrada: L2.emissive(0xffffff, { map: signTexture('ENTRADA', { width: 256, height: 96, background: '#0d5b2a', font: 'bold 46px Arial' }), base: 0xffffff, day: 0, night: 0.9 }),
      saida: L2.emissive(0xffffff, { map: signTexture('SAÍDA', { width: 256, height: 96, background: '#8a1020', font: 'bold 46px Arial' }), base: 0xffffff, day: 0, night: 0.9 }),
      open: L2.emissive(0xffffff, { map: signTexture('ABERTO', { width: 256, height: 96, background: '#050507', color: '#3dff8a', font: 'bold 50px Arial', border: '#3dff8a' }), base: 0xffffff, day: 0, night: 2 }),
      closed: std(0xffffff, { map: signTexture('FECHADO', { width: 256, height: 96, background: '#f2f2f2', color: '#c0141d', font: 'bold 48px Arial', border: '#c0141d' }), roughness: 0.5 }),
      // brilhos (só à noite)
      glowWarm: L2.glow(0xffd9a8, glow, 0.5),
      glowPink: L2.glow(0xff3b9a, glow, 0.42),
      glowBlue: L2.glow(0x3b7bff, glow, 0.22),
      halo: L2.glow(0xff2d95, halo, 0.55),
      beamPurple: L2.glow(0xa04dff, beam, 0.5),
      beamPink: L2.glow(0xff3b9a, beam, 0.45),
    };
    return this.m;
  }

  /** Malhas fundidas: com sombra (prédio), sem sombra (piso) e detalhes (somem no LOD distante). */
  #flush(batcher, { shadow = false, detail = false, nightOnly = false, dayOnly = false, renderOrder = 0 } = {}) {
    const meshes = batcher.build(this.root, () => ({ castShadow: shadow, receiveShadow: !nightOnly, renderOrder }));
    for (const mesh of meshes) {
      if (detail) this.detail.push(mesh);
      if (nightOnly) this.lighting.addNightOnly(mesh);
      if (dayOnly) this.lighting.addDayOnly(mesh);
    }
    return meshes;
  }

  // ------------------------------------------------------------------ piso
  #buildGround() {
    const m = this.#materials(), b = new MeshBatcher(), lines = new MeshBatcher(), glows = new MeshBatcher();
    const lotDepth = LOT.v1 - W.v1, lotW = LOT.u1 - LOT.u0;
    // asfalto do pátio e das vagas (UV em metros: textura a cada 4 m)
    b.floor(m.asphalt, lotW, lotDepth, 0, CLUB_LOT_Y, (W.v1 + LOT.v1) / 2, 0, 4);
    // calçada da fachada: bloco de concreto com piso de ladrilhos por cima
    b.span(m.concrete, LOT.u0, 0, W.v0, LOT.u1, CLUB_WALK_Y, W.v1);
    b.floor(m.tiles, lotW, W.v1 - W.v0, 0, CLUB_WALK_Y + 0.001, (W.v0 + W.v1) / 2, 0, 2);
    // guias laterais
    for (const s of [-1, 1]) b.span(m.concrete, s * 17.5, 0, W.v1, s * 17.75, 0.15, LOT.v1);
    this.#flush(b);

    // faixas das vagas, batentes, faixa de pedestres e setas de entrada/saída
    const y = CLUB_LOT_Y + 0.004, bayDepth = BAY.v1 - BAY.v0, bayV = (BAY.v0 + BAY.v1) / 2;
    for (const s of [-1, 1]) {
      for (let k = 0; k <= BAY.perSide; k++) lines.floor(m.paint, 0.1, bayDepth, s * (BAY.firstU - BAY.width / 2 + k * BAY.width), y, bayV);
      for (let k = 0; k < BAY.perSide; k++) lines.box(m.yellow, 1.7, 0.12, 0.22, s * (BAY.firstU + k * BAY.width), CLUB_LOT_Y, BAY.v0 + 0.55);
    }
    for (let i = 0; i < 14; i++) lines.floor(m.paint, 4.2, 0.5, 0, y, BAY.v0 + 0.45 + i * 1.05);
    const arrow = (u, dir) => {
      const head = new CircleGeometry(0.75, 3);
      lines.floor(m.paint, 0.4, 2, u, y, -3.6 - dir * 0.7);
      lines.add(m.paint, head, u, y, -3.6 + dir * 0.65, -Math.PI / 2, 0, 0).rotateLast(dir < 0 ? Math.PI / 2 : -Math.PI / 2, u, -3.6 + dir * 0.65);
    };
    arrow(-12, -1);   // entrada: para dentro do terreno
    arrow(12, 1);     // saída: para a rua
    this.#flush(lines, { detail: true });

    // luz dos postes, da marquise e dos LEDs da base da fachada no chão (aditivos, só à noite)
    for (const [u, v] of LAMPS) glows.floor(m.glowWarm, 13, 13, u - Math.sign(u) * 1.4, CLUB_LOT_Y + 0.012 + (v < W.v1 ? 0.1 : 0), v);
    glows.floor(m.glowPink, 6.4, W.v1 - W.v0, 0, CLUB_WALK_Y + 0.012, (W.v0 + W.v1) / 2);
    for (const s of [-1, 1]) glows.floor(m.glowBlue, 8, 2.6, s * 12.25, CLUB_WALK_Y + 0.012, -15.9);
    this.#flush(glows, { nightOnly: true, renderOrder: 3 });
  }

  // ------------------------------------------------------------------ prédio e fachada
  #buildBuilding() {
    const m = this.#materials(), b = new MeshBatcher(), neon = new MeshBatcher(), detail = new MeshBatcher(), fx = new MeshBatcher();
    const depth = B.v1 - B.v0, midV = (B.v0 + B.v1) / 2, H = B.height;
    // casca: laterais e fundos de bloco pintado, teto, e a fachada de painéis grafite
    for (const s of [-1, 1]) b.plane(m.blocks, depth, H, s * B.u1, H / 2, midV, 0, s * Math.PI / 2, 0, 2);
    b.plane(m.blocks, B.u1 - B.u0, H, 0, H / 2, B.v0, 0, Math.PI, 0, 2);
    b.floor(m.roof, B.u1 - B.u0, depth, 0, H, midV);
    for (const s of [-1, 1]) b.plane(m.cladding, B.u1 - P.u1, H, s * (P.u1 + B.u1) / 2, H / 2, FRONT, 0, 0, 0, 1.25);
    b.plane(m.cladding, 2 * 7.9, 3.3, 0, 1.65, FRONT, 0, 0, 0, 1.25);    // faixa baixa do pórtico (porta)
    // pórtico: pilares e viga do letreiro, em metal preto, à frente da fachada
    for (const s of [-1, 1]) b.span(m.trim, s * 7.9, 0, FRONT, s * P.u1, P.height, FRONT + 0.4);
    b.span(m.trim, -7.9, 7.0, FRONT, 7.9, P.height, FRONT + 0.4);
    // parapeito no teto
    for (const s of [-1, 1]) {
      b.span(m.trim, s * P.u1, H, FRONT - 0.25, s * B.u1, H + 0.5, FRONT);
      b.span(m.trim, s * (B.u1 - 0.25), H, B.v0, s * B.u1, H + 0.5, FRONT - 0.25);
    }
    b.span(m.trim, B.u0, H, B.v0, B.u1, H + 0.5, B.v0 + 0.25);
    // pano de vidro espelhado acima da marquise, com montantes
    b.plane(m.glass, 15.8, 3.7, 0, 5.15, FRONT + 0.01);
    for (let k = 0; k <= 8; k++) b.span(m.trim, -7.9 + k * 1.975 - 0.05, 3.3, FRONT, -7.9 + k * 1.975 + 0.05, 7.0, FRONT + 0.08);
    b.span(m.trim, -7.9, 5.1, FRONT, 7.9, 5.2, FRONT + 0.08);
    // vitrines escuras ao lado da porta e janelas em faixa nas alas
    for (const s of [-1, 1]) {
      b.plane(m.glass, 5.2, 2.6, s * 4.8, 1.65, FRONT + 0.01);
      b.span(m.trim, s * 2.15, 0.3, FRONT, s * 7.45, 0.36, FRONT + 0.06);
      b.span(m.trim, s * 2.15, 2.94, FRONT, s * 7.45, 3.0, FRONT + 0.06);
      b.plane(m.glass, 5.6, 2.8, s * 12.4, 4.1, FRONT + 0.01);
      for (let k = 0; k <= 4; k++) b.span(m.trim, s * (9.6 + k * 1.4) - 0.04, 2.66, FRONT, s * (9.6 + k * 1.4) + 0.04, 5.54, FRONT + 0.07);
      b.span(m.trim, s * 9.56, 2.62, FRONT, s * 15.24, 2.7, FRONT + 0.07);
      b.span(m.trim, s * 9.56, 5.5, FRONT, s * 15.24, 5.58, FRONT + 0.07);
    }
    // fundos: porta de serviço e caçamba
    b.span(m.trim, 9.4, 0, B.v0 - 0.06, 10.6, 2.3, B.v0);
    b.span(m.dumpster, DUMPSTER.u0, 0, DUMPSTER.v0, DUMPSTER.u1, 1.25, DUMPSTER.v1);
    this.#flush(b, { shadow: true });

    // neon: verticais nos pilares, linha do topo do pórtico, linha do teto e da base das alas
    for (const s of [-1, 1]) {
      neon.span(m.neonPurple, s * 8.16, 0.3, FRONT + 0.4, s * 8.24, P.height - 0.25, FRONT + 0.44);
      neon.span(m.neonPink, s * P.u1, H - 0.18, FRONT, s * B.u1, H - 0.1, FRONT + 0.05);
      neon.span(m.neonBlue, s * P.u1, 0.22, FRONT, s * B.u1, 0.28, FRONT + 0.05);
    }
    neon.span(m.neonBlue, -P.u1, P.height - 0.16, FRONT + 0.4, P.u1, P.height - 0.08, FRONT + 0.44);
    neon.span(m.neonPink, -7.9, 7.0, FRONT + 0.4, 7.9, 7.07, FRONT + 0.44);
    // letreiro ASTRAL na viga do pórtico ("NIGHT CLUB" vai na marquise)
    neon.plane(m.logo, 8.4, 2.1, 0, 8.72, FRONT + 0.42);
    this.#flush(neon);
    fx.plane(m.halo, 10.4, 3.4, 0, 8.72, FRONT + 0.45);
    for (const u of UPLIGHTS) fx.plane(m.beamPurple, 2.6, 7.2, u, 3.7, FRONT + 0.03, 0, 0, Math.PI);
    for (const s of [-1, 1]) fx.plane(m.beamPink, 1.4, 6.6, s * 8.2, 3.6, FRONT + 0.47, 0, 0, Math.PI);
    this.#flush(fx, { nightOnly: true, renderOrder: 3 });

    // teto: condensadoras do ar-condicionado
    for (const [u, v] of [[-10, -28], [-6.2, -33], [11, -30]]) {
      detail.box(m.unit, 1.4, 1.0, 1.0, u, H, v);
      detail.add(m.dark, new CylinderGeometry(0.36, 0.36, 0.04, 16), u, H + 1.02, v);
    }
    for (const u of UPLIGHTS) detail.box(m.trim, 0.34, 0.14, 0.26, u, CLUB_WALK_Y, FRONT + 0.25);
    this.#flush(detail, { detail: true });
  }

  // ------------------------------------------------------------------ entrada
  #buildEntrance() {
    const m = this.#materials(), b = new MeshBatcher(), neon = new MeshBatcher(), detail = new MeshBatcher();
    const C = CANOPY, doorY = 0.02;
    // portas duplas de vidro escuro com puxadores cromados, batente preto
    for (const s of [-1, 1]) {
      b.span(m.glass, s * 0.03, doorY, FRONT + 0.02, s * 1.2, D.height, FRONT + 0.07);
      b.span(m.chrome, s * 1.14, doorY, FRONT + 0.02, s * 1.2, D.height, FRONT + 0.08);
      b.span(m.chrome, s * 0.03, doorY, FRONT + 0.02, s * 0.09, D.height, FRONT + 0.08);
      b.add(m.chrome, new CylinderGeometry(0.025, 0.025, 0.9, 10), s * 0.55, 1.1, FRONT + 0.14, 0, 0, Math.PI / 2);
      for (const u of [0.2, 0.9]) b.add(m.chrome, new BoxGeometry(0.03, 0.03, 0.08), s * u, 1.1, FRONT + 0.1);
      b.span(m.trim, s * 1.2, 0, FRONT, s * 1.4, D.height + 0.15, FRONT + 0.12);
    }
    b.span(m.trim, -1.4, D.height, FRONT, 1.4, D.height + 0.15, FRONT + 0.12);
    // marquise com colunas cromadas
    b.span(m.trim, C.u0, C.y0, C.v0, C.u1, C.y1, C.v1);
    b.span(m.trim, C.u0, C.y0 - 0.05, C.v1 - 0.05, C.u1, C.y1 + 0.3, C.v1);   // testeira (onde vai o nome)
    for (const s of [-1, 1]) b.cylinder(m.chrome, 0.09, 0.09, C.y0 - CLUB_WALK_Y, s * 4.2, CLUB_WALK_Y, CANOPY_POST_V);
    // tapete vermelho até a beira da calçada
    b.floor(m.carpet, 2.2, W.v1 - FRONT, 0, CLUB_WALK_Y + 0.006, (FRONT + W.v1) / 2);
    this.#flush(b, { shadow: true });

    // contorno de LED da porta, sanca de LED sob a marquise e spots
    for (const s of [-1, 1]) neon.span(m.neonPink, s * 1.43, 0, FRONT + 0.1, s * 1.48, D.height + 0.2, FRONT + 0.15);
    neon.span(m.neonPink, -1.48, D.height + 0.15, FRONT + 0.1, 1.48, D.height + 0.2, FRONT + 0.15);
    neon.span(m.neonPink, C.u0 + 0.1, C.y0 - 0.03, C.v1 - 0.14, C.u1 - 0.1, C.y0, C.v1 - 0.1);
    for (const s of [-1, 1]) neon.span(m.neonPink, s * (C.u1 - 0.14), C.y0 - 0.03, C.v0 + 0.1, s * (C.u1 - 0.1), C.y0, C.v1 - 0.1);
    for (const u of [-2.6, 0, 2.6]) for (const v of [-16.2, -14.9]) neon.add(m.lamp, new CircleGeometry(0.13, 16), u, C.y0 - 0.005, v, Math.PI / 2, 0, 0);
    neon.plane(m.subtitle, 8.6, 0.6, 0, (C.y0 + C.y1 + 0.25) / 2, C.v1 + 0.006);
    this.#flush(neon);

    // placa ABERTO / FECHADO na vitrine ao lado da porta
    const sign = new MeshBatcher();
    sign.plane(m.closed, 0.9, 0.34, 2.75, 1.75, FRONT + 0.03);
    this.#flush(sign, { dayOnly: true });
    sign.plane(m.open, 0.9, 0.34, 2.75, 1.75, FRONT + 0.03);
    this.#flush(sign, { nightOnly: true });

    // pedestais cromados com corda de veludo ao lado do tapete
    const posts = [-16.3, -15.35, -14.6];
    for (const s of [-1, 1]) {
      for (const v of posts) {
        detail.cylinder(m.chrome, 0.16, 0.16, 0.03, s * 1.5, CLUB_WALK_Y, v, 16);
        detail.cylinder(m.chrome, 0.03, 0.03, 0.95, s * 1.5, CLUB_WALK_Y, v, 8);
      }
      for (let k = 0; k < posts.length - 1; k++) {
        const len = posts[k + 1] - posts[k];
        detail.add(m.velvet, new CylinderGeometry(0.028, 0.028, len, 8), s * 1.5, CLUB_WALK_Y + 0.86, posts[k] + len / 2, Math.PI / 2, 0, 0);
      }
    }
    this.#flush(detail, { detail: true });
  }

  // ------------------------------------------------------------------ estacionamento: postes, floreiras, totem
  #buildLotFurniture() {
    const m = this.#materials(), b = new MeshBatcher(), lamps = new MeshBatcher(), detail = new MeshBatcher();
    for (const [u, v] of LAMPS) {
      const s = Math.sign(u), y0 = v < W.v1 ? CLUB_WALK_Y : CLUB_LOT_Y;
      b.cylinder(m.trim, 0.07, 0.1, 6.2, u, y0, v, 10);
      b.cylinder(m.trim, 0.22, 0.26, 0.5, u, y0, v, 10);
      b.span(m.trim, u - s * 1.5, 6.0, v - 0.05, u, 6.1, v + 0.05);
      b.span(m.trim, u - s * 1.75, 5.94, v - 0.17, u - s * 1.15, 6.08, v + 0.17);
      lamps.add(m.lamp, new BoxGeometry(0.56, 0.02, 0.3), u - s * 1.45, 5.93, v);
    }
    // floreiras na frente (entre elas, a passagem de pedestres alinhada com a faixa)
    for (const [u0, u1] of PLANTERS) {
      b.span(m.concrete, u0, 0, -0.5, u1, 0.55, 0.4);
      b.span(m.soil, u0 + 0.08, 0.55, -0.42, u1 - 0.08, 0.56, 0.32);
      for (let k = 0; k < 3; k++) detail.add(m.plant, new IcosahedronGeometry(0.42 + k * 0.05, 0), u0 + 0.6 + k * (u1 - u0 - 1.2) / 2, 0.85, -0.05, 0, k, 0, 1, 0.8, 1);
    }
    // placas de entrada e saída (frente e verso)
    for (const [u, mat] of [[-6.9, m.entrada], [6.9, m.saida]]) {
      b.cylinder(m.trim, 0.04, 0.04, 1.75, u, CLUB_LOT_Y, 0.05, 8);
      lamps.plane(mat, 0.9, 0.34, u, 1.6, 0.075);
      lamps.plane(mat, 0.9, 0.34, u, 1.6, 0.025, 0, Math.PI, 0);
      b.span(m.trim, u - 0.48, 1.41, 0.03, u + 0.48, 1.79, 0.07);
    }
    // totem na beira da rua, virado para quem vem nos dois sentidos
    const T = TOTEM;
    b.span(m.trim, T.u - 0.25, 0, T.v0, T.u + 0.25, T.height, T.v1);
    b.span(m.concrete, T.u - 0.45, 0, T.v0 - 0.2, T.u + 0.45, 0.3, T.v1 + 0.2);
    for (const s of [-1, 1]) lamps.plane(m.totem, (T.v1 - T.v0) - 0.2, 3.6, T.u + s * 0.26, 5.75, (T.v0 + T.v1) / 2, 0, s * Math.PI / 2, 0);
    this.#flush(b, { shadow: true });
    this.#flush(lamps);
    this.#flush(detail, { detail: true });
  }
}
