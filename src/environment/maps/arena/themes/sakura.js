import { Color, IcosahedronGeometry, Mesh, PlaneGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FX, glowMaterial } from '../ArenaKit.js';
import { place } from '../ArenaLayout.js';
import { ColorBuf } from '../ArenaParts.js';
import { along, centerOf, clearance, instancesByCell, noise2, rockGeometry, scatterSpots, smooth, terrain } from './common.js';

/**
 * Castelo das Cerejeiras: fim de tarde na estrada de um castelo japonês em festa, com fosso, ponte vermelha, portais, lanternas de
 * papel e cerejeiras em flor. Referências: o castelo de Hirosaki na hanami (torre de três andares, fosso coberto de pétalas, ponte
 * vermelha, iluminação noturna) e os encontros de drift de Ebisu.
 */
const { sin, cos, PI, hypot, floor, abs, max } = Math;
const VERMILION = '#c8371f', WOOD = '#5a3d2a', WOOD2 = '#7a5638', PLASTER = '#efe6d6', TILE = '#4a5560', TILE2 = '#3c464f', STONE = '#8a857a', STONE2 = '#76716a', PAPER = '#ffcf87', GOLD = '#d8a83c';
const PINKS = ['#ffc4dc', '#ffb0ce', '#ffd8e6', '#f79ac0', '#ffe6ee'];

const SKY = `
  float up = max(h, 0.0); vec3 sd = normalize(vec3(-0.78, 0.13, -0.6)); float s = max(dot(d, sd), 0.0);
  colour = mix(vec3(0.95, 0.40, 0.22), vec3(0.46, 0.21, 0.36), smoothstep(0.0, 0.2, up)); colour = mix(colour, vec3(0.075, 0.10, 0.29), smoothstep(0.1, 0.55, up));
  colour += vec3(1.3, 0.62, 0.22) * pow(s, 7.0) * 0.55 + vec3(6.0, 3.4, 1.5) * smoothstep(0.99930, 0.99965, s) + vec3(1.6, 0.8, 0.35) * pow(s, 60.0) * 0.7;
  float c = fbm3(vec3(d.xz / (up + 0.16) * 0.75, 2.0)), e = fbm3(vec3(d.xz / (up + 0.16) * 0.75 + sd.xz * 0.14, 2.0)), veil = smoothstep(0.46, 0.7, c) * smoothstep(0.01, 0.1, h);
  colour = mix(colour, mix(vec3(0.5, 0.3, 0.42), vec3(1.55, 0.78, 0.55), clamp((c - e) * 6.0 + 0.45, 0.0, 1.0)), veil * 0.72);
  if (h < 0.0) colour = mix(vec3(0.72, 0.42, 0.36), vec3(0.16, 0.15, 0.14), smoothstep(0.0, 0.3, -h));`;

export const sakura = {
  palette: { a: '#ff8fbd', b: '#ffd27a', dark: '#2a1420' }, air: 0.7, ambient: [0.25, 0.2, 0.27], glow: 1.5,
  pulse: t => 1 + 0.025 * sin(t * 1.9) + 0.02 * sin(t * 4.3),
  atmosphere: { daylight: 0.18, sun: [-0.72, 0.5, -0.5], sunColor: '#ffbf8a', sunPower: 2.1, fog: '#a86a68', near: 120, far: 900, env: 0.55 },
  lamps: [new Color(0.32, 0.2, 0.09), new Color(0.3, 0.2, 0.12), new Color(0.34, 0.15, 0.15)], carLight: { min: 0.55, max: 1.3 }, signPower: 0.78,
  sky: SKY,
  around: SKY + `
  float t = 0.07 + 0.12 * noise3(vec3(cos(a * 6.2832), sin(a * 6.2832), 0.0) * 6.0); colour = mix(colour, mix(vec3(0.62, 0.30, 0.40), vec3(0.95, 0.62, 0.70), noise3(d * 14.0)), smoothstep(0.02, -0.02, h - t) * smoothstep(-0.02, 0.0, h));`,
  sponsors: [['CHÁ DA MONTANHA', '#f2e8d4', '#7a1f1a'], ['PNEUS TANUKI', '#7a1f1a', '#f6e2b8'], ['SAKURA SPEED', '#ff9ec4', '#4a1028'], ['OFICINA DO DAIMYŌ', '#2a2420', '#d8a83c'], ['LANTERNA RACING', '#c8371f', '#fff3dc'], ['MOTORES KOI', '#1f3a4a', '#f2e8d4']],
  floor: {
    color: '#55514f', tone: '#454241', line: '#efe6d8', kerb: ['#c43a28', '#efe6d8'], k: 0.85, gloss: 0.12, wet: 1, rubber: 0.7,
    // pétalas acumuladas nos cantos, sopradas para as beiradas
    glsl: `vec2 pc = vAt.xz * 7.0, pi = floor(pc); float ph = fract(sin(dot(pi, vec2(12.9898, 78.233))) * 43758.5453), pd = length((fract(pc) - 0.5 - 0.3 * (vec2(fract(ph * 17.0), fract(ph * 31.0)) - 0.5)) * vec2(1.0, 1.6));
  float heap = smoothstep(-3.4, 0.2, fd.r) * (0.25 + 0.9 * nA.a) + 0.05; float petal = step(1.0 - heap * 0.8, ph) * smoothstep(0.34, 0.26, pd); vec3 pk = mix(vec3(0.95, 0.55, 0.70), vec3(1.0, 0.82, 0.88), fract(ph * 7.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, pk * 0.85, mix(heap * 0.42, petal, far)); gLine *= 1.0 - 0.6 * petal * far;`,
  },
  style: {
    wall: { colors: [STONE, STONE2, '#918b80'], base: '#6a665e', top: '#a39d90', h: 0.98, panel: 2, neon: null },
    stand: { base: WOOD2, step: '#8a6646', dark: '#3e2a1c', trim: '#8f2418', seats: ['#a8352a', '#d8c4a0', '#8f2418'], back: WOOD, steel: '#6a4a30', led: { hex: '#ffb860', power: 0.9, mode: FX.STEADY }, roof: null, crowdLight: 0.9, stairs: null },
    pit: { wall: PLASTER, inner: '#d8ccb8', pillar: WOOD, fascia: '#3a2418', ceiling: '#6a4c34', led: { hex: '#ffb45a', mode: FX.STEADY, power: 1.1 }, lamp: '#ffd9a0', lampPower: 1.3, accents: ['#a8352a', '#2f5a6a', '#c89a3c'], bench: '#6a4a30' },
    gate: { color: '#7a2a1c', neon: '#ffb45a', mode: FX.BREATHE }, arch: { color: VERMILION },
  },

  /** Telhado de telha curva e lanternas penduradas em cada arquibancada. */
  stand(cx, s, A, T) {
    const H = s.w / 2, top = s.height + 3.4;
    for (const x of [-H + 0.4, 0, H - 0.4]) T.box(x, 0, -s.depth + 0.2, 0.32, top, 0.32, WOOD), A.box(x, 0, 0.9, 0.3, top - 0.2, 0.3, VERMILION);
    A.box(0, top - 0.4, 0.9, s.w + 0.6, 0.35, 0.3, VERMILION, 0, true);
    tiledRoof(A, 0, top, -s.depth / 2 + 0.4, H + 1.6, s.depth / 2 + 2, 2.6);
    for (let k = 0; k < 9; k++) { const x = -H + 0.9 + k * (s.w - 1.8) / 8, q = place(s, x, 1.2); lantern(cx, q.x, top - 1.35, q.z, 0.34, k % 2 ? '#ff6a4a' : PAPER); }
    const q = place(s, 0, 0); cx.glow.add(q.x, q.z, s.w * 0.7, PAPER, 0.45);
  },
  pit(cx, p, A, T, G, F) {
    const W = p.width / 2;
    tiledRoof(A, 0, F, -p.d / 2, W + 1.8, p.d / 2 + 2.2, 3.4);
    for (let k = 0; k <= p.n; k++) { const q = place(p, -W + k * p.w, 0.9); lantern(cx, q.x, 3.15, q.z, 0.36, k % 2 ? PAPER : '#ff6a4a'); }
    for (const s of [-1, 1]) A.box(s * (W + 5.5), 0, -5, 8, 7, 8, PLASTER), A.box(s * (W + 5.5), 0, -5, 8.4, 1, 8.4, STONE), tiledRoof(A, s * (W + 5.5), 7, -5, 5.6, 5.6, 2.4), A.box(s * (W + 5.5), 8.8, -5, 5, 3.4, 5, PLASTER), tiledRoof(A, s * (W + 5.5), 12.2, -5, 3.9, 3.9, 2.6);
  },

  build(cx) {
    const { U, group, rand } = cx, C = centerOf(cx), n = noise2(9), K = { x: -28, z: 8 };   // o castelo, no miolo grande
    const castleD = (x, z) => max(abs(x - K.x) - 21, abs(z - K.z) - 19), moat = (x, z) => { const d = castleD(x, z); return smooth(1.2, 3, d) * smooth(13, 10.5, d) * smooth(1.2, 3.2, clearance(cx, x, z)); };
    const pond = (x, z) => max(moat(x, z), smooth(15, 10, hypot(x + 175, z - 40)));
    const hill = (x, z) => { const r = hypot((x - C.x) / 1.2, z - C.z); return smooth(175, 330, r) * (26 + 78 * n(x * 0.0075, z * 0.0075, 4)); };
    const height = (x, z) => { const c = clearance(cx, x, z); return -0.06 + smooth(3.5, 22, c) * (n(x * 0.03, z * 0.03, 3) - 0.38) * 3.2 * (castleD(x, z) < 15 ? 0 : 1) - 2.2 * pond(x, z) + hill(x, z); };
    const grass = glowMaterial(U, { vertexColors: true, roughness: 1 }, { k: 0.9 }), before = grass.onBeforeCompile;
    grass.onBeforeCompile = s => { before(s), s.uniforms.uNoise = U.uNoise; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;').replace('#include <color_fragment>', `#include <color_fragment>
  vec4 g1 = texture2D(uNoise, vAt.xz * 0.027), g2 = texture2D(uNoise, vAt.xz * 0.31); diffuseColor.rgb *= 0.72 + 0.4 * g1.g + 0.3 * g2.b;
  float ph = fract(sin(dot(floor(vAt.xz * 9.0), vec2(12.9898, 78.233))) * 43758.5453), near = smoothstep(26.0, 7.0, length(vAt - cameraPosition)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.6, 0.72), smoothstep(0.42, 0.75, g1.a) * mix(0.3, step(0.62, ph) * 0.8, near) * step(vAt.y, 9.0));`); };
    grass.customProgramCacheKey = () => 'arena-sakura-grass';
    terrain(cx, { size: 1300, cells: 170, height, material: grass, paint: (x, z, y) => y > 30 ? (n(x * 0.02, z * 0.02) > 0.5 ? '#4a5a48' : '#5a5f5a') : y < -0.7 ? '#4a463c' : n(x * 0.06, z * 0.06, 2) > 0.52 ? '#6f7f45' : '#5d7340' });
    // água do fosso, com o tapete de pétalas
    const water = glowMaterial(U, { color: '#2f5560', roughness: 0.12, metalness: 0.1 }, { k: 1 }), w0 = water.onBeforeCompile;
    water.onBeforeCompile = s => { w0(s), s.uniforms.uNoise = U.uNoise, s.uniforms.uTime = U.uTime; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; uniform float uTime;').replace('#include <color_fragment>', `#include <color_fragment>
  vec2 f = vAt.xz + vec2(uTime * 0.09, uTime * 0.05); float raft = texture2D(uNoise, f * 0.03).a * 0.65 + texture2D(uNoise, f * 0.11).g * 0.4, ph = fract(sin(dot(floor(f * 6.0), vec2(12.9898, 78.233))) * 43758.5453), pet = smoothstep(0.5, 0.62, raft) * (0.55 + 0.45 * step(0.35, ph));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.93, 0.5, 0.66), vec3(1.0, 0.8, 0.87), ph), pet); float wetK = 1.0 - pet;`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.9, 0.12, wetK);'); };
    water.customProgramCacheKey = () => 'arena-sakura-water';
    for (const [x, z, w, d] of [[K.x, K.z, 72, 68], [-175, 40, 36, 36]]) { const m = new Mesh(new PlaneGeometry(w, d), water); m.rotation.x = -PI / 2, m.position.set(x, -0.95, z), m.renderOrder = 0.95, m.receiveShadow = true, group.add(m); }
    castle(cx, K.x, K.z);
    bridge(cx, K.x, K.z + 25.5, 0);
    pagoda(cx, 98, -42);

    // portais vermelhos por cima da pista e lanternas de pedra ao longo dela
    for (const t of [0.13, 0.31, 0.63, 0.8, 0.955]) torii(cx, t);
    along(cx, 24, 1, 1.9, (x, z, h, k) => (k % 2 ? stoneLantern : poleLantern)(cx, x, z, h));
    along(cx, 32, -1, 1.9, (x, z, h, k) => (k % 2 ? poleLantern : stoneLantern)(cx, x, z, h), { t0: 0.02 });
    // barracas do festival e varais de lanternas
    const taken = [{ x: K.x, z: K.z, r: 36 }, { x: 98, z: -42, r: 17 }], stalls = [];
    for (const s of scatterSpots(cx, 11, { r: 4.4, near: 14, far: 140, taken })) if (abs(height(s.x, s.z)) < 1.2) stall(cx, s.x, height(s.x, s.z), s.z, cx.L.field.normal(s.x, s.z, 4)), stalls.push(s);
    for (let k = 0; k < stalls.length - 1; k++) { const a = stalls[k], b = stalls[k + 1], d = hypot(a.x - b.x, a.z - b.z); if (d < 46) rope(cx, a, b, d); }

    // cerejeiras
    const trees = [], spots = [];
    along(cx, 13, 1, 6.5, (x, z) => spots.push([x, z])), along(cx, 17, -1, 6, (x, z) => spots.push([x, z]), { t0: 0.01 });
    for (const [x, z] of spots) { const c = clearance(cx, x, z); if (c > 4 && castleD(x, z) > 15.5 && taken.every(o => hypot(o.x - x, o.z - z) > o.r + 2.6)) trees.push([x, z, 0.85 + rand() * 0.45]), taken.push({ x, z, r: 2.5 }); }
    for (const s of scatterSpots(cx, 190, { r: 3.6, near: 120, far: 200, gap: 0.8, taken })) if (pond(s.x, s.z) < 0.05 && castleD(s.x, s.z) > 15) trees.push([s.x, s.z, 0.9 + rand() * 0.7]);
    const list = trees.map(([x, z, s]) => ({ x, y: height(x, z) - 0.15, z, s: [s, s * (0.9 + rand() * 0.25), s], ry: rand() * 6.28, color: PINKS[floor(rand() * PINKS.length)] }));
    const variants = [sakuraTree(1), sakuraTree(2), sakuraTree(3)], bark = glowMaterial(U, { color: '#4a3530', roughness: 1 }), bloom = blossom(U);
    variants.forEach((v, i) => { const part = list.filter((_, k) => k % 3 === i); instancesByCell(cx, v.wood, bark, part.map(o => ({ ...o, color: undefined })), { cell: 150 }), instancesByCell(cx, v.crown, bloom, part, { cell: 150 }); });
    // pinheiros escuros nos morros e pedras de jardim
    const pines = [];
    for (let k = 0; k < 1500 && pines.length < 420; k++) { const a = rand() * 6.28, r = 195 + rand() * 230, x = C.x + sin(a) * r * 1.2, z = C.z + cos(a) * r, y = height(x, z); if (y < 4 || y > 72) continue; const s = 0.8 + rand() * 0.9; pines.push({ x, y: y - 0.6, z, s: [s, s * (0.9 + rand() * 0.5), s], ry: rand() * 6, color: ['#3f5a40', '#4c6a48', '#35503c'][k % 3] }); }
    const cone = new ColorBuf().cyl(0, 0, 0, 0.5, 0.3, 2.2, '#5a4030', 5, false).cyl(0, 1.6, 0, 3.2, 1.2, 4, '#ffffff', 7, false).cyl(0, 4.4, 0, 2.5, 0.8, 3.6, '#ffffff', 7, false).cyl(0, 7, 0, 1.7, 0, 4, '#ffffff', 7, false).geometry();
    instancesByCell(cx, cone, glowMaterial(U, { vertexColors: true, roughness: 1 }, { k: 0.6 }), pines, { cell: 220, cast: false });
    const rocks = scatterSpots(cx, 46, { r: 1.7, near: 60, far: 150, taken }).map(s => { const k = 0.5 + rand() * 1.2; return { x: s.x, y: height(s.x, s.z), z: s.z, s: [k * 1.2, k * 0.8, k], ry: rand() * 6, color: rand() < 0.5 ? '#827d74' : '#6d6a63' }; });
    instancesByCell(cx, rockGeometry(4, 1), glowMaterial(U, { roughness: 1 }), rocks);
    cx.drifters.push(cx.drift({ count: 520, hexes: ['#ffc4d8', '#ffa8c6', '#ffe0ea'], size: 0.062, box: [64, 16, 64], velocity: [1.3, -0.95, 0.7], wobble: 1.1, kind: 1, power: 1.05 }));
  },
};

/** Telhado japonês de quatro águas com as pontas viradas para cima: meia largura, meia fundura e altura. */
function tiledRoof(A, x, y, z, hw, hd, h, ridge = 0.42) {
  const P = (i, j, o, yy) => [x + i * hw * o, y + yy, z + j * hd * o], steps = [[1, 0.42], [0.86, 0.3], [0.62, 0.95]];
  const rings = steps.map(([o, yy], k) => { const lift = k ? 0 : 0.34; return [P(-1, 1, o, yy * h * 0.4 + lift), P(0, 1, o, yy * h * 0.4 - (k ? 0 : 0.3)), P(1, 1, o, yy * h * 0.4 + lift), P(1, 0, o, yy * h * 0.4 - (k ? 0 : 0.3)), P(1, -1, o, yy * h * 0.4 + lift), P(0, -1, o, yy * h * 0.4 - (k ? 0 : 0.3)), P(-1, -1, o, yy * h * 0.4 + lift), P(-1, 0, o, yy * h * 0.4 - (k ? 0 : 0.3))]; });
  const rx = max(0, hw - hd * 0.9) / hw + 0.02, top = h, T = [[-rx, 0.03], [0, 0.03], [rx, 0.03], [rx, 0], [rx, -0.03], [0, -0.03], [-rx, -0.03], [-rx, 0]].map(([i, j]) => [x + i * hw, y + top, z + j * hd]);
  rings.push(T);
  for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < 8; k++) { const q = (k + 1) % 8; A.quad(rings[r][k], rings[r][q], rings[r + 1][q], rings[r + 1][k], (k + r) % 2 ? TILE : TILE2); }
  const low = rings[0]; for (let k = 0; k < 8; k++) { const q = (k + 1) % 8, a = low[k], b = low[q], D = v => [x + (v[0] - x) * 0.96, v[1] - 0.24, z + (v[2] - z) * 0.96]; A.quad(D(a), D(b), b, a, '#d8d0c0'), A.quad([x, y - 0.05, z], [x, y - 0.05, z], D(b), D(a), '#5a4030'); }
  A.box(x, y + top - 0.12, z, rx * hw * 2 + 0.5, ridge, 0.42, '#2e363d'); for (const s of [-1, 1]) A.box(x + s * (rx * hw + 0.2), y + top, z, 0.3, ridge + 0.5, 0.3, GOLD);
}
function lantern(cx, x, y, z, r, hex) { cx.neon.at(x, z).fx(FX.BREATHE, 1.25, cx.rand()).cyl(0, y, 0, r * 0.62, r, r * 0.8, hex, 8, false).cyl(0, y + r * 0.8, 0, r, r * 0.62, r * 0.8, hex, 8, false), cx.solid.at(x, z).box(0, y - 0.07, 0, r * 0.9, 0.08, r * 0.9, '#2a1c14').box(0, y + r * 1.6, 0, r * 0.9, 0.1, r * 0.9, '#2a1c14'), cx.halos.add(x, y + r * 0.8, z, r * 6.5, hex, 0.3); }
function poleLantern(cx, x, z, h) {
  cx.solid.at(x, z, h).box(0, 0, 0, 0.5, 0.35, 0.5, STONE).box(0, 0.35, 0, 0.18, 3.9, 0.18, WOOD).box(0, 3.95, 0.5, 0.14, 0.14, 1.5, VERMILION, 0, true);
  const q = place({ x, z, rot: h }, 0, 1); lantern(cx, q.x, 2.85, q.z, 0.4, PAPER), cx.glow.add(q.x, q.z, 12, PAPER, 0.75), cx.lamps.add(q.x, 3, q.z, 12, 0);
}
function stoneLantern(cx, x, z, h) {
  const A = cx.solid.at(x, z, h);
  A.cyl(0, 0, 0, 0.62, 0.5, 0.35, STONE2, 6), A.cyl(0, 0.35, 0, 0.24, 0.2, 1.1, STONE, 8), A.cyl(0, 1.45, 0, 0.3, 0.58, 0.25, STONE, 6), A.box(0, 1.7, 0, 0.62, 0.55, 0.62, STONE2), A.cyl(0, 2.25, 0, 0.82, 0.14, 0.42, STONE, 6), A.cyl(0, 2.65, 0, 0.13, 0.05, 0.28, STONE2, 6);
  const N = cx.neon.at(x, z, h).fx(FX.FIRE, 1.4, cx.rand()); for (let k = 0; k < 4; k++) N.box(sin(k * PI / 2) * 0.315, 1.8, cos(k * PI / 2) * 0.315, k % 2 ? 0.02 : 0.34, 0.34, k % 2 ? 0.34 : 0.02, '#ffb050');
  cx.halos.add(x, 1.98, z, 2, '#ffb050', 0.35), cx.glow.add(x, z, 9, '#ffb050', 0.65), cx.lamps.add(x, 2, z, 9, 0);
}
function torii(cx, t) {
  const { L } = cx, p = L.line[floor(t * L.line.length)], o = { x: p.x, z: p.z, rot: p.h }, w = L.spec.half + 2.7, A = cx.solid.at(p.x, p.z, p.h);
  for (const s of [-1, 1]) A.cyl(s * w, 0, 0, 0.85, 0.75, 0.9, '#2a2422', 12), A.cyl(s * w, 0.9, 0, 0.52, 0.44, 7.2, VERMILION, 12, false), cx.block(o, s * w, 0, 0.55, 0.55, 'portal');
  A.box(0, 6, 0, w * 2 + 1.6, 0.62, 0.5, VERMILION, 0, true);
  for (let k = -5; k < 5; k++) { const f = x => 7.9 + 0.55 * (x / (w + 2.4)) ** 2, a = k / 5 * (w + 2.4), b = (k + 1) / 5 * (w + 2.4); A.prism(a, b, [[0.45, 0], [0.45, 0], [0.5, 0.6], [-0.5, 0.6], [-0.45, 0]].map(([z, y]) => [z, f((a + b) / 2) + y]), VERMILION), A.prism(a, b, [[0.62, 0.6], [0.72, 0.95], [-0.72, 0.95], [-0.62, 0.6]].map(([z, y]) => [z, f((a + b) / 2) + y]), '#2a2422'); }
  A.box(0, 6.62, 0, 1.3, 1.4, 0.24, '#2a2422'), A.box(0, 6.72, 0.13, 1.05, 1.2, 0.05, GOLD), A.box(0, 6.72, -0.13, 1.05, 1.2, 0.05, GOLD);
  for (let k = -3; k <= 3; k++) { const q = place(o, k * w / 4, 0); lantern(cx, q.x, 4.7, q.z, 0.38, abs(k) % 2 ? PAPER : '#ff6a4a'); }
  cx.glow.add(p.x, p.z, 15, PAPER, 0.7), cx.lamps.add(p.x, 5, p.z, 16, 0);
}
/** Torre do castelo: base de pedra inclinada e andares que diminuem, cada um com o seu telhado. */
function castle(cx, x, z) {
  const A = cx.solid.at(x, z), G = cx.neon.at(x, z), base = (hw, hd, y0, h, k) => { const P = (i, j, o, y) => [i * (hw + o), y, j * (hd + o)]; for (const [a, b] of [[[-1, 1], [1, 1]], [[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]]]) for (let r = 0; r < 4; r++) { const f = t => k * (1 - t) ** 1.7; A.quad(P(...a, f(r / 4), y0 + h * r / 4), P(...b, f(r / 4), y0 + h * r / 4), P(...b, f((r + 1) / 4), y0 + h * (r + 1) / 4), P(...a, f((r + 1) / 4), y0 + h * (r + 1) / 4), r % 2 ? STONE : STONE2); } A.quad([-hw, y0 + h, hd], [hw, y0 + h, hd], [hw, y0 + h, -hd], [-hw, y0 + h, -hd], '#a39a84'); };
  base(18, 16, -2, 6.5, 3), base(12, 10.5, 4.5, 6, 2.2);
  let y = 10.5;
  for (const [hw, hd, h, rh] of [[10.4, 9, 4.6, 3], [8.6, 7.4, 4.2, 2.8], [6.7, 5.7, 3.9, 2.6], [4.9, 4.1, 3.7, 4.2]]) {
    A.box(0, y, 0, hw * 2, h, hd * 2, PLASTER), A.box(0, y, 0, hw * 2 + 0.15, h * 0.34, hd * 2 + 0.15, '#3a2c24');
    for (const [n, half, off, ry] of [[floor(hw * 0.9), hw, hd, 0], [floor(hd * 0.9), hd, hw, 1]]) for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const l = -half + (k + 0.5) * half * 2 / n; G.fx(FX.STEADY, 1.05), ry ? G.box(s * (off + 0.05), y + h * 0.48, l, 0.08, h * 0.28, 0.9, '#ffcb80') : G.box(l, y + h * 0.48, s * (off + 0.05), 0.9, h * 0.28, 0.08, '#ffcb80'); }
    tiledRoof(A, 0, y + h, 0, hw + 2.1, hd + 2.1, rh, 0.5);
    y += h + rh * 0.62;
  }
  for (const s of [-1, 1]) A.box(s * 3.4, y + 2.2, 0, 0.35, 1.4, 0.9, GOLD), A.box(s * 3.1, y + 3.2, 0, 0.3, 0.8, 0.4, GOLD);
  // muralha com guaritas nos cantos
  for (const [a, b, w, d] of [[0, 15.4, 35, 0.8], [0, -15.4, 35, 0.8], [17.4, 0, 0.8, 31], [-17.4, 0, 0.8, 31]]) if (b !== 15.4) A.box(a, 4.5, b, w, 2.2, d, PLASTER), A.box(a, 6.7, b, w + 0.6, 0.45, d + 0.8, TILE); else for (const s of [-1, 1]) A.box(s * 11, 4.5, b, 13, 2.2, d, PLASTER), A.box(s * 11, 6.7, b, 13.4, 0.45, d + 0.8, TILE);
  for (const i of [-1, 1]) for (const j of [-1, 1]) A.box(i * 15.6, 4.5, j * 13.6, 4.6, 4, 4.6, PLASTER), tiledRoof(A, i * 15.6, 8.5, j * 13.6, 3.4, 3.4, 2);
  for (const [i, j] of [[-1, 1], [1, 1], [-1, -1], [1, -1], [0, 1], [0, -1]]) cx.halos.add(x + i * 12, 9, z + j * 13, 15, '#ffb860', 0.2);
  cx.glow.add(x, z, 40, '#ffb860', 1.1);
}
/** Ponte vermelha em arco sobre o fosso. */
function bridge(cx, x, z, rot) {
  const A = cx.solid.at(x, z, rot), n = 12, L = 9, f = t => -0.2 + 3.4 * (1 - t * t) + 1.1 * (1 - t);
  for (let k = 0; k < n; k++) { const t0 = -1 + 2 * k / n, t1 = -1 + 2 * (k + 1) / n; A.prism(-2, 2, [[t1 * L, f(-t1) - 0.3], [t1 * L, f(-t1)], [t0 * L, f(-t0)], [t0 * L, f(-t0) - 0.3]].reverse(), '#8a5a3c'); for (const s of [-1, 1]) A.bar([s * 1.95, f(-t0) + 1, t0 * L], [s * 1.95, f(-t1) + 1, t1 * L], 0.16, VERMILION), A.bar([s * 1.95, f(-t0) + 0.5, t0 * L], [s * 1.95, f(-t1) + 0.5, t1 * L], 0.1, VERMILION), A.box(s * 1.95, f(-t0) - 0.1, t0 * L, 0.2, 1.3, 0.2, VERMILION); }
}
/** Pagode de cinco telhados no meio da praça redonda. */
function pagoda(cx, x, z) {
  const A = cx.solid.at(x, z), G = cx.neon.at(x, z);
  A.cyl(0, 0, 0, 7.4, 7, 0.8, STONE, 16), A.box(0, 0.8, 0, 8.4, 0.6, 8.4, STONE2);
  let y = 1.4;
  for (let k = 0; k < 5; k++) { const w = 3.1 - k * 0.38; A.box(0, y, 0, w * 2, 2.9, w * 2, PLASTER); for (const i of [-1, 1]) for (const j of [-1, 1]) A.box(i * w, y, j * w, 0.3, 2.9, 0.3, VERMILION); for (let q = 0; q < 4; q++) G.fx(FX.STEADY, 1.1).box(sin(q * PI / 2) * (w + 0.03), y + 0.7, cos(q * PI / 2) * (w + 0.03), q % 2 ? 0.05 : w * 0.9, 1.4, q % 2 ? w * 0.9 : 0.05, '#ffc878'); tiledRoof(A, 0, y + 2.9, 0, w + 1.7, w + 1.7, 1.7, 0.2); y += 4.1; }
  cx.steel.at(x, z).cyl(0, y + 0.5, 0, 0.16, 0.05, 5.4, GOLD, 8); for (let k = 0; k < 5; k++) cx.steel.at(x, z).cyl(0, y + 1.4 + k * 0.62, 0, 0.55 - k * 0.07, 0.55 - k * 0.07, 0.12, GOLD, 10);
  for (let k = 0; k < 10; k++) { const a = k / 10 * PI * 2; lantern(cx, x + sin(a) * 6.2, 1.5, z + cos(a) * 6.2, 0.36, k % 2 ? PAPER : '#ff6a4a'); }
  cx.glow.add(x, z, 34, '#ffc070', 1), cx.lamps.add(x, 5, z, 28, 0);
}
function stall(cx, x, y, z, nrm) {
  const rot = Math.atan2(-nrm[0], -nrm[1]), A = cx.solid.at(x, z, rot, y), S = cx.soft.at(x, z, rot, y), c = ['#a8352a', '#2f5a6a', '#c8832c'][floor(cx.rand() * 3)];
  A.box(0, 0, 0.6, 4.2, 0.95, 0.7, WOOD2), A.box(0, 0.95, 0.6, 4.4, 0.08, 0.9, '#a88054'); for (const i of [-1, 1]) for (const j of [-1, 1]) A.box(i * 2.05, 0, j * 1.3, 0.14, 2.7, 0.14, WOOD);
  for (let k = 0; k < 6; k++) S.quad([-2.4 + k * 0.8, 2.45, 1.9], [-1.6 + k * 0.8, 2.45, 1.9], [-1.6 + k * 0.8, 3.2, 0], [-2.4 + k * 0.8, 3.2, 0], k % 2 ? '#f0e6d2' : c), S.quad([-2.4 + k * 0.8, 3.2, 0], [-1.6 + k * 0.8, 3.2, 0], [-1.6 + k * 0.8, 2.5, -1.8], [-2.4 + k * 0.8, 2.5, -1.8], k % 2 ? '#f0e6d2' : c);
  const o = { x, z, rot }; for (const i of [-1.6, 0, 1.6]) { const q = place(o, i, 1.6); lantern(cx, q.x, y + 1.75, q.z, 0.26, i ? PAPER : '#ff6a4a'); }
  cx.glow.add(x, z, 11, PAPER, 0.8);
  (cx.people ||= []).push(...[[-0.7, -0.4, 0], [1.1, 2.6, PI], [-1.2, 2.9, PI * 0.9]].map(([i, j, h]) => { const q = place(o, i, j); return { u: q.x, v: q.z, y: y + 0.02, h: rot + h, standing: true, seed: cx.rand(), module: -1 }; }));
}
function rope(cx, a, b, d) { const n = floor(d / 3); for (let k = 1; k < n; k++) { const t = k / n, y = 5.4 - 1.5 * 4 * t * (1 - t); lantern(cx, a.x + (b.x - a.x) * t, y, a.z + (b.z - a.z) * t, 0.24, k % 2 ? PAPER : '#ff6a4a'); } for (const p of [a, b]) cx.solid.at(p.x + 2.6, p.z).box(0, -1, 0, 0.16, 7, 0.16, WOOD); }

/** Cerejeira: tronco torto com galhos e a copa em nuvens de flor. Três formatos, repetidos em instâncias. */
function sakuraTree(seed) {
  let s = seed * 97; const R = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296, wood = new ColorBuf(), crowns = [];
  const limb = (a, b, r0, r1) => { const n = 5, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(...d), f = d.map(v => v / l), u = abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], x = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]], xl = hypot(...x), X = x.map(v => v / xl), Y = [f[1] * X[2] - f[2] * X[1], f[2] * X[0] - f[0] * X[2], f[0] * X[1] - f[1] * X[0]], P = (o, r, k) => { const t = k / n * PI * 2; return [0, 1, 2].map(q => o[q] + (X[q] * cos(t) + Y[q] * sin(t)) * r); }; for (let k = 0; k < n; k++) wood.quad(P(a, r0, k), P(a, r0, k + 1), P(b, r1, k + 1), P(b, r1, k), '#ffffff'); };
  const top = [(R() - 0.5) * 0.7, 2.1, (R() - 0.5) * 0.7]; limb([0, -0.4, 0], top, 0.36, 0.25);
  for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28 + R() * 0.7, r = 1.7 + R() * 0.9, e = [top[0] + sin(a) * r, 3.4 + R() * 1.3, top[2] + cos(a) * r]; limb(top, e, 0.17, 0.07), crowns.push([...e, 1.25 + R() * 0.55]); }
  crowns.push([top[0], 5.1 + R() * 0.5, top[2], 1.75], [top[0] + (R() - 0.5) * 2, 4.4, top[2] + (R() - 0.5) * 2, 1.6]);
  const n = noise2(seed), blobs = crowns.map(([x, y, z, r]) => {
    const g = new IcosahedronGeometry(1, 2), p = g.attributes.position, shade = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), k = r * (0.8 + 0.42 * n(a * 2.3 + x + 5, c * 2.3 + b * 1.7 + 9, 2)), l = 0.7 + 0.3 * smooth(-0.8, 0.7, b); nor.set([a, b * 0.8 + 0.35, c], i * 3), p.setXYZ(i, x + a * k, y + b * k * 0.72, z + c * k), shade.set([l, l * 0.98, l], i * 3); }
    g.setAttribute('color', new Float32BufferAttribute(shade, 3)), g.setAttribute('normal', new Float32BufferAttribute(nor, 3)), g.deleteAttribute('uv');
    return g;
  }), crown = mergeGeometries(blobs);
  return { wood: wood.geometry(), crown };
}
/** Flores: a copa é furada e salpicada por ruído, e a luz atravessa as pétalas do lado do sol. */
function blossom(U) {
  const m = glowMaterial(U, { vertexColors: true, roughness: 1 }, { k: 0.9 }), before = m.onBeforeCompile;
  m.onBeforeCompile = s => { before(s), s.uniforms.uTime = U.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vO = position; float sway = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17; transformed.xz += vec2(sin(uTime * 1.1 + sway), cos(uTime * 0.9 + sway)) * 0.022 * max(position.y - 1.5, 0.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; float bh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }').replace('#include <color_fragment>', `#include <color_fragment>
  float away = length(vAt - cameraPosition), fine = smoothstep(46.0, 14.0, away); vec3 c1 = vO * 21.0; float b1 = bh(floor(c1)), b2 = bh(floor(vO * 4.0 + 3.0)), rim = abs(dot(normalize(vNormal), normalize(vViewPosition)));
  if (fine > 0.05 && rim < 0.42 * fine && b1 > rim * 2.0 + 0.25) discard;
  diffuseColor.rgb *= mix(1.0, 0.84 + 0.28 * b1, fine) * (0.97 + 0.05 * b2);`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(0.16, 0.10, 0.12);'); };
  m.customProgramCacheKey = () => 'arena-sakura-bloom';
  return m;
}
