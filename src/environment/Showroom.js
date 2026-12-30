import {
  Scene, Color, Fog, PerspectiveCamera, DirectionalLight, HemisphereLight, Mesh, CircleGeometry, PlaneGeometry, InstancedMesh,
  MeshBasicMaterial, MeshStandardMaterial, CanvasTexture, RepeatWrapping, SRGBColorSpace, Object3D,
} from 'three';
import { useCityLight } from '../vehicles/CityLight.js';
import { updateCarLods } from '../vehicles/CarLod.js';

const NIGHT = 0x0f1213;
const TWO_PI = Math.PI * 2;
const BOARDS = 30, BOARD_RADIUS = 17;
/** Onde o carro aparece em cada tela: frações da largura e da altura a partir do centro, e distância da câmera. */
const FRAMES = {
  hub: { right: 0.12, up: 0.07, distance: 7.9 },
  folha: { right: 0.3, up: 0.0, distance: 11 },      // recalculado em setAspect: o carro cabe no que sobra ao lado da folha
  auth: { right: 0.19, up: 0.0, distance: 8.8 },
  starter: { right: 0, up: 0.32, distance: 15 },
};

/**
 * Estúdio dos menus: o carro do jogador girando devagar no meio de uma curva à noite, com as placas de divisa em volta
 * e o asfalto marcado de drift. Usa o mesmo mapa de reflexos do mundo (a pintura brilha igual) e uma sombra de contato
 * pintada. Sem mapa de sombra e com três desenhos além do carro: custo quase zero.
 */
export class Showroom {
  constructor(environmentMap) {
    this.scene = new Scene();
    this.scene.background = new Color(NIGHT);
    this.scene.fog = new Fog(NIGHT, 14, 42);
    this.scene.environment = environmentMap;
    this.scene.environmentIntensity = 0.85;
    this.camera = new PerspectiveCamera(32, 1, 0.1, 100);
    this.camera.layers.enableAll();
    this.angle = 0.75;
    this.frame = { ...FRAMES.hub };      // valores de agora: andam até o alvo quando a tela muda
    this.target = FRAMES.hub;
    this.car = null;
    this.carScale = 1;
    this.settled = false;                // já desenhou o que está mostrando
    this.fresh = true;                   // cenário ou carro novos: conferir os shaders antes de desenhar

    const key = new DirectionalLight(0xfff1e0, 2.5);
    key.position.set(-4, 6, 3);
    const rim = new DirectionalLight(0xffd9a0, 1.7);
    rim.position.set(4, 3, -5);
    const fill = new HemisphereLight(0xdfe6e6, 0x1b1c1a, 0.6);
    for (const l of [key, rim, fill]) this.scene.add(l);

    const floor = new Mesh(new CircleGeometry(40, 64), new MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.78, metalness: 0, envMapIntensity: 0.25 }));
    floor.rotation.x = -Math.PI / 2;
    const shadow = new Mesh(new CircleGeometry(3.2, 48), new MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.005;
    shadow.scale.set(0.75, 1.45, 1);
    this.shadow = shadow;
    this.scene.add(floor, shadow, chevronBoards());
    this.scene.traverse(o => o.layers.enableAll());
  }

  /** Tela aberta: 'hub', 'folha' (painel à esquerda), 'auth' ou 'starter'. O enquadramento desliza até ela. */
  compose(name) {
    this.target = FRAMES[name] || FRAMES.hub;
  }

  /** Mostra este carro (o objeto 3D é emprestado da cena do jogo enquanto o menu estiver aberto). */
  show(vehicle) {
    if (this.car?.lod) this.car.lod.forced = null;
    this.car = vehicle;
    if (!vehicle) return;
    vehicle.root.removeFromParent();
    vehicle.root.position.set(0, 0, 0);
    vehicle.root.rotation.set(0, 0, 0);
    vehicle.model.rotation.set(0, 0, 0);
    vehicle.settle?.();
    if (vehicle.lod) vehicle.lod.forced = -1;       // de perto e sozinho: o modelo completo, com vidro e interior
    this.carScale = Math.max(1, (vehicle.config?.physics?.wheelbase || 2.5) / 2.75);   // o caminhão pede mais distância
    this.shadow.scale.set(0.75 * Math.min(1.5, this.carScale), 1.45 * this.carScale, 1);
    this.scene.add(vehicle.root);
    this.fresh = true, this.settled = false;
  }

  /** Devolve o carro para a cena do jogo. */
  release(gameScene) {
    if (!this.car) return;
    if (this.car.lod) this.car.lod.forced = null;
    gameScene.add(this.car.root);
    this.car = null;
  }

  setAspect(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.width = width;
    this.height = height;
    const sheet = innerWidth <= 1180 ? 0.72 : Math.min(1060 / innerWidth, 0.64);      // a mesma largura de .hub .panel
    FRAMES.folha.right = sheet / 2;
    FRAMES.folha.distance = 8.4 / (this.camera.aspect * (1 - sheet));
  }

  update(dt) {
    this.angle += dt * 0.14;
    const f = this.frame, t = this.target, k = 1 - Math.exp(-dt * 7), cam = this.camera;
    for (const p in f) f[p] += (t[p] - f[p]) * k;
    const narrow = Math.max(1, 1.52 / cam.aspect);      // tela em pé: o carro inteiro cabe na largura
    const r = f.distance * this.carScale * narrow, right = narrow > 1.2 ? 0 : f.right;
    cam.position.set(Math.sin(this.angle) * r, 1.55 + r * 0.045, Math.cos(this.angle) * r);
    cam.lookAt(0, 0.6 * this.carScale, 0);
    if (this.width) cam.setViewOffset(this.width, this.height, -this.width * right, this.height * f.up, this.width, this.height);
    if (this.car) this.car.root.updateMatrixWorld(true);
  }

  render(renderer) {
    renderer.info.reset();
    updateCarLods(this.scene, this.camera, renderer.domElement.height);
    useCityLight(this.scene);
    if (this.#ready(renderer)) renderer.render(this.scene, this.camera), this.settled = true;
  }

  /** Espera o carro aparecer no estúdio (ou o estúdio sair de cena); `limit`: com a aba escondida não há quadros. */
  async shown(limit = 6000) {
    for (const until = performance.now() + limit; this.car && !this.settled && performance.now() < until;) await new Promise(r => setTimeout(r, 30));
  }

  /**
   * Os shaders do que está à vista estão prontos? Desenhar antes disso compilaria um por um, com a página parada: na primeira
   * visita eram ~8 s de menu travado. Aqui o navegador compila todos ao mesmo tempo, e a tela fica com o último quadro até lá.
   */
  #ready(renderer) {
    const { properties } = renderer, wanted = new Map();
    let ready = true;
    this.scene.traverseVisible(o => {
      if (o.material) for (const m of [].concat(o.material)) if (!wanted.has(m)) wanted.set(m, o);
    });
    for (const [m, o] of wanted) {
      const p = properties.get(m);
      if (this.fresh || !p.currentProgram || p.__version !== m.version) renderer.compile(o, this.camera, this.scene);
    }
    this.fresh = false;
    for (const m of wanted.keys()) if (properties.get(m).currentProgram?.isReady() === false) ready = false;
    return ready;
  }
}

/** Placas de divisa (curva fechada) em volta do carro: um só desenho instanciado. */
function chevronBoards() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f5b800', g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#121110';
  g.beginPath(), g.moveTo(22, 14), g.lineTo(62, 14), g.lineTo(108, 64), g.lineTo(62, 114), g.lineTo(22, 114), g.lineTo(68, 64), g.closePath(), g.fill();
  g.strokeStyle = '#121110', g.lineWidth = 3, g.strokeRect(5, 5, 118, 118);
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new InstancedMesh(new PlaneGeometry(1.15, 1.15), new MeshBasicMaterial({ map, color: 0x9a9a9a }), BOARDS), o = new Object3D();
  for (let i = 0; i < BOARDS; i++) {
    const a = i / BOARDS * TWO_PI;
    o.position.set(Math.sin(a) * BOARD_RADIUS, 1.05, Math.cos(a) * BOARD_RADIUS);
    o.rotation.set(0, a + Math.PI, 0);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  }
  return mesh;
}

/** Asfalto de 80 m com a linha amarela da curva e marcas de pneu. */
function asphaltTexture() {
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), m = S / 80, mid = S / 2;
  g.fillStyle = '#2a2d2e', g.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26000; i++) {
    const v = 30 + rnd() * 34 | 0;
    g.fillStyle = `rgba(${v},${v + 2},${v + 2},.5)`, g.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
  }
  // marcas de pneu: pares de arcos que se cruzam perto do carro
  g.lineCap = 'round';
  for (const [x, y, r, a0, a1, w] of [[-4, 2, 7.5, -0.6, 2.5, 0.24], [5, -3, 9.2, 1.7, 4.6, 0.26], [1, 7, 12.5, 3.3, 5.7, 0.22], [-9, -7, 11, -0.5, 1.3, 0.24], [9, 9, 8, 2.6, 5, 0.25]]) {
    for (const side of [0, 1.45]) {
      g.strokeStyle = 'rgba(8,9,9,.5)', g.lineWidth = w * m;
      g.beginPath(), g.arc(mid + x * m, mid + y * m, (r + side) * m, a0, a1), g.stroke();
    }
  }
  g.lineCap = 'butt', g.strokeStyle = '#c99a00', g.lineWidth = 0.17 * m, g.setLineDash([2.2 * m, 1.6 * m]);
  g.beginPath(), g.arc(mid, mid, 11.6 * m, 0, TWO_PI), g.stroke();
  g.setLineDash([]), g.strokeStyle = '#a9aaa5', g.lineWidth = 0.14 * m;
  g.beginPath(), g.arc(mid, mid, 15.6 * m, 0, TWO_PI), g.stroke();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.88)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.5)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}
