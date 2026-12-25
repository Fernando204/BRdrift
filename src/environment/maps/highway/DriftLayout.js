/**
 * Ilha do Drift (complexo de drift da Rodovia do Mar, km 1,7): medidas, traçado e consultas geométricas, sem Three.js
 * (os testes usam direto). Quem desenha é o DriftComplex.js e os arquivos Drift*.js ao lado; quem liga à rodovia é o
 * trevo de sempre (Interchange.js), com a faixa de desaceleração mais longa.
 *
 * Referencial do complexo (u, v), rígido (não acompanha a curva da ponte, como fazem as alças): a origem é o eixo da
 * rodovia em s = DRIFT_EXIT.s; v aponta para fora, à direita da ida, e u no sentido da ida. A boca do trevo fica em
 * v = MOUTH. Ângulos como os do carro: rumo 0 = +v, π/2 = +u; a esquerda de quem entra (rumo 0) é +u.
 *
 * De fora para dentro:
 *  - avenida de entrada (portaria) → bulevar (v = 267), com a oficina à direita, o estacionamento à esquerda e a praça;
 *  - portão da pista, entre as duas arquibancadas principais;
 *  - pista: um anel de raio e largura variáveis em volta de CENTER (uma dobra a oeste quebra o círculo), com um pátio de
 *    360°, um "S", um grampo e ligações no miolo; tudo asfalto na mesma altura, sem degrau: dá para emendar o que quiser;
 *  - área de escape, muro com pneus e tela, arquibancadas em ~70% da volta, passeio, via de serviço e a cerca.
 *
 * Todo o piso fica na altura do asfalto da rodovia (ROAD_Y): a física nunca encontra um degrau aqui dentro.
 */
import { VEHICLES } from '../../../vehicles/vehicles.config.js';

export const DRIFT_EXIT = Object.freeze({ id: 'drift', name: 'Ilha do Drift', info: 'complexo de drift', s: 1750, decel: 250, notices: [1000, 600] });
export const MOUTH = 205;                       // boca do trevo (Interchange.MOUTH)
export const FLOOR_Y = 0.04;                    // o mesmo asfalto da ponte
export const CENTER = Object.freeze({ u: 0, v: 478 });

const { PI, sin, cos, hypot, atan2, abs, max, min } = Math;
const TAU = PI * 2;
export const wrap = a => atan2(sin(a), cos(a));
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;
const bump = (phi, at, width) => Math.exp(-((wrap(phi - at) / width) ** 2));
/** Gerador determinístico: o complexo sai sempre igual (nos testes e em todos os jogadores). */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ anel da pista
/** Dobra (o círculo "amassado") e as duas áreas de escape com brita, nos pontos de maior velocidade. */
export const KINK = -1.72;
export const GRAVEL = Object.freeze([{ phi: 0.62, width: 0.42, depth: 7 }, { phi: -1.05, width: 0.34, depth: 6 }, { phi: 2.0, width: 0.3, depth: 5 }]);
const KERB = 1.3;                               // zebra (pintada, no nível da pista)
const RUNOFF = 7.4;                             // asfalto de escape depois da pista, onde não há brita

/** Raio do eixo, meia largura, bordas da pista (ri, re), fim do asfalto de escape (ra) e muro (rb) no ângulo phi. */
function ringRaw(phi) {
  const rc = 117 + 6 * cos(2 * (phi - 0.55)) + 4.2 * cos(3 * (phi + 0.35)) - 12.5 * bump(phi, KINK, 0.31);
  const hw = 14 + 2.4 * cos(phi - 2.4) + 1.6 * cos(2 * phi + 0.8);
  const re = rc + hw, ra = re + RUNOFF;
  let g = 0;
  for (const z of GRAVEL) g += z.depth * bump(phi, z.phi, z.width);
  return { rc, hw, ri: rc - hw, re, ra, rb: ra + 1.4 + g };
}
const SAMPLES = 1440;                           // tabela (0,25° por passo): as consultas por roda não refazem as contas
const TABLE = (() => {
  const t = { rc: [], hw: [], ri: [], re: [], ra: [], rb: [] };
  for (let i = 0; i <= SAMPLES; i++) {
    const r = ringRaw(i / SAMPLES * TAU);
    for (const k in t) t[k].push(r[k]);
  }
  for (const k in t) t[k] = Float64Array.from(t[k]);
  return t;
})();
function look(table, phi) {
  let k = phi / TAU * SAMPLES;
  k = ((k % SAMPLES) + SAMPLES) % SAMPLES;
  const i = Math.floor(k);
  return lerp(table[i], table[i + 1], k - i);
}
export const ring = Object.freeze({
  rc: phi => look(TABLE.rc, phi), hw: phi => look(TABLE.hw, phi), ri: phi => look(TABLE.ri, phi),
  re: phi => look(TABLE.re, phi), ra: phi => look(TABLE.ra, phi), rb: phi => look(TABLE.rb, phi),
});
/** Ponto a r metros do centro no ângulo phi. */
export const polar = (phi, r) => ({ u: CENTER.u + sin(phi) * r, v: CENTER.v + cos(phi) * r });
export const toPolar = (u, v) => ({ phi: atan2(u - CENTER.u, v - CENTER.v), r: hypot(u - CENTER.u, v - CENTER.v) });

// ------------------------------------------------------------------ miolo: pátio de 360° e ligações
export const PAD = Object.freeze({ u: -30, v: 468, r: 35 });

/** Curva suave (Catmull-Rom centrípeta simplificada) pelos pontos, amostrada a cada ~`step` m. */
export function spline(points, step = 3) {
  const out = [], P = i => points[max(0, min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2), n = max(2, Math.ceil(hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
      out.push({ u: f(0), v: f(1) });
    }
  }
  return out;
}
const at = (phi, r) => { const p = polar(phi, r); return [p.u, p.v]; };
const onRing = (phi, k = 0) => at(phi, ring.rc(phi) + ring.hw(phi) * k);

/** Ligações do miolo (asfalto, 15 m de largura, com a boca mais aberta onde encontram o anel e o pátio). */
export const LINKS = Object.freeze([
  { id: 'grampo', name: 'Grampo', pts: [onRing(0.98, 0.1), at(1.02, 88), [57, 512], [36, 497], [26, 474], [36, 450], [58, 437], at(2.14, 88), onRing(2.2, 0.1)] },
  { id: 'esse', name: 'S do miolo', pts: [onRing(-0.12, 0.1), at(-0.16, 90), [-6, 546], [2, 523], [-14, 505], [-24, 490]] },
  { id: 'saida', name: 'Saída do pátio', pts: [[-40, 452], [-52, 434], [-46, 416], [-50, 400], at(-2.55, 92), onRing(-2.62, 0.1)] },
  { id: 'ponte', name: 'Pátio ↔ grampo', pts: [[-4, 470], [10, 474], [27, 474]] },
].map(def => {
  const pts = spline(def.pts, 2.5);
  let d = 0;
  pts.forEach((p, i) => { if (i) d += hypot(p.u - pts[i - 1].u, p.v - pts[i - 1].v); p.d = d; });
  const flare = def.id === 'ponte' ? 4 : 7;
  for (const p of pts) p.half = 7.5 + flare * max(1 - smooth(p.d / 20), 1 - smooth((d - p.d) / 20));
  return Object.freeze({ ...def, pts, L: d });
}));

/** Distância lateral do ponto à ligação menos a meia largura (negativa = em cima do asfalto dela). */
export function linkMargin(link, u, v) {
  const P = link.pts;
  let best = Infinity;
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], dx = b.u - a.u, dz = b.v - a.v, L2 = dx * dx + dz * dz || 1;
    const t = max(0, min(1, ((u - a.u) * dx + (v - a.v) * dz) / L2));
    const d = hypot(u - a.u - dx * t, v - a.v - dz * t) - lerp(a.half, b.half, t);
    if (d < best) best = d;
  }
  return best;
}

// ------------------------------------------------------------------ ruas e áreas pavimentadas
export const AVENUE = Object.freeze({ half: 6, throat: 5, v0: MOUTH - 1, open0: 208, open1: 218 });
export const BOULEVARD = Object.freeze({ v: 267, half: 5, u: 186 });      // vai até as segundas entradas do estacionamento e do pátio
export const SERVICE_R = 188, SERVICE_HALF = 3.5;
export const PERIM = Object.freeze({ v0: 214, u: 198, r: 198 });
/** Portão da pista (sul) e portão de serviço (nordeste). */
export const GATE = Object.freeze({ half: 6, open: 15, v0: 272, wall: 306 });
export const SERVICE_GATE = Object.freeze({ phi: 0.42, half: 5, open: 8 });

/** Meia largura da avenida em v (sai da boca do trevo com 5 m e abre para 6). */
export const avenueHalf = v => lerp(AVENUE.throat, AVENUE.half, smooth((v - AVENUE.open0) / (AVENUE.open1 - AVENUE.open0)));
const GATE_END = CENTER.v - ring.re(PI) + 2;     // onde o portão encontra a pista
export const gateHalf = v => lerp(GATE.half, GATE.open, smooth((v - GATE.wall) / (GATE_END - 8 - GATE.wall)));
export const serviceGateHalf = r => lerp(SERVICE_GATE.half, SERVICE_GATE.open, 1 - smooth((r - ring.rb(SERVICE_GATE.phi)) / 10));

/** Via de serviço: do bulevar, pelos dois lados, até o anel por trás das arquibancadas. */
export const SERVICE_ROAD = Object.freeze((() => {
  const side = s => [[s * 146, 267], [s * 167, 267.6], [s * 181.5, 279.5], [s * 187.3, 312], [s * 188.4, 380], [s * 188.4, 440]];
  const arcPts = [];
  for (let k = 0; k <= 28; k++) arcPts.push(at(lerp(1.62, -1.62, k / 28), SERVICE_R));
  return spline([...side(1), ...arcPts, ...side(-1).reverse()], 5);
})());

export const LOT = Object.freeze({ u0: 16, u1: 186, v0: 216.5, v1: 254, stallW: 2.6, stallD: 5, su0: 28, su1: 174, throats: [[16, 25], [177, 186]] });
/** Fileiras de vagas: v do fundo da vaga e para onde o carro aponta (dir em v). */
export const LOT_ROWS = Object.freeze([{ back: 217, dir: -1 }, { back: 234, dir: 1 }, { back: 236, dir: -1 }, { back: 253, dir: 1 }]);
/** Pátio das equipes (carretas, tendas e veículos de apoio), à direita, depois da oficina. */
export const PADDOCK = Object.freeze({ u0: -186, u1: -46, v0: 217, v1: 256, throats: [[-62, -52], [-184, -174]] });
/** Canteiro central do estacionamento (palmeiras e postes). */
export const LOT_MEDIAN = Object.freeze({ u0: 28, u1: 174, v0: 234.05, v1: 235.95 });
/** Terreno pavimentado da oficina (o prédio tem o referencial próprio, ver workshop/DriftWorkshopLayout.js). */
export const WORKSHOP_SITE = Object.freeze({ u: -8.6, v: 244, rot: PI / 2 });
export const WORKSHOP_LOT = Object.freeze({ u0: -40, u1: -5.5, v0: 220, v1: 257 });

/** Praça (piso intertravado) entre o bulevar e as arquibancadas, e o passeio em volta delas. */
export const PLAZA = Object.freeze({ u: 118, v0: 273, v1: 345, r0: 159, r1: 170.5 });
/** Canteiros da praça (grama e árvores, no nível do piso). */
export const BEDS = Object.freeze([[14, 283, 27, 303], [-26, 296, -13.5, 306], [70, 291, 88, 303], [36, 291.5, 62, 301], [-58, 291, -42, 304], [-114, 289, -74, 301], [104, 294, 116, 306]].map(([u0, v0, u1, v1]) => ({ u0, v0, u1, v1 })));

const inRect = (R, u, v) => u >= R.u0 && u <= R.u1 && v >= R.v0 && v <= R.v1;
const nearService = (u, v) => {
  const { r } = toPolar(u, v);
  if (v > 445) return abs(r - SERVICE_R) <= SERVICE_HALF;
  if (abs(u) < 140 || v > 460) return false;
  const P = SERVICE_ROAD;
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1];
    if (a.v > 452 && b.v > 452) continue;
    const dx = b.u - a.u, dz = b.v - a.v, L2 = dx * dx + dz * dz || 1, t = max(0, min(1, ((u - a.u) * dx + (v - a.v) * dz) / L2));
    if (hypot(u - a.u - dx * t, v - a.v - dz * t) <= SERVICE_HALF) return true;
  }
  return false;
};

/** Dentro da cerca? (`slack` m a mais) */
export function inPerimeter(u, v, slack = 0) {
  if (v < PERIM.v0 - slack) return v > MOUTH - 7 - slack && abs(u) <= AVENUE.throat + 0.4 + slack;   // garganta da entrada
  if (abs(u) > PERIM.u + slack) return false;
  return v <= CENTER.v || hypot(u - CENTER.u, v - CENTER.v) <= PERIM.r + slack;
}

/**
 * O que há no piso em (u, v): 'pista' (anel, pátio e ligações), 'escape' (asfalto depois da borda), 'brita', 'miolo'
 * (grama dentro da pista), 'rua' (avenida, bulevar, vagas, serviço, oficina), 'piso' (praça e passeio), 'grama', ou null
 * fora do complexo. A altura é sempre a mesma (FLOOR_Y).
 */
export function surfaceKind(u, v) {
  if (!inPerimeter(u, v)) return null;
  const { phi, r } = toPolar(u, v);
  if (r < ring.rb(phi)) {
    if (r > ring.re(phi)) {
      if (v < CENTER.v && abs(u) < gateHalf(v)) return 'rua';
      return r <= ring.ra(phi) || abs(sin(phi - SERVICE_GATE.phi) * r) < SERVICE_GATE.open ? 'escape' : 'brita';
    }
    if (r >= ring.ri(phi)) return 'pista';
    if (hypot(u - PAD.u, v - PAD.v) <= PAD.r) return 'pista';
    for (const l of LINKS) if (linkMargin(l, u, v) <= 0) return 'pista';
    return 'miolo';
  }
  if (v < PERIM.v0 + 60 && abs(u) <= avenueHalf(v)) return 'rua';
  if (abs(v - BOULEVARD.v) <= BOULEVARD.half && abs(u) <= BOULEVARD.u) return 'rua';
  if (v < CENTER.v && v >= GATE.v0 - 1 && abs(u) <= gateHalf(v)) return 'rua';
  if (abs(wrap(phi - SERVICE_GATE.phi)) < 0.3 && r < SERVICE_R && abs(sin(phi - SERVICE_GATE.phi) * r) <= serviceGateHalf(r)) return 'rua';
  if (nearService(u, v)) return 'rua';
  if (inRect(LOT, u, v)) return inRect(LOT_MEDIAN, u, v) ? 'grama' : 'rua';
  if (inRect(PADDOCK, u, v) || inRect(WORKSHOP_LOT, u, v)) return 'rua';
  if (v >= LOT.v1 && v <= BOULEVARD.v && [...LOT.throats, ...PADDOCK.throats].some(([a, b]) => u >= a && u <= b)) return 'rua';
  if (v < 310 && BEDS.some(b => inRect(b, u, v))) return 'grama';
  if (r <= PLAZA.r1) return 'piso';
  if (v >= PLAZA.v0 && v < PLAZA.v1 && abs(u) <= PLAZA.u) return 'piso';
  return 'grama';
}
export const PAVED = Object.freeze({ pista: true, escape: true, rua: true, piso: true, brita: false, miolo: false, grama: false });

// ------------------------------------------------------------------ arquibancadas
export const STAND = Object.freeze({ width: 19, gap: 0.5, row: 0.82, rise: 0.44, base: 1.55, seat: 0.56, clear: 2.9, aisle: 1.5 });
/** Setores (ângulos), fileiras, cobertura e o quanto enchem (o público se concentra perto do portão, sem lotar um ponto só). */
export const SECTORS = Object.freeze([
  { id: 'A', name: 'Arquibancada A', from: 3.03, to: 2.2, rows: 12, roof: true, fill: 0.27 },
  { id: 'B', name: 'Arquibancada B', from: -3.03, to: -2.24, rows: 12, roof: true, fill: 0.27 },
  { id: 'C', name: 'Arquibancada C', from: 1.98, to: 0.78, rows: 9, roof: false, fill: 0.17 },
  { id: 'D', name: 'Arquibancada D', from: -2.02, to: -0.98, rows: 9, roof: false, fill: 0.15 },
  { id: 'E', name: 'Arquibancada E', from: -0.8, to: -0.02, rows: 9, roof: false, fill: 0.19 },
]);

/**
 * Módulos retos de 19 m, de frente para a pista: cada um fica à frente do muro na corda dele (nunca invade a pista) e
 * o próximo começa onde a frente do anterior acaba. { u, v (meio da frente), phi, rows, depth, height, roof, sector }
 */
export const STANDS = Object.freeze((() => {
  const out = [], half = STAND.width / 2;
  for (const S of SECTORS) {
    const dir = Math.sign(wrap(S.to - S.from));
    let phi = S.from;
    for (let guard = 0; guard < 40; guard++) {
      const step = 2 * Math.atan((half + STAND.gap / 2) / 158), mid = phi + dir * step / 2;
      if (dir * (S.to - (phi + dir * step)) < -0.02) break;
      let D = 0;
      for (let k = -6; k <= 6; k++) { const a = mid + k / 6 * step / 2; D = max(D, ring.rb(a) * cos(a - mid)); }
      D += STAND.clear;
      const s2 = 2 * Math.atan((half + STAND.gap / 2) / D), m2 = phi + dir * s2 / 2, p = polar(m2, D);
      out.push(Object.freeze({ u: p.u, v: p.v, phi: wrap(m2), D, rows: S.rows, depth: S.rows * STAND.row + 0.9, height: STAND.base + S.rows * STAND.rise, roof: S.roof, sector: S.id, fill: S.fill, index: out.length }));
      phi += dir * s2;
    }
  }
  return out;
})());

/** Ponto do módulo (x: ao longo da frente, z: para trás, a partir da frente) no complexo. */
export function standPoint(m, x, z) {
  const s = sin(m.phi), c = cos(m.phi);
  return { u: m.u + x * c + z * s, v: m.v - x * s + z * c };
}
/** Gradis que fecham, no alinhamento do fundo, o vão entre dois módulos do mesmo setor (nenhum carro entra ali): [u0, v0, u1, v1]. */
export const STAND_GATES = Object.freeze(STANDS.flatMap((m, i) => {
  const n = STANDS[i + 1];
  if (!n || n.sector !== m.sector) return [];
  const s = Math.sign(cos(m.phi) * (n.u - m.u) - sin(m.phi) * (n.v - m.v)), half = STAND.width / 2;
  const a = standPoint(m, s * half, m.depth - 0.3), b = standPoint(n, -s * half, n.depth - 0.3);
  return [[a.u, a.v, b.u, b.v]];
}));
/** Piso da fileira k (0 = a mais baixa) e a distância dela à frente do módulo. */
export const rowY = k => STAND.base + k * STAND.rise;
export const rowZ = k => 0.95 + k * STAND.row;
/** Assentos de uma fileira: x de cada um (com o corredor da escada no meio). */
export const SEATS_X = Object.freeze((() => {
  const out = [], n = Math.floor((STAND.width / 2 - 0.45 - STAND.aisle / 2) / STAND.seat);
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) out.push(s * (STAND.aisle / 2 + (k + 0.5) * STAND.seat));
  return out.sort((a, b) => a - b);
})());
export const CAPACITY = STANDS.reduce((n, m) => n + m.rows * SEATS_X.length, 0);

/**
 * Público das arquibancadas: grupos de 1 a 5 pessoas espalhados pelas fileiras (mais gente no meio e embaixo, poucas de
 * pé), sempre um por assento. { u, v, y, h (rumo: para a pista), standing, seed, module }
 */
export function standCrowd(density = 1) {
  const rand = seeded(20261), out = [], n = SEATS_X.length;
  for (const m of STANDS) {
    const wave = 0.7 + 0.6 * rand();                                   // cada módulo enche um pouco diferente
    for (let k = 0; k < m.rows; k++) {
      const want = m.fill * density * wave * (1.25 - 0.5 * k / m.rows);
      for (let i = 0; i < n;) {
        const group = 1 + Math.floor(rand() * rand() * 5);
        if (rand() < want / (1 + (group - 1) * 0.55)) {
          for (let g = 0; g < group && i < n; g++, i++) {
            const standing = rand() < (k === m.rows - 1 ? 0.4 : 0.09), x = SEATS_X[i] + (rand() - 0.5) * 0.08, p = standPoint(m, x, rowZ(k) + (standing ? 0.12 : 0.36));
            out.push({ u: p.u, v: p.v, y: rowY(k), h: wrap(m.phi + PI + (rand() - 0.5) * 0.5), standing, seed: rand(), module: m.index });
          }
          i++;                                                          // um lugar vago depois do grupo
        } else i += 1 + (rand() < 0.5 ? 1 : 0);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ equipamentos e mobiliário (posições usadas pelo desenho e pela colisão)
/** Torres de luz: atrás das arquibancadas, voltadas para a pista. */
export const TOWERS = Object.freeze([0.16, 0.68, 1.42, 2.1, 2.76, -2.76, -2.13, -1.5, -0.89].map(phi => ({ phi, ...polar(phi, 173), h: 27 })));
/** Telão (nordeste, no vão entre as arquibancadas) e o pórtico de largada sobre o anel. */
export const SCREEN = Object.freeze({ phi: 0.2, r: ring.rb(0.2) + 6, w: 17, h: 9.6, y: 5.4 });
export const GANTRY = Object.freeze({ phi: 2.62 });
/** Torre de controle, ao lado do portão. */
export const CONTROL = Object.freeze({ u: -32, v: 289.5, hw: 6, hd: 4.6, h: 15 });
/** Pórtico e guaritas da entrada. */
export const PORTAL = Object.freeze({ v: 217.4, post: 8.4, h: 8.6 });
export const BOOTHS = Object.freeze([{ u: 9.8, v: 224, hw: 1.5, hd: 2 }]);
/** Praça: food trucks, sanitários e palco de premiação. (rot: rumo da frente) */
export const FOOD_TRUCKS = Object.freeze([
  { u: 34, v: 284, rot: PI, color: 0xc8322b, name: 'BURGER BOX' }, { u: 46.5, v: 284, rot: PI, color: 0x1f7a5a, name: 'PASTEL & CALDO' }, { u: 59, v: 284.6, rot: PI, color: 0xe0a21b, name: 'AÇAÍ DA ILHA' },
].map(t => ({ ...t, hw: 3.3, hd: 1.25 })));
export const RESTROOM = Object.freeze({ u: 96, v: 287, hw: 7, hd: 3.4, h: 3.4 });
export const PODIUM = Object.freeze({ u: -62, v: 284, hw: 5.5, hd: 2.6, h: 0.9 });
/** Mesas com guarda-sol (o público come e conversa aqui). */
export const TABLES = Object.freeze([[30, 278.2], [37, 279.4], [44, 278.1], [51, 279.3], [58, 278.2], [65, 279.5], [73, 281.5], [80, 278.6], [75, 288]].map(([u, v]) => ({ u, v })));
/** Muretas-floreira entre o bulevar e a praça: pedestre passa, carro não. */
export const PLANTERS = Object.freeze((() => {
  const out = [];
  for (const s of [-1, 1]) for (let u = 11; u < PLAZA.u - 2; u += 5.4) out.push({ u: s * u, v: 274, hw: 1.95, hd: 0.45 });
  return out;
})());
/** Tendas das equipes, com a lona aberta, e os veículos de apoio e carretas do pátio. */
export const TENTS = Object.freeze([-84, -100, -116].map((u, i) => ({ u, v: 224, hw: 6, hd: 4.2, h: 3.1, team: i })));
export const SUPPORT = Object.freeze([
  { kind: 'ambulancia', u: -69, v: 253, rot: PI / 2, hw: 1.05, hl: 2.9 },
  { kind: 'guincho', u: -79, v: 253, rot: PI / 2, hw: 1.15, hl: 3.6 },
  { kind: 'bombeiros', u: -89.5, v: 253, rot: PI / 2, hw: 1.2, hl: 3.8 },
  { kind: 'carreta', u: -138, v: 228, rot: 0, hw: 1.3, hl: 7.6, color: 0x1d4fa3 },
  { kind: 'carreta', u: -146, v: 228, rot: 0, hw: 1.3, hl: 7.6, color: 0xb3221c },
  { kind: 'carreta', u: -154, v: 228, rot: 0, hw: 1.3, hl: 7.6, color: 0x20242b },
  { kind: 'carreta', u: -162, v: 228, rot: 0, hw: 1.3, hl: 7.6, color: 0xe08a1a },
]);
/** Carro em exposição no canteiro da entrada (num pedestal) e as bandeiras do bulevar. */
export const PLINTH = Object.freeze({ u: 11.5, v: 246, hw: 2.1, hd: 3.4, h: 0.75, rot: -2.2 });
export const FLAGS = Object.freeze((() => {
  const out = [];
  for (const u of [-112, -96, -80, 80, 96, 112]) out.push({ u, v: 258.6 });
  for (const s of [-1, 1]) for (const v of [278, 285, 292, 299]) out.push({ u: s * 9.6, v });
  return out;
})());
/** Postes de luz das ruas, do estacionamento e da praça. (rot: para onde o braço aponta) */
export const LAMPS = Object.freeze((() => {
  const out = [];
  for (const u of [-140, -112, -84, -47, -26, 26, 56, 84, 112, 140]) out.push({ u, v: 260.7, rot: 0 });
  for (const u of [40, 72, 104, 136, 166]) out.push({ u, v: 235, rot: 0, double: true });
  for (const u of [-66, -98, -130, -166]) out.push({ u, v: 239.5, rot: 0, double: true });
  for (const u of [-94, -46, 26, 66, 100]) out.push({ u, v: 292.5, rot: PI });
  for (const v of [232, 253]) out.push({ u: 7.6, v, rot: -PI / 2 });
  for (let k = 0; k < 13; k++) { const phi = lerp(1.52, -1.52, k / 12); if (abs(phi - SERVICE_GATE.phi) > 0.08) out.push({ ...polar(phi, SERVICE_R + 5.6), rot: wrap(phi + PI) }); }
  return out;
})());

/** Pilhas de pneus na frente do muro: nas áreas de escape (a primeira, dos dois lados do portão de serviço) e na dobra. */
export const TIRE_ZONES = Object.freeze([[0.31, 0.05], [0.735, 0.245], [-1.05, 0.28], [2.0, 0.26], [KINK - 0.42, 0.12]].map(([phi, w]) => ({ from: phi - w, to: phi + w })));
export const TIRE_DEPTH = 0.95;
/** Quanto a pilha avança do muro para a pista em phi: as pontas nascem do muro, para a lateral do carro não enroscar nelas. */
export const tireReach = (z, phi) => TIRE_DEPTH * smooth(min(phi - z.from, z.to - phi) * 150 / 6);
/** Protetores (pneus) soltos no miolo: as pontas de grama das ligações, onde se erra a entrada. */
export const INFIELD_TIRES = Object.freeze([{ u: 47, v: 474, r: 1.1 }, { u: 13, v: 446, r: 1.1 }, { u: 9, v: 498, r: 1.1 }]);
/**
 * Árvore de Natal, no centro do pátio de 360°: dá para girar em volta dela (sobram ~30 m de asfalto). h: altura da ponta;
 * r: raio da copa embaixo; skirt: altura em que a copa começa; base: raio da base, a única parte sólida.
 */
export const XMAS_TREE = Object.freeze({ u: PAD.u, v: PAD.v, h: 27, r: 7.6, base: 5.2, skirt: 2.6 });

// ------------------------------------------------------------------ muros, cercas e sólidos
/** Um ponto do muro da pista cai num dos portões? */
export function inGateGap(phi) {
  const r = ring.rb(phi), p = polar(phi, r);
  if (p.v < CENTER.v && abs(p.u) < GATE.open) return true;
  return abs(wrap(phi - SERVICE_GATE.phi)) < 0.2 && abs(sin(phi - SERVICE_GATE.phi) * r) < SERVICE_GATE.open;
}
/** Trechos do muro da pista, entre os portões: [[phi...]...], de ~3 em 3 m, com as pontas exatas. */
export const BARRIER_RUNS = Object.freeze((() => {
  const edge = (a, b) => { for (let i = 0; i < 40; i++) { const m = (a + b) / 2; inGateGap(m) ? a = m : b = m; } return b; };   // a dentro do vão, b fora
  const s0 = edge(SERVICE_GATE.phi, SERVICE_GATE.phi + 0.2), g0 = edge(PI, PI - 0.3), g1 = edge(PI, PI + 0.3), s1 = edge(SERVICE_GATE.phi + TAU, SERVICE_GATE.phi + TAU - 0.2);
  return [[s0, g0], [g1, s1]].map(([a, b]) => {
    const n = Math.ceil((b - a) * 150 / 3);
    return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
  });
})());

/** Muros do portão da pista e do portão de serviço (da ponta do muro da pista até a praça/via de serviço). */
export const GATE_WALLS = Object.freeze((() => {
  const out = [];
  for (const [k, side] of [[0, 1], [1, -1]]) {
    const run = BARRIER_RUNS[k], phi = k ? run[0] : run[run.length - 1], p = polar(phi, ring.rb(phi)), pts = [[p.u, p.v]];
    for (let v = Math.floor(p.v - 1); v > GATE.wall; v -= 3) pts.push([side * (gateHalf(v) + 0.7), v]);
    pts.push([side * (GATE.half + 0.7), GATE.wall]);
    out.push(pts);
  }
  const { phi } = SERVICE_GATE, F = [sin(phi), cos(phi)], S = [cos(phi), -sin(phi)];
  for (const [k, side] of [[0, 1], [1, -1]]) {
    const run = BARRIER_RUNS[k], a = k ? run[run.length - 1] : run[0], p = polar(a, ring.rb(a)), pts = [[p.u, p.v]], r0 = hypot(p.u, p.v - CENTER.v);
    for (let r = r0 + 2; r < 180; r += 3) { const w = side * (serviceGateHalf(r) + 0.6); pts.push([CENTER.u + F[0] * r + S[0] * w, CENTER.v + F[1] * r + S[1] * w]); }
    out.push(pts);
  }
  return out;
})());

/** Cerca do complexo, da boca do trevo até a boca do trevo. */
export const FENCE = Object.freeze((() => {
  const T = AVENUE.throat + 0.35, pts = [[T, MOUTH + 0.9], [T, 209], [avenueHalf(214) + 0.9, PERIM.v0]];
  const line = (u0, v0, u1, v1, step) => { const n = Math.ceil(hypot(u1 - u0, v1 - v0) / step); for (let i = 1; i <= n; i++) pts.push([lerp(u0, u1, i / n), lerp(v0, v1, i / n)]); };
  line(pts[2][0], PERIM.v0, PERIM.u, PERIM.v0, 8), line(PERIM.u, PERIM.v0, PERIM.u, CENTER.v, 8);
  for (let k = 1; k < 78; k++) pts.push(at(lerp(PI / 2, -PI / 2, k / 78), PERIM.r));
  pts.push([-PERIM.u, CENTER.v]);
  line(-PERIM.u, CENTER.v, -PERIM.u, PERIM.v0, 8), line(-PERIM.u, PERIM.v0, -pts[2][0], PERIM.v0, 8);
  pts.push([-T, 209], [-T, MOUTH + 0.9]);
  return pts;
})());

/** Árvores e palmeiras dentro da cerca (canteiros do estacionamento, da praça e atrás da via de serviço). */
export const INNER_TREES = Object.freeze((() => {
  const out = [], rand = seeded(4242), add = (u, v, kind) => out.push({ u, v, kind, s: 0.85 + rand() * 0.4, r: 0.35 });
  for (let u = 34; u < 172; u += 16) if (![40, 72, 104, 136, 166].some(l => abs(l - u) < 3)) add(u, 235, 'palm');
  for (let u = 30; u < 172; u += 12) add(u, 257.4, 'palm');
  for (const u of [-66, -75, -91, -104, -120, -133, -150, -166]) add(u, 259.9, 'palm');
  for (const s of [-1, 1]) for (let k = 0; k < 40; k++) {               // cantos entre a praça, o passeio e a via de serviço
    const u = s * (124 + rand() * 52), v = 279 + rand() * 90;
    if (toPolar(u, v).r < 173 || surfaceKind(u, v) !== 'grama' || [[0, 1.5], [0, -1.5], [1.5, 0], [-1.5, 0]].some(([a, b]) => surfaceKind(u + a * 2, v + b * 2) !== 'grama')) continue;
    if (out.some(t => hypot(t.u - u, t.v - v) < 6) || LAMPS.some(l => hypot(l.u - u, l.v - v) < 3)) continue;
    add(u, v, 'tree');
  }
  for (const [u, v] of [[-72, 279], [-86, 280], [-100, 279], [-113, 281], [113, 281]]) add(u, v, 'palm');
  for (const b of BEDS) {                                                // canteiros da praça
    const nu = max(1, Math.round((b.u1 - b.u0) / 9)), nv = max(1, Math.round((b.v1 - b.v0) / 9));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = lerp(b.u0, b.u1, (i + 0.5) / nu) + (rand() - 0.5) * 2, v = lerp(b.v0, b.v1, (j + 0.5) / nv) + (rand() - 0.5) * 2;
      if (!LAMPS.some(l => hypot(l.u - u, l.v - v) < 2)) add(u, v, (i + j) % 3 ? 'tree' : 'palm');
    }
  }
  for (let k = 0; k < 34; k++) {                                          // renque entre o passeio e a via de serviço
    const phi = lerp(1.95, -1.95, k / 33) + (rand() - 0.5) * 0.04, p = polar(phi, 177.5 + (rand() - 0.5) * 4);
    if (surfaceKind(p.u, p.v) === 'grama' && (wrap(phi - SERVICE_GATE.phi) < -0.07 || wrap(phi - SERVICE_GATE.phi) > 0.14) && !out.some(t => hypot(t.u - p.u, t.v - p.v) < 5)) add(p.u, p.v, k % 3 ? 'tree' : 'palm');
  }
  return out;
})());

/** Peças soltas que também são sólidas: totens de direção, pilares do portão da pista, geradores e o contêiner do serviço. */
export const TOTEMS = Object.freeze([{ u: -8.6, v: 258.8, signs: ['pista', 'praca', 'estac'] }, { u: 9.4, v: 258.9, signs: ['estac', 'equipes'] }]);
export const GENERATORS = Object.freeze([{ u: -128, v: 219.5 }, { u: -172, v: 220 }]);
export const CONTAINER = Object.freeze({ ...polar(SERVICE_GATE.phi + 0.1, SERVICE_R - 9.5), hw: 3, hd: 1.2, rot: SERVICE_GATE.phi });
/** Placas em poste: { u, v, rot, y, w, h, sign }. */
export const POSTS = Object.freeze([
  { u: -49, v: 257.4, rot: PI, y: 2.3, w: 2.6, h: 0.58, sign: 'equipes' },
  { ...polar(SERVICE_GATE.phi - 0.05, SERVICE_R - 5.2), rot: SERVICE_GATE.phi, y: 2.4, w: 2.8, h: 0.62, sign: 'servico' },
  ...[-1, 1].map(s => ({ u: s * 9.2, v: GATE.wall + 0.6, rot: PI, y: 1.9, w: 1.9, h: 1.3, sign: 'regras' })),
]);

/** Retângulo [u, v, meia largura, meia profundidade, rumo] de tudo o que é bloco. */
export function solidRects() {
  const out = [], add = (o, rot = 0, tag = '') => out.push({ u: o.u, v: o.v, hw: o.hw, hd: o.hd, rot, tag });
  for (const m of STANDS) { const c = standPoint(m, 0, m.depth / 2); add({ ...c, hw: STAND.width / 2, hd: m.depth / 2 }, m.phi, 'arquibancada'); }
  add(CONTROL, 0, 'torre'), add(RESTROOM, 0, 'sanitários'), add(PODIUM, 0, 'pódio'), add(PLINTH, PLINTH.rot, 'pedestal');
  for (const b of BOOTHS) add(b, 0, 'guarita');
  for (const t of FOOD_TRUCKS) add(t, t.rot, 'food truck');
  for (const p of PLANTERS) add(p, 0, 'floreira');
  for (const s of SUPPORT) add({ u: s.u, v: s.v, hw: s.hw, hd: s.hl }, s.rot, s.kind);
  for (const t of TOTEMS) add({ ...t, hw: 1.25, hd: 0.35 }, PI, 'totem');
  for (const g of GENERATORS) add({ ...g, hw: 1.3, hd: 0.65 }, 0, 'gerador');
  for (const s of [-1, 1]) add({ u: s * (GATE.half + 1.15), v: GATE.wall - 0.6, hw: 0.25, hd: 0.25 }, 0, 'portão da pista');
  add(CONTAINER, CONTAINER.rot, 'contêiner');
  for (const c of parkedCars()) add({ u: c.u, v: c.v, hw: c.hw, hd: c.hl }, c.h, 'carro parado');
  const sc = polar(SCREEN.phi, SCREEN.r);
  add({ ...sc, hw: SCREEN.w / 2 - 1, hd: 0.8 }, SCREEN.phi, 'telão');
  return out;
}

/** Postes, árvores e pilares finos: círculos { u, v, r, tag }. */
export function solidCircles() {
  const out = [], add = (p, r, tag) => out.push({ u: p.u, v: p.v, r, tag });
  for (const t of TOWERS) add(t, 1.0, 'torre de luz');
  for (const l of LAMPS) add(l, 0.18, 'poste');
  for (const f of FLAGS) add(f, 0.1, 'bandeira');
  for (const t of INNER_TREES) add(t, t.r, 'árvore');
  for (const t of TABLES) add(t, 0.75, 'mesa');
  for (const t of INFIELD_TIRES) add(t, t.r, 'pneus');
  add(XMAS_TREE, XMAS_TREE.base + 0.12, 'árvore de Natal');
  for (const p of POSTS) add(p, 0.1, 'placa');
  for (const s of [-1, 1]) add({ u: s * PORTAL.post, v: PORTAL.v }, 0.75, 'pórtico');
  for (const t of TENTS) for (const a of [-1, 1]) for (const b of [-1, 1]) add({ u: t.u + a * t.hw, v: t.v + b * t.hd }, 0.12, 'tenda');
  const g = GANTRY.phi;
  add(polar(g, ring.ri(g) - 2.2), 0.6, 'pórtico de largada');
  add(polar(g, ring.rb(g) + 1.1), 0.6, 'pórtico de largada');
  return out;
}

/**
 * Muros: segmentos [u0, v0, u1, v1, meia espessura, tag, vão] (muro da pista, pneus, portões, gradis e cerca). `vão` só existe no
 * primeiro trecho dos muros dos portões, onde eles fazem quina com o muro da pista: o lado (x local) da abertura.
 */
export function solidWalls() {
  const out = [], chain = (pts, half, tag) => { for (let i = 0; i < pts.length - 1; i++) out.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], half, tag]); };
  for (const run of BARRIER_RUNS) chain(run.map(phi => at(phi, ring.rb(phi) + 0.2)), 0.22, 'muro');
  for (const z of TIRE_ZONES) {
    const n = Math.ceil((z.to - z.from) * 150 / 2);
    chain(Array.from({ length: n + 1 }, (_, i) => { const phi = lerp(z.from, z.to, i / n); return at(phi, ring.rb(phi) + TIRE_DEPTH / 2 - tireReach(z, phi)); }), TIRE_DEPTH / 2, 'pneus');
  }
  GATE_WALLS.forEach((w, k) => { const first = out.length; chain(w, 0.25, 'portão'); out[first].push([1, -1, -1, 1][k]); });
  for (const g of STAND_GATES) out.push([...g, 0.12, 'gradil']);
  chain(FENCE, 0.2, 'cerca');
  return out;
}

// ------------------------------------------------------------------ estacionamento
/** Vagas do estacionamento: { u, v (centro), h (rumo do carro), row }. */
export function lotStalls() {
  const out = [], n = Math.floor((LOT.su1 - LOT.su0) / LOT.stallW);
  LOT_ROWS.forEach((row, k) => {
    for (let i = 0; i < n; i++) out.push({ u: LOT.su0 + (i + 0.5) * LOT.stallW, v: row.back - row.dir * LOT.stallD / 2, h: row.dir > 0 ? 0 : PI, row: k });
  });
  return out;
}
/** Vagas que o trânsito usa (ficam livres de carros parados). */
export const NPC_STALLS = Object.freeze([10, 22, 34, 46].map(i => ({ u: LOT.su0 + (i + 0.5) * LOT.stallW, v: 250.5 })));
/**
 * Estilos dos carros do encontro: modelo do jogo, aparência (a mesma da oficina), rodas da frente viradas (rad) e as cores que
 * combinam com ele. Cada estilo é uma malha a mais na memória: melhor variar as cores que acrescentar muitos.
 */
export const PARKED_STYLES = Object.freeze([
  { id: 'chevette', steer: 0.42, look: { wheels: 'estrela', rimFront: 15, rimRear: 16, lowering: 0.75, kit: ['parachoque_dianteiro_drift', 'parachoque_traseiro_drift', 'saia_esquerda_drift', 'saia_direita_drift', 'aerofolio_drift'] }, colors: ['#c4161c', '#e7e7e3', '#1b1b1d', '#5b2a86'] },
  { id: 'chevette', look: { wheels: 'classica', rimFront: 14, rimRear: 14, lowering: 0.45 }, colors: ['#8a6a2e', '#2f5d8a', '#d9d4c4', '#2e6b46', '#a5521f'] },
  { id: 'gol_g5', steer: -0.35, look: { wheels: 'palito', rimFront: 17, rimRear: 17, lowering: 1 }, colors: ['#e9e9e6', '#2a4f8f', '#151517', '#a5161d'] },
  { id: 'saveiro', look: { wheels: 'orbital', rimFront: 17, rimRear: 17, lowering: 0.7 }, colors: ['#1f4fb5', '#e9e9e6', '#b01522', '#3b3e43'] },
  { id: 'astra', steer: 0.3, look: { wheels: 'raios_duplos', rimFront: 17, rimRear: 17, lowering: 0.6, kit: ['parachoque_dianteiro', 'parachoque_traseiro', 'saias'] }, colors: ['#121315', '#b5b8bb', '#9e1b22', '#1f3a6b'] },
  { id: 'civic', steer: -0.42, look: { wheels: 'forjada', rimFront: 16, rimRear: 16, lowering: 1, kit: ['parachoque_dianteiro', 'saias', 'aerofolio'] }, colors: ['#e9e9e5', '#1d3b6e', '#c79a1e', '#a5141b'] },
  { id: 'civic', look: { wheels: 'malha', rimFront: 15, rimRear: 15, lowering: 0.8 }, colors: ['#2a5a3c', '#16171a', '#a9adb1', '#6e1923'] },
  { id: 'golf_gti', steer: 0.35, look: { wheels: 'concava', rimFront: 19, rimRear: 19, lowering: 1 }, colors: ['#4f5257', '#ecebe7', '#c1121c', '#1c2c4c'] },
  { id: 'mustang', look: { wheels: 'classica', rimFront: 15, rimRear: 15, lowering: 0.6 }, colors: ['#1c3f8c', '#121314', '#a3131d'] },
  { id: 'mustang_rtr', steer: -0.38, look: {}, colors: ['#e8c419', '#e8e8e4', '#b3121b', '#1d3a6d'] },
  { id: 'porsche', look: {}, colors: ['#ece9df', '#c8102e', '#b6b8ba', '#e0a800'] },
]);
/**
 * Turmas do encontro: [fileira, primeira vaga, estilos lado a lado, de ré?]. Quem vai junto para junto, com vagas livres entre um
 * grupo e outro, e quase todos de frente para o corredor, para mostrar o carro. As pontas das fileiras ficam vazias (manobra).
 */
const CREWS = [
  [0, 4, [0, 1, 3, 1]], [0, 13, [5, 6, 5]], [0, 20, [6]], [0, 25, [8, 9, 8]], [0, 33, [2, 4, 2]], [0, 41, [5, 10, 6]], [0, 49, [6, 3], false],
  [1, 5, [2, 3, 2, 4]], [1, 16, [10, 10, 5]], [1, 25, [0, 0, 1]], [1, 32, [0]], [1, 38, [5, 7, 5]], [1, 48, [4, 1], false],
  [2, 4, [7, 10, 10]], [2, 13, [1, 0, 1]], [2, 22, [6, 5, 6]], [2, 33, [8, 9, 8]], [2, 44, [3, 2], false], [2, 50, [4]],
  [3, 4, [4, 2, 4]], [3, 15, [9, 8]], [3, 27, [3, 1, 0]], [3, 39, [6, 2, 10]], [3, 51, [2], false],
];
/** Carros dos visitantes: { u, v, h, style, color, hw, hl } (hw e hl: meia largura e meio comprimento da carroceria). */
export function parkedCars() {
  const rand = seeded(777), stalls = lotStalls(), row = stalls.length / LOT_ROWS.length, used = PARKED_STYLES.map(() => 0), out = [];
  for (const [r, first, styles, reversed = true] of CREWS) {
    styles.forEach((style, k) => {
      const s = stalls[r * row + first + k], { id, colors } = PARKED_STYLES[style], [hw, hl] = VEHICLES[id].bodyHalfSize;
      out.push({
        u: s.u + (rand() - 0.5) * 0.14, v: s.v + (rand() - 0.5) * 0.12, h: s.h + (rand() - 0.5) * 0.022 + (reversed ? PI : 0), row: r,
        style, color: colors[used[style]++ % colors.length], hw, hl,
      });
    });
  }
  return out;
}

// ------------------------------------------------------------------ trânsito e volta à pista
const L2 = 2.35;
/** Visita do trânsito: da boca do trevo até a vaga (a parar de frente) e de volta. Pontos [u, v, limite (m/s)]. */
export function visitRoute(stall) {
  const B = BOULEVARD.v, a = LOT.throats[0], b = LOT.throats[1], x = stall.u;
  return {
    enter: [[-L2, MOUTH - 2, 7], [-L2, 214, 7], [-3, 222, 7], [-3, 258, 8], ...arc(9, 257.2, 12.15, -PI / 2, 0, 6), [12, B + L2, 6], ...arc(16.4, 263.05, 6.3, 0, PI / 2, 5), [22.7, 254, 5], ...arc(27.2, 249.8, 4.5, -PI / 2, -PI, 4).slice(1), [x - 12, 245.3, 5], [x - 5.2, 245.4, 4], ...arc(x - 5.2, 250.6, 5.2, PI, PI / 2, 3)],
    stop: [x, stall.v + 0.3, 3],
    back: [x - 5.2, 245.4],
    leave: [[x - 5.2, 245.4, 4], [x + 4, 245.4, 5], [174, 245.4, 5], ...arc(174.3, 250.4, 5, PI, PI / 2, 4), [179.3, 256, 5], ...arc(173.6, 259, 5.65, PI / 2, 0, 5), [170, B - L2, 6], [10, B - L2, 8], ...arc(10, 257.6, 7.05, 0, -PI / 2, 5), [2.95, 222, 7], [L2, 214, 7], [L2, MOUTH - 2, 7]],
  };
}
/** Arco de círculo: centro (cu, cv), raio r, do ângulo a0 ao a1 (ângulos como os rumos). */
function arc(cu, cv, r, a0, a1, v) {
  const n = max(4, Math.ceil(abs(a1 - a0) * r / 1.2)), out = [];
  for (let i = 0; i <= n; i++) { const t = lerp(a0, a1, i / n); out.push([cu + sin(t) * r, cv + cos(t) * r, v]); }
  return out;
}

/**
 * "Voltar à pista" dentro do complexo: na pista (ou perto dela), o meio do anel mais perto, no sentido em que o carro
 * estava; no resto, a avenida (de frente para o complexo). Devolve { u, v, h }.
 */
export function respawnAt(u, v, h) {
  const { phi, r } = toPolar(u, v);
  if (r < ring.rb(phi) + 4) {
    const p = polar(phi, ring.rc(phi)), q = polar(phi + 0.02, ring.rc(phi + 0.02)), t = atan2(q.u - p.u, q.v - p.v);
    return { ...p, h: cos(h - t) >= 0 ? t : wrap(t + PI) };
  }
  if (v < 262 && abs(u) < 60) return { u: -3, v: 226, h: 0 };
  return u > 0 ? { u: 60, v: BOULEVARD.v - L2, h: -PI / 2 } : { u: -60, v: BOULEVARD.v + L2, h: PI / 2 };
}

/** Contorno da ilha: a cerca afastada para fora (mais mato e morro no fundo, uma faixa baixa na frente). Pontos { u, v, nu, nv, band, hill }. */
export function shorePoints(step = 9) {
  const out = [], push = (u, v, nu, nv, band, hill) => out.push({ u, v, nu, nv, band, hill });
  const F = PERIM, V = CENTER.v, corner = 14, apron = u => lerp(49, 36, smooth((abs(u) - 24) / 26));   // na boca do trevo a terra vai até embaixo da laje
  for (let u = 0; u < F.u - corner; u += step) push(u, F.v0, 0, -1, apron(u), abs(u) < 26 ? 0 : 1.6);
  for (let k = 0; k <= 5; k++) { const t = lerp(PI, PI / 2, k / 5); push(F.u - corner + sin(t) * corner, F.v0 + corner + cos(t) * corner, sin(t), cos(t), lerp(36, 50, k / 5), lerp(1.6, 4, k / 5)); }
  for (let v = F.v0 + corner + step; v < V; v += step) push(F.u, v, 1, 0, 52, lerp(4, 9, (v - F.v0) / (V - F.v0)));
  for (let k = 0; k <= 70; k++) { const t = lerp(PI / 2, -PI / 2, k / 70); push(sin(t) * F.r, V + cos(t) * F.r, sin(t), cos(t), 52 + 22 * cos(t), 9 + 7 * max(0, cos(t)) + 2.5 * sin(5 * t)); }
  for (let v = V - step; v > F.v0 + corner; v -= step) push(-F.u, v, -1, 0, 52, lerp(4, 9, (v - F.v0) / (V - F.v0)));
  for (let k = 0; k <= 5; k++) { const t = lerp(-PI / 2, -PI, k / 5); push(-(F.u - corner) + sin(t) * corner, F.v0 + corner + cos(t) * corner, sin(t), cos(t), lerp(50, 36, k / 5), lerp(4, 1.6, k / 5)); }
  for (let u = -(F.u - corner) + step; u < -step / 2; u += step) push(u, F.v0, 0, -1, apron(u), abs(u) < 26 ? 0 : 1.6);
  return out;
}
/** Raio (em torno de CENTER) que contém a ilha inteira: visibilidade e exclusão das outras ilhas. */
export const ISLAND_R = 345;
