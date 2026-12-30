import { WebGLRenderer, PCFSoftShadowMap, ACESFilmicToneMapping, PerspectiveCamera } from 'three';
import { RENDER_LAYERS, GRAPHICS_PRESETS } from '../utils/Constants.js';
import { useSiteLights } from './VehicleLights.js';
import { useCityLight } from '../vehicles/CityLight.js';
import { aimCabinLight, endCabinLight } from '../vehicles/CabinLight.js';
import { ShaderBank } from './streaming/ShaderBank.js';
import { updateCarLods } from '../vehicles/CarLod.js';
import { SceneWalk } from './SceneWalk.js';

/**
 * As camadas do chão (gramado, asfalto, pinturas...) se ordenam por polygonOffset de -1 a -10. O fator dele vale quase
 * isso em PIXELS: o asfalto (-6) cobria os últimos 6 pixels de tudo que se apoia nele, e os pneus pareciam enterrados.
 * Aqui os deslocamentos para a frente encolhem na mesma proporção (a ordem das camadas não muda) para menos de um
 * pixel; a parte constante, desprezível de perto, cresce para separar as camadas ao longe.
 */
const OFFSET_FACTOR = 0.08, OFFSET_UNITS = 30;
function shrinkPolygonOffset(gl) {
  const set = gl.polygonOffset.bind(gl);
  gl.polygonOffset = (factor, units) => factor < 0 ? set(factor * OFFSET_FACTOR, units * OFFSET_UNITS) : set(factor, units);
}

/** Configuração do renderizador WebGL e ajuste ao tamanho da janela. */
export class Renderer {
  constructor(container = document.body) {
    this.renderer = new WebGLRenderer({ antialias: true });
    shrinkPolygonOffset(this.renderer.getContext());
    this.shaders = new ShaderBank(this.renderer);
    // conferir erros pergunta ao driver e espera a resposta, uma vez por shader: só com ?debug
    this.renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('debug');
    this.quality = 'medium';
    this.lowPower = false;
    this.resolutionScale = 1;
    this.setQuality(this.quality);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.info.autoReset = false;   // somamos as passadas; zerado em render()
    this.speedEffects = null;               // SpeedEffects: desenhado entre o cenário e o carro
    this.passes = [0, 1, 2].map(() => ({ calls: 0, triangles: 0 }));   // contagem de cada passada (painel F3)
    this.monitor = null;                    // PerformanceMonitor: tempo de GPU por passada
    container.prepend(this.renderer.domElement);

    // Câmera "sonda" da passada de sombras: enxerga todas as camadas, mas seu frustum fica longe de tudo,
    // então só o mapa de sombra é desenhado (o Three.js filtra quem projeta sombra pelas camadas da câmera).
    this.shadowProbe = new PerspectiveCamera(1, 1, 0.1, 1);
    this.shadowProbe.position.set(0, -1e6, 0);
    this.shadowProbe.lookAt(0, -2e6, 0);
    this.shadowProbe.updateMatrixWorld();
    this.shadowProbe.layers.disableAll();
    for (const layer of Object.values(RENDER_LAYERS)) this.shadowProbe.layers.enable(layer);
    // a da sombra de longe do sol (Lighting.js): só o cenário, porque o mapa dela fica parado e os carros andam
    this.sun = null, this.sunFar = null;
    this.walk = new SceneWalk();
    // a passada das sombras só precisa das luzes para começar; quem projeta sombra é procurado na cena inteira, aqui
    this.shadowScene = null;                // [cena, filhos] enquanto ela roda
    const shadows = this.renderer.shadowMap, draw = shadows.render;
    shadows.render = (lights, scene, camera) => {
      if (this.shadowScene?.[0] === scene) scene.children = this.shadowScene[1];
      draw.call(shadows, lights, scene, camera);
    };
    this.farProbe = this.shadowProbe.clone();
    this.farProbe.layers.disable(RENDER_LAYERS.VEHICLE);
    this.farProbe.updateMatrixWorld();
  }

  /** Luzes de sombra do sol, para a de longe ser desenhada à parte. */
  setSun({ sun, sunFar }) {
    this.sun = sun, this.sunFar = sunFar;
  }

  get canvas() {
    return this.renderer.domElement;
  }

  setSize(width, height) {
    this.renderer.setSize(width, height);
  }

  /** Telas de toque: menos pixels por quadro. */
  enableLowPower() {
    this.lowPower = true;
    this.#applyPixelRatio();
  }

  setQuality(quality) {
    this.quality = quality;
    this.#applyPixelRatio();
  }

  /** Escala da resolução interna (0,5–1), aplicada sobre o limite da qualidade. */
  setResolutionScale(scale) {
    this.resolutionScale = scale;
    this.#applyPixelRatio();
  }

  #applyPixelRatio() {
    const maxRatio = GRAPHICS_PRESETS[this.quality].pixelRatio;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, maxRatio, this.lowPower ? 1.5 : Infinity) * this.resolutionScale);
  }

  /**
   * Três passadas:
   * 0. só o mapa de sombra (sonda com todas as camadas: cenário, carro e objetos "só de sombra");
   * 1. o cenário;
   * 2. o carro e os transparentes que se misturam com ele, sobre a profundidade do cenário.
   * Entre 1 e 2 entram os efeitos de velocidade (só acima de 125 km/h): o cenário fica com desfoque e
   * linhas nas bordas, e o carro (e a cabine, na câmera interna) continua nítido.
   * As três têm sempre o mesmo número de luzes; se mudasse, todo material seria reavaliado a cada quadro. As luzes que só valem
   * para os carros (oficina, refletores) não estão na cena: são uniforms, ligados antes de cada passada (VehicleLights.js).
   */
  render(scene, camera) {
    const r = this.renderer, monitor = this.monitor, shadows = r.shadowMap;
    const autoClear = r.autoClear, autoUpdate = shadows.autoUpdate, autoMatrix = scene.matrixWorldAutoUpdate;
    r.info.reset();
    useCityLight(scene);
    updateCarLods(scene, camera, r.domElement.height);
    const walk = this.walk, all = scene.children;
    walk.run(scene);
    aimCabinLight(scene);
    scene.matrixWorldAutoUpdate = false;     // já atualizado acima; evita percorrer a cena 3 vezes
    if (shadows.enabled) {
      r.autoClear = false;
      shadows.autoUpdate = true;
      monitor?.beginGpu(0);
      const far = this.sunFar?.visible && this.sunFar.shadow;
      if (far && far.needsUpdate) {
        this.sun.shadow.autoUpdate = false;
        far.camera.userData.far = true;      // (ShadowCasters: quem está mais longe também entra neste mapa)
        this.#shadows(scene, this.farProbe);
        this.sun.shadow.autoUpdate = true;
      }
      this.#shadows(scene, this.shadowProbe);
      monitor?.endGpu();
    }
    this.#count(0);
    shadows.autoUpdate = false;
    r.autoClear = autoClear;
    camera.layers.set(RENDER_LAYERS.WORLD);
    monitor?.beginGpu(1);
    r.render(scene, camera);
    r.autoClear = false;
    this.speedEffects?.apply();
    monitor?.endGpu();
    this.#count(1);
    useSiteLights(true);
    camera.layers.set(RENDER_LAYERS.VEHICLE);
    monitor?.beginGpu(2);
    scene.children = this.walk.loose.concat(this.walk.vehicles);     // o resto da cena não está nesta camada
    try { r.render(scene, camera); } finally { scene.children = all; }
    monitor?.endGpu();
    this.#count(2);
    endCabinLight();
    useSiteLights(false);
    camera.layers.set(RENDER_LAYERS.WORLD);
    r.autoClear = autoClear;
    shadows.autoUpdate = autoUpdate;
    scene.matrixWorldAutoUpdate = autoMatrix;
  }

  /** Só os mapas de sombra: a sonda não vê nada, então a lista do que desenhar na tela nem precisa ser montada. */
  #shadows(scene, probe) {
    const all = scene.children;
    this.shadowScene = [scene, all];
    scene.children = this.walk.lights;
    try { this.renderer.render(scene, probe); } finally { scene.children = all, this.shadowScene = null; }
  }

  /**
   * Compila os shaders da cena em paralelo e espera ficarem prontos. É o compileAsync() do Three.js, que quebra e nunca
   * termina quando um material é descartado no meio (o jogador trocou de carro, saiu do mapa): aqui ele só sai da lista.
   * @param into cena (luzes, neblina) em que `scene`, um objeto ainda fora dela, vai aparecer
   */
  compile(scene, camera, into = null) {
    const r = this.renderer, waiting = r.compile(scene, camera, into);
    return new Promise(resolve => {
      const check = () => {
        for (const m of waiting) if (r.properties.get(m).currentProgram?.isReady() !== false) waiting.delete(m);
        waiting.size ? setTimeout(check, 10) : (this.shaders.keep(), resolve());
      };
      setTimeout(check, 10);
    });
  }

  /** Chamadas e triângulos só desta passada (info acumula o quadro inteiro). */
  #count(pass) {
    const p = this.passes, info = this.renderer.info.render;
    let calls = info.calls, triangles = info.triangles;
    for (let i = 0; i < pass; i++) calls -= p[i].calls, triangles -= p[i].triangles;
    p[pass].calls = calls;
    p[pass].triangles = triangles;
  }
}
