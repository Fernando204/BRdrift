import { surface } from '../../surfaces.js';
import {
  Group, Mesh, Shape, ExtrudeGeometry, BoxGeometry, CylinderGeometry, PlaneGeometry, BufferGeometry,
  Float32BufferAttribute, MeshStandardMaterial, MeshBasicMaterial, DoubleSide, Color,
} from 'three';
import { siteRect } from '../terrain/sites.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAMP } from '../../LampField.js';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { seededRandom } from '../../../utils/MathUtils.js';

/**
 * Túnel no fim de uma estrada: a boca de concreto na encosta de um morro e o tubo iluminado por dentro.
 * Entrando de carro além de TRIGGER metros, o jogo viaja para o mapa `to` (tela de carregamento) e o
 * carro sai pela boca do túnel do outro mapa que leva de volta para cá.
 *
 * Referencial do túnel: d ao longo dele (0 = boca, positivo para dentro) e l para o lado.
 * O morro é um relevo (altura por ponto) que sobe atrás da boca, com um "corte" vertical onde fica a
 * parede de concreto: por isso, olhando pela boca, aparece o tubo, e não o morro.
 *
 * Definição: { x, z, h } ou { road, radius, near? } (ponto em que a estrada cruza o raio; `near` escolhe
 * entre vários cruzamentos da mesma estrada), { to, name, destination }, e opcionalmente `width` (11 m:
 * mão dupla; a rodovia usa um túnel largo, de quatro faixas, com a abóbada achatada) e `arrivalLane`
 * (deslocamento lateral de quem chega pelo túnel: na rodovia, a faixa da direita, não o canteiro) e `depth` (até
 * onde se enxerga o tubo: nas cidades o fundo escuro fica perto, pois adiante as ruas fazem curva e o relevo sobe).
 */
export const TUBE_LENGTH = 70;
const WALL_H = 4.6, LENGTH = TUBE_LENGTH, TRIGGER = 12, CITY_DEPTH = 30;
const HILL = { peak: 40, rx: 70, rz: 60, z: 60 };

export class Tunnel {
  constructor(map, def) {
    this.map = map;
    this.to = def.to ?? def.para;
    this.name = def.name ?? def.nome ?? 'Túnel';
    this.destination = def.destination ?? def.destino ?? '';
    this.W = def.width ?? 11;
    this.archH = Math.min(this.W / 2, def.archHeight ?? 5.5);   // 11 m: semicírculo; mais largo: elipse
    this.faceW = this.W + 29;
    this.faceH = WALL_H + this.archH + 4.9;
    this.extra = (this.W - 11) / 2;                             // morro e encostas crescem com a largura
    this.arrivalLane = def.arrivalLane ?? 0;
    this.depth = def.depth ?? CITY_DEPTH;
    let { x, z, h } = def;
    if (def.road) ({ x, z, h } = findPortal(map, def.road, def.radius, def.near));
    this.x = x, this.z = z, this.h = h;
    this.fx = Math.sin(h), this.fz = Math.cos(h);     // para dentro do túnel
    this.lx = Math.cos(h), this.lz = -Math.sin(h);    // para o lado (eixo x do grupo girado)
  }

  #tmp = { d: 0, l: 0 };
  local(px, pz, out = this.#tmp) {
    const dx = px - this.x, dz = pz - this.z;
    out.d = dx * this.fx + dz * this.fz, out.l = dx * this.lx + dz * this.lz;
    return out;
  }

  world(l, d) {
    return { x: this.x + this.lx * l + this.fx * d, z: this.z + this.lz * l + this.fz * d };
  }

  /** O carro entrou o bastante no túnel? */
  contains(s) {
    const p = this.local(s.x, s.z);
    return p.d > TRIGGER && p.d < LENGTH && Math.abs(p.l) < this.W / 2;
  }

  /** Chegada por este túnel: um pouco fora da boca, de frente para a estrada (na faixa `arrivalLane`). */
  arrival() {
    const p = this.world(this.arrivalLane, -14);
    return { x: p.x, z: p.z, h: this.h + Math.PI };
  }

  /**
   * Relevo: o tubo é um sítio plano na cota da estrada na boca (o terreno sai de dentro dele; TerrainField.addSite).
   * As bordas ficam com o morro e a boca (noEdges).
   */
  terrainSites() {
    const st = siteRect('túnel ' + this.name, (u, v) => this.world(u, v), { u0: -this.W / 2 - 0.6, u1: this.W / 2 + 0.6, v0: 0.3, v1: LENGTH + 3 }, { x: this.x, z: this.z });
    st.noEdges = true;
    return [st];
  }

  /** Área do morro (sem construções nem árvores geradas). */
  blocks(x, z, r) {
    const p = this.local(x, z);
    return p.d > -32 - r && p.d < 165 + r && Math.abs(p.l) < 112 + this.extra + r;
  }

  build() {
    const group = new Group();
    // relevo: na cota da estrada na boca (a do sítio do tubo); sem relevo, 0
    const inside = this.world(0, 5), S = this.map.siteY?.(inside.x, inside.z) ?? 0;
    group.position.set(this.x, S, this.z);
    group.rotation.y = this.h;
    const concreteTex = createCanvasTexture(256, 256, (g, w, h) => {
      noiseFill(g, w, h, '#9c9a94', 5e3, 0.12);
      g.strokeStyle = 'rgba(0,0,0,.18)', g.lineWidth = 2;
      for (let y = 0; y <= h; y += 64) g.beginPath(), g.moveTo(0, y), g.lineTo(w, y), g.stroke();
    }, 0.25, 0.25);
    const concrete = new MeshStandardMaterial({ map: concreteTex, roughness: 0.9 });

    const W = this.W, ARCH = this.archH, FACE_W = this.faceW, FACE_H = this.faceH;
    // boca: parede com o arco recortado
    const s = new Shape();
    s.moveTo(-FACE_W / 2, 0), s.lineTo(-W / 2, 0), s.lineTo(-W / 2, WALL_H);
    s.absellipse(0, WALL_H, W / 2, ARCH, Math.PI, 0, true, 0);
    s.lineTo(W / 2, 0), s.lineTo(FACE_W / 2, 0), s.lineTo(FACE_W / 2, FACE_H), s.lineTo(-FACE_W / 2, FACE_H), s.closePath();
    const face = new Mesh(new ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: false, curveSegments: 20 }), concrete);
    face.position.z = -0.6;
    face.castShadow = face.receiveShadow = true;

    // tubo por dentro: paredes, abóbada, luzes e o fundo escuro
    const inner = new MeshStandardMaterial({ color: 0x6d6c68, roughness: 0.85, side: DoubleSide });
    const wallL = new PlaneGeometry(LENGTH, WALL_H); wallL.rotateY(Math.PI / 2); wallL.translate(-W / 2, WALL_H / 2, LENGTH / 2);
    const wallR = new PlaneGeometry(LENGTH, WALL_H); wallR.rotateY(-Math.PI / 2); wallR.translate(W / 2, WALL_H / 2, LENGTH / 2);
    const vault = new CylinderGeometry(W / 2, W / 2, LENGTH, 24, 1, true, Math.PI / 2, Math.PI);
    vault.rotateX(Math.PI / 2), vault.scale(1, ARCH / (W / 2), 1), vault.translate(0, WALL_H, LENGTH / 2);
    const tube = new Mesh(mergeGeometries([wallL, wallR, vault]), inner);
    [wallL, wallR, vault].forEach(g => g.dispose());
    const lamps = [];
    for (let d = 4; d < LENGTH; d += 7) {
      lamps.push(new BoxGeometry(0.5, 0.12, 1.4).translate(0, WALL_H + ARCH - 0.2, d));
      if (W > 16) for (const side of [-1, 1]) lamps.push(new BoxGeometry(0.5, 0.12, 1.4).translate(side * W / 4, WALL_H + ARCH * 0.866 - 0.2, d));   // túnel largo: uma fileira sobre cada mão
      for (const side of [-1, 1]) lamps.push(new BoxGeometry(0.08, 0.1, 0.8).translate(side * (W / 2 - 0.05), 3.4, d + 3.5));
    }
    for (let d = 7; d < LENGTH; d += 14) for (const l of W > 16 ? [-W / 4, W / 4] : [0]) {
      const p = this.world(l, d);
      this.map.lamps?.add(p.x, S + WALL_H + ARCH * 0.9, p.z, 17, LAMP.TUNNEL);
    }
    this.lampMaterial = new MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd27a, emissiveIntensity: 2.2 });
    const lampMesh = new Mesh(mergeGeometries(lamps), this.lampMaterial);
    lamps.forEach(g => g.dispose());
    const end = new Mesh(new PlaneGeometry(W, WALL_H + ARCH), new MeshBasicMaterial({ color: 0x050505 }));
    end.rotation.y = Math.PI, end.position.set(0, (WALL_H + ARCH) / 2, this.depth);

    // placa sobre a boca: nome do túnel e para onde vai
    const signTex = createCanvasTexture(512, 128, (g, w, h) => {
      g.fillStyle = '#0f5a32', g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff', g.lineWidth = 5, g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#fff', g.textAlign = 'center', g.textBaseline = 'middle';
      g.font = 'bold 44px system-ui,sans-serif', g.fillText(this.name.toUpperCase(), w / 2, 46);
      g.font = 'bold 30px system-ui,sans-serif', g.fillText('→ ' + this.destination, w / 2, 94);
    });
    this.signMaterial = new MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0, roughness: 0.5 });
    const sign = new Mesh(new PlaneGeometry(W > 16 ? 12 : 9, W > 16 ? 3 : 2.25), this.signMaterial);
    sign.rotation.y = Math.PI, sign.position.set(0, WALL_H + ARCH + 2.4, -0.62);

    // morro
    const hillGeo = hillGeometry(FACE_W, this.extra, W);
    const T = this.map.terrain;
    if (T?.active) {
      // relevo: as partes baixas do morro (a frente plana e as bordas) ficam logo abaixo do terreno em volta; as
      // altas continuam na cota da boca + o relevo do morro (onde o terreno é mais alto, ele as cobre)
      const P = hillGeo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const y = P.getY(i);
        if (y >= 1) continue;
        const w = this.world(P.getX(i), P.getZ(i));
        P.setY(i, Math.min(y, T.rawHeightAt(w.x, w.z) - 0.1 - S));
      }
      hillGeo.computeVertexNormals();
    }
    const hill = new Mesh(hillGeo, surface(new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }), 'morro'));
    hill.receiveShadow = true;

    group.add(face, tube, lampMesh, end, sign, hill);
    if (T?.active) {
      // a parede da boca desce até abaixo do terreno (dos lados da estrada ele pode ser mais baixo que a boca)
      const footing = new Mesh(new BoxGeometry(FACE_W, 8, 1.6), concrete);
      footing.position.set(0, -4, 0.2);
      footing.receiveShadow = true;
      group.add(footing);
    }
    group.traverse(o => { if (o.isMesh && o !== hill) o.receiveShadow = true; });
    this.map.group.add(group);

    // colisões: paredes da boca, encostas do morro e o fundo do túnel
    const rect = (l0, l1, d0, d1) => {
      const c = this.world((l0 + l1) / 2, (d0 + d1) / 2);
      this.map.addObstacle([c.x, c.z, this.lx, this.lz, (l1 - l0) / 2, (d1 - d0) / 2]);
    };
    for (const side of [-1, 1]) {
      const a = W / 2 + 0.3, b = 105 + this.extra, f = FACE_W / 2 + 6;
      side < 0 ? rect(-b, -a, -0.8, 150) : rect(a, b, -0.8, 150);
      side < 0 ? rect(-b, -f, -28, -0.8) : rect(f, b, -28, -0.8);
    }
    rect(-W / 2, W / 2, LENGTH, LENGTH + 3);
  }

  setNight(night) {
    if (this.signMaterial) this.signMaterial.emissiveIntensity = night ? 0.6 : 0;
  }

  /** Símbolo do túnel nos mapas (arco escuro na boca), por cima das ruas. */
  drawMapTop(g, P, k) {
    const [x, y] = P(this.x, this.z), r = Math.max(5, 9 * k * 4 * this.W / 11);
    g.save();
    g.translate(x, y);
    g.rotate(-Math.atan2(this.fx, this.fz) + Math.PI);
    g.fillStyle = '#5a5650', g.strokeStyle = '#fff', g.lineWidth = Math.max(1.5, r * 0.18);
    g.beginPath(), g.arc(0, 0, r, Math.PI, 0), g.lineTo(r, r * 0.35), g.lineTo(-r, r * 0.35), g.closePath(), g.fill(), g.stroke();
    g.fillStyle = '#111', g.beginPath(), g.arc(0, r * 0.35, r * 0.5, Math.PI, 0), g.fill();
    g.restore();
  }
}

/**
 * Ponto em que a estrada com esse nome cruza o raio dado (de dentro para fora) e o rumo dela ali.
 * Se ela cruza o raio mais de uma vez, `near` ([x, z]) escolhe o cruzamento mais perto dele.
 */
function findPortal(map, roadName, radius, near) {
  const R2 = radius * radius;
  let best = null, bestD = Infinity;
  for (const r of map.network.roads) {
    if (map.names[r.n] !== roadName) continue;
    const P = r.P;
    for (let k = 2; k < P.length; k += 2) {
      let ax = P[k - 2], az = P[k - 1], bx = P[k], bz = P[k + 1];
      const ina = ax * ax + az * az <= R2, inb = bx * bx + bz * bz <= R2;
      if (ina === inb) continue;
      if (!ina) [ax, az, bx, bz] = [bx, bz, ax, az];   // de dentro (a) para fora (b)
      const dx = bx - ax, dz = bz - az, A = dx * dx + dz * dz, B = 2 * (ax * dx + az * dz), C = ax * ax + az * az - R2;
      const t = (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
      const p = { x: ax + dx * t, z: az + dz * t, h: Math.atan2(dx, dz) };
      if (!near) return p;
      const d = Math.hypot(p.x - near[0], p.z - near[1]);
      if (d < bestD) best = p, bestD = d;
    }
  }
  if (best) return best;
  throw new Error(`Estrada do túnel não encontrada: ${roadName}`);
}

/**
 * Relevo do morro no referencial do túnel: x para o lado, z para dentro. Sobe atrás da boca (corte
 * vertical em z = 0 na largura da parede) e desce nos flancos, que avançam um pouco para a frente. O corte
 * fica aberto na boca (largura W): fechado, ele tampa o tubo; o que sobra do vão fica atrás da parede.
 */
export function hillGeometry(FACE_W, extra, W) {
  const xs = [], zs = [-34, -24, -14, -6, -0.6, -0.55, 6, 14, 24, 36, 50, 66, 84, 104, 126, 150, 172];
  const X = 110 + Math.ceil(extra / 5) * 5, RX = HILL.rx + extra;
  for (let x = -X; x <= X; x += 5) xs.push(x);
  const rand = seededRandom(4242), H = (x, z) => {
    const base = HILL.peak * Math.exp(-((x / RX) ** 2 + ((Math.max(z, 0) - HILL.z) / HILL.rz) ** 2));
    if (z >= -0.55) return base;
    const open = Math.min(1, Math.max(0, (Math.abs(x) - FACE_W / 2 - 2) / 18));   // na frente da boca fica plano
    return base * open * Math.exp(-((z / 22) ** 2));
  };
  const pos = [], col = [], idx = [], c = new Color(), grass = new Color(0x4f7a37), dark = new Color(0x2f5226), rock = new Color(0x8a857a);
  for (const z of zs) for (const x of xs) {
    const h = H(x, z), edge = Math.abs(x) > X - 6 || z > 166 || z < -30;
    const y = edge ? -1.5 : h + (h > 1 ? (rand() - 0.5) * 2.2 : 0);
    pos.push(x, y, z);
    const steep = Math.abs(H(x, z + 3) - H(x, z - 3)) > 6 || (z > -1 && z < 7 && Math.abs(x) < FACE_W / 2 + 4);
    c.copy(steep ? rock : grass).lerp(dark, rand() * 0.45);
    col.push(c.r, c.g, c.b);
  }
  const n = xs.length;
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (zs[j] === -0.6 && xs[i] < W / 2 && xs[i + 1] > -W / 2) continue;   // vão da boca
    const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
