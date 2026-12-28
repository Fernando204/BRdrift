import { Color, Matrix4, MeshStandardMaterial, Vector3, Quaternion } from 'three';
import { characterLibrary } from './CharacterLibrary.js';
import { Appearance } from './Appearance.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { roomLit } from '../environment/RoomLight.js';
import { lampLit } from '../vehicles/CityLight.js';

/** Regiões do corpo (atributo _region gerado por tools/build_characters.mjs). */
export const REGION = { SKIN: 0, SHIRT: 1, SLEEVE: 2, FOREARM: 3, PANTS: 4, SHIN: 5, SHOES: 6 };
const REGION_COUNT = 7;

/** Luz do lugar: a de teto dos salões e a das lâmpadas do mapa (postes, lojas, garagens), a mesma que os carros recebem. */
const placeLit = m => lampLit(roomLit(m));

// ------------------------------------------------------------------ material do corpo
/**
 * Um só material por aparência: a pele usa a textura (× tom de pele) e o mapa de relevo; cada roupa
 * usa uma cor lisa, sem o relevo da pele. Todas as aparências usam o MESMO programa de shader
 * (só mudam os uniforms), então trocar roupas não recompila nada e o corpo é uma chamada de desenho.
 */
function makeBodyMaterial(base, look) {
  const m = new MeshStandardMaterial({
    map: base.map, normalMap: base.normalMap, normalScale: base.normalScale,
    color: new Color(look.skin), roughness: 0.62, metalness: 0,
  });
  const colors = [], cloth = [], rough = [];
  const set = (r, color, isCloth, roughness) => { colors[r] = new Color(color); cloth[r] = isCloth ? 1 : 0; rough[r] = roughness; };
  set(REGION.SKIN, 0xffffff, false, 0.62);
  set(REGION.SHIRT, look.shirt, true, 0.88);
  set(REGION.SLEEVE, look.shirt, true, 0.88);
  set(REGION.FOREARM, look.longSleeves ? look.shirt : 0xffffff, look.longSleeves, 0.88);
  set(REGION.PANTS, look.pants, true, 0.82);
  set(REGION.SHIN, look.shorts ? 0xffffff : look.pants, !look.shorts, 0.82);
  set(REGION.SHOES, look.shoes, true, 0.55);
  // cores da roupa ficam em espaço linear como as do material
  m.userData.regions = { regionColor: { value: colors }, regionCloth: { value: cloth }, regionRough: { value: rough } };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, m.userData.regions);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float _region;
uniform vec3 regionColor[${REGION_COUNT}];
uniform float regionCloth[${REGION_COUNT}];
uniform float regionRough[${REGION_COUNT}];
varying vec3 vRegionColor;
varying float vCloth;
varying float vRegionRough;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
int regionIndex = int(_region + 0.5);
vRegionColor = regionColor[regionIndex];
vCloth = regionCloth[regionIndex];
vRegionRough = regionRough[regionIndex];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRegionColor;
varying float vCloth;
varying float vRegionRough;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
// tecido: cor lisa com uma trama sutil (evita o aspecto de plástico)
float weave = 0.94 + 0.06 * sin(vMapUv.x * 2600.0) * sin(vMapUv.y * 2600.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vRegionColor * weave, vCloth);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, vRegionRough, vCloth);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(mix(normal, nonPerturbedNormal, vCloth));`);
  };
  m.customProgramCacheKey = () => 'character-regions';
  return placeLit(m);
}

const materialCache = new Map();     // chave da aparência -> { material, users }
const hairCache = new Map();         // corpo|cor -> material do cabelo

function acquireBodyMaterial(base, look) {
  const key = Appearance.key(look);
  let entry = materialCache.get(key);
  if (!entry) materialCache.set(key, entry = { material: makeBodyMaterial(base, look), users: 0 });
  entry.users++;
  return entry.material;
}

function releaseBodyMaterial(look) {
  const key = Appearance.key(look), entry = materialCache.get(key);
  if (!entry || --entry.users > 0) return;
  entry.material.dispose();
  materialCache.delete(key);
}

function hairMaterial(base, body, color) {
  const key = body + '|' + base.uuid + '|' + color;
  let m = hairCache.get(key);
  if (!m) {
    m = placeLit(base.clone());
    m.forceSinglePass = true;
    m.color = new Color(color);
    hairCache.set(key, m);
  }
  return m;
}

/** Mesmos ossos, na mesma ordem, com a mesma pose de referência? */
function sameSkeleton(a, b) {
  if (a.bones.length !== b.bones.length) return false;
  for (let i = 0; i < a.bones.length; i++) {
    if (a.bones[i] !== b.bones[i]) return false;
    const x = a.boneInverses[i].elements, y = b.boneInverses[i].elements;
    for (let k = 0; k < 16; k++) if (Math.abs(x[k] - y[k]) > 1e-4) return false;
  }
  return true;
}

// ------------------------------------------------------------------ modelo
const _m = new Matrix4(), _v = new Vector3(), _q = new Quaternion(), _s = new Vector3();

/**
 * Um personagem montado: cópia do corpo com a aparência aplicada, LOD (corpo simplificado de longe),
 * acessórios presos aos ossos e modos de exibição (normal, só sombra, sem cabeça).
 */
export class CharacterModel {
  constructor(look) {
    const { scene, body } = characterLibrary.instantiate(look.body);
    this.look = look;
    this.body = body;
    this.scene = scene;
    this.bones = {};
    this.meshes = { body0: [], body1: [], hair: [], detail: [] };
    // modelo próprio (jogador): materiais do arquivo; corpos-base: um material por aparência (roupas por região)
    this.custom = !!body.custom;
    this.bodyMaterial = this.custom ? null : acquireBodyMaterial(body.scene.getObjectByName('Body').material, look);
    this.morphs = [];

    const remove = [];
    scene.traverse(o => {
      if (o.isBone) this.bones[o.name] = o;
      if (!o.isMesh) return;
      const name = o.name;
      if (this.custom) {
        for (const m of [].concat(o.material)) placeLit(m).forceSinglePass = true;   // cílios e sobrancelhas: uma passada
        (name.includes('LOD') ? this.meshes.body1 : this.meshes.body0).push(o);   // "PlayerLOD", "GutoLOD"...
        if (o.morphTargetDictionary && 'eyeBlinkLeft' in o.morphTargetDictionary) this.morphs.push(o);
        return;
      }
      if (name.startsWith('Body_LOD1')) {
        o.material = this.bodyMaterial;
        this.meshes.body1.push(o);
      } else if (name.startsWith('Body')) {
        o.material = this.bodyMaterial;
        this.meshes.body0.push(o);
      } else if (name.startsWith('Hair_')) {
        const wanted = name === look.hair || (name === 'Hair_Beard' && look.beard);
        if (!wanted) return void remove.push(o);
        o.material = hairMaterial(o.material, look.body, look.hairColor);
        this.meshes.hair.push(o);
      } else if (name.startsWith('Eyebrows')) {
        o.material = hairMaterial(o.material, look.body, look.hairColor);
        this.meshes.detail.push(o);
      } else {
        placeLit(o.material);
        this.meshes.detail.push(o);      // olhos
      }
    });
    for (const o of remove) o.removeFromParent();
    // nomes de ossos usados pelo código (Quaternius) → ossos deste esqueleto
    if (body.alias) for (const [from, to] of Object.entries(body.alias)) if (this.bones[to]) this.bones[from] = this.bones[to];
    // um esqueleto só para o personagem inteiro (corpo, LOD, cabelo, olhos): as matrizes dos ossos são
    // calculadas e enviadas à GPU uma vez, e não uma vez por malha
    const skeleton = this.meshes.body0[0]?.skeleton;
    if (skeleton) {
      scene.traverse(o => {
        if (o.isSkinnedMesh && o.skeleton !== skeleton && sameSkeleton(o.skeleton, skeleton)) o.bind(skeleton, o.bindMatrix);
      });
    }
    this.head = this.bones.Head;
    this.lod = -1;
    this.mode = 'full';
    this.layer = RENDER_LAYERS.WORLD;
    this.setLod(0);
    this.setLayer(RENDER_LAYERS.WORLD);
  }

  get height() { return this.body.height; }

  /** Olhos fechados (0..1), se o modelo tiver os morph targets de piscar. */
  setBlink(w) {
    for (const o of this.morphs) {
      const d = o.morphTargetDictionary;
      o.morphTargetInfluences[d.eyeBlinkLeft] = o.morphTargetInfluences[d.eyeBlinkRight] = w;
    }
  }

  /**
   * 0 = perto (completo) · 1 = média distância (sem olhos/sobrancelhas) · 2 = longe (corpo simplificado,
   * sem sombra) · 3 = escondido. Nos níveis 0 e 1 a sombra é projetada pelo corpo simplificado (invisível
   * na imagem): a silhueta da sombra é a mesma com um terço dos triângulos.
   */
  setLod(level) {
    if (level === this.lod) return;
    this.lod = level;
    this.#applyVisibility();
  }

  /**
   * full: normal · shadow: invisível na tela mas projeta sombra (câmera em primeira pessoa a pé)
   * · headless: sem a cabeça (câmera dentro do carro: dá para ver as próprias mãos no volante).
   */
  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.#applyLayers();
    if (this.head) this.head.scale.setScalar(mode === 'headless' ? 0.0001 : 1);
  }

  setLayer(layer) {
    this.layer = layer;
    this.#applyLayers();
  }

  #applyLayers() {
    const layer = this.mode === 'shadow' ? RENDER_LAYERS.SHADOW_ONLY : this.layer;
    this.scene.traverse(o => o.layers.set(layer));
    // perto, o corpo simplificado só serve de "dublê" de sombra
    if (this.lod < 2) for (const o of this.meshes.body1) o.layers.set(RENDER_LAYERS.SHADOW_ONLY);
  }

  #applyVisibility() {
    const l = this.lod, { body0, body1, hair, detail } = this.meshes;
    for (const o of body0) o.visible = l < 2, o.castShadow = false;
    for (const o of body1) o.visible = l < 3, o.castShadow = l < 2;
    for (const o of hair) o.visible = l < 3, o.castShadow = false;
    for (const o of detail) o.visible = l === 0, o.castShadow = false;
    this.scene.visible = l < 3;
    this.#applyLayers();
  }

  /**
   * Prende um objeto a um osso. `world` é a posição desejada na pose de referência (em pé, escala 1,
   * espaço do personagem); converte para o espaço do osso, então o objeto acompanha a animação.
   */
  attach(boneName, object, world = null) {
    const bone = this.bones[boneName];
    if (!bone) return;
    if (world) {
      // "bone inverse" do esqueleto: leva do espaço do personagem (pose de referência) ao espaço do osso
      const mesh = this.meshes.body0[0];
      _m.copy(mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(bone)]);
      _v.copy(world).applyMatrix4(_m);
      object.position.copy(_v);
      _m.decompose(_v, _q, _s);
      object.quaternion.copy(_q);
    }
    bone.add(object);
    object.traverse(o => { o.layers.set(this.mode === 'shadow' ? RENDER_LAYERS.SHADOW_ONLY : this.layer); o.castShadow = true; });
  }

  /** Posição de um osso na pose de referência (em pé, escala 1, espaço do personagem). */
  restPosition(boneName, out = new Vector3()) {
    const bone = this.bones[boneName], mesh = this.meshes.body0[0];
    if (!bone || !mesh) return null;
    _m.copy(mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(bone)]).invert();
    return out.setFromMatrixPosition(_m);
  }

  dispose() {
    this.scene.removeFromParent();
    // a textura dos ossos é deste personagem: sem liberar, cada troca de mapa deixava algumas para trás
    this.scene.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
    if (!this.custom) releaseBodyMaterial(this.look);
    // geometrias e texturas são da biblioteca (compartilhadas): não são liberadas aqui
  }
}
