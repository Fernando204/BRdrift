import { Mesh, SphereGeometry, InstancedMesh, Matrix4, Color, CylinderGeometry, Vector3, Quaternion, MeshStandardMaterial } from 'three';
import { seededRandom } from '../../../utils/MathUtils.js';
import { AVENUE_B, PLATFORM, RING, CAR_LOT } from './RestLayout.js';
import { put } from './RestKit.js';
import { createArch } from './RestArch.js';
import { buildCanopy } from './RestCanopy.js';
import { buildShop } from './RestShop.js';
import { buildRestaurant } from './RestRestaurant.js';

/**
 * Prédios do complexo Maré Alta. A arquitetura vive em módulos próprios: RestArch.js (materiais, caixas com UV em metros e
 * paredes com vãos), RestCanopy.js (cobertura e bombas), RestShop.js (loja) e RestRestaurant.js (restaurante). Aqui ficam
 * a ligação entre eles, o totem, os postes e o paisagismo. Tudo é somado em poucas malhas por material (Buf) e os objetos
 * repetitivos (árvores) são instanciados.
 */
export function buildBuildings(cx) {
  const { M, B, box, cyl, plane } = cx;
  cx.extra = [];
  const A = createArch(cx);
  const { mats } = A;
  const buf = { dark: A.B.dark, navy: A.B.navy };
  const std = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  const pos = (a, b) => M.xz(a, b);
  const H = a => M.heading(a);
  const bx = (Bf, a, b, y0, y1, la, wb, rot = 0) => { const p = pos(a, b); Bf.add(box, put(p.x, (y0 + y1) / 2, p.z, H(a) + rot, wb, y1 - y0, la)); };
  const cylAt = (Bf, a, b, y0, y1, r) => { const p = pos(a, b); Bf.add(cyl, put(p.x, (y0 + y1) / 2, p.z, 0, r, y1 - y0, r)); };
  const sign = (a, b, y, w, h, face, material) => {
    const p = pos(a, b), rot = { 'a+': 0, 'a-': Math.PI, 'b+': Math.PI / 2, 'b-': -Math.PI / 2 }[face];
    const m = new Mesh(plane, material);
    m.scale.set(w, h, 1), m.position.set(p.x, y, p.z), m.rotation.y = H(a) + rot;
    cx.group.add(m);
    return m;
  };

  buildCanopy(cx, A);
  buildShop(cx, A);
  buildRestaurant(cx, A);

  // ================================================================ TOTEM e PLACAS
  const totem = (a, b) => {
    cylAt(buf.dark, a, b, 0, 15.5, 0.4);
    bx(buf.navy, a, b, 8.5, 18.2, 0.55, 3.5);
    sign(a + 0.3, b, 13.3, 3.2, 9.4, 'a+', mats.totem);
    sign(a - 0.3, b, 13.3, 3.2, 9.4, 'a-', mats.totem);
    const p = pos(a, b);
    cx.circles.push([p.x, p.z, 0.55]);
    cx.totems = (cx.totems || 0) + 1;
  };
  totem(-18, 21), totem(94, 21);

  // ================================================================ POSTES DE LUZ
  const lamp = (a, b, dir = 1) => {
    const p = pos(a, b), h = H(a);
    B.metal.add(box, put(p.x, 4.2, p.z, h, 0.2, 8.4, 0.2));
    const hb = pos(a, b + dir * 1.3);
    B.metal.add(box, put((p.x + hb.x) / 2, 8.3, (p.z + hb.z) / 2, h, 1.35, 0.12, 0.12));
    B.lamp.add(box, put(hb.x, 8.2, hb.z, h, 0.5, 0.18, 1.0));
    cx.hw.lamps.add(hb.x, 8.1, hb.z, 27);
    cx.circles.push([p.x, p.z, 0.3]);
    const n = B.pool.count;
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.pool.vert(hb.x + Math.cos(h) * i * 10 + Math.sin(h) * j * 10, 0.07, hb.z - Math.sin(h) * i * 10 + Math.cos(h) * j * 10, i > 0 ? 1 : 0, j > 0 ? 1 : 0);
    B.pool.upTri(n, n + 1, n + 2), B.pool.upTri(n + 1, n + 3, n + 2);
  };
  for (let a = -120; a <= 120; a += 30) lamp(a, AVENUE_B + 5.5, -1), lamp(a + 15, AVENUE_B - 5.5, 1);
  for (let a = CAR_LOT.a0 + 6; a < CAR_LOT.a1; a += 24) lamp(a, 36.3, -1), lamp(a + 12, 45.5, 1);
  for (let a = -100; a <= 100; a += 28) lamp(a, 150, 1), lamp(a + 14, 226, -1);
  for (const s of [-1, 1]) for (let b = 24; b < 78; b += 18) lamp(s * RING.a + 7.5, b, 1);
  for (let b = 100; b <= 140; b += 20) lamp(-100, b, 1), lamp(6, b, 1);

  // ================================================================ ÁRVORES E CANTEIROS
  const rand = seededRandom(4021), trees = [];
  // zonas onde não cresce árvore: ruas, pátios, prédios e o caminho dos viadutos
  const no = [[-390, 390, 11, 19], ...[-1, 1].map(s => [s * RING.a - 9, s * RING.a + 9, 16, 70]), [-136, 136, 78, 94], [-103, -89, 78, 232], [97, 111, 78, 232], [-5, 9, 78, 130],
    [48, 62, 20, 86], [-47, 53, 20, 68], [-100, 9, 94, 134], [8, 52, 98, 126], [-114, -28, 26, 66], [-112, 132, 146, 230]];
  const blocked = (a, b) => {
    if (no.some(([a0, a1, b0, b1]) => a > a0 && a < a1 && b > b0 && b < b1)) return true;
    for (const s of [-1, 1]) if (Math.hypot(a - s * RING.a, b - AVENUE_B) < RING.r + 2.5) return true;
    const p = pos(a, b);
    return cx.vias.some(v => v.pts.some((q, i) => i % 2 === 0 && Math.abs(q.x - p.x) < 9 && Math.abs(q.z - p.z) < 9));
  };
  const place = (a, b) => { if (!blocked(a, b)) trees.push([a, b]); };
  for (let a = -300; a <= 300; a += 17) place(a + (rand() - 0.5) * 4, PLATFORM.b1 - 5 + (rand() - 0.5) * 4);
  for (let b = 40; b < PLATFORM.b1; b += 22) place(PLATFORM.a0 + 8, b), place(PLATFORM.a1 - 8, b);
  for (let a = -200; a < 200; a += 10) place(a, 72), place(a, 99.5);
  for (let a = -148; a < 148; a += 12) place(a, 21);
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) { const t = k / 5 * Math.PI * 2, cc = pos(s * RING.a, AVENUE_B); trees.push([s * RING.a + Math.sin(t) * 3.6, AVENUE_B + Math.cos(t) * 3.6]); void cc; }
  const trunkMat = std(0x5a3b22, { roughness: 1 }), crownMat = std(0xffffff, { roughness: 0.9 });
  const n = trees.length;
  const trunks = new InstancedMesh(new CylinderGeometry(0.18, 0.28, 3, 6), trunkMat, n), crowns = new InstancedMesh(new SphereGeometry(1.9, 8, 6), crownMat, n);
  const m4 = new Matrix4(), col = new Color(), tp = new Vector3(), tq = new Quaternion(), ts = new Vector3();
  trees.forEach(([a, b], i) => {
    const p = pos(a, b), sc = 0.8 + rand() * 0.6;
    m4.compose(tp.set(p.x, 1.5 * sc, p.z), tq, ts.set(sc, sc, sc));
    trunks.setMatrixAt(i, m4);
    m4.compose(tp.set(p.x, 4.2 * sc, p.z), tq, ts.set(sc * 1.1, sc, sc * 1.1));
    crowns.setMatrixAt(i, m4);
    crowns.setColorAt(i, col.setHSL(0.27 + rand() * 0.07, 0.5, 0.2 + rand() * 0.1));
    cx.circles.push([p.x, p.z, 0.45 * sc]);
  });
  for (const m of [trunks, crowns]) m.instanceMatrix.needsUpdate = true, m.receiveShadow = m.castShadow = false, m.computeBoundingSphere();
  crowns.instanceColor.needsUpdate = true;
  cx.group.add(trunks, crowns);
  cx.trees = [trunks, crowns];

  // canteiros de grama: faixas entre as ruas (sem colisão, só visual)
  const lawn = (a0, a1, b0, b1) => {
    const mid = cx.line(a0, (b0 + b1) / 2, a1, (b0 + b1) / 2, 14);
    const pts = M.path(mid), half = (b1 - b0) / 2;
    let prev = -1;
    pts.forEach(p => {
      const l = M.left(0), lx = Math.cos(p.h) * half, lz = -Math.sin(p.h) * half;
      void l;
      const i0 = B.grass.vert(p.x + lx, 0.045, p.z + lz, 0, 0), i1 = B.grass.vert(p.x - lx, 0.045, p.z - lz, 1, 1);
      if (prev >= 0) B.grass.upTri(prev, prev + 1, i0), B.grass.upTri(prev + 1, i1, i0);
      prev = i0;
    });
  };
  lawn(-130, 130, 69, 75), lawn(-130, 130, 97, 102);
  lawn(-300, -170, 150, 228), lawn(170, 300, 150, 228);
  lawn(-300, -170, 24, 60), lawn(170, 300, 24, 60);
}
