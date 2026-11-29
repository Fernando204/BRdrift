import {
  Mesh, BoxGeometry, PlaneGeometry, CylinderGeometry, MeshStandardMaterial, Matrix4, Quaternion,
  Vector3, Euler,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture } from '../../textures.js';

/**
 * Peixaria da Enseada do Sol: um terreno junto à calçada de uma rua sorteada (sorteio com semente
 * fixa: o mesmo lugar para todos os jogadores), com a loja de azulejos azuis, toldo listrado, placa,
 * balcão refrigerado com gelo e peixes, e o lugar do peixeiro (o NPC fica em systems/FishShop.js).
 *
 * Referencial do terreno (como o dos postos): u ao longo da rua (-9..9 m), v para dentro (0..15 m).
 */
const LOT = { u0: -9, u1: 9, v0: 0, v1: 15 };
const LOT_Y = 0.03;
const SHOP = { w: 12, d: 7, h: 4.6, v: 11 };        // loja (centro em v)
const COUNTER = { w: 7, d: 0.8, h: 1.05, v: 5.4 };   // balcão na frente da loja
export const SELLER = { u: 0, v: 6.4 };              // peixeiro, atrás do balcão
export const CUSTOMER = { u: 0, v: 3.9 };            // onde o freguês fica
const SEED = 0x5eed_fe1e;

export class FishMarket {
  /** @param postos postos do mapa (a peixaria fica longe deles) */
  constructor(map, postos = []) {
    this.map = map;
    this.postos = postos;
    const spot = this.#pick();
    this.x = spot.x, this.z = spot.z, this.a = spot.a, this.street = spot.street;
    this.ux = Math.cos(this.a), this.uz = Math.sin(this.a), this.vx = -this.uz, this.vz = this.ux;
    const s = this.toWorld(SELLER.u, SELLER.v);
    this.seller = { x: s.x, z: s.z, h: this.heading(0, -1) };   // olhando para a rua
  }

  toWorld(u, v) {
    return { x: this.x + this.ux * u + this.vx * v, z: this.z + this.uz * u + this.vz * v };
  }

  toLocal(x, z) {
    const dx = x - this.x, dz = z - this.z;
    return { u: dx * this.ux + dz * this.uz, v: dx * this.vx + dz * this.vz };
  }

  heading(du, dv) {
    return Math.atan2(this.ux * du + this.vx * dv, this.uz * du + this.vz * dv);
  }

  inLot(x, z, margin = 0) {
    if (Math.abs(x - this.x) > 30 || Math.abs(z - this.z) > 30) return false;
    const p = this.toLocal(x, z);
    return p.u > LOT.u0 - margin && p.u < LOT.u1 + margin && p.v > LOT.v0 - margin && p.v < LOT.v1 + margin;
  }

  // ------------------------------------------------------------------ ganchos do CityMap
  /** Construções e árvores geradas não ficam no terreno da peixaria. */
  blocks(x, z, r) {
    return this.inLot(x, z, r + 1.5);
  }

  surface(x, z, out) {
    if (!out.onRoad && this.inLot(x, z)) out.onRoad = true, out.height = Math.max(out.height, LOT_Y);
  }

  build() {
    this.#build();
    const rect = (u, v, hu, hv) => {
      const c = this.toWorld(u, v);
      this.map.addObstacle([c.x, c.z, this.ux, this.uz, hu, hv]);
    };
    rect(0, SHOP.v, SHOP.w / 2, SHOP.d / 2);
    rect(0, COUNTER.v, COUNTER.w / 2, COUNTER.d / 2);
    for (const u of [-SHOP.w / 2 + 0.3, SHOP.w / 2 - 0.3]) {            // colunas do toldo
      const c = this.toWorld(u, 4.4);
      this.map.addCircle([c.x, c.z, 0.12]);
    }
  }

  setNight(night) {
    const m = this.materials;
    if (!m) return;
    m.sign.emissiveIntensity = night ? 0.9 : 0;
    m.lamp.emissiveIntensity = night ? 1.6 : 0.1;
  }

  drawMapTop(g, P, k) {
    const c = this.toWorld(0, 9), [x, y] = P(c.x, c.z), r = Math.max(6, 9 * k * 4);
    g.fillStyle = '#1f6fb5', g.strokeStyle = '#fff', g.lineWidth = Math.max(1.5, r * 0.16);
    g.beginPath(), g.roundRect(x - r, y - r, r * 2, r * 2, r * 0.35), g.fill(), g.stroke();
    // peixinho
    g.fillStyle = '#fff';
    g.beginPath(), g.ellipse(x - r * 0.12, y, r * 0.5, r * 0.3, 0, 0, Math.PI * 2), g.fill();
    g.beginPath(), g.moveTo(x + r * 0.3, y), g.lineTo(x + r * 0.72, y - r * 0.34), g.lineTo(x + r * 0.72, y + r * 0.34), g.closePath(), g.fill();
    g.fillStyle = '#1f6fb5', g.beginPath(), g.arc(x - r * 0.38, y - r * 0.06, r * 0.07, 0, Math.PI * 2), g.fill();
  }

  // ------------------------------------------------------------------ onde fica
  /**
   * Sorteia o lugar entre os trechos de rua da cidade: terreno de 18 × 15 m junto à calçada que não
   * encosta em outra rua, no mar/na areia, nos morros, no posto nem na estrada da serra.
   */
  #pick() {
    const net = this.map.network, coast = this.map.coast, walk = this.map.sidewalkWidth;
    const candidates = [];
    for (const s of net.segments) {
      const [x0, z0, x1, z1, hw, name, type] = s;
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 34 || type === 2) continue;              // trecho curto ou estrada da serra
      const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      for (const side of [-1, 1]) {
        const a = Math.atan2(uz * side, ux * side);      // u ao longo da rua; v (u girado) para fora dela
        const c = Math.cos(a), sn = Math.sin(a), vx = -sn, vz = c;
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, off = hw + walk;   // começa no fim da calçada
        const ox = mx + vx * off, oz = mz + vz * off;
        if (this.postos.some(p => Math.hypot(p.x - ox, p.z - oz) < 70)) continue;
        if (this.#lotFree(ox, oz, c, sn, vx, vz, net, coast, walk)) candidates.push({ x: ox, z: oz, a, street: name });
      }
    }
    const rand = mulberry32(SEED);
    return candidates.length ? candidates[Math.floor(rand() * candidates.length)] : { x: 0, z: 0, a: 0, street: -1 };
  }

  #lotFree(ox, oz, c, s, vx, vz, net, coast, walk) {
    for (let u = LOT.u0; u <= LOT.u1; u += 3) {
      for (let v = 1; v <= LOT.v1 + 2; v += 2) {
        const x = ox + c * u + vx * v, z = oz + s * u + vz * v;
        const p = net.nearest(x, z);
        if (p && p[0] - p[2][4] < walk + 0.6) return false;                         // outra rua
        if (coast && (z > coast.orlaZ(x) - 14 || coast.hillHeight(x, z) > 0.3 || coast.isOutside(x, z, true))) return false;
      }
    }
    return true;
  }

  // ------------------------------------------------------------------ construção
  #build() {
    const std = (color, extra) => new MeshStandardMaterial(Object.assign({ color, roughness: 0.75 }, extra || {}));
    const tiles = createCanvasTexture(256, 128, (g, w, h) => {      // azulejos azuis e brancos
      g.fillStyle = '#f4f6f8', g.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) {
        g.fillStyle = (i + j) % 2 ? '#2d6fb0' : '#e9f0f7';
        g.fillRect(i * 32 + 1, j * 32 + 1, 30, 30);
        if ((i + j) % 2 === 0) g.strokeStyle = '#2d6fb0', g.lineWidth = 2, g.strokeRect(i * 32 + 8, j * 32 + 8, 16, 16);
      }
    });
    tiles.repeat.set(3, 1);
    const sign = createCanvasTexture(512, 96, (g, w, h) => {
      g.fillStyle = '#1f5f9e', g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff', g.font = 'bold 54px system-ui,sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      g.fillText('PEIXARIA', w / 2 + 34, h / 2 + 2);
      // peixe ao lado do nome
      g.beginPath(), g.ellipse(70, h / 2, 34, 18, 0, 0, Math.PI * 2), g.fill();
      g.beginPath(), g.moveTo(100, h / 2), g.lineTo(126, h / 2 - 18), g.lineTo(126, h / 2 + 18), g.closePath(), g.fill();
      g.fillStyle = '#1f5f9e', g.beginPath(), g.arc(52, h / 2 - 4, 4, 0, Math.PI * 2), g.fill();
    });
    const awning = createCanvasTexture(256, 64, (g, w, h) => {      // toldo listrado
      for (let i = 0; i < 8; i++) g.fillStyle = i % 2 ? '#ffffff' : '#2d6fb0', g.fillRect(i * 32, 0, 32, h);
      g.fillStyle = 'rgba(0,0,0,.12)', g.fillRect(0, h - 10, w, 10);
    });
    awning.repeat.set(2, 1);
    const ice = createCanvasTexture(128, 64, (g, w, h) => {         // gelo com peixes no balcão
      g.fillStyle = '#e8f3f8', g.fillRect(0, 0, w, h);
      for (let n = 0; n < 160; n++) g.fillStyle = `rgba(160,200,220,${0.2 + Math.random() * 0.3})`, g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
      const fish = (x, y, c) => {
        g.fillStyle = c;
        g.beginPath(), g.ellipse(x, y, 13, 5, 0.15, 0, Math.PI * 2), g.fill();
        g.beginPath(), g.moveTo(x + 11, y + 1), g.lineTo(x + 19, y - 5), g.lineTo(x + 19, y + 7), g.closePath(), g.fill();
      };
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) fish(14 + i * 30, 12 + j * 20, ['#9fb7c9', '#b9a27a', '#d6b24c', '#8a5a3b'][(i + j) % 4]);
    });
    ice.repeat.set(4, 1);
    const m = this.materials = {
      slab: std(0xb9b6ae, { roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      wall: std(0xf2f2ee, { roughness: 0.85 }),
      tiles: std(0xffffff, { map: tiles, roughness: 0.35 }),
      roof: std(0x6b6f74, { roughness: 0.9 }),
      sign: std(0xffffff, { map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0 }),
      awning: std(0xffffff, { map: awning, roughness: 0.8 }),
      steel: std(0xc9cdd1, { roughness: 0.35, metalness: 0.6 }),
      ice: std(0xffffff, { map: ice, roughness: 0.3 }),
      dark: std(0x2a2f36, { roughness: 0.6 }),
      door: std(0x2b3d4f, { roughness: 0.25, metalness: 0.2 }),
      lamp: std(0xffffff, { emissive: 0xfff1cf, emissiveIntensity: 0.1, roughness: 0.4 }),
      crate: std(0x2f7bbf, { roughness: 0.7 }),
    };
    const parts = Object.fromEntries(Object.keys(m).map(k => [k, []]));
    const world = new Matrix4().compose(new Vector3(this.x, 0, this.z), new Quaternion().setFromEuler(new Euler(0, -this.a, 0)), new Vector3(1, 1, 1));
    const tmp = new Matrix4(), q = new Quaternion(), e = new Euler(), pos = new Vector3(), one = new Vector3(1, 1, 1);
    const add = (kind, geo, u, y, v, rx = 0, ry = 0, rz = 0) => {
      tmp.compose(pos.set(u, y, v), q.setFromEuler(e.set(rx, ry, rz)), one);
      parts[kind].push(geo.applyMatrix4(tmp).applyMatrix4(world));
    };
    const box = (w, h, d) => new BoxGeometry(w, h, d), plane = (w, h) => new PlaneGeometry(w, h);
    const S = SHOP, front = S.v - S.d / 2;
    add('slab', plane(LOT.u1 - LOT.u0, LOT.v1 - LOT.v0), 0, LOT_Y, (LOT.v0 + LOT.v1) / 2, -Math.PI / 2);
    // loja: paredes brancas, faixa de azulejos embaixo, telhado, porta de vidro e placa
    add('wall', box(S.w, S.h, S.d), 0, S.h / 2, S.v);
    add('tiles', plane(S.w + 0.02, 1.5), 0, 0.78, front - 0.02, 0, Math.PI);
    for (const side of [-1, 1]) add('tiles', plane(S.d, 1.5), side * (S.w / 2 + 0.01), 0.78, S.v, 0, side * Math.PI / 2);
    add('roof', box(S.w + 0.6, 0.3, S.d + 0.6), 0, S.h + 0.15, S.v);
    add('door', plane(2.2, 2.5), -3.6, 1.28, front - 0.03, 0, Math.PI);
    add('door', plane(2.2, 2.5), 3.6, 1.28, front - 0.03, 0, Math.PI);
    add('sign', plane(6.4, 1.1), 0, S.h - 0.62, front - 0.04, 0, Math.PI);   // acima do toldo
    // toldo listrado inclinado sobre o balcão, com duas colunas
    add('awning', plane(S.w, 3.2), 0, 2.85, front - 1.5, -Math.PI / 2 + 0.32, Math.PI);
    add('awning', plane(S.w, 3.2), 0, 2.85, front - 1.5, Math.PI / 2 - 0.32, 0);
    for (const u of [-S.w / 2 + 0.3, S.w / 2 - 0.3]) add('steel', new CylinderGeometry(0.06, 0.06, 2.4, 8), u, 1.2, front - 2.95);
    add('lamp', box(2.2, 0.08, 0.3), 0, 2.45, front - 1.4);
    // balcão refrigerado: base de inox, tampo de gelo com peixes e vidro baixo
    const C = COUNTER;
    add('steel', box(C.w, C.h, C.d), 0, C.h / 2, C.v);
    add('ice', plane(C.w - 0.2, C.d - 0.15), 0, C.h + 0.01, C.v, -Math.PI / 2);
    add('dark', box(C.w, 0.06, C.d + 0.1), 0, 0.03, C.v);
    // caixas térmicas azuis empilhadas ao lado do balcão
    for (const [u, v] of [[-5.2, 6.6], [-4.4, 6.6], [5.3, 6.4]]) add('crate', box(0.7, 0.5, 0.5), u, 0.25, v);
    add('crate', box(0.7, 0.5, 0.5), -4.8, 0.75, 6.6);
    for (const [kind, list] of Object.entries(parts)) {
      if (!list.length) continue;
      const mesh = new Mesh(mergeGeometries(list, false), m[kind]);
      list.forEach(g => g.dispose());
      mesh.castShadow = kind !== 'slab' && kind !== 'lamp' && kind !== 'ice';
      mesh.receiveShadow = true;
      this.map.group.add(mesh);
    }
  }
}

function mulberry32(seed) {
  return () => {
    seed |= 0, seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
