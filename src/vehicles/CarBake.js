import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Matrix3, Matrix4, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk, SRGBColorSpace, Vector2,
} from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { LOD_ERRORS, lodGeometry, lodsOf, shareVertices } from './GeometryLods.js';
import { cityLight, isPaint, isPlainShader } from './CityLight.js';
import { finish } from '../core/streaming/Pacer.js';
import { LENS_ORDER, lensDepthMaterial, lensTintMaterial } from './Lens.js';

/**
 * Versão fundida de um carro. Um modelo tem de 50 a 150 malhas, quase todas de cor lisa, uma para cada material: cor,
 * rugosidade, metal e verniz viram dados de cada vértice, e as malhas lisas viram uma só, com o mesmo resultado na tela.
 * As que têm textura são fundidas com as que usam as mesmas texturas. Cada peça que se mexe (carroceria, volante, rodas) é um "quadro" próprio.
 *
 * Cada quadro tem os níveis de erro 0,3, 0,7, 3 e 12 mm (a mesma malha com índices diferentes) e o carro tem mais um, de
 * longe (3 cm), com tudo numa malha só: rodas incluídas e texturas trocadas pela cor delas em cada vértice.
 */
const FAR = LOD_ERRORS.length - 1;   // o nível de longe; os anteriores são os de perto
const SHADOW_LEVEL = 3;              // 12 mm: menos de um texel do mapa de sombra
const MAX_LAMPS = 16;                // luzes por carro (farol, freio, ré, setas); a 0 é "sem luz própria"
const white = new Color(1, 1, 1);

/**
 * @param frames [{ node, skip: Set }]: o nó que se mexe e o que fica de fora dele (o primeiro é a carroceria)
 * @param first nível mais detalhado: 0 para o carro de quem joga (câmera de dentro), 1 para os outros
 * @returns { frames: [{ near, own, shadow, hide }], bakeFar(), lamps, dispose() } para mountBake; own são as malhas que continuam
 *   separadas (com textura) e hide as que a versão fundida substitui
 */
export function bakeCar(frames, first = 1) {
  return finish(bakeSteps(frames, first));
}

/** O mesmo, em etapas curtas (gerador): interrompido no meio (return()), solta o que já tinha criado. */
export function* bakeSteps(frames, first = 1) {
  const ctx = { first, lamps: [null], uniform: { value: Array.from({ length: MAX_LAMPS }, () => new Color(0)) }, materials: new Map(), geometries: [] };
  const lists = frames.map(gather);
  const dispose = () => {
    for (const g of ctx.geometries) g.dispose();
    for (const m of ctx.materials.values()) m.dispose();
    ctx.geometries.length = 0;
  };
  const baked = [];
  let whole = false;
  try {
    for (const items of lists) baked.push(yield* bakeFrame(items, ctx));
    whole = true;
  } finally {
    if (!whole) dispose();
  }
  const out = {
    frames: baked,
    far: null,
    first, lamps: ctx.lamps, lampUniform: ctx.uniform, dispose,
  };
  out.farSteps = function* () {
    const far = out.far || (yield* bakeFar(frames, lists, ctx));
    return (out.far ||= far);
  };
  out.bakeFar = () => out.far || finish(out.farSteps());
  return out;
}

const originals = new WeakMap();   // malha -> geometria completa (a que está nela pode ser a de um nível)
export function fullGeometry(mesh) {
  if (!originals.has(mesh)) originals.set(mesh, mesh.geometry);
  return originals.get(mesh);
}

/** Malhas visíveis de um quadro, com a matriz delas até o nó. */
export function gather({ node, skip }) {
  const items = [], inverse = new Matrix4().copy(node.matrixWorld).invert();
  const visit = o => {
    if (skip?.has(o) || o.userData.isCharacter || o.userData.dynamic || o.userData.baked || (o !== node && !o.visible)) return;
    if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material) && o.material.visible) {
      items.push({ mesh: o, geometry: fullGeometry(o), material: o.material, matrix: new Matrix4().multiplyMatrices(inverse, o.matrixWorld) });
    }
    for (const child of o.children) visit(child);
  };
  visit(node);
  return items;
}

// ------------------------------------------------------------------ que material cabe em qual grupo

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'];      // continuam no material fundido
const OTHER_MAPS = ['emissiveMap', 'alphaMap', 'bumpMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'specularColorMap',
  'specularIntensityMap', 'transmissionMap', 'lightMap', 'displacementMap', 'envMap'];
const isTextured = m => MAPS.some(k => m[k]);

/** O material fundido reproduz este igual (sem shader próprio nem efeitos especiais). */
function canBake(m) {
  if (!m.isMeshStandardMaterial || m.flatShading || m.vertexColors || m.wireframe) return false;
  if (!isPlainShader(m) || OTHER_MAPS.some(k => m[k]) || MAPS.some(k => m[k]?.channel)) return false;
  return !(m.transmission > 0 || m.iridescence > 0 || m.anisotropy > 0);
}

/** Reflexo diferente do padrão (índice de refração ou "specular" do modelo): vai em um dado a mais por vértice. */
const hasSpecular = m => !!m.isMeshPhysicalMaterial && (Math.abs(m.ior - 1.5) > 1e-3 || m.specularIntensity !== 1 || !m.specularColor.equals(white));

/** Luz própria do material (farol, freio, seta): lugar na lista de luzes do carro, 0 sem luz ou -1 se não cabe. */
function lampOf(m, ctx) {
  if (!m.emissive || (m.emissive.r === 0 && m.emissive.g === 0 && m.emissive.b === 0)) return 0;
  let i = ctx.lamps.indexOf(m);
  if (i < 0) i = ctx.lamps.length < MAX_LAMPS ? ctx.lamps.push(m) - 1 : -1;
  return i;
}

const STATE = ['side', 'shadowSide', 'transparent', 'blending', 'blendSrc', 'blendDst', 'blendEquation', 'depthWrite', 'depthTest', 'envMapIntensity',
  'toneMapped', 'fog', 'alphaTest', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'premultipliedAlpha'];

function surfaceMaterial(source, ctx, flat = false) {
  const coat = source.clearcoat > 0, sheen = source.sheen > 0, specular = hasSpecular(source), maps = flat ? [] : MAPS.filter(k => source[k]);
  const paint = isPaint(source);
  const key = [...STATE.map(k => source[k]), paint, specular, sheen && [source.sheen, source.sheenRoughness, source.sheenColor.getHex()], coat && source.clearcoatRoughness.toFixed(3), ...maps.map(k => k + source[k].uuid),
    maps.length && [source.normalScale.x, source.normalScale.y, source.normalMapType, source.aoMapIntensity]].join();
  if (ctx.materials.has(key)) return ctx.materials.get(key);
  const m = coat || sheen || specular ? new MeshPhysicalMaterial() : new MeshStandardMaterial();
  if (coat) m.clearcoat = 1, m.clearcoatRoughness = source.clearcoatRoughness;
  if (sheen) m.sheen = source.sheen, m.sheenRoughness = source.sheenRoughness, m.sheenColor.copy(source.sheenColor);
  if (specular) (m.defines ||= {}).CARRO_REFLEXO = '';
  for (const k of [...STATE, ...maps]) m[k] = source[k];
  if (maps.length) m.normalScale.copy(source.normalScale), m.normalMapType = source.normalMapType, m.aoMapIntensity = source.aoMapIntensity;
  Object.assign(m, { name: 'CarroFundido', vertexColors: true, roughness: 1, metalness: 1, forceSinglePass: true });
  const lamps = ctx.uniform;
  m.onBeforeCompile = shader => {
    cityLight(shader, paint);
    shader.uniforms.uLamps = lamps;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSurface;\nvarying vec4 vSurface;\n#ifdef CARRO_REFLEXO\nattribute vec4 aSpecular;\nvarying vec4 vSpecular;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface;\n#ifdef CARRO_REFLEXO\nvSpecular = aSpecular;\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vSurface;\n#ifdef CARRO_REFLEXO\nvarying vec4 vSpecular;\n#endif\nuniform vec3 uLamps[${MAX_LAMPS}];`)
      .replace('#include <roughnessmap_fragment>', ShaderChunk.roughnessmap_fragment.replace('= roughness;', '= vSurface.x;'))
      .replace('#include <metalnessmap_fragment>', ShaderChunk.metalnessmap_fragment.replace('= metalness;', '= vSurface.y;'))
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += uLamps[int(vSurface.w * 255.0 + 0.5)];')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = vSurface.z;\n#endif\n#ifdef CARRO_REFLEXO\n'
        + 'material.specularColor = mix(vSpecular.rgb, diffuseColor.rgb, metalnessFactor);\nmaterial.specularF90 = mix(vSpecular.a, 1.0, metalnessFactor);\n#endif');
  };
  m.customProgramCacheKey = () => 'carro-fundido';
  ctx.materials.set(key, m);
  return m;
}

const shared = (ctx, key, make) => {
  if (!ctx.materials.has(key)) ctx.materials.set(key, make());
  return ctx.materials.get(key);
};

// ------------------------------------------------------------------ montagem das malhas

function* bakeFrame(items, ctx) {
  const groups = new Map(), own = [], hide = [], casters = [];
  for (const item of items) {
    const { mesh, material } = item, lens = mesh.userData.lens;
    if (mesh.userData.lensLayer) { hide.push(mesh); continue; }        // camadas da lente: refeitas abaixo, com os níveis
    if (mesh.castShadow) casters.push(item);
    const lamp = item.geometry.attributes.normal && canBake(material) ? lampOf(material, ctx) : -1;
    if (lamp < 0) { own.push(item); continue; }
    const surface = surfaceMaterial(material, ctx, !!flatColor(item)), key = surface.uuid + mesh.renderOrder + mesh.receiveShadow;
    if (!groups.has(key)) groups.set(key, { surface, order: mesh.renderOrder, receive: mesh.receiveShadow, lens: !!lens, items: [] });
    groups.get(key).items.push(Object.assign(item, { lamp }));
    hide.push(mesh);
  }
  const near = [];
  for (const { surface, order, receive, lens, items: list } of groups.values()) {
    const levels = LOD_ERRORS.map((_, i) => i).slice(ctx.first, FAR), geometry = yield* surfaceGeometry(list, levels, ctx);
    if (!geometry) continue;
    near.push({ levels: geometry, material: surface, order, receive });
    if (!lens) continue;
    // lentes (ver Lens.js): profundidade e tinta com a mesma malha do brilho
    near.push({ levels: geometry, material: shared(ctx, 'lente-z', lensDepthMaterial), order: LENS_ORDER - 0.1, receive: false });
    const tint = new Float32Array(geometry[0].attributes.position.count * 3);
    for (const { from, to, mesh } of geometry.ranges) for (let i = from; i < to; i++) mesh.userData.lens.tint.toArray(tint, i * 3);
    const color = new BufferAttribute(tint, 3);
    near.push({
      levels: geometry.map(g => { const t = track(ctx, shareVertices(g, g.index)); t.setAttribute('color', color); t.setDrawRange(g.drawRange.start, g.drawRange.count); return t; }),
      material: shared(ctx, 'lente-tinta', () => lensTintMaterial(white, true)), order: LENS_ORDER, receive: false,
    });
  }
  return { near, own, hide, shadow: yield* shadowGeometry(casters, ctx) };
}

/** Uma geometria com os vértices usados no primeiro nível pedido e, por nível, o trecho do índice (drawRange). */
function* surfaceGeometry(items, levels, ctx, colorOf = null) {
  const parts = [];
  let vertices = 0;
  const totals = levels.map(() => 0);
  for (const item of items) {
    const lods = lodsOf(item.geometry), full = lods ? null : fullIndex(item.geometry), lists = levels.map(k => lods?.[k] || full);
    if (!lists[0].length) continue;
    const remap = new Int32Array(item.geometry.attributes.position.count).fill(-1), used = [];
    for (const i of lists[0]) if (remap[i] < 0) remap[i] = used.push(i) - 1;
    parts.push({ item, lists, remap, used, base: vertices });
    vertices += used.length;
    lists.forEach((l, k) => { totals[k] += l.length; });
    yield;
  }
  if (!vertices) return null;

  const position = new Float32Array(vertices * 3), normal = new Int16Array(vertices * 4), color = new Uint16Array(vertices * 4), surface = new Uint8Array(vertices * 4);
  const specular = items.some(i => i.opaque || hasSpecular(i.material)) ? new Uint16Array(vertices * 4) : null, f0 = [0, 0, 0, 0];
  const starts = totals.map((_, k) => totals.slice(0, k).reduce((a, b) => a + b, 0));
  const index = new (vertices < 65536 ? Uint16Array : Uint32Array)(totals.reduce((a, b) => a + b, 0)), cursor = starts.slice();
  const N = new Matrix3(), c = new Color(), ranges = [], uv = !colorOf && items.some(i => isTextured(i.material)) ? new Float32Array(vertices * 2) : null;
  for (const { item, lists, remap, used, base } of parts) {
    const { geometry, matrix, material: m, lamp } = item, { position: P, normal: Q, uv: T } = geometry.attributes;
    const e = matrix.elements, n = N.getNormalMatrix(matrix).elements, flip = matrix.determinant() < 0;
    const paint = colorOf?.(item) || flatColor(item), alpha = Math.round((m.transparent && !item.opaque ? m.opacity : 1) * 65535);
    const r = Math.round(m.roughness * 255), k = Math.round((item.shine ? 0 : m.metalness) * 255), coat = Math.round((m.clearcoat || 0) * 255);
    c.copy(paint?.color || m.color);
    if (specular) {   // reflexo de frente (rgb) e rasante (a), como em lights_physical_fragment
      const ior = m.ior ?? 1.5, k = ((ior - 1) / (ior + 1)) ** 2, s = (m.specularIntensity ?? 1) * (item.shine ?? 1), tint = m.specularColor || white;
      f0[0] = Math.min(k * tint.r, 1) * s * 65535, f0[1] = Math.min(k * tint.g, 1) * s * 65535, f0[2] = Math.min(k * tint.b, 1) * s * 65535, f0[3] = s * 65535;
      for (let v = base; v < base + used.length; v++) specular.set(f0, v * 4);
    }
    for (let j = 0; j < used.length; j++) {
      const i = used[j], v = base + j, x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = Q.getX(i), ny = Q.getY(i), nz = Q.getZ(i);
      position[v * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      position[v * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      position[v * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const ax = n[0] * nx + n[3] * ny + n[6] * nz, ay = n[1] * nx + n[4] * ny + n[7] * nz, az = n[2] * nx + n[5] * ny + n[8] * nz;
      const s = 32767 / (Math.hypot(ax, ay, az) || 1);
      normal[v * 4] = ax * s, normal[v * 4 + 1] = ay * s, normal[v * 4 + 2] = az * s;
      if (paint?.at) paint.at(i, c);
      if (uv && T) uv[v * 2] = T.getX(i), uv[v * 2 + 1] = T.getY(i);
      color[v * 4] = Math.min(1, c.r) * 65535, color[v * 4 + 1] = Math.min(1, c.g) * 65535, color[v * 4 + 2] = Math.min(1, c.b) * 65535, color[v * 4 + 3] = alpha;
      surface[v * 4] = r, surface[v * 4 + 1] = k, surface[v * 4 + 2] = coat, surface[v * 4 + 3] = lamp;
    }
    lists.forEach((list, level) => {
      let at = cursor[level];
      for (let j = 0; j < list.length; j += 3) {
        index[at++] = base + remap[list[j]];
        index[at++] = base + remap[list[j + (flip ? 2 : 1)]];
        index[at++] = base + remap[list[j + (flip ? 1 : 2)]];
      }
      cursor[level] = at;
    });
    ranges.push({ from: base, to: base + used.length, mesh: item.mesh });
    yield;
  }
  const first = track(ctx, new BufferGeometry()), indexAttribute = new BufferAttribute(index, 1);
  first.setAttribute('position', new BufferAttribute(position, 3));
  first.setAttribute('normal', new BufferAttribute(normal, 4, true));
  first.setAttribute('color', new BufferAttribute(color, 4, true));
  first.setAttribute('aSurface', new BufferAttribute(surface, 4, true));
  if (specular) first.setAttribute('aSpecular', new BufferAttribute(specular, 4, true));
  if (uv) first.setAttribute('uv', new BufferAttribute(uv, 2));
  first.setIndex(indexAttribute);
  const out = levels.map((_, k) => {
    const g = k ? track(ctx, shareVertices(first, indexAttribute)) : first;
    g.setDrawRange(starts[k], totals[k]);
    return g;
  });
  out.ranges = ranges;
  return out;
}

/** Só as posições, no nível da sombra: uma chamada de desenho por quadro na passada de sombra. */
function* shadowGeometry(items, ctx) {
  const pos = [], index = [];
  for (const { geometry, matrix } of items) {
    const P = geometry.attributes.position, list = lodsOf(geometry)?.[SHADOW_LEVEL] || fullIndex(geometry), remap = new Map(), e = matrix.elements;
    for (const i of list) {
      let v = remap.get(i);
      if (v === undefined) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        remap.set(i, v = pos.length / 3);
        pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      }
      index.push(v);
    }
    yield;
  }
  if (!index.length) return null;
  const g = track(ctx, new BufferGeometry());
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

const INSIDE = new Color(0.012, 0.012, 0.013);   // o interior escuro atrás dos vidros

/**
 * De longe: todos os quadros no referencial da carroceria; as texturas viram cor nos vértices, e vidros e lentes, superfícies
 * opacas (o interior sai deste nível: ver tools/build_vehicle_lods.mjs).
 */
function* bakeFar(frames, lists, ctx) {
  const base = new Matrix4().copy(frames[0].node.matrixWorld).invert(), solid = [], own = [];
  lists.forEach((items, f) => {
    const toBody = new Matrix4().multiplyMatrices(base, frames[f].node.matrixWorld);
    for (const item of items) {
      const { mesh, material: m } = item;
      if (mesh.userData.lensLayer) continue;
      const lamp = m.isMeshStandardMaterial && item.geometry.attributes.normal && (isPlainShader(m) || m.userData.maskedPaint) ? lampOf(m, ctx) : -1;
      const lens = mesh.userData.lens, cut = m.alphaTest > 0 || (m.transparent && (m.map || m.alphaMap));
      const matrix = new Matrix4().multiplyMatrices(toBody, item.matrix);
      if (lamp < 0 || cut) { own.push({ ...item, matrix }); continue; }
      const far = { ...item, lamp, matrix, opaque: true };
      if (lens) far.paint = { color: lens.solid };
      else if (m.transparent) far.paint = { color: INSIDE.clone().lerp(m.color, m.opacity) }, far.shine = m.opacity;   // vidro: o reflexo perde força como na mistura
      solid.push(far);
    }
  });
  const near = [], colorOf = item => item.paint || textureColor(item) || { color: item.material.color };
  const add = function* (items, template, order) {
    const levels = items.length ? yield* surfaceGeometry(items, [FAR], ctx, colorOf) : null;
    if (levels) near.push({ levels, material: surfaceMaterial(template, ctx, true), order, receive: true });
  };
  const template = new MeshPhysicalMaterial({ side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0.05 });
  template.specularIntensity = 0;   // com o dado de reflexo por vértice
  template.userData.paint = true;   // quase tudo o que se vê de longe é lataria
  yield* add(solid, template, 0);
  return { near, own };
}

const track = (ctx, geometry) => (ctx.geometries.push(geometry), geometry);

function fullIndex(geometry) {
  if (geometry.index) return geometry.index.array;
  return Uint32Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
}

// ------------------------------------------------------------------ cor das texturas

const images = new WeakMap();   // imagem -> { data (RGBA 0..255), flat: cor única ou null }
const SIZE = 64, toLinear = Float32Array.from({ length: 256 }, (_, i) => new Color().setRGB(i / 255, 0, 0, SRGBColorSpace).r);

function readImage(texture) {
  const image = texture.image;
  if (!image?.width) return null;
  if (images.has(image)) return images.get(image);
  let entry = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, 0, 0, SIZE, SIZE);
    const data = c.getImageData(0, 0, SIZE, SIZE).data, low = [255, 255, 255, 255], high = [0, 0, 0, 0], sum = [0, 0, 0];
    for (let i = 0; i < data.length; i++) {
      const k = i & 3;
      if (data[i] < low[k]) low[k] = data[i];
      if (data[i] > high[k]) high[k] = data[i];
      if (k < 3) sum[k] += data[i];
    }
    const flat = high.every((v, k) => v - low[k] <= 6) && low[3] > 250;
    entry = { data, flat: flat ? new Color().setRGB(...sum.map(v => v / (SIZE * SIZE * 255)), SRGBColorSpace) : null };
  } catch { /* imagem que não pode ser lida: a malha continua com a textura */ }
  images.set(image, entry);
  return entry;
}

/** Material cuja única textura é uma cor lisa: dá para fundir como os outros. */
function flatColor(item) {
  if (item.flat !== undefined) return item.flat;
  const m = item.material;
  item.flat = null;
  if (m.map && !m.transparent && m.isMeshStandardMaterial) {
    const map = m.map;
    m.map = null;
    const only = !isTextured(m);
    m.map = map;
    const flat = only && readImage(map)?.flat;
    if (flat) item.flat = { color: flat.clone().multiply(m.color) };
  }
  return item.flat;
}

/** Cor da textura em cada vértice (só de longe, quando ela já não se distingue). */
function textureColor(item) {
  const { material: m, geometry } = item, entry = m.map && !m.userData.maskedPaint && readImage(m.map), T = geometry.attributes.uv;
  if (!entry || !T) return null;
  const map = m.map, uv = new Vector2(), data = entry.data;
  if (map.matrixAutoUpdate) map.updateMatrix();
  return {
    color: m.color,
    at(i, out) {
      uv.set(T.getX(i), T.getY(i)).applyMatrix3(map.matrix);
      const x = Math.floor((uv.x - Math.floor(uv.x)) * SIZE) % SIZE, y = Math.floor((uv.y - Math.floor(uv.y)) * SIZE) % SIZE, p = (y * SIZE + x) * 4;
      out.setRGB(toLinear[data[p]] * m.color.r, toLinear[data[p + 1]] * m.color.g, toLinear[data[p + 2]] * m.color.b);
    },
  };
}

// ------------------------------------------------------------------ malhas na cena

const SHADOW_MATERIAL = new MeshBasicMaterial({ side: DoubleSide });
const noRaycast = () => {};

function addMesh(node, geometry, material, layer) {
  const mesh = new Mesh(geometry, material);
  mesh.name = 'CarroFundido';
  mesh.userData.baked = true;
  mesh.raycast = noRaycast;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.layers.set(layer);
  node.add(mesh);
  return mesh;
}

/**
 * Cria, nos nós dados (na ordem dos quadros), as malhas de um carro fundido. setLevel: nível de LOD_ERRORS (o último é o de longe) ou -1 (nenhuma).
 * @param withOwn true para montar também as malhas com textura (carro sem o modelo completo na cena: o do trânsito)
 */
export function mountBake(bake, nodes, withOwn = false) {
  const near = [], shadows = [], textured = [];
  const addOwn = (node, { geometry, material, matrix, mesh: source }, level) => {
    const mesh = addMesh(node, lodGeometry(geometry, level), material, RENDER_LAYERS.VEHICLE);
    mesh.matrix.copy(matrix);
    mesh.renderOrder = source.renderOrder, mesh.receiveShadow = source.receiveShadow;
    return mesh;
  };
  bake.frames.forEach((frame, f) => {
    if (withOwn) for (const item of frame.own) textured.push({ mesh: addOwn(nodes[f], item, bake.first), geometry: item.geometry });
    for (const { levels, material, order, receive } of frame.near) {
      const mesh = addMesh(nodes[f], levels[0], material, RENDER_LAYERS.VEHICLE);
      mesh.renderOrder = order, mesh.receiveShadow = receive;
      near.push({ mesh, levels });
    }
    if (!frame.shadow) return;
    const mesh = addMesh(nodes[f], frame.shadow, SHADOW_MATERIAL, RENDER_LAYERS.SHADOW_ONLY);
    mesh.castShadow = true;
    shadows.push(mesh);
  });
  let far = null, level = -1;
  return {
    get level() { return level; },
    setLevel(next) {
      if (next === level) return;
      level = next;
      if (level === FAR && !far) {
        far = bake.bakeFar().near.map(({ levels, material, order, receive }) => {
          const mesh = addMesh(nodes[0], levels[0], material, RENDER_LAYERS.VEHICLE);
          mesh.renderOrder = order, mesh.receiveShadow = receive;
          return mesh;
        });
        if (withOwn) for (const item of bake.bakeFar().own) far.push(addOwn(nodes[0], item, FAR));
        for (const mesh of far) mesh.updateMatrixWorld(true);
      }
      for (const { mesh, levels } of near) {
        mesh.visible = level >= 0 && level < FAR;
        if (mesh.visible) mesh.geometry = levels[level - bake.first];
      }
      for (const { mesh, geometry } of textured) {
        mesh.visible = level >= 0 && level < FAR;
        if (mesh.visible) mesh.geometry = lodGeometry(geometry, level);
      }
      if (far) for (const mesh of far) mesh.visible = level === FAR;
    },
    setShadow(on) { for (const mesh of shadows) mesh.visible = on; },
    remove() { for (const mesh of [...near.map(n => n.mesh), ...textured.map(t => t.mesh), ...shadows, ...(far || [])]) mesh.removeFromParent(); },
  };
}
