import {
  Group, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, BoxGeometry, TorusGeometry,
  PlaneGeometry, Shape, ShapeGeometry, Color, DoubleSide,
} from 'three';
import { MeshBatcher, canvasTexture, signTexture, radialGlowTexture, noise } from '../club/ClubGeometry.js';
import { ExteriorLighting } from '../club/ClubLighting.js';
import { siteRect } from '../maps/terrain/sites.js';
import {
  WORKSHOP_LAYOUT as L, WORKSHOP_FLOOR_Y, WORKSHOP_BAYS, ENTRY_ZONE, workshopWorldPoint, workshopRect, workshopBlocks,
  workshopFloorAt, workshopSolids,
} from './WorkshopLayout.js';

const B = L.building, G = L.gate, LIFT = L.lift, O = L.office;
const FRONT = B.v1, Y0 = WORKSHOP_FLOOR_Y;
const TUBES = [-26.5, -22.5, -18.5, -14.5].flatMap(v => [-6, 0, 6].map(u => [u, v]));   // luminárias do teto
const WALL_LAMPS = [-8.2, 8.2, -12.6, 12.6];

/**
 * Auto Mecânica Pirapora por fora e por dentro (um galpão aberto, no próprio mapa): fachada com letreiro,
 * portão de enrolar aberto, pátio com vagas, e o galpão com elevador automotivo de duas colunas,
 * bancada com morsa e painel de ferramentas, carrinho de ferramentas, rack de pneus, compressor,
 * tambores de óleo, motor no cavalete, prateleiras de peças, macaco, cavaletes e escritório envidraçado.
 * É um "extra" do CityMap (como a boate): terreno reservado, piso, obstáculos, noite e minimapa.
 *
 * Iluminação sem luzes novas na cidade: luminárias fluorescentes emissivas e os materiais do interior
 * com um pouco de emissão (a "luz" do galpão); o carro e o mecânico recebem luzes próprias só durante
 * o serviço (camada do carro), ver WorkshopManager. Geometria fundida por material (poucas chamadas).
 */
export class WorkshopExterior {
  constructor(map) {
    this.map = map;
    this.x = L.x;
    this.z = L.z;
    this.lighting = new ExteriorLighting();
    this.root = new Group();
    this.root.name = L.name;
    this.root.position.set(L.x, 0, L.z);
    this.root.rotation.y = L.rotation;
    this.detail = [];
    this.liftHeight = 0;
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  blocks(x, z, r) {
    return workshopBlocks(x, z, r + 1);
  }

  surface(x, z, out) {
    const y = workshopFloorAt(x, z);
    if (y === null) return;
    out.onRoad = true;
    out.height = Math.max(out.height, y);
  }

  /** Relevo: o terreno fica plano na cota da calçada em frente à entrada (TerrainField.addSite). */
  terrainSites() {
    return [siteRect('oficina', workshopWorldPoint, { ...L.footprint, v1: 0 }, workshopWorldPoint(0, 1.5))];
  }

  /** Rebaixo do meio-fio na frente do pátio (nas ruas com calçada). */
  driveways() {
    if (!L.sidewalk) return [];
    const p = workshopWorldPoint(0, 0.4 + L.sidewalk);
    return [[p.x, p.z, 11.5, 0, 100]];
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
    this.#lift();
    yield;
    this.#equipment();
    yield;
    this.#office();
    yield;
    this.#yard();
    for (const mesh of this.detail) chunk.detail.push(mesh);
    this.lighting.setNight(false);
    for (const r of workshopSolids()) this.map.addObstacle(workshopRect(...r));
    for (const [u, v, r] of this.circles) {
      const p = workshopWorldPoint(u, v);
      this.map.addCircle([p.x, p.z, r]);
    }
  }

  /** O elevador (braços e sapatas) não é estático: volta a ter matrizes atualizadas. */
  unfreeze() {
    this.carriage.traverse(o => { o.matrixAutoUpdate = true; });
  }

  setNight(night) {
    this.lighting.setNight(night);
  }

  /** Altura do elevador (m): os braços sobem junto com o carro. */
  setLift(height) {
    if (Math.abs(height - this.liftHeight) < 1e-4) return;
    this.liftHeight = height;
    this.carriage.position.y = height;
    this.carriage.updateMatrix();
    this.carriage.updateMatrixWorld(true);
  }

  /** Ícone no minimapa e no mapa do GPS: quadrado azul com uma chave de boca. */
  drawMapTop(g, P2, k) {
    const c = workshopWorldPoint(0, -20), [x, y] = P2(c.x, c.z), r = Math.max(6, 9 * k * 4);
    g.fillStyle = '#1f5fbf';
    g.strokeStyle = '#ffd23f';
    g.lineWidth = Math.max(1.5, r * 0.18);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
    // chave de boca: cabo inclinado e uma "boca" em cada ponta
    g.save();
    g.translate(x, y);
    g.rotate(-Math.PI / 4);
    g.fillStyle = '#fff';
    g.fillRect(-r * 0.62, -r * 0.13, r * 1.24, r * 0.26);
    for (const s of [-1, 1]) {
      g.beginPath(), g.arc(s * r * 0.62, 0, r * 0.3, 0, Math.PI * 2), g.fill();
      g.fillStyle = '#1f5fbf';
      g.fillRect(s * r * 0.62 + (s > 0 ? 0 : -r * 0.32), -r * 0.11, r * 0.32, r * 0.22);
      g.fillStyle = '#fff';
    }
    g.restore();
  }

  dispose() {}

  // ------------------------------------------------------------------ materiais
  #materials() {
    if (this.m) return this.m;
    const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    // "luz" do galpão: materiais internos com um pouco de emissão (iluminação industrial uniforme)
    const lit = (color, map = null, k = 0.32, extra = {}) => new MeshStandardMaterial({
      color, map, emissive: new Color(color).multiplyScalar(k), emissiveMap: map, roughness: 0.75, ...extra,
    });
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const asphalt = canvasTexture(256, 256, (g, w, h) => noise(g, w, h, '#3a3b3f', 9000, 0.12));
    const epoxy = canvasTexture(512, 512, (g, w, h) => {      // piso de concreto com manchas de óleo
      noise(g, w, h, '#8f9196', 9000, 0.06, 2);
      for (let k = 0; k < 18; k++) {
        const x = Math.random() * w, y = Math.random() * h, r = 10 + Math.random() * 45;
        const grad = g.createRadialGradient(x, y, 1, x, y, r);
        grad.addColorStop(0, 'rgba(20,18,15,.45)'), grad.addColorStop(1, 'rgba(20,18,15,0)');
        g.fillStyle = grad, g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      g.strokeStyle = 'rgba(0,0,0,.25)', g.lineWidth = 2;
      for (let k = 0; k <= 2; k++) g.beginPath(), g.moveTo(0, k * 256), g.lineTo(w, k * 256), g.moveTo(k * 256, 0), g.lineTo(k * 256, h), g.stroke();
    });
    const blocks = canvasTexture(256, 256, (g, w, h) => {     // bloco pintado
      noise(g, w, h, '#e9e4d8', 3000, 0.05);
      g.strokeStyle = 'rgba(0,0,0,.12)', g.lineWidth = 2;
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
    const hazard = canvasTexture(128, 128, (g, w, h) => {     // faixas zebradas amarelo/preto
      g.fillStyle = '#f2c230', g.fillRect(0, 0, w, h);
      g.fillStyle = '#16161a';
      for (let k = -2; k < 6; k++) g.beginPath(), g.moveTo(k * 32, 0), g.lineTo(k * 32 + 16, 0), g.lineTo(k * 32 + 16 + h, h), g.lineTo(k * 32 + h, h), g.closePath(), g.fill();
    });
    const pegboard = canvasTexture(512, 256, (g, w, h) => {   // painel perfurado com ferramentas
      g.fillStyle = '#c9a774', g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(60,40,20,.45)';
      for (let y = 8; y < h; y += 16) for (let x = 8; x < w; x += 16) g.beginPath(), g.arc(x, y, 2, 0, 7), g.fill();
      const tool = (x, y, len, ang, color, head) => {
        g.save(), g.translate(x, y), g.rotate(ang);
        g.fillStyle = color, g.fillRect(-4, 0, 8, len);
        g.fillStyle = head;
        g.beginPath(), g.arc(0, 0, 11, 0, 7), g.fill();
        g.fillStyle = '#c9a774', g.fillRect(-4, -12, 8, 10);
        g.restore();
      };
      for (let k = 0; k < 9; k++) tool(40 + k * 22, 40, 90 + (k % 3) * 18, 0, '#9aa0a8', '#9aa0a8');                     // chaves de boca
      for (let k = 0; k < 5; k++) g.fillStyle = ['#d12b2b', '#f2c230', '#2b6fd1', '#2b9d4f', '#222'][k], g.fillRect(270 + k * 26, 40, 14, 60), g.fillStyle = '#aaa', g.fillRect(274 + k * 26, 100, 6, 50);   // chaves de fenda
      g.strokeStyle = '#555', g.lineWidth = 8;
      for (let k = 0; k < 3; k++) g.beginPath(), g.arc(430 + (k % 2) * 40, 60 + k * 55, 18, 0.3, 5.9), g.stroke();          // alicates/arcos
      g.fillStyle = '#7b4a26', g.fillRect(40, 170, 110, 16), g.fillStyle = '#555', g.fillRect(140, 160, 30, 36);   // martelo
      g.fillStyle = '#d12b2b', g.fillRect(200, 175, 120, 26);                                                     // nível/serrote
      g.fillStyle = '#333', g.fillRect(340, 165, 140, 40);
    }, { wrap: false });
    const signTex = canvasTexture(1024, 256, (g, w, h) => {   // letreiro luminoso
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#1e5fc6'), grad.addColorStop(1, '#143f88');
      g.fillStyle = grad, g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd23f', g.fillRect(0, h - 18, w, 18), g.fillRect(0, 0, w, 10);
      g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = '#ffffff';
      g.font = '900 104px "Arial Black", Arial, sans-serif';
      g.fillText('AUTO MECÂNICA', w / 2, 92);
      g.fillStyle = '#ffd23f', g.font = '900 64px "Arial Black", Arial, sans-serif';
      g.fillText(L.name.replace('Auto Mecânica ', '').toUpperCase(), w / 2, 186);
    }, { wrap: false });
    const servicesTex = signTexture('MECÂNICA · PINTURA · RODAS · SUSPENSÃO', { width: 1024, height: 96, background: '#16161a', color: '#ffd23f', font: 'bold 46px Arial' });
    const posterTex = canvasTexture(256, 352, (g, w, h) => {  // cartaz de pneus no escritório
      g.fillStyle = '#f2f2ee', g.fillRect(0, 0, w, h);
      g.fillStyle = '#c0141d', g.fillRect(0, 0, w, 70);
      g.fillStyle = '#fff', g.font = 'bold 40px Arial', g.textAlign = 'center', g.fillText('PNEUS', w / 2, 48);
      g.strokeStyle = '#111', g.lineWidth = 26;
      g.beginPath(), g.arc(w / 2, 200, 70, 0, 7), g.stroke();
      g.fillStyle = '#111', g.font = 'bold 30px Arial', g.fillText('ALINHAMENTO', w / 2, 320);
    }, { wrap: false });
    const L2 = this.lighting, glow = radialGlowTexture();
    this.m = {
      asphalt: std(0xffffff, { map: asphalt, roughness: 0.93, ...offset(-1) }),
      epoxy: lit(0xffffff, epoxy, 0.18, { roughness: 0.55, metalness: 0.05, ...offset(-1) }),
      paint: std(0xf2f0e8, { roughness: 0.6, ...offset(-2) }),
      yellowPaint: lit(0xf2c230, null, 0.25, { roughness: 0.6, ...offset(-2) }),
      blocks: std(0xffffff, { map: blocks, roughness: 0.9 }),
      innerWall: lit(0xffffff, blocks, 0.3, { roughness: 0.9 }),
      innerLow: lit(0x55595f, null, 0.25, { roughness: 0.85 }),
      band: std(0x1e5fc6, { roughness: 0.55 }),
      bandYellow: std(0xf2c230, { roughness: 0.55 }),
      roof: std(0xffffff, { map: metalRoof, roughness: 0.45, metalness: 0.6, side: DoubleSide }),
      ceiling: lit(0x8e959e, null, 0.25, { roughness: 0.6, metalness: 0.3, side: DoubleSide }),
      steel: lit(0x8d949c, null, 0.18, { roughness: 0.4, metalness: 0.8 }),
      darkSteel: lit(0x2b2e33, null, 0.15, { roughness: 0.45, metalness: 0.7 }),
      liftRed: lit(0xc4271f, null, 0.22, { roughness: 0.45, metalness: 0.35 }),
      hazard: lit(0xffffff, hazard, 0.3, { roughness: 0.6 }),
      rubber: lit(0x141414, null, 0.1, { roughness: 0.92 }),
      rim: lit(0xb9bec4, null, 0.2, { roughness: 0.3, metalness: 0.9 }),
      wood: lit(0x9a6a3c, null, 0.22, { roughness: 0.8 }),
      chestRed: lit(0xb3161c, null, 0.25, { roughness: 0.35, metalness: 0.5 }),
      drumBlue: lit(0x1f4fa8, null, 0.22, { roughness: 0.5, metalness: 0.4 }),
      drumRed: lit(0xa8201f, null, 0.22, { roughness: 0.5, metalness: 0.4 }),
      cardboard: lit(0xb08a5a, null, 0.25, { roughness: 0.95 }),
      engine: lit(0x4a4f55, null, 0.2, { roughness: 0.5, metalness: 0.7 }),
      green: lit(0x2e7d4a, null, 0.22, { roughness: 0.5, metalness: 0.4 }),
      pegboard: lit(0xffffff, pegboard, 0.35, { roughness: 0.85 }),
      glass: std(0x9fc4d8, { roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
      desk: lit(0x6b4a2e, null, 0.22, { roughness: 0.7 }),
      screen: new MeshBasicMaterial({ color: new Color(0.25, 0.45, 0.8) }),
      poster: lit(0xffffff, posterTex, 0.35, { roughness: 0.9 }),
      tube: new MeshBasicMaterial({ color: new Color(1.6, 1.65, 1.7) }),          // fluorescentes (sempre acesas)
      tubeHousing: std(0xd9dde2, { roughness: 0.4, metalness: 0.4 }),
      concrete: std(0xa8a59e, { roughness: 0.9 }),
      trim: std(0x24262b, { roughness: 0.4, metalness: 0.6 }),
      doorDrum: std(0x9aa0a6, { roughness: 0.35, metalness: 0.8 }),
      // controlados pelo horário
      sign: L2.emissive(0xffffff, { map: signTex, base: 0xffffff, day: 0.05, night: 1.5, roughness: 0.35 }),
      services: L2.emissive(0xffffff, { map: servicesTex, base: 0xffffff, day: 0, night: 1.1, roughness: 0.4 }),
      lamp: L2.emissive(0xfff3dc, { base: 0xcfcfcf, night: 3.2 }),
      glowWarm: L2.glow(0xfff0d8, glow, 0.45),
      glowGate: L2.glow(0xdfe8ff, glow, 0.35),
    };
    return this.m;
  }

  #flush(batcher, { shadow = false, detail = false, nightOnly = false, parent = this.root, renderOrder = 0 } = {}) {
    const meshes = batcher.build(parent, () => ({ castShadow: shadow, receiveShadow: !nightOnly, renderOrder }));
    for (const mesh of meshes) {
      if (detail) this.detail.push(mesh);
      if (nightOnly) this.lighting.addNightOnly(mesh);
    }
    return meshes;
  }

  // ------------------------------------------------------------------ piso do pátio e do galpão
  #ground() {
    const m = this.#materials(), b = new MeshBatcher(), lines = new MeshBatcher(), Lt = L.lot;
    b.floor(m.asphalt, Lt.u1 - Lt.u0, Lt.v1 - FRONT, 0, Y0, (FRONT + Lt.v1) / 2, 0, 4);
    b.floor(m.epoxy, B.u1 - B.u0, B.v1 - B.v0, 0, Y0 + 0.003, (B.v0 + B.v1) / 2, 0, 6);
    b.floor(m.asphalt, Lt.u1 - Lt.u0, B.v0 - Lt.v0 + 0.01, 0, Y0, (Lt.v0 + B.v0) / 2, 0, 4);
    for (const s of [-1, 1]) b.floor(m.asphalt, Lt.u1 - B.u1, B.v1 - B.v0, s * (B.u1 + Lt.u1) / 2, Y0, (B.v0 + B.v1) / 2, 0, 4);
    for (const s of [-1, 1]) b.span(m.concrete, s * 13, 0, Lt.v0, s * 13.25, 0.15, Lt.v1);   // guias laterais
    this.#flush(b);
    const y = Y0 + 0.006, bayD = 5;
    for (const bay of WORKSHOP_BAYS) {
      for (const e of [-1.3, 1.3]) lines.floor(m.paint, 0.1, bayD, bay.u + e, y, bay.v);
      lines.box(m.yellowPaint, 1.6, 0.12, 0.22, bay.u, Y0, bay.v - bayD / 2 + 0.45);
    }
    // faixa amarela marcando o caminho até o portão e a área do elevador
    for (const s of [-1, 1]) lines.floor(m.yellowPaint, 0.15, ENTRY_ZONE.v1 - FRONT, s * 3.6, y, (FRONT + ENTRY_ZONE.v1) / 2);
    const bay = { u0: -3.2, u1: 3.2, v0: LIFT.v - 3.6, v1: LIFT.v + 3.6 };
    for (const [w, d, u, v] of [[bay.u1 - bay.u0, 0.12, 0, bay.v0], [bay.u1 - bay.u0, 0.12, 0, bay.v1], [0.12, bay.v1 - bay.v0, bay.u0, LIFT.v], [0.12, bay.v1 - bay.v0, bay.u1, LIFT.v]]) {
      lines.floor(m.yellowPaint, w, d, u, y, v);
    }
    this.#flush(lines, { detail: true });
  }

  // ------------------------------------------------------------------ paredes, telhado e luminárias
  #shell() {
    const m = this.#materials(), b = new MeshBatcher(), inner = new MeshBatcher(), lamps = new MeshBatcher();
    const H = B.height, W = B.wall, depth = B.v1 - B.v0, midV = (B.v0 + B.v1) / 2, width = B.u1 - B.u0;
    // paredes externas (bloco pintado) com faixa azul e amarela no alto
    for (const s of [-1, 1]) {
      b.plane(m.blocks, depth, H, s * B.u1, H / 2, midV, 0, s * Math.PI / 2, 0, 2);
      b.span(m.band, s * B.u1, H - 1.1, B.v0, s * (B.u1 + 0.02), H - 0.5, B.v1);
      b.span(m.bandYellow, s * B.u1, H - 0.5, B.v0, s * (B.u1 + 0.02), H - 0.35, B.v1);
    }
    b.plane(m.blocks, width, H, 0, H / 2, B.v0, 0, Math.PI, 0, 2);
    // telhado de duas águas, baixo (metálico), com beiral: cada água é um plano inclinado da cumeeira à beira
    const rise = 0.9;
    for (const s of [-1, 1]) {
      const half = width / 2 + 0.4, len = Math.hypot(half, rise), ang = Math.atan2(rise, half);
      const roof = new PlaneGeometry(len, depth + 0.8).rotateX(-Math.PI / 2).rotateZ(-s * ang);
      b.add(m.roof, roof, s * half / 2, H + rise / 2, midV);
    }
    // empenas (os triângulos entre a parede e o telhado), na frente e no fundo
    const gable = new Shape([[-width / 2, 0], [width / 2, 0], [0, rise]].map(([x, y]) => ({ x, y })));
    for (const v of [B.v0, B.v1]) b.add(m.blocks, new ShapeGeometry(gable), 0, H, v + (v === B.v0 ? -0.01 : 0.01), 0, v === B.v0 ? Math.PI : 0, 0);
    this.#flush(b, { shadow: true });

    // interior: barra cinza escura embaixo, bloco claro em cima, forro metálico
    const IH = 1.4;
    for (const s of [-1, 1]) {
      inner.plane(m.innerLow, depth - 2 * W, IH, s * (B.u1 - W - 0.005), IH / 2, midV, 0, -s * Math.PI / 2, 0);
      inner.plane(m.innerWall, depth - 2 * W, H - IH, s * (B.u1 - W - 0.005), IH + (H - IH) / 2, midV, 0, -s * Math.PI / 2, 0, 2);
    }
    inner.plane(m.innerLow, width - 2 * W, IH, 0, IH / 2, B.v0 + W + 0.005, 0, 0, 0);
    inner.plane(m.innerWall, width - 2 * W, H - IH, 0, IH + (H - IH) / 2, B.v0 + W + 0.005, 0, 0, 0, 2);
    for (const [u0, u1] of [[B.u0 + W, G.u0], [G.u1, B.u1 - W]]) {
      inner.plane(m.innerLow, u1 - u0, IH, (u0 + u1) / 2, IH / 2, FRONT - W - 0.005, 0, Math.PI, 0);
      inner.plane(m.innerWall, u1 - u0, H - IH, (u0 + u1) / 2, IH + (H - IH) / 2, FRONT - W - 0.005, 0, Math.PI, 0, 2);
    }
    inner.plane(m.innerWall, G.u1 - G.u0, H - G.height, 0, G.height + (H - G.height) / 2, FRONT - W - 0.005, 0, Math.PI, 0, 2);
    inner.floor(m.ceiling, width - 2 * W, depth - 2 * W, 0, H - 0.02, midV);   // forro (dupla face: visto de baixo)
    // tesouras metálicas sob o forro
    for (let v = B.v0 + 3; v < B.v1 - 1; v += 4) inner.span(m.darkSteel, B.u0 + W, H - 0.45, v - 0.08, B.u1 - W, H - 0.3, v + 0.08);
    this.#flush(inner);
    // calhas fluorescentes (sempre acesas: a oficina funciona de dia e de noite)
    for (const [u, v] of TUBES) {
      lamps.span(m.tubeHousing, u - 0.18, H - 0.62, v - 1.25, u + 0.18, H - 0.55, v + 1.25);
      for (const o of [-0.08, 0.08]) lamps.add(m.tube, new CylinderGeometry(0.03, 0.03, 2.3, 8), u + o, H - 0.66, v, Math.PI / 2, 0, 0);
      lamps.cylinder(m.darkSteel, 0.01, 0.01, 0.55, u, H - 0.57, v - 1.0, 4);
      lamps.cylinder(m.darkSteel, 0.01, 0.01, 0.55, u, H - 0.57, v + 1.0, 4);
    }
    this.#flush(lamps);
  }

  // ------------------------------------------------------------------ fachada, letreiro e portão
  #facade() {
    const m = this.#materials(), b = new MeshBatcher(), sign = new MeshBatcher(), fx = new MeshBatcher(), H = B.height;
    // fachada: parede com o vão do portão
    for (const [u0, u1] of [[B.u0, G.u0], [G.u1, B.u1]]) b.plane(m.blocks, u1 - u0, H, (u0 + u1) / 2, H / 2, FRONT, 0, 0, 0, 2);
    b.plane(m.blocks, G.u1 - G.u0, H - G.height, 0, G.height + (H - G.height) / 2, FRONT, 0, 0, 0, 2);
    // batentes do portão com faixas zebradas e o rolo da porta de enrolar (aberta)
    for (const s of [-1, 1]) b.span(m.hazard, s * G.u1 - (s > 0 ? 0 : 0.25), 0, FRONT - 0.05, s * G.u1 + (s > 0 ? 0.25 : 0), G.height, FRONT + 0.12);
    b.add(m.doorDrum, new CylinderGeometry(0.32, 0.32, G.u1 - G.u0 + 0.4, 18), 0, G.height + 0.3, FRONT - 0.35, 0, 0, Math.PI / 2);
    b.span(m.trim, G.u0 - 0.25, G.height - 0.05, FRONT - 0.05, G.u1 + 0.25, G.height + 0.05, FRONT + 0.12);
    // porta de pessoal (à esquerda) e janela basculante
    b.span(m.trim, -8.4, 0, FRONT, -7.3, 2.15, FRONT + 0.06);
    b.span(m.steel, -8.3, 0.05, FRONT + 0.06, -7.4, 2.1, FRONT + 0.08);
    b.span(m.trim, -6.4, 1.3, FRONT, -4.4, 2.5, FRONT + 0.06);
    b.plane(m.glass, 1.9, 1.1, -5.4, 1.9, FRONT + 0.07);
    // marquise sobre o portão e faixa azul da fachada
    b.span(m.band, B.u0, H - 1.1, FRONT, B.u1, H - 0.35, FRONT + 0.05);
    b.span(m.bandYellow, B.u0, H - 0.35, FRONT, B.u1, H - 0.2, FRONT + 0.05);
    this.#flush(b, { shadow: true });
    // letreiro luminoso (caixa) sobre o portão e a faixa de serviços
    b.span(m.trim, -5.3, G.height + 0.75, FRONT, 5.3, G.height + 2.0, FRONT + 0.32);
    this.#flush(b, { shadow: true });
    sign.plane(m.sign, 10.4, 1.15, 0, G.height + 1.375, FRONT + 0.33);
    sign.plane(m.services, 7.6, 0.55, 0, H - 0.72, FRONT + 0.06);
    // luminárias de parede (arandelas) e seus fachos no chão, à noite
    for (const u of WALL_LAMPS) {
      const onFront = Math.abs(u) < B.u1;
      const pu = onFront ? u : Math.sign(u) * B.u1, pv = onFront ? FRONT + 0.15 : FRONT - 1.5;
      sign.span(m.trim, pu - 0.18, 3.3, pv - 0.1, pu + 0.18, 3.55, pv + 0.1);
      sign.span(m.lamp, pu - 0.15, 3.28, pv - 0.08, pu + 0.15, 3.3, pv + 0.08);
      fx.floor(m.glowWarm, 7, 7, onFront ? u : Math.sign(u) * (B.u1 + 2.6), Y0 + 0.012, onFront ? FRONT + 2.8 : FRONT - 1.5);
    }
    fx.floor(m.glowGate, 7.5, 5, 0, Y0 + 0.012, FRONT + 1.5);
    this.#flush(sign);
    this.#flush(fx, { nightOnly: true, renderOrder: 3 });
  }

  // ------------------------------------------------------------------ elevador de duas colunas
  #lift() {
    const m = this.#materials(), b = new MeshBatcher(), arms = new MeshBatcher();
    const lift = new Group();
    lift.position.set(LIFT.u, 0, LIFT.v);
    this.root.add(lift);
    for (const s of [-1, 1]) {
      const u = s * LIFT.postU;
      b.span(m.liftRed, u - 0.17, Y0, -0.22, u + 0.17, 3.9, 0.22);                 // coluna
      b.span(m.darkSteel, u - 0.3, Y0, -0.35, u + 0.3, Y0 + 0.05, 0.35);           // base
      b.span(m.hazard, u - 0.18, 0.4, 0.22, u + 0.18, 1.0, 0.23);                  // faixa de aviso
    }
    b.span(m.liftRed, -LIFT.postU - 0.17, 3.9, -0.12, LIFT.postU + 0.17, 4.1, 0.12);   // travessa superior
    b.span(m.darkSteel, -LIFT.postU + 0.2, 1.1, 0.22, -LIFT.postU + 0.45, 1.5, 0.36);   // caixa de comando
    this.#flush(b, { shadow: true, parent: lift });
    // carro (sobe com o carro): carros nas colunas e 4 braços com sapatas sob as caixas de roda
    this.carriage = new Group();
    lift.add(this.carriage);
    for (const s of [-1, 1]) {
      const u = s * LIFT.postU;
      arms.span(m.darkSteel, u - 0.22, Y0 + 0.02, -0.3, u + 0.22, Y0 + 0.42, 0.3);
      for (const d of [-1, 1]) {
        const tipU = s * 0.62, tipV = d * 1.3, len = Math.hypot(u - tipU, tipV), ang = Math.atan2(tipV, tipU - u);
        arms.add(m.liftRed, new BoxGeometry(len, 0.08, 0.14), (u + tipU) / 2, Y0 + 0.06, tipV / 2, 0, -ang, 0);
        arms.cylinder(m.rubber, 0.09, 0.09, 0.05, tipU, Y0 + 0.1, tipV, 12);
      }
    }
    this.#flush(arms, { parent: this.carriage });
    this.liftGroup = lift;
  }

  // ------------------------------------------------------------------ equipamentos
  #equipment() {
    const m = this.#materials(), b = new MeshBatcher(), small = new MeshBatcher(), W = B.wall;
    this.circles = [];
    const wallU = B.u0 + W;
    // bancada de aço com tampo de madeira, morsa e painel de ferramentas (parede esquerda)
    b.span(m.darkSteel, wallU, Y0, -27.6, wallU + 0.8, 0.9, -17.4);
    b.span(m.wood, wallU, 0.9, -27.7, wallU + 0.85, 0.96, -17.3);
    b.plane(m.pegboard, 9.6, 1.4, wallU + 0.01, 1.75, -22.5, 0, Math.PI / 2, 0);
    small.span(m.steel, wallU + 0.5, 0.96, -20.4, wallU + 0.8, 1.12, -20.0);           // morsa
    small.add(m.steel, new CylinderGeometry(0.015, 0.015, 0.3, 6), wallU + 0.85, 1.05, -20.2, 0, 0, Math.PI / 2);
    small.span(m.chestRed, wallU + 0.1, 0.96, -26.6, wallU + 0.6, 1.2, -25.9);         // maleta
    small.add(m.engine, new CylinderGeometry(0.14, 0.14, 0.04, 16), wallU + 0.45, 0.98, -24.0);   // disco de freio
    small.add(m.engine, new CylinderGeometry(0.07, 0.07, 0.16, 12), wallU + 0.35, 1.04, -23.2);   // filtro
    // carrinho de ferramentas vermelho (com gavetas)
    b.span(m.chestRed, -7.6, Y0 + 0.12, -16.2, -6.7, 1.05, -15.6);
    for (let k = 0; k < 5; k++) small.span(m.steel, -7.55, 0.25 + k * 0.17, -15.59, -6.75, 0.27 + k * 0.17, -15.57);
    for (const [u, v] of [[-7.5, -16.1], [-6.8, -16.1], [-7.5, -15.7], [-6.8, -15.7]]) small.add(m.rubber, new CylinderGeometry(0.05, 0.05, 0.04, 10), u, Y0 + 0.06, v, Math.PI / 2, 0, 0);
    this.circles.push([-7.15, -15.9, 0.55]);
    // rack de pneus (parede direita) com pneus em pé
    const rackU = B.u1 - W;
    for (const y of [0.05, 0.95, 1.85]) b.span(m.steel, rackU - 1.0, y, -28.5, rackU, y + 0.05, -23.0);
    for (const v of [-28.45, -23.05]) b.span(m.steel, rackU - 1.0, 0, v - 0.03, rackU, 2.4, v + 0.03);
    const tire = new TorusGeometry(0.29, 0.12, 8, 18);
    for (const y of [0.1, 1.0, 1.9]) for (let v = -28.1; v < -23.3; v += 0.32) small.add(m.rubber, tire.clone(), rackU - 0.5, y + 0.42, v, 0, 0, 0);
    tire.dispose();
    // pilha de pneus no chão e roda esportiva encostada
    for (let k = 0; k < 4; k++) small.add(m.rubber, new TorusGeometry(0.29, 0.12, 8, 18), 6.9, Y0 + 0.12 + k * 0.24, -27.6, Math.PI / 2, 0, 0);
    this.circles.push([6.9, -27.6, 0.45]);
    // compressor de ar (tanque deitado + motor)
    b.add(m.green, new CylinderGeometry(0.3, 0.3, 1.6, 16), B.u1 - 0.62, 0.42, -20.5, Math.PI / 2, 0, 0);
    small.span(m.darkSteel, B.u1 - 0.85, 0.72, -20.9, B.u1 - 0.4, 1.05, -20.3);
    // tambores de óleo
    for (const [u, v, mat] of [[-8.8, -28.9, m.drumBlue], [-8.1, -29.0, m.drumRed], [-8.75, -28.2, m.drumBlue]]) {
      b.cylinder(mat, 0.29, 0.29, 0.88, u, Y0, v, 16);
      this.circles.push([u, v, 0.32]);
    }
    // motor no cavalete
    b.span(m.darkSteel, -6.2, Y0, -27.2, -5.0, Y0 + 0.06, -26.5);
    b.cylinder(m.darkSteel, 0.05, 0.05, 0.75, -5.6, Y0, -26.85, 8);
    b.span(m.engine, -6.0, 0.8, -27.15, -5.2, 1.3, -26.55);
    for (let k = 0; k < 4; k++) small.cylinder(m.steel, 0.05, 0.05, 0.12, -5.9 + k * 0.2, 1.3, -26.85, 10);
    small.span(m.engine, -6.1, 1.0, -27.0, -6.0, 1.2, -26.7);
    this.circles.push([-5.6, -26.85, 0.6]);
    // prateleiras de peças no fundo: caixas, discos e filtros
    for (const y of [0.05, 0.8, 1.55, 2.3]) b.span(m.steel, -6.4, y, B.v0 + W, 5.6, y + 0.04, B.v0 + 0.95);
    for (let u = -6.35; u <= 5.6; u += 2.0) b.span(m.steel, u, 0, B.v0 + W, u + 0.05, 2.6, B.v0 + 0.95);
    for (const y of [0.09, 0.84, 1.59, 2.34]) {
      for (let u = -6.1; u < 5.3; u += 0.62) {
        const r = Math.abs(Math.sin(u * 3.1 + y * 7));
        if (r < 0.35) small.add(m.engine, new CylinderGeometry(0.16, 0.16, 0.05, 14), u + 0.2, y + 0.2, B.v0 + 0.6, Math.PI / 2, 0, 0);
        else small.box(m.cardboard, 0.48, 0.25 + r * 0.25, 0.55, u + 0.24, y, B.v0 + 0.6);
      }
    }
    // macaco jacaré e cavaletes perto do elevador
    small.span(m.liftRed, 3.3, Y0, -24.8, 3.65, Y0 + 0.18, -23.6);
    small.add(m.darkSteel, new CylinderGeometry(0.02, 0.02, 1.0, 6), 3.48, 0.45, -23.2, 0.9, 0, 0);
    for (const v of [-19.0, -18.4]) small.cylinder(m.liftRed, 0.04, 0.12, 0.45, -3.6, Y0, v, 8);
    this.circles.push([3.48, -24.2, 0.35]);
    // extintor
    small.cylinder(m.drumRed, 0.08, 0.08, 0.5, B.u0 + W + 0.12, 0.3, -14.0, 12);
    this.#flush(b, { shadow: true });
    this.#flush(small, { detail: true });
  }

  // ------------------------------------------------------------------ escritório envidraçado
  #office() {
    const m = this.#materials(), b = new MeshBatcher(), glass = new MeshBatcher();
    // vidros (fundo e lateral; a porta fica aberta junto à fachada) com montantes
    glass.span(m.glass, O.u0, 0.9, O.v0, O.u1, 2.6, O.v0 + 0.02);
    glass.span(m.glass, O.u0, 0.9, O.v0, O.u0 + 0.02, 2.6, O.v1 - 1.2);
    b.span(m.innerLow, O.u0, Y0, O.v0, O.u1, 0.9, O.v0 + 0.12);
    b.span(m.innerLow, O.u0, Y0, O.v0, O.u0 + 0.12, 0.9, O.v1 - 1.2);
    for (let u = O.u0; u <= O.u1; u += 1.05) b.span(m.trim, u - 0.03, 0.9, O.v0 - 0.01, u + 0.03, 2.6, O.v0 + 0.04);
    b.span(m.trim, O.u0, 2.6, O.v0 - 0.01, O.u1, 2.68, O.v0 + 0.04);
    b.span(m.trim, O.u0 - 0.01, 2.6, O.v0, O.u0 + 0.04, 2.68, O.v1 - 1.2);
    // balcão de atendimento com computador, cadeira e cartaz
    b.span(m.desk, 7.2, Y0, -15.9, 9.6, 0.78, -15.0);
    b.span(m.darkSteel, 8.1, 0.78, -15.8, 8.6, 0.8, -15.5);
    b.add(m.darkSteel, new BoxGeometry(0.5, 0.32, 0.03), 8.35, 1.0, -15.6, -0.15, Math.PI, 0);
    b.add(m.screen, new PlaneGeometry(0.46, 0.28), 8.35, 1.0, -15.62, -0.15, Math.PI, 0);
    b.cylinder(m.darkSteel, 0.03, 0.03, 0.45, 8.35, Y0, -16.2, 8);
    b.span(m.rubber, 8.1, 0.45, -16.45, 8.6, 0.52, -15.95);
    b.span(m.rubber, 8.1, 0.52, -16.5, 8.6, 1.0, -16.42);
    b.plane(m.poster, 0.7, 0.96, B.u1 - B.wall - 0.01, 1.8, -14.3, 0, -Math.PI / 2, 0);
    this.#flush(b, { shadow: true });
    this.#flush(glass, { renderOrder: 2 });
    this.map.addObstacle(workshopRect(7.2, -15.9, 9.6, -15.0));   // balcão
  }

  // ------------------------------------------------------------------ pátio: totem e pneus em exposição
  #yard() {
    const m = this.#materials(), b = new MeshBatcher(), sign = new MeshBatcher();
    // totem na beira da rua, com o letreiro dos dois lados
    const tu = 11.8;
    b.span(m.trim, tu - 0.18, 0, -0.9, tu + 0.18, 5.2, -0.55);
    b.span(m.concrete, tu - 0.4, 0, -1.05, tu + 0.4, 0.3, -0.4);
    b.span(m.trim, tu - 1.35, 3.6, -0.8, tu + 1.35, 4.9, -0.65);
    sign.plane(m.sign, 2.6, 1.2, tu, 4.25, -0.645);
    sign.plane(m.sign, 2.6, 1.2, tu, 4.25, -0.805, 0, Math.PI, 0);
    this.#flush(b, { shadow: true });
    this.#flush(sign);
    this.map.addObstacle(workshopRect(tu - 0.4, -1.05, tu + 0.4, -0.4));
    // pneus empilhados na frente (exposição)
    const deco = new MeshBatcher();
    for (const [u, n] of [[-11.6, 4], [-10.9, 3]]) for (let k = 0; k < n; k++) deco.add(m.rubber, new TorusGeometry(0.3, 0.13, 8, 18), u, Y0 + 0.13 + k * 0.26, -11.4, Math.PI / 2, 0, 0);
    this.circles.push([-11.6, -11.4, 0.45], [-10.9, -11.4, 0.45]);
    this.#flush(deco, { detail: true });
  }
}
