/**
 * Relevo de um mapa: a altura do terreno em qualquer ponto (x, z), o gradiente e a normal.
 *
 * Os dados vêm de tools/gerar_terreno.py (heightmap do relevo real, ver docs/terreno/): uma grade fina de 4 m
 * (física e malha de perto) e uma grossa de 32 m (horizonte), int16 em cm comprimidos com zlib. A altura
 * devolvida já está no y do jogo (altitude - datum: o Calçadão de Salto de Pirapora fica em y = 0).
 *
 * Interpolação: cada célula da grade é dividida em dois triângulos pela diagonal (i, j)-(i+1, j+1), a MESMA
 * divisão que a malha do terreno usa. Assim a altura que a física consulta é a que se vê na tela.
 * O gradiente (para a gravidade e a pose dos carros) é a média bilinear dos gradientes dos vértices: varia
 * suave, sem os saltos que o gradiente de cada triângulo teria na borda entre eles.
 *
 * Mapa sem relevo: TerrainField.FLAT (objeto nulo), altura 0 e normal para cima em todo lugar. Quem consulta
 * não precisa saber se o mapa tem relevo.
 *
 * Sítios (addSite): terrenos dos extras, postos e túneis, cada um num retângulo plano na cota da entrada. Dentro
 * deles heightAt devolve essa cota (o piso, as rampas e os andares do extra ficam como no mapa plano, só que lá
 * em cima); a malha do terreno é recortada no retângulo (rawHeightAt: o relevo sem os sítios).
 */
const SITE_CELL = 64, SITE_MASK_N = 160;   // máscara de 160 x 160 células de 64 m (±5.120 m)
const LOT_MOD = 97;
const DECK_CELL = 16, DECK_BELOW = 1.6;   // viadutos: célula do índice e o quanto alguém pode estar abaixo do tabuleiro e ainda estar nele

export class TerrainField {
  /**
   * @param meta     metadados (salto_de_pirapora.terrain.json); null = terreno plano
   * @param values   Uint16Array: a grade fina e, em seguida, a grossa (cm acima de meta.base)
   * @param options  { verticalScale } (1 = escala real)
   */
  constructor(meta = null, values = null, options = {}) {
    this.meta = meta;
    this.active = !!(meta && values);
    this.sites = [];
    this.siteCells = new Map();
    if (!this.active) return;
    const { fina, grossa } = meta;
    const nf = fina.n * fina.n;
    if (values.length !== nf + grossa.n * grossa.n) throw new Error(`relevo: ${values.length} amostras, esperado ${nf + grossa.n * grossa.n}`);
    const scale = options.verticalScale ?? 1;
    this.verticalScale = scale;
    this.k0 = (meta.base - meta.datum) * scale;   // y = k0 + k1 * valor
    this.k1 = meta.escala * scale;
    this.fine = { v: values.subarray(0, nf), n: fina.n, meia: fina.meia, passo: fina.passo };
    this.coarse = { v: values.subarray(nf), n: grossa.n, meia: grossa.meia, passo: grossa.passo };
    this.lotHeights = null;    // cotas dos platôs dos lotes (só depois de checkLots com o mapa certo)
  }

  /**
   * Sítio plano: retângulo de centro (x, z), eixo u = (c, s), meias medidas hu x hv, na cota y. Devolve o sítio
   * (com os cantos no mundo em `corners`).
   */
  addSite({ x, z, c, s, hu, hv, y, name = '' }) {
    const site = { x, z, c, s, hu, hv, y, name, corners: [] };
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) site.corners.push([x + c * hu * a - s * hv * b, z + s * hu * a + c * hv * b]);
    const xs = site.corners.map(p => p[0]), zs = site.corners.map(p => p[1]);
    site.x0 = Math.min(...xs), site.x1 = Math.max(...xs), site.z0 = Math.min(...zs), site.z1 = Math.max(...zs);
    this.sites.push(site);
    // máscara das células com sítio (heightAt é chamada milhões de vezes: sem sítio na célula, nem procura)
    this.siteMask ||= new Uint8Array(SITE_MASK_N * SITE_MASK_N);
    for (let i = Math.floor(site.x0 / SITE_CELL); i <= Math.floor(site.x1 / SITE_CELL); i++)
      for (let j = Math.floor(site.z0 / SITE_CELL); j <= Math.floor(site.z1 / SITE_CELL); j++) {
        const k = i * 100003 + j, l = this.siteCells.get(k);
        l ? l.push(site) : this.siteCells.set(k, [site]);
        const mi = i + SITE_MASK_N / 2, mj = j + SITE_MASK_N / 2;
        if (mi >= 0 && mj >= 0 && mi < SITE_MASK_N && mj < SITE_MASK_N) this.siteMask[mi * SITE_MASK_N + mj] = 1;
        else this.siteMaskPartial = true;   // sítio fora da máscara (não acontece em Salto): procura sempre
      }
    return site;
  }

  /** Sítio que contém (x, z) (com margem), ou null. */
  siteAt(x, z, margin = 0) {
    const i = Math.floor(x / SITE_CELL), j = Math.floor(z / SITE_CELL);
    if (!margin && this.siteMask && !this.siteMaskPartial) {
      const mi = i + SITE_MASK_N / 2, mj = j + SITE_MASK_N / 2;
      if (mi < 0 || mj < 0 || mi >= SITE_MASK_N || mj >= SITE_MASK_N || !this.siteMask[mi * SITE_MASK_N + mj]) return null;
    }
    const l = this.siteCells.get(i * 100003 + j);
    if (!l) return null;
    for (const st of l) {
      const dx = x - st.x, dz = z - st.z;
      if (Math.abs(dx * st.c + dz * st.s) <= st.hu + margin && Math.abs(-dx * st.s + dz * st.c) <= st.hv + margin) return st;
    }
    return null;
  }

  /** Carrega o relevo da configuração do mapa ({ meta, heights, verticalScale }) pelo AssetManager. */
  static async load(assets, def) {
    const [meta, packed] = await Promise.all([assets.loadJSON(def.meta), assets.loadArrayBuffer(def.heights)]);
    return TerrainField.fromPacked(meta, await inflate(packed), def);
  }

  /** A partir dos bytes já descomprimidos: int16 little-endian, cada linha = 1o valor + diferenças. */
  static fromPacked(meta, bytes, options = {}) {
    const raw = new Int16Array(bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const values = new Uint16Array(raw.length);
    let o = 0;
    for (const n of [meta.fina.n, meta.grossa.n]) {
      for (let i = 0; i < n; i++, o += n) {
        let acc = 0;
        for (let j = 0; j < n; j++) values[o + j] = acc += raw[o + j];
      }
    }
    return new TerrainField(meta, values, options);
  }

  /**
   * Peso da grade fina em (x, z): 1 dentro dela, 0 fora, e uma transição linear na faixa de um passo da grade
   * grossa junto da borda (sem degrau na emenda; a malha do terreno faz a mesma mistura).
   */
  fineWeight(x, z) {
    if (!this.active) return 0;
    const d = this.fine.meia - Math.max(Math.abs(x), Math.abs(z));
    return d <= 0 ? 0 : d >= this.coarse.passo ? 1 : d / this.coarse.passo;
  }

  /**
   * Tabuleiros dos viadutos (D.viadutos: [{ meia, pts: [x, y, z, ...] }]). Um tabuleiro é um segundo "terreno" por cima
   * do primeiro: heightAt e gradientAt respondem por ele a quem informa a própria altura (refY) e está em cima.
   */
  setDecks(viadutos) {
    if (!this.active || !viadutos?.length) return;
    this.decks = viadutos.map((v, id) => {
      const n = v.pts.length / 3, s = new Float64Array(n);
      for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(v.pts[i * 3] - v.pts[i * 3 - 3], v.pts[i * 3 + 2] - v.pts[i * 3 - 1]);
      return { id, half: v.meia, pts: v.pts, n, s, L: s[n - 1] };
    });
    this.deckCells = new Map();
    for (const d of this.decks) for (let k = 0; k < d.n - 1; k++) {
      const P = d.pts, m = d.half + 3, i0 = Math.floor((Math.min(P[k * 3], P[k * 3 + 3]) - m) / DECK_CELL), i1 = Math.floor((Math.max(P[k * 3], P[k * 3 + 3]) + m) / DECK_CELL);
      const j0 = Math.floor((Math.min(P[k * 3 + 2], P[k * 3 + 5]) - m) / DECK_CELL), j1 = Math.floor((Math.max(P[k * 3 + 2], P[k * 3 + 5]) + m) / DECK_CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const c = i * 100003 + j, l = this.deckCells.get(c);
        l ? l.push(d, k) : this.deckCells.set(c, [d, k]);
      }
    }
  }

  /**
   * Tabuleiro na vertical de (x, z), a até `margin` m da borda: preenche e devolve `out` { deck, y, l (lateral, + à direita
   * de quem segue os pontos), s (ao longo), gx, gz (rampa), ux, uz (rumo) }, ou null. O objeto é reaproveitado.
   */
  deckAt(x, z, margin = 0, out = _deck) {
    const list = this.deckCells?.get(Math.floor(x / DECK_CELL) * 100003 + Math.floor(z / DECK_CELL));
    if (!list) return null;
    let best = Infinity;
    for (let q = 0; q < list.length; q += 2) {
      const d = list[q], k = list[q + 1], P = d.pts, o = k * 3, dx = P[o + 3] - P[o], dz = P[o + 5] - P[o + 2], L = Math.hypot(dx, dz) || 1;
      const ux = dx / L, uz = dz / L, ox = x - P[o], oz = z - P[o + 2], t = ox * ux + oz * uz;
      if ((k === 0 && t < 0) || (k === d.n - 2 && t > L)) continue;
      const tc = Math.max(0, Math.min(L, t)), dist = Math.hypot(ox - ux * tc, oz - uz * tc);
      if (dist > d.half + margin || dist >= best) continue;
      best = dist;
      const g = (P[o + 4] - P[o + 1]) / L;
      out.deck = d, out.y = P[o + 1] + g * tc, out.l = (oz * ux - ox * uz) < 0 ? -dist : dist, out.s = d.s[k] + tc;
      out.gx = g * ux, out.gz = g * uz, out.ux = ux, out.uz = uz;
    }
    return best < Infinity ? out : null;
  }

  /** O tabuleiro em que está quem se encontra em (x, z) na altura refY, ou null (no chão, ou embaixo dele). */
  deckUnder(x, z, refY) {
    if (!this.decks || refY === undefined) return null;
    const d = this.deckAt(x, z, 0.4);
    return d && refY > d.y - DECK_BELOW ? d : null;
  }

  /**
   * Altura do terreno (y do jogo) em (x, z). Fora da grade fina vale a grossa; fora da grossa, a borda dela.
   * refY: altura de quem pergunta; em cima de um viaduto, vale o tabuleiro.
   */
  heightAt(x, z, refY) {
    if (!this.active) return 0;
    if (refY !== undefined && this.decks) {
      const d = this.deckUnder(x, z, refY);
      if (d) return d.y;
    }
    if (this.sites.length) {
      const st = this.siteAt(x, z);
      if (st) return st.y;
    }
    return this.rawHeightAt(x, z);
  }

  /** Altura do relevo sem os sítios (a malha do terreno e a escolha da cota de um sítio). */
  rawHeightAt(x, z) {
    if (!this.active) return 0;
    const w = this.fineWeight(x, z);
    const F = this.fine, G = this.coarse;
    const hf = w > 0 ? triangle(F, (x + F.meia) / F.passo, (z + F.meia) / F.passo) : 0;
    if (w >= 1) return this.k0 + this.k1 * hf;
    const hg = triangle(G, clamp((x + G.meia) / G.passo, 0, G.n - 1), clamp((z + G.meia) / G.passo, 0, G.n - 1));
    return this.k0 + this.k1 * (w * hf + (1 - w) * hg);
  }

  /**
   * Nivela a grade no retângulo { x, z, c, s, hu, hv } na cota média dele e suaviza a encosta em `blend` metros em volta
   * (aeroporto). Devolve a cota. Os valores são desta carga do mapa: o arquivo do relevo não muda.
   */
  grade({ x, z, c, s, hu, hv }, blend) {
    if (!this.active) return 0;
    const F = this.fine, R = Math.hypot(hu, hv) + blend, dist = (px, pz) => {
      const dx = px - x, dz = pz - z;
      return Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - hu), Math.max(0, Math.abs(-dx * s + dz * c) - hv));
    };
    const span = (G, fn) => {
      const lo = q => Math.max(0, Math.floor((q - R + G.meia) / G.passo)), hi = q => Math.min(G.n - 1, Math.ceil((q + R + G.meia) / G.passo));
      for (let i = lo(z); i <= hi(z); i++) for (let j = lo(x); j <= hi(x); j++) fn(i * G.n + j, dist(j * G.passo - G.meia, i * G.passo - G.meia));
    };
    let sum = 0, n = 0;
    span(F, (o, d) => { if (d === 0) sum += F.v[o], n++; });
    if (!n) return this.rawHeightAt(x, z);
    const level = Math.round(sum / n);
    // uma célula a mais em volta: o piso do aeroporto nunca fica sobre um triângulo que já desce
    for (const G of [F, this.coarse]) span(G, (o, d) => {
      const t = Math.min(1, Math.max(0, (d - F.passo * 1.5) / blend)), k = t * t * (3 - 2 * t);
      if (t < 1) G.v[o] = Math.round(level + (G.v[o] - level) * k);
    });
    return this.k0 + this.k1 * level;
  }

  /** Gradiente suavizado (dh/dx, dh/dz, adimensional: 0,1 = rampa de 10%) em out.gx, out.gz. */
  gradientAt(x, z, out, refY) {
    if (refY !== undefined && this.decks) {
      const d = this.deckUnder(x, z, refY);
      if (d) return out.gx = d.gx, out.gz = d.gz, out;
    }
    out.gx = out.gz = 0;
    if (!this.active || (this.sites.length && this.siteAt(x, z))) return out;
    const w = this.fineWeight(x, z);
    if (w > 0) this.#gradient(this.fine, x, z, w, out);
    if (w < 1) this.#gradient(this.coarse, x, z, 1 - w, out);
    return out;
  }

  /** Soma ao gradiente de `out` o da grade G (média bilinear dos gradientes dos vértices), com peso `peso`. */
  #gradient(G, x, z, peso, out) {
    const n = G.n;
    const fx = clamp((x + G.meia) / G.passo, 0, n - 1), fz = clamp((z + G.meia) / G.passo, 0, n - 1);
    const j = Math.min(Math.floor(fx), n - 2), i = Math.min(Math.floor(fz), n - 2), tx = fx - j, tz = fz - i;
    const w00 = (1 - tx) * (1 - tz), w01 = tx * (1 - tz), w10 = (1 - tx) * tz, w11 = tx * tz;
    const k = peso * this.k1 / (2 * G.passo);
    out.gx += k * (w00 * dx(G, i, j) + w01 * dx(G, i, j + 1) + w10 * dx(G, i + 1, j) + w11 * dx(G, i + 1, j + 1));
    out.gz += k * (w00 * dz(G, i, j) + w01 * dz(G, i, j + 1) + w10 * dz(G, i + 1, j) + w11 * dz(G, i + 1, j + 1));
  }

  /** Normal unitária do terreno (pelo gradiente suavizado) em out.x, out.y, out.z. */
  normalAt(x, z, out) {
    this.gradientAt(x, z, out);
    const l = Math.hypot(out.gx, 1, out.gz);
    out.x = -out.gx / l, out.y = 1 / l, out.z = -out.gz / l;
    return out;
  }

  /** Declividade (tangente: 0,1 = 10%) em (x, z). */
  slopeAt(x, z) {
    const g = this.gradientAt(x, z, _g);
    return Math.hypot(g.gx, g.gz);
  }

  /**
   * Confere se as cotas dos lotes foram geradas para estes lotes (D.lotes do mapa): mesmo número e mesma soma
   * de conferência que o gerador gravou. Só então lotHeight() responde; senão devolve NaN.
   */
  checkLots(lotes) {
    const m = this.meta?.mapa, cotas = this.meta?.lotes_cota_cm;
    if (!m || !cotas || !lotes) return false;
    const ok = lotes.length / 11 === m.lotes && cotas.length === m.lotes && lotSum(lotes) === m.soma_lotes;
    this.lotHeights = ok ? cotas : null;
    return ok;
  }

  /** Cota (y do jogo) do platô do lote k, na ordem de D.lotes; NaN sem relevo ou com lotes que não conferem. */
  lotHeight(k) {
    const c = this.lotHeights?.[k];
    return c === undefined ? NaN : c * 0.01 * this.verticalScale;
  }
}

/** Terreno plano: o relevo de quem não tem relevo. */
TerrainField.FLAT = new TerrainField();

/** Soma de conferência dos números de D.lotes (igual a soma_lotes de tools/gerar_terreno.py). */
export function lotSum(lotes) {
  let s = 0;
  for (let i = 0; i < lotes.length; i++) s += lotes[i] * (i % LOT_MOD + 1);
  return s;
}

/** O mapa entra com relevo? Vale o padrão dele (terrain.default), que a URL pode trocar. */
export function terrainRequested(search = globalThis.location?.search ?? '', byDefault = false) {
  // ?terreno=1 liga e ?terreno=0 desliga (testes)
  const v = new URLSearchParams(search).get('terreno');
  return v === '1' ? true : v === '0' ? false : !!byDefault;
}

/** Descomprime zlib (o formato "deflate" do navegador) para um ArrayBuffer. */
export async function inflate(buffer) {
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(stream).arrayBuffer();
}

const _g = { gx: 0, gz: 0 };
const _deck = { deck: null, y: 0, l: 0, s: 0, gx: 0, gz: 0, ux: 0, uz: 0 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Interpolação nos dois triângulos da célula, divididos pela diagonal (i, j)-(i+1, j+1). */
function triangle(G, fx, fz) {
  const n = G.n, v = G.v;
  const j = Math.min(Math.floor(fx), n - 2), i = Math.min(Math.floor(fz), n - 2);
  const tx = fx - j, tz = fz - i, o = i * n + j;
  const a = v[o], b = v[o + 1], c = v[o + n], d = v[o + n + 1];
  return tx >= tz ? a + (b - a) * tx + (d - b) * tz : a + (c - a) * tz + (d - c) * tx;
}

/** Diferenças centradas no vértice (i, j) (de um lado só na borda), em unidades da grade x 2 passos. */
function dx(G, i, j) {
  const n = G.n, o = i * n;
  return j <= 0 ? 2 * (G.v[o + 1] - G.v[o]) : j >= n - 1 ? 2 * (G.v[o + n - 1] - G.v[o + n - 2]) : G.v[o + j + 1] - G.v[o + j - 1];
}

function dz(G, i, j) {
  const n = G.n, v = G.v;
  return i <= 0 ? 2 * (v[n + j] - v[j]) : i >= n - 1 ? 2 * (v[i * n + j] - v[(i - 1) * n + j]) : v[(i + 1) * n + j] - v[(i - 1) * n + j];
}
