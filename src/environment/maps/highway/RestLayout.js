/**
 * Complexo rodoviário "Maré Alta" (posto, restaurante e estacionamentos) à ESQUERDA da Rodovia do Mar, no km ~10.
 *
 * Só matemática (sem three): coordenadas, ruas, vagas e os dois viadutos. Referencial do complexo:
 *   a  ao longo da ponte (a = s - S0, cresce rumo ao retorno do km 25);
 *   b  distância à esquerda do eixo (a pista da volta fica em b > 0; o aterro começa na mureta, b = 11,2).
 * Cada ponto vira mundo por hw.world(S0 + a, b), então tudo acompanha a curvatura da ponte. S0 é o ponto
 * onde o rumo da ponte quase não muda, assim as peças retas (prédios, anéis) ficam alinhadas com o eixo.
 *
 * Como cada sentido chega ao posto (sem atravessar o canteiro, sem retorno improvisado):
 *  - Volta (a < 0 → sentido de Salto): a faixa de desaceleração sai à direita de quem vem, na borda do aterro, vira a
 *    via marginal F (mão única, paralela à ponte), entra pelo anel RE e segue pela avenida até o anel RW, de onde
 *    a faixa de aceleração devolve o carro à pista da volta.
 *  - Ida (sentido do retorno): sai à direita (como as saídas das cidades), sobe o viaduto A, que cruza as duas pistas
 *    por cima, e desce no anel RW. Na volta ao sentido da ida, sai do anel RE pelo viaduto B (espelho do A) e
 *    entra na pista da ida por uma faixa de aceleração.
 */
export const S0 = 10110;
export const PLATFORM = { a0: -380, a1: 380, b0: 11.1, b1: 236 };
export const FACE = 11.2;                 // face da mureta da ponte (igual ao HighwayMap)
export const STRIP_W = 4.9;               // faixa marginal: de FACE a FACE + 4,9 (b = 16,1)
export const STRIP_CENTER = FACE + 0.4 + 2.25;   // centro da via F (largura 4,5, atrás da mureta)
export const F_WIDTH = 4.5;
export const AVENUE_B = 86;               // eixo da avenida que liga os dois anéis
export const RING = { a: 150, b: AVENUE_B, r: 18, island: 7.6 };   // anéis RW (a = -150) e RE (a = +150)
export const ROAD_W = 8;                  // ruas de mão dupla do complexo
export const VIA_Y = 5.8;                 // altura do piso dos viadutos
export const VIA_W = 9.4;                 // largura dos viadutos
export const VIA_RAMP = 88;               // comprimento das rampas (6,6%)
export const DECEL = { nose: 250, start: 340 };    // faixa de desaceleração (volta): de 340 a 250
export const ACCEL = { nose: -250, end: -370 };    // faixa de aceleração (volta)

const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Largura extra da mureta esquerda da ponte em a (faixas de desaceleração/aceleração da volta). */
export function leftStrip(a) {
  if (a >= DECEL.nose && a < DECEL.start) return STRIP_W * smooth((DECEL.start - a) / (DECEL.start - DECEL.nose));
  if (a > ACCEL.end && a < ACCEL.nose) return STRIP_W * (1 - smooth((ACCEL.nose - a) / (ACCEL.nose - ACCEL.end)));
  return 0;
}

/** Largura da faixa extra à direita da ponte em a (decelera para o viaduto A; acelera vindo do B). */
export const RIGHT_TAPER = 220;
export function rightStrip(a) {
  // s - S0 + S0 não devolve a exato: sem a folga de 0,5 mm a primeira linha da mureta do meio (a = nariz) caía na faixa e a mureta
  // ganhava um segmento diagonal atravessando a pista; a linha do corte (nariz - 1 mm) continua valendo a largura cheia
  if (a > NOSE_A - RIGHT_TAPER && a < NOSE_A - 5e-4) return VIA_W * smooth((a - (NOSE_A - RIGHT_TAPER)) / RIGHT_TAPER);
  if (a >= NOSE_B - 5e-4 && a < NOSE_B + RIGHT_TAPER) return VIA_W * (1 - smooth((a - NOSE_B) / RIGHT_TAPER));
  return 0;
}

// ------------------------------------------------------------------ construtor de caminhos
/** Caminho no plano (a, b): rumo psi medido de +a para +b (curva para a esquerda de quem anda = psi crescendo). */
export class PathBuilder {
  constructor(a, b, psi = 0) {
    this.pts = [{ a, b, psi }];
  }
  get end() { return this.pts[this.pts.length - 1]; }
  line(len, step = 4) {
    const n = Math.max(1, Math.ceil(len / step)), d = len / n;
    for (let i = 0; i < n; i++) {
      const p = this.end;
      this.pts.push({ a: p.a + Math.cos(p.psi) * d, b: p.b + Math.sin(p.psi) * d, psi: p.psi });
    }
    return this;
  }
  /** Arco de raio R girando dpsi (positivo: para a esquerda). */
  arc(R, dpsi, step = 4) {
    const len = Math.abs(R * dpsi), n = Math.max(2, Math.ceil(len / step)), dp = dpsi / n, d = len / n * Math.sign(dpsi || 1);
    for (let i = 0; i < n; i++) {
      const p = this.end, mid = p.psi + dp / 2;
      this.pts.push({ a: p.a + Math.cos(mid) * Math.abs(d), b: p.b + Math.sin(mid) * Math.abs(d), psi: p.psi + dp });
    }
    return this;
  }
}

// ------------------------------------------------------------------ viaduto A (ida → posto) e B (espelho: posto → ida)
const A_STRAIGHT = 125, A_THETA = Math.PI / 4, A_R = 100, A_LANE_B = -(FACE + VIA_W / 2);   // centro: ao lado da mureta (como as saídas das cidades)
const RING_W = { a: -(RING.a + RING.r), b: RING.b };   // ponto do anel RW onde o viaduto A chega (rumo +a)

/** Caminho do viaduto A em (a, b), da ponta da separação até a borda do anel RW, com a altura de cada ponto. */
export function buildViaductA() {
  const lateral = RING_W.b - A_LANE_B, arcs = 2 * A_R * (1 - Math.cos(A_THETA));
  const line = (lateral - arcs) / Math.sin(A_THETA);
  const pb = new PathBuilder(0, A_LANE_B, 0).line(A_STRAIGHT).arc(A_R, A_THETA).line(line).arc(A_R, -A_THETA);
  const end = pb.end, shift = RING_W.a - end.a;
  const pts = pb.pts.map(p => ({ ...p, a: p.a + shift }));
  // distância acumulada e altura: sobe nos primeiros VIA_RAMP m, fica em VIA_Y até passar da borda esquerda da ponte e desce
  let d = 0;
  pts[0].d = 0;
  for (let i = 1; i < pts.length; i++) pts[i].d = d += Math.hypot(pts[i].a - pts[i - 1].a, pts[i].b - pts[i - 1].b);
  const total = d, over = pts.find(p => p.b >= FACE + 0.4 + VIA_W / 2 + 0.6).d;   // a partir daqui já está fora da ponte
  for (const p of pts) {
    p.y = p.d < VIA_RAMP ? VIA_Y * smooth(p.d / VIA_RAMP) : p.d < over ? VIA_Y : VIA_Y * (1 - smooth((p.d - over) / VIA_RAMP));
    if (p.d > over + VIA_RAMP) p.y = 0;
  }
  return { pts, total, over };
}

/**
 * Fração (0 a 1) do trecho a -> b de um traçado em que está (x, z), medida entre as linhas transversais das duas pontas
 * (ha, hb: rumo do traçado nelas). A linha da ponta é a mesma do trecho vizinho, então a altura da rampa passa de um para
 * o outro sem degrau, também nas curvas e longe do eixo. Fora do trecho: < 0 ou > 1.
 */
export function stationIn(x, z, ax, az, ha, bx, bz, hb) {
  const fromA = (x - ax) * Math.sin(ha) + (z - az) * Math.cos(ha), toB = (bx - x) * Math.sin(hb) + (bz - z) * Math.cos(hb);
  return fromA < 0 ? fromA / Math.max(1e-6, toB) : fromA / Math.max(1e-6, fromA + toB);
}

/** O viaduto B é o A espelhado em a e percorrido ao contrário. */
export function mirrorReverse(path) {
  const n = path.pts.length, pts = [];
  let d = 0;
  for (let i = n - 1; i >= 0; i--) {
    const p = path.pts[i], q = { a: -p.a, b: p.b, psi: Math.PI - p.psi - Math.PI, y: p.y };
    pts.push(q);
  }
  for (let i = 0; i < pts.length; i++) {
    if (i) d += Math.hypot(pts[i].a - pts[i - 1].a, pts[i].b - pts[i - 1].b);
    pts[i].d = d;
    const nx = pts[Math.min(i + 1, pts.length - 1)], pv = pts[Math.max(i - 1, 0)];
    pts[i].psi = Math.atan2(nx.b - pv.b, nx.a - pv.a);
  }
  return { pts, total: d };
}

// ------------------------------------------------------------------ prédios e áreas (centros e tamanhos em a, b)
export const CANOPY = { a: -40, b: 114, len: 70, wid: 34, h: 6.4, islands: [-7, 0, 7], pumpU: [-9, 9], bay: 1.75 };
export const SHOP = { a: 30, b: 112, len: 34, wid: 20, h: 4.2 };
export const RESTAURANT = { a: -80, b: 46, len: 60, wid: 34, h: 5.6 };   // porta na face leste (a = -50)
export const CAR_LOT = { a0: -44, a1: 50, b0: 22, b1: 66 };
export const CAR_ROWS = [[22, 1], [40.8, -1], [40.8, 1], [59.6, -1]];   // [borda do fundo da fileira (b), sentido da vaga]
export const TRUCK_LOT = { a0: -110, a1: 130, b0: 150, b1: 226 };

/** Posição do mundo (a, b) -> usada com o referencial local de cada peça. */
export function lanePoints(path, offset) {
  // deslocamento lateral (à direita de quem anda, offset > 0) de um caminho {a, b, psi}
  return path.map(p => ({ a: p.a + Math.sin(p.psi) * offset, b: p.b - Math.cos(p.psi) * offset, psi: p.psi, y: p.y || 0, d: p.d }));
}

// ------------------------------------------------------------------ bombas, vagas e funcionários
/** Vagas de abastecimento: 3 ilhas x 2 lados x 2 bombas = 12. u ao longo de a, v ao longo de b (a partir do centro da cobertura). */
export function pumpBays() {
  const bays = [];
  CANOPY.islands.forEach((vi, island) => {
    for (const side of [-1, 1]) for (const k of [0, 1]) {
      const pumpU = CANOPY.pumpU[k];
      bays.push({
        index: bays.length, island, side, k, u: pumpU, v: vi + side * CANOPY.bay, vIsland: vi,
        home: { u: pumpU + side * 1.5, v: vi },   // o frentista fica na ilha, junto à bomba
      });
    }
  });
  return bays;
}

/** Vagas de carro: [{a, b, w, d, dir}] (centro e tamanho); dir = sentido (±b) em que o carro entra na vaga. */
export function carStalls() {
  const out = [], w = 2.7, d = 5.4;
  for (const [back, dir] of CAR_ROWS) for (let a = CAR_LOT.a0 + 2 + w / 2; a + w / 2 <= CAR_LOT.a1 - 2 + 1e-6; a += w) out.push({ a, b: back + dir * d / 2, w, d, dir });
  return out;
}

/** Vagas de caminhão (5 x 24 m), em duas fileiras que se enfrentam, com a pista de manobra de 14 m no meio. */
export function truckStalls() {
  const out = [], w = 5, d = 24, mid = (TRUCK_LOT.b0 + TRUCK_LOT.b1) / 2;
  for (const side of [-1, 1]) for (let i = 0; i < 16; i++) out.push({ a: -84 + i * w + w / 2, b: mid + side * (7 + d / 2), w, d, side });
  return out;
}

/** Pontas da separação dos viadutos (a): A sai da ponte aqui; B volta para a ponte aqui. */
export const NOSE_A = buildViaductA().pts[0].a;
export const NOSE_B = -NOSE_A;
