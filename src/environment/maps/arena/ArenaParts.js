import { BufferGeometry, Color, DataUtils, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShapeUtils, Vector2, Vector3 } from 'three';
import { createCanvasTexture } from '../../textures.js';
import { Atlas, PanelBuf, fitText, ColorBuf } from '../highway/DriftKit.js';
import { CELL, ROW, SEAT, WALL_AT, place, rowY } from './ArenaLayout.js';
import { FX, GlowBuf, chunked, glowMaterial, halfTexture, patchGlow } from './ArenaKit.js';

/** Peças que toda arena tem: piso, zebras, muros, arquibancadas, boxes, pórticos e placas. O tema (cx.theme.style) dá as cores e os remates. */
const { min, max, abs, hypot, sin, cos, atan2, PI, floor, ceil, round } = Math;

// ------------------------------------------------------------------ piso
/** Piso inteiro numa malha e num material: grão, borracha, linha de borda, poças e o reflexo das luzes saem do campo de distâncias. */
export function buildFloor(cx) {
  const { L, U, theme } = cx, F = L.field, S = theme.floor, half = L.spec.half;
  const rings = L.rings.map(r => r.map(p => new Vector2(p[0], p[1]))), size = r => abs(ShapeUtils.area(r));
  rings.sort((a, b) => size(b) - size(a));
  if (ShapeUtils.isClockWise(rings[0])) rings[0].reverse();
  for (const h of rings.slice(1)) if (!ShapeUtils.isClockWise(h)) h.reverse();
  const faces = ShapeUtils.triangulateShape(rings[0], rings.slice(1)), pts = rings.flat(), P = [], N = [], I = [];
  for (const p of pts) P.push(p.x, 0, p.y), N.push(0, 1, 0);
  for (const [a, b, c] of faces) (pts[b].x - pts[a].x) * (pts[c].y - pts[a].y) - (pts[b].y - pts[a].y) * (pts[c].x - pts[a].x) > 0 ? I.push(a, c, b) : I.push(a, b, c);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3)), g.setAttribute('normal', new Float32BufferAttribute(N, 3)), g.setIndex(I), g.computeBoundingSphere();
  // campo: R distância à borda, G afastamento do eixo (0 no meio, 1 na beirada), B na pista (1) ou no pátio (0)
  const data = new Uint16Array(F.nx * F.nz * 4), h = DataUtils.toHalfFloat, reach = half || 24;
  for (let j = 0; j < F.nz; j++) for (let i = 0; i < F.nx; i++) {
    const x = F.x0 + i * CELL, z = F.z0 + j * CELL, k = j * F.nx + i, d = F.d[k], n = d < 6 ? L.nearest(x, z) : null, lat = n ? hypot(n.x - x, n.z - z) / reach : 3;
    data.set([h(max(-60, min(60, d))), h(min(lat, 4)), h(lat < 1.15 ? 1 : 0), h(1)], k * 4);
  }
  const field = halfTexture(data, F.nx, F.nz), m = new MeshStandardMaterial({ color: S.color, roughness: S.roughness ?? 0.9, metalness: S.metalness ?? 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.onBeforeCompile = s => {
    patchGlow(s, U, { k: S.k ?? 1 });
    Object.assign(s.uniforms, { uField: { value: field }, uFieldBox: { value: [F.x0 - CELL / 2, F.z0 - CELL / 2, 1 / (F.nx * CELL), 1 / (F.nz * CELL)] }, uNoise: U.uNoise, uTime: U.uTime, uLine: { value: new Color(S.line) }, uTone: { value: new Color(S.tone || S.color) }, uShape: { value: [S.gloss ?? 0, S.wet ?? 0, S.lineGlow ?? 0, S.rubber ?? 0.75] } });
    // a luz própria do piso também escurece debaixo dos carros: sem isso eles pareciam flutuar
    s.fragmentShader = s.fragmentShader.replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('totalEmissiveRadiance += diffuseColor.rgb * (uAmbient', 'totalEmissiveRadiance += diffuseColor.rgb * mix(0.3, 1.0, getShadowMask()) * (uAmbient');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D uField, uNoise; uniform vec4 uFieldBox, uShape; uniform vec3 uLine, uTone; uniform float uTime; float gLine, gWet;`)
      .replace('#include <map_fragment>', `
  vec4 fd = texture2D(uField, (vAt.xz - uFieldBox.xy) * uFieldBox.zw), nA = texture2D(uNoise, vAt.xz * 0.0117), nB = texture2D(uNoise, vAt.zx * 0.063 + 0.3), nC = texture2D(uNoise, vAt.xz * 1.7);
  float far = exp(-length(vAt - cameraPosition) * 0.02), aa = fwidth(fd.r) + 0.001;
  diffuseColor.rgb = mix(diffuseColor.rgb, uTone, smoothstep(0.3, 0.8, nA.r * 0.6 + nB.a * 0.4)) * (0.86 + 0.28 * nB.g) * (1.0 + (nC.b - 0.5) * 0.55 * far);
  float groove = fd.b * (exp(-pow((fd.g - 0.34 - 0.2 * (nA.a - 0.5)) * 4.2, 2.0)) + 0.55 * exp(-pow((fd.g - 0.62) * 6.0, 2.0)));
  vec4 st = texture2D(uNoise, vec2(vAt.x + vAt.z, vAt.x - vAt.z) * vec2(0.021, 0.11));
  diffuseColor.rgb *= 1.0 - uShape.w * clamp(groove * (0.45 + 0.8 * st.g), 0.0, 0.92);
  float bound = abs(fd.r + 1.55) - 0.085; gLine = smoothstep(aa, -aa, bound) * (0.7 + 0.3 * nB.g);
  diffuseColor.rgb = mix(diffuseColor.rgb, uLine, gLine * 0.9);
  gWet = uShape.x * mix(1.0, smoothstep(0.42, 0.62, nA.a * 0.6 + nB.r * 0.5), uShape.y);
  ${S.glsl || ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.16, gWet * 0.85);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 to = normalize(vAt - cameraPosition); vec2 dir = normalize(to.xz + 1e-4); float graze = pow(1.0 - abs(to.y), 4.0), rip = (nB.g - 0.5) * 3.0 * uShape.y;
    vec3 mirror = glowAt(vAt.xz + dir * (5.0 + rip)) * 0.4 + glowAt(vAt.xz + dir * (14.0 + rip * 2.0)) * 0.35 + glowAt(vAt.xz + dir * 30.0) * 0.25;
    totalEmissiveRadiance += mirror * (gWet * (0.035 + 0.3 * graze)) + uLine * (gLine * uShape.z); }`);
  };
  m.customProgramCacheKey = () => 'arena-floor-' + L.spec.id;
  const mesh = new Mesh(g, m);
  mesh.receiveShadow = true, mesh.renderOrder = 0.5;
  cx.group.add(mesh), cx.textures.push(field);
}

/** Pontos da borda com a normal para fora, em passos curtos. */
function border(cx, walls, step, fn) {
  const F = cx.L.field, normals = new Map(), N = p => { let n = normals.get(p); if (!n) normals.set(p, n = F.normal(p[0], p[1])); return n; };
  let run = 0, ring = -1;
  for (const w of walls) {
    if (w.ring !== ring) ring = w.ring, run = 0;
    const [a, b] = [w.a, w.b], na = N(a), nb = N(b), len = hypot(b[0] - a[0], b[1] - a[1]), n = max(1, round(len / step));
    const at = t => { const nx = na[0] + (nb[0] - na[0]) * t, nz = na[1] + (nb[1] - na[1]) * t, l = hypot(nx, nz) || 1; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, nx: nx / l, nz: nz / l, s: run + len * t }; };
    for (let k = 0; k < n; k++) fn(at(k / n), at((k + 1) / n), run + len * (k + 0.5) / n);
    run += len;
  }
}
/** Quadrilátero entre dois pontos da borda: o e y são o afastamento para fora e a altura de cada quina. */
function strip(buf, p, q, o0, y0, o1, y1, color) {
  const P = (r, o, y) => [r.x + r.nx * o, y, r.z + r.nz * o], a = P(p, o0, y0), b = P(q, o0, y0), c = P(q, o1, y1), d = P(p, o1, y1);
  buf.quad(a, b, c, d, color);
}

export function buildBorders(cx) {
  const { L, solid, neon, theme } = cx, W = theme.style.wall, K = theme.floor.kerb, h = W.h || 1.02, half = L.spec.half, kerbs = cx.kerb;
  solid.at(0, 0), neon.at(0, 0), kerbs.at(0, 0);
  border(cx, L.walls, 3, (p, q, s) => {
    const c = W.colors[floor(s / (W.panel || 3)) % W.colors.length];
    strip(solid, p, q, -0.32, 0, -0.32, 0.22, W.base || c), strip(solid, p, q, -0.32, 0.22, -0.14, 0.42, W.base || c);
    strip(solid, p, q, -0.14, 0.42, -0.1, h, c), strip(solid, p, q, -0.1, h, 0.26, h, W.top || c), strip(solid, p, q, 0.26, h, 0.3, -(W.depth ?? 0.8), W.base || c);
    if (W.neon) { neon.fx(W.neon.mode ?? 0, W.neon.power ?? 1.6, W.neon.mode === FX.CHASE ? s / 60 : 0); strip(neon, p, q, -0.115, h - 0.14, -0.108, h - 0.05, W.neon.hex); }
  });
  if (K) border(cx, L.walls, 1.6, (p, q, s) => {
    const n = L.nearest(p.x, p.z);
    if (half && hypot(n.x - p.x, n.z - p.z) > half + 3.5) return;
    strip(kerbs, p, q, -1.42, 0.012, -0.4, 0.012, K[floor(s / 1.6) % K.length]);
  });
}

// ------------------------------------------------------------------ arquibancadas
const zf = k => -(0.45 + k * ROW);
export function buildStands(cx) {
  const { L, theme, solid, steel, neon, U } = cx, S = theme.style.stand, strips = { p: [], n: [], uv: [], i: [] };
  for (const s of L.stands) {
    const A = solid.at(s.x, s.z, s.rot), T = steel.at(s.x, s.z, s.rot), G = neon.at(s.x, s.z, s.rot), H = s.w / 2, D = s.depth, n = s.rows, y0 = rowY(0), aisle = s.w > 16 ? 0.7 : 0;
    // frente com a faixa da casa e o LED
    A.quad([-H, 0, 0], [H, 0, 0], [H, 0.35, 0], [-H, 0.35, 0], S.dark), A.quad([-H, 0.35, 0], [H, 0.35, 0], [H, y0 + 0.25, 0], [-H, y0 + 0.25, 0], S.trim);
    A.quad([-H, y0 + 0.25, 0], [H, y0 + 0.25, 0], [H, y0 + 0.25, -0.16], [-H, y0 + 0.25, -0.16], S.step), A.quad([H, y0, -0.16], [-H, y0, -0.16], [-H, y0 + 0.25, -0.16], [H, y0 + 0.25, -0.16], S.dark);
    A.quad([-H, y0, -0.16], [H, y0, -0.16], [H, y0, zf(0)], [-H, y0, zf(0)], S.base);
    if (S.led) G.fx(S.led.mode ?? FX.BREATHE, S.led.power ?? 1.8, s.index * 0.21).box(0, y0 + 0.06, 0.03, s.w - 0.3, 0.09, 0.05, S.led.hex);
    for (let k = 0; k < n; k++) {
      const y = rowY(k), a = zf(k), b = k === n - 1 ? -D : zf(k + 1), seat = S.seats[(k + s.index) % S.seats.length];
      if (k) A.quad([-H, rowY(k - 1), a], [H, rowY(k - 1), a], [H, y, a], [-H, y, a], S.dark);
      A.quad([-H, y, a], [H, y, a], [H, y, b], [-H, y, b], k % 2 ? S.base : S.step);
      A.quad([H, 0, a], [H, 0, b], [H, y, b], [H, y, a], S.base), A.quad([-H, 0, b], [-H, 0, a], [-H, y, a], [-H, y, b], S.base);
      for (const [x0, x1] of aisle ? [[-H + 0.45, -aisle], [aisle, H - 0.45]] : [[-H + 0.45, H - 0.45]]) {
        const w = x1 - x0, x = (x0 + x1) / 2;
        A.box(x, y + 0.36, a - 0.74, w, 0.07, 0.42, seat), A.box(x, y + 0.43, a - 0.93, w, 0.36, 0.05, seat);
        // plateia vista de longe: uma tira com gente pintada por fileira
        const u0 = (s.index * 7 + k * 5) % 32 / 32, uw = w / SEAT / 32, v0 = (k + s.index) % 4 / 4, i = strips.p.length / 3;
        for (const [px, py, u, v] of [[x0, y + 0.36, u0, v0 + 0.004], [x1, y + 0.36, u0 + uw, v0 + 0.004], [x1, y + 1.44, u0 + uw, v0 + 0.246], [x0, y + 1.44, u0, v0 + 0.246]]) {
          const q = place(s, px, a - 0.66);
          strips.p.push(q.x, py, q.z), strips.n.push(sin(s.rot), 0, cos(s.rot)), strips.uv.push(u, v);
        }
        strips.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
      }
      if (aisle) A.box(0, y, b + 0.2, aisle * 2 - 0.2, 0.22, 0.38, S.step), S.stairs && G.fx(0, 1.1).box(0, y + 0.02, a - 0.015, aisle * 2 - 0.2, 0.05, 0.04, S.stairs);
    }
    const top = rowY(n - 1) + 1.1;
    A.box(0, 0, -D - 0.12, s.w, top, 0.24, S.back || S.base);
    A.quad([H, 0, 0], [H, 0, zf(0)], [H, y0, zf(0)], [H, y0 + 0.25, 0], S.base), A.quad([-H, 0, zf(0)], [-H, 0, 0], [-H, y0 + 0.25, 0], [-H, y0, zf(0)], S.base);
    // guarda-corpo, corrimões e a tela de proteção entre a plateia e a pista
    const bar = (a, b, t = 0.05) => T.bar(a, b, t, S.steel || '#8c949e');
    for (const x of [-H + 0.05, H - 0.05]) for (const o of [0.55, 1]) bar([x, y0 + o, -0.2], [x, rowY(n - 1) + o, zf(n - 1) - 0.3]);
    if (S.net !== false) {
      for (let x = -H; x <= H + 0.01; x += s.w / ceil(s.w / 4)) bar([x, 0, 0.55], [x, 3.4, 0.55], 0.08), bar([x, 3.4, 0.55], [x, 3.9, 0.95], 0.08);
      for (let y = 1.3; y < 3.5; y += 0.42) bar([-H, y, 0.55], [H, y, 0.55], 0.022);
      bar([-H, 3.9, 0.95], [H, 3.9, 0.95], 0.03);
    }
    if (S.roof) roof(cx, s, A, T, G, S, top);
    theme.stand?.(cx, s, A, T, G);
  }
  // material da plateia pintada: some de perto, onde entram as figuras de verdade
  const tex = createCanvasTexture(1024, 256, paintCrowd), m = glowMaterial(U, { map: tex, alphaTest: 0.5, side: DoubleSide, roughness: 1 }, { k: S.crowdLight ?? 1, drop: 0.03 }), glow = m.onBeforeCompile;
  m.onBeforeCompile = sh => {
    glow(sh), sh.uniforms.uTime = U.uTime, sh.uniforms.uCheer = U.uCheer;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime, uCheer;')
      .replace('#include <map_fragment>', `float who = floor(vMapUv.x * 32.0) + floor(vMapUv.y * 4.0) * 57.0, beat = fract(sin(who * 12.9898) * 43758.5453);
  float away = length(vAt - cameraPosition); if (away < ${(CROWD_NEAR - 8).toFixed(1)} + beat * 10.0) discard;
  vec2 cu = vMapUv; float lift = (0.004 + 0.045 * uCheer * step(beat, uCheer * 1.2)) * abs(sin(uTime * (4.0 + beat * 3.0) + beat * 40.0)); float band = floor(cu.y * 4.0) / 4.0; cu.y = max(band + 0.002, cu.y - lift);
  vec4 sampledDiffuseColor = texture2D(map, cu); diffuseColor *= sampledDiffuseColor;`);
  };
  m.customProgramCacheKey = () => 'arena-crowd-strip';
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(strips.p, 3)), g.setAttribute('normal', new Float32BufferAttribute(strips.n, 3)), g.setAttribute('uv', new Float32BufferAttribute(strips.uv, 2)), g.setIndex(strips.i), g.computeBoundingSphere();
  cx.group.add(new Mesh(g, m));
}
/** Até quantos metros a plateia é feita das figuras em 3D (DriftCrowd); depois, das tiras pintadas. */
export const CROWD_NEAR = 78;

function paintCrowd(g, w, h) {
  const shirts = ['#d8d8d4', '#c42b2b', '#2b57c4', '#e0b02c', '#1d1f24', '#3a8a4a', '#8a3a8f', '#e87a2a', '#5a6270', '#f0efe9', '#1f7f8c', '#a8b4c4'], skin = ['#e8b894', '#c98f64', '#8f5a38', '#5d3a24', '#f0c8a8'], hair = ['#17120f', '#3a2415', '#6a4a22', '#0c0c0e', '#8a8a88'];
  let s = 9; const R = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296, pick = a => a[floor(R() * a.length)];
  for (let r = 0; r < 4; r++) for (let k = 0; k < 32; k++) {
    if (R() < 0.13) continue;
    const x = k * 32 + 16 + (R() - 0.5) * 4, y = (r + 1) * 64, tall = 48 + R() * 9, c = pick(shirts), sk = pick(skin), up = R() < 0.24;
    g.fillStyle = c, g.beginPath(), g.roundRect(x - 11, y - tall + 19, 22, tall - 18, [8, 8, 0, 0]), g.fill();
    g.strokeStyle = c, g.lineWidth = 5, g.lineCap = 'round';
    if (up) for (const q of [-1, 1]) g.beginPath(), g.moveTo(x + q * 9, y - tall + 24), g.lineTo(x + q * 13, y - tall + 9), g.stroke(), g.fillStyle = sk, g.fillRect(x + q * 13 - 2, y - tall + 3, 5, 5);
    g.fillStyle = 'rgba(0,0,0,.25)', g.fillRect(x - 11, y - 14, 22, 14);
    g.fillStyle = sk, g.beginPath(), g.ellipse(x, y - tall + 11, 6, 7.5, 0, 0, 7), g.fill();
    g.fillStyle = pick(hair), g.beginPath(), g.ellipse(x, y - tall + 8, 6.6, 6, 0, PI, 0), g.fill();
  }
}

function roof(cx, s, A, T, G, S, top) {
  const H = s.w / 2 + 0.4, zr = -s.depth - 0.8, z1 = 1.4, yb = top + 2.2, ya = yb + 1.5, y = z => yb + (ya - yb) * (z - zr) / (z1 - zr);
  A.quad([-H, y(z1) + 0.2, z1], [H, y(z1) + 0.2, z1], [H, y(zr) + 0.2, zr], [-H, y(zr) + 0.2, zr], S.roof), A.quad([H, y(z1), z1], [-H, y(z1), z1], [-H, y(zr), zr], [H, y(zr), zr], S.under || S.dark);
  A.box(0, ya - 0.35, z1, s.w + 0.9, 0.62, 0.14, S.trim, 0, true);
  for (const x of [-s.w / 2 + 0.6, 0, s.w / 2 - 0.6]) T.box(x, 0, -s.depth - 0.5, 0.34, y(-s.depth) - 0.1, 0.34, S.steel || '#59616b'), T.bar([x, y(zr) - 0.15, zr], [x, y(z1) - 0.15, z1], 0.2, S.steel || '#59616b'), T.bar([x, top - 0.6, -s.depth - 0.4], [x, y(-3) - 0.2, -3], 0.13, S.steel || '#59616b');
  if (S.led) G.fx(S.led.mode ?? FX.BREATHE, (S.led.power ?? 1.8) * 1.1, s.index * 0.21 + 0.5).box(0, ya - 0.44, z1 + 0.02, s.w + 0.7, 0.09, 0.14, S.led.hex, 0, true);
  if (S.lamp) for (let x = -s.w / 2 + 3; x < s.w / 2; x += 6) G.fx(0, 1.5).box(x, y(-3) - 0.1, -3, 1.6, 0.06, 0.16, S.lamp, 0, true);
  const c = place(s, 0, -4);
  if (S.lamp) cx.glow.add(c.x, c.z, s.w * 0.62, S.lamp, 0.5);
}

// ------------------------------------------------------------------ boxes
export function buildPits(cx) {
  const { theme, solid, steel, neon, signs, screens, L } = cx, S = theme.style.pit, H = 4, F = 5.35;
  for (const p of L.pits) {
    const A = solid.at(p.x, p.z, p.rot), T = steel.at(p.x, p.z, p.rot), G = neon.at(p.x, p.z, p.rot), W = p.width, D = p.d, at = (x, y, z) => { const q = place(p, x, z); return [q.x, y, q.z]; };
    A.box(0, 0, -D - 0.15, W + 0.6, F, 0.3, S.wall), A.box(0, H, -D / 2, W + 0.6, F - H, D, S.wall), A.quad([W / 2, H, 0], [-W / 2, H, 0], [-W / 2, H, -D], [W / 2, H, -D], S.ceiling || '#4b4e55');
    for (let k = 0; k <= p.n; k++) A.box(-W / 2 + k * p.w, 0, -D / 2, 0.3, H, D, k % p.n ? S.inner : S.wall), A.box(-W / 2 + k * p.w, 0, 0.12, 0.5, H, 0.34, S.pillar);
    A.box(0, H, 0.16, W + 0.8, F - H, 0.36, S.fascia);
    G.fx(S.led.mode ?? FX.CHASE, S.led.power ?? 1.8);
    for (let k = 0; k < p.n * 3; k++) G.fx(S.led.mode ?? FX.CHASE, S.led.power ?? 1.8, k / (p.n * 3)).box(-W / 2 + (k + 0.5) * p.w / 3, H + 0.03, 0.36, p.w / 3, 0.08, 0.06, S.led.hex);
    for (let k = 0; k < p.n; k++) {
      const x = -W / 2 + (k + 0.5) * p.w, back = -D + 0.02, r = cx.rand, accent = S.accents[k % S.accents.length];
      signs.panel(...at(x, H + 0.72, 0.36), 2.6, 0.78, p.rot, cx.rects['box' + (k % 12 + 1)]);
      G.fx(0, S.lampPower ?? 1.7).box(x, H - 0.09, -D * 0.36, p.w * 0.62, 0.07, 0.22, S.lamp, 0, true).box(x, H - 0.09, -D * 0.72, p.w * 0.62, 0.07, 0.22, S.lamp, 0, true);
      const c = place(p, x, -D * 0.45), f = place(p, x, 3);
      cx.glow.add(c.x, c.z, 8, S.lamp, 0.55), cx.glow.add(f.x, f.z, 7, S.led.hex, 0.35);
      if (k % 2 === 0) cx.lamps.add(c.x, H - 0.2, c.z, 12, 1);
      // fundo: painel do patrocinador, bancada com ferramentas, armário e pilhas de pneus
      A.box(x, 2.0, back + 0.05, p.w - 1.4, 1.5, 0.08, '#15171c'), signs.panel(...at(x, 2.75, back + 0.12), p.w - 1.7, 1.2, p.rot, cx.rects['sp' + k % cx.sponsors]);
      A.box(x - p.w * 0.18, 0, back + 0.45, p.w * 0.5, 0.88, 0.75, S.bench || '#3b4048').box(x - p.w * 0.18, 0.88, back + 0.45, p.w * 0.53, 0.07, 0.82, '#8a8f98');
      for (let j = 0; j < 4; j++) A.box(x - p.w * 0.38 + j * 0.72, 0.95, back + 0.4 + r() * 0.2, 0.16 + r() * 0.24, 0.12 + r() * 0.24, 0.2, ['#c4392c', '#2f6fc4', '#d9a32c', '#9aa0a8'][floor(r() * 4)]);
      A.box(x + p.w * 0.3, 0, back + 0.42, 1.15, 1.45, 0.7, accent); for (let j = 0; j < 5; j++) A.box(x + p.w * 0.3, 0.2 + j * 0.25, back + 0.78, 1.0, 0.03, 0.03, '#d4d8de');
      const stack = 3 + floor(r() * 2), tx = x + p.w * 0.36, tz = -D * 0.42;
      for (let j = 0; j < stack; j++) A.cyl(tx, j * 0.24, tz, 0.34, 0.34, 0.22, j % 2 ? '#1c1d20' : '#141517', 12);
      cx.block(p, x - p.w * 0.18, back + 0.45, p.w * 0.26, 0.42, 'bancada'), cx.block(p, x + p.w * 0.3, back + 0.42, 0.6, 0.38, 'armário'), cx.post(...at2(p, tx, tz), 0.36, 'pneus');
      cx.paint.floor(...at(x, 0.02, 1.7), 2.6, 0.95, p.rot + PI, cx.rects['nb' + (k % 12 + 1)]);
      cx.paint.floor(...at(x, 0.02, -2.6), p.w - 1.3, 4.6, p.rot + PI, cx.rects.bay);
    }
    screens.panel(...at(0, F + 1.55, 0.1), 15, 2.5, p.rot, cx.rects.name, { look: 2, colors: [theme.palette.a, theme.palette.b], hold: 1 });
    T.box(-6, F, -0.1, 0.2, 0.5, 0.2, '#50565f').box(6, F, -0.1, 0.2, 0.5, 0.2, '#50565f'), A.box(0, F + 0.2, -0.05, 15.4, 2.75, 0.2, '#101216');
    theme.pit?.(cx, p, A, T, G, F);
  }
}
const at2 = (o, x, z) => { const q = place(o, x, z); return [q.x, q.z]; };

// ------------------------------------------------------------------ pórticos, placas e pinturas
/** Distância do ponto (x, z) até sair da pista na direção (nx, nz). */
function toEdge(F, x, z, nx, nz) { let d = 1; while (d < 60 && F.at(x + nx * d, z + nz * d) < WALL_AT) d += 0.25; return d; }

export function buildGate(cx) {
  const { theme, solid, neon, screens, L } = cx, g = L.gate, S = theme.style.gate, w = g.half + 1.6, h = 7.2, A = solid.at(g.x, g.z, g.rot), G = neon.at(g.x, g.z, g.rot), at = (x, y, z) => { const q = place(g, x, z); return [q.x, y, q.z]; };
  // o portal: moldura funda, letreiro para quem sai e a cortina de luz que leva de volta
  for (const s of [-1, 1]) A.box(s * w, 0, -4.4, 1.5, h, 9.4, S.color), G.fx(S.mode ?? FX.CHASE, 2, s > 0 ? 0.5 : 0).box(s * (w - 0.78), 0.4, 0.2, 0.1, h - 0.8, 0.14, S.neon);
  A.box(0, h - 0.6, -4.4, w * 2 + 1.5, 1.9, 9.4, S.color, 0, true), A.box(0, 0, -9, w * 2, h, 0.3, '#050608');
  G.fx(S.mode ?? FX.CHASE, 2, 0.25).box(0, h - 0.72, 0.32, w * 2 - 1.5, 0.1, 0.1, S.neon);
  screens.panel(...at(0, h + 0.36, 0.34), w * 2 - 1, 1.5, g.rot, cx.rects.saida, { look: 2, colors: [theme.palette.b, theme.palette.a], hold: 1 });
  screens.panel(...at(0, h / 2 - 0.3, -6.2), w * 2 - 1.5, h - 0.6, g.rot, cx.rects.blank, { look: 1, colors: [theme.palette.a, theme.palette.b], hold: 0 });
  const c = place(g, 0, -1);
  cx.glow.add(c.x, c.z, 24, S.neon, 0.9);
  // pórtico de largada
  if (L.spec.half && theme.style.arch !== false) {
    const p = L.start, nx = cos(p.h), nz = -sin(p.h), l = toEdge(L.field, p.x, p.z, nx, nz) + 1.3, r = toEdge(L.field, p.x, p.z, -nx, -nz) + 1.3, o = { x: p.x, z: p.z, rot: p.h }, B = solid.at(p.x, p.z, p.h), N = neon.at(p.x, p.z, p.h), mid = (l - r) / 2, C = theme.style.arch?.color || S.color;
    for (const x of [l, -r]) B.box(x, 0, 0, 0.9, 7.6, 1.3, C), cx.block(o, x, 0, 0.45, 0.65, 'pórtico');
    B.box(mid, 6.3, 0, l + r + 0.9, 1.5, 0.9, C, 0, true);
    N.fx(FX.BREATHE, 1.8).box(mid, 6.22, 0, l + r, 0.08, 0.5, S.neon, 0, true);
    for (const f of [0, PI]) { const q = place(o, mid, f ? -0.5 : 0.5); screens.panel(q.x, 7.05, q.z, l + r - 1.6, 1.3, p.h + f, cx.rects.name, { look: 3, colors: [theme.palette.a, theme.palette.b], hold: f ? 1 : 0.6 }); }
    const q = place(o, mid, 0); cx.paint.floor(q.x, 0.02, q.z, l + r - 5.2, 1.4, p.h, cx.rects.checker);
    cx.lamps.add(q.x, 6, q.z, 18, 0), cx.glow.add(q.x, q.z, 14, S.neon, 0.6);
  }
}

/** Setas nas curvas, faixas de patrocinador atrás do muro e as pinturas do pátio. */
export function buildSigns(cx) {
  const { L, signs, steel, paint } = cx, n = L.line.length, F = L.field, free = (x, z, r) => !L.stands.some(s => hypot(s.x - x, s.z - z) < s.w / 2 + r) && !L.pits.some(p => hypot(p.cx - x, p.cz - z) < p.hw + 6);
  if (L.spec.half) for (let i = 0; i < n; i += 5) {
    const a = L.line[(i + n - 6) % n], b = L.line[(i + 6) % n], p = L.line[i], turn = atan2(sin(b.h - a.h), cos(b.h - a.h)) / 24, out = turn > 0 ? -1 : 1, nx = cos(p.h) * out, nz = -sin(p.h) * out;
    const d = toEdge(F, p.x, p.z, nx, nz) + 0.95, x = p.x + nx * d, z = p.z + nz * d;
    if (d > L.spec.half + 5 || F.at(x, z) < 0.6) continue;
    if (abs(turn) > 1 / 46) {
      const yaw = p.h + PI + out * -0.5;
      signs.panel(x, 1.62, z, 1.5, 0.95, yaw, cx.rects[out > 0 ? 'curvaE' : 'curvaD']), steel.at(x, z, yaw).box(0, 0, -0.06, 0.08, 2.1, 0.06, '#50565f').box(0, 1.12, -0.04, 1.56, 1, 0.05, '#1a1c21');
    } else if (i % 15 === 0 && free(x, z, 4)) {
      const yaw = atan2(-nx, -nz);
      signs.panel(x, 1.75, z, 5, 0.84, yaw, cx.rects['sp' + i / 15 % cx.sponsors]), steel.at(x, z, yaw).box(0, 1.3, -0.05, 5.1, 0.92, 0.06, '#1a1c21').box(-2, 0, -0.06, 0.09, 1.4, 0.09, '#50565f').box(2, 0, -0.06, 0.09, 1.4, 0.09, '#50565f');
    }
  }
  for (const p of L.pits) { const q = place(p, 0, 10.5); paint.floor(q.x, 0.02, q.z, 26, 4.6, p.rot + PI, cx.rects.floorName); }
}

const board = (A, R, name, w, h, bg, fg, text, { size = 0.62, border, font } = {}) => {
  R[name] = A.add(name, w, h, g => { if (bg) g.fillStyle = bg, g.fillRect(0, 0, w, h); if (border) g.strokeStyle = border, g.lineWidth = h * 0.06, g.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14); g.fillStyle = fg, fitText(g, text, w / 2, h * 0.54, w * 0.88, h * size, font); });
};
export function buildAtlas(spec, theme) {
  const A = new Atlas(2048), R = {}, { a, b } = theme.palette, dark = theme.palette.dark || '#0c0d12', bold = 'italic 900 {}px "Arial Black", Arial, sans-serif';
  board(A, R, 'name', 1536, 256, null, '#ffffff', spec.name.toUpperCase(), { size: 0.72, font: bold });
  R.blank = A.add('blank', 16, 16, () => {});
  board(A, R, 'saida', 1024, 150, null, '#ffffff', '← SAÍDA · ILHA DO DRIFT', { size: 0.6 });
  R.checker = A.add('checker', 512, 64, (g, w, h) => { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) g.fillStyle = (i + j) % 2 ? '#0c0c0e' : '#f5f5f2', g.fillRect(i * w / 32, j * h / 4, w / 32, h / 4); });
  theme.sponsors.forEach(([t, bg, fg], i) => board(A, R, 'sp' + i, 500, 84, bg, fg, t));
  for (let k = 1; k <= 12; k++) board(A, R, 'box' + k, 250, 76, dark, k % 2 ? a : b, 'BOX ' + String(k).padStart(2, '0'), { size: 0.74 });
  for (let k = 1; k <= 12; k++) board(A, R, 'nb' + k, 160, 60, null, theme.floor.line, String(k).padStart(2, '0'), { size: 0.95 });
  board(A, R, 'floorName', 1200, 210, null, theme.floor.line, spec.name.toUpperCase(), { size: 0.78, font: bold });
  R.bay = A.add('bay', 256, 200, (g, w, h) => { g.strokeStyle = theme.floor.line, g.lineWidth = 7, g.globalAlpha = 0.8, g.beginPath(), g.moveTo(5, 0), g.lineTo(5, h - 5), g.lineTo(w - 5, h - 5), g.lineTo(w - 5, 0), g.stroke(); });
  for (const [name, dir] of [['curvaE', -1], ['curvaD', 1]]) R[name] = A.add(name, 160, 100, (g, w, h) => {
    g.fillStyle = dark, g.fillRect(0, 0, w, h), g.strokeStyle = a, g.lineWidth = 20, g.lineJoin = 'miter';
    for (const o of [-26, 26]) g.beginPath(), g.moveTo(w / 2 + o - dir * 16, 14), g.lineTo(w / 2 + o + dir * 18, h / 2), g.lineTo(w / 2 + o - dir * 16, h - 14), g.stroke();
  });
  for (const [k, w, h, draw] of theme.art || []) R[k] = A.add(k, w, h, draw);
  return { texture: A.texture(), rects: R };
}

/** Junta tudo o que foi acumulado em malhas. */
export function finish(cx) {
  const { U, theme, group } = cx, S = theme.surface || {}, add = m => m && group.add(m);
  const solid = glowMaterial(U, { vertexColors: true, roughness: 0.86, metalness: 0.02, ...S.solid }, { wear: 1.4 }), steel = glowMaterial(U, { vertexColors: true, roughness: 0.42, metalness: 0.45 }), soft = glowMaterial(U, { vertexColors: true, roughness: 0.95, side: DoubleSide });
  chunked(cx.solid, solid).forEach(add), chunked(cx.steel, steel).forEach(add), chunked(cx.soft, soft).forEach(add), chunked(cx.shell, solid, { cast: false }).forEach(add);
  chunked(cx.kerb, glowMaterial(U, { vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }, { wear: 1.4 }), { cast: false, cell: 400 }).forEach(m => { m.renderOrder = 0.6, add(m); });
  chunked(cx.neon, cx.mat.neon, { cast: false, receive: false, cell: 160 }).forEach(add);
  add(cx.signs.mesh(new MeshBasicMaterial({ map: cx.atlas, color: new Color().setScalar(theme.signPower ?? 0.9) }), { receive: false }));
  const paint = cx.paint.mesh(glowMaterial(U, { map: cx.atlas, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: 0.85 }));
  if (paint) paint.renderOrder = 0.7, add(paint);
  add(cx.screens.build(U, cx.atlas)), add(cx.halos.build(U)), add(cx.flames.build(U)), add(cx.beams.build(U));
}
export { ColorBuf, GlowBuf, PanelBuf, Vector3 };
