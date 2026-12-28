import { DirectionalLight, Color, Matrix4, Vector3 } from 'three';
import { RENDER_LAYERS, GRAPHICS_PRESETS } from '../utils/Constants.js';
import { installSunShadows } from './shadowChunks.js';

const SUN = new Color(16773596), MOON = new Color(9086207), DAWN = new Color(0xffa766);

installSunShadows();
const NEAR_BOX = 35, FAR_BOX = 130;             // m: meia largura da área de cada mapa de sombra
const NIGHT_SUN = 0.34;                         // força do luar
const FAR_STEP = 22, FAR_TURN = 0.9995;         // o de longe é refeito quando o jogador anda isto, ou o sol vira ~2°
const FAR_REFRESH = 2500;                       // ms: e de tempos em tempos (regiões que ficaram prontas depois)
const _look = new Matrix4(), _inv = new Matrix4(), _v = new Vector3(), _zero = new Vector3(), _up = new Vector3(0, 1, 0);

/**
 * Sol com sombras em dois alcances: o de perto acompanha o jogador, nítido, refeito a cada quadro; o de longe só tem o
 * cenário parado e quase nunca é refeito (custo por quadro perto de zero). Ver shadowChunks.js.
 */
export class Lighting {
  constructor(scene, sunDirection) {
    this.sunDirection = sunDirection;
    this.sun = new DirectionalLight(16773596, 2.6);
    this.sun.castShadow = true;
    this.quality = 'medium';
    // a segunda luz só empresta o mapa de sombra dela (não ilumina)
    this.sunFar = new DirectionalLight(0x000000, 1);
    this.sunFar.castShadow = true;
    this.sunFar.shadow.autoUpdate = false;
    this.farAt = null;                 // onde e com que sol o mapa de longe foi feito
    for (const [light, half, far, bias, normalBias] of [[this.sun, NEAR_BOX, 260, -4e-4, 0.03], [this.sunFar, FAR_BOX, 520, -9e-4, 0.12]]) {
      Object.assign(light.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far });
      light.shadow.bias = bias, light.shadow.normalBias = normalBias;
      light.layers.enable(RENDER_LAYERS.VEHICLE);   // ilumina também a passada do carro
    }
    this.setShadowQuality(this.quality);
    scene.add(this.sun, this.sun.target, this.sunFar, this.sunFar.target);
  }

  setNight(night) {
    this.setDaylight(night ? 0 : 1, 0);
  }

  /** Clima próprio de um mapa (Environment.setAtmosphere): sunColor e sunPower fixos; null volta à hora do dia. */
  setAtmosphere(a) {
    this.atmosphere = a;
    if (this.last) this.setDaylight(...this.last);
  }

  /** Luz do ciclo de dia e noite: lua fraca e azulada (0) até o sol pleno (1), alaranjado no nascer/pôr. */
  setDaylight(light, tint) {
    this.last = [light, tint];
    if (this.atmosphere) return void (this.sun.intensity = this.atmosphere.sunPower, this.sun.color.set(this.atmosphere.sunColor));
    this.sun.intensity = NIGHT_SUN + (2.6 - NIGHT_SUN) * light;
    this.sun.color.lerpColors(MOON, SUN, light).lerp(DAWN, tint * light * 0.8);
  }

  /** 'off' desliga a sombra do sol; 'low' | 'medium' | 'high' definem a resolução; a sombra de longe entra na média. */
  setShadowQuality(quality) {
    this.quality = quality;
    const enabled = quality !== 'off', two = enabled && quality !== 'low';
    this.sun.castShadow = enabled;
    this.sunFar.visible = two;
    this.farAt = null;
    if (!two) this.#disposeShadowMap(this.sunFar);
    if (!enabled) return this.#disposeShadowMap(this.sun);
    const size = GRAPHICS_PRESETS[quality].shadowMapSize;
    for (const light of [this.sun, this.sunFar]) {
      if (light.shadow.mapSize.x === size) continue;
      light.shadow.mapSize.set(size, size);
      this.#disposeShadowMap(light);
    }
  }

  /**
   * A área de sombra acompanha o jogador; y = altura do chão ali (relevo), para ele não sair da caixa de ±35 m. O centro
   * anda de texel em texel do mapa: sem isso as bordas das sombras tremiam com o carro em movimento.
   */
  follow(x, z, y = 0) {
    this.#aim(this.sun, x, y, z, NEAR_BOX, 120);
    if (!this.sunFar.visible) return;
    const d = this.sunDirection, f = this.farAt, now = performance.now();
    if (f && Math.hypot(x - f.x, y - f.y, z - f.z) < FAR_STEP && d.dot(f.sun) > FAR_TURN && now - f.t < FAR_REFRESH) return;
    this.#aim(this.sunFar, x, y, z, FAR_BOX, 260);
    this.farAt = { x, y, z, t: now, sun: d.clone() };
    this.sunFar.shadow.needsUpdate = true;
  }

  #aim(light, x, y, z, half, distance) {
    const d = this.sunDirection, texel = 2 * half / light.shadow.mapSize.x;
    _look.lookAt(d, _zero, _up), _inv.copy(_look).invert();
    _v.set(x, y, z).applyMatrix4(_inv);
    _v.x = Math.round(_v.x / texel) * texel, _v.y = Math.round(_v.y / texel) * texel;
    _v.applyMatrix4(_look);
    light.target.position.copy(_v);
    light.position.copy(_v).addScaledVector(d, distance);
  }

  #disposeShadowMap(light) {
    light.shadow.map?.dispose();
    light.shadow.map = null;
  }
}
