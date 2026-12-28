import {
  AdditiveBlending, BackSide, BufferGeometry, Color, DataTexture, DataUtils, DoubleSide, Float32BufferAttribute, HalfFloatType, LinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OrthographicCamera, PlaneGeometry, RGBAFormat, RepeatWrapping, Scene, ShaderMaterial, Sphere, SphereGeometry, Vector2, Vector3, Vector4, WebGLRenderTarget,
  NormalBlending,
} from 'three';
import { ColorBuf } from '../highway/DriftKit.js';
import { SURFACE_GLSL } from '../../surfaces.js';

/**
 * Ferramentas de desenho das arenas de drift.
 *
 * A luz colorida (lava, neon, telões, lanternas) não é feita com luzes do Three.js: cada uma pesaria em todos os pixels e mudaria
 * o número de luzes, refazendo os shaders. Todas são somadas uma vez num mapa visto de cima (GlowField) e cada material da arena
 * soma, à cor dele, a luz que cai naquele ponto. Vinte ou duas mil luminárias custam o mesmo: uma leitura de textura.
 *
 * O que brilha (neon, chama, laser, telão) é desenhado em poucas malhas únicas, com o piscar calculado no shader a partir de um
 * relógio só.
 */
const _c = new Color();
const srgb = hex => { _c.set(hex); return [_c.r, _c.g, _c.b]; };

// ------------------------------------------------------------------ mapa de luz
export class GlowField {
  constructor(bounds, margin = 75, n = 192) {
    this.x0 = bounds.x0 - margin, this.z0 = bounds.z0 - margin, this.w = bounds.x1 - bounds.x0 + margin * 2, this.h = bounds.z1 - bounds.z0 + margin * 2, this.n = n;
    this.data = new Float32Array(n * n * 3);
  }
  /** Luz que cai em volta de (x, z) até r metros, na cor `hex` com a força `power`. */
  add(x, z, r, hex, power = 1) {
    const { n, data } = this, c = srgb(hex), sx = this.w / (n - 1), sz = this.h / (n - 1), i0 = Math.max(1, Math.ceil((x - r - this.x0) / sx)), i1 = Math.min(n - 2, (x + r - this.x0) / sx), j0 = Math.max(1, Math.ceil((z - r - this.z0) / sz)), j1 = Math.min(n - 2, (z + r - this.z0) / sz);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = this.x0 + i * sx - x, dz = this.z0 + j * sz - z, q = 1 - (dx * dx + dz * dz) / (r * r);
      if (q <= 0) continue;
      const k = (j * n + i) * 3, p = q * q * power;
      data[k] += c[0] * p, data[k + 1] += c[1] * p, data[k + 2] += c[2] * p;
    }
    return this;
  }
  /** Luz em (x, z), para o carro. */
  sample(x, z, out) {
    const { n, data } = this, i = Math.max(0, Math.min(n - 1, Math.round((x - this.x0) / this.w * (n - 1)))), j = Math.max(0, Math.min(n - 1, Math.round((z - this.z0) / this.h * (n - 1)))), k = (j * n + i) * 3;
    return out.setRGB(data[k], data[k + 1], data[k + 2]);
  }
  texture() {
    const { n, data } = this, out = new Uint16Array(n * n * 4);
    for (let k = 0; k < n * n; k++) for (let c = 0; c < 4; c++) out[k * 4 + c] = DataUtils.toHalfFloat(c < 3 ? Math.min(data[k * 3 + c], 60) : 1);
    return halfTexture(out, n, n);
  }
}
export function halfTexture(data, w, h) {
  const t = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter, t.needsUpdate = true;
  return t;
}

/** Uniforms de uma arena (um conjunto por mapa carregado). */
export function arenaUniforms(theme) {
  return {
    uTime: { value: 0 }, uCheer: { value: 0 }, uGlow: { value: null }, uGlowBox: { value: new Vector4() }, uGlowPower: { value: theme.glow ?? 1 }, uAmbient: { value: new Color(...theme.ambient) },
    uNoise: { value: null },
  };
}

const GLOW_PARS = `
varying vec3 vAt;
uniform sampler2D uGlow; uniform vec4 uGlowBox; uniform float uGlowPower; uniform vec3 uAmbient;
vec3 glowAt(vec2 p) { return texture2D(uGlow, (p - uGlowBox.xy) * uGlowBox.zw).rgb * uGlowPower; }
`;
const GLOW_VERT = `#include <project_vertex>
  { vec4 at = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    at = instanceMatrix * at;
  #endif
  vAt = (modelMatrix * at).xyz; }`;

/** Soma a luz da arena a um material do Three.js. k: quanto ele recebe; drop: quanto ela enfraquece por metro de altura. */
export function patchGlow(shader, U, { k = 1, drop = 0.05, up = 0 } = {}) {
  Object.assign(shader.uniforms, { uGlow: U.uGlow, uGlowBox: U.uGlowBox, uGlowPower: U.uGlowPower, uAmbient: U.uAmbient });
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', GLOW_VERT);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + GLOW_PARS)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz, here = glowAt(vAt.xz);
    vec3 a = glowAt(vAt.xz + vec2(3.0, 0.0)), b = glowAt(vAt.xz + vec2(0.0, 3.0)); const vec3 W = vec3(0.34);
    vec2 to = vec2(dot(a - here, W), dot(b - here, W)); to /= length(to) + 0.02;
    float face = clamp(0.62 + 0.28 * wn.y + 0.42 * dot(to, wn.xz), 0.08, 1.4);
    totalEmissiveRadiance += diffuseColor.rgb * (uAmbient * (0.72 + 0.28 * wn.y) + here * (face * ${k.toFixed(2)} / (1.0 + max(vAt.y - ${up.toFixed(1)}, 0.0) * ${drop.toFixed(3)}))); }`);
}
export function glowMaterial(U, params, opts = {}) {
  const m = new MeshStandardMaterial({ roughness: 0.85, ...params });
  m.onBeforeCompile = s => {
    patchGlow(s, U, opts);
    if (!opts.wear) return;
    s.uniforms.uNoise = U.uNoise;      // concreto, pedra e madeira com manchas e escorridos
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + SURFACE_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = sDesgaste(diffuseColor.rgb, vAt, normalize(cross(dFdx(vAt), dFdy(vAt))), ' + opts.wear.toFixed(2) + ');');
  };
  m.customProgramCacheKey = () => 'arena-glow-' + [opts.k ?? 1, opts.drop ?? 0.05, opts.up ?? 0, opts.wear ?? 0];
  return m;
}

// ------------------------------------------------------------------ o que brilha
/** Animações do brilho (aFx.y): fixo, respira, pisca, corre pela linha, neon com defeito, fogo, e a que segue a torcida. */
export const FX = Object.freeze({ STEADY: 0, BREATHE: 1, BLINK: 2, CHASE: 3, BROKEN: 4, FIRE: 5, CHEER: 6 });
const FX_GLSL = `
uniform float uTime, uCheer;
float fxHash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float fxGlow(vec3 fx) {
  float p = fx.x, m = fx.y, t = uTime;
  if (m < 0.5) return fx.z;
  if (m < 1.5) return fx.z * (0.62 + 0.38 * sin(t * 1.5 + p * 6.2832));
  if (m < 2.5) return fx.z * (step(0.42, fract(t * 0.55 + p)) * 0.9 + 0.1);
  if (m < 3.5) return fx.z * (0.16 + 0.95 * pow(1.0 - fract(p - t * 0.42), 5.0));
  if (m < 4.5) return fx.z * (fxHash(floor(t * 13.0) + p * 31.0) < 0.16 + 0.5 * step(0.93, sin(t * 0.7 + p * 20.0)) ? 0.12 : 1.0);
  if (m < 5.5) return fx.z * (0.8 + 0.13 * sin(t * 11.0 + p * 40.0) + 0.1 * sin(t * 17.3 + p * 90.0));
  return fx.z * (0.45 + 0.55 * uCheer + (0.25 + 0.5 * uCheer) * sin(t * 3.0 + p * 6.2832));
}`;

/** Malha com cor por vértice que brilha sozinha. `fx(modo, força, fase)` vale para as próximas peças. */
export class GlowBuf extends ColorBuf {
  constructor() { super(), this.f = [], this.fx(0, 1, 0); }
  fx(mode, power = 1, phase = 0) { return this.now = [phase, mode, power], this; }
  vert(x, y, z, color) { return this.f.push(...this.now), super.vert(x, y, z, color); }
}
export function neonMaterial(U, params = {}) {
  const m = new MeshBasicMaterial({ vertexColors: true, ...params });
  m.onBeforeCompile = s => {
    s.uniforms.uTime = U.uTime, s.uniforms.uCheer = U.uCheer;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 aFx; varying float vFx;${FX_GLSL}`).replace('#include <begin_vertex>', '#include <begin_vertex>\n vFx = fxGlow(aFx);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFx;').replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vFx;');
  };
  m.customProgramCacheKey = () => 'arena-neon';
  return m;
}

/** Separa uma malha acumulada em blocos de `cell` metros: o que está fora da vista (ou da sombra) é descartado. */
export function chunked(buf, material, { cast = true, receive = true, cell = 110 } = {}) {
  if (!buf.i.length) return [];
  const groups = new Map(), { p, c, f, i: I } = buf;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, key = Math.floor(p[a] / cell) + ',' + Math.floor(p[a + 2] / cell);
    groups.has(key) || groups.set(key, []), groups.get(key).push(I[t], I[t + 1], I[t + 2]);
  }
  return [...groups.values()].map(list => {
    const map = new Map(), P = [], C = [], F = [], idx = list.map(v => {
      let n = map.get(v);
      if (n === undefined) map.set(v, n = map.size), P.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]), C.push(c[v * 3], c[v * 3 + 1], c[v * 3 + 2]), f && F.push(f[v * 3], f[v * 3 + 1], f[v * 3 + 2]);
      return n;
    }), g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(P, 3)), g.setAttribute('color', new Float32BufferAttribute(C, 3));
    f ? g.setAttribute('aFx', new Float32BufferAttribute(F, 3)) : null;
    g.setIndex(idx), f || g.computeVertexNormals(), g.computeBoundingSphere();
    const m = new Mesh(g, material);
    m.castShadow = cast, m.receiveShadow = receive;
    return m;
  });
}

// ------------------------------------------------------------------ halos, chamas e fachos
class Quads {
  constructor(...names) { this.d = Object.fromEntries(names.map(n => [n, []])), this.sizes = {}, this.i = [], this.n = 0; }
  quad(attrs) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { this.#push('aCorner', [x, y]); for (const k in attrs) this.#push(k, attrs[k]); }
    this.i.push(this.n, this.n + 1, this.n + 2, this.n, this.n + 2, this.n + 3), this.n += 4;
  }
  #push(k, v) { (this.d[k] ||= []).push(...v), this.sizes[k] = v.length; }
  mesh(material, pad = 12) {
    if (!this.n) return null;
    const g = new BufferGeometry();
    for (const k in this.sizes) g.setAttribute(k, new Float32BufferAttribute(this.d[k], this.sizes[k]));
    g.setIndex(this.i), g.computeBoundingSphere(), g.boundingSphere.radius += pad;
    const m = new Mesh(g, material);
    m.renderOrder = 3;
    return m;
  }
}
const additive = (U, vertexShader, fragmentShader, extra = {}) => new ShaderMaterial({ uniforms: { uTime: U.uTime, uCheer: U.uCheer, uNoise: U.uNoise, ...extra.uniforms }, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });

/** Clarão redondo em volta de uma lâmpada ou letreiro, sempre de frente para a câmera. */
export class Halos extends Quads {
  add(x, y, z, size, hex, power = 0.5, mode = 0, phase = 0) { this.quad({ position: [x, y, z], aSize: [size], aTint: srgb(hex), aFx: [phase, mode, power] }); }
  build(U) {
    return this.mesh(additive(U, `attribute vec2 aCorner; attribute float aSize; attribute vec3 aTint, aFx; varying vec2 vC; varying vec3 vT;${FX_GLSL}
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = -mv.z; mv.xy += aCorner * aSize; vC = aCorner;
  vT = aTint * fxGlow(aFx) * smoothstep(1.0, 6.0, d) * exp(-d * 0.0016); gl_Position = projectionMatrix * mv; }`,
    `varying vec2 vC; varying vec3 vT;
void main() { float r = 1.0 - length(vC); if (r <= 0.0) discard; gl_FragColor = vec4(vT * r * r * (0.35 + 0.65 * r * r), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`));
  }
}

/** Chamas (kind 0), fumaça de máquina (1) e jato de faísca que acompanha a torcida (2): placas de pé com o desenho no shader. */
export class Flames extends Quads {
  add(x, y, z, w, h, seed = 0, hexes = ['#ffd27a', '#ff4a0c'], kind = 0) { this.quad({ position: [x, y, z], aSize: [w / 2, h], aTint: srgb(hexes[0]), aEdge: srgb(hexes[1]), aSeed: [seed, kind] }); }
  build(U) {
    return this.mesh(additive(U, `attribute vec2 aCorner, aSize, aSeed; attribute vec3 aTint, aEdge; varying vec2 vC, vS; varying vec3 vT, vE;
void main() { vec3 p = position, side = normalize(vec3(cameraPosition.z - p.z, 0.0, p.x - cameraPosition.x)); p += side * aCorner.x * aSize.x; p.y += (aCorner.y * 0.5 + 0.5) * aSize.y;
  vC = vec2(aCorner.x, aCorner.y * 0.5 + 0.5); vS = aSeed; vT = aTint; vE = aEdge; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    `varying vec2 vC, vS; varying vec3 vT, vE; uniform float uTime, uCheer; uniform sampler2D uNoise;
void main() {
  float k = vS.y, t = uTime * (k < 0.5 ? 0.62 : k < 1.5 ? 0.16 : 1.5) + vS.x * 7.31, y = vC.y; vec3 c;
  float a = texture2D(uNoise, vec2(vC.x * 0.13 + vS.x * 0.37, y * 0.17 - t * 0.42)).a, b = texture2D(uNoise, vec2(vC.x * 0.27 + vS.x, y * 0.3 - t * 0.8)).g;
  if (k < 0.5) {
    float w = (1.0 - y) * (0.42 + 0.58 * smoothstep(0.0, 0.18, y)), x = vC.x + (a - 0.5) * 1.3 * y, f = smoothstep(w, w * 0.25, abs(x)) * smoothstep(0.98, 0.35, y + (b - 0.35) * 0.75);
    c = mix(vE, vT, smoothstep(0.35, 0.95, f * (1.15 - y))) * f * 2.6;
  } else if (k < 1.5) {
    float w = 0.16 + 0.75 * y, f = smoothstep(w, 0.0, abs(vC.x + (a - 0.5) * 0.5)) * smoothstep(1.0, 0.25, y) * smoothstep(0.0, 0.08, y);
    c = mix(vE, vT, a) * f * (0.12 + 0.5 * b * a);
  } else {
    float on = smoothstep(0.35, 0.8, uCheer), w = 0.05 + 0.3 * y * y, f = smoothstep(w, 0.0, abs(vC.x)) * smoothstep(0.35 + 0.6 * on, 0.1, y);
    c = mix(vE, vT, b) * f * on * (0.5 + 2.4 * step(0.6, b));
  }
  if (c.r + c.g + c.b < 0.004) discard;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`), 25);
  }
}

/** Fachos de refletor e laser que varrem a pista, e a mancha de luz que cada um deixa no chão (a mesma conta no vértice). */
export class Beams extends Quads {
  /** from: de onde sai; to: para onde aponta parado (no chão); sweep: quantos metros ele anda; w: largura no fim (0,05: laser). */
  add(from, to, { hex = '#ffffff', power = 0.4, w = 3.2, sweep = 9, speed = 0.5, phase = 0, spot = true } = {}) {
    const A = { position: from, aTo: to, aTint: srgb(hex), aMove: [sweep, speed, phase], };
    this.quad({ ...A, aKind: [w, power, 0] });
    if (spot) this.quad({ ...A, aKind: [w, power, 1] });
  }
  build(U) {
    return this.mesh(additive(U, `attribute vec2 aCorner; attribute vec3 aTo, aTint, aMove, aKind; varying vec2 vC; varying vec4 vT; uniform float uTime, uCheer;
void main() {
  float t = uTime * aMove.y * (1.0 + 0.4 * uCheer) + aMove.z * 6.2832; vec3 to = aTo + vec3(sin(t) + 0.35 * sin(t * 1.7 + 1.0), 0.0, cos(t * 0.83 + aMove.z * 9.0)) * vec3(aMove.x, 0.0, aMove.x);
  vec3 p; vC = aCorner;
  if (aKind.z > 0.5) { p = to + vec3(aCorner.x, 0.0, aCorner.y) * aKind.x * 1.25; p.y = 0.06; }
  else {
    float k = aCorner.y * 0.5 + 0.5; vec3 axis = normalize(to - position); p = mix(position, to, k);
    vec3 side = normalize(cross(axis, cameraPosition - p)); p += side * aCorner.x * mix(min(0.12, aKind.x), aKind.x, k);
  }
  vT = vec4(aTint * aKind.y, aKind.z); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    `varying vec2 vC; varying vec4 vT;
void main() {
  float r = vT.a > 0.5 ? 1.0 - length(vC) : 1.0 - abs(vC.x); if (r <= 0.0) discard;
  float f = vT.a > 0.5 ? smoothstep(0.0, 0.5, r) * 1.1 : r * r * mix(1.0, 0.16, vC.y * 0.5 + 0.5);
  gl_FragColor = vec4(vT.rgb * f, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`), 60);
  }
}

/** Brasas, pétalas ou chuva: uma nuvem de pontos que acompanha a câmera e se repete; nada é atualizado na CPU. */
export function drifters(U, { count, hexes, size, box = [70, 22, 70], velocity, wobble = 1, kind = 0, power = 1, rand }) {
  const Q = new Quads();
  for (let k = 0; k < count; k++) Q.quad({ position: [rand(), rand(), rand()], aSeed: [rand(), rand()], aTint: srgb(hexes[k % hexes.length]) });
  const at = { value: new Vector3() }, m = Q.mesh(new ShaderMaterial({
    uniforms: { uTime: U.uTime, uAt: at, uBox: { value: new Vector3(...box) }, uVel: { value: new Vector3(...velocity) }, uShape: { value: new Vector4(size, wobble, kind, power) } },
    transparent: true, depthWrite: false, side: DoubleSide, blending: kind === 1 ? NormalBlending : AdditiveBlending,
    vertexShader: `attribute vec2 aCorner, aSeed; attribute vec3 aTint; uniform float uTime; uniform vec3 uAt, uBox, uVel; uniform vec4 uShape; varying vec2 vC; varying vec4 vT;
void main() {
  vec3 q = position * uBox + uVel * uTime * (0.6 + 0.8 * aSeed.x); q.xz += vec2(sin(uTime * (0.7 + aSeed.y) + aSeed.x * 40.0), cos(uTime * (0.6 + aSeed.x) + aSeed.y * 40.0)) * uShape.y;
  vec3 base = uAt - uBox * vec3(0.5, 0.0, 0.5), p = base + mod(q - base, uBox); p.y = mod(q.y, uBox.y);
  vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z, s = uShape.x * (0.6 + 0.8 * aSeed.y), f = 1.0; vec2 c = aCorner;
  if (uShape.z > 0.5 && uShape.z < 1.5) { float a = uTime * (0.8 + 2.0 * aSeed.x) + aSeed.y * 30.0, tw = cos(uTime * (1.4 + aSeed.y * 2.0) + aSeed.x * 20.0); c = mat2(cos(a), -sin(a), sin(a), cos(a)) * vec2(c.x * (0.25 + 0.75 * abs(tw)), c.y * 0.62); f = 0.8 + 0.3 * tw; }
  else if (uShape.z > 1.5) c = vec2(c.x * 0.035, c.y * 3.2);
  mv.xy += c * s; vC = aCorner;
  vT = vec4(aTint * f * uShape.w, smoothstep(1.2, 4.0, d) * smoothstep(0.5, 0.36, abs(p.x - uAt.x) / uBox.x) * smoothstep(0.5, 0.36, abs(p.z - uAt.z) / uBox.z));
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `varying vec2 vC; varying vec4 vT; uniform vec4 uShape;
void main() {
  float r = 1.0 - dot(vC, vC), a = uShape.z > 1.5 ? 1.0 - abs(vC.x) : smoothstep(0.0, uShape.z > 0.5 ? 0.25 : 1.0, r); if (a <= 0.01) discard;
  gl_FragColor = vec4(vT.rgb * (uShape.z > 0.5 && uShape.z < 1.5 ? 1.0 : a), a * vT.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }));
  m.geometry.boundingSphere = new Sphere(at.value, Math.max(...box));
  m.renderOrder = 4;
  return { mesh: m, follow: c => at.value.set(c.x, 0, c.z) };
}

// ------------------------------------------------------------------ telões
/** Painéis de LED: um desenho animado por trás e um pedaço do atlas que entra e sai. look: 0 barras, 1 anéis, 2 faixas, 3 varredura. */
export class ScreenBuf {
  constructor() { this.p = [], this.uv = [], this.r = [], this.k = [], this.i = []; }
  panel(x, y, z, w, h, yaw, rect, { look = 0, colors = ['#ff2d4d', '#8a4dff'], hold = 0.5, tilt = 0, phase = 0 } = {}) {
    const s = Math.sin(yaw), c = Math.cos(yaw), n = this.p.length / 3, A = srgb(colors[0]), B = srgb(colors[1]);
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = i * w / 2, ly = j * h / 2 * Math.cos(tilt), lz = -j * h / 2 * Math.sin(tilt);
      this.p.push(x + lx * c + lz * s, y + ly, z - lx * s + lz * c), this.uv.push(i * 0.5 + 0.5, j * 0.5 + 0.5), this.r.push(...rect), this.k.push(look, hold, w / h, h, phase, ...A, ...B);
    }
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  build(U, atlas) {
    if (!this.i.length) return null;
    const g = new BufferGeometry(), take = (o, n) => { const out = []; for (let v = 0; v < this.k.length; v += 11) out.push(...this.k.slice(v + o, v + o + n)); return new Float32BufferAttribute(out, n); };
    g.setAttribute('position', new Float32BufferAttribute(this.p, 3)), g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2)), g.setAttribute('aRect', new Float32BufferAttribute(this.r, 4));
    g.setAttribute('aLook', take(0, 4)), g.setAttribute('aPhase', take(4, 1)), g.setAttribute('aA', take(5, 3)), g.setAttribute('aB', take(8, 3)), g.setIndex(this.i), g.computeBoundingSphere();
    return new Mesh(g, new ShaderMaterial({
      uniforms: { uTime: U.uTime, uCheer: U.uCheer, uAtlas: { value: atlas } }, side: DoubleSide,
      vertexShader: 'attribute vec4 aRect, aLook; attribute float aPhase; attribute vec3 aA, aB; varying vec2 vUv; varying vec4 vR, vL; varying vec3 vA, vB; varying float vP, vD;\nvoid main() { vUv = uv, vR = aRect, vL = aLook, vA = aA, vB = aB, vP = aPhase; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec2 vUv; varying vec4 vR, vL; varying vec3 vA, vB; varying float vP, vD; uniform float uTime, uCheer; uniform sampler2D uAtlas;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vec2 q = vUv, c = (q - 0.5) * vec2(vL.z, 1.0); float t = uTime + vP * 10.0, look = vL.x; vec3 col;
  if (look < 0.5) { float n = floor(q.x * 12.0 * max(vL.z, 1.0)), lv = 0.18 + (0.3 + 0.45 * uCheer) * abs(sin(t * (1.6 + 2.2 * h1(n)) + n)); col = mix(vA, vB, q.y / 0.8) * (step(q.y, lv) * step(0.18, fract(q.x * 12.0 * max(vL.z, 1.0))) * step(0.25, fract(q.y * 16.0)) + 0.06); }
  else if (look < 1.5) { float r = length(c); col = mix(vA, vB, 0.5 + 0.5 * sin(t + r * 3.0)) * (0.07 + 0.55 * smoothstep(0.25, 0.0, abs(fract(r * 2.2 - t * 0.35) - 0.5))); }
  else if (look < 2.5) { float s = fract((c.x + c.y * 0.6) * 1.2 - t * 0.22); col = mix(vA, vB, step(0.5, s)) * (0.22 + 0.3 * smoothstep(0.48, 0.5, abs(s - 0.5) + 0.25)); }
  else { col = mix(vA, vB, q.y) * (0.1 + 0.6 * exp(-14.0 * fract(q.x - t * 0.13)) + 0.08 * sin(q.y * 60.0 + t * 4.0)); }
  float show = vL.y >= 1.0 ? 1.0 : smoothstep(0.0, 0.05, sin(t * 0.5) - 1.0 + 2.0 * vL.y);
  float glitch = (h1(floor(q.y * 24.0) + floor(t * 11.0)) - 0.5) * 0.25 * step(0.05, show) * step(show, 0.95);
  vec4 pic = texture2D(uAtlas, mix(vR.xy, vR.zw, clamp(q + vec2(glitch, 0.0), 0.0, 1.0)));
  col = mix(col, pic.rgb * 1.35 + col * 0.25, show * pic.a);
  float px = max(3.0, vL.w * 14.0), near = smoothstep(26.0, 7.0, vD); vec2 g = abs(fract(q * vec2(px * vL.z, px)) - 0.5);   // de perto aparecem os pontos do painel
  col *= mix(1.0, 1.25 * smoothstep(0.5, 0.3, max(g.x, g.y)), near * 0.7);
  gl_FragColor = vec4(col * 1.25, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }));
  }
}

// ------------------------------------------------------------------ céu
export const SKY_NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) s += a * noise3(p), p = p * 2.03 + 11.7, a *= 0.5; return s; }
`;
/** Céu do tema: o GLSL (d: direção, h: altura, a: volta 0..1 → colour) é desenhado uma vez numa imagem; por quadro é só uma leitura. */
export class ThemeSky {
  constructor(renderer, body, { stars = 0, width = 2048 } = {}) {
    this.target = new WebGLRenderTarget(width, width / 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, depthBuffer: false });
    const scene = new Scene(), quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vAtS; void main() { vAtS = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vAtS;${SKY_NOISE}
void main() { float a = vAtS.x, el = (vAtS.y - 0.5) * 3.14159265, h = sin(el); vec3 d = vec3(cos((a - 0.5) * 6.2831853) * cos(el), h, sin((a - 0.5) * 6.2831853) * cos(el)), colour = vec3(0.0); ${body} gl_FragColor = vec4(colour, 1.0); }`,
    }));
    scene.add(quad);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target), renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1)), renderer.setRenderTarget(before);
    quad.geometry.dispose(), quad.material.dispose();
    this.mesh = new Mesh(new SphereGeometry(800, 32, 20), new ShaderMaterial({
      uniforms: { uMap: { value: this.target.texture }, uStars: { value: stars } }, side: BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir; uniform sampler2D uMap; uniform float uStars;${SKY_NOISE}
void main() {
  vec3 d = normalize(vDir), c = textureLod(uMap, vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5), 0.0).rgb;
  if (uStars > 0.0) for (int k = 0; k < 2; k++) {
    vec3 q = d * (k == 0 ? 90.0 : 190.0), i = floor(q); float n = hash3(i + float(k) * 7.0);
    if (n > 1.0 - 0.02 * uStars) { vec3 at = i + 0.3 + 0.4 * vec3(hash3(i + 1.0), hash3(i + 2.0), hash3(i + 3.0)); float r = length(q - at);
      c += mix(vec3(0.7, 0.82, 1.2), vec3(1.25, 1.0, 0.75), hash3(i + 5.0)) * smoothstep(0.17, 0.0, r) * (0.4 + 2.2 * pow(hash3(i + 9.0), 4.0)); }
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }));
    this.mesh.renderOrder = 2;
  }
  follow(c) { this.mesh.position.set(c.x, c.y, c.z), this.mesh.updateMatrix(), this.mesh.updateMatrixWorld(true); }
  dispose() { this.target.dispose(); }
}

export const vec2 = (x, y) => new Vector2(x, y);
