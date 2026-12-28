import {
  CanvasTexture, CircleGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera,
  PlaneGeometry, Quaternion, RingGeometry, SRGBColorSpace, Scene, Vector3, WebGLRenderTarget,
} from 'three';
import { useCityLight } from '../vehicles/CityLight.js';
import { AircraftView } from './AircraftView.js';

const FLOOR = 0x1a1e21, BACK = 0x101416;
const FLIP = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI), _q = new Quaternion(), Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/**
 * Hangar de demonstração da loja: um avião só, girando, no lugar do mundo na tela. Existe entre abrir e fechar o painel; o
 * modelo é carregado ao ser escolhido e descartado ao trocar ou sair.
 */
export class AircraftStudio {
  constructor(environmentMap, library) {
    this.library = library;
    const s = this.scene = new Scene();
    s.background = new Color(BACK), s.fog = new Fog(BACK, 34, 90);
    s.environment = environmentMap, s.environmentIntensity = 0.9;
    this.camera = new PerspectiveCamera(30, 1, 0.05, 200);
    this.camera.layers.enableAll();
    const key = new DirectionalLight(0xfff3e2, 2.4), rim = new DirectionalLight(0xbfd8ff, 1.5);
    key.position.set(-7, 12, 9), rim.position.set(9, 7, -10);
    this.floor = new Mesh(new CircleGeometry(80, 64), new MeshStandardMaterial({ color: FLOOR, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.35 }));
    this.ring = new Mesh(new RingGeometry(0.985, 1, 96), new MeshBasicMaterial({ color: 0xffc400 }));
    this.shadow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    for (const o of [this.floor, this.ring, this.shadow]) o.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.004, this.shadow.position.y = 0.008;
    s.add(key, rim, new HemisphereLight(0xe4ecf0, 0x23282b, 0.9), this.floor, this.ring, this.shadow);
    s.traverse(o => o.layers.enableAll());
    this.view = null, this.serial = 0, this.loading = false;
    this.yaw = 0.7, this.pitch = 0.16, this.zoom = 1, this.idle = 9, this.cabin = false;
    this.look = { engine: true, throttle: 0.05, gear: 1, flaps: 0, surfaces: { pitch: 0, roll: 0, yaw: 0 }, spin: [0, 0, 0], compress: [0.06, 0.06, 0.06], steer: 0 };
    this.t = 0;
  }

  /** Mostra o modelo; false se outro pedido passou na frente. */
  async show(id, color) {
    if (this.view?.id === id) return this.view.setColor(color), true;
    const serial = ++this.serial;
    this.loading = true;
    let gltf;
    try {
      gltf = await this.library.acquire(id);
    } catch (err) {
      if (serial === this.serial) this.loading = false;
      throw err;
    }
    if (serial !== this.serial) return this.library.release(id), false;
    this.#drop();
    const v = this.view = new AircraftView(gltf, id, { color, shadows: false }), cfg = v.config;
    v.forced = 0, v.setLevel(0);
    this.scene.add(v.root);
    v.root.traverse(o => o.layers.enableAll());
    this.cabin = false, this.zoom = 1, this.loading = false;
    const size = Math.max(cfg.length, cfg.span);
    this.ring.scale.setScalar(size * 0.72), this.shadow.scale.set(cfg.span * 1.15, cfg.length * 1.15, 1);
    return true;
  }

  #drop() {
    if (!this.view) return;
    this.view.dispose(), this.library.release(this.view.id), this.view = null;
  }

  orbit(dx, dy) {
    this.idle = 0;
    this.yaw -= dx * 0.006, this.pitch = clamp(this.pitch + dy * 0.004, this.cabin ? -0.7 : 0.03, this.cabin ? 0.6 : 1.2);
  }

  setCabin(on) { this.cabin = on, this.yaw = on ? 0 : 0.7, this.pitch = on ? 0.05 : 0.16, this.idle = 0; }

  /** @param frame { left, right, bottom } px cobertos pelo painel */
  update(dt, frame) {
    this.t += dt, this.idle += dt;
    const v = this.view, cam = this.camera, w = innerWidth, h = innerHeight;
    if (!this.cabin && this.idle > 3) this.yaw += dt * 0.16;
    cam.aspect = w / h;
    if (!v) { cam.position.set(0, 3, 20), cam.lookAt(0, 1, 0), cam.updateProjectionMatrix(); return; }
    // demonstração: superfícies de comando se mexem devagar
    const s = this.look.surfaces, k = this.idle > 0.4 ? 1 : 0.6;
    s.roll = Math.sin(this.t * 0.9) * 0.8 * k, s.pitch = Math.sin(this.t * 0.7) * 0.7 * k, s.yaw = Math.sin(this.t * 0.5) * 0.7 * k;
    v.apply(this.look, dt);
    v.root.updateMatrixWorld(true);
    if (this.cabin) {
      v.point('Olho', cam.position);
      cam.quaternion.copy(FLIP).multiply(_q.setFromAxisAngle(Y, this.yaw)).multiply(_q.setFromAxisAngle(X, -this.pitch));
      cam.fov = 68, cam.clearViewOffset();
    } else {
      const c = v.config, fw = Math.max(240, w - frame.left - frame.right), fh = Math.max(180, h - frame.bottom);
      const tan = Math.tan(15 * Math.PI / 180), size = Math.hypot(c.length, c.span) * 0.56, r = Math.max(size / tan * (h / fw), (c.height * 0.5 + size * 0.42) / tan * (h / fh)) * this.zoom * 0.88;
      const cp = Math.cos(this.pitch);
      cam.position.set(Math.sin(this.yaw) * cp * r, c.height * 0.42 + Math.sin(this.pitch) * r, Math.cos(this.yaw) * cp * r);
      cam.lookAt(0, c.height * 0.42, 0), cam.fov = 30;
      cam.setViewOffset(w, h, (frame.right - frame.left) / 2, frame.bottom / 2, w, h);
    }
    cam.updateProjectionMatrix();
  }

  render(renderer) {
    renderer.info.reset();
    useCityLight(this.scene);
    renderer.render(this.scene, this.camera);
  }

  /** Foto recortada (fundo transparente) do avião de três quartos, para os painéis: tools/gerar_fotos_avioes.mjs. */
  async photo(renderer, id, color, w = 512, h = 288) {
    await this.show(id, color);
    const v = this.view, c = v.config, cam = this.camera, rt = new WebGLRenderTarget(w * 2, h * 2, { samples: 4, colorSpace: SRGBColorSpace });
    this.look.engine = false, this.look.surfaces = { pitch: 0, roll: 0, yaw: 0 }, v.rpm = 0, v.apply(this.look, 0.001);
    for (const o of [this.floor, this.ring, this.shadow]) o.visible = false;
    this.scene.background = this.scene.fog = null;
    const r = Math.hypot(c.length, c.span) * 1.02;
    cam.clearViewOffset(), cam.fov = 26, cam.aspect = w / h, cam.updateProjectionMatrix();
    cam.position.set(r * 1.25, c.height * 0.5 + r * 0.42, r * 1.25), cam.lookAt(0, c.height * 0.42, 0), cam.zoom = 1;
    const alpha = renderer.getClearAlpha(), px = new Uint8Array(w * h * 16), cv = document.createElement('canvas'), tone = renderer.toneMapping;
    renderer.setClearAlpha(0), renderer.setRenderTarget(rt), renderer.clear();
    renderer.render(this.scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, w * 2, h * 2, px);
    renderer.setRenderTarget(null), renderer.setClearAlpha(alpha), renderer.toneMapping = tone, rt.dispose();
    cv.width = w * 2, cv.height = h * 2;
    const g = cv.getContext('2d'), img = g.createImageData(w * 2, h * 2), row = w * 8;
    // o alvo vem de cabeça para baixo
    for (let y = 0; y < h * 2; y++) img.data.set(px.subarray((h * 2 - 1 - y) * row, (h * 2 - y) * row), y * row);
    g.putImageData(img, 0, 0);
    // recorta no contorno do avião
    let x0 = w * 2, x1 = 0, y0 = h * 2, y1 = 0;
    for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) if (img.data[(y * w * 2 + x) * 4 + 3] > 20) x0 = Math.min(x0, x), x1 = Math.max(x1, x), y0 = Math.min(y0, y), y1 = Math.max(y1, y);
    const out = document.createElement('canvas');
    out.width = 420, out.height = Math.round(420 * (y1 - y0) / (x1 - x0));
    const o = out.getContext('2d');
    o.imageSmoothingQuality = 'high', o.drawImage(cv, x0, y0, x1 - x0, y1 - y0, 0, 0, out.width, out.height);
    return out.toDataURL('image/webp', 0.88);
  }

  dispose() {
    this.serial++;
    this.#drop();
    for (const o of [this.floor, this.ring, this.shadow]) o.geometry.dispose(), o.material.map?.dispose(), o.material.dispose();
    this.scene.environment = null;
  }
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.filter = 'blur(7px)', g.fillStyle = 'rgba(0,0,0,.78)';
  g.fillRect(55, 12, 18, 104), g.fillRect(12, 52, 104, 20), g.fillRect(40, 100, 48, 9);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
