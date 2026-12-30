import { Vector3 } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { finish } from '../core/streaming/Pacer.js';
import { bakeSteps, fullGeometry, mountBake } from './CarBake.js';
import { lightCar } from './CityLight.js';
import { LOD_ERRORS, lodGeometry } from './GeometryLods.js';

/**
 * Nível de detalhe dos carros. O nível é escolhido pelo tamanho do erro na tela: um nível só entra quando a maior diferença
 * dele para o modelo completo fica menor que um terço de pixel, com a resolução e o zoom da câmera do momento. O modelo
 * completo (uma malha por material, com as portas soltas: Vehicle.js) vale com uma porta aberta, enquanto a aparência muda e
 * com a câmera dentro do carro de outra pessoa (passageiro, carro guardado na garagem).
 *
 *   0            só no carro de quem joga: câmera de dentro ou encostada nele
 *   1 a 3        de fora, em poucas malhas (CarBake.js)
 *   4            de longe: uma malha só
 */
const MAX_PIXELS = 0.35;          // erro máximo na tela
const FAR = LOD_ERRORS.length - 1;
const HYSTERESIS = 1.15;          // folga para trocar de nível: parado no limite, o carro não fica alternando
export const HIDDEN = 31;                // camada do que está escondido: nenhuma câmera do jogo a usa, mas o raio da oficina acerta
const CHECK_EVERY = 12;           // quadros entre as conferências de aparência (pintura, peças, rodas)
const BUILD_MS = 4;               // por quadro, para fundir os carros da cena (cada um leva de 15 a 30 ms)
const SETTLE_CHECKS = 3;          // conferências iguais seguidas antes de fundir de novo

const cars = new Set();
const eye = new Vector3(), at = new Vector3();
let frame = 0, until = 0;

/**
 * Escolhe o nível de todos os carros da cena para esta câmera (chamado uma vez por quadro, pelo Renderer).
 * @param height altura da imagem em pixels de verdade
 */
export function updateCarLods(scene, camera, height) {
  if (!camera.isPerspectiveCamera) return;
  frame++;
  until = performance.now() + BUILD_MS;
  const perMetre = MAX_PIXELS * 2 * Math.tan(camera.fov * Math.PI / 360) / (camera.zoom * height);   // erro aceito (m) por metro de distância
  camera.getWorldPosition(eye);
  for (const car of cars) if (inScene(car.root, scene)) car.update(eye, perMetre);
}

function inScene(o, scene) {
  for (; o; o = o.parent) {
    if (!o.visible && o !== scene) return false;
    if (o === scene) return true;
  }
  return false;
}

/** Nível mais simples dentro do erro aceito, em metros; first: o mais detalhado que o carro tem. */
export function levelFor(allowed, current, first = 0) {
  let level = first;
  while (level + 1 < LOD_ERRORS.length && LOD_ERRORS[level + 1] * (level + 1 > current ? HYSTERESIS : 1) <= allowed) level++;
  return level;
}

class LodBase {
  constructor(root, radius, first) {
    this.root = root;
    this.first = first;           // nível mais detalhado
    this.radius = radius;         // m: a distância conta a partir da carroceria, não do centro do carro
    this.forced = null;           // nível fixo, para testes
    this.tolerance = 1;           // vezes o erro aceito na tela (cenário aceita mais que o carro dos jogadores)
    cars.add(this);
  }

  pick(eye, perMetre) {
    if (this.forced !== null) return this.forced;
    at.setFromMatrixPosition(this.root.matrixWorld);
    return levelFor(Math.max(0, eye.distanceTo(at) - this.radius) * perMetre * this.tolerance, this.level, this.first);
  }

  dispose() {
    cars.delete(this);
  }
}

/** Carro de um Vehicle: tem o modelo completo e refaz a versão fundida quando a aparência muda. */
export class CarLod extends LodBase {
  /**
   * @param half [meia largura, meio comprimento] da carroceria
   * @param frames () => [{ node, skip }] com a carroceria primeiro (as rodas mudam de nó quando são trocadas)
   * @param isOpen () => true com uma porta aberta (aí vale o modelo completo, com as peças que se mexem)
   */
  constructor(root, half, first, frames, isOpen) {
    super(root, half[1], first);
    this.half = half;
    this.frames = frames;
    this.isOpen = isOpen;
    this.level = -1;
    this.bake = this.mounted = null;
    this.steps = null;            // fusão em andamento
    this.disposed = false;
    this.casts = true;            // projeta sombra
    this.casters = [];            // malhas do modelo completo que projetam sombra quando ele é que vale para ela
    this.offset = Math.floor(Math.random() * CHECK_EVERY);
    this.seen = this.signature = null;
    this.calm = SETTLE_CHECKS - 1;   // carro novo: funde na primeira conferência
  }

  update(eye, perMetre) {
    if ((frame + this.offset) % CHECK_EVERY === 0) this.#check();
    const open = this.isOpen();
    if (!this.bake && !open && this.calm >= SETTLE_CHECKS) this.#advance(this.steps ||= this.#buildSteps());
    let level = this.bake && !open && !this.#inside(eye) ? this.pick(eye, perMetre) : -1;
    if (level === FAR && !this.bake.far) this.#advance(this.steps ||= this.bake.farSteps()), this.bake.far || level--;    // o de perto, até o de longe ficar pronto
    this.#show(level, !open);
    if (this.level >= 0) this.#lamps();
  }

  /** Continua a fusão enquanto houver tempo neste quadro. */
  #advance(steps) {
    while (performance.now() < until) if (steps.next().done) return void (this.steps = null);
  }

  /** prepare() em etapas, para quem prepara o carro antes de ele aparecer (Pacer). */
  *prepareSteps() {
    if (!this.bake && !this.isOpen() && !this.disposed) yield* (this.steps ||= this.#buildSteps()), this.steps = null;
    if (this.bake && !this.bake.far) yield* this.bake.farSteps();
    this.prepare();
  }

  /** Funde agora e monta todos os níveis (para compilar os shaders deles antes de aparecerem). */
  prepare() {
    if (this.disposed) return;                          // descartado durante o preparo
    for (let i = 0; i < 2 && !this.bake && !this.isOpen(); i++) finish(this.steps ||= this.#buildSteps()), this.steps = null;   // a 2ª: mudou no meio da 1ª
    if (!this.bake) return;
    const level = this.level;
    this.#show(LOD_ERRORS.length - 1, this.proxy);
    this.#show(level, this.proxy);
  }

  /** Liga/desliga a sombra do carro inteiro. */
  setCastShadow(on) {
    if (this.casts === on) return;
    this.casts = on;
    this.#shadows();
  }

  dispose() {
    super.dispose();
    this.disposed = true;
    this.#drop();
  }

  /** A câmera está dentro deste carro, que não tem o nível feito para isso (0)? */
  #inside(eye) {
    if (this.first === 0) return false;
    const p = this.root.worldToLocal(at.copy(eye)), [w, l] = this.half;
    return Math.abs(p.x) < w && Math.abs(p.z) < l && p.y > 0 && p.y < w * 2.2;
  }

  /** Mudou pintura, peça ou roda? Volta ao modelo completo e só funde de novo quando a aparência parar de mudar. */
  #check() {
    const now = this.#sign();
    this.calm = now === this.seen || this.seen === null ? this.calm + 1 : 0;
    this.seen = now;
    if (this.bake && now !== this.signature) this.#drop();
  }

  #sign() {
    let h = 17;
    const add = v => { h = Math.imul(h, 31) + Math.round(v * 2048) | 0; };
    for (const { node, skip } of this.frames()) {
      add(node.id);
      const visit = o => {
        if (o !== node) {
          if (skip?.has(o) || o.userData.isCharacter || o.userData.dynamic || o.userData.baked || !o.visible) return;
          const e = o.matrix.elements;
          for (let i = 0; i < 15; i++) add(e[i]);
        }
        const m = o.material;
        if (m && !Array.isArray(m)) {
          add(o.id), add(m.id), add(m.opacity), add(m.visible ? 1 : 0);
          if (m.color) add(m.color.r), add(m.color.g), add(m.color.b);
          if (m.roughness !== undefined) add(m.roughness), add(m.metalness);
          // a luz de faróis e lanternas é acompanhada a cada quadro; a dos outros materiais (destaque da oficina) conta aqui
          if (m.emissive && !this.bake?.lamps.includes(m)) add(m.emissive.r), add(m.emissive.g), add(m.emissive.b);
        }
        for (const c of o.children) visit(c);
      };
      visit(node);
    }
    return h;
  }

  *#buildSteps() {
    const frames = this.frames(), began = this.#sign();
    this.root.updateMatrixWorld(true);
    for (const { node } of frames) lightCar(node);   // peças trocadas depois de o carro ser criado (rodas, kit)
    yield;
    const bake = yield* bakeSteps(frames, this.first);
    if (this.#sign() !== began) return bake.dispose();            // mudou no meio: começa de novo no próximo quadro
    this.bake = bake;
    this.mounted = mountBake(this.bake, frames.map(f => f.node));
    this.casters = this.bake.frames.flatMap(f => [...f.hide, ...f.own.map(i => i.mesh)]).filter(m => m.castShadow);
    this.nodes = frames.map(f => f.node);
    this.level = -1;
    this.proxy = null;
    this.signature = this.seen = this.#sign();
    this.root.updateMatrixWorld(true);
  }

  #drop() {
    this.steps?.return(), this.steps = null;
    if (!this.bake) return;
    this.#show(-1, false);
    for (const m of this.casters) m.castShadow = true;
    this.mounted.remove();
    this.bake.dispose();
    this.bake = this.mounted = null;
    this.casters = [];
    if (!this.casts) this.#castAll(false);
  }

  #show(level, proxy) {
    if (!this.bake) return;
    if (proxy !== this.proxy) this.proxy = proxy, this.#shadows();
    if (level === this.level) return;
    this.level = level;
    this.mounted.setLevel(level);
    const far = level === LOD_ERRORS.length - 1, farOwn = far ? this.bake.bakeFar().own.map(i => i.mesh) : null;
    for (const { hide, own } of this.bake.frames) {
      for (const mesh of hide) mesh.layers.set(level < 0 || farOwn?.includes(mesh) ? RENDER_LAYERS.VEHICLE : HIDDEN);
      for (const { mesh } of own) {
        mesh.layers.set(far && !farOwn.includes(mesh) ? HIDDEN : RENDER_LAYERS.VEHICLE);
        const full = fullGeometry(mesh);
        mesh.geometry = level < 0 ? full : lodGeometry(full, level);
      }
    }
  }

  /** Quem projeta a sombra: a malha única (portas fechadas) ou as peças do modelo completo. */
  #shadows() {
    if (!this.bake) return this.#castAll(this.casts);
    this.mounted.setShadow(this.casts && this.proxy);
    for (const mesh of this.casters) mesh.castShadow = this.casts && !this.proxy;
  }

  #castAll(on) {
    for (const { node, skip } of this.frames()) {
      node.traverse(o => { if (o.isMesh && !o.userData.lensLayer && !o.userData.dynamic && !skip?.has(o)) o.castShadow = on; });
    }
  }

  /** Copia para o carro fundido o brilho atual de faróis, freios, setas e ré. */
  #lamps() {
    const { lamps, lampUniform } = this.bake;
    for (let i = 1; i < lamps.length; i++) lampUniform.value[i].copy(lamps[i].emissive).multiplyScalar(lamps[i].emissiveIntensity);
  }
}

/** Carro do trânsito: só a versão fundida, compartilhada entre os do mesmo modelo; o melhor nível já erra menos de 1 mm. */
export class SharedCarLod extends LodBase {
  constructor(root, radius, bake, nodes) {
    super(root, radius, bake.first);
    this.mounted = mountBake(bake, nodes, true);
    this.level = -1;
  }

  update(eye, perMetre) {
    const level = Math.max(this.first, this.pick(eye, perMetre));
    if (level !== this.level) this.mounted.setLevel(this.level = level);
  }

  dispose() {
    super.dispose();
    this.mounted.remove();
  }
}

/**
 * Carros estacionados do mesmo modelo (InstancedMesh, uma por material: buildStaticCar em ClubParking.js): todos usam o nível do
 * que está mais perto da câmera. O nível de longe fica de fora: ele conta com os vidros opacos.
 */
export class ParkedCarsLod extends LodBase {
  constructor(meshes, radius = 2.3) {
    super(meshes[0], radius, 0);
    this.parts = meshes.map(mesh => ({ mesh, geometry: mesh.geometry }));
    this.level = -1;
  }

  update(eye, perMetre) {
    const { instanceMatrix: { array }, count, matrixWorld } = this.root;
    let nearest = Infinity;
    for (let i = 0; i < count * 16; i += 16) {
      if (array[i + 5] === 0) continue;         // vaga vazia
      nearest = Math.min(nearest, at.set(array[i + 12], array[i + 13], array[i + 14]).applyMatrix4(matrixWorld).distanceToSquared(eye));
    }
    const level = this.forced ?? Math.min(LOD_ERRORS.length - 2, levelFor(Math.max(0, Math.sqrt(nearest) - this.radius) * perMetre, this.level));
    if (level === this.level) return;
    this.level = level;
    for (const { mesh, geometry } of this.parts) mesh.geometry = lodGeometry(geometry, level);
  }

  /** Libera também as geometrias, os materiais e as instâncias. */
  dispose() {
    super.dispose();
    for (const { mesh, geometry } of this.parts) geometry.dispose(), mesh.material.dispose(), mesh.dispose();
  }
}
