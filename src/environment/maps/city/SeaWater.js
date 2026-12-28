import { Mesh, PlaneGeometry, ShaderMaterial, Color, Vector2, Vector3, Vector4 } from 'three';
import { SUN_DIRECTION } from '../../../utils/Constants.js';
import { noiseTexture } from '../../surfaces.js';

/**
 * Mar da Enseada do Sol, inspirado no jogo de pesca "Maré Mansa": ondas de Gerstner calculadas no
 * shader (as mesmas na CPU, para o barquinho boiar junto), reflexo do céu e do sol com Fresnel, cor
 * pela profundidade e espuma nas cristas. Na praia as ondas são mansas: perdem altura chegando perto
 * da areia, viram faixas de espuma e a água sobe e desce na areia (espraiamento).
 *
 * Duas malhas com o mesmo shader:
 *  - perto: uma grade densa (2 m) que acompanha a câmera, com as ondas de verdade;
 *  - longe: o mar até o horizonte, plano (as ondas somem na distância), com um buraco onde está a grade.
 */
export const SEA_Y = 0.12;
const SAND_Y = 0.03;
const GRID = 400, CELL = 2;                     // grade de perto: 400 x 400 m
const AMP = 0.38;                               // ondas mansas (o jogo de pesca usa 0,8 em alto-mar)
// [direção x, direção z, inclinação, comprimento de onda (m)] — vindo do alto-mar (sul) para a praia
const WAVES = [[0.15, -1, 0.2, 38], [-0.4, -0.92, 0.15, 23], [0.55, -0.83, 0.1, 14], [-0.2, -1, 0.07, 8]].map(([x, z, s, l]) => {
  const n = Math.hypot(x, z);
  return [x / n, z / n, s, l];
});
export const SHORE_X0 = -1800, SHORE_DX = 25, SHORE_N = 145;   // mesma amostragem do recorte do gramado (Environment)

const VERTEX = /* glsl */`
#include <fog_pars_vertex>
uniform float uTime, uAmp, uFlat, uHalf, uLevel;
uniform vec4 uW[4];
uniform float uShore[${SHORE_N}];
uniform vec2 uCenter;
varying vec3 vWorld;
varying vec3 vN;
varying float vH;
varying float vD;
float shoreZ(float x) {
  float f = clamp((x - (${SHORE_X0.toFixed(1)})) / ${SHORE_DX.toFixed(1)}, 0.0, ${(SHORE_N - 1.001).toFixed(3)});
  int i = int(f);
  return mix(uShore[i], uShore[i + 1], fract(f));
}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float d = wp.z - shoreZ(wp.x);                                   // > 0 no mar
  float edge = 1.0 - smoothstep(uHalf * 0.7, uHalf, max(abs(wp.x - uCenter.x), abs(wp.z - uCenter.y)));
  float calm = smoothstep(2.0, 120.0, d) * edge * (1.0 - uFlat);  // mansas na praia, somem na borda da grade
  vec3 off = vec3(0.0), n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < 4; i++) {
    vec4 w = uW[i];
    float k = 6.28318 / w.w, c = sqrt(9.8 / k), st = w.z * uAmp * calm, f = k * (dot(w.xy, wp.xz) - c * uTime), a = st / k;
    float S = sin(f), C = cos(f);
    off.x += w.x * a * C; off.z += w.y * a * C; off.y += a * S;
    n.x -= w.x * st * C; n.z -= w.y * st * C; n.y -= st * S;
  }
  float base = mix(${(SAND_Y + 0.012).toFixed(3)}, ${SEA_Y.toFixed(3)}, smoothstep(-6.0, 8.0, d));   // a lâmina desce até a areia
  vec3 p = vec3(wp.x + off.x, base + off.y + uLevel, wp.z + off.z);
  vWorld = p; vN = normalize(n); vH = off.y; vD = d;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform float uTime, uNight, uFar, uHalf, uUseNear;
uniform vec2 uCenter;
uniform sampler2D uNoise;
uniform vec3 uSun, uHorizon, uZenith, uDeep, uMid, uShallow, uFoam;
varying vec3 vWorld;
varying vec3 vN;
varying float vH;
varying float vD;
void main() {
  float t = uTime, x = vWorld.x;
  // vai-e-vem da água na areia
  float run = 2.6 + 2.2 * sin(t * 0.55 + x * 0.013) + 0.8 * sin(t * 1.13 - x * 0.027);
  if (vD < -run) discard;
  if (uFar > 0.5 && uUseNear > 0.5 && max(abs(vWorld.x - uCenter.x), abs(vWorld.z - uCenter.y)) < uHalf - 2.0) discard;
  vec3 v = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  // ondulação miúda sobre as ondas grandes: o ruído comum do jogo em duas escalas que correm em sentidos diferentes
  vec2 q = vWorld.xz;
  vec4 m1 = texture2D(uNoise, q * 0.031 + t * vec2(0.011, -0.017)), m2 = texture2D(uNoise, q.yx * 0.0113 - t * vec2(0.004, 0.006)), larga = texture2D(uNoise, q * 0.0021 + 0.3);
  vec2 g = ((m1.ga - 0.5) * 0.17 + (m2.ga - 0.5) * 0.11) * (1.0 - 0.8 * smoothstep(60.0, 900.0, dist));
  vec3 n = normalize(normalize(vN) + vec3(g.x, 0.0, g.y));
  float shallow = 1.0 - smoothstep(0.0, 45.0, vD);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  fres *= 1.0 - shallow * 0.55;
  vec3 body = mix(uDeep, uMid, clamp(vH * 0.5 + 0.36 + (larga.g - 0.5) * 0.7, 0.0, 1.0));
  body *= 0.82 + 0.36 * larga.r;
  body = mix(body, uShallow, shallow * 0.9);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  vec3 sky = mix(uHorizon, uZenith, pow(r.y, 0.5)) * (1.0 - 0.92 * uNight);
  float s = max(dot(r, uSun), 0.0);
  vec3 col = mix(body * (1.0 - 0.85 * uNight), sky, fres) + vec3(1.0, 0.9, 0.72) * (pow(s, 500.0) * 3.0 + pow(s, 48.0) * 0.16) * (1.0 - uNight);
  // espuma: faixas de onda chegando na praia, a beira do espraiamento e as cristas
  float lines = smoothstep(0.8, 1.0, sin(vD * 0.32 + t * 1.25 + x * 0.004)) * (1.0 - smoothstep(4.0, 28.0, vD)) * step(0.0, vD);
  float swash = 1.0 - smoothstep(0.0, 1.5, vD + run);
  float crest = smoothstep(0.75, 1.35, vH * 1.7 + (1.0 - vN.y) * 1.5) * smoothstep(0.62, 0.9, m1.g * 0.6 + m2.a * 0.4);   // só carneirinhos esparsos
  float foam = clamp(max(max(lines * 0.75, swash) * (0.55 + 0.6 * m1.g), crest * 0.5), 0.0, 1.0);
  col = mix(col, uFoam * (1.0 - 0.8 * uNight), foam * 0.85);
  float alpha = max(mix(0.5, 1.0, smoothstep(-1.0, 16.0, vD)), foam * 0.9);   // no raso dá para ver a areia
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class SeaWater {
  /**
   * @param shoreZ  z da linha d'água em x
   * @param farGeometry malha do mar até o horizonte (a partir da linha d'água)
   * @param options level: altura da água em relação à da praia (a Rodovia do Mar passa bem acima dela);
   *                alwaysNear: ondas de perto em qualquer lugar (não só perto da costa); amp: altura das ondas
   */
  constructor(shoreZ, farGeometry, { level = 0, alwaysNear = false, amp = AMP } = {}) {
    this.shoreZ = shoreZ;
    this.level = level;
    this.amp = amp;
    this.alwaysNear = alwaysNear;
    const shore = new Float32Array(SHORE_N);
    for (let i = 0; i < SHORE_N; i++) shore[i] = shoreZ(SHORE_X0 + i * SHORE_DX);
    this.clip = { x0: SHORE_X0, dx: SHORE_DX, values: shore };
    const sun = new Vector3(...SUN_DIRECTION).normalize();
    this.shared = {
      uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uAmp: { value: amp }, uNight: { value: 0 }, uHalf: { value: GRID / 2 }, uLevel: { value: level },
      uCenter: { value: new Vector2() }, uUseNear: { value: 1 },
      uW: { value: WAVES.map(w => new Vector4(...w)) },
      uShore: { value: shore },
      uSun: { value: sun },
      uHorizon: { value: new Color(0xcfe4f2) }, uZenith: { value: new Color(0x2f6fc4) },
      uDeep: { value: new Color(0x06324a) }, uMid: { value: new Color(0x0f5f78) },
      uShallow: { value: new Color(0x2fb3a8) }, uFoam: { value: new Color(0xf4f8f8) },
    };
    const grid = new PlaneGeometry(GRID, GRID, GRID / CELL, GRID / CELL);
    grid.rotateX(-Math.PI / 2);
    this.near = new Mesh(grid, this.#material(false));
    this.far = new Mesh(farGeometry, this.#material(true));
    for (const m of [this.near, this.far]) m.frustumCulled = false, m.renderOrder = 2;
  }

  #material(far) {
    return new ShaderMaterial({
      uniforms: {
        ...this.shared,
        uFar: { value: far ? 1 : 0 }, uFlat: { value: far ? 1 : 0 },
        fogColor: { value: new Color() }, fogNear: { value: 1 }, fogFar: { value: 2000 }, fogDensity: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
      transparent: true,
    });
  }

  /** A grade de perto acompanha a câmera (em passos da célula, para as ondas não "escorregarem"). */
  update(t, camera) {
    this.shared.uTime.value = t;
    if (!camera) return;
    const x = camera.position.x, z = camera.position.z;
    const nearShore = (this.alwaysNear || Math.abs(z - this.shoreZ(x)) < GRID * 0.9) && camera.position.y - this.level < 160;
    this.near.visible = nearShore;
    this.shared.uUseNear.value = nearShore ? 1 : 0;
    if (!nearShore) return;
    this.near.position.set(Math.round(x / CELL) * CELL, 0, Math.round(z / CELL) * CELL);
    this.shared.uCenter.value.set(this.near.position.x, this.near.position.z);
  }

  setNight(night) {
    this.shared.uNight.value = night ? 1 : 0;
  }

  /** Altura da água em (x, z) no instante t (mesma conta do shader, sem a borda da grade). */
  heightAt(x, z, t) {
    const d = z - this.shoreZ(x), calm = smoothstep(2, 120, d);
    let y = 0;
    for (const [dx, dz, st, len] of WAVES) {
      const k = 2 * Math.PI / len, c = Math.sqrt(9.8 / k);
      y += st * this.amp * calm / k * Math.sin(k * (dx * x + dz * z - c * t));
    }
    return SEA_Y + this.level + y;
  }
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
