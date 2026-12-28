import { Vector2, DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, LinearMipmapLinearFilter, Color } from 'three';
import { cityLight } from './CityLight.js';

/**
 * Pintura de um modelo sem material de pintura próprio (o caminhão: a cor da cabine vem da textura). A máscara marca os
 * pixels da textura com a cor de fábrica (faixa de matiz, saturação e brilho de config.paintMask); o shader troca só
 * esses pixels pela cor escolhida, mantendo o sombreado da textura (brilho do pixel / brilho médio da pintura).
 * A máscara é calculada uma vez por imagem e compartilhada por todos os carros iguais.
 */
const cache = new WeakMap();
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * { texture, ref, original } ou null (imagem indisponível). spec: { hue: [h0, h1] (graus), minSat, minVal } ou, para pintura
 * preta, { dark: brilho máximo }.
 */
export function paintMaskFor(map, spec) {
  const image = map?.image;
  if (!image || typeof document === 'undefined') return null;
  if (cache.has(image)) return cache.get(image);
  const w = image.width, h = image.height, canvas = document.createElement('canvas');
  canvas.width = w, canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  const px = g.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4);
  const [h0, h1] = spec.hue || [], feather = 12;
  let n = 0, sv = 0, sr = 0, sg = 0, sb = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255, max = Math.max(r, gg, b), min = Math.min(r, gg, b), d = max - min;
    let m = 0;
    if (spec.dark) m = 1 - smooth(spec.dark, spec.dark + 0.2, max);
    else if (d > 1e-3) {
      let hue = max === r ? ((gg - b) / d) % 6 : max === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
      hue = (hue * 60 + 360) % 360;
      m = smooth(h0 - feather, h0, hue) * (1 - smooth(h1, h1 + feather, hue)) * smooth(spec.minSat - 0.1, spec.minSat + 0.05, d / max) * smooth(spec.minVal - 0.08, spec.minVal + 0.05, max);
    }
    const v = Math.round(m * 255);
    out[i] = out[i + 1] = out[i + 2] = v, out[i + 3] = 255;
    if (m > 0.9) n++, sv += toLinear(max), sr += px[i], sg += px[i + 1], sb += px[i + 2];
  }
  const texture = new DataTexture(out, w, h, RGBAFormat, UnsignedByteType);
  texture.flipY = map.flipY, texture.wrapS = map.wrapS, texture.wrapT = map.wrapT;
  texture.magFilter = LinearFilter, texture.minFilter = LinearMipmapLinearFilter, texture.generateMipmaps = true;
  texture.needsUpdate = true;
  const original = n ? '#' + new Color().setRGB(sr / n / 255, sg / n / 255, sb / n / 255, 'srgb').getHexString() : '#ffffff';
  const result = { texture, ref: n ? sv / n : 1, original };
  cache.set(image, result);
  return result;
}

/** Liga a máscara num material com textura: uniforms compartilhados (cor, ligada) entre os materiais do mesmo carro. */
export function applyPaintMask(material, mask, uniforms) {
  material.onBeforeCompile = shader => {
    cityLight(shader);
    shader.uniforms.uPaint = uniforms.color;
    shader.uniforms.uPaintOn = uniforms.on;
    shader.uniforms.uPaintFinish = uniforms.finish;
    shader.uniforms.uPaintMask = { value: mask.texture };
    shader.uniforms.uPaintRef = { value: mask.ref };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPaint;\nuniform float uPaintOn;\nuniform vec2 uPaintFinish;\nfloat paintedPart = 0.0;\nuniform sampler2D uPaintMask;\nuniform float uPaintRef;')
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
  {
    paintedPart = texture2D(uPaintMask, vMapUv).r;
    float pm = paintedPart * uPaintOn;
    if (pm > 0.002) {
      float lum = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) / uPaintRef;
      diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * lum, pm);
    }
  }
#endif`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  if (uPaintFinish.y > 0.0) metalnessFactor = mix(metalnessFactor, uPaintFinish.x, paintedPart), roughnessFactor = mix(roughnessFactor, uPaintFinish.y, paintedPart);`);
  };
  material.customProgramCacheKey = () => 'paintMask';
  material.needsUpdate = true;
}

/**
 * Lataria de moto com a cor na textura: onde a máscara marca, valem a cor, o brilho e o verniz do material, como numa pintura
 * lisa (todos os tipos de Finishes.js servem); fora dela (logotipos, parafusos, cromados), a textura.
 */
export function maskedPaint(material, mask) {
  material.userData.maskedPaint = true;            // de longe, a cor é a da pintura (CarBake.js)
  material.onBeforeCompile = shader => {
    cityLight(shader, true);
    shader.uniforms.uPaintMask = { value: mask.texture };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uPaintMask;\nfloat paintedPart = 0.0;')
      .replace('#include <map_fragment>', 'paintedPart = texture2D(uPaintMask, vMapUv).r;\ndiffuseColor.rgb = mix(texture2D(map, vMapUv).rgb, diffuse, paintedPart);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n#ifdef USE_ROUGHNESSMAP\nroughnessFactor = mix(texelRoughness.g, roughness, paintedPart);\n#endif')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#ifdef USE_METALNESSMAP\nmetalnessFactor = mix(texelMetalness.b, metalness, paintedPart);\n#endif');
  };
  material.customProgramCacheKey = () => 'maskedPaint';
  material.needsUpdate = true;
}

/** Cor da pintura por máscara: set() atualiza o uniform e desliga a troca quando volta à cor original da textura. */
export class MaskPaintColor extends Color {
  constructor(original) {
    super(original);
    this.original = new Color(original).getHexString();
    this.uniforms = { color: { value: this }, on: { value: 0 }, finish: { value: new Vector2() } };
  }

  /** Acabamento ou tipo da pintura (Finishes.js: metalness, roughness), ou nada para o brilho da textura. */
  setFinish(finish) { this.uniforms.finish.value.set(finish?.metalness ?? 0, finish?.roughness ?? 0); }

  set(...args) {
    super.set(...args);
    if (this.uniforms) this.uniforms.on.value = this.getHexString() === this.original ? 0 : 1;
    return this;
  }
}
