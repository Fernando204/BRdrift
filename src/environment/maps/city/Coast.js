import {
  Group, Mesh, InstancedMesh, BufferGeometry, Float32BufferAttribute, PlaneGeometry, BoxGeometry, CylinderGeometry,
  ConeGeometry, SphereGeometry, IcosahedronGeometry, MeshStandardMaterial, MeshBasicMaterial, DoubleSide, Color,
  Matrix4, Quaternion, Vector3, Vector2, Euler, AdditiveBlending, NoColorSpace,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { seededRandom } from '../../../utils/MathUtils.js';

/**
 * Litoral da Enseada do Sol (dados de tools/gerar_praia.py): mar com ondas, areia, espuma na beira,
 * pier de madeira com um barquinho amarrado, coqueiros, guarda-sóis, quiosques, morros cobertos de mata
 * e o farol na ponta da enseada. Também define o piso (areia, rampa e deck do pier) e os limites da
 * área jogável (a cidade, a estrada da serra e, a pé, o pier sobre o mar).
 */
export const SEA_Y = 0.12;
const SAND_Y = 0.03, PROMENADE_Y = 0.045;
const DECK_Y = 1.15, RAMP = 7;
const HEAD = { half: 8, depth: 9 };          // "T" no fim do pier
const UMBRELLA_COLORS = [0xd93a2b, 0xf2c230, 0x2a7fd4, 0x2fa65a, 0xf07a26, 0xf2f2ee];

export class Coast {
  constructor(map, L) {
    this.map = map;
    this.shore = L.costa;
    this.orla = L.orla;
    this.pier = L.pier;
    this.palms = L.coqueiros;
    this.umbrellas = L.guardasois;
    this.kiosks = L.quiosques;
    this.hills = L.morros.map(([x, z, rx, h, rz]) => ({ x, z, rx, h, rz }));
    this.lighthouse = L.farol;
    this.lim = L.limites;
    const p = this.pier;
    this.pierEnd = p.z + p.comprimento;
    this.animated = [];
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

  /** Piso: deck e rampa do pier, calçadão da orla e areia. */
  surface(x, z, out) {
    if (this.#onPier(x, z)) {
      out.onRoad = true;
      out.height = this.#deckHeight(z);
      return;
    }
    if (out.onRoad) return;
    const o = this.orlaZ(x);
    if (z > o) out.height = Math.max(out.height, SAND_Y);
    else if (z > o - 9.8) out.height = Math.max(out.height, PROMENADE_Y);
  }

  /**
   * Área jogável: a cidade (entre os morros e o mar), a estrada da serra até o túnel e, a pé, o pier.
   * O carro não passa dos frades na entrada do pier.
   */
  limit(b) {
    const L = this.lim, p = this.pier;
    if (this.#onPier(b.x, b.z) && b.z > this.shoreZ(b.x) - 2) {
      const head = b.z > this.pierEnd - HEAD.depth, half = (head ? HEAD.half : p.largura / 2) - 0.35;
      const nx = Math.max(p.x - half, Math.min(p.x + half, b.x));
      if (nx !== b.x) b.x = nx, b.vx = 0;
      if (b.z > this.pierEnd - 0.35) b.z = this.pierEnd - 0.35, b.vz = Math.min(0, b.vz);
      return;
    }
    if (b.z < L.zNorte) {   // serra: só o corredor da estrada
      const q = nearestOnPolyline(L.serra, b.x, b.z);
      if (q.d > L.serraMeia) {
        if (b.z > L.zNorte - 15 && Math.abs(b.x - q.x) > L.serraMeia) {
          b.z = L.zNorte, b.vz = Math.max(0, b.vz);
        } else {
          const k = L.serraMeia / q.d;
          b.x = q.x + (b.x - q.x) * k, b.z = q.z + (b.z - q.z) * k;
          b.vx *= 0.3, b.vz *= 0.3;
        }
      }
    } else if (Math.abs(b.x) > L.x) {
      b.x = Math.sign(b.x) * L.x, b.vx *= -0.3;
    }
    const water = this.shoreZ(b.x) - 1.5;   // a beira do mar
    if (b.z > water && !(this.#onPier(b.x, b.z))) b.z = water, b.vz = Math.min(0, b.vz);
  }

  // ------------------------------------------------------------------ construção
  build() {
    const g = this.map.group;
    this.#buildSea(g);
    this.#buildSand(g);
    this.#buildPier(g);
    this.#buildBoat(g);
    this.#buildPalms(g);
    this.#buildBeachStuff(g);
    this.#buildHills(g);
    this.#buildLighthouse(g);
  }

  /** Depois do freezeStatic do mapa: o que se mexe volta a atualizar a matriz. */
  unfreeze() {
    for (const o of this.animated) o.traverse(c => { c.matrixAutoUpdate = c.matrixWorldAutoUpdate = true; });
  }

  #buildSea(group) {
    const far = 6000, pts = [[-7000, this.shore[0][1]], ...this.shore, [7000, this.shore[this.shore.length - 1][1]]];
    const pos = [], uv = [], idx = [];
    for (const [x, z] of pts) {
      pos.push(x, SEA_Y, z - 1.2, x, SEA_Y, far);
      uv.push(x / 60, (z - 1.2) / 60, x / 60, far / 60);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const n0 = i * 2, f0 = n0 + 1, n1 = n0 + 2, f1 = n0 + 3;
      idx.push(n0, f0, n1, n1, f0, f1);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const waves = createCanvasTexture(256, 256, drawWaveNormals);
    waves.colorSpace = NoColorSpace;
    this.water = new MeshStandardMaterial({
      color: 0x1d6f8e, roughness: 0.1, metalness: 0.05, normalMap: waves, normalScale: new Vector2(0.3, 0.3), envMapIntensity: 1.1,
    });
    const sea = new Mesh(geo, this.water);
    sea.receiveShadow = true;
    group.add(sea);

    // espuma na beira: vai e volta com as ondas
    const foamTex = createCanvasTexture(256, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      const rand = seededRandom(5);
      for (let i = 0; i < 900; i++) {
        const y = rand() * h, a = Math.max(0, 1 - Math.abs(y - h * 0.45) / (h * 0.5));
        c.fillStyle = `rgba(255,255,255,${(0.25 + rand() * 0.6) * a})`;
        c.fillRect(rand() * w, y, 3 + rand() * 14, 1.5 + rand() * 2);
      }
    }, 1, 1);
    this.foam = new MeshStandardMaterial({ map: foamTex, transparent: true, depthWrite: false, roughness: 0.9, opacity: 0.8 });
    const foam = new Mesh(stripAlong(this.shore, x => this.shoreZ(x) - 1.4, x => this.shoreZ(x) + 3.2, SEA_Y + 0.012, 1 / 14), this.foam);
    foam.renderOrder = 3;
    group.add(foam);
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
    const sand = new Mesh(geo, new MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    sand.receiveShadow = true;
    group.add(sand);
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

  #buildBoat(group) {
    const p = this.pier, boat = new Group(), L = 4.6;
    const paint = createCanvasTexture(64, 256, (c, w, h) => {
      noiseFill(c, w, h, '#9a7046', 1500, 0.12);                           // madeira
      c.fillStyle = 'rgba(50,30,12,.4)';
      for (let y = 0; y < h; y += 24) c.fillRect(0, y, w, 2);              // tábuas do casco
      for (const [y0, y1, color] of [[0, 30, '#1f5fa8'], [30, 40, '#d8262b'], [h - 40, h - 30, '#d8262b'], [h - 30, h, '#1f5fa8']]) {
        c.fillStyle = color, c.fillRect(0, y0, w, y1 - y0);
      }
    }, 1, 1);
    const hull = new Mesh(hullGeometry(L, 1.55, 0.62), new MeshStandardMaterial({ map: paint, roughness: 0.8, side: DoubleSide }));
    const wood = new MeshStandardMaterial({ color: 0x8a6440, roughness: 0.85 });
    const seats = new Mesh(mergeGeometries([
      new BoxGeometry(1.3, 0.05, 0.28).translate(0, -0.16, 0.5),
      new BoxGeometry(1.2, 0.05, 0.26).translate(0, -0.18, -0.9),
      new BoxGeometry(0.06, 0.05, 2.7).translate(0.28, -0.4, -0.4).rotateY(0.08),   // remos
      new BoxGeometry(0.06, 0.05, 2.7).translate(-0.28, -0.4, -0.4).rotateY(-0.06),
      new BoxGeometry(0.2, 0.06, 0.5).translate(0.33, -0.39, 0.95),
      new BoxGeometry(0.2, 0.06, 0.5).translate(-0.3, -0.39, 0.95),
    ]), wood);
    hull.castShadow = seats.castShadow = true;
    boat.add(hull, seats);
    const bx = p.x + HEAD.half + 1.25, bz = this.pierEnd - 2.6;
    boat.position.set(bx, SEA_Y + 0.3, bz);
    boat.rotation.y = 0.06;
    group.add(boat);
    this.boat = boat;
    this.boatBase = boat.position.y;
    this.animated.push(boat);
    // corda da proa até a estaca do pier
    const a = new Vector3(bx + 0.05, SEA_Y + 0.5, bz + L / 2 - 0.25), b = new Vector3(p.x + HEAD.half - 0.15, DECK_Y + 0.05, this.pierEnd - 0.4);
    const rope = new Mesh(new CylinderGeometry(0.018, 0.018, a.distanceTo(b), 5), new MeshStandardMaterial({ color: 0xcdb98a, roughness: 1 }));
    rope.position.copy(a).add(b).multiplyScalar(0.5);
    rope.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(rope);
  }

  #buildPalms(group) {
    const trunkGeo = new CylinderGeometry(0.15, 0.25, 8.6, 7, 8);
    trunkGeo.translate(0, 4.3, 0);
    bend(trunkGeo, y => 0.7 * (y / 8.6) ** 2);
    const leaves = [];
    for (let i = 0; i < 9; i++) {
      const leaf = new PlaneGeometry(0.9, 4.6, 1, 8), a = leaf.attributes.position;
      for (let k = 0; k < a.count; k++) {
        const s = a.getY(k) + 2.3, x = a.getX(k) * (1 - 0.6 * s / 4.6);
        a.setXYZ(k, x, 0.5 * s - 0.16 * s * s, s);
      }
      leaf.rotateZ((i % 2 ? 0.25 : -0.25)), leaf.rotateY(i / 9 * Math.PI * 2 + (i % 3) * 0.2);
      leaves.push(leaf);
    }
    for (let i = 0; i < 3; i++) leaves.push(new SphereGeometry(0.17, 6, 5).translate(Math.cos(i * 2.1) * 0.2, -0.25, Math.sin(i * 2.1) * 0.2));
    const crownGeo = mergeGeometries(leaves.map(l => l.toNonIndexed()));
    leaves.forEach(l => l.dispose());
    crownGeo.translate(0.7, 8.55, 0);
    crownGeo.computeVertexNormals();
    const n = this.palms.length;
    const trunks = new InstancedMesh(trunkGeo, new MeshStandardMaterial({ color: 0x8c6d4c, roughness: 1 }), n);
    const crowns = new InstancedMesh(crownGeo, new MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: DoubleSide }), n);
    const m = new Matrix4(), q = new Quaternion(), e = new Euler(), pos = new Vector3(), sc = new Vector3(), c = new Color(), rand = seededRandom(33);
    this.palms.forEach(([x, z, s], i) => {
      m.compose(pos.set(x, 0, z), q.setFromEuler(e.set(0, rand() * Math.PI * 2, 0)), sc.set(s, s, s));
      trunks.setMatrixAt(i, m), crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, c.setHSL(0.27 + rand() * 0.05, 0.5, 0.26 + rand() * 0.08));
      this.map.addCircle([x, z, 0.3 * s]);
    });
    trunks.castShadow = crowns.castShadow = true;
    trunks.receiveShadow = true;
    for (const im of [trunks, crowns]) im.computeBoundingSphere(), group.add(im);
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

    // quiosques: balcão, esteios e telhado de palha
    const wood = [], roofs = [];
    for (const [x, z] of this.kiosks) {
      for (const [dx, dz] of [[-1.5, -1.2], [1.5, -1.2], [-1.5, 1.2], [1.5, 1.2]]) wood.push(new CylinderGeometry(0.1, 0.12, 2.7, 6).translate(x + dx, 1.35, z + dz));
      wood.push(new BoxGeometry(2.6, 1.05, 1.2).translate(x, 0.53, z + 0.4));
      roofs.push(new ConeGeometry(2.7, 1.3, 4, 1).rotateY(Math.PI / 4).translate(x, 3.3, z));
      this.map.addCircle([x, z, 1.8]);
    }
    if (wood.length) {
      const straw = createCanvasTexture(128, 128, (c2, w, h) => {
        noiseFill(c2, w, h, '#c4a05a', 4e3, 0.18);
        c2.strokeStyle = 'rgba(90,60,20,.35)';
        for (let i = 0; i < 70; i++) c2.beginPath(), c2.moveTo(Math.random() * w, 0), c2.lineTo(Math.random() * w, h), c2.stroke();
      }, 2, 2);
      const kioskWood = new Mesh(mergeGeometries(wood), new MeshStandardMaterial({ color: 0x9a6b3c, roughness: 0.85 }));
      const kioskRoof = new Mesh(mergeGeometries(roofs), new MeshStandardMaterial({ map: straw, roughness: 1, flatShading: true }));
      kioskWood.castShadow = kioskRoof.castShadow = true;
      group.add(kioskWood, kioskRoof);
      [...wood, ...roofs].forEach(gm => gm.dispose());
    }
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
    const hills = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    hills.receiveShadow = true;
    group.add(hills);

    // mata atlântica por cima dos morros (só copas)
    const spots = [];
    for (const m of this.hills) {
      const count = Math.round(m.rx * m.rz / 900);
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2, t = Math.sqrt(rand()) * 0.93;
        const x = m.x + Math.cos(a) * m.rx * t, z = m.z + Math.sin(a) * m.rz * t, h = this.hillHeight(x, z);
        if (h > 3 && z < this.shoreZ(x) - 5) spots.push([x, h, z]);
      }
    }
    const crowns = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), spots.length);
    const mm = new Matrix4(), q = new Quaternion(), pos3 = new Vector3(), sc = new Vector3();
    spots.forEach(([x, y, z], i) => {
      const s = 3.5 + rand() * 3;
      mm.compose(pos3.set(x, y + s * 0.4, z), q, sc.set(s, s * (0.8 + rand() * 0.4), s));
      crowns.setMatrixAt(i, mm);
      crowns.setColorAt(i, c.setHSL(0.27 + rand() * 0.08, 0.45, 0.13 + rand() * 0.1));
    });
    crowns.computeBoundingSphere();
    group.add(crowns);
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
    this.beam = new Mesh(beamGeo, new MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0.12, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false }));
    this.beam.position.set(x, y + 16.05, z);
    this.beam.visible = false;
    group.add(this.beam);
    this.animated.push(this.beam);
  }

  // ------------------------------------------------------------------ animação e noite
  update(t) {
    if (this.water) this.water.normalMap.offset.set(t * 0.011, t * 0.019);
    if (this.foam) {
      this.foam.opacity = 0.55 + 0.3 * Math.sin(t * 0.9);
      this.foam.map.offset.set(t * 0.004, Math.sin(t * 0.9) * 0.12);
    }
    if (this.boat) {
      this.boat.position.y = this.boatBase + Math.sin(t * 1.15) * 0.07;
      this.boat.rotation.z = Math.sin(t * 0.9) * 0.05;
      this.boat.rotation.x = Math.sin(t * 0.7 + 1) * 0.025;
    }
    if (this.beam?.visible) this.beam.rotation.y = t * 0.8;
  }

  setNight(night) {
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
/** Faixa entre duas curvas z(x) ao longo dos x da polilinha, numa altura fixa (UV: x e a largura). */
function stripAlong(list, zNear, zFar, y, uScale) {
  const pos = [], uv = [], idx = [];
  list.forEach(([x], i) => {
    pos.push(x, y, zNear(x), x, y, zFar(x));
    uv.push(x * uScale, 0, x * uScale, 1);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ajusta as UV de uma caixa para "metros" (textura de 1 m repetindo). */
function uvMeters(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

/** Entorta um cilindro vertical: desloca x conforme a altura (tronco do coqueiro). */
function bend(geo, dx) {
  const a = geo.attributes.position;
  for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) + dx(a.getY(i)));
  geo.computeVertexNormals();
}

/**
 * Casco de um barquinho a remo: seções ao longo do comprimento (popa com espelho, proa fina),
 * borda subindo nas pontas. Aberto em cima; o espelho de popa fecha a traseira.
 */
function hullGeometry(L, B, D) {
  const NU = 26, NV = 14, pos = [], uv = [], idx = [];
  const section = u => {
    const t = 2 * u - 1;
    const half = B / 2 * (t > 0 ? Math.pow(Math.max(0, 1 - Math.pow(t, 1.8)), 0.6) : 1 - 0.42 * t * t) + 0.015;
    return { z: (u - 0.5) * L, half, depth: D * (1 - 0.22 * t * t), sheer: 0.14 * t * t + (t > 0 ? 0.08 * t : 0) };
  };
  for (let i = 0; i <= NU; i++) {
    const s = section(i / NU);
    for (let j = 0; j <= NV; j++) {
      const phi = (j / NV - 0.5) * Math.PI, cp = Math.cos(phi);
      pos.push(s.half * Math.sin(phi), s.sheer - s.depth * Math.pow(cp, 0.75), s.z);
      uv.push(i / NU, j / NV);
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = i * (NV + 1) + j, b = a + NV + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // espelho de popa
  const s0 = section(0), center = pos.length / 3;
  pos.push(0, s0.sheer - s0.depth * 0.5, s0.z), uv.push(0, 0.5);
  for (let j = 0; j < NV; j++) idx.push(center, j + 1, j);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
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

/** Mapa de normais de ondas (repete sem emenda): soma de senos com períodos inteiros. */
function drawWaveNormals(c, w, h) {
  const img = c.createImageData(w, h), rand = seededRandom(77);
  const waves = Array.from({ length: 9 }, () => ({
    kx: Math.round((rand() - 0.5) * 10), ky: Math.round(1 + rand() * 7), a: 0.4 + rand() * 0.8, p: rand() * Math.PI * 2,
  }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let gx = 0, gy = 0;
    for (const v of waves) {
      const ph = 2 * Math.PI * (v.kx * x / w + v.ky * y / h) + v.p, c2 = Math.cos(ph) * v.a;
      gx += c2 * v.kx, gy += c2 * v.ky;
    }
    const nx = -gx * 0.045, ny = -gy * 0.045, nz = 1, l = Math.hypot(nx, ny, nz), i = (y * w + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}
