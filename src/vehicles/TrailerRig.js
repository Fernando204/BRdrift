import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { buildLamps, driveLamps } from './Lamps.js';
import { wheelLibrary } from './WheelLibrary.js';
import { wrapWheel, measureWheel, swapWheel } from './WheelSwap.js';

/**
 * Visual da carreta (config.trailer): o modelo, as rodas que giram, as pernas de apoio (só desengatada) e as lanternas
 * de trás. Usado pela carreta do jogador (TrailerSystem) e pelas dos outros jogadores (RemotePlayers): a origem é o
 * pino-rei, com z negativo para trás.
 */
export class TrailerRig {
  constructor(gltf, cfg) {
    this.cfg = cfg;
    const root = new Group(), model = gltf.scene.clone(true);
    root.add(model);
    this.root = root;
    this.wheels = cfg.wheels.map(name => model.getObjectByName(name)).filter(Boolean).map(wrapWheel);
    for (const w of this.wheels) measureWheel(w);
    this.wheelsMounted = null;
    this.spin = 0;
    // pernas de apoio (só aparecem com a carreta desengatada): sob a ponta da carreta, atrás do pino-rei
    const legs = new Group(), mat = new MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.7, metalness: 0.4 });
    for (const x of [-0.9, 0.9]) {
      const leg = new Mesh(new BoxGeometry(0.16, cfg.legHeight, 0.16), mat);
      leg.position.set(x, cfg.legHeight / 2, cfg.legZ);
      leg.userData.own = true;
      legs.add(leg);
      const foot = new Mesh(new BoxGeometry(0.5, 0.08, 0.5), mat);
      foot.position.set(x, 0.04, cfg.legZ);
      foot.userData.own = true;
      legs.add(foot);
    }
    root.add(legs);
    this.legs = legs;
    this.lamps = null;
    if (cfg.lamps) {
      const lamps = buildLamps(cfg.lamps);
      for (const mesh of lamps.meshes) mesh.userData.own = true, root.add(mesh);
      this.lamps = lamps.materials;
    }
    root.traverse(o => {
      o.layers.set(RENDER_LAYERS.VEHICLE);
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    for (const o of root.children) if (o.userData.own) o.castShadow = false;
  }

  place(x, y, z, h) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = h;
    this.root.updateMatrixWorld(true);
  }

  setCoupled(on) { this.legs.visible = !on; }

  /** Gira as rodas pelo caminho andado (m). */
  roll(distance) {
    this.spin += distance / this.cfg.wheelRadius;
    for (const w of this.wheels) w.wheel.rotation.x = this.spin;
  }

  /** Rodas iguais às do cavalo (id da biblioteca ou null para as originais); não faz nada se já estão. */
  syncWheels(id) {
    id = id || null;
    if (this.wheelsMounted === id) return;
    const design = id && wheelLibrary.design(id);
    if (id && !design) return;                    // a biblioteca ainda carrega: o cavalo também está com as originais
    this.wheelsMounted = id;
    for (const w of this.wheels) swapWheel(w, design || null);
    this.root.updateMatrixWorld(true);
  }

  /** Lanternas de trás: as setas e as luzes do cavalo. */
  light(state) {
    if (this.lamps) driveLamps(this.lamps, state);
  }

  dispose() {
    for (const w of this.wheels) swapWheel(w, null);
    this.root.traverse(o => { if (o.isMesh && o.userData.own) { o.geometry.dispose(); o.material.dispose(); } });
    this.root.removeFromParent();
  }
}
