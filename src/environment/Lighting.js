import { DirectionalLight, Color } from 'three';
import { RENDER_LAYERS, GRAPHICS_PRESETS } from '../utils/Constants.js';

const SUN = new Color(16773596), MOON = new Color(9086207), DAWN = new Color(0xffa766);

/** Sol com sombras. A área de sombra acompanha o jogador para manter a nitidez perto dele. */
export class Lighting {
  constructor(scene, sunDirection) {
    this.sunDirection = sunDirection;
    this.sun = new DirectionalLight(16773596, 2.6);
    this.sun.castShadow = true;
    this.quality = 'medium';
    this.setShadowQuality(this.quality);
    Object.assign(this.sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 260 });
    this.sun.shadow.bias = -4e-4;
    this.sun.shadow.normalBias = 0.03;
    this.sun.layers.enable(RENDER_LAYERS.VEHICLE);   // ilumina também a passada do carro
    scene.add(this.sun, this.sun.target);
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
    this.sun.intensity = 0.15 + (2.6 - 0.15) * light;
    this.sun.color.lerpColors(MOON, SUN, light).lerp(DAWN, tint * light * 0.8);
  }

  /** 'off' desliga a sombra do sol; 'low' | 'medium' | 'high' definem a resolução do mapa de sombra. */
  setShadowQuality(quality) {
    this.quality = quality;
    const enabled = quality !== 'off';
    this.sun.castShadow = enabled;
    if (!enabled) {
      this.#disposeShadowMap();
      return;
    }
    const size = GRAPHICS_PRESETS[quality].shadowMapSize;
    if (this.sun.shadow.mapSize.x === size) return;
    this.sun.shadow.mapSize.set(size, size);
    this.#disposeShadowMap();
  }

  /** A área de sombra acompanha o jogador; y = altura do chão ali (relevo), para ele não sair da caixa de ±35 m. */
  follow(x, z, y = 0) {
    const d = this.sunDirection;
    this.sun.position.set(x + d.x * 120, y + d.y * 120, z + d.z * 120);
    this.sun.target.position.set(x, y, z);
  }

  #disposeShadowMap() {
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
  }
}
