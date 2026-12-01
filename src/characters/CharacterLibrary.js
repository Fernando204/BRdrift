import { AnimationMixer, Sphere, Vector3, VectorKeyframeTrack } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Biblioteca dos personagens 3D: carrega UMA vez os corpos (masculino e feminino) e a biblioteca de
 * animações, e entrega cópias leves para cada personagem (geometria, texturas e clipes compartilhados;
 * cada cópia tem só o próprio esqueleto). Origem e licença dos modelos: assets/characters/CREDITS.md.
 *
 * Os clipes são do mesmo esqueleto dos corpos (Quaternius). A única adaptação por corpo é a altura da
 * pelve, escalada pela razão entre a pelve do corpo e a do manequim em que os clipes foram feitos.
 */
export const CHARACTER_FILES = {
  male: 'assets/characters/base/male.glb',
  female: 'assets/characters/base/female.glb',
  animations: 'assets/characters/animations/humanoid.glb',
};

/** Nomes curtos usados no jogo → clipes da Universal Animation Library. */
export const CLIP_NAMES = {
  idle: 'Idle_Loop',
  talk: 'Idle_Talking_Loop',
  walk: 'Walk_Loop',
  walkFormal: 'Walk_Formal_Loop',
  jog: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  jumpStart: 'Jump_Start',
  jumpLoop: 'Jump_Loop',
  jumpLand: 'Jump_Land',
  drive: 'Driving_Loop',
  sitEnter: 'Sitting_Enter',
  sitExit: 'Sitting_Exit',
  sit: 'Sitting_Idle_Loop',
  sitTalk: 'Sitting_Talking_Loop',
  interact: 'Interact',
  pickUp: 'PickUp_Table',
};

const UAL_PELVIS = 0.917;                 // altura da pelve do manequim da biblioteca de animações (m)
const CULL_SPHERE = new Sphere(new Vector3(0, 0.85, 0), 1.35);   // cobre em pé, sentado e pulando

class Library {
  constructor() {
    this.assets = null;
    this.bodies = {};          // male/female -> { scene, extras, clips, seatPelvis }
    this.speeds = {};          // velocidade (m/s) de cada clipe de locomoção
    this.ready = false;
    this.loading = null;
  }

  init(assets) {
    this.assets = assets;
  }

  /** Carrega tudo (em paralelo, assíncrono). Pode ser chamado várias vezes: uma carga só. */
  load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const [male, female, anim] = await Promise.all([
        this.assets.loadGLTF(CHARACTER_FILES.male),
        this.assets.loadGLTF(CHARACTER_FILES.female),
        this.assets.loadGLTF(CHARACTER_FILES.animations),
      ]);
      this.speeds = anim.userData?.clipSpeeds || {};
      for (const [id, gltf] of [['male', male], ['female', female]]) this.bodies[id] = this.#prepare(gltf, anim.animations);
      this.ready = true;
    })();
    this.loading.catch(err => { console.error('Personagens 3D não carregaram:', err); this.loading = null; });
    return this.loading;
  }

  #prepare(gltf, animations) {
    const scene = gltf.scene, extras = scene.userData || {};
    const ratio = (extras.pelvis || UAL_PELVIS) / UAL_PELVIS;
    const clips = {};
    for (const [short, name] of Object.entries(CLIP_NAMES)) {
      const src = animations.find(a => a.name === name);
      if (!src) continue;
      const clip = src.clone();
      clip.tracks = clip.tracks.map(t => {
        if (t.name !== 'pelvis.position') return t;
        const values = t.values.slice();
        for (let i = 0; i < values.length; i++) values[i] *= ratio;
        return new VectorKeyframeTrack(t.name, t.times, values);
      });
      clips[short] = clip;
    }
    scene.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.isSkinnedMesh) o.boundingSphere = CULL_SPHERE.clone();
    });
    const body = { scene, extras, clips, height: extras.height || 1.8 };
    const seated = this.#measure(body, clips.drive);
    body.seatPelvis = seated.pelvis;                 // pelve e ombros na pose ao volante (escala 1)
    body.seatShoulders = seated.shoulders;
    body.standPelvis = this.#measure(body, clips.idle).pelvis;
    const bone = n => scene.getObjectByName(n);
    body.armLength = bone('lowerarm_l').position.length() + bone('hand_l').position.length();
    return body;
  }

  /** Pelve e meio dos ombros (espaço do personagem, escala 1) no primeiro quadro de um clipe. */
  #measure(body, clip) {
    const copy = cloneSkinned(body.scene);
    const mixer = new AnimationMixer(copy);
    if (clip) mixer.clipAction(clip).play();
    mixer.update(0);
    copy.updateMatrixWorld(true);
    const at = n => copy.getObjectByName(n)?.getWorldPosition(new Vector3()) ?? new Vector3(0, 1, 0);
    return { pelvis: at('pelvis'), shoulders: at('upperarm_l').add(at('upperarm_r')).multiplyScalar(0.5) };
  }

  /** Cópia independente (esqueleto próprio; geometria, texturas e clipes compartilhados). */
  instantiate(bodyId) {
    const body = this.bodies[bodyId] || this.bodies.male;
    const scene = cloneSkinned(body.scene);
    scene.traverse(o => { if (o.isSkinnedMesh) o.boundingSphere = CULL_SPHERE.clone(); });
    return { scene, body };
  }
}

/** Instância única: os modelos são carregados uma vez para todos os personagens. */
export const characterLibrary = new Library();
