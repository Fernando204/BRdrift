import { Group, Mesh, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Color } from 'three';
import { Tunnel, TUBE_LENGTH } from './city/Tunnel.js';
import { seededRandom } from '../../utils/MathUtils.js';
import { Interchange, auxWidth, NOSES, reach, MOUTH, LANE } from './highway/Interchange.js';
import { DRIFT_EXIT } from './highway/DriftLayout.js';

/**
 * Saídas da Rodovia do Mar para as quatro cidades. Cada uma tem um trevo (highway/Interchange.js): faixas de
 * desaceleração e de aceleração nos dois sentidos, alças, um viaduto sobre a rodovia e o laço, sem rotatória nem
 * cruzamento em nível: a rodovia passa direto. O túnel da cidade fica numa ilha rochosa à direita da ida, a MOUTH m do
 * eixo (a boca do túnel é a mesma da cidade, ver city/Tunnel.js e maps.config.js).
 *
 * Quem volta da cidade reaparece na saída do túnel, na mão de quem vai para a rodovia.
 */

export const EXITS = [
  { id: 'jua', name: 'Jua', info: 'cidade colonial', s: 3500 },
  { id: 'tupi', name: 'Tupi', info: 'cidade do lago', s: 8000 },
  { id: 'maraca', name: 'Maracá', info: 'cidade portuária', s: 16500 },
  { id: 'pitanga', name: 'Pitanga', info: 'cidade das flores', s: 21500 },
];

/** Todos os trevos da rodovia: os das cidades e o da Ilha do Drift (que não tem túnel, ver highway/DriftComplex.js). */
export const JUNCTIONS = [DRIFT_EXIT, ...EXITS];

export const EXIT_W = 9.4;         // largura do túnel (mão dupla)

/** Largura das faixas auxiliares dos trevos em s, do lado `side` (-1: à direita da ida; +1: à esquerda). */
export function exitAuxWidth(s, side) {
  let w = 0;
  for (const e of JUNCTIONS) if (Math.abs(s - e.s) < reach(e.decel)) w += auxWidth(s - e.s, side, e.decel);
  return w;
}

/** Pontas (s) onde a mureta da ponte começa ou acaba por causa das alças, do lado `side`. */
export function exitNoses(side) {
  return JUNCTIONS.flatMap(e => NOSES[side].map(a => e.s + a));
}

export class Exit {
  constructor(hw, def, kit) {
    Object.assign(this, def);
    this.hw = hw, this.kit = kit;
    const F = hw.frame(def.s), h = F.h;
    const rt = { x: -Math.cos(h), z: Math.sin(h) };   // direita da rodovia: para onde fica o túnel
    const H = Math.atan2(rt.x, rt.z);
    const mouth = { x: F.x + rt.x * MOUTH, z: F.z + rt.z * MOUTH };
    this.tunnel = new Tunnel(hw, {
      x: mouth.x, z: mouth.z, h: H, width: EXIT_W, archHeight: 4.8, arrivalLane: LANE, depth: TUBE_LENGTH,
      to: def.id, name: 'Túnel de ' + def.name, destination: def.name,
    });
    this.inter = new Interchange(this, hw, kit);
  }

  // ------------------------------------------------------------------ construção
  build() {
    const group = this.group = new Group();
    this.inter.build(group);
    this.tunnel.build();
    group.add(this.pedestal());
    this.hw.group.add(group);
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
  /** Piso do trevo em (x, z) no nível `level` (out.height, out.onRoad); false fora dele. */
  surface(x, z, level, out) { return this.inter.surface(x, z, level, out); }

  /** Pertence ao trevo (limites do mapa)? */
  contains(x, z) { return this.inter.contains(x, z); }

  curbNormal(x, z, out) { return this.inter.curbNormal(x, z, out); }

  /** Muretas e obstáculos do trevo; true se o corpo está nele (aí as muretas da ponte não valem). */
  collide(body, extent, pushDir) { return this.inter.collide(body, extent, pushDir); }

  /** Quem volta da cidade reaparece na perna, um pouco fora da boca do túnel, na faixa da direita, de frente para a rotatória. */
  arrival() {
    return this.tunnel.arrival();
  }

  update(s) {
    this.group.visible = Math.abs(s - this.s) < 1300;
  }

  /** Traço do trevo nos mapas, com a largura da pista. */
  drawMap(g, P, width) {
    this.inter.drawMap(g, P, width);
  }
}
