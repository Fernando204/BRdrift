import { vehicleConfig } from '../vehicles/registry.js';
import { createVehicle } from '../vehicles/createVehicle.js';

/** Leva à GPU, em segundo plano, um carro que vai aparecer na rua: na cena antes disso, o quadro esperaria cada shader dele. */
export function prepareCar(game, vehicle) {
  if (!game.world?.renderer) return null;
  const { world } = game, lod = vehicle.lod;
  if (!lod) return world.prepareInStreet('carro', vehicle.root);
  return world.errands.run('carro (níveis)', p => p.run(lod.prepareSteps())).then(() => !lod.disposed && world.prepareInStreet('carro', vehicle.root));
}

/**
 * Carros parados de enfeite com a aparência completa (pintura por peça, body-kit, rodas, altura e neon):
 * os da vitrine da concessionária e os guardados nos boxes das garagens. Cada um é um Vehicle "remoto"
 * (sem faróis acesos nem física), com o modelo vindo do cache do VehicleSystem (contagem de uso: nada é
 * baixado duas vezes e o modelo sai da memória quando ninguém mais usa).
 *
 * set(lista) troca o conjunto inteiro: quem continua igual fica, quem mudou de aparência só é repintado,
 * quem saiu é descartado e quem entrou é carregado (assíncrono).
 */
export class DisplayCars {
  /**
   * @param sceneOf () => cena onde os carros ficam (padrão: a do mapa)
   * @param prepare (vehicle) => promessa: leva o carro à GPU antes de ele aparecer (padrão: para a rua). Entram um por vez
   */
  constructor(game, sceneOf = null, prepare = v => prepareCar(game, v)) {
    this.game = game;
    this.sceneOf = sceneOf;
    this.items = new Map();       // chave -> { carId, sig, vehicle, pose, token }
    this.night = false;
    this.prepare = prepare;
    this.turn = Promise.resolve();
  }

  get vehicles() { return this.game.vehicles; }

  /**
   * @param list [{ key, carId, look, x, z, h, y, shadow }]: key identifica a vaga (e o carro nela); y: altura do piso;
   *   shadow: false para um carro que não projeta sombra
   */
  set(list) {
    const keep = new Set();
    for (const it of list) {
      if (!vehicleConfig(it.carId)) continue;
      keep.add(it.key);
      const sig = JSON.stringify(it.look || {});
      let cur = this.items.get(it.key);
      if (cur && cur.carId !== it.carId) {
        this.#drop(it.key);
        cur = null;
      }
      if (!cur) {
        cur = { carId: it.carId, sig, vehicle: null, pose: null, look: it.look, token: {}, scale: it.scale || 1, shadow: it.shadow !== false };
        this.items.set(it.key, cur);
        const key = it.key, item = cur;
        this.turn = this.turn.then(() => this.#load(key, item)).catch(err => console.warn('Carro exposto:', err));
      } else if (cur.sig !== sig) {
        cur.sig = sig;
        cur.look = it.look;
        cur.vehicle?.applyLook(it.look);
      }
      this.pose(it.key, it.x, it.z, it.h, it.y);
    }
    for (const key of [...this.items.keys()]) if (!keep.has(key)) this.#drop(key);
  }

  /** Posição e rumo de um carro (as plataformas giratórias chamam a cada quadro). */
  pose(key, x, z, h, y = 0) {
    const cur = this.items.get(key);
    if (!cur) return;
    const p = cur.pose || (cur.pose = { state: { x, z, h, groundY: y, vf: 0, steer: 0, pitch: 0, roll: 0, brake: false, reverse: false }, lightsMode: 0 });
    const s = p.state;
    if (cur.posed && s.x === x && s.z === z && s.h === h && s.groundY === y) return;
    s.x = x, s.z = z, s.h = h, s.groundY = y;
    if (cur.vehicle) cur.vehicle.update(0, p), cur.posed = true;
  }

  setNight(night) {
    if (this.night === !!night) return;
    this.night = !!night;
    for (const cur of this.items.values()) cur.vehicle?.setNeonNight(this.night);
  }

  clear() {
    for (const key of [...this.items.keys()]) this.#drop(key);
  }

  get count() { return this.items.size; }
  /** Carro de uma vaga: { carId, vehicle (null enquanto carrega), pose: { state } }. */
  /** Espera o carro de uma vaga aparecer (no máximo `ms`). */
  async shown(key, ms) {
    for (const end = performance.now() + ms; performance.now() < end && this.items.get(key)?.ready === undefined;) await new Promise(r => setTimeout(r, 20));
  }

  get(key) { return this.items.get(key) || null; }
  get loaded() { return [...this.items.values()].filter(c => c.vehicle).length; }

  async #load(key, cur) {
    if (this.items.get(key) !== cur) return;          // saiu da lista antes da vez dele
    const token = cur.token, id = cur.carId;
    let gltf;
    try {
      gltf = await this.vehicles.acquireModel(id);
    } catch (err) {
      console.warn('Carro exposto não carregou:', id, err);
      return;
    }
    if (this.items.get(key) !== cur || cur.token !== token) return void this.vehicles.releaseModel(id);
    const v = createVehicle(gltf, vehicleConfig(id), { remote: true, assets: this.vehicles.assets });
    v.suspensionOff = true;                 // parado no piso da vaga (sem a suspensão do mapa)
    if (cur.scale !== 1) v.root.scale.setScalar(cur.scale);   // caminhão: miniatura no box da garagem
    v.applyLook(cur.look);
    v.setNeonNight(this.night);
    cur.vehicle = v;
    (this.sceneOf?.() || this.game.scene).add(v.root);
    if (cur.pose) v.update(0, cur.pose), cur.posed = true;
    if (!cur.shadow) v.setCastShadow(false);
    v.root.visible = false;                 // aparece pronto: na cena antes disso, o quadro esperaria os shaders dele
    try { await this.prepare(v); } catch { /* compila ao aparecer */ }
    v.root.visible = true;
    cur.ready = true;
  }

  drop(key) { this.#drop(key); }

  #drop(key) {
    const cur = this.items.get(key);
    if (!cur) return;
    this.items.delete(key);
    cur.token = null;
    if (cur.vehicle) {
      cur.vehicle.dispose();
      this.vehicles.releaseModel(cur.carId);
    }
  }
}
