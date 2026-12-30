import { BufferGeometry, BufferAttribute, Mesh } from 'three';
import { finish } from '../../../core/streaming/Pacer.js';

/** Vetor de números que cresce sozinho (sem os 8 bytes por número dos arrays comuns). */
export class Grow {
  constructor(Type, n = 1024) {
    this.Type = Type;
    this.a = new Type(n);
    this.n = 0;
  }

  reserve(k) {
    if (this.n + k <= this.a.length) return;
    const b = new this.Type(Math.max(this.a.length * 2, this.n + k));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }

  done() {
    return this.a.slice(0, this.n);
  }
}

/**
 * Acumula malhas indexadas por região (chunk) e por material, e cria as malhas no fim.
 * Cada vértice tem posição, normal (8 bits), UV e, se o balde foi criado com cor, cor (8 bits).
 * Assim as calçadas, meios-fios e marcações de uma cidade inteira (centenas de milhares de vértices)
 * cabem em poucas dezenas de MB e cada região vira poucas chamadas de desenho.
 *
 * Mapa com relevo (terrain ativo): os vértices são gravados na altura LOCAL (asfalto a ROAD_Y, calçada acima dele,
 * como no mapa plano) e, em build(), cada balde é "drapeado" sobre o terreno: os triângulos são divididos onde o
 * terreno se afasta mais de DRAPE_TOL de uma reta entre dois vértices (pontos médios compartilhados entre vizinhos:
 * sem frestas), cada vértice sobe a altura do terreno ali e as normais para cima viram a normal do terreno.
 * Baldes "absolutos" (at(..., abs = true): pisos dos lotes, que ficam numa cota própria) não são drapeados; na hora de
 * criar as malhas eles se juntam aos do mesmo material (mesma chamada de desenho).
 */
// a física usa a altura exata do terreno: a tolerância é o quanto um pneu pode parecer afundado ou flutuando no asfalto.
// No máximo 5x os vértices originais por balde
const DRAPE_TOL = 0.008, DRAPE_MIN = 2, DRAPE_STEP = 2, DRAPE_GROWTH = 5;
const ABS = '|abs';   // sufixo da chave interna dos baldes absolutos

const DRAPE_SLICE = 128;          // triângulos entre uma parada e outra (~0,1 ms)

export class MeshBuckets {
  /**
   * @param chunks   ChunkGrid do mapa
   * @param terrain  TerrainField (opcional): com relevo, os pisos acompanham o terreno
   */
  constructor(chunks, terrain = null) {
    this.chunks = chunks;
    this.terrain = terrain && terrain.active ? terrain : null;
    this.buckets = new Map();     // chunk -> Map(chave -> balde)
    this.pending = [];            // regiões montadas depois (build com `now`, buildPending)
    this.current = null;          // região que está sendo montada aos poucos: { chunk, steps }
  }

  /** Balde do material `key` na região do ponto (x, z); abs: alturas absolutas (não drapeia sobre o terreno). */
  at(x, z, key, colored = false, abs = false) {
    return this.of(this.chunks.at(x, z), key, colored, abs);
  }

  of(chunk, key, colored = false, abs = false) {
    let m = this.buckets.get(chunk);
    if (!m) this.buckets.set(chunk, m = new Map());
    const id = abs ? key + ABS : key;
    let b = m.get(id);
    if (!b) {
      b = { chunk, key, abs, p: new Grow(Float32Array), nrm: new Grow(Int8Array), uv: new Grow(Float32Array), c: colored ? new Grow(Uint8Array) : null, i: new Grow(Uint32Array), count: 0, cap: 0 };
      m.set(id, b);
    }
    return b;
  }

  /** Acrescenta um vértice e devolve o índice dele no balde. */
  static vertex(b, x, y, z, nx, ny, nz, u, v, r = 255, g = 255, bl = 255) {
    // uma checagem de espaço por vértice (todos os vetores do balde crescem juntos, pela contagem de vértices)
    if (b.count >= b.cap) MeshBuckets.#grow(b);
    const p = b.p.a, n = b.nrm.a, t = b.uv.a;
    p[b.p.n++] = x, p[b.p.n++] = y, p[b.p.n++] = z;
    n[b.nrm.n++] = Math.round(nx * 127), n[b.nrm.n++] = Math.round(ny * 127), n[b.nrm.n++] = Math.round(nz * 127);
    t[b.uv.n++] = u, t[b.uv.n++] = v;
    if (b.c) {
      const c = b.c.a;
      c[b.c.n++] = r, c[b.c.n++] = g, c[b.c.n++] = bl;
    }
    return b.count++;
  }

  static #grow(b) {
    const cap = Math.max(512, b.count * 2), more = cap - b.count;
    b.p.reserve(more * 3), b.nrm.reserve(more * 3), b.uv.reserve(more * 2);
    if (b.c) b.c.reserve(more * 3);
    b.cap = cap;
  }

  /** Quadrilátero a-b-c-d (em ordem ao redor) com a face da frente para quem vê a-b-c no sentido anti-horário. */
  static quad(b, a, c1, c2, d) {
    if (b.i.n + 6 > b.i.a.length) b.i.reserve(6);
    const I = b.i.a;
    I[b.i.n++] = a, I[b.i.n++] = c1, I[b.i.n++] = c2;
    I[b.i.n++] = a, I[b.i.n++] = c2, I[b.i.n++] = d;
  }

  static tri(b, a, c1, c2) {
    if (b.i.n + 3 > b.i.a.length) b.i.reserve(3);
    const I = b.i.a;
    I[b.i.n++] = a, I[b.i.n++] = c1, I[b.i.n++] = c2;
  }

  /**
   * Cria as malhas. `materials[chave]` é o material; `options[chave]`: { detail: some no LOD distante,
   * shadow: recebe sombra (padrão true), order: renderOrder }.
   */
  build(materials, options, groups, now) {
    return finish(this.buildSteps(materials, options, groups, now));
  }

  /** O mesmo, em etapas. */
  *buildSteps(materials, options = {}, groups = {}, now = null) {
    const groupOf = {};
    for (const [name, { layerOf }] of Object.entries(groups)) for (const k in layerOf) groupOf[k] = name;
    this.args = { materials, options, groups, groupOf };
    const meshes = [];
    // now(chunk) false: a região fica para depois (buildPending) — com relevo, drapear a cidade inteira é caro
    for (const [chunk, m] of this.buckets) {
      if (now && !now(chunk)) { this.pending.push(chunk); continue; }
      meshes.push(...(yield* this.#chunkSteps(chunk, m)));
      this.buckets.delete(chunk);
    }
    return meshes;
  }

  /** Falta montar alguma região a menos de `near` m de (x, z)? */
  missing(x, z, near = 450) {
    const close = c => Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ)) <= near;
    return (!!this.current && close(this.current.chunk)) || this.pending.some(close);
  }

  /**
   * Monta as regiões que ficaram para depois: todas as que estão a até `nearDistance` m de (x, z) agora mesmo (o
   * chão em volta do jogador nunca falta), e mais as mais próximas enquanto couberem em `budgetMs`: uma região densa
   * leva até ~35 ms, então ela é montada em fatias, continuando no quadro seguinte. Devolve quantas ainda faltam.
   * tight: o jogo está apertado; se o que falta ainda está longe, a fatia deste quadro é menor.
   */
  buildPending(x, z, budgetMs = 4, nearDistance = 450, tight = false) {
    if (!this.pending.length && !this.current) return 0;
    const dist = c => Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ));
    this.pending.sort((a, b) => dist(a) - dist(b));
    if (tight && this.pending.length && !this.missing(x, z, nearDistance * 2)) budgetMs /= 3;
    const t0 = performance.now();
    const spent = () => performance.now() - t0 >= budgetMs;
    while (this.current || this.pending.length) {
      const urgent = !!this.pending.length && dist(this.pending[0]) <= nearDistance;
      if (!urgent && spent()) break;
      if (!this.current) {
        const chunk = this.pending.shift();
        this.current = { chunk, steps: this.#chunkSteps(chunk, this.buckets.get(chunk)) };
        this.buckets.delete(chunk);
      }
      const { chunk, steps } = this.current, whole = urgent || dist(chunk) <= nearDistance;
      let step = steps.next();
      while (!step.done && (whole || !spent())) step = steps.next();
      if (!step.done) break;            // acabou o tempo deste quadro: continua desta fatia no próximo
      this.current = null;
      for (const mesh of step.value) {
        // o cenário estático já foi congelado (freezeStatic): a malha nova calcula a matriz uma vez e fica parada
        mesh.updateMatrixWorld(true);
        mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
        if (chunk.near === false && chunk.detail.includes(mesh)) mesh.visible = false;   // LOD distante
      }
    }
    return this.pending.length + (this.current ? 1 : 0);
  }

  /**
   * Malhas de uma região: drapeia os baldes (relevo) e cria uma malha por grupo de materiais e por chave. É um
   * gerador: cada yield é um ponto em que a montagem pode parar e continuar no quadro seguinte. As malhas só entram
   * na cena no fim, todas juntas (a região não aparece pela metade).
   */
  *#chunkSteps(chunk, m) {
    const { materials, options, groups, groupOf } = this.args, meshes = [];
    if (this.terrain) for (const b of m.values()) if (b.i.n && !b.abs) yield* MeshBuckets.drapeSteps(b, this.terrain);
    // chaves de um grupo (mesmo material em camadas) viram uma malha só; os baldes absolutos entram com os outros
    const merged = {};
    for (const b of m.values()) if (b.i.n && groupOf[b.key]) (merged[groupOf[b.key]] ||= []).push([b.key, b]);
    // fora dos grupos, o balde absoluto de uma chave se junta ao normal dela
    const plain = new Map();
    for (const b of m.values()) if (b.i.n && !groupOf[b.key]) plain.has(b.key) ? plain.get(b.key).push(b) : plain.set(b.key, [b]);
    for (const [name, parts] of Object.entries(merged)) {
      const mesh = new Mesh(MeshBuckets.#merge(parts, groups[name].layerOf), groups[name].material);
      mesh.name = 'chao_' + name;
      mesh.receiveShadow = true;
      meshes.push(mesh);
      yield;
    }
    for (const [key, list] of plain) {
      const b = list.length === 1 ? list[0] : MeshBuckets.#concat(list);
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(b.p.done(), 3));
      g.setAttribute('normal', new BufferAttribute(b.nrm.done(), 3, true));
      g.setAttribute('uv', new BufferAttribute(b.uv.done(), 2));
      if (b.c) g.setAttribute('color', new BufferAttribute(b.c.done(), 3, true));
      const idx = b.i.done();
      g.setIndex(new BufferAttribute(b.count > 65535 ? idx : Uint16Array.from(idx), 1));
      g.computeBoundingSphere();
      const mesh = new Mesh(g, materials[key]);
      mesh.name = 'chao_' + key;
      const o = options[key] || {};
      mesh.receiveShadow = o.shadow !== false;
      if (o.order !== undefined) mesh.renderOrder = o.order;
      if (o.detail) chunk.detail.push(mesh);
      meshes.push(mesh);
      yield;
    }
    for (const mesh of meshes) chunk.group.add(mesh);
    return meshes;
  }

  /**
   * Põe o balde sobre o terreno (ver o comentário da classe): divide os triângulos pela aresta mais longa que se
   * afasta do terreno, soma a altura do terreno a cada vértice e inclina as normais que apontam para cima.
   */
  static drape(b, terrain) {
    finish(MeshBuckets.drapeSteps(b, terrain));
  }

  /** O mesmo, em fatias (gerador): para a cada DRAPE_SLICE triângulos. */
  static *drapeSteps(b, terrain) {
    let base = new Float64Array(Math.max(1024, b.count * 2));
    for (let v = 0, p = b.p.a; v < b.count; v++) base[v] = terrain.heightAt(p[v * 3], p[v * 3 + 2]);
    const len = (a, c) => { const p = b.p.a, x = p[c * 3] - p[a * 3], z = p[c * 3 + 2] - p[a * 3 + 2]; return Math.sqrt(x * x + z * z); };
    // a aresta se afasta do terreno? (a cada DRAPE_STEP, mais que DRAPE_TOL da reta entre as alturas das pontas;
    // só depende das pontas: os dois triângulos que a dividem decidem igual)
    const fails = (a, c, L) => {
      if (L < DRAPE_MIN) return false;
      const p = b.p.a, ax = p[a * 3], az = p[a * 3 + 2], dx = p[c * 3] - ax, dz = p[c * 3 + 2] - az;
      const n = Math.ceil(L / DRAPE_STEP), ha = base[a], dh = base[c] - ha;
      for (let k = 1; k < n; k++) {
        const t = k / n;
        if (Math.abs(terrain.heightAt(ax + dx * t, az + dz * t) - ha - dh * t) > DRAPE_TOL) return true;
      }
      return false;
    };
    // ponto médio compartilhado; numa aresta que se afasta do terreno ele vai ao terreno, numa que não se afasta fica
    // na reta entre as pontas (o vizinho que não a dividiu continua encostado nela: sem fresta)
    const mids = new Map();
    const mid = (a, c, onTerrain) => {
      const key = a < c ? a * 67108864 + c : c * 67108864 + a;
      let m = mids.get(key);
      if (m !== undefined) return m;
      const p = b.p.a, n = b.nrm.a, t = b.uv.a, col = b.c?.a;
      const avg = (arr, w, s) => (arr[a * w + s] + arr[c * w + s]) / 2;
      m = MeshBuckets.vertex(b, avg(p, 3, 0), avg(p, 3, 1), avg(p, 3, 2), avg(n, 3, 0) / 127, avg(n, 3, 1) / 127, avg(n, 3, 2) / 127,
        avg(t, 2, 0), avg(t, 2, 1), col ? avg(col, 3, 0) : 255, col ? avg(col, 3, 1) : 255, col ? avg(col, 3, 2) : 255);
      if (m >= base.length) { const nb = new Float64Array(base.length * 2); nb.set(base); base = nb; }
      base[m] = onTerrain ? terrain.heightAt(b.p.a[m * 3], b.p.a[m * 3 + 2]) : (base[a] + base[c]) / 2;
      mids.set(key, m);
      return m;
    };
    const limit = b.count * DRAPE_GROWTH + 4096;
    const src = b.i.a.slice(0, b.i.n), stack = [];
    // cada triângulo leva o que já se sabe das arestas dele: a medida e se ela se afasta do terreno (-1: ainda não se sabe)
    for (let t = src.length - 3; t >= 0; t -= 3) stack.push(src[t], src[t + 1], src[t + 2], -1, -1, -1, 0, 0, 0);
    b.i = new Grow(Uint32Array, src.length + 1024);
    // bissecção pela aresta mais longa (Rivara) enquanto alguma aresta se afasta do terreno: triângulos bem formados
    let slice = 0;
    while (stack.length) {
      if (++slice === DRAPE_SLICE) { slice = 0; yield; }
      let f2 = stack.pop(), f1 = stack.pop(), f0 = stack.pop(), l2 = stack.pop(), l1 = stack.pop(), l0 = stack.pop();
      const c2 = stack.pop(), c1 = stack.pop(), a = stack.pop();
      if (l0 < 0) l0 = len(a, c1), f0 = fails(a, c1, l0);
      if (l1 < 0) l1 = len(c1, c2), f1 = fails(c1, c2, l1);
      if (l2 < 0) l2 = len(c2, a), f2 = fails(c2, a, l2);
      if ((!f0 && !f1 && !f2) || b.count > limit) { MeshBuckets.tri(b, a, c1, c2); continue; }
      if (l0 >= l1 && l0 >= l2) { const m = mid(a, c1, f0); stack.push(a, m, c2, -1, -1, l2, 0, 0, f2, m, c1, c2, -1, l1, -1, 0, f1, 0); }
      else if (l1 >= l2) { const m = mid(c1, c2, f1); stack.push(a, c1, m, l0, -1, -1, f0, 0, 0, a, m, c2, -1, -1, l2, 0, 0, f2); }
      else { const m = mid(c2, a, f2); stack.push(a, c1, m, l0, -1, -1, f0, 0, 0, m, c1, c2, -1, l1, -1, 0, f1, 0); }
    }
    if (b.count > limit) console.warn(`relevo: o piso ${b.key} parou de ser dividido (${b.count} vértices)`);
    yield;
    const p = b.p.a, n = b.nrm.a, out = { x: 0, y: 1, z: 0, gx: 0, gz: 0 };
    for (let v = 0; v < b.count; v++) {
      p[v * 3 + 1] += base[v];
      if (n[v * 3 + 1] > 114) {           // face para cima (piso, pintura): normal do terreno
        terrain.normalAt(p[v * 3], p[v * 3 + 2], out);
        n[v * 3] = Math.round(out.x * 127), n[v * 3 + 1] = Math.round(out.y * 127), n[v * 3 + 2] = Math.round(out.z * 127);
      }
    }
  }

  /** Junta baldes da mesma chave (o normal e o absoluto) num só. */
  static #concat(list) {
    const out = { key: list[0].key, p: new Grow(Float32Array), nrm: new Grow(Int8Array), uv: new Grow(Float32Array), c: list[0].c ? new Grow(Uint8Array) : null, i: new Grow(Uint32Array), count: 0 };
    for (const b of list) {
      const v0 = out.count;
      for (const [k, w] of [['p', 3], ['nrm', 3], ['uv', 2], ['c', 3]]) {
        if (!out[k]) continue;
        out[k].reserve(b.count * w), out[k].a.set(b[k] ? b[k].a.subarray(0, b.count * w) : new Uint8Array(b.count * w).fill(255), out[k].n), out[k].n += b.count * w;
      }
      out.i.reserve(b.i.n);
      for (let k = 0; k < b.i.n; k++) out.i.a[out.i.n++] = b.i.a[k] + v0;
      out.count += b.count;
    }
    return out;
  }

  /** Concatena baldes de chaves diferentes; cada vértice leva a camada da sua chave (aLayer) e cor (branca se não tinha). */
  static #merge(parts, layerOf) {
    let nv = 0, ni = 0;
    for (const [, b] of parts) nv += b.count, ni += b.i.n;
    const P = new Float32Array(nv * 3), Nr = new Int8Array(nv * 3), U = new Float32Array(nv * 2), C = new Uint8Array(nv * 3).fill(255);
    const L = new Uint8Array(nv), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let v = 0, i = 0;
    for (const [key, b] of parts) {
      P.set(b.p.a.subarray(0, b.count * 3), v * 3), Nr.set(b.nrm.a.subarray(0, b.count * 3), v * 3), U.set(b.uv.a.subarray(0, b.count * 2), v * 2);
      if (b.c) C.set(b.c.a.subarray(0, b.count * 3), v * 3);
      L.fill(layerOf[key], v, v + b.count);
      const src = b.i.a;
      for (let k = 0; k < b.i.n; k++) I[i++] = src[k] + v;
      v += b.count;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(P, 3));
    g.setAttribute('normal', new BufferAttribute(Nr, 3, true));
    g.setAttribute('uvL', new BufferAttribute(U, 2));
    g.setAttribute('color', new BufferAttribute(C, 3, true));
    g.setAttribute('aLayer', new BufferAttribute(L, 1));
    g.setIndex(new BufferAttribute(I, 1));
    g.computeBoundingSphere();
    return g;
  }
}
