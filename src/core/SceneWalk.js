import { Object3D } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { shadowKind } from './ShadowKinds.js';
import { HIDDEN } from '../vehicles/CarLod.js';

/**
 * Uma volta pela cena por quadro, no lugar das cinco que o Three.js dava (matrizes, sombra de longe, sombra de perto, cenário e
 * carros), cada uma passando por milhares de objetos de uma cidade para usar algumas dezenas:
 *
 *  - atualiza as matrizes como `scene.updateMatrixWorld()`, mas não entra no que está escondido dentro do mapa (`PRUNED`): os
 *    quarteirões longe da câmera ficam anotados e são atualizados no quadro em que aparecem;
 *  - guarda as luzes (`lights`) e as raízes do que é desenhado na passada dos carros (`vehicles`): o Renderer entrega só essas
 *    listas às passadas que não usam o resto.
 *
 *  - pula as peças que a versão fundida do carro substitui (CarLod.js), que nenhuma câmera vê.
 *
 * Fora isso, fora do mapa nada é pulado: há código que lê a matriz de peças escondidas de carros e pessoas.
 */
export const PRUNED = Symbol('mapa: o que está escondido não é atualizado');
const plain = Object3D.prototype.updateMatrixWorld, VEHICLE = 1 << RENDER_LAYERS.VEHICLE, STASHED = 1 << HIDDEN;

export class SceneWalk {
  constructor() {
    this.lights = [];           // todas
    this.loose = [];            // as que não estão dentro de uma raiz de `vehicles`
    this.vehicles = [];
  }

  run(scene) {
    this.lights.length = this.loose.length = this.vehicles.length = 0;
    this.#visit(scene, false, false, true, false);
  }

  /**
   * @param force  o pai mudou de lugar
   * @param prune  dentro do mapa
   * @param shown  visível, com todos os pais visíveis
   * @param taken  já está dentro de uma raiz de `vehicles`
   */
  #visit(o, force, prune, shown, taken) {
    shown &&= o.visible;
    if (prune && !shown) {
      if (force) o.matrixWorldNeedsUpdate = true;
      return;
    }
    if (shown) {
      if (o.castShadow && o.isMesh && o.customDepthMaterial === undefined) shadowKind(o);
      if (o.isLight) this.#light(o, taken);
      if (!taken && o.layers.mask & VEHICLE && !o.isLight && !o.isScene) taken = true, this.vehicles.push(o);
    }
    const children = o.children;
    if (o.layers.mask === STASHED && !children.length) return void (o.matrixWorldNeedsUpdate = true);
    if (o.updateMatrixWorld !== plain) {             // esqueletos, câmeras...: do jeito deles, que já inclui os filhos
      o.updateMatrixWorld(force);
      if (shown) for (let i = 0; i < children.length; i++) this.#collect(children[i], taken);
      return;
    }
    if (o.matrixAutoUpdate) o.updateMatrix();
    if (o.matrixWorldNeedsUpdate || force) {
      if (o.matrixWorldAutoUpdate) o.parent === null ? o.matrixWorld.copy(o.matrix) : o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
      o.matrixWorldNeedsUpdate = false;
      force = true;
    }
    if (o[PRUNED] !== undefined) {
      if (o[PRUNED] === false) return o[PRUNED] = true, void this.#whole(o, force, shown, taken);
      prune = true;
    }
    for (let i = 0; i < children.length; i++) this.#visit(children[i], force, prune, shown, taken);
  }

  /** O mapa acabou de entrar na cena: desta vez, tudo (o preparo da GPU lê a posição do que está escondido). */
  #whole(o, force, shown, taken) {
    for (const c of o.children) c.updateMatrixWorld(force), shown && this.#collect(c, taken);
  }

  #light(o, taken) {
    this.lights.push(o);
    if (!taken) this.loose.push(o);
  }

  #collect(o, taken) {
    if (!o.visible) return;
    if (o.castShadow && o.isMesh && o.customDepthMaterial === undefined) shadowKind(o);
    if (o.isLight) this.#light(o, taken);
    else if (!taken && o.layers.mask & VEHICLE) taken = true, this.vehicles.push(o);
    for (const c of o.children) this.#collect(c, taken);
  }
}
