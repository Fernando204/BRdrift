/**
 * Pista de uma corrida de rua a partir do percurso pelas ruas (gerado por tools/gerar_corridas.mjs): linha
 * suavizada com amostras a cada ~2 m, limite de velocidade nas curvas, checkpoints, grid de largada, tempo de
 * referência de cada carro e o andamento dos pilotos NPC. Sem three.js: o jogo, o gerador (que grava os tempos
 * de referência para o servidor) e os testes usam a mesma conta.
 *
 * Distância de corrida s: 0 na linha de largada e `total` na chegada; s < 0 é o trecho do grid. No circuito a
 * volta se repete `laps` vezes e a chegada é a própria linha de largada; na arrancada (sprint) o percurso
 * continua uns 100 m depois da chegada, para os carros pararem.
 */
export const TRACK = {
  STEP: 2,             // m entre amostras
  PRE: 40,             // m de grid antes da linha
  SMOOTH: 4,           // amostras de cada lado na média (esquinas viram arcos de ~8 m)
  PASSES: 3,
  LATERAL: 7,          // m/s² nas curvas (piloto de referência)
  BRAKE: 7.5,          // m/s² de frenagem
  CP_SPACING: 280,     // m entre checkpoints
  GRID_FIRST: 7,       // m da linha de largada até a 1ª fila
  GRID_GAP: 7.5,       // m entre filas
  SLOTS: 6,            // vagas no grid (jogadores + NPCs)
  RUNOFF: 100,         // m depois da chegada na arrancada
};

const WRAP = a => Math.atan2(Math.sin(a), Math.cos(a));
// faixa de cada vaga do grid depois da largada (fração da meia largura útil da rua)
const LANES = [-0.5, 0.5, -0.15, 0.2, -0.4, 0.4];

export class RaceTrack {
  /**
   * @param def { id, kind: 'circuit'|'sprint', laps, pts: [x, z, ...], hw: [meia largura por ponto], y?: [altura por
   *              ponto] (prédios com andares), startAt, endAt, smooth?: passadas da suavização, cpSpacing?, cpRadius? }
   */
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.closed = def.kind === 'circuit';
    this.laps = this.closed ? Math.max(1, def.laps | 0) : 1;
    this.hasY = !!def.y;
    const raw = resample(def.pts, def.hw, this.closed, TRACK.STEP, def.y);
    // o início da linha (s = 0) acompanha a suavização: a amostra que estava na largada continua sendo ela
    const i0 = this.closed ? 0 : Math.round((def.startAt || 0) / raw.d);
    const i1 = this.closed ? 0 : Math.min(raw.x.length - 1, Math.round((def.endAt ?? raw.L) / raw.d));
    smooth(raw, this.closed, def.smooth ?? TRACK.PASSES);
    const arc = arcLength(raw, this.closed);
    const line = resample(interleave(raw.x, raw.z), Array.from(raw.w), this.closed, TRACK.STEP, raw.y && Array.from(raw.y));
    this.x = line.x, this.z = line.z, this.w = line.w, this.y = line.y, this.d = line.d, this.n = line.x.length;
    if (this.closed) {
      this.lap = line.L;
      this.offset = 0;
      this.total = this.lap * this.laps;
      this.minS = -TRACK.PRE;
    } else {
      this.offset = arc[i0];                       // arco (na linha suavizada) da largada
      this.lap = this.total = arc[i1] - arc[i0];
      this.minS = -this.offset;
      this.maxS = line.L - this.offset;            // fim do trecho de parada
    }
    this.#curvature();
    this.#raceSamples();
  }

  // ------------------------------------------------------------------ geometria
  /** Índice fracionário (na linha) da distância de corrida s. */
  #index(s) {
    if (this.closed) {
      const u = ((s % this.lap) + this.lap) % this.lap;
      return u / this.d;
    }
    return Math.max(0, Math.min(this.n - 1, (s + this.offset) / this.d));
  }

  /** Ponto da linha em s: { x, z, h (rumo), w (meia largura da rua), k (curvatura) }. */
  sample(s, out = {}) {
    const f = this.#index(s), n = this.n;
    let a = Math.floor(f), b = a + 1;
    const t = f - a;
    if (this.closed) a %= n, b %= n;
    else if (b > n - 1) b = n - 1, a = Math.max(0, b - 1);
    const tt = this.closed || f < n - 1 ? t : 1;
    out.x = this.x[a] + (this.x[b] - this.x[a]) * tt;
    out.z = this.z[a] + (this.z[b] - this.z[a]) * tt;
    out.w = this.w[a] + (this.w[b] - this.w[a]) * tt;
    out.y = this.y ? this.y[a] + (this.y[b] - this.y[a]) * tt : 0;
    out.h = this.h[a] + WRAP(this.h[b] - this.h[a]) * tt;
    out.k = this.k[a] + (this.k[b] - this.k[a]) * tt;
    return out;
  }

  /** Ponto deslocado `lat` m para o lado (positivo = direita de quem anda no sentido da corrida). */
  point(s, lat = 0, out = {}) {
    this.sample(s, out);
    out.x += Math.cos(out.h) * -lat;
    out.z += Math.sin(out.h) * lat;
    return out;
  }

  #curvature() {
    const n = this.n, h = this.h = new Float32Array(n), k = this.k = new Float32Array(n), X = this.x, Z = this.z;
    const at = i => this.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i));
    for (let i = 0; i < n; i++) {
      const a = at(i - 1), b = at(i + 1);
      h[i] = Math.atan2(X[b] - X[a], Z[b] - Z[a]);
    }
    const A = 3;
    for (let i = 0; i < n; i++) {
      const a = at(i - A), b = at(i + A), span = Math.max(1, b - a + (this.closed && b < a ? n : 0));
      k[i] = WRAP(h[b] - h[a]) / (span * this.d);
    }
  }

  /** Limite de velocidade (m/s) amostrado ao longo da distância de corrida, do início do grid até o fim. */
  #raceSamples() {
    const d = this.d, start = this.minS, end = this.closed ? this.total + 120 : this.maxS;
    const N = this.raceN = Math.max(2, Math.floor((end - start) / d) + 1);
    this.raceStart = start;
    const vmax = this.vmax = new Float32Array(N), p = {};
    for (let j = 0; j < N; j++) {
      this.sample(start + j * d, p);
      vmax[j] = Math.sqrt(TRACK.LATERAL / Math.max(1e-4, Math.abs(p.k)));
    }
  }

  /**
   * Relevo: rampa (+ = subida) em cada amostra da corrida, pela altura do terreno 3 m antes e depois. O perfil de
   * velocidade (tempo dos NPCs e das medalhas) passa a contar com ela. Sem chamar, tudo como no plano.
   */
  setGrade(heightAt) {
    const d = this.d, N = this.raceN, G = this.grade = new Float32Array(N), p = {}, q = {};
    for (let j = 0; j < N; j++) {
      const s = this.raceStart + j * d;
      this.sample(s - 3, p), this.sample(s + 3, q);
      const L = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      G[j] = (heightAt(q.x, q.z) - heightAt(p.x, p.z)) / L;
    }
  }

  // ------------------------------------------------------------------ checkpoints e grid
  /**
   * Checkpoints de uma volta (o último é a chegada da volta: no circuito, a linha de largada). Raio de
   * passagem: meia largura da rua + 7 m (no mínimo 12 m). O servidor confere a mesma lista.
   */
  checkpoints() {
    const L = this.lap, spacing = this.def.cpSpacing || TRACK.CP_SPACING, list = [], p = {};
    const count = Math.max(this.closed ? 4 : 3, Math.round(L / spacing));
    for (let i = 1; i <= count; i++) {
      const s = L * i / count;
      this.sample(this.closed && i === count ? 0 : s, p);
      list.push({ s, x: p.x, z: p.z, y: p.y, h: p.h, w: p.w, r: this.def.cpRadius || Math.max(12, p.w + 7) });
    }
    return list;
  }

  /** Vaga i do grid (duas por fila, atrás da linha): { s, lat, x, z, h }. */
  gridSlot(i) {
    const row = Math.floor(i / 2), side = i % 2 ? 1 : -1;
    const s = Math.max(this.minS + 2, -(TRACK.GRID_FIRST + row * TRACK.GRID_GAP)), p = this.sample(s);
    const lat = side * Math.min(2.1, Math.max(1.1, p.w - 1.3));
    const out = this.point(s, lat);
    return { s, lat, x: out.x, z: out.z, y: out.y, h: out.h };
  }

  /** Faixa (m para o lado) de um carro do grid em s, saindo da vaga para a faixa dele nos primeiros 80 m. */
  laneAt(slot, s, w) {
    const grid = this.gridSlot(slot), lane = LANES[slot % LANES.length] * Math.max(0, w - 1.1);
    const k = Math.max(0, Math.min(1, (s - grid.s) / 80));
    return grid.lat + (lane - grid.lat) * (k * k * (3 - 2 * k));
  }

  /**
   * Distância de corrida de (x, z) perto de `hint` (procura entre lo e hi; padrão: de hint − 30 a hint + 70 m).
   * y: altura de quem procura (percursos com andares: a volta de cima e a de baixo não se confundem).
   * Retorna { s, d (distância à linha) }; d grande = fora do percurso.
   */
  project(x, z, hint, lo = hint - 30, hi = hint + 70, y = null) {
    const step = this.d, from = Math.max(this.minS, lo), to = Math.min(this.closed ? this.total + 100 : this.maxS, hi);
    let best = hint, bestD = Infinity;
    const p = {}, useY = this.hasY && y !== null && y !== undefined;
    for (let s = from; s <= to; s += step) {
      this.sample(s, p);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2 + (useY ? ((p.y - y) * 3) ** 2 : 0);
      if (d < bestD) bestD = d, best = s;
    }
    // refina no segmento entre as amostras vizinhas
    const a = this.sample(best - step, {}), b = this.sample(best + step, {});
    const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
    const t = L2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0.5;
    const s = best - step + 2 * step * t;
    return { s, d: Math.sqrt(bestD) };
  }

  // ------------------------------------------------------------------ tempos
  /**
   * Velocidade e tempo de um carro saindo parado de `from` (curva de aceleração de accelerationCurve):
   * acelera até o limite de cada curva e freia a tempo para a próxima. Retorna { j0, t, v } com t[0] = 0 na
   * amostra j0 (distância raceStart + (j0 + i)·d).
   */
  profile(curve, from = 0) {
    const d = this.d, N = this.raceN, j0 = Math.max(0, Math.min(N - 2, Math.round((from - this.raceStart) / d)));
    const n = N - j0, v = new Float64Array(n), vmax = this.vmax, A = curve.accel, top = curve.top, G = this.grade;
    for (let i = 1; i < n; i++) {
      const u = v[i - 1], a = u >= top - 0.05 ? 0 : A[Math.min(A.length - 1, Math.floor(u))];
      // relevo (grade: + = subida): a gravidade tira ou soma aceleração (na velocidade máxima, a subida freia)
      v[i] = G ? Math.min(vmax[j0 + i], top, Math.sqrt(Math.max(0.25, u * u + 2 * (a - 9.81 * G[j0 + i]) * d)))
        : Math.min(vmax[j0 + i], top, Math.sqrt(u * u + 2 * a * d));
    }
    if (G) for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * Math.max(2, TRACK.BRAKE + 9.81 * G[j0 + i]) * d));
    else for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * TRACK.BRAKE * d));
    const t = new Float64Array(n);
    for (let i = 1; i < n; i++) t[i] = t[i - 1] + 2 * d / Math.max(0.5, v[i - 1] + v[i]);
    return { j0, t, v };
  }

  /** Tempo (s) do perfil ao passar por s. */
  timeAt(prof, s) {
    const f = (s - this.raceStart) / this.d - prof.j0, i = Math.max(0, Math.min(prof.t.length - 2, Math.floor(f)));
    return prof.t[i] + (prof.t[i + 1] - prof.t[i]) * Math.max(0, Math.min(1, f - i));
  }

  /** Tempo de referência (s) de um carro, saindo parado da linha até a chegada. */
  parTime(curve) {
    return this.timeAt(this.profile(curve, 0), this.total);
  }
}

/**
 * Andamento de um piloto NPC: sai da vaga do grid e passa a chegada exatamente em `finish` segundos (o servidor
 * decide o tempo; todo mundo vê o mesmo carro no mesmo lugar). No caminho, ritmo um pouco irregular (sorteado
 * pela semente) para os NPCs se ultrapassarem; depois da chegada, freia e para.
 */
export class RivalPace {
  constructor(track, curve, slot, finish, seed) {
    this.track = track;
    this.slot = slot;
    this.grid = track.gridSlot(slot);
    const prof = track.profile(curve, this.grid.s), d = track.d, base = track.raceStart + prof.j0 * d;
    const tEnd = track.timeAt(prof, track.total), scale = finish / tEnd, span = track.total - this.grid.s;
    let r = seed >>> 0;
    const rand = () => (r = (r * 1664525 + 1013904223) >>> 0) / 4294967296;
    const amp = 0.6 + rand() * 1.2, waves = 2 + Math.floor(rand() * 3), phase = rand() * Math.PI * 2;
    const n = prof.t.length, T = this.T = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const u = Math.max(0, Math.min(1, (base + i * d - this.grid.s) / span));
      const wobble = amp * Math.sin(Math.PI * u) ** 2 * Math.sin(2 * Math.PI * waves * u + phase);
      T[i] = (prof.t[i] + wobble) * scale;
      if (i && T[i] <= T[i - 1]) T[i] = T[i - 1] + 1e-4;
    }
    this.base = base;
    this.d = d;
    this.finish = finish;
    this.endS = track.total;
    // velocidade na chegada (para frear depois dela)
    const iEnd = Math.min(n - 1, Math.round((track.total - base) / d));
    this.vEnd = iEnd > 0 ? d / Math.max(1e-3, T[iEnd] - T[iEnd - 1]) : 20;
    this.cursor = 0;
  }

  /** Distância de corrida no instante `time` (s desde a largada). */
  at(time) {
    const T = this.T;
    if (time <= 0) return this.grid.s;
    if (time >= this.finish) {
      const v = this.vEnd, dec = Math.max(5, v * v / (2 * 90)), dt = Math.min(time - this.finish, v / dec);
      return this.endS + v * dt - 0.5 * dec * dt * dt;
    }
    let i = this.cursor;
    if (T[i] > time) i = 0;                      // voltou no tempo (raro): procura de novo
    while (i < T.length - 2 && T[i + 1] < time) i++;
    this.cursor = i;
    const k = (time - T[i]) / Math.max(1e-6, T[i + 1] - T[i]);
    return this.base + (i + Math.max(0, Math.min(1, k))) * this.d;
  }
}

// ---------------------------------------------------------------------- utilidades da linha
/** Reamostra a polilinha em passos iguais (~step). Retorna { x, z, w, y?, d, L }. */
function resample(P, H, closed, step, Y = null) {
  const m = P.length / 2, pts = [], hw = [], hy = [];
  for (let i = 0; i < m; i++) pts.push([P[i * 2], P[i * 2 + 1]]), hw.push(H?.[i] ?? 3.5), hy.push(Y?.[i] ?? 0);
  if (closed) pts.push(pts[0]), hw.push(hw[0]), hy.push(hy[0]);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = acc[acc.length - 1], count = Math.max(4, Math.round(L / step)), d = L / count;
  const size = closed ? count : count + 1, x = new Float32Array(size), z = new Float32Array(size), w = new Float32Array(size);
  const y = Y ? new Float32Array(size) : null;
  let k = 0;
  for (let i = 0; i < size; i++) {
    const s = Math.min(L, i * d);
    while (k < acc.length - 2 && acc[k + 1] < s) k++;
    const span = acc[k + 1] - acc[k] || 1, t = Math.max(0, Math.min(1, (s - acc[k]) / span));
    x[i] = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t;
    z[i] = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t;
    w[i] = hw[k] + (hw[k + 1] - hw[k]) * t;
    if (y) y[i] = hy[k] + (hy[k + 1] - hy[k]) * t;
  }
  return { x, z, w, y, d, L };
}

/** Média móvel (as esquinas viram curvas); na arrancada as pontas ficam no lugar. A altura não muda. */
function smooth(line, closed, passes = TRACK.PASSES) {
  const n = line.x.length, R = TRACK.SMOOTH;
  for (let pass = 0; pass < passes; pass++) {
    const x = Float32Array.from(line.x), z = Float32Array.from(line.z);
    for (let i = 0; i < n; i++) {
      const r = closed ? R : Math.min(R, i, n - 1 - i);
      let sx = 0, sz = 0;
      for (let j = -r; j <= r; j++) {
        const k = closed ? (i + j + n) % n : i + j;
        sx += x[k], sz += z[k];
      }
      line.x[i] = sx / (2 * r + 1);
      line.z[i] = sz / (2 * r + 1);
    }
  }
}

function arcLength(line, closed) {
  const n = line.x.length, arc = new Float64Array(n + (closed ? 1 : 0));
  for (let i = 1; i < arc.length; i++) {
    const a = i - 1, b = i % n;
    arc[i] = arc[i - 1] + Math.hypot(line.x[b] - line.x[a], line.z[b] - line.z[a]);
  }
  return arc;
}

function interleave(X, Z) {
  const out = new Array(X.length * 2);
  for (let i = 0; i < X.length; i++) out[i * 2] = X[i], out[i * 2 + 1] = Z[i];
  return out;
}
