import { Group, Mesh, BoxGeometry, CylinderGeometry, PlaneGeometry, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Color } from 'three';
import { Tunnel } from './city/Tunnel.js';
import { seededRandom } from '../../utils/MathUtils.js';
import { CityRing, RING } from './highway/CityRing.js';

/**
 * Saídas da Rodovia do Mar para as quatro cidades. Cada uma sai da pista de ida (a da direita):
 * uma faixa de desaceleração que vai abrindo por 220 m, a ponta da separação (o "nariz"), uma alça
 * de 9,4 m de largura que faz uma curva suave para a direita e chega a uma ilha rochosa, onde fica o
 * túnel da cidade (a boca do túnel é a mesma da cidade, ver city/Tunnel.js e maps.config.js). Antes do
 * túnel há uma rotatória (highway/CityRing.js): a alça entra nela e o túnel fica em frente.
 *
 * Referencial local: s' ao longo da rodovia a partir da saída e r para a direita. Quem volta da cidade
 * reaparece na pista de volta, no sentido de Salto (a alça é de mão única).
 */
const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export const EXITS = [
  { id: 'jua', name: 'Jua', info: 'cidade colonial', s: 3500 },
  { id: 'tupi', name: 'Tupi', info: 'cidade do lago', s: 8000 },
  { id: 'maraca', name: 'Maracá', info: 'cidade portuária', s: 16500 },
  { id: 'pitanga', name: 'Pitanga', info: 'cidade das flores', s: 21500 },
];

export const TAPER = 220;          // comprimento da faixa de desaceleração
export const EXIT_W = 9.4;         // largura da alça (e do túnel)
const HW = EXIT_W / 2;
const R = 150, LC = 90, THETA = 1.38, APPROACH = 46, STEP = 4;   // curva: raio, entrada em espiral, ângulo, reta final, passo

/** Largura da faixa extra à direita da ponte em s (0 fora das faixas de desaceleração). */
export function taperWidth(s) {
  for (const e of EXITS) if (s > e.s - TAPER && s < e.s) return EXIT_W * smooth((s - (e.s - TAPER)) / TAPER);
  return 0;
}

export class Exit {
  constructor(hw, def, kit) {
    Object.assign(this, def);
    this.hw = hw, this.kit = kit;
    const { FACE, ROAD } = kit;
    const F = hw.frame(def.s), h = F.h;
    const tx = Math.sin(h), tz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
    const loc = (sp, r) => ({ x: F.x + sp * tx + r * rx, z: F.z + sp * tz + r * rz });

    // faixa de desaceleração (segue o eixo curvo da ponte)
    this.taper = [];
    for (let k = 0; k <= TAPER / 4; k++) {
      const s = def.s - TAPER + k * 4, w = EXIT_W * smooth(k * 4 / TAPER), f = hw.frame(s);
      const at = r => ({ x: f.x - r * Math.cos(f.h), z: f.z + r * Math.sin(f.h) });
      this.taper.push({ s, w, h: f.h, a: at(ROAD - 0.05), b: at(FACE + w), rt: { x: -Math.cos(f.h), z: Math.sin(f.h) } });
    }

    // alça: curvatura crescendo (espiral) até o raio R, depois reta até a boca do túnel
    const pts = [];
    let sp = 0, r = FACE + HW, th = 0, u = 0, straight = 0;
    const push = () => {
      const c = loc(sp, r), H = h - th, rt = { x: -Math.cos(H), z: Math.sin(H) };
      pts.push({ x: c.x, z: c.z, h: H, u, rt, l: { x: c.x - rt.x * HW, z: c.z - rt.z * HW }, r: { x: c.x + rt.x * HW, z: c.z + rt.z * HW } });
    };
    push();
    for (;;) {
      const turning = th < THETA, k = Math.min(u / LC, 1) / R;
      const dth = turning ? Math.min(k * STEP, THETA - th) : 0, thm = th + dth / 2;
      sp += Math.cos(thm) * STEP, r += Math.sin(thm) * STEP, th += dth, u += STEP;
      if (!turning) straight += STEP;
      push();
      if (!turning && straight >= APPROACH) break;
    }
    this.pts = pts;
    const end = pts[pts.length - 1];
    const mouth = { x: end.x + Math.sin(end.h) * RING.entry, z: end.z + Math.cos(end.h) * RING.entry };   // a rotatória fica entre o fim da alça e a boca
    this.tunnel = new Tunnel(hw, {
      x: mouth.x, z: mouth.z, h: end.h, width: EXIT_W, archHeight: 4.8,
      to: def.id, name: 'Túnel de ' + def.name, destination: def.name,
    });
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const area = [...pts, ...[[-112, -RING.padBack - 12], [112, -RING.padBack - 12], [-112, 172], [112, 172]].map(([l, d]) => this.tunnel.world(l, d))];   // alça + o morro do túnel
    for (const p of area) x0 = Math.min(x0, p.x), x1 = Math.max(x1, p.x), z0 = Math.min(z0, p.z), z1 = Math.max(z1, p.z);
    this.ring = new CityRing(this, this.tunnel, HW);
    this.bb = [x0 - HW - 4, x1 + HW + 4, z0 - HW - 4, z1 + HW + 4];
  }

  // ------------------------------------------------------------------ construção
  build() {
    const { Buf, extrude, placed, PARAPET, mat, FACE, ROAD, DECK, DECK_DEPTH, WATER, ROAD_Y, hw } = this.kit;
    const group = this.group = new Group();
    const road = new Buf(), paint = new Buf(), conc = new Buf(), metal = new Buf(), lamp = new Buf(), stripes = new Buf();
    const box = new BoxGeometry(1, 1, 1), col = new CylinderGeometry(1, 1, 1, 14);
    const pts = this.pts, tp = this.taper, E = this.s;

    // asfalto: faixa de desaceleração e alça
    const strip = (B, rows, a, b, y, uv = true) => {
      let prev = -1;
      rows.forEach((q, i) => {
        const pa = a(q), pb = b(q), ia = B.vert(pa.x, y, pa.z, 0, i * 0.5), ib = B.vert(pb.x, y, pb.z, 1, i * 0.5);
        if (prev >= 0) B.upTri(prev, ia, prev + 1), B.upTri(prev + 1, ia, ib);
        prev = ia;
      });
      void uv;
    };
    strip(road, tp, q => q.a, q => q.b, ROAD_Y);
    strip(road, pts, q => ({ x: q.l.x - q.rt.x * 0.05, z: q.l.z - q.rt.z * 0.05 }), q => q.r, ROAD_Y);
    // laje por baixo
    strip(conc, tp, q => ({ x: q.a.x + q.rt.x * (ROAD - DECK + 0.1), z: q.a.z + q.rt.z * (ROAD - DECK + 0.1) }), q => ({ x: q.b.x + q.rt.x * 0.4, z: q.b.z + q.rt.z * 0.4 }), -DECK_DEPTH);
    const slabEnd = pts.findIndex(q => this.tunnelD(q.x, q.z) > -33);
    strip(conc, pts.slice(0, slabEnd < 0 ? pts.length : slabEnd + 1), q => ({ x: q.l.x - q.rt.x * 0.4, z: q.l.z - q.rt.z * 0.4 }), q => ({ x: q.r.x + q.rt.x * 0.4, z: q.r.z + q.rt.z * 0.4 }), -DECK_DEPTH);

    // marcações: bordos contínuos e eixo tracejado
    const line = (list, off, dashed, width = 0.16) => {
      for (let i = 0; i < list.length - 1; i++) {
        if (dashed && i % 3 !== 0) continue;
        const a = list[i], b = list[i + 1], base = paint.count;
        for (const [p, o] of [[a, -width / 2], [a, width / 2], [b, -width / 2], [b, width / 2]]) {
          paint.vert(p.x + p.rt.x * (off + o), ROAD_Y + 0.004, p.z + p.rt.z * (off + o), 0, 0);
        }
        paint.upTri(base, base + 1, base + 2), paint.upTri(base + 1, base + 3, base + 2);
      }
    };
    line(pts, -(HW - 0.5), false), line(pts, HW - 0.5, false), line(pts, 0, true, 0.14);
    line(tp.map(q => ({ x: q.b.x, z: q.b.z, rt: q.rt })), -0.55, false);
    // linha tracejada que separa a faixa de desaceleração da pista
    line(tp.map(q => ({ x: q.a.x + q.rt.x * 0.1, z: q.a.z + q.rt.z * 0.1, rt: q.rt })), 0, true, 0.15);

    // muretas: à direita acompanham a faixa e a alça; à esquerda só a alça (a ponta de separação)
    // (a mureta ao longo da faixa de desaceleração é a da própria ponte, ver outerFace em HighwayMap.js)
    const rightPath = pts.map((q, i) => ({ x: q.r.x, z: q.r.z, nx: q.rt.x, nz: q.rt.z, u: tp.length + i }));
    const leftPath = pts.map((q, i) => ({ x: q.l.x, z: q.l.z, nx: -q.rt.x, nz: -q.rt.z, u: i }));
    const cut = list => { const k = list.findIndex(q => this.tunnelD(q.x, q.z) > -RING.padBack); return k < 0 ? list : list.slice(0, k + 1); };
    extrude(conc, cut(rightPath), PARAPET);
    extrude(conc, cut(leftPath), PARAPET);

    // ponta da separação: amortecedor zebrado e placa
    const p0 = pts[0];
    stripes.add(box, placed(p0.l.x + p0.rt.x * 0.9, 0.5, p0.l.z + p0.rt.z * 0.9, p0.h, 0.9, 1, 1.6));
    const nose = this.hw.world(E + 3, -(FACE + 0.6));
    const noseH = hw.frame(E).h;
    metal.add(box, placed(nose.x, 1.6, nose.z, noseH, 0.12, 3.2, 0.12));
    const board = new Mesh(new PlaneGeometry(3.6, 1.2), this.kit.sign(this.name.toUpperCase(), 'Saída'));
    board.position.set(nose.x, 3.5, nose.z - 0.1 * Math.cos(noseH)), board.rotation.y = noseH + Math.PI;
    board.position.x = nose.x - 0.1 * Math.sin(noseH);
    group.add(board);
    metal.add(box, placed(nose.x, 3.5, nose.z, noseH, 3.8, 1.4, 0.1));

    // pilares da alça e da faixa de desaceleração (sob as lajes)
    const top = -DECK_DEPTH - 1.3, bottom = WATER - 5;
    const pier = (x, z, H, across, cols) => {
      conc.add(box, placed(x, -DECK_DEPTH - 0.65, z, H, across, 1.3, 2.4));
      for (const l of cols) {
        conc.add(col, placed(x + Math.cos(H) * l, (top + bottom) / 2, z - Math.sin(H) * l, H, 1.05, top - bottom, 1.05));
      }
    };
    for (let i = 10; i < pts.length; i += 10) {
      const q = pts[i];
      if (this.tunnelD(q.x, q.z) > -40) break;
      pier(q.x, q.z, q.h, EXIT_W - 1, [-3.2, 3.2]);
    }
    for (const q of tp) {
      if (q.s % 50 || q.w < 1.2) continue;
      const m = { x: (q.a.x + q.b.x) / 2 + q.rt.x * 0.2, z: (q.a.z + q.b.z) / 2 + q.rt.z * 0.2 };
      conc.add(box, placed(m.x, -DECK_DEPTH - 0.65, m.z, q.h, q.w + 2.3, 1.3, 2.4));
      conc.add(col, placed(q.b.x - q.rt.x * 1.2, (top + bottom) / 2, q.b.z - q.rt.z * 1.2, q.h, 1.05, top - bottom, 1.05));
    }

    // postes sobre a mureta direita
    for (let i = 6; i < pts.length - 6; i += 12) {
      const q = pts[i];
      if (this.tunnelD(q.x, q.z) > -50) break;
      metal.add(box, placed(q.r.x, 3.55, q.r.z, q.h, 0.2, 5, 0.2));
      metal.add(box, placed(q.r.x - q.rt.x * 1.2, 6.0, q.r.z - q.rt.z * 1.2, q.h, 2.4, 0.14, 0.14));
      lamp.add(box, placed(q.r.x - q.rt.x * 2.2, 5.9, q.r.z - q.rt.z * 2.2, q.h, 1.0, 0.2, 0.5));
    }

    // pórticos de aviso (1 km e 400 m antes), sobre a pista de ida
    const km = d => (d >= 1000 ? Math.round(d / 1000) + ' km' : d + ' m');
    for (const d of [1000, 400]) {
      const s = E - d, p = hw.world(s, 0);
      for (const side of [-1, 1]) {
        const q = hw.world(s, side * 11.35);
        metal.add(box, placed(q.x, 1.05 + 3.3, q.z, p.h, 0.35, 6.6, 0.35));
      }
      metal.add(box, placed(p.x, 7.55, p.z, p.h, 23.2, 0.45, 0.45));
      const c = hw.world(s, -5.5), f = hw.world(s - 0.17, -5.5), h = p.h + Math.PI;
      metal.add(box, placed(c.x, 6.1, c.z, h, 9.0, 2.9, 0.3));
      const panel = new Mesh(new PlaneGeometry(8.6, 2.6), this.kit.sign(`SAÍDA · ${this.name.toUpperCase()}`, `${km(d)}  ·  ${this.info}`));
      panel.position.set(f.x, 6.1, f.z), panel.rotation.y = h;
      group.add(panel);
    }

    this.ring.build({ road, paint, conc, metal, lamp, stripes }, this.kit, group);
    for (const [B, name, opts] of [[road, 'ringRoad', { up: true, cast: false }], [paint, 'paint', { up: true, cast: false }], [conc, 'concrete'], [metal, 'metal'], [lamp, 'lamp'], [stripes, 'stripes']]) {
      const m = B.mesh(mat[name], opts);
      if (m) group.add(m);
    }
    box.dispose(), col.dispose();

    this.tunnel.build();
    group.add(this.pedestal());
    hw.group.add(group);
  }

  /** Distância ao longo do túnel (negativa antes da boca) de um ponto do mundo. */
  tunnelD(x, z) {
    return this.tunnel.local(x, z).d;
  }

  /** Ilha de rocha sob o morro do túnel: o morro termina a -1,5 m e o mar fica a -7 m. */
  pedestal(X = 110, Z0 = -34, Z1 = 172, salt = 0) {
    const T = this.tunnel, rand = seededRandom(900 + this.s + salt), pos = [], colr = [], idx = [], c = new Color();
    // perímetro do retângulo do morro (em coordenadas do túnel), de 9 em 9 m
    const ring = [];
    for (let z = Z0; z < Z1; z += 9) ring.push([X, z, 1, 0]);
    for (let x = X; x > -X; x -= 9) ring.push([x, Z1, 0, 1]);
    for (let z = Z1; z > Z0; z -= 9) ring.push([-X, z, -1, 0]);
    for (let x = -X; x < X; x += 9) ring.push([x, Z0, 0, -1]);
    const rock = new Color(0x8a857a), dark = new Color(0x5e5a52), sand = new Color(0xc9b88a);
    const n = ring.length;
    ring.forEach(([x, z, nx, nz], i) => {
      const out = 8 + rand() * 9, low = -11.5 - rand() * 2;
      pos.push(x, -1.4, z);
      c.copy(rock).lerp(dark, rand() * 0.4), colr.push(c.r, c.g, c.b);
      // meia encosta (mais perto do mar: areia clara)
      pos.push(x + nx * out * 0.45 + (rand() - 0.5) * 2, -4.6, z + nz * out * 0.45 + (rand() - 0.5) * 2);
      c.copy(dark).lerp(rock, rand() * 0.5), colr.push(c.r, c.g, c.b);
      pos.push(x + nx * out, low, z + nz * out);
      c.copy(sand).lerp(dark, 0.3 + rand() * 0.3), colr.push(c.r, c.g, c.b);
      void i;
    });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      for (let k = 0; k < 2; k++) {
        const a = i * 3 + k, b = j * 3 + k, d = i * 3 + k + 1, e = j * 3 + k + 1;
        idx.push(a, b, d, b, e, d);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(colr, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: 2 }));
    m.position.set(T.x, 0, T.z), m.rotation.y = T.h;
    m.receiveShadow = true;
    return m;
  }

  // ------------------------------------------------------------------ consultas (mundo)
  #q = { i: 0, d: 0, rt: null };

  /** Ponto da alça mais perto: segmento, desvio lateral (positivo à direita) e a normal direita ali. */
  locate(x, z) {
    const pts = this.pts, q = this.#q;
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)), px = a.x + dx * t - x, pz = a.z + dz * t - z, d2 = px * px + pz * pz;
      if (d2 >= best) continue;
      best = d2, q.i = i;
    }
    const a = pts[q.i], b = pts[q.i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
    q.rt = { x: -tz, z: tx };   // à direita de quem anda no sentido da alça
    q.d = (x - a.x) * q.rt.x + (z - a.z) * q.rt.z;
    q.dist = Math.sqrt(best);
    q.t = (x - a.x) * tx + (z - a.z) * tz;
    q.len = len;
    return q;
  }

  inBox(x, z) {
    const b = this.bb;
    return x > b[0] && x < b[1] && z > b[2] && z < b[3];
  }

  /** O ponto está sobre a alça (ou dentro de `slack` m dela)? */
  onRamp(x, z, slack = 0) {
    if (!this.inBox(x, z)) return false;
    const q = this.locate(x, z);
    return q.dist < HW + slack && Math.abs(q.d) <= HW + slack;
  }

  /** Sobre a alça, o anel da rotatória ou a perna do túnel? */
  onRoad(x, z, slack = 0) {
    return this.onRamp(x, z, slack) || (this.inBox(x, z) && this.ring.onRoad(x, z, slack));
  }

  /** Muretas da alça: empurra o corpo para dentro (extent(ângulo com a alça) = meia largura do corpo). */
  collide(body, extent, pushDir) {
    if (!this.inBox(body.x, body.z)) return false;
    if (this.ring.collide(body, extent, pushDir)) return true;
    const q = this.locate(body.x, body.z);
    if (Math.abs(q.d) > HW + 0.6 || q.dist > HW + 3) return false;
    const lim = HW - extent(body.h === undefined ? 0 : body.h - this.pts[q.i].h);
    if (q.d > lim) pushDir(body, -q.rt.x, -q.rt.z, q.d - lim);
    else if (q.d < -lim) pushDir(body, q.rt.x, q.rt.z, -lim - q.d);
    return true;
  }

  /** Quem volta da cidade reaparece na pista de volta (sentido de Salto), em frente à saída. */
  arrival() {
    const p = this.hw.world(this.s + 80, 6.8);
    return { x: p.x, z: p.z, h: p.h + Math.PI };
  }

  update(s) {
    this.group.visible = s > this.s - 1200 && s < this.s + 700;
  }

  /** Traço da alça nos mapas (centro da faixa), com a largura da pista. */
  drawMap(g, P, width) {
    g.beginPath();
    this.taper.forEach((q, i) => {
      const [x, y] = P((q.a.x + q.b.x) / 2, (q.a.z + q.b.z) / 2);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    for (const p of this.pts) g.lineTo(...P(p.x, p.z));
    this.ring.drawMap(g, P, width);
    g.lineWidth = width;
    g.stroke();
  }
}
