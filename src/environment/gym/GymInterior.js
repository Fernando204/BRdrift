import {
  BackSide, BoxGeometry, Color, DirectionalLight, FogExp2, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, Box3, Frustum, Matrix4, PointLight, Vector3, Scene, SpotLight,
} from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { MeshBatcher, canvasTexture, freezeTree } from '../club/ClubGeometry.js';
import { mulberry32 } from '../club/ClubLayout.js';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { RENDER_LAYERS } from '../../utils/Constants.js';
import {
  GYM, LOCKERS, DOORS, WALLS, STATIONS, MACHINES, DUMBBELL_RACKS, RACK_X, PLATE_TREES, COUNTER, RECEPTION, KIOSK, SOFAS, COFFEE, PLANTS, FOUNTAINS, SHELF, PARTITIONS, COLUMNS, CIRCLES,
  collideGym, lockerRects,
} from './GymLayout.js';
import { BRAND, FONT, drawBrand, gymMaterials } from './GymMaterials.js';
import { FIXED, Kit, dumbbell, hasMover, moverFactory, pullupRig } from './GymEquipment.js';
import { EXERCISES } from './GymExercises.js';

const PI = Math.PI, H = PI / 2, { halfX: X, halfZ: Z, height: TOP } = GYM;
const MIRROR = { z0: -9.9, z1: 4.2, y0: 0.35, y1: 2.75 };          // parede de espelho dos pesos livres (x = −18)

const VIEW = new Frustum(), PROJ = new Matrix4(), MIRROR_BOX = new Box3(new Vector3(-X, MIRROR.y0, MIRROR.z0), new Vector3(-X + 0.05, MIRROR.y1, MIRROR.z1));

const MIRROR_SHADER = {
  name: 'EspelhoDaAcademia',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
  vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; void main() { vUv = textureMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec4 vUv; void main() { gl_FragColor = vec4(texture2DProj(tDiffuse, vUv).rgb * vec3(0.86, 0.89, 0.9) + 0.012, 1.0); }',
};

/**
 * Interior das academias: um cenário próprio, montado uma vez e usado por todas as cidades (só o nome da unidade e os placares
 * mudam). A arquitetura e os aparelhos parados são fundidos por material; as peças que se movem têm uma malha por aparelho e só
 * são recalculadas quando alguém treina nele. Uma luz com sombra (o teto), quatro sem, e nenhuma muda com o jogo rodando.
 */
export class GymInterior {
  /** Montagem em etapas: `yield* GymInterior.steps(...)` devolve o interior pronto. */
  static *steps(renderer, options) {
    const it = new GymInterior(renderer, options);
    yield* it.#build();
    return it;
  }

  constructor(renderer, { quality = 'medium' } = {}) {
    this.renderer = renderer;
    this.quality = quality;
    this.scene = new Scene();
    this.scene.name = 'Interior da academia Ferro & Giz';
    this.scene.background = null;                     // (o Renderer desenha em várias passadas: ver ClubInterior)
    this.scene.fog = new FogExp2(0x15181a, 0.004);
    this.movers = new Map();                          // id da estação → parte móvel
    this.boards = [];
    this.tick = 0;
    this.map = {
      surfaceHeight: () => 0,
      isOutside: () => false,
      forEachObstacleNear: (x, z, fn) => { for (const c of CIRCLES) if (Math.abs(c[0] - x) < 2 && Math.abs(c[1] - z) < 2) fn(c); },
      collideBody: body => collideGym(body),
    };
  }

  *#build() {
    yield 'academia: materiais';
    this.m = yield* gymMaterials();
    yield 'academia: reflexos';
    this.#environment();
    this.#lights();
    this.b = new MeshBatcher();
    this.k = new Kit(this.b);
    yield 'academia: salão';
    this.#shell();
    yield 'academia: salão';
    this.#signs();
    yield 'academia: recepção';
    this.#front();
    yield 'academia: vestiários';
    this.#lockers();
    const mover = moverFactory(this.m.moving);
    for (const s of STATIONS) {
      yield 'academia: aparelhos';
      if (s.ex !== 'barra') FIXED[s.ex](this.k.at(s.x, s.z, s.h), this.m);
      if (hasMover(s.ex)) {
        const v = mover(s);
        this.movers.set(s.id, v), this.scene.add(v.root);
      }
    }
    pullupRig(this.k, this.m, STATIONS.filter(s => s.ex === 'barra').map(s => s.x), -9.6);
    yield 'academia: aparelhos';
    for (const [type, x, z, h] of MACHINES) FIXED[type](this.k.at(x, z, h), this.m);
    yield 'academia: pesos livres';
    this.#freeWeights();
    yield 'academia: fechamento';
    const shadows = this.quality !== 'low', flat = new Set(['ao', 'glass', 'ledWhite', 'ledYellow', 'ledScreen', 'mirror', 'washMirror'].map(n => this.m[n]));
    const ground = new Set([this.m.rubber, this.m.concrete, this.m.wood, this.m.tile, this.m.ceiling, this.m.brick, this.m.plaster]);
    for (const [material, list] of [...this.b.parts]) {               // um material por etapa: fundir tudo de uma vez travaria
      const one = new MeshBatcher();
      one.parts.set(material, list);
      one.build(this.scene, mat => ({ castShadow: shadows && !flat.has(mat) && !ground.has(mat), receiveShadow: !flat.has(mat), renderOrder: mat === this.m.glass ? 3 : mat === this.m.ao ? 1 : 0 }));
      yield 'academia: fechamento';
    }
    this.b = this.k = null;
    this.#mirror();
    this.#staff();
    freezeTree(this.scene, new Set([this.staff.root, this.sun, this.sun.target]));
    this.setNight(false);
  }

  // ------------------------------------------------------------------ luz
  /** Reflexos: um salão claro com faixas de LED no teto, desenhado uma vez. */
  #environment() {
    const env = new Scene(), used = [];
    const add = (g, color, scale, x, y, z, side) => { const m = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(scale), ...(side ? { side } : {}) }), o = new Mesh(g, m); o.position.set(x, y, z), env.add(o), used.push(g, m); };
    add(new BoxGeometry(36, 5.2, 26), 0x3a3f42, 1, 0, 2.6, 0, BackSide);
    for (const x of [-14, -7, 0, 7, 14]) add(new BoxGeometry(0.4, 0.1, 22), 0xfff6e2, 7, x, 5, 0);
    add(new BoxGeometry(20, 3, 0.1), 0xbfd6e8, 1.6, 4, 1.8, 12.8);
    add(new BoxGeometry(11, 0.2, 0.1), 0xffc400, 3, 0, 4.6, -12.8);
    add(new BoxGeometry(36, 0.1, 26), 0x1a1c1e, 1, 0, 0, 0);
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(env, 0.03).texture;
    this.scene.environmentIntensity = 0.95;
    pmrem.dispose();
    for (const o of used) o.dispose();
  }

  #lights() {
    const hemi = new HemisphereLight(0xf6f5ef, 0x86817a, 1.75);
    const sun = this.sun = new DirectionalLight(0xfff3df, 2.1);
    sun.position.set(5, 17, 6), sun.target.position.set(0, 0, -0.5);
    sun.castShadow = true;
    const size = this.quality === 'high' ? 2048 : this.quality === 'low' ? 1024 : 2048;
    sun.shadow.mapSize.set(size, size);
    Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 14.5, bottom: -14.5, near: 4, far: 30 });
    sun.shadow.bias = -0.0006, sun.shadow.normalBias = 0.02;
    const point = (c, i, d, x, y, z) => { const l = new PointLight(c, i, d, 1.7); l.position.set(x, y, z), this.scene.add(l); };
    point(0xffe2b0, 16, 11, 6, 3.4, 10);                             // recepção e descanso
    point(0xeaf2ff, 9, 10, -13.5, 1.9, 8.5);                        // vestiários
    point(0xffefd2, 14, 13, -14, 3.8, -3);
    const spot = new SpotLight(0xfff2d8, 90, 14, 0.85, 0.7, 1.5);    // a barra fixa é o palco da casa
    spot.position.set(0, 5, -4.6), spot.target.position.set(0, 1.2, -9.8);
    this.scene.add(hemi, sun, sun.target, spot, spot.target);
    this.scene.traverse(o => { if (o.isLight) o.layers.enable(RENDER_LAYERS.VEHICLE); });      // as pessoas são desenhadas na outra passada
  }

  setNight(night) {
    if (this.night === night) return;
    this.night = night;
    this.view.color.setScalar(night ? 0.2 : 1.05);
    if (night) this.view.color.setRGB(0.10, 0.14, 0.24);
  }

  // ------------------------------------------------------------------ casca
  #shell() {
    const { b, m } = this, L = LOCKERS, H0 = TOP;
    // pisos, cada área com o seu (sem planos sobrepostos)
    b.floor(m.concrete, X - L.x1, Z - 7.35, (X + L.x1) / 2, 0, (Z + 7.35) / 2, 0, 3);
    b.floor(m.rubber, X - L.x1, 7.35 + 7.7, (X + L.x1) / 2, 0, (7.35 - 7.7) / 2, 0, 2);
    b.floor(m.rubber, X + L.x1, L.z0 + 7.7, (L.x1 - X) / 2, 0, (L.z0 - 7.7) / 2, 0, 2);
    for (const s of [-1, 1]) b.floor(m.rubber, X - 6.3, Z - 7.7, s * (X + 6.3) / 2, 0, -(Z + 7.7) / 2, 0, 2);
    b.floor(m.wood, 12.6, Z - 7.7, 0, 0, -(Z + 7.7) / 2, 0, 2.4);
    b.floor(m.tile, L.x1 - L.x0, L.z1 - L.z0, (L.x0 + L.x1) / 2, 0, (L.z0 + L.z1) / 2, 0, 1.6);
    b.span(m.yellow, -6.33, 0, -7.73, 6.33, 0.008, -7.68);
    for (const s of [-1, 1]) b.span(m.yellow, s * 6.33, 0, -Z, s * 6.28, 0.008, -7.68);
    // faixa tracejada de circulação, como na pista
    for (let z = 6.6; z > -4.6; z -= 0.9) b.span(m.yellow, -0.06, 0, z, 0.06, 0.006, z - 0.45);
    b.plane(m.ceiling, 2 * X, 2 * Z, 0, H0, 0, H);
    // paredes: tijolo grafite embaixo, reboco claro em cima
    const wall = (w, x, z, ry) => {
      b.plane(m.brick, w, 3, x, 1.5, z, 0, ry, 0, 2.2), b.plane(m.plaster, w, H0 - 3, x, 3 + (H0 - 3) / 2, z, 0, ry, 0);
    };
    wall(2 * X, 0, -Z, 0), wall(2 * Z, -X, 0, H), wall(2 * Z, X, 0, -H);
    b.span(m.yellow, -X, 3, -Z + 0.001, X, 3.05, -Z + 0.03), b.span(m.yellow, X - 0.03, 3, -Z, X - 0.001, 3.05, Z), b.span(m.yellow, -X + 0.001, 3, -Z, -X + 0.03, 3.05, L.z0 - 0.12);
    b.span(m.dark, -X, 0, -Z, X, 0.12, -Z + 0.025), b.span(m.dark, X - 0.025, 0, -Z, X, 0.12, Z), b.span(m.dark, -X, 0, -Z, -X + 0.025, 0.12, L.z0);
    for (const [x, z] of COLUMNS) {
      b.span(m.plaster, x - 0.2, 1.4, z - 0.2, x + 0.2, H0, z + 0.2), b.span(m.dark, x - 0.21, 0, z - 0.21, x + 0.21, 1.25, z + 0.21), b.span(m.yellow, x - 0.215, 1.25, z - 0.215, x + 0.215, 1.4, z + 0.215);
    }
    // teto aparente: treliças, dutos e linhas de LED (acima da luz principal: não fazem sombra no salão)
    const over = new MeshBatcher();
    { const b = over, k = new Kit(over);
    for (let z = -10.5; z <= 11; z += 3.5) {
      b.span(m.frame, -X, 4.92, z - 0.05, X, 5.0, z + 0.05), b.span(m.frame, -X, 4.55, z - 0.04, X, 4.61, z + 0.04);
      for (let x = -X + 0.8; x < X; x += 1.6) b.add(m.frame, new BoxGeometry(0.035, 0.52, 0.035), x, 4.77, z, 0, 0, (Math.round((x + X) / 1.6) % 2 ? 1 : -1) * 0.95);
    }
    for (const x of [-11.2, 11.2]) {
      k.at(0, 0).cyl(m.steel, 0.27, 2 * Z - 0.6, x, 4.3, 0, H, 0, 0, 20);
      for (let z = -11; z < 12; z += 2.2) k.cyl(m.steel, 0.285, 0.05, x, 4.3, z, H, 0, 0, 20), k.box(m.dark, 0.3, 0.02, 0.5, x, 4.03, z + 0.9);
    }
    for (const x of [-15.2, -7.4, -3.7, 3.7, 7.4, 15.2]) for (const [z0, z1] of [[-12, -7], [-6, -1], [0, 5], [6.2, 11.2]]) {
      if (x < -9 && z1 > 4.4) continue;
      b.span(m.dark, x - 0.06, 4.22, z0, x + 0.06, 4.3, z1), b.span(m.ledWhite, x - 0.045, 4.205, z0 + 0.03, x + 0.045, 4.22, z1 - 0.03);
      for (const z of [z0 + 0.3, z1 - 0.3]) b.span(m.dark, x - 0.006, 4.3, z - 0.006, x + 0.006, H0, z + 0.006);
    }
  }
    over.build(this.scene, () => ({ castShadow: false }));
  }

  // ------------------------------------------------------------------ letreiros, painéis e telas
  /** Plano com desenho próprio; `lit` brilha (tela), senão recebe luz (pintura na parede). */
  #panel(w, h, px, draw, x, y, z, ry, lit = 1) {
    const t = canvasTexture(px, Math.round(px * h / w), draw, { wrap: false });
    const mat = lit ? new MeshBasicMaterial({ map: t, color: new Color().setScalar(lit) }) : new MeshStandardMaterial({ map: t, roughness: 0.9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const o = new Mesh(new PlaneGeometry(w, h), mat);
    o.position.set(x, y, z), o.rotation.y = ry;
    this.scene.add(o);
    return { mesh: o, texture: t, draw(fn) { const c = t.image; fn(c.getContext('2d'), c.width, c.height), t.needsUpdate = true; } };
  }

  #signs() {
    const { b, m } = this;
    const zone = (text, x, y, z, ry, w = 6) => this.#panel(w, w * 0.15, 1024, (g, W, HH) => {
      g.clearRect(0, 0, W, HH), g.font = `800 ${HH * 0.92}px ${FONT}`, g.textBaseline = 'middle', g.textAlign = 'center', g.fillStyle = '#1b1e20';
      const k = Math.min(1, (W - 20) / g.measureText(text).width);
      g.translate(W / 2, HH / 2), g.scale(k, k), g.fillText(text, 0, 0);
    }, x, y, z, ry, 0);
    zone('MUSCULAÇÃO', -X + 0.012, 3.95, -3, H, 7), zone('CARDIO', X - 0.012, 3.95, 2.7, -H, 5), zone('MÁQUINAS', 13.3, 3.9, -Z + 0.012, 0, 5), zone('FORÇA LIVRE', -13.3, 3.9, -Z + 0.012, 0, 5);
    // placar da barra fixa, atrás das raias
    b.span(m.dark, -3.9, 3.12, -Z, 3.9, 5.08, -Z + 0.08), b.span(m.ledYellow, -3.9, 3.09, -Z, 3.9, 3.12, -Z + 0.09);
    this.boards.push(this.#panel(7.6, 1.8, 1536, () => {}, 0, 4.1, -Z + 0.09, 0, 1.15));
    // mural da casa
    for (const s of [-1, 1]) this.#panel(2.1, 2.5, 512, (g, W, HH) => {
      g.fillStyle = BRAND.placa, g.fillRect(0, 0, W, HH), g.fillStyle = '#14130f';
      for (let i = 0; i < 12; i++) g.save(), g.translate(i * 60 - 40, HH - 34), g.transform(1, 0, -0.5, 1, 0, 0), g.fillRect(0, 0, 30, 34), g.restore();
      g.font = `800 ${W * 0.2}px ${FONT}`, g.textBaseline = 'top';
      (s < 0 ? ['BRAÇO', 'ESTICADO', 'EMBAIXO,', 'QUEIXO', 'EM CIMA'] : ['MEIA', 'REPETIÇÃO', 'NÃO', 'CONTA']).forEach((t, i) => { g.save(); const k = Math.min(1, (W - 50) / g.measureText(t).width); g.translate(26, 30 + i * W * 0.21), g.scale(k, 1), g.fillText(t, 0, 0), g.restore(); });
    }, s * 7.25, 1.75, -Z + 0.012, 0, 0);
    // nome da unidade na parede da recepção
    b.span(m.dark, LOCKERS.x1, 1.1, 7.6, LOCKERS.x1 + 0.05, 3.5, 12.3);
    this.unit = this.#panel(4.5, 2.2, 1024, () => {}, LOCKERS.x1 + 0.056, 2.3, 9.95, H, 0.95);
    b.span(m.ledYellow, LOCKERS.x1, 3.5, 7.6, LOCKERS.x1 + 0.06, 3.53, 12.3);
    // telas à frente das esteiras
    [-0.3 + 0.75, 2.7, 5.7 - 0.75].forEach((z, i) => {
      b.span(m.plastic, X - 0.08, 1.75, z - 1.0, X, 2.9, z + 1.0);
      this.#panel(1.9, 1.05, 512, (g, W, HH) => {
        g.fillStyle = '#0c1418', g.fillRect(0, 0, W, HH);
        g.fillStyle = BRAND.placa, g.font = `800 40px ${FONT}`, g.textBaseline = 'top', g.fillText(['RITMO', 'BATIMENTOS', 'PERCURSO'][i], 26, 20);
        g.strokeStyle = ['#3fdc86', '#ff4230', '#62bdff'][i], g.lineWidth = 6, g.beginPath();
        for (let x = 0; x <= W; x += 4) {
          const p = x / W * 10, y = i === 1 ? (p % 1 < 0.12 ? -90 * Math.sin((p % 1) / 0.12 * PI) : p % 1 < 0.2 ? 40 * Math.sin((p % 1 - 0.12) / 0.08 * PI) : 0) : Math.sin(p * 0.9 + i) * 34 + Math.sin(p * 2.3) * 14;
          x ? g.lineTo(x, HH * 0.62 + y) : g.moveTo(x, HH * 0.62 + y);
        }
        g.stroke();
      }, X - 0.082, 2.325, z, -H, 1.1);
    });
    // totem do ranking
    this.k.at(KIOSK.x, KIOSK.z, 0);
    this.k.pad(m.dark, 0.9, 0.06, 0.5, 0, 0.03, 0, 0, 0, 0, 0.02).box(m.frame, 0.16, 0.95, 0.12, 0, 0.5, -0.02).pad(m.plastic, 0.98, 0.66, 0.06, 0, 1.12, 0.02, -0.75, 0, 0, 0.02).box(m.yellow, 0.98, 0.02, 0.065, 0, 0.88, 0.245, -0.75).shadow(m.ao, -0.45, -0.25, 0.45, 0.25);
    const kiosk = this.#panel(0.88, 0.54, 768, (g, W, HH) => {
      g.fillStyle = '#101314', g.fillRect(0, 0, W, HH), g.fillStyle = BRAND.placa, g.fillRect(0, 0, W, 96);
      g.fillStyle = '#14130f', g.font = `800 60px ${FONT}`, g.textBaseline = 'middle', g.textAlign = 'center', g.fillText('RANKING DA BARRA', W / 2, 52);
      ['Desafiar alguém', 'Abrir uma disputa', 'Recordes e histórico'].forEach((t, i) => { g.fillStyle = '#262b2e', g.fillRect(40, 130 + i * 106, W - 80, 86), g.fillStyle = BRAND.giz, g.font = `700 42px ${FONT}`, g.fillText(t.toUpperCase(), W / 2, 176 + i * 106); });
    }, KIOSK.x, 1.143, KIOSK.z + 0.044, 0, 1.1);
    kiosk.mesh.rotation.x = -0.75;
  }

  // ------------------------------------------------------------------ recepção, descanso e fachada por dentro
  #front() {
    const { b, m, k } = this, D = GYM.door, C = COUNTER;
    // o lado de fora: claridade do dia ou rua à noite, atrás do vidro
    this.view = new MeshBasicMaterial({ map: canvasTexture(1024, 256, (g, w, h) => {
      const s = g.createLinearGradient(0, 0, 0, h);
      s.addColorStop(0, '#9cc4e8'), s.addColorStop(0.55, '#dfeaf0'), s.addColorStop(0.74, '#b9bdb6'), s.addColorStop(1, '#7d8078');
      g.fillStyle = s, g.fillRect(0, 0, w, h);
      const r = mulberry32(5);
      g.filter = 'blur(3px)';
      for (let x = 0; x < w;) { const bw = 30 + r() * 70, bh = 40 + r() * 80, v = 150 + r() * 60; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`, g.fillRect(x, h * 0.74 - bh, bw, bh); x += bw + r() * 22; }
      for (let i = 0; i < 16; i++) g.fillStyle = `rgba(${70 + r() * 40},${105 + r() * 30},60,.9)`, g.beginPath(), g.arc(r() * w, h * 0.66, 12 + r() * 20, 0, 7), g.fill();
      g.filter = 'none';
    }, { wrap: false }) });
    const view = new Mesh(new PlaneGeometry(2 * X + 6, 6.2), this.view);
    view.position.set(0, 2.5, Z + 1.6), view.rotation.y = PI, this.scene.add(view);
    b.span(m.dark, LOCKERS.x1, 4.2, Z - 0.05, X, TOP, Z + 0.1), b.span(m.dark, LOCKERS.x1, 0, Z - 0.04, -D.halfWidth, 0.25, Z + 0.08), b.span(m.dark, D.halfWidth, 0, Z - 0.04, X, 0.25, Z + 0.08);
    for (let x = LOCKERS.x1; x <= X + 0.01; x += 1.8) if (Math.abs(x) > D.halfWidth + 0.2) b.span(m.frame, x - 0.04, 0, Z - 0.05, x + 0.04, 4.2, Z + 0.05);
    b.span(m.frame, LOCKERS.x1, 2.9, Z - 0.05, X, 2.98, Z + 0.05);
    b.add(m.glass, new PlaneGeometry(X - LOCKERS.x1, 4), (X + LOCKERS.x1) / 2, 2.2, Z, 0, PI, 0);
    for (const s of [-1, 1]) {
      b.span(m.yellow, s * D.halfWidth, 0, Z - 0.08, s * (D.halfWidth + 0.1), 2.98, Z + 0.06), b.span(m.frame, s * 0.03, 0.02, Z - 0.03, s * 0.09, 2.85, Z + 0.03);
      b.span(m.frame, s * 1.5, 0.02, Z - 0.03, s * 1.6, 2.85, Z + 0.03), k.at(0, 0).cyl(m.chrome, 0.018, 1.1, s * 0.2, 1.15, Z - 0.08);
    }
    b.span(m.yellow, -D.halfWidth, 2.88, Z - 0.08, D.halfWidth, 2.98, Z + 0.06);
    this.#panel(1.1, 0.26, 256, (g, w, h) => { g.fillStyle = '#0b7a3b', g.fillRect(0, 0, w, h), g.fillStyle = '#fff', g.font = `800 44px ${FONT}`, g.textAlign = 'center', g.textBaseline = 'middle', g.fillText('SAÍDA', w / 2, h / 2 + 2); }, 0, 3.2, Z - 0.09, PI, 1.4);
    b.floor(m.dark, 3, 1.7, 0, 0.004, Z - 1.05);
    // balcão com ripas de madeira e tampo iluminado
    b.span(m.dark, C.x0 + 0.06, 0, C.z0 + 0.06, C.x1 - 0.08, 0.98, C.z1 - 0.06), b.span(m.white, C.x0, 1.02, C.z0, C.x1 + 0.03, 1.08, C.z1), b.span(m.ledYellow, C.x1 - 0.08, 0.985, C.z0 + 0.04, C.x1 - 0.02, 1.015, C.z1 - 0.04);
    for (let z = C.z0 + 0.1; z < C.z1 - 0.05; z += 0.11) b.span(m.wood, C.x1 - 0.08, 0.1, z, C.x1 - 0.045, 0.97, z + 0.065);
    b.span(m.dark, -8.94, 0, C.z0, C.x0, 1.0, C.z0 + 0.1);
    k.at(C.x0 + 0.42, 9.2, -H).pad(m.plastic, 0.5, 0.32, 0.025, 0, 1.33, 0, 0, 0, 0, 0.01).box(m.plastic, 0.05, 0.12, 0.05, 0, 1.13, 0).box(m.plastic, 0.22, 0.015, 0.16, 0, 1.09, 0).plane(m.ledScreen, 0.46, 0.27, 0, 1.33, -0.014, 0, PI, 0);
    k.at(0, 0).cyl(m.yellow, 0.05, 0.1, -5.5, 1.13, 10.6), k.box(m.grey, 0.22, 0.03, 0.3, -5.6, 1.095, 8.4);
    b.span(m.dark, -8.94, 0, 8.6, -8.7, 1.02, 11.2);
    for (const y of [0.1, 0.56]) b.span(m.wood, -8.7, y - 0.03, 8.6, -8.42, y, 11.2);
    for (const y of [0.1, 0.56]) for (let z = 8.8; z < 11.1; z += 0.21) k.pad([m.white, m.yellow, m.grey][Math.round(z * 7 + y * 3) % 3], 0.16, 0.12, 0.15, -8.57, y + 0.07, z, 0, 0, 0, 0.05);     // toalhas
    // divisória de vidro até as catracas
    for (const [x0, , x1] of PARTITIONS) {
      b.add(m.glass, new PlaneGeometry(x1 - x0, 1.1), (x0 + x1) / 2, 0.6, 7.35), b.span(m.chrome, x0, 1.14, 7.33, x1, 1.17, 7.37);
      for (let i = 0; i <= 4; i++) b.span(m.chrome, x0 + (x1 - x0) * i / 4 - 0.02, 0, 7.33, x0 + (x1 - x0) * i / 4 + 0.02, 1.17, 7.37);
    }
    // descanso
    for (const [x, z, w, d, h] of SOFAS) {
      const W = Math.max(w, d);
      k.at(x, z, h).pad(m.sofa, W, 0.26, 0.86, 0, 0.27, 0, 0, 0, 0, 0.06).pad(m.sofa, W, 0.48, 0.24, 0, 0.6, -0.32, -0.12, 0, 0, 0.08).box(m.dark, W - 0.1, 0.14, 0.7, 0, 0.07, 0).shadow(m.ao, -W / 2, -0.43, W / 2, 0.43);
      for (const s of [-1, 1]) k.pad(m.sofa, 0.18, 0.46, 0.86, s * (W / 2 - 0.09), 0.38, 0, 0, 0, 0, 0.07);
      for (const s of [-0.5, 0.5]) k.pad(m.sofa, W / 2 - 0.22, 0.14, 0.62, s * (W / 2 - 0.2), 0.45, 0.1, 0, 0, 0, 0.05);
      k.pad(m.yellow, 0.4, 0.38, 0.12, -W / 2 + 0.42, 0.66, -0.1, -0.35, 0.2, 0, 0.05);
    }
    k.at(...COFFEE).pad(m.wood, 1.1, 0.05, 0.7, 0, 0.4, 0, 0, 0, 0, 0.02).box(m.dark, 0.8, 0.36, 0.06, 0, 0.19, 0).box(m.dark, 0.06, 0.36, 0.5, 0, 0.19, 0).box(m.yellow, 0.24, 0.02, 0.32, 0.25, 0.435, 0.05, 0, 0.3).shadow(m.ao, -0.55, -0.35, 0.55, 0.35);
    b.floor(m.matBlue, 4.4, 3.2, 8.2, 0.004, 10.2);
    const r = mulberry32(3);
    for (const [x, z] of PLANTS) {
      k.at(x, z).cyl(m.white, 0.26, 0.5, 0, 0.25, 0, 0, 0, 0, 20, 0.2).cyl(m.soil, 0.24, 0.02, 0, 0.5, 0, 0, 0, 0, 20).shadow(m.ao, -0.22, -0.22, 0.22, 0.22, 0.15);
      for (let i = 0; i < 15; i++) {
        const a = i * 2.4, tilt = 0.25 + r() * 0.75, len = 0.6 + r() * 0.5, g = new PlaneGeometry(0.14, len, 1, 4), p = g.attributes.position;
        for (let v = 0; v < p.count; v++) { const t = p.getY(v) / len + 0.5; p.setX(v, p.getX(v) * (1.15 - t) * (0.5 + t * 1.6)), p.setY(v, t * len), p.setZ(v, t * t * len * 0.45); }
        g.computeVertexNormals();
        g.rotateX(tilt).rotateY(a).translate(x + Math.sin(a) * 0.05, 0.5, z + Math.cos(a) * 0.05);
        b.add(m.leaf, g);
      }
    }
    for (const [x, z] of FOUNTAINS) k.at(x, z, H).pad(m.steel, 0.36, 0.3, 0.32, 0, 0.92, 0, 0, 0, 0, 0.05).box(m.steel, 0.3, 0.78, 0.22, 0, 0.4, -0.05).cyl(m.chrome, 0.12, 0.02, 0, 1.072, 0.02).cyl(m.chrome, 0.012, 0.09, 0.08, 1.12, -0.06).shadow(m.ao, -0.16, -0.14, 0.16, 0.16, 0.12);
    // loja de suplementos
    const S = SHELF, w = S.x1 - S.x0, cx = (S.x0 + S.x1) / 2;
    b.span(m.dark, S.x0, 0, S.z1 - 0.04, S.x1, 2.3, S.z1), b.span(m.ledYellow, S.x0, 2.3, S.z0, S.x1, 2.33, S.z1);
    for (const y of [0.1, 0.62, 1.14, 1.66]) {
      b.span(m.wood, S.x0, y, S.z0, S.x1, y + 0.03, S.z1);
      for (let i = 0; i < 13; i++) k.at(cx - w / 2 + 0.18 + i * (w - 0.36) / 12, 12.55).cyl([m.white, m.dark, m.yellow, m.grey][(i + Math.round(y * 5)) % 4], 0.09, 0.24, 0, y + 0.15, 0, 0, 0, 0, 14).cyl(m.plastic, 0.075, 0.05, 0, y + 0.295, 0, 0, 0, 0, 14);
    }
  }

  // ------------------------------------------------------------------ vestiários
  #lockers() {
    const { b, m, k } = this, L = LOCKERS;
    for (const [x0, z0, x1, z1] of WALLS) b.span(m.plaster, x0, 0, z0, x1, TOP, z1);
    b.span(m.plaster, L.x0, 2.3, L.z0 - 0.12, L.x1, TOP, L.z0);
    b.span(m.white, L.x0, L.ceiling, L.z0, L.x1, L.ceiling + 0.08, L.z1);
    b.span(m.yellow, L.x0, 3, L.z0 - 0.15, L.x1, 3.05, L.z0 - 0.12);
    DOORS.forEach((d, i) => {
      const cx = (d.x0 + d.x1) / 2;
      b.span(m.dark, d.x0 - 0.08, 0, L.z0 - 0.15, d.x0, 2.38, L.z0 + 0.03), b.span(m.dark, d.x1, 0, L.z0 - 0.15, d.x1 + 0.08, 2.38, L.z0 + 0.03), b.span(m.dark, d.x0, 2.3, L.z0 - 0.15, d.x1, 2.38, L.z0 + 0.03);
      this.#panel(1.5, 0.34, 512, (g, w, h) => {
        g.fillStyle = BRAND.placa, g.fillRect(0, 0, w, h), g.fillStyle = '#14130f', g.font = `800 58px ${FONT}`, g.textAlign = 'center', g.textBaseline = 'middle';
        g.fillText(['VESTIÁRIO MASCULINO', 'VESTIÁRIO FEMININO'][i], w / 2, h / 2 + 3, w - 40);
      }, cx, 2.62, L.z0 - 0.16, PI, 0.95);
      const R = lockerRects(i), s = i ? -1 : 1, face = (x, z, w, h, y, ry, mat = m.tile) => b.plane(mat, w, h, x, y, z, 0, ry, 0, mat === m.tile ? 1.6 : 0);
      const wx0 = i ? L.mid + 0.061 : L.x0 + 0.005, wx1 = i ? L.x1 - 0.125 : L.mid - 0.061;
      face(wx0, 8.8, 8.4, 2.9, 1.45, H), face(wx1, 8.8, 8.4, 2.9, 1.45, -H), face((wx0 + wx1) / 2, L.z1 - 0.005, wx1 - wx0, 2.9, 1.45, PI);
      face(d.x0 / 2 + wx0 / 2, L.z0 + 0.005, d.x0 - wx0 - 0.08, 2.9, 1.45, 0), face(d.x1 / 2 + wx1 / 2, L.z0 + 0.005, wx1 - d.x1 - 0.08, 2.9, 1.45, 0);
      for (const z of [6.4, 8.8, 11]) b.span(m.ledWhite, (wx0 + wx1) / 2 - 0.7, L.ceiling - 0.02, z - 0.06, (wx0 + wx1) / 2 + 0.7, L.ceiling - 0.002, z + 0.06);
      // armários de duas portas
      const [lx0, lz0, lx1, lz1] = R.lockers, front = i ? lx0 : lx1;
      b.span(m.dark, lx0, 0, lz0, lx1, 2.0, lz1);
      for (let n = 0; n < 8; n++) for (const y of [0.08, 1.04]) {
        const z = lz0 + 0.02 + n * 0.395;
        b.span((n + (y > 1 ? 1 : 0)) % 4 === 0 ? m.yellow : m.grey, front, y, z, front + s * 0.018, y + 0.92, z + 0.375), b.span(m.chrome, front + s * 0.018, y + 0.5, z + 0.31, front + s * 0.032, y + 0.6, z + 0.335);
      }
      const [bx0, bz0, bx1, bz1] = R.bench;
      for (let j = 0; j < 4; j++) b.span(m.wood, bx0 + j * 0.115, 0.42, bz0, bx0 + j * 0.115 + 0.1, 0.46, bz1);
      for (const z of [bz0 + 0.25, bz1 - 0.3]) b.span(m.frame, bx0 + 0.03, 0, z, bx1 - 0.03, 0.42, z + 0.06);
      // pias e espelho
      const [sx0, sz0, sx1, sz1] = R.sinks, back = i ? sx0 : sx1, mid = (sx0 + sx1) / 2;
      b.span(m.white, sx0, 0.8, sz0, sx1, 0.86, sz1), b.span(m.wood, sx0 + 0.04, 0.45, sz0 + 0.04, sx1 - 0.04, 0.8, sz1 - 0.04);
      b.plane(m.washMirror, sz1 - sz0, 1.1, back + (i ? -0.03 : 0.03), 1.65, (sz0 + sz1) / 2, 0, i ? H : -H, 0);
      b.span(m.ledWhite, back + (i ? -0.02 : 0), 2.23, sz0, back + (i ? 0.02 : 0.02), 2.26, sz1);
      for (const z of [0.45, 1.3, 2.15]) k.at(mid, sz0 + z).cyl(m.porcelain, 0.19, 0.12, 0, 0.92, 0, 0, 0, 0, 24, 0.14).cyl(m.dark, 0.15, 0.004, 0, 0.981, 0, 0, 0, 0, 24).cyl(m.chrome, 0.014, 0.24, (i ? -1 : 1) * 0.2, 0.98, 0).cyl(m.chrome, 0.011, 0.14, (i ? -1 : 1) * 0.14, 1.09, 0, 0, 0, H);
      // reservados e ducha
      R.stalls.forEach(([x0, z0, x1, z1], n) => {
        b.span(m.dark, x0, 0.15, z0, x0 + 0.03, 2.1, z1), b.span(m.dark, x1 - 0.03, 0.15, z0, x1, 2.1, z1), b.span(n ? m.grey : m.yellow, x0 + 0.05, 0.15, z0 - 0.02, x1 - 0.05, 2.05, z0 + 0.01), b.span(m.chrome, x1 - 0.18, 1.0, z0 - 0.05, x1 - 0.12, 1.1, z0 - 0.02);
        k.at((x0 + x1) / 2, z1 - 0.45).pad(m.porcelain, 0.38, 0.4, 0.55, 0, 0.21, 0, 0, 0, 0, 0.09).pad(m.porcelain, 0.42, 0.42, 0.18, 0, 0.62, 0.32, 0, 0, 0, 0.05);
      });
      for (const [x0, z0, x1, z1] of R.showers) {
        b.span(m.white, x0, 0, z0, x1, 0.04, z1), b.add(m.glass, new PlaneGeometry(1.95, 1.75), i ? x1 : x0, 1.1, (z0 + z1) / 2, 0, H, 0);
        k.at((x0 + x1) / 2, z1 - 0.1).cyl(m.chrome, 0.014, 1.2, 0, 1.6, 0).cyl(m.chrome, 0.012, 0.35, 0, 2.2, -0.17, H).cyl(m.chrome, 0.11, 0.02, 0, 2.16, -0.34).box(m.chrome, 0.14, 0.05, 0.05, 0, 1.05, -0.02);
      }
    });
  }

  // ------------------------------------------------------------------ pesos livres
  #freeWeights() {
    const { b, m, k } = this;
    b.span(m.dark, -X, MIRROR.y0 - 0.05, MIRROR.z0 - 0.05, -X + 0.03, MIRROR.y1 + 0.05, MIRROR.z1 + 0.05);
    DUMBBELL_RACKS.forEach((z, n) => {
      k.at(RACK_X, z, H);                              // frente do suporte = +X da sala
      for (const s of [-1, 1]) k.beam(m.frame, [s * 1.1, 0, -0.25], [s * 1.1, 1.05, -0.32], 0.07), k.box(m.frame, 0.07, 0.05, 0.62, s * 1.1, 0.025, -0.05);
      [[0.32, 0.12], [0.66, -0.04], [1.0, -0.2]].forEach(([y, d], tier) => {
        k.box(m.frame, 2.2, 0.03, 0.05, 0, y - 0.02, d - 0.09, 0.3), k.box(m.frame, 2.2, 0.03, 0.05, 0, y - 0.045, d + 0.09, 0.3), k.box(m.yellow, 2.2, 0.045, 0.008, 0, y - 0.05, d + 0.12);
        const count = tier ? 8 : 6;
        for (let i = 0; i < count; i++) dumbbell(k, m, [32 + n * 2, 16 + n * 2, 4 + n * 2][tier] + i, -0.95 + i * 1.9 / (count - 1), y + 0.045, d, H);
      });
      k.shadow(m.ao, -1.12, -0.35, 1.12, 0.26);
    });
    for (const [x, z] of PLATE_TREES) {
      k.at(x, z, x * 0.7).beam(m.frame, [0, 0, 0], [0, 1.25, 0], 0.08).box(m.frame, 0.6, 0.05, 0.08, 0, 0.025, 0).box(m.frame, 0.08, 0.05, 0.6, 0, 0.025, 0).shadow(m.ao, -0.25, -0.25, 0.25, 0.25);
      [[0.35, 1], [0.75, 1], [1.15, 1], [0.35, -1], [0.75, -1], [1.15, -1]].forEach(([y, s], i) => {
        const r = [0.225, 0.2, 0.12, 0.225, 0.165, 0.12][i], mat = [m.plastic, m.yellow, m.grey, m.plastic, m.grey, m.yellow][i];
        k.cyl(m.chrome, 0.02, 0.24, s * 0.15, y, 0, 0, 0, H, 12);
        for (let j = 0; j < 3; j++) k.cyl(mat, r, 0.034, s * (0.075 + j * 0.042), y, 0, 0, 0, H, 24), k.cyl(m.steel, 0.045, 0.037, s * (0.075 + j * 0.042), y, 0, 0, 0, H, 14);
      });
    }
    // kettlebells e bolas perto da calistenia
    for (let i = 0; i < 6; i++) { const x = 6.9 + i * 0.27, r = 0.075 + i * 0.008; k.at(x, -12.5).ball(m.plastic, r, 0, r, 0).torus(i % 2 ? m.yellow : m.grey, 0.05, 0.013, 0, r * 2 + 0.025, 0); }
  }

  /** Espelho de verdade na parede dos pesos: a cena desenhada outra vez, pequena, e só quando ele está à vista. */
  #mirror() {
    const w = MIRROR.z1 - MIRROR.z0, h = MIRROR.y1 - MIRROR.y0, z = (MIRROR.z0 + MIRROR.z1) / 2, y = (MIRROR.y0 + MIRROR.y1) / 2;
    if (this.quality === 'low') {
      const p = new Mesh(new PlaneGeometry(w, h), this.m.mirror);
      p.position.set(-X + 0.07, y, z), p.rotation.y = H, this.scene.add(p);
      return;
    }
    const size = this.quality === 'high' ? 1280 : 896;
    const o = this.mirror = new Reflector(new PlaneGeometry(w, h), { textureWidth: size, textureHeight: Math.round(size * 0.42), clipBias: 0.002, multisample: 2, shader: MIRROR_SHADER });
    // Um alvo comum muda a cor de saída, e o Three.js compilaria uma segunda versão de cada shader do salão no primeiro quadro (3,5 s
    // de tela parada). Marcado assim, o reflexo sai já com o tom e a cor da tela, pelos mesmos shaders, e o vidro só o copia.
    const target = o.getRenderTarget();
    target.isXRRenderTarget = true, target.texture.colorSpace = this.renderer.outputColorSpace;
    o.position.set(-X + 0.07, y, z), o.rotation.y = H;
    o.camera.layers.enable(RENDER_LAYERS.VEHICLE);
    this.reflect = o.onBeforeRender;                   // (o jogo desenha a cena em três passadas: o espelho é refeito uma vez, antes delas)
    o.onBeforeRender = () => {};
    this.scene.add(o);
  }

  /** Antes de desenhar o quadro: atualiza o espelho se a câmera pode vê-lo. */
  beforeRender(camera) {
    const o = this.mirror;
    if (!o) return;
    const p = camera.position;
    if (p.x < LOCKERS.x1 && p.z > LOCKERS.z0 && p.y < LOCKERS.ceiling) return;     // no vestiário há parede no meio
    VIEW.setFromProjectionMatrix(PROJ.multiplyMatrices(camera.projectionMatrix, PROJ.copy(camera.matrixWorld).invert()));
    if (!VIEW.intersectsBox(MIRROR_BOX)) return;
    const every = p.x > 0 ? 4 : p.x > -9 ? 2 : 1;                                  // de longe ele é refeito menos vezes
    if (this.tick++ % every && this.drawn) return;
    this.drawn = true;
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = true;
    this.scene.updateMatrixWorld();
    this.reflect.call(o, this.renderer, this.scene, camera);
    this.renderer.autoClear = auto;
  }

  #staff() {
    const c = this.staff = new Character(Appearance.fromSeed('ferro-e-giz', { shirt: 0xffc400, pants: 0x1b1e20, shoes: 0xe9e6dd, longSleeves: false, shorts: false }), { npc: true });
    c.standIn(this.scene, RECEPTION.x, RECEPTION.z, RECEPTION.h);
    c.setIdleClip('talk');
  }

  // ------------------------------------------------------------------ conteúdo
  /** Nome da unidade na parede da recepção. */
  setUnit(city) {
    if (this.city === city) return;
    this.city = city;
    this.unit.draw((g, w, h) => {
      g.fillStyle = BRAND.ferro, g.fillRect(0, 0, w, h);
      drawBrand(g, w / 2, h * 0.4, 150);
      g.fillStyle = BRAND.placa;
      for (let i = 0; i < 13; i++) g.save(), g.translate(130 + i * 60, h * 0.6), g.transform(1, 0, -0.35, 1, 0, 0), g.fillRect(0, 0, 44, 10), g.restore();
      g.fillStyle = BRAND.giz, g.font = `700 62px ${FONT}`, g.textAlign = 'center', g.textBaseline = 'middle', g.fillText(('Unidade ' + city).toUpperCase(), w / 2, h * 0.78, w - 80);
    });
  }

  /** Placar da parede: { title, rows: [[posição, nome, valor, destaque]], right: { title, rows } }. */
  setBoard(data) {
    const key = JSON.stringify(data);
    if (key === this.boardKey) return;
    this.boardKey = key;
    for (const board of this.boards) board.draw((g, w, h) => {
      g.fillStyle = '#0c0e0f', g.fillRect(0, 0, w, h);
      g.fillStyle = BRAND.placa, g.fillRect(0, 0, w, 62);
      g.fillStyle = '#14130f', g.font = `800 44px ${FONT}`, g.textBaseline = 'middle', g.textAlign = 'left', g.fillText(data.left.title.toUpperCase(), 28, 33, w / 2 - 50), g.fillText(data.right.title.toUpperCase(), w / 2 + 28, 33, w / 2 - 50);
      g.fillStyle = '#2a2f32', g.fillRect(w / 2 - 1, 78, 2, h - 94);
      for (const [i, side] of [data.left, data.right].entries()) {
        const x = i * w / 2;
        if (!side.rows.length) g.textAlign = 'left', g.fillStyle = '#7f8786', g.font = `600 34px ${FONT}`, g.fillText(side.empty || 'Ninguém ainda. A barra está livre.', x + 28, h / 2 + 20, w / 2 - 56);
        side.rows.slice(0, 5).forEach(([place, name, value, on], n) => {
          const y = 98 + n * 54;
          if (on) g.fillStyle = 'rgba(255,196,0,.16)', g.fillRect(x + 14, y - 25, w / 2 - 28, 50);
          g.textAlign = 'left', g.font = `800 38px ${FONT}`, g.fillStyle = n === 0 ? BRAND.placa : '#7f8786', g.fillText(String(place), x + 30, y);
          g.fillStyle = BRAND.giz, g.fillText(String(name), x + 92, y, w / 2 - 260), g.textAlign = 'right', g.fillStyle = n === 0 ? BRAND.placa : BRAND.giz, g.fillText(String(value), x + w / 2 - 30, y);
        });
      }
    });
  }

  // ------------------------------------------------------------------ câmera
  /** Câmera de fora: não atravessa paredes nem o teto (mais baixo nos vestiários). */
  constrainCamera(camera, eye) {
    const p = camera.position, dx = p.x - eye.x, dz = p.z - eye.z;
    if (Math.hypot(dx, dz) < 0.4) return;
    let t = 1;
    for (const w of WALLS) t = Math.min(t, segmentHit(eye.x, eye.z, dx, dz, w[0] - 0.2, w[1] - 0.2, w[2] + 0.2, w[3] + 0.2));
    if (t < 1) p.x = eye.x + dx * Math.max(0, t - 0.04), p.z = eye.z + dz * Math.max(0, t - 0.04);
    p.x = Math.max(-X + 0.25, Math.min(X - 0.25, p.x)), p.z = Math.max(-Z + 0.25, Math.min(Z - 0.25, p.z));
    const low = p.x < LOCKERS.x1 && p.z > LOCKERS.z0 ? LOCKERS.ceiling : 4.5;
    p.y = Math.max(0.25, Math.min(low - 0.25, p.y));
    camera.updateMatrixWorld();
  }

  dispose() {
    this.staff?.dispose();
    this.mirror?.dispose();
    const materials = new Set(Object.values(this.m || {}));
    this.scene.traverse(o => {
      o.geometry?.dispose();
      if (o.isLight) o.shadow?.dispose?.();
      for (const m of [].concat(o.material || [])) materials.add(m);
    });
    for (const m of materials) {
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
    this.scene.environment?.dispose();
    this.scene.clear();
  }
}

/** Fração (0..1) do segmento até entrar na caixa; 1 se não cruza. */
function segmentHit(x, z, dx, dz, x0, z0, x1, z1) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x, dx, x0, x1], [z, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return 1; continue; }
    let a = (lo - p) / d, c = (hi - p) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a), t1 = Math.min(t1, c);
    if (t0 > t1) return 1;
  }
  return t0 > 0 ? t0 : 1;
}

/** Nome do exercício numa estação (para a interface). */
export const stationLabel = s => EXERCISES[s.ex].name;
