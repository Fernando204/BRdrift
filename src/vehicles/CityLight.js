import {
  BackSide, Camera, Color, DataTexture, FloatType, HalfFloatType, LinearFilter, Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, NearestFilter, PlaneGeometry, PMREMGenerator,
  RGBAFormat, Scene, ShaderChunk, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderTarget,
} from 'three';
import { LAMP, LAMPS_PER_CELL, LAMP_CELL } from '../environment/LampField.js';
import { bindCabinLight, CABIN_LIGHT, CABIN_PARS } from './CabinLight.js';

/**
 * Luz do lugar nos carros: as lâmpadas da rua (LampField do mapa) e o que a pintura reflete (céu, horizonte, prédios).
 *
 * As lâmpadas não são luzes do Three.js: cada uma pesaria no shader de todos os materiais do cenário. Elas vão numa textura, uma
 * grade de células de 12 m em volta do jogador, com as 4 lâmpadas mais fortes de cada célula. Cada pixel de carro lê só a célula
 * dele, então o custo não depende de quantos postes ou carros há, e os carros dos outros recebem a luz de onde estão.
 *
 * Os reflexos são dois ambientes feitos uma vez, um de dia e um de noite. A mistura dos dois só é refeita quando a hora muda, e
 * os carros leem uma textura só (escolher entre elas no shader custava 1 ms por quadro). Nos interiores (boate, garagens,
 * menus) vale o ambiente da própria cena.
 *
 * A pintura (polishPaint) reflete uma versão própria e macia desses ambientes: sem nuvens recortadas, horizonte em degraus nem
 * janelas acesas, que no capô e no teto viravam manchas. É só outra textura no mesmo uniform: mesmo shader, mesmo custo.
 */
const SIDE = 64;                       // células de lado da grade (768 m); potência de dois: o shader usa & no lugar da divisão
const RECENTRE = 4;                    // células andadas antes de refazer a grade
const DAY_STRENGTH = 0.95, NIGHT_STRENGTH = 1.5;
const DAWN = new Color(1.25, 0.82, 0.58);
/** Intensidade (cor) por m² de alcance, por tipo (LAMP em LampField.js). */
const LAMP_COLORS = [new Color(0.27, 0.205, 0.13), new Color(0.17, 0.182, 0.2), new Color(0.15, 0.115, 0.07)];

const grid = new DataTexture(new Float32Array(SIDE * LAMPS_PER_CELL * SIDE * 4), SIDE * LAMPS_PER_CELL, SIDE, RGBAFormat, FloatType);
grid.minFilter = grid.magFilter = NearestFilter;
grid.generateMipmaps = false;
grid.needsUpdate = true;

/** Verniz (F0): o da pintura é o de um verniz automotivo; o dos outros materiais envernizados (rodas, emblemas), um pouco mais forte. */
const COAT_F0 = 0.085, PAINT_F0 = 0.075;
/** Quanto a base perde do reflexo próprio debaixo do verniz (quem reflete ali é ele): sem isso as cores escuras ficam acinzentadas. */
const UNDER_COAT = 0.75;

const uniforms = {
  uCoatF0: { value: COAT_F0 }, uUnderCoat: { value: 0 },
  uLampsOn: { value: 0 },                                    // cena do mundo, com lâmpada acesa por perto
  uCarEnv: { value: null }, uCarEnvPower: { value: new Vector3() },   // o que os carros refletem na cena que está sendo desenhada
  uLampGrid: { value: grid }, uLampCentre: { value: new Vector2(1e6, 1e6) },
  uLampColors: { value: LAMP_COLORS.map(() => new Color(0)) },
};
/** Os mesmos, com o ambiente e o verniz da pintura. */
const paintUniforms = { ...uniforms, uCarEnv: { value: null }, uCoatF0: { value: PAINT_F0 }, uUnderCoat: { value: UNDER_COAT } };

const PARS = `
uniform float uCoatF0, uUnderCoat;
uniform float uLampsOn;
uniform vec3 uLampColors[${LAMP_COLORS.length}];
uniform vec2 uLampCentre;
uniform highp sampler2D uLampGrid;
#ifdef USE_ENVMAP
uniform sampler2D uCarEnv;
uniform vec3 uCarEnvPower;
#define carEnvironment(dir, rough) (textureCubeUV(uCarEnv, dir, rough).rgb * uCarEnvPower)
#endif
`;
const ENV_CHUNK = ShaderChunk.envmap_physical_pars_fragment
  .replace(/vec4 envMapColor = textureCubeUV\( envMap, envMapRotation \* (\w+), ([\w.]+) \);/g, 'vec3 envMapColor = carEnvironment($1, $2);')
  .replaceAll('envMapColor.rgb * envMapIntensity', 'envMapColor');

// A lâmpada tem tamanho: o brilho dela no verniz é uma mancha alongada, não um ponto (que piscaria com o carro andando).
const LAMPS = `
#ifdef USE_CLEARCOAT
material.clearcoatF0 = vec3(uCoatF0);
#endif
if (uLampsOn > 0.5) {
  vec3 lampAt = geometryPosition * mat3(viewMatrix) + cameraPosition;
  ivec2 lampCell = ivec2(floor(lampAt.xz / ${LAMP_CELL.toFixed(1)}));
  if (all(lessThan(abs(vec2(lampCell) + 0.5 - uLampCentre), vec2(${(SIDE / 2).toFixed(1)})))) {
    // GGX com a visibilidade simplificada (1 / (L·H)²): metade das contas do cálculo geral, e a mesma mancha nestas rugosidades
    float baseA = pow2(pow2(max(material.roughness, 0.22))), baseShine = baseA * 0.0796;
    vec3 lampDiffuse = vec3(0.0), lampBase = vec3(0.0);
    #ifdef USE_CLEARCOAT
    float coatA = pow2(pow2(max(material.clearcoatRoughness, 0.13))), coatShine = coatA * 0.0796;
    vec3 lampCoat = vec3(0.0);
    #endif
    float bounce = 0.11 - 0.06 * dot(geometryNormal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    ivec2 lampTexel = (lampCell & ${SIDE - 1}) * ivec2(${LAMPS_PER_CELL}, 1);
    for (int i = 0; i < ${LAMPS_PER_CELL}; i++) {
      vec4 data = texelFetch(uLampGrid, lampTexel + ivec2(i, 0), 0);
      if (data.w <= 0.0) break;
      int kind = int(data.w / 256.0);
      float reach = data.w - float(kind) * 256.0;
      vec3 to = data.xyz - lampAt;
      float d2 = dot(to, to), r2 = reach * reach, fade = max(0.0, 1.0 - d2 / r2);
      vec3 power = uLampColors[kind] * (r2 * fade * fade / max(d2, 4.0));
      if (power.r <= 0.0005) continue;
      vec3 lampDir = normalize((viewMatrix * vec4(to, 0.0)).xyz), mid = normalize(lampDir + geometryViewDir);
      float facing = dot(geometryNormal, lampDir), grazing = 1.0 / max(0.1, pow2(dot(lampDir, mid)));
      // a luz que volta do asfalto e das fachadas ilumina também os lados que a lâmpada não vê
      lampDiffuse += power * (max(facing, 0.0) + bounce);
      if (facing <= 0.0) continue;
      vec3 shine = power * (facing * grazing);
      lampBase += shine * (baseShine / pow2(1.0 - pow2(saturate(dot(geometryNormal, mid))) * (1.0 - baseA)));
      #ifdef USE_CLEARCOAT
      lampCoat += shine * (coatShine / pow2(1.0 - pow2(saturate(dot(geometryClearcoatNormal, mid))) * (1.0 - coatA)));
      #endif
    }
    reflectedLight.directDiffuse += lampDiffuse * BRDF_Lambert(material.diffuseColor);
    reflectedLight.directSpecular += lampBase * material.specularColor;
    #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect += lampCoat * material.clearcoatF0;
    #endif
  }
}
`;

/** Pintura perolizada: a cor muda com o ângulo. O tipo chega ao shader (também nas malhas fundidas) pela força do verniz. */
export const PEARL_COAT = 0.9;
const PAINT = `
#ifdef USE_CLEARCOAT
float covered = uUnderCoat * material.clearcoat * (1.0 - metalnessFactor);
material.specularColor *= 1.0 - covered, material.specularF90 *= 1.0 - covered;
if (abs(material.clearcoat - ${PEARL_COAT.toFixed(2)}) < 0.012) {
  float turn = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
  vec3 mica = 0.5 + 0.5 * cos(6.2832 * (turn * 0.75 + vec3(0.02, 0.36, 0.62)));
  float body = dot(material.diffuseColor, vec3(0.3, 0.6, 0.1));
  material.diffuseColor = mix(material.diffuseColor, mica * (body + 0.12), 0.04 + 0.20 * smoothstep(0.1, 0.8, turn));
  material.specularColor += mica * 0.05;
}
#endif
`;

/** Luz do lugar no shader de um material de carro (CarBake.js e PaintMask.js a chamam de dentro dos deles). paint: pintura da carroceria. */
export function cityLight(shader, paint = false) {
  Object.assign(shader.uniforms, paint ? paintUniforms : uniforms);
  bindCabinLight(shader);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <envmap_physical_pars_fragment>', PARS + CABIN_PARS + ENV_CHUNK)
    .replace('#include <lights_fragment_begin>', PAINT + '#include <lights_fragment_begin>\n' + LAMPS + CABIN_LIGHT);
}

/** onBeforeCompile dos materiais dos carros: um só para todos, para dividirem o programa. */
export function cityMaterial(shader) { cityLight(shader, isPaint(this)); }

export const isPaint = m => !!m.userData?.paint;

/** O material não tem shader próprio (além desta luz)? */
export const isPlainShader = m => m.onBeforeCompile === Material.prototype.onBeforeCompile || m.onBeforeCompile === cityMaterial;

export function lightMaterial(m) {
  if (m?.sheen > 0 && /Borracha|Pneu/i.test(m.name)) m.sheen = 0, m.needsUpdate = true;   // o "veludo" branco do modelo deixava o pneu cinza-claro
  if (!m?.isMeshStandardMaterial || m.onBeforeCompile !== Material.prototype.onBeforeCompile) return;
  m.onBeforeCompile = cityMaterial;
  m.needsUpdate = true;
}

/** Liga a luz do lugar em todos os materiais de um carro (ou peça dele). */
export function lightCar(root) {
  if (root.userData.isCharacter) return;
  if (root.isMesh) for (const m of [].concat(root.material)) lightMaterial(m);
  for (const child of root.children) lightCar(child);
}

// ------------------------------------------------------------------ por quadro

let world = null, mixer = null, paintMixer = null, lampsOn = 0, field = null, night = 0, density = 0, always = false;   // always: há lâmpadas de túnel na grade
const _day = new Vector3(), centre = { i: Infinity, j: Infinity };

/** Prepara os reflexos; scene é a cena do mundo (a única com a luz da cidade). */
export function initCityLight(renderer, scene) {
  world = scene;
  const pmrem = new PMREMGenerator(renderer);
  mixer = new Mixer(renderer, surroundings(pmrem, DAY_SKY), surroundings(pmrem, NIGHT_SKY, 0.03));
  paintMixer = new Mixer(renderer, surroundings(pmrem, DAY_PAINT, 0.03), surroundings(pmrem, NIGHT_PAINT, 0.03));
  pmrem.dispose();
}

/** Soma dos ambientes de dia e de noite, com a força de cada um. */
class Mixer {
  constructor(renderer, day, night) {
    const { width, height } = day.image;
    this.renderer = renderer;
    this.target = new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
    this.day = new Vector3(-1, 0, 0), this.night = -1;
    this.uniforms = { uDay: { value: day }, uNight: { value: night }, uDayPower: { value: new Vector3() }, uNightPower: { value: 0 } };
    this.scene = new Scene();
    this.scene.add(new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vAt;\nvoid main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vAt;\nuniform sampler2D uDay, uNight;\nuniform vec3 uDayPower;\nuniform float uNightPower;\nvoid main() { gl_FragColor = vec4(texture2D(uDay, vAt).rgb * uDayPower + texture2D(uNight, vAt).rgb * uNightPower, 1.0); }',
    })));
    this.scene.children[0].frustumCulled = false;
    this.camera = new Camera();
  }

  /** Só redesenha quando a diferença já daria para notar. */
  set(day, night) {
    if (this.day.distanceTo(day) < 0.008 && Math.abs(this.night - night) < 0.008) return;
    this.day.copy(day), this.night = night;
    this.uniforms.uDayPower.value.copy(day), this.uniforms.uNightPower.value = night;
    const r = this.renderer, before = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.render(this.scene, this.camera);
    r.setRenderTarget(before);
  }
}

/** Chamado antes de desenhar cada cena com carros. */
export function useCityLight(scene) {
  const city = scene === world && mixer;
  uniforms.uLampsOn.value = city ? lampsOn : 0;
  uniforms.uCarEnv.value = city ? mixer.target.texture : scene.environment;
  paintUniforms.uCarEnv.value = city ? paintMixer.target.texture : scene.environment;
  uniforms.uCarEnvPower.value.setScalar(city ? 1 : scene.environmentIntensity);
}

/**
 * @param lamps LampField do mapa (null: sem lâmpadas)
 * @param focus { x, z } do jogador
 * @param env Environment (hora do dia)
 */
export function updateCityLight(lamps, focus, env, dt) {
  const target = env.night ? 1 : 0, ci = Math.floor(focus.x / LAMP_CELL), cj = Math.floor(focus.z / LAMP_CELL);
  const near = lamps ? lamps.density(focus.x, focus.z) : 0;
  if (lamps !== field || Math.max(Math.abs(ci - centre.i), Math.abs(cj - centre.j)) >= RECENTRE) {
    if (lamps !== field) density = near;
    fill(field = lamps, ci, cj);
  }
  night += Math.max(-dt / 0.8, Math.min(dt / 0.8, target - night));        // os postes acendem em menos de um segundo
  density += (near - density) * Math.min(1, dt * 1.2);
  lampsOn = night > 0 || always ? 1 : 0;
  uniforms.uLampColors.value.forEach((c, k) => c.copy(LAMP_COLORS[k]).multiplyScalar(k === LAMP.TUNNEL ? 1 : night));
  const tint = (env.tint || 0) * 0.8, day = DAY_STRENGTH * env.daylight, dark = NIGHT_STRENGTH * (1 - env.daylight) * (0.4 + 0.6 * density);
  _day.set(1 + (DAWN.r - 1) * tint, 1 + (DAWN.g - 1) * tint, 1 + (DAWN.b - 1) * tint).multiplyScalar(day);
  mixer?.set(_day, dark), paintMixer?.set(_day, dark);
}

/** Refaz a grade em volta da célula (ci, cj). O endereço na textura é o resto da divisão, igual ao do shader. */
function fill(lamps, ci, cj) {
  const data = grid.image.data, half = SIDE / 2, wrap = v => v & (SIDE - 1);
  centre.i = ci, centre.j = cj;
  data.fill(0);
  if (lamps) {
    for (let i = ci - half; i < ci + half; i++) for (let j = cj - half; j < cj + half; j++) {
      if (lamps.buckets.has(i + ',' + j)) data.set(lamps.cell(i, j), (wrap(j) * SIDE + wrap(i)) * LAMPS_PER_CELL * 4);
    }
  }
  always = !!lamps?.items.some(l => l[4] === LAMP.TUNNEL && Math.max(Math.abs(l[0] / LAMP_CELL - ci), Math.abs(l[2] / LAMP_CELL - cj)) < half);
  uniforms.uLampCentre.value.set(ci, cj);
  grid.needsUpdate = true;
}

// ------------------------------------------------------------------ o que a pintura reflete

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.15 + noise(p * 8.9) * 0.07; }
// perfil dos prédios e árvores no horizonte: altura (seno do ângulo) em cada direção
float skyline(float a, float n) { float k = floor(a * n); return 0.035 + 0.17 * pow(hash(vec2(k, n)), 2.2); }
`;
/** Céu com nuvens, faixa clara no horizonte, silhuetas e asfalto: é o contraste entre eles que desenha a lataria. */
const DAY_SKY = `
  vec3 sky = mix(vec3(0.80, 0.93, 1.10), vec3(0.07, 0.20, 0.52), pow(max(h, 0.0), 0.42));
  float cloud = smoothstep(0.5, 0.66, fbm(d.xz / (max(h, 0.0) + 0.22) * 1.7)) * smoothstep(0.02, 0.2, h);
  sky = mix(sky, vec3(1.75, 1.72, 1.68), cloud * 0.9);
  sky += vec3(0.5, 0.47, 0.42) * exp(-max(h, 0.0) * 9.0);
  float top = max(skyline(a, 46.0), skyline(a + 0.31, 23.0) * 0.8);
  vec3 wall = mix(vec3(0.16, 0.19, 0.15), vec3(0.42, 0.39, 0.35), hash(vec2(floor(a * 46.0), 3.0)));
  // calçada clara ao sol, a guia e o asfalto, mais escuro perto do carro
  vec3 ground = mix(vec3(0.17, 0.17, 0.18), vec3(0.055, 0.057, 0.065), smoothstep(0.08, 0.5, -h));
  ground = mix(ground, vec3(0.52, 0.50, 0.46), smoothstep(-0.10, -0.085, h) * smoothstep(0.0, -0.012, h));
  colour = h < 0.0 ? ground : h < top ? wall : sky;
`;
/** Noite na cidade: céu escuro, clarão quente no horizonte, prédios com janelas acesas, letreiros e o asfalto iluminado. */
const NIGHT_SKY = `
  vec3 sky = mix(vec3(0.050, 0.046, 0.058), vec3(0.010, 0.016, 0.036), pow(max(h, 0.0), 0.45));
  sky += vec3(0.20, 0.125, 0.065) * exp(-max(h, 0.0) * 7.0);
  float n = 46.0, k = floor(a * n), top = skyline(a, n) * 1.5;
  vec3 wall = vec3(0.030, 0.026, 0.026);
  vec2 cell = vec2(a * n * 5.0, h * 46.0), id = floor(cell), f = fract(cell);
  float lit = step(0.55, hash(id + 11.0)) * step(0.18, f.x) * step(f.x, 0.85) * step(0.2, f.y) * step(f.y, 0.8);
  wall += mix(vec3(1.5, 0.95, 0.45), vec3(0.75, 0.95, 1.2), step(0.72, hash(id + 3.0))) * lit * (0.5 + hash(id));
  float shop = step(0.62, hash(vec2(k, 9.0))) * step(0.012, h) * step(h, 0.055);
  vec3 neon = 0.5 + 0.5 * cos(6.2832 * (hash(vec2(k, 21.0)) + vec3(0.0, 0.33, 0.67)));
  wall += mix(vec3(1.0, 0.8, 0.55), neon, 0.6) * shop * 2.2;
  // poças de luz dos postes no asfalto
  vec2 g = d.xz / max(-h, 0.02) * 0.22, w = fract(g) - 0.5;
  vec3 ground = vec3(0.022, 0.018, 0.017) + vec3(0.21, 0.16, 0.10) * exp(-dot(w, w) * 14.0) * smoothstep(0.02, 0.12, -h);
  colour = h < 0.0 ? ground : h < top ? wall : sky;
`;

/**
 * O que a pintura reflete de dia: o mesmo céu, com nuvens largas e de pouco contraste, e a cidade como uma faixa macia. A linha do
 * horizonte continua lá (é ela que mostra a curva da lataria), só que sem recortes.
 */
const DAY_PAINT = `
  float up = max(h, 0.0), veil = noise(d.xz / (up + 0.55) * 1.3) * 0.65 + noise(d.xz / (up + 0.55) * 2.7 + 5.0) * 0.35;
  vec3 sky = mix(vec3(1.00, 1.08, 1.18), vec3(0.07, 0.17, 0.42), pow(up, 0.5));
  sky = mix(sky, vec3(1.10, 1.11, 1.13), smoothstep(0.3, 0.95, veil) * 0.42 * smoothstep(0.05, 0.45, h));
  sky += vec3(0.42, 0.39, 0.34) * exp(-up * 7.0);
  float around = noise(vec2(cos(a * 6.2832), sin(a * 6.2832)) * 2.2 + 9.0), top = 0.05 + 0.13 * around;
  // claridade larga a meia altura: o brilho comprido que corre pelos vincos e pela linha de cintura
  float band = (h - 0.36 - 0.10 * around) / 0.13;
  sky += vec3(0.46, 0.45, 0.43) * exp(-band * band);
  vec3 wall = mix(vec3(0.13, 0.14, 0.14), vec3(0.26, 0.25, 0.23), around);
  vec3 ground = mix(vec3(0.24, 0.235, 0.225), vec3(0.045, 0.047, 0.053), smoothstep(0.0, 0.55, -h));
  colour = mix(ground, mix(wall, sky, smoothstep(top - 0.025, top + 0.035, h)), smoothstep(-0.02, 0.012, h));
`;
/** E de noite: o clarão da cidade no horizonte e a luz dos postes no asfalto; cada poste já brilha no verniz pelo shader (LAMPS). */
const NIGHT_PAINT = `
  float up = max(h, 0.0), around = noise(vec2(cos(a * 6.2832), sin(a * 6.2832)) * 2.6 + 4.0);
  vec3 sky = mix(vec3(0.050, 0.046, 0.058), vec3(0.010, 0.016, 0.036), pow(up, 0.45)) + vec3(0.20, 0.125, 0.065) * exp(-up * 7.0);
  vec3 street = mix(vec3(0.34, 0.23, 0.13), vec3(0.24, 0.26, 0.30), smoothstep(0.35, 0.75, around)) * (0.35 + 0.9 * around);
  sky = mix(street, sky, smoothstep(0.03, 0.26, h));
  vec3 ground = mix(vec3(0.10, 0.075, 0.05), vec3(0.03, 0.025, 0.023), smoothstep(0.05, 0.6, -h));
  colour = mix(ground, sky, smoothstep(-0.05, 0.03, h));
`;

/** blur (rad): à noite as janelas acesas viram manchas macias, e não quadradinhos na lataria. */
function surroundings(pmrem, body, blur = 0) {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir;${NOISE}
void main() {
  vec3 d = normalize(vDir), colour;
  float h = d.y, a = atan(d.z, d.x) / 6.2831853 + 0.5;
  ${body}
  gl_FragColor = vec4(colour, 1.0);
}`,
  });
  const scene = new Scene(), dome = new Mesh(new SphereGeometry(50, 64, 32), material);
  scene.add(dome);
  const { texture } = pmrem.fromScene(scene, blur);
  dome.geometry.dispose(), material.dispose();
  return texture;
}

// ------------------------------------------------------------------ pintura

/**
 * Verniz e base da pintura normal (sólida), iguais em todos os carros: os modelos vinham com valores soltos (um sem verniz, outro
 * com índice de refração 1000). Os outros tipos (Finishes.js) partem daqui. A rugosidade do verniz é pequena, mas não zero: o
 * reflexo acompanha a curva da chapa sem virar espelho, e o do sol é uma mancha macia em vez de um ponto estourado.
 */
export const PAINT_SURFACE = Object.freeze({ metalness: 0.08, roughness: 0.42, clearcoat: 1 });
const PAINT_COAT_ROUGHNESS = 0.05;

export function polishPaint(m) {
  if (!m?.isMeshPhysicalMaterial) return;
  Object.assign(m, PAINT_SURFACE);
  m.clearcoatRoughness = PAINT_COAT_ROUGHNESS;
  m.ior = 1.5, m.specularIntensity = 1, m.specularColor.setRGB(1, 1, 1);
  m.userData.paint = true;
}

/** Cópia de um material do modelo para um carro; a pintura sai sempre com verniz, mesmo que o modelo não o tenha. */
export function copyMaterial(m, paintName) {
  if (m.name !== paintName || m.isMeshPhysicalMaterial || !m.isMeshStandardMaterial) return m.clone();
  const copy = MeshStandardMaterial.prototype.copy.call(new MeshPhysicalMaterial(), m);
  copy.defines = { STANDARD: '', PHYSICAL: '' };
  return copy;
}
