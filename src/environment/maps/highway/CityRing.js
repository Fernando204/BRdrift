import {
  Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, PlaneGeometry, MeshStandardMaterial,
} from 'three';
import { createCanvasTexture } from '../../textures.js';
import { put, stripe, annulus } from './RestKit.js';
import { ISLAND_TOP, CURB_REACH, inTriangle, triangleCurbNormal, circleCurbNormal, pushCapsule } from './Islands.js';

/**
 * Rotatória das saídas para as cidades (Jua, Tupi, Maracá e Pitanga), no eixo da própria rodovia: a ponte é
 * "cortada" por um disco de tabuleiro de 27 m de raio, com a ilha central e um anel de duas faixas. As duas pistas
 * chegam ao anel pelos lados (a ida pelo oeste, a volta pelo leste, em relação ao sentido de s), contornam a ilha
 * pela direita (sentido anti-horário visto de cima, mão brasileira) e seguem em frente; a perna da cidade sai do
 * anel para a direita da ida (a alça de ExitRamps.js, reta, até o túnel). Quem vai para a cidade pela ida faz um
 * quarto de volta; quem vem pela volta, três quartos.
 *
 * Referencial (a, b) do anel: a ao longo da rodovia (sentido de s), b para a esquerda de quem anda para +a; o ângulo
 * θ cresce no sentido de circulação (a = r·cosθ, b = r·sinθ). Entradas: ida em θ ≈ 195°–205°, volta em ≈ 15°–25°,
 * perna da cidade em 270°.
 *
 * A ilha central e os triângulos são como calçadas (highway/Islands.js): meio-fio de 15 cm, dá para subir com o carro
 * e andar por cima. Sólidos só o poste da placa do meio, as placas de seta na borda da ilha e, na ponta de cada
 * triângulo, o poste da placa e o amortecedor zebrado.
 */
export const RING = {
  island: 9.4,           // raio da ilha central (com o meio-fio)
  inner: 10.0,           // borda interna do asfalto
  outer: 19.6,           // borda externa do anel (duas faixas de 4,8 m)
  rim: 26.6,             // face da mureta do disco
  laneIn: 12.4,          // eixo da faixa interna
  laneOut: 17.2,         // eixo da faixa externa
  leg: 150,              // do centro até a boca do túnel
  yieldR: 24.6,          // raio da linha de "dê a preferência" nas quatro entradas
};
export const FACE_HW = 11.2;                                     // face das muretas da ponte (HighwayMap)
export const LEG_LANE = 2.35;                                    // eixo da faixa da perna (a = ±)
RING.gap = Math.sqrt(RING.rim ** 2 - FACE_HW ** 2);              // ~24,1: onde as muretas da ponte param
// Ilhas triangulares (separadores) de cada entrada: a mureta central acaba na ponta da ilha da rodovia, o triângulo separa os dois
// sentidos até o anel e as pistas se unem em volta da ilha central. Em (a, b) do anel: a ilha da rodovia fica sobre b = 0 (a = ±base..±apex),
// a da perna sobre a = 0 (b = -base..-apex).
export const SPLIT = { base: 21, len: 36, hw: 2.7, legBase: 20.4, legLen: 26, legHw: 1.1, h: ISLAND_TOP };
RING.median = SPLIT.base + SPLIT.len + 2.5;                      // onde a mureta central acaba (amortecedor zebrado, logo depois da ponta)
const OPEN = { hw: Math.asin(FACE_HW / RING.rim), leg: 0 };      // aberturas da mureta do disco (rad)
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const rad = d => d * Math.PI / 180;
const CY = new CylinderGeometry(1, 1, 1, 40), BX = new BoxGeometry(1, 1, 1), SP = new SphereGeometry(1, 8, 6);

export class CityRing {
  constructor(exit, tunnel, half) {
    this.exit = exit, this.T = tunnel, this.HW = half;
    const f = exit.hw.frame(exit.s);
    this.h = f.h, this.cx = f.x, this.cz = f.z;
    this.ax = Math.sin(f.h), this.az = Math.cos(f.h);       // +a: ao longo da rodovia
    this.bx = Math.cos(f.h), this.bz = -Math.sin(f.h);      // +b: esquerda
    OPEN.leg = Math.asin((half + 0.15) / RING.rim);
    this.#solids();
  }

  /**
   * Ilhas (no mundo) e o que é sólido em cima delas: triângulos [{x, z} × 3] e cápsulas [ax, az, bx, bz, raio]. As
   * posições são as mesmas de build().
   */
  #solids() {
    this.tris = this.splitters().map(t => t.pts.map(p => this.xz(p.a, p.b)));
    const caps = this.caps = [[this.cx, this.cz, this.cx, this.cz, 0.32]];   // poste da placa no meio da ilha (0,5 x 0,5 m)
    for (const c0 of [200, 20, 270]) {
      for (const dd of [-11, 0, 11]) {   // placas de seta (1,5 m de largura, embaixo a 0,6 m do chão) na borda da ilha
        const p = this.at(rad(c0 + dd), RING.island - 0.5), nx = p.x - this.cx, nz = p.z - this.cz, nl = Math.hypot(nx, nz), tx = nz / nl, tz = -nx / nl;
        caps.push([p.x - tx * 0.75, p.z - tz * 0.75, p.x + tx * 0.75, p.z + tz * 0.75, 0.08]);
      }
    }
    for (const t of this.splitters()) {   // ponta de cada triângulo: poste da placa e amortecedor zebrado (0,6 m de largura)
      const tp = this.xz(t.tip.a, t.tip.b), o = t.out, lx = o.z, lz = -o.x;
      caps.push([tp.x - o.x * 0.5, tp.z - o.z * 0.5, tp.x - o.x * 0.5, tp.z - o.z * 0.5, 0.07]);
      const bx = tp.x + o.x * 0.4, bz = tp.z + o.z * 0.4;
      caps.push([bx - lx * 0.05, bz - lz * 0.05, bx + lx * 0.05, bz + lz * 0.05, 0.27]);
    }
  }

  /** (a, b) do anel → mundo. */
  xz(a, b) {
    return { x: this.cx + a * this.ax + b * this.bx, z: this.cz + a * this.az + b * this.bz };
  }

  /** Ponto do anel no ângulo θ (rad) e raio r. */
  at(theta, r) {
    return this.xz(r * Math.cos(theta), r * Math.sin(theta));
  }

  /** (x, z) do mundo → { a, b }. */
  local(x, z, out = { a: 0, b: 0 }) {
    const dx = x - this.cx, dz = z - this.cz;
    out.a = dx * this.ax + dz * this.az, out.b = dx * this.bx + dz * this.bz;
    return out;
  }

  /** Ângulo θ de um ponto do mundo (para quem dá a preferência a quem circula). */
  theta(x, z) {
    const p = this.local(x, z);
    return Math.atan2(p.b, p.a);
  }

  /** Ilhas triangulares: [{ pts: [{a, b}] (base, base, ponta), axis: 'a' | 'b' }]. */
  splitters() {
    const S = SPLIT, out = [];
    for (const sgn of [-1, 1]) out.push({ pts: [{ a: sgn * S.base, b: -S.hw }, { a: sgn * S.base, b: S.hw }, { a: sgn * (S.base + S.len), b: 0 }], tip: { a: sgn * (S.base + S.len), b: 0 }, out: { x: sgn * this.ax, z: sgn * this.az } });
    out.push({ pts: [{ a: -S.legHw, b: -S.legBase }, { a: S.legHw, b: -S.legBase }, { a: 0, b: -(S.legBase + S.legLen) }], tip: { a: 0, b: -(S.legBase + S.legLen) }, out: { x: -this.bx, z: -this.bz } });
    return out;
  }

  // ------------------------------------------------------------------ construção
  /** `B`: { road, paint, conc, metal, lamp, stripes } (Bufs da saída); `kit`: kit da HighwayMap. */
  build(B, kit, group) {
    const { road, paint, conc, metal, lamp, stripes } = B, Y = kit.ROAD_Y, HW = this.HW, h = this.h;
    const sin = Math.sin, cos = Math.cos, DD = kit.DECK_DEPTH, bottom = kit.WATER - 5;
    const arc = (r, t0, t1, n = 48) => Array.from({ length: n + 1 }, (_, k) => this.at(t0 + (t1 - t0) * k / n, r));
    const open = [[-OPEN.hw, OPEN.hw], [Math.PI - OPEN.hw, Math.PI + OPEN.hw], [-Math.PI / 2 - OPEN.leg, -Math.PI / 2 + OPEN.leg]];
    void open;

    // asfalto: do meio-fio da ilha até a mureta do disco (anel + acostamento largo), e a laje por baixo
    annulus(road, this.cx, this.cz, RING.inner, RING.rim + 0.1, Y, 96, 1 / 6);
    conc.add(CY, put(this.cx, -DD, this.cz, 0, RING.rim + 0.5, 0.3, RING.rim + 0.5));
    // pilares (8 em volta, a 16 m) e travessas em cruz sob o disco
    for (let k = 0; k < 8; k++) {
      const p = this.at(rad(22.5 + k * 45), 16);
      conc.add(CY, put(p.x, (-DD + bottom) / 2, p.z, 0, 1.4, -DD - bottom, 1.4));
    }
    conc.add(BX, put(this.cx, -DD - 0.65, this.cz, h, 2.6, 1.3, 36));
    conc.add(BX, put(this.cx, -DD - 0.65, this.cz, h + Math.PI / 2, 2.6, 1.3, 36));

    // marcações: borda da ilha (contínua), divisão das faixas (tracejada), borda externa (interrompida nas entradas)
    const full = r => arc(r, 0, Math.PI * 2, 96);
    stripe(paint, full(RING.inner + 0.5), 0, 0.15, Y + 0.004);
    stripe(paint, full((RING.laneIn + RING.laneOut) / 2 + 0.0), 0, 0.14, Y + 0.004, { dash: 3, gap: 4.5 });
    const ro = RING.outer - 0.4, hwA = Math.asin(8.8 / ro), lgA = Math.asin((HW + 0.6) / ro);
    for (const [t0, t1] of [[hwA, Math.PI - hwA], [Math.PI + hwA, 1.5 * Math.PI - lgA], [1.5 * Math.PI + lgA, 2 * Math.PI - hwA]]) {
      stripe(paint, arc(ro, t0, t1, 36), 0, 0.15, Y + 0.004);
    }
    // continuação das linhas da pista pelo acostamento do disco (até onde a textura da ponte recomeça)
    for (const sgn of [-1, 1]) {
      for (const [b, dashed] of [[1.48, 0], [-1.48, 0], [8.52, 0], [-8.52, 0], [5.0, 1], [-5.0, 1]]) {
        const a0 = sgn * (Math.sqrt(RING.outer ** 2 - b * b) + 0.2), a1 = sgn * (RING.rim + 0.9);
        const col = Math.abs(b) < 2 ? paint : paint;   // (a cor amarela do canteiro fica na textura da ponte; aqui só o traço)
        stripe(col, [this.xz(a0, b), this.xz(a1, b)], 0, 0.15, Y + 0.004, dashed ? { dash: 3, gap: 6 } : {});
      }
    }
    // dentes de tubarão (dê a preferência) nas quatro entradas: bases para o anel, pontas para quem chega
    const tooth = (p0, dir, lat) => {
      const base = { x: p0.x, z: p0.z }, tip = { x: p0.x + dir.x * 2.3, z: p0.z + dir.z * 2.3 };
      const a = { x: base.x - lat.x * 0.4, z: base.z - lat.z * 0.4 }, b = { x: base.x + lat.x * 0.4, z: base.z + lat.z * 0.4 };
      const i0 = paint.vert(a.x, Y + 0.005, a.z, 0, 0), i1 = paint.vert(b.x, Y + 0.005, b.z, 0, 0), i2 = paint.vert(tip.x, Y + 0.005, tip.z, 0, 0);
      paint.upTri(i0, i1, i2);
    };
    const A = { x: this.ax, z: this.az }, Bv = { x: this.bx, z: this.bz };
    for (const sgn of [-1, 1]) {
      for (const b0 of [3.2, 6.8].map(v => -sgn * v)) {
        const a = sgn * (Math.sqrt(RING.outer ** 2 - b0 * b0) + 1.0);
        for (const k of [-1.35, -0.45, 0.45, 1.35]) tooth(this.xz(a, b0 + k), { x: sgn * A.x, z: sgn * A.z }, Bv);
      }
    }
    for (const k of [-1.35, -0.45, 0.45, 1.35]) tooth(this.xz(LEG_LANE + k, -(RING.outer + 1.4)), { x: -Bv.x, z: -Bv.z }, A);

    // ilhas triangulares: meio-fio de concreto, linha de bordo branca em volta, poste com a placa de "siga em frente / mantenha a direita"
    const keep = new MeshStandardMaterial({ map: keepRightTexture(), roughness: 0.5 }), topBuf = new (kit.Buf)();
    for (const t of this.splitters()) {
      const w = t.pts.map(p => this.xz(p.a, p.b)), top = SPLIT.h, n0 = conc.count;
      for (const p of w) conc.vert(p.x, top, p.z, 0, 0);
      conc.upTri(n0, n0 + 1, n0 + 2);
      {   // canteiro gramado dentro do meio-fio (0,3 m de borda de concreto)
        const cc = { x: (w[0].x + w[1].x + w[2].x) / 3, z: (w[0].z + w[1].z + w[2].z) / 3 }, ids = w.map(p => { const dx = p.x - cc.x, dz = p.z - cc.z, d = Math.hypot(dx, dz) || 1, k = Math.max(0, 1 - 0.32 / d); return topBuf.vert(cc.x + dx * k, top + 0.01, cc.z + dz * k, 0, 0); });
        topBuf.upTri(ids[0], ids[1], ids[2]);
      }
      for (let k = 0; k < 3; k++) {
        const p = w[k], q = w[(k + 1) % 3], i = conc.count;
        conc.vert(p.x, 0, p.z, 0, 0), conc.vert(q.x, 0, q.z, 1, 0), conc.vert(q.x, top, q.z, 1, 0.2), conc.vert(p.x, top, p.z, 0, 0.2);
        conc.i.push(i, i + 1, i + 2, i, i + 2, i + 3, i, i + 2, i + 1, i, i + 3, i + 2);   // as duas faces
      }
      // linha de bordo (0,35 m para fora do meio-fio)
      const c = { x: (w[0].x + w[1].x + w[2].x) / 3, z: (w[0].z + w[1].z + w[2].z) / 3 };
      const grow = p => { const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1, k = 0.5; return { x: p.x + dx / d * k, z: p.z + dz / d * k }; };
      const ring = [...w.map(grow), grow(w[0])];
      stripe(paint, ring, 0, 0.15, Y + 0.004);
      const tp = this.xz(t.tip.a, t.tip.b), yaw = Math.atan2(t.out.x, t.out.z);
      metal.add(BX, put(tp.x - t.out.x * 0.5, 1.1, tp.z - t.out.z * 0.5, 0, 0.1, 2.2, 0.1));
      const m = new Mesh(new PlaneGeometry(0.8, 0.8), keep);
      m.position.set(tp.x - t.out.x * 0.5 + t.out.x * 0.06, 2.4, tp.z - t.out.z * 0.5 + t.out.z * 0.06), m.rotation.y = yaw;
      group.add(m);
      stripes.add(BX, put(tp.x + t.out.x * 0.4, 0.5, tp.z + t.out.z * 0.4, yaw, 0.6, 1, 0.5));   // ponta zebrada
    }

    { const tm = topBuf.mesh(new MeshStandardMaterial({ color: 0x4d7c36, roughness: 1 }), { cast: false }); if (tm) group.add(tm); }

    // ilha: meio-fio (altura de calçada), gramado, arbustos, placas com o nome da cidade (uma para cada sentido) e setas
    conc.add(CY, put(this.cx, ISLAND_TOP / 2, this.cz, 0, RING.island, ISLAND_TOP, RING.island));
    const green = new MeshStandardMaterial({ color: 0x4d7c36, roughness: 1 });
    const grass = new Mesh(CY, green);
    grass.scale.set(RING.island - 0.4, 0.02, RING.island - 0.4), grass.position.set(this.cx, ISLAND_TOP + 0.002, this.cz), grass.receiveShadow = true;
    group.add(grass);
    const bushes = new MeshStandardMaterial({ color: 0x2f6b2a, roughness: 1 });
    const bush = new (kit.Buf)();
    for (let k = 0; k < 14; k++) {
      const th = k / 14 * Math.PI * 2 + 0.2, rr = 4.4 + (k % 3) * 1.4, p = this.at(th, rr), s = 0.55 + (k % 4) * 0.12;
      bush.add(SP, put(p.x, ISLAND_TOP + s * 0.35, p.z, 0, s * 1.3, s, s * 1.3));
    }
    const bm = bush.mesh(bushes);
    if (bm) group.add(bm);
    for (const dir of [-1, 1]) {   // -1: para quem chega pela ida; +1: pela volta
      const yaw = dir < 0 ? h + Math.PI : h, off = 0.35 * dir * -1;
      void off;
      const bx = this.cx - dir * this.ax * 0.3, bz = this.cz - dir * this.az * 0.3;
      const board = new Mesh(new PlaneGeometry(6.6, 1.9), kit.sign(this.exit.name.toUpperCase(), this.exit.info));
      board.position.set(bx, 3.6, bz), board.rotation.y = yaw;
      group.add(board);
    }
    metal.add(BX, put(this.cx, 1.7, this.cz, h, 0.5, 3.0, 0.5));
    metal.add(BX, put(this.cx, 3.6, this.cz, h, 6.8, 2.1, 0.5));
    const chev = new MeshStandardMaterial({ map: chevronTexture(), roughness: 0.6 });
    for (const c0 of [200, 20, 270]) {
      for (const dd of [-11, 0, 11]) {
        const th = rad(c0 + dd), p = this.at(th, RING.island - 0.5), nx = p.x - this.cx, nz = p.z - this.cz, nl = Math.hypot(nx, nz), yaw = Math.atan2(nx / nl, nz / nl);
        const m = new Mesh(new PlaneGeometry(1.5, 1.5), chev);
        m.position.set(p.x, 1.35, p.z), m.rotation.y = yaw;
        group.add(m);
        metal.add(BX, put(p.x - nx / nl * 0.08, 0.7, p.z - nz / nl * 0.08, yaw, 0.1, 1.4, 0.1));
      }
    }

    // muretas do disco (com o fundo da laje): três trechos, entre as aberturas da ponte e da perna
    const wallArc = (t0, t1) => {
      const n = Math.max(6, Math.ceil((t1 - t0) * RING.rim / 2.2)), path = [];
      for (let k = 0; k <= n; k++) {
        const th = t0 + (t1 - t0) * k / n, p = this.at(th, RING.rim), nx = cos(th) * this.ax + sin(th) * this.bx, nz = cos(th) * this.az + sin(th) * this.bz;
        path.push({ x: p.x, z: p.z, nx, nz, u: k * 0.55 });
      }
      kit.extrude(conc, path, kit.PARAPET);
    };
    wallArc(OPEN.hw, Math.PI - OPEN.hw);
    wallArc(Math.PI + OPEN.hw, 1.5 * Math.PI - OPEN.leg);
    wallArc(1.5 * Math.PI + OPEN.leg, 2 * Math.PI - OPEN.hw);
    // amortecedores zebrados nas pontas da mureta central (um de cada lado do anel, em cada pista)
    for (const sgn of [-1, 1]) {
      const p = this.xz(sgn * RING.median, 0);
      stripes.add(BX, put(p.x, 0.5, p.z, h, 0.85, 1, 1.4));
    }

    // placas: "dê a preferência" (R-2) sobre as muretas, uma para cada entrada; e "rotatória" antes
    const yield2 = new MeshStandardMaterial({ map: yieldTexture(), roughness: 0.6 });
    const hwx = kit.hw, sign = (s, l, yaw, mat, w, hgt, y0, py) => {
      const p = hwx.world(s, l);
      metal.add(BX, put(p.x, y0 + py / 2, p.z, p.h, 0.12, py, 0.12));
      const m = new Mesh(new PlaneGeometry(w, hgt), mat);
      m.position.set(p.x, y0 + py + hgt / 2 - 0.1, p.z), m.rotation.y = p.h + yaw;
      group.add(m);
      return p;
    };
    const E = this.exit.s;
    sign(E - 38, -11.38, Math.PI, yield2, 1.2, 1.2, 1.05, 2.2);
    sign(E + 38, 11.38, 0, yield2, 1.2, 1.2, 1.05, 2.2);
    for (const [s, l, yaw] of [[E - 150, -11.38, Math.PI], [E + 150, 11.38, 0]]) {
      const p = sign(s, l, yaw, new MeshStandardMaterial({ visible: false }), 0.01, 0.01, 1.05, 3.4);
      const m = new Mesh(new PlaneGeometry(4.6, 1.5), kit.sign('ROTATÓRIA', `${this.exit.name} · dê a preferência`));
      m.position.set(p.x, 1.05 + 3.4 + 0.9, p.z), m.rotation.y = p.h + yaw;
      group.add(m);
      metal.add(BX, put(p.x, 1.05 + 3.4 + 0.9, p.z, p.h, 4.8, 1.7, 0.1));
    }
    {   // a perna: preferência para quem sai da cidade
      const p = this.xz(HW + 0.2, -(RING.rim + 7)), yawBack = Math.atan2(-this.bx, -this.bz);
      metal.add(BX, put(p.x, 1.05 + 1.1, p.z, h, 0.12, 2.2, 0.12));
      const m = new Mesh(new PlaneGeometry(1.2, 1.2), yield2);
      m.position.set(p.x, 1.05 + 2.8, p.z), m.rotation.y = yawBack;
      group.add(m);
    }
    // postes de luz sobre o acostamento do disco (braço sobre o anel), longe das entradas
    for (const deg of [40, 90, 140, 230, 310]) {
      const th = rad(deg), p = this.at(th, RING.rim - 2.2), arm = this.at(th, RING.rim - 5.6);
      const yaw = Math.atan2(arm.x - p.x, arm.z - p.z);
      metal.add(BX, put(p.x, 4.3, p.z, 0, 0.22, 8.6, 0.22));
      metal.add(BX, put((p.x + arm.x) / 2, 8.5, (p.z + arm.z) / 2, yaw, 0.14, 0.14, 3.6));
      lamp.add(BX, put(arm.x, 8.4, arm.z, yaw, 0.5, 0.2, 1.0));
    }
  }

  // ------------------------------------------------------------------ consultas
  /** Sobre o asfalto do disco (anel e acostamento)? */
  onRoad(x, z, slack = 0) {
    const d = Math.hypot(x - this.cx, z - this.cz);
    return d <= RING.rim + slack && d >= RING.island - slack;
  }

  /** Dentro do tabuleiro do disco (inclusive a ilha)? */
  onDeck(x, z, slack = 0) {
    return Math.hypot(x - this.cx, z - this.cz) <= RING.rim + slack;
  }

  /** Perto do disco (para a fronteira da área jogável)? */
  near(x, z, slack = 0) {
    return Math.hypot(x - this.cx, z - this.cz) <= RING.rim + 2 + slack;
  }

  /** Piso das ilhas (central e triângulos): altura do topo do meio-fio, ou null fora delas. */
  islandHeight(x, z) {
    const dx = x - this.cx, dz = z - this.cz, d = Math.hypot(dx, dz);
    if (d > SPLIT.base + SPLIT.len + 1) return null;
    if (d < RING.island) return ISLAND_TOP;
    for (const w of this.tris) if (inTriangle(x, z, w)) return ISLAND_TOP;
    return null;
  }

  /** Normal do meio-fio mais perto (ilha ou triângulo), para a física das rodas e a suspensão. */
  curbNormal(x, z, out) {
    if (Math.hypot(x - this.cx, z - this.cz) > SPLIT.base + SPLIT.len + 2) return false;
    if (circleCurbNormal(x, z, this.cx, this.cz, RING.island, CURB_REACH, out)) return true;
    for (const w of this.tris) if (triangleCurbNormal(x, z, w, CURB_REACH, out)) return true;
    return false;
  }

  /**
   * Mureta do disco (menos as aberturas da ponte e da perna) e o que é sólido nas ilhas (postes, placas, amortecedores;
   * as ilhas em si são calçadas, ver islandHeight). true se tratou o corpo (está sobre o disco).
   */
  collide(body, extent, pushDir) {
    const dx = body.x - this.cx, dz = body.z - this.cz, d = Math.hypot(dx, dz);
    if (d < SPLIT.base + SPLIT.len + 4) for (const c of this.caps) pushCapsule(body, c[0], c[1], c[2], c[3], c[4], extent, pushDir);
    if (d > RING.rim + 0.5) return false;
    const a = dx * this.ax + dz * this.az, b = dx * this.bx + dz * this.bz;
    const nx = d > 1e-3 ? dx / d : 1, nz = d > 1e-3 ? dz / d : 0;
    const th = Math.atan2(b, a), inHw = Math.abs(wrap(th)) < OPEN.hw || Math.abs(wrap(th - Math.PI)) < OPEN.hw;
    const inLeg = Math.abs(wrap(th + Math.PI / 2)) < OPEN.leg;
    const ext = body.h === undefined ? extent(0) : extent(body.h - Math.atan2(nz, -nx));
    if (!inHw && !inLeg && d > RING.rim - ext) pushDir(body, -nx, -nz, d - (RING.rim - ext));
    if (inLeg && -b > RING.outer + 1) {   // entre as muretas da perna
      const lim = this.HW - extent(body.h === undefined ? 0 : body.h - this.T.h);
      if (a > lim) pushDir(body, -this.ax, -this.az, a - lim);
      else if (a < -lim) pushDir(body, this.ax, this.az, -lim - a);
    }
    return true;
  }

  drawMap(g, P, width) {
    const rm = (RING.inner + RING.outer) / 2, [x, y] = P(this.cx, this.cz), [x2, y2] = P(this.cx + rm, this.cz);
    const r = Math.hypot(x2 - x, y2 - y);
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, Math.PI * 2);
    for (const t of this.splitters()) {
      t.pts.forEach((p, k) => { const w = this.xz(p.a, p.b), [qx, qy] = P(w.x, w.z); k ? g.lineTo(qx, qy) : g.moveTo(qx, qy); });
      g.closePath();
    }
    g.lineWidth = width;
  }
}

function chevronTexture() {
  return createCanvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#f4c20d', g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111', g.lineWidth = 8, g.strokeRect(4, 4, w - 8, h - 8);
    g.lineWidth = 16, g.lineCap = 'butt', g.lineJoin = 'miter';
    g.beginPath(), g.moveTo(36, 24), g.lineTo(84, 64), g.lineTo(36, 104), g.stroke();
  });
}

function keepRightTexture() {
  return createCanvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#fff', g.beginPath(), g.arc(64, 64, 62, 0, Math.PI * 2), g.fill();
    g.fillStyle = '#1456b8', g.beginPath(), g.arc(64, 64, 55, 0, Math.PI * 2), g.fill();
    g.fillStyle = '#fff', g.beginPath(), g.moveTo(38, 36), g.lineTo(70, 36), g.lineTo(70, 24), g.lineTo(96, 50), g.lineTo(70, 76), g.lineTo(70, 64), g.lineTo(52, 64), g.lineTo(52, 104), g.lineTo(38, 104), g.closePath(), g.fill();
  });
}

function yieldTexture() {
  return createCanvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#fff', g.fillRect(0, 0, w, h);
    g.fillStyle = '#d3151b';
    g.beginPath(), g.moveTo(6, 14), g.lineTo(122, 14), g.lineTo(64, 118), g.closePath(), g.fill();
    g.fillStyle = '#fff';
    g.beginPath(), g.moveTo(26, 26), g.lineTo(102, 26), g.lineTo(64, 94), g.closePath(), g.fill();
  });
}
