import { BufferGeometry, Color, Float32BufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from 'three';
import { INNER_TREES, seeded } from './DriftLayout.js';
import { MASK_AREA } from './DriftGround.js';
import { treeGeometry } from '../../flora.js';
export { treeGeometry };

/**
 * Vegetação da Ilha do Drift: árvores (duas formas), palmeiras e touceiras de grama.
 * As copas são um miolo fechado e escuro com cachos de folhas (recorte, sem transparência) em volta; a normal de cada cacho
 * aponta para fora da copa, então ela recebe luz como um volume. Cada espécie tem a versão de perto e a de longe.
 */
const { PI, sin, cos } = Math, TAU = PI * 2;

const TREE_NEAR = 95;                            // m da câmera
export function greenery(cx) {
  const M = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3(), c = new Color(), rand = seeded(3303);
  const lists = { tree: [], tall: [], palm: [] }, add = (kind, ...t) => lists[kind === 'tree' && rand() < 0.42 ? 'tall' : kind].push(t);
  for (const t of INNER_TREES) add(t.kind, t.u, 0, t.v, t.s);
  // mata dos morros da ilha, em volta da cerca
  const wild = seeded(3303);
  for (const [u, y, v, k] of cx.hills) if (wild() < (k === 1 ? 0.25 : 0.5)) add(wild() < 0.16 ? 'palm' : 'tree', u + (wild() - 0.5) * 5, y - 0.45, v + (wild() - 0.5) * 5, 0.8 + wild() * 0.95);
  // duas malhas instanciadas por espécie (a completa, para as árvores perto da câmera, e a simples): quem vai em qual é
  // refeito quando a câmera anda; nenhuma projeta sombra
  const sets = Object.entries(lists).map(([kind, trees]) => {
    const list = trees.map(([u, y, v, k]) => ({
      u, v, m: M.compose(p.set(u, y, v), q.setFromAxisAngle(up, rand() * TAU), s.set(k * (0.92 + rand() * 0.16), k * (0.86 + rand() * 0.34), k * (0.92 + rand() * 0.16))).toArray(),
      c: c.setRGB(0.72 + rand() * 0.3, 0.7 + rand() * 0.18, 0.62 + rand() * 0.18).toArray(),
    }));
    const lod = [false, true].map(far => {
      const inst = new InstancedMesh(treeGeometry(kind, far), cx.mat.foliage, list.length);
      list.forEach((t, i) => { inst.setMatrixAt(i, M.fromArray(t.m)), inst.setColorAt(i, c.fromArray(t.c)); });
      inst.computeBoundingSphere(), inst.receiveShadow = inst.castShadow = false;   // (calculada com todas: vale para qualquer divisão)
      return cx.add(inst);
    });
    return { list, lod };
  });
  let cu = Infinity, cv = 0;
  cx.updaters.push(cam => {
    if (Math.hypot(cam.u - cu, cam.v - cv) < 14) return;
    cu = cam.u, cv = cam.v;
    for (const { list, lod } of sets) {
      const n = [0, 0];
      for (const t of list) {
        const k = Math.hypot(t.u - cu, t.v - cv) < TREE_NEAR ? 0 : 1, i = n[k]++;
        lod[k].instanceMatrix.array.set(t.m, i * 16), lod[k].instanceColor.array.set(t.c, i * 3);
      }
      lod.forEach((mesh, k) => { mesh.count = n[k], mesh.visible = n[k] > 0, mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; });
    }
  });
  tufts(cx);
}

// ------------------------------------------------------------------ touceiras
const TUFT = { cell: 4, reach: 62, max: 900 };
/** Tufos de grama só em volta da câmera: uma malha instanciada pequena, que muda de lugar conforme ela anda. */
function tufts(cx) {
  const rand = seeded(717), pos = [], nrm = [], col = [], { kinds, cell } = cx.maps, { u: u0, v: v0, size } = MASK_AREA, N = Math.round(size / cell), n = Math.floor(size / TUFT.cell);
  for (let k = 0; k < 11; k++) {                                         // lâminas de um triângulo, abertas em leque
    const a = k * 2.4, r = 0.03 + rand() * 0.2, h = 0.11 + rand() * 0.17, lean = 0.05 + rand() * 0.1, x = sin(a) * r, z = cos(a) * r, w = 0.014, t = 0.8 + rand() * 0.4;
    pos.push(x - cos(a) * w, 0, z + sin(a) * w, x + cos(a) * w, 0, z - sin(a) * w, x + sin(a) * lean, h, z + cos(a) * lean);
    for (let j = 0; j < 3; j++) nrm.push(0, 1, 0), col.push(...(j < 2 ? [0.055, 0.1, 0.03] : [0.17, 0.25, 0.075]).map(q => q * t));
  }
  const g = new BufferGeometry();
  for (const [name, data] of [['position', pos], ['normal', nrm], ['color', col]]) g.setAttribute(name, new Float32BufferAttribute(data, 3));
  const spots = new Array(n * n).fill(null), grass = (i, j) => { const k = kinds[j * N + i]; return k === 'grama' || k === 'miolo'; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = u0 + (i + rand()) * TUFT.cell, v = v0 + (j + rand()) * TUFT.cell, a = Math.floor((u - u0) / cell), b = Math.floor((v - v0) / cell), turn = rand() * TAU, k = 0.7 + rand() * 0.9;
    if (a < 1 || b < 1 || a > N - 2 || b > N - 2 || ![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([x, y]) => grass(a + x, b + y))) continue;
    spots[j * n + i] = [u, v, sin(turn) * k, cos(turn) * k, k];
  }
  const mesh = new InstancedMesh(g, cx.mat.tufts, TUFT.max), A = mesh.instanceMatrix.array;
  mesh.count = 0, mesh.visible = false, mesh.castShadow = false, mesh.receiveShadow = true, mesh.boundingSphere = new Sphere();
  cx.add(mesh, 'near');
  let cu = Infinity, cv = 0;
  cx.updaters.push((cam, camera) => {
    if (Math.hypot(cam.u - cu, cam.v - cv) < 5) return;
    cu = cam.u, cv = cam.v;
    let c = 0;
    const i0 = Math.floor((cu - u0) / TUFT.cell), j0 = Math.floor((cv - v0) / TUFT.cell), R = Math.ceil(TUFT.reach / TUFT.cell);
    if (camera.position.y < 40) for (let j = Math.max(0, j0 - R); j <= Math.min(n - 1, j0 + R); j++) for (let i = Math.max(0, i0 - R); i <= Math.min(n - 1, i0 + R); i++) {
      const t = spots[j * n + i];
      if (!t || c >= TUFT.max || Math.hypot(t[0] - cu, t[1] - cv) > TUFT.reach) continue;
      A.set([t[3], 0, -t[2], 0, 0, t[4], 0, 0, t[2], 0, t[3], 0, t[0], 0.004, t[1], 1], c++ * 16);
    }
    mesh.count = c, mesh.visible = c > 0, mesh.instanceMatrix.needsUpdate = true, mesh.boundingSphere.center.set(cu, 0, cv), mesh.boundingSphere.radius = TUFT.reach + 2;
  });
}
