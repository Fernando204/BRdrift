import { Color, Group } from 'three';
import { VEHICLES } from '../../../vehicles/vehicles.config.js';
import { Vehicle } from '../../../vehicles/Vehicle.js';
import { wheelLibrary } from '../../../vehicles/WheelLibrary.js';
import { bakeCar } from '../../../vehicles/CarBake.js';
import { SharedCarLod } from '../../../vehicles/CarLod.js';
import { LOD_ERRORS, lodGeometry } from '../../../vehicles/GeometryLods.js';
import { FLOOR_Y, PARKED_STYLES, parkedCars } from './DriftLayout.js';

/**
 * Carros do encontro no estacionamento da Ilha do Drift: os modelos do jogo, com rodas, altura e body-kit da oficina.
 *
 * Cada estilo (PARKED_STYLES) é montado uma vez num Vehicle, fundido em poucas malhas (CarBake.js, como os do trânsito) e dividido
 * entre os carros que o usam, cada um com o seu nível de detalhe (SharedCarLod). A cor é de cada carro: os vértices da pintura
 * vêm marcados e o material multiplica só eles. Nada se mexe aqui; a colisão são as caixas de DriftLayout.solidRects.
 */
const LOAD_DISTANCE = 1500, VIEW_DISTANCE = 430, SHADOW_DISTANCE = 55;    // m
const FAR = LOD_ERRORS.length - 1;
const PAINT = 128;                       // somado ao número da luz do vértice (aSurface.w, ver CarBake.js): "é pintura"
const TINY = 40;                         // triângulos: de longe, peças com textura menores que isso (emblemas, etiquetas) não aparecem
const GAP_MS = 250;                      // folga entre montar um estilo e o próximo: cada um custa alguns quadros

const wait = ms => new Promise(done => setTimeout(done, ms));

export class DriftParked {
  /** @param parent grupo do complexo (x = u, z = v) */
  constructor(parent) {
    this.group = new Group();
    this.group.name = 'Carros do encontro';
    parent.add(this.group);
    this.cars = parkedCars();
    this.lods = [];                      // [{ lod, car }]
    this.templates = [];
    this.materials = new Map();          // material fundido + cor -> material do carro
    this.acquired = [];
    this.loading = null;
    this.disposed = false;
  }

  get ready() { return this.lods.length === this.cars.length; }

  /** @param d distância até o complexo; cam: câmera no referencial dele ({ u, v }) */
  update(game, d) {
    if (!this.loading && d < LOAD_DISTANCE && game.vehicles) this.loading = this.#load(game);
  }

  updateView(cam) {
    this.group.visible = Math.hypot(cam.u - 101, cam.v - 235) < VIEW_DISTANCE;
    if (!this.group.visible) return;
    for (const { lod, car } of this.lods) lod.mounted.setShadow(Math.hypot(cam.u - car.u, cam.v - car.v) < SHADOW_DISTANCE);
  }

  async #load(game) {
    const { vehicles } = game;
    await wheelLibrary.load().catch(() => {});             // sem ela os carros ficam com as rodas originais
    // o mais usado primeiro: o estacionamento já parece cheio com poucos estilos prontos
    const count = i => this.cars.filter(c => c.style === i).length, order = PARKED_STYLES.map((_, i) => i).filter(count).sort((a, b) => count(b) - count(a));
    for (const i of order) {
      const style = PARKED_STYLES[i];
      try {
        const gltf = await vehicles.acquireModel(style.id);
        if (this.disposed) return void vehicles.releaseModel(style.id);
        this.acquired.push(() => vehicles.releaseModel(style.id));
        await wait(GAP_MS);
        if (this.disposed) return;
        const bake = this.#template(gltf, style, vehicles.assets);
        const roots = this.cars.filter(c => c.style === i).map(car => this.#place(car, bake));
        await this.#warm(game, roots);
        if (this.disposed) return;
        for (const root of roots) this.group.add(root), root.updateMatrixWorld(true);
      } catch (error) {
        console.warn('Carro do encontro não carregou:', style.id, error);
      }
    }
  }

  /** Compila os shaders e envia as texturas antes de os carros aparecerem, sem travar o jogo (com os faróis acesos e apagados). */
  async #warm({ renderer, vehicle, scene, cameraController }, roots) {
    const textures = new Set(), holder = new Group();
    holder.add(...roots);
    holder.traverse(o => { if (o.isMesh) for (const v of Object.values(o.material)) if (v?.isTexture) textures.add(v); });
    for (const texture of textures) {
      if (this.disposed) return;
      renderer.renderer.initTexture(texture);
      await wait(30);
    }
    const lights = vehicle?.headlights || [], jobs = [true, false].map(on => {
      const visible = lights.map(l => l.visible);
      for (const l of lights) l.visible = on;
      try { return renderer.compile(holder, cameraController.camera, scene); } finally { lights.forEach((l, i) => (l.visible = visible[i])); }
    });
    await Promise.race([Promise.all(jobs), wait(8000)]);
  }

  /** O carro de um estilo, já fundido, com os vértices da pintura marcados. */
  #template(gltf, style, assets) {
    const vehicle = new Vehicle(gltf, VEHICLES[style.id], { remote: true, assets });
    vehicle.applyLook({ colors: {}, ...style.look });
    for (const w of Object.values(vehicle.wheels)) if (w.front && style.steer) w.pivot.rotation.y = style.steer;
    const paints = new Set([...vehicle.paintMaterials, ...vehicle.customizableParts.flatMap(p => p.paintMaterials), ...vehicle.bodyKit.flatMap(p => p.paintMaterials)]);
    for (const m of paints) m.color.set(0xffffff);
    vehicle.root.updateMatrixWorld(true);
    const bake = bakeCar([{ node: vehicle.root }], 1), far = bake.bakeFar();
    for (const { levels } of [...bake.frames[0].near, ...far.near]) {
      const surface = levels[0].attributes.aSurface;
      let painted = false;
      for (const { from, to, mesh } of levels.ranges || []) {
        if (!paints.has(mesh.material)) continue;
        painted = true;
        for (let v = from; v < to; v++) surface.setW(v, (Math.round(surface.getW(v) * 255) | PAINT) / 255);
      }
      for (const g of levels) g.userData.painted = painted;
      levels.ranges = null;
    }
    bake.paints = paints;
    // o carro inteiro não é mais preciso: só as malhas fundidas (e as que ficaram de fora da fusão)
    far.own = far.own.filter(({ geometry }) => lodGeometry(geometry, FAR).index.count >= TINY * 3);
    bake.bakeFar = () => far;
    for (const f of bake.frames) f.hide.length = 0;
    vehicle.dispose();
    this.templates.push(bake);
    return bake;
  }

  #place(car, bake) {
    const root = new Group(), config = VEHICLES[PARKED_STYLES[car.style].id];
    root.position.set(car.u, FLOOR_Y, car.v), root.rotation.y = car.h;
    const lod = new SharedCarLod(root, config.bodyHalfSize?.[1] ?? 2.2, bake, [root]), color = new Color(car.color);
    lod.tolerance = 1.5;
    lod.mounted.setLevel(FAR), lod.mounted.setLevel(-1);     // monta já o nível de longe, para pintar os dois
    root.traverse(o => {
      if (!o.isMesh || o.castShadow) return;
      if (o.geometry.userData.painted) o.material = this.#painted(o.material, color);
      else if (bake.paints.has(o.material)) o.material = this.#tinted(o.material, color);
    });
    this.lods.push({ lod, car });
    return root;
  }

  #cached(source, color, make) {
    const key = source.uuid + color.getHexString();
    if (!this.materials.has(key)) this.materials.set(key, make());
    return this.materials.get(key);
  }

  /** Material fundido que multiplica pela cor do carro só os vértices marcados. */
  #painted(source, color) {
    return this.#cached(source, color, () => {
      const m = source.clone();
      m.defines = { ...source.defines };
      m.onBeforeCompile = shader => {
        source.onBeforeCompile(shader);
        shader.uniforms.uPaint = { value: color };
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uPaint;')
          .replace('#include <color_fragment>', '#include <color_fragment>\nif (vSurface.w > 0.5) diffuseColor.rgb *= uPaint;')
          .replace('uLamps[int(vSurface.w * 255.0 + 0.5)]', `uLamps[int(vSurface.w * 255.0 + 0.5) % ${PAINT}]`);
      };
      m.customProgramCacheKey = () => 'carro-fundido-cor';
      return m;
    });
  }

  /** Pintura que não entrou na fusão: uma cópia do material com a cor. */
  #tinted(source, color) {
    return this.#cached(source, color, () => {
      const m = source.clone();
      m.onBeforeCompile = source.onBeforeCompile, m.customProgramCacheKey = source.customProgramCacheKey;
      m.color.copy(color);
      return m;
    });
  }

  dispose() {
    this.disposed = true;
    for (const { lod } of this.lods) lod.dispose();
    for (const m of this.materials.values()) m.dispose();
    for (const bake of this.templates) bake.dispose();
    for (const release of this.acquired) release();
    this.lods.length = this.templates.length = this.acquired.length = 0;
    this.materials.clear();
    this.group.removeFromParent();
  }
}
