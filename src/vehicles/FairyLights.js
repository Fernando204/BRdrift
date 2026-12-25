/**
 * Pisca-pisca de Natal: opções, validação e onde ficam as lâmpadas na lataria (sem Three.js: os testes usam direto).
 * O desenho das lâmpadas está em FairyBulbs.js (o mesmo dos carros e da árvore da Ilha do Drift).
 *
 * A escolha é guardada como "cores:efeito" (ex.: "colorido:pisca") ou null (sem pisca-pisca). As mesmas listas estão no
 * servidor (GarageService.FAIRY_LIGHTS).
 */
export const FAIRY_COLORS = Object.freeze([
  { id: 'colorido', name: 'Colorido', colors: ['#1f55ff', '#19e03a', '#ff2fb0', '#ff7a12', '#ff1f28', '#22b8ff'] },
  { id: 'natal', name: 'Natal', colors: ['#ff1a1f', '#12d63c', '#ffb52e'] },
  { id: 'quente', name: 'Branco quente', colors: ['#ffa63d'] },
  { id: 'gelo', name: 'Gelo', colors: ['#bfe0ff', '#4aa8ff', '#ffffff'] },
  { id: 'brasil', name: 'Brasil', colors: ['#12d63c', '#ffd21a', '#1f55ff'] },
]);
/** A ordem é a do shader (FairyBulbs.js). */
export const FAIRY_EFFECTS = Object.freeze([
  { id: 'fixo', name: 'Aceso' }, { id: 'pisca', name: 'Piscando' }, { id: 'suave', name: 'Suave' }, { id: 'corrida', name: 'Correndo' },
]);
export const DEFAULT_FAIRY_LIGHTS = 'colorido:pisca';

/** { colors, effect } (itens das listas) ou null se não for uma escolha válida. */
export function parseFairyLights(value) {
  if (typeof value !== 'string') return null;
  const [c, e, rest] = value.split(':'), colors = FAIRY_COLORS.find(o => o.id === c), effect = FAIRY_EFFECTS.find(o => o.id === e);
  return colors && effect && rest === undefined ? { colors, effect } : null;
}
/** A própria escolha, ou null. */
export const normalizeFairyLights = value => (parseFairyLights(value) ? value : null);

// ------------------------------------------------------------------ lâmpadas sobre a lataria
const CELL = 0.02;                 // m: malha em que a carroceria é vista de cada lado
const ROW = 0.108, STEP = 0.1;     // entre fios e entre lâmpadas do mesmo fio
const LIFT = 0.012;                // folga da lataria
const MIN_GAP = 0.07;              // nas quinas, onde dois lados se encontram
/** Os cinco lados: eixo ao longo do fio (a), eixo entre fios (b), eixo de fora (d) e o sinal dele. */
const VIEWS = [{ a: 2, b: 1, d: 0, s: 1 }, { a: 2, b: 1, d: 0, s: -1 }, { a: 0, b: 1, d: 2, s: 1 }, { a: 0, b: 1, d: 2, s: -1 }, { a: 0, b: 2, d: 1, s: 1 }];
const jitter = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };

/**
 * Fileiras de lâmpadas sobre a pintura: a carroceria é projetada nos cinco lados (o que está por fora ganha) e cada lado
 * recebe fios paralelos, só onde o que aparece é lataria: vidros, faróis e grades ficam livres.
 * @param parts [{ positions (xyz do carro), index, paint (recebe lâmpada?), part (0: carroceria; 1...: porta, capô) }]
 * @returns { count, position, normal, part, seq (ordem no fio), wires (pares de lâmpadas ligadas pelo fio) }
 */
export function placeBulbs(parts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions: P, index } of parts) for (const i of index) for (let k = 0; k < 3; k++) { const v = P[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const out = { count: 0, position: [], normal: [], part: [], seq: [], wires: [] };
  if (!(hi[0] > lo[0])) return out;
  const taken = new Map(), slot = p => p.map(v => Math.floor(v / MIN_GAP));
  const free = p => {
    const [x, y, z] = slot(p);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const q of taken.get(`${x + i},${y + j},${z + k}`) || []) if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < MIN_GAP) return false;
    }
    return true;
  };
  let row = 0;
  for (const view of VIEWS) {
    const seen = project(parts, view, lo, hi), { a, b, d, s } = view, { w, h } = seen;
    const rows = Math.floor((hi[b] - lo[b]) / ROW), cols = Math.floor((hi[a] - lo[a]) / STEP);
    for (let r = 0; r <= rows; r++, row++) {
      let last = -1, lastCol = -9;
      const first = (hi[b] - lo[b] - rows * ROW) / 2, shift = (hi[a] - lo[a] - cols * STEP) / 2 + (r % 2 ? STEP / 2 : 0);
      for (let c = 0; c <= cols; c++) {
        // o fio não é reto nem as lâmpadas são exatas: tudo sai um pouco do lugar
        const n = row * 97 + c, pa = shift + c * STEP + jitter(n) * 0.03, pb = first + r * ROW + jitter(n + 0.5) * 0.018 + Math.sin(c * 0.55 + row) * 0.012;
        const i = Math.floor(pa / CELL), j = Math.floor(pb / CELL);
        if (i < 1 || j < 1 || i >= w - 1 || j >= h - 1) continue;
        const k = j * w + i, face = seen.normal.subarray(k * 3, k * 3 + 3), owner = seen.owner[k];
        if (owner < 0 || !parts[owner].paint) continue;
        // cada ponto da lataria é do lado para o qual ela mais olha
        const facing = face[d] * s;
        if (facing < 0.5 || facing < Math.abs(face[a]) - 0.02 || facing < Math.abs(face[b]) - 0.02) continue;
        // beirada: com a peça vizinha bem mais funda, a lâmpada ficaria meio no ar
        if ([k - 1, k + 1, k - w, k + w].filter(q => seen.owner[q] >= 0 && Math.abs(seen.depth[q] - seen.depth[k]) < 0.05).length < 3) continue;
        const p = [0, 0, 0];
        p[a] = lo[a] + pa, p[b] = lo[b] + pb, p[d] = seen.depth[k] * s;
        for (let q = 0; q < 3; q++) p[q] += face[q] * LIFT;
        if (!free(p)) continue;
        const key = slot(p).join(), list = taken.get(key), id = out.count++;
        list ? list.push(p) : taken.set(key, [p]);
        out.position.push(...p), out.normal.push(...face), out.part.push(parts[owner].part), out.seq.push(row * 3 + c);
        if (last >= 0 && c - lastCol <= 2 && out.part[last] === out.part[id] && Math.abs(out.position[last * 3 + d] - p[d]) < 0.12) out.wires.push(last, id);
        last = id, lastCol = c;
      }
    }
  }
  return out;
}

/** O que se vê da carroceria de um lado: profundidade (já com o sinal do lado), normal e peça de cada célula. */
function project(parts, { a, b, d, s }, lo, hi) {
  const w = Math.ceil((hi[a] - lo[a]) / CELL) + 1, h = Math.ceil((hi[b] - lo[b]) / CELL) + 1;
  const depth = new Float32Array(w * h).fill(-Infinity), owner = new Int16Array(w * h).fill(-1), normal = new Float32Array(w * h * 3);
  parts.forEach(({ positions: P, index }, id) => {
    for (let t = 0; t < index.length; t += 3) {
      const i = index[t] * 3, j = index[t + 1] * 3, k = index[t + 2] * 3;
      const ax = (P[i + a] - lo[a]) / CELL - 0.5, ay = (P[i + b] - lo[b]) / CELL - 0.5, bx = (P[j + a] - lo[a]) / CELL - 0.5, by = (P[j + b] - lo[b]) / CELL - 0.5;
      const cx = (P[k + a] - lo[a]) / CELL - 0.5, cy = (P[k + b] - lo[b]) / CELL - 0.5, area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-7) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
      if (x0 > x1 || y0 > y1) continue;
      const da = P[i + d] * s, db = P[j + d] * s, dc = P[k + d] * s;
      let n = null;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area, q = 1 - u - v;
        if (u < -1e-4 || v < -1e-4 || q < -1e-4) continue;
        const z = u * da + v * db + q * dc, at = y * w + x;
        if (z <= depth[at]) continue;
        if (!n) {
          const e = [P[j] - P[i], P[j + 1] - P[i + 1], P[j + 2] - P[i + 2]], f = [P[k] - P[i], P[k + 1] - P[i + 1], P[k + 2] - P[i + 2]];
          n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
          const l = Math.hypot(...n) || 1, side = Math.sign(n[d] * s) || 1;     // para fora, qualquer que seja o sentido do triângulo
          n = n.map(o => o / l * side);
        }
        depth[at] = z, owner[at] = id, normal.set(n, at * 3);
      }
    }
  });
  return { w, h, depth, owner, normal };
}
