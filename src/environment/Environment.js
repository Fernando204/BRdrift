import {
  Scene, Fog, Color, Mesh, SphereGeometry, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  Float32BufferAttribute, BackSide, PMREMGenerator, Vector3,
} from 'three';
import { createCanvasTexture } from './textures.js';
import { SUN_DIRECTION } from '../utils/Constants.js';
import { NIGHT_BELOW } from './DayCycle.js';

const DAY = { fog: 13229292, fogNear: 150, envIntensity: 0.9, sky: 1 };
export const SEA_CLIP_SAMPLES = 145;   // linha da costa amostrada (recorte do gramado no mar)
const NIGHT = { fog: 659488, fogNear: 40, fogFar: 320, envIntensity: 0.18, sky: 0.06 };
/** Nascer/pôr do sol: horizonte alaranjado, alto do céu azul-arroxeado e neblina quente. */
const DUSK = { horizon: new Color(0xff9a5c), zenith: new Color(0x4b5a94), fog: new Color(0xc98d6e) };
const DEFAULT_SUN = new Vector3(...SUN_DIRECTION).normalize();
const _fogDay = new Color(DAY.fog), _fogNight = new Color(NIGHT.fog), _c = new Color(), _warm = new Color();

/** Cena 3D base: céu em gradiente, mapa de reflexos, neblina e o gramado infinito. */
export class Environment {
  constructor(renderer) {
    this.scene = new Scene();
    this.scene.fog = new Fog(DAY.fog, DAY.fogNear, 700);
    this.sunDirection = new Vector3(...SUN_DIRECTION).normalize();

    this.sky = createSkyDome(900, this.sunDirection, false);
    this.sky.renderOrder = 2;          // desenhado depois dos opacos: só os pixels de fundo são pintados
    this.skyDayColors = this.sky.geometry.attributes.color.array.slice();   // cores do dia (base do ciclo)
    this.scene.add(this.sky);

    // reflexos do ambiente: renderiza um céu pequeno uma única vez e descarta o gerador
    const envScene = new Scene();
    const envSky = createSkyDome(50, this.sunDirection, true);
    envScene.add(envSky);
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    this.scene.environmentIntensity = DAY.envIntensity;
    pmrem.dispose();
    envSky.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });

    this.groundTexture = createCanvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#4f7d3a', g.fillRect(0, 0, w, h);
      for (let n = 0; n < 2500; n++) {
        g.fillStyle = `hsl(${85 + Math.random() * 30},${35 + Math.random() * 20}%,${25 + Math.random() * 18}%)`;
        g.fillRect(Math.random() * w, Math.random() * h, 2, 2 + Math.random() * 3);
      }
    }, 400, 400);
    this.ground = new Mesh(new PlaneGeometry(2e3, 2e3), new MeshStandardMaterial({ map: this.groundTexture, roughness: 1 }));
    // recorte do mar: na praia o gramado não existe depois da linha d'água (senão aparece nos vales das ondas)
    this.seaClip = { on: { value: 0 }, x0: { value: 0 }, dx: { value: 1 }, shore: { value: new Float32Array(SEA_CLIP_SAMPLES) } };
    this.ground.material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { uSeaClip: this.seaClip.on, uSeaX0: this.seaClip.x0, uSeaDx: this.seaClip.dx, uSeaShore: this.seaClip.shore });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec2 vGroundXZ;
uniform float uSeaClip, uSeaX0, uSeaDx;
uniform float uSeaShore[${SEA_CLIP_SAMPLES}];`)
        .replace('void main() {', `void main() {
  if (uSeaClip > 0.5) {
    float f = clamp((vGroundXZ.x - uSeaX0) / uSeaDx, 0.0, ${(SEA_CLIP_SAMPLES - 1.001).toFixed(3)});
    int i = int(f);
    if (vGroundXZ.y > mix(uSeaShore[i], uSeaShore[i + 1], fract(f)) + 6.0) discard;
  }`);
    };
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.ground.renderOrder = 1;       // depois de ruas e prédios (menos sobreposição de pixels)
    this.scene.add(this.ground);

    this.night = false;
    this.daylight = 1;
    this.painted = null;               // { light, tint, glow } do último céu pintado
    this.mapFogFar = 700;
    this.renderDistance = null;
  }

  /** O gramado acompanha o tamanho do mapa (a cidade é maior que o circuito). */
  setGroundScale(scale) {
    this.ground.scale.setScalar(scale);
    this.groundTexture.repeat.set(400 * scale, 400 * scale);
  }

  /** Mapa com mar: { x0, dx, values } (z da linha d'água a cada dx metros a partir de x0); null desliga. */
  setSeaClip(clip) {
    const c = this.seaClip, ok = clip && clip.values.length === SEA_CLIP_SAMPLES;
    c.on.value = ok ? 1 : 0;
    if (ok) c.x0.value = clip.x0, c.dx.value = clip.dx, c.shore.value.set(clip.values);
  }

  setMapFogFar(far) {
    this.mapFogFar = far;
    this.#applyFog();
  }

  setRenderDistance(distance) {
    this.renderDistance = distance;
    this.#applyFog();
  }

  /** Dia ou noite fixos (escolha do jogador fora do modo online). */
  setNight(night) {
    this.setDaylight(night ? 0 : 1, 0, DEFAULT_SUN, DEFAULT_SUN);
  }

  /**
   * Luz contínua do ciclo de dia e noite (o modo online usa o relógio do servidor).
   * @param light 0 (noite) a 1 (dia)
   * @param tint  0 a 1: laranja do nascer/pôr do sol
   * @param sun   direção da luz principal (sol de dia, lua de noite), copiada para sunDirection
   * @param glow  direção do sol de verdade, para o brilho alaranjado do céu
   */
  setDaylight(light, tint, sun, glow = sun) {
    this.daylight = light;
    this.night = light < NIGHT_BELOW;
    this.sunDirection.set(sun[0] ?? sun.x, sun[1] ?? sun.y, sun[2] ?? sun.z).normalize();
    this.scene.environmentIntensity = NIGHT.envIntensity + (DAY.envIntensity - NIGHT.envIntensity) * light;
    const fog = this.scene.fog;
    fog.color.lerpColors(_fogNight, _fogDay, light).lerp(DUSK.fog, tint * (0.25 + 0.5 * light));
    fog.near = NIGHT.fogNear + (DAY.fogNear - NIGHT.fogNear) * light;
    this.sky.material.color.setScalar(1);
    this.#paintSky(light, tint, glow[0] ?? glow.x, glow[2] ?? glow.z);
    this.#applyFog();
  }

  /** Cores do céu (por vértice): o céu do dia escurece à noite e ganha laranja do lado do sol no crepúsculo. */
  #paintSky(light, tint, gx, gz) {
    const p = this.painted;
    if (p && Math.abs(p.light - light) < 0.004 && Math.abs(p.tint - tint) < 0.004 && Math.abs(p.gx - gx) < 0.02) return;
    this.painted = { light, tint, gx };
    const geo = this.sky.geometry, pos = geo.attributes.position, col = geo.attributes.color, base = this.skyDayColors;
    const r = geo.parameters.radius, k = NIGHT.sky + (1 - NIGHT.sky) * light, gl = Math.hypot(gx, gz) || 1;
    for (let i = 0; i < pos.count; i++) {
      _c.setRGB(base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k);
      const h = pos.getY(i) / r;
      if (tint > 0.001 && h > -0.05) {
        const up = Math.max(h, 0), facing = Math.max((pos.getX(i) * gx + pos.getZ(i) * gz) / (r * gl), 0);
        _warm.lerpColors(DUSK.horizon, DUSK.zenith, Math.pow(up, 0.6)).multiplyScalar(0.25 + 0.75 * light);
        _c.lerp(_warm, Math.min(1, tint * (0.35 + 0.65 * facing) * Math.pow(1 - up, 1.2)));
      }
      col.setXYZ(i, _c.r, _c.g, _c.b);
    }
    col.needsUpdate = true;
  }

  /** O céu acompanha a câmera para nunca ser alcançado. */
  followCamera(camera) {
    this.sky.position.copy(camera.position);
  }

  #applyFog() {
    this.scene.fog.far = this.renderDistance ?? NIGHT.fogFar + (this.mapFogFar - NIGHT.fogFar) * this.daylight;
  }
}

/** Esfera com gradiente de cor nos vértices (horizonte claro, zênite azul) e, opcionalmente, o sol. */
function createSkyDome(radius, sunDirection, withSun) {
  const geo = new SphereGeometry(radius, 32, 16);
  const pos = geo.attributes.position;
  const horizon = new Color(13624306), zenith = new Color(3108804), below = new Color(7176034), c = new Color();
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / radius;
    h < 0 ? c.copy(below) : c.lerpColors(horizon, zenith, Math.pow(h, 0.5));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const dome = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  if (withSun) {
    const sun = new Mesh(new SphereGeometry(radius * 0.08, 16, 8), new MeshBasicMaterial({ color: new Color(14, 12, 9) }));
    sun.position.copy(sunDirection).multiplyScalar(radius * 0.9);
    dome.add(sun);
  }
  return dome;
}
