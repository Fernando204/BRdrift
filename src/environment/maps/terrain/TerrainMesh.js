import { BufferGeometry, BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { surface } from '../../surfaces.js';

/**
 * Malha do relevo (no lugar do chão plano), repartida nas mesmas regiões de 400 m do mapa (ChunkGrid):
 *
 * - perto (região a até NEAR_RADIUS da câmera, no LOD próximo): grade de 4 m com os MESMOS pontos e a MESMA
 *   diagonal das células que o TerrainField usa na consulta de altura, só NEAR_DROP (1 cm) abaixo: o que se vê é o
 *   que a física sente, e o asfalto drapeado (4 cm acima, com menos de 1 cm de erro) nunca fica por baixo;
 * - meio (o resto do LOD próximo): grade de 8 m um pouco abaixo do terreno (o menor valor em volta de cada vértice,
 *   menos MID_DROP), com um quarto dos triângulos. As duas montadas sob demanda (no máximo ~4 ms por quadro, as de
 *   perto primeiro); as que ficam longe são descartadas (no máximo NEAR_KEEP de cada na memória);
 * - longe: grade de 16 m, montada quando a região fica visível, mais abaixo do terreno (FAR_DROP): à distância ela
 *   nunca cobre ruas e calçadas, que ficam rentes ao chão;
 * - cada pedaço tem uma saia (borda que desce SKIRT m): onde um pedaço de perto encosta num de longe, a
 *   diferença de altura não abre fresta.
 *
 * Cor: o gramado do chão plano, puxando para terra nas encostas íngremes (taludes, cavas).
 */
const NEAR_STEP = 4, MID_STEP = 8, FAR_STEP = 16, SKIRT = 3, FAR_DROP = 0.25, MID_DROP = 0.1, NEAR_DROP = 0.01, NEAR_KEEP = 40, BUILD_MS = 4;
const NEAR_RADIUS = 250;                        // m da câmera até a borda da região: grade de 4 m
const UV_SCALE = 1 / 5;                         // gramado repete a cada 5 m (como no chão plano)
const DIRT = [0.72, 0.6, 0.45];                 // multiplica a textura do gramado nas encostas

/** Gramado de todos os mapas, virando terra nas encostas íngremes (a cor por vértice diz quanto). */
function terrainMaterial() {
  return surface(new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 'grama', {
    key: 'relevo', extra: `float barro = clamp((1.0 - vColor.b) / ${(1 - DIRT[2]).toFixed(3)}, 0.0, 1.0); c = mix(c, sTerra(), smoothstep(0.25, 0.75, barro + (nB.g - 0.5) * 0.5 + (nC.g - 0.5) * 0.25));`,
  });
}

export class TerrainMesh {
  /**
   * @param terrain TerrainField ativo
   * @param chunks  ChunkGrid do mapa (visibilidade e LOD por região)
   * @param options { material } (para testes, sem canvas), { extent } metade do lado coberto (m)
   */
  constructor(terrain, chunks, options = {}) {
    this.terrain = terrain;
    this.chunks = chunks;
    this.material = options.material || terrainMaterial();
    this.entries = [];
    this.frame = 0;
    this.nearCount = 0;
    this.midCount = 0;
    const S = chunks.size, E = options.extent ?? terrain.coarse.meia;
    for (let i = Math.floor(-E / S); i * S < E; i++) {
      for (let j = Math.floor(-E / S); j * S < E; j++) {
        const x0 = Math.max(i * S, -E), x1 = Math.min((i + 1) * S, E), z0 = Math.max(j * S, -E), z1 = Math.min((j + 1) * S, E);
        // a de longe também só quando a região fica visível (as do horizonte quase nunca são montadas)
        this.entries.push({ chunk: chunks.at((x0 + x1) / 2, (z0 + z1) / 2), x0, x1, z0, z1, far: null, mid: null, near: null, shown: null, used: 0 });
      }
    }
  }

  /**
   * A cada quadro (depois do ChunkGrid.update): mostra a malha de perto onde a região está no LOD próximo e ela já
   * existe; monta as que faltam, as mais próximas da câmera primeiro, dentro de ~BUILD_MS. Devolve quantas faltavam.
   */
  update(cx, cz) {
    this.frame++;
    const dist2 = e => Math.max(e.x0 - cx, 0, cx - e.x1) ** 2 + Math.max(e.z0 - cz, 0, cz - e.z1) ** 2, R2 = NEAR_RADIUS ** 2;
    const dist = e => Math.hypot(Math.max(e.x0 - cx, 0, cx - e.x1), Math.max(e.z0 - cz, 0, cz - e.z1));
    let pending = null;
    for (const e of this.entries) {
      const visible = e.chunk.group.visible, lod = visible && e.chunk.near === true;
      // a de longe, na primeira vez que a região aparece (barato: ~0,5 ms cada)
      if (visible && !e.far) e.far = this.#add(e, terrainGeometry(this.terrain, e.x0, e.x1, e.z0, e.z1, FAR_STEP, true));
      const wantNear = lod && dist2(e) <= R2, wantMid = lod && !wantNear;
      // o que aparece: a de perto (se pedida e pronta), senão a do meio (pronta), senão a de longe
      const show = wantNear && e.near ? e.near : (wantNear || wantMid) && e.mid ? e.mid : e.far;
      if (show !== e.shown) this.#show(e, show);      // a visibilidade só é escrita quando a malha muda
      if (show && show !== e.far) e.used = this.frame;
      if ((wantNear && !e.near) || (wantMid && !e.mid)) (pending ||= []).push(e);
    }
    if (!pending) return 0;
    pending.sort((a, b) => dist(a) - dist(b));
    const t0 = performance.now();
    for (const e of pending) {
      const near = dist2(e) <= R2, step = near ? NEAR_STEP : MID_STEP;
      const mesh = this.#add(e, terrainGeometry(this.terrain, e.x0, e.x1, e.z0, e.z1, step, near ? false : MID_DROP));
      if (near) e.near = mesh, this.nearCount++;
      else e.mid = mesh, this.midCount++;
      this.#show(e, mesh);
      e.used = this.frame;
      // o primeiro quadro (ainda na tela de carregamento) monta tudo em volta; depois, aos poucos
      if (this.frame > 1 && performance.now() - t0 > BUILD_MS) break;
    }
    if (this.nearCount > NEAR_KEEP || this.midCount > NEAR_KEEP) this.#evict();
    return pending.length;
  }

  /** O campo em volta do mapa (só durante os voos); montado na primeira vez. */
  setRim(on) {
    if (!on && !this.rim) return;
    if (!this.rim) this.chunks.parent.add(this.rim = this.#mesh(rimGeometry(this.terrain)));
    this.rim.visible = on;
  }

  /** Só uma das malhas da região aparece. */
  #show(e, mesh) {
    e.shown = mesh;
    if (e.near) e.near.visible = e.near === mesh;
    if (e.mid) e.mid.visible = e.mid === mesh;
    if (e.far) e.far.visible = e.far === mesh;
  }

  #add(e, geometry) {
    const mesh = this.#mesh(geometry);
    e.chunk.group.add(mesh);
    return mesh;
  }

  /** Descarta as malhas de perto usadas há mais tempo (as que não estão na tela), até sobrar NEAR_KEEP. */
  #evict() {
    for (const [key, count] of [['near', 'nearCount'], ['mid', 'midCount']]) {
      const old = this.entries.filter(e => e[key] && !e[key].visible).sort((a, b) => a.used - b.used);
      for (const e of old) {
        if (this[count] <= NEAR_KEEP) break;
        e[key].removeFromParent();
        e[key].geometry.dispose();
        e[key] = null;
        this[count]--;
      }
    }
  }

  #mesh(geometry) {
    const mesh = new Mesh(geometry, this.material);
    mesh.name = 'relevo';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;                 // como o chão plano: depois de ruas e prédios (menos pixels sombreados)
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;   // vértices já em coordenadas do mundo
    return mesh;
  }
}

/**
 * O campo além da malha do relevo, que só se vê voando: uma moldura em volta do quadrado de lado 2E, com a altura da borda no
 * encontro e cada vez mais perto da média dela até RIM_OUT m para fora.
 */
const RIM_OUT = 3600, RIM_STEP = 64, RIM_ROWS = [-48, 0, 90, 320, 900, RIM_OUT];
export function rimGeometry(terrain) {
  const E = terrain.coarse.meia, n = Math.round(2 * E / RIM_STEP), ring = [];
  for (let k = 0; k < n; k++) ring.push([-E + k * RIM_STEP, -E]);
  for (let k = 0; k < n; k++) ring.push([E, -E + k * RIM_STEP]);
  for (let k = 0; k < n; k++) ring.push([E - k * RIM_STEP, E]);
  for (let k = 0; k < n; k++) ring.push([-E, E - k * RIM_STEP]);
  const H = ring.map(([x, z]) => terrain.heightAt(x * 0.9999, z * 0.9999) - FAR_DROP - 0.4), mean = H.reduce((a, b) => a + b, 0) / H.length;
  const N = ring.length, R = RIM_ROWS.length, P = new Float32Array(N * R * 3), nor = new Int8Array(N * R * 3), U = new Float32Array(N * R * 2), C = new Uint8Array(N * R * 3).fill(255), I = [];
  RIM_ROWS.forEach((d, r) => ring.forEach(([x, z], i) => {
    const v = r * N + i, k = (E + d) / E, t = smooth(d, 0, RIM_OUT * 0.6), sink = d < 0 ? 5 : 0;      // a primeira fileira entra por baixo da malha
    P[v * 3] = x * k, P[v * 3 + 1] = H[i] + (mean - H[i]) * t - sink, P[v * 3 + 2] = z * k;
    nor[v * 3 + 1] = 127, U[v * 2] = x * k * UV_SCALE, U[v * 2 + 1] = z * k * UV_SCALE;
    if (r === R - 1) return;
    const a = v, b = r * N + (i + 1) % N;
    I.push(a, b, a + N, b, b + N, a + N);
  }));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3, true));
  g.setAttribute('uv', new BufferAttribute(U, 2));
  g.setAttribute('color', new BufferAttribute(C, 3, true));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

/**
 * Geometria do terreno num retângulo [x0, x1] x [z0, z1] com passo `step` (múltiplo da grade fina).
 * Células divididas pela diagonal (i, j)-(i+1, j+1), faces para cima; saia nas quatro bordas.
 * far = true: cada vértice no menor valor do terreno em volta (meio passo para cada lado) menos FAR_DROP; um número:
 * o mesmo, menos esse número (a malha do meio).
 * Sítios do relevo (terrain.sites: extras, postos, túneis): os triângulos são recortados no retângulo de cada um e só
 * a parte de fora fica, com as alturas do relevo sem os sítios (o sítio desenha o próprio piso).
 */
export function terrainGeometry(terrain, x0, x1, z0, z1, step, far) {
  const nx = Math.round((x1 - x0) / step) + 1, nz = Math.round((z1 - z0) / step) + 1;
  const border = 2 * (nx + nz) - 4, total = nx * nz + border;
  const P = new Float32Array(total * 3), N = new Int8Array(total * 3), U = new Float32Array(total * 2), C = new Uint8Array(total * 3);
  const n = { x: 0, y: 1, z: 0, gx: 0, gz: 0 };
  const half = step / 2, H = terrain.sites?.length ? (x, z) => terrain.rawHeightAt(x, z) : (x, z) => terrain.heightAt(x, z);
  const sites = (terrain.sites || []).filter(st => st.x1 > x0 - 1 && st.x0 < x1 + 1 && st.z1 > z0 - 1 && st.z0 < z1 + 1);
  for (let r = 0; r < nz; r++) {
    const z = z0 + r * step;
    for (let c = 0; c < nx; c++) {
      const x = x0 + c * step, v = r * nx + c;
      let y = H(x, z);
      if (far) {
        for (const ox of [-half, 0, half]) for (const oz of [-half, 0, half]) if (ox || oz) y = Math.min(y, H(x + ox, z + oz));
        y -= far === true ? FAR_DROP : far;
      } else y -= NEAR_DROP;
      P[v * 3] = x, P[v * 3 + 1] = y, P[v * 3 + 2] = z;
      terrain.normalAt(x, z, n);
      N[v * 3] = Math.round(n.x * 127), N[v * 3 + 1] = Math.round(n.y * 127), N[v * 3 + 2] = Math.round(n.z * 127);
      U[v * 2] = x * UV_SCALE, U[v * 2 + 1] = z * UV_SCALE;
      const t = smooth(Math.hypot(n.gx, n.gz), 0.35, 0.8);
      C[v * 3] = 255 * (1 + (DIRT[0] - 1) * t), C[v * 3 + 1] = 255 * (1 + (DIRT[1] - 1) * t), C[v * 3 + 2] = 255 * (1 + (DIRT[2] - 1) * t);
    }
  }
  const cells = (nx - 1) * (nz - 1);
  if (sites.length) return clippedGeometry(P, N, U, C, nx, nz, total, sites, terrain);
  const I = new (total > 65535 ? Uint32Array : Uint16Array)(cells * 6 + border * 6);
  let k = 0;
  for (let r = 0; r < nz - 1; r++) {
    for (let c = 0; c < nx - 1; c++) {
      const a = r * nx + c, b = a + 1, cc = a + nx, d = cc + 1;
      I[k++] = a, I[k++] = d, I[k++] = b;          // triângulo de cima (tx >= tz no TerrainField)
      I[k++] = a, I[k++] = cc, I[k++] = d;         // triângulo de baixo
    }
  }
  // saia: o contorno (sentido horário visto de cima) repetido SKIRT m abaixo, faces para fora
  const ring = [];
  for (let c = 0; c < nx; c++) ring.push(c);                                 // norte (z0), oeste -> leste
  for (let r = 1; r < nz; r++) ring.push(r * nx + nx - 1);                   // leste, norte -> sul
  for (let c = nx - 2; c >= 0; c--) ring.push((nz - 1) * nx + c);            // sul, leste -> oeste
  for (let r = nz - 2; r >= 1; r--) ring.push(r * nx);                       // oeste, sul -> norte
  const s0 = nx * nz;
  ring.forEach((v, q) => {
    const w = s0 + q;
    P[w * 3] = P[v * 3], P[w * 3 + 1] = P[v * 3 + 1] - SKIRT, P[w * 3 + 2] = P[v * 3 + 2];
    N.copyWithin(w * 3, v * 3, v * 3 + 3), U.copyWithin(w * 2, v * 2, v * 2 + 2), C.copyWithin(w * 3, v * 3, v * 3 + 3);
  });
  for (let q = 0; q < ring.length; q++) {
    const a = ring[q], b = ring[(q + 1) % ring.length], A = s0 + q, B = s0 + (q + 1) % ring.length;
    // percorrendo o contorno em sentido horário (visto de cima), (a, b, B) olha para fora
    I[k++] = a, I[k++] = b, I[k++] = B;
    I[k++] = a, I[k++] = B, I[k++] = A;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3, true));
  g.setAttribute('uv', new BufferAttribute(U, 2));
  g.setAttribute('color', new BufferAttribute(C, 3, true));
  g.setIndex(new BufferAttribute(I, 1));
  g.computeBoundingSphere();
  return g;
}

const smooth = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A mesma malha de terrainGeometry, com os triângulos recortados nos sítios (só a parte de fora fica). Os vértices
 * novos ficam nas bordas dos retângulos, com os atributos interpolados ao longo das arestas (a mesma superfície).
 * A saia das bordas da região some onde ela passa por um sítio.
 */
function clippedGeometry(P, N, U, C, nx, nz, total, sites, terrain) {
  const extra = [];                                   // vértices novos: [x, y, z, nx, ny, nz, u, v, r, g, b]
  const idx = [];
  const vert = i => ({ i, a: [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], U[i * 2], U[i * 2 + 1], C[i * 3], C[i * 3 + 1], C[i * 3 + 2]] });
  const index = v => {
    if (v.i >= 0) return v.i;
    extra.push(v.a);
    return (v.i = total + extra.length - 1);
  };
  // quase nenhum triângulo encosta num sítio: esses vão direto, sem montar polígono
  const clear = (a, b, c) => {
    const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), z0 = Math.min(az, bz, cz), z1 = Math.max(az, bz, cz);
    for (const st of sites) if (!(x1 < st.x0 || x0 > st.x1 || z1 < st.z0 || z0 > st.z1)) return false;
    return true;
  };
  const tri = (a, b, c) => {
    if (clear(a, b, c)) return void idx.push(a, b, c);
    let polys = [[vert(a), vert(b), vert(c)]];
    for (const st of sites) {
      const next = [];
      for (const poly of polys) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const v of poly) x0 = Math.min(x0, v.a[0]), x1 = Math.max(x1, v.a[0]), z0 = Math.min(z0, v.a[2]), z1 = Math.max(z1, v.a[2]);
        if (x1 < st.x0 || x0 > st.x1 || z1 < st.z0 || z0 > st.z1) next.push(poly);
        else next.push(...clipOutside(poly, st));
      }
      polys = next;
    }
    for (const poly of polys) for (let q = 1; q + 1 < poly.length; q++) idx.push(index(poly[0]), index(poly[q]), index(poly[q + 1]));
  };
  for (let r = 0; r < nz - 1; r++) {
    for (let c = 0; c < nx - 1; c++) {
      const a = r * nx + c, b = a + 1, cc = a + nx, d = cc + 1;
      tri(a, d, b), tri(a, cc, d);
    }
  }
  // saia (como em terrainGeometry), menos onde a borda passa por dentro de um sítio
  const ring = [];
  for (let c = 0; c < nx; c++) ring.push(c);
  for (let r = 1; r < nz; r++) ring.push(r * nx + nx - 1);
  for (let c = nx - 2; c >= 0; c--) ring.push((nz - 1) * nx + c);
  for (let r = nz - 2; r >= 1; r--) ring.push(r * nx);
  const s0 = nx * nz, inSite = v => !!terrain.siteAt(P[v * 3], P[v * 3 + 2]);
  ring.forEach((v, q) => {                            // vértices da saia: o contorno SKIRT m abaixo
    const w = s0 + q;
    P[w * 3] = P[v * 3], P[w * 3 + 1] = P[v * 3 + 1] - SKIRT, P[w * 3 + 2] = P[v * 3 + 2];
    N.copyWithin(w * 3, v * 3, v * 3 + 3), U.copyWithin(w * 2, v * 2, v * 2 + 2), C.copyWithin(w * 3, v * 3, v * 3 + 3);
  });
  for (let q = 0; q < ring.length; q++) {
    const a = ring[q], b = ring[(q + 1) % ring.length], A = s0 + q, B = s0 + (q + 1) % ring.length;
    if (inSite(a) || inSite(b)) continue;
    idx.push(a, b, B, a, B, A);
  }
  const n = total + extra.length;
  const P2 = new Float32Array(n * 3), N2 = new Int8Array(n * 3), U2 = new Float32Array(n * 2), C2 = new Uint8Array(n * 3);
  P2.set(P), N2.set(N), U2.set(U), C2.set(C);
  extra.forEach((a, e) => {
    const v = total + e;
    P2[v * 3] = a[0], P2[v * 3 + 1] = a[1], P2[v * 3 + 2] = a[2];
    N2[v * 3] = Math.round(a[3]), N2[v * 3 + 1] = Math.round(a[4]), N2[v * 3 + 2] = Math.round(a[5]);
    U2[v * 2] = a[6], U2[v * 2 + 1] = a[7];
    C2[v * 3] = Math.round(a[8]), C2[v * 3 + 1] = Math.round(a[9]), C2[v * 3 + 2] = Math.round(a[10]);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P2, 3));
  g.setAttribute('normal', new BufferAttribute(N2, 3, true));
  g.setAttribute('uv', new BufferAttribute(U2, 2));
  g.setAttribute('color', new BufferAttribute(C2, 3, true));
  g.setIndex(new BufferAttribute(n > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), 1));
  g.computeBoundingSphere();
  return g;
}

/** Partes do polígono convexo fora do retângulo do sítio (cada uma convexa): corta pelas quatro bordas, uma a uma. */
export function clipOutside(poly, st) {
  const planes = [[st.c, st.s, st.hu], [-st.c, -st.s, st.hu], [-st.s, st.c, st.hv], [st.s, -st.c, st.hv]];
  const out = [];
  let rest = poly;
  for (const [ax, az, h] of planes) {
    const f = v => ax * (v.a[0] - st.x) + az * (v.a[2] - st.z) - h;   // > 0: do lado de fora desta borda
    const o = [], i = [];
    for (let k = 0; k < rest.length; k++) {
      const p = rest[k], q = rest[(k + 1) % rest.length], fp = f(p), fq = f(q);
      (fp > 0 ? o : i).push(p);
      if ((fp > 0) !== (fq > 0)) {
        const t = fp / (fp - fq), m = { i: -1, a: p.a.map((x, j) => x + (q.a[j] - x) * t) };
        o.push(m), i.push(m);
      }
    }
    if (o.length >= 3) out.push(o);
    rest = i;
    if (rest.length < 3) return out;
  }
  return out;                                         // o que sobrou está dentro do sítio: sai
}
