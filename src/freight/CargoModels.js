import {
  Group, Mesh, InstancedMesh, CylinderGeometry, BoxGeometry, MeshStandardMaterial, Matrix4, Quaternion, Euler, Vector3, Color,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture } from '../environment/textures.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { VARIANTS, MAX_PIECES, layoutPieces, stakePositions, bayCenters } from './CargoLayout.js';

/**
 * Mercadoria em 3D sobre a carreta: um InstancedMesh por variante (toras, madeira serrada, vigas, barras de aço), com
 * até MAX_PIECES peças; `count` é quantas estão visíveis (carregar aumenta, descarregar diminui, de cima para baixo).
 * A peça que está chegando (ou saindo) desce/sobe do gancho do pórtico. Uma só chamada de desenho por carga.
 *
 * As malhas e texturas são compartilhadas por todas as cargas (criadas na primeira vez), então trocar de carga não cria
 * nada de novo além do InstancedMesh.
 */
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3(), _c = new Color();
const cache = {};

function woodTexture(base, dark) {
  return createCanvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = base, g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = dark, g.globalAlpha = 0.12 + Math.random() * 0.2, g.lineWidth = 1 + Math.random() * 2;
      g.beginPath(), g.moveTo(0, Math.random() * h), g.lineTo(w, Math.random() * h), g.stroke();
    }
    g.globalAlpha = 1;
  });
}

function parts(variant) {
  if (cache[variant]) return cache[variant];
  const V = VARIANTS[variant];
  let geometry, material;
  if (V.shape === 'cylinder') {                       // tora: casca escura nas laterais e miolo claro nas pontas
    geometry = new CylinderGeometry(V.d / 2, V.d / 2 * 0.96, V.len, 12);
    geometry.rotateX(Math.PI / 2);
    material = [
      new MeshStandardMaterial({ map: woodTexture('#6a4a2b', '#2f1e10'), roughness: 0.95 }),
      new MeshStandardMaterial({ color: 0xd2ad74, roughness: 0.9 }),
    ];
  } else if (V.shape === 'box') {                     // pacote de tábuas
    geometry = new BoxGeometry(V.w, V.h, V.len);
    const side = woodTexture('#c99a5b', '#8a5f2f');
    material = new MeshStandardMaterial({ map: side, roughness: 0.85 });
  } else if (V.shape === 'beam') {                    // viga em I: mesas e alma
    const f = new BoxGeometry(V.w, 0.035, V.len), web = new BoxGeometry(0.03, V.h - 0.07, V.len);
    const top = f.clone().translate(0, V.h / 2 - 0.0175, 0), bottom = f.clone().translate(0, -V.h / 2 + 0.0175, 0);
    geometry = mergeGeometries([top, bottom, web]);
    material = new MeshStandardMaterial({ color: 0x6d7782, roughness: 0.5, metalness: 0.65 });
  } else {                                            // feixe de barras (vergalhão): 7 barras em favo
    const rods = [], r = V.d / 6.4;
    for (const [x, y] of [[0, 0], ...[0, 1, 2, 3, 4, 5].map(k => [Math.cos(k * Math.PI / 3) * r * 2.05, Math.sin(k * Math.PI / 3) * r * 2.05])]) {
      rods.push(new CylinderGeometry(r, r, V.len, 8).rotateX(Math.PI / 2).translate(x, y, 0));
    }
    geometry = mergeGeometries(rods);
    material = new MeshStandardMaterial({ color: 0x8d6a52, roughness: 0.55, metalness: 0.7 });
  }
  return (cache[variant] = { geometry, material });
}

function sharedMaterials() {
  return cache.misc ||= {
    steel: new MeshStandardMaterial({ color: 0x30343a, roughness: 0.6, metalness: 0.6 }),
    dunnage: new MeshStandardMaterial({ map: woodTexture('#8a6a43', '#3a2a18'), roughness: 0.95 }),
    stake: new MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.55, metalness: 0.5 }),
  };
}

export class CargoMeshes {
  /**
   * @param variant toras | serrada | vigas | barras
   * @param deck    { y, z0, z1, half } do piso da carreta (ver CargoLayout)
   * @param seed    varia as folgas
   */
  constructor(variant, deck, seed = 1) {
    this.variant = variant;
    this.deck = deck;
    this.pieces = layoutPieces(variant, deck, seed);
    const { geometry, material } = parts(variant);
    this.group = new Group();
    this.group.name = 'Carga_' + variant;
    this.mesh = new InstancedMesh(geometry, material, MAX_PIECES);
    this.mesh.frustumCulled = false;          // a carreta se move: o raio de corte da instância não acompanha
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.base = new Float32Array(MAX_PIECES * 16);
    const V = VARIANTS[variant], rand = Math.sin(seed * 12.9898) * 43758.5453;
    this.pieces.forEach((p, i) => {
      _p.set(p.x, p.y, p.z);
      _q.setFromEuler(_e.set(0, p.yaw, 0));
      _s.set(p.scale, p.scale, 1);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
      _m.toArray(this.base, i * 16);
      // cada peça com um tom: toras e tábuas variam mais, o aço quase nada
      const t = (Math.sin(i * 91.7 + rand) * 0.5 + 0.5);
      const v = V.shape === 'cylinder' || V.shape === 'box' ? 0.78 + t * 0.3 : 0.88 + t * 0.2;
      this.mesh.setColorAt(i, _c.setRGB(v, v, v));
    });
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = 0;
    this.group.add(this.mesh);
    this.#fixtures();
    this.group.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));
    this.count = 0;
    this.#sync();
  }

  #fixtures() {
    const mat = sharedMaterials(), V = VARIANTS[this.variant], deck = this.deck;
    this.fixtures = new Group();
    if (V.stakes) {                                   // cavaletes: postes de aço nas pontas das baias, dos dois lados
      const h = Math.max(...this.pieces.map(p => p.y)) - deck.y + 0.35;
      const geo = new BoxGeometry(0.07, h, 0.07);
      for (const s of stakePositions(deck)) {
        const post = new Mesh(geo, mat.stake);
        post.position.set(s.x, deck.y + h / 2, s.z);
        post.castShadow = true;
        this.fixtures.add(post);
      }
    }
    if (V.dunnage) {                                  // caibros de madeira sob as vigas (3 por baia)
      const geo = new BoxGeometry(deck.half * 2 - 0.1, 0.1, 0.12);
      for (const zc of bayCenters(deck)) {
        for (const dz of [-1.6, 0, 1.6]) {
          const b = new Mesh(geo, mat.dunnage);
          b.position.set(0, deck.y + 0.05, zc + dz);
          b.castShadow = true;
          this.fixtures.add(b);
        }
      }
    }
    this.fixtures.visible = false;
    this.group.add(this.fixtures);
  }

  #sync() {
    this.mesh.count = this.count;
    this.fixtures.visible = this.count > 0;
  }

  /** Mostra `n` peças (inteiro 0..MAX_PIECES). */
  setCount(n) {
    this.count = Math.max(0, Math.min(MAX_PIECES, Math.round(n)));
    this.#sync();
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * A peça de índice `i` (a última visível) chegando/saindo do gancho: `t` 0..1 (1 = no lugar). Sobe até `lift` m no começo
   * e entra inclinada; as demais ficam na posição de repouso.
   */
  drop(i, t, lift = 3.2) {
    if (i < 0 || i >= this.count) return;
    _m.fromArray(this.base, i * 16);
    const k = t >= 1 ? 0 : (1 - t) * (1 - t);
    if (k) {
      _m.decompose(_p, _q, _s);
      _p.y += lift * k;
      _q.multiply(new Quaternion().setFromEuler(_e.set(0, 0, (1 - t) * 0.25)));
      _m.compose(_p, _q, _s);
    }
    this.mesh.setMatrixAt(i, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Posição (no referencial da carreta) da peça i quando está no lugar. */
  slot(i) {
    const p = this.pieces[Math.max(0, Math.min(MAX_PIECES - 1, i))];
    return { x: p.x, y: p.y, z: p.z };
  }

  dispose() {
    this.group.removeFromParent();
    this.mesh.dispose();                              // geometria e materiais são compartilhados
    this.fixtures.removeFromParent();
  }
}
