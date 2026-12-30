import {
  Mesh, InstancedMesh, BufferGeometry, Float32BufferAttribute, BoxGeometry, CylinderGeometry,
  ConeGeometry, SphereGeometry, MeshStandardMaterial, MeshBasicMaterial, DoubleSide, Color,
  Matrix4, Quaternion, Vector3, Euler, AdditiveBlending,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { surface } from '../../surfaces.js';
import { leafTint } from '../../flora.js';
import { SeaWater, SEA_Y } from './SeaWater.js';
import { ROAD_Y } from './Curbs.js';
import { Boat, BOAT_KINDS } from './Boat.js';
import { seededRandom } from '../../../utils/MathUtils.js';

/**
 * Litoral da Enseada do Sol (dados de tools/gerar_praia.py): mar com ondas, areia, espuma na beira,
 * pier de madeira com um barquinho amarrado, coqueiros, guarda-sóis, quiosques, morros cobertos de mata
 * e o farol na ponta da enseada. Também define o piso (areia, rampa e deck do pier) e os limites da
 * área jogável (a cidade, a estrada da serra e, a pé, o pier sobre o mar).
 */
export { SEA_Y };
const SAND_Y = 0.03, PROMENADE_Y = ROAD_Y + 0.15;      // o calçadão tem a altura das calçadas (StreetSurfaces.buildPlazas)
const DECK_Y = 1.15, RAMP = 7;
const HEAD = { half: 8, depth: 9 };          // "T" no fim do pier
const KIOSK_COLORS = ['#0a9396', '#ee6c4d', '#ffb703', '#2a7fb8', '#d1495b', '#5fa052'], BOTTLES = ['#2f7d4f', '#b5651d', '#d9b13b', '#8c2f39'];
const UMBRELLA_COLORS = [0xd93a2b, 0xf2c230, 0x2a7fd4, 0x2fa65a, 0xf07a26, 0xf2f2ee];

export class Coast {
  /** @param boatModel lancha (glTF) carregada com o mapa, ou null */
  constructor(map, L, boatModel = null) {
    this.map = map;
    this.boatModel = boatModel;
    this.shore = L.costa;
    this.orla = L.orla;
    this.promenade = L.calcadao;             // de que x a que x vai o calçadão
    this.pier = L.pier;
    const free = ([x, z]) => !map.airport?.layout.reserved(x, z, 4);      // a via do aeroporto atravessa a praia
    this.palms = L.coqueiros.filter(free);
    this.umbrellas = L.guardasois.filter(free);
    this.kiosks = L.quiosques.filter(free);
    this.hills = L.morros.map(([x, z, rx, h, rz]) => ({ x, z, rx, h, rz }));
    this.lighthouse = L.farol;
    this.lim = L.limites;
    const p = this.pier;
    this.pierEnd = p.z + p.comprimento;
    this.animated = [];
    // pier visto do mar (para o barco bater): [x0, x1, z0, z1] do deck e da ponta em "T"
    this.pierRects = [
      [p.x - p.largura / 2, p.x + p.largura / 2, this.shoreZ(p.x) - 6, this.pierEnd - HEAD.depth],
      [p.x - HEAD.half, p.x + HEAD.half, this.pierEnd - HEAD.depth, this.pierEnd],
    ];
  }

  // ------------------------------------------------------------------ consultas
  /** z da linha d'água (ou da borda da areia) em x, interpolando a polilinha ordenada por x. */
  #along(list, x) {
    if (x <= list[0][0]) return list[0][1];
    for (let i = 1; i < list.length; i++) {
      const [x1, z1] = list[i];
      if (x <= x1) {
        const [x0, z0] = list[i - 1];
        return z0 + (z1 - z0) * (x - x0) / (x1 - x0);
      }
    }
    return list[list.length - 1][1];
  }
  shoreZ(x) { return this.#along(this.shore, x); }
  orlaZ(x) { return this.#along(this.orla, x); }

  /** Altura dos morros (sem o relevo miúdo): usada para pôr o farol e a mata em cima deles. */
  hillHeight(x, z) {
    let h = 0;
    for (const m of this.hills) {
      const q = ((x - m.x) / m.rx) ** 2 + ((z - m.z) / m.rz) ** 2;
      if (q < 1) h = Math.max(h, m.h * Math.pow(1 - q, 0.75));
    }
    return h;
  }

  #onPier(x, z) {
    const p = this.pier;
    if (z < p.z || z > this.pierEnd) return false;
    if (Math.abs(x - p.x) <= p.largura / 2) return true;
    return z > this.pierEnd - HEAD.depth && Math.abs(x - p.x) <= HEAD.half;
  }

  #deckHeight(z) {
    const t = (z - this.pier.z) / RAMP;
    return t >= 1 ? DECK_Y : SAND_Y + (DECK_Y - SAND_Y) * Math.max(0, t);
  }

  /** Construções e árvores geradas não ficam dentro dos morros. */
  blocks(x, z) {
    return this.hillHeight(x, z) > 2.5;
  }

  /** Piso: deck e rampa do pier e areia (o calçadão é um piso de praça do mapa). */
  surface(x, z, out) {
    if (this.#onPier(x, z)) {
      out.onRoad = true;
      out.height = this.#deckHeight(z);
      return;
    }
    if (out.onRoad) return;
    if (z > this.orlaZ(x) + 0.2) out.height = Math.max(out.height, SAND_Y);
  }

  /**
   * Fora da área jogável? Na água (o carro assim que molha as rodas; a pé, depois de entrar um pouco),
   * além das pontas da cidade ou fora do corredor da estrada da serra. O pier é área jogável (a pé);
   * quem cai dele na água também volta. O jogo leva o jogador de volta para trás (Boundary).
   */
  isOutside(x, z, onFoot) {
    const L = this.lim;
    if (this.#onPier(x, z)) return false;
    if (z - this.shoreZ(x) > (onFoot ? 4 : 1.5)) return true;
    if (z < L.zNorte) return nearestOnPolyline(L.serra, x, z).d > L.serraMeia + 6;
    return Math.abs(x) > L.x + 6;
  }

  /** Mar em (x, z), para quem pesca da areia ou do pier (ver Town.waterAt); o pier e a areia molhada não contam. */
  waterAt(x, z) {
    const distance = z - this.shoreZ(x);
    if (distance < 4 || this.#onPier(x, z)) return null;
    return { y: this.sea.heightAt(x, z, performance.now() / 1000), distance, fresh: false };
  }

  /** O barco foi longe demais mar adentro (o jogo traz de volta para trás, como em terra). */
  isOutsideBoat(x, z) {
    return z - this.shoreZ(x) > 700 || Math.abs(x) > 1600;
  }

  /** Onde dá para descer do barco: no deck do pier (ao lado do barco) ou na areia, se estiver na beira. */
  landingFor(x, z) {
    const p = this.pier, inset = 0.7;
    for (const r of this.pierRects) {
      const qx = Math.max(r[0] + inset, Math.min(r[1] - inset, x)), qz = Math.max(Math.max(r[2], this.shoreZ(p.x) + 1) + inset, Math.min(r[3] - inset, z));
      if (Math.hypot(x - qx, z - qz) < 3.2) return { x: qx, z: qz, y: DECK_Y };
    }
    const shore = this.shoreZ(x);
    if (z - shore < 10) return { x, z: shore - 2, y: 0.03 };
    return null;
  }

  /** Rede de segurança bem além da área jogável (normalmente quem sai já foi levado de volta antes). */
  limit(b) {
    const L = this.lim, M = 40;
    if (Math.abs(b.x) > L.x + M) b.x = Math.sign(b.x) * (L.x + M), b.vx = 0;
    if (b.z < L.zNorte - M) {
      const q = nearestOnPolyline(L.serra, b.x, b.z);
      if (q.d > L.serraMeia + M) {
        const k = (L.serraMeia + M) / q.d;
        b.x = q.x + (b.x - q.x) * k, b.z = q.z + (b.z - q.z) * k, b.vx = b.vz = 0;
      }
    }
    const water = this.shoreZ(b.x) + this.pier.comprimento + 60;   // além da ponta do pier (quem cai dele volta pelo Boundary)
    if (b.z > water) b.z = water, b.vz = Math.min(0, b.vz);
  }

  // ------------------------------------------------------------------ construção
  *buildSteps() {
    const g = this.map.group;
    this.#buildSea(g);
    yield;
    this.#buildSand(g);
    yield;
    this.#buildSeawall(g);
    yield;
    this.#buildPier(g);
    yield;
    this.#buildBoat(g);
    yield;
    this.#buildPalms(g);
    yield;
    this.#buildBeachStuff(g);
    yield;
    this.#buildHills(g);
    yield;
    this.#buildLighthouse(g);
    yield;
  }

  /** Depois do freezeStatic do mapa: o que se mexe volta a atualizar a matriz. */
  unfreeze() {
    for (const o of this.animated) o.traverse(c => { c.matrixAutoUpdate = c.matrixWorldAutoUpdate = true; });
  }

  #buildSea(group) {
    // mar até o horizonte, a partir da linha d'água (as ondas de perto ficam na grade do SeaWater)
    const far = 6000, pts = [[-7000, this.shore[0][1]], ...this.shore, [7000, this.shore[this.shore.length - 1][1]]];
    const pos = [], idx = [];
    for (const [x, z] of pts) pos.push(x, 0, z - 1.2, x, 0, far);
    for (let i = 0; i < pts.length - 1; i++) {
      const n0 = i * 2, f0 = n0 + 1, n1 = n0 + 2, f1 = n0 + 3;
      idx.push(n0, f0, n1, n1, f0, f1);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.sea = new SeaWater(x => this.shoreZ(x), geo);
    this.map.seaClip = this.sea.clip;                 // o gramado some depois da linha d'água
    const bed = new Mesh(geo.clone().translate(0, -1.6, 0), new MeshStandardMaterial({ color: 0x3a5550, roughness: 1 }));   // fundo do mar
    group.add(bed, this.sea.far, this.sea.near);
    this.animated.push(this.sea.near);
  }

  #buildSand(group) {
    const xs = this.orla.map(p => p[0]), pos = [], col = [], uv = [], idx = [];
    const rows = [x => this.orlaZ(x), x => this.shoreZ(x) - 10, x => this.shoreZ(x) + 14];
    const shade = [[1, 1, 1], [0.97, 0.95, 0.9], [0.68, 0.62, 0.52]];   // seca perto da orla, molhada na beira
    for (const x of xs) {
      rows.forEach((f, r) => {
        const z = f(x);
        pos.push(x, SAND_Y, z), uv.push(x / 7, z / 7), col.push(...shade[r]);
      });
    }
    for (let i = 0; i < xs.length - 1; i++) for (let r = 0; r < 2; r++) {
      const a = i * 3 + r, b = a + 3, c = a + 1, d = b + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const tex = createCanvasTexture(256, 256, (c, w, h) => noiseFill(c, w, h, '#dcc8a0', 9e3, 0.09));
    const sand = new Mesh(geo, surface(new MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 'areia'));
    sand.receiveShadow = true;
    group.add(sand);
  }

  /** Borda do calçadão: guia de concreto entre a pedra portuguesa e a areia (uma malha só, sem colisão: o carro desce). */
  #buildSeawall(group) {
    const [xa, xb] = this.promenade, pts = this.orla.filter(([x]) => x >= xa && x <= xb), pos = [], idx = [];
    const top = PROMENADE_Y + 0.03, W = 0.4;
    for (const [x, z] of pts) pos.push(x, PROMENADE_Y - 0.05, z - W / 2, x, top, z - W / 2, x, top, z - W / 2, x, top, z + W / 2, x, top, z + W / 2, x, 0, z + W / 2);
    for (let i = 0; i < pts.length - 1; i++) for (const r of [0, 2, 4]) {
      const a = i * 6 + r, b = a + 1, c = a + 6, d = a + 7;
      idx.push(a, b, c, b, d, c);   // (de frente para a rua, para cima e para o mar)
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const wall = new Mesh(geo, surface(new MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.9 }), 'desgaste'));
    wall.receiveShadow = true;
    group.add(wall);
  }

  #buildPier(group) {
    const p = this.pier, w = p.largura, x0 = p.x, z0 = p.z, end = this.pierEnd;
    const planks = createCanvasTexture(128, 128, (c, wd, h) => {
      noiseFill(c, wd, h, '#8a6440', 3e3, 0.15);
      c.fillStyle = 'rgba(40,24,10,.55)';
      for (let y = 0; y < h; y += 32) c.fillRect(0, y, wd, 3);           // frestas entre as tábuas
      c.fillStyle = 'rgba(255,230,190,.08)';
      for (let i = 0; i < 40; i++) c.fillRect(Math.random() * wd, Math.random() * h, 18, 1);
    }, 1, 1);
    const wood = new MeshStandardMaterial({ map: planks, roughness: 0.85 });   // 1 m de textura = 4 tábuas de 25 cm
    const darkWood = new MeshStandardMaterial({ color: 0x5c4129, roughness: 0.9 });
    const deck = [], posts = [];
    const deckLen = end - z0 - RAMP - HEAD.depth;
    // rampa, deck e o "T" (UV em metros: 4 tábuas por metro)
    const ramp = uvMeters(new BoxGeometry(w, 0.16, Math.hypot(RAMP, DECK_Y - SAND_Y)), w / 2, RAMP);
    ramp.rotateX(-Math.atan2(DECK_Y - SAND_Y, RAMP)), ramp.translate(x0, (SAND_Y + DECK_Y) / 2 - 0.08, z0 + RAMP / 2);
    deck.push(ramp);
    deck.push(uvMeters(new BoxGeometry(w, 0.18, deckLen), w / 2, deckLen).translate(x0, DECK_Y - 0.09, z0 + RAMP + deckLen / 2));
    deck.push(uvMeters(new BoxGeometry(HEAD.half * 2, 0.18, HEAD.depth), HEAD.half, HEAD.depth).translate(x0, DECK_Y - 0.09, end - HEAD.depth / 2));
    // estacas e guarda-corpo
    const pile = (x, z) => posts.push(new CylinderGeometry(0.15, 0.17, DECK_Y + 1.6, 8).translate(x, DECK_Y / 2 - 0.8, z));
    for (let z = z0 + RAMP; z < end - HEAD.depth; z += 5) for (const s of [-1, 1]) pile(x0 + s * (w / 2 - 0.1), z);
    for (const [dx, dz] of [[-1, 0], [1, 0], [-1, 1], [1, 1], [-0.5, 1], [0.5, 1]]) pile(x0 + dx * (HEAD.half - 0.15), end - HEAD.depth + dz * (HEAD.depth - 0.15));
    const rail = (xa, za, xb, zb) => {
      const len = Math.hypot(xb - xa, zb - za), ang = Math.atan2(xb - xa, zb - za);
      deck.push(uvMeters(new BoxGeometry(0.1, 0.1, len), 0.1, len / 2).rotateY(ang).translate((xa + xb) / 2, DECK_Y + 1.0, (za + zb) / 2));
      for (let t = 0; t <= len; t += 2.5) {
        const k = t / len;
        posts.push(new BoxGeometry(0.09, 1.0, 0.09).translate(xa + (xb - xa) * k, DECK_Y + 0.5, za + (zb - za) * k));
      }
    };
    const zHead = end - HEAD.depth;
    for (const s of [-1, 1]) rail(x0 + s * (w / 2 - 0.05), z0 + RAMP, x0 + s * (w / 2 - 0.05), zHead);
    rail(x0 - w / 2, zHead, x0 - HEAD.half + 0.05, zHead);
    rail(x0 + w / 2, zHead, x0 + HEAD.half - 0.05, zHead);
    rail(x0 - HEAD.half + 0.05, zHead, x0 - HEAD.half + 0.05, end - 0.05);
    rail(x0 - HEAD.half + 0.05, end - 0.05, x0 + HEAD.half - 0.05, end - 0.05);
    rail(x0 + HEAD.half - 0.05, end - 0.05, x0 + HEAD.half - 0.05, end - 4.2);   // abertura para descer no barco
    // postes de luz
    const lampPosts = [], globes = [];
    for (let z = z0 + RAMP + 20; z < end; z += 40) {
      lampPosts.push(new CylinderGeometry(0.06, 0.08, 3.2, 6).translate(x0 - w / 2 + 0.2, DECK_Y + 1.6, z));
      this.map.lamps?.add(x0 - w / 2 + 0.2, DECK_Y + 3.3, z, 12);
      globes.push(new SphereGeometry(0.22, 10, 8).translate(x0 - w / 2 + 0.2, DECK_Y + 3.3, z));
    }
    // frades na entrada: a pé passa, de carro não
    for (const dx of [-1.6, 0, 1.6]) {
      posts.push(new CylinderGeometry(0.17, 0.19, 0.9, 10).translate(x0 + dx, 0.45, z0 - 0.6));
      this.map.addCircle([x0 + dx, z0 - 0.6, 0.18]);
    }
    // laterais do pier sobre a areia (o carro não entra por baixo)
    const sandEnd = this.shoreZ(x0), half = (sandEnd - z0) / 2;
    for (const s of [-1, 1]) this.map.addObstacle([x0 + s * (w / 2 + 0.15), z0 + half, 1, 0, 0.15, half]);

    group.add(new Mesh(mergeGeometries(deck), wood), new Mesh(mergeGeometries([...posts, ...lampPosts]), darkWood));
    this.lampMaterial = new MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xffe2a0, emissiveIntensity: 0.1 });
    group.add(new Mesh(mergeGeometries(globes), this.lampMaterial));
    group.children.slice(-3).forEach(m => { m.castShadow = m.receiveShadow = true; });
    [...deck, ...posts, ...lampPosts, ...globes].forEach(gm => gm.dispose());
  }

  /** Lancha (Boat.js) atracada ao lado da ponta do pier, de proa para o mar. */
  #buildBoat(group) {
    const p = this.pier, kind = this.boatModel ? BOAT_KINDS.speedboat : BOAT_KINDS.fishing;
    this.vessel = new Boat(this, {
      x: p.x + HEAD.half + kind.beam / 2 + 0.45, z: this.pierEnd - kind.length / 2 - 0.2, h: 0,
      rope: [p.x + HEAD.half - 0.15, DECK_Y + 0.05, this.pierEnd - 0.4],
    }, this.boatModel);
    group.add(this.vessel.root, this.vessel.rope);
    this.animated.push(this.vessel.root);
  }

  #buildPalms(group) {
    const rand = seededRandom(33);
    for (const [x, z, s] of this.palms) {
      const turn = rand() * Math.PI * 2, v = rand();
      this.map.flora.add('palm', x, 0, z, 1.3 * s, turn, leafTint(v, 0.6), 1.35 * s * (0.92 + v * 0.16), group);
      this.map.addCircle([x, z, 0.3 * s]);
    }
  }

  #buildBeachStuff(group) {
    // guarda-sóis
    const n = this.umbrellas.length;
    const poles = new InstancedMesh(new CylinderGeometry(0.03, 0.03, 2.3, 5).translate(0, 1.15, 0), new MeshStandardMaterial({ color: 0xdedede, roughness: 0.5 }), n);
    const tops = new InstancedMesh(new ConeGeometry(1.35, 0.5, 10, 1, true).translate(0, 2.3, 0), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: DoubleSide }), n);
    const m = new Matrix4(), q = new Quaternion(), e = new Euler(), pos = new Vector3(), one = new Vector3(1, 1, 1), c = new Color(), rand = seededRandom(12);
    this.umbrellas.forEach(([x, z, k], i) => {
      m.compose(pos.set(x, 0, z), q.setFromEuler(e.set((rand() - 0.5) * 0.2, 0, (rand() - 0.5) * 0.2)), one);
      poles.setMatrixAt(i, m), tops.setMatrixAt(i, m), tops.setColorAt(i, c.set(UMBRELLA_COLORS[k % UMBRELLA_COLORS.length]));
      this.map.addCircle([x, z, 0.12]);
    });
    tops.castShadow = true;
    for (const im of [poles, tops]) im.computeBoundingSphere(), group.add(im);

    this.#buildKiosks(group);
  }

  /** Quiosques: estrado de madeira, balcão colorido com banquetas, prateleira, esteios e telhado de palha em duas águas. */
  #buildKiosks(group) {
    const wood = [], roofs = [], counters = [], c = new Color(), rand = seededRandom(77);
    const paint = (geo, hex) => {                    // cor por vértice: os balcões de todos os quiosques numa malha só
      const n = geo.attributes.position.count, col = new Float32Array(n * 3);
      c.set(hex);
      for (let i = 0; i < n; i++) col[i * 3] = c.r, col[i * 3 + 1] = c.g, col[i * 3 + 2] = c.b;
      return geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    };
    this.kiosks.forEach(([x, z], k) => {
      const color = KIOSK_COLORS[k % KIOSK_COLORS.length], long = 5.2 + rand() * 1.6, deep = 4.2;
      wood.push(new BoxGeometry(long + 1, 0.16, deep + 1.6).translate(x, SAND_Y + 0.06, z));
      for (const dx of [-1, 0, 1]) for (const dz of [-1, 1]) wood.push(new CylinderGeometry(0.09, 0.11, 2.7, 6).translate(x + dx * long / 2, 1.4, z + dz * deep / 2));
      for (const dz of [-1, 1]) wood.push(new BoxGeometry(long + 0.5, 0.12, 0.12).translate(x, 2.7, z + dz * deep / 2));
      const front = (sx, sy, sz, dx, y, dz, hex) => counters.push(paint(new BoxGeometry(sx, sy, sz).translate(x + dx, y, z + dz), hex));
      // balcão em U (de frente para a avenida e para o mar), tampo, prateleira com garrafas, geladeira e placa
      for (const dz of [-1.15, 1.15]) front(long - 1.6, 0.95, 0.3, 0, 0.62, dz, color), front(long - 1.3, 0.07, 0.6, 0, 1.12, dz, '#8a6440');
      front(0.3, 0.95, 2.1, -(long - 1.6) / 2 + 0.15, 0.62, 0, color);
      front(0.7, 1.7, 0.7, (long - 1.6) / 2 - 0.5, 1.0, 0, '#eef2f3');
      front(1.7, 0.05, 0.3, -0.3, 1.75, 0, '#8a6440');
      for (let b = 0; b < 7; b++) front(0.08, 0.26, 0.08, -1 + b * 0.23, 1.9, 0, BOTTLES[b % BOTTLES.length]);
      front(2.6, 0.5, 0.06, 0, 2.45, -deep / 2 - 0.1, color);
      for (const dz of [-1.95, 1.95]) for (let b = 0; b < 4; b++) {
        const sx = (b - 1.5) * (long - 2) / 4;
        counters.push(paint(new CylinderGeometry(0.19, 0.19, 0.07, 8).translate(x + sx, 0.86, z + dz), color));
        counters.push(paint(new CylinderGeometry(0.035, 0.05, 0.72, 5).translate(x + sx, 0.5, z + dz), '#5c4129'));
      }
      // telhado: duas águas (prisma de 4 lados deitado)
      const L = long + 1.6, D = deep + 1.8, roof = new CylinderGeometry(0.02, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).scale(L, 1.7, D);
      roofs.push(roof.translate(x, 3.5, z));
      this.map.addObstacle([x, z, 1, 0, long / 2 + 0.1, deep / 2 + 0.1]);
    });
    if (!wood.length) return;
    const straw = createCanvasTexture(128, 128, (c2, w, h) => {
      noiseFill(c2, w, h, '#c4a05a', 4e3, 0.18);
      c2.strokeStyle = 'rgba(90,60,20,.35)';
      for (let i = 0; i < 70; i++) c2.beginPath(), c2.moveTo(Math.random() * w, 0), c2.lineTo(Math.random() * w, h), c2.stroke();
    }, 2, 2);
    const meshes = [
      new Mesh(mergeGeometries(wood), new MeshStandardMaterial({ color: 0x9a6b3c, roughness: 0.85 })),
      new Mesh(mergeGeometries(counters), new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })),
      new Mesh(mergeGeometries(roofs), new MeshStandardMaterial({ map: straw, roughness: 1, flatShading: true, side: DoubleSide })),
    ];
    for (const m of meshes) m.castShadow = m.receiveShadow = true, group.add(m);
    [...wood, ...counters, ...roofs].forEach(gm => gm.dispose());
  }

  #buildHills(group) {
    const rand = seededRandom(808), pos = [], col = [], idx = [];
    const grass = new Color(0x4b7a33), forest = new Color(0x24502a), rock = new Color(0x7d786c), c = new Color();
    const NR = 12, NS = 40;
    for (const m of this.hills) {
      const base = pos.length / 3;
      for (let r = 0; r <= NR; r++) for (let s = 0; s < NS; s++) {
        const t = r / NR, a = s / NS * Math.PI * 2, edge = r === NR;
        const rr = edge ? 1.03 : t * (1 + (rand() - 0.5) * 0.08);
        const x = m.x + Math.cos(a) * m.rx * rr, z = m.z + Math.sin(a) * m.rz * rr;
        const h = edge ? -1 : m.h * Math.pow(Math.max(0, 1 - t * t), 0.75) * (1 + (rand() - 0.5) * 0.16 * (r > 0 ? 1 : 0));
        pos.push(x, h, z);
        const k = h / m.h;
        c.copy(grass).lerp(forest, Math.min(1, k * 1.8 + rand() * 0.3));
        if (k > 0.78 && rand() < 0.5) c.lerp(rock, 0.6);
        col.push(c.r, c.g, c.b);
      }
      for (let r = 0; r < NR; r++) for (let s = 0; s < NS; s++) {
        const a = base + r * NS + s, b = base + r * NS + (s + 1) % NS, d = a + NS, e = b + NS;
        idx.push(a, b, d, b, e, d);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const hills = new Mesh(geo, surface(new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 'morro'));
    hills.receiveShadow = true;
    group.add(hills);

    // mata atlântica por cima dos morros 
    const spots = [];
    for (const m of this.hills) {
      const count = Math.round(m.rx * m.rz / 170);
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2, t = Math.sqrt(rand()) * 0.93;
        const x = m.x + Math.cos(a) * m.rx * t, z = m.z + Math.sin(a) * m.rz * t, h = this.hillHeight(x, z);
        if (h > 3 && z < this.shoreZ(x) - 5) spots.push([x, h, z]);
      }
    }
    for (const [x, y, z] of spots) {
      const v = rand(), t = rand(), k = 1.35 + rand() * 0.9;
      this.map.flora.add(v < 0.12 ? 'palm' : v < 0.5 ? 'tree' : v < 0.8 ? 'tall' : 'wide', x, y - 0.8, z, k, t * 6.28, leafTint(t, v), k * (0.9 + 0.25 * t), group);
    }
  }

  #buildLighthouse(group) {
    const [x, z] = this.lighthouse, y = this.hillHeight(x, z) - 0.5;
    const bands = createCanvasTexture(16, 128, (c, w, h) => {
      for (let i = 0; i < 6; i++) c.fillStyle = i % 2 ? '#c8222a' : '#f4f2ec', c.fillRect(0, i * h / 6, w, h / 6);
    }, 1, 1);
    const tower = new Mesh(new CylinderGeometry(1.1, 1.7, 15, 18), new MeshStandardMaterial({ map: bands, roughness: 0.6 }));
    tower.position.set(x, y + 7.5, z);
    const gallery = new Mesh(new CylinderGeometry(1.8, 1.8, 0.3, 18), new MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 }));
    gallery.position.set(x, y + 15.1, z);
    this.lantern = new MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xffe08a, emissiveIntensity: 0.2, roughness: 0.2 });
    const lantern = new Mesh(new CylinderGeometry(0.95, 0.95, 1.6, 14), this.lantern);
    lantern.position.set(x, y + 16.05, z);
    const roof = new Mesh(new ConeGeometry(1.25, 1.3, 14), new MeshStandardMaterial({ color: 0xb81f26, roughness: 0.5 }));
    roof.position.set(x, y + 17.5, z);
    tower.castShadow = true;
    group.add(tower, gallery, lantern, roof);
    // facho de luz girando (só à noite)
    const beamGeo = new CylinderGeometry(0.4, 9, 160, 16, 1, true);
    beamGeo.rotateZ(-Math.PI / 2), beamGeo.translate(80, 0, 0);
    this.beam = new Mesh(beamGeo, new MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0.12, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, forceSinglePass: true, fog: false }));
    this.beam.position.set(x, y + 16.05, z);
    this.beam.visible = false;
    group.add(this.beam);
    this.animated.push(this.beam);
  }

  // ------------------------------------------------------------------ animação e noite
  update(t, camera) {
    this.sea?.update(t, camera);
    const dt = Math.min(0.05, Math.max(0, t - (this.lastT ?? t)));
    this.lastT = t;
    if (this.vessel && !this.vessel.piloted) this.vessel.step(dt, 0, 0, t);
    if (this.beam?.visible) this.beam.rotation.y = t * 0.8;
  }

  setNight(night) {
    this.sea?.setNight(night);
    this.vessel?.setNight(night);
    if (this.lantern) this.lantern.emissiveIntensity = night ? 3 : 0.2;
    if (this.lampMaterial) this.lampMaterial.emissiveIntensity = night ? 2.4 : 0.1;
    if (this.beam) this.beam.visible = night;
  }

  // ------------------------------------------------------------------ minimapa e mapa do GPS
  drawMap(g, P, k) {
    g.save();
    // mar
    const sea = [...this.shore];
    g.fillStyle = '#2b6f96';
    g.beginPath();
    sea.forEach(([x, z], i) => { const [px, py] = P(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
    for (const [x, z] of [[1800, 3000], [-1800, 3000]]) { const [px, py] = P(x, z); g.lineTo(px, py); }
    g.closePath(), g.fill();
    // areia
    g.fillStyle = '#d8c28e';
    g.beginPath();
    this.orla.forEach(([x, z], i) => { const [px, py] = P(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
    for (let i = this.orla.length - 1; i >= 0; i--) { const x = this.orla[i][0], [px, py] = P(x, this.shoreZ(x)); g.lineTo(px, py); }
    g.closePath(), g.fill();
    // morros
    g.fillStyle = 'rgba(38,78,40,.95)';
    for (const m of this.hills) {
      const [cx, cy] = P(m.x, m.z), [ex] = P(m.x + m.rx, m.z), [, ey] = P(m.x, m.z + m.rz);
      g.beginPath(), g.ellipse(cx, cy, Math.abs(ex - cx), Math.abs(ey - cy), 0, 0, Math.PI * 2), g.fill();
    }
    // pier
    const p = this.pier, [ax, ay] = P(p.x, p.z), [bx, by] = P(p.x, this.pierEnd), [hx0, hy0] = P(p.x - HEAD.half, this.pierEnd - HEAD.depth), [hx1, hy1] = P(p.x + HEAD.half, this.pierEnd);
    g.strokeStyle = '#8a6440', g.lineWidth = Math.max(2, p.largura * k), g.lineCap = 'butt';
    g.beginPath(), g.moveTo(ax, ay), g.lineTo(bx, by), g.stroke();
    g.fillStyle = '#8a6440', g.fillRect(Math.min(hx0, hx1), Math.min(hy0, hy1), Math.abs(hx1 - hx0), Math.abs(hy1 - hy0));
    g.restore();
  }
}

// ---------------------------------------------------------------------- geometria

/** Ajusta as UV de uma caixa para "metros" (textura de 1 m repetindo). */
function uvMeters(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}


/** Ponto mais próximo numa polilinha [[x, z], ...] e a distância até ele. */
function nearestOnPolyline(P, x, z) {
  let best = { d: Infinity, x: 0, z: 0 };
  for (let i = 1; i < P.length; i++) {
    const [x0, z0] = P[i - 1], [x1, z1] = P[i], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz;
    const t = L2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2)) : 0;
    const px = x0 + dx * t, pz = z0 + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  return best;
}

