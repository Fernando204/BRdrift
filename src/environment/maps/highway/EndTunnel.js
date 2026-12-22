import { Group, Mesh, BoxGeometry, CylinderGeometry, PlaneGeometry } from 'three';
import { Tunnel } from '../city/Tunnel.js';
import { Exit } from '../ExitRamps.js';

/**
 * Fim da Rodovia do Mar: do outro lado do retorno (em frente a quem chega pela ponte) o anel se abre e a pista continua
 * por um último trecho de ponte até uma ilha rochosa, onde fica o Túnel da Aurora, de quatro faixas, que leva a Monte
 * Aurora. Quem não quer ir até lá contorna o farol e volta, como antes.
 *
 * Referencial: o da rodovia, que continua reto depois de L (s ao longo do eixo, l para a esquerda de quem vai).
 */
export const END = Object.freeze({ mouth: 130, inside: 70, gantry: 62 });   // m depois do centro do retorno: a boca do túnel e o pórtico
const HILL_X = 120, HILL_Z0 = -34, HILL_Z1 = 172;                             // tamanho do morro (ver Tunnel.js, com 24 m de largura)

export class EndTunnel {
  /** ringS: s do centro do retorno; gap: distância dele até onde as muretas do trecho final encontram a do anel. */
  constructor(hw, kit, ringS, gap) {
    this.hw = hw, this.kit = kit, this.ringS = ringS;
    this.id = 'aurora';
    this.s0 = ringS + gap;                    // começo do trecho final
    this.s1 = ringS + END.mouth;              // boca do túnel
    this.s = this.s1;                         // (semente da ilha de rocha: ExitRamps.pedestal)
    const p = hw.world(this.s1, 0);
    this.tunnel = new Tunnel(hw, { x: p.x, z: p.z, h: p.h, width: 24, archHeight: 6, arrivalLane: 6.8, depth: END.inside, to: 'aurora', name: 'Túnel da Aurora', destination: 'Monte Aurora' });
  }

  build() {
    const { hw, kit } = this, { Buf, extrude, placed, PARAPET, mat, FACE, ROAD, DECK, DECK_DEPTH, WATER, ROAD_Y } = kit;
    const group = this.group = new Group(), B = { road: new Buf(), concrete: new Buf(), metal: new Buf(), lamp: new Buf(), pool: new Buf() };
    const box = new BoxGeometry(1, 1, 1), col = new CylinderGeometry(1, 1, 1, 14), P = (s, l) => hw.world(s, l);
    const rows = (a, b) => { const n = Math.max(1, Math.round((b - a) / 8)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };
    // asfalto com as faixas pintadas (na textura); dentro do túnel, de parede a parede
    for (const [a, b, w] of [[this.s0 - 0.9, this.s1, ROAD], [this.s1, this.s1 + END.inside, 12]]) {
      let prev = -1;
      for (const s of rows(a, b)) {
        const u = w / ROAD / 2 + 0.5, p = P(s, -w), q = P(s, w);
        const i = B.road.vert(p.x, ROAD_Y, p.z, 1 - u, s / 12), j = B.road.vert(q.x, ROAD_Y, q.z, u, s / 12);
        if (prev >= 0) B.road.upTri(prev, i, prev + 1), B.road.upTri(prev + 1, i, j);
        prev = i;
      }
    }
    // muretas laterais até a parede do túnel e o fundo do tabuleiro até a ilha
    const path = (list, l, side) => list.map(s => { const p = P(s, l), c = Math.cos(p.h), n = Math.sin(p.h); return { x: p.x, z: p.z, nx: side * c, nz: -side * n, u: s / 4 }; });
    for (const side of [-1, 1]) extrude(B.concrete, path(rows(this.s0, this.s1 - 0.6), side * FACE, side), PARAPET);
    extrude(B.concrete, path(rows(this.s0, this.s1 + HILL_Z0 + 4), 0, 1), [[-DECK, -DECK_DEPTH], [DECK, -DECK_DEPTH]]);
    // um par de pilares no meio do vão
    const sp = (this.s0 + this.s1 + HILL_Z0) / 2, top = -DECK_DEPTH - 1.3, bottom = WATER - 5, c0 = P(sp, 0);
    B.concrete.add(box, placed(c0.x, -DECK_DEPTH - 0.65, c0.z, c0.h, DECK * 2 - 1.5, 1.3, 2.4));
    for (const l of [-6, 6]) { const q = P(sp, l); B.concrete.add(col, placed(q.x, (top + bottom) / 2, q.z, q.h, 1.05, top - bottom, 1.05)); }
    // postes sobre as muretas, com as poças de luz (à noite)
    for (const s of [this.s0 + 14, this.s0 + 46, this.s0 + 78]) for (const side of [-1, 1]) {
      const p = P(s, side * 11.45), arm = P(s, side * 10.1), head = P(s, side * 8.6), n = B.pool.count;
      B.metal.add(box, placed(p.x, 5.6, p.z, p.h, 0.22, 9.2, 0.22)), B.metal.add(box, placed(arm.x, 10.15, arm.z, p.h, 2.9, 0.14, 0.14));
      B.lamp.add(box, placed(head.x, 10.02, head.z, p.h, 1.1, 0.22, 0.5));
      hw.lamps.add(head.x, 9.9, head.z, 32);
      for (const [dl, ds] of [[-6, -7.5], [6, -7.5], [-6, 7.5], [6, 7.5]]) { const q = P(s + ds, side * 5.2 + dl); B.pool.vert(q.x, ROAD_Y + 0.01, q.z, dl > 0 ? 1 : 0, ds > 0 ? 1 : 0); }
      B.pool.upTri(n, n + 1, n + 2), B.pool.upTri(n + 1, n + 3, n + 2);
    }
    // pórtico: para quem sai do retorno, Monte Aurora; para quem chega do túnel, Salto
    const sg = this.ringS + END.gantry, g = P(sg, 0);
    for (const side of [-1, 1]) { const q = P(sg, side * 11.35); B.metal.add(box, placed(q.x, 4.35, q.z, g.h, 0.35, 6.6, 0.35)); }
    B.metal.add(box, placed(g.x, 7.55, g.z, g.h, 23.2, 0.45, 0.45));
    for (const [side, material] of [[-1, kit.sign('MONTE AURORA', '↑  Túnel da Aurora')], [1, kit.sign('SALTO DE PIRAPORA', 'Rodovia do Mar · 25 km')]]) {
      const c = P(sg, side * 5), f = P(sg + side * 0.17, side * 5), h = side < 0 ? g.h + Math.PI : g.h;
      B.metal.add(box, placed(c.x, 6.1, c.z, h, 7.5, 2.5, 0.3));
      const panel = new Mesh(new PlaneGeometry(7.2, 2.25), material);
      panel.position.set(f.x, 6.1, f.z), panel.rotation.y = h;
      group.add(panel);
    }
    for (const [name, opts] of [['road', { up: true, cast: false }], ['concrete'], ['metal'], ['lamp'], ['pool', { up: true, cast: false }]]) {
      const mesh = B[name].mesh(mat[name], opts);
      if (mesh) group.add(mesh);
    }
    box.dispose(), col.dispose();
    this.tunnel.build();
    group.add(Exit.prototype.pedestal.call(this, HILL_X, HILL_Z0, HILL_Z1));   // a mesma ilha de rocha dos túneis das cidades
    hw.group.add(group);
    return this;
  }

  // ------------------------------------------------------------------ consultas (p: { s, l } na rodovia)
  /** No trecho final (depois do anel) ou dentro do túnel? */
  contains(p, margin = 1) {
    return p.s > this.s0 - 1.5 && p.s < this.s1 + END.inside + 30 && Math.abs(p.l) < this.kit.DECK + margin;
  }

  onRoad(p) { return Math.abs(p.l) <= (p.s > this.s1 ? 12 : this.kit.ROAD); }

  /** Muretas laterais (dentro do túnel valem as paredes dele). push(profundidade, lado). */
  collide(p, ext, push) {
    if (p.s > this.s1 - 0.8) return;
    const lim = this.kit.FACE - ext;
    if (p.l > lim) push(p.l - lim, -1);
    else if (p.l < -lim) push(-lim - p.l, 1);
  }

  /** Traço nos mapas: do anel à boca do túnel. */
  drawMap(g, P) {
    const a = this.hw.world(this.s0 - 3, 0), [ax, ay] = P(a.x, a.z);
    g.beginPath(), g.moveTo(ax, ay);
    const b = this.hw.world(this.s1, 0), [bx, by] = P(b.x, b.z);
    g.lineTo(bx, by), g.stroke();
  }
}
