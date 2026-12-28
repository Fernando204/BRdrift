import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, ShapeUtils, Vector2 } from 'three';
import { noiseTexture } from '../../surfaces.js';

/**
 * Água dos lagos e da baía das cidades (Town.js): uma lâmina calma, com ondulação miúda que corre devagar, um sobe e
 * desce de poucos centímetros e a margem mais clara e transparente. Tudo no shader, com o ruído comum do jogo: só o
 * relógio (`userData.time`) muda a cada quadro.
 */
const RINGS = [0, -1.5, -4, -8, -14, -22];      // m para dentro da margem: a malha guarda a distância até ela (raso → fundo)
const DEEP = 30;

export function createLakeMaterial() {
  const time = { value: 0 };
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.1, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.userData.time = time;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = time, sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = 'attribute float margem;\nuniform float uTime;\nvarying float vMargem;\nvarying vec2 vLago;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  vMargem = margem, vLago = position.xz;
  transformed.y += 0.022 * sin(uTime * 0.9 + position.x * 0.11 + position.z * 0.07) + 0.012 * sin(uTime * 1.5 - position.x * 0.06 + position.z * 0.13);`);
    sh.fragmentShader = 'uniform float uTime;\nuniform sampler2D uNoise;\nvarying float vMargem;\nvarying vec2 vLago;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec4 l1 = texture2D(uNoise, vLago * 0.043 + uTime * vec2(0.0075, 0.0052)), l2 = texture2D(uNoise, vLago.yx * 0.017 - uTime * vec2(0.0031, 0.0046));
  vec4 l3 = texture2D(uNoise, vLago * 0.19 + uTime * vec2(-0.017, 0.013)), larga = texture2D(uNoise, vLago * 0.004);
  float fundo = smoothstep(0.0, 14.0, vMargem);
  diffuseColor.rgb = mix(vec3(0.17, 0.36, 0.34), vec3(0.028, 0.125, 0.17), fundo) * (0.84 + 0.32 * larga.r);
  diffuseColor.rgb *= 0.93 + 0.15 * smoothstep(0.35, 0.7, l1.g * 0.6 + l2.a * 0.4);            // faixas de brisa correndo devagar
  float renda = smoothstep(0.55 + 0.25 * sin(uTime * 0.7 + l2.r * 9.0), 0.0, vMargem) * smoothstep(0.3, 0.6, l3.g);   // espuma fina na beira
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.82, 0.8), renda * 0.55);
  diffuseColor.a = mix(0.5, 0.96, smoothstep(-0.5, 9.0, vMargem));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { float longe = 1.0 - 0.75 * smoothstep(40.0, 420.0, length(vViewPosition));
    vec2 onda = ((l1.ga - 0.5) * 0.11 + (l2.ga - 0.5) * 0.08 + (l3.ga - 0.5) * 0.07) * longe;
    normal = normalize(normal + (viewMatrix * vec4(onda.x, 0.0, onda.y, 0.0)).xyz); }`);
  };
  mat.customProgramCacheKey = () => 'agua-lago';
  return mat;
}

/** Ponto da margem i (com fração) afastado `d` m para fora (d < 0: para dentro da água). */
function offset(P, out, i, d) {
  const n = P.length, a = Math.floor(i) % n, b = (a + 1) % n, t = i - Math.floor(i), na = out(a), nb = out(b);
  return [P[a][0] + (P[b][0] - P[a][0]) * t + (na[0] + (nb[0] - na[0]) * t) * d, P[a][1] + (P[b][1] - P[a][1]) * t + (na[1] + (nb[1] - na[1]) * t) * d];
}

const faceUp = (p, a, b, c) => (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) > 0;

function geometry(pos, idx, extra) {
  const g = new BufferGeometry(), I = [];
  for (let k = 0; k < idx.length; k += 3) faceUp(pos, idx[k], idx[k + 1], idx[k + 2]) ? I.push(idx[k], idx[k + 1], idx[k + 2]) : I.push(idx[k], idx[k + 2], idx[k + 1]);
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  for (const [name, size, list] of extra) g.setAttribute(name, new Float32BufferAttribute(list, size));
  g.setIndex(I);
  return g;
}

/**
 * Lâmina d'água do contorno P na altura y. `rings`: margem suave (lago), com anéis que sabem a distância até ela;
 * sem eles (baía, de cantos vivos) é tudo fundo. `spill`: m que a água passa da margem, por baixo da areia.
 */
export function lakeGeometry(P, out, y, rings, spill = 0) {
  const n = P.length, offs = rings ? (spill ? [spill, ...RINGS] : RINGS) : [0], pos = [], edge = [], idx = [];
  offs.forEach((d, r) => {
    for (let i = 0; i < n; i++) {
      const [x, z] = offset(P, out, i, d);
      pos.push(x, y, z), edge.push(rings ? -d : DEEP);
      if (r) { const a = (r - 1) * n + i, b = (r - 1) * n + (i + 1) % n; idx.push(a, b, a + n, b, b + n, a + n); }
    }
  });
  const base = (offs.length - 1) * n, inner = Array.from({ length: n }, (_, i) => new Vector2(pos[(base + i) * 3], pos[(base + i) * 3 + 2]));
  for (const t of ShapeUtils.triangulateShape(inner, [])) idx.push(base + t[0], base + t[1], base + t[2]);
  return geometry(pos, idx, [['margem', 1, edge], ['normal', 3, pos.map((_, k) => (k % 3 === 1 ? 1 : 0))]]);
}

/** Areia de uma prainha: faixa sobre o relevo (height(x, z)), do gramado até o fundo, com a beira de fora irregular. */
export function sandGeometry(P, out, height) {
  const n = P.length, SUB = 6, m = n * SUB, rows = 20, pos = [], col = [], idx = [];
  for (let r = 0; r <= rows; r++) {
    for (let k = 0; k < m; k++) {
      const a = k / m * Math.PI * 2, brim = 6.3 + 0.7 * Math.sin(a * 9 + 1) + 0.45 * Math.sin(a * 23);
      const d = brim - (brim + 16) * r / rows, [x, z] = offset(P, out, k / SUB, d);
      const wet = Math.min(1, Math.max(0, (1.6 - d) / 1.8)), deep = Math.min(1, Math.max(0, -d / 14));
      pos.push(x, height(x, z) + (r ? 0.05 : -0.03), z);
      const c = 1 - 0.4 * wet - 0.3 * deep;
      col.push(c, c * (1 - 0.04 * wet), c * (1 - 0.1 * wet));
      if (r) { const p = (r - 1) * m + k, q = (r - 1) * m + (k + 1) % m; idx.push(p, q, p + m, q, q + m, p + m); }
    }
  }
  const g = geometry(pos, idx, [['color', 3, col]]);
  g.computeVertexNormals();
  return g;
}
