import { Matrix3, Vector3, Vector4 } from 'three';

/**
 * Luzes de um lugar que só iluminam a passada dos carros (e as pessoas nela): as da oficina, os refletores da Ilha do Drift e das arenas.
 *
 * Os objetos são HemisphereLight e PointLight do Three.js, mas NÃO entram na cena. O número de luzes da cena faz parte da
 * identidade de todos os shaders: acrescentar as três da oficina recompilava o jogo inteiro (8 s de tela parada na primeira
 * vez), e cada mapa com um refletor a mais refazia todos os shaders na chegada. Aqui a conta delas vai em uniforms, dentro do
 * shader dos carros (CityLight.js) e das pessoas; apagadas são um `if`. A fórmula é a mesma do Three.js: a imagem não muda.
 */
export const SITE_LAMPS = 2;
export const vehicleLights = new Set();
const uniforms = {
  uSiteOn: { value: 0 },
  uSiteBase: { value: new Vector3() }, uSiteTilt: { value: new Matrix3() },        // hemisférios somados: base + tilt * normal
  uSiteLamp: { value: Array.from({ length: SITE_LAMPS }, () => new Vector4()) },   // posição e alcance
  uSiteLampColor: { value: Array.from({ length: SITE_LAMPS }, () => new Vector4()) },   // cor x força e decaimento
};

export const SITE_PARS = `
uniform float uSiteOn;
uniform vec3 uSiteBase;
uniform mat3 uSiteTilt;
uniform vec4 uSiteLamp[${SITE_LAMPS}], uSiteLampColor[${SITE_LAMPS}];
`;
/** Vai logo depois de lights_fragment_begin (antes de qualquer outra luz acrescentada, como se fosse do Three.js). */
export const SITE_LIGHT = `
if (uSiteOn > 0.5) {
  irradiance += uSiteBase + uSiteTilt * (geometryNormal * mat3(viewMatrix));
  for (int i = 0; i < ${SITE_LAMPS}; i++) {
    if (uSiteLamp[i].w <= 0.0) break;
    vec3 toSite = (viewMatrix * vec4(uSiteLamp[i].xyz, 1.0)).xyz - geometryPosition;
    float siteAway = length(toSite);
    directLight.direction = toSite / siteAway;
    directLight.color = uSiteLampColor[i].rgb * getDistanceAttenuation(siteAway, uSiteLamp[i].w, uSiteLampColor[i].w);
    directLight.visible = true;
    RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}
`;
export function bindSiteLight(shader) { Object.assign(shader.uniforms, uniforms); }

const patched = new WeakSet();
/** Só estas luzes, para os objetos da camada dos carros que não usam a luz da cidade (carretas, aviões). */
export function siteLit(m) {
  if (!m?.isMeshStandardMaterial || patched.has(m)) return m;
  patched.add(m);
  const compile = m.onBeforeCompile, base = m.customProgramCacheKey();
  m.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    bindSiteLight(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + SITE_PARS)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\n' + SITE_LIGHT);
  };
  m.customProgramCacheKey = () => 'lugar|' + base;
  return m;
}

/** A posição de um HemisphereLight dá a direção dele, como no Three.js. */
export function addVehicleLight(light) { vehicleLights.add(light); }

export function removeVehicleLight(light) { vehicleLights.delete(light); }

const _up = new Vector3();
/** Liga estas luzes para a passada dos carros e as desliga depois dela (as outras cenas e passadas não as têm). */
export function useSiteLights(on) {
  const base = uniforms.uSiteBase.value.set(0, 0, 0), tilt = uniforms.uSiteTilt.value.elements.fill(0), lamps = uniforms.uSiteLamp.value, colors = uniforms.uSiteLampColor.value;
  let n = 0, lit = false;
  if (on) for (const light of vehicleLights) {
    if (light.intensity <= 0) continue;
    const { color: c, intensity: k } = light;
    if (light.isHemisphereLight) {
      const g = light.groundColor;
      _up.copy(light.position).normalize();
      base.x += (c.r + g.r) * k / 2, base.y += (c.g + g.g) * k / 2, base.z += (c.b + g.b) * k / 2;
      const d = [(c.r - g.r) * k / 2, (c.g - g.g) * k / 2, (c.b - g.b) * k / 2], u = [_up.x, _up.y, _up.z];
      for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) tilt[col * 3 + row] += d[row] * u[col];
    } else if (n < SITE_LAMPS) {
      lamps[n].set(light.position.x, light.position.y, light.position.z, light.distance);
      colors[n++].set(c.r * k, c.g * k, c.b * k, light.decay);
    } else continue;
    lit = true;
  }
  for (let i = n; i < SITE_LAMPS; i++) lamps[i].w = 0;
  uniforms.uSiteOn.value = lit ? 1 : 0;
}
