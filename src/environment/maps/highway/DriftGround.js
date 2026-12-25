import { DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshBasicMaterial, RGBAFormat, RepeatWrapping, SRGBColorSpace } from 'three';
import { litMaterial, patchLit } from './DriftKit.js';
import { INNER_TREES, LINKS, PAD, PAVED, linkMargin, ring, seeded, surfaceKind, toPolar } from './DriftLayout.js';

/**
 * Superfícies da Ilha do Drift: asfalto, grama, zebras, brita, pintura, marcas de pneu e concreto das muretas.
 *
 * O desgaste não está desenhado nas texturas (repetiria a cada ladrilho): cada material soma, no shader, um mesmo ruído
 * pequeno (256²) lido em escalas diferentes, da mancha de 90 m ao grão de milímetros, e um mapa do terreno (384²) que diz onde
 * o asfalto encontra a grama e onde há borracha. Assim nada se repete à vista e a memória é a de duas texturas pequenas.
 */
const NOISE = 256, MASK = 384;
export const MASK_AREA = Object.freeze({ u: -240, v: 200, size: 480 });

// ------------------------------------------------------------------ ruído e mapa do terreno
/** Ruído que emenda nas bordas: R manchas largas, G manchas miúdas, B grão, A manchas médias (outra semente). */
function noisePixels() {
  const layer = (seed, octaves) => {
    const out = new Float32Array(NOISE * NOISE);
    octaves.forEach(([cells, weight], o) => {
      const rand = seeded(seed + o * 77), grid = Float32Array.from({ length: cells * cells }, rand), step = NOISE / cells;
      const fade = t => t * t * (3 - 2 * t);
      for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
        const gx = x / step, gy = y / step, i = Math.floor(gx), j = Math.floor(gy), a = fade(gx - i), b = fade(gy - j);
        const g = (p, q) => grid[(q % cells) * cells + p % cells];
        out[y * NOISE + x] += weight * ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b);
      }
    });
    const sorted = Float32Array.from(out).sort(), lo = sorted[Math.floor(out.length * 0.01)], hi = sorted[Math.floor(out.length * 0.99)];
    return out.map(v => Math.max(0, Math.min(1, (v - lo) / (hi - lo))));
  };
  const L = [layer(11, [[4, 1], [8, 0.6], [16, 0.3]]), layer(23, [[16, 1], [32, 0.7], [64, 0.5]]), layer(37, [[256, 1], [128, 0.8]]), layer(53, [[8, 1], [16, 0.7], [32, 0.4]])];
  const data = new Uint8Array(NOISE * NOISE * 4);
  for (let i = 0; i < NOISE * NOISE; i++) for (let k = 0; k < 4; k++) data[i * 4 + k] = L[k][i] * 255;
  return data;
}

/** Só o ruído, numa textura que se repete (piso das arenas). */
export function createNoiseTexture() {
  const t = new DataTexture(noisePixels(), NOISE, NOISE, RGBAFormat);
  t.magFilter = LinearFilter, t.minFilter = LinearMipmapLinearFilter, t.generateMipmaps = true, t.anisotropy = 4;
  t.wrapS = t.wrapT = RepeatWrapping, t.needsUpdate = true;
  return t;
}

/**
 * Mapa do terreno: R o quanto se está perto do encontro de pavimento com terra (terra batida, poeira), G borracha nas ligações,
 * B chão sem grama ao pé das árvores. kinds: o piso em cada ponto (para plantar as touceiras).
 */
function groundMask() {
  const N = MASK, { u: u0, v: v0, size } = MASK_AREA, cell = size / N, paved = new Float32Array(N * N), kinds = new Array(N * N), data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = u0 + (i + 0.5) * cell, v = v0 + (j + 0.5) * cell, k = surfaceKind(u, v), at = j * N + i;
    kinds[at] = k, paved[at] = k && PAVED[k] ? 1 : 0;
    if (k !== 'pista') continue;
    const { phi, r } = toPolar(u, v);
    if (r >= ring.ri(phi) || Math.hypot(u - PAD.u, v - PAD.v) < PAD.r) continue;
    let best = Infinity;
    for (const l of LINKS) best = Math.min(best, linkMargin(l, u, v));
    data[at * 4 + 1] = 255 * Math.max(0, Math.min(1, -best / 5));
  }
  const blur = (src, dx, dy) => {
    const out = new Float32Array(N * N), w = [0.4, 0.24, 0.06];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) for (let k = -2; k <= 2; k++) {
      const x = Math.max(0, Math.min(N - 1, i + k * dx)), y = Math.max(0, Math.min(N - 1, j + k * dy));
      out[j * N + i] += src[y * N + x] * w[Math.abs(k)];
    }
    return out;
  };
  const soft = blur(blur(blur(blur(paved, 1, 0), 0, 1), 1, 0), 0, 1);
  for (let i = 0; i < N * N; i++) data[i * 4] = 255 * Math.min(1, 4 * soft[i] * (1 - soft[i])), data[i * 4 + 3] = 255;
  for (const t of INNER_TREES) {
    const x = (t.u - u0) / cell - 0.5, y = (t.v - v0) / cell - 0.5;
    for (let j = Math.floor(y) - 1; j <= y + 2; j++) for (let i = Math.floor(x) - 1; i <= x + 2; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const k = (j * N + i) * 4 + 2;
      data[k] = Math.max(data[k], 255 * Math.max(0, 1 - Math.hypot(i - x, j - y) / 1.7));
    }
  }
  return { data, kinds, cell };
}

export function createGroundMaps() {
  const make = (data, n, wrap) => {
    const t = new DataTexture(data, n, n, RGBAFormat);
    t.magFilter = LinearFilter, t.minFilter = LinearMipmapLinearFilter, t.generateMipmaps = true, t.anisotropy = 4;
    if (wrap) t.wrapS = t.wrapT = RepeatWrapping;
    t.needsUpdate = true;
    return t;
  };
  const mask = groundMask();
  return { noise: make(noisePixels(), NOISE, true), mask: make(mask.data, MASK, false), kinds: mask.kinds, cell: mask.cell };
}

// ------------------------------------------------------------------ shaders
const HEAD = `
uniform sampler2D uNoise, uMask;
varying vec2 vG;
vec4 ruido(vec2 p) { return texture2D(uNoise, p); }
/** Grão de brita do asfalto e manchas largas: a: mancha de ~90 m, b: ~14 m, c: milímetros. */
vec3 asfalto(vec3 c, vec4 a, vec4 b, vec4 k) { return c * (1.0 + (a.r - 0.5) * 0.34 + (b.g - 0.5) * 0.2) * (1.0 + (k.b - 0.5) * 0.7); }
vec3 poeira(vec3 c, float m, vec4 b) { return mix(c, vec3(0.2, 0.165, 0.115) * (0.7 + 0.6 * b.r), clamp(m, 0.0, 1.0)); }
const vec3 BORRACHA = vec3(0.0115, 0.0115, 0.0125);
`;
const NOISES = `vec4 nA = ruido(vG * 0.0113), nB = ruido(vG.yx * 0.071 + 0.37), nC = ruido(vG * 1.9);
vec4 terreno = texture2D(uMask, (vG - vec2(${MASK_AREA.u.toFixed(1)}, ${MASK_AREA.v.toFixed(1)})) / ${MASK_AREA.size.toFixed(1)});
vec3 cor = diffuseColor.rgb;
`;
const OUT = 'diffuseColor.rgb = cor;\n';
/** Cada superfície: o que muda na cor depois da textura. vMapUv.x atravessa a faixa e .y corre por ela (pista, escape e zebra). */
const SURFACE = {
  // pista: duas linhas de borracha que andam de lado ao longo da volta, riscadas no sentido do giro; poeira e farelo nas beiradas
  track: `float x = vMapUv.x, anda = ruido(vG * 0.0046).a - 0.5, anda2 = ruido(vG.yx * 0.0061 + 0.2).r - 0.5;
float risco = ruido(vec2(x * 3.0, vMapUv.y)).g, fino = ruido(vec2(x * 9.0, vMapUv.y * 2.0)).a;
cor = asfalto(cor, nA, nB, nC);
float d1 = (x - 0.25 - 0.2 * anda) / 0.1, d2 = (x - 0.63 - 0.24 * anda2) / 0.15;
float bor = exp(-d1 * d1) * 0.8 + exp(-d2 * d2) + 0.1;
bor *= (0.35 + 0.85 * risco) * (0.6 + 0.8 * fino) * (0.7 + 0.6 * nB.a);
cor = mix(cor, BORRACHA, clamp(bor * 0.66, 0.0, 0.84));
float beira = 1.0 - smoothstep(0.0, 0.09, min(x, 1.0 - x));
cor = poeira(cor, beira * (0.12 + 0.5 * nB.g), nB);
float farelo = smoothstep(0.74, 0.84, nC.b) * smoothstep(0.02, 0.06, min(x, 1.0 - x)) * (1.0 - smoothstep(0.1, 0.2, min(x, 1.0 - x))) * nB.a;
cor = mix(cor, BORRACHA, farelo * 0.8);
`,
  // miolo: anéis de borracha no pátio de 360° e o meio das ligações
  plain: `cor = asfalto(cor, nA, nB, nC);
float d = length(vG - vec2(${PAD.u.toFixed(1)}, ${PAD.v.toFixed(1)})) + (nB.a - 0.5) * 5.0;
float bor = smoothstep(3.0, 8.0, d) * (1.0 - smoothstep(23.0, 34.0, d)) * (0.45 + 0.75 * ruido(vec2(d * 0.09, nA.a * 0.6)).g);
bor = max(bor, terreno.g * (0.25 + 0.75 * nB.g) * 0.85);
cor = mix(cor, BORRACHA, clamp(bor * 0.8, 0.0, 0.84));
cor = poeira(cor, smoothstep(0.35, 1.0, terreno.r) * (0.15 + 0.45 * nB.g), nB);
`,
  // ruas e pátios: poeira junto à grama e manchas de óleo esparsas
  street: `cor = asfalto(cor, nA, nB, nC);
float oleo = smoothstep(0.76, 0.94, ruido(vG * 0.115 + 0.61).a) * smoothstep(0.3, 0.75, nB.g + 0.15);
cor = mix(cor, vec3(0.018), oleo * 0.5);
cor = poeira(cor, smoothstep(0.3, 1.0, terreno.r) * (0.1 + 0.5 * nB.g), nB);
`,
  // escape: a pintura gasta mostra o asfalto; riscos de quem escapou, mais fortes junto da mureta
  escape: `float x = vMapUv.x, gasto = smoothstep(0.42, 0.72, nC.g * 0.4 + nB.g * 0.6);
vec3 cru = asfalto(vec3(0.115, 0.115, 0.118), nA, nB, nC);
cor = mix(cor * (0.8 + 0.4 * nB.r), cru, clamp(gasto * 0.75 + (nC.b - 0.5) * 0.35, 0.0, 0.95));
float risco = smoothstep(0.52, 0.85, ruido(vec2(x * 1.6, vMapUv.y * 0.625)).g) * smoothstep(0.45, 0.7, nA.a * 0.5 + nB.r * 0.5);
cor = mix(cor, BORRACHA, risco * (0.4 + 0.4 * smoothstep(0.5, 1.0, x)));
cor = poeira(cor, smoothstep(0.8, 1.0, x) * (0.2 + 0.6 * nB.g), nB);
`,
  gravel: `vec4 pedra = ruido(vG * 0.83 + 0.21);
cor *= (0.78 + 0.44 * nA.r) * (0.62 + 0.38 * nC.b + 0.38 * pedra.b) * (0.86 + 0.28 * nB.g);
cor = mix(cor, cor * vec3(0.62, 0.6, 0.6), smoothstep(0.6, 0.9, nB.a) * 0.6);
`,
  pavers: `cor *= (0.86 + 0.28 * nA.r) * (0.88 + 0.24 * nB.g) * (0.94 + 0.12 * nC.b);
cor = mix(cor, cor * 0.62, smoothstep(0.72, 0.92, nB.a) * 0.5);
cor = mix(cor, vec3(0.16, 0.15, 0.09), smoothstep(0.55, 1.0, terreno.r) * nB.g * 0.45);
`,
  // grama: duas escalas da mesma textura, verde que vai do seco ao viçoso, terra onde o carro passa e ao pé das árvores
  grass: `cor = mix(cor, texture2D(map, vMapUv.yx * 0.29 + 0.5).rgb, 0.45);
float tom = (nA.r - 0.5) + (nB.g - 0.5) * 0.45;
cor = mix(cor, cor * vec3(1.75, 1.28, 0.8), smoothstep(0.02, 0.5, tom) * 0.62);
cor = mix(cor, cor * vec3(0.58, 0.76, 0.62), smoothstep(0.02, 0.5, -tom) * 0.75);
cor *= (0.66 + 0.68 * nC.g) * (0.84 + 0.32 * nB.r);
cor = mix(vec3(dot(cor, vec3(0.3, 0.6, 0.1))), cor, 0.86) * vec3(1.1, 1.0, 0.82);
float terra = smoothstep(0.66, 1.12, terreno.r * 0.8 + (nB.g - 0.5) * 0.9 + (ruido(vG * 0.31).g - 0.5) * 0.5 + (nC.g - 0.5) * 0.25);
terra = max(terra, smoothstep(0.86, 1.02, nB.a + (nA.a - 0.5) * 0.55 + (nC.g - 0.5) * 0.12) * 0.7);
terra = max(terra, smoothstep(0.35, 0.8, terreno.b + (nC.g - 0.5) * 0.35) * 0.85);
cor = mix(cor, vec3(0.165, 0.115, 0.068) * (0.55 + 0.45 * nC.b + 0.4 * nB.r), terra * 0.9);
`,
  hill: `float tom = ((nA.r - 0.5) + (nB.g - 0.5) * 0.5) * step(cor.r, cor.g);   // só o verde muda de tom; areia e pedra não
cor = mix(cor, cor * vec3(1.6, 1.25, 0.8), smoothstep(0.0, 0.5, tom) * 0.55);
cor = mix(cor, cor * vec3(0.6, 0.75, 0.62), smoothstep(0.0, 0.5, -tom) * 0.7);
cor = mix(cor, mix(vec3(dot(cor, vec3(0.3, 0.6, 0.1))), cor, 0.8) * vec3(1.1, 1.0, 0.85), step(cor.r, cor.g));
cor *= (0.8 + 0.4 * ruido(vG * 0.42).g) * (0.84 + 0.32 * nB.a);
`,
  // zebra: x = 0 do lado da pista. Borracha de quem corta, tinta lascada, dentes do lado de fora
  kerb: `float x = vMapUv.x, m = vMapUv.y * 2.0;
float lasca = smoothstep(0.56, 0.68, nC.g * 0.5 + nB.g * 0.5 + (nC.b - 0.5) * 0.12);
cor *= (0.84 + 0.28 * nB.r) * (0.9 + 0.2 * nC.b);
cor = mix(cor, vec3(0.3, 0.29, 0.265) * (0.6 + 0.8 * nC.b), lasca * 0.8);
float junta = fract(m), longe = clamp(0.05 / max(fwidth(m), 1e-4), 0.0, 1.0);
cor *= 1.0 - 0.65 * (1.0 - smoothstep(0.008, 0.022, min(junta, 1.0 - junta))) * longe;
cor *= 1.0 - 0.34 * smoothstep(0.42, 0.5, x) * smoothstep(0.2, 0.42, abs(fract(m * 5.0) - 0.5)) * clamp(0.09 / max(fwidth(m), 1e-4), 0.0, 1.0);
float bor = (1.0 - smoothstep(0.1, 0.95, x)) * (0.2 + 0.9 * ruido(vec2(x * 0.7, m * 0.045)).g) * (0.4 + 0.9 * nA.a);
cor = mix(cor, BORRACHA * 2.0, clamp(bor * 0.9, 0.0, 0.8));
cor = poeira(cor, smoothstep(0.84, 1.0, x) * nB.g * 0.7, nB);
`,
  paint: `float gasta = smoothstep(0.5, 0.7, nC.g * 0.5 + nB.g * 0.5);
cor *= 0.8 + 0.25 * nB.r;
cor = mix(cor, vec3(0.075) * (0.5 + nC.b), clamp(gasta * 0.6 + (nC.b - 0.5) * 0.3, 0.0, 0.8));
`,
  decal: `diffuseColor.a *= 1.0 - 0.75 * smoothstep(0.5, 0.72, nC.g * 0.5 + nB.g * 0.5);
cor *= 0.8 + 0.25 * nB.r;
`,
};

/** Material de chão: o de sempre (iluminado pelos refletores à noite) mais o desgaste de `surface`. */
export function groundMaterial(maps, surface, params, k = 1) {
  const m = litMaterial({ ...params }, k);
  m.onBeforeCompile = shader => {
    patchLit(shader, k);
    shader.uniforms.uNoise = { value: maps.noise }, shader.uniforms.uMask = { value: maps.mask };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = position.xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n{\n' + NOISES + SURFACE[surface] + OUT + '}\n');
  };
  m.customProgramCacheKey = () => `drift-chao-${surface}-${k}`;
  return m;
}

/** Marcas de pneu e manchas: aMark = (através 0..1, metros ao longo); atravessar maior que 1 é mancha (sem beirada). */
export function markMaterial(maps, params) {
  const m = new MeshBasicMaterial({ color: 0x0b0b0d, vertexColors: true, transparent: true, depthWrite: false, ...params });
  m.onBeforeCompile = shader => {
    shader.uniforms.uNoise = { value: maps.noise };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aMark;\nvarying vec2 vMark;\nvarying vec2 vG;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = aMark, vG = position.xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;\nvarying vec2 vMark;\nvarying vec2 vG;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float mancha = step(1.5, vMark.x), a = vMark.x;
float faixa = smoothstep(0.0, 0.2, a) * smoothstep(1.0, 0.8, a) * (0.35 + 1.0 * texture2D(uNoise, vec2(a * 0.16 + floor(vMark.y / 900.0) * 0.37, vMark.y * 0.021)).g);
faixa *= 0.7 + 0.6 * texture2D(uNoise, vG * 1.3).b;
diffuseColor.a *= mix(faixa, smoothstep(0.3, 0.7, texture2D(uNoise, vG * 0.35).g + 0.2), mancha);`);
  };
  m.customProgramCacheKey = () => 'drift-marcas';
  return m;
}

/** Concreto das muretas: aWall = (metros ao longo, altura, uso: 1 na pista, 0 na cerca). Blocos de 4 m, topo pintado alternado. */
export function wallMaterial(maps, k) {
  const m = litMaterial({ roughness: 0.9, metalness: 0 }, k);
  m.onBeforeCompile = shader => {
    patchLit(shader, k);
    shader.uniforms.uNoise = { value: maps.noise };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aWall;\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = aWall;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;\nvarying vec3 vW;')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float al = vW.x, y = vW.y, bloco = floor(al / 4.0), sorte = fract(sin(bloco * 12.9898) * 43758.5453), perto = clamp(0.05 / max(fwidth(al), 1e-4), 0.0, 1.0);
  vec4 n1 = texture2D(uNoise, vec2(al * 0.045 + sorte, y * 0.21)), n2 = texture2D(uNoise, vec2(al, y) * 0.93), n3 = texture2D(uNoise, vec2(al * 0.33, y * 0.03 + sorte));
  vec3 cor = vec3(0.44, 0.425, 0.385) * (0.86 + 0.2 * sorte) * (0.78 + 0.44 * n1.r) * (0.88 + 0.24 * n2.b);
  cor *= 1.0 - 0.5 * smoothstep(0.93, 1.0, n2.g) * step(y, 0.95);
  float tinta = smoothstep(0.855, 0.865, y) * (1.0 - smoothstep(0.56, 0.7, n2.g * 0.6 + n1.g * 0.4) * 0.9);
  cor = mix(cor, (mod(bloco, 2.0) < 0.5 ? vec3(0.56, 0.028, 0.03) : vec3(0.8, 0.79, 0.74)) * (0.8 + 0.3 * n1.g), tinta);
  cor *= 1.0 - 0.5 * smoothstep(0.55, 0.9, n3.g) * smoothstep(1.02, 0.45, y);
  float pneu = vW.z * smoothstep(0.08, 0.18, y) * smoothstep(0.66, 0.42, y) * smoothstep(0.52, 0.74, texture2D(uNoise, vec2(al * 0.021, y * 0.9 + sorte * 0.1)).a);
  cor = mix(cor, vec3(0.022), pneu * (0.35 + 0.55 * texture2D(uNoise, vec2(al * 0.12, y * 2.3)).g));
  cor = mix(cor, vec3(0.115, 0.098, 0.07), smoothstep(0.3, 0.0, y + (n1.g - 0.5) * 0.3) * 0.72);
  float f = fract(al / 4.0) * 4.0, junta = min(f, 4.0 - f);
  cor *= 1.0 - 0.75 * (1.0 - smoothstep(0.012, 0.03, junta)) * perto;
  cor *= 1.0 - 0.22 * (1.0 - smoothstep(0.03, 0.35, junta)) * n1.g;
  diffuseColor.rgb = cor;
}`);
  };
  m.customProgramCacheKey = () => 'drift-mureta-' + k;
  return m;
}

// ------------------------------------------------------------------ folhagem
/** Quadros do atlas da folhagem (512²): [u0, v0, u1, v1]. */
export const LEAF = Object.freeze({ cluster: [0, 0.5, 0.5, 1], frond: [0.5, 0.5, 1, 1], bark: [0.01, 0.01, 0.49, 0.49], dense: [0.51, 0.01, 0.99, 0.49] });

function leafTexture() {
  const c = document.createElement('canvas'), S = 256, rand = seeded(909), g = c.getContext('2d');
  c.width = c.height = S * 2;
  const leaf = (x, y, r, a, light) => {
    g.save(), g.translate(x, y), g.rotate(a);
    g.fillStyle = `hsl(${84 + rand() * 26},${34 + rand() * 18}%,${light}%)`;
    g.beginPath(), g.moveTo(-r, 0), g.quadraticCurveTo(0, -r * 0.62, r, 0), g.quadraticCurveTo(0, r * 0.62, -r, 0), g.fill();
    g.strokeStyle = 'rgba(190,205,130,.28)', g.lineWidth = 1, g.beginPath(), g.moveTo(-r, 0), g.lineTo(r, 0), g.stroke(), g.restore();
  };
  // cacho de folhas, com galhos finos e borda irregular
  g.save(), g.beginPath(), g.rect(0, 0, S, S), g.clip();
  g.strokeStyle = '#4a3a24', g.lineWidth = 3;
  for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28 + rand() * 0.4; g.beginPath(), g.moveTo(S / 2, S / 2), g.lineTo(S / 2 + Math.cos(a) * 88, S / 2 + Math.sin(a) * 88), g.stroke(); }
  for (let k = 0; k < 330; k++) { const a = rand() * 6.28, q = Math.sqrt(rand()) * (88 + 26 * Math.sin(a * 5 + 1)); leaf(S / 2 + Math.cos(a) * q, S / 2 + Math.sin(a) * q, 8 + rand() * 8, a + (rand() - 0.5) * 1.8, 21 + k / 330 * 20 + rand() * 9); }
  g.restore();
  // folha de palmeira: nervura no meio e folíolos inclinados
  g.save(), g.translate(S, 0), g.beginPath(), g.rect(0, 0, S, S), g.clip();
  for (const s of [-1, 1]) for (let k = 0; k < 44; k++) {
    const x = 6 + k * 5.6, l = (S * 0.47) * Math.sin(Math.min(1, 0.25 + k / 44 * 0.9) * Math.PI) ** 0.7 * (0.85 + rand() * 0.15) + 4;
    g.fillStyle = `hsl(${86 + rand() * 18},${38 + rand() * 12}%,${20 + rand() * 12}%)`;
    g.beginPath(), g.moveTo(x - 2.6, S / 2), g.lineTo(x + l * 0.42, S / 2 + s * l), g.lineTo(x + 2.8, S / 2), g.fill();
  }
  g.fillStyle = '#8f9a52', g.fillRect(0, S / 2 - 3, S - 4, 6), g.restore();
  // casca: sulcos na vertical, que emendam dos lados
  g.save(), g.translate(0, S), g.beginPath(), g.rect(0, 0, S, S), g.clip(), g.fillStyle = '#75614a', g.fillRect(0, 0, S, S);
  for (let k = 0; k < 420; k++) { const x = rand() * S, y = rand() * S, v = 34 + rand() * 90; g.fillStyle = `rgba(${v + 14},${v},${v - 16},.5)`; for (const o of [-S, 0, S]) g.fillRect(x + o, y, 2 + rand() * 4, 14 + rand() * 46); }
  g.restore();
  // folhagem fechada (o miolo da copa)
  g.save(), g.translate(S, S), g.beginPath(), g.rect(0, 0, S, S), g.clip(), g.fillStyle = '#26371a', g.fillRect(0, 0, S, S);
  for (let k = 0; k < 760; k++) leaf(rand() * S, rand() * S, 8 + rand() * 8, rand() * 6.28, 18 + k / 760 * 17 + rand() * 9);
  g.restore();
  // os pontos vazios levam o verde das folhas (num canvas virariam preto e escureceriam o contorno nos mipmaps)
  const W = S * 2, src = g.getImageData(0, 0, W, W).data, data = new Uint8Array(src.length);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const a = (y * W + x) * 4, b = ((W - 1 - y) * W + x) * 4, empty = src[a + 3] < 24;
    data[b] = empty ? 74 : src[a], data[b + 1] = empty ? 98 : src[a + 1], data[b + 2] = empty ? 44 : src[a + 2], data[b + 3] = src[a + 3];
  }
  const t = new DataTexture(data, W, W, RGBAFormat);
  t.colorSpace = SRGBColorSpace, t.magFilter = LinearFilter, t.minFilter = LinearMipmapLinearFilter, t.generateMipmaps = true, t.anisotropy = 4, t.needsUpdate = true;
  return t;
}

/** Folhas, troncos e palmas num material só; a normal vem da copa (não da folha), então a árvore recebe luz como um volume. */
export function foliageMaterial() {
  const m = litMaterial({ map: leafTexture(), alphaTest: 0.42, vertexColors: true, side: DoubleSide, roughness: 1 }, 0.42);
  m.onBeforeCompile = shader => {
    patchLit(shader, 0.42);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  m.customProgramCacheKey = () => 'drift-folhagem';
  return m;
}

/** Touceiras de grama: somem encolhendo entre 40 e 62 m da câmera. */
export function tuftMaterial() {
  const m = litMaterial({ vertexColors: true, side: DoubleSide, roughness: 1 }, 0.55);
  m.onBeforeCompile = shader => {
    patchLit(shader, 0.55);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n#ifdef USE_INSTANCING\ntransformed *= 1.0 - smoothstep(40.0, 62.0, distance(cameraPosition, (modelMatrix * instanceMatrix[3]).xyz));\n#endif');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  m.customProgramCacheKey = () => 'drift-touceira';
  return m;
}
