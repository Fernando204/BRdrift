import { Group, InstancedMesh, Matrix4, Quaternion, Vector3, Color, MeshStandardMaterial, DoubleSide } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES } from '../../vehicles/vehicles.config.js';
import { toFloatGeometry, flipWinding } from '../../vehicles/Vehicle.js';
import { mergeLods } from '../../vehicles/GeometryLods.js';
import { ParkedCarsLod } from '../../vehicles/CarLod.js';
import { lightMaterial } from '../../vehicles/CityLight.js';
import { CLUB_BAYS, CLUB_LOT_Y, BAY, clubRect, clubWorldPoint, pushOutOfRect, mulberry32 } from './ClubLayout.js';

export const PARKED_MIN = 3;
export const PARKED_MAX = 8;
const VIEW_DISTANCE = 230;     // m: além disso os carros estacionados não são desenhados
const BODY_R = 1.05;           // mesmo raio que o CityMap usa para carro e pessoa contra construções

/** Semente desta sessão (página aberta): os carros só mudam ao recarregar o jogo. */
export const SESSION_SEED = (Math.random() * 0xffffffff) >>> 0;

/**
 * Sorteio dos carros estacionados (puro e determinístico: mesma semente, mesmo estacionamento).
 * Regras: de 3 a 8 carros nas 10 vagas, modelos e cores sorteados entre os carros do jogo, sem o mesmo
 * modelo em vagas vizinhas (quando há variedade), sem repetir modelo+cor, cada carro dentro da sua vaga
 * (pequena variação de posição/ângulo para não parecer carimbado) e alguns estacionados de ré.
 */
export function planParkedCars(seed, catalog = VEHICLES) {
  const rand = mulberry32(seed);
  const ids = Object.keys(catalog).filter(id => catalog[id]?.model && !catalog[id].oversized);   // sem o caminhão
  if (!ids.length) return [];
  const count = PARKED_MIN + Math.floor(rand() * (PARKED_MAX - PARKED_MIN + 1));
  const bays = [...CLUB_BAYS];
  for (let i = bays.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [bays[i], bays[j]] = [bays[j], bays[i]];
  }
  const chosen = bays.slice(0, count).sort((a, b) => a.index - b.index);
  const plan = [], combos = new Set();
  for (const bay of chosen) {
    const neighbors = new Set(plan.filter(p => p.bay.side === bay.side && Math.abs(p.bay.slot - bay.slot) === 1).map(p => p.id));
    const options = ids.filter(id => !neighbors.has(id));
    const pool = options.length ? options : ids;
    const id = pool[Math.floor(rand() * pool.length)];
    const config = catalog[id], colors = config.colors?.length ? config.colors : ['#8a8d91'];
    let color = colors[Math.floor(rand() * colors.length)];
    for (let k = 0; k < colors.length && combos.has(id + color); k++) color = colors[(colors.indexOf(color) + 1) % colors.length];
    combos.add(id + color);
    const half = config.bodyHalfSize || [0.9, 2.2];
    // folga dentro da vaga: o carro nunca encosta na faixa nem no batente
    const slackU = Math.max(0, BAY.width / 2 - half[0] - 0.25), slackV = Math.max(0, (BAY.v1 - BAY.v0) / 2 - half[1] - 0.12);
    const reversed = rand() < 0.25;
    plan.push({
      id, color, bay, half, reversed,
      u: bay.u + (rand() - 0.5) * 2 * Math.min(slackU, 0.12),
      v: bay.v + (rand() - 0.5) * 2 * Math.min(slackV, 0.08),
      yaw: (reversed ? 0 : Math.PI) + (rand() - 0.5) * 0.035,
    });
  }
  return plan;
}

/**
 * Versão leve e estática de um carro para enfeitar o estacionamento: malhas fundidas por material,
 * sem body-kit, sem luzes e com materiais simples (sem transmission/clearcoat: a passada de
 * transmissão do cenário não é acionada por eles).
 */
export function buildStaticCar(gltf, config) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const skip = new Set();
  for (const def of Object.values(config.bodyKit || {})) {
    for (const name of def.objects || []) {
      const object = root.getObjectByName(name);
      if (object) skip.add(object);
    }
  }
  const skipped = o => { for (let p = o; p; p = p.parent) if (skip.has(p)) return true; return false; };
  const byMaterial = new Map();
  root.traverse(mesh => {
    if (!mesh.isMesh || skipped(mesh)) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const geometry = toFloatGeometry(mesh.geometry);
    geometry.applyMatrix4(mesh.matrixWorld);
    if (mesh.matrixWorld.determinant() < 0) flipWinding(geometry);
    if (!byMaterial.has(material)) byMaterial.set(material, []);
    byMaterial.get(material).push(geometry);
  });
  const parts = [];
  for (const [source, geometries] of byMaterial) {
    const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    if (geometries.length > 1) mergeLods(geometry, geometries), geometries.forEach(g => g.dispose());
    parts.push({ geometry, material: simpleMaterial(source, config), paint: source.name === config.paintMaterial });
  }
  return parts;
}

function simpleMaterial(m, config) {
  const out = new MeshStandardMaterial({
    name: m.name,
    color: m.color ? m.color.clone() : new Color(0x888888),
    map: m.map || null,
    normalMap: m.normalMap || null,
    roughnessMap: m.roughnessMap || null,
    metalnessMap: m.metalnessMap || null,
    roughness: m.roughness ?? 0.6,
    metalness: m.metalness ?? 0,
    side: m.side,
  });
  if (m.normalMap && m.normalScale) out.normalScale.copy(m.normalScale);
  if (/Vidro/.test(m.name)) {
    Object.assign(out, { transparent: true, opacity: 0.6, depthWrite: false, roughness: 0.05, metalness: 0.45, side: DoubleSide, forceSinglePass: true });
    out.color.set(0x0a121a);
  } else if (m.transmission > 0 || /Lente/.test(m.name)) {
    Object.assign(out, { transparent: true, opacity: 0.75, depthWrite: false, roughness: 0.12, forceSinglePass: true });
  }
  if (m.name === config.paintMaterial) {
    out.color.set(0xffffff);             // a cor de cada carro vem da instância
    out.roughness = Math.min(out.roughness, 0.32);
    out.metalness = Math.max(out.metalness, 0.25);
  }
  lightMaterial(out);
  return out;
}

const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _one = new Vector3(1, 1, 1), _zero = new Vector3(0, 0, 0);
const _c = new Color(), UP = new Vector3(0, 1, 0);

/**
 * Carros estacionados da boate. Aparecem só à noite. Os modelos vêm do mesmo cache dos carros do jogo
 * (VehicleSystem: contagem de uso, nada é baixado duas vezes) e só são pedidos na primeira noite.
 * Cada modelo vira um conjunto de InstancedMesh (um por material): todos os carros do mesmo modelo
 * saem na mesma chamada de desenho, com a cor de cada um na instância.
 */
export class ClubParking {
  constructor(parent, seed = SESSION_SEED) {
    this.group = new Group();
    this.group.name = 'Estacionamento da boate (carros)';
    this.group.visible = false;
    parent.add(this.group);
    this.plan = planParkedCars(seed);
    this.seed = seed;
    this.rects = this.plan.map(car => clubRect(car.u - car.half[0], car.v - car.half[1], car.u + car.half[0], car.v + car.half[1]));
    this.hidden = new Set();       // índices do plano escondidos (vaga ocupada quando anoiteceu)
    this.meshes = [];              // [{ mesh, cars: [índices do plano] }]
    this.lods = [];                // nível de detalhe, um por modelo
    this.night = false;
    this.ready = false;
    this.near = true;
    this.source = null;            // { acquire(id) -> Promise<gltf>, release(id) }
    this.acquired = [];
    this.occupied = null;          // (x, z, meia largura da vaga) -> true se ocupada (carro do jogador, jogador)
    this.loading = null;
    this.loadEpoch = 0;
    this.disposed = false;
  }

  setSeed(seed) {
    if (this.seed === seed) return;
    this.seed = seed;
    this.loadEpoch++;
    for (const { mesh } of this.meshes) this.group.remove(mesh);
    this.#freeMeshes();
    for (const id of this.acquired) this.source?.release(id);
    this.acquired = [];
    this.ready = false;
    this.loading = null;
    this.plan = planParkedCars(seed);
    this.rects = this.plan.map(car => clubRect(car.u - car.half[0], car.v - car.half[1], car.u + car.half[0], car.v + car.half[1]));
    this.hidden.clear();
    if (this.night) this.#pickFreeBays();
    this.#refresh();
  }

  /** De onde vêm os modelos (o VehicleSystem do jogo) e como saber se uma vaga está ocupada. */
  connect(source, occupied) {
    this.source = source;
    this.occupied = occupied;
    if (this.night) this.#pickFreeBays();   // o mapa já nasceu de noite
    this.#refresh();
  }

  setNight(night) {
    if (night && !this.night) this.#pickFreeBays();
    this.night = night;
    this.#refresh();
  }

  /** LOD: longe da câmera os carros nem são percorridos. */
  update(camera) {
    const c = clubWorldPoint(0, -8), d = Math.hypot(camera.position.x - c.x, camera.position.z - c.z);
    const near = d < VIEW_DISTANCE;
    if (near !== this.near) this.near = near, this.#refresh();
  }

  get active() {
    return this.night && this.ready;
  }

  /** Carro ou pessoa contra os carros estacionados (só quando eles estão lá). */
  collide(body) {
    if (!this.active) return;
    for (let i = 0; i < this.rects.length; i++) if (!this.hidden.has(i)) pushOutOfRect(body, this.rects[i], BODY_R);
  }

  #refresh() {
    if (this.night && !this.ready && !this.loading && this.source && !this.disposed) this.loading = this.#load();
    this.group.visible = this.active && this.near;
  }

  /** Ao anoitecer, vagas com o carro do jogador (ou o jogador) ficam vazias: nada aparece sobreposto. */
  #pickFreeBays() {
    this.hidden.clear();
    if (this.occupied) {
      this.plan.forEach((car, i) => {
        const p = clubWorldPoint(car.u, car.v);
        if (this.occupied(p.x, p.z, car.half[0] + 0.5)) this.hidden.add(i);   // só a própria vaga (a vizinha fica a 2,7 m)
      });
    }
    this.#writeMatrices();
  }

  async #load() {
    const epoch = ++this.loadEpoch;
    const ids = [...new Set(this.plan.map(car => car.id))];
    const models = new Map();
    await Promise.all(ids.map(async id => {
      try {
        const gltf = await this.source.acquire(id);
        if (this.disposed || epoch !== this.loadEpoch) return this.source.release(id);
        this.acquired.push(id);
        models.set(id, gltf);
      } catch (err) {
        console.warn(`Carro estacionado da boate não carregou (${id}):`, err);
      }
    }));
    if (this.disposed || epoch !== this.loadEpoch) return;
    for (const [id, gltf] of models) {
      const cars = this.plan.map((car, i) => (car.id === id ? i : -1)).filter(i => i >= 0);
      for (const part of buildStaticCar(gltf, VEHICLES[id])) {
        const mesh = new InstancedMesh(part.geometry, part.material, cars.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (part.material.transparent) mesh.renderOrder = 2;
        if (part.paint) cars.forEach((index, k) => mesh.setColorAt(k, _c.set(this.plan[index].color)));
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        mesh.updateMatrixWorld(true);   // o grupo do mapa está congelado (freezeStatic): calcula aqui
        this.meshes.push({ mesh, cars });
      }
    }
    this.#writeMatrices();
    for (const cars of new Set(this.meshes.map(m => m.cars))) this.lods.push(new ParkedCarsLod(this.meshes.filter(m => m.cars === cars).map(m => m.mesh)));
    this.ready = true;
    this.loading = null;
    this.#refresh();
  }

  #writeMatrices() {
    for (const { mesh, cars } of this.meshes) {
      cars.forEach((index, k) => {
        const car = this.plan[index];
        _m.compose(_p.set(car.u, CLUB_LOT_Y, car.v), _q.setFromAxisAngle(UP, car.yaw), this.hidden.has(index) ? _zero : _one);
        mesh.setMatrixAt(k, _m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  #freeMeshes() {
    for (const lod of this.lods) lod.dispose();   // geometrias fundidas, materiais e instâncias
    this.lods = [];
    this.meshes = [];
  }

  /** Libera o que é dos carros estacionados (geometrias fundidas e materiais) e devolve os modelos. */
  dispose() {
    this.disposed = true;
    this.loadEpoch++;
    this.#freeMeshes();
    this.group.removeFromParent();
    for (const id of this.acquired) this.source?.release(id);
    this.acquired = [];
  }
}
