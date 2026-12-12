import {
  BufferGeometry, Float32BufferAttribute, BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, LatheGeometry,
  TorusGeometry, Matrix4, Quaternion, Euler, Vector2, Vector3, Mesh, MeshStandardMaterial, Color,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Peças das construções dos marcos das cidades (ver Town.js): primitivas coloridas por vértice, juntadas
 * numa malha por material. Cada marco tem seu `Parts`; o `Frame` é o referencial dele (x, z, rumo `a`:
 * a frente do marco aponta para (sen a, cos a)) e recebe as medidas em coordenadas locais.
 */
const UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1);
const _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3(), _l = new Matrix4();
const _col = new Color();

const unitBox = new BoxGeometry(1, 1, 1);

export const hex = c => (typeof c === 'string' ? parseInt(c.slice(1), 16) : c);

export class Parts {
  constructor() {
    this.sets = { solid: [], glow: [], glass: [] };
  }

  /** Adiciona uma cópia da geometria transformada por `matrix`, pintada com `color` (hex). */
  add(kind, geo, matrix, color) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute('uv');
    g.applyMatrix4(matrix);
    const n = g.attributes.position.count, c = _col.setHex(hex(color)), arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr[i * 3] = c.r, arr[i * 3 + 1] = c.g, arr[i * 3 + 2] = c.b;
    g.setAttribute('color', new Float32BufferAttribute(arr, 3));
    this.sets[kind].push(g);
  }

  /** Malhas prontas por tipo: { solid, glow, glass } (o que estiver vazio não vem). */
  build(materials, { cast = true } = {}) {
    const out = {};
    for (const [kind, list] of Object.entries(this.sets)) {
      if (!list.length) continue;
      const geo = mergeGeometries(list, false);
      list.forEach(g => g.dispose());
      geo.computeBoundingSphere();
      const mesh = new Mesh(geo, materials[kind]);
      mesh.castShadow = cast && kind === 'solid';
      mesh.receiveShadow = kind !== 'glow';
      out[kind] = mesh;
    }
    this.sets = { solid: [], glow: [], glass: [] };
    return out;
  }
}

export class Frame {
  constructor(parts, x = 0, z = 0, a = 0, y = 0) {
    this.P = parts;
    this.x = x, this.z = z, this.a = a, this.y = y;
    this.B = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, a), ONE);
    this.cos = Math.cos(a), this.sin = Math.sin(a);
  }

  /** Local (lx, lz) -> mundo. */
  world(lx, lz, out = { x: 0, z: 0 }) {
    out.x = this.x + lx * this.cos + lz * this.sin;
    out.z = this.z - lx * this.sin + lz * this.cos;
    return out;
  }

  mat(px, py, pz, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
    _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
    _l.compose(_p.set(px, py, pz), _q, _s.set(sx, sy, sz));
    return new Matrix4().multiplyMatrices(this.B, _l);
  }

  /** Caixa de largura w (x), altura h, profundidade d (z); (px, py, pz) é o centro da base. */
  box(w, h, d, px, py, pz, color, ry = 0, kind = 'solid', rx = 0, rz = 0) {
    this.P.add(kind, unitBox, this.mat(px, py + h / 2, pz, ry, w, h, d, rx, rz), color);
  }

  /** Cilindro (ou tronco de cone) com a base em py; sx e sz achatam (elipse). */
  cyl(rt, rb, h, px, py, pz, color, seg = 16, open = false, kind = 'solid', sx = 1, sz = 1, ry = 0) {
    this.P.add(kind, new CylinderGeometry(rt, rb, h, seg, 1, open), this.mat(px, py + h / 2, pz, ry, sx, 1, sz), color);
  }

  cone(r, h, px, py, pz, color, seg = 8, kind = 'solid', ry = 0) {
    this.P.add(kind, new ConeGeometry(r, h, seg), this.mat(px, py + h / 2, pz, ry), color);
  }

  /** Pirâmide de base quadrada (lado `side`). */
  pyramid(side, h, px, py, pz, color, kind = 'solid', ry = 0) {
    this.P.add(kind, new ConeGeometry(side / Math.SQRT2, h, 4), this.mat(px, py + h / 2, pz, ry + Math.PI / 4), color);
  }

  sph(r, px, py, pz, color, sx = 1, sy = 1, sz = 1, seg = 10, kind = 'solid') {
    this.P.add(kind, new SphereGeometry(r, seg, Math.max(6, seg >> 1)), this.mat(px, py, pz, 0, sx, sy, sz), color);
  }

  /** Meia esfera (cúpula) com o centro em (px, py, pz). */
  dome(r, px, py, pz, color, seg = 16, sy = 1, kind = 'solid', ry = 0) {
    this.P.add(kind, new SphereGeometry(r, seg, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.mat(px, py, pz, ry, 1, sy, 1), color);
  }

  /** Sólido de revolução: perfil [[raio, y], ...] de baixo para cima. */
  lathe(profile, px, py, pz, color, seg = 28, kind = 'solid', ry = 0, phi0 = 0, phiLen = Math.PI * 2) {
    this.P.add(kind, new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), seg, phi0, phiLen), this.mat(px, py, pz, ry), color);
  }

  torus(R, r, px, py, pz, color, seg = 24, kind = 'solid', rx = Math.PI / 2) {
    this.P.add(kind, new TorusGeometry(R, r, 6, seg), this.mat(px, py, pz, 0, 1, 1, 1, rx), color);
  }

  /** Telhado de duas águas: largura w (x), altura h, comprimento d (z); cumeeira ao longo de z. */
  gable(w, h, d, px, py, pz, color, ry = 0, over = 0) {
    const g = new BufferGeometry(), hw = w / 2 + over, hd = d / 2 + over;
    const v = [-hw, 0, -hd, hw, 0, -hd, 0, h, -hd, -hw, 0, hd, hw, 0, hd, 0, h, hd];
    const i = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5];
    g.setAttribute('position', new Float32BufferAttribute(v, 3));
    g.setIndex(i);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    this.P.add('solid', flat, this.mat(px, py, pz, ry), color);
  }

  /** Empena (frontão) triangular de espessura t, frente para +z. */
  pediment(w, h, t, px, py, pz, color, ry = 0) {
    this.gable(w, h, t, px, py, pz, color, ry);
  }
}

/** Material de peças pintadas por vértice; o "glow" acende à noite (a cor do vértice tinge a emissão). */
export function createTownMaterials() {
  const solid = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  const glow = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.05 });
  glow.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;');
  };
  const glass = new MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.34, depthWrite: false });
  return { solid, glow, glass };
}
