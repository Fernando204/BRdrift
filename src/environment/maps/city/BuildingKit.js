import { BoxGeometry, BufferGeometry, Float32BufferAttribute, CylinderGeometry, ConeGeometry, InstancedMesh, InstancedBufferAttribute, MeshStandardMaterial } from 'three';
import { parkedCarGeometry, parkedTruckGeometry, createParkedMaterial } from './parkedShapes.js';
import { Grow } from './MeshBuckets.js';
import { finish } from '../../../core/streaming/Pacer.js';
import { Plates } from './StreetSurfaces.js';
import { rng } from './cityMaterials.js';
import { leafTint } from '../../flora.js';

// tipos desenhados juntos (mesma caixa, mesmo material): paredes, muros/portões/grades e lajes/marquises (estilo LISO)
const DRAW_AS = { wallSmall: 'wall', slab: 'wall', slabSmall: 'wall' };
import { FAC, createFacadeMaterial, createRoofMaterial, createPlainMaterial, createSignMaterial, SIGNS, SIGN_SUPER, SIGN_PARKING, SIGN_SALE, SIGN_WHOLESALE } from './buildingMaterials.js';

// tipos de lote (tools/urbanismo.py)
const CASA = 0, SOBRADO = 1, CASA_SIMPLES = 2, COMERCIO = 3, MISTO = 4, PREDIO = 5, TORRE = 6, COMERCIAL = 7, GALPAO = 8, MERCADO = 9, VAGO = 10, ESTACIONAMENTO = 11;
const OFICINA = 12, CONCESSIONARIA = 13, LOGISTICO = 14, INDUSTRIA = 15, OBRA = 16, PATIO = 17;   // só em Itaverá

const C = s => parseInt(s.slice(1), 16);
const PAL_BASE = {
  casa: ['#f1e6d2', '#f4d9b0', '#e9eef0', '#f2e19a', '#cfe0c3', '#f0c9bd', '#d8e4f0', '#fafafa', '#e8c39e', '#c9d6a3', '#f5b97f', '#b7d3d6', '#e4d4c0', '#dcb8a0', '#efe0f0', '#f7efe0'].map(C),
  loja: ['#e85d3f', '#2f7fbf', '#f2b134', '#3aa56b', '#8e6bb0', '#e6e2da', '#d4622a', '#1f6f8b', '#f7f1e3', '#c0392b', '#f4e04d', '#5a9e9a', '#ef8fa0'].map(C),
  predio: ['#e6e1d7', '#c9c3b8', '#d9cfc0', '#b8c4cc', '#e8dcc8', '#9fb1bc', '#efe9df', '#cbb9a6', '#d6d0c8', '#a9a29a', '#e2c9a8', '#bfcfd8'].map(C),
  vidro: ['#5f86a6', '#4f7a72', '#3f5f80', '#6f8f9e', '#556b7f'].map(C),
  bloco: ['#b8643c', '#9a9a94', '#a8572f', '#8f8f8a'].map(C),
  muro: ['#efe8dc', '#e3ddd2', '#d8d2c6', '#f2ece0', '#cfc8bc', '#bfb6a8'].map(C),
  portao: ['#3c3f44', '#e8e6e0', '#5c4630', '#2f4f6f', '#7a2e2e', '#4a5a3a', '#9a9a98'].map(C),
  telha: ['#a4442c', '#b0503a', '#93402c', '#7a3b2b', '#8a5040', '#9c4a34', '#6e3a2c'].map(C),
  galpao: ['#9aa3a8', '#b8bfc2', '#6d8aa0', '#c8c2b0', '#8a9a8a'].map(C),
  toldo: ['#c62828', '#1565c0', '#2e7d32', '#ef6c00', '#6a1b9a', '#00838f'].map(C),
  arrimo: ['#b9b4aa', '#a8a398', '#c3bdb1', '#9e9a90', '#b0a89a'].map(C),   // muros de arrimo (concreto, relevo)
};
const CAR_COLORS = ['#e9e9e6', '#c9ccce', '#7d8388', '#26282c', '#8c1f24', '#1f3f6b', '#b3b0a4', '#3d5a45', '#c9812e'].map(C);
const GARAGE_ACCENTS = ['#c8102e', '#0b4f8a', '#f2a900', '#1f7a4d', '#23272b', '#e2571e', '#6b2c91', '#0f8b8d'].map(C);
const CONTAINERS = ['#a63d2f', '#2b5f8a', '#3c7a57', '#c98a2b', '#8a8f94', '#6b3b5e', '#d8d6cf'].map(C);
let PAL = PAL_BASE;   // a paleta da cidade (map.palette: cores em '#rrggbb' por tipo) vale sobre a padrão

// relevo: bordas do lote no referencial dele (cantos em meias medidas e a normal para fora): frente (junto à calçada),
// lado +u, fundo e lado -u. Um degrau acima de RETAIN_MIN vira muro de arrimo, em pedaços de até RETAIN_PIECE m
const LOT_EDGES = [[-1, -1, 1, -1, 0, -1], [1, -1, 1, 1, 1, 0], [1, 1, -1, 1, 0, 1], [-1, 1, -1, -1, -1, 0]];
const RETAIN_MIN = 0.6, RETAIN_PIECE = 4;
// sítios: o chão de fora (calçada, terreno) mais de CUT_MIN acima do piso ganha muro de arrimo segurando ele
const CUT_MIN = 0.25;
// sítios: degrau da frente (o piso acima da calçada) que o carro não sobe
const PLINTH_STEP = 0.3;

/**
 * Biblioteca modular de construções: cada lote do plano urbano (tools/urbanismo.py) vira um conjunto de
 * peças instanciadas (corpo com fachada, telhado, lajes, marquise, sacadas, letreiro, muro, portões,
 * grades, caixa d'água, toldo, arbustos), sorteadas com a semente do lote. As peças são as mesmas para
 * a cidade inteira: uma malha instanciada por tipo de peça e por região do mapa.
 *
 * Referencial do lote: u = (cos a, sin a) ao longo da rua, v = (-sin a, cos a) para dentro da quadra;
 * a frente do lote (junto à calçada) fica em v = -d/2.
 */
export class BuildingKit {
  constructor(map) {
    this.map = map;
    PAL = map.palette ? { ...PAL_BASE, ...Object.fromEntries(Object.entries(map.palette).map(([k, v]) => [k, v.map(C)])) } : PAL_BASE;
    this.night = map.windowUniform;
    const box = new BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const tank = mergeTank();
    this.kinds = {
      // [geometria, material, some no LOD distante, projeta sombra]
      wall: [box, createFacadeMaterial(this.night), false, true],
      wallSmall: [box, null, true, true],           // muros, portões, grades (mesmo material da fachada)
      roof: [hipRoof(), createRoofMaterial(), false, true],
      arch: [archRoof(), null, false, true],        // galpões (material do telhado)
      slab: [box, createPlainMaterial(), false, true],
      slabSmall: [box, null, true, false],          // marquises, ar-condicionado, guaritas
      awning: [awning(), null, true, false],
      tank: [tank, createPlainMaterial({ roughness: 0.5 }), true, true],
      sign: [box, createSignMaterial(this.night), true, false],
      car: [parkedCarGeometry(), createParkedMaterial(), true, true],      // estacionados nos pátios (só os tipos de lote de Itaverá)
      truck: [parkedTruckGeometry(), null, true, true],
    };
    this.kinds.wallSmall[1] = this.kinds.wall[1];
    this.kinds.awning[1] = this.kinds.wall[1];
    this.kinds.arch[1] = this.kinds.roof[1];
    this.kinds.slabSmall[1] = this.kinds.slab[1];
    this.kinds.truck[1] = this.kinds.car[1];
    this.perChunk = new Map();       // chunk -> { tipo: { m: Grow(16/inst), c: Grow(3), f: Grow(4) } }
    this.obstacles = [];
    this.lotPlates = [];             // [x, z, a, hu, hv, piso, pavimentado] (estacionamentos, terrenos)
    this.paintRects = [];            // vagas pintadas: [x, z, ux, uz, hu, hv]
    this.count = 0;
    // relevo (Salto): cada lote no próprio platô (cota de tools/gerar_terreno.py, que deixa o terreno
    // em volta abaixo dele), com piso, saia de grama e muro de arrimo nas bordas acima do terreno. Sem relevo, tudo
    // fica como sempre (base 0, sem pisos nem saias)
    this.terrain = map.terrain?.active ? map.terrain : null;
    this.lotFloors = [];             // [x, z, a, hu, hv, y]: piso de cada lote (y absoluto)
    this.lotSkirts = [];             // [x0, z0, x1, z1, y do topo, y de baixo, nx, nz]: saia na borda do piso
    this.retaining = 0;              // pedaços de muro de arrimo
  }

  // ---------------------------------------------------------------- instâncias
  #list(x, z, kind) {
    const chunk = this.map.chunks.at(x, z);
    let m = this.perChunk.get(chunk);
    if (!m) this.perChunk.set(chunk, m = {});
    return m[kind] || (m[kind] = { m: new Grow(Float32Array, 256), c: new Grow(Float32Array, 64), f: new Grow(Float32Array, 64) });
  }

  /** Peça no mundo: base em (x, y, z), girada (rumo do eixo x local = a), medidas sx, sy, sz. */
  put(kind, x, y, z, a, sx, sy, sz, color, f0 = 0, f1 = 0, f2 = 0, f3 = 0) {
    const L = this.#list(x, z, kind), c = Math.cos(a), s = Math.sin(a);
    L.m.reserve(16), L.c.reserve(3), L.f.reserve(4);
    const m = L.m.a;
    let n = L.m.n;
    m[n++] = sx * c, m[n++] = 0, m[n++] = sx * s, m[n++] = 0;
    m[n++] = 0, m[n++] = sy, m[n++] = 0, m[n++] = 0;
    m[n++] = -sz * s, m[n++] = 0, m[n++] = sz * c, m[n++] = 0;
    m[n++] = x, m[n++] = y, m[n++] = z, m[n++] = 1;
    L.m.n = n;
    const col = L.c.a;
    col[L.c.n++] = ((color >> 16) & 255) / 255, col[L.c.n++] = ((color >> 8) & 255) / 255, col[L.c.n++] = (color & 255) / 255;
    const f = L.f.a;
    f[L.f.n++] = f0, f[L.f.n++] = f1, f[L.f.n++] = f2, f[L.f.n++] = f3;
    this.count++;
  }

  // ---------------------------------------------------------------- lotes
  /**
   * @param D        dados do mapa (lotes)
   * @param skip     (x, z, raio, retângulo) => true se o lote é de um posto ou de um extra
   * @param frontY   (x, z) => altura da calçada junto à frente do lote
   * @param groundAt (x, z) => (relevo) altura absoluta do chão fora dos lotes: calçada, rua, praça ou terreno
   */
  buildLots(D, skip, frontY, groundAt) { finish(this.lotSteps(D, skip, frontY, groundAt)); }

  /** O mesmo, em etapas. */
  *lotSteps(D, skip, frontY, groundAt = null) {
    const T = D.lotes || [], placed = [];
    for (let k = 0; k < T.length; k += 11) {
      if (!(k % 88)) yield;
      const x = T[k] / 10, z = T[k + 1] / 10, a = T[k + 2] / 10 * Math.PI / 180, w = T[k + 3] / 10, d = T[k + 4] / 10;
      const tipo = T[k + 5], floors = T[k + 6], recuo = T[k + 7] / 10, seed = T[k + 8], renda = T[k + 9] / 100;
      const gu = T[k + 10] ? (T[k + 10] - 1000) / 10 || 0.01 : 0;
      const rect = [x, z, Math.cos(a), Math.sin(a), w / 2, d / 2];
      if (skip(x, z, Math.hypot(w, d) / 2, rect)) continue;
      const lot = new Lot(this, x, z, a, w, d, seed, renda);
      const fx = x - Math.cos(a + Math.PI / 2) * (d / 2 + 0.6), fz = z - Math.sin(a + Math.PI / 2) * (d / 2 + 0.6);
      lot.sidewalk = frontY(fx, fz);
      if (this.terrain) {
        const h = this.terrain.lotHeight(k / 11);   // NaN se os lotes não conferem com o relevo: o chão da frente
        lot.base = Number.isFinite(h) ? h : this.terrain.heightAt(fx, fz);
      }
      const solids = this.obstacles.length;
      switch (tipo) {
        case CASA: case SOBRADO: lot.house(tipo === SOBRADO ? 2 : 1, recuo, gu); break;
        case CASA_SIMPLES: lot.simpleHouse(floors || 1, recuo, gu); break;
        case COMERCIO: case MISTO: lot.shop(Math.max(1, floors), tipo === MISTO); break;
        case PREDIO: case TORRE: lot.apartments(Math.max(3, floors), recuo, gu, tipo === TORRE); break;
        case COMERCIAL: lot.offices(Math.max(3, floors), recuo); break;
        case GALPAO: lot.warehouse(recuo, gu); break;
        case MERCADO: lot.market(recuo); break;
        case VAGO: lot.vacant(); break;
        case ESTACIONAMENTO: lot.parking(); break;
        case OFICINA: lot.garageShop(); break;
        case CONCESSIONARIA: lot.showroom(); break;
        case LOGISTICO: lot.logistics(); break;
        case INDUSTRIA: lot.factory(recuo); break;
        case OBRA: lot.construction(Math.max(3, floors)); break;
        case PATIO: lot.containerYard(); break;
      }
      lot.setTops(solids);
      if (this.terrain) placed.push(lot);
    }
    if (!this.terrain) return;
    // pisos de todos os lotes antes das bordas: o degrau de uma borda vai até o piso do vizinho, se houver um
    const floors = this.floors = new Plates();
    for (const lot of placed) floors.addRect(lot.x, lot.z, lot.a, lot.w / 2, lot.d / 2, lot.base + lot.sidewalk, false);
    // chão visível do lado de fora de uma borda: o piso do lote vizinho (encostado ou a até ~1 m) ou o terreno
    this.outside = (x, z, ox, oz) => {
      const h = floors.heightAt(x, z) ?? floors.heightAt(x + ox * 0.9, z + oz * 0.9);
      return h ?? (groundAt ? groundAt(x, z) : this.terrain.heightAt(x, z));
    };
    for (const [i, lot] of placed.entries()) {
      if (!(i & 7)) yield;
      this.#lotGround(lot);
    }
  }

  /**
   * Relevo: piso do lote na cota do platô (no nível da calçada, como o miolo das quadras no mapa plano) e, em cada
   * borda, o degrau até o chão 0,3 m fora (piso do vizinho, calçada ou terreno): saia de grama até RETAIN_MIN (na frente,
   * embasamento de concreto), muro de arrimo acima disso (do terreno até 12 cm acima do piso, por dentro da borda,
   * com obstáculo para o carro).
   */
  #lotGround(lot) {
    const top = lot.base + lot.sidewalk, floor = top - 0.008;
    this.lotFloors.push([lot.x, lot.z, lot.a, lot.w / 2, lot.d / 2, floor]);
    const frame = { world: (u, v) => lot.world(u, v), c: lot.c, s: lot.s, a: lot.a, hu: lot.w / 2, hv: lot.d / 2, front: 0 };
    this.#edgeGround(frame, top, floor, lot.pick(PAL.arrimo), lot.seed, { plinth: 0.12 });
  }

  /**
   * Relevo: bordas dos sítios dos extras, postos e túneis (depois dos lotes: o degrau vai até o piso do lote vizinho).
   * O sítio fica plano na cota da entrada; onde o chão de fora (calçada ou terreno, não o piso de um lote, que tem
   * o próprio muro) passa dele, um muro de arrimo segura o lado de cima. Devolve os pisos [x, z, a, hu, hv, y].
   * @param sites [{ x, z, c, s, hu, hv, y, entrance: {x, z} }] (TerrainField.addSite)
   */
  siteGround(sites) {
    const out = [];
    for (const [k, st] of sites.entries()) {
      const a = Math.atan2(st.s, st.c), world = (u, v) => [st.x + st.c * u - st.s * v, st.z + st.s * u + st.c * v];
      // a borda da frente é a que olha para a entrada
      const dx = st.entrance.x - st.x, dz = st.entrance.z - st.z, eu = (dx * st.c + dz * st.s) / st.hu, ev = (-dx * st.s + dz * st.c) / st.hv;
      const front = Math.abs(eu) > Math.abs(ev) ? (eu > 0 ? 1 : 3) : (ev > 0 ? 2 : 0);
      const frame = { world, c: st.c, s: st.s, a, hu: st.hu, hv: st.hv, front };
      out.push([st.x, st.z, a, st.hu, st.hv, st.y]);
      // túnel: o morro e a boca cobrem as bordas
      if (!st.noEdges) this.#edgeGround(frame, st.y, st.y, PAL.arrimo[k % PAL.arrimo.length], k, { plinth: 0.03, cut: true });
    }
    return out;
  }

  /**
   * Bordas de um piso (lote ou sítio) no referencial frame (u, v; LOT_EDGES; `front`: a borda junto à rua) com o
   * nível `top`: o degrau até o chão de fora, em pedaços de até RETAIN_PIECE m (os seguidos do mesmo tipo viram uma
   * peça só). Abaixo do piso: saia de grama (no y `floor`), embasamento na frente (até `plinth` acima do piso) ou
   * muro de arrimo acima de RETAIN_MIN. Com `cut`, o chão de fora mais alto que o piso (que não seja piso de lote)
   * ganha muro de arrimo do lado de dentro até 12 cm acima dele. O pé das peças desce até o mais baixo entre o chão
   * de fora e o terreno (num vão entre dois lotes o terreno fica abaixo dos dois pisos: o muro não fica no ar).
   */
  #edgeGround(frame, top, floor, color, seed, { plinth, cut = false }) {
    const T = this.terrain, { hu, hv } = frame, outside = this.outside;
    LOT_EDGES.forEach(([u0, v0, u1, v1, ou, ov], e) => {
      const along = v0 === v1, len = along ? 2 * hu : 2 * hv, n = Math.max(1, Math.ceil(len / RETAIN_PIECE));
      const at = (t, off) => frame.world((u0 + (u1 - u0) * t) * hu + ou * off, (v0 + (v1 - v0) * t) * hv + ov * off);
      const nx = frame.c * ou - frame.s * ov, nz = frame.s * ou + frame.c * ov, front = e === frame.front;
      const ang = along ? frame.a : frame.a + Math.PI / 2;
      let run = null;                          // { kind, t0, low, high, foot }
      const flush = t1 => {
        if (!run) return;
        const [x, z] = at((run.t0 + t1) / 2, -0.15), L = (t1 - run.t0) * len;
        if (run.kind === 'skirt') {
          const [x0, z0] = at(run.t0, 0), [x1, z1] = at(t1, 0);
          this.lotSkirts.push([x0, z0, x1, z1, floor, run.foot - 0.2, nx, nz]);
        } else if (run.kind === 'cut') {
          // o chão de fora mais alto: muro por dentro da borda, do piso (-0,3) até 12 cm acima do chão de fora
          const yb = top - 0.3;
          this.put('wallSmall', x, yb, z, ang, L + 0.02, run.high + 0.12 - yb, 0.3, color, FAC.MURO, 3, 0, seed);
          if (run.high - top > 0.5) this.obstacles.push([x, z, Math.cos(ang), Math.sin(ang), L / 2, 0.15]), this.retaining++;
        } else {
          // muro de arrimo (ou embasamento na frente): 0,3 m de espessura por dentro da borda, do pé (-0,3) até acima
          // do piso; o carro só esbarra nos degraus altos
          const yb = run.foot - 0.3;
          this.put('wallSmall', x, yb, z, ang, L + 0.02, top + (run.kind === 'plinth' ? plinth : 0.12) - yb, 0.3, color, FAC.MURO, 3, 0, seed);
          if (run.kind === 'wall') this.obstacles.push([x, z, Math.cos(ang), Math.sin(ang), L / 2, 0.15]), this.retaining++;
          // sítio (cut): o embasamento da frente acima de PLINTH_STEP também barra o carro (só se entra pela entrada)
          else if (cut && top - run.low > PLINTH_STEP) this.obstacles.push([x, z, Math.cos(ang), Math.sin(ang), L / 2, 0.15]);
        }
        run = null;
      };
      const sample = t => {
        const [x, z] = at(t, 0.3), g = outside(x, z, nx, nz);
        return [g, Math.min(g, T.heightAt(x, z)), cut && this.floors.heightAt(x, z) !== null];
      };
      let prev = sample(0);                    // a ponta de um pedaço é o começo do seguinte: 2 amostras por pedaço
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n, mid = sample((t0 + t1) / 2), end = sample(t1);
        const low = Math.min(prev[0], mid[0], end[0]), high = Math.max(prev[0], mid[0], end[0]), foot = Math.min(prev[1], mid[1], end[1]);
        const onLot = prev[2] || mid[2] || end[2];
        prev = end;
        const drop = top - low;
        let kind = null;
        if (cut && high - top > CUT_MIN && !onLot) kind = 'cut';
        else if (drop > RETAIN_MIN) kind = 'wall';
        else if (drop > 0.005) kind = front ? 'plinth' : 'skirt';
        if (!kind) { flush(t0); continue; }
        // o muro que segura o chão de fora (mais alto) acompanha a calçada em degraus: um pedaço por peça
        if (run && (run.kind !== kind || kind === 'cut')) flush(t0);
        if (run) run.low = Math.min(run.low, low), run.high = Math.max(run.high, high), run.foot = Math.min(run.foot, foot);
        else run = { kind, t0, low, high, foot };
      }
      flush(1);
    });
  }

  // ---------------------------------------------------------------- malhas
  /** Cria as malhas instanciadas por região; devolve os dados das sombras (ShadowCasters). */
  createMeshes() { return finish(this.meshSteps()); }

  *meshSteps() {
    const shadow = {};
    const shadowMat = new MeshStandardMaterial();
    for (const [name, [geo, , , casts]] of Object.entries(this.kinds)) if (casts) shadow[name] = { geometry: geo, material: shadowMat, matrices: new Grow(Float32Array), x: new Grow(Float32Array), z: new Grow(Float32Array) };
    for (const [chunk, lists] of this.perChunk) {
      yield;
      // uma malha por grupo de desenho: paredes, muros, lajes e marquises são a mesma caixa com o mesmo
      // material (as lajes no estilo LISO), então saem numa chamada de desenho só por região
      const draw = {};
      for (const [name, L] of Object.entries(lists)) {
        const n = L.m.n / 16;
        if (!n) continue;
        const key = DRAW_AS[name] || name;
        (draw[key] ||= []).push([name, L, n]);
      }
      for (const [key, parts] of Object.entries(draw)) {
        yield;
        const [base, material, detail] = this.kinds[key];
        const total = parts.reduce((t, p) => t + p[2], 0);
        const mats = new Float32Array(total * 16), cols = new Float32Array(total * 3), facs = new Float32Array(total * 4);
        let o = 0;
        for (const [name, L, n] of parts) {
          mats.set(L.m.a.subarray(0, n * 16), o * 16), cols.set(L.c.a.subarray(0, n * 3), o * 3), facs.set(L.f.a.subarray(0, n * 4), o * 4);
          if (name === 'slab' || name === 'slabSmall') for (let i = 0; i < n; i++) facs[(o + i) * 4] = FAC.LISO;
          o += n;
        }
        // geometria própria por malha (os atributos por instância moram na geometria), com os buffers da base
        const geo = new BufferGeometry();
        for (const [k, attr] of Object.entries(base.attributes)) geo.setAttribute(k, attr);
        if (base.index) geo.setIndex(base.index);
        geo.setAttribute('aFac', new InstancedBufferAttribute(facs, 4));
        const mesh = new InstancedMesh(geo, material, total);
        mesh.name = 'kit_' + key;
        mesh.instanceMatrix.array.set(mats);
        mesh.instanceColor = new InstancedBufferAttribute(cols, 3);
        mesh.castShadow = false;
        mesh.receiveShadow = key !== 'sign';
        mesh.computeBoundingSphere();
        chunk.group.add(mesh);
        if (detail) chunk.detail.push(mesh);
      }
      for (const [name, L] of Object.entries(lists)) {
        const n = L.m.n / 16;
        if (!n) continue;
        const sd = shadow[name];
        if (sd) {
          sd.matrices.reserve(L.m.n), sd.matrices.a.set(L.m.a.subarray(0, L.m.n), sd.matrices.n), sd.matrices.n += L.m.n;
          sd.x.reserve(n), sd.z.reserve(n);
          for (let i = 0; i < n; i++) sd.x.a[sd.x.n++] = L.m.a[i * 16 + 12], sd.z.a[sd.z.n++] = L.m.a[i * 16 + 14];
        }
      }
    }
    this.perChunk.clear();
    const out = {};
    for (const [name, sd] of Object.entries(shadow)) out['kit_' + name] = { geometry: sd.geometry, material: sd.material, matrices: sd.matrices.done(), x: sd.x.done(), z: sd.z.done() };
    return out;
  }
}

/** Um lote: ajuda a pôr peças no referencial (u ao longo da rua, v para dentro, y para cima). */
class Lot {
  constructor(kit, x, z, a, w, d, seed, renda) {
    Object.assign(this, { kit, x, z, a, w, d, renda });
    this.c = Math.cos(a), this.s = Math.sin(a);
    this.r = rng(seed * 7919 + 17);
    this.seed = seed % 97;
    this.front = -d / 2;
    this.sidewalk = 0.19;
    this.base = 0;            // cota do platô (só com relevo): soma-se a todas as alturas do lote
    this.boxes = [];          // [u, v, meia largura, meia profundidade, topo] de cada peça (setTops)
  }

  pick(list) { return list[(this.r() * list.length) | 0]; }

  /** Peça centrada em (u, v) do lote, base em y, medidas su (ao longo de u) x sy x sv; rot: gira 90°. */
  box(kind, u, v, y, su, sy, sv, color, f0 = 0, f1 = 0, f2 = 0, f3 = 0, rot = false) {
    const x = this.x + this.c * u - this.s * v, z = this.z + this.s * u + this.c * v;
    this.boxes.push([u, v, su / 2, sv / 2, y + this.base + sy]);
    if (rot) this.kit.put(kind, x, y + this.base, z, this.a + Math.PI / 2, sv, sy, su, color, f0, f1, f2, f3);
    else this.kit.put(kind, x, y + this.base, z, this.a, su, sy, sv, color, f0, f1, f2, f3);
  }

  /** Topo de cada obstáculo do lote (7º elemento, cota absoluta): a peça mais alta em cima dele. É o que os aviões consultam. */
  setTops(from) {
    const O = this.kit.obstacles;
    for (let i = from; i < O.length; i++) {
      const o = O[i], dx = o[0] - this.x, dz = o[1] - this.z, u = dx * this.c + dz * this.s, v = -dx * this.s + dz * this.c;
      let top = -Infinity;
      for (const b of this.boxes) {
        const du = Math.abs(b[0] - u), dv = Math.abs(b[1] - v);
        if ((du < b[2] && dv < b[3]) || (du < o[4] && dv < o[5])) top = Math.max(top, b[4]);
      }
      if (top > -Infinity) o[6] = top;
    }
    this.boxes = null;
  }

  /** Obstáculo retangular no referencial do lote. */
  block(u, v, su, sv) {
    const x = this.x + this.c * u - this.s * v, z = this.z + this.s * u + this.c * v;
    this.kit.obstacles.push([x, z, this.c, this.s, su / 2, sv / 2]);
  }

  world(u, v) {
    return [this.x + this.c * u - this.s * v, this.z + this.s * u + this.c * v];
  }

  // ---------------------------------------------------------------- muros e portões
  /**
   * Muro da frente (com portões nos vãos) e muros laterais até `depth` m para dentro.
   * gates: [[u, largura, tipo 'garagem'|'pedestre'], ...]
   */
  walls(height, gates, depth, style = FAC.MURO, color = this.pick(PAL.muro), grade = false) {
    const v = this.front + 0.1, W = this.w;
    const holes = gates.map(([u, gw]) => [u - gw / 2, u + gw / 2]).sort((p, q) => p[0] - q[0]);
    let u0 = -W / 2 + 0.05;
    const wallH = grade ? Math.min(height, 1.0) : height;
    const seg = (a, b) => {
      if (b - a < 0.15) return;
      this.box('wallSmall', (a + b) / 2, v, 0, b - a, wallH, 0.16, color, style, 3, 0, this.seed);
      if (grade) this.box('wallSmall', (a + b) / 2, v, wallH, b - a, height - wallH + 0.3, 0.05, this.pick(PAL.portao), FAC.GRADE, 3, 0, 0);
    };
    for (const [a, b] of holes) seg(u0, a), u0 = b;
    seg(u0, W / 2 - 0.05);
    for (const [u, gw, kind] of gates) {
      const gh = kind === 'pedestre' ? Math.max(height, 2.0) : Math.max(height, 2.1);
      this.box('wallSmall', u, v + 0.02, 0, gw, gh, 0.07, this.pick(PAL.portao), this.r() < 0.35 ? FAC.GRADE : FAC.PORTAO, 3, 0, 0);
      // pilares do portão
      for (const e of [-1, 1]) this.box('wallSmall', u + e * (gw / 2 + 0.12), v, 0, 0.24, gh + 0.15, 0.24, color, FAC.MURO, 3, 0, this.seed);
    }
    if (depth > 0.6) for (const e of [-1, 1]) this.box('wallSmall', e * (W / 2 - 0.08), this.front + depth / 2 + 0.1, 0, 0.14, height, depth, color, style, 3, 0, this.seed);
    this.block(0, 0, this.w - 0.1, this.d - 0.1);
  }

  /** Arbustos e canteiro no recuo da frente. */
  garden(u0, u1, v0, v1, n) {
    for (let i = 0; i < n; i++) {
      const u = u0 + (u1 - u0) * this.r(), v = v0 + (v1 - v0) * this.r(), s = 0.5 + this.r() * 0.6;
      const [x, z] = this.world(u, v);
      const green = leafTint(this.r(), s - 0.4);
      this.kit.map.flora?.add('bush', x, this.base + this.sidewalk - 0.05, z, s * 0.62, this.r() * 6, green, s * 0.62 * (0.8 + this.r() * 0.6), this.kit.map.chunks.at(x, z).group);
    }
  }

  hip(u, v, y, su, sv, color, kind = 0) {
    // telhado de quatro águas: cumeeira ao longo do lado maior
    const h = Math.min(2.6, Math.max(1.0, Math.min(su, sv) * 0.3));
    if (sv > su) this.box('roof', u, v, y, su, h, sv, color, kind, 0, 0, 0, true);
    else this.box('roof', u, v, y, su, h, sv, color, kind);
  }

  waterTank(u, v, y, scale = 1) {
    const color = this.r() < 0.7 ? 0x2f6db5 : this.r() < 0.5 ? 0x9c9c98 : 0xe8e4da;
    this.box('tank', u, v, y, 1.25 * scale, 1.0 * scale, 1.25 * scale, color);
  }

  // ---------------------------------------------------------------- tipos
  house(floors, recuo, gu) {
    const r = this.r, fh = 2.85, garage = gu !== 0;
    const sideGap = garage ? 3.4 : 1.2;
    const bw = Math.max(5.5, this.w - sideGap - 0.4);
    const bu = garage ? -Math.sign(gu) * (this.w / 2 - bw / 2 - 0.2) : (r() - 0.5) * (this.w - bw);
    const setback = Math.max(recuo, 1.5);
    const bd = Math.max(7, Math.min(this.d - setback - 3, floors === 2 ? 11 : 12 + r() * 3));
    const bv = this.front + setback + bd / 2;
    const wall = this.pick(PAL.casa), H = floors * fh + 0.25;
    const door = (r() - 0.5) * bw * 0.5;
    this.box('wall', bu, bv, 0, bw, H, bd, wall, FAC.CASA, fh, door, this.seed);
    // telhado (às vezes com platibanda reta, comum nas casas novas)
    if (r() < 0.78) this.hip(bu, bv, H, bw + 1.0, bd + 1.0, this.pick(PAL.telha), r() < 0.85 ? 0 : 1);
    else {
      this.box('slab', bu, bv, H, bw + 0.12, 0.9, bd + 0.12, wall);
      this.box('slab', bu, bv, H + 0.9, bw + 0.3, 0.1, bd + 0.3, 0xe8e6e0);
    }
    if (r() < 0.55) {   // caixa d'água sobre uma torrinha nos fundos
      const tu = bu + (r() - 0.5) * bw * 0.5, tv = bv + bd / 2 - 1.3;
      this.box('slab', tu, tv, H, 1.6, 1.4, 1.6, wall);
      this.waterTank(tu, tv, H + 1.4);
    }
    if (floors === 2 && r() < 0.6) {   // sacada no andar de cima
      const sw = Math.min(bw * 0.6, 4.5);
      this.box('slabSmall', bu, this.front + setback - 0.55, fh, sw, 0.14, 1.1, 0xe6e2da);
      this.box('wallSmall', bu, this.front + setback - 1.05, fh + 0.14, sw, 1.0, 0.05, this.pick(PAL.portao), FAC.GRADE, 3, 0, 0);
    }
    if (garage && r() < 0.5) {   // abrigo da garagem (laje sobre pilares)
      const gw = this.w - bw - 0.6, gcu = Math.sign(gu) * (this.w / 2 - gw / 2 - 0.15);
      this.box('slabSmall', gcu, this.front + setback - 2.2, 2.6, gw, 0.16, 4.6, 0xe9e5dc);
      for (const e of [-1, 1]) this.box('slabSmall', gcu + e * (gw / 2 - 0.15), this.front + setback - 4.2, 0, 0.18, 2.6, 0.18, 0xe9e5dc);
    }
    const gates = [];
    if (garage) gates.push([gu, 3.0, 'garagem']);
    const pu = garage ? -Math.sign(gu) * (this.w / 2 - 1.1) : door + bu;
    if (!gates.some(([u, gw]) => Math.abs(u - pu) < gw / 2 + 0.9)) gates.push([Math.max(-this.w / 2 + 0.8, Math.min(this.w / 2 - 0.8, pu)), 1.0, 'pedestre']);
    const grade = this.renda > 0.55 && r() < 0.6;
    this.walls(grade ? 2.0 : 1.7 + r() * 0.5, gates, setback, FAC.MURO, r() < 0.5 ? wall : this.pick(PAL.muro), grade);
    if (setback > 2.2) this.garden(-this.w / 2 + 0.8, this.w / 2 - 0.8, this.front + 0.8, this.front + setback - 0.6, 2 + ((r() * 3) | 0));
  }

  simpleHouse(floors, recuo, gu) {
    const r = this.r, fh = 2.7;
    const bw = this.w - 0.4, bd = Math.max(7, Math.min(this.d - recuo - 2, 12));
    const bv = this.front + recuo + bd / 2 + 0.1;
    const raw = r() < 0.6, color = raw ? this.pick(PAL.bloco) : this.pick(PAL.casa), H = floors * fh + 0.3;
    this.box('wall', 0, bv, 0, bw, H, bd, color, raw ? FAC.CASA : FAC.CASA, fh, (r() - 0.5) * bw * 0.4, this.seed);
    if (raw) {   // reboco por fazer: uma "pele" de blocos por cima (as janelas continuam no corpo)
      this.box('wallSmall', 0, this.front + recuo + 0.08, 0, bw * (0.4 + r() * 0.3), H, 0.06, color, FAC.BLOCO, 3, 0, this.seed);
    }
    // laje com caixa d'água exposta e, às vezes, um "puxadinho" em obra no andar de cima
    this.box('slab', 0, bv, H, bw + 0.1, 0.18, bd + 0.1, 0x8f8b84);
    this.waterTank((r() - 0.5) * bw * 0.6, bv + (r() - 0.2) * bd * 0.3, H + 0.18);
    if (r() < 0.3) this.box('wallSmall', (r() - 0.5) * bw * 0.4, bv + bd * 0.2, H + 0.18, bw * 0.45, 1.2, 0.14, this.pick(PAL.bloco), FAC.BLOCO, 3, 0, this.seed);
    if (recuo > 0.8 || gu) {
      const gates = gu ? [[gu, 2.8, 'garagem']] : [[(r() - 0.5) * 2, 1.0, 'pedestre']];
      this.walls(1.5 + r() * 0.6, gates, recuo, r() < 0.5 ? FAC.BLOCO : FAC.MURO, r() < 0.5 ? this.pick(PAL.bloco) : this.pick(PAL.muro));
    } else this.block(0, 0, this.w - 0.1, this.d - 0.1);
  }

  shop(floors, mixed) {
    const r = this.r, fg = 3.6 + r() * 0.5, fh = 2.9;
    const H = fg + (floors - 1) * fh + 0.7 + (floors === 1 ? 0.6 : 0);
    const bd = Math.max(8, Math.min(this.d - 1, 16 + r() * 6)), bv = this.front + bd / 2 + 0.05;
    const color = this.pick(r() < 0.6 ? PAL.loja : PAL.casa);
    this.box('wall', 0, bv, 0, this.w - 0.08, H, bd, color, FAC.LOJA, fh, fg, this.seed);
    // letreiro sobre as portas, marquise ou toldo
    const cell = (this.r() * 27) | 0, sw = Math.min(this.w - 1, 7 + r() * 4);
    this.box('sign', (r() - 0.5) * (this.w - sw) * 0.5, this.front - 0.07, fg - 0.05, sw, 0.85, 0.14, 0xffffff, cell);
    if (r() < 0.55) this.box('slabSmall', 0, this.front - 0.6, fg - 0.25, this.w - 0.2, 0.18, 1.3, 0xd9d6cf);
    else if (r() < 0.7) this.box('awning', 0, this.front - 0.55, fg - 1.2, this.w - 0.4, 0.9, 1.2, this.pick(PAL.toldo), FAC.TOLDO, 3, 0, 0);
    if (floors > 1 && r() < 0.6) {   // aparelhos de ar-condicionado
      for (let i = 0; i < 1 + ((r() * 2) | 0); i++) this.box('slabSmall', (r() - 0.5) * (this.w - 2), this.front - 0.25, fg + 0.6 + fh * ((r() * (floors - 1)) | 0) + 1.0, 0.8, 0.55, 0.4, 0xe8e8e4);
    }
    if (mixed && floors > 1) {   // sacadinhas dos apartamentos de cima
      for (let f = 1; f < floors; f++) if (r() < 0.6) {
        const y = fg + (f - 1) * fh, bw = Math.min(3, this.w * 0.35), u = (r() - 0.5) * (this.w - bw);
        this.box('slabSmall', u, this.front - 0.45, y, bw, 0.12, 0.9, 0xe2ded6);
        this.box('wallSmall', u, this.front - 0.88, y + 0.12, bw, 1.0, 0.05, 0x3c3f44, FAC.GRADE, 3, 0, 0);
      }
    }
    this.box('slab', 0, bv, H, this.w + 0.1, 0.12, bd + 0.1, 0xdedad2);     // pingadeira da platibanda
    this.block(0, 0, this.w - 0.1, this.d - 0.1);
  }

  apartments(floors, recuo, gu, tower) {
    const r = this.r, fh = 2.9;
    const setback = Math.max(recuo, 3);
    const bw = Math.max(10, this.w - (tower ? 6 : 3.5)), bd = Math.max(10, Math.min(this.d - setback - 3, tower ? 26 : 20));
    const bv = this.front + setback + bd / 2;
    const color = this.pick(PAL.predio), H = floors * fh + 0.9;
    const accent = this.pick(PAL.predio);
    this.box('wall', 0, bv, 0, bw, H, bd, color, FAC.PREDIO, fh, 0, this.seed);
    // sacadas (laje + guarda-corpo) em colunas, alternando lados
    const cols = bw > 16 ? 2 : 1, glass = r() < 0.5;
    for (let f = 1; f < floors; f++) {
      for (let k = 0; k < cols; k++) {
        const u = cols === 1 ? (r() < 0.5 ? -1 : 1) * bw * 0.2 : (k ? 1 : -1) * bw * 0.27, sw = Math.min(4.2, bw * 0.34);
        this.box('slab', u, this.front + setback - 0.6, f * fh, sw, 0.16, 1.25, accent);
        this.box('wallSmall', u, this.front + setback - 1.2, f * fh + 0.16, sw, 1.05, 0.05, glass ? 0x9fb8c4 : 0x2f3236, FAC.GRADE, 3, 0, 0);
      }
    }
    // coroamento: platibanda, casa de máquinas e reservatório
    this.box('slab', 0, bv, H, bw + 0.2, 0.18, bd + 0.2, accent);
    this.box('slab', (r() - 0.5) * bw * 0.3, bv + (r() - 0.5) * bd * 0.2, H, Math.min(7, bw * 0.4), 3.2, Math.min(6, bd * 0.35), color);
    // térreo: muro com gradil, portão da garagem e guarita
    const gates = [[gu || (this.w / 2 - 3.2) * (r() < 0.5 ? 1 : -1), 4.6, 'garagem']];
    gates.push([-Math.sign(gates[0][0]) * Math.min(3, this.w / 2 - 1.5), 1.2, 'pedestre']);
    this.walls(2.3, gates, setback, FAC.MURO, this.pick(PAL.muro), true);
    const gx = gates[1][0] + Math.sign(gates[1][0] || 1) * -2.2;
    this.box('wall', gx, this.front + 1.6, 0, 2.2, 2.7, 2.2, accent, FAC.CASA, 2.6, 0, this.seed);
    this.box('slabSmall', gx, this.front + 1.6, 2.7, 2.6, 0.12, 2.6, 0xe6e2da);
    if (setback > 3) this.garden(-this.w / 2 + 1, this.w / 2 - 1, this.front + 1, this.front + setback - 0.8, 3 + ((r() * 3) | 0));
  }

  offices(floors, recuo) {
    const r = this.r, fh = 3.4;
    const bw = this.w - 1, bd = Math.max(10, Math.min(this.d - recuo - 2, 24)), bv = this.front + recuo + bd / 2 + 0.1;
    const glass = this.pick(PAL.vidro), H = floors * fh + 1.0;
    this.box('wall', 0, bv, 0, bw, H, bd, glass, FAC.VIDRO, fh, 0, this.seed);
    this.box('slab', 0, bv, H, bw + 0.3, 0.6, bd + 0.3, 0xcfcac2);
    this.box('slab', 0, this.front + recuo - 1.2, 3.2, Math.min(10, bw * 0.6), 0.25, 2.6, 0xd8d4cc);    // marquise da portaria
    this.box('sign', 0, this.front + recuo - 0.06, H - 1.4, Math.min(8, bw * 0.5), 1.0, 0.14, 0xffffff, [30, 22, 10, 20][(r() * 4) | 0]);
    this.block(0, 0, this.w - 0.1, this.d - 0.1);
  }

  warehouse(recuo, gu) {
    const r = this.r, bw = this.w - 1.2, bd = Math.max(12, Math.min(this.d - recuo - 1.5, 34)), bv = this.front + recuo + bd / 2 + 0.1;
    const H = 6 + r() * 2.5, color = this.pick(PAL.galpao);
    this.box('wall', 0, bv, 0, bw, H, bd, color, FAC.GALPAO, 3, 0, this.seed);
    this.box('arch', 0, bv, H, bw + 0.4, Math.min(3, bw * 0.14), bd + 0.4, this.pick([0xa9b1b6, 0x9c9c98, 0x8a9399]), 2);
    this.box('sign', 0, this.front + recuo - 0.06, H - 1.4, Math.min(9, bw * 0.6), 1.1, 0.12, 0xffffff, [7, 12, 21, 14, 19][(r() * 5) | 0]);
    if (recuo > 1) this.walls(2.2, [[gu || 0, 6, 'garagem']], recuo, FAC.MURO, this.pick(PAL.muro), r() < 0.5);
    else this.block(0, 0, this.w - 0.1, this.d - 0.1);
  }

  market(recuo) {
    const r = this.r, bw = this.w - 2, bd = Math.max(14, Math.min(this.d - recuo - 1, 32)), bv = this.front + recuo + bd / 2;
    const H = 7.5, color = this.pick([0xe9e4d8, 0xf2efe8, 0xd8d2c4]);
    this.box('wall', 0, bv, 0, bw, H, bd, color, FAC.LOJA, 3.5, 4.6, this.seed);
    this.box('slabSmall', 0, this.front + recuo - 1.4, 4.4, bw - 2, 0.3, 2.8, 0xc62828);       // marquise vermelha
    this.box('sign', 0, this.front + recuo - 0.08, 5.0, Math.min(16, bw * 0.6), 2.0, 0.2, 0xffffff, r() < 0.6 ? SIGN_SUPER : SIGN_WHOLESALE);
    this.box('slab', 0, bv, H, bw + 0.2, 0.3, bd + 0.2, 0xd0ccc4);
    this.block(0, bv, bw, bd);
    // estacionamento na frente (piso na altura da calçada, vagas pintadas)
    this.parkingArea(this.front, this.front + recuo - 0.3);
  }

  vacant() {
    const r = this.r;
    this.kit.lotPlates.push([this.x, this.z, this.a, this.w / 2 - 0.1, this.d / 2 - 0.1, 'terreno', false, this.base + this.sidewalk]);
    this.garden(-this.w / 2 + 1, this.w / 2 - 1, this.front + 1, this.d / 2 - 1, 3 + ((r() * 4) | 0));
    if (r() < 0.35) {   // placa de "vende-se" em dois pontaletes
      this.box('sign', 0, this.front + 0.6, 1.1, 2.0, 1.0, 0.06, 0xffffff, SIGN_SALE);
      for (const e of [-0.8, 0.8]) this.box('slabSmall', e, this.front + 0.66, 0, 0.08, 2.1, 0.08, 0x6b5a45);
    }
    if (r() < 0.5) this.walls(1.0 + r() * 0.8, [[(r() - 0.5) * 3, 1.0, 'pedestre']], 0, FAC.MURO, this.pick(PAL.muro));
  }

  parking() {
    const r = this.r;
    this.parkingArea(this.front, this.d / 2 - 0.2);
    // muros laterais e do fundo, guarita e letreiro
    for (const e of [-1, 1]) this.box('wallSmall', e * (this.w / 2 - 0.08), 0, 0, 0.16, 2.0, this.d - 0.2, 0xd8d2c6, FAC.MURO, 3, 0, this.seed);
    this.box('wallSmall', 0, this.d / 2 - 0.1, 0, this.w, 2.0, 0.16, 0xd8d2c6, FAC.MURO, 3, 0, this.seed);
    for (const e of [-1, 1]) this.block(e * (this.w / 2 - 0.08), 0, 0.16, this.d - 0.2);
    this.block(0, this.d / 2 - 0.1, this.w, 0.16);
    const gu = (this.w / 2 - 1.6) * (r() < 0.5 ? 1 : -1);
    this.box('wall', gu, this.front + 2.2, this.sidewalk, 2.0, 2.6, 2.0, 0xe8e2d4, FAC.CASA, 2.5, 0, this.seed);
    this.box('slabSmall', gu, this.front + 2.2, this.sidewalk + 2.6, 2.4, 0.1, 2.4, 0x2f4f6f);
    this.block(gu, this.front + 2.2, 2.0, 2.0);
    this.box('sign', -gu * 0.6, this.front + 0.3, 2.4, 3.4, 0.9, 0.1, 0xffffff, SIGN_PARKING);
    for (const e of [-1.5, 1.5]) this.box('slabSmall', -gu * 0.6 + e, this.front + 0.33, 0, 0.1, 2.5, 0.1, 0x555a60);
    for (const e of [-1.5, 1.5]) this.block(-gu * 0.6 + e, this.front + 0.33, 0.2, 0.2);
  }

  // ---------------------------------------------------------------- distrito automotivo, indústria e logística (Itaverá)
  /** Carro parado (só cenário): carroceria, cabine de vidro e rodas; `along`: comprido no sentido de v. */
  parkedCar(u, v, y, along = true) {
    const r = this.r, color = this.pick(CAR_COLORS), L = 4.1 + r() * 0.4, W = 1.74;
    this.box('car', u, v, y, along ? W : L, 1.36 + r() * 0.12, along ? L : W, color, 0, 0, 0, 0, !along);
    this.block(u, v, along ? W : L, along ? L : W);
  }

  /** Caminhão ou carreta encostada, de frente para a rua (`nose` = v da frente). */
  truck(u, nose, y, L = 9) {
    this.box('truck', u, nose + L / 2, y, 2.5, 3.75, L, this.pick([0xe9e9e4, 0xdfe3e6, 0xc9ccc8, 0x9a4a32, 0x2f5a86]));
    this.block(u, nose + L / 2, 2.6, L);
  }

  /** Piso do pátio inteiro (asfalto ou concreto na altura da calçada). */
  yard(v0 = this.front, v1 = this.d / 2 - 0.2) {
    const [x, z] = this.world(0, (v0 + v1) / 2);
    this.kit.lotPlates.push([x, z, this.a, this.w / 2 - 0.12, (v1 - v0) / 2, 'estacionamento', true, this.base + this.sidewalk]);
  }

  stripe(u, v, hu, hv) {
    const [x, z] = this.world(u, v);
    this.kit.paintRects.push([x, z, this.c, this.s, hu, hv, this.base + this.sidewalk]);
  }

  /** Muros dos lados e do fundo (a frente fica aberta). */
  sideWalls(h, style = FAC.MURO, color = this.pick(PAL.muro), v0 = this.front + 0.2) {
    const depth = this.d / 2 - v0;
    for (const e of [-1, 1]) {
      this.box('wallSmall', e * (this.w / 2 - 0.1), v0 + depth / 2, 0, 0.16, h, depth, color, style, 3, 0, this.seed);
      this.block(e * (this.w / 2 - 0.1), v0 + depth / 2, 0.2, depth);
    }
    this.box('wallSmall', 0, this.d / 2 - 0.1, 0, this.w, h, 0.16, color, style, 3, 0, this.seed);
    this.block(0, this.d / 2 - 0.1, this.w, 0.2);
  }

  /** Oficina: galpão com portões abertos ou fechados, faixa colorida, letreiro, pátio com carros e pilhas de pneus. */
  garageShop() {
    const r = this.r, y = this.sidewalk, style = (r() * 3) | 0, H = 5 + r() * 1.6, bd = Math.min(this.d - 8.5, 17 + r() * 5), bv = this.d / 2 - bd / 2 - 0.3, front = bv - bd / 2;
    const accent = this.pick(GARAGE_ACCENTS), wall = style === 1 ? this.pick(PAL.bloco) : this.pick([0xe9e6de, 0xd5d8d8, 0x3b4046, 0xcfc4b0, 0x8c9498]);
    this.yard();
    this.box('wall', 0, bv, 0, this.w - 0.5, H, bd, wall, style === 1 ? FAC.BLOCO : FAC.LISO, 3, 0, this.seed);
    if (style === 2) this.box('arch', 0, bv, H, this.w - 0.2, 1.9, bd + 0.3, 0x9aa3a8, 2);
    else this.box('slab', 0, bv, H, this.w - 0.3, 0.35, bd + 0.2, style ? 0x4a4d52 : accent);
    // fachada: faixa da marca, letreiro e as baias
    this.box('slab', 0, front - 0.06, H - 1.35, this.w - 0.5, 1.35, 0.16, accent);
    this.box('sign', (r() - 0.5) * 2, front - 0.2, H - 1.2, Math.min(8, this.w * 0.5), 1.05, 0.12, 0xffffff, this.pick([33, 34, 35, 14, 7, 36, 19]));
    const n = Math.max(2, Math.floor((this.w - 4.4) / 4)), shop = r() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const u = shop * (-this.w / 2 + 0.6 + 2 + i * 4), open = r() < 0.6;
      this.box('wallSmall', u, front - 0.03, 0, 3.4, 3.2, 0.12, open ? 0x14161a : this.pick([0x8f979c, 0x5c6469, accent]), open ? FAC.LISO : FAC.PORTAO, 3, 0, 0);
      this.box('slabSmall', u, front - 0.1, 3.2, 3.7, 0.16, 0.2, 0xe8e6e0);
      if (open && r() < 0.6) this.parkedCar(u, front - 2.6, y);
    }
    const gu = shop * (this.w / 2 - 1.7);
    this.box('wall', gu, front - 0.08, y, 2.4, 2.7, 0.14, 0x5b7480, FAC.VIDRO, 2.7, 0, this.seed);           // recepção
    this.box('slabSmall', gu, front - 0.8, 2.95, 2.8, 0.12, 1.5, accent);
    for (let i = 0; i < 2 + r() * 3; i++) {                                                                  // pneus empilhados
      const u = shop * (this.w / 2 - 1.1) - shop * i * 0.75, h = 0.5 + ((r() * 4) | 0) * 0.24;
      this.box('tank', u, front - 1.1 - (i % 2) * 0.5, y, 0.68, h, 0.68, 0x1b1c1f);
    }
    this.block(0, bv, this.w - 0.5, bd);
    const free = front - this.front;
    if (free > 7) for (let i = 0; i < 2; i++) if (r() < 0.7) this.parkedCar((r() - 0.5) * (this.w - 6), this.front + 1.6, y, false);
    this.sideWalls(2.2, FAC.MURO, wall, front - 0.5);
  }

  /** Concessionária: salão de vidro com testeira colorida, carros na vitrine e no pátio, bandeiras e totem. */
  showroom() {
    const r = this.r, y = this.sidewalk, H = 6 + r() * 2, bd = Math.min(this.d - 14, 19), bv = this.d / 2 - bd / 2 - 1.2, front = bv - bd / 2, bw = this.w - 3;
    const brand = this.pick(GARAGE_ACCENTS), glass = this.pick(PAL.vidro), two = r() < 0.5;
    this.yard();
    // corpo de alvenaria atrás e o salão envidraçado na frente
    this.box('wall', 0, bv + 3.5, 0, bw, H, bd - 7, 0xe9e8e3, FAC.LISO, 3, 0, this.seed);
    this.box('wall', 0, front + 3.5, 0, bw - 0.4, H - 1.3, 7, glass, FAC.VIDRO, (H - 1.3) / (two ? 2 : 1), 0, this.seed);
    this.box('slab', 0, front + 2.6, H - 1.3, bw + 0.8, 1.5, 9.6, brand);
    this.box('slab', 0, front + 2.6, H + 0.2, bw + 1.0, 0.14, 9.8, 0xf2f2ee);
    this.box('sign', 0, front - 2.32, H - 1.12, Math.min(11, bw * 0.45), 1.15, 0.14, 0xffffff, this.pick([32, 37, 38]));
    for (const e of [-1, 0, 1]) this.box('slab', e * (bw / 2 - 0.3), front - 1.9, 0, 0.34, H - 1.3, 0.34, 0xf2f2ee);
    this.block(0, bv, bw, bd);
    // pátio: carros em duas fileiras inclinadas para a rua, com vagas pintadas
    const n = Math.floor((bw - 8) / 3), v = this.front + 3.6;
    for (let i = 0; i <= n; i++) {
      const u = -n * 1.5 + i * 3;
      this.stripe(u, v, 0.05, 2.4);
      if (i < n && r() < 0.8 && Math.abs(u + 1.5) > 2.4) this.parkedCar(u + 1.5, v, y);
    }
    // totem e bandeiras
    const tu = (this.w / 2 - 1.6) * (r() < 0.5 ? 1 : -1);
    this.box('slab', tu, this.front + 1.1, 0, 1.5, 7.5, 0.5, brand);
    this.box('sign', tu, this.front + 0.82, 5.6, 1.9, 1.3, 0.1, 0xffffff, 32);
    this.block(tu, this.front + 1.1, 1.6, 0.7);
    for (let i = 0; i < 4; i++) {
      const u = -Math.sign(tu) * (this.w / 2 - 1.2 - i * 2.2);
      this.box('slabSmall', u, this.front + 0.6, 0, 0.09, 6.4, 0.09, 0xd9dcde);
      this.box('slabSmall', u + 0.45, this.front + 0.6, 4.3, 0.8, 2.0, 0.04, i % 2 ? brand : 0xf2f2ee);
    }
  }

  /** Centro logístico: galpão alto com docas numeradas, marquise, carretas encostadas, guarita e pátio de manobra. */
  logistics() {
    const r = this.r, y = this.sidewalk, bd = Math.min(this.d - 24, 38), bv = this.d / 2 - bd / 2 - 1, front = bv - bd / 2, bw = this.w - 5, H = 10.5 + r() * 2.5;
    const brand = this.pick([0x1f5f8b, 0xc4572a, 0x2f7a55, 0x8c2f39, 0x3b4a54, 0xd0932f]), wall = this.pick([0xd7d9d6, 0xc7ccd0, 0xe3ded2]);
    this.yard();
    this.box('wall', 0, bv, 0, bw, H, bd, wall, FAC.GALPAO, 3, 0, this.seed);
    this.box('arch', 0, bv, H, bw + 0.3, 1.5, bd + 0.3, 0xaab1b5, 2);
    this.box('slab', 0, front - 0.05, H - 2.4, bw, 1.5, 0.14, brand);
    this.box('sign', -bw * 0.22, front - 0.18, H - 2.25, Math.min(13, bw * 0.3), 1.2, 0.1, 0xffffff, this.pick([39, 40, 41]));
    this.box('slab', 0, front - 1.5, 5.0, bw - 2, 0.22, 3.0, 0x5b6268);                                       // marquise das docas
    this.box('slab', 0, front - 0.35, 0, bw - 2, 1.15 + y, 0.7, 0x8f9193);                                    // plataforma
    const n = Math.floor((bw - 4) / 4.6);
    for (let i = 0; i < n; i++) {
      const u = -(n - 1) * 2.3 + i * 4.6;
      this.box('wallSmall', u, front - 0.76, 1.2 + y, 3.0, 3.3, 0.1, i % 3 ? 0xe4e6e4 : brand, FAC.PORTAO, 3, 0, 0);
      for (const e of [-1, 1]) this.box('slabSmall', u + e * 1.75, front - 0.9, 0.5 + y, 0.22, 0.6, 0.4, 0xe0b020);
      this.stripe(u + 2.3, front - 7.5, 0.06, 6);
      if (r() < 0.5) this.truck(u, front - 0.9 - 11.5, y, 11.4);
    }
    this.block(0, bv - 0.4, bw, bd + 0.8);
    // escritório na lateral, guarita e cancela na entrada
    this.box('wall', bw / 2 - 5, front - 1.7, 5.3, 9, 3.2, 3.2, this.pick(PAL.vidro), FAC.VIDRO, 3.2, 0, this.seed);
    const gu = this.w / 2 - 5.2;
    this.box('wall', gu, this.front + 2.2, y, 2.6, 2.9, 2.6, 0xe8e6de, FAC.CASA, 2.8, 0, this.seed);
    this.box('slabSmall', gu, this.front + 2.2, y + 2.9, 3.4, 0.16, 3.4, brand);
    this.block(gu, this.front + 2.2, 2.6, 2.6);
    this.sideWalls(2.4, FAC.GRADE, 0x5a6066);
    for (const [a, b] of [[-this.w / 2, -7], [7, this.w / 2]]) {
      this.box('wallSmall', (a + b) / 2, this.front + 0.15, 0, b - a, 2.4, 0.08, 0x5a6066, FAC.GRADE, 3, 0, 0);
      this.block((a + b) / 2, this.front + 0.15, b - a, 0.2);
    }
  }

  /** Indústria: pavilhões com telhado em dentes de serra, chaminé, silos, tubulação e o prédio do escritório. */
  factory(recuo) {
    const r = this.r, y = this.sidewalk, front = this.front + recuo, bd = this.d - recuo - 2, bv = front + bd / 2, off = Math.min(12, this.w * 0.3), hw = this.w - off - 3;
    const side = r() < 0.5 ? 1 : -1, hu = side * (this.w / 2 - hw / 2 - 1), ou = -side * (this.w / 2 - off / 2 - 1), H = 7 + r() * 3;
    const wall = this.pick(PAL.galpao), brand = this.pick(GARAGE_ACCENTS);
    this.yard();
    this.box('wall', hu, bv, 0, hw, H, bd, wall, r() < 0.4 ? FAC.BLOCO : FAC.GALPAO, 3, 0, this.seed);
    const n = Math.max(3, Math.round(bd / 7)), step = bd / n;                    // dentes de serra
    for (let i = 0; i < n; i++) {
      const v = front + step * (i + 0.5);
      this.box('slab', hu, v + step * 0.28, H, hw, 2.0, step * 0.4, wall);
      this.box('awning', hu, v - step * 0.12, H, hw + 0.2, 2.1, step * 0.76, 0x7d868b, FAC.LISO, 3, 0, 0);
    }
    this.box('wall', ou, front + 5, 0, off, 7, 10, this.pick(PAL.vidro), FAC.VIDRO, 3.4, 0, this.seed);        // escritório
    this.box('slab', ou, front + 5, 7, off + 0.3, 0.4, 10.3, 0xdad7cf);
    this.box('sign', hu, front - 0.08, H - 1.7, Math.min(10, hw * 0.5), 1.2, 0.12, 0xffffff, this.pick([42, 43, 21, 12]));
    this.box('wallSmall', hu, front - 0.05, 0, 5, 4.6, 0.1, brand, FAC.PORTAO, 3, 0, 0);
    const k = (r() * 3) | 0, bu = ou, tv = front + 14;                          // silos, chaminé ou tanques atrás do escritório
    if (tv + 5 < this.d / 2) {
      if (k === 0) for (let i = 0; i < 3; i++) this.box('tank', bu + (i - 1) * 3.4, tv + 3, y, 3.2, 10, 3.2, 0xc9cdce);
      else if (k === 1) this.box('tank', bu, tv + 3, y, 2.2, 21, 2.2, 0xa5583c), this.box('slab', bu, tv + 3, y, 3.4, 3, 3.4, 0x8f8b84);
      else for (let i = 0; i < 2; i++) this.box('tank', bu + (i - 0.5) * 5, tv + 3, y, 4.6, 4.8, 4.6, 0xe4e2da);
      this.box('slabSmall', (bu + hu) / 2, tv + 3, 4.2, Math.abs(bu - hu), 0.35, 0.35, 0xb08a3a);
      this.block(bu, tv + 3, off - 1, 5);
    }
    this.block(hu, bv, hw, bd), this.block(ou, front + 5, off, 10);
    if (r() < 0.6) this.truck(ou, this.front + 0.6, y, Math.min(7, recuo));
    this.sideWalls(2.6);
  }

  /** Prédio em obras: lajes e pilares nus, tapume, grua e caçamba. */
  construction(floors) {
    const r = this.r, bw = Math.min(this.w - 5, 18), bd = Math.min(this.d - 8, 16), bv = this.front + 5 + bd / 2, fh = 3;
    for (let f = 0; f <= floors; f++) {
      if (f) this.box('slab', 0, bv, f * fh - 0.2, bw, 0.2, bd, 0xa7a49c);
      if (f === floors) break;
      for (const u of [-1, 0, 1]) for (const v of [-1, 1]) this.box('slabSmall', u * (bw / 2 - 0.4), bv + v * (bd / 2 - 0.4), f * fh, 0.45, fh, 0.45, 0x9b978e);
      if (f < floors * 0.6) this.box('wall', 0, bv, f * fh, bw - 1.2, fh - 0.2, bd - 1.2, this.pick(PAL.bloco), FAC.BLOCO, 3, 0, this.seed);
    }
    this.block(0, bv, bw, bd);
    const gu = (bw / 2 + 1.3) * (r() < 0.5 ? 1 : -1), H = floors * fh + 9;      // grua
    this.box('slabSmall', gu, bv, 0, 1.0, H, 1.0, 0xd9a21b);
    this.box('slab', gu * 0.2, bv, H, bw + 14, 0.7, 0.7, 0xd9a21b);
    this.block(gu, bv, 1.2, 1.2);
    this.walls(2.3, [[(r() - 0.5) * 4, 4, 'garagem']], 4, FAC.PORTAO, this.pick([0x2f6f9f, 0x8b939a, 0x3f7a55]));
    this.box('sign', this.w * 0.25, this.front - 0.02, 2.5, 3.2, 1.6, 0.08, 0xffffff, 44);
  }

  /** Pátio de contêineres: pilhas coloridas, pórtico e caminhões. */
  containerYard() {
    const r = this.r, y = this.sidewalk, v0 = this.front + 14;
    this.yard();
    const cols = Math.floor((this.w - 4) / 14), rows = Math.floor((this.d / 2 - 2 - v0) / 6);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const u = -(cols - 1) * 7 + i * 14, v = v0 + 2 + j * 6, n = (r() * 4) | 0;
      for (let k = 0; k < n; k++) this.box('wall', u, v, y + k * 2.6, 12.2, 2.58, 2.44, this.pick(CONTAINERS), FAC.GALPAO, 3, 0, this.seed);
      if (n) this.block(u, v, 12.2, 2.44);
    }
    for (let i = 0; i < 3; i++) if (r() < 0.6) this.truck(-this.w / 2 + 5 + i * 4.4, this.front + 1.4, y, 10.5);
    this.box('wall', this.w / 2 - 4.5, this.front + 4, y, 5, 2.9, 5, 0xe8e6de, FAC.CASA, 2.8, 0, this.seed);
    this.box('slabSmall', this.w / 2 - 4.5, this.front + 4, y + 2.9, 5.6, 0.16, 5.6, 0x3b4a54);
    this.block(this.w / 2 - 4.5, this.front + 4, 5, 5);
    this.sideWalls(2.4, FAC.GRADE, 0x5a6066);
  }

  /** Área de estacionamento entre v0 e v1 (piso pavimentado na altura da calçada, vagas a 90°). */
  parkingArea(v0, v1) {
    if (v1 - v0 < 5) return;
    const vm = (v0 + v1) / 2, [x, z] = this.world(0, vm);
    this.kit.lotPlates.push([x, z, this.a, this.w / 2 - 0.15, (v1 - v0) / 2, 'estacionamento', true, this.base + this.sidewalk]);
    // vagas de 2,5 m no fundo da área, de frente para a rua
    const n = Math.floor((this.w - 1) / 2.5), depth = Math.min(5, (v1 - v0) * 0.45);
    for (let i = 0; i <= n; i++) {
      const u = -n * 1.25 + i * 2.5, [px, pz] = this.world(u, v1 - depth / 2);
      this.kit.paintRects.push([px, pz, -this.s, this.c, depth / 2, 0.06, this.base + this.sidewalk]);
    }
  }
}

// ---------------------------------------------------------------------- geometrias
/** Telhado de quatro águas numa caixa 1 x 1 x 1 (base em y = 0), com beiral (face de baixo). */
function hipRoof() {
  const r = 0.22;
  const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], Cc = [0.5, 0, 0.5], Dd = [-0.5, 0, 0.5], R1 = [-r, 1, 0], R2 = [r, 1, 0];
  const tris = [
    A, R1, R2, A, R2, B,           // frente (-z)
    Cc, R2, R1, Cc, R1, Dd,        // fundo (+z)
    Dd, R1, A,                     // lado -x
    B, R2, Cc,                     // lado +x
    A, B, Cc, A, Cc, Dd,           // beiral (para baixo)
  ];
  return flatGeometry(tris);
}

/** Cobertura em arco (galpões). */
function archRoof() {
  const S = 8, tris = [];
  const p = (t, z) => [-0.5 + t, Math.sin(t * Math.PI), z];
  for (let i = 0; i < S; i++) {
    const a = i / S, b = (i + 1) / S;
    const A = p(a, -0.5), B = p(b, -0.5), Cc = p(b, 0.5), Dd = p(a, 0.5);
    tris.push(A, Dd, Cc, A, Cc, B);
  }
  // empenas (fechamento das pontas)
  for (const z of [-0.5, 0.5]) for (let i = 0; i < S; i++) {
    const A = p(i / S, z), B = p((i + 1) / S, z), M = [0, 0, z];
    z < 0 ? tris.push(M, A, B) : tris.push(M, B, A);
  }
  return flatGeometry(tris);
}

/** Toldo inclinado (sobe para a parede, em +z) com sanefa na frente. */
function awning() {
  const A = [-0.5, 0.35, -0.5], B = [0.5, 0.35, -0.5], Cc = [0.5, 1, 0.5], Dd = [-0.5, 1, 0.5];
  const A2 = [-0.5, 0, -0.5], B2 = [0.5, 0, -0.5];
  return flatGeometry([A, Dd, Cc, A, Cc, B, A2, A, B, A2, B, B2, A, B, Cc, A, Cc, Dd]);
}

function flatGeometry(tris) {
  const pos = [];
  for (const v of tris) pos.push(...v);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Caixa d'água de fibra: cilindro com tampa cônica (base em y = 0, 1 x 1 x 1). */
function mergeTank() {
  const body = new CylinderGeometry(0.5, 0.44, 0.78, 12, 1, false).toNonIndexed();
  body.translate(0, 0.39, 0);
  const lid = new ConeGeometry(0.52, 0.22, 12, 1, true).toNonIndexed();
  lid.translate(0, 0.89, 0);
  const g = new BufferGeometry(), a = body.attributes.position.array, b = lid.attributes.position.array;
  const pos = new Float32Array(a.length + b.length);
  pos.set(a), pos.set(b, a.length);
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export { SIGNS };
