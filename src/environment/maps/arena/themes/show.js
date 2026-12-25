import { Color, Mesh, PlaneGeometry } from 'three';
import { FX, glowMaterial } from '../ArenaKit.js';
import { place } from '../ArenaLayout.js';

/** Drift Show Arena: ginásio fechado e lotado, com treliças, fachos que varrem a pista, telões, fumaça e pirotecnia. */
const { sin, cos, PI, floor, abs, hypot, max } = Math;
const RED = '#ff2440', PURPLE = '#8a3dff', MAGENTA = '#ff2fa0', BLUE = '#3d6dff', WHITE = '#ffe8f0', BLACK = '#17171d', TRUSS = '#8a8f9c';
const HALL = { x: 150, z: 118, h: 33 };

export const show = {
  palette: { a: '#ff2d4d', b: '#8a4dff', dark: '#0d0a12' }, ambient: [0.19, 0.12, 0.2], glow: 1.7,
  pulse: (t, cheer) => 1 + (0.07 + 0.2 * cheer) * sin(t * 2.6) + 0.05 * sin(t * 6.1),
  atmosphere: { daylight: 0, sun: [0.1, 0.97, 0.2], sunColor: '#ffd8e8', sunPower: 0.85, fog: '#12060f', near: 90, far: 480, env: 0.3 },
  lamps: [new Color(0.4, 0.07, 0.11), new Color(0.3, 0.27, 0.3), new Color(0.2, 0.08, 0.36)], carLight: { min: 0.8, max: 2.3 }, signPower: 1.05,
  sky: 'colour = vec3(0.012, 0.008, 0.016) + vec3(0.05, 0.01, 0.03) * exp(-abs(h) * 5.0);',
  around: `
  colour = mix(vec3(0.12, 0.03, 0.08), vec3(0.015, 0.01, 0.02), smoothstep(0.0, 0.6, abs(h)));
  float k = floor(a * 16.0), u = fract(a * 16.0); vec3 hue = mix(vec3(3.4, 0.35, 0.6), vec3(1.3, 0.5, 3.6), step(0.5, fract(k * 0.5)));
  colour += hue * smoothstep(0.045, 0.015, abs(h - 0.2)) * step(0.12, u);
  vec2 g = d.xz / max(h, 0.05); colour += vec3(3.2, 2.6, 2.9) * step(0.45, h) * smoothstep(0.1, 0.05, abs(fract(g.x * 1.6) - 0.5)) * step(abs(fract(g.y * 1.1) - 0.5), 0.3);
  if (h < 0.0) colour = mix(vec3(0.30, 0.07, 0.16), vec3(0.04, 0.02, 0.05), smoothstep(0.0, 0.5, -h));`,
  sponsors: [['ENERGÉTICO TROVÃO', '#ff2d4d', '#ffffff'], ['PNEUS TRAÇÃO', '#0d0a12', '#ffc91f'], ['ARENA+', '#8a4dff', '#ffffff'], ['ÓLEO BRAVO', '#ffffff', '#c41230'], ['RÁDIO PIRAPORA', '#1a0f2a', '#ff8ad0'], ['FREIOS TITÃ', '#c41230', '#ffffff']],
  floor: {
    color: '#4c4a52', tone: '#403e47', line: '#ff5a78', lineGlow: 1.3, kerb: null, k: 0.95, gloss: 0.8, wet: 0.3, roughness: 0.5, rubber: 0.62,
    // círculos de borracha em volta dos dois palcos e o anel central
    glsl: `for (int i = -1; i <= 1; i += 2) { float r = length(vAt.xz - vec2(35.0 * float(i), 0.0)), s2 = texture2D(uNoise, vec2(atan(vAt.z, vAt.x - 35.0 * float(i)) * 0.4, r * 0.09)).g; diffuseColor.rgb *= 1.0 - 0.6 * exp(-pow((r - 18.0) / 3.4, 2.0)) * (0.35 + 0.8 * s2); }
  float cr = length(vAt.xz); float ringy = smoothstep(aa, -aa, abs(cr - 14.0) - 0.12) * step(vAt.z, 60.0); gLine = max(gLine, ringy); diffuseColor.rgb = mix(diffuseColor.rgb, uLine, ringy * 0.8);`,
  },
  style: {
    arch: false,
    wall: { colors: ['#201f28', '#201f28', '#c41230', '#201f28'], base: '#121217', top: '#3c3b47', h: 1.05, panel: 5, neon: { hex: RED, power: 2.6, mode: FX.CHEER } },
    stand: { base: '#3a3842', step: '#484650', dark: '#17161c', trim: '#2a0f1c', seats: ['#8a1428', '#4a2078', '#a01a34'], back: '#201f28', steel: '#6a6874', led: { hex: RED, power: 2.8, mode: FX.CHASE }, crowdLight: 1.25, stairs: MAGENTA },
    pit: { wall: '#26252e', inner: '#45434f', pillar: '#33313c', fascia: '#100d14', ceiling: '#33313c', led: { hex: RED, mode: FX.CHASE, power: 2.8 }, lamp: '#ffeef4', accents: ['#c41230', '#5a28a8', '#d8d4dc'], bench: '#2e2c36' },
    gate: { color: '#201f28', neon: RED, mode: FX.CHASE },
  },

  /** Anel superior de LED e, em cima de cada módulo, um camarote. */
  stand(cx, s, A, T, G) {
    const top = s.height + 1.1, w = s.w + (s.w > 30 ? 11 : 0.4), z = -s.depth - 0.4;
    A.box(0, 0, z - 2.4, w, top + 5.2, 4.6, '#1b1a22'), A.box(0, top + 0.7, z + 0.05, w, 0.4, 0.5, '#3a3844');
    const q = place(s, 0, z + 0.32);
    cx.screens.panel(q.x, top + 2.9, q.z, w - 0.3, 2.6, s.rot, cx.rects[s.index % 3 ? 'sp' + s.index % cx.sponsors : 'name'], { look: s.index % 2 ? 0 : 3, colors: s.index % 2 ? [RED, MAGENTA] : [PURPLE, RED], hold: 0.45, phase: s.index * 0.13 });
    G.fx(FX.CHASE, 2.8, s.index * 0.2).box(0, top + 4.5, z + 0.2, w, 0.16, 0.2, PURPLE);
    // celulares acesos na plateia
    for (let k = 0; k < 10; k++) { const r = floor(cx.rand() * s.rows), p = place(s, (cx.rand() - 0.5) * (s.w - 2), -1.1 - r * 0.86); cx.halos.add(p.x, 1.35 + r * 0.44 + 1.35, p.z, 0.42, '#dfeaff', 1.5, FX.BLINK, cx.rand()); }
    // cunha entre os módulos das pontas
    if (s.w > 30) for (const x of [-1, 1]) { const H = s.w / 2; for (let k = 0; k < s.rows; k += 2) { const y = 1.35 + k * 0.44, a = -0.45 - k * 0.86, e = k * 0.86 / s.depth * 5.4; A.box(x * (H + e / 2), 0, a - 0.86, e + 0.05, y, 1.72, k % 4 ? '#2c2a34' : '#24222b'); } }
  },
  pit(cx, p, A, T, G, F) {
    const W = p.width / 2;
    A.box(0, F, -p.d / 2 - 0.5, p.width - 2, 3.4, p.d - 2, '#1f1e27');
    for (let k = 0; k < 12; k++) { const x = -W + 4 + k * (p.width - 8) / 11; if (abs(x) > 8.4) G.fx(FX.STEADY, 0.9).box(x, F + 0.8, -1.55, 4, 1.6, 0.06, k % 3 ? '#ffd8b0' : '#ff9ab8'); }
  },

  build(cx) {
    const { U, group, solid, steel, neon, glow } = cx;
    const floorBase = new Mesh(new PlaneGeometry(HALL.x * 2 + 40, HALL.z * 2 + 80), glowMaterial(U, { color: '#24222b', roughness: 0.8 }));
    floorBase.rotation.x = -PI / 2, floorBase.position.set(0, -0.1, 22), floorBase.receiveShadow = true, floorBase.renderOrder = 0.9, group.add(floorBase);
    // casca do ginásio
    const S = solid.at(0, 0), G = neon.at(0, 0), T = steel.at(0, 0), z0 = -HALL.z + 18, z1 = HALL.z + 22, X = HALL.x, H = HALL.h, R = cx.shell.at(0, 0), wall = (a, b) => R.quad([a[0], -0.2, a[1]], [b[0], -0.2, b[1]], [b[0], H + 6, b[1]], [a[0], H + 6, a[1]], '#1c1a23');
    wall([-X, z0], [X, z0]), wall([X, z0], [X, z1]), wall([X, z1], [-X, z1]), wall([-X, z1], [-X, z0]);
    R.quad([-X, H + 6, z0], [X, H + 6, z0], [X, H + 6, z1], [-X, H + 6, z1], '#0f0e14');
    for (let x = -X + 15; x < X; x += 30) for (const z of [z0 + 0.8, z1 - 0.8]) S.box(x, 0, z, 2, H + 5, 1.4, '#2a2833'), G.fx(FX.CHASE, 2, x / 90).box(x, 1, z + (z < 0 ? 0.76 : -0.76), 0.24, H, 0.08, floor(x / 30) % 2 ? RED : PURPLE);
    // treliças do teto
    const truss = (a, b, t = 1.1) => {
      const l = hypot(b[0] - a[0], b[2] - a[2]), n = max(2, floor(l / 2.4)), px = -(b[2] - a[2]) / l * t / 2, pz = (b[0] - a[0]) / l * t / 2, at = (k, s, y) => [a[0] + (b[0] - a[0]) * k / n + px * s, a[1] + (b[1] - a[1]) * k / n + y, a[2] + (b[2] - a[2]) * k / n + pz * s];
      for (const [s, y] of [[-1, 0], [1, 0], [0, t * 0.9]]) T.bar(at(0, s, y), at(n, s, y), 0.13, TRUSS);
      for (let k = 0; k < n; k++) T.bar(at(k, k % 2 ? -1 : 1, 0), at(k + 1, 0, t * 0.9), 0.07, TRUSS), T.bar(at(k, k % 2 ? 1 : -1, 0), at(k + 1, k % 2 ? -1 : 1, 0), 0.07, TRUSS);
    };
    for (const x of [-90, -45, 45, 90]) truss([x, H, z0], [x, H, z1], 1.8);
    for (const z of [-40, 0, 40]) truss([-X, H - 1.4, z], [X, H - 1.4, z], 1.8);
    // anéis suspensos sobre a pista: dois círculos nos palcos e a moldura oval, com refletores que varrem o chão
    const ring = (cxx, cz, rx, rz, y, n) => { for (let k = 0; k < n; k++) { const a = k / n * PI * 2, b = (k + 1) / n * PI * 2, P = q => [cxx + sin(q) * rx, y, cz + cos(q) * rz]; truss(P(a), P(b), 0.8); G.fx(FX.CHASE, 3, k / n).bar(((p) => [p[0], y - 0.12, p[2]])(P(a)), ((p) => [p[0], y - 0.12, p[2]])(P(b)), 0.16, k % 2 ? RED : PURPLE); } for (let k = 0; k < 6; k++) { const a = k / 6 * PI * 2; T.bar([cxx + sin(a) * rx, y, cz + cos(a) * rz], [cxx + sin(a) * rx, H, cz + cos(a) * rz], 0.05, '#5a5e68'); } };
    ring(0, 0, 62, 35, 19, 30), ring(-35, 0, 13, 13, 15.5, 14), ring(35, 0, 13, 13, 15.5, 14);
    const hues = [RED, PURPLE, WHITE, MAGENTA, BLUE];
    for (let k = 0; k < 30; k++) { const a = k / 30 * PI * 2, x = sin(a) * 62, z = cos(a) * 35, r = 0.35 + 0.5 * ((k * 7) % 10) / 10; S.box(x, 18.2, z, 0.6, 0.8, 0.6, BLACK, a), G.fx(FX.STEADY, 3).box(x, 18.12, z, 0.4, 0.08, 0.4, hues[k % 5]); cx.beams.add([x, 18.2, z], [x * r, 0, z * r], { hex: hues[k % 5], power: k % 5 === 2 ? 0.2 : 0.34, w: 2.6 + k % 3, sweep: 7 + k % 5 * 2, speed: 0.35 + (k % 4) * 0.12, phase: k * 0.137 }), cx.halos.add(x, 18, z, 2.6, hues[k % 5], 0.7); }
    for (const sx of [-1, 1]) for (let k = 0; k < 8; k++) { const a = k / 8 * PI * 2, x = sx * 35 + sin(a) * 13, z = cos(a) * 13; cx.beams.add([x, 15.2, z], [sx * 35 + sin(a) * 21, 0, cos(a) * 21], { hex: k % 2 ? RED : PURPLE, power: 0.4, w: 2.2, sweep: 3.5, speed: 0.7, phase: k / 8 }); }
    // lasers dos cantos
    for (const [x, z] of [[-78, -44], [78, -44], [-78, 44], [78, 44]]) for (let k = 0; k < 7; k++) cx.beams.add([x, 12.5, z], [-x * (0.2 + k * 0.1), 9 + k % 3 * 3, -z * (0.1 + k * 0.14)], { hex: x * z > 0 ? '#ff3050' : '#a040ff', power: 0.85, w: 0.07, sweep: 16, speed: 0.55 + k * 0.03, phase: k * 0.09, spot: false });
    // cubo de telões no meio
    const y = 13.4;
    S.box(0, y - 0.6, 0, 11.6, 7.8, 11.6, '#121118', PI / 4, true), S.box(0, y + 7.2, 0, 13, 0.7, 13, '#24222c', PI / 4), S.box(0, y - 1.3, 0, 13, 0.7, 13, '#24222c', PI / 4, true);
    for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; cx.screens.panel(sin(a) * 5.85, y + 3.3, cos(a) * 5.85, 11.2, 6.8, a, cx.rects.name, { look: k % 2 ? 1 : 0, colors: [RED, PURPLE], hold: 0.42, phase: k % 2 * 0.31 }), G.fx(FX.CHASE, 3, k / 4).box(sin(a) * 6.3, y - 1.05, cos(a) * 6.3, 13, 0.2, 0.2, RED, a); }
    for (const x of [-4, 4]) T.bar([x, y + 7.8, 0], [x, H, 0], 0.16, '#5a5e68');
    // palcos redondos no meio dos dois círculos
    for (const sx of [-1, 1]) {
      const A = solid.at(sx * 35, 0), N = neon.at(sx * 35, 0);
      A.cyl(0, 0, 0, 10.4, 10.1, 0.9, '#26242e', 32), A.cyl(0, 0.9, 0, 6.6, 6.4, 0.7, '#33303c', 32);
      N.fx(FX.CHEER, 2.8, sx * 0.25).cyl(0, 0.62, 0, 10.32, 10.26, 0.16, RED, 32, false).cyl(0, 1.34, 0, 6.6, 6.5, 0.14, PURPLE, 32, false);
      for (let k = 0; k < 6; k++) { const a = k / 6 * PI * 2; A.box(sin(a) * 8.4, 0.9, cos(a) * 8.4, 0.7, 0.55, 0.7, BLACK, a), cx.flames.add(sx * 35 + sin(a) * 8.4, 1.3, cos(a) * 8.4, 2.6, 9, k * 0.7, ['#ffe0a0', '#ff5a1a'], 2), cx.flames.add(sx * 35 + sin(a) * 9.4, 0.8, cos(a) * 9.4, 7, 6, k * 1.9 + sx, k % 2 ? ['#6a2040', '#3a1030'] : ['#3a2070', '#201040'], 1); }
      A.cyl(0, 1.6, 0, 0.9, 0.5, 5.4, '#3a3746', 6), N.fx(FX.CHASE, 3, 0.2).cyl(0, 2, 0, 0.95, 0.62, 4.2, sx > 0 ? RED : PURPLE, 6, false), A.cyl(0, 7, 0, 2.2, 2.2, 0.35, '#c8a24a', 24), A.cyl(0, 7.35, 0, 1.1, 1.8, 1.6, '#e0b85a', 20);
      cx.halos.add(sx * 35, 8, 0, 9, '#ffb060', 0.35, FX.BREATHE, 0), glow.add(sx * 35, 0, 25, sx > 0 ? RED : PURPLE, 0.95), cx.lamps.add(sx * 35, 9, 0, 26, sx > 0 ? 0 : 2);
    }
    // luz da pista: banho branco nas retas e as cores em volta
    for (const [x, z] of [[0, -28], [0, 28], [-62, 0], [62, 0], [-48, -30], [48, -30], [-48, 30], [48, 30]]) glow.add(x, z, 30, WHITE, 0.42), cx.lamps.add(x, 16, z, 34, 1);
    for (let k = 0; k < 24; k++) { const a = k / 24 * PI * 2; glow.add(sin(a) * 78, cos(a) * 50, 26, k % 2 ? RED : PURPLE, 0.62), cx.lamps.add(sin(a) * 70, 9, cos(a) * 44, 18, k % 2 ? 0 : 2); }
    // máquinas de fumaça na mureta
    for (let k = 0; k < 14; k++) { const a = (k + 0.5) / 14 * PI * 2, x = Math.max(-30, Math.min(30, sin(a) * 90)) + sin(a) * 51.4, z = cos(a) * 51.4; if (abs(x) < 14 && z > 0) continue; solid.at(x, z, a + PI).box(0, 0, 0, 0.9, 0.7, 1.1, BLACK), cx.flames.add(x, 0.6, z, 9, 8, k * 2.3, k % 2 ? ['#80304a', '#401020'] : ['#4a3080', '#201040'], 1); }
    // corredor dos boxes e a rua de acesso
    for (let z = 58; z < 88; z += 7) for (const s of [-1, 1]) neon.at(s * 9.6, z).fx(FX.CHASE, 2.6, z / 40).box(0, 0.3, 0, 0.12, 4.4, 0.3, RED), solid.at(s * 9.9, z).box(0, 0, 0, 0.4, 5, 0.6, '#2a2833'), glow.add(s * 8, z, 11, RED, 0.5);
    for (let x = 52; x < 118; x += 13) for (const z of [94, 113]) { solid.at(x, z).box(0, 0, 0, 0.5, 6, 0.5, '#33313c'), neon.at(x, z).fx(FX.STEADY, 2.2).box(0, 1, z < 100 ? 0.28 : -0.28, 0.14, 4.6, 0.05, PURPLE), glow.add(x, z, 14, PURPLE, 0.6), cx.lamps.add(x, 5, z, 14, 2); }
  },
};
