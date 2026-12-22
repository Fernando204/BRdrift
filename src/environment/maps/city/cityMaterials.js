import {
  MeshStandardMaterial, MeshBasicMaterial, DoubleSide, AdditiveBlending, CanvasTexture, SRGBColorSpace, RepeatWrapping,
  DataArrayTexture, LinearFilter, LinearMipmapLinearFilter,
} from 'three';
import { createCanvasTexture } from '../../textures.js';

/**
 * Materiais do chão da cidade (asfaltos, calçadas, meio-fio, gramados, pinturas), todos com texturas
 * desenhadas em canvas e uma variação de cor em grande escala calculada no shader (pela posição no mundo),
 * que quebra a repetição das texturas sem custo de memória.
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
    g.fillStyle = '#34363b', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 26000, ['#2b2d31', '#3f4146', '#474a50', '#25272a', '#55575c']);
    cracks(g, w, h, r, 2, 'rgba(15,15,17,.35)');
  },
  asfaltoGasto: (g, w, h) => {
    const r = rng(12);
    g.fillStyle = '#4d4e51', g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 30000, ['#3e3f42', '#5b5c5f', '#666769', '#45464a', '#77787a', '#38393c'], [1, 3]);
    for (let k = 0; k < 10; k++) {   // manchas de óleo e desgaste
      const x = r() * w, y = r() * h, rad = 12 + r() * 40, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(25,25,28,${0.08 + r() * 0.14})`), gr.addColorStop(1, 'rgba(25,25,28,0)');
      g.fillStyle = gr, g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    cracks(g, w, h, r, 9, 'rgba(22,22,24,.55)', 1.4);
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

// ------------------------------------------------------------------ shader: UV pelo mundo, variação grande, remendos
const NOISE_GLSL = `
varying vec3 vWP;
uniform float uMacro;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * @param o.world   escala (m por repetição) da UV calculada pela posição no mundo (0 = usa a UV da malha)
 * @param o.macro   intensidade da variação de cor em grande escala
 * @param o.patches remendos de asfalto (0 = nenhum)
 */
function patchGround(mat, { world = 0, macro = 0.12, patches = 0 } = {}) {
  mat.userData.ground = { world, macro, patches };
  mat.onBeforeCompile = sh => {
    sh.uniforms.uMacro = { value: macro };
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      ${world ? `#ifdef USE_MAP
        vMapUv = vWP.xz / ${world.toFixed(3)};
      #endif` : ''}`);
    sh.fragmentShader = NOISE_GLSL + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float mN = vn(vWP.xz * 0.043) * 0.62 + vn(vWP.xz * 0.21) * 0.38;
      diffuseColor.rgb *= 1.0 + uMacro * (mN - 0.5) * 2.0;
      ${patches ? `{
        vec2 pc = floor(vWP.xz / 7.0); float pr = h21(pc);
        if (pr > ${(1 - patches).toFixed(3)}) {
          vec2 f = fract(vWP.xz / 7.0), c = vec2(h21(pc + 3.1), h21(pc + 7.7)) * 0.4 + 0.3;
          vec2 hs = vec2(0.1 + 0.2 * h21(pc + 1.3), 0.08 + 0.22 * h21(pc + 5.2));
          vec2 q = abs(f - c) - hs;
          if (max(q.x, q.y) < 0.0) diffuseColor.rgb *= pr > ${(1 - patches * 0.45).toFixed(3)} ? 0.74 : 1.13;
        }
      }` : ''}`);
  };
  mat.customProgramCacheKey = () => `ground-${world}-${patches}`;
  return mat;
}

/**
 * Cria os materiais do chão. `offsets` dá a prioridade de desenho (polygonOffset) quando superfícies
 * coplanares se sobrepõem: pinturas > sarjeta > asfaltos (o da via principal por cima) > acostamento.
 */
export function createGroundMaterials() {
  const tex = (name, size, repeat = 1) => {
    const t = createCanvasTexture(size, size, TEX[name]);
    t.repeat.set(repeat, repeat);
    return t;
  };
  const ground = (map, offset, opts = {}, extra = {}) => patchGround(new MeshStandardMaterial(Object.assign({
    map, roughness: 0.93, metalness: 0, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset,
  }, extra)), opts);
  const M = {
    // asfaltos por tipo de pavimento (PAV_NOVO, GASTO, PARALELEPÍPEDO, TERRA, CONCRETO)
    pav0: ground(tex('asfaltoNovo', 512), -6, { world: 7, macro: 0.1, patches: 0.06 }),
    pav1: ground(tex('asfaltoGasto', 512), -5, { world: 8, macro: 0.16, patches: 0.2 }),
    pav2: ground(tex('paralelepipedo', 512), -3, { macro: 0.14 }, { roughness: 0.85 }),
    pav3: ground(tex('terra', 512), -2, { world: 9, macro: 0.2 }),
    pav4: ground(tex('concretoVia', 512), -4, { macro: 0.1 }, { roughness: 0.88 }),
    shoulder: ground(tex('cascalho', 256), -1, { world: 5, macro: 0.2 }),
    // calçadas (UV alinhada ao meio-fio, em metros) e meio-fio
    piso0: ground(tex('calcadaConcreto', 512, 0.5), -2, { macro: 0.08 }, { vertexColors: true }),
    piso1: ground(tex('bloquete', 512, 1 / 1.6), -2, { macro: 0.08 }, { vertexColors: true, roughness: 0.88 }),
    piso2: ground(tex('portuguesa', 512, 0.25), -2, { macro: 0.05 }, { vertexColors: true, roughness: 0.8 }),
    curb: ground(tex('meioFio', 256), -7, { macro: 0.07 }, { vertexColors: true, roughness: 0.9 }),
    grama: ground(tex('grama', 512), -1, { world: 6, macro: 0.18 }),
    pracaPiso: ground(tex('portuguesa', 512), -3, { world: 4, macro: 0.05 }, { roughness: 0.8 }),
    pracaTerra: ground(tex('cascalho', 256), -2, { world: 3, macro: 0.12 }),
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
 * variação de cor, remendos e aspereza continuam por camada. Uma malha por região no lugar de várias.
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
  const N = mats.length, data = new Uint8Array(S * S * 4 * N);
  const cv = document.createElement('canvas');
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
  const first = mats[0];
  const mat = new MeshStandardMaterial({
    roughness: 1, metalness: 0, vertexColors: true,
    polygonOffset: true, polygonOffsetFactor: first.polygonOffsetFactor, polygonOffsetUnits: first.polygonOffsetUnits,
  });
  const uniforms = {
    uArr: { value: tex },
    uWorld: { value: mats.map(m => m.userData.ground.world) },
    uRep: { value: mats.map(m => m.map.repeat.clone()) },
    uMacroL: { value: mats.map(m => m.userData.ground.macro) },
    uPatch: { value: mats.map(m => m.userData.ground.patches) },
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
varying float vLayer;
` + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      int gL = int(aLayer + 0.5);
      vLayer = aLayer;
      vUvL = uWorld[gL] > 0.0 ? vWP.xz / uWorld[gL] : uvL * uRep[gL];`);
    sh.fragmentShader = `precision highp sampler2DArray;
uniform sampler2DArray uArr;
uniform float uMacroL[${N}];
uniform float uPatch[${N}];
uniform float uRough[${N}];
varying vec2 vUvL;
varying float vLayer;
` + NOISE_GLSL.replace('uniform float uMacro;', '') + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
      int gL = int(vLayer + 0.5);
      diffuseColor *= texture(uArr, vec3(vUvL, float(gL)));
      float mN = vn(vWP.xz * 0.043) * 0.62 + vn(vWP.xz * 0.21) * 0.38;
      diffuseColor.rgb *= 1.0 + uMacroL[gL] * (mN - 0.5) * 2.0;
      float gP = uPatch[gL];
      if (gP > 0.0) {
        vec2 pc = floor(vWP.xz / 7.0); float pr = h21(pc);
        if (pr > 1.0 - gP) {
          vec2 f = fract(vWP.xz / 7.0), c = vec2(h21(pc + 3.1), h21(pc + 7.7)) * 0.4 + 0.3;
          vec2 hs = vec2(0.1 + 0.2 * h21(pc + 1.3), 0.08 + 0.22 * h21(pc + 5.2));
          vec2 q = abs(f - c) - hs;
          if (max(q.x, q.y) < 0.0) diffuseColor.rgb *= pr > 1.0 - gP * 0.45 ? 0.74 : 1.13;
        }
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = uRough[gL];`);
  };
  mat.customProgramCacheKey = () => 'chao-camadas-' + N;
  mat.addEventListener('dispose', () => tex.dispose());   // é um uniforme: disposeObject3D não a encontraria
  // as texturas originais não são mais usadas
  for (const m of mats) m.map.dispose();
  return { material: mat, layerOf };
}

/** Pinturas da via: um material com cor por vértice (faixas, zebras) e um com as palavras (PARE...). */
export function createMarkingMaterials() {
  const dash = createCanvasTexture(16, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const r = rng(31);
    g.fillStyle = '#fff', g.fillRect(0, 0, w, h * 0.5);
    for (let k = 0; k < 120; k++) g.clearRect(r() * w, r() * h * 0.5, 1.5, 1.5);   // tinta gasta
  });
  const paint = new MeshStandardMaterial({
    map: dash, vertexColors: true, alphaTest: 0.5, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9,
  });
  const words = createCanvasTexture(512, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
    // cada palavra numa faixa de 128 x 128 (esticada no chão, como a pintura de verdade)
    ['PARE', 'ÔNIBUS', 'DEVAGAR', 'ESCOLA'].forEach((t, i) => {
      g.save(), g.translate(i * 128 + 64, 64), g.scale(1, 1);
      g.font = `bold ${t.length > 4 ? 22 : 40}px sans-serif`;
      g.fillText(t, 0, 0);
      g.restore();
    });
  });
  words.wrapS = words.wrapT = 1001;   // ClampToEdgeWrapping
  const text = new MeshStandardMaterial({
    map: words, alphaTest: 0.5, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9,
  });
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
  const t = createCanvasTexture(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,214,150,0.9)'), gr.addColorStop(0.35, 'rgba(255,190,120,0.45)'), gr.addColorStop(1, 'rgba(255,170,90,0)');
    g.fillStyle = gr, g.fillRect(0, 0, w, h);
  });
  return new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.7, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 });
}

export { rng, roundRect, patchGround, NOISE_GLSL };
export { CanvasTexture, SRGBColorSpace, RepeatWrapping, DoubleSide };
