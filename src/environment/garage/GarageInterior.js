import {
  Scene, Color, HemisphereLight, AmbientLight, PointLight, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, PlaneGeometry, DoubleSide,
} from 'three';
import { MeshBatcher, canvasTexture, noise } from '../club/ClubGeometry.js';
import { pushOutOfRect } from '../club/ClubLayout.js';
import {
  INTERIOR as I, INTERIOR_CAR_DOOR as CD, INTERIOR_WALK_DOOR as WD, INTERIOR_BAYS, BAY_WIDTH, INTERIOR_MOTO_BAYS, MOTO_BAY_WIDTH, INTERIOR_FURNITURE, TRANSPORT_BOARD as TB, interiorWalls,
} from './GarageLayout.js';

export const INTERIOR_FLOOR_Y = 0.02;
const BODY_R = 0.32;          // raio do corpo de quem anda (o mesmo do controle a pé)
const TIRES = [[-8.75, 5.05], [-8.75, 5.95], [-8.75, 4.15]];   // pilhas de pneus (círculos sólidos)
const MID_Z = (I.z0 + I.z1) / 2;

/** Retângulo [x0, z0, x1, z1] no formato girado usado por pushOutOfRect. */
const box = ([x0, z0, x1, z1]) => [(x0 + x1) / 2, (z0 + z1) / 2, 1, 0, (x1 - x0) / 2, (z1 - z0) / 2];
const SOLIDS = [...interiorWalls(), ...INTERIOR_FURNITURE].map(box);

/**
 * Interior das garagens (um cenário próprio, como a boate e o prédio do protagonista): um galpão fechado com
 * as 4 vagas de carro lado a lado e as 4 de moto no canto da frente, faixas e números pintados no piso, batentes de roda, estantes com caixas, armário de
 * ferramentas, pneus, tambores de óleo, luminárias, o portão dos carros (fechado) e a porta de pedestre com a
 * placa SAÍDA. É o mesmo para as 6 garagens: só o letreiro do fundo muda (setSite). Os carros guardados
 * ficam com o GarageManager (DisplayCars nesta cena); aqui eles só entram na colisão (setCars).
 *
 * map: a mesma interface do CityMap que o controle a pé usa (piso, colisão).
 */
export class GarageInterior {
  constructor() {
    this.scene = new Scene();
    this.scene.name = 'Interior da garagem';
    // sem fundo: com uma cor de fundo o three.js limpa a tela a cada passada, e o Renderer desenha o cenário e
    // os carros em duas passadas (a segunda apagaria o galpão). O galpão é fechado: o fundo nunca aparece.
    this.scene.background = null;
    this.cars = [];               // carros parados como retângulos girados (colisão)
    this.own = [];
    const hemi = new HemisphereLight(0xf2f4f8, 0x3b3833, 0.9);
    this.scene.add(hemi, new AmbientLight(0xffffff, 0.22));
    for (const bay of INTERIOR_BAYS) this.#light(bay.x, I.height - 0.7, bay.z + 0.4, 7);
    for (const x of [-4.4, 4.4]) this.#light(x, I.height - 0.7, 4.2, 4);
    this.#build();
    this.map = {
      surfaceHeight: () => INTERIOR_FLOOR_Y,
      isOutside: () => false,
      forEachObstacleNear: (x, z, fn) => { for (const t of TIRES) fn([t[0], t[1], 0.42]); },
      collideBody: body => this.collideBody(body),
    };
  }

  #light(x, y, z, intensity) {
    const l = new PointLight(0xfff3e2, intensity, 11, 1.3);
    l.position.set(x, y, z);
    this.scene.add(l);
  }

  /** Letreiro do fundo: "GARAGEM 1 · Salto de Pirapora". */
  setSite(site, city) {
    const g = this.signCanvas.getContext('2d'), w = this.signCanvas.width, h = this.signCanvas.height;
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1f6b43'), grad.addColorStop(1, '#14492d');
    g.fillStyle = grad, g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd23f', g.fillRect(0, h - 12, w, 12), g.fillRect(0, 0, w, 8);
    g.textAlign = 'center', g.textBaseline = 'middle', g.fillStyle = '#ffffff';
    g.font = '900 96px "Arial Black", Arial, sans-serif';
    g.fillText('GARAGEM ' + site.number, w / 2, h * 0.4);
    g.fillStyle = '#ffd23f', g.font = 'bold 44px Arial, sans-serif';
    const line = (city || '').toUpperCase() + ' · ' + site.street.toUpperCase(), k = Math.min(1, (w * 0.92) / g.measureText(line).width);
    g.save(), g.translate(w / 2, h * 0.78), g.scale(k, 1), g.fillText(line, 0, 0), g.restore();
    this.signTexture.needsUpdate = true;
  }

  /** Carros parados (colisão a pé): [{ x, z, h, half: [meia largura, meio comprimento] }]. */
  setCars(list) {
    this.cars = list.map(c => [c.x, c.z, Math.cos(c.h), -Math.sin(c.h), c.half[0] + 0.05, c.half[1] + 0.05]);
  }

  /** Quem anda não atravessa paredes, móveis nem carros. */
  collideBody(body) {
    for (const o of SOLIDS) pushOutOfRect(body, o, BODY_R);
    for (const o of this.cars) pushOutOfRect(body, o, BODY_R);
    body.x = Math.min(I.x1 - I.wall - BODY_R, Math.max(I.x0 + I.wall + BODY_R, body.x));
    body.z = Math.min(I.z1 - I.wall - BODY_R, Math.max(I.z0 + I.wall + BODY_R, body.z));
  }

  /** A câmera (3ª pessoa ou ao volante) não sai do galpão. */
  constrainCamera(camera) {
    const p = camera.position, m = 0.25;
    p.x = Math.min(I.x1 - I.wall - m, Math.max(I.x0 + I.wall + m, p.x));
    p.z = Math.min(I.z1 - I.wall - m, Math.max(I.z0 + I.wall + m, p.z));
    p.y = Math.min(I.height - 0.35, Math.max(0.3, p.y));
    camera.updateMatrixWorld();
  }

  setNight() {}
  update() {}

  dispose() {
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    for (const m of this.own) {
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
    this.own = [];
  }

  // ------------------------------------------------------------------ construção
  #mat(m) {
    this.own.push(m);
    return m;
  }

  #materials() {
    const lit = (color, map = null, k = 0.25, extra = {}) => this.#mat(new MeshStandardMaterial({
      color, map, emissive: new Color(color).multiplyScalar(k), emissiveMap: map, roughness: 0.8, ...extra,
    }));
    const offset = f => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    const floor = canvasTexture(512, 512, (g, w, h) => {      // concreto polido com manchas
      noise(g, w, h, '#8e8c86', 9000, 0.06, 2);
      for (let k = 0; k < 5; k++) {
        const x = Math.random() * w, y = Math.random() * h, r = 14 + Math.random() * 30;
        const grad = g.createRadialGradient(x, y, 1, x, y, r);
        grad.addColorStop(0, 'rgba(30,28,24,.18)'), grad.addColorStop(1, 'rgba(30,28,24,0)');
        g.fillStyle = grad, g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      g.strokeStyle = 'rgba(0,0,0,.22)', g.lineWidth = 2;
      for (let k = 0; k <= 2; k++) g.beginPath(), g.moveTo(0, k * 256), g.lineTo(w, k * 256), g.moveTo(k * 256, 0), g.lineTo(k * 256, h), g.stroke();
    });
    const blocks = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#e3ddd0', 3000, 0.05);
      g.strokeStyle = 'rgba(0,0,0,.10)', g.lineWidth = 2;
      for (let r = 0; r < 8; r++) {
        g.beginPath(), g.moveTo(0, r * 32), g.lineTo(w, r * 32), g.stroke();
        for (let c = 0; c < 4; c++) { const x = c * 64 + (r % 2) * 32; g.beginPath(), g.moveTo(x, r * 32), g.lineTo(x, r * 32 + 32), g.stroke(); }
      }
    });
    const rollup = canvasTexture(128, 256, (g, w, h) => {
      for (let y = 0; y < h; y++) {
        const s = 165 + 45 * Math.sin(y / h * Math.PI * 30);
        g.fillStyle = `rgb(${s - 6},${s},${s + 6})`, g.fillRect(0, y, w, 1);
      }
    });
    const hazard = canvasTexture(128, 128, (g, w, h) => {
      g.fillStyle = '#f2c230', g.fillRect(0, 0, w, h);
      g.fillStyle = '#16161a';
      for (let k = -2; k < 6; k++) g.beginPath(), g.moveTo(k * 32, 0), g.lineTo(k * 32 + 16, 0), g.lineTo(k * 32 + 16 + h, h), g.lineTo(k * 32 + h, h), g.closePath(), g.fill();
    });
    const numbers = canvasTexture(512, 128, (g, w, h) => {    // números das vagas (1 a 4), pintados
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#f2c230', g.font = '900 104px Arial', g.textAlign = 'center', g.textBaseline = 'middle';
      for (let i = 0; i < 4; i++) g.fillText(String(i + 1), (i + 0.5) * w / 4, h / 2 + 6);
    }, { wrap: false });
    const exit = canvasTexture(256, 96, (g, w, h) => {
      g.fillStyle = '#0f7a3a', g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffffff', g.font = '900 54px Arial', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText('SAÍDA', w / 2 + 20, h / 2 + 3);
      g.beginPath(), g.moveTo(26, h / 2), g.lineTo(58, h / 2 - 22), g.lineTo(58, h / 2 + 22), g.closePath(), g.fill();
    }, { wrap: false });
    const boxes = canvasTexture(128, 128, (g, w, h) => {
      noise(g, w, h, '#b08a5a', 1500, 0.08);
      g.fillStyle = 'rgba(60,40,20,.5)', g.fillRect(0, h / 2 - 4, w, 8);
    });
    const transport = canvasTexture(512, 256, (g, w, h) => {  // quadro do transporte: um guincho plataforma levando um carro
      g.fillStyle = '#12304f', g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd23f', g.fillRect(0, 0, w, 8), g.fillRect(0, h - 8, w, 8);
      g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = '900 46px "Arial Black", Arial, sans-serif', g.fillText('TRANSPORTE', w / 2, 44);
      g.fillStyle = '#ffffff', g.font = 'bold 24px Arial, sans-serif', g.fillText('SEU CARRO EM OUTRA GARAGEM', w / 2, 84);
      g.fillStyle = '#e8ebee', g.fillRect(110, 186, 220, 12);                             // plataforma
      g.beginPath(), g.moveTo(338, 198), g.lineTo(338, 140), g.lineTo(378, 140), g.lineTo(400, 168), g.lineTo(412, 172), g.lineTo(412, 198), g.closePath(), g.fill();
      g.fillStyle = '#12304f', g.fillRect(352, 148, 24, 20);
      g.fillStyle = '#e0312c', g.beginPath(), g.moveTo(130, 178), g.lineTo(134, 158), g.lineTo(168, 152), g.lineTo(192, 132), g.lineTo(246, 132), g.lineTo(272, 154), g.lineTo(302, 160), g.lineTo(304, 178), g.closePath(), g.fill();
      for (const [x, y, r, c] of [[162, 178, 11, '#0b0d10'], [272, 178, 11, '#0b0d10'], [150, 206, 15, '#c9ced4'], [186, 206, 15, '#c9ced4'], [376, 206, 15, '#c9ced4']]) g.fillStyle = c, g.beginPath(), g.arc(x, y, r, 0, 7), g.fill();
    }, { wrap: false });
    const motos = canvasTexture(512, 128, (g, w, h) => {
      g.fillStyle = '#ff7a1a', g.fillRect(0, 0, w, h), g.fillStyle = '#16130f', g.fillRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#ffffff', g.font = '900 64px "Arial Black", Arial', g.textAlign = 'center', g.textBaseline = 'middle', g.fillText('MOTOS', w / 2, h / 2 + 4);
    }, { wrap: false });
    this.signCanvas = document.createElement('canvas');
    this.signCanvas.width = 1024, this.signCanvas.height = 192;
    this.signTexture = canvasTexture(4, 4, () => {}, { wrap: false });
    this.signTexture.image = this.signCanvas;
    return {
      floor: lit(0xffffff, floor, 0.1, { roughness: 0.35, metalness: 0.08 }),
      yellow: lit(0xf2c230, null, 0.25, { roughness: 0.6, ...offset(-2) }),
      white: lit(0xf2f0e8, null, 0.25, { roughness: 0.6, ...offset(-2) }),
      numbers: this.#mat(new MeshStandardMaterial({ map: numbers, transparent: true, roughness: 0.6, emissive: new Color(0.25, 0.2, 0.05), emissiveMap: numbers, ...offset(-3) })),
      wall: lit(0xffffff, blocks, 0.22, { roughness: 0.9 }),
      band: lit(0x1f6b43, null, 0.2, { roughness: 0.6 }),
      bandYellow: lit(0xf2c230, null, 0.25, { roughness: 0.6 }),
      ceiling: lit(0x7d8288, null, 0.15, { roughness: 0.6, metalness: 0.4, side: DoubleSide }),
      truss: lit(0x2b2e33, null, 0.1, { roughness: 0.5, metalness: 0.7 }),
      panel: this.#mat(new MeshBasicMaterial({ color: new Color(1.6, 1.62, 1.66) })),
      rollup: lit(0xffffff, rollup, 0.18, { roughness: 0.45, metalness: 0.5 }),
      hazard: lit(0xffffff, hazard, 0.25, { roughness: 0.6 }),
      door: lit(0x2d4f3c, null, 0.15, { roughness: 0.5, metalness: 0.4 }),
      handle: lit(0xc9ced4, null, 0.2, { roughness: 0.3, metalness: 0.8 }),
      motos: this.#mat(new MeshStandardMaterial({ map: motos, emissive: new Color(0.5, 0.5, 0.5), emissiveMap: motos, roughness: 0.5 })),
      exit: this.#mat(new MeshBasicMaterial({ map: exit })),
      transport: this.#mat(new MeshStandardMaterial({ map: transport, emissive: new Color(0.6, 0.6, 0.6), emissiveMap: transport, roughness: 0.4 })),
      sign: this.#mat(new MeshStandardMaterial({ map: this.signTexture, emissive: new Color(0.55, 0.55, 0.55), emissiveMap: this.signTexture, roughness: 0.4 })),
      steel: lit(0x8d949c, null, 0.15, { roughness: 0.4, metalness: 0.75 }),
      cardboard: lit(0xffffff, boxes, 0.2, { roughness: 0.95 }),
      red: lit(0xb3161c, null, 0.2, { roughness: 0.35, metalness: 0.5 }),
      blue: lit(0x1f4fa8, null, 0.2, { roughness: 0.5, metalness: 0.4 }),
      rubber: lit(0x161616, null, 0.08, { roughness: 0.9 }),
      stop: lit(0xd8d4c8, null, 0.2, { roughness: 0.8 }),
    };
  }

  #build() {
    const m = this.#materials(), b = new MeshBatcher(), deco = new MeshBatcher(), y = INTERIOR_FLOOR_Y;
    const W = I.wall, w = I.x1 - I.x0, d = I.z1 - I.z0, H = I.height;
    // piso, faixas das vagas, batentes de roda e números
    b.floor(m.floor, w, d, 0, 0, MID_Z, 0, 6);
    for (let k = 0; k <= INTERIOR_BAYS.length; k++) {
      const x = INTERIOR_BAYS[0].x - BAY_WIDTH / 2 + k * BAY_WIDTH;
      deco.floor(m.yellow, 0.14, 6.4, x, y + 0.004, -3.95);
    }
    deco.floor(m.yellow, INTERIOR_BAYS.length * BAY_WIDTH, 0.14, 0, y + 0.004, -0.75);
    for (const bay of INTERIOR_BAYS) {
      for (const e of [-0.7, 0.7]) deco.box(m.stop, 0.55, 0.12, 0.2, bay.x + e, y, -6.3);
      // número da vaga pintado no piso, na frente dela (um pedaço da textura 1 a 4)
      const geo = new PlaneGeometry(1.3, 1.3), uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (bay.index + uv.getX(k)) / 4);
      deco.add(m.numbers, geo, bay.x, y + 0.008, 0.25, -Math.PI / 2, 0, 0);
    }
    // vagas de moto: faixas brancas, apoio de cavalete e a plaquinha de cada uma na parede da frente
    const M0 = INTERIOR_MOTO_BAYS[0], MW = MOTO_BAY_WIDTH, mz0 = M0.z - 1.35, mz1 = I.z1 - W - 0.05;
    for (let k = 0; k <= INTERIOR_MOTO_BAYS.length; k++) deco.floor(m.white, 0.08, mz1 - mz0, M0.x - MW / 2 + k * MW, y + 0.004, (mz0 + mz1) / 2);
    deco.floor(m.white, INTERIOR_MOTO_BAYS.length * MW + 0.08, 0.08, M0.x + MW * 1.5, y + 0.004, mz0);
    INTERIOR_MOTO_BAYS.forEach((bay, i) => {
      deco.box(m.steel, 0.3, 0.02, 0.3, bay.x, y, bay.z - 0.05);
      const geo = new PlaneGeometry(0.62, 0.62), uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 4);
      deco.add(m.numbers, geo, bay.x, y + 0.008, mz0 - 0.42, -Math.PI / 2, 0, Math.PI);
    });
    deco.plane(m.motos, 2.6, 0.65, M0.x + MW * 1.5, 2.1, I.z1 - W - 0.03, 0, Math.PI, 0);
    // faixa zebrada diante do portão (por dentro)
    deco.floor(m.hazard, CD.x1 - CD.x0, 0.6, (CD.x0 + CD.x1) / 2, y + 0.004, I.z1 - W - 0.4, 0, 1);
    // paredes (só a face de dentro), barrado verde e faixa amarela
    const inner = (len, cx, cz, ry) => {
      b.plane(m.wall, len, H, cx, H / 2, cz, 0, ry, 0, 2);
      deco.plane(m.band, len, 1.1, cx + Math.sin(ry) * 0.01, 0.55, cz + Math.cos(ry) * 0.01, 0, ry, 0);
      deco.plane(m.bandYellow, len, 0.12, cx + Math.sin(ry) * 0.012, 1.16, cz + Math.cos(ry) * 0.012, 0, ry, 0);
    };
    inner(w - 2 * W, 0, I.z0 + W, 0);
    inner(d - 2 * W, I.x0 + W, MID_Z, Math.PI / 2);
    inner(d - 2 * W, I.x1 - W, MID_Z, -Math.PI / 2);
    // parede da frente com o portão (fechado) e a porta de pedestre
    const fz = I.z1 - W;
    const front = [[I.x0 + W, CD.x0, 0, H], [CD.x1, WD.x0, 0, H], [WD.x1, I.x1 - W, 0, H], [CD.x0, CD.x1, CD.height, H], [WD.x0, WD.x1, WD.height, H]];
    for (const [x0, x1, y0, y1] of front) b.plane(m.wall, x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, fz, 0, Math.PI, 0, 2);
    for (const [x0, x1] of [[I.x0 + W, CD.x0], [CD.x1, WD.x0], [WD.x1, I.x1 - W]]) {
      deco.plane(m.band, x1 - x0, 1.1, (x0 + x1) / 2, 0.55, fz - 0.01, 0, Math.PI, 0);
    }
    b.plane(m.rollup, CD.x1 - CD.x0, CD.height, (CD.x0 + CD.x1) / 2, CD.height / 2, fz + 0.02, 0, Math.PI, 0);
    for (const x of [CD.x0, CD.x1]) deco.span(m.hazard, x - 0.12, 0, fz - 0.1, x + 0.12, CD.height, fz);
    deco.span(m.truss, CD.x0 - 0.12, CD.height, fz - 0.4, CD.x1 + 0.12, CD.height + 0.45, fz);   // caixa do rolo
    b.plane(m.door, WD.x1 - WD.x0, WD.height, (WD.x0 + WD.x1) / 2, WD.height / 2, fz - 0.02, 0, Math.PI, 0);
    deco.span(m.handle, WD.x0 + 0.12, 1.0, fz - 0.09, WD.x0 + 0.3, 1.06, fz - 0.03);
    for (const x of [WD.x0, WD.x1]) deco.span(m.truss, x - 0.05, 0, fz - 0.08, x + 0.05, WD.height + 0.05, fz);
    deco.span(m.truss, WD.x0 - 0.05, WD.height, fz - 0.08, WD.x1 + 0.05, WD.height + 0.08, fz);
    deco.plane(m.exit, 0.9, 0.34, (WD.x0 + WD.x1) / 2, WD.height + 0.45, fz - 0.03, 0, Math.PI, 0);
    // quadro do transporte de carros, entre o portão e a porta
    deco.span(m.truss, TB.x - TB.width / 2 - 0.06, TB.y - TB.height / 2 - 0.06, fz - 0.06, TB.x + TB.width / 2 + 0.06, TB.y + TB.height / 2 + 0.06, fz - 0.01);
    deco.plane(m.transport, TB.width, TB.height, TB.x, TB.y, fz - 0.07, 0, Math.PI, 0);
    // letreiro do fundo e plaquinhas com o número em cada vaga
    deco.span(m.truss, -3.6, 3.05, I.z0 + W, 3.6, 4.15, I.z0 + W + 0.1);
    deco.plane(m.sign, 7.0, 1.0, 0, 3.6, I.z0 + W + 0.11);
    // forro metálico, tesouras e luminárias
    b.floor(m.ceiling, w - 2 * W, d - 2 * W, 0, H, MID_Z);
    for (let z = I.z0 + 2; z < I.z1 - 1; z += 3.6) deco.span(m.truss, I.x0 + W, H - 0.4, z - 0.08, I.x1 - W, H - 0.25, z + 0.08);
    for (const bay of INTERIOR_BAYS) deco.floor(m.panel, 1.6, 0.4, bay.x, H - 0.05, bay.z + 0.4);
    for (const x of [-4.4, 4.4]) deco.floor(m.panel, 1.6, 0.4, x, H - 0.05, 4.2);
    this.#furniture(m, deco);
    b.build(this.scene, () => ({ receiveShadow: false }));
    deco.build(this.scene, () => ({ receiveShadow: false }));
  }

  /** Estantes com caixas, armário de ferramentas, pneus, tambores e extintor. */
  #furniture(m, b) {
    const [s0, s1, , c] = INTERIOR_FURNITURE;
    // estantes: colunas, prateleiras e caixas
    for (let z = s0[1]; z <= s0[3] + 1e-6; z += (s0[3] - s0[1]) / 4) b.span(m.steel, s0[0], 0, z - 0.04, s0[0] + 0.06, 2.6, z + 0.04), b.span(m.steel, s0[2] - 0.06, 0, z - 0.04, s0[2], 2.6, z + 0.04);
    for (const yy of [0.15, 0.95, 1.75, 2.5]) b.span(m.steel, s0[0], yy, s0[1], s0[2], yy + 0.04, s0[3]);
    let k = 0;
    for (const yy of [0.19, 0.99, 1.79]) for (let z = s0[1] + 0.4; z < s0[3] - 0.4; z += 0.85) {
      const hgt = 0.35 + ((k++ * 37) % 5) * 0.07;
      b.box(m.cardboard, 0.6, hgt, 0.55 + ((k * 13) % 3) * 0.08, (s0[0] + s0[2]) / 2, yy, z);
    }
    // armário de ferramentas vermelho
    b.span(m.red, s1[0], 0, s1[1], s1[2], 1.5, s1[3]);
    for (let yy = 0.25; yy < 1.45; yy += 0.2) b.span(m.handle, s1[0] - 0.02, yy, s1[1] + 0.2, s1[0], yy + 0.03, s1[3] - 0.2);
    // pneus (pilhas) e tambores de óleo
    for (const [x, z] of TIRES) for (let i = 0; i < 4; i++) b.add(m.rubber, new CylinderGeometry(0.4, 0.4, 0.24, 16), x, 0.13 + i * 0.25, z);
    for (const [dx, dz, mat] of [[0.25, 0.35, m.blue], [0.25, 1.15, m.red]]) b.cylinder(mat, 0.3, 0.3, 0.9, c[0] + dx + 0.2, 0, c[1] + dz, 16);
    // extintor junto à porta
    b.cylinder(m.red, 0.09, 0.09, 0.55, WD.x1 + 0.45, 0.35, I.z1 - I.wall - 0.15, 10);
  }
}
