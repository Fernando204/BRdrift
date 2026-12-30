import { CPU_CANVAS } from '../../textures.js';
import { BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, SphereGeometry, SRGBColorSpace, AdditiveBlending } from 'three';
import { createBulbs } from '../../../vehicles/FairyBulbs.js';
import { LAMP } from '../../LampField.js';
import { ColorBuf, PanelBuf, patchLit } from './DriftKit.js';
import { FLOOR_Y, XMAS_TREE, seeded } from './DriftLayout.js';

/**
 * Árvore de Natal da Ilha do Drift, no centro do pátio de 360° (XMAS_TREE em DriftLayout.js): galhos de pinheiro em
 * camadas (recorte, sem transparência) em volta de um cone escuro, enfeites, pisca-pisca (o mesmo dos carros), estrela no alto
 * e um canteiro redondo com presentes. Tudo cabe em oito chamadas de desenho.
 */
const { PI, sin, cos, min, max, sqrt } = Math, TAU = PI * 2;
const { h: H, r: R, base: BASE, skirt: SKIRT } = XMAS_TREE;
const BASE_H = 0.9;
/** Raio da copa na altura y (camadas de galhos: a borda sobe e desce). */
const radiusAt = y => { const t = max(0, min(1, (y - SKIRT) / (H - SKIRT))); return R * (1 - t) ** 0.94 * (0.9 + 0.1 * cos(t * 11 * TAU)) + 0.12; };

export function buildXmasTree(cx) {
  const { u, v } = XMAS_TREE, rand = seeded(2512);
  const add = (mesh, order) => { mesh.position.set(u, 0, v); if (order) mesh.renderOrder = order; return cx.add(mesh); };

  // ---- galhos
  // Lambert e sem receber sombra: de perto os galhos cobrem a tela em várias camadas, e o material completo custava 4 ms
  const pine = new MeshLambertMaterial({ map: pineTexture(), alphaTest: 0.4, vertexColors: true, side: DoubleSide });
  pine.onBeforeCompile = shader => {             // a normal vem da copa, não do galho: a árvore recebe luz como um volume
    patchLit(shader, 0.3, true);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  pine.customProgramCacheKey = () => 'drift-pinheiro';
  const branches = new Mesh(branchGeometry(rand), pine);
  branches.castShadow = true;
  add(branches);

  // ---- tronco, miolo escuro, canteiro e presentes
  const solid = new ColorBuf(), gold = '#d9a322';
  solid.cyl(0, 0, 0, 0.75, 0.5, SKIRT + 3, '#4a3423', 12, false);
  for (let k = 0; k < 14; k++) {
    const y0 = SKIRT + 0.6 + k / 14 * (H - SKIRT - 1), y1 = SKIRT + 0.6 + (k + 1) / 14 * (H - SKIRT - 1);
    solid.cyl(0, y0, 0, radiusAt(y0) * 0.6, radiusAt(y1) * 0.6, y1 - y0, '#0b2212', 18, false);
  }
  const C = (r0, r1, y, h, color) => solid.cyl(0, y, 0, r0, r1, h, color, 40);
  C(BASE, BASE, 0, BASE_H - 0.18, '#a3161c'), C(BASE + 0.12, BASE + 0.12, BASE_H - 0.18, 0.18, '#eceae3'), C(BASE + 0.06, BASE + 0.06, 0, 0.16, '#eceae3');
  C(BASE - 0.3, BASE - 0.9, BASE_H, 0.1, '#f4f7fb'), C(1.9, 1.1, BASE_H + 0.1, 0.25, '#f4f7fb');
  for (let k = 0; k < 20; k++) { const a = k / 20 * TAU; solid.at(sin(a) * BASE, cos(a) * BASE, a).box(0, 0.3, 0.02, 0.16, 0.26, 0.05, gold); }
  const papers = [['#c8202a', gold], ['#1d6b3a', '#f1efe8'], ['#1f4fb5', '#f1efe8'], ['#f1efe8', '#c8202a'], [gold, '#a3161c'], ['#6a2a8c', gold]];
  for (let k = 0; k < 17; k++) {
    const a = (k + rand() * 0.5) / 17 * TAU, r = BASE - 1.15 - (k % 2) * 1.05, w = 0.7 + rand() * 0.55, d = 0.7 + rand() * 0.5, h = 0.5 + rand() * 0.65, [paper, bow] = papers[k % papers.length], y = BASE_H + 0.08;
    solid.at(sin(a) * r, cos(a) * r, a + (rand() - 0.5) * 0.9, y).box(0, 0, 0, w, h, d, paper).box(0, 0, 0, w + 0.02, h + 0.02, 0.13, bow).box(0, 0, 0, 0.13, h + 0.02, d + 0.02, bow);
    solid.box(0, h, 0, 0.34, 0.1, 0.12, bow, 0.7).box(0, h, 0, 0.34, 0.1, 0.12, bow, -0.7);
  }
  solid.at(0, 0);
  add(solid.mesh(cx.mat.solid));

  // ---- enfeites (bolas) pendurados na ponta dos galhos
  const balls = new InstancedMesh(new SphereGeometry(1, 14, 10), new MeshStandardMaterial({ roughness: 0.16, metalness: 0.75 }), 230), M = new Matrix4(), c = new Color();
  balls.material.onBeforeCompile = shader => patchLit(shader, 0.4);
  balls.material.customProgramCacheKey = () => 'drift-enfeite';
  for (let k = 0; k < balls.count; k++) {
    const t = 1 - sqrt(1 - (k + 0.5) / balls.count * 0.97), y = SKIRT + 0.5 + t * (H - SKIRT - 1.6), a = k * 2.39996, r = radiusAt(y) * 0.97, s = (0.3 - 0.12 * t) * (0.8 + rand() * 0.45);
    M.makeScale(s, s, s).setPosition(sin(a) * r, y - 0.15, cos(a) * r);
    balls.setMatrixAt(k, M), balls.setColorAt(k, c.set(['#d3121c', '#e0a51c', '#c9ced6', '#1c55c9', '#d3121c', '#0f8a3a'][k % 6]));
  }
  balls.computeBoundingSphere();
  add(balls);

  // ---- pisca-pisca em espiral, do pé à ponta
  const data = { count: 0, position: [], normal: [], seq: [] }, turns = 17;
  let a = 0;
  for (let y = SKIRT + 0.25; y < H - 0.6;) {
    const r = radiusAt(y) + 0.06, da = 0.52 / max(r, 0.5);
    data.position.push(sin(a) * r, y + (rand() - 0.5) * 0.22, cos(a) * r), data.normal.push(sin(a), 0.3, cos(a)), data.seq.push(data.count++);
    a += da, y += da / TAU * (H - SKIRT) / turns * (0.62 + 0.9 * (1 - (y - SKIRT) / (H - SKIRT)));
  }
  for (let k = 0; k < 90; k++) {                 // e uma volta na borda do canteiro
    const b = k / 90 * TAU;
    data.position.push(sin(b) * (BASE + 0.2), BASE_H - 0.09, cos(b) * (BASE + 0.2)), data.normal.push(sin(b), 0.2, cos(b)), data.seq.push(data.count++);
  }
  const lights = createBulbs(data, { size: 0.62, push: 0.35 });
  lights.setStyle('colorido:suave');
  add(lights.points, 5);

  // ---- estrela e os brilhos da noite
  const star = new Mesh(starGeometry(1.35, 0.56, 0.34), new MeshStandardMaterial({ color: 0xffc638, emissive: 0xffa51c, emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.4 }));
  star.position.set(u, H + 0.75, v);
  cx.add(star);
  const halo = new PanelBuf(), pool = new PanelBuf(), full = [0, 0, 1, 1];
  halo.panel(0, H + 0.75, 0, 7, 7, 0, full).panel(0, H + 0.75, 0, 7, 7, PI / 2, full);
  pool.floor(0, FLOOR_Y + 0.03, 0, 46, 46, 0, full);
  const glow = (color, opacity, off = 0) => new MeshBasicMaterial({ color, map: cx.materials.glow, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide, forceSinglePass: true, ...(off && { polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off }) });
  const night = [add(halo.mesh(glow(0xffb84a, 0.55), { receive: false }), 6), add(pool.mesh(glow(0xffa050, 0.2, -6), { receive: false }), 3)];

  let was = null;
  cx.updaters.push(() => {
    if (cx.night === was) return;
    was = cx.night;
    lights.setNight(was);
    star.material.emissiveIntensity = was ? 2.6 : 0.5;
    for (const m of night) m.visible = !!was;
  });
  // clareia os carros que passam em volta
  for (const k of [0, 1, 2]) { const p = cx.frame.world(u + sin(k / 3 * TAU) * R, v + cos(k / 3 * TAU) * R); cx.hw.lamps.add(p.x, 5.5, p.z, 20, LAMP.STREET); }
}

/** Galhos em espiral, mais curtos e mais de pé perto da ponta: cada um é uma tira dobrada que cai com o peso. */
function branchGeometry(rand) {
  const p = [], n = [], uv = [], col = [], idx = [], rings = 34;
  for (let q = 0; q < rings; q++) {
    const t = q / (rings - 1), y = SKIRT + 0.55 + t * (H - SKIRT - 0.9), r = radiusAt(y), count = Math.round(9 + 34 * (1 - t));
    for (let k = 0; k < count; k++) {
      const a = (k + rand() * 0.7 + q * 0.5) / count * TAU, L = min(r * 0.95, 2.6) * (0.9 + rand() * 0.22), out = r * (0.97 + rand() * 0.12), w = L * 0.42 * (0.85 + rand() * 0.3), droop = 0.24 + 0.2 * (1 - t) + rand() * 0.12, roll = (rand() - 0.5) * 0.9, shade = 0.82 + rand() * 0.3, first = p.length / 3;
      for (let j = 0; j <= 3; j++) {
        const f = j / 3, d = out - L + L * f, dy = L * (0.24 * f - droop * 1.5 * f * f), light = shade * (0.3 + 0.75 * f);
        for (const s of [-1, 1]) {
          p.push(sin(a) * d + cos(a) * w * s * cos(roll), y + dy + w * s * sin(roll), cos(a) * d - sin(a) * w * s * cos(roll));
          const l = Math.hypot(1, 0.5);
          n.push(sin(a) / l, 0.5 / l, cos(a) / l), uv.push(f, s < 0 ? 0 : 1), col.push(light, light, light);
        }
        if (j) { const i = first + j * 2; idx.push(i - 2, i, i - 1, i - 1, i, i + 1); }
      }
    }
  }
  const g = new BufferGeometry();
  for (const [name, data, size] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new Float32BufferAttribute(data, size));
  g.setIndex(idx), g.computeBoundingSphere();
  return g;
}

/** Estrela de cinco pontas com volume, de frente e de costas iguais. */
function starGeometry(outer, inner, depth) {
  const p = [], P = k => { const r = k % 2 ? inner : outer, a = k / 10 * TAU; return [sin(a) * r, cos(a) * r, 0]; };
  for (let k = 0; k < 10; k++) p.push(0, 0, depth, ...P(k + 1), ...P(k), 0, 0, -depth, ...P(k), ...P(k + 1));
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

/** Ramo de pinheiro deitado (da esquerda, no tronco, para a direita): raminhos com agulhas. */
function pineTexture() {
  const W = 512, S = 256, c = document.createElement('canvas'), g = c.getContext('2d', CPU_CANVAS), rand = seeded(88);
  c.width = W, c.height = S;
  g.fillStyle = 'rgba(30,66,34,.004)', g.fillRect(0, 0, W, S);                       // o vazio leva verde (sem contorno preto nos mipmaps)
  const twig = (x0, y0, x1, y1, len) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2.2), a = Math.atan2(y1 - y0, x1 - x0);
    for (let k = 0; k <= n; k++) for (const s of [-1, 1]) {
      const f = k / n, l = len * (0.75 + rand() * 0.4) * (1 - f * 0.35), b = a + s * (0.75 + rand() * 0.35), x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
      g.strokeStyle = `hsl(${128 + rand() * 24},${36 + rand() * 18}%,${15 + rand() * 17 + f * 5}%)`, g.lineWidth = 2.6;
      g.beginPath(), g.moveTo(x, y), g.lineTo(x + cos(b) * l, y + sin(b) * l), g.stroke();
    }
    g.strokeStyle = '#4b3a26', g.lineWidth = 2.5, g.beginPath(), g.moveTo(x0, y0), g.lineTo(x1, y1), g.stroke();
  };
  for (let k = 0; k < 11; k++) for (const s of [-1, 1]) {
    const x = 10 + k * 41, l = (S * 0.43) * (1 - (k / 11) ** 1.7 * 0.8) * (0.85 + rand() * 0.15);
    twig(x, S / 2, min(W - 14, x + l * 0.85), S / 2 + s * l, 21);
  }
  twig(0, S / 2, W - 22, S / 2, 24);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace, t.anisotropy = 4;
  return t;
}
