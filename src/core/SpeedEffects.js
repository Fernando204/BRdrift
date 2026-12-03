import { FramebufferTexture, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3 } from 'three';

/**
 * Faixas dos efeitos de velocidade (km/h → intensidade 0..1). Abaixo da primeira, nada é desenhado.
 * Para testar devagar, ?speedfx=0.5 na URL multiplica as velocidades (125 vira 62,5 km/h).
 */
export const SPEED_FX_LEVELS = [
  [125, 0.08],     // início, mínimo
  [150, 0.25],     // leve
  [180, 0.5],      // moderado
  [210, 0.75],     // forte
  [250, 1],        // máximo
];
/** Quanto o nitro soma à intensidade (volta suave ao soltar). */
export const NITRO_FX_BOOST = 0.35;
const RISE = 0.45, FALL = 0.7;            // s: constantes de tempo da intensidade (sobe e desce suave)

/** Intensidade alvo para a velocidade (km/h), interpolada entre as faixas. */
export function speedFxIntensity(kmh, levels = SPEED_FX_LEVELS) {
  if (!(kmh >= levels[0][0])) return 0;
  for (let i = 1; i < levels.length; i++) {
    const [k1, v1] = levels[i];
    if (kmh <= k1) {
      const [k0, v0] = levels[i - 1];
      return v0 + (v1 - v0) * (kmh - k0) / (k1 - k0);
    }
  }
  return levels[levels.length - 1][1];
}

/**
 * Efeitos de câmera em alta velocidade, todos num único shader de tela cheia (GPU):
 * - desfoque radial que parte do ponto para onde o carro vai, com o centro limpo (a pista continua nítida);
 * - linhas de velocidade só nas bordas;
 * - leve estiramento das laterais (mais forte nos cantos) e um toque de abertura da lente (FOV).
 * O nitro soma intensidade enquanto está ligado e ela volta devagar ao soltar.
 *
 * Roda entre a passada do cenário e a do carro (Renderer.render): o cenário é copiado para uma textura e
 * redesenhado com o efeito; o carro e o painel (cabine) vêm depois e ficam nítidos, nas duas câmeras.
 * Com intensidade zero (abaixo de 125 km/h ou desligado nas opções) não custa nada.
 */
export class SpeedEffects {
  constructor(renderer) {
    this.renderer = renderer;
    this.quality = 'high';          // 'off' | 'low' | 'high'
    this.intensity = 0;             // suavizada
    this.nitro = 0;                 // parte do nitro (suavizada)
    this.time = 0;
    this.texture = null;
    this.size = new Vector2();
    this.center = new Vector2(0.5, 0.5);
    const scale = Number(new URLSearchParams(location.search).get('speedfx'));
    this.levels = scale > 0 ? SPEED_FX_LEVELS.map(([k, v]) => [k * scale, v]) : SPEED_FX_LEVELS;
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.materials = { low: this.#material(5), high: this.#material(10) };
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.materials.high);
    this.quad.frustumCulled = false;
    this.quad.matrixAutoUpdate = false;
    this.scene.add(this.quad);
  }

  #material(samples) {
    return new ShaderMaterial({
      defines: { SAMPLES: samples },
      uniforms: {
        tScene: { value: null },
        uIntensity: { value: 0 },
        uNitro: { value: 0 },
        uCenter: { value: new Vector2(0.5, 0.5) },
        uAspect: { value: 1 },
        uTime: { value: 0 },
        uLines: { value: 1 },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tScene;
        uniform float uIntensity, uNitro, uAspect, uTime, uLines;
        uniform vec2 uCenter;
        varying vec2 vUv;
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float I = uIntensity;
          vec2 d = vUv - uCenter;
          vec2 da = vec2(d.x * uAspect, d.y);
          float r = length(da);
          // máscara: centro limpo, efeito crescendo para as bordas
          float edge = smoothstep(0.18 - 0.06 * I, 0.78, r);
          // estiramento lateral: as laterais "puxam" para fora, mais forte nos cantos
          vec2 uv = vUv - d * vec2(0.055, 0.02) * I * edge * edge;
          // desfoque radial na direção do ponto de fuga (comprimento cresce com a distância do centro)
          vec2 dir = d * (0.11 * I + 0.05 * uNitro) * edge;
          float jitter = hash(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)));
          vec3 col = vec3(0.0);
          for (int i = 0; i < SAMPLES; i++) {
            float t = (float(i) + jitter) / float(SAMPLES);
            col += texture2D(tScene, uv - dir * t).rgb;
          }
          col /= float(SAMPLES);
          // linhas de velocidade: faixas finas em ângulos sorteados, correndo para fora, só nas bordas
          float a = atan(da.y, da.x) / 6.2831853 * 140.0;
          float id = floor(a), h = hash(id * 1.37 + 3.1);
          float on = step(1.0 - (0.18 + 0.32 * I + 0.25 * uNitro), h);
          float travel = fract(uTime * (0.9 + h * 1.6) + h * 11.0);
          float r0 = 0.3 + travel * 0.9, len = 0.12 + 0.25 * h;
          float along = smoothstep(r0, r0 + 0.05, r) * (1.0 - smoothstep(r0 + len - 0.08, r0 + len, r));
          float w = abs(fract(a) - 0.5) * 6.2831853 * r / 140.0;
          float across = 1.0 - smoothstep(0.0006, 0.0006 + 0.0022 * r, w);
          float lines = on * along * across * smoothstep(0.32, 0.6, r) * uLines * (0.22 + 0.28 * I + 0.25 * uNitro);
          col += lines * mix(vec3(1.0), vec3(0.7, 0.85, 1.0), uNitro);
          // escurece de leve os cantos (sensação de túnel)
          col *= 1.0 - (0.14 * I + 0.08 * uNitro) * edge * edge;
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
  }

  /** Compila os dois shaders de antemão (sem travada na primeira vez que o efeito aparece). */
  prewarm() {
    const current = this.quad.material;
    for (const m of Object.values(this.materials)) {
      this.quad.material = m;
      this.renderer.compile(this.scene, this.camera);
    }
    this.quad.material = current;
  }

  setQuality(quality) {
    this.quality = quality;
    if (quality !== 'off') this.quad.material = this.materials[quality] || this.materials.high;
  }

  /** Graus a mais no campo de visão (a câmera abre um pouco com a intensidade). */
  get fovKick() {
    return this.quality === 'off' ? 0 : this.intensity * 5 + this.nitro * 4;
  }

  /** O efeito será desenhado neste quadro. */
  get active() {
    return this.quality !== 'off' && this.intensity + this.nitro > 0.004;
  }

  /**
   * Um quadro: kmh = velocidade do carro em foco; nitro = 0..1 (nível do nitro); camera e velocidade
   * no mundo (vx, vz) dão o ponto de fuga do desfoque.
   */
  update(dt, kmh, nitro, camera, vx = 0, vz = 0) {
    this.time += dt;
    const target = this.quality === 'off' ? 0 : speedFxIntensity(kmh, this.levels);
    const nitroTarget = this.quality === 'off' || !(kmh > 30) ? 0 : nitro * NITRO_FX_BOOST;
    this.intensity += (target - this.intensity) * (1 - Math.exp(-dt / (target > this.intensity ? RISE : FALL)));
    this.nitro += (nitroTarget - this.nitro) * (1 - Math.exp(-dt / (nitroTarget > this.nitro ? 0.25 : 1.1)));
    if (this.intensity < 1e-3 && target === 0) this.intensity = 0;
    if (this.nitro < 1e-3 && nitroTarget === 0) this.nitro = 0;
    if (!this.active) return;
    // ponto de fuga: para onde o carro anda, projetado na tela (de ré ou de lado, volta ao centro)
    const speed = Math.hypot(vx, vz);
    let cx = 0.5, cy = 0.52;
    if (speed > 2) {
      _dir.set(vx / speed, 0, vz / speed);
      _cam.set(0, 0, -1).applyQuaternion(camera.quaternion);
      if (_dir.dot(_cam) > 0.3) {
        _ahead.copy(camera.position).addScaledVector(_dir, 400).project(camera);
        cx = Math.min(0.75, Math.max(0.25, _ahead.x * 0.5 + 0.5));
        cy = Math.min(0.72, Math.max(0.3, _ahead.y * 0.5 + 0.5));
      }
    }
    const k = 1 - Math.exp(-dt / 0.15);
    this.center.x += (cx - this.center.x) * k;
    this.center.y += (cy - this.center.y) * k;
  }

  /** Redesenha o cenário já desenhado na tela com o efeito (chamado pelo Renderer entre as passadas). */
  apply() {
    if (!this.active) return;
    const r = this.renderer;
    r.getDrawingBufferSize(_size);
    if (!this.texture || _size.x !== this.size.x || _size.y !== this.size.y) {
      this.texture?.dispose();
      this.texture = new FramebufferTexture(_size.x, _size.y);
      this.size.copy(_size);
    }
    r.copyFramebufferToTexture(this.texture);
    const u = this.quad.material.uniforms;
    u.tScene.value = this.texture;
    u.uIntensity.value = Math.min(1, this.intensity);
    u.uNitro.value = this.nitro / NITRO_FX_BOOST;
    u.uCenter.value.copy(this.center);
    u.uAspect.value = _size.x / _size.y;
    u.uTime.value = this.time;
    u.uLines.value = this.quality === 'low' ? 0.8 : 1;
    r.render(this.scene, this.camera);
  }

  dispose() {
    this.texture?.dispose();
    this.quad.geometry.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}

const _size = new Vector2(), _dir = new Vector3(), _cam = new Vector3(), _ahead = new Vector3();
