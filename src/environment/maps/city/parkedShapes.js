import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, MeshStandardMaterial, Shape, Vector2 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Carro e caminhão parados nos pátios das concessionárias, oficinas e centros logísticos: uma peça só por veículo, com
 * poucas faces e as cores no vértice (a lataria é branca e recebe a cor da instância; vidro, pneu e para-choque, escuros).
 * Medidas unitárias, para a matriz da instância dar o tamanho: x = largura, y = altura (base em 0), z = comprimento, com a
 * frente em -z.
 */
const PAINT = 1, GLASS = 0.07, RUBBER = 0.035, TRIM = 0.12;

function tint(geometry, r, g = r, b = r) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry, n = geo.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c[i * 3] = r, c[i * 3 + 1] = g, c[i * 3 + 2] = b;
  geo.setAttribute('color', new Float32BufferAttribute(c, 3));
  return geo;
}

/** Perfil lateral [[z, y], ...] esticado na largura: `w0` embaixo e `w1` no alto (as laterais da cabine caem para dentro). */
function side(profile, w0, w1 = w0) {
  const shape = new Shape(profile.map(([z, y]) => new Vector2(z, y)));
  const geo = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
  const P = geo.attributes.position, ys = profile.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
  for (let i = 0; i < P.count; i++) {
    const z = P.getX(i), y = P.getY(i), t = (y - lo) / (hi - lo);
    P.setXYZ(i, (0.5 - P.getZ(i)) * (w0 + (w1 - w0) * t), y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

const block = (sx, sy, sz, x, y, z) => new BoxGeometry(sx, sy, sz).translate(x, y, z);
/** Roda: `ry`, `rz` = raio dividido pela altura e pelo comprimento do veículo. */
const wheel = (x, z, ry, rz, w) => new CylinderGeometry(1, 1, w, 10).rotateZ(Math.PI / 2).scale(1, ry, rz).translate(x, ry, z);

export function parkedCarGeometry() {
  const parts = [
    tint(side([[-0.5, 0.17], [-0.5, 0.45], [-0.47, 0.55], [-0.2, 0.655], [0.33, 0.67], [0.48, 0.62], [0.5, 0.45], [0.5, 0.17]], 0.98, 0.93), PAINT),
    tint(side([[-0.22, 0.64], [-0.075, 0.955], [0.2, 0.955], [0.36, 0.655]], 0.88, 0.7), GLASS),
    tint(side([[-0.085, 0.945], [-0.05, 1], [0.17, 1], [0.215, 0.945]], 0.74, 0.68), PAINT),
    tint(block(0.9, 0.09, 0.012, 0, 0.26, -0.503), TRIM), tint(block(0.9, 0.09, 0.012, 0, 0.26, 0.503), TRIM),
  ];
  for (const e of [-1, 1]) {
    parts.push(tint(block(0.03, 0.29, 0.02, e * 0.4, 0.8, 0.065), PAINT));                     // coluna do meio
    parts.push(tint(block(0.2, 0.08, 0.012, e * 0.36, 0.46, -0.499), 0.85, 0.88, 0.8));        // faróis e lanternas
    parts.push(tint(block(0.2, 0.09, 0.012, e * 0.36, 0.5, 0.501), 0.5, 0.02, 0.02));
    for (const z of [-0.31, 0.31]) parts.push(tint(wheel(e * 0.44, z, 0.22, 0.072, 0.13), RUBBER), tint(wheel(e * 0.45, z, 0.13, 0.043, 0.135).translate(0, 0.09, 0), 0.55));
  }
  return mergeGeometries(parts);
}

/** Caminhão baú de uns 9 m: cabine com para-brisa, baú e três eixos. */
export function parkedTruckGeometry() {
  const parts = [
    tint(side([[-0.5, 0.13], [-0.5, 0.42], [-0.475, 0.74], [-0.29, 0.76], [-0.29, 0.13]], 0.94, 0.9), 0.72),
    tint(side([[-0.505, 0.43], [-0.481, 0.68], [-0.47, 0.68], [-0.47, 0.43]], 0.84, 0.8), GLASS),
    tint(block(0.95, 0.2, 0.09, 0, 0.55, -0.4), GLASS),
    tint(block(1, 0.7, 0.76, 0, 0.65, 0.12), PAINT),
    tint(block(0.8, 0.12, 0.78, 0, 0.22, 0.1), TRIM),
    tint(block(0.9, 0.06, 0.012, 0, 0.17, -0.505), TRIM),
  ];
  for (const e of [-1, 1]) {
    parts.push(tint(block(0.16, 0.05, 0.01, e * 0.36, 0.26, -0.502), 0.85, 0.88, 0.8), tint(block(0.14, 0.05, 0.01, e * 0.38, 0.26, 0.503), 0.5, 0.02, 0.02));
    for (const z of [-0.38, 0.24, 0.37]) parts.push(tint(wheel(e * 0.42, z, 0.133, 0.055, 0.14), RUBBER), tint(wheel(e * 0.43, z, 0.07, 0.029, 0.14).translate(0, 0.063, 0), 0.5));
  }
  return mergeGeometries(parts);
}

export const createParkedMaterial = () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15 });
