import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping } from 'three';

/**
 * Superfícies do jogo inteiro: asfalto, calçada, concreto, grama, terra, pedra e paredes.
 *
 * O desgaste não está desenhado nas texturas (repetiria a cada ladrilho): os materiais leem, no shader, um mesmo ruído
 * pequeno (256²) em escalas diferentes, da mancha de 90 m ao grão de milímetros, pela posição no mundo. É a técnica da Ilha
 * do Drift; aqui ela serve a todos os mapas com uma textura só, que fica na placa de vídeo entre um mapa e outro.
 */
const NOISE = 256;

/** Sorteio fixo (o mesmo da Ilha do Drift: as mesmas manchas a cada carga). */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** Ruído que emenda nas bordas: R manchas largas, G manchas miúdas, B grão, A manchas médias (outra semente). */
export function noisePixels() {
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

let noise = null;
/** O ruído de todos os materiais (uma textura só). Se um mapa a descartar ao sair, ela sobe de novo no próximo uso. */
export function noiseTexture() {
  if (noise) return noise;
  noise = new DataTexture(noisePixels(), NOISE, NOISE, RGBAFormat);
  noise.magFilter = LinearFilter, noise.minFilter = LinearMipmapLinearFilter, noise.generateMipmaps = true, noise.anisotropy = 4;
  noise.wrapS = noise.wrapT = RepeatWrapping, noise.needsUpdate = true;
  return noise;
}

/**
 * Funções comuns dos shaders. g: posição no mundo (x, z), em metros. sRuidos(g) vem primeiro: nA manchas de ~90 m,
 * nB de ~14 m, nC o grão. As cores são lineares.
 */
export const SURFACE_GLSL = `
uniform sampler2D uNoise;
vec4 nA, nB, nC;
float sPerto;
const vec3 S_BORRACHA = vec3(0.0135, 0.0133, 0.0135);
vec4 sRuido(vec2 p) { return texture2D(uNoise, p); }
void sRuidos(vec2 g) {
  nA = sRuido(g * 0.0113); nB = sRuido(g.yx * 0.071 + 0.37); nC = sRuido(g * 1.9 + nB.rg * 1.6);   // (torcido pelas manchas: não se vê a repetição)
  sPerto = 1.0 - smoothstep(0.015, 0.07, max(fwidth(g.x), fwidth(g.y)));
}
vec3 sPoeira(vec3 c, float m) { return mix(c, vec3(0.2, 0.17, 0.125) * (0.7 + 0.6 * nB.r), clamp(m, 0.0, 1.0)); }
vec3 sTerra() { return vec3(0.185, 0.128, 0.078) * (0.5 + 0.5 * nC.b + 0.28 * nC.g) * (0.72 + 0.56 * nB.r) * (0.86 + 0.28 * nA.r); }
/** Gramado: do seco ao viçoso em manchas largas, folhagem miúda e falhas de terra. */
vec3 sGrama(vec2 g) {
  float tom = (nA.r - 0.5) * 1.05 + (nB.g - 0.5) * 0.5;
  vec3 c = mix(vec3(0.058, 0.122, 0.026), vec3(0.096, 0.156, 0.038), smoothstep(-0.55, 0.05, tom));
  c = mix(c, vec3(0.168, 0.19, 0.066), smoothstep(0.1, 0.65, tom) * 0.75);
  c *= (0.52 + 0.96 * nC.g) * (0.82 + 0.36 * nB.r) * (0.86 + 0.28 * nC.b);
  float falha = smoothstep(0.9, 1.06, nB.a + (nA.a - 0.5) * 0.55 + (nC.g - 0.5) * 0.14);
  return mix(c, sTerra(), falha * 0.7);
}
/** Asfalto: c a cor da massa; velho 0 (recém-feito) a 1 (gasto, com trincas e agregado à mostra). */
vec3 sAsfalto(vec3 c, vec2 g, float velho) {
  c *= (1.0 + (nA.r - 0.5) * 0.3 + (nB.g - 0.5) * (0.12 + 0.12 * velho)) * (1.0 + (nC.b - 0.5) * (0.42 + 0.3 * velho));
  c = mix(c, c * vec3(1.16, 1.12, 1.03), smoothstep(0.45, 0.95, nB.r) * velho * 0.7);
  float oleo = smoothstep(0.78, 0.95, sRuido(g * 0.115 + 0.61).a) * smoothstep(0.3, 0.75, nB.g + 0.15);
  c = mix(c, vec3(0.02), oleo * 0.4);
  if (sPerto > 0.0 && velho > 0.3) {
    float t = sRuido(g * 0.083 + 0.13).a, z = smoothstep(0.6, 0.8, sRuido(g * 0.0191 + 0.4).g);
    float trinca = 1.0 - smoothstep(0.0, 0.011, abs(t - 0.5)), t2 = 1.0 - smoothstep(0.0, 0.013, abs(sRuido(g.yx * 0.137 + 0.7).a - 0.52));
    c *= 1.0 - 0.42 * max(trinca, t2 * step(0.35, z)) * z * sPerto * velho;
  }
  return c;
}
/** Uso da pista: u de -1 a 1 (guia a guia), v em metros ao longo. Trilhos polidos, óleo no meio da faixa, sujeira na guia. */
vec3 sTrilhos(vec3 c, float u, float v) {
  float a = abs(u), t = (abs(a - 0.48) - 0.2) / 0.1, o = (a - 0.48) / 0.08;
  vec4 r = sRuido(vec2(u * 0.33, v * 0.011));
  c *= 1.0 - exp(-t * t) * (0.06 + 0.2 * r.g);
  c = mix(c, vec3(0.022), exp(-o * o) * smoothstep(0.35, 0.95, r.a) * 0.32);
  return sPoeira(c, smoothstep(0.84, 1.02, a + (nB.g - 0.5) * 0.16) * (0.1 + 0.42 * nB.g));
}
/** Pisos de pedra e cimento: manchas de uso, chiclete e limo. */
vec3 sPiso(vec3 c) {
  c *= (0.84 + 0.3 * nA.r) * (0.87 + 0.25 * nB.g) * (0.93 + 0.14 * nC.b);
  c = mix(c, c * vec3(0.66, 0.64, 0.6), smoothstep(0.66, 0.92, nB.a) * 0.55);
  c = mix(c, vec3(0.1, 0.105, 0.062), smoothstep(0.78, 1.0, nB.r) * smoothstep(0.45, 0.9, nC.g) * 0.3);
  return c * (1.0 - 0.35 * smoothstep(0.93, 1.0, nC.g) * sPerto);
}
/** Paredes, concreto, chapas e madeira: p a posição, n a normal. Escorridos na vertical, poeira nas faces para cima. */
vec3 sDesgaste(vec3 c, vec3 p, vec3 n, float k) {
  vec3 q = abs(n);
  bool chao = q.y > 0.6;
  vec2 g = chao ? p.xz : vec2(q.x > q.z ? p.z : p.x, p.y);
  vec4 a = sRuido(g * 0.037 + 0.21), b = sRuido(g * 0.31 + 0.37), d = sRuido(g * 1.7);
  c *= 1.0 + k * ((a.r - 0.5) * 0.24 + (b.g - 0.5) * 0.18 + (d.b - 0.5) * 0.12);
  if (chao) return mix(c, c * vec3(0.72, 0.7, 0.66), k * smoothstep(0.6, 0.95, b.a) * 0.55);
  float esc = smoothstep(0.52, 0.92, sRuido(vec2(g.x * 0.42, g.y * 0.023 + 0.11)).g) * (0.5 + 0.5 * a.a);
  return c * (1.0 - k * 0.26 * esc);
}
`;

/** O que cada tipo faz com a cor (depois da textura e da cor por vértice). */
const KINDS = {
  grama: 'c = sGrama(vSp.xz);',
  // relevo e morros com cor por vértice: só o verde vira gramado; pedra e areia ganham manchas
  morro: `float verde = smoothstep(0.0, 0.05, c.g - max(c.r, c.b) * 1.02);
vec3 pedra = c * (0.72 + 0.56 * nB.g) * (0.7 + 0.6 * sRuido(vSp.xz * 0.33 + vSp.y * 0.21).g) * (0.86 + 0.28 * nA.r);
c = mix(pedra, sGrama(vSp.xz) * (0.35 + 2.6 * dot(c, vec3(0.3, 0.6, 0.1)) / 0.35), verde * 0.85);`,
  terra: 'c = sTerra();',
  asfalto: 'c = sAsfalto(c, vSp.xz, VELHO);',
  piso: 'c = sPiso(c);',
  brita: 'c *= (0.76 + 0.44 * nA.r) * (0.58 + 0.42 * nC.b + 0.42 * sRuido(vSp.xz * 0.83 + 0.21).b) * (0.86 + 0.28 * nB.g);',
  areia: 'c *= (0.9 + 0.2 * nA.r) * (0.88 + 0.24 * nB.g) * (0.86 + 0.28 * nC.b); c = mix(c, c * vec3(0.8, 0.76, 0.7), smoothstep(0.6, 0.95, nB.a) * 0.4);',
  pintura: 'float gasta = smoothstep(0.52, 0.72, nC.g * 0.45 + nB.g * 0.55); c *= 0.82 + 0.24 * nB.r; c = mix(c, vec3(0.085) * (0.5 + nC.b), clamp(gasta * 0.62 + (nC.b - 0.5) * 0.26, 0.0, 0.8));',
  desgaste: 'c = sDesgaste(c, vSp, normalize(cross(dFdx(vSp), dFdy(vSp))), VELHO);',
};

/** Ganchos do vértice: vSp é a posição no mundo. */
export function worldVarying(vertexShader) {
  return 'varying vec3 vSp;\n' + vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
  vec4 sPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    sPos = instanceMatrix * sPos;
  #endif
  vSp = (modelMatrix * sPos).xyz;`);
}

/**
 * Acrescenta a um material comum o desgaste de `kind` (KINDS); extra: mais GLSL sobre `c` (a cor), depois dele.
 * Encadeia com o onBeforeCompile que o material já tiver.
 */
export function surface(mat, kind, { wear = 0.6, extra = '', key = '' } = {}) {
  const before = Object.hasOwn(mat, 'onBeforeCompile') ? mat.onBeforeCompile : null, beforeKey = Object.hasOwn(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey.call(mat) : '';
  const body = KINDS[kind].replaceAll('VELHO', wear.toFixed(2));
  mat.onBeforeCompile = (sh, renderer) => {
    before?.call(mat, sh, renderer);
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = worldVarying(sh.vertexShader);
    sh.fragmentShader = 'varying vec3 vSp;\n' + sh.fragmentShader.replace('#include <common>', '#include <common>' + SURFACE_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ ${kind === 'desgaste' ? '' : 'sRuidos(vSp.xz);'} vec3 c = diffuseColor.rgb; ${body} ${extra} diffuseColor.rgb = c; }`);
  };
  mat.customProgramCacheKey = () => `sup-${kind}-${wear}-${key}-${beforeKey}`;
  mat.userData.surface = kind;
  return mat;
}

/**
 * Paredes, concretos, telhas e madeiras de uma construção pronta: os materiais opacos e foscos ganham manchas, escorridos e
 * poeira. Vidro, metal polido, letreiros acesos e o que já tem shader próprio ficam como estão.
 */
export function weather(root, wear = 0.8) {
  root?.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.type !== 'MeshStandardMaterial' || Object.hasOwn(m, 'onBeforeCompile') || m.transparent || m.alphaTest > 0) continue;
      if (m.roughness < 0.6 || m.metalness > 0.5 || m.emissiveMap || m.emissive.getHex()) continue;
      surface(m, 'desgaste', { wear });
    }
  });
}

/** Poça de luz de poste no chão: o brilho segue o grão do piso (senão a luz somada apaga a textura do asfalto). */
export function lightPool(mat) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = worldVarying(sh.vertexShader);
    sh.fragmentShader = 'varying vec3 vSp;\nuniform sampler2D uNoise;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb *= 0.34 + 0.8 * texture2D(uNoise, vSp.xz * 1.9).b + 0.36 * texture2D(uNoise, vSp.zx * 0.071 + 0.37).g;`);
  };
  mat.customProgramCacheKey = () => 'poca-de-luz';
  return mat;
}
