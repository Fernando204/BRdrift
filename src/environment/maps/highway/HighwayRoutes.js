import { AVENUE_B, CANOPY, buildViaductA, mirrorReverse, truckStalls, carStalls } from './RestLayout.js';
import { RING as CITY_RING, LEG_LANE } from './CityRing.js';

/**
 * Rotas do trânsito da rodovia (usadas pelo TrafficSystem em modo "rotas", ver systems/RouteTraffic.js).
 * A rodovia não tem malha de ruas: aqui cada trajeto é uma polilinha densa (x, z, altura, limite de velocidade)
 * montada a partir da geometria real: as quatro faixas da ponte; as visitas ao posto (entrando por uma saída da
 * volta ou pelo viaduto A da ida, abastecendo, estacionando no pátio de carros ou na vaga de caminhão e saindo
 * pelo outro lado: anel RE → via marginal → faixa de aceleração, ou anel RE → viaduto B); e a entrada de cada
 * cidade (faixa de desaceleração → alça → rotatória → túnel).
 *
 * Marcas numa rota: `dwells` (parar para abastecer/estacionar, com ré até o ponto onde o trajeto de saída recomeça),
 * `yields` (dê a preferência a quem já circula no anel). Posições são distâncias acumuladas ao longo da rota.
 */
const RL = 13.3;                    // raio do eixo da pista dos anéis do posto
const AV = AVENUE_B;
const RE = { a: 150, b: AV }, RW = { a: -150, b: AV };
const V_HW = 26, V_STRIP = 17, V_ST = 9, V_RING = 6.5, V_LOT = 5, V_STALL = 3;
const rad = d => d * Math.PI / 180;
const WRAP = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Route {
  constructor(id, pts, { kind = 'station', truck = false, weight = 1, spawn = [60, 200], yields = [], dwells = [], conv = null } = {}) {
    this.id = id, this.kind = kind, this.truck = truck, this.weight = weight, this.spawn = spawn;
    const n = pts.length;
    this.n = n;
    this.x = new Float32Array(n), this.z = new Float32Array(n), this.y = new Float32Array(n), this.v = new Float32Array(n);
    this.acc = new Float32Array(n), this.h = new Float32Array(n), this.brk = new Uint8Array(n);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    pts.forEach((p, i) => {
      const w = conv ? conv(p.a, p.b) : p;
      this.x[i] = w.x, this.z[i] = w.z, this.y[i] = p.y, this.v[i] = p.v, this.brk[i] = p.brk ? 1 : 0;
      this.acc[i] = i ? this.acc[i - 1] + (p.brk ? 0.5 : Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1])) : 0;
      x0 = Math.min(x0, w.x), x1 = Math.max(x1, w.x), z0 = Math.min(z0, w.z), z1 = Math.max(z1, w.z);
    });
    for (let i = 0; i < n; i++) {
      const j = Math.min(i + 1, n - 1), k = Math.max(i - 1, 0);
      this.h[i] = Math.atan2(this.x[j] - this.x[k], this.z[j] - this.z[k]);
    }
    this.L = this.acc[n - 1];
    this.bb = [x0 - 40, x1 + 40, z0 - 40, z1 + 40];
    this.yields = yields, this.dwells = dwells;
  }

  /** Índice do segmento (acc[i] <= d < acc[i + 1]). */
  index(d) {
    let lo = 0, hi = this.n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      this.acc[mid] <= d ? lo = mid : hi = mid;
    }
    return lo;
  }

  /** Posição, rumo e altura a d metros do começo. */
  sample(d, out = { x: 0, z: 0, y: 0, h: 0 }) {
    d = Math.max(0, Math.min(this.L, d));
    const i = this.index(d), j = Math.min(i + 1, this.n - 1), span = this.acc[j] - this.acc[i] || 1;
    const t = this.brk[j] ? 0 : (d - this.acc[i]) / span;
    out.x = this.x[i] + (this.x[j] - this.x[i]) * t, out.z = this.z[i] + (this.z[j] - this.z[i]) * t;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * t;
    out.h = this.h[i] + WRAP(this.h[j] - this.h[i]) * t;
    return out;
  }

  /** Menor limite de velocidade nos próximos `len` metros. */
  limitAhead(d, len) {
    let i = this.index(d), m = this.v[i];
    const end = d + len;
    for (i++; i < this.n && this.acc[i] <= end; i++) if (this.v[i] < m) m = this.v[i];
    return m;
  }

  /** Ponto da rota mais perto de (x, z): { d (progresso), dist }. */
  nearest(x, z, out = { d: 0, dist: Infinity }) {
    const b = this.bb;
    out.dist = Infinity;
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) return out;
    let best = Infinity, bi = 0;
    for (let i = 0; i < this.n; i++) {
      const dx = this.x[i] - x, dz = this.z[i] - z, d2 = dx * dx + dz * dz;
      if (d2 < best) best = d2, bi = i;
    }
    out.d = this.acc[bi], out.dist = Math.sqrt(best);
    return out;
  }
}

/** Montador de trajetos em um plano (a, b): vértices com curva de concordância, arcos e trechos prontos. */
class Trace {
  constructor(gap = 3) { this.items = [], this.gap = gap; }
  pt(a, b, o = {}) { this.items.push({ k: 'pt', a, b, ...o }); return this; }
  arc(c, t0, t1, o = {}) { this.items.push({ k: 'arc', c, t0, t1, ...o }); return this; }
  raw(list, o = {}) { this.items.push({ k: 'raw', list, ...o }); return this; }

  dense(y0) {
    const out = [], items = this.items;
    let v = V_ST;
    const push = (a, b, y, extra = {}) => out.push({ a, b, y, v, ...extra });
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.v != null) v = it.v;
      if (it.k === 'arc') {
        const n = Math.max(2, Math.ceil(RL * Math.abs(rad(it.t1 - it.t0)) / 1.5));
        for (let s = 0; s <= n; s++) {
          const t = rad(it.t0 + (it.t1 - it.t0) * s / n);
          push(it.c.a + (it.R ?? RL) * Math.cos(t), it.c.b + (it.R ?? RL) * Math.sin(t), y0);
        }
      } else if (it.k === 'raw') {
        for (const p of it.list) push(p.a, p.b, y0 + (p.y || 0));
      } else {
        const last = out[out.length - 1], next = items[i + 1];
        const plain = !it.tag && !it.dwell && !it.yield && !it.brk;
        if (it.r > 0 && plain && last && next && next.k === 'pt') {
          const ax = it.a - last.a, az = it.b - last.b, bx = next.a - it.a, bz = next.b - it.b;
          const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), t = Math.min(it.r, la * 0.5, lb * 0.5);
          if (t > 0.4) {
            const s = { a: it.a - ax / la * t, b: it.b - az / la * t }, e = { a: it.a + bx / lb * t, b: it.b + bz / lb * t };
            for (let k = 0; k <= 8; k++) {
              const u = k / 8, w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u;
              push(w0 * s.a + w1 * it.a + w2 * e.a, w0 * s.b + w1 * it.b + w2 * e.b, y0);
            }
            continue;
          }
        }
        push(it.a, it.b, it.y ?? y0, { tag: it.tag, dwell: it.dwell, yield: it.yield, brk: it.brk });
      }
    }
    // no máximo 3 m entre pontos (menos nas emendas)
    const res = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i], q = res[res.length - 1];
      if (q && !p.brk) {
        const d = Math.hypot(p.a - q.a, p.b - q.b), n = Math.ceil(d / this.gap);
        for (let k = 1; k < n; k++) {
          const t = k / n;
          res.push({ a: q.a + (p.a - q.a) * t, b: q.b + (p.b - q.b) * t, y: q.y + (p.y - q.y) * t, v: q.v });
        }
      }
      res.push(p);
    }
    return res;
  }
}

/** Fecha uma rota: converte para o mundo e resolve marcas (distâncias) a partir dos pontos densos. */
function finish(id, trace, M, theta, opts, y0) {
  const dense = trace.dense(y0);
  const conv = opts.conv || ((a, b) => M.xz(a, b));
  const route = new Route(id, dense, { ...opts, conv });
  const tags = {};
  dense.forEach((p, i) => { if (p.tag) tags[p.tag] = route.acc[i]; });
  dense.forEach((p, i) => {
    if (p.dwell) route.dwells.push({ at: route.acc[i], wait: p.dwell.wait, back: p.dwell.back ? tags[p.dwell.back] : null, exit: p.dwell.exit ? tags[p.dwell.exit] : null });
    if (p.yield) {
      const y = p.yield, c = y.world ? y.world : M.xz(y.c.a, y.c.b);
      route.yields.push({ at: route.acc[i], x: c.x, z: c.z, r: y.r, dir: y.dir ?? 1, entry: y.entry, theta: y.theta || theta(y) });
    }
  });
  return route;
}

export function buildHighwayRoutes(hw) {
  const M = hw.rest.M, routes = [], ROAD_Y = 0.04;

  // ------------------------------------------------------------------ rotatórias nas saídas das cidades
  // Referencial das rotas da rodovia: (a, b) = (s, l), convertido por hw.world. A rotatória de cada saída fica no eixo (s = ex.s):
  // quem anda no sentido de s usa as faixas l < 0 (entra pelo oeste do anel, contorna a ilha pela direita e sai pelo leste);
  // a volta é o espelho. Todas dão a preferência a quem já circula na linha de retenção (raio yieldR).
  const WORLD = (a, b) => hw.world(a, b);
  const deg = r => ((r * 180 / Math.PI) % 360 + 360) % 360;
  const { laneIn: LI, laneOut: LO, yieldR: YR } = CITY_RING, S_END = 24700, S_BEG = 120;
  const ringGeom = (b0, dir) => {
    const rl = Math.abs(b0) > 5 ? LO : LI, hh = Math.sqrt(rl * rl - b0 * b0), tin = deg(Math.atan2(b0, -dir * hh));
    let tout = deg(Math.atan2(b0, dir * hh));
    if (tout < tin) tout += 360;
    return { rl, ae: -dir * hh, ax: dir * hh, tin, tout };
  };
  const yieldAt = (ex, entryDeg) => ({ world: { x: ex.ring.cx, z: ex.ring.cz }, r: YR - 2, dir: 1, entry: rad(entryDeg), theta: (x, z) => ex.ring.theta(x, z) });
  /** Da pista (lado b0, sentido dir em a) até o anel: freia, dá a preferência e entra; devolve a geometria do anel. */
  const enter = (T, ex, b0, dir) => {
    const E = ex.s, g = ringGeom(b0, dir), ay = -dir * Math.sqrt(YR * YR - b0 * b0);
    T.pt(E - dir * 90, b0, { v: V_HW }).pt(E - dir * 52, b0, { v: 12 }).pt(E + ay, b0, { yield: yieldAt(ex, g.tin), v: 9 }).pt(E + g.ae, b0, { r: 7, v: 9 });
    return g;
  };
  const arcPt = (E, rl, d) => [E + rl * Math.cos(rad(d)), rl * Math.sin(rad(d))];
  const around = (T, ex, g, from, to) => T.pt(...arcPt(ex.s, g.rl, from)).arc({ a: ex.s, b: 0 }, from, to, { R: g.rl, v: 9 });
  const lead = (T, E, b0, dir, from, to) => { for (let d = from; d <= to; d += 20) T.pt(E + dir * d, b0, { v: V_HW }); };
  /** Passa direto: entra, contorna a ilha e sai na mesma pista do outro lado. */
  const through = (T, ex, b0, dir) => {
    const g = enter(T, ex, b0, dir);
    around(T, ex, g, g.tin + 10, g.tout - 10).pt(...arcPt(ex.s, g.rl, g.tout - 10)).pt(ex.s + g.ax, b0, { r: 7, v: 9 }).pt(ex.s + dir * (YR + 16), b0, { v: 12 }).pt(ex.s + dir * 90, b0, { v: V_HW });
  };

  // ------------------------------------------------------------------ faixas da ponte (passam pelas quatro rotatórias)
  for (const l of [-6.8, -3.2, 3.2, 6.8]) {
    const T = new Trace(10), dir = l < 0 ? 1 : -1, list = dir > 0 ? hw.exits : [...hw.exits].reverse();
    let s = dir > 0 ? S_BEG : S_END;
    for (const ex of list) {
      for (; dir > 0 ? s < ex.s - 100 : s > ex.s + 100; s += dir * 10) T.pt(s, l, { v: V_HW });
      through(T, ex, l, dir);
      s = ex.s + dir * 110;
    }
    for (; dir > 0 ? s <= S_END : s >= S_BEG; s += dir * 10) T.pt(s, l, { v: V_HW });
    routes.push(finish(`ponte ${l}`, T, M, null, { kind: 'lane', weight: 1.2, spawn: [140, 420], conv: WORLD }, ROAD_Y));
  }

  // ------------------------------------------------------------------ visitas ao posto
  const ringTheta = c => (x, z) => { const p = M.local(x, z); return Math.atan2(p.b - c.b, p.a - c.a); };
  const yieldRing = (c, entryDeg) => ({ c, r: RL + 5, dir: 1, entry: rad(entryDeg), theta: ringTheta(c) });
  const onRing = (c, deg) => [c.a + RL * Math.cos(rad(deg)), c.b + RL * Math.sin(rad(deg))];

  const A = buildViaductA(), B = mirrorReverse(A);
  const laneBs = CANOPY.islands.flatMap(vi => [CANOPY.b + vi - CANOPY.bay, CANOPY.b + vi + CANOPY.bay]);
  const bayA = k => CANOPY.a + CANOPY.pumpU[k];
  const stallsCar = carStalls().filter(s => s.dir === -1 && s.b > 54);       // fileira norte do corredor b = 50,2 (à direita de quem vai para oeste)
  const stallsTruck = truckStalls().filter(s => s.side === -1);

  // ---- trechos (cada um continua o anterior)
  // volta: faixa externa da pista de volta → faixa de desaceleração → via marginal F → conector → anel RE (entra pelo sul)
  const inboundApproach = T => T
    .pt(760, 6.8, { v: V_HW }).pt(330, 6.8, { r: 60, v: V_STRIP }).pt(255, 13.6, { r: 30 }).pt(152, 13.85, { r: 8, v: V_ST })
    .pt(152.3, 60, { yield: yieldRing(RE, -78) })
    .pt(152.3, 72.9, { r: 5, v: V_RING }).pt(...onRing(RE, -55)).arc(RE, -55, 120);              // 3/4 de volta até a avenida (sentido oeste)
  // ida: faixa externa → faixa extra à direita → viaduto A → anel RW (entra pelo oeste)
  const outboundApproach = T => T
    .pt(-1300, -6.8, { v: V_HW }).pt(-700, -6.8, { r: 80 }).pt(-500, -15.9, { r: 40, v: V_STRIP }).raw(A.pts, { v: 14 })
    .pt(-166, 86, { yield: yieldRing(RW, 188), v: V_RING }).pt(-161, 85, { r: 3 }).pt(...onRing(RW, 205)).arc(RW, 205, 300)
    .pt(-128, 84, { r: 6, v: V_ST });                                                             // avenida, sentido leste
  // da avenida (sentido leste, b = 84) ao anel RE: entra pelo oeste e sai ao sul (volta) ou ao leste (viaduto B)
  const toRingRE = (T, exitDeg) => T
    .pt(122, 84, { yield: yieldRing(RE, 188) }).pt(134, 84, { r: 6, v: V_RING }).pt(...onRing(RE, 200)).arc(RE, 200, exitDeg);
  const southReturn = T => T                                                                       // anel RE → conector → F → faixa de aceleração → pista de volta
    .pt(148.1, 72.8, { v: V_ST }).pt(148, 50).pt(148, 13.85, { r: 8 }).pt(-240, 13.85, { v: V_STRIP }).pt(-330, 12.3, { r: 40 })
    .pt(-420, 6.8, { r: 80, v: V_HW }).pt(-900, 6.8);
  const viaductB = T => T                                                                          // anel RE → viaduto B → faixa de aceleração → pista de ida
    .pt(168, 86, { r: 4 }).raw(B.pts.slice(1), { v: 14 }).pt(700, -6.8, { r: 80, v: V_HW }).pt(1300, -6.8);

  // abastecimento: S1 (a = -94) para o norte até a pista da bomba, para leste até a bomba, S4 (a = 0) para o sul, avenida (b = 84)
  const pumpVisit = (T, laneB, k, enterB) => T
    .pt(-94, enterB, { r: 7 }).pt(-94, laneB, { r: 5, v: V_LOT })
    .pt(bayA(k), laneB, { dwell: { wait: [9, 15] }, v: V_LOT })
    .pt(0, laneB, { r: 5, v: V_LOT }).pt(0, 84, { r: 6, v: V_ST });
  // estacionamento: acesso (a = 52, para o sul) → corredor (b = 52,7, para o oeste) → vaga na fileira norte → ré → retorno no fim do corredor → acesso (a = 56, para o norte)
  const parkCar = (T, stall, enterB) => T
    .pt(52, enterB, { r: 6, v: V_ST }).pt(52, 52.7, { r: 5, v: V_LOT })
    .pt(stall.a + 5, 52.7, { tag: 'pB' }).pt(stall.a, 52.7, { r: 3.5 })
    .pt(stall.a, 56.6, { v: V_STALL, dwell: { wait: [18, 50], back: 'pB', exit: 'pE' } })
    .pt(stall.a + 5, 52.7, { tag: 'pE', brk: true, v: V_LOT }).pt(-38, 52.7)
    .arc({ a: -38, b: 50.2 }, 90, 270, { R: 2.5 }).pt(50, 47.7).pt(56, 47.7, { r: 6 }).pt(56, 84, { r: 6, v: V_ST });
  // pátio de caminhões: S1 → pista b = 184,4 (para leste) → vaga da fileira sul (de frente) → ré → S2 (a = 102, para o sul) → avenida
  const parkTruck = (T, stall, enterB) => T
    .pt(-94, enterB, { r: 8, v: V_ST }).pt(-94, 184.4, { r: 9 })
    .pt(stall.a - 9, 184.4, { tag: 'tB', v: V_LOT }).pt(stall.a, 184.4, { r: 9 })
    .pt(stall.a, 160, { v: V_STALL, dwell: { wait: [25, 60], back: 'tB', exit: 'tE' } })
    .pt(stall.a - 9, 184.4, { tag: 'tE', brk: true, v: V_LOT }).pt(102, 184.4, { r: 9, v: V_ST }).pt(102, 90, { r: 6 }).pt(102, 84, { r: 8 });

  const add = (name, T, opts) => routes.push(finish(name, T, M, ringTheta, opts, ROAD_Y));
  const st = { kind: 'station', spawn: [50, 220] };
  { const T = new Trace(); inboundApproach(T).pt(124, 88.2, { r: 6, v: V_ST }); pumpVisit(T, laneBs[1], 0, 88); toRingRE(T, 262); southReturn(T); add('posto volta: bomba', T, { ...st, weight: 2.2 }); }
  { const T = new Trace(); outboundApproach(T); pumpVisit(T, laneBs[4], 1, 84); toRingRE(T, 330); viaductB(T); add('posto ida: bomba', T, { ...st, weight: 2.2 }); }
  { const T = new Trace(); inboundApproach(T).pt(124, 88.2, { r: 6, v: V_ST }); parkCar(T, stallsCar[Math.floor(stallsCar.length / 2)], 88); toRingRE(T, 262); southReturn(T); add('posto volta: estacionamento', T, { ...st, weight: 2 }); }
  { const T = new Trace(); outboundApproach(T); parkCar(T, stallsCar[Math.floor(stallsCar.length / 4)], 84); toRingRE(T, 330); viaductB(T); add('posto ida: estacionamento', T, { ...st, weight: 2 }); }
  { const T = new Trace(); inboundApproach(T).pt(124, 88.2, { r: 6, v: V_ST }); parkTruck(T, stallsTruck[6], 88); toRingRE(T, 262); southReturn(T); add('posto volta: caminhão', T, { ...st, truck: true, weight: 1.4 }); }
  { const T = new Trace(); outboundApproach(T); parkTruck(T, stallsTruck[10], 84); toRingRE(T, 330); viaductB(T); add('posto ida: caminhão', T, { ...st, truck: true, weight: 1.4 }); }

  // ------------------------------------------------------------------ cidades: da pista ao túnel e do túnel à pista
  for (const ex of hw.exits) {
    const E = ex.s, LEG = CITY_RING.leg, W = ex.ring;
    const city = { kind: 'lane', spawn: [60, 260], conv: WORLD };
    const toCity = (b0, dir, weight, name) => {   // pista → rotatória → perna (faixa da direita de quem sai: a = -LEG_LANE) → boca do túnel
      const T = new Trace();
      for (let d = 1000; d >= 100; d -= 20) T.pt(E - dir * d, b0, { v: V_HW });
      const g = enter(T, ex, b0, dir);
      around(T, ex, g, g.tin + 10, 248).pt(E - LEG_LANE, -(YR + 3), { r: 7, v: 9 }).pt(E - LEG_LANE, -70, { v: 11 }).pt(E - LEG_LANE, -(LEG - 25), { v: 9 }).pt(E - LEG_LANE, -(LEG + 10), { v: 7 });
      routes.push(finish(`${ex.id}: ${name}`, T, M, null, { ...city, weight }, ROAD_Y));
    };
    const fromCity = (b0, dir, weight, name) => {   // boca do túnel → perna (faixa a = +LEG_LANE) → rotatória → pista
      const T = new Trace(), g = ringGeom(b0, dir), t0 = deg(Math.atan2(-Math.sqrt(LO * LO - LEG_LANE * LEG_LANE), LEG_LANE));
      let tout = g.tout;
      while (tout < t0 + 30) tout += 360;
      T.pt(E + LEG_LANE, -(LEG + 10), { v: 7 }).pt(E + LEG_LANE, -(LEG - 12), { v: 11 }).pt(E + LEG_LANE, -70, { v: 12 }).pt(E + LEG_LANE, -(YR + 12), { v: 9 });
      T.pt(E + LEG_LANE, -YR, { yield: yieldAt(ex, t0), v: 9 }).pt(E + LEG_LANE, -Math.sqrt(LO * LO - LEG_LANE * LEG_LANE), { r: 7, v: 9 });
      around(T, ex, { rl: LO }, t0 + 10, tout - 10).pt(...arcPt(E, LO, tout - 10)).pt(E + g.ax, b0, { r: 7, v: 9 });
      T.pt(E + dir * (YR + 16), b0, { v: 12 }).pt(E + dir * 90, b0, { v: V_HW });
      for (let d = 110; d <= 1000; d += 20) T.pt(E + dir * d, b0, { v: V_HW });
      routes.push(finish(`${ex.id}: ${name}`, T, M, null, { ...city, weight }, ROAD_Y));
    };
    void W;
    toCity(-6.8, 1, 1.8, 'ida → cidade');
    toCity(6.8, -1, 1.0, 'volta → cidade');
    fromCity(-6.8, 1, 1.4, 'cidade → ida');
    fromCity(6.8, -1, 1.0, 'cidade → volta');
  }
  return routes;
}
