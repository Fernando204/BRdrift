import { BufferAttribute, Matrix4, Vector3 } from 'three';
import { lodsOf, setLods, shareVertices } from './GeometryLods.js';

/**
 * Separa um pedaço de uma malha do modelo (config: carve). Muitos carros trazem o vidro, o forro ou os frisos de uma porta na
 * mesma malha do resto do carro: aqui eles viram uma malha própria, com os mesmos vértices (nada é duplicado na placa de
 * vídeo) e os mesmos níveis de detalhe, para girarem junto com a porta.
 *
 *  - "ilha" (padrão): vai a peça inteira (triângulos ligados entre si) que está dentro da caixa. Nunca corta uma peça ao meio;
 *  - "tri": vão os triângulos com o centro dentro da caixa, para peças emendadas com a carroceria.
 */
const WELD = 5e4;              // vértices a menos de 0,02 mm são o mesmo ponto
const WHOLE = 0.95;            // fração da peça que precisa estar dentro da caixa
const islandCache = new WeakMap();
const _v = new Vector3(), _m = new Matrix4();

/** Peça (ilha) de cada vértice: índice do vértice que a representa. */
export function islandsOf(geometry) {
  let root = islandCache.get(geometry);
  if (root) return root;
  const P = geometry.attributes.position, index = geometry.index.array, n = P.count;
  root = new Int32Array(n);
  for (let i = 0; i < n; i++) root[i] = i;
  const find = i => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox, size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) || 1, k = Math.min(WELD, 1e5 / size);
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const key = Math.round((P.getX(i) - min.x) * k) * 0x40000 * 0x20000 + Math.round((P.getY(i) - min.y) * k) * 0x20000 + Math.round((P.getZ(i) - min.z) * k);
    const j = seen.get(key);
    if (j === undefined) seen.set(key, i);
    else root[find(i)] = find(j);
  }
  for (let i = 0; i < index.length; i += 3) {
    root[find(index[i])] = find(index[i + 1]);
    root[find(index[i + 2])] = find(index[i + 1]);
  }
  for (let i = 0; i < n; i++) root[i] = find(i);
  islandCache.set(geometry, root);
  return root;
}

const inside = (v, b) => v.x > b[0] && v.y > b[1] && v.z > b[2] && v.x < b[3] && v.y < b[4] && v.z < b[5];

/**
 * @param mesh   malha do modelo (a geometria dela não é alterada: mesh passa a usar uma com o que sobrou)
 * @param toCar  matriz da malha até o carro
 * @param rules  [{ box: [x0, y0, z0, x1, y1, z1], tri }] no referencial do carro
 * @returns geometria do pedaço separado, ou null se nada estava dentro das caixas
 */
export function carve(mesh, toCar, rules) {
  const geometry = mesh.geometry, P = geometry.attributes.position;
  if (!geometry.index) return null;
  const n = P.count, at = i => _v.fromBufferAttribute(P, i).applyMatrix4(toCar);
  const whole = rules.filter(r => !r.tri), loose = rules.filter(r => r.tri), taken = new Uint8Array(n);
  if (whole.length) {
    const root = islandsOf(geometry);
    for (const { box } of whole) {
      const total = new Map(), hits = new Map();
      for (let i = 0; i < n; i++) {
        const r = root[i];
        total.set(r, (total.get(r) || 0) + 1);
        if (inside(at(i), box)) hits.set(r, (hits.get(r) || 0) + 1);
      }
      for (let i = 0; i < n; i++) if ((hits.get(root[i]) || 0) >= WHOLE * total.get(root[i])) taken[i] = 1;
    }
  }
  const c = new Vector3();
  const goes = (a, b, d) => {
    if (taken[a]) return true;
    if (!loose.length) return false;
    c.copy(at(a)).add(at(b)).add(at(d)).multiplyScalar(1 / 3);
    return loose.some(r => inside(c, r.box));
  };
  const split = array => {
    const out = [], rest = [];
    for (let i = 0; i < array.length; i += 3) (goes(array[i], array[i + 1], array[i + 2]) ? out : rest).push(array[i], array[i + 1], array[i + 2]);
    return [out, rest];
  };
  const [out, rest] = split(geometry.index.array);
  if (!out.length) return null;
  const Type = n < 65536 ? Uint16Array : Uint32Array, make = list => {
    const g = shareVertices(geometry, new BufferAttribute(new Type(list), 1));
    g.boundingBox = g.boundingSphere = null;    // só os vértices usados contam (peça pequena de uma malha grande)
    return tighten(g);
  };
  const lods = lodsOf(geometry)?.map(split), piece = make(out);
  setLods(piece, lods?.map(l => new Type(l[0])));
  if (rest.length) {
    const left = make(rest);
    setLods(left, lods?.map(l => new Type(l[1])));
    mesh.geometry = left;
  } else mesh.removeFromParent();              // foi tudo
  return piece;
}

/** Limites da geometria só pelos vértices do índice (computeBoundingBox usa todos). */
function tighten(g) {
  const P = g.attributes.position, index = g.index.array;
  g.computeBoundingBox();
  g.boundingBox.makeEmpty();
  for (let i = 0; i < index.length; i++) g.boundingBox.expandByPoint(_v.fromBufferAttribute(P, index[i]));
  g.computeBoundingSphere();
  g.boundingBox.getBoundingSphere(g.boundingSphere);
  return g;
}

/** Matriz de um objeto até um ancestral. */
export const matrixTo = (object, ancestor) => new Matrix4().multiplyMatrices(_m.copy(ancestor.matrixWorld).invert(), object.matrixWorld);

/** A mesma caixa do outro lado do carro. */
export const mirrorBox = b => [-b[3], b[1], b[2], -b[0], b[4], b[5]];
