import { BufferGeometry, BufferAttribute, Mesh } from 'three';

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
 */
export class MeshBuckets {
  constructor(chunks) {
    this.chunks = chunks;
    this.buckets = new Map();     // chunk -> Map(chave -> balde)
  }

  /** Balde do material `key` na região do ponto (x, z). */
  at(x, z, key, colored = false) {
    return this.of(this.chunks.at(x, z), key, colored);
  }

  of(chunk, key, colored = false) {
    let m = this.buckets.get(chunk);
    if (!m) this.buckets.set(chunk, m = new Map());
    let b = m.get(key);
    if (!b) {
      b = { chunk, key, p: new Grow(Float32Array), nrm: new Grow(Int8Array), uv: new Grow(Float32Array), c: colored ? new Grow(Uint8Array) : null, i: new Grow(Uint32Array), count: 0, cap: 0 };
      m.set(key, b);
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
  build(materials, options = {}, groups = {}) {
    const meshes = [];
    const groupOf = {};
    for (const [name, { layerOf }] of Object.entries(groups)) for (const k in layerOf) groupOf[k] = name;
    for (const [chunk, m] of this.buckets) {
      // chaves de um grupo (mesmo material em camadas) viram uma malha só
      const merged = {};
      for (const [key, b] of m) if (b.i.n && groupOf[key]) (merged[groupOf[key]] ||= []).push([key, b]);
      for (const [name, parts] of Object.entries(merged)) {
        const mesh = new Mesh(MeshBuckets.#merge(parts, groups[name].layerOf), groups[name].material);
        mesh.name = 'chao_' + name;
        mesh.receiveShadow = true;
        chunk.group.add(mesh);
        meshes.push(mesh);
      }
      for (const [key, b] of m) {
        if (!b.i.n || groupOf[key]) continue;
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
        chunk.group.add(mesh);
        if (o.detail) chunk.detail.push(mesh);
        meshes.push(mesh);
      }
    }
    this.buckets.clear();
    return meshes;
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
