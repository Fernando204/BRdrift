import {
  Scene, Fog, Color, Mesh, SphereGeometry, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  Float32BufferAttribute, BackSide, PMREMGenerator, Vector3,
} from 'three';
import { surface } from './surfaces.js';
import { SUN_DIRECTION } from '../utils/Constants.js';
import { NIGHT_BELOW } from './DayCycle.js';
import { Sky } from './Sky.js';

const DAY = { fog: 13229292, fogNear: 150, envIntensity: 0.9 };
export const SEA_CLIP_SAMPLES = 145;   // linha da costa amostrada (recorte do gramado no mar)
const NIGHT = { fog: 659488, fogNear: 40, fogFar: 320, envIntensity: 0.34 };
/** Nascer/pôr do sol: horizonte alaranjado, alto do céu azul-arroxeado e neblina quente. */
const DUSK_FOG = new Color(0xc98d6e);
const DEFAULT_SUN = new Vector3(...SUN_DIRECTION).normalize();
/** Noite fixa (fora do modo online): lua crescente quase cheia, a meia altura, do lado oposto ao sol do dia. */
const OFFLINE_MOON = new Vector3(-0.55, 0.5, -0.45).normalize(), OFFLINE_MOON_PHASE = 0.4;
const _fogDay = new Color(DAY.fog), _fogNight = new Color(NIGHT.fog);
const _sun = new Vector3(), _moon = new Vector3(), _below = new Vector3();

/** Cena 3D base: céu (sol, lua, estrelas e nuvens), mapa de reflexos, neblina e o gramado infinito. */
export class Environment {
  constructor(renderer) {
    this.renderer = renderer;          // as arenas desenham o céu e os reflexos delas ao serem montadas
    this.atmosphere = null;            // clima fixo do mapa (setAtmosphere)
    this.scene = new Scene();
    this.scene.fog = new Fog(DAY.fog, DAY.fogNear, 700);
    this.sunDirection = new Vector3(...SUN_DIRECTION).normalize();

    this.sky = new Sky(900);           // sol, lua, estrelas e nuvens num único shader
    this.sky.mesh.renderOrder = 2;     // desenhado depois dos opacos: só os pixels de fundo são pintados
    this.scene.add(this.sky.mesh);

    // reflexos do ambiente: renderiza um céu pequeno uma única vez e descarta o gerador
    const envScene = new Scene();
    const envSky = createSkyDome(50, this.sunDirection, true);
    envScene.add(envSky);
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    this.scene.environmentIntensity = DAY.envIntensity;
    pmrem.dispose();
    envSky.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });

    this.ground = new Mesh(new PlaneGeometry(2e3, 2e3), surface(new MeshStandardMaterial({ roughness: 1 }), 'grama'));
    // recorte do mar: na praia o gramado não existe depois da linha d'água (senão aparece nos vales das ondas)
    this.seaClip = { on: { value: 0 }, x0: { value: 0 }, dx: { value: 1 }, shore: { value: new Float32Array(SEA_CLIP_SAMPLES) } };
    const grass = this.ground.material.onBeforeCompile;
    this.ground.material.onBeforeCompile = shader => {
      grass(shader);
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
    this.tint = 0;                     // laranja do nascer/pôr do sol
    this.moonPhase = OFFLINE_MOON_PHASE;
    this.mapFogFar = 700;
    this.renderDistance = null;
  }

  /**
   * Clima próprio de um mapa (arenas de drift): substitui a hora do dia enquanto ele estiver carregado; null volta ao normal.
   * @param a { daylight, tint, sun: [x, y, z], fog, near, far, env } fog: cor da neblina; near e far em m; env: força dos reflexos do cenário
   */
  setAtmosphere(a) {
    if (a === this.atmosphere) return;
    this.atmosphere = a;
    this.sky.mesh.visible = !a;
    if (this.last) this.setDaylight(...this.last);
  }

  /** O gramado acompanha o tamanho do mapa (a cidade é maior que o circuito). */
  setGroundScale(scale) {
    this.ground.scale.setScalar(scale);
  }

  /** Mapa com relevo: a malha do terreno (TerrainMesh) faz o papel do chão plano, que some. */
  setGroundVisible(visible) {
    this.ground.visible = visible;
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
    if (night) this.setDaylight(0, 0, OFFLINE_MOON, _below.copy(OFFLINE_MOON).negate(), OFFLINE_MOON_PHASE);
    else this.setDaylight(1, 0, DEFAULT_SUN, DEFAULT_SUN, OFFLINE_MOON_PHASE);
  }

  /**
   * Luz contínua do ciclo de dia e noite (o modo online usa o relógio do servidor).
   * @param light 0 (noite) a 1 (dia)
   * @param tint  0 a 1: laranja do nascer/pôr do sol
   * @param sun   direção da luz principal (sol de dia, lua de noite), copiada para sunDirection
   * @param glow  direção do sol de verdade (abaixo do horizonte à noite): disco do sol, brilho alaranjado
   *              do céu e, do lado oposto, a lua
   * @param moonPhase fase da lua: 0 nova, 0,5 cheia
   */
  setDaylight(light, tint, sun, glow = sun, moonPhase = this.moonPhase) {
    this.last = [light, tint, [sun[0] ?? sun.x, sun[1] ?? sun.y, sun[2] ?? sun.z], [glow[0] ?? glow.x, glow[1] ?? glow.y, glow[2] ?? glow.z], moonPhase];
    const own = this.atmosphere;
    if (own) light = own.daylight, tint = own.tint ?? 0, sun = own.sun;
    this.daylight = light;
    this.tint = tint;
    this.night = light < NIGHT_BELOW;
    this.moonPhase = moonPhase;
    this.sunDirection.set(sun[0] ?? sun.x, sun[1] ?? sun.y, sun[2] ?? sun.z).normalize();
    this.scene.environmentIntensity = NIGHT.envIntensity + (DAY.envIntensity - NIGHT.envIntensity) * light;
    const fog = this.scene.fog;
    fog.color.lerpColors(_fogNight, _fogDay, light).lerp(DUSK_FOG, tint * (0.25 + 0.5 * light));
    fog.near = NIGHT.fogNear + (DAY.fogNear - NIGHT.fogNear) * light;
    _sun.set(glow[0] ?? glow.x, glow[1] ?? glow.y, glow[2] ?? glow.z).normalize();
    _moon.copy(_sun).negate();                       // a lua fica do lado oposto ao sol
    this.sky.set(light, tint, _sun, _moon, moonPhase);
    if (own) this.scene.environmentIntensity = own.env, fog.color.set(own.fog), fog.near = own.near;
    this.#applyFog();
  }

  /** O céu acompanha a câmera para nunca ser alcançado; dt anima nuvens e estrelas. */
  followCamera(camera, dt = 0) {
    this.sky.update(camera, dt);
  }

  #applyFog() {
    const fog = this.scene.fog;
    fog.far = this.atmosphere ? Math.min(this.atmosphere.far, Math.max(this.renderDistance ?? 1e4, 420)) : this.renderDistance ?? NIGHT.fogFar + (this.mapFogFar - NIGHT.fogFar) * this.daylight;
    this.sky.setFog(fog.color, fog.far);
  }
}

/** Céu simples dos reflexos (renderizado uma vez): gradiente nos vértices e, opcionalmente, o sol. */
function createSkyDome(radius, sunDirection, withSun) {
  const geo = new SphereGeometry(radius, 32, 16);
  const pos = geo.attributes.position;
  const horizon = new Color(13624306), zenith = new Color(0x5f86ae), below = new Color(0x87826f), c = new Color();   // mais neutro que o céu que se vê: a sombra não fica azul-marinho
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
