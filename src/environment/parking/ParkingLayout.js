/**
 * Edifício-garagem VERTICAL PARK (Avenida Vicente Leme dos Santos, Salto de Pirapora): medidas, pisos, paredes e os
 * percursos das provas. Sem Three.js: o jogo (geometria, física, colisão), o gerador das corridas e os testes usam
 * as mesmas contas.
 *
 * Coordenadas locais (u, v, y): u ao longo da avenida, v para dentro do terreno (a frente fica em v = -22), y para
 * cima. Térreo (nível 0), 5 pavimentos e a cobertura (nível 6), 4,2 m de piso a piso.
 *
 * Circulação (o circuito de drift): rampas retas em "tesoura" no meio do prédio (faixa A sobe para leste, faixa B
 * sobe para oeste, alternando a cada andar), com uma curva de 180° em cada ponta, do térreo até a cobertura; a
 * descida é a ESPIRAL, uma torre com 6 voltas inteiras (uma por andar) ligada a todos os andares pela ponta leste.
 * Cada andar tem ainda um anel de circulação em volta das rampas, com vagas nas laterais.
 */

// (o lugar — x, z, rotation, street, sidewalk — é o do prédio do mapa atual: placeParking, chamado por maps/citySites.js; aqui, o de Salto)
export const PARKING_SITE = Object.seal({
  id: 'vertical', map: 'salto', name: 'Vertical Park',
  x: -637.85, z: 278.37, rotation: 2.474, street: 'Avenida Vicente Leme dos Santos', sidewalk: 2.6,
});

export const LEVELS = 7;                  // térreo + 5 pavimentos + cobertura
export const TOP = LEVELS - 1;
export const BASE_Y = 0.06;               // piso do térreo (quase no nível da rua)
export const STOREY = 4.2;                // piso a piso
export const SLAB = 0.32;                 // espessura da laje
export const PARAPET = 1.1;               // mureta nas bordas e nas rampas
export const levelY = k => BASE_Y + k * STOREY;

export const DECK = Object.freeze({ u0: -36, u1: 36, v0: -22, v1: 22 });
export const BAYS = Object.freeze({ depth: 5, width: 2.6, from: -24, to: 24 });   // vagas em |v| de 17 a 22, só ao lado das rampas
export const AISLE = 17;                  // circulação até |v| = 17
export const BLOCK = Object.freeze({ u0: -24, u1: 24 });                         // trecho das rampas
export const STRIP = Object.freeze({ A: [-10.5, -2.5], B: [2.5, 10.5] });         // faixas das rampas (8 m)
export const MEDIAN = Object.freeze([-2.5, 2.5]);                                 // canteiro entre as faixas
export const RAMP_BLEND = 6;              // m de concordância em cada ponta (sem tranco na inclinação)
export const RAMP_LENGTH = BLOCK.u1 - BLOCK.u0;
export const HELIX = Object.freeze({ cu: 54, cv: 0, r0: 7.5, r1: 15.5, lane: 11.5, turns: TOP });
export const LINK = Object.freeze({ u0: 36, u1: 38.5, v0: -4.5, v1: 4.5 });       // ligação de cada andar com a espiral
export const ENTRANCE = Object.freeze({ u0: -15, u1: -3 });                       // portão do térreo (frente)
export const LOT = Object.freeze({ u0: -38, u1: 34, v0: -31, v1: -22 });           // pátio entre a calçada e o prédio
export const COLUMNS_U = Object.freeze([-32, -24, -16, -8, 0, 8, 16, 24, 32]);
export const AISLE_N = 13.75, AISLE_S = -13.75;     // eixo das circulações laterais
export const LANE_A = -6.5, LANE_B = 6.5;           // eixo das faixas das rampas

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------------- referencial do terreno
let COS = Math.cos(PARKING_SITE.rotation), SIN = Math.sin(PARKING_SITE.rotation);
/** Muda o prédio de lugar: { x, z, rotation, street, sidewalk, map } (cada cidade tem o seu; ver maps/citySites.js). */
export function placeParking(site) {
  Object.assign(PARKING_SITE, site);
  COS = Math.cos(site.rotation), SIN = Math.sin(site.rotation);
}
/** Local (u, v) -> mundo (x, z). */
export function toWorld(u, v, out = {}) {
  out.x = PARKING_SITE.x + u * COS + v * SIN;
  out.z = PARKING_SITE.z - u * SIN + v * COS;
  return out;
}
/** Mundo (x, z) -> local (u, v). */
export function toLocal(x, z, out = {}) {
  const dx = x - PARKING_SITE.x, dz = z - PARKING_SITE.z;
  out.u = dx * COS - dz * SIN;
  out.v = dx * SIN + dz * COS;
  return out;
}
/** Rumo no mundo de uma direção local de ângulo a (a = 0: +u; a = π/2: +v). */
export const worldHeading = a => Math.atan2(Math.cos(a) * COS + Math.sin(a) * SIN, -Math.cos(a) * SIN + Math.sin(a) * COS);

// ---------------------------------------------------------------------- pisos
/** Rampa k (0..5) liga o nível k ao k+1: par na faixa A (sobe para +u), ímpar na faixa B (sobe para -u). */
export const rampStrip = k => (k % 2 ? STRIP.B : STRIP.A);

/** Fração percorrida da rampa k em u (0 na base, 1 no topo). */
export function rampT(k, u) {
  const t = (u - BLOCK.u0) / RAMP_LENGTH;
  return clamp(k % 2 ? 1 - t : t, 0, 1);
}

/** Altura da rampa k em u: reta no meio, concordância parabólica de RAMP_BLEND m em cada ponta. */
export function rampHeight(k, u) {
  const L = RAMP_LENGTH, B = RAMP_BLEND, x = rampT(k, u) * L, m = STOREY / (L - B);
  const rise = x < B ? m * x * x / (2 * B) : x > L - B ? STOREY - m * (L - x) ** 2 / (2 * B) : m * (x - B / 2);
  return levelY(k) + rise;
}
export const RAMP_MAX_SLOPE = STOREY / (RAMP_LENGTH - RAMP_BLEND);

/** Ângulo da espiral desde a entrada na cobertura (0) até a saída no térreo (6 voltas), sem a parte inteira. */
function helixPhase(u, v) {
  const phi = Math.atan2(v - HELIX.cv, u - HELIX.cu);          // desce girando no sentido de +φ, entrada em φ = π
  return ((phi - Math.PI) % TAU + TAU) % TAU;
}
/** Altura da espiral para o ângulo total ψ (0: cobertura, 2π·6: térreo). */
export const helixHeight = psi => levelY(TOP) - psi / TAU * STOREY;

/**
 * Alturas de todos os pisos do prédio em (u, v): lajes de cada andar, rampas, ligações e as voltas da espiral.
 * A física escolhe o piso pela altura do carro (pickFloor).
 */
export function floorsAt(u, v, out = []) {
  out.length = 0;
  if (u >= DECK.u0 && u <= DECK.u1 && v >= DECK.v0 && v <= DECK.v1) {
    const inBlock = u > BLOCK.u0 && u < BLOCK.u1 && v > STRIP.A[0] && v < STRIP.B[1];
    for (let k = 0; k < LEVELS; k++) {
      if (!inBlock) out.push(levelY(k));
      else if (k === TOP && !(v > STRIP.B[0])) out.push(levelY(k));   // cobertura: só o vão da rampa 5 fica aberto
    }
    if (u >= BLOCK.u0 && u <= BLOCK.u1) {
      for (let k = 0; k < TOP; k++) {
        const s = rampStrip(k);
        if (v >= s[0] && v <= s[1]) out.push(rampHeight(k, u));
      }
    }
  }
  if (u > LINK.u0 && u <= LINK.u1 + 0.5 && v >= LINK.v0 && v <= LINK.v1) {
    // ligação: do andar (u0) até a espiral (u1), concordando com a altura da espiral na borda
    const t = clamp((u - LINK.u0) / (LINK.u1 - LINK.u0), 0, 1), psi0 = helixPhase(LINK.u1, v);
    for (let k = 0; k < LEVELS; k++) {
      const n = TOP - k, edge = helixHeight(psiFor(psi0, n, levelY(k)));
      out.push(levelY(k) + (edge - levelY(k)) * t);
    }
  }
  const r = Math.hypot(u - HELIX.cu, v - HELIX.cv);
  if (r >= HELIX.r0 && r <= HELIX.r1) {
    const psi0 = helixPhase(u, v);
    for (let n = 0; n <= HELIX.turns; n++) {
      const psi = psi0 + n * TAU;
      if (psi <= HELIX.turns * TAU + 1e-6) out.push(helixHeight(psi));
    }
  }
  return out;
}

/** ψ da volta mais perto da altura y (ψ0 + n·2π com n ao redor de turns − nível). */
function psiFor(psi0, n, y) {
  let best = psi0 + n * TAU, bestD = Infinity;
  for (let m = n - 1; m <= n + 1; m++) {
    const psi = psi0 + m * TAU;
    if (psi < -0.5 || psi > HELIX.turns * TAU + 0.5) continue;
    const d = Math.abs(helixHeight(psi) - y);
    if (d < bestD) bestD = d, best = psi;
  }
  return best;
}

/** O piso de quem está na altura refY: o mais alto até 1 m acima dela; null se nenhum (fora do prédio ou embaixo). */
export function pickFloor(list, refY, tolerance = 1.0) {
  let best = -Infinity;
  const ref = refY ?? BASE_Y;
  for (const h of list) if (h <= ref + tolerance && h > best) best = h;
  return best === -Infinity ? null : best;
}

/** Teto acima de quem está em refY: a parte de baixo do próximo piso acima (Infinity: céu aberto). */
export function ceilingOf(list, refY) {
  let best = Infinity;
  const floor = pickFloor(list, refY) ?? refY ?? BASE_Y;
  for (const h of list) if (h > floor + 1.8 && h - SLAB < best) best = h - SLAB;
  return best;
}

// ---------------------------------------------------------------------- paredes (colisão por andar)
/**
 * Obstáculos em coordenadas locais: retângulos girados { u, v, hu, hv, a, y0, y1 } (centro, meias medidas, ângulo)
 * e círculos { u, v, r, y0, y1 }. Um corpo na altura y bate quando y0 - 0,4 ≤ y ≤ y1 - 0,3.
 */
export function parkingSolids() {
  const out = [], all = [-5, levelY(TOP) + 6];
  const rect = (u0, v0, u1, v1, y0, y1, a = 0) => out.push({ u: (u0 + u1) / 2, v: (v0 + v1) / 2, hu: Math.abs(u1 - u0) / 2, hv: Math.abs(v1 - v0) / 2, a, y0, y1 });
  const at = k => [levelY(k) - 0.5, levelY(k) + PARAPET + 0.6];
  const T = 0.3;
  for (let k = 0; k < LEVELS; k++) {
    const [y0, y1] = at(k);
    // bordas do prédio: frente (com o portão no térreo), fundo, oeste e leste (com a ligação da espiral)
    if (k === 0) rect(DECK.u0, DECK.v0 - T, ENTRANCE.u0, DECK.v0, y0, y1), rect(ENTRANCE.u1, DECK.v0 - T, DECK.u1, DECK.v0, y0, y1);
    else rect(DECK.u0, DECK.v0 - T, DECK.u1, DECK.v0, y0, y1);
    rect(DECK.u0, DECK.v1, DECK.u1, DECK.v1 + T, y0, y1);
    rect(DECK.u0 - T, DECK.v0, DECK.u0, DECK.v1, y0, y1);
    rect(DECK.u1, DECK.v0, DECK.u1 + T, LINK.v0, y0, y1);
    rect(DECK.u1, LINK.v1, DECK.u1 + T, DECK.v1, y0, y1);
    // pontas das faixas das rampas que não ligam com este andar (degrau de um andar inteiro)
    for (const [strip, end] of [['A', 0], ['A', 1], ['B', 0], ['B', 1]]) {
      if (k === TOP && strip === 'A') continue;                       // cobertura: laje inteira sobre a faixa A
      if (stripOpen(strip, end, k)) continue;
      const s = STRIP[strip], u = end ? BLOCK.u1 : BLOCK.u0;
      rect(u - T / 2, s[0], u + T / 2, s[1], y0, y1);
    }
  }
  // faixas das rampas: mureta de fora da faixa A, canteiro central e mureta de fora da faixa B (em toda a altura)
  rect(BLOCK.u0, STRIP.A[0] - T, BLOCK.u1, STRIP.A[0], all[0], levelY(TOP) - 0.6);
  rect(BLOCK.u0, MEDIAN[0], BLOCK.u1, MEDIAN[1], all[0], levelY(TOP) - 0.6);
  rect(BLOCK.u0, STRIP.B[1], BLOCK.u1, STRIP.B[1] + T, all[0], levelY(TOP) + PARAPET + 0.6);
  // cobertura: mureta em volta do vão da rampa 5
  rect(BLOCK.u0, STRIP.B[0] - T, BLOCK.u1, STRIP.B[0], levelY(TOP) - 0.5, levelY(TOP) + PARAPET + 0.6);
  // térreo: o miolo embaixo da rampa 1 (escada, elevadores e sanitários)
  rect(BLOCK.u0, MEDIAN[0], BLOCK.u1, STRIP.B[1], all[0], levelY(1) - 0.4);
  // pilares na borda das vagas (não na cobertura)
  for (const u of COLUMNS_U) for (const v of [-AISLE, AISLE]) out.push({ u, v: v + Math.sign(v) * 0.3, r: 0.42, y0: all[0], y1: levelY(TOP) - 0.5 });
  // ligações com a espiral: muretas dos lados
  rect(LINK.u0, LINK.v0 - T, LINK.u1, LINK.v0, all[0], all[1]);
  rect(LINK.u0, LINK.v1, LINK.u1, LINK.v1 + T, all[0], all[1]);
  // espiral: núcleo, parede de fora (com a abertura para o prédio) e os batentes no começo e no fim
  out.push({ u: HELIX.cu, v: HELIX.cv, r: HELIX.r0, y0: all[0], y1: all[1] });
  const gap = Math.asin(LINK.v1 / HELIX.r1) + 0.02, seg = 30;
  for (let i = 0; i < seg; i++) {
    const a0 = Math.PI + gap + (TAU - 2 * gap) * i / seg, a1 = Math.PI + gap + (TAU - 2 * gap) * (i + 1) / seg, am = (a0 + a1) / 2;
    const half = HELIX.r1 * Math.sin((a1 - a0) / 2) + 0.05, rr = HELIX.r1 + T / 2;
    out.push({ u: HELIX.cu + rr * Math.cos(am), v: HELIX.cv + rr * Math.sin(am), hu: T / 2, hv: half, a: am, y0: all[0], y1: all[1] });
  }
  for (const [da, k] of [[0.16, 0], [-0.16, TOP]]) {                 // térreo: depois da saída; cobertura: antes da entrada
    const am = Math.PI + da, rm = (HELIX.r0 + HELIX.r1) / 2;
    out.push({ u: HELIX.cu + rm * Math.cos(am), v: HELIX.cv + rm * Math.sin(am), hu: (HELIX.r1 - HELIX.r0) / 2, hv: 0.2, a: am, y0: levelY(k) - 0.5, y1: levelY(k) + 2.2 });
  }
  // guarita do portão
  rect(ENTRANCE.u1 + 0.6, DECK.v0 - 4.2, ENTRANCE.u1 + 2.6, DECK.v0 - 1.6, all[0], BASE_Y + 3);
  return out;
}

/** A ponta da faixa (end 0: oeste, 1: leste) liga com o nível k? (lá a rampa está na altura do andar) */
export function stripOpen(strip, end, k) {
  if (strip === 'A') return end === 0 ? k % 2 === 0 && k < TOP : k % 2 === 1;   // rampas pares: base a oeste, topo a leste
  if (k === 0) return false;                                                    // térreo: miolo fechado
  return end === 1 ? k % 2 === 1 && k < TOP : k % 2 === 0;                      // rampas ímpares: base a leste, topo a oeste
}

/** O corpo na altura y bate neste obstáculo? */
export const solidAtHeight = (o, y) => y >= o.y0 - 0.4 && y <= o.y1 - 0.3;

// ---------------------------------------------------------------------- vagas
/** Vagas de cada andar (menos a cobertura): ao lado das rampas, nos dois lados. { k, u, v, side } */
export function parkingBays() {
  const out = [];
  for (let k = 0; k < TOP; k++) {
    for (const side of [-1, 1]) {
      for (let u = BAYS.from + BAYS.width / 2; u < BAYS.to; u += BAYS.width) {
        if (COLUMNS_U.some(c => Math.abs(c - u) < 0.9)) continue;      // pilar no meio da vaga
        out.push({ k, u, v: side * (AISLE + BAYS.depth / 2), side });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------- percursos das provas
/**
 * Caminho em coordenadas locais feito de retas e arcos; a altura de cada ponto vem dos pisos do prédio, seguindo a
 * altura do ponto anterior (assim a espiral e as rampas sobrepostas não se confundem).
 */
class Path {
  constructor(u, v, a, y, w = 3.5) {
    this.pts = [[u, v, y, w]];
    this.u = u, this.v = v, this.a = a, this.y = y, this.w = w;
  }

  #push(u, v) {
    const floors = floorsAt(u, v);
    const y = pickFloor(floors, this.y, 0.7) ?? this.y;
    this.u = u, this.v = v, this.y = y;
    this.pts.push([u, v, y, this.w]);
  }

  width(w) { this.w = w; return this; }

  line(len, step = 1) {
    const n = Math.max(1, Math.round(len / step)), du = Math.cos(this.a) * len / n, dv = Math.sin(this.a) * len / n;
    const u0 = this.u, v0 = this.v;
    for (let i = 1; i <= n; i++) this.#push(u0 + du * i, v0 + dv * i);
    return this;
  }

  /** Reta até u (ao longo do rumo atual, que deve ser ±u). */
  toU(u) { return this.line(Math.abs(u - this.u)); }

  /** Arco de raio r e ângulo da (positivo: vira à esquerda no plano u, v). */
  arc(r, da, step = 1) {
    const side = Math.sign(da), cu = this.u - Math.sin(this.a) * r * side, cv = this.v + Math.cos(this.a) * r * side;
    const start = Math.atan2(this.v - cv, this.u - cu), n = Math.max(2, Math.ceil(Math.abs(da) * r / step));
    for (let i = 1; i <= n; i++) {
      const t = start + da * i / n;
      this.#push(cu + Math.cos(t) * r, cv + Math.sin(t) * r);
    }
    this.a += da;
    return this;
  }

  /** Curva em S até o eixo v = target (rumo ±u), avançando `forward`. */
  shiftTo(forward, target) {
    return this.shift(forward, (target - this.v) * (Math.cos(this.a) > 0 ? 1 : -1));
  }

  /** Curva em S: desloca `lateral` para a esquerda (positivo) avançando `forward`, terminando no mesmo rumo. */
  shift(forward, lateral) {
    const half = Math.atan2(Math.abs(lateral), forward), theta = 2 * half, r = forward / (2 * Math.sin(theta));
    const s = Math.sign(lateral);
    return this.arc(r, s * theta).arc(r, -s * theta);
  }

  /** Voltas da espiral no raio da pista: desce `turns` voltas a partir do ângulo atual. */
  helix(turns, step = 1.2) {
    const r = HELIX.lane, start = Math.atan2(this.v - HELIX.cv, this.u - HELIX.cu), total = turns * TAU;
    const n = Math.ceil(total * r / step);
    for (let i = 1; i <= n; i++) {
      const t = start + total * i / n;
      this.#push(HELIX.cu + Math.cos(t) * r, HELIX.cv + Math.sin(t) * r);
    }
    this.a = start + total + Math.PI / 2;
    return this;
  }
}

/** Subida pelas rampas: do lado oeste do térreo (faixa A) até a cobertura (chega pela faixa B, a oeste). */
function climb(p) {
  for (let k = 0; k < TOP; k++) {
    p.width(4).toU(k % 2 ? BLOCK.u0 : BLOCK.u1);                        // rampa k
    if (k === TOP - 1) break;
    const east = k % 2 === 0, cu = east ? BLOCK.u1 + 1.5 : BLOCK.u0 - 1.5;
    p.toU(cu).arc(6.5, Math.PI).toU(east ? BLOCK.u1 : BLOCK.u0);         // 180° no andar k+1
  }
  return p;
}

/** Da cobertura (chegando pela faixa B a oeste) até a entrada da espiral. */
function roofToHelix(p, traverseTo = BLOCK.u1 + 2) {
  p.width(4).toU(BLOCK.u0 - 1.5).arc(6.5, Math.PI).toU(traverseTo);      // 180° no oeste da cobertura
  p.shiftTo(DECK.u1 - traverseTo, 0);                                   // até a ligação (v = 0)
  return p;
}

/** Espiral inteira (da cobertura ao térreo) e a saída para a circulação norte do térreo. */
function descend(p) {
  p.width(4).toU(LINK.u1).arc(4, -Math.PI / 2);                          // entra e vira para descer
  p.helix(TOP - 0.1);
  // sai no térreo: vira à direita até apontar para oeste (-u) e entra na ligação
  const turn = (((Math.PI - p.a) % TAU) + TAU) % TAU - TAU;               // em (-2π, 0]: curva à direita
  p.arc(4, turn);
  return p;
}

/**
 * Pontos (locais) [u, v, y, meia largura] de cada prova. kind 'circuit': começa na linha de largada (volta fechada);
 * 'sprint': começa antes da largada (grid) e termina depois da chegada (área de parada); startAt/endAt em metros.
 */
export function parkingCourses() {
  const y0 = levelY(0), yTop = levelY(TOP);
  const lap = new Path(-4, AISLE_N, Math.PI, y0, 3.25);                  // térreo, circulação norte, para oeste
  lap.toU(BLOCK.u0).width(4).arc((AISLE_N - LANE_A) / 2, Math.PI);       // 180° do térreo para a faixa A
  climb(lap);
  roofToHelix(lap);
  descend(lap);
  groundReturn(lap, -4);

  // subida: circulação sul do térreo para leste, curva larga no leste, circulação norte, rampas, chegada na cobertura
  const up = new Path(DECK.u0 + 3, AISLE_S, 0, y0, 3.25);
  up.toU(22).width(4).arc(AISLE_N, Math.PI).width(3.25).toU(BLOCK.u0).width(4).arc((AISLE_N - LANE_A) / 2, Math.PI);
  climb(up);
  up.toU(BLOCK.u0 - 1.5).arc(6.5, Math.PI).toU(BLOCK.u1);

  // descida: cobertura (faixa sobre a rampa A) até o térreo pela espiral
  const down = new Path(BLOCK.u0 + 2, LANE_A, 0, yTop, 4);
  roofToHelixFrom(down);
  descend(down);
  groundReturn(down, -10);

  // drift: circulação sul da cobertura, curva para a ligação, espiral inteira
  const drift = new Path(DECK.u0 + 4, AISLE_S - 2, 0, yTop, 4);
  drift.toU(24).shiftTo(DECK.u1 - 24, 0);
  descend(drift);
  groundReturn(drift, -10);

  const startOf = (p, u) => arcTo(p, q => Math.abs(q[0] - u) < 0.6);
  lap.pts.pop();                                                          // o último ponto é a própria largada
  return {
    circuit: { pts: lap.pts, closed: true },
    subida: { pts: up.pts, startAt: startOf(up, 4), endAt: arcTo(up, (q, i) => i > up.pts.length / 2 && q[2] > yTop - 0.01 && q[0] > -12) },
    descida: { pts: down.pts, startAt: startOf(down, 10), endAt: arcTo(down, (q, i) => i > 20 && q[2] < y0 + 0.01 && q[0] < LINK.u0) + 8 },
    drift: { pts: drift.pts, startAt: startOf(drift, -6), endAt: arcTo(drift, (q, i) => i > 20 && q[2] < y0 + 0.01 && q[0] < LINK.u0) + 8 },
  };
}

/** Térreo depois da espiral: da ligação até a circulação norte (curva em S) e para oeste até u. */
function groundReturn(p, u) {
  p.width(4).toU(DECK.u1).shiftTo(DECK.u1 - 22, AISLE_N);
  p.width(3.25).toU(u);
  return p;
}

/** Variante da travessia da cobertura começando já na faixa sobre a rampa A (descida). */
function roofToHelixFrom(p) {
  p.width(4).toU(BLOCK.u1 + 2).shiftTo(DECK.u1 - BLOCK.u1 - 2, 0);
  return p;
}

/** Distância ao longo do caminho até o primeiro ponto que satisfaz o teste. */
function arcTo(p, test) {
  let L = 0;
  for (let i = 1; i < p.pts.length; i++) {
    const a = p.pts[i - 1], b = p.pts[i];
    L += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (test(b, i)) return L;
  }
  return L;
}
