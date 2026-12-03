import {
  Scene, Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, ConeGeometry,
  HemisphereLight, AmbientLight, PointLight, MeshStandardMaterial, MeshBasicMaterial, DoubleSide, Color,
} from 'three';
import { MeshBatcher, canvasTexture, noise, freezeTree } from '../club/ClubGeometry.js';
import { mulberry32 } from '../club/ClubLayout.js';
import { acquireResidenceMaterials, releaseResidenceMaterials, windowViewMaterials, windowViewPlane } from './ResidenceMaterials.js';
import { pushOutOfLocalRect } from './ResidenceLayout.js';
import { FACES, OUT, wallPlane, wallHoles, wallBox, wallPanel, floor, ceiling, tiledBox, segmentHit } from './ResidenceInteriorGeometry.js';
import {
  APARTMENT as A, APARTMENT_FURNITURE as F, APARTMENT_CIRCLES, APARTMENT_DOOR_LEAVES as LEAVES, apartmentWalls,
} from './ResidenceInteriorLayout.js';

const PI = Math.PI, HALF = PI / 2;
const H = A.height, W = A.width, D = A.depth, T = A.wall;
const BODY_R = 0.32;
const DOOR_H = 2.1;

/** Janelas: parede, vão e tipo (veneziana de correr na frente, de correr na cozinha, basculantes). */
const WINDOWS = [
  { face: 'nz', c: D, a0: A.windows.living.x0, a1: A.windows.living.x1, y0: 0.95, y1: 2.25, kind: 'veneziana' },
  { face: 'nz', c: D, a0: A.windows.bedroom.x0, a1: A.windows.bedroom.x1, y0: 0.95, y1: 2.25, kind: 'veneziana' },
  { face: 'pz', c: 0, a0: A.windows.kitchen.x0, a1: A.windows.kitchen.x1, y0: 1.1, y1: 2.0, kind: 'correr' },
  { face: 'px', c: 0, a0: A.windows.service.z0, a1: A.windows.service.z1, y0: 1.2, y1: 2.0, kind: 'basculante' },
  { face: 'nx', c: W, a0: A.windows.bath.z0, a1: A.windows.bath.z1, y0: 1.6, y1: 2.1, kind: 'basculante' },
];
const holesOf = (face, c) => WINDOWS.filter(w => w.face === face && w.c === c).map(w => [w.a0, w.a1, w.y0, w.y1]);

/** Divisórias [x0, z0, x1, z1, y0] (y0 > 0: verga sobre um vão de porta). */
const P = A.partition;
const PARTITIONS = [
  [1.6, 0, 1.6 + P, A.serviceDoor.z0], [1.6, A.serviceDoor.z1, 1.6 + P, 3.4], [1.6, A.serviceDoor.z0, 1.6 + P, A.serviceDoor.z1, DOOR_H],
  [0, 3.4, 1.6 + P, 3.4 + P],
  [4.3, 0, 4.3 + P, 3.4],
  [5.42, 0, 5.42 + P, A.bathDoor.z0], [5.42, A.bathDoor.z1, 5.42 + P, A.bedroomDoor.z0], [5.42, A.bedroomDoor.z1, 5.42 + P, D],
  [5.42, A.bathDoor.z0, 5.42 + P, A.bathDoor.z1, DOOR_H], [5.42, A.bedroomDoor.z0, 5.42 + P, A.bedroomDoor.z1, DOOR_H],
  [5.42 + P, 2.5, W, 2.5 + P],
];

/** Tudo em que o jogador esbarra: paredes, móveis e as folhas das portas abertas. */
const SOLIDS = [...apartmentWalls(), ...Object.values(F), ...Object.values(LEAVES)];
const WALLS = apartmentWalls();

/**
 * Apartamento 4, a casa do protagonista: um apartamento simples de prédio antigo (planta em
 * ResidenceInteriorLayout). Sala com sofá, rack e TV (com a tela de título do jogo), mesa de centro,
 * estante e janela de veneziana; cozinha com geladeira, pia com armário e granito, fogão de quatro
 * bocas, depurador, mesa com duas cadeiras e balcão americano; área de serviço com tanque, máquina de
 * lavar, varal de teto e o botijão; banheiro de azulejo com box de vidro, chuveiro elétrico, vaso, pia
 * com gabinete e espelho; quarto com cama de casal, criados-mudos, guarda-roupa, ventilador de teto e a
 * escrivaninha de quem gosta de carro e computador (monitor, PC, volante e pedais de simulador,
 * pôsteres de drift e miniaturas na prateleira). Nada de luxo.
 */
export class PlayerApartment4 {
  constructor(renderer) {
    this.scene = new Scene();
    this.scene.name = 'Residência: apartamento 4';
    this.scene.background = null;
    this.shared = acquireResidenceMaterials(renderer);
    this.scene.environment = this.shared.environment;
    this.scene.environmentIntensity = 0.4;
    this.m = this.shared.m;
    this.own = [];
    this.night = null;
    this.rand = mulberry32(44);
    this.k = this.#materials();
    this.views = windowViewMaterials();
    this.own.push(this.views.day, this.views.night);
    this.viewMeshes = [];
    this.#lights();
    const b = new MeshBatcher(), glow = new MeshBatcher();
    this.#shell(b);
    for (const w of WINDOWS) this.#window(b, glow, w);
    this.#doors(b);
    this.#living(b, glow);
    this.#kitchen(b, glow);
    this.#service(b);
    this.#bath(b);
    this.#bedroom(b, glow);
    this.#lamps(glow);
    b.build(this.scene, () => ({ receiveShadow: false }));
    glow.build(this.scene, () => ({ receiveShadow: false }));
    this.fan = this.#fan(6.97, 5.25);
    freezeTree(this.scene, new Set([this.fan]));
    this.map = {
      surfaceHeight: () => 0,
      isOutside: () => false,
      forEachObstacleNear: (x, z, fn) => {
        for (const c of APARTMENT_CIRCLES) if (Math.abs(c[0] - x) < 2 && Math.abs(c[1] - z) < 2) fn(c);
      },
      collideBody: body => collide(body),
    };
  }

  setPlayer(body) {
    this.body = body;
  }

  setNight(night) {
    if (night === this.night) return;
    this.night = night;
    this.hemi.intensity = night ? 0.3 : 0.75;
    this.hemi.color.setHex(night ? 0xbfcbff : 0xfff4e6);
    for (const l of this.lamps) l.intensity = night ? 7 : 2.2;
    for (const l of this.daylights) l.intensity = night ? 0 : 9;
    for (const v of this.viewMeshes) v.material = night ? this.views.night : this.views.day;
    this.k.frosted.color.setHex(night ? 0x2a3550 : 0xffffff);
    this.k.bulb.emissiveIntensity = night ? 2.4 : 0.9;
    this.k.shade.emissiveIntensity = night ? 1.6 : 0;
  }

  update(dt) {
    this.fan.rotation.y += dt * 3.2;
  }

  /** Câmera em 3ª pessoa: não atravessa paredes nem o teto. Em 1ª pessoa não mexe em nada. */
  constrainCamera(camera, eye) {
    const p = camera.position, dx = p.x - eye.x, dz = p.z - eye.z, len = Math.hypot(dx, dz);
    if (len < 0.4) return;
    let t = 1;
    for (const w of WALLS) t = Math.min(t, segmentHit(eye.x, eye.z, dx, dz, w[0] - 0.15, w[1] - 0.15, w[2] + 0.15, w[3] + 0.15));
    if (t < 1) p.x = eye.x + dx * Math.max(0, t - 0.04), p.z = eye.z + dz * Math.max(0, t - 0.04);
    p.x = Math.max(0.15, Math.min(W - 0.15, p.x));
    p.z = Math.max(0.15, Math.min(D - 0.15, p.z));
    p.y = Math.max(0.4, Math.min(H - 0.2, p.y));
    camera.updateMatrixWorld();
  }

  dispose() {
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    const shared = new Set(Object.values(this.m).flatMap(m => Object.values(m).filter(v => v?.isTexture)));
    for (const m of this.own) {
      for (const v of Object.values(m)) if (v?.isTexture && !shared.has(v)) v.dispose();
      m.dispose();
    }
    this.scene.clear();
    releaseResidenceMaterials();
  }

  // ------------------------------------------------------------------ materiais
  #materials() {
    const own = mat => (this.own.push(mat), mat);
    const std = (color, extra = {}) => own(new MeshStandardMaterial({ color, roughness: 0.7, ...extra }));
    const rand = this.rand;
    const paint = base => canvasTexture(256, 256, (g, w, h) => noise(g, w, h, base, 4000, 0.022, 2));
    const fabric = base => canvasTexture(128, 128, (g, w, h) => {
      noise(g, w, h, base, 2600, 0.07, 1);
      g.fillStyle = 'rgba(0,0,0,0.05)';
      for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
    });
    const granite = canvasTexture(256, 256, (g, w, h) => {      // granito escuro salpicado (pia, peitoris)
      g.fillStyle = '#2c2b2d', g.fillRect(0, 0, w, h);
      for (let k = 0; k < 2600; k++) {
        const c = rand();
        g.fillStyle = c < 0.45 ? `rgba(205,205,210,${0.3 + rand() * 0.5})` : c < 0.8 ? 'rgba(125,112,100,0.6)' : 'rgba(8,8,8,0.8)';
        g.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 3);
      }
    });
    const bathFloor = canvasTexture(256, 256, (g, w, h) => {     // piso do banheiro: pastilhas cinza 10 × 10
      const n = 8, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const k = rand() * 16 - 8;
        g.fillStyle = `rgb(${168 + k | 0},${172 + k | 0},${174 + k | 0})`, g.fillRect(i * s, j * s, s, s);
      }
      g.strokeStyle = '#e4e4e0', g.lineWidth = 2;
      for (let k = 0; k <= n; k++) g.beginPath(), g.moveTo(0, k * s), g.lineTo(w, k * s), g.moveTo(k * s, 0), g.lineTo(k * s, h), g.stroke();
    });
    const laminate = canvasTexture(256, 512, (g, w, h) => {      // piso laminado do quarto
      const tones = ['#a77b52', '#b3875c', '#9c7049', '#b98f66', '#a07450'];
      for (let x = 0; x < w; x += 32) {
        let y = -rand() * 200;
        while (y < h) {
          const len = 140 + rand() * 120;
          g.fillStyle = tones[Math.floor(rand() * tones.length)], g.fillRect(x, y, 32, len);
          g.strokeStyle = 'rgba(70,40,20,0.18)';
          for (let k = 0; k < 6; k++) g.beginPath(), g.moveTo(x + 3 + rand() * 26, y), g.lineTo(x + 3 + rand() * 26, y + len), g.stroke();
          g.fillStyle = 'rgba(40,20,10,0.5)', g.fillRect(x, y, 32, 1.5);
          y += len;
        }
        g.fillStyle = 'rgba(40,20,10,0.5)', g.fillRect(x, 0, 1.5, h);
      }
    }, { anisotropy: 8 });
    const blanket = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#28364c', 3000, 0.05, 2);
      g.fillStyle = 'rgba(190,198,210,0.55)';
      for (let y = 30; y < h; y += 64) g.fillRect(0, y, w, 10), g.fillRect(0, y + 16, w, 3);
    });
    const rug = canvasTexture(256, 256, (g, w, h) => {
      noise(g, w, h, '#b9ab93', 3000, 0.06, 2);
      g.strokeStyle = '#6d5a44', g.lineWidth = 10, g.strokeRect(14, 14, w - 28, h - 28);
      g.strokeStyle = '#8e7a60', g.lineWidth = 3, g.strokeRect(34, 34, w - 68, h - 68);
    }, { wrap: false });
    const louver = canvasTexture(128, 256, (g, w, h) => {        // folha de veneziana (palhetas brancas)
      g.fillStyle = '#f3f2ee', g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 10) {
        const grad = g.createLinearGradient(0, y, 0, y + 10);
        grad.addColorStop(0, '#ffffff'), grad.addColorStop(0.7, '#dedcd5'), grad.addColorStop(1, '#a9a69d');
        g.fillStyle = grad, g.fillRect(0, y, w, 10);
      }
    });
    const curtain = canvasTexture(256, 64, (g, w, h) => {
      for (let x = 0; x < w; x++) {
        const k = 0.82 + 0.18 * Math.sin(x / w * PI * 10);
        g.fillStyle = `rgb(${226 * k | 0},${214 * k | 0},${190 * k | 0})`, g.fillRect(x, 0, 1, h);
      }
    });
    const blackout = canvasTexture(256, 64, (g, w, h) => {
      for (let x = 0; x < w; x++) {
        const k = 0.75 + 0.25 * Math.sin(x / w * PI * 8);
        g.fillStyle = `rgb(${66 * k | 0},${70 * k | 0},${78 * k | 0})`, g.fillRect(x, 0, 1, h);
      }
    });
    const tv = this.#tvScreen(), monitor = this.#monitorScreen();
    const posters = [this.#posterDrift(), this.#posterTrack(), this.#posterTurbo()];
    const painting = canvasTexture(256, 160, (g, w, h) => {
      g.fillStyle = '#efe6d6', g.fillRect(0, 0, w, h);
      for (const [c, x, y, r] of [['#c96f3b', 70, 90, 55], ['#2f5d73', 150, 70, 48], ['#d9b44a', 205, 115, 32], ['#7a8f6a', 110, 125, 26]]) {
        g.fillStyle = c, g.globalAlpha = 0.85, g.beginPath(), g.arc(x, y, r, 0, 7), g.fill();
      }
      g.globalAlpha = 1, g.strokeStyle = '#2b2b2b', g.lineWidth = 3;
      g.beginPath(), g.moveTo(20, 140), g.bezierCurveTo(90, 40, 160, 160, 240, 30), g.stroke();
    }, { wrap: false });
    const screen = map => std(0x000000, { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.85, roughness: 0.2 });
    return {
      fabric: std(0xffffff, { map: fabric('#6d655c'), roughness: 0.95 }),
      cushion: std(0xffffff, { map: fabric('#857a6c'), roughness: 0.95 }),
      pillow: std(0xffffff, { map: fabric('#b25a35'), roughness: 0.95 }),
      mdf: std(0x9c7a5c, { map: this.m.lightWood.map, roughness: 0.55 }),
      whiteMdf: std(0xf0efe9, { roughness: 0.45 }),
      black: std(0x1b1c1f, { roughness: 0.55 }),
      enamel: std(0xf3f3f0, { roughness: 0.22, envMapIntensity: 0.9 }),
      granite: std(0xffffff, { map: granite, roughness: 0.25 }),
      glass: own(new MeshStandardMaterial({ color: 0xcfe0e8, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false })),
      darkGlass: std(0x101214, { roughness: 0.08, metalness: 0.3 }),
      mirror: std(0xdfe6ea, { roughness: 0.08, metalness: 0.85, envMapIntensity: 2.2, emissive: 0x4a5258 }),
      bathFloor: std(0xffffff, { map: bathFloor, roughness: 0.35 }),
      laminate: std(0xffffff, { map: laminate, roughness: 0.55 }),
      bedroomPaint: std(0xffffff, { map: paint('#d6dce1'), roughness: 0.92 }),
      accent: std(0xffffff, { map: paint('#474c53'), roughness: 0.9 }),
      blanket: std(0xffffff, { map: blanket, roughness: 0.95 }),
      sheet: std(0xeceae4, { roughness: 0.95 }),
      rug: std(0xffffff, { map: rug, roughness: 1 }),
      louver: std(0xffffff, { map: louver, roughness: 0.6 }),
      curtain: std(0xffffff, { map: curtain, roughness: 1, side: DoubleSide }),
      blackout: std(0xffffff, { map: blackout, roughness: 1, side: DoubleSide }),
      frosted: own(new MeshBasicMaterial({ map: this.m.daylight.map, color: 0xffffff })),
      tv: screen(tv),
      monitor: screen(monitor),
      posters: posters.map(map => std(0xffffff, { map, roughness: 0.6 })),
      painting: std(0xffffff, { map: painting, roughness: 0.6 }),
      red: std(0xb3141b, { roughness: 0.4 }),
      yellow: std(0xe0b21c, { roughness: 0.35 }),
      blue: std(0x1f4fa0, { roughness: 0.35 }),
      green: std(0x2f7a3a, { roughness: 0.5 }),
      orange: std(0xd9662a, { roughness: 0.5 }),
      grey: std(0x8d9095, { roughness: 0.5 }),
      basin: std(0xb9bec2, { roughness: 0.2, metalness: 0.8 }),
      gas: std(0x2f5f9e, { roughness: 0.45, metalness: 0.3 }),
      towel: std(0x2f6f8f, { roughness: 1 }),
      rgb: own(new MeshBasicMaterial({ color: new Color(0x31e0ff).multiplyScalar(1.6) })),
      led: own(new MeshBasicMaterial({ color: new Color(0x6cff7a).multiplyScalar(1.4) })),
      bulb: std(0xffffff, { emissive: 0xfff1d6, emissiveIntensity: 0.9 }),
      shade: std(0xf4e9d4, { emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.9, side: DoubleSide }),
    };
  }

  // ------------------------------------------------------------------ luz
  #lights() {
    this.hemi = new HemisphereLight(0xfff4e6, 0x8a7560, 0.75);
    this.scene.add(this.hemi, new AmbientLight(0xffffff, 0.1));
    const point = (color, x, y, z, distance) => {
      const l = new PointLight(color, 1, distance, 1.6);
      l.position.set(x, y, z);
      this.scene.add(l);
      return l;
    };
    this.lamps = [[2.7, 2.4, 5.7], [3.0, 2.4, 1.6], [4.92, 2.4, 1.7], [6.9, 2.4, 1.25], [6.97, 2.05, 5.25], [0.8, 2.4, 1.6]]
      .map(([x, y, z]) => point(0xffe2bc, x, y, z, 7));
    this.daylights = [[2.6, 1.7, 7.2], [7.15, 1.7, 7.2], [3.05, 1.6, 0.6]].map(([x, y, z]) => point(0xe6efff, x, y, z, 6.5));
  }

  // ------------------------------------------------------------------ pisos, forro e paredes
  #shell(b) {
    const m = this.m, k = this.k;
    floor(b, m.floor, 0, 0, 5.54, D, 0);
    floor(b, k.bathFloor, 5.54, 0, W, 2.5, 0, 0.8);
    floor(b, k.laminate, 5.54, 2.62, W, D, 0, 1.6);
    ceiling(b, m.ceiling, 0, 0, W, D, H);
    // paredes externas (as faces de dentro), com os vãos das janelas
    wallHoles(b, m.white, 'pz', 0, 0, W, 0, H, holesOf('pz', 0));
    wallHoles(b, m.white, 'nz', D, 0, W, 0, H, holesOf('nz', D));
    wallHoles(b, m.white, 'px', 0, 0, D, 0, H, holesOf('px', 0));
    wallHoles(b, m.white, 'nx', W, 0, D, 0, H, holesOf('nx', W));
    for (const [x0, z0, x1, z1, y0 = 0] of PARTITIONS) b.add(m.white, tiledBox(x1 - x0, H - y0, z1 - z0, 2), (x0 + x1) / 2, (y0 + H) / 2, (z0 + z1) / 2);
    // quarto: pintura cinza-azulada e a parede escura dos pôsteres
    const e = 0.003, tile = [0.9, 0.8];
    wallHoles(b, k.bedroomPaint, 'nz', D - e, 5.54, W, 0, H, holesOf('nz', D).filter(h => h[0] > 5.54));
    wallPlane(b, k.bedroomPaint, 'nx', W - e, 2.62, D, 0, H);
    wallPlane(b, k.bedroomPaint, 'pz', 2.62 + e, 5.54, W, 0, H);
    wallPlane(b, k.accent, 'px', 5.54 + e, A.bedroomDoor.z1, D, 0, H);
    wallPlane(b, k.accent, 'px', 5.54 + e, 2.62, A.bedroomDoor.z1, DOOR_H, H);
    wallPlane(b, k.accent, 'px', 5.54 + e, 2.62, A.bedroomDoor.z0, 0, DOOR_H);
    // banheiro: azulejo até 2,1 m
    wallPlane(b, m.wallTile, 'pz', e, 5.54, W, 0, 2.1, tile);
    wallHoles(b, m.wallTile, 'nx', W - e, 0, 2.5, 0, 2.1, holesOf('nx', W), tile);
    wallPlane(b, m.wallTile, 'nz', 2.5 - e, 5.54, W, 0, 2.1, tile);
    wallPlane(b, m.wallTile, 'px', 5.54 + e, 0, A.bathDoor.z0, 0, 2.1, tile);
    wallPlane(b, m.wallTile, 'px', 5.54 + e, A.bathDoor.z1, 2.5, 0, 2.1, tile);
    // cozinha: azulejo até 1,6 m
    wallHoles(b, m.wallTile, 'pz', e, 1.72, 4.3, 0, 1.6, holesOf('pz', 0), tile);
    wallPlane(b, m.wallTile, 'px', 1.72 + e, 0, A.serviceDoor.z0, 0, 1.6, tile);
    wallPlane(b, m.wallTile, 'nx', 4.3 - e, 0, 3.4, 0, 1.6, tile);
    // área de serviço: azulejo até 1,5 m
    wallPlane(b, m.wallTile, 'pz', e, 0, 1.6, 0, 1.5, tile);
    wallHoles(b, m.wallTile, 'px', e, 0, 3.4, 0, 1.5, holesOf('px', 0), tile);
    wallPlane(b, m.wallTile, 'nx', 1.6 - e, 0, A.serviceDoor.z0, 0, 1.5, tile);
    wallPlane(b, m.wallTile, 'nx', 1.6 - e, A.serviceDoor.z1, 3.4, 0, 1.5, tile);
    wallPlane(b, m.wallTile, 'nz', 3.4 - e, 0, 1.6, 0, 1.5, tile);
    // rodapés: cerâmica na sala e no hall, branco no quarto
    const skirt = (mat, face, c, a0, a1) => wallBox(b, mat, face, c, a0, a1, 0, 0.07, -0.012, 0);
    skirt(m.step, 'px', 0, 3.52, D);
    skirt(m.step, 'nz', D, 0, 5.42);
    skirt(m.step, 'nx', 5.42, 3.5, D);
    skirt(m.step, 'pz', 3.52, 0, 1.72);
    skirt(m.step, 'px', 4.42, 0, 3.4);
    skirt(m.step, 'nx', 5.42, 0, A.bathDoor.z0);
    skirt(m.step, 'pz', 0, 4.42, A.entry.x0), skirt(m.step, 'pz', 0, A.entry.x1, 5.42);
    skirt(k.whiteMdf, 'nx', W, 2.62, D);
    skirt(k.whiteMdf, 'nz', D, 5.54, W);
    skirt(k.whiteMdf, 'px', 5.54, A.bedroomDoor.z1, D);
    // guarnições das portas internas (as duas faces da divisória)
    for (const [x, z0, z1] of [[1.6, A.serviceDoor.z0, A.serviceDoor.z1], [5.42, A.bathDoor.z0, A.bathDoor.z1], [5.42, A.bedroomDoor.z0, A.bedroomDoor.z1]]) {
      for (const [xa, xb] of [[x - 0.012, x], [x + P, x + P + 0.012]]) {
        b.span(k.whiteMdf, xa, 0, z0 - 0.06, xb, DOOR_H + 0.06, z0);
        b.span(k.whiteMdf, xa, 0, z1, xb, DOOR_H + 0.06, z1 + 0.06);
        b.span(k.whiteMdf, xa, DOOR_H, z0, xb, DOOR_H + 0.06, z1);
      }
    }
  }

  /** Janela: requadro, peitoril de granito, caixilho branco, vidros, a folha de veneziana e a paisagem lá fora. */
  #window(b, glow, w) {
    const { face, c, a0, a1, y0, y1, kind } = w, m = this.m, k = this.k, mid = (a0 + a1) / 2;
    const box = (mat, aa, ab, ya, yb, o0, o1) => wallBox(b, mat, face, c, aa, ab, ya, yb, o0, o1);
    box(m.white, a0 - 0.03, a0, y0, y1, 0, T);
    box(m.white, a1, a1 + 0.03, y0, y1, 0, T);
    box(m.white, a0, a1, y1, y1 + 0.03, 0, T);
    box(k.granite, a0 - 0.04, a1 + 0.04, y0 - 0.03, y0, -0.035, T);
    const fo = 0.07, ft = 0.04;
    box(m.frame, a0, a1, y0, y0 + 0.045, fo, fo + ft);
    box(m.frame, a0, a1, y1 - 0.045, y1, fo, fo + ft);
    box(m.frame, a0, a0 + 0.045, y0, y1, fo, fo + ft);
    box(m.frame, a1 - 0.045, a1, y0, y1, fo, fo + ft);
    if (kind === 'basculante') {                     // vitrô basculante de vidro canelado
      wallPanel(glow, k.frosted, face, c, mid, (y0 + y1) / 2, fo + 0.02, a1 - a0, y1 - y0);
      for (let y = y0 + 0.17; y < y1 - 0.08; y += 0.17) box(m.frame, a0, a1, y - 0.012, y + 0.012, fo - 0.01, fo + ft);
      return;
    }
    box(m.frame, mid - 0.025, mid + 0.025, y0, y1, fo - 0.012, fo + ft + 0.012);    // encontro das folhas de correr
    wallPanel(b, k.glass, face, c, mid, (y0 + y1) / 2, fo + 0.015, a1 - a0 - 0.08, y1 - y0 - 0.08);
    if (kind === 'veneziana') {                      // a folha de veneziana corrida sobre metade do vão
      wallPanel(b, k.louver, face, c, (a0 + mid) / 2, (y0 + y1) / 2, fo + ft + 0.02, mid - a0 - 0.02, y1 - y0 - 0.06);
    }
    const [x, z] = OUT[face](c, mid, 1.6);
    const view = windowViewPlane(this.views.day, a1 - a0 + 3.2, 3.4, x, (y0 + y1) / 2 + 0.2, z, FACES[face].ry);
    this.scene.add(view);
    this.viewMeshes.push(view);
  }

  // ------------------------------------------------------------------ portas
  #doors(b) {
    const m = this.m, k = this.k, E = A.entry;
    // entrada: madeira escura, fechada (sai-se pelo SAIR), com olho mágico, maçaneta e chave na fechadura
    b.span(m.doorWood, E.x0, 0, 0, E.x1, DOOR_H, 0.035);
    for (const [x0, x1, y0, y1] of [[E.x0 - 0.07, E.x0, 0, DOOR_H + 0.07], [E.x1, E.x1 + 0.07, 0, DOOR_H + 0.07], [E.x0 - 0.07, E.x1 + 0.07, DOOR_H, DOOR_H + 0.07]]) b.span(m.frameWood, x0, y0, 0, x1, y1, 0.05);
    b.span(m.brass, E.x0 + 0.06, 0.95, 0.035, E.x0 + 0.12, 1.17, 0.045);
    b.span(m.brass, E.x0 + 0.08, 1.07, 0.045, E.x0 + 0.2, 1.1, 0.085);
    b.span(m.steel, E.x0 + 0.085, 1.2, 0.035, E.x0 + 0.095, 1.26, 0.07);
    b.add(m.brass, new CylinderGeometry(0.015, 0.015, 0.03, 10), (E.x0 + E.x1) / 2, 1.55, 0.05, HALF, 0, 0);
    b.span(m.mat, E.x0 + 0.08, 0, 0.1, E.x1 - 0.08, 0.012, 0.62);
    // porta-chaves com a chave do carro (no hall, ao lado da porta)
    b.span(m.lightWood, 4.42, 1.38, 0.42, 4.44, 1.56, 0.82);
    for (const z of [0.5, 0.62, 0.74]) b.span(m.steel, 4.44, 1.42, z - 0.006, 4.47, 1.435, z + 0.006);
    b.span(k.black, 4.445, 1.27, 0.585, 4.465, 1.34, 0.655);
    b.add(m.steel, new TorusGeometry(0.016, 0.003, 6, 12), 4.455, 1.4, 0.62, 0, HALF, 0);
    // interruptores
    for (const [x0, x1, z0, z1] of [[4.42, 4.432, 0.95, 1.03], [5.408, 5.42, 3.6, 3.68], [5.54, 5.552, 3.6, 3.68], [1.72, 1.732, 2.12, 2.2], [5.54, 5.552, 1.22, 1.3]]) b.span(m.frame, x0, 1.1, z0, x1, 1.2, z1);
    // folhas abertas das portas internas (madeira clara), com maçanetas
    for (const [x0, z0, x1, z1] of Object.values(LEAVES)) {
      b.span(m.lightWood, x0, 0.01, z0, x1, DOOR_H - 0.01, z1);
      const along = x1 - x0 > z1 - z0, hx = along ? (x0 < 1 ? x0 + 0.07 : x1 - 0.07) : (x0 + x1) / 2, hz = (z0 + z1) / 2;
      b.span(m.steel, hx - 0.012, 0.98, hz - 0.05, hx + 0.012, 1.02, hz + 0.05);
    }
  }

  // ------------------------------------------------------------------ sala
  #living(b, glow) {
    const m = this.m, k = this.k;
    // sofá de três lugares, encostado na parede da esquerda
    const [sx0, sz0, sx1, sz1] = F.sofa;
    b.span(k.fabric, sx0 + 0.03, 0.1, sz0, sx1, 0.42, sz1);
    b.span(k.fabric, sx0, 0.42, sz0, sx0 + 0.25, 0.92, sz1);
    b.span(k.fabric, sx0, 0.42, sz0, sx1, 0.64, sz0 + 0.2), b.span(k.fabric, sx0, 0.42, sz1 - 0.2, sx1, 0.64, sz1);
    for (let i = 0; i < 3; i++) {
      const z = sz0 + 0.21 + i * 0.6;
      b.span(k.cushion, sx0 + 0.26, 0.42, z, sx1 - 0.02, 0.53, z + 0.58);
      b.add(k.cushion, new BoxGeometry(0.16, 0.42, 0.56), sx0 + 0.36, 0.73, z + 0.29, 0, 0, -0.12);
    }
    b.add(k.pillow, new BoxGeometry(0.12, 0.36, 0.36), sx0 + 0.48, 0.7, sz0 + 0.45, 0.2, 0, -0.25);
    for (const z of [sz0 + 0.05, sz1 - 0.08]) for (const x of [sx0 + 0.08, sx1 - 0.08]) b.span(k.black, x - 0.025, 0, z - 0.025, x + 0.025, 0.1, z + 0.025);
    // quadro sobre o sofá
    b.span(k.black, 0, 1.28, 5.1, 0.03, 1.98, 6.3);
    wallPanel(b, k.painting, 'px', 0, 5.7, 1.63, -0.032, 1.12, 0.62);
    // tapete e mesa de centro (controle do videogame, revista, caneca)
    b.span(k.rug, 1.15, 0, 4.75, 3.0, 0.008, 6.65);
    const [cx0, cz0, cx1, cz1] = F.coffeeTable;
    b.span(k.mdf, cx0, 0.36, cz0, cx1, 0.4, cz1);
    b.span(k.mdf, cx0 + 0.04, 0.08, cz0 + 0.04, cx1 - 0.04, 0.1, cz1 - 0.04);
    for (const [x, z] of [[cx0 + 0.04, cz0 + 0.04], [cx1 - 0.04, cz0 + 0.04], [cx0 + 0.04, cz1 - 0.04], [cx1 - 0.04, cz1 - 0.04]]) b.span(k.black, x - 0.02, 0, z - 0.02, x + 0.02, 0.36, z + 0.02);
    this.#gamepad(b, 1.78, 0.4, 5.5);
    b.add(k.red, new BoxGeometry(0.21, 0.008, 0.28), 1.82, 0.404, 5.9, 0, 0.3, 0);
    b.add(k.enamel, new CylinderGeometry(0.04, 0.035, 0.09, 12), 1.62, 0.445, 6.0);
    // rack com TV na parede, videogame e soundbar
    const [rx0, rz0, rx1, rz1] = F.rack;
    b.span(k.mdf, rx0, 0.1, rz0, rx1, 0.52, rz1);
    b.span(k.black, rx0 + 0.04, 0, rz0 + 0.05, rx1 - 0.04, 0.1, rz1 - 0.05);
    for (const z of [rz0 + 0.6, rz1 - 0.6]) b.span(k.black, rx0 - 0.002, 0.12, z - 0.004, rx0, 0.5, z + 0.004);
    b.span(k.black, rx0 + 0.08, 0.52, 5.0, rx0 + 0.36, 0.6, 5.38);
    b.span(k.rgb, rx0 + 0.078, 0.53, 5.05, rx0 + 0.08, 0.535, 5.33);
    b.span(k.black, 5.2, 0.52, 5.25, 5.32, 0.6, 6.15);
    b.span(k.black, 5.36, 0.86, 5.08, 5.42, 1.56, 6.32);
    wallPanel(glow, k.tv, 'nx', 5.42, 5.7, 1.21, -0.062, 1.18, 0.66);
    // estante com livros, troféu e miniatura
    const [ex0, ez0, ex1, ez1] = F.shelf;
    b.span(k.mdf, ex0, 0, ez1 - 0.02, ex1, 1.8, ez1);
    b.span(k.mdf, ex0, 0, ez0, ex0 + 0.025, 1.8, ez1), b.span(k.mdf, ex1 - 0.025, 0, ez0, ex1, 1.8, ez1);
    for (const y of [0, 0.44, 0.88, 1.32, 1.775]) b.span(k.mdf, ex0, y, ez0, ex1, y + 0.025, ez1);
    const books = [k.red, k.blue, k.green, k.yellow, k.black, k.orange, k.grey, k.whiteMdf];
    for (const y of [0.025, 0.465, 0.905]) {
      let x = ex0 + 0.05;
      const stop = ex1 - (y > 0.9 ? 0.55 : 0.1);
      while (x < stop) {
        const w = 0.025 + this.rand() * 0.03, h = 0.2 + this.rand() * 0.12;
        b.span(books[Math.floor(this.rand() * books.length)], x, y, ez0 + 0.05, x + w, y + h, ez1 - 0.04);
        x += w + 0.003;
      }
    }
    this.#miniCar(b, k.yellow, 4.95, 0.93, 7.7, HALF);
    b.add(m.brass, new CylinderGeometry(0.05, 0.03, 0.14, 10), 4.6, 1.42, 7.7);
    b.add(m.brass, new SphereGeometry(0.07, 12, 8, 0, PI * 2, 0, HALF), 4.6, 1.49, 7.7);
    b.add(k.black, new BoxGeometry(0.1, 0.05, 0.1), 4.6, 1.37, 7.7);
    // planta no canto
    this.#plant(b, (F.plant[0] + F.plant[2]) / 2, (F.plant[1] + F.plant[3]) / 2, 0.19, 1.3);
    // cortinas
    this.#curtains(b, k.curtain, A.windows.living.x0, A.windows.living.x1);
  }

  // ------------------------------------------------------------------ cozinha
  #kitchen(b, glow) {
    const m = this.m, k = this.k;
    // geladeira (duas portas) e armário em cima
    const [fx0, , fx1, fz1] = F.fridge;
    b.span(k.enamel, fx0 + 0.01, 0.02, 0.02, fx1 - 0.01, 1.75, fz1 - 0.02);
    b.span(k.black, fx0 + 0.01, 1.28, fz1 - 0.02, fx1 - 0.01, 1.29, fz1 - 0.015);
    b.span(m.steel, fx1 - 0.08, 1.36, fz1 - 0.02, fx1 - 0.06, 1.66, fz1 + 0.02);
    b.span(m.steel, fx1 - 0.08, 0.8, fz1 - 0.02, fx1 - 0.06, 1.22, fz1 + 0.02);
    for (const [x, y, mat] of [[1.9, 1.5, k.red], [2.02, 1.42, k.yellow], [1.86, 1.0, k.blue]]) b.span(mat, x, y, fz1 - 0.02, x + 0.06, y + 0.05, fz1 - 0.008);
    b.span(k.whiteMdf, fx0, 1.92, 0, fx1, 2.5, 0.38);
    // pia: armário branco, tampo de granito, cuba de inox, torneira e escorredor
    const [px0, , px1, pz1] = F.sinkCounter;
    b.span(k.whiteMdf, px0, 0.1, 0, px1, 0.88, pz1 - 0.04);
    b.span(k.black, px0 + 0.02, 0, 0, px1 - 0.02, 0.1, pz1 - 0.08);
    for (const x of [2.88, 3.31]) b.span(k.black, x - 0.003, 0.12, pz1 - 0.04, x + 0.003, 0.86, pz1 - 0.035);
    for (const x of [2.8, 2.96, 3.23, 3.39]) b.span(m.steel, x - 0.04, 0.78, pz1 - 0.035, x + 0.04, 0.795, pz1 - 0.01);
    b.span(k.granite, px0, 0.88, 0, px1, 0.92, pz1);
    b.span(k.granite, px0, 0.92, 0, px1, 1.0, 0.018);
    b.span(k.basin, 2.82, 0.905, 0.1, 3.3, 0.923, 0.5);
    b.add(k.black, new CylinderGeometry(0.03, 0.03, 0.004, 12), 3.06, 0.925, 0.3);
    b.add(m.steel, new CylinderGeometry(0.018, 0.022, 0.3, 10), 3.06, 1.07, 0.06);
    b.span(m.steel, 3.045, 1.2, 0.06, 3.075, 1.225, 0.27);
    b.span(m.steel, 3.38, 0.92, 0.12, 3.7, 1.04, 0.46);
    for (let i = 0; i < 4; i++) b.add(k.enamel, new CylinderGeometry(0.1, 0.1, 0.012, 18), 3.44 + i * 0.07, 1.03, 0.29, 0, 0, HALF);
    // fogão de 4 bocas com tampa de vidro, depurador e armário
    const [gx0, , gx1, gz1] = F.stove;
    b.span(k.enamel, gx0 + 0.01, 0, 0.02, gx1 - 0.01, 0.86, gz1 - 0.02);
    b.span(k.darkGlass, gx0 + 0.01, 0.86, 0.02, gx1 - 0.01, 0.875, gz1 - 0.02);
    for (const [x, z] of [[gx0 + 0.15, 0.18], [gx1 - 0.15, 0.18], [gx0 + 0.15, 0.44], [gx1 - 0.15, 0.44]]) b.add(k.black, new CylinderGeometry(0.06, 0.06, 0.02, 14), x, 0.885, z);
    wallPanel(b, k.darkGlass, 'pz', gz1 - 0.02, (gx0 + gx1) / 2, 0.42, -0.002, 0.4, 0.32);
    b.span(m.steel, gx0 + 0.06, 0.66, gz1 - 0.02, gx1 - 0.06, 0.68, gz1 + 0.02);
    for (let i = 0; i < 4; i++) b.add(k.black, new CylinderGeometry(0.018, 0.018, 0.025, 10), gx0 + 0.09 + i * 0.125, 0.78, gz1 - 0.005, HALF, 0, 0);
    b.span(k.glass, gx0 + 0.01, 0.875, 0.02, gx1 - 0.01, 1.38, 0.03);
    b.span(m.steel, gx0, 1.72, 0, gx1, 1.86, 0.48);
    b.span(k.whiteMdf, 3.5, 1.92, 0, 4.3, 2.5, 0.38);
    for (const x of [2.1, 3.9]) b.span(m.steel, x - 0.05, 1.95, 0.38, x + 0.05, 1.965, 0.4);
    // mesa com duas cadeiras
    const [tx0, tz0, tx1, tz1] = F.kitchenTable;
    b.span(m.lightWood, tx0, 0.73, tz0, tx1, 0.76, tz1);
    for (const [x, z] of [[tx0 + 0.04, tz0 + 0.04], [tx1 - 0.04, tz0 + 0.04], [tx0 + 0.04, tz1 - 0.04], [tx1 - 0.04, tz1 - 0.04]]) b.span(k.black, x - 0.02, 0, z - 0.02, x + 0.02, 0.73, z + 0.02);
    this.#chair(b, ...APARTMENT_CIRCLES[0].slice(0, 2), HALF);     // de frente para +x
    this.#chair(b, ...APARTMENT_CIRCLES[1].slice(0, 2), PI);       // de frente para -z
    b.add(k.enamel, new SphereGeometry(0.13, 16, 8, 0, PI * 2, HALF, HALF), 3.92, 0.89, 1.82);
    for (const [x, z, mat] of [[3.88, 1.8, k.orange], [3.96, 1.86, k.green], [3.92, 1.76, k.yellow]]) b.add(mat, new SphereGeometry(0.045, 10, 8), x, 0.81, z);
    // balcão americano (cafeteira e fruteira)
    const [bx0, bz0, bx1, bz1] = F.counter;
    b.span(k.whiteMdf, bx0, 0.08, bz0 + 0.02, bx1, 1.01, bz1 - 0.02);
    b.span(k.black, bx0, 0, bz0 + 0.06, bx1, 0.08, bz1 - 0.06);
    b.span(k.granite, bx0 - 0.02, 1.01, bz0 - 0.03, bx1 + 0.03, 1.05, bz1 + 0.03);
    b.span(k.black, 1.86, 1.05, 3.33, 2.06, 1.36, 3.52);
    b.add(k.darkGlass, new CylinderGeometry(0.055, 0.06, 0.13, 14), 1.96, 1.12, 3.43);
    // pano de prato no puxador do forno
    b.span(k.red, gx0 + 0.14, 0.5, gz1 + 0.015, gx0 + 0.3, 0.68, gz1 + 0.025);
    glow.add(k.led, new BoxGeometry(0.05, 0.015, 0.003), (gx0 + gx1) / 2, 0.84, gz1 - 0.015);
  }

  // ------------------------------------------------------------------ área de serviço
  #service(b) {
    const m = this.m, k = this.k;
    const [tx0, tz0, tx1, tz1] = F.tank;                  // tanque de louça com coluna
    b.span(k.enamel, tx0 + 0.02, 0.62, tz0, tx1, 0.9, tz1);
    b.span(k.basin, tx0 + 0.08, 0.9, tz0 + 0.06, tx1 - 0.06, 0.902, tz1 - 0.06);
    for (let z = tz0 + 0.1; z < tz0 + 0.3; z += 0.03) b.span(k.enamel, tx0 + 0.1, 0.902, z, tx1 - 0.08, 0.91, z + 0.012);
    b.span(k.enamel, tx0 + 0.18, 0, tz0 + 0.18, tx0 + 0.44, 0.62, tz1 - 0.18);
    b.add(m.steel, new CylinderGeometry(0.015, 0.015, 0.16, 8), 0.08, 1.12, (tz0 + tz1) / 2, 0, 0, HALF);
    b.span(m.steel, 0.15, 1.02, (tz0 + tz1) / 2 - 0.012, 0.17, 1.13, (tz0 + tz1) / 2 + 0.012);
    const [wx0, wz0, wx1, wz1] = F.washer;                // máquina de lavar (abre por cima)
    b.span(k.enamel, wx0 + 0.02, 0.04, wz0 + 0.02, wx1 - 0.02, 0.96, wz1 - 0.02);
    b.span(k.grey, wx0 + 0.18, 0.961, wz0 + 0.08, wx1 - 0.06, 0.965, wz1 - 0.08);
    b.span(k.enamel, wx0 + 0.02, 0.96, wz0 + 0.02, wx0 + 0.15, 1.1, wz1 - 0.02);
    b.span(k.darkGlass, wx0 + 0.15, 1.0, wz0 + 0.2, wx0 + 0.152, 1.07, wz1 - 0.2);
    for (const [x, z] of [[wx0 + 0.08, wz0 + 0.08], [wx1 - 0.08, wz0 + 0.08], [wx0 + 0.08, wz1 - 0.08], [wx1 - 0.08, wz1 - 0.08]]) b.span(k.black, x - 0.03, 0, z - 0.03, x + 0.03, 0.04, z + 0.03);
    // varal de teto com roupas
    for (let i = 0; i < 4; i++) b.add(m.steel, new CylinderGeometry(0.008, 0.008, 1.2, 6), 0.35 + i * 0.25, 2.3, 2.45, HALF, 0, 0);
    b.span(m.frame, 0.25, 2.3, 1.82, 1.2, 2.6, 1.86), b.span(m.frame, 0.25, 2.3, 3.04, 1.2, 2.6, 3.08);
    const clothes = [k.blue, k.whiteMdf, k.red, k.grey, k.green];
    for (let i = 0; i < 5; i++) {
      const x = 0.35 + (i % 4) * 0.25, z = 2.0 + i * 0.22;
      b.add(clothes[i], new BoxGeometry(0.008, 0.45, 0.3), x, 2.07, z);
    }
    // botijão de gás no canto
    const [gx, gz] = APARTMENT_CIRCLES[3];
    b.add(k.gas, new CylinderGeometry(0.17, 0.17, 0.4, 18), gx, 0.24, gz);
    b.add(k.gas, new SphereGeometry(0.17, 18, 8, 0, PI * 2, 0, HALF), gx, 0.44, gz);
    b.add(k.gas, new CylinderGeometry(0.15, 0.15, 0.04, 18), gx, 0.02, gz);
    b.add(m.brass, new CylinderGeometry(0.025, 0.025, 0.07, 8), gx, 0.63, gz);
    // balde e vassoura
    b.add(k.blue, new CylinderGeometry(0.13, 0.11, 0.26, 14), 1.25, 0.13, 3.1);
    b.add(m.lightWood, new CylinderGeometry(0.012, 0.012, 1.3, 6), 1.47, 0.68, 3.3, 0.12, 0, 0);
    b.span(k.red, 1.37, 0.02, 3.19, 1.57, 0.1, 3.25);
  }

  // ------------------------------------------------------------------ banheiro
  #bath(b) {
    const m = this.m, k = this.k;
    // box de vidro com chuveiro elétrico
    const [bx0, , bx1, bz1] = F.shower;
    b.span(k.granite, bx0, 0, bz1 - 0.04, bx1, 0.03, bz1);
    b.span(k.granite, bx0, 0, 0, bx0 + 0.04, 0.03, bz1);
    b.span(k.glass, bx0 + 0.02, 0.03, bz1 - 0.025, bx1, 1.95, bz1 - 0.015);
    b.span(k.glass, bx0 + 0.015, 0.03, 0, bx0 + 0.025, 1.95, bz1 - 0.02);
    b.span(m.aluminium, bx0, 1.93, bz1 - 0.035, bx1, 1.97, bz1 - 0.005);
    b.span(m.aluminium, bx0, 1.93, 0, bx0 + 0.04, 1.97, bz1);
    b.span(m.aluminium, bx0, 0.03, bz1 - 0.04, bx0 + 0.04, 1.95, bz1);
    b.add(k.black, new CylinderGeometry(0.05, 0.05, 0.004, 12), (bx0 + bx1) / 2, 0.003, 0.5);
    const sx = (bx0 + bx1) / 2 + 0.1;
    b.add(k.enamel, new CylinderGeometry(0.02, 0.02, 0.32, 8), sx, 2.18, 0.16, HALF, 0, 0);
    b.add(k.enamel, new CylinderGeometry(0.1, 0.075, 0.14, 16), sx, 2.08, 0.34);
    b.span(m.steel, bx1 - 0.25, 1.1, 0.005, bx1 - 0.05, 1.12, 0.12);
    // vaso sanitário com caixa acoplada
    const [vx0, , vx1] = F.toilet, vx = (vx0 + vx1) / 2;
    b.span(k.enamel, vx0 + 0.02, 0.42, 0.02, vx1 - 0.02, 0.8, 0.2);
    b.add(k.enamel, new CylinderGeometry(0.035, 0.035, 0.01, 12), vx, 0.805, 0.11);
    b.add(k.enamel, new CylinderGeometry(0.17, 0.12, 0.4, 18), vx, 0.2, 0.45, 0, 0, 0, 1, 1, 1.3);
    b.add(k.enamel, new CylinderGeometry(0.18, 0.18, 0.025, 18), vx, 0.41, 0.46, 0, 0, 0, 1, 1, 1.3);
    b.span(k.enamel, vx - 0.07, 0.05, 0.18, vx + 0.07, 0.3, 0.3);
    b.span(m.steel, 5.54, 0.72, 0.45, 5.57, 0.74, 0.6);
    b.add(k.enamel, new CylinderGeometry(0.055, 0.055, 0.1, 14), 5.62, 0.66, 0.525, HALF, 0, 0);
    // pia com gabinete e espelho
    const [px0, pz0, px1, pz1] = F.bathSink;
    b.span(k.whiteMdf, px0 + 0.02, 0.1, pz0 + 0.02, px1, 0.82, pz1 - 0.02);
    b.span(k.black, px0 + 0.019, 0.45, (pz0 + pz1) / 2 - 0.003, px0 + 0.021, 0.8, (pz0 + pz1) / 2 + 0.003);
    b.span(k.enamel, px0, 0.82, pz0, px1, 0.86, pz1);
    b.span(k.basin, px0 + 0.06, 0.861, pz0 + 0.18, px1 - 0.1, 0.864, pz1 - 0.18);
    b.add(m.steel, new CylinderGeometry(0.014, 0.018, 0.2, 10), px1 - 0.06, 0.96, (pz0 + pz1) / 2);
    b.span(m.steel, px1 - 0.2, 1.04, (pz0 + pz1) / 2 - 0.012, px1 - 0.06, 1.06, (pz0 + pz1) / 2 + 0.012);
    b.span(k.mirror, W - 0.016, 1.15, pz0 + 0.1, W - 0.004, 1.95, pz1 - 0.1);
    b.add(k.blue, new CylinderGeometry(0.03, 0.025, 0.1, 10), px0 + 0.1, 0.91, pz0 + 0.08);
    // toalha e tapete
    b.span(m.steel, 6.85, 1.38, 2.47, 7.55, 1.4, 2.49);
    b.span(k.towel, 6.95, 0.85, 2.455, 7.45, 1.4, 2.47);
    b.span(k.towel, bx0 + 0.05, 0, bz1 + 0.06, bx1 - 0.25, 0.012, bz1 + 0.5);
  }

  // ------------------------------------------------------------------ quarto
  #bedroom(b, glow) {
    const m = this.m, k = this.k;
    // guarda-roupa de quatro portas (com o capacete em cima)
    const [ax0, az0, ax1, az1] = F.wardrobe;
    b.span(k.whiteMdf, ax0, 0.06, az0, ax1, 2.3, az1);
    b.span(k.black, ax0 + 0.02, 0, az0 + 0.02, ax1 - 0.02, 0.06, az1 - 0.04);
    b.span(k.mdf, ax0, 1.95, az1, ax1, 2.3, az1 + 0.005);
    for (let i = 1; i < 4; i++) {
      const x = ax0 + i * (ax1 - ax0) / 4;
      b.span(k.black, x - 0.003, 0.08, az1, x + 0.003, 1.94, az1 + 0.004);
      if (i !== 2) b.span(m.steel, x - 0.04, 0.9, az1, x - 0.025, 1.4, az1 + 0.03), b.span(m.steel, x + 0.025, 0.9, az1, x + 0.04, 1.4, az1 + 0.03);
    }
    b.add(k.red, new SphereGeometry(0.15, 18, 12), 8.05, 2.44, 2.92, 0, 0, 0, 1, 0.92, 1.1);
    b.add(k.darkGlass, new SphereGeometry(0.151, 18, 12, -0.9, 1.8, 1.2, 0.7), 8.05, 2.44, 2.92, 0, 0, 0, 1, 0.92, 1.1);
    // cama de casal com cabeceira, travesseiros e edredom
    const [cx0, cz0, cx1, cz1] = F.bed;
    b.span(k.mdf, cx0, 0.1, cz0, cx1 - 0.04, 0.36, cz1);
    b.span(k.mdf, cx1 - 0.04, 0, cz0 - 0.05, cx1, 1.1, cz1 + 0.05);
    b.span(k.sheet, cx0 + 0.03, 0.36, cz0 + 0.03, cx1 - 0.06, 0.6, cz1 - 0.03);
    b.span(k.blanket, cx0, 0.6, cz0, cx1 - 0.5, 0.64, cz1);
    b.span(k.blanket, cx0 - 0.02, 0.28, cz0 - 0.02, cx1 - 0.5, 0.64, cz0);
    b.span(k.blanket, cx0 - 0.02, 0.28, cz1, cx1 - 0.5, 0.64, cz1 + 0.02);
    b.span(k.blanket, cx0 - 0.02, 0.28, cz0, cx0, 0.64, cz1);
    b.span(k.blanket, cx1 - 0.85, 0.64, cz0, cx1 - 0.5, 0.68, cz1);
    for (const z of [cz0 + 0.12, (cz0 + cz1) / 2 + 0.06]) b.add(k.sheet, new BoxGeometry(0.4, 0.13, 0.56), cx1 - 0.3, 0.67, z + 0.28, 0, 0, 0.15);
    // criados-mudos: abajur e celular
    for (const [x0, z0, x1, z1] of [F.nightstandA, F.nightstandB]) {
      b.span(k.mdf, x0, 0.05, z0, x1, 0.55, z1);
      b.span(k.black, x0 - 0.002, 0.3, z0 + 0.05, x0, 0.302, z1 - 0.05);
      b.span(m.steel, x0 - 0.02, 0.4, (z0 + z1) / 2 - 0.05, x0, 0.415, (z0 + z1) / 2 + 0.05);
    }
    const [lx, lz] = [(F.nightstandA[0] + F.nightstandA[2]) / 2, (F.nightstandA[1] + F.nightstandA[3]) / 2];
    b.add(k.black, new CylinderGeometry(0.06, 0.07, 0.04, 12), lx, 0.57, lz);
    b.add(k.black, new CylinderGeometry(0.01, 0.01, 0.25, 6), lx, 0.7, lz);
    glow.add(k.shade, new CylinderGeometry(0.09, 0.13, 0.18, 16, 1, true), lx, 0.88, lz);
    b.span(k.black, F.nightstandB[0] + 0.12, 0.55, F.nightstandB[1] + 0.15, F.nightstandB[0] + 0.2, 0.56, F.nightstandB[1] + 0.3);
    // escrivaninha de quem gosta de carro e de computador
    const [dx0, dz0, dx1, dz1] = F.desk;
    b.span(k.black, dx0, 0.72, dz0, dx1, 0.75, dz1);
    for (const x of [dx0 + 0.04, dx1 - 0.04]) b.span(m.steel, x - 0.02, 0, dz0 + 0.05, x + 0.02, 0.72, dz1 - 0.05);
    b.span(k.black, dx0 + 0.2, 0.75, 7.72, dx0 + 0.36, 0.77, 7.84);
    b.span(k.black, dx0 + 0.26, 0.77, 7.76, dx0 + 0.3, 0.92, 7.8);
    b.span(k.black, dx0 + 0.04, 0.9, 7.7, dx0 + 0.66, 1.3, 7.73);
    wallPanel(glow, k.monitor, 'nz', 7.7, dx0 + 0.35, 1.1, -0.003, 0.58, 0.34);
    b.span(k.black, dx0 + 0.1, 0.75, 7.4, dx0 + 0.55, 0.77, 7.55);
    b.span(k.black, dx0 + 0.6, 0.75, 7.44, dx0 + 0.66, 0.775, 7.53);
    b.span(k.black, dx0 + 0.02, 0, 7.42, dx0 + 0.24, 0.46, 7.86);
    b.span(k.rgb, dx0 + 0.04, 0.05, 7.415, dx0 + 0.05, 0.42, 7.42);
    // volante e pedais de simulador
    const wx = dx1 - 0.46;
    b.span(k.black, wx - 0.12, 0.75, 7.32, wx + 0.12, 0.86, 7.58);
    b.add(k.black, new CylinderGeometry(0.03, 0.03, 0.1, 10), wx, 0.94, 7.33, HALF - 0.35, 0, 0);
    b.add(k.black, new TorusGeometry(0.14, 0.018, 8, 28), wx, 0.98, 7.29, -0.35, 0, 0);
    b.span(k.black, wx - 0.13, 0.965, 7.29, wx + 0.13, 0.995, 7.31);
    b.span(k.red, wx - 0.012, 1.105, 7.25, wx + 0.012, 1.125, 7.29);
    b.span(k.black, wx - 0.2, 0, 7.45, wx + 0.2, 0.08, 7.78);
    for (const x of [wx - 0.09, wx + 0.09]) b.add(m.steel, new BoxGeometry(0.07, 0.16, 0.012), x, 0.14, 7.55, -0.45, 0, 0);
    // cadeira gamer
    const [chx, chz] = APARTMENT_CIRCLES[2];
    b.add(k.black, new CylinderGeometry(0.03, 0.03, 0.38, 8), chx, 0.24, chz);
    for (let i = 0; i < 5; i++) b.add(k.black, new BoxGeometry(0.04, 0.04, 0.3), chx + Math.sin(i * 1.2566) * 0.15, 0.05, chz + Math.cos(i * 1.2566) * 0.15, 0, i * 1.2566, 0);
    b.span(k.black, chx - 0.24, 0.43, chz - 0.22, chx + 0.24, 0.53, chz + 0.24);
    b.add(k.black, new BoxGeometry(0.46, 0.8, 0.08), chx, 0.95, chz - 0.27, -0.12, 0, 0);
    for (const s of [-1, 1]) b.add(k.red, new BoxGeometry(0.05, 0.8, 0.085), chx + s * 0.19, 0.95, chz - 0.27, -0.12, 0, 0);
    // pôsteres na parede escura e prateleira de miniaturas
    k.posters.forEach((mat, i) => {
      const z = 4.15 + i * 0.75;
      b.span(k.black, 5.54, 1.17, z - 0.27, 5.555, 1.93, z + 0.27);
      wallPanel(b, mat, 'px', 5.54, z, 1.55, -0.016, 0.5, 0.72);
    });
    b.span(m.lightWood, 5.54, 1.5, 6.55, 5.74, 1.525, 7.65);
    [k.red, k.yellow, k.blue, k.whiteMdf, k.orange].forEach((mat, i) => this.#miniCar(b, mat, 5.64, 1.525, 6.67 + i * 0.21, 0));
    // tapete ao lado da cama, cortina blackout
    b.span(k.rug, 5.9, 0, 4.45, 6.45, 0.008, 5.75);
    this.#curtains(b, k.blackout, A.windows.bedroom.x0, A.windows.bedroom.x1, 0.82);
  }

  // ------------------------------------------------------------------ peças repetidas
  #lamps(glow) {
    const dome = () => new SphereGeometry(0.16, 16, 8, 0, PI * 2, HALF, HALF);
    for (const [x, , z] of [[2.7, 0, 5.7], [3.0, 0, 1.6], [4.92, 0, 1.7], [6.9, 0, 1.25], [0.8, 0, 1.6]]) glow.add(this.k.bulb, dome(), x, H, z);
  }

  /** Varão e as duas cortinas abertas nos lados da janela (bottom: a barra, acima de um móvel). */
  #curtains(b, mat, x0, x1, bottom = 0.04) {
    const z = D - 0.09, top = 2.4;
    b.add(this.m.steel, new CylinderGeometry(0.012, 0.012, x1 - x0 + 0.7, 8), (x0 + x1) / 2, top + 0.02, z, 0, 0, HALF);
    for (const [a, c] of [[x0 - 0.33, x0 + 0.12], [x1 - 0.12, x1 + 0.33]]) b.plane(mat, c - a, top - bottom, (a + c) / 2, (top + bottom) / 2, z - 0.02, 0, PI, 0);
  }

  #chair(b, x, z, facing) {
    const k = this.k, m = this.m;
    const parts = [[m.lightWood, 0.36, 0.03, 0.36, 0, 0.455, 0], [m.lightWood, 0.36, 0.42, 0.03, 0, 0.69, -0.17]];
    for (const [sx, sz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) parts.push([k.black, 0.03, 0.44, 0.03, sx, 0.22, sz]);
    const c = Math.cos(facing), s = Math.sin(facing);
    for (const [mat, w, h, d, px, py, pz] of parts) b.add(mat, new BoxGeometry(w, h, d), x + px * c + pz * s, py, z - px * s + pz * c, 0, facing, 0);
  }

  /** Miniatura de carro (escala 1:24) sobre uma prateleira; ry = 0: comprimento ao longo de z. */
  #miniCar(b, mat, x, y, z, ry) {
    const k = this.k, c = Math.cos(ry), s = Math.sin(ry);
    const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const put = (m, w, h, d, lx, ly, lz) => {
      const [px, pz] = at(lx, lz);
      b.add(m, new BoxGeometry(w, h, d), px, y + ly, pz, 0, ry, 0);
    };
    put(mat, 0.07, 0.03, 0.18, 0, 0.025, 0);
    put(mat, 0.06, 0.025, 0.08, 0, 0.05, -0.01);
    put(k.darkGlass, 0.062, 0.018, 0.082, 0, 0.052, -0.01);
    for (const [lx, lz] of [[-0.035, -0.055], [0.035, -0.055], [-0.035, 0.055], [0.035, 0.055]]) {
      const [px, pz] = at(lx, lz);
      b.add(k.black, new CylinderGeometry(0.014, 0.014, 0.012, 10), px, y + 0.014, pz, 0, ry, HALF);
    }
  }

  #gamepad(b, x, y, z) {
    const k = this.k;
    b.add(k.black, new BoxGeometry(0.15, 0.025, 0.07), x, y + 0.013, z, 0, 0.4, 0);
    for (const s of [-1, 1]) b.add(k.black, new SphereGeometry(0.03, 10, 8), x + s * 0.06 * Math.cos(0.4), y + 0.015, z - s * 0.06 * Math.sin(0.4) + 0.02);
  }

  #plant(b, x, z, r, height) {
    const m = this.m, rand = this.rand;
    b.add(m.pot, new CylinderGeometry(r, r * 0.78, 0.42, 16), x, 0.21, z);
    b.add(this.k.black, new CylinderGeometry(r * 0.95, r * 0.95, 0.01, 16), x, 0.41, z);
    for (let i = 0; i < 14; i++) {
      const a = rand() * PI * 2, tilt = 0.25 + rand() * 0.55, len = height * (0.45 + rand() * 0.45);
      const geo = new ConeGeometry(0.06, len, 4);
      geo.scale(1, 1, 0.2);
      const lx = Math.sin(a) * Math.sin(tilt) * len / 2, lz = Math.cos(a) * Math.sin(tilt) * len / 2;
      b.add(m.plant, geo, x + lx, 0.42 + Math.cos(tilt) * len / 2, z + lz, tilt * Math.cos(a), 0, -tilt * Math.sin(a));
    }
  }

  /** Ventilador de teto com luminária (gira devagar). */
  #fan(x, z) {
    const g = new Group(), m = this.m, k = this.k;
    const add = (geo, mat, px, py, pz, rx = 0, ry = 0) => {
      const mesh = new Mesh(geo, mat);
      mesh.position.set(px, py, pz);
      mesh.rotation.set(rx, ry, 0);
      g.add(mesh);
    };
    add(new CylinderGeometry(0.012, 0.012, 0.28, 8), m.steel, 0, -0.14, 0);
    add(new CylinderGeometry(0.11, 0.09, 0.12, 18), k.whiteMdf, 0, -0.32, 0);
    for (let i = 0; i < 3; i++) {
      const a = i * PI * 2 / 3, blade = new BoxGeometry(0.13, 0.008, 0.55);
      blade.translate(0, 0, 0.38);
      add(blade, k.mdf, 0, -0.33, 0, 0.06, a);
    }
    add(new SphereGeometry(0.1, 16, 8, 0, PI * 2, HALF, HALF), k.bulb, 0, -0.38, 0);
    g.position.set(x, H, z);
    this.scene.add(g);
    return g;
  }

  // ------------------------------------------------------------------ texturas desenhadas
  /** Tela de título do jogo na TV da sala. */
  #tvScreen() {
    return canvasTexture(512, 288, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#1b1036'), sky.addColorStop(0.55, '#d4513a'), sky.addColorStop(0.62, '#f2a54a'), sky.addColorStop(0.62, '#262629'), sky.addColorStop(1, '#141416');
      g.fillStyle = sky, g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.7)', g.lineWidth = 3;
      for (let k = -3; k <= 3; k++) g.beginPath(), g.moveTo(w / 2 + k * 12, h * 0.62), g.lineTo(w / 2 + k * 140, h), g.stroke();
      g.fillStyle = 'rgba(230,230,230,0.35)';
      for (let k = 0; k < 18; k++) g.beginPath(), g.ellipse(160 + k * 9, 225 - (k % 3) * 5, 22 + k * 1.4, 10 + k * 0.6, 0, 0, 7), g.fill();
      coupe(g, 300, 228, 0.9, '#e8e8e8');
      g.font = 'italic 900 64px Arial, sans-serif', g.textAlign = 'center';
      g.fillStyle = '#000000aa', g.fillText('DRIFT BR', w / 2 + 3, 79);
      g.fillStyle = '#ffd23f', g.fillText('DRIFT BR', w / 2, 76);
      g.font = 'bold 18px Arial, sans-serif', g.fillStyle = '#ffffff', g.fillText('PRESSIONE START', w / 2, 120);
    }, { wrap: false });
  }

  /** Monitor do quarto: editor de código e a curva de torque num painel de telemetria. */
  #monitorScreen() {
    const rand = mulberry32(12);
    return canvasTexture(512, 300, (g, w, h) => {
      g.fillStyle = '#1d1f24', g.fillRect(0, 0, w, h);
      g.fillStyle = '#16181c', g.fillRect(0, 0, 70, h), g.fillRect(0, 0, w, 16);
      const colors = ['#c678dd', '#61afef', '#98c379', '#e5c07b', '#abb2bf', '#e06c75'];
      for (let y = 26; y < h - 8; y += 11) {
        let x = 80 + Math.floor(rand() * 4) * 14;
        const n = 1 + Math.floor(rand() * 4);
        for (let k = 0; k < n && x < 300; k++) {
          const len = 16 + rand() * 60;
          g.fillStyle = colors[Math.floor(rand() * colors.length)], g.fillRect(x, y, len, 5);
          x += len + 7;
        }
      }
      g.fillStyle = '#0f1114', g.fillRect(320, 30, 180, 120);
      g.strokeStyle = '#2f3540';
      for (let k = 0; k < 6; k++) g.beginPath(), g.moveTo(320, 30 + k * 24), g.lineTo(500, 30 + k * 24), g.stroke();
      g.strokeStyle = '#4cff8f', g.lineWidth = 2.5, g.beginPath();
      for (let k = 0; k <= 60; k++) {
        const t = k / 60, y = 140 - 95 * Math.sin(Math.min(1, t * 1.25) * PI * 0.62) * (1 - 0.25 * t * t);
        k ? g.lineTo(325 + t * 170, y) : g.moveTo(325, y);
      }
      g.stroke();
      g.fillStyle = '#e5c07b', g.font = 'bold 14px monospace', g.fillText('TORQUE x RPM', 330, 170);
      g.fillStyle = '#7f8794', g.font = '12px monospace', g.fillText('volta 1:42.317', 330, 190);
    }, { wrap: false });
  }

  #posterDrift() {
    return canvasTexture(256, 360, (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#111014'), bg.addColorStop(1, '#3a1a0e');
      g.fillStyle = bg, g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(235,235,235,0.18)';
      for (let k = 0; k < 26; k++) g.beginPath(), g.ellipse(40 + k * 7, 250 - (k % 4) * 9, 26 + k, 14 + k * 0.5, 0, 0, 7), g.fill();
      g.save(), g.translate(150, 250), g.rotate(-0.12), coupe(g, 0, 0, 0.85, '#e0471c'), g.restore();
      g.font = 'italic 900 64px Arial, sans-serif', g.textAlign = 'center', g.fillStyle = '#ff7a1a', g.fillText('DRIFT', w / 2, 80);
      g.font = 'bold 15px Arial, sans-serif', g.fillStyle = '#f2f2f2', g.fillText('ENCONTRO NOTURNO • SALTO', w / 2, 108);
      g.fillStyle = '#ff7a1a', g.fillRect(28, 320, w - 56, 3);
    }, { wrap: false });
  }

  #posterTrack() {
    return canvasTexture(256, 360, (g, w, h) => {
      g.fillStyle = '#f1efe9', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#1b1b1b', g.lineWidth = 9, g.lineJoin = 'round';
      g.beginPath(), g.moveTo(60, 270), g.bezierCurveTo(20, 180, 70, 120, 120, 150), g.bezierCurveTo(160, 175, 150, 90, 200, 100);
      g.bezierCurveTo(240, 110, 230, 210, 190, 230), g.bezierCurveTo(150, 250, 170, 300, 110, 300), g.closePath(), g.stroke();
      g.strokeStyle = '#d7261e', g.lineWidth = 3, g.stroke();
      g.font = '900 40px Arial, sans-serif', g.textAlign = 'center', g.fillStyle = '#1b1b1b', g.fillText('TRACK DAY', w / 2, 58);
      g.font = 'bold 18px monospace', g.fillStyle = '#d7261e', g.fillText('1:42.317', w / 2, 340);
    }, { wrap: false });
  }

  #posterTurbo() {
    return canvasTexture(256, 360, (g, w, h) => {
      g.fillStyle = '#123a6b', g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.12)', g.lineWidth = 1;
      for (let k = 0; k < w; k += 16) g.beginPath(), g.moveTo(k, 0), g.lineTo(k, h), g.stroke();
      for (let k = 0; k < h; k += 16) g.beginPath(), g.moveTo(0, k), g.lineTo(w, k), g.stroke();
      g.strokeStyle = '#e8f1ff', g.lineWidth = 2.5;
      g.beginPath(), g.arc(128, 170, 62, 0, PI * 2), g.stroke();
      g.beginPath(), g.arc(128, 170, 22, 0, PI * 2), g.stroke();
      for (let k = 0; k < 12; k++) {
        const a = k * PI / 6;
        g.beginPath(), g.moveTo(128 + Math.cos(a) * 22, 170 + Math.sin(a) * 22), g.quadraticCurveTo(128 + Math.cos(a + 0.5) * 50, 170 + Math.sin(a + 0.5) * 50, 128 + Math.cos(a + 0.35) * 60, 170 + Math.sin(a + 0.35) * 60), g.stroke();
      }
      g.beginPath(), g.moveTo(190, 170), g.lineTo(236, 170), g.lineTo(236, 120), g.stroke();
      g.font = '900 46px Arial, sans-serif', g.textAlign = 'center', g.fillStyle = '#e8f1ff', g.fillText('TURBO', w / 2, 62);
      g.font = '14px monospace', g.fillText('Ø 62 mm  •  1,2 bar', w / 2, 300);
    }, { wrap: false });
  }
}

// ---------------------------------------------------------------------- auxiliares
/** Silhueta de um cupê genérico (de lado), centrada em (x, y), comprimento ≈ 200 × s. */
function coupe(g, x, y, s, body) {
  g.save(), g.translate(x, y), g.scale(s, s);
  g.fillStyle = body;
  g.beginPath(), g.moveTo(-100, 8), g.lineTo(-99, -12), g.quadraticCurveTo(-92, -22, -62, -24), g.lineTo(-32, -26);
  g.quadraticCurveTo(-12, -48, 14, -48), g.quadraticCurveTo(40, -46, 56, -28), g.lineTo(90, -22);
  g.quadraticCurveTo(103, -18, 102, -2), g.lineTo(100, 8), g.closePath(), g.fill();
  g.fillStyle = '#1b2530';
  g.beginPath(), g.moveTo(-24, -27), g.quadraticCurveTo(-8, -44, 13, -44), g.quadraticCurveTo(34, -43, 47, -29), g.closePath(), g.fill();
  for (const wx of [-62, 62]) {
    g.fillStyle = '#0d0d0d', g.beginPath(), g.arc(wx, 8, 17, 0, 7), g.fill();
    g.fillStyle = '#b9bcc0', g.beginPath(), g.arc(wx, 8, 9, 0, 7), g.fill();
  }
  g.restore();
}

/** Empurra o corpo para fora das paredes, dos móveis e das folhas das portas. */
function collide(body) {
  const out = _push;
  for (const r of SOLIDS) {
    if (pushOutOfLocalRect(body.x, body.z, BODY_R, r, out) <= 0) continue;
    body.x += out.u, body.z += out.v;
    const len = Math.hypot(out.u, out.v), nx = out.u / len, nz = out.v / len, vn = body.vx * nx + body.vz * nz;
    if (vn < 0) body.vx -= vn * nx, body.vz -= vn * nz;
  }
}
const _push = { u: 0, v: 0 };
