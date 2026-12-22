import { BufferGeometry, Float32BufferAttribute, Group, Matrix3, Matrix4, Mesh, Vector3 } from 'three';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { Vehicle } from '../vehicles/Vehicle.js';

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
  /** @param sceneOf () => cena onde os carros ficam (padrão: a do mapa) */
  constructor(game, sceneOf = null) {
    this.game = game;
    this.sceneOf = sceneOf;
    this.items = new Map();       // chave -> { carId, sig, vehicle, pose, token }
    this.night = false;
  }

  get vehicles() { return this.game.vehicles; }

  /**
   * @param list [{ key, carId, look, x, z, h, y, bake }]: key identifica a vaga (e o carro nela); y: altura do piso;
   *   bake: carro que nunca se mexe nem muda de aparência (vira uma malha por material e não projeta sombra)
   */
  set(list) {
    const keep = new Set();
    for (const it of list) {
      if (!VEHICLES[it.carId]) continue;
      keep.add(it.key);
      const sig = JSON.stringify(it.look || {});
      let cur = this.items.get(it.key);
      if (cur && cur.carId !== it.carId) {
        this.#drop(it.key);
        cur = null;
      }
      if (!cur) {
        cur = { carId: it.carId, sig, vehicle: null, pose: null, look: it.look, token: {}, scale: it.scale || 1, bake: !!it.bake };
        this.items.set(it.key, cur);
        this.#load(it.key, cur);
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
  get(key) { return this.items.get(key) || null; }
  get loaded() { return [...this.items.values()].filter(c => c.vehicle).length; }

  async #load(key, cur) {
    const token = cur.token, id = cur.carId;
    let gltf;
    try {
      gltf = await this.vehicles.acquireModel(id);
    } catch (err) {
      console.warn('Carro exposto não carregou:', id, err);
      return;
    }
    if (this.items.get(key) !== cur || cur.token !== token) return void this.vehicles.releaseModel(id);
    const v = new Vehicle(gltf, VEHICLES[id], { remote: true, assets: this.vehicles.assets });
    v.suspensionOff = true;                 // parado no piso da vaga (sem a suspensão do mapa)
    if (cur.scale !== 1) v.root.scale.setScalar(cur.scale);   // caminhão: miniatura no box da garagem
    v.applyLook(cur.look);
    v.setNeonNight(this.night);
    cur.vehicle = v;
    (this.sceneOf?.() || this.game.scene).add(v.root);
    if (cur.pose) v.update(0, cur.pose), cur.posed = true;
    if (cur.bake) this.#bake(cur);
  }

  /** Soma as peças do carro parado em uma malha por material: de ~50 chamadas de desenho por carro para ~25. */
  #bake(cur) {
    const root = cur.vehicle.root, sets = new Map(), M = new Matrix4(), N = new Matrix3(), p = new Vector3(), group = new Group();
    root.updateMatrixWorld(true);
    root.traverseVisible(o => {
      if (!o.isMesh || Array.isArray(o.material) || !o.geometry.attributes.normal) return;
      const key = o.material.uuid;
      if (!sets.has(key)) sets.set(key, { material: o.material, layers: o.layers.mask, order: o.renderOrder, meshes: [] });
      sets.get(key).meshes.push(o);
    });
    for (const { material, layers, order, meshes } of sets.values()) {
      const pos = [], nor = [], uv = [], index = [];
      for (const o of meshes) {
        const g = o.geometry, P = g.attributes.position, Q = g.attributes.normal, T = g.attributes.uv, base = pos.length / 3;
        M.copy(o.matrixWorld), N.getNormalMatrix(M);
        const flip = M.determinant() < 0;
        for (let i = 0; i < P.count; i++) {
          p.fromBufferAttribute(P, i).applyMatrix4(M).sub(root.position), pos.push(p.x, p.y, p.z);
          p.fromBufferAttribute(Q, i).applyMatrix3(N).normalize(), nor.push(p.x, p.y, p.z);
          uv.push(T ? T.getX(i) : 0, T ? T.getY(i) : 0);
        }
        const n = g.index ? g.index.count : P.count, at = i => base + (g.index ? g.index.getX(i) : i);
        for (let i = 0; i < n; i += 3) index.push(at(i), at(i + (flip ? 2 : 1)), at(i + (flip ? 1 : 2)));
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3)), g.setAttribute('normal', new Float32BufferAttribute(nor, 3)), g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      g.setIndex(index);
      const m = new Mesh(g, material);
      m.layers.mask = layers, m.renderOrder = order, m.receiveShadow = true;
      group.add(m);
    }
    group.position.copy(root.position);
    root.parent.add(group);
    root.visible = false;
    cur.baked = group;
  }

  #drop(key) {
    const cur = this.items.get(key);
    if (!cur) return;
    this.items.delete(key);
    cur.token = null;
    if (cur.baked) cur.baked.removeFromParent(), cur.baked.children.forEach(m => m.geometry.dispose());
    if (cur.vehicle) {
      cur.vehicle.dispose();
      this.vehicles.releaseModel(cur.carId);
    }
  }
}
