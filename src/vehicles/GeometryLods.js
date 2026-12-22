import { BufferAttribute, BufferGeometry } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Índices simplificados das malhas dos carros (tools/build_vehicle_lods.mjs → "<modelo>.lod.bin"). Os vértices são os do
 * modelo; cada nível é só uma lista de triângulos menor, com um erro máximo conhecido em metros.
 */
export const LOD_ERRORS = [0.0003, 0.0007, 0.003, 0.012, 0.03];   // m: os mesmos níveis da ferramenta

const levels = new WeakMap();    // geometria -> [índices do nível 0, 1, ...]
const derived = new WeakMap();   // geometria -> [geometria do nível 0, 1, ...]

export const lodsOf = geometry => levels.get(geometry) || null;
export const setLods = (geometry, lods) => void (lods ? levels.set(geometry, lods) : levels.delete(geometry));

/** Lê o arquivo de níveis e liga cada lista de índices à geometria do modelo. Se não conferir com o modelo, não faz nada. */
export async function attachLods(gltf, buffer) {
  await MeshoptDecoder.ready;
  const view = new DataView(buffer);
  if (view.getUint32(0, false) !== 0x42524c44) return false;   // "BRLD"
  const size = view.getUint32(4, true), header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size)));
  if (header.errors.join() !== LOD_ERRORS.join()) return false;
  const prims = new Map();
  let offset = 8 + size;
  for (const [mesh, prim, vertices, count, list] of header.prims) {
    prims.set(mesh + '/' + prim, { vertices, count, list, offset });
    for (const [, bytes] of list) offset += bytes;
  }
  const found = new Map();
  let matches = true;
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const at = gltf.parser.associations.get(o), entry = at && prims.get(at.meshes + '/' + (at.primitives ?? 0));
    if (!entry) return;
    if (entry.vertices !== o.geometry.attributes.position.count || entry.count !== o.geometry.index?.count) matches = false;
    found.set(o.geometry, entry);
  });
  if (!matches) return false;
  for (const [geometry, { vertices, list, offset: start }] of found) {
    let at = start;
    levels.set(geometry, list.map(([count, bytes]) => {
      const out = vertices < 65536 ? new Uint16Array(count) : new Uint32Array(count);
      if (count) MeshoptDecoder.decodeGltfBuffer(new Uint8Array(out.buffer), count, out.BYTES_PER_ELEMENT, new Uint8Array(buffer, at, bytes), 'TRIANGLES');
      at += bytes;
      return out;
    }));
  }
  return true;
}

/** A mesma geometria desenhada com os triângulos de um nível (0 = erro menor). Sem níveis, devolve a própria geometria. */
export function lodGeometry(geometry, level) {
  const lods = levels.get(geometry);
  if (!lods) return geometry;
  let list = derived.get(geometry);
  if (!list) {
    derived.set(geometry, list = []);
    geometry.addEventListener('dispose', () => { for (const g of list) g?.dispose(); list.length = 0; });
  }
  return list[level] ||= shareVertices(geometry, new BufferAttribute(lods[level], 1));
}

/** Geometria nova com os mesmos vértices (um buffer só na placa de vídeo) e outro índice. */
export function shareVertices(geometry, index) {
  const g = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) g.setAttribute(name, attribute);
  g.setIndex(index);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  g.boundingSphere = geometry.boundingSphere;
  g.boundingBox = geometry.boundingBox;
  return g;
}

/** Níveis de uma geometria fundida (mergeGeometries): os das partes, somados na mesma ordem. */
export function mergeLods(merged, parts) {
  if (!parts.some(p => levels.has(p))) return;
  const vertices = merged.attributes.position.count;
  levels.set(merged, LOD_ERRORS.map((_, k) => {
    const lists = parts.map(p => levels.get(p)?.[k] || p.index.array);
    const out = new (vertices < 65536 ? Uint16Array : Uint32Array)(lists.reduce((n, l) => n + l.length, 0));
    let at = 0, base = 0;
    lists.forEach((list, i) => {
      for (let j = 0; j < list.length; j++) out[at++] = list[j] + base;
      base += parts[i].attributes.position.count;
    });
    return out;
  }));
}

/** Aplica uma mudança dos triângulos (ex.: inverter o sentido) a todos os níveis de uma geometria. */
export function mapLods(geometry, fn) {
  const lods = levels.get(geometry);
  if (lods) levels.set(geometry, lods.map(fn));
}
