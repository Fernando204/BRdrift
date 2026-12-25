import { Color, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { FX, glowMaterial } from '../ArenaKit.js';
import { place } from '../ArenaLayout.js';
import { along, centerOf, clearance, instancesByCell, noise2, rockGeometry, scatterSpots, smooth, terrain } from './common.js';

/** Arena Inferno: ruínas de tijolo negro na cratera de um vulcão ativo, com rios de lava, fogueiras e o chão rachado. */
const { sin, cos, hypot, max, PI, abs, floor } = Math;
const BRICK = '#3a302c', BRICK2 = '#4a3e38', STONE = '#5e5049', DARK = '#17120f', IRON = '#2a2a2e', LAVA = '#ff5410', FIRE = '#ff8a2a';

const SKY = `
  float up = max(h, 0.0), n = fbm3(d * vec3(2.6, 5.0, 2.6) + 3.0), m = fbm3(d * vec3(6.0, 11.0, 6.0) + 9.0);
  colour = mix(vec3(0.34, 0.055, 0.012), vec3(0.018, 0.006, 0.008), pow(up, 0.38));
  float smoke = smoothstep(0.38, 0.72, n * 0.7 + m * 0.35);
  colour = mix(colour, vec3(0.05, 0.016, 0.012) + vec3(0.42, 0.075, 0.012) * exp(-up * 5.0) * m, smoke * 0.85);
  colour += vec3(0.9, 0.2, 0.03) * exp(-up * 11.0) * (0.35 + 0.5 * n);
  if (h < 0.0) colour = mix(vec3(0.5, 0.11, 0.02), vec3(0.03, 0.012, 0.01), smoothstep(0.0, 0.35, -h));`;
const AROUND = SKY + `
  float r = noise3(vec3(cos(a * 6.2832), sin(a * 6.2832), 0.3) * 5.0); colour += vec3(2.6, 0.72, 0.12) * smoothstep(0.62, 0.8, r) * smoothstep(0.16, 0.05, abs(h - 0.07));
  if (h < 0.0) colour += vec3(1.1, 0.24, 0.03) * smoothstep(0.55, 0.75, fbm3(vec3(d.xz / max(-h, 0.08) * 1.2, 1.0)));`;

export const inferno = {
  palette: { a: '#ff5a1f', b: '#ffb347', dark: '#120a08' }, ambient: [0.27, 0.15, 0.12], glow: 1.9,
  pulse: t => 1 + 0.05 * sin(t * 2.1) + 0.035 * sin(t * 5.7) + 0.025 * sin(t * 11.3),
  atmosphere: { daylight: 0, sun: [-0.35, 0.8, 0.3], sunColor: '#ffb08a', sunPower: 0.55, fog: '#1e0a06', near: 110, far: 640, env: 0.22 },
  lamps: [new Color(0.36, 0.13, 0.03), new Color(0.3, 0.12, 0.035), new Color(0.34, 0.09, 0.015)], carLight: { min: 0.55, max: 2.1 }, signPower: 0.8,
  sky: SKY, around: AROUND,
  sponsors: [['FORJA NEGRA', '#170d0a', '#ff7a2a'], ['PNEUS BRASA', '#7a1408', '#ffd9a0'], ['MAGMA OIL', '#ff5a1f', '#160a06'], ['ENXOFRE 98 OCTANAS', '#2a1a10', '#ffc24a'], ['CINZAS RACING', '#3a3230', '#f0e4d8'], ['VULCANO TURBO', '#160a06', '#ff4a1a']],
  floor: {
    color: '#4a4341', tone: '#332e2d', line: '#c9a27c', kerb: ['#8f1d0e', '#2a211e'], k: 0.95, gloss: 0.25, wet: 1, rubber: 0.7,
    // rachaduras com brasa, só perto das beiradas
    glsl: `float ck = abs(texture2D(uNoise, vAt.xz * 0.021 + nB.rg * 0.03).a - 0.5), seam = smoothstep(0.016, 0.0, ck) * smoothstep(0.55, 0.75, nA.g) * smoothstep(-4.6, -1.2, fd.r);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01), smoothstep(0.045, 0.0, ck) * smoothstep(0.5, 0.75, nA.g) * 0.6 * smoothstep(-6.0, -1.2, fd.r)); gLine *= 1.0 - seam; diffuseColor.rgb += vec3(4.0, 0.7, 0.06) * seam * (0.7 + 0.3 * sin(uTime * 1.3 + vAt.x * 0.2));`,
  },
  style: {
    wall: { colors: [BRICK2, BRICK, BRICK2, '#4a1a10'], base: DARK, top: STONE, h: 1.05, panel: 3, neon: { hex: LAVA, power: 1.5, mode: FX.FIRE } },
    stand: { base: '#3a322e', step: '#443b36', dark: '#1c1614', trim: '#5e130a', seats: ['#7a1a0e', '#2c2624', '#942c12'], back: BRICK, steel: '#3c3836', led: { hex: '#ff6a1c', power: 1.5, mode: FX.FIRE }, crowdLight: 1.15, stairs: '#ff7a2a' },
    pit: { wall: BRICK, inner: '#4a413c', pillar: STONE, fascia: '#1d1614', ceiling: '#3a3330', led: { hex: LAVA, mode: FX.FIRE, power: 1.6 }, lamp: '#ffae62', accents: ['#8f1d0e', '#3b3532', '#b0501a'], bench: '#3b312c' },
    gate: { color: BRICK, neon: LAVA, mode: FX.FIRE, arch: true }, arch: { color: BRICK2 },
  },

  /** Brasão e tochas em cada arquibancada, como um pedaço de coliseu em ruínas. */
  stand(cx, s, A) {
    const H = s.w / 2, top = s.height + 1.1;
    for (let k = 0; k <= 4; k++) {
      const x = -H + k * s.w / 4, h = top + 1.6 + (k % 2 ? 2.8 : 0) + cx.rand() * 1.4;
      A.box(x, 0, -s.depth - 0.9, 1.7, h, 1.7, k % 2 ? BRICK : BRICK2), A.box(x, h, -s.depth - 0.9, 2.1, 0.45, 2.1, STONE);
      if (k < 4) A.box(x + s.w / 8, top - 0.2, -s.depth - 0.7, s.w / 4 - 1.6, 0.9 + cx.rand() * 1.5, 0.8, BRICK), A.box(x + s.w / 8, top + 0.1, -s.depth - 0.2, 1.4, 1.1, 0.1, '#6e160b');
      if (!(k % 2)) { const q = place(s, x, -s.depth - 0.9); fire(cx, q.x, h + 0.45, q.z, 1.7, 3.4, 15); }
    }
  },
  pit(cx, p, A, T, G, F) {
    const W = p.width / 2;
    for (let x = -W + 1.6; x < W; x += 3.2) if (abs(x) > 9) A.box(x, F, -0.4, 1.5, 1.1, 1.0, BRICK2), A.box(x, F, -p.d + 0.3, 1.5, 1.1, 1.0, BRICK2);
    for (const s of [-1, 1]) {                                       // torres nas pontas
      A.box(s * (W + 3.2), 0, -4, 6, 13, 7.5, BRICK), A.box(s * (W + 3.2), 13, -4, 7, 1, 8.5, STONE);
      for (let k = 0; k < 4; k++) A.box(s * (W + 3.2) - 2.6 + k * 1.75, 14, -0.4, 1, 1.3, 1, BRICK2);
      for (const y of [4, 8]) G.fx(FX.FIRE, 1.6, y * 0.1).box(s * (W + 3.2), y, -0.23, 1.1, 2.2, 0.06, '#ff7a24');
      const q = place(p, s * (W + 3.2), -4);
      fire(cx, q.x, 14, q.z, 3, 6, 22);
    }
  },

  build(cx) {
    const { L, U, group, solid, neon, rand, glow } = cx, n = noise2(5), C = centerOf(cx), white = { vertexColors: true, roughness: 1 };
    // terreno: chão queimado que afunda em canais de lava e sobe na borda da cratera
    const lava = (x, z) => { const c = clearance(cx, x, z); if (c < 5) return 0; const r = abs(n(x * 0.0125 + 3, z * 0.0125, 2) - 0.5) * 2, lake = hypot(x + 24, z + 12) < 34 ? 1 : 0; return smooth(5, 11, c) * max(smooth(0.2, 0.09, r), lake * smooth(36, 22, hypot(x + 24, z + 12))); };
    const rim = (x, z) => { const r = hypot((x - C.x) / 1.2, z - C.z); return smooth(165, 300, r) * (62 + 62 * n(x * 0.012, z * 0.012, 4)) * (1 - 0.35 * smooth(330, 440, r)); };
    const height = (x, z) => { const c = clearance(cx, x, z); return -0.1 + smooth(4, 20, c) * (n(x * 0.05, z * 0.05, 3) - 0.35) * 2.6 - 4.6 * lava(x, z) + rim(x, z); };
    const rock = glowMaterial(U, white, { k: 1.1, drop: 0.018 }), glowOf = rock.onBeforeCompile;
    rock.onBeforeCompile = s => {
      glowOf(s), s.uniforms.uNoise = U.uNoise, s.uniforms.uTime = U.uTime;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; uniform float uTime;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n vec4 q1 = texture2D(uNoise, vAt.xz * 0.03), q2 = texture2D(uNoise, vAt.zx * 0.21 + vAt.y * 0.05); diffuseColor.rgb *= 0.55 + 0.5 * q1.g + 0.45 * q2.b;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { float k = abs(texture2D(uNoise, vAt.xz * 0.0135 + q1.rg * 0.02).a - 0.5), hot = smoothstep(0.02, 0.0, k) * smoothstep(0.4, 0.7, q1.r) * smoothstep(40.0, 4.0, vAt.y);
    totalEmissiveRadiance += vec3(2.6, 0.42, 0.03) * hot * (0.7 + 0.3 * sin(uTime * 0.9 + vAt.x * 0.1)) + vec3(1.6, 0.3, 0.03) * smoothstep(-1.0, -2.3, vAt.y); }`);
    };
    rock.customProgramCacheKey = () => 'arena-inferno-rock';
    terrain(cx, { size: 980, cells: 190, height, material: rock, paint: (x, z, y) => (y > 14 ? '#2b2220' : y < -1 ? '#1a1210' : n(x * 0.08, z * 0.08, 2) > 0.55 ? '#332926' : '#241d1b') });
    // a lava: um plano só, por baixo do terreno
    const flow = new MeshBasicMaterial({ color: 0xffffff });
    flow.onBeforeCompile = s => {
      s.uniforms.uNoise = U.uNoise, s.uniforms.uTime = U.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vL = position.xy;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vL; uniform sampler2D uNoise; uniform float uTime;').replace('#include <color_fragment>', `
  vec2 w = texture2D(uNoise, vL * 0.011 + uTime * 0.0035).ra; float f = texture2D(uNoise, vL * 0.034 + w * 0.22 + vec2(uTime * 0.009, uTime * 0.004)).a, e = texture2D(uNoise, vL * 0.085 - w * 0.15 - uTime * 0.007).g;
  float hot = smoothstep(0.28, 0.78, f * 0.65 + e * 0.4); diffuseColor.rgb = mix(vec3(0.16, 0.012, 0.002), mix(vec3(1.7, 0.22, 0.012), vec3(3.4, 1.5, 0.28), smoothstep(0.55, 1.0, hot)), smoothstep(0.12, 0.6, hot));`);
    };
    flow.customProgramCacheKey = () => 'arena-lava';
    const lake = new Mesh(new PlaneGeometry(620, 520), flow);
    lake.rotation.x = -PI / 2, lake.position.set(C.x, -2.35, C.z), lake.renderOrder = 0.8;
    group.add(lake);
    for (let x = C.x - 240; x < C.x + 240; x += 9) for (let z = C.z - 200; z < C.z + 200; z += 9) { const v = lava(x, z); if (v > 0.55) glow.add(x, z, 27, LAVA, 0.24 * v); }

    // braseiros nos dois lados da pista
    along(cx, 30, 1, 2.6, (x, z, h, k) => brazier(cx, x, z, h, k % 3 === 0));
    along(cx, 44, -1, 2.6, (x, z, h) => brazier(cx, x, z, h, false), { t0: 0.02 });
    // ruínas: colunas partidas, arcos e muralha
    const taken = [];
    for (const s of scatterSpots(cx, 34, { r: 5.5, near: 34, far: 150, taken })) if (lava(s.x, s.z) < 0.1) ruin(cx, s.x, height(s.x, s.z), s.z, floor(rand() * 4), rand() * PI * 2);
    keep(cx, C.x - 6, C.z - 176, 0), keep(cx, C.x + 214, C.z + 6, -PI / 2);
    // vulcão com o topo aceso e fumaça
    const vx = C.x - 205, vz = C.z - 215, V = solid.at(vx, vz);
    V.cyl(0, 8, 0, 120, 19, 128, '#231a18', 14, false);
    for (let k = 0; k < 7; k++) { const a = 0.35 + k * 0.23 + rand() * 0.1, P = (r, y) => [sin(a + sin(y * 0.09 + k) * 0.05) * r, y, cos(a + sin(y * 0.09 + k) * 0.05) * r]; let y = 136; neon.at(vx, vz).fx(FX.BREATHE, 2.4, k * 0.2); for (let j = 0; j < 7 + k % 3; j++) { const y1 = y - 9, r0 = 19.4 + (136 - y) * 0.79, r1 = 19.4 + (136 - y1) * 0.79; neon.bar(P(r0, y), P(r1, y1), 2.6 - j * 0.2, j < 3 ? '#ff8a30' : LAVA), y = y1; } }
    cx.halos.add(vx, 142, vz, 88, '#ff4a10', 0.85, FX.FIRE, 0.2), cx.halos.add(vx, 138, vz, 30, '#ffb060', 0.9, FX.FIRE, 0.7);
    for (let k = 0; k < 4; k++) cx.flames.add(vx + (rand() - 0.5) * 18, 130, vz + (rand() - 0.5) * 18, 60 + k * 26, 120 + k * 46, k * 3.1, ['#8a3a1a', '#3a120a'], 1);
    for (let k = 0; k < 3; k++) cx.flames.add(vx + (k - 1) * 9, 131, vz, 22, 34, k * 1.7);
    // pedras
    const list = [];
    for (const s of scatterSpots(cx, 150, { r: 2.4, near: 60, far: 185, gap: 0.7, taken })) { const y = height(s.x, s.z), k = 0.7 + rand() * rand() * 5; list.push({ x: s.x, y: y - 0.2, z: s.z, s: [k, k * (0.8 + rand() * 0.9), k * (0.7 + rand() * 0.5)], ry: rand() * 7, color: rand() < 0.5 ? '#2a211f' : '#1c1615' }); }
    instancesByCell(cx, rockGeometry(3, 1), glowMaterial(U, { roughness: 1, flatShading: true }, { k: 1.2 }), list);
    // gêiseres de fogo na beira da lava
    for (let k = 0, got = 0; k < 900 && got < 16; k++) { const x = C.x + (rand() - 0.5) * 300, z = C.z + (rand() - 0.5) * 250, v = lava(x, z); if (v < 0.75) continue; got++, cx.flames.add(x, -2.4, z, 3 + rand() * 3, 5 + rand() * 6, rand() * 9), cx.halos.add(x, 1, z, 9, LAVA, 0.35, FX.FIRE, rand()); }
    cx.drifters.push(cx.drift({ count: 420, hexes: ['#ff7a1c', '#ffb040', '#ff4a10'], size: 0.055, box: [90, 26, 90], velocity: [0.7, 1.9, 0.4], wobble: 1.4, power: 2.6 }));
  },
};

function fire(cx, x, y, z, w, h, reach) {
  const seed = cx.rand() * 9;
  cx.flames.add(x, y - 0.1, z, w, h, seed), cx.flames.add(x, y - 0.1, z, w * 0.7, h * 0.7, seed + 3.3);
  cx.halos.add(x, y + h * 0.35, z, h * 1.5, FIRE, 0.42, FX.FIRE, seed % 1);
  cx.glow.add(x, z, reach, FIRE, 0.95);
}
function brazier(cx, x, z, h, tall) {
  const A = cx.solid.at(x, z, h), T = cx.steel.at(x, z, h), y = tall ? 4.6 : 2.3;
  A.box(0, 0, 0, 1.5, 0.5, 1.5, STONE), A.box(0, 0.5, 0, 1, y - 1, 1, BRICK), A.box(0, y - 0.5, 0, 1.35, 0.3, 1.35, STONE);
  T.cyl(0, y - 0.2, 0, 0.35, 0.8, 0.6, IRON, 8, false);
  cx.neon.at(x, z).fx(FX.FIRE, 1.8, cx.rand()).cyl(0, y + 0.24, 0, 0.62, 0.7, 0.05, '#ff6a18', 8);
  fire(cx, x, y + 0.3, z, tall ? 1.9 : 1.4, tall ? 3.3 : 2.3, tall ? 22 : 16);
  cx.lamps.add(x, y + 1.2, z, tall ? 24 : 18, 0);
}
function ruin(cx, x, y, z, kind, rot) {
  const A = cx.solid.at(x, z, rot, y - 0.4), r = cx.rand, col = (px, pz, h) => { A.box(px, 0, pz, 1.7, 0.6, 1.7, STONE), A.cyl(px, 0.6, pz, 0.68, 0.58, h, BRICK2, 10); if (h > 5) A.box(px, h + 0.6, pz, 1.6, 0.5, 1.6, STONE); };
  if (kind === 0) col(-2.4, 0, 3 + r() * 5), col(2.4, 0, 2 + r() * 3), A.box(0.6, 0, 2, 3.4, 1.1, 1.1, BRICK2, 0.5);
  else if (kind === 1) { for (const s of [-1, 1]) A.box(s * 2.9, 0, 0, 1.6, 6.4, 1.6, BRICK); for (let k = 0; k < 7; k++) { const a = PI * (k + 0.5) / 7; if (k === 4 && r() < 0.6) continue; A.box(cos(a) * 2.9, 6.1 + sin(a) * 2.9, 0, 1.5, 1.2, 1.5, k % 2 ? BRICK2 : BRICK); } }
  else if (kind === 2) for (let k = 0; k < 6; k++) A.box(-4 + k * 1.6, 0, 0, 1.62, 1.4 + r() * 4.2, 1.2, k % 2 ? BRICK : BRICK2);
  else { A.box(0, 0, 0, 3.4, 0.8, 3.4, STONE), A.box(0, 0.8, 0, 2.4, 0.7, 2.4, BRICK2), A.cyl(0, 1.5, 0, 1.15, 0.32, 8.5, BRICK, 4); cx.neon.at(x, z, rot, y - 0.4).fx(FX.BREATHE, 2, r()).box(0, 3.2, 0.93, 0.16, 3.6, 0.06, LAVA); }
}
/** Fortaleza em ruínas no fundo da cratera. */
function keep(cx, x, z, rot) {
  const A = cx.solid.at(x, z, rot, 4), G = cx.neon.at(x, z, rot, 4), r = cx.rand;
  for (let k = -4; k <= 4; k++) {
    const h = 15 + r() * 9; A.box(k * 13, 0, 0, 13.1, h, 5, k % 2 ? BRICK : '#241d1b');
    for (let j = 0; j < 4; j++) if (r() < 0.8) A.box(k * 13 - 4.8 + j * 3.2, h, 1.6, 1.7, 1.8, 1.4, BRICK2);
    G.fx(FX.FIRE, 1.5, r()).box(k * 13, 6, 2.56, 1.5, 3.6, 0.08, '#ff6a1e'), A.box(k * 13 + 6.5, 0, 1.4, 2, h * 0.82, 4.4, STONE);
  }
  for (const k of [-46, -16, 16, 46]) {
    const h = 27 + r() * 13;
    A.cyl(k, 0, 0, 7, 5.8, h, BRICK, 10), A.cyl(k, h, 0, 6.8, 6.8, 2, STONE, 10);
    if (abs(k) < 20) A.cyl(k, h + 2, 0, 6.2, 0.2, 13, '#1a1210', 10); else { const s = sin(rot), c = cos(rot); fire(cx, x + k * c, h + 6, z - k * s, 8, 14, 60); }
    for (const y of [9, 17]) G.fx(FX.FIRE, 1.7, r()).box(k, y, 6.5, 1.3, 3, 0.2, '#ff7a24');
  }
}
