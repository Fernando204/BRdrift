import { PerspectiveCamera, Vector3 } from 'three';
import { RENDER_LAYERS } from '../../utils/Constants.js';
import { PAUSE } from './Pacer.js';

/** Programas compilando ao mesmo tempo: com o jogo rodando, mais do que isso disputa a GPU com ele; com a tela coberta, só importa acabar. */
const IN_FLIGHT = 3, IN_FLIGHT_FRONT = 16, GROUP_FRONT = 24;
const TEXTURES = ['map', 'alphaMap', 'aoMap', 'bumpMap', 'emissiveMap', 'lightMap', 'metalnessMap', 'normalMap', 'roughnessMap'];

/**
 * Leva à GPU um cenário que ainda não está na cena, em etapas: shaders, texturas e geometrias. Sem isso tudo iria no primeiro
 * quadro em que ele aparecesse, que travaria por centenas de ms.
 *
 * O material precisa ser preparado com as luzes da cena do jogo (o número delas faz parte do shader). Em vez de pôr o cenário na
 * cena, cada etapa troca por um instante a lista de filhos dela: só as luzes e o que está sendo preparado. O desenho é cortado
 * em um pixel, que o quadro do jogo cobre logo em seguida (Pacer.drive).
 */
export class GpuWarmer {
  /** @param stage () => { scene, headlights }: a cena do jogo e os faróis do carro (acesos ou apagados mudam o shader) */
  constructor(renderer, stage) {
    this.renderer = renderer;
    this.gl = renderer.renderer;
    this.stage = stage;
    this.pacer = null;                  // o ritmo de quem está preparando agora
    this.camera = new PerspectiveCamera(60, 1, 0.1, 5000);
  }

  /**
   * Roda fn com a câmera na passada em que `o` é desenhado: o cenário numa, os carros e quem anda neles noutra (Renderer.render). As
   * luzes também têm camadas, e o número delas em cada passada faz parte do shader.
   */
  #pass(o, fn) {
    const mask = o.layers.mask, pass = mask & (1 << RENDER_LAYERS.WORLD) ? RENDER_LAYERS.WORLD : RENDER_LAYERS.VEHICLE;
    this.camera.layers.set(pass);
    o.layers.enable(pass);                     // os níveis de detalhe que não estão à vista ficam noutra camada
    try { return fn(); } finally { o.layers.mask = mask; }
  }

  /** Roda fn(cena) com só as luzes e `objects` na cena. flip: com os faróis ao contrário de como estão. */
  #staged(objects, flip, fn) {
    const { scene, headlights } = this.stage(), gl = this.gl, shadows = gl.shadowMap;
    if (this.lightsOf !== scene || this.lightsLeft-- <= 0) {
      this.lightsOf = scene, this.lightsLeft = 200, this.lights = [];
      scene.traverseVisible(o => { if (o.isLight && !headlights.includes(o)) this.lights.push(o); });
    }
    const shown = headlights.map(l => l.visible);
    if (flip) for (const l of headlights) l.visible = !shown.some(Boolean);
    const list = [...this.lights, ...headlights.filter(l => l.visible), ...objects];
    // os faróis trocados usam uma cena à parte (mesma neblina e reflexos): mudar o número de luzes da cena do jogo faria todos os
    // materiais à vista serem reavaliados no próximo quadro
    const target = flip ? (this.other?.of === scene ? this.other : (this.other = Object.create(scene, { of: { value: scene }, children: { value: null, writable: true }, matrixWorldAutoUpdate: { value: false, writable: true } }))) : scene;
    const kids = target.children, auto = scene.matrixWorldAutoUpdate, clear = gl.autoClear, update = shadows.autoUpdate;
    target.children = list, target.matrixWorldAutoUpdate = false, gl.autoClear = false, shadows.autoUpdate = false;
    try { return fn(target); } finally {
      target.children = kids, target.matrixWorldAutoUpdate = auto, gl.autoClear = clear, shadows.autoUpdate = update;
      headlights.forEach((l, i) => (l.visible = shown[i]));
    }
  }

  /** Tudo o que se desenha debaixo de root: { o, shown }. */
  #list(root) {
    const meshes = [];
    const visit = (o, shown) => {
      shown &&= o.visible;
      if (o.isMesh || o.isPoints || o.isLine || o.isSprite) meshes.push({ o, shown });
      for (const c of o.children) visit(c, shown);
    };
    visit(root, true);
    return meshes;
  }

  /** Materiais diferentes destas malhas, com um objeto que usa cada um (instâncias, esqueleto e cor por instância mudam o shader), e as texturas deles. */
  #survey(meshes) {
    const kinds = new Map(), textures = new Set();
    for (const { o, shown } of meshes) for (const m of [].concat(o.material)) {
      const key = `${m.uuid}|${!!o.isInstancedMesh}|${!!o.instanceColor}|${!!o.isSkinnedMesh}|${!!o.receiveShadow}|${o.layers.mask & 1}`;
      const known = kinds.get(key);
      if (!known || (shown && !known.shown)) kinds.set(key, { key, o, m, shown });
      for (const k of TEXTURES) if (m[k]?.isTexture && m[k].image) textures.add(m[k]);
    }
    return { kinds: [...kinds.values()].sort((a, b) => b.shown - a.shown), textures };
  }

  *#compile(kinds, flip) {
    const gl = this.gl, flying = new Set();
    const land = () => {
      for (const p of flying) {
        const gone = !p.usedTimes;                 // o objeto foi descartado no meio: o programa dele não existe mais
        if (gone || p.isReady()) { flying.delete(p), gone || p.getUniforms(); return true; }
      }
      return false;
    };
    for (const { o, m } of kinds) {
      yield 'gpu: shaders';
      this.#pass(o, () => this.#staged([], flip, scene => gl.compile(o, this.camera, scene)));
      const p = gl.properties.get(m).currentProgram;
      if (p && !this.known.has(p)) this.known.add(p), flying.add(p);
      while (flying.size >= (this.pacer?.background === false ? IN_FLIGHT_FRONT : IN_FLIGHT)) yield land() ? 'gpu: shaders' : PAUSE;
    }
    while (flying.size) yield land() ? 'gpu: shaders' : PAUSE;
  }

  /**
   * Espera a GPU terminar o que já foi mandado. As chamadas do WebGL só entram numa fila: mandar tudo de uma vez não pesa aqui,
   * mas o quadro seguinte do jogo esperaria a fila inteira.
   */
  *#landed() {
    const gl = this.gl.getContext(), fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (let tries = 0; tries < 60; tries++) {
      yield PAUSE;
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) break;
    }
    gl.deleteSync(fence);
  }

  /** @param list objetos da mesma passada (#pass) */
  #draw(list, flip = false) {
    const gl = this.gl, was = list.map(o => [o.visible, o.frustumCulled, o.layers.mask]);
    for (const o of list) o.visible = true, o.frustumCulled = false;
    gl.setScissor(0, 0, 1, 1), gl.setScissorTest(true);
    try {
      this.#pass(list[0], () => {
        for (const o of list) o.layers.mask |= this.camera.layers.mask;
        this.#staged(list, flip, scene => gl.render(scene, this.camera));
      });
    } finally {
      gl.setScissorTest(false);
      list.forEach((o, i) => ([o.visible, o.frustumCulled, o.layers.mask] = was[i]));
    }
  }

  *#upload(textures, sent) {
    for (const t of textures) {
      if (sent.has(t)) continue;
      sent.add(t);
      yield 'gpu: texturas';
      this.gl.initTexture(t);
      this.pixels += t.image.width * t.image.height;
      if (this.pixels > 2 ** 18) this.pixels = 0, yield* this.#landed();
    }
  }

  /**
   * O que é preciso para aparecer sem travar, vista de `at` { x, y, z, h: para onde se olha }: shaders, texturas e malhas do que está
   * perto ou à frente. Devolve o resto do trabalho (outro gerador), que pode continuar com o cenário já na tela. Sem `h`, não se sabe
   * onde o jogador vai aparecer: vão os shaders e as texturas de tudo e as malhas visíveis. whole: tudo já, também o que está escondido.
   */
  *essential(root, at, whole = false) {
    this.known = new WeakSet(this.gl.info.programs || []);
    this.pixels = 0;
    this.camera.position.set(at.x, (at.y || 0) + 3, at.z), this.camera.updateMatrixWorld();
    const all = this.#list(root), first = whole ? all : [], later = [];
    if (!whole) for (const m of all) (m.shown && inSight(m, at) ? first : later).push(m);
    const { kinds, textures } = this.#survey(at.h === undefined ? all : first), done = new Set(), sent = new Set();
    yield* this.#compile(kinds, false);
    yield* this.#upload(textures, sent);
    const once = function* (list) {
      // com o jogo rodando, uma de cada vez; com a tela coberta, em grupos (cada desenho tem um custo fixo)
      const groups = [[], []];
      for (const { o } of list) {
        if (done.has(o)) continue;
        done.add(o);
        const group = groups[o.layers.mask & 1];
        group.push(o);
        if (group.length >= (this.pacer?.background === false ? GROUP_FRONT : 1)) yield 'gpu: malhas', this.#draw(group.splice(0));
      }
      for (const group of groups) if (group.length) yield 'gpu: malhas', this.#draw(group);
    }.bind(this);
    yield* once(kinds);
    yield* once(first);
    return this.#rest(kinds, later, at, once, sent);
  }

  /** Os shaders com os faróis ao contrário, e o que ficou para depois: antes o que está à vista, do mais perto para o mais longe. */
  *#rest(kinds, later, at, once, sent) {
    yield* this.#flipped(kinds);
    const seen = new Set(kinds.map(k => k.key));
    for (const m of later) m.order = (m.shown ? 0 : 1e5) + (m.far ?? reach(m.o, at));
    later.sort((a, b) => a.order - b.order);
    // antes de tudo os shaders, que são o que mais trava e compilam vários ao mesmo tempo; depois texturas e malhas, uma a uma
    const fresh = this.#survey(later).kinds.filter(k => !seen.has(k.key));
    yield* this.#compile(fresh, false);
    yield* this.#compile(fresh, true);
    for (const m of later) yield* this.#upload(this.#survey([m]).textures, sent), yield* once([m]);
    yield* this.#flipped(fresh);
  }

  *#flipped(kinds) {
    yield* this.#compile(kinds, true);
    for (const { o } of kinds) yield 'gpu: faróis', this.#draw([o], true), this.#draw([o]);   // e volta: na tela ele aparece com os faróis como estão
  }
}

const AROUND = 260, AHEAD = Math.cos(1.15);        // m em volta de quem chega, e o cone da vista dele (com folga para a câmera virar)
const _c = new Vector3();

/** Distância (m) de `at` até a borda do objeto. */
function reach(o, at) {
  if (o.isInstancedMesh && !o.boundingSphere) o.computeBoundingSphere();
  const g = o.geometry;
  if (g && !o.boundingSphere && !g.boundingSphere) g.computeBoundingSphere();
  const s = o.boundingSphere || g?.boundingSphere;
  if (!s) return 0;
  _c.copy(s.center).applyMatrix4(o.matrixWorld);
  return Math.hypot(_c.x - at.x, _c.z - at.z) - s.radius * o.matrixWorld.getMaxScaleOnAxis();
}

/** Aparece logo na chegada? Sem saber para onde se olha, conta tudo o que está visível. */
function inSight(m, at) {
  if (at.h === undefined || !m.o.frustumCulled) return true;
  m.far = reach(m.o, at);
  if (!(m.far > AROUND)) return true;
  const dx = _c.x - at.x, dz = _c.z - at.z, d = Math.hypot(dx, dz) || 1, wide = Math.asin(Math.min(1, (d - m.far) / d));
  return Math.cos(Math.max(0, Math.acos(Math.max(-1, Math.min(1, (dx * Math.sin(at.h) + dz * Math.cos(at.h)) / d))) - wide)) > AHEAD;
}
