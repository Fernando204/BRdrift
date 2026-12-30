import { GYM, collideGym, CIRCLES } from './GymLayout.js';

/** Caminho a pé dentro da academia (A* numa malha de 30 cm), para quem é levado até a barra de uma disputa. Puro. */
const CELL = 0.3, W = Math.ceil(2 * GYM.halfX / CELL), D = Math.ceil(2 * GYM.halfZ / CELL), R = 0.36;
let open = null;
const cx = i => -GYM.halfX + (i + 0.5) * CELL, cz = j => -GYM.halfZ + (j + 0.5) * CELL;

function isFree(x, z) {
  const b = { x, z };
  collideGym(b, R);
  return Math.hypot(b.x - x, b.z - z) < 0.02 && CIRCLES.every(c => Math.hypot(c[0] - x, c[1] - z) > c[2] + R);
}
function grid() {
  if (!open) {
    open = new Uint8Array(W * D);
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) open[j * W + i] = isFree(cx(i), cz(j)) ? 1 : 0;
  }
  return open;
}
/** Dá para ir em linha reta? */
function clear(a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15);
  for (let k = 1; k < n; k++) if (!isFree(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n)) return false;
  return true;
}
function nearest(g, p) {
  let best = -1, bd = 1e9;
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const d = (cx(i) - p.x) ** 2 + (cz(j) - p.z) ** 2;
    if (g[j * W + i] && d < bd) bd = d, best = j * W + i;
  }
  return best;
}

/** Pontos {x, z} de `from` até `to` (o último é o próprio destino). */
export function gymPath(from, to) {
  if (clear(from, to)) return [{ x: to.x, z: to.z }];
  const g = grid(), start = nearest(g, from), goal = nearest(g, to), gi = goal % W, gj = (goal / W) | 0;
  const cost = new Float32Array(W * D).fill(1e9), prev = new Int32Array(W * D).fill(-1), list = [[0, start]], shut = new Uint8Array(W * D);
  cost[start] = 0;
  while (list.length) {
    let k = 0;
    for (let n = 1; n < list.length; n++) if (list[n][0] < list[k][0]) k = n;
    const at = list[k][1];
    list[k] = list[list.length - 1], list.pop();
    if (at === goal) break;
    if (shut[at]) continue;
    shut[at] = 1;
    const i = at % W, j = (at / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj, n = b * W + a;
      if ((!di && !dj) || a < 0 || b < 0 || a >= W || b >= D || !g[n] || (di && dj && !(g[j * W + a] && g[b * W + i]))) continue;
      const c = cost[at] + Math.hypot(di, dj);
      if (c < cost[n]) cost[n] = c, prev[n] = at, list.push([c + Math.hypot(a - gi, b - gj), n]);
    }
  }
  const cells = [];
  for (let n = goal; n >= 0 && n !== start; n = prev[n]) cells.push({ x: cx(n % W), z: cz((n / W) | 0) });
  cells.reverse().push({ x: to.x, z: to.z });
  // corta as quinas desnecessárias
  const out = [];
  let here = from;
  for (let k = 0; k < cells.length;) {
    let far = k;
    for (let n = cells.length - 1; n > k; n--) if (clear(here, cells[n])) { far = n; break; }
    out.push(here = cells[far]);
    k = far + 1;
  }
  return out;
}
