import { Color, Mesh, PlaneGeometry } from 'three';
import { fitText } from '../../highway/DriftKit.js';
import { FX, glowMaterial, chunked } from '../ArenaKit.js';
import { place } from '../ArenaLayout.js';
import { ColorBuf } from '../ArenaParts.js';
import { along, centerOf, clearance } from './common.js';

/** Distrito Neon: rua molhada no pé de uma cidade cyberpunk, com letreiros, telões, trilho elevado e garoa. */
const { sin, cos, PI, hypot, floor, max, abs } = Math;
const PINK = '#ff2fa8', CYAN = '#22d8ff', PURPLE = '#9a4dff', GREEN = '#3dff9a', WALLS = ['#20222e', '#272a38', '#1c202a', '#2e2c3c'], STEEL = '#4a4e5e';
const HUES = [PINK, CYAN, PURPLE, GREEN];

const SKY = `
  float up = max(h, 0.0), n = fbm3(d * vec3(2.2, 5.0, 2.2) + 2.0);
  colour = mix(vec3(0.10, 0.03, 0.14), vec3(0.008, 0.008, 0.022), pow(up, 0.4));
  colour += mix(vec3(0.42, 0.05, 0.34), vec3(0.03, 0.2, 0.42), smoothstep(0.35, 0.65, noise3(vec3(cos(a * 6.283), 0.2, sin(a * 6.283)) * 2.0))) * exp(-up * 6.0) * (0.4 + 0.7 * n);
  colour = mix(colour, vec3(0.05, 0.03, 0.075), smoothstep(0.45, 0.75, n) * 0.6);
  for (int k = 0; k < 2; k++) { float N = k == 0 ? 70.0 : 44.0, id = floor(a * N + float(k) * 0.4), top = 0.03 + (k == 0 ? 0.13 : 0.2) * pow(hash(vec2(id, 3.0 + float(k))), 1.6);
    if (h < top) { vec2 w = vec2(a * N * 7.0, h * 95.0), c = floor(w), f = fract(w); float on = step(0.72, hash(c + float(k) * 9.0)) * step(0.25, f.x) * step(0.3, f.y);
      vec3 tint = hash(vec2(id, 8.0)) < 0.5 ? vec3(0.3, 0.75, 1.0) : hash(vec2(id, 9.0)) < 0.5 ? vec3(1.0, 0.35, 0.8) : vec3(1.0, 0.75, 0.45); colour = mix(vec3(0.05, 0.022, 0.075), vec3(0.018, 0.012, 0.035), float(k)) + tint * on * (k == 0 ? 0.28 : 0.55); } }
  if (h < 0.0) colour = vec3(0.03, 0.02, 0.05);`;

const SIGNS = [['RAMEN 24H', PINK], ['TURBO BAR', CYAN], ['HOTEL ZERO', PURPLE], ['PNEU & SOLDA', GREEN], ['ARCADE', PINK], ['SETOR 9', CYAN], ['CLUBE 404', PURPLE], ['DRIFT!', PINK], ['ÓLEO SINTÉTICO', GREEN], ['CÂMBIO PRETO', CYAN]];
const TALL = [['ドリフト', PINK], ['夜市', CYAN], ['電脳街', PURPLE], ['車', GREEN], ['酒場', PINK]];

export const neon = {
  palette: { a: '#ff2fa8', b: '#22d8ff', dark: '#0c0a16' }, ambient: [0.3, 0.25, 0.44], glow: 2.5,
  pulse: t => 1 + 0.03 * sin(t * 3.1) + 0.03 * sin(t * 7.7),
  atmosphere: { daylight: 0, sun: [0.3, 0.86, -0.4], sunColor: '#8a9cff', sunPower: 0.42, fog: '#150a22', near: 80, far: 560, env: 0.4 },
  lamps: [new Color(0.32, 0.08, 0.24), new Color(0.2, 0.2, 0.25), new Color(0.06, 0.24, 0.33)], carLight: { min: 0.6, max: 1.9 }, signPower: 1.15,
  sky: SKY,
  around: SKY + `
  float k = floor(a * 26.0), u = fract(a * 26.0); vec3 hue = 0.55 + 0.45 * cos(6.2832 * (hash(vec2(k, 2.0)) * 0.5 + 0.55 + vec3(0.0, 0.35, 0.65)));
  colour += hue * hue * 3.0 * step(0.3, u) * step(u, 0.75) * smoothstep(0.05, 0.02, abs(h - 0.1 - 0.12 * hash(vec2(k, 5.0))));
  if (h < 0.0) colour += hue * 0.5 * smoothstep(0.5, 0.0, -h) * step(0.2, u);`,
  sponsors: [['NEURO TIRES', '#12091e', '#ff2fa8'], ['KITSUNE GARAGE', '#ff2fa8', '#12091e'], ['VOLT-9', '#06202a', '#22d8ff'], ['CROMO CLUBE', '#9a4dff', '#0c0a16'], ['SINAPSE ECU', '#0c0a16', '#3dff9a'], ['NOITE ADENTRO FM', '#22d8ff', '#0c0a16']],
  art: [
    ...SIGNS.map(([t, c], i) => ['ad' + i, 512, 128, (g, w, h) => { g.fillStyle = '#0b0913', g.fillRect(0, 0, w, h), g.strokeStyle = c, g.lineWidth = 7, g.shadowColor = c, g.shadowBlur = 18, g.strokeRect(12, 12, w - 24, h - 24), g.fillStyle = '#fff', fitText(g, t, w / 2, h * 0.54, w * 0.84, h * 0.55), g.shadowBlur = 0; }]),
    ...TALL.map(([t, c], i) => ['tall' + i, 120, 400, (g, w, h) => { g.fillStyle = '#0b0913', g.fillRect(0, 0, w, h), g.strokeStyle = c, g.lineWidth = 6, g.shadowColor = c, g.shadowBlur = 16, g.strokeRect(10, 10, w - 20, h - 20), g.fillStyle = c, g.textAlign = 'center', g.textBaseline = 'middle', g.font = `900 ${Math.min(82, 340 / t.length)}px "Yu Gothic", "Meiryo", sans-serif`; [...t].forEach((ch, k) => g.fillText(ch, w / 2, h * (k + 0.55) / t.length)), g.shadowBlur = 0; }]),
  ],
  floor: {
    color: '#3c3e48', tone: '#2c2e38', line: '#d8d4ea', kerb: ['#c42a86', '#1c1b28'], k: 0.9, gloss: 1.7, wet: 0.55, roughness: 0.8, rubber: 0.6,
    glsl: 'float rp = fract(sin(dot(floor(vAt.xz * 3.0), vec2(12.9, 78.2))) * 43758.5), rt = fract(uTime * 0.9 + rp); vec2 rc = fract(vAt.xz * 3.0) - 0.5; float ring = smoothstep(0.05, 0.0, abs(length(rc) - rt * 0.45)) * (1.0 - rt) * step(0.6, rp) * far * gWet; diffuseColor.rgb += ring * vec3(0.12, 0.12, 0.16);',
  },
  style: {
    wall: { colors: ['#2c2e3c', '#2c2e3c', '#3a3550'], base: '#191a24', top: '#4a4c60', h: 1.02, panel: 4, neon: { hex: PINK, power: 2.3, mode: FX.STEADY } },
    stand: { base: '#363846', step: '#454758', dark: '#181924', trim: '#241a3a', seats: ['#5a2f86', '#1f5f80', '#7a2460'], back: '#262836', steel: '#6a6e84', led: { hex: CYAN, power: 2.4, mode: FX.CHASE }, roof: '#2a2c3a', under: '#20212c', lamp: '#b8a4ff', crowdLight: 1.05, stairs: PINK },
    pit: { wall: '#2a2c38', inner: '#3e4150', pillar: '#4a4d60', fascia: '#12101c', ceiling: '#2e3040', led: { hex: PINK, mode: FX.CHASE, power: 2.6 }, lamp: '#c8d8ff', accents: ['#a02878', '#1f7f9a', '#5a34a8'], bench: '#2e3140' },
    gate: { color: '#2a2838', neon: CYAN, mode: FX.CHASE }, arch: { color: '#34364a' },
  },

  stand(cx, s, A, T, G) {
    for (const x of [-1, 1]) { const k = x > 0 ? PINK : PURPLE; A.box(x * (s.w / 2 + 0.5), 0, -s.depth / 2, 0.7, s.height + 3, s.depth, '#242634'); for (const z of [-1, -s.depth * 0.5, -s.depth + 1]) G.fx(FX.CHASE, 2.4, z * 0.05).box(x * (s.w / 2 + 0.88), 0.4, z, 0.06, s.height + 2, 0.12, k); }
    const q = place(s, 0, -s.depth - 0.4);
    cx.screens.panel(q.x, s.height + 5.6, q.z, s.w * 0.62, 4, s.rot, cx.rects[s.index % 2 ? 'name' : 'ad' + s.index % 10], { look: s.index % 4, colors: [HUES[s.index % 4], HUES[(s.index + 1) % 4]], hold: 0.6, phase: s.index * 0.37 });
    A.box(0, s.height + 1, -s.depth - 0.7, 1, 3, 0.5, STEEL), A.box(0, s.height + 3.4, -s.depth - 0.72, s.w * 0.64, 4.4, 0.3, '#12131c');
  },
  pit(cx, p, A, T, G, F) {
    const W = p.width / 2;
    A.box(-W * 0.62, F, -p.d / 2, p.width * 0.3, 7, p.d - 1, WALLS[1]), A.box(W * 0.62, F, -p.d / 2, p.width * 0.3, 4.6, p.d - 1, WALLS[3]);
    for (let k = 0; k < 6; k++) G.fx(k === 2 ? FX.BROKEN : FX.STEADY, 1.1, k * 0.3).box(-W * 0.62 - 9 + k * 3.6, F + 1.2, -0.48, 2.5, 1.5, 0.06, k % 3 ? '#8a7cff' : '#ff9ad8'), G.fx(FX.STEADY, 1).box(W * 0.62 - 9 + k * 3.6, F + 1.4, -0.48, 2.5, 1.5, 0.06, k % 2 ? '#6ad8ff' : '#ffc890');
    for (let k = 0; k < 9; k++) T.cyl(-W + 3 + k * p.width / 9, F, -p.d + 1.4, 0.3, 0.3, 1.4 + (k % 3), '#565a6e', 8), k % 4 === 1 && (q => cx.flames.add(q.x, F + 2, q.z, 3, 7, k, ['#6a5a8a', '#3a3a5a'], 1))(place(p, -W + 3 + k * p.width / 9, -p.d + 1.4));
    const q = place(p, W * 0.62, -0.3); cx.signs.panel(q.x, F + 5.6, q.z, 9, 2.2, p.rot, cx.rects.ad3), cx.halos.add(q.x, F + 5.6, q.z, 10, GREEN, 0.4);
  },

  build(cx) {
    const { U, group, solid, steel, neon: N, signs, rand, glow } = cx, C = centerOf(cx);
    const ground = new Mesh(new PlaneGeometry(900, 900), glowMaterial(U, { color: '#23242e', roughness: 0.7 }, { k: 1 }));
    ground.rotation.x = -PI / 2, ground.position.set(C.x, -0.12, C.z), ground.receiveShadow = true, ground.renderOrder = 0.9, group.add(ground);

    // prédios em quarteirões: os da frente têm letreiros e telões virados para a rua
    const city = new ColorBuf(), cellX = 26, cellZ = 24;
    for (let i = -13; i <= 13; i++) for (let j = -11; j <= 11; j++) {
      const x = C.x + i * cellX + (rand() - 0.5) * 5, z = C.z + j * cellZ + (rand() - 0.5) * 5, w = 13 + rand() * 9, d = 12 + rand() * 9, free = clearance(cx, x, z) - hypot(w, d) / 2;
      if (free < 1.6 || (hypot(x - C.x, z - C.z) > 330)) continue;
      const inner = insideTrack(cx, x, z), far = hypot(x - C.x, z - C.z), h = inner ? 5 + rand() * 6 : 14 + rand() * 26 + max(0, far - 120) * (0.12 + rand() * 0.42), base = WALLS[floor(rand() * 4)];
      city.at(x, z).box(0, 0, 0, w, h, d, base);
      if (rand() < 0.6) city.box((rand() - 0.5) * w * 0.3, h, (rand() - 0.5) * d * 0.3, w * 0.6, 3 + rand() * h * 0.35, d * 0.6, base);
      steel.at(x, z).box(w * 0.3, h, d * 0.25, 2.4, 1.6, 2, STEEL).cyl(-w * 0.28, h, d * 0.2, 0.9, 0.9, 2.2, STEEL, 8);
      if (free > 34) continue;
      // lado virado para a pista
      const g = cx.L.field.normal(x, z, 5), yaw = abs(g[0]) > abs(g[1]) ? (g[0] > 0 ? -PI / 2 : PI / 2) : g[1] > 0 ? PI : 0, reach = (abs(sin(yaw)) > 0.5 ? w : d) / 2, side = (abs(sin(yaw)) > 0.5 ? d : w), at = (l, o) => [x + sin(yaw) * (reach + o) + cos(yaw) * l, z + cos(yaw) * (reach + o) - sin(yaw) * l], hue = HUES[floor(rand() * 4)], hue2 = HUES[floor(rand() * 4)];
      const mode = rand() < 0.16 ? FX.BROKEN : rand() < 0.3 ? FX.BLINK : FX.STEADY;
      if (!inner && h > 17 && rand() < 0.42) {
        const [sx, sz] = at(0, 0.45), sh = 6 + rand() * 4; cx.screens.panel(sx, 9 + rand() * 6 + sh / 2, sz, side * 0.78, sh, yaw, cx.rects['ad' + floor(rand() * 10)], { look: floor(rand() * 4), colors: [hue, hue2], hold: 0.3 + rand() * 0.5, phase: rand() });
        glow.add(...at(0, 9), 24, hue, 0.7);
      } else { const k = floor(rand() * 10), [sx, sz] = at(0, 0.35); signs.panel(sx, inner ? h - 1.4 : 5.2 + rand() * 3, sz, Math.min(side * 0.8, 8.4), 2.1, yaw, cx.rects['ad' + k]), glow.add(...at(0, 6), 19, SIGNS[k][1], 0.75), cx.halos.add(...((p, y) => [p[0], y, p[1]])(at(0, 1), inner ? h - 1.4 : 6.5), 7, SIGNS[k][1], 0.32, mode, rand()); }
      if (!inner && rand() < 0.7) { const k = floor(rand() * 5), l = side * 0.4 * (rand() < 0.5 ? -1 : 1), [sx, sz] = at(l, 1.3); for (const f of [0, PI]) signs.panel(sx + cos(yaw) * (f ? -0.12 : 0.12), 11, sz - sin(yaw) * (f ? -0.12 : 0.12), 1.9, 6.4, yaw + PI / 2 + f, cx.rects['tall' + k]); glow.add(sx, sz, 15, TALL[k][1], 0.5), cx.halos.add(sx, 11, sz, 7, TALL[k][1], 0.34, mode, rand()); }
      // contorno de neon do prédio e a porta da loja
      N.at(x, z, yaw).fx(mode, 2.2, rand());
      for (const s of [-1, 1]) if (rand() < 0.55) N.box(s * side / 2, 0.4, reach, 0.14, Math.min(h - 1, 30), 0.14, hue2);
      if (rand() < 0.6) N.fx(FX.STEADY, 1.8).box(0, Math.min(h, 30) - 0.5, reach + 0.05, side, 0.16, 0.12, hue);
      N.fx(FX.STEADY, 0.85).box(0, 0.4, reach + 0.03, side * 0.6, 2.4, 0.06, rand() < 0.5 ? '#ffb87a' : '#8fd8ff');
    }
    // fachadas: as janelas acesas saem do shader pela posição no mundo
    const facade = glowMaterial(U, { vertexColors: true, roughness: 0.75 }, { k: 1, drop: 0.045 }), base = facade.onBeforeCompile;
    facade.onBeforeCompile = s => {
      base(s), s.uniforms.uTime = U.uTime;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (abs(wn0.y) < 0.4 && vAt.y > 4.2) { vec2 p = vec2(abs(wn0.x) > 0.5 ? vAt.z : vAt.x, vAt.y) / vec2(1.9, 3.1), c = floor(p), f = fract(p); vec2 b = floor(vAt.xz / 24.0);
    float seed = wh(c + b * 17.0), on = step(0.74 + 0.2 * wh(b), seed), in1 = step(0.16, f.x) * step(f.x, 0.84) * step(0.3, f.y) * step(f.y, 0.82), lod = smoothstep(1.1, 0.25, max(fwidth(p.x), fwidth(p.y)));
    vec3 t = seed < 0.78 ? vec3(1.0, 0.68, 0.36) : seed < 0.9 ? vec3(0.35, 0.8, 1.0) : vec3(1.0, 0.36, 0.78); float gone = step(0.985, wh(c + floor(uTime * 0.25)));
    totalEmissiveRadiance += t * mix(0.07, on * in1 * (1.0 - gone), lod) * 0.62; diffuseColor.rgb *= mix(1.0, 0.7, in1 * lod); }`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n vec3 wn0 = (vec4(normal, 0.0) * viewMatrix).xyz;');
    };
    facade.customProgramCacheKey = () => 'arena-neon-facade';
    chunked(city, facade, { cell: 130 }).forEach(m => group.add(m));

    // postes curvos com o tubo colorido
    along(cx, 21, 1, 1.9, (x, z, h, k) => streetLamp(cx, x, z, h, HUES[k % 3]));
    along(cx, 27, -1, 1.9, (x, z, h, k) => streetLamp(cx, x, z, h, HUES[(k + 1) % 4]), { t0: 0.015 });
    // arcos de neon nas retas
    [[0.055, PINK], [0.2, CYAN], [0.4, PURPLE], [0.655, GREEN], [0.9, PINK]].forEach(([t, hex], i) => {
      const p = cx.L.line[floor(t * cx.L.line.length)], o = { x: p.x, z: p.z, rot: p.h }, w = cx.L.spec.half + 2.6, A = solid.at(p.x, p.z, p.h), G = N.at(p.x, p.z, p.h);
      for (const s of [-1, 1]) A.box(s * w, 0, 0, 0.7, 7.4, 0.9, '#303246'), G.fx(FX.CHASE, 2.8, i * 0.2).box(s * (w - 0.38), 0.3, 0, 0.08, 7, 0.2, hex), cx.block(o, s * w, 0, 0.35, 0.45, 'arco');
      A.box(0, 7, 0, w * 2 + 0.7, 0.8, 0.9, '#303246', 0, true), G.fx(FX.CHASE, 2.8, i * 0.2 + 0.5).box(0, 6.92, 0, w * 2, 0.08, 0.2, hex);
      for (const f of [0, PI]) { const q = place(o, 0, f ? -0.55 : 0.55); signs.panel(q.x, 8.7, q.z, 8, 1.9, p.h + f, cx.rects['ad' + (i * 2 + 1) % 10]); }
      glow.add(p.x, p.z, 19, hex, 0.8), cx.lamps.add(p.x, 6.4, p.z, 20, i % 2 ? 2 : 0);
    });
    train(cx, C);
    for (let k = 0; k < 9; k++) { const a = rand() * 6.28, x = C.x + sin(a) * (80 + rand() * 60), z = C.z + cos(a) * (60 + rand() * 40); if (clearance(cx, x, z) > 3) cx.flames.add(x, 0, z, 5, 11, k * 1.3, ['#7a6a9a', '#40406a'], 1); }
    cx.drifters.push(cx.drift({ count: 620, hexes: ['#9ab0e8', '#c8b0f0'], size: 0.16, box: [56, 24, 56], velocity: [-1.2, -17, 0.8], wobble: 0, kind: 2, power: 0.42 }));
  },
};

/** O ponto está no meio do circuito? (raio cruzando a linha) */
export function insideTrack(cx, x, z) {
  const P = cx.L.line; let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i].z > z) !== (P[j].z > z) && x < (P[j].x - P[i].x) * (z - P[i].z) / (P[j].z - P[i].z) + P[i].x) inside = !inside;
  return inside;
}
function streetLamp(cx, x, z, h, hex) {
  const T = cx.steel.at(x, z, h), G = cx.neon.at(x, z, h);
  T.box(0, 0, 0, 0.55, 0.4, 0.55, STEEL).bar([0, 0.3, 0], [0, 6.4, -0.3], 0.2, STEEL).bar([0, 6.4, -0.3], [0, 7.4, 1.7], 0.16, STEEL).bar([0, 7.4, 1.7], [0, 7.3, 4.2], 0.13, STEEL);
  G.fx(cx.rand() < 0.1 ? FX.BROKEN : FX.STEADY, 2.6, cx.rand()).box(0, 7.16, 3.1, 0.22, 0.08, 2.2, hex), G.fx(FX.STEADY, 1.5).box(0, 1.2, 0.14, 0.07, 3.6, 0.05, hex);
  const q = place({ x, z, rot: h }, 0, 3.2); cx.halos.add(q.x, 7.1, q.z, 4.6, hex, 0.45), cx.glow.add(q.x, q.z, 15, hex, 0.85), cx.lamps.add(q.x, 7, q.z, 15, hex === CYAN || hex === GREEN ? 2 : hex === PINK ? 0 : 1);
}
/** Trem num trilho elevado que cruza por trás dos boxes, de tempos em tempos. */
function train(cx, C) {
  const y = 15, z = C.z + 78, A = cx.solid.at(C.x, z), T = cx.steel.at(C.x, z), G = cx.neon.at(C.x, z);
  A.box(0, y - 1.4, 0, 620, 1.3, 5.6, '#34364a', 0, true);
  for (const s of [-1, 1]) A.box(0, y - 0.1, s * 2.7, 620, 0.7, 0.2, '#2a2c3c'), G.fx(FX.STEADY, 1.8).box(0, y - 1.1, s * 2.84, 620, 0.14, 0.05, s < 0 ? PURPLE : CYAN);
  for (let x = -300; x <= 300; x += 30) if (clearance(cx, C.x + x, z) > 2.5) A.box(x, 0, 0, 2, y - 1.4, 2.4, '#2c2e3e'), T.box(x, y - 2.6, 0, 6, 1.2, 3, STEEL);
  const car = new ColorBuf(), body = [];
  for (let k = 0; k < 5; k++) car.at(k * 15.6, 0).box(0, 0.1, 0, 15, 3.3, 3.1, '#5a5e76').box(0, 3.4, 0, 14, 0.4, 2.4, '#3a3d50');
  const windows = new (cx.neon.constructor)();
  for (let k = 0; k < 5; k++) for (const s of [-1, 1]) windows.at(k * 15.6, 0).fx(FX.STEADY, 1.3).box(0, 1.5, s * 1.56, 13.4, 1.1, 0.05, '#ffe0b8').fx(FX.STEADY, 2.2).box(0, 0.6, s * 1.57, 15, 0.16, 0.05, PINK);
  for (const [b, m] of [[car, glowMaterial(cx.U, { vertexColors: true, roughness: 0.4, metalness: 0.4 })], [windows, cx.mat.neon]]) for (const mesh of chunked(b, m, { cast: false, cell: 1000 })) body.push(mesh);
  cx.moving(body, (o, t) => { const u = (t * 34) % 1500; o.position.set(C.x - 560 + u, y, z), o.visible = u < 1040; });
}
