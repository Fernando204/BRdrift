import { solidRects, solidCircles, solidWalls } from './DriftLayout.js';

/**
 * Colisões da Ilha do Drift, no referencial (u, v) do complexo (sem Three.js: os testes usam direto).
 *
 * Tudo vira retângulo girado (blocos e trechos de muro) ou círculo (postes, árvores), numa grade de CELL m: cada
 * consulta só olha a célula do carro. O carro é a caixa dele (não um círculo), então dá para encostar a lateral no muro
 * e passar rente a um poste sem bater no ar. Trechos emendados de muro só empurram de lado (pela normal), nunca pela
 * ponta: raspar no muro da pista não prende o carro nas emendas.
 */
const CELL = 10, REACH = 3.7;                    // REACH: meia diagonal do maior veículo (o caminhão)
const key = (i, j) => (i + 512) * 1024 + (j + 512);
const { cos, sin, abs, hypot, max, min, sign } = Math;

export class DriftCollision {
  /**
   * @param extra retângulos a mais [{ u, v, hw, hd, rot, tag }] (a oficina)
   * @param solids { rects, circles, walls } de outro lugar (as arenas); sem isso, os da Ilha do Drift
   */
  constructor(extra = [], solids = { rects: solidRects(), circles: solidCircles(), walls: solidWalls() }) {
    this.grid = new Map();
    this.items = [];
    for (const r of [...solids.rects, ...extra]) this.#add({ kind: 0, u: r.u, v: r.v, c: cos(r.rot || 0), s: sin(r.rot || 0), hw: r.hw, hd: r.hd, ends: true, tag: r.tag });
    for (const c of solids.circles) this.#add({ kind: 1, u: c.u, v: c.v, r: c.r, tag: c.tag });
    const walls = solids.walls, joint = (a, b) => a && b && hypot(a[2] - b[0], a[3] - b[1]) < 0.01;
    walls.forEach((w, i) => {
      const du = w[2] - w[0], dv = w[3] - w[1], L = hypot(du, dv) || 1;
      // eixo local z ao longo do muro, x para o lado; só os muros dos portões têm ponta livre (o resto acaba em outro muro)
      this.#add({ kind: 0, u: (w[0] + w[2]) / 2, v: (w[1] + w[3]) / 2, c: dv / L, s: du / L, hw: w[4], hd: L / 2, ends: false, stop: w[5] === 'portão' && !joint(w, walls[i + 1]), tag: w[5], gap: w[6] });
    });
  }

  #add(o) {
    const r = o.kind ? o.r : hypot(o.hw, o.hd), R = r + REACH;
    const ru = o.kind ? R : abs(o.c) * o.hw + abs(o.s) * o.hd + REACH, rv = o.kind ? R : abs(o.s) * o.hw + abs(o.c) * o.hd + REACH;
    this.items.push(o);
    for (let i = Math.floor((o.u - ru) / CELL); i <= Math.floor((o.u + ru) / CELL); i++) for (let j = Math.floor((o.v - rv) / CELL); j <= Math.floor((o.v + rv) / CELL); j++) {
      const k = key(i, j), l = this.grid.get(k);
      l ? l.push(o) : this.grid.set(k, [o]);
    }
  }

  near(u, v) { return this.grid.get(key(Math.floor(u / CELL), Math.floor(v / CELL))); }

  #n = { nu: 0, nv: 0, d: 0 };
  /**
   * Penetração de um corpo em `o`: { nu, nv, d } (para onde empurrar e quanto) ou null.
   * box: [meia largura, meio comprimento] com o rumo h (carro), ou null com o raio r (pessoa).
   */
  hit(o, u, v, h, box, r) {
    const out = this.#n;
    if (!box) {                                                          // círculo contra círculo ou retângulo
      if (o.kind) {
        const du = u - o.u, dv = v - o.v, d = hypot(du, dv), need = o.r + r;
        if (d >= need) return null;
        return out.nu = d > 1e-4 ? du / d : 1, out.nv = d > 1e-4 ? dv / d : 0, out.d = need - d, out;
      }
      return this.#circleRect(u - o.u, v - o.v, r, o.c, o.s, o.hw, o.hd, 1);
    }
    const bc = cos(h), bs = sin(h);
    if (o.kind) return this.#circleRect(o.u - u, o.v - v, o.r, bc, bs, box[0], box[1], -1);
    // caixa contra caixa: eixo de menor penetração
    const du = u - o.u, dv = v - o.v, dot = bc * o.c + bs * o.s, cross = bs * o.c - bc * o.s;
    const px = du * o.c - dv * o.s, pz = du * o.s + dv * o.c;            // centro do carro no referencial de o
    const ex = abs(dot) * box[0] + abs(cross) * box[1], ez = abs(cross) * box[0] + abs(dot) * box[1];
    const oz = o.hd + ez - abs(pz);
    if (oz <= 0) return null;
    // quina do portão: quem passa rente ao muro da pista é seguro por ele, não pelas costas do muro do portão
    if (o.gap && pz < -o.hd && px * o.gap < 0) return null;
    const ox = o.ends ? o.hw + ex - abs(px) : this.#depth(o, px, pz, dot, cross, box);
    if (ox <= 0) return null;
    const qx = du * bc - dv * bs, qz = du * bs + dv * bc;                // centro de o no referencial do carro (com o sinal trocado)
    const fx = abs(dot) * o.hw + abs(cross) * o.hd, fz = abs(cross) * o.hw + abs(dot) * o.hd;
    const ax = box[0] + fx - abs(qx), az = box[1] + fz - abs(qz);
    if (ax <= 0 || az <= 0) return null;
    const endOk = o.ends || (pz > 0 && o.stop);
    let best = ox, kind = 0;
    if (endOk && oz < best) best = oz, kind = 1;
    if ((o.ends || endOk) && ax < best - 0.02) best = ax, kind = 2;      // quina do obstáculo na lateral do carro
    if ((o.ends || endOk) && az < best - 0.02) best = az, kind = 3;
    out.d = best;
    if (kind === 0) { const s = sign(px) || 1; out.nu = o.c * s, out.nv = -o.s * s; }
    else if (kind === 1) { const s = sign(pz) || 1; out.nu = o.s * s, out.nv = o.c * s; }
    else if (kind === 2) { const s = sign(qx) || 1; out.nu = bc * s, out.nv = -bs * s; }
    else { const s = sign(qz) || 1; out.nu = bs * s, out.nv = bc * s; }
    return out;
  }

  /**
   * Quanto a caixa entra num trecho de muro, só com a parte dela que está diante do trecho: usar a caixa inteira faria um
   * carro comprido ser empurrado antes da hora pelo trecho seguinte de uma curva (um tranco a cada emenda).
   */
  #depth(o, px, pz, dot, cross, box) {
    const s = sign(px) || 1;
    let best = -1, x0 = 0, z0 = 0;
    for (let i = 0; i <= 4; i++) {
      const a = (i & 3) === 0 || (i & 3) === 3 ? box[0] : -box[0], b = (i & 3) < 2 ? box[1] : -box[1];
      const x1 = (px + a * dot + b * cross) * s, z1 = pz - a * cross + b * dot;   // cantos da caixa no referencial do trecho
      if (abs(z1) <= o.hd) best = max(best, o.hw - x1);
      if (i) for (const z of [-o.hd, o.hd]) if ((z0 - z) * (z1 - z) < 0) best = max(best, o.hw - (x0 + (x1 - x0) * (z - z0) / (z1 - z0)));
      x0 = x1, z0 = z1;
    }
    return best;
  }

  /** Círculo em (du, dv) (relativo ao centro do retângulo) contra o retângulo; dir -1: empurra o retângulo, não o círculo. */
  #circleRect(du, dv, r, c, s, hw, hd, dir) {
    const lx = du * c - dv * s, lz = du * s + dv * c, out = this.#n;
    if (abs(lx) >= hw + r || abs(lz) >= hd + r) return null;
    const cx = max(-hw, min(hw, lx)), cz = max(-hd, min(hd, lz));
    let ex = lx - cx, ez = lz - cz, d = hypot(ex, ez), pen;
    if (d > 1e-4) {
      if (d >= r) return null;
      ex /= d, ez /= d, pen = r - d;
    } else if (hw - abs(lx) < hd - abs(lz)) ex = sign(lx) || 1, ez = 0, pen = hw - abs(lx) + r;
    else ex = 0, ez = sign(lz) || 1, pen = hd - abs(lz) + r;
    out.nu = (ex * c + ez * s) * dir, out.nv = (-ex * s + ez * c) * dir, out.d = pen;
    return out;
  }

  /** Resolve tudo o que o corpo toca: chama push(nu, nv, d) e segue da posição nova. pos: { u, v } (é atualizada). */
  resolve(pos, h, box, r, push) {
    const list = this.near(pos.u, pos.v);
    if (!list) return false;
    let any = false;
    for (const o of list) {
      const n = this.hit(o, pos.u, pos.v, h, box, r);
      if (!n) continue;
      any = true;
      const { nu, nv, d } = n;
      pos.u += nu * d, pos.v += nv * d;
      push(nu, nv, d);
    }
    return any;
  }

  /** Algum sólido a menos de `r` de (u, v)? (testes e escolha de posições) */
  blocked(u, v, r = 0.45) {
    const list = this.near(u, v);
    if (list) for (const o of list) if (this.hit(o, u, v, 0, null, r)) return o;
    return null;
  }
}
