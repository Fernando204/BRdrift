import { CPU_CANVAS } from '../../textures.js';
import {
  BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, PlaneGeometry, BufferGeometry, Float32BufferAttribute,
  InstancedMesh, InstancedBufferAttribute, MeshStandardMaterial, LineSegments, LineBasicMaterial, Matrix4, Quaternion, Vector3, Euler,
  CanvasTexture, SRGBColorSpace, ClampToEdgeWrapping,
} from 'three';
import { Grow } from './MeshBuckets.js';
import { finish } from '../../../core/streaming/Pacer.js';
import { rng, createLightPoolMaterial } from './cityMaterials.js';
import { leafTint } from '../../flora.js';

// espécies (tools/urbanismo.py)
const REDONDA = 0, IPE_AMARELO = 1, IPE_ROSA = 2, PALMEIRA = 3, PINHEIRO = 4, ARBUSTO = 5, COQUEIRO = 6, SIBIPIRUNA = 7, IPE_ROXO = 8;
const CANTEIRO = 16;
// mobiliário
const POSTE = 0, SEMAFORO = 1, PARE = 2, PLACA = 3, PONTO_ONIBUS = 4, BANCO = 5, LIXEIRA = 6, ARMARIO = 7, HIDRANTE = 8, ORELHAO = 9, BANCA = 10, CORETO = 11, CHAFARIZ = 12;
const SIGNAL_CYCLE = 24;   // s: ciclo dos semáforos (verde 10 s, amarelo 3 s, vermelho 11 s, grupos alternados)
const SIGNAL_GREEN = 10;
const SIGNAL_YELLOW = 3;
const SIGNAL_GROUP_OFFSET = SIGNAL_GREEN + SIGNAL_YELLOW;

export function signalPhaseAt(time, group) {
  const phase = ((time / 1000 + (group > 0.5 ? SIGNAL_GROUP_OFFSET : 0)) % SIGNAL_CYCLE + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  return phase < SIGNAL_GREEN ? 'green' : phase < SIGNAL_GREEN + SIGNAL_YELLOW ? 'yellow' : 'red';
}

export function associateTrafficSignal(network, x, z, h, group) {
  const projected = network?.project(x, z);
  const road = projected && network.roads[projected.e];
  const edge = projected && network.edges[projected.e];
  if (!projected || !road || !edge || projected.d > (network.halfWidths[road.c] || 2) + 6) return null;
  const node = projected.pos <= edge.L * 0.5 ? edge.a : edge.b;
  return { x, z, h, group, edge: projected.e, node, direction: node === edge.b ? 1 : -1 };
}

/**
 * Árvores urbanas (espécies brasileiras: ipês floridos, sibipirunas, palmeiras-imperiais, coqueiros...) e
 * mobiliário urbano (postes com fiação, semáforos, placas, pontos de ônibus, bancos, lixeiras, armários,
 * hidrantes, orelhões, bancas, coreto e chafariz), todos instanciados por região do mapa. Cada objeto é um
 * "molde" com cores por vértice (uma malha por tipo e região). À noite: lâmpadas acesas e poças de luz
 * no chão (desenho aditivo, sem luzes de verdade). Os semáforos seguem um ciclo no shader.
 */
export class StreetFurniture {
  /**
   * @param map    CityMap (chunks, obstáculos)
   * @param ground (x, z) => altura do piso
   */
  constructor(map, ground, skip = () => false) {
    this.map = map;
    this.ground = ground;
    this.skip = skip;
    this.night = { value: 0 };
    this.time = { value: 0 };
    this.signals = [];
    const vc = createMoldMaterial(this.night);
    this.kinds = {
      // nome: [geometria, material, detalhe (some longe), projeta sombra, tintável]
      pit: [pitGeo(), vc, true, false],
      pole: [streetPole(), vc, false, true],
      lantern: [plazaLamp(), vc, true, true],
      signal: [signalPole(), vc, true, true],        // semáforos: some no LOD distante (1-2 px a 300 m)
      signPost: [signPost(), vc, true, false],
      shelter: [busShelter(), vc, true, true],
      bench: [bench(), vc, true, false],
      bin: [bin(), vc, true, false],
      cabinet: [cabinet(), vc, true, false],
      hydrant: [hydrant(), vc, true, false],
      phone: [phoneBooth(), vc, true, false],
      kiosk: [kiosk(), vc, true, true],
      bandstand: [bandstand(), vc, false, true],
      fountain: [fountain(), vc, false, true],
      lights: [signalLenses(), createSignalMaterial(this.time, this.night), true, false],
      plate: [signPlate(), createSignPlateMaterial(), true, false],
      pool: [poolGeo(), createLightPoolMaterial(), false, false],
    };
    this.perChunk = new Map();
    this.wires = new Map();   // chunk -> Grow (pares de pontos)
    this.pools = [];
    this.count = 0;
    this.dropped = 0;   // postes descartados por estarem no asfalto
    this.moved = 0;     // postes levados do asfalto para a calçada
  }

  #list(x, z, kind) {
    const chunk = this.map.chunks.at(x, z);
    let m = this.perChunk.get(chunk);
    if (!m) this.perChunk.set(chunk, m = {});
    return m[kind] || (m[kind] = { m: new Grow(Float32Array, 256), c: new Grow(Float32Array, 64), f: new Grow(Float32Array, 64) });
  }

  /** (x, z) se já está fora do asfalto; senão o ponto da calçada logo atrás da guia mais próxima (ou null). */
  #toSidewalk(x, z) {
    const curbs = this.map.curbs, q = this.#q;
    if (!curbs || curbs.query(x, z, q).zone !== 1) return [x, z];
    if (q.off < -3) return null;                     // longe da guia: está no meio da pista
    const d = -q.off + 0.45, nx = x + q.nx * d, nz = z + q.nz * d;
    if (curbs.query(nx, nz, q).zone !== 2) return null;
    this.moved++;
    return [nx, nz];
  }

  #q = {};

  /** Instância com rumo h (o +z local olha para (sin h, cos h)), escala (sx, sy, sz) e base em y. */
  put(kind, x, y, z, h, sx, sy, sz, color = 0xffffff, f0 = 0, f1 = 0) {
    const L = this.#list(x, z, kind), c = Math.cos(h), s = Math.sin(h);
    L.m.reserve(16), L.c.reserve(3), L.f.reserve(4);
    const m = L.m.a;
    let n = L.m.n;
    // rotação em y por h: x local -> (cos h, 0, -sin h); z local -> (sin h, 0, cos h)
    m[n++] = sx * c, m[n++] = 0, m[n++] = -sx * s, m[n++] = 0;
    m[n++] = 0, m[n++] = sy, m[n++] = 0, m[n++] = 0;
    m[n++] = sz * s, m[n++] = 0, m[n++] = sz * c, m[n++] = 0;
    m[n++] = x, m[n++] = y, m[n++] = z, m[n++] = 1;
    L.m.n = n;
    const col = L.c.a;
    col[L.c.n++] = ((color >> 16) & 255) / 255, col[L.c.n++] = ((color >> 8) & 255) / 255, col[L.c.n++] = (color & 255) / 255;
    const f = L.f.a;
    f[L.f.n++] = f0, f[L.f.n++] = f1, f[L.f.n++] = 0, f[L.f.n++] = 0;
    this.count++;
  }

  /** Poste de rua em cima de uma mureta de viaduto; a poça de luz acompanha a inclinação (gx, gz) do tabuleiro. */
  deckLamp(x, y, z, h, pool, gx, gz) {
    this.put('pole', x, y, z, h, 1, 1, 1);
    this.map.lamps?.add(x + Math.sin(h) * 2.15, y + 7.5, z + Math.cos(h) * 2.15, 25);
    const size = pool.size * 1.55;
    this.put('pool', pool.x, pool.y + 0.03, pool.z, 0, size, 1, size);
    const L = this.#list(pool.x, pool.z, 'pool').m, n = L.n - 16;
    L.a[n + 1] = size * gx, L.a[n + 9] = size * gz;
  }

  // ---------------------------------------------------------------- árvores
  /** arvores_urbanas: [x, z, escala*100, espécie | 16 (canteiro na calçada)] */
  plantTrees(T, seed) { finish(this.treeSteps(T, seed)); }

  /** O mesmo, em etapas (como os outros *Steps daqui). */
  *treeSteps(T, seed = 5) {
    const r = rng(seed);
    for (let k = 0; k < T.length; k += 4) {
      if (!(k & 127)) yield;
      const x = T[k] / 10, z = T[k + 1] / 10, s = T[k + 2] / 100, sp = T[k + 3] & 15, pit = T[k + 3] & CANTEIRO;
      const h = r() * Math.PI * 2;
      if (this.skip(x, z, 2)) continue;
      const y = this.ground(x, z);
      if (pit) this.put('pit', x, y + 0.004, z, h, 1, 1, 1);
      this.tree(sp, x, y, z, s, h, r);
      this.map.addCircle([x, z, sp === ARBUSTO ? 0.5 : 0.35 * s + 0.1]);
    }
  }

  /** Uma árvore da espécie sp na base (x, y, z), no conjunto do mapa (flora.js). */
  tree(sp, x, y, z, s, h, r) {
    const F = this.map.flora, group = this.map.chunks.at(x, z).group, green = leafTint(r(), r()), k = s * 1.1, tall = k * (0.92 + r() * 0.24);
    switch (sp) {
      case PALMEIRA: return F.add('royal', x, y, z, 0.95 * s, h, green, 0.85 + r() * 0.35 * s, group);
      case COQUEIRO: return F.add('palm', x, y, z, 1.05 * s, h, green, 1 + r() * 0.4 * s, group);
      case PINHEIRO: return F.add('pine', x, y, z, k, h, green, tall, group);
      case ARBUSTO: return F.add('bush', x, y, z, 1.05 * s, h, green, 0.95 * s, group);
      case SIBIPIRUNA: return F.add('wide', x, y, z, k, h, r() < 0.3 ? [1.25, 1.12, 0.6] : green, tall, group);
      case IPE_AMARELO: case IPE_ROSA: case IPE_ROXO: {   // ipês floridos
        const v = 0.82 + r() * 0.22, c = sp === IPE_AMARELO ? [1.0, 0.66, 0.07] : sp === IPE_ROSA ? [0.92, 0.4, 0.56] : [0.56, 0.3, 0.7];
        return F.add('bloom', x, y, z, k, h, c.map(q => q * v), tall, group);
      }
      default: return F.add(r() < 0.6 ? 'tree' : 'tall', x, y, z, k, h, green, tall, group);
    }
  }

  // ---------------------------------------------------------------- mobiliário
  /** mobiliario: [tipo, x, z, ângulo*10 (rumo para onde a peça olha), variação] */
  place(M) { finish(this.placeSteps(M)); }

  *placeSteps(M) {
    const chains = new Map();   // cadeia de postes -> pontos de amarração da fiação
    for (let k = 0; k < M.length; k += 5) {
      if (!(k % 160)) yield;
      const t = M[k], h = M[k + 3] / 10 * Math.PI / 180, v = M[k + 4];
      let x = M[k + 1] / 10, z = M[k + 2] / 10;
      // poste de semáforo ou placa nunca no asfalto: se o ponto do gerador (grade de 0,5 m) cair do lado da
      // pista do meio-fio, vai para a calçada pela normal da guia; sem calçada ali, o poste sai
      if (t === SEMAFORO || t === PARE || t === PLACA) {
        const p = this.#toSidewalk(x, z);
        if (!p) { this.dropped++; continue; }
        x = p[0], z = p[1];
      }
      if (this.skip(x, z, t >= CORETO ? 5 : 1)) continue;
      const y = this.ground(x, z);
      switch (t) {
        case POSTE: {
          if (v === 0) {   // poste ornamental de praça
            this.put('lantern', x, y, z, h, 1, 1, 1);   // a lanterna (acesa à noite) faz parte do molde
            this.pools.push([x, z, y, 7]);
            this.map.lamps?.add(x, y + 3.6, z, 13);
            this.map.addCircle([x, z, 0.15]);
            break;
          }
          // a luminária (acesa à noite) faz parte do molde, na ponta do braço (2,15 m para a rua, a 7,55 m)
          this.put('pole', x, y, z, h, 1, 1, 1);
          const lx = x + Math.sin(h) * 2.15, lz = z + Math.cos(h) * 2.15;
          this.pools.push([lx + Math.sin(h) * 1.2, lz + Math.cos(h) * 1.2, y, 13]);
          this.map.lamps?.add(lx, y + 7.5, lz, 25);
          this.map.addCircle([x, z, 0.2]);
          const list = chains.get(v);
          list ? list.push([x, y, z, h]) : chains.set(v, [[x, y, z, h]]);
          break;
        }
        case SEMAFORO: {
          this.put('signal', x, y, z, h, 1, 1, 1);
          const signal = associateTrafficSignal(this.map.network, x, z, h, v);
          if (signal) this.signals.push(signal);
          // grupo 0/1 (fases alternadas): focos na ponta do braço e no poste
          const ax = x - Math.cos(h) * 3.6, az = z + Math.sin(h) * 3.6;
          this.put('lights', ax, y + 5.0, az, h, 1, 1, 1, 0xffffff, v);
          this.put('lights', x, y + 2.6, z, h, 1, 1, 1, 0xffffff, v);
          this.map.addCircle([x, z, 0.18]);
          break;
        }
        case PARE:
          this.put('signPost', x, y, z, h, 1, 1, 1);
          this.put('plate', x, y + 2.15, z, h, 0.75, 0.75, 1, 0xffffff, 0);
          this.map.addCircle([x, z, 0.08]);
          break;
        case PLACA:
          this.put('signPost', x, y, z, h, 1, 1, 1);
          this.put('plate', x, y + 2.15, z, h, 0.7, 0.7, 1, 0xffffff, [1, 2, 3, 4, 5, 6][v] ?? 1);
          this.map.addCircle([x, z, 0.08]);
          break;
        case PONTO_ONIBUS:
          this.put('shelter', x, y, z, h, 1, 1, 1);
          this.map.addObstacle([x - Math.sin(h) * 0.7, z - Math.cos(h) * 0.7, Math.cos(h), -Math.sin(h), 1.9, 0.15]);
          break;
        case BANCO:
          this.put('bench', x, y, z, h, 1, 1, 1);
          break;
        case LIXEIRA:
          this.put('bin', x, y, z, h, 1, 1, 1, [0xff8a1f, 0x2e7d32, 0x1565c0][(Math.abs(x * 7 + z * 3) | 0) % 3]);
          break;
        case ARMARIO:
          this.put('cabinet', x, y, z, h, 1, 1, 1);
          this.map.addObstacle([x, z, Math.cos(h), -Math.sin(h), 0.45, 0.25]);
          break;
        case HIDRANTE:
          this.put('hydrant', x, y, z, h, 1, 1, 1);
          break;
        case ORELHAO:
          this.put('phone', x, y, z, h, 1, 1, 1);
          this.map.addCircle([x, z, 0.12]);
          break;
        case BANCA:
          this.put('kiosk', x, y, z, h, 1, 1, 1);
          this.map.addObstacle([x, z, Math.cos(h), -Math.sin(h), 1.6, 1.25]);
          break;
        case CORETO:
          this.put('bandstand', x, y, z, h, 1, 1, 1);
          this.map.addCircle([x, z, 4.3]);
          for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; this.pools.push([x + Math.cos(a) * 5, z + Math.sin(a) * 5, y, 6]); }
          break;
        case CHAFARIZ:
          this.put('fountain', x, y, z, h, 1, 1, 1);
          this.map.addCircle([x, z, 3.1]);
          break;
      }
    }
    // fiação entre postes vizinhos da mesma cadeia (três cabos com barriga)
    for (const list of chains.values()) {
      yield;
      for (let i = 0; i + 1 < list.length; i++) {
        const [x0, y0, z0, h0] = list[i], [x1, y1, z1, h1] = list[i + 1];
        const span = Math.hypot(x1 - x0, z1 - z0);
        if (span > 55 || span < 4) continue;
        for (const [side, hy] of [[-0.75, 8.75], [0.75, 8.75], [0, 6.9]]) {
          const ax = x0 + Math.cos(h0) * side, az = z0 - Math.sin(h0) * side, bx = x1 + Math.cos(h1) * side, bz = z1 - Math.sin(h1) * side;
          const sag = 0.25 + span * 0.012, S = 6;
          const W = this.#wires((x0 + x1) / 2, (z0 + z1) / 2);
          W.reserve(S * 6);
          for (let s = 0; s < S; s++) {
            for (const t of [s / S, (s + 1) / S]) {
              W.a[W.n++] = ax + (bx - ax) * t;
              W.a[W.n++] = y0 + hy + (y1 - y0) * t - sag * 4 * t * (1 - t);
              W.a[W.n++] = az + (bz - az) * t;
            }
          }
        }
      }
    }
    // poças de luz (só aparecem à noite)
    for (const [x, z, y, size] of this.pools) this.put('pool', x, y + 0.02, z, 0, size * 1.55, 1, size * 1.55);
  }

  #wires(x, z) {
    const chunk = this.map.chunks.at(x, z);
    let W = this.wires.get(chunk);
    if (!W) this.wires.set(chunk, W = new Grow(Float32Array, 1024));
    return W;
  }

  /** Malhas por região; devolve os dados de sombra para ShadowCasters. */
  createMeshes() { return finish(this.meshSteps()); }

  *meshSteps() {
    const shadow = {}, shadowMat = new MeshStandardMaterial();
    this.poolMeshes = [];
    for (const [chunk, lists] of this.perChunk) {
      yield;
      for (const [name, L] of Object.entries(lists)) {
        const n = L.m.n / 16;
        if (!n) continue;
        const [base, material, detail, casts] = this.kinds[name];
        const geo = new BufferGeometry();
        for (const [k, attr] of Object.entries(base.attributes)) geo.setAttribute(k, attr);
        if (base.index) geo.setIndex(base.index);
        geo.setAttribute('aFac', new InstancedBufferAttribute(L.f.done(), 4));
        const mesh = new InstancedMesh(geo, material, n);
        mesh.name = 'rua_' + name;
        mesh.instanceMatrix.array.set(L.m.a.subarray(0, L.m.n));
        mesh.instanceColor = new InstancedBufferAttribute(L.c.done(), 3);
        mesh.castShadow = false;
        mesh.receiveShadow = !['lights', 'pool', 'plate'].includes(name);
        mesh.computeBoundingSphere();
        chunk.group.add(mesh);
        if (name === 'pool') { mesh.visible = false; mesh.renderOrder = 2; this.poolMeshes.push(mesh); continue; }
        if (detail) chunk.detail.push(mesh);
        if (casts) {
          const sd = shadow[name] || (shadow[name] = { geometry: base, material: shadowMat, matrices: new Grow(Float32Array), x: new Grow(Float32Array), z: new Grow(Float32Array) });
          sd.matrices.reserve(L.m.n), sd.matrices.a.set(L.m.a.subarray(0, L.m.n), sd.matrices.n), sd.matrices.n += L.m.n;
          sd.x.reserve(n), sd.z.reserve(n);
          for (let i = 0; i < n; i++) sd.x.a[sd.x.n++] = L.m.a[i * 16 + 12], sd.z.a[sd.z.n++] = L.m.a[i * 16 + 14];
        }
      }
    }
    const wireMat = new LineBasicMaterial({ color: 0x1b1b1d });
    for (const [chunk, W] of this.wires) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(W.done(), 3));
      g.computeBoundingSphere();
      const lines = new LineSegments(g, wireMat);
      chunk.group.add(lines);
      chunk.detail.push(lines);
    }
    this.perChunk.clear();
    this.wires.clear();
    const out = {};
    for (const [name, sd] of Object.entries(shadow)) out['rua_' + name] = { geometry: sd.geometry, material: sd.material, matrices: sd.matrices.done(), x: sd.x.done(), z: sd.z.done() };
    return out;
  }

  setNight(night) {
    this.night.value = night ? 1 : 0;
    for (const m of this.poolMeshes || []) m.visible = night;
  }

  update(t) {
    this.time.value = t % (SIGNAL_CYCLE * 1000);
  }
}


// ---------------------------------------------------------------------- moldes (cores por vértice)
const C = s => [((s >> 16) & 255) / 255, ((s >> 8) & 255) / 255, (s & 255) / 255];

/** Junta peças (geometrias do Three) num molde só, com cor por vértice. */
class Mold {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.col = [];
    this.glw = [];
  }

  /** flip: só o lado de dentro (triângulos invertidos e normais para dentro), para cascas abertas. */
  add(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, flip = false, glow = 0 } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
    g.applyMatrix4(m);
    const p = g.attributes.position.array, n = g.attributes.normal.array, c = C(color), k = flip ? -1 : 1;
    for (let t = 0; t < p.length; t += 9) {
      const order = flip ? [0, 6, 3] : [0, 3, 6];
      for (const o of order) {
        const i = t + o;
        this.pos.push(p[i], p[i + 1], p[i + 2]), this.nrm.push(n[i] * k, n[i + 1] * k, n[i + 2] * k), this.col.push(...c), this.glw.push(glow);
      }
    }
    return this;
  }

  box(w, h, d, color, o = {}) { return this.add(new BoxGeometry(w, h, d), color, o); }

  cyl(rt, rb, h, color, o = {}, seg = 8) { return this.add(new CylinderGeometry(rt, rb, h, seg), color, o); }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setAttribute('glow', new Float32BufferAttribute(this.glw, 1));   // 1 = lâmpada (acende à noite)
    return g;
  }
}

const CONCRETE = 0xb9b6ae, GALV = 0x8d9399, DARK = 0x2c2e31, LAMP = 0xbfb9a3;

/** Poste de concreto com cruzeta (fiação) e braço da luminária para a rua (+z local). */
function streetPole() {
  return new Mold()
    .cyl(0.09, 0.16, 9.2, CONCRETE, { y: 4.6 }, 6)
    .box(2.0, 0.12, 0.12, 0x8a7a66, { y: 8.75 })                  // cruzeta
    .box(0.08, 0.1, 0.08, 0xdddddd, { x: -0.75, y: 8.85 }).box(0.08, 0.1, 0.08, 0xdddddd, { x: 0.75, y: 8.85 })   // isoladores
    .box(0.07, 0.07, 2.2, GALV, { y: 7.62, z: 1.05, rx: -0.12 })  // braço
    .box(0.3, 0.12, 0.12, GALV, { y: 6.9 })                       // caixa de telefonia
    .box(0.62, 0.12, 0.32, LAMP, { y: 7.53, z: 2.15, glow: 1 })    // luminária
    .geometry();
}

function plazaLamp() {
  return new Mold()
    .cyl(0.1, 0.16, 0.5, DARK, { y: 0.25 }, 8)
    .cyl(0.05, 0.07, 3.2, DARK, { y: 1.85 }, 8)
    .cyl(0.12, 0.06, 0.18, DARK, { y: 3.48 }, 8)
    .cyl(0.16, 0.16, 0.06, DARK, { y: 3.95 }, 8)
    .box(0.25, 0.36, 0.26, LAMP, { y: 3.66, glow: 1 })            // lanterna
    .geometry();
}

/** Coluna do semáforo com braço projetado sobre a pista (-x local) e as caixas dos focos. */
function signalPole() {
  return new Mold()
    .cyl(0.09, 0.11, 5.6, GALV, { y: 2.8 }, 8)
    .box(3.8, 0.1, 0.1, GALV, { x: -1.9, y: 5.55 })
    .box(0.36, 1.05, 0.28, DARK, { x: -3.6, y: 5.0 + 0.5 })       // grupo focal no braço
    .box(0.36, 1.05, 0.28, DARK, { y: 2.6 + 0.5 })                // grupo focal no poste
    .box(0.5, 1.2, 0.04, DARK, { x: -3.6, y: 5.5, z: -0.16 })     // anteparo
    .geometry();
}

/** Três lentes (vermelho em cima, amarelo, verde) nas duas caixas: aFac.x = grupo. Cor por vértice = foco. */
function signalLenses() {
  const m = new Mold();
  [[0xff2a1a, 0.83], [0xffb300, 0.5], [0x22ff66, 0.17]].forEach(([c, y]) => {
    m.cyl(0.11, 0.11, 0.03, c, { y: y + 0.0, z: 0.15, rx: Math.PI / 2 }, 12);
  });
  return m.geometry();
}

function signPost() {
  return new Mold().cyl(0.035, 0.035, 2.5, GALV, { y: 1.25 }, 6).geometry();
}

/** Placa: quadrado 1 x 1 (base no centro) com a frente para +z local. */
function signPlate() {
  const g = new PlaneGeometry(1, 1);
  g.translate(0, 0, 0.05);
  const back = new PlaneGeometry(1, 1);
  back.rotateY(Math.PI);
  back.translate(0, 0, 0.045);
  const m = new BufferGeometry(), a = g.toNonIndexed(), b = back.toNonIndexed();
  const merge = k => { const x = a.attributes[k].array, y = b.attributes[k].array, o = new Float32Array(x.length + y.length); o.set(x), o.set(y, x.length); return o; };
  m.setAttribute('position', new Float32BufferAttribute(merge('position'), 3));
  m.setAttribute('normal', new Float32BufferAttribute(merge('normal'), 3));
  const uv = merge('uv');
  for (let i = a.attributes.uv.count * 2; i < uv.length; i += 2) uv[i] = -1 - uv[i];   // verso: marca para o shader
  m.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return m;
}

function busShelter() {
  const m = new Mold();
  m.box(3.8, 0.08, 1.7, 0xd9dde0, { y: 2.55, z: 0.1 });                     // cobertura
  m.box(3.6, 1.6, 0.04, 0x9fb8c4, { y: 1.45, z: -0.7 });                     // painel de vidro (fundo)
  m.box(0.04, 1.6, 1.0, 0x9fb8c4, { x: 1.78, y: 1.45, z: -0.25 });           // lateral
  for (const x of [-1.75, 1.75]) m.box(0.08, 2.5, 0.08, GALV, { x, y: 1.25, z: -0.72 });
  m.box(1.2, 1.7, 0.05, 0xf2c14e, { x: -1.0, y: 1.45, z: -0.67 });           // propaganda
  m.box(2.2, 0.06, 0.4, 0x8a6a45, { x: 0.4, y: 0.48, z: -0.45 });            // banco
  m.box(0.06, 0.45, 0.3, GALV, { x: -0.6, y: 0.24, z: -0.45 }).box(0.06, 0.45, 0.3, GALV, { x: 1.4, y: 0.24, z: -0.45 });
  return m.geometry();
}

function bench() {
  return new Mold()
    .box(1.7, 0.06, 0.42, 0x8a5a35, { y: 0.45 })
    .box(1.7, 0.36, 0.05, 0x8a5a35, { y: 0.72, z: -0.22, rx: -0.15 })
    .box(0.08, 0.45, 0.4, 0x3a3c3f, { x: -0.7, y: 0.22 }).box(0.08, 0.45, 0.4, 0x3a3c3f, { x: 0.7, y: 0.22 })
    .geometry();
}

function bin() {
  return new Mold()
    .cyl(0.04, 0.04, 1.0, GALV, { y: 0.5 }, 6)
    .cyl(0.22, 0.2, 0.5, 0xffffff, { y: 0.85, z: 0.12 }, 10)
    .geometry();
}

function cabinet() {
  return new Mold().box(0.85, 1.35, 0.45, 0x9aa0a4, { y: 0.67 }).box(0.9, 0.05, 0.5, 0x7d8286, { y: 1.37 }).box(0.6, 0.3, 0.01, 0xe0c040, { y: 1.0, z: 0.23 }).geometry();
}

function hydrant() {
  return new Mold()
    .cyl(0.13, 0.15, 0.6, 0xc62828, { y: 0.3 }, 10)
    .cyl(0.16, 0.16, 0.08, 0xc62828, { y: 0.62 }, 10)
    .cyl(0.06, 0.06, 0.36, 0xd8d8d8, { y: 0.4, rz: Math.PI / 2 }, 6)
    .geometry();
}

/** Orelhão: concha aberta na frente (+z), num poste, com o aparelho dentro. */
function phoneBooth() {
  // casca: esfera sem a fatia da frente (phi em volta de y; a abertura fica voltada para +z)
  const shell = () => new SphereGeometry(0.6, 14, 8, Math.PI * 0.85, Math.PI * 1.3, 0, Math.PI * 0.6);
  const o = { y: 2.05, z: -0.1, sx: 1, sy: 1.3, sz: 0.9 };
  return new Mold()
    .cyl(0.05, 0.05, 2.1, 0x777b80, { y: 1.05, z: -0.6 }, 6)
    .add(shell(), 0xf08a1c, o)
    .add(shell(), 0xd8d2c4, { ...o, sx: 0.97, sy: 1.27, sz: 0.87, flip: true })
    .box(0.24, 0.42, 0.12, 0x2d5aa0, { y: 1.5, z: -0.5 })
    .geometry();
}

function kiosk() {
  return new Mold()
    .box(3.1, 2.3, 2.4, 0x2e6b3a, { y: 1.15 })
    .box(3.5, 0.08, 2.9, 0x24572f, { y: 2.35, z: 0.2 })
    .box(2.6, 1.2, 0.03, 0xe8d8a0, { y: 1.3, z: 1.21 })              // revistas expostas
    .geometry();
}

function bandstand() {
  const m = new Mold();
  m.cyl(4.2, 4.3, 0.9, 0xe9e4da, { y: 0.45 }, 8);
  m.cyl(4.35, 4.35, 0.08, 0xcfc9bd, { y: 0.92 }, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * Math.PI * 2;
    m.cyl(0.11, 0.11, 2.9, 0xf3f1ec, { x: Math.cos(a) * 3.7, y: 2.4, z: Math.sin(a) * 3.7 }, 6);
    m.box(2.6, 0.7, 0.05, 0xf3f1ec, { x: Math.cos(a + Math.PI / 8) * 3.65, y: 1.3, z: Math.sin(a + Math.PI / 8) * 3.65, ry: -(a + Math.PI / 8) + Math.PI / 2 });
  }
  m.add(new ConeGeometry(4.8, 2.2, 8), 0x9c4a34, { y: 4.95 });
  m.cyl(0.12, 0.12, 0.8, 0xf3f1ec, { y: 6.3 }, 6);
  return m.geometry();
}

function fountain() {
  const m = new Mold();
  m.cyl(3.0, 3.1, 0.55, 0xd8d2c6, { y: 0.27 }, 20);
  m.cyl(2.75, 2.75, 0.04, 0x4f8fb0, { y: 0.47 }, 20);                  // água
  m.cyl(0.35, 0.45, 1.6, 0xd8d2c6, { y: 1.2 }, 10);
  m.cyl(1.1, 0.4, 0.3, 0xd8d2c6, { y: 2.05 }, 14);
  m.cyl(0.95, 0.95, 0.03, 0x5aa0c0, { y: 2.18 }, 14);
  m.cyl(0.12, 0.18, 0.6, 0xd8d2c6, { y: 2.45 }, 8);
  return m.geometry();
}

/** Canteiro da árvore na calçada: terra escura com borda de concreto (quase plano). */
function pitGeo() {
  return new Mold()
    .box(1.1, 0.03, 1.1, 0xbdb8ae, { y: 0.0 })
    .box(0.9, 0.03, 0.9, 0x3e3224, { y: 0.008 })
    .geometry();
}

function poolGeo() {
  const g = new PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------------- materiais especiais
/** Moldes com cor por vértice; os vértices com glow = 1 (lâmpadas) acendem à noite. */
function createMoldMaterial(night) {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uNight = night;
    sh.vertexShader = 'attribute float glow;\nvarying float vGlow;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n vGlow = glow;');
    sh.fragmentShader = 'uniform float uNight;\nvarying float vGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0, 0.88, 0.62) * 3.2 * uNight * vGlow;`);
  };
  mat.customProgramCacheKey = () => 'molde-v1';
  return mat;
}

/** Focos do semáforo: acende o foco certo de cada grupo pelo relógio (uTime, ms). */
function createSignalMaterial(time, night) {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.3 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = time;
    sh.uniforms.uNight = night;
    sh.vertexShader = 'attribute vec4 aFac;\nvarying float vGroup;\nvarying float vY;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n vGroup = aFac.x; vY = position.y;');
    sh.fragmentShader = 'uniform float uTime;\nuniform float uNight;\nvarying float vGroup;\nvarying float vY;\nfloat gOn = 0.0;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float p = mod(uTime / 1000.0 + (vGroup > 0.5 ? ${SIGNAL_GROUP_OFFSET.toFixed(1)} : 0.0), ${SIGNAL_CYCLE.toFixed(1)});
          // fase: verde 0-${SIGNAL_GREEN} s, amarelo ${SIGNAL_GREEN}-${SIGNAL_GREEN + SIGNAL_YELLOW} s, vermelho ${SIGNAL_GREEN + SIGNAL_YELLOW}-${SIGNAL_CYCLE} s
          float lamp = vY > 0.66 ? 0.0 : vY > 0.33 ? 1.0 : 2.0;
          float want = p < ${SIGNAL_GREEN.toFixed(1)} ? 2.0 : p < ${(SIGNAL_GREEN + SIGNAL_YELLOW).toFixed(1)} ? 1.0 : 0.0;
          gOn = abs(lamp - want) < 0.5 ? 1.0 : 0.0;
          diffuseColor.rgb *= gOn > 0.5 ? 1.0 : 0.16;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * gOn * (1.6 + 2.0 * uNight);`);
  };
  mat.customProgramCacheKey = () => 'semaforo-v1';
  return mat;
}

/** Placas de trânsito (atlas 4 x 2): PARE, 40, 60, proibido estacionar, pedestres, ônibus, preferência. */
function createSignPlateMaterial() {
  const S = 128, canvas = document.createElement('canvas');
  canvas.width = S * 4, canvas.height = S * 2;
  const g = canvas.getContext('2d', CPU_CANVAS);
  const cell = i => [(i % 4) * S, Math.floor(i / 4) * S];
  const circle = (i, fill, ring) => {
    const [x, y] = cell(i);
    g.fillStyle = ring, g.beginPath(), g.arc(x + S / 2, y + S / 2, S * 0.47, 0, 7), g.fill();
    g.fillStyle = fill, g.beginPath(), g.arc(x + S / 2, y + S / 2, S * 0.36, 0, 7), g.fill();
    return [x, y];
  };
  const text = (x, y, t, size, color) => {
    g.fillStyle = color, g.font = `bold ${size}px sans-serif`, g.textAlign = 'center', g.textBaseline = 'middle';
    g.fillText(t, x + S / 2, y + S / 2 + 2);
  };
  // 0: PARE (octógono vermelho)
  {
    const [x, y] = cell(0);
    g.fillStyle = '#fff', g.beginPath();
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; g.lineTo(x + S / 2 + Math.cos(a) * S * 0.48, y + S / 2 + Math.sin(a) * S * 0.48); }
    g.fill();
    g.fillStyle = '#c62828', g.beginPath();
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; g.lineTo(x + S / 2 + Math.cos(a) * S * 0.43, y + S / 2 + Math.sin(a) * S * 0.43); }
    g.fill();
    text(x, y, 'PARE', 34, '#fff');
  }
  { const [x, y] = circle(1, '#fff', '#d32f2f'); text(x, y, '40', 48, '#111'); text(x, y + 30, 'km/h', 13, '#111'); }
  { const [x, y] = circle(2, '#fff', '#d32f2f'); text(x, y, '60', 48, '#111'); text(x, y + 30, 'km/h', 13, '#111'); }
  { const [x, y] = circle(3, '#1565c0', '#d32f2f'); text(x, y, 'E', 52, '#fff'); g.strokeStyle = '#d32f2f', g.lineWidth = 9, g.beginPath(), g.moveTo(x + 30, y + 30), g.lineTo(x + 98, y + 98), g.stroke(); }
  {  // pedestres (losango amarelo)
    const [x, y] = cell(4);
    g.fillStyle = '#111', g.beginPath(), g.moveTo(x + S / 2, y + 3), g.lineTo(x + S - 3, y + S / 2), g.lineTo(x + S / 2, y + S - 3), g.lineTo(x + 3, y + S / 2), g.fill();
    g.fillStyle = '#ffcc00', g.beginPath(), g.moveTo(x + S / 2, y + 10), g.lineTo(x + S - 10, y + S / 2), g.lineTo(x + S / 2, y + S - 10), g.lineTo(x + 10, y + S / 2), g.fill();
    g.fillStyle = '#111', g.beginPath(), g.arc(x + 64, y + 40, 8, 0, 7), g.fill();
    g.lineWidth = 7, g.strokeStyle = '#111', g.beginPath(), g.moveTo(x + 64, y + 50), g.lineTo(x + 60, y + 76), g.lineTo(x + 48, y + 96), g.moveTo(x + 60, y + 76), g.lineTo(x + 74, y + 96), g.moveTo(x + 50, y + 62), g.lineTo(x + 78, y + 60), g.stroke();
  }
  {  // ponto de ônibus (quadrado azul)
    const [x, y] = cell(5);
    g.fillStyle = '#fff', g.fillRect(x + 6, y + 6, S - 12, S - 12);
    g.fillStyle = '#1565c0', g.fillRect(x + 11, y + 11, S - 22, S - 22);
    g.fillStyle = '#fff', g.fillRect(x + 34, y + 36, 60, 44), g.fillStyle = '#1565c0', g.fillRect(x + 40, y + 42, 48, 16);
    g.fillStyle = '#fff', g.beginPath(), g.arc(x + 46, y + 86, 7, 0, 7), g.arc(x + 82, y + 86, 7, 0, 7), g.fill();
  }
  {  // dê a preferência (triângulo invertido)
    const [x, y] = cell(6);
    g.fillStyle = '#d32f2f', g.beginPath(), g.moveTo(x + 4, y + 12), g.lineTo(x + S - 4, y + 12), g.lineTo(x + S / 2, y + S - 6), g.fill();
    g.fillStyle = '#fff', g.beginPath(), g.moveTo(x + 22, y + 22), g.lineTo(x + S - 22, y + 22), g.lineTo(x + S / 2, y + S - 26), g.fill();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.anisotropy = 4;
  const mat = new MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.5, side: 2 });
  mat.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute vec4 aFac;\nvarying float vBack;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vBack = uv.x < -0.5 ? 1.0 : 0.0;
        {
          vec2 u = vec2(uv.x < -0.5 ? -1.0 - uv.x : uv.x, uv.y);
          float cell = floor(aFac.x + 0.5);
          vMapUv = vec2((mod(cell, 4.0) + u.x) / 4.0, 1.0 - (floor(cell / 4.0) + 1.0 - u.y) / 2.0);
        }`);
    sh.fragmentShader = 'varying float vBack;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      if (vBack > 0.5) diffuseColor.rgb = vec3(0.55, 0.57, 0.6);`);
  };
  mat.customProgramCacheKey = () => 'placa-v1';
  return mat;
}
