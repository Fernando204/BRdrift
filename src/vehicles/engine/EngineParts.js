import {
  BoxGeometry, BufferAttribute, CatmullRomCurve3, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Cores das peças do cofre (o material dá o brilho: metal, plástico ou pintura da carroceria). */
export const C = {
  alu: 0xa9adb0, cast: 0x83878a, iron: 0x3a3b3d, steel: 0xc4c7ca, chrome: 0xe8eaec, rust: 0x6b4a38, black: 0x141516, grey: 0x3b3e41, rubber: 0x0c0c0d,
  brass: 0xb08a3c, gold: 0xc8962e, red: 0xa81616, blue: 0x1d3f8f, yellow: 0xd8b21c, white: 0xd9dbd6, tank: 0xcfd2c2, pink: 0xc9566b, orange: 0xd0641a, green: 0x2f6b3f,
};

const UP = new Vector3(0, 1, 0), _a = new Vector3(), _b = new Vector3(), _q = new Quaternion(), _one = new Vector3(1, 1, 1), _c = new Color();
const v3 = p => new Vector3(p[0], p[1], p[2]);

/** Junta peças simples em poucas malhas: uma por material, com a cor de cada peça nos vértices. */
export class PartSet {
  constructor() {
    this.lists = { metal: [], plastic: [], paint: [] };
  }

  add(geometry, kind, color, matrix) {
    if (matrix) geometry.applyMatrix4(matrix);
    const n = geometry.attributes.position.count, colors = new Float32Array(n * 3);
    _c.set(color ?? 0xffffff);
    for (let i = 0; i < n; i++) _c.toArray(colors, i * 3);
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    if (!geometry.index) geometry.setIndex([...Array(n).keys()]);
    this.lists[kind].push(geometry);
    return this;
  }

  /** Caixa com as quinas arredondadas: centro, medidas, giro opcional [x, y, z]. */
  box(kind, color, p, s, { r = 0.012, rot = null } = {}) {
    const radius = Math.min(r, Math.min(...s) * 0.45);
    const g = radius > 0.002 ? new RoundedBoxGeometry(s[0], s[1], s[2], 2, radius) : new BoxGeometry(s[0], s[1], s[2]);
    if (rot) g.rotateX(rot[0]), g.rotateY(rot[1]), g.rotateZ(rot[2]);
    return this.add(g.translate(p[0], p[1], p[2]), kind, color);
  }

  /** Cilindro (ou cone) entre dois pontos. */
  rod(kind, color, from, to, r, r2 = r, sides = 14) {
    _a.set(...from), _b.set(...to);
    const d = _b.clone().sub(_a), l = d.length();
    _q.setFromUnitVectors(UP, d.normalize());
    return this.add(new CylinderGeometry(r2, r, l, sides), kind, color, new Matrix4().compose(_a.add(_b).multiplyScalar(0.5), _q, _one));
  }

  /** Mangueira, cano ou chicote passando pelos pontos. */
  hose(kind, color, points, r, sides = 8) {
    return this.add(new TubeGeometry(new CatmullRomCurve3(points.map(v3), false, 'centripetal'), points.length * 6, r, sides), kind, color);
  }

  /** Mangueira com uma abraçadeira de metal em cada ponta. */
  clamped(points, r, color = C.rubber) {
    this.hose('plastic', color, points, r, 10);
    for (const [p, q] of [[points[0], points[1]], [points.at(-1), points.at(-2)]]) {
      const d = v3(q).sub(v3(p)).normalize(), at = v3(p).addScaledVector(d, 0.02), end = at.clone().addScaledVector(d, 0.01);
      this.rod('metal', C.steel, at.toArray(), end.toArray(), r * 1.1);
    }
    return this;
  }

  ring(kind, color, p, axis, r, t, sides = 20) {
    _q.setFromUnitVectors(new Vector3(0, 0, 1), v3(axis).normalize());
    return this.add(new TorusGeometry(r, t, 6, sides), kind, color, new Matrix4().compose(v3(p), _q, _one));
  }

  /** Malhas prontas dentro de um grupo. */
  build(materials) {
    const group = new Group();
    for (const [kind, list] of Object.entries(this.lists)) {
      if (!list.length) continue;
      const mesh = new Mesh(mergeGeometries(list, false), materials[kind]);
      for (const g of list) g.dispose();
      mesh.name = 'Motor_' + kind;
      mesh.castShadow = false, mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

export function engineMaterials() {
  return {
    metal: new MeshStandardMaterial({ name: 'Motor_Metal', vertexColors: true, metalness: 0.7, roughness: 0.42 }),
    plastic: new MeshStandardMaterial({ name: 'Motor_Plastico', vertexColors: true, metalness: 0, roughness: 0.62 }),
    paint: new MeshStandardMaterial({ name: 'Motor_Pintura', metalness: 0.15, roughness: 0.4, side: 2 }),
  };
}
