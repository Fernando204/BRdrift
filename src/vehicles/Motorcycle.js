import { Color, DoubleSide, Group, Matrix4, Mesh, Quaternion, SpotLight, Vector3 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { angleDiff, clamp } from '../utils/MathUtils.js';
import { prepareGlass } from './Lens.js';
import { CarLod } from './CarLod.js';
import { electricalState } from './VehicleElectrics.js';
import { copyMaterial, lightCar, polishPaint } from './CityLight.js';
import { paintMaterial, legendPaint } from './Finishes.js';
import { maskedPaint, paintMaskFor } from './PaintMask.js';
import { splitBySide, toFloatGeometry, Vehicle } from './Vehicle.js';

const UP = new Vector3(0, 1, 0), G = 9.81;
const MOUNT_REACH = 1.25;       // m a partir do banco: distância para subir
const STAND_FOLDED = 1.35;      // rad: descanso recolhido, para trás
const STAND_TIME = 0.45;        // s
const REST_LEAN = 0.055;        // rad: parada com o pé esquerdo no chão
const FOOT_UP = 1.6;            // m/s: acima disso os pés sobem para as pedaleiras
const _q = new Quaternion();

const approach = (from, to, step) => from + clamp(to - from, -step, step);

/** Subir na moto no lugar das portas de um carro (mesma interface de Openings.js, sem nada que abra). */
class Saddle {
  constructor(config) {
    this.z = config.rider.hip[1];
    this.list = [], this.groups = [], this.pieces = [], this.byId = {};
    this.flags = 0;
    this.anyOpen = false, this.blocking = null;
    this.spot = { id: 'moto', open: true };
  }

  get() { return null; }
  update() {}
  reset() {}
  closeAll() {}

  /** Perto do banco, de qualquer lado. */
  nearest(body, s) {
    const dx = s.x + Math.sin(s.h) * this.z - body.x, dz = s.z + Math.cos(s.h) * this.z - body.z;
    return Math.abs((body.y || 0) - (s.groundY || 0)) < 1.2 && dx * dx + dz * dz < MOUNT_REACH * MOUNT_REACH ? this.spot : null;
  }
}

/**
 * Parte visual de uma motocicleta: o garfo gira com a roda da frente no eixo inclinado da direção, as duas rodas rodam, a moto
 * inteira deita nas curvas em torno do contato com o chão e o descanso abre e fecha. Quem pilota é filho de `model` (deita
 * junto); a pose dele é de Character.js, a partir de config.rider.
 *
 * Tem a mesma interface pública de Vehicle.js, para o jogo, a sala online e as vagas usarem os dois. O que é só de carro
 * (portas, kit, rodas trocadas, altura, neon, propulsores, cofre do motor) responde sem fazer nada.
 */
export class Motorcycle {
  /** @param remote true: de outro jogador ou exposta (sem holofotes) */
  constructor(gltf, config, { remote = false } = {}) {
    this.config = config;
    this.remote = remote;
    this.isMotorcycle = true;
    this.root = new Group();
    this.model = new Group();           // deita e segue o piso
    this.root.add(this.model);
    this.ownedGeometries = new Set();
    this.paintMaterials = [];
    this.materials = { tail: [], head: null, reverse: null, indicators: {}, paint: null };

    const scene = gltf.scene.clone(true), copies = new Map();
    const copy = m => copies.get(m) || copies.set(m, copyMaterial(m, m.name.startsWith(config.paintMaterial) ? m.name : null)).get(m);   // Moto_Pintura e Moto_Pintura_Textura
    scene.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material); });
    this.#assemble(scene);
    this.#setupMaterials([...copies.values()]);
    for (const g of prepareGlass(this.root)) this.ownedGeometries.add(g);
    for (const m of this.paintMaterials) {
      polishPaint(m);
      const mask = m.map && paintMaskFor(m.map, config.paintMask);
      if (mask) maskedPaint(m, mask);
    }
    lightCar(this.root);
    this.#setupHeadlights();
    this.root.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
    for (const light of this.headlights) light.layers.enable(RENDER_LAYERS.WORLD);

    this.openings = new Saddle(config);
    this.bodyKit = [];
    this.wheelsMounted = null;
    this._grip = null;                  // não há volante: as mãos vão para os punhos (Character.js)
    const [front, rear] = [config.wheels.front, config.wheels.rear];
    this.radius = [front.radius, rear.radius];
    this.axleZ = [front.at[1], rear.at[1]];
    this.spin = [0, 0];
    this.steer = 0;
    this.lean = 0;
    this.leanSpeed = 0;
    this.standOut = 1;                  // 1 no chão, 0 recolhido
    this.parked = false;                // oficina: fica no descanso mesmo com o piloto
    this.footDown = 1;                  // 1: pé esquerdo no chão
    this.gripMatrix = new Matrix4();    // punhos: do referencial da moto (config.rider.grip) para o mundo, girando com o guidão
    this.gripRest = new Matrix4().copy(this.steering.matrixWorld).invert();
    this.ground = null;                 // altura suavizada do piso em cada roda
    this.lastYaw = null;
    this.electrics = {};
    this.lod = new CarLod(this.root, config.bodyHalfSize, remote ? 1 : 0, () => this.frames, () => false);
  }

  /** Separa o que se mexe: cada parte num grupo com a origem no seu eixo. */
  #assemble(scene) {
    const { steer, wheels } = this.config, find = name => scene.getObjectByName(name) || new Group();
    const frame = find('Quadro'), fork = find('Guidao'), front = find(wheels.front.name), rear = find(wheels.rear.name), stand = find('Cavalete');
    this.model.add(scene);
    this.root.updateMatrixWorld(true);
    const group = (name, [y, z], parent) => {
      const g = new Group();
      g.name = name;
      g.position.set(0, y, z);
      parent.add(g);
      return g;
    };
    this.steering = group('Direcao', steer, this.model);
    this.steering.quaternion.copy(fork.quaternion);        // y local = eixo da direção
    this.steeringRest = fork.quaternion.clone();
    this.frontWheel = group('Roda_F', wheels.front.at, this.model);
    this.rearWheel = group('Roda_T', wheels.rear.at, this.model);
    this.stand = group('Descanso', [stand.position.y, stand.position.z], this.model);
    this.stand.position.x = stand.position.x;
    this.root.updateMatrixWorld(true);
    this.steering.attach(fork), this.frontWheel.attach(front), this.rearWheel.attach(rear), this.stand.attach(stand);
    const hub = new Group();                                // o eixo da frente: vai com o garfo, e a roda gira dentro dele
    hub.position.copy(this.frontWheel.position);
    this.model.add(hub);
    this.root.updateMatrixWorld(true);
    this.steering.attach(hub);
    hub.add(this.frontWheel);
    this.frontWheel.position.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    this.#splitIndicators();
    this.model.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    this.frames = [
      { node: this.model, skip: new Set([this.steering, this.rearWheel, this.stand]) },
      { node: this.steering, skip: new Set([this.frontWheel]) },
      { node: this.frontWheel }, { node: this.rearWheel }, { node: this.stand },
    ];
    this.frameObject = frame;
  }

  /** As setas dos dois lados vêm no mesmo material: cada triângulo vai para o lado em que está. */
  #splitIndicators() {
    const found = [];
    this.model.traverse(o => { if (o.isMesh && o.material.name === this.config.lights.indicator) found.push(o); });
    for (const mesh of found) {
      const geo = toFloatGeometry(mesh.geometry);
      geo.applyMatrix4(mesh.matrixWorld);                   // a raiz está na origem: o mundo é o referencial da moto
      for (const [side, part] of splitBySide(geo)) {
        const material = this.materials.indicators[side] ||= mesh.material.clone(), piece = new Mesh(part, material);
        this.model.add(piece);
        this.ownedGeometries.add(part);
        mesh.parent.attach(piece);
      }
      mesh.removeFromParent();
    }
  }

  #setupMaterials(copies) {
    const { lights, paintMaterial: paintName, customizableParts } = this.config, m = this.materials;
    for (const material of copies) {
      const name = material.name;
      if (/Vidro/.test(name)) Object.assign(material, { transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide, roughness: 0.04, metalness: 0.2 });
      if (name === lights.tail) {
        Object.assign(material, { emissive: new Color(16718352), emissiveIntensity: 0.15 });
        if (material.map) material.emissiveMap = material.map;
        m.tail.push(material);
      }
      if (name === lights.head) material.emissive = new Color(16773846), material.emissiveIntensity = 0.05, m.head = material;
      if (name.startsWith(paintName)) this.paintMaterials.push(m.paint = material);
    }
    for (const material of Object.values(m.indicators)) material.emissive = new Color(16742912), material.emissiveIntensity = 0;
    this.model.traverse(o => { if (o.isMesh && /Vidro/.test(o.material.name)) o.renderOrder = 2; });
    this.customizableParts = this.paintMaterials.length
      ? customizableParts.map(part => ({ ...part, object: this.frameObject, meshes: [], materials: this.paintMaterials, paintMaterials: this.paintMaterials })) : [];
  }

  /** Dois holofotes juntos, como os dos carros: a cena tem sempre o mesmo número de luzes e os shaders servem para os dois. */
  #setupHeadlights() {
    this.headlights = [];
    if (this.remote) return;
    const [x, y, z] = this.config.lights.headlightOffset;
    for (const side of [-1, 1]) {
      const light = new SpotLight(16773846, 0, 70, 0.5, 0.7, 2);
      light.userData.side = side;
      light.visible = false;
      light.position.set(side * x, y, z);
      this.model.add(light, light.target);
      this.headlights.push(light);
    }
  }

  // ------------------------------------------------------------------ aparência
  /** @param look { colors: { Pintura: '#rrggbb' }, skin } */
  applyLook(look) {
    const hex = legendPaint(look?.skin) || look?.colors?.Pintura || this.config.colors?.[0];
    if (hex) this.setColor(hex);
  }

  setColor(hex) {
    for (const m of this.paintMaterials) paintMaterial(m, hex);
  }

  setSkin(id) {
    this.applyLook({ skin: id });
  }

  partColor() {
    return this.paintMaterials[0] ? '#' + this.paintMaterials[0].color.getHexString() : null;
  }

  setCastShadow(on) {
    this.lod.setCastShadow(on);
  }

  // ---- só de carro
  get doorTarget() { return 0; }
  set doorTarget(_) {}
  get passengerDoor() { return null; }
  get passengerDoorTarget() { return 0; }
  set passengerDoorTarget(_) {}
  get thrusterNozzles() { return null; }
  setEngine() {}
  setNeon() {}
  setNeonNight() {}
  setFairyLights() {}
  setThrusters() {}
  updateThrusters() {}
  setRideHeight() {}
  setBodyKit() {}
  setWheels() {}

  /** Volta ao repouso (posta no estúdio, teletransportada). */
  settle() {
    this.ground = null;
    this.lastYaw = null;
    this.lean = this.leanSpeed = 0;
  }

  /** Alguém no banco? (quem pilota é filho de `model`) */
  get ridden() {
    if (this.parked) return false;       // na oficina: no descanso
    for (const o of this.model.children) if (o.userData.isCharacter) return true;
    return false;
  }

  // ------------------------------------------------------------------ quadro
  update(dt, ctrl) {
    const s = ctrl.state, v = s.vf || 0, W = s.omega, ridden = this.ridden, first = this.lastYaw === null;
    this.root.position.set(s.x, s.groundY || 0, s.z);
    this.root.rotation.y = s.h;

    // guinada: a da física ou, sem ela (outros jogadores), a do rumo entre dois quadros
    const turned = first || !(dt > 0) ? 0 : angleDiff(s.h, this.lastYaw) / dt;
    this.lastYaw = s.h;
    const rate = clamp(s.r ?? turned, -4, 4), max = this.config.leanMax;
    // deitada o bastante para o peso equilibrar a curva; parada, no descanso ou no pé esquerdo
    const slow = Math.max(0, 1 - Math.abs(v) / FOOT_UP);
    const want = ridden ? clamp(Math.atan(v * rate / G), -max, max) + REST_LEAN * slow : this.config.parkLean;
    if (first) this.lean = want, this.standOut = ridden ? 0 : 1;
    for (let t = Math.min(dt, 0.1); t > 0; t -= 0.02) {     // mola amortecida: entra e sai da curva sem tranco
      const h = Math.min(t, 0.02);
      this.leanSpeed += ((want - this.lean) * 90 - this.leanSpeed * 17) * h;
      this.lean += this.leanSpeed * h;
    }
    this.standOut = approach(this.standOut, ridden ? 0 : 1, dt / STAND_TIME);
    this.footDown = approach(this.footDown, ridden && Math.abs(v) < FOOT_UP ? 1 : 0, dt / 0.25);

    this.#followGround(dt, s);
    this.model.rotation.set(this.pitch + (s.pitch || 0) * 1.4, 0, -this.lean, 'YXZ');

    this.spin[0] += (W ? (W[0] + W[1]) / 2 : v / this.radius[0]) * dt;
    this.spin[1] += (W ? (W[2] + W[3]) / 2 : v / this.radius[1]) * dt;
    this.frontWheel.rotation.x = this.spin[0], this.rearWheel.rotation.x = this.spin[1];
    // parada no descanso, o guidão cai para a esquerda
    const turn = ridden ? -clamp((s.steer || 0) * 1.1, -0.62, 0.62) : this.config.parkLean ? 0.3 : 0;
    this.steer += (turn - this.steer) * (first ? 1 : Math.min(1, dt * 12));
    this.steering.quaternion.copy(this.steeringRest).multiply(_q.setFromAxisAngle(UP, this.steer));
    this.stand.rotation.x = STAND_FOLDED * (1 - this.standOut);

    this.applyElectrics(ctrl, dt);
    this.root.updateMatrixWorld(true);
    this.gripMatrix.multiplyMatrices(this.steering.matrixWorld, this.gripRest);
  }

  /** Cada roda no piso embaixo dela: a moto inteira sobe e inclina entre as duas (guias, ladeiras). */
  #followGround(dt, s) {
    this.pitch = 0;
    this.model.position.y = 0;
    if (!Vehicle.groundAt || this.suspensionOff || s.groundY === undefined) return void (this.ground = null);
    const sh = Math.sin(s.h), ch = Math.cos(s.h), g = this.ground, next = this.axleZ.map(z => Vehicle.groundAt(s.x + sh * z, s.z + ch * z, s.groundY));
    if (next.some(y => !(Math.abs(y - s.groundY) < 0.6))) return void (this.ground = null);   // fora do piso (elevador, teletransporte)
    // o contorno do pneu e a suspensão arredondam os degraus
    const k = g && g.every((y, i) => Math.abs(y - next[i]) < 0.5) ? 1 - Math.exp(-dt * (14 + Math.abs(s.vf || 0) * 1.2)) : 1;
    this.ground = next.map((y, i) => (k === 1 ? y : g[i] + (y - g[i]) * k));
    const [f, r] = this.ground, [zf, zr] = this.axleZ;
    this.pitch = Math.atan2(r - f, zf - zr);
    this.model.position.y = r + (f - r) * -zr / (zf - zr) - s.groundY;
  }

  applyElectrics(ctrl, dt = 1) {
    const on = electricalState(ctrl, this.electrics), mode = on.lights, high = mode === 2, m = this.materials;
    for (const tail of m.tail) tail.emissiveIntensity = on.brake ? 3 : mode ? 0.7 : 0.15;
    if (m.head) m.head.emissiveIntensity = [0.05, 2.5, 4][mode];
    for (const light of this.headlights) {
      const side = light.userData.side;
      light.intensity += ([0, 2200, 1.05e4][mode] - light.intensity) * Math.min(1, dt * 12);
      light.visible = mode > 0 || light.intensity > 1;
      light.angle = high ? 0.42 : 0.5;
      light.distance = high ? 140 : 70;
      light.target.position.set(side * 0.3, 0, high ? 30 : 14);
    }
    if (m.indicators.L) m.indicators.L.emissiveIntensity = on.left ? 4 : 0;
    if (m.indicators.R) m.indicators.R.emissiveIntensity = on.right ? 4 : 0;
  }

  dispose() {
    this.disposed = true;
    this.lod.dispose();
    for (const o of [...this.model.children]) if (o.userData.isCharacter) o.removeFromParent();   // materiais compartilhados
    const materials = new Set();
    this.root.traverse(o => { if (o.material) for (const m of [].concat(o.material)) materials.add(m); });
    for (const m of materials) m.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    this.root.removeFromParent();
  }
}
