import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3 } from 'three';
import { RENDER_LAYERS } from '../../utils/Constants.js';

const POOL_SIZE = 640;        // nitro + jato dos ultra propulsores (caminhão)
const RATE = 240;            // partículas por segundo por saída de escape, com o nitro no máximo
const _p = new Vector3();

/**
 * Chama do nitro no escape: um único Points com um conjunto fixo de partículas reaproveitadas (sem criar
 * objetos durante o jogo). Serve ao seu carro e aos carros dos outros jogadores (emit() por carro e quadro).
 * Cada partícula vive ~0,1 s: núcleo azulado que esfria para laranja, somado à imagem (sem escrever na
 * profundidade). Sem partículas vivas, nada é enviado à placa de vídeo.
 */
export class NitroFlames {
  constructor(scene) {
    this.pos = new Float32Array(POOL_SIZE * 3);
    this.life = new Float32Array(POOL_SIZE);        // 1 = acabou de sair, 0 = apagada
    this.size = new Float32Array(POOL_SIZE);
    this.vel = new Float32Array(POOL_SIZE * 3);
    this.decay = new Float32Array(POOL_SIZE);
    this.next = 0;
    this.alive = 0;
    this.carry = new WeakMap();                     // fração de partícula que sobrou por carro
    const geometry = new BufferGeometry();
    this.posAttr = new BufferAttribute(this.pos, 3);
    this.lifeAttr = new BufferAttribute(this.life, 1);
    this.sizeAttr = new BufferAttribute(this.size, 1);
    for (const a of [this.posAttr, this.lifeAttr, this.sizeAttr]) a.setUsage(35048);   // DynamicDrawUsage
    geometry.setAttribute('position', this.posAttr);
    geometry.setAttribute('aLife', this.lifeAttr);
    geometry.setAttribute('aSize', this.sizeAttr);
    this.material = new ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute float aLife;
        attribute float aSize;
        uniform float uScale;
        varying float vLife;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aLife > 0.0 ? aSize * (0.45 + 0.55 * aLife) * uScale / max(0.3, -mv.z) : 0.0;
        }`,
      fragmentShader: /* glsl */`
        varying float vLife;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          if (r > 1.0 || vLife <= 0.0) discard;
          float core = 1.0 - r * r;
          vec3 hot = vec3(0.85, 0.92, 1.0), blue = vec3(0.25, 0.45, 1.0), warm = vec3(1.0, 0.42, 0.12);
          vec3 col = mix(warm, mix(blue, hot, core * core), smoothstep(0.35, 0.85, vLife));
          gl_FragColor = vec4(col * core * (0.06 + 1.15 * vLife * vLife), 1.0);
        }`,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.points = new Points(geometry, this.material);
    this.points.frustumCulled = false;              // as posições mudam todo quadro
    this.points.layers.set(RENDER_LAYERS.VEHICLE);
    this.points.renderOrder = 5;
    this.points.visible = false;
    scene.add(this.points);
  }

  /** Muda de cena (rua, boate...). */
  setScene(scene) {
    if (this.points.parent !== scene) scene.add(this.points);
  }

  /**
   * Solta a chama nos escapes de um carro neste quadro.
   * @param vehicle  Vehicle (usa model.matrixWorld: acompanha rolagem e arfagem)
   * @param exhaust  [[x, y, z], ...] saídas do escape no modelo (x à esquerda, z para a frente)
   * @param state    {h, vf} rumo e velocidade longitudinal (m/s)
   * @param level    0..1 intensidade (entrada progressiva do nitro)
   * @param scale    tamanho da chama (1 = nitro; os ultra propulsores soltam um jato bem maior e mais longo)
   * @param key      objeto que guarda a fração de partícula que sobrou (padrão: o carro; o jato usa o seu)
   */
  emit(vehicle, exhaust, state, level, dt, scale = 1, key = vehicle) {
    if (!exhaust?.length || level <= 0.02) return;
    const m = vehicle.model.matrixWorld;
    const fx = Math.sin(state.h), fz = Math.cos(state.h), v = state.vf || 0;
    let carry = (this.carry.get(key) || 0) + RATE * level * dt;
    const count = Math.floor(carry);
    this.carry.set(key, carry - count);
    for (let n = 0; n < count; n++) {
      for (const e of exhaust) {
        const i = this.next, j = i * 3;
        this.next = (i + 1) % POOL_SIZE;
        // espalha a saída pelo quadro: a chama não fica em "degraus" a velocidade alta
        const back = Math.random() * v * dt;
        _p.set(e[0], e[1], e[2]).applyMatrix4(m);
        this.pos[j] = _p.x - fx * back;
        this.pos[j + 1] = _p.y;
        this.pos[j + 2] = _p.z - fz * back;
        const jet = (6 + Math.random() * 4) * scale;   // m/s para trás, relativo ao carro
        this.vel[j] = fx * (v * 0.9 - jet) + (Math.random() - 0.5) * 0.8;
        this.vel[j + 1] = 0.2 + Math.random() * 0.5;
        this.vel[j + 2] = fz * (v * 0.9 - jet) + (Math.random() - 0.5) * 0.8;
        if (this.life[i] <= 0) this.alive++;
        this.life[i] = 1;
        this.decay[i] = 1 / ((0.09 + Math.random() * 0.1 * level) * Math.sqrt(scale));
        this.size[i] = (0.26 + Math.random() * 0.16) * (0.6 + 0.4 * level) * scale;
      }
    }
  }

  /** Move e apaga as partículas; camera e altura da tela dão o tamanho dos pontos. */
  update(dt, camera, viewportHeight) {
    if (!this.alive) {
      if (this.points.visible) this.points.visible = false;
      return;
    }
    let alive = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      if (this.life[i] <= 0) continue;
      const l = this.life[i] - dt * this.decay[i];
      if (l <= 0) {
        this.life[i] = 0;
        continue;
      }
      this.life[i] = l;
      alive++;
      const j = i * 3;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
    }
    this.alive = alive;
    this.points.visible = true;
    this.posAttr.needsUpdate = this.lifeAttr.needsUpdate = this.sizeAttr.needsUpdate = true;
    this.material.uniforms.uScale.value = viewportHeight * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  }

  /** Compila o shader de antemão (o primeiro nitro não trava o jogo). */
  prewarm(renderer, camera) {
    renderer.compile(this.points, camera);
  }

  dispose() {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
