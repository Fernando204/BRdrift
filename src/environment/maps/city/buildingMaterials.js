import { MeshStandardMaterial, CanvasTexture, SRGBColorSpace, ClampToEdgeWrapping } from 'three';
import { NOISE_GLSL } from './cityMaterials.js';
import { noiseTexture } from '../../surfaces.js';
import { CPU_CANVAS, sharedTexture } from '../../textures.js';

/**
 * Materiais das construções. Tudo é desenhado no shader a partir das medidas de cada instância (a escala
 * da matriz) e de um vec4 por instância (aFac): janelas com moldura, peitoril e recuo sombreado, portas,
 * vitrines de loja, pele de vidro, chapa de galpão, muros rebocados, blocos aparentes, portões, grades e
 * toldos. As janelas acendem à noite (uNight). A única textura é o ruído comum do jogo (surfaces.js): manchas, escorridos
 * de chuva e poeira, com a idade de cada construção.
 *
 * aFac = (estilo, altura do andar, parâmetro, semente). Estilos:
 *   0 casa (parâmetro = posição da porta em x local)   1 prédio residencial   2 escritório (pele de vidro)
 *   3 loja (parâmetro = altura do térreo)              4 galpão               5 muro rebocado
 *   6 blocos/tijolos aparentes                         7 portão de chapa      8 grade (gradil)
 *   9 toldo listrado
 */
export const FAC = { CASA: 0, PREDIO: 1, VIDRO: 2, LOJA: 3, GALPAO: 4, MURO: 5, BLOCO: 6, PORTAO: 7, GRADE: 8, TOLDO: 9, LISO: 10 };

const VERT_HEAD = `
attribute vec4 aFac;
varying vec4 vFac;
varying vec3 vLp;
varying vec3 vLn;
varying vec3 vSc;
varying vec3 vWP;
`;
const VERT_BODY = `
  vFac = aFac;
  vec3 sc = vec3(1.0);
  #ifdef USE_INSTANCING
    sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  #endif
  vSc = sc;
  vLp = position * sc;
  vLn = normal;
  vec4 wp4 = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp4 = instanceMatrix * wp4;
  #endif
  vWP = (modelMatrix * wp4).xyz;
`;

const FRAG_HEAD = NOISE_GLSL.replace('varying vec3 vWP;', '') + `
uniform float uNight;
varying vec4 vFac;
varying vec3 vLp;
varying vec3 vLn;
varying vec3 vSc;
varying vec3 vWP;
float gGlow = 0.0;
vec3 gGlowCol = vec3(1.0, 0.8, 0.52);   // cor da luz acesa (lâmpada quente, fluorescente, TV)
float gRough = 0.9;
/** Laje vista de cima: cimento e manta, com manchas de água seca e fuligem. */
vec3 sLaje(vec3 base) {
  vec4 a = sRuido(vWP.xz * 0.061 + 0.3), b = sRuido(vWP.xz * 0.43);
  vec3 c = mix(base, vec3(0.235, 0.226, 0.205), 0.72) * (0.76 + 0.42 * a.g) * (0.9 + 0.2 * b.b);
  return mix(c, c * vec3(0.55, 0.54, 0.5), smoothstep(0.55, 0.85, a.a * 0.7 + b.g * 0.3) * 0.65);
}
`;

/** Janela com moldura, peitoril e sombra do recuo. Devolve a cor e marca o vidro (para o brilho). */
const FACADE_GLSL = `
  vec3 base = diffuseColor.rgb;
  float style = floor(vFac.x + 0.5), fh = max(vFac.y, 2.4), seed = vFac.w;
  float H = vSc.y, y = vLp.y;
  bool side = abs(vLn.x) > 0.5, front = vLn.z < -0.5, top = vLn.y > 0.5;
  float W = side ? vSc.z : vSc.x;
  float fu = side ? vLp.z : vLp.x;
  vec3 col = base;
  // reboco: manchas suaves e sujeira junto ao chão
  float nz = sRuido(vWP.xz * 0.037 + vWP.y * 0.029).g;
  if (style == 10.0) {
    // liso (lajes, marquises, platibandas, guaritas): reboco pintado; por cima, manta e cimento com água empoçada
    if (top) col = sLaje(base);
    else col = sDesgaste(base, vWP, normalize(cross(dFdx(vWP), dFdy(vWP))), 1.0);
  } else if (top) {
    col = style == 4.0 ? base * 0.8 : sLaje(base);
  } else if (style >= 5.0) {
    if (style == 5.0) {           // muro rebocado com capa (pingadeira) clara
      col = base * (0.9 + 0.16 * nz);
      if (y > H - 0.1) col = mix(base, vec3(0.92), 0.55);
    } else if (style == 6.0) {    // blocos de concreto ou tijolo baiano aparentes
      float row = floor(y / 0.2), u2 = fu / 0.4 + mod(row, 2.0) * 0.5;
      float mortar = step(fract(y / 0.2), 0.08) + step(fract(u2), 0.04);
      col = base * (0.86 + 0.2 * h21(vec2(floor(u2), row) + seed)) ;
      col = mix(col, vec3(0.62, 0.6, 0.56), clamp(mortar, 0.0, 1.0) * 0.8);
    } else if (style == 7.0) {    // portão de chapa: frisos verticais e moldura
      float f = fract(fu / 0.11);
      col = base * (0.78 + 0.3 * smoothstep(0.1, 0.5, f) * (1.0 - smoothstep(0.5, 0.9, f)));
      if (y < 0.06 || y > H - 0.06 || abs(abs(fu) - W * 0.5) < 0.05) col = base * 0.6;
      gRough = 0.5;
    } else if (style == 8.0) {    // gradil: barras verticais (o resto some)
      float f = fract(fu / 0.13);
      bool bar = f < 0.18 || y < 0.05 || y > H - 0.05 || abs(y - H * 0.5) < 0.02;
      if (!bar) discard;
      col = base * 0.8;
      gRough = 0.45;
    } else {                      // toldo listrado
      col = step(0.5, fract(fu / 0.55)) > 0.5 ? base : vec3(0.95, 0.94, 0.9);
      col *= 0.92 + 0.08 * nz;
    }
  } else {
    col = base * (0.9 + 0.16 * nz);
    float groundH = style == 3.0 ? max(vFac.z, 3.0) : style == 4.0 ? 0.0 : 0.0;
    float yy = y - groundH;
    float floorI = floor(yy / fh), fy = yy - floorI * fh;
    float nFloors = floor((H - groundH) / fh + 0.05);
    if (style == 1.0 || style == 3.0) nFloors = floor((H - groundH - 0.6) / fh + 0.05);   // platibanda no topo
    float spacing = style == 0.0 ? 2.8 : style == 2.0 ? 1.5 : 3.1;
    float cols = max(1.0, floor((W - 0.8) / spacing));
    float cw = (W - 0.8) / cols;
    float cu = (fu + W * 0.5 - 0.4) / cw, ci = floor(cu), cf = fract(cu) - 0.5;
    float wx = abs(cf) * cw;
    float ww = style == 0.0 ? min(cw * 0.5, 1.5) : min(cw * 0.56, 1.7);
    float y0 = 0.95, y1 = style == 0.0 ? 2.2 : 2.25;
    bool rowOk = yy >= 0.0 && floorI < nFloors && ci >= 0.0 && ci < cols;
    if (style == 2.0) {
      // pele de vidro: faixas de vidro por andar, peitoris opacos e montantes
      bool spandrel = fy < 0.85;
      float mull = step(fract(fu / 1.5 + 0.5), 0.04);
      if (yy >= 0.0 && floorI < nFloors) {
        vec3 glass = mix(base * 0.55, vec3(0.62, 0.72, 0.8), 0.25 + 0.35 * clamp(fy / fh, 0.0, 1.0));
        col = spandrel ? base * 0.42 : glass;
        if (!spandrel) {
          gRough = 0.12;
          gGlow = step(0.62, h21(vec2(ci, floorI) + seed)) * 0.45;
          gGlowCol = vec3(0.9, 0.95, 1.0);
        }
        col = mix(col, vec3(0.2, 0.21, 0.23), mull);
      } else col = base * 0.5;
    } else if (style == 4.0) {
      // galpão: chapa trapezoidal, faixa de telhas translúcidas no alto e portão grande na frente
      col = base * (0.84 + 0.16 * smoothstep(0.2, 0.8, fract(fu / 0.25)));
      if (y > H - 1.4 && y < H - 0.5 && !front) col = mix(col, vec3(0.86, 0.88, 0.8), 0.7);
      if (front && abs(fu) < min(3.0, W * 0.3) && y < min(5.0, H - 1.0)) {
        float f = fract(y / 0.12);
        col = vec3(0.55, 0.56, 0.57) * (0.8 + 0.2 * step(0.5, f));
        gRough = 0.5;
      }
    } else {
      bool win = rowOk && wx < ww * 0.5 && fy > y0 && fy < y1;
      bool frame = rowOk && wx < ww * 0.5 + 0.09 && fy > y0 - 0.12 && fy < y1 + 0.09;
      bool sill = rowOk && wx < ww * 0.5 + 0.16 && fy > y0 - 0.16 && fy < y0 - 0.06;
      if (frame) col = mix(base, vec3(0.95, 0.94, 0.92), 0.65);
      if (sill) col = vec3(0.88, 0.87, 0.84);
      if (rowOk && wx < ww * 0.5 + 0.16 && fy > y0 - 0.3 && fy < y0 - 0.16) col *= 0.82;   // sombra do peitoril
      if (win) {
        // ~40% das janelas acesas, cada uma com a sua luz: quente (lâmpada), branca (fluorescente) ou azulada (TV)
        float hl = h21(vec2(ci + seed * 3.1, floorI + (side ? 17.0 : 0.0) + (front ? 0.0 : 41.0)));
        float lit = step(0.6, hl) * (0.3 + 0.45 * fract(hl * 7.31));
        float kind = fract(hl * 13.7);
        gGlowCol = kind < 0.55 ? vec3(1.0, 0.78, 0.5) : kind < 0.85 ? vec3(0.95, 0.96, 0.9) : vec3(0.55, 0.68, 1.0);
        // vidro escuro refletindo o céu; o alto da janela fica na sombra da verga (profundidade)
        float t = (fy - y0) / (y1 - y0);
        vec3 glass = mix(vec3(0.1, 0.12, 0.15), vec3(0.42, 0.5, 0.58), 0.25 + 0.45 * t);
        glass *= 1.0 - 0.45 * smoothstep(0.82, 1.0, t) - 0.3 * smoothstep(ww * 0.5 - 0.1, ww * 0.5, wx);
        if (style == 0.0 && h21(vec2(ci, seed)) > 0.5) {     // grade de ferro na janela da casa
          if (fract((fu - (ci + 0.5) * cw + W * 0.5 - 0.4) / 0.14) < 0.16) glass = base * 0.35;
        }
        float hc = fract(hl * 5.3), alto = 0.25 + 0.6 * fract(hl * 23.1);
        if (hc < 0.34) glass = mix(glass, vec3(0.5, 0.47, 0.42) * (0.75 + 0.25 * sin(fu * 46.0)), smoothstep(ww * alto * 0.42, ww * alto * 0.42 + 0.03, wx) * 0.6);   // cortina aberta
        else if (hc < 0.56 && t > 1.0 - alto) { glass = vec3(0.6, 0.59, 0.55) * (0.78 + 0.22 * step(0.35, fract(fy / 0.07))); lit *= 0.25; }                       // persiana meio baixada
        if (abs(cf * cw) < 0.03 || abs(fy - (y0 + y1) * 0.5) < 0.025) glass = vec3(0.72);    // caixilho
        col = glass;
        gRough = 0.2;
        gGlow = lit;
      }
      // porta (casa e prédio: no térreo, na frente)
      if (front && (style == 0.0 || style == 1.0)) {
        float dx = abs(fu - (style == 0.0 ? vFac.z : 0.0)), dw = style == 0.0 ? 0.5 : 1.0;
        if (y < 2.15 && dx < dw) {
          col = style == 0.0 ? vec3(0.42, 0.27, 0.16) * (0.85 + 0.15 * step(0.5, fract(y / 0.5))) : vec3(0.3, 0.33, 0.36);
          if (dx > dw - 0.06 || y > 2.09) col = vec3(0.9);
          gRough = 0.6;
          if (style == 1.0 && dx < dw - 0.1 && y > 0.1) { col = vec3(0.16, 0.2, 0.24); gGlow = 0.6; gRough = 0.15; }
        }
      }
      // térreo da loja: vitrines entre pilares; algumas com porta de aço meio aberta
      if (style == 3.0 && y < groundH) {
        if (front) {
          float bays = max(1.0, floor(W / 4.2)), bw = W / bays;
          float bu = fract((fu + W * 0.5) / bw), bx = abs(bu - 0.5) * bw;
          bool pillar = bx > bw * 0.5 - 0.22;
          if (pillar || y < 0.3) col = base * 0.8;
          else if (y > groundH - 0.45) col = base * 0.95;
          else {
            float bayI = floor((fu + W * 0.5) / bw);
            bool shutter = h21(vec2(bayI, seed)) < 0.3;
            float shutY = groundH - 0.45 - (h21(vec2(seed, bayI)) * 1.2 + 0.3);
            if (shutter && y > shutY) {
              col = vec3(0.6, 0.61, 0.6) * (0.82 + 0.18 * step(0.5, fract(y / 0.1)));
              gRough = 0.5;
            } else {
              // vitrine: vidro escuro com o interior aparecendo (prateleiras coloridas, balcão) e reflexo no alto
              float t = (y - 0.3) / (groundH - 0.75);
              vec3 inner = vec3(0.075, 0.08, 0.085);
              // prateleiras ao fundo: faixas escuras com produtos em tons apagados (variam por loja)
              float row = floor(y / 0.45), shelf = step(0.6, fract(y / 0.45)) * step(0.45, y) * step(y, 2.0);
              float item = h21(vec2(floor(fu * 6.0) + bayI * 13.0, row));
              vec3 goods = mix(vec3(0.35), vec3(h21(vec2(bayI, 1.0)), h21(vec2(bayI, 2.0)), h21(vec2(bayI, 3.0))), 0.45) * (0.25 + 0.3 * item);
              inner = mix(inner, goods, shelf * 0.8);
              // reflexo do céu e da rua: mais forte no alto do vidro
              float refl = smoothstep(0.35, 1.0, t) * 0.6 + 0.12;
              col = mix(inner, vec3(0.55, 0.6, 0.66), refl);
              bool bar = abs(bx - bw * 0.25) < 0.035 || abs(y - 2.3) < 0.03;
              if (bar) col = vec3(0.78);   // caixilhos
              gRough = 0.12;
              // loja aberta à noite: luz fluorescente no fundo, prateleiras aparecendo e bandeira (acima de 2,3 m) mais apagada
              gGlow = bar ? 0.0 : 0.6;
              gGlowCol = vec3(0.92, 0.95, 1.0) * (0.3 + 0.45 * step(y, 2.3)) + goods * shelf * 1.6;
            }
          }
        } else col = base * (0.85 + 0.1 * nz);
      }
    }
    // o tempo na parede: manchas, escorridos de chuva a partir do alto, respingo de barro no pé; cada construção com a sua idade
    if (gRough > 0.4) {
      vec2 wq = vec2(fu + seed * 41.0 + (side ? 13.0 : 0.0), y);
      float velho = 0.3 + 0.7 * fract(seed * 7.31 + 0.17), m2 = sRuido(wq * 0.37 + 0.2).g;
      col *= (0.89 + 0.22 * sRuido(wq * 0.043).r) * (0.93 + 0.14 * m2) * (0.94 + 0.12 * sRuido(wq * 1.9).b);
      float esc = smoothstep(0.48, 0.9, sRuido(vec2(wq.x * 0.41, y * 0.021 + seed)).g) * (0.25 + 0.75 * smoothstep(H - 4.0, H, y));
      col = mix(col, col * vec3(0.52, 0.5, 0.46), esc * velho * 0.7);
      col = mix(col, vec3(0.21, 0.175, 0.13), (1.0 - smoothstep(0.0, 0.8, y + (m2 - 0.5) * 0.7)) * 0.42 * velho);
      if (style == 0.0) col *= mix(0.74, 1.0, smoothstep(0.0, 0.4, H - y));     // sombra do beiral
    }
    col *= mix(0.78, 1.0, smoothstep(0.0, 0.5, y));                             // encontro com o chão
  }
  diffuseColor.rgb = col;
`;

export function createFacadeMaterial(nightUniform) {
  const mat = new MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNight = nightUniform;
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FACADE_GLSL)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = gRough;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += gGlow * uNight * gGlowCol * 0.4;   // o ACES do renderer já clareia bastante`);
  };
  mat.customProgramCacheKey = () => 'fachada-v2';
  return mat;
}

/** Telhados: cerâmica (fileiras e capas), fibrocimento ou chapa (ondas), com manchas de tempo. aFac.x = tipo. */
export function createRoofMaterial() {
  const mat = new MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNight = { value: 0 };
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 base = diffuseColor.rgb;
        vec3 wn = normalize(cross(dFdx(vWP), dFdy(vWP)));
        if (wn.y < -0.2) diffuseColor.rgb = vec3(0.86, 0.84, 0.8);          // beiral (por baixo)
        else {
          vec2 tg = normalize(vec2(-wn.z, wn.x) + 1e-5);
          float along = dot(vWP.xz, tg), kind = floor(vFac.x + 0.5);
          vec4 n1 = sRuido(vWP.xz * 0.047 + vFac.w), n2 = sRuido(vWP.xz * 0.31);
          float n = n1.g * 0.55 + n2.g * 0.45;
          vec3 c = base;
          if (kind == 0.0) {        // telha cerâmica
            float row = floor(vWP.y / 0.19), f = fract(vWP.y / 0.19);
            float tile = fract(along / 0.24 + mod(row, 2.0) * 0.5);
            c *= 0.82 + 0.22 * smoothstep(0.0, 0.7, f) + 0.1 * (h21(vec2(floor(along / 0.24), row)) - 0.5);
            c *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.12, tile)) * (1.0 - smoothstep(0.88, 1.0, tile));
          } else {                  // fibrocimento / chapa ondulada
            c *= 0.82 + 0.18 * (0.5 + 0.5 * sin(along * 6.2832 / (kind == 1.0 ? 0.18 : 0.1)));
          }
          c *= (0.72 + 0.44 * n) * (0.9 + 0.2 * n1.r);
          c = mix(c, vec3(0.055, 0.056, 0.042), smoothstep(0.6, 0.95, n2.a * 0.7 + n1.g * 0.3) * 0.5);   // limo escuro
          if (kind > 0.0) c = mix(c, vec3(0.2, 0.09, 0.045), smoothstep(0.66, 0.95, n1.a) * 0.4);           // ferrugem
          diffuseColor.rgb = c;
        }
      }`);
  };
  mat.customProgramCacheKey = () => 'telhado-v2';
  return mat;
}

/** Peças lisas (lajes, marquises, sacadas, caixas): cor por instância com manchas leves. */
export function createPlainMaterial(extra = {}) {
  const mat = new MeshStandardMaterial(Object.assign({ roughness: 0.88, metalness: 0 }, extra));
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 wq = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wq = instanceMatrix * wq;
      #endif
      vWP = (modelMatrix * wq).xyz;`);
    sh.fragmentShader = NOISE_GLSL + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 gN = normalize(cross(dFdx(vWP), dFdy(vWP)));
        diffuseColor.rgb = sDesgaste(diffuseColor.rgb, vWP, gN, 1.0);
        if (gN.y > 0.6) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.235, 0.226, 0.205) * (0.72 + 0.5 * sRuido(vWP.xz * 0.061 + 0.3).g), 0.6);
      }`);
  };
  mat.customProgramCacheKey = () => 'liso-v2';
  return mat;
}

// ------------------------------------------------------------------ letreiros
/** Nomes genéricos de comércio de bairro (nenhuma marca real). */
export const SIGNS = [
  ['PADARIA', '#8b4a1c', '#ffe9b0'], ['FARMÁCIA', '#1f7a3e', '#ffffff'], ['MERCEARIA', '#c0392b', '#fff3c4'],
  ['AÇOUGUE', '#9e1b1b', '#ffffff'], ['BAR E LANCHES', '#1d3d6b', '#ffd23f'], ['SALÃO DE BELEZA', '#b0418f', '#ffffff'],
  ['PET SHOP', '#2a8fbd', '#ffffff'], ['AUTO PEÇAS', '#1b1b1b', '#ffcc00'], ['LANCHONETE', '#e2711d', '#ffffff'],
  ['PIZZARIA', '#2e7d32', '#fff8e1'], ['ÓTICA', '#283593', '#ffffff'], ['PAPELARIA', '#00897b', '#ffffff'],
  ['MAT. DE CONSTRUÇÃO', '#f9a825', '#1b1b1b'], ['ACADEMIA', '#212121', '#ff5252'], ['BORRACHARIA', '#424242', '#ffeb3b'],
  ['MODAS', '#ad1457', '#ffffff'], ['SORVETERIA', '#4fc3f7', '#ffffff'], ['HORTIFRÚTI', '#558b2f', '#ffffff'],
  ['CHAVEIRO', '#5d4037', '#ffe082'], ['LAVA RÁPIDO', '#0277bd', '#ffffff'], ['LOTÉRICA', '#1565c0', '#ffeb3b'],
  ['AGROPECUÁRIA', '#33691e', '#ffffff'], ['ELETRÔNICA', '#37474f', '#80deea'], ['CALÇADOS', '#6d4c41', '#ffffff'],
  ['FLORICULTURA', '#7cb342', '#ffffff'], ['DOCERIA', '#f48fb1', '#4a148c'], ['RESTAURANTE', '#8d1c1c', '#ffe0b2'],
  ['SUPERMERCADO', '#d32f2f', '#ffffff'], ['ESTACIONAMENTO', '#0d47a1', '#ffffff'], ['VENDE-SE', '#ffffff', '#c62828'],
  ['IMOBILIÁRIA', '#004d40', '#ffffff'], ['ATACADO', '#ff6f00', '#ffffff'],
  // distrito automotivo, indústria e logística (Itaverá)
  ['CONCESSIONÁRIA', '#23272b', '#ffffff'], ['AUTO CENTER', '#c8102e', '#ffffff'], ['MECÂNICA GERAL', '#0b4f8a', '#ffffff'],
  ['FUNILARIA E PINTURA', '#f2a900', '#1b1b1b'], ['PNEUS E RODAS', '#1b1b1b', '#ffcc00'], ['SEMINOVOS', '#1f7a4d', '#ffffff'],
  ['MULTIMARCAS', '#e2571e', '#ffffff'], ['LOGÍSTICA', '#1f5f8b', '#ffffff'], ['TRANSPORTADORA', '#8c2f39', '#ffffff'],
  ['CENTRO DE DISTRIBUIÇÃO', '#2f7a55', '#ffffff'], ['METALÚRGICA', '#3b4a54', '#ffffff'], ['MARMORARIA', '#5b4a42', '#f5e9d5'],
  ['LANÇAMENTO', '#f7f3ea', '#0b4f8a'],
];
export const SIGN_SUPER = 27, SIGN_PARKING = 28, SIGN_SALE = 29, SIGN_WHOLESALE = 31;

/** Atlas 4 x 16 dos letreiros e o material (só a face da frente usa o atlas; acende à noite). */
function signAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024, canvas.height = 2048;
  const g = canvas.getContext('2d', CPU_CANVAS);
  SIGNS.forEach(([text, bg, fg], i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 128;
    g.fillStyle = bg, g.fillRect(x, y, 256, 128);
    g.fillStyle = 'rgba(255,255,255,.12)', g.fillRect(x, y, 256, 10);
    g.strokeStyle = fg, g.lineWidth = 5, g.strokeRect(x + 7, y + 7, 242, 114);
    g.fillStyle = fg, g.textAlign = 'center', g.textBaseline = 'middle';
    let size = 56;
    do g.font = `bold ${size}px sans-serif`; while (g.measureText(text).width > 224 && --size > 18);
    g.fillText(text, x + 128, y + 66);
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function createSignMaterial(nightUniform) {
  const tex = sharedTexture('letreiros', signAtlas);
  const mat = new MeshStandardMaterial({ roughness: 0.55, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0 });
  mat.userData.atlas = tex;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNight = nightUniform;
    sh.uniforms.uAtlas = { value: tex };
    sh.vertexShader = 'attribute vec4 aFac;\nvarying vec4 vFac;\nvarying vec3 vLpS;\nvarying vec3 vLnS;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      vFac = aFac; vLpS = position; vLnS = normal;`);
    sh.fragmentShader = 'uniform sampler2D uAtlas;\nuniform float uNight;\nvarying vec4 vFac;\nvarying vec3 vLpS;\nvarying vec3 vLnS;\nfloat gSign = 0.0;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vLnS.z < -0.5) {
          float cell = floor(vFac.x + 0.5);
          vec2 uv = vec2(0.5 - vLpS.x, vLpS.y);       // a frente olha para -z: o texto fica da esquerda para a direita
          uv = clamp(uv, 0.01, 0.99);
          vec2 a = vec2((mod(cell, 4.0) + uv.x) / 4.0, 1.0 - (floor(cell / 4.0) + 1.0 - uv.y) / 16.0);
          diffuseColor.rgb = texture2D(uAtlas, a).rgb;
          gSign = 1.0;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance = gSign * uNight * diffuseColor.rgb * 0.9;`);
  };
  mat.customProgramCacheKey = () => 'letreiro-v2';
  return mat;
}
