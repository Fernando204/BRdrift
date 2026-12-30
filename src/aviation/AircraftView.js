import {
  CanvasTexture, CircleGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, Quaternion, SRGBColorSpace, Vector3,
} from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { siteLit } from '../core/VehicleLights.js';
import { aircraftConfig } from './aircraft.config.js';

/**
 * Modelos dos aviões: carregados quando alguém precisa e descartados quando ninguém mais usa (contagem de uso). Todas as
 * unidades do mesmo modelo dividem geometrias e materiais; só a pintura e a tela do painel são de cada uma.
 */
export class AircraftLibrary {
  constructor(assets) {
    this.assets = assets;
    this.uses = new Map();
  }

  async acquire(id) {
    const cfg = aircraftConfig(id);
    if (!cfg) throw new Error('Avião desconhecido: ' + id);
    this.uses.set(id, (this.uses.get(id) || 0) + 1);
    try {
      return await this.assets.loadGLTF(cfg.url);
    } catch (err) {
      this.release(id);
      throw err;
    }
  }

  release(id) {
    const n = (this.uses.get(id) || 0) - 1;
    if (n > 0) return void this.uses.set(id, n);
    this.uses.delete(id);
    this.assets.release(aircraftConfig(id).url);
  }
}

/** Distâncias (m) para trocar o modelo completo pelos simplificados, por porte. */
const LOD1_AT = 5.5, LOD2_AT = 18, GONE_AT = 230;        // × envergadura
const _v = new Vector3(), _q = new Quaternion(), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
let discTexture = null;

/** Hélice girando: um disco quase transparente com as pás borradas. */
function propTexture() {
  if (discTexture) return discTexture;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), i = (y * S + x) * 4;
    const streak = 0.5 + 0.5 * Math.cos(a * 2), edge = r > 0.9 && r < 0.97 ? 0.3 : 0;
    const alpha = r > 0.985 ? 0 : (0.09 + 0.17 * streak ** 6) * Math.min(1, r * 4) + edge * 0.45;
    const tip = r > 0.88 && r < 0.96;
    img.data[i] = tip ? 235 : 60, img.data[i + 1] = tip ? 215 : 62, img.data[i + 2] = tip ? 190 : 66, img.data[i + 3] = alpha * 255;
  }
  g.putImageData(img, 0, 0);
  discTexture = new CanvasTexture(c);
  discTexture.colorSpace = SRGBColorSpace;
  return discTexture;
}

/**
 * Um avião em cena: posição, superfícies de comando, trem, hélices e nível de detalhe.
 * `apply(estado)` recebe { surfaces: {pitch, roll, yaw}, flaps, gear, throttle, spin: [voltas das rodas], compress: [...], steer }.
 */
export class AircraftView {
  /** @param screen textura do painel (só no avião de quem pilota) */
  constructor(gltf, id, { color = '#f4f4f2', shadows = true } = {}) {
    this.id = id;
    this.config = aircraftConfig(id);
    this.root = new Group();
    this.root.name = 'aviao_' + id;
    this.model = gltf.scene.clone(true);
    this.root.add(this.model);
    this.owned = [];
    this.level = -1;
    this.turn = 0;
    this.rpm = 0;
    this.forced = null;
    this.nodes = {};
    this.full = [];
    this.model.traverse(o => { if (o.name && !this.nodes[o.name]) this.nodes[o.name] = o; });
    const top = this.model.children.length === 1 && !this.model.children[0].isMesh && this.model.children[0].children.length > 3 ? this.model.children[0] : this.model;
    this.lods = [null, this.nodes.LOD1, this.nodes.LOD2];
    const props = new Set(this.config.engine.props);
    for (const o of top.children) if (o !== this.nodes.LOD1 && o !== this.nodes.LOD2 && !props.has(o.name)) this.full.push(o);
    this.paints = [];
    this.#materials(color, shadows);
    this.rest = {};
    for (const n of ['Aileron_E', 'Aileron_D', 'Flap_E', 'Flap_D', 'Profundor_E', 'Profundor_D', 'Leme', 'Manche_E', 'Manche_D', 'Trem_N', 'Trem_E', 'Trem_D', 'Roda_N', 'Roda_E', 'Roda_D', ...props]) {
      const o = this.nodes[n];
      if (o) this.rest[n] = { q: o.quaternion.clone(), p: o.position.clone() };
    }
    this.#discs();
    this.setLevel(0);
  }

  #materials(color, shadows) {
    const paint = new Color(color), copies = new Map();
    this.model.traverse(o => {
      o.layers.set(RENDER_LAYERS.VEHICLE);
      if (!o.isMesh) return;
      const glass = o.material.transparent;
      o.castShadow = shadows && !glass, o.receiveShadow = !glass;
      if (glass) o.renderOrder = 3;
      if (o.material.name !== 'Pintura') return;
      let m = copies.get(o.material);
      if (!m) copies.set(o.material, m = o.material.clone()), m.color.copy(paint), this.owned.push(m), this.paints.push(m);
      o.material = m;
    });
    this.model.traverse(o => { if (o.isMesh) siteLit(o.material); });
  }

  setColor(color) { for (const m of this.paints) m.color.set(color); }

  /** Instrumentos na tela do painel (textura do FlightDeck). */
  setScreen(texture) {
    this.model.traverse(o => {
      if (!o.isMesh || o.material.name !== 'Tela') return;
      const m = new MeshBasicMaterial({ map: texture, toneMapped: false });
      m.name = 'TelaViva';
      this.owned.push(m), o.material = m;
    });
  }

  #discs() {
    this.discs = [], this.blades = [];        // pás: somem quando o disco aparece; o cubo continua
    if (this.config.engine.type !== 'prop') return;
    const radius = this.id === 'sabia' ? 0.95 : 1;
    for (const n of this.config.engine.props) {
      const hub = this.nodes[n], mat = new MeshBasicMaterial({ map: propTexture(), transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, opacity: 0 });
      const disc = new Mesh(new CircleGeometry(radius, 40), mat);
      disc.position.copy(hub.position), disc.position.z += 0.05;
      disc.layers.set(RENDER_LAYERS.VEHICLE), disc.renderOrder = 4, disc.visible = false;
      hub.parent.add(disc);
      this.owned.push(mat, disc.geometry), this.discs.push(disc);
      hub.traverse(o => { if (o.isMesh && /^(Preto|LuzBranca)$/.test(o.material.name)) this.blades.push(o); });
    }
  }

  get visible() { return this.root.visible; }

  setLevel(level) {
    if (level === this.level) return;
    this.level = level;
    this.root.visible = level < 3;
    for (const o of this.full) o.visible = level === 0;
    if (this.lods[1]) this.lods[1].visible = level === 1;
    if (this.lods[2]) this.lods[2].visible = level === 2;
    for (const n of this.config.engine.props) if (this.nodes[n]) this.nodes[n].visible = level < 2;
  }

  /** Escolhe o nível pela distância da câmera (com uma folga, para não piscar no limite). */
  updateLod(camera) {
    if (this.forced !== null) return this.setLevel(this.forced);
    const d = camera.position.distanceTo(this.root.position) / (this.config.span * (camera.fov ? 62 / camera.fov : 1)), k = this.level;
    const pick = d < LOD1_AT ? 0 : d < LOD2_AT ? 1 : d < GONE_AT ? 2 : 3;
    if (pick > k && d < [LOD1_AT, LOD2_AT, GONE_AT][k] * 1.12) return;
    this.setLevel(pick);
  }

  place(position, quaternion) {
    this.root.position.copy(position);
    this.root.quaternion.copy(quaternion);
  }

  #turn(name, axis, angle, axis2 = null, angle2 = 0) {
    const o = this.nodes[name], r = this.rest[name];
    if (!o || !r) return;
    o.quaternion.copy(r.q).multiply(_q.setFromAxisAngle(axis, angle));
    if (axis2) o.quaternion.multiply(_q.setFromAxisAngle(axis2, angle2));
  }

  apply(s, dt) {
    const cfg = this.config, jet = cfg.engine.type === 'jet';
    // hélice ou ventoinha: parada com o motor desligado, marcha lenta a 22% e o disco a partir daí
    const want = s.engine ? 0.22 + 0.78 * s.throttle : 0;
    this.rpm += (want - this.rpm) * Math.min(1, dt * (s.engine ? 1.6 : 0.7));
    this.turn = (this.turn + this.rpm * (jet ? 31 : 34) * dt) % (Math.PI * 2);
    const blur = jet ? 0 : Math.min(1, Math.max(0, (this.rpm - 0.1) / 0.12));
    for (const n of cfg.engine.props) this.#turn(n, Z, this.turn);
    this.discs.forEach((d, i) => {
      d.visible = blur > 0 && this.level < 3, d.material.opacity = blur, d.rotation.z = -this.turn * 0.35;
    });
    for (const b of this.blades) b.visible = blur < 0.75;
    if (this.level > 0) return;
    const { pitch, roll, yaw } = s.surfaces;
    this.#turn('Profundor_E', X, pitch * 0.44), this.#turn('Profundor_D', X, pitch * 0.44);
    this.#turn('Aileron_E', X, -roll * 0.36), this.#turn('Aileron_D', X, roll * 0.36);
    this.#turn('Leme', X, yaw * 0.42);
    this.#turn('Flap_E', X, -s.flaps * 0.62), this.#turn('Flap_D', X, -s.flaps * 0.62);
    for (const n of ['Manche_E', 'Manche_D']) this.#turn(n, X, -pitch * (cfg.taildragger ? 0.22 : 0.12), Z, roll * (cfg.taildragger ? 0.25 : 0.95));
    this.#gear(s);
  }

  #gear(s) {
    const g = this.config.gear, up = 1 - s.gear;
    if (g.retract) {
      const k = up * up * (3 - 2 * up);
      this.#turn('Trem_N', X, -k * 1.62), this.#turn('Trem_E', Z, -k * 1.5), this.#turn('Trem_D', Z, k * 1.5);
      for (const n of ['Trem_N', 'Trem_E', 'Trem_D']) if (this.nodes[n]) this.nodes[n].visible = up < 0.98;
    }
    g.wheels.forEach((w, i) => {
      const turn = w.steer ? -(s.steer || 0) * w.steer : 0, o = this.nodes[w.node], r = this.rest[w.node];
      if (!o) return;
      o.quaternion.copy(r.q);
      if (turn) o.quaternion.premultiply(_q.setFromAxisAngle(_v.set(0, 1, 0), turn));
      o.quaternion.multiply(_q.setFromAxisAngle(X, (s.spin?.[i] || 0) % (Math.PI * 2)));
      o.position.y = r.p.y + Math.min(0.3, s.compress?.[i] || 0) - g.travel * 0.35;
    });
  }

  /** Ponto do modelo (nó vazio) no mundo. */
  point(name, out) {
    const o = this.nodes[name];
    this.root.updateWorldMatrix(true, false);
    if (!o) return out.set(0, 1.5, 0).applyMatrix4(this.root.matrixWorld);
    o.updateWorldMatrix(true, false);
    return o.getWorldPosition(out);
  }

  /** O que Character.sitIn precisa de um veículo. */
  get seat() {
    const p = this.nodes.Banco_Piloto?.position;
    return this.seating ||= { model: this.model, config: { driverPose: { hip: p ? [p.x, p.y + 0.09, p.z] : [0.27, 1.2, 0] } }, steeringWheel: null };
  }

  dispose() {
    this.root.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}
