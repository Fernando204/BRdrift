import {
  CircleGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, RingGeometry, Scene,
} from 'three';
import { createVehicle } from './createVehicle.js';
import { useCityLight } from './CityLight.js';
import { vehicleConfig } from './registry.js';

const BACK = 0x14110e, FLOOR = 0x24201c;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Bancada de demonstração da loja de motos: uma moto só, girando, no lugar do mundo na tela. Existe entre abrir e fechar o
 * painel; o modelo vem do cache do jogo (VehicleSystem) e é devolvido ao trocar ou sair.
 */
export class MotoStudio {
  /** @param vehicles VehicleSystem (acquireModel/releaseModel) */
  constructor(environmentMap, vehicles) {
    this.vehicles = vehicles;
    const s = this.scene = new Scene();
    s.background = new Color(BACK), s.fog = new Fog(BACK, 9, 24);
    s.environment = environmentMap, s.environmentIntensity = 0.95;
    this.camera = new PerspectiveCamera(30, 1, 0.05, 60);
    this.camera.layers.enableAll();
    const key = new DirectionalLight(0xfff0dc, 2.6), rim = new DirectionalLight(0xffb27a, 1.7);
    key.position.set(-3, 5, 4), rim.position.set(4, 3, -5);
    this.floor = new Mesh(new CircleGeometry(26, 48), new MeshStandardMaterial({ color: FLOOR, roughness: 0.6, metalness: 0.1, envMapIntensity: 0.35 }));
    this.ring = new Mesh(new RingGeometry(1.5, 1.525, 96), new MeshBasicMaterial({ color: 0xff7a1a }));
    this.shadow = new Mesh(new CircleGeometry(1, 32), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false }));
    for (const o of [this.floor, this.ring, this.shadow]) o.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.003, this.shadow.position.y = 0.004;
    s.add(key, rim, new HemisphereLight(0xf2eae0, 0x2a241f, 0.95), this.floor, this.ring, this.shadow);
    s.traverse(o => o.layers.enableAll());
    this.id = null, this.bike = null, this.serial = 0, this.loading = false;
    this.yaw = 0.95, this.pitch = 0.14, this.zoom = 1, this.idle = 9;
    this.pose = { state: { x: 0, z: 0, h: 0, vf: 0, steer: 0, pitch: 0, roll: 0, brake: false, reverse: false }, lightsMode: 1 };
  }

  /** Mostra o modelo nesta cor; false se outro pedido passou na frente. */
  async show(id, color) {
    if (this.id === id) return this.setColor(color), true;
    const serial = ++this.serial;
    this.loading = true;
    let gltf;
    try {
      gltf = await this.vehicles.acquireModel(id);
    } catch (err) {
      if (serial === this.serial) this.loading = false;
      throw err;
    }
    if (serial !== this.serial) return this.vehicles.releaseModel(id), false;
    this.#drop();
    this.id = id, this.loading = false, this.zoom = 1;
    const v = this.bike = createVehicle(gltf, vehicleConfig(id), { remote: true, assets: this.vehicles.assets });
    v.suspensionOff = true;
    this.scene.add(v.root);
    this.setColor(color);
    v.update(0, this.pose);
    v.root.traverse(o => o.layers.enableAll());
    const [hw, hl] = v.config.bodyHalfSize;
    this.shadow.scale.set(hw * 0.75, hl * 0.95, 1);
    return true;
  }

  setColor(color) { this.bike?.applyLook({ colors: color ? { Pintura: color } : {} }); }

  #drop() {
    if (!this.bike) return;
    this.bike.dispose(), this.vehicles.releaseModel(this.id);
    this.bike = this.id = null;
  }

  orbit(dx, dy) {
    this.idle = 0;
    this.yaw -= dx * 0.007, this.pitch = clamp(this.pitch + dy * 0.004, 0.02, 1.2);
  }

  /** @param frame { left, right, bottom } px cobertos pelo painel */
  update(dt, frame) {
    this.idle += dt;
    if (this.idle > 3) this.yaw += dt * 0.25;
    const cam = this.camera, w = innerWidth, h = innerHeight, fw = Math.max(200, w - frame.left - frame.right), fh = Math.max(160, h - frame.bottom);
    const r = Math.max(1.32 * (h / fw), 0.86 * (h / fh)) / Math.tan(Math.PI / 12) * this.zoom, cp = Math.cos(this.pitch);
    cam.aspect = w / h;
    cam.position.set(Math.sin(this.yaw) * cp * r, 0.55 + Math.sin(this.pitch) * r, Math.cos(this.yaw) * cp * r);
    cam.lookAt(0, 0.55, 0);
    cam.setViewOffset(w, h, (frame.right - frame.left) / 2, frame.bottom / 2, w, h);
    cam.updateProjectionMatrix();
    this.scene.fog.near = r + 3, this.scene.fog.far = r + 20;
  }

  render(renderer) {
    renderer.info.reset();
    useCityLight(this.scene);
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.serial++;
    this.#drop();
    for (const o of [this.floor, this.ring, this.shadow]) o.geometry.dispose(), o.material.dispose();
    this.scene.environment = null;
  }
}
