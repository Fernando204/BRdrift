import {
  MeshStandardMaterial, MeshBasicMaterial, DoubleSide, AdditiveBlending, CanvasTexture, SRGBColorSpace, RepeatWrapping,
  DataArrayTexture, LinearFilter, LinearMipmapLinearFilter,
} from 'three';
import { createCanvasTexture, sharedTexture } from '../../textures.js';
import { SURFACE_GLSL, lightPool, noiseTexture, surface } from '../../surfaces.js';

/**
 * Materiais do chão da cidade (asfaltos, calçadas, meio-fio, gramados, pinturas), todos com texturas
 * desenhadas em canvas (só o desenho: juntas, pedras, trincas) e o desgaste somado no shader (surfaces.js), pela posição
 * no mundo: manchas, poeira, óleo, trilhos dos pneus. Assim nada se repete e a memória não cresce.
 */

// ------------------------------------------------------------------ ruído determinístico (texturas iguais a cada carga)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function speckle(g, w, h, r, count, colors, size = [1, 2.5]) {
  for (let k = 0; k < count; k++) {
    g.fillStyle = colors[(r() * colors.length) | 0];
    const s = size[0] + r() * (size[1] - size[0]);
    g.fillRect(r() * w, r() * h, s, s);
  }
}

function cracks(g, w, h, r, n, color, width = 1.2) {
  g.strokeStyle = color, g.lineWidth = width, g.lineCap = 'round';
  for (let k = 0; k < n; k++) {
    let x = r() * w, y = r() * h, a = r() * Math.PI * 2;
    g.beginPath(), g.moveTo(x, y);
    const steps = 6 + r() * 14;
    for (let s = 0; s < steps; s++) {
      a += (r() - 0.5) * 1.1;
      x += Math.cos(a) * 9, y += Math.sin(a) * 9;
      g.lineTo(x, y);
    }
    g.stroke();
  }
}

// ------------------------------------------------------------------ texturas
const TEX = {
  asfaltoNovo: (g, w, h) => {
    const r = rng(11);
    g.fillStyle = '#474645', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 22000, ['#434241', '#4d4c4a', '#51504d', '#403f3e'], [1, 2]);
  },
  asfaltoGasto: (g, w, h) => {
    const r = rng(12);
    g.fillStyle = '#565450', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 24000, ['#504e4a', '#5d5b56', '#625f5a', '#4c4a47'], [1, 2.2]);
    for (let k = 0; k < 10; k++) {   // manchas de óleo e desgaste
      const x = r() * w, y = r() * h, rad = 12 + r() * 40, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(25,25,28,${0.08 + r() * 0.14})`), gr.addColorStop(1, 'rgba(25,25,28,0)');
      g.fillStyle = gr, g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    cracks(g, w, h, r, 4, 'rgba(26,25,24,.4)', 1.2);
  },
  paralelepipedo: (g, w, h) => {
    const r = rng(13);
    g.fillStyle = '#4a4640', g.fillRect(0, 0, w, h);      // rejunte (terra/areia escura)
    const rows = 16, cols = 9, ch = h / rows, cw = w / cols;
    for (let j = 0; j < rows; j++) {
      const shift = (j % 2) * cw * 0.5;
      for (let i = -1; i <= cols; i++) {
        const x = i * cw + shift + (r() - 0.5) * 3, y = j * ch + (r() - 0.5) * 2;
        const v = 92 + r() * 46, t = r() * 14;
        g.fillStyle = `rgb(${v + t},${v + t * 0.6},${v - 4})`;
        roundRect(g, x + 2, y + 2, cw - 4 + (r() - 0.5) * 3, ch - 4 + (r() - 0.5) * 2, 6);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,.07)', roundRect(g, x + 4, y + 3, cw - 10, ch * 0.35, 4), g.fill();
      }
    }
  },
  terra: (g, w, h) => {
    const r = rng(14);
    g.fillStyle = '#86674a', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 22000, ['#7a5c40', '#93724f', '#6f533a', '#a08060', '#5e4632'], [1, 3.5]);
    for (let k = 0; k < 40; k++) speckle(g, w, h, r, 1, ['#9a9188', '#b0a89c'], [3, 7]);   // pedriscos
  },
  concretoVia: (g, w, h) => {
    const r = rng(15);
    g.fillStyle = '#9d9b95', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 18000, ['#8f8d87', '#a9a7a1', '#b3b1ab', '#878580'], [1, 2.5]);
    g.fillStyle = 'rgba(60,58,55,.55)';
    g.fillRect(0, h / 2 - 1, w, 2);                      // junta transversal (placas de 4 m)
    g.fillRect(w / 2 - 1, 0, 2, h);                      // junta longitudinal
    cracks(g, w, h, r, 3, 'rgba(70,68,64,.4)');
  },
  // calçadas
  calcadaConcreto: (g, w, h) => {
    const r = rng(21);
    g.fillStyle = '#bcb8af', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 16000, ['#b0aca3', '#c6c2b9', '#a8a49b', '#cfcbc2'], [1, 2]);
    for (let k = 0; k < 6; k++) {
      const x = r() * w, y = r() * h, rad = 20 + r() * 50, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(90,85,75,.10)'), gr.addColorStop(1, 'rgba(90,85,75,0)');
      g.fillStyle = gr, g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    g.fillStyle = 'rgba(70,66,60,.45)';                   // juntas a cada 1 m (textura = 2 m)
    for (let k = 0; k < 2; k++) g.fillRect(k * w / 2, 0, 2, h), g.fillRect(0, k * h / 2, w, 2);
    cracks(g, w, h, r, 2, 'rgba(80,76,70,.35)');
  },
  bloquete: (g, w, h) => {
    const r = rng(22);
    g.fillStyle = '#6d625a', g.fillRect(0, 0, w, h);
    const bw = w / 8, bh = h / 16;                         // 20 x 10 cm (textura = 1,6 m)
    for (let j = 0; j < 16; j++)
      for (let i = -1; i < 9; i++) {
        const x = i * bw + (j % 2) * bw / 2, v = r();
        const c = v < 0.5 ? [150 + r() * 20, 112 + r() * 14, 100 + r() * 12] : [148 + r() * 16, 144 + r() * 16, 138 + r() * 16];
        g.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
        roundRect(g, x + 1.5, j * bh + 1.5, bw - 3, bh - 3, 3), g.fill();
      }
  },
  portuguesa: (g, w, h) => {
    const r = rng(23);
    // mosaico de pedrinhas claras com uma onda escura fina (textura = 4 m; duas ondas por repetição)
    g.fillStyle = '#7d786e', g.fillRect(0, 0, w, h);      // rejunte
    const cell = 5;
    for (let y = 0; y < h; y += cell)
      for (let x = 0; x < w; x += cell) {
        const u = x / w, wave = Math.sin(u * Math.PI * 4) * 0.07;
        const v = (((y / h + wave) % 0.5) + 0.5) % 0.5;
        const dark = v > 0.2 && v < 0.255;
        const t = r() * 24;
        g.fillStyle = dark ? `rgb(${40 + t},${40 + t},${42 + t})` : `rgb(${206 + t * 0.7},${201 + t * 0.7},${190 + t * 0.6})`;
        g.fillRect(x + r() * 1.2, y + r() * 1.2, cell - 1 - r() * 1.3, cell - 1 - r() * 1.3);
      }
  },
  meioFio: (g, w, h) => {
    const r = rng(24);
    g.fillStyle = '#d0cdc5', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 9000, ['#c4c1b9', '#dbd8d0', '#b8b5ad', '#a9a69e'], [1, 2.5]);
    g.fillStyle = 'rgba(60,58,54,.5)';
    for (let k = 0; k < 2; k++) g.fillRect(k * w / 2, 0, 2, h);   // juntas a cada 0,75 m
  },
  grama: (g, w, h) => {
    const r = rng(25);
    g.fillStyle = '#4f7a33', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 26000, ['#456d2b', '#5b8a3a', '#3f6427', '#68953f', '#567f35', '#7a9a48'], [1, 3]);
    for (let k = 0; k < 14; k++) {
      const x = r() * w, y = r() * h, rad = 16 + r() * 40, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(${r() < 0.5 ? '120,100,60' : '40,70,25'},.2)`), gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr, g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  },
  cascalho: (g, w, h) => {
    const r = rng(26);
    g.fillStyle = '#8b8174', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 24000, ['#7c7366', '#9a9083', '#a89f92', '#6d655a', '#b5ac9f'], [1, 3.5]);
  },
};

function roundRect(g, x, y, w, h, rad) {
  const rr = Math.max(0, Math.min(rad, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y), g.arcTo(x + w, y, x + w, y + h, rr), g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr), g.arcTo(x, y, x + w, y, rr), g.closePath();
}

// ------------------------------------------------------------------ shader: UV pelo mundo, desgaste, remendos
const HASH_GLSL = `
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;
/** Para os materiais das construções: a posição no mundo, um sorteio por célula e o ruído comum (vn: um valor de 0 a 1). */
const NOISE_GLSL = `
varying vec3 vWP;
${HASH_GLSL}${SURFACE_GLSL}
float vn(vec2 p) { return sRuido(p * 0.0625).g; }
`;

/** Remendos de asfalto: retângulos em ~parte das células de 7 m, com a emenda de piche em volta. */
const PATCH_GLSL = `
vec3 sRemendo(vec3 c, vec2 g, float parte) {
  vec2 pc = floor(g / 7.0); float pr = h21(pc);
  if (pr < 1.0 - parte) return c;
  vec2 f = fract(g / 7.0), m = vec2(h21(pc + 3.1), h21(pc + 7.7)) * 0.4 + 0.3, hs = vec2(0.1 + 0.2 * h21(pc + 1.3), 0.08 + 0.22 * h21(pc + 5.2));
  vec2 q = (abs(f - m) - hs) * 7.0;
  float d = max(q.x, q.y) + (nC.g - 0.5) * 0.12, w = max(fwidth(g.x), 0.012);
  c = mix(c, c * (pr > 1.0 - parte * 0.55 ? 0.66 : 1.2), 1.0 - smoothstep(-w, w, d));
  return mix(c, vec3(0.022), (1.0 - smoothstep(0.03, 0.03 + w * 1.5, abs(d))) * 0.55 * (1.0 - smoothstep(0.02, 0.09, w)));
}
`;

/** Tipos de piso do chão da cidade (número no shader do chão em camadas). */
const FLOOR = { grama: 0, brita: 1, calcada: 2, terra: 3, pedra: 4, asfalto: 5, concreto: 6, guia: 7 };
/** via: u de -1 a 1 (borda a borda) e v em metros ao longo; 0 onde o piso não é uma via. */
const FLOOR_GLSL = {
  0: 'c = sGrama(g);',
  // acostamento: a brita se desfaz no gramado
  1: 'c = sPoeira(c, 0.25) * (0.7 + 0.4 * nA.r) * (0.62 + 0.4 * nC.b + 0.36 * nC.g); c = mix(c, sGrama(g), smoothstep(0.86, 0.99, abs(via.x) + (nB.g - 0.5) * 0.16 + (nC.g - 0.5) * 0.09));',
  2: 'c = sPiso(c);',
  // estrada de terra: dois trilhos batidos, mato no meio e nas beiras
  3: `{ float a = abs(via.x), t = (a - 0.46) / 0.17, trilho = exp(-t * t) * step(0.001, a);
c = mix(c, sTerra() * 1.12, 0.6) * (0.84 + 0.32 * nB.r); c *= 1.0 + trilho * 0.16;
float mato = smoothstep(0.72, 1.0, a + (nB.g - 0.5) * 0.5 + (nC.g - 0.5) * 0.2);
mato = max(mato, step(0.001, a) * (1.0 - smoothstep(0.03, 0.17, a)) * smoothstep(0.42, 0.62, nB.g * 0.6 + nC.g * 0.4) * 0.75);
c = mix(c, sGrama(g), mato); }`,
  4: 'c = sPiso(c) * (0.9 + 0.2 * nC.g); c = mix(c, c * 0.72, smoothstep(0.4, 0.9, nA.a) * 0.4);',
  5: 'c = sRemendo(sAsfalto(c, g, VELHO), g, REMENDO); c = sTrilhos(c, via.x, via.y);',
  6: 'c = sPiso(c); c = sTrilhos(c, 0.0, via.y);',
  7: 'c = sPiso(c); c = sPoeira(c, 0.3 * smoothstep(0.5, 0.9, nB.a));',
};
const floorBody = (kind, patches, wear) => FLOOR_GLSL[FLOOR[kind]].replace('VELHO', wear.toFixed(2)).replace('REMENDO', patches.toFixed(3));

/**
 * @param o.world   escala (m por repetição) da UV calculada pela posição no mundo (0 = usa a UV da malha)
 * @param o.kind    tipo de piso (FLOOR): o desgaste que ele ganha
 * @param o.patches parte das células com remendo de asfalto
 * @param o.wear    idade do asfalto (0 a 1)
 */
function patchGround(mat, { world = 0, kind = 'calcada', patches = 0, wear = 0.5 } = {}) {
  mat.userData.ground = { world, kind };
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = 'varying vec3 vWP;\nvarying vec2 vVia;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vVia = uv;
      ${world ? `#ifdef USE_MAP
        vMapUv = vWP.xz / ${world.toFixed(3)};
      #endif` : ''}`);
    sh.fragmentShader = 'varying vec3 vWP;\nvarying vec2 vVia;\n' + HASH_GLSL + SURFACE_GLSL + PATCH_GLSL + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 g = vWP.xz, via = vVia; vec3 c = diffuseColor.rgb; sRuidos(g); ${floorBody(kind, patches, wear)} diffuseColor.rgb = c; }`);
  };
  mat.customProgramCacheKey = () => `ground-${world}-${kind}-${patches}-${wear}`;
  return mat;
}

/**
 * Cria os materiais do chão. `offsets` dá a prioridade de desenho (polygonOffset) quando superfícies
 * coplanares se sobrepõem: pinturas > sarjeta > asfaltos (o da via principal por cima) > acostamento.
 */
export function createGroundMaterials() {
  const tex = (name, size, repeat = 1) => {
    return sharedTexture(`chao-${name}-${repeat}`, () => createCanvasTexture(size, size, TEX[name], repeat, repeat));
  };
  const ground = (map, offset, opts = {}, extra = {}) => patchGround(new MeshStandardMaterial(Object.assign({
    map, roughness: 0.93, metalness: 0, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset,
  }, extra)), opts);
  const M = {
    // asfaltos por tipo de pavimento (PAV_NOVO, GASTO, PARALELEPÍPEDO, TERRA, CONCRETO)
    pav0: ground(tex('asfaltoNovo', 512), -6, { world: 7, kind: 'asfalto', patches: 0.05, wear: 0.25 }),
    pav1: ground(tex('asfaltoGasto', 512), -5, { world: 8, kind: 'asfalto', patches: 0.17, wear: 0.85 }),
    pav2: ground(tex('paralelepipedo', 512), -3, { kind: 'pedra' }, { roughness: 0.9 }),
    pav3: ground(tex('terra', 512), -2, { world: 9, kind: 'terra' }),
    pav4: ground(tex('concretoVia', 512), -4, { kind: 'concreto' }, { roughness: 0.92 }),
    shoulder: ground(tex('cascalho', 256), -1, { world: 5, kind: 'brita' }),
    // calçadas (UV alinhada ao meio-fio, em metros) e meio-fio
    piso0: ground(tex('calcadaConcreto', 512, 0.5), -2, {}, { vertexColors: true }),
    piso1: ground(tex('bloquete', 512, 1 / 1.6), -2, {}, { vertexColors: true, roughness: 0.92 }),
    piso2: ground(tex('portuguesa', 512, 0.25), -2, {}, { vertexColors: true, roughness: 0.86 }),
    curb: ground(tex('meioFio', 256), -7, { kind: 'guia' }, { vertexColors: true, roughness: 0.9 }),
    grama: ground(tex('grama', 16), -1, { world: 6, kind: 'grama' })   , // a cor vem toda do shader (sGrama)
    pracaPiso: ground(tex('portuguesa', 512), -3, { world: 4 }, { roughness: 0.86 }),
    pracaTerra: ground(tex('cascalho', 256), -2, { world: 3 }),
  };
  // UV das vias de paralelepípedo e concreto: (lateral, ao longo) em metros; a textura cobre 2 m e 8 m
  M.pav2.map.repeat.set(0.5, 0.5);
  M.pav4.map.repeat.set(1 / 8, 1 / 8);
  M.curb.map.repeat.set(1, 1);
  return M;
}

/**
 * Junta materiais do chão de mesma prioridade (mesmo polygonOffset) num só: as texturas viram camadas de uma
 * DataArrayTexture e cada vértice diz a sua camada (aLayer). Escala da UV (pelo mundo ou pela UV da malha),
 * desgaste e aspereza continuam por camada. Uma malha por região no lugar de várias.
 * @param M    materiais de createGroundMaterials()
 * @param keys chaves a juntar (todas com o mesmo polygonOffset)
 * @returns { material, layerOf: { chave: camada } }
 */
export function createGroundArrayMaterial(M, keys) {
  const S = 512, mats = [], layerOf = {};
  for (const k of keys) {
    const m = M[k];
    let i = mats.indexOf(m);
    if (i < 0) i = mats.push(m) - 1;
    layerOf[k] = i;
  }
  const N = mats.length, tex = sharedTexture('chao-camadas-' + keys.join('-'), () => groundLayers(mats, S));
  const first = mats[0];
  const mat = new MeshStandardMaterial({
    roughness: 1, metalness: 0, vertexColors: true,
    polygonOffset: true, polygonOffsetFactor: first.polygonOffsetFactor, polygonOffsetUnits: first.polygonOffsetUnits,
  });
  const uniforms = {
    uArr: { value: tex },
    uWorld: { value: mats.map(m => m.userData.ground.world) },
    uRep: { value: mats.map(m => m.map.repeat.clone()) },
    uNoise: { value: noiseTexture() },
    uRough: { value: mats.map(m => m.roughness) },
  };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `attribute float aLayer;
attribute vec2 uvL;
uniform float uWorld[${N}];
uniform vec2 uRep[${N}];
varying vec3 vWP;
varying vec2 vUvL;
varying vec2 vVia;
varying float vLayer;
` + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      int gL = int(aLayer + 0.5);
      vLayer = aLayer;
      vVia = uvL;
      vUvL = uWorld[gL] > 0.0 ? vWP.xz / uWorld[gL] : uvL * uRep[gL];`);
    sh.fragmentShader = `precision highp sampler2DArray;
uniform sampler2DArray uArr;
uniform float uRough[${N}];
varying vec3 vWP;
varying vec2 vUvL;
varying vec2 vVia;
varying float vLayer;
` + SURFACE_GLSL + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
      int gL = int(vLayer + 0.5);
      vec3 cT = texture(uArr, vec3(vUvL, float(gL))).rgb;
      {
        vec2 g = vWP.xz, via = vVia; vec3 c = diffuseColor.rgb * cT; sRuidos(g);
        ${mats.map((m, i) => `if (gL == ${i}) { ${floorBody(m.userData.ground.kind, 0, 0)} }`).join(' else ')}
        diffuseColor.rgb = c;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = uRough[gL];`);
  };
  mat.customProgramCacheKey = () => 'chao-camadas-' + mats.map(m => m.userData.ground.kind).join('-');
  return { material: mat, layerOf };
}

/** As texturas dos materiais do chão, uma por camada. */
function groundLayers(mats, S) {
  const N = mats.length, data = new Uint8Array(S * S * 4 * N), cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true });
  mats.forEach((m, i) => {
    g.clearRect(0, 0, S, S);
    g.drawImage(m.map.image, 0, 0, S, S);
    const px = g.getImageData(0, 0, S, S).data, row = S * 4;
    // a CanvasTexture sobe com flipY: inverte as linhas para a UV bater com a do material original
    for (let y = 0; y < S; y++) data.set(px.subarray((S - 1 - y) * row, (S - y) * row), (i * S + y) * row);
  });
  const tex = new DataArrayTexture(data, S, S, N);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Pinturas da via: um material com cor por vértice (faixas, zebras) e um com as palavras (PARE...). */
export function createMarkingMaterials() {
  const dash = sharedTexture('pintura-faixa', () => createCanvasTexture(16, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const r = rng(31);
    g.fillStyle = '#fff', g.fillRect(0, 0, w, h * 0.5);
    for (let k = 0; k < 120; k++) g.clearRect(r() * w, r() * h * 0.5, 1.5, 1.5);   // tinta gasta
  }));
  const paint = new MeshStandardMaterial({
    map: dash, vertexColors: true, alphaTest: 0.5, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9,
  });
  const words = sharedTexture('pintura-palavras', () => createCanvasTexture(512, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
    // cada palavra numa faixa de 128 x 128 (esticada no chão, como a pintura de verdade)
    ['PARE', 'ÔNIBUS', 'DEVAGAR', 'ESCOLA'].forEach((t, i) => {
      g.save(), g.translate(i * 128 + 64, 64), g.scale(1, 1);
      g.font = `bold ${t.length > 4 ? 22 : 40}px sans-serif`;
      g.fillText(t, 0, 0);
      g.restore();
    });
  }));
  words.wrapS = words.wrapT = 1001;   // ClampToEdgeWrapping
  const text = new MeshStandardMaterial({
    map: words, alphaTest: 0.5, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9,
  });
  // a tinta gasta mostra o asfalto
  for (const m of [paint, text]) surface(m, 'pintura');
  return { paint, text };
}

/** Poças de luz dos postes à noite (desenho aditivo no chão, sem luzes de verdade). */
/**
 * Decalque sobre um chão drapeado (mapa com relevo): a pintura e o asfalto embaixo dela são postos sobre o terreno
 * separadamente, com até ~3 cm de diferença entre si, e a pintura (8 mm acima) às vezes ficaria por baixo. Aqui
 * cada vértice é puxado `meters` em direção à câmera só na hora de desenhar: a posição, as sombras e a física
 * não mudam. Mapas planos não usam isto (a imagem fica idêntica).
 */
export function pullTowardCamera(material, meters) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (sh, renderer) => {
    previous?.call(material, sh, renderer);
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      mvPosition.xyz *= 1.0 - ${meters.toFixed(3)} / max(length(mvPosition.xyz), ${(meters * 4).toFixed(3)});
      gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => 'decal' + meters;
  material.needsUpdate = true;
  return material;
}

export function createLightPoolMaterial() {
  const t = sharedTexture('poca-de-luz', () => createCanvasTexture(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,220,168,0.62)'), gr.addColorStop(0.25, 'rgba(255,212,156,0.45)'), gr.addColorStop(0.6, 'rgba(255,200,138,0.15)'), gr.addColorStop(1, 'rgba(255,190,120,0)');
    g.fillStyle = gr, g.fillRect(0, 0, w, h);
  }));
  return lightPool(new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }));
}

export { rng, roundRect, patchGround, NOISE_GLSL };
export { CanvasTexture, SRGBColorSpace, RepeatWrapping, DoubleSide };
