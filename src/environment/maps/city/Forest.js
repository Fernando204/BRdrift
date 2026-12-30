import { Mesh, CylinderGeometry, BoxGeometry, MeshStandardMaterial, BackSide, Matrix4, Quaternion, Vector3 } from 'three';
import { finish } from '../../../core/streaming/Pacer.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture } from '../../textures.js';
import { seededRandom } from '../../../utils/MathUtils.js';

/**
 * Floresta em volta da cidade: um anel de mata (pinheiros e árvores de copa redonda) entre os raios
 * `inner` e `outer`. A área jogável é o círculo de raio `limit`; as ruas são cortadas nele e cada uma
 * que sai termina numa cancela (menos a do túnel). Atrás das árvores, um "paredão" de mata pintado
 * num cilindro dá a impressão de floresta sem fim, sem custar milhares de árvores a mais.
 */
const SPACING = 12;            // m entre árvores (com sorteio)
const ROAD_CLEARANCE = 5;      // m livres da borda das ruas

export class ForestRing {
  constructor(map, { inner, outer, limit }) {
    this.map = map;
    this.inner = inner;
    this.outer = outer;
    this.radius = limit;            // raio da área jogável
  }

  /** Construções geradas que caem na floresta (ou além dela) saem. */
  blocks(x, z, r) {
    return Math.hypot(x, z) + r > this.inner - 4;
  }

  /** Árvores do anel, sorteadas sempre iguais: [x, z, escala, copa redonda]. */
  trees() { return finish(this.treeSteps()); }

  /** O mesmo, em etapas. */
  *treeSteps() {
    const rand = seededRandom(7719), out = [], net = this.map.network, tunnels = this.map.tunnels || [];
    for (let r = this.inner; r < this.outer; r += SPACING) {
      const n = Math.floor(2 * Math.PI * r / SPACING);
      for (let i = 0; i < n; i++) {
        if (!(i & 63)) yield;
        const a = (i + rand() * 0.8) / n * 2 * Math.PI, rr = r + (rand() - 0.5) * SPACING * 0.9;
        const x = Math.sin(a) * rr, z = Math.cos(a) * rr, s = 0.85 + rand() * 0.8, round = rand() < 0.45;
        const p = net.nearest(x, z);
        if (p && p[0] - p[2][4] < ROAD_CLEARANCE) continue;
        if (tunnels.some(t => t.blocks(x, z, 3)) || this.map.town?.inWater(x, z, 3)) continue;
        out.push([x, z, s, round]);
      }
    }
    return out;
  }

  build() {
    const group = this.map.group;
    // paredão de mata no fundo (visto por dentro)
    const R = this.outer + 12, H = 26;
    const tex = createCanvasTexture(512, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const rand = seededRandom(91);
      for (let i = 0; i < 90; i++) {
        const x = rand() * w, top = 10 + rand() * 50, r = 10 + rand() * 22;
        g.fillStyle = `hsl(${100 + rand() * 30},${30 + rand() * 15}%,${10 + rand() * 10}%)`;
        g.beginPath(), g.ellipse(x, top + r, r, r * 1.1, 0, 0, 7), g.fill();
        g.fillRect(x - r, top + r, r * 2, h);
      }
    }, Math.round(2 * Math.PI * R / 70), 1);
    const T = this.map.terrain, geo = new CylinderGeometry(R, R, H, 256, 1, true);
    if (T?.active) {
      // relevo: cada coluna do paredão começa 1,5 m abaixo do terreno ali (a mata acompanha os morros em volta)
      const P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + H / 2 - 0.5 + T.heightAt(P.getX(i), P.getZ(i)) - 1);
      geo.computeBoundingSphere();
    }
    // o paredão abre onde fica o aeroporto (com as cabeceiras)
    if (this.map.airport) {
      const P = geo.attributes.position, I = geo.index.array, keep = [];
      for (let i = 0; i < I.length; i += 6) {
        const x = (P.getX(I[i]) + P.getX(I[i + 4])) / 2, z = (P.getZ(I[i]) + P.getZ(I[i + 4])) / 2;      // uma coluna: dois triângulos
        if (!this.map.airport.blocks(x, z, 14)) keep.push(...I.slice(i, i + 6));
      }
      geo.setIndex(keep);
    }
    const wall = this.wall = new Mesh(geo, new MeshStandardMaterial({
      map: tex, alphaTest: 0.5, side: BackSide, roughness: 1, color: 0x9ab08a,
    }));
    if (!T?.active) wall.position.y = H / 2 - 0.5;
    group.add(wall);

    // cancelas onde as ruas saem do círculo (as dos túneis continuam)
    const parts = { post: [], bar: [] }, m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1);
    const tunnels = this.map.tunnels || [], widths = this.map.network.halfWidths;
    for (const e of this.map.roadEnds) {
      if (tunnels.some(t => Math.hypot(e.x - t.x, e.z - t.z) < 160)) continue;
      const len = Math.hypot(e.dx, e.dz) || 1, dx = e.dx / len, dz = e.dz / len;
      const hw = widths[e.c] + 0.6, cx = e.x - dx * 1.5, cz = e.z - dz * 1.5, ang = Math.atan2(dx, dz);
      q.setFromAxisAngle(up, ang);
      const y0 = this.map.terrain?.heightAt(cx, cz) ?? 0;   // relevo: na cota da rua ali
      const at = (l, y) => new Vector3(cx - dz * l, y + y0, cz + dx * l);
      for (const l of [-hw, hw]) parts.post.push(new BoxGeometry(0.16, 1.15, 0.16).applyMatrix4(m.compose(at(l, 0.58), q, one)));
      parts.bar.push(new BoxGeometry(hw * 2 + 0.3, 0.24, 0.08).applyMatrix4(m.compose(at(0, 1.0), q, one)));
      this.map.addObstacle([cx, cz, -dz, dx, hw + 0.2, 0.3]);
    }
    if (parts.bar.length) {
      const stripes = createCanvasTexture(64, 8, (g, w, h) => {
        for (let i = 0; i < 8; i++) g.fillStyle = i % 2 ? '#f4f4f0' : '#d8262b', g.fillRect(i * 8, 0, 8, h);
      }, 6, 1);
      group.add(new Mesh(mergeGeometries(parts.post), new MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.7 })));
      group.add(new Mesh(mergeGeometries(parts.bar), new MeshStandardMaterial({ map: stripes, roughness: 0.6 })));
      for (const list of Object.values(parts)) list.forEach(g => g.dispose());
    }
  }

  /** Anel de mata no minimapa e no mapa do GPS. */
  drawMap(g, P, k) {
    const [cx, cy] = P(0, 0), mid = (this.inner + this.radius) / 2;
    g.save();
    g.strokeStyle = 'rgba(28,70,32,.9)', g.lineWidth = Math.max(3, (this.outer - this.inner) * k);
    g.beginPath(), g.arc(cx, cy, (this.inner + this.outer) / 2 * k, 0, Math.PI * 2), g.stroke();
    g.strokeStyle = 'rgba(16,44,20,.55)', g.lineWidth = Math.max(2, (this.radius - this.inner) * k);
    g.beginPath(), g.arc(cx, cy, mid * k, 0, Math.PI * 2), g.stroke();
    g.restore();
  }
}
