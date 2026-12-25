import { BackSide, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, RingGeometry, ShaderMaterial, SphereGeometry, TorusGeometry, DoubleSide, Vector3 } from 'three';
import { FX, glowMaterial, GlowBuf, SKY_NOISE } from '../ArenaKit.js';
import { place } from '../ArenaLayout.js';
import { along, centerOf, instancesByCell, rockGeometry } from './common.js';

/** Estação Órbita: anel suspenso no espaço, com um planeta embaixo, o reator no miolo, naves atracadas e a galáxia em volta. */
const { sin, cos, PI, atan2 } = Math;
const HULL = '#8d95a6', HULL2 = '#6a7286', DARK = '#23283a', DEEP = '#141828', BLUE = '#4f9bff', VIOLET = '#a45cff', ICE = '#cfe4ff';

const SKY = `
  vec3 ax = normalize(vec3(0.32, 0.84, 0.44)); float lat = dot(d, ax), n = fbm3(d * 3.1 + 5.0), m = fbm3(d * 7.0 + n * 2.2), q = fbm3(d * 1.6 + 21.0);
  colour = vec3(0.005, 0.007, 0.018);
  float band = exp(-pow((lat + (n - 0.5) * 0.45) * 3.4, 2.0));
  colour += band * (vec3(0.05, 0.065, 0.17) * (0.25 + 1.3 * m) + vec3(0.22, 0.11, 0.22) * smoothstep(0.45, 0.8, m) * 0.7);
  colour *= 1.0 - 0.85 * band * smoothstep(0.5, 0.68, fbm3(d * 9.0 + 40.0));
  float neb = smoothstep(0.5, 0.82, q) * (0.35 + m);
  colour += neb * mix(vec3(0.22, 0.03, 0.34), vec3(0.015, 0.11, 0.33), smoothstep(0.35, 0.65, n));
  colour += vec3(0.6, 0.25, 0.42) * pow(max(dot(d, normalize(vec3(-0.75, 0.28, -0.6))), 0.0), 26.0) * (0.3 + m);
  vec3 sd = normalize(vec3(0.62, 0.4, -0.67)); float sun = max(dot(d, sd), 0.0); colour += vec3(1.0, 0.86, 0.7) * (pow(sun, 2600.0) * 40.0 + pow(sun, 90.0) * 0.35);`;

export const space = {
  palette: { a: '#5b8cff', b: '#b06bff', dark: '#0b0f1e' }, ambient: [0.25, 0.28, 0.42], glow: 1.7,
  pulse: t => 1 + 0.04 * sin(t * 1.3),
  atmosphere: { daylight: 0, sun: [0.55, 0.62, -0.56], sunColor: '#dfe6ff', sunPower: 0.95, fog: '#070a18', near: 260, far: 1200, env: 0.35 },
  lamps: [new Color(0.13, 0.18, 0.34), new Color(0.18, 0.2, 0.26), new Color(0.2, 0.1, 0.32)], carLight: { min: 0.7, max: 1.9 }, signPower: 1,
  sky: SKY, skyOptions: { stars: 1 },
  around: SKY + `
  float r = fract(a * 14.0); if (h < 0.0) colour = mix(vec3(0.16, 0.18, 0.26), vec3(0.03, 0.035, 0.06), smoothstep(0.0, 0.5, -h));
  colour += mix(vec3(0.5, 0.9, 2.4), vec3(1.5, 0.5, 2.4), step(0.5, fract(a * 7.0))) * smoothstep(0.06, 0.02, abs(h - 0.13)) * step(0.22, r) + vec3(0.9, 1.1, 1.6) * smoothstep(0.05, 0.0, abs(h - 0.62)) * step(0.4, fract(a * 9.0));`,
  sponsors: [['NOVA PROPULSÃO', '#10183a', '#8fb8ff'], ['HÉLIO-3 FUEL', '#b06bff', '#0b0f1e'], ['ANTARES TIRES', '#e8eeff', '#1a2350'], ['GRAVITON', '#0b0f1e', '#c99bff'], ['LUNAR FREIGHT', '#5b8cff', '#0b0f1e'], ['CASCO & SOLDA', '#1a1f33', '#ffffff']],
  floor: {
    color: '#4c5160', tone: '#3e4353', line: '#8db8ff', lineGlow: 1.1, kerb: null, k: 0.9, gloss: 0.75, wet: 0.25, roughness: 0.55, metalness: 0.15, rubber: 0.55,
    // placas do convés: juntas, parafusos e tom diferente em cada chapa
    glsl: `vec2 pl = vAt.xz / vec2(6.0, 6.0), id = floor(pl), pf = abs(fract(pl) - 0.5); float seam = smoothstep(0.488 - aa * 0.02, 0.496, max(pf.x, pf.y)), tone = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5);
  diffuseColor.rgb *= (0.88 + 0.22 * tone) * (1.0 - 0.55 * seam * far); float bolt = smoothstep(0.02, 0.012, length(pf - 0.455)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5), bolt * far * 0.6); gWet *= 1.0 - seam;`,
  },
  style: {
    wall: { colors: [HULL, HULL, HULL2], base: DARK, top: '#a8b0c2', h: 1.0, panel: 4.5, depth: 0.2, neon: { hex: '#6aa4ff', power: 2.2, mode: FX.CHASE } },
    stand: { base: '#5a6178', step: '#737b92', dark: DARK, trim: '#2c3560', seats: ['#3350a8', '#5a3aa0', '#2b3a78'], back: HULL2, steel: '#aab2c4', led: { hex: VIOLET, power: 2.4, mode: FX.CHEER }, roof: '#7a8298', under: '#2a3048', lamp: '#bcd4ff', crowdLight: 1.05, stairs: BLUE },
    pit: { wall: HULL2, inner: '#6c748a', pillar: HULL, fascia: DEEP, ceiling: '#5a6278', led: { hex: BLUE, mode: FX.CHASE, power: 2.4 }, lamp: '#cfe0ff', accents: ['#3350a8', '#6a3cc0', '#2a8ac0'], bench: '#39415c' },
    gate: { color: HULL2, neon: VIOLET, mode: FX.CHASE }, arch: { color: HULL },
  },

  stand(cx, s, A, T, G) {                                           // plataforma pressurizada embaixo e atrás
    A.box(0, -5, -s.depth / 2 - 0.6, s.w + 2.4, 5, s.depth + 3.2, HULL2), A.box(0, -8, -s.depth / 2, s.w * 0.6, 3, s.depth * 0.6, DARK);
    for (let k = -2; k <= 2; k++) G.fx(FX.STEADY, 1.6).box(k * s.w / 5, -2.6, 1.02, s.w / 7, 0.5, 0.06, k % 2 ? BLUE : VIOLET);
    for (const x of [-1, 1]) A.box(x * (s.w / 2 + 0.9), -1, -s.depth + 1, 1.2, s.height + 4, 2.4, HULL), G.fx(FX.BREATHE, 2.2, s.index * 0.2).box(x * (s.w / 2 + 0.9), 1, -s.depth + 2.26, 0.3, s.height + 1, 0.06, VIOLET);
    const top = s.height + 1.1;
    for (let k = -1; k <= 1; k++) G.fx(FX.STEADY, 1.1).box(k * s.w / 3.2, top * 0.5, -s.depth - 0.27, s.w / 4.4, 1.6, 0.06, '#8fb4ff');
  },
  pit(cx, p, A, T, G, F) {
    const W = p.width / 2;
    A.box(0, -5, -p.d / 2, p.width + 6, 4.9, p.d + 5, HULL2);
    A.box(0, F, -p.d / 2 - 0.6, p.width - 6, 3.6, p.d - 3, HULL), A.box(0, F + 3.6, -p.d / 2 - 0.6, p.width - 4, 0.5, p.d - 2, HULL2);   // mezanino com janelas
    for (let k = 0; k < 14; k++) { const x = -W + 7 + k * (p.width - 14) / 13; if (Math.abs(x) > 8.5) G.fx(FX.STEADY, 0.9).box(x, F + 1, -2.05, 3.4, 1.7, 0.08, k % 4 ? '#9cc0ff' : '#c8a4ff'); }
    for (const s of [-1, 1]) {
      A.cyl(s * (W + 4.6), -6, -5, 4, 4, 22, HULL, 14), A.cyl(s * (W + 4.6), 16, -5, 4.6, 2.2, 3, HULL2, 14), T.bar([s * (W + 4.6), 19, -5], [s * (W + 4.6), 30, -5], 0.3, '#c8d0e0');
      for (const y of [2, 7, 12]) G.fx(FX.CHASE, 2.6, y / 15).cyl(s * (W + 4.6), y, -5, 4.06, 4.06, 0.35, s > 0 ? BLUE : VIOLET, 14, false);
      const q = place(p, s * (W + 4.6), -5); cx.halos.add(q.x, 30, q.z, 5, '#ff4a5a', 1, FX.BLINK, s > 0 ? 0 : 0.5);
    }
  },

  build(cx) {
    const { L, U, group, solid, steel, neon, rand, glow } = cx, F = L.field, C = centerOf(cx);
    // casco: a pista tem espessura, com uma passarela técnica e luzes por fora do muro
    const S = solid.at(0, 0), G = neon.at(0, 0);
    for (const w of L.walls) {
      const na = F.normal(...w.a), nb = F.normal(...w.b), P = (p, n, o, y) => [p[0] + n[0] * o, y, p[1] + n[1] * o], q = (o0, y0, o1, y1, c) => S.quad(P(w.a, na, o0, y0), P(w.b, nb, o0, y0), P(w.b, nb, o1, y1), P(w.a, na, o1, y1), c);
      q(0.3, -0.2, 1.7, -0.2, HULL2), q(1.7, -0.2, 1.7, -1.6, HULL), q(1.7, -1.6, 0.4, -4.2, DARK), q(0.4, -4.2, -7, -5, DEEP);
      G.fx(FX.STEADY, 1.7), G.quad(P(w.a, na, 1.73, -0.75), P(w.b, nb, 1.73, -0.75), P(w.b, nb, 1.73, -0.98), P(w.a, na, 1.73, -0.98), BLUE);
    }
    along(cx, 17, 1, 2.2, (x, z, h, k) => post(cx, x, z, h, k % 2 ? BLUE : VIOLET));
    along(cx, 24, -1, 2.2, (x, z, h, k) => post(cx, x, z, h, k % 2 ? VIOLET : BLUE), { t0: 0.01 });
    // arcos suspensos por cima da pista
    const arches = [0.07, 0.25, 0.44, 0.56, 0.75, 0.93];
    arches.forEach((t, i) => {
      const p = L.line[Math.floor(t * L.line.length)], o = { x: p.x, z: p.z, rot: p.h }, A = solid.at(p.x, p.z, p.h), N = neon.at(p.x, p.z, p.h), r = L.spec.half + 3.4, seg = 16, at = (a, q) => [cos(a) * q, sin(a) * q * 0.86 - 0.6, 0];
      for (let k = 0; k < seg; k++) {
        const a = PI * k / seg, b = PI * (k + 1) / seg, m = (a + b) / 2, len = r * PI / seg * 1.06, [cxp, cyp] = at(m, r);
        slab(A, cxp, cyp, atan2(cos(m) * 0.86, -sin(m)), len, 0.95, 1.7, k % 2 ? HULL : HULL2);
        slab(N.fx(FX.CHASE, 2.6, k / seg + i * 0.3), cxp - cos(m) * 0.52, cyp - sin(m) * 0.52, atan2(cos(m) * 0.86, -sin(m)), len, 0.09, 0.5, i % 2 ? VIOLET : BLUE);
      }
      for (const s of [-1, 1]) cx.block(o, s * r, 0, 0.6, 0.9, 'arco');
      glow.add(p.x, p.z, 20, i % 2 ? VIOLET : BLUE, 0.75), cx.lamps.add(p.x, 8, p.z, 22, i % 2 ? 2 : 0);
      if (i % 2) cx.screens.panel(p.x, 5.9, p.z, 9, 1.7, p.h + PI, cx.rects['sp' + i % cx.sponsors], { look: 2, colors: ['#3b62d8', '#7a3cd0'], hold: 0.8, phase: i });
    });
    reactor(cx, -22, 0);
    // braços e módulos ligando a pista às partes de fora
    for (const [x, z, r] of [[-168, -20, 0.2], [170, 30, -0.4], [60, -132, 1.4], [-70, -128, 1.9]]) moduleArm(cx, x, z, atan2(C.x - x, C.z - z) + r * 0.3);
    for (const [x, y, z, h, k] of [[-150, 7, 74, 2.2, 1.5], [178, 22, -58, -1.2, 2.3], [-40, 46, -190, 0.6, 3.2]]) ship(cx, x, y, z, h, k);
    // asteroides
    const rocks = [];
    for (let k = 0; k < 110; k++) { const a = rand() * PI * 2, r = 210 + rand() * 330, s = 1.5 + rand() ** 3 * 17; rocks.push({ x: sin(a) * r, y: -60 + rand() * 150, z: cos(a) * r, s: [s, s * (0.7 + rand() * 0.6), s], ry: rand() * 6, rx: rand() * 6, color: ['#4a4656', '#5a5262', '#3c3c4c'][k % 3] }); }
    instancesByCell(cx, rockGeometry(8, 2, 0.95), glowMaterial(U, { roughness: 1 }, { k: 0.4 }), rocks, { cell: 300, cast: false });
    planet(cx, new Vector3(-150, -470, -170), 400, 0);
    planet(cx, new Vector3(430, 190, 420), 62, 1);
    cx.drifters.push(cx.drift({ count: 150, hexes: ['#9fc4ff', '#d8b4ff'], size: 0.028, box: [70, 18, 70], velocity: [0.15, 0.05, 0.1], wobble: 0.6, power: 1.2 }));
  },
};

/** Laje fina girada no plano do arco: centro (x, y), ângulo e tamanhos. */
function slab(A, x, y, ang, len, th, depth, color) {
  const c = cos(ang), n = sin(ang), hl = len / 2, ht = th / 2, hd = depth / 2, P = (l, t, z) => [x + c * l - n * t, y + n * l + c * t, z];
  A.quad(P(-hl, -ht, hd), P(hl, -ht, hd), P(hl, ht, hd), P(-hl, ht, hd), color), A.quad(P(hl, -ht, -hd), P(-hl, -ht, -hd), P(-hl, ht, -hd), P(hl, ht, -hd), color);
  A.quad(P(-hl, ht, hd), P(hl, ht, hd), P(hl, ht, -hd), P(-hl, ht, -hd), color), A.quad(P(-hl, -ht, -hd), P(hl, -ht, -hd), P(hl, -ht, hd), P(-hl, -ht, hd), color);
}

function post(cx, x, z, h, hex) {
  cx.solid.at(x, z, h).box(0, -0.6, 0, 0.7, 1.3, 0.7, HULL2).box(0, 0.7, -0.1, 0.26, 3.6, 0.42, HULL), cx.neon.at(x, z, h).fx(FX.STEADY, 2.3).box(0, 0.9, 0.13, 0.12, 3.2, 0.05, hex);
  cx.halos.add(x, 2.6, z, 4.2, hex, 0.34), cx.glow.add(x, z, 14, hex, 0.62), cx.lamps.add(x, 3.6, z, 13, hex === BLUE ? 0 : 2);
}
/** Reator no buraco do miolo: coluna de plasma com anéis que giram devagar. */
function reactor(cx, x, z) {
  const A = cx.solid.at(x, z), N = cx.neon.at(x, z), G = new Group();
  A.cyl(0, -26, 0, 3.4, 4.3, 26, HULL2, 16, false), A.cyl(0, 0, 0, 4.4, 3, 1.6, HULL, 16), A.cyl(0, 25, 0, 2.6, 4.6, 5, HULL, 16);
  for (let k = 0; k < 8; k++) N.fx(FX.CHASE, 3.2, k / 8).cyl(0, 1.6 + k * 2.93, 0, 1.25, 1.25, 2.93, k % 2 ? '#86b4ff' : '#b58aff', 12, false);
  for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; cx.steel.at(x, z).bar([sin(a) * 3.5, 1, cos(a) * 3.5], [sin(a) * 3.2, 26, cos(a) * 3.2], 0.4, '#b4bccc'); }
  cx.halos.add(x, 13, z, 24, '#7a8cff', 0.75, FX.BREATHE, 0), cx.glow.add(x, z, 46, '#7f86ff', 1.35), cx.lamps.add(x, 9, z, 40, 0);
  const mat = glowMaterial(cx.U, { color: HULL, roughness: 0.5, metalness: 0.4 }), buf = new GlowBuf();
  for (const [r, y] of [[7, 8], [9, 14], [7, 20]]) {
    const ring = new Mesh(new TorusGeometry(r, 0.35, 8, 48), mat);
    ring.rotation.x = PI / 2, ring.position.y = y, G.add(ring), ring.castShadow = true;
    for (let k = 0; k < 6; k++) buf.at(0, 0).fx(FX.CHASE, 2.6, k / 6).box(sin(k * PI / 3) * r, y - 0.2, cos(k * PI / 3) * r, 0.9, 0.9, 0.9, k % 2 ? BLUE : VIOLET);
  }
  const g = buf.geometry(); g.setAttribute('aFx', attr(buf.f)), G.add(new Mesh(g, cx.mat.neon));
  G.position.set(x, 0, z);
  const holder = new Group(); holder.add(G), cx.group.add(holder);
  cx.updaters.push((dt, t) => { G.rotation.y = t * 0.35; });
}
const attr = f => new Float32BufferAttribute(f, 3);

function moduleArm(cx, x, z, rot) {
  const A = cx.solid.at(x, z, rot, -3), N = cx.neon.at(x, z, rot, -3), T = cx.steel.at(x, z, rot, -3);
  A.box(0, 0, 0, 15, 9, 24, HULL2), A.box(0, 9, 2, 10, 3, 14, HULL), A.box(0, 1, 16, 5, 5, 12, HULL);
  for (let k = 0; k < 5; k++) for (const y of [2.4, 5.8]) if (cx.rand() < 0.8) for (const s of [-1, 1]) N.fx(FX.STEADY, 1).box(s * 7.52, y, -9 + k * 4.4, 0.06, 1.1, 2.2, k % 3 ? '#a8c8ff' : '#ffd9a8');
  for (const s of [-1, 1]) { T.bar([s * 7.5, 5, -4], [s * 48, 5, -4], 0.6, '#aab2c4'); for (let k = 0; k < 4; k++) A.box(s * (14 + k * 10), 4.9, -4, 8.6, 0.18, 17, k % 2 ? '#1a2a66' : '#22357c'); }
  T.cyl(0, 12, 2, 0.4, 0.2, 9, '#c8d0e0', 6), T.cyl(0, 18, 2, 0.3, 3.4, 1.8, '#c8d0e0', 14, false);
}
function ship(cx, x, y, z, h, k) {
  const A = cx.solid.at(x, z, h, y), N = cx.neon.at(x, z, h, y);
  A.prism(-2.1 * k, 2.1 * k, [[-9 * k, 0], [6 * k, 0.2 * k], [10 * k, 1.2 * k], [4 * k, 3 * k], [-8 * k, 3.4 * k]], ['#5c6478', '#8d95a6', '#aab2c4', '#c0c8d8', '#6a7286'], HULL);
  for (const s of [-1, 1]) A.prism(s > 0 ? 2.1 * k : -7 * k, s > 0 ? 7 * k : -2.1 * k, [[-8 * k, 1 * k], [-1 * k, 1 * k], [-4 * k, 1.5 * k], [-8 * k, 1.5 * k]], HULL2, DARK), A.box(s * 3 * k, 0.6 * k, -8 * k, 1.8 * k, 2 * k, 5 * k, HULL2), N.fx(FX.FIRE, 3.2, s * 0.3).box(s * 3 * k, 0.9 * k, -10.55 * k, 1.3 * k, 1.4 * k, 0.1, '#7fc0ff');
  N.fx(FX.STEADY, 1.2).box(0, 2.35 * k, 6 * k, 2 * k, 0.5 * k, 1.6 * k, '#a8d0ff');
  const f = { x, z, rot: h }; for (const s of [-1, 1]) { const q = place(f, s * 3 * k, -11 * k); cx.halos.add(q.x, y + 1.5 * k, q.z, 5 * k, '#5aa8ff', 0.7, FX.FIRE, s * 0.2); }
}
/** Planeta com atmosfera; kind 1: lua com anel. O desenho é todo no shader, numa esfera só. */
function planet(cx, at, r, kind) {
  const sun = new Vector3(0.62, 0.4, -0.67).normalize(), vs = 'varying vec3 vN, vP, vW; void main() { vN = normalize(position); vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  const m = new Mesh(new SphereGeometry(r, 72, 48), new ShaderMaterial({
    uniforms: { uSun: { value: sun } }, vertexShader: vs, fragmentShader: `varying vec3 vN, vP, vW; uniform vec3 uSun;${SKY_NOISE}
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW); float lit = smoothstep(-0.12, 0.55, dot(n, uSun)), rim = pow(1.0 - max(dot(n, v), 0.0), 3.0); vec3 c;
  ${kind ? 'float f = fbm3(n * 3.0 + 4.0), k = fbm3(n * 9.0); c = mix(vec3(0.42, 0.24, 0.30), vec3(0.82, 0.62, 0.52), smoothstep(0.3, 0.7, sin(n.y * 14.0 + f * 5.0) * 0.5 + 0.5)) * (0.75 + 0.4 * k); c = c * (0.03 + lit) + vec3(0.7, 0.35, 0.6) * rim * 0.4;'
      : `float land = fbm3(n * 2.7 + 2.0), k = fbm3(n * 9.0), cloud = smoothstep(0.5, 0.72, fbm3(n * vec3(4.0, 7.0, 4.0) + land * 1.5 + 13.0));
  c = land > 0.52 ? mix(vec3(0.08, 0.16, 0.12), vec3(0.32, 0.25, 0.2), smoothstep(0.52, 0.68, land + 0.12 * k)) : mix(vec3(0.015, 0.05, 0.16), vec3(0.03, 0.2, 0.32), smoothstep(0.36, 0.52, land));
  c = mix(c, vec3(0.72, 0.78, 0.88), cloud * 0.8); float city = step(0.52, land) * step(0.86, noise3(n * 150.0)) * smoothstep(0.55, 0.7, fbm3(n * 14.0));
  c = c * (0.012 + 1.05 * lit) + vec3(1.0, 0.62, 0.3) * city * (1.0 - lit) * 0.7 + vec3(0.12, 0.34, 0.95) * rim * (0.15 + lit) * 1.5;`}
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }));
  m.position.copy(at), cx.group.add(m);
  if (kind) { const ring = new Mesh(new RingGeometry(r * 1.35, r * 2.2, 96, 1), new MeshBasicMaterial({ color: '#a88a9c', side: DoubleSide, transparent: true, opacity: 0.45, fog: false, depthWrite: false })); ring.position.copy(at), ring.rotation.set(1.2, 0.35, 0), cx.group.add(ring); }
  else {
    const halo = new Mesh(new SphereGeometry(r * 1.045, 72, 48), new ShaderMaterial({ uniforms: { uSun: { value: sun } }, side: BackSide, transparent: true, depthWrite: false, vertexShader: vs, fragmentShader: `varying vec3 vN, vP, vW; uniform vec3 uSun;
void main() { vec3 n = normalize(vN), v = normalize(vW - cameraPosition); float e = max(dot(n, v), 0.0), g = smoothstep(0.0, 0.3, e) * (0.25 + 0.75 * smoothstep(-0.3, 0.5, dot(n, uSun))); gl_FragColor = vec4(vec3(0.16, 0.42, 1.0) * g, g * 0.7);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}` }));
    halo.position.copy(at), cx.group.add(halo);
  }
}
