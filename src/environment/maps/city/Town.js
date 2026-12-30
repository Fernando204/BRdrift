import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, BufferGeometry, Float32BufferAttribute, CylinderGeometry, CircleGeometry,
  PlaneGeometry, ExtrudeGeometry, Shape, Vector3, CatmullRomCurve3, TubeGeometry, DoubleSide, AdditiveBlending,
  Matrix4, ConeGeometry, SphereGeometry, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvasTexture, noiseFill } from '../../textures.js';
import { seededRandom } from '../../../utils/MathUtils.js';
import { surface } from '../../surfaces.js';
import { ROAD_Y } from './Curbs.js';
import { createLakeMaterial, lakeGeometry, sandGeometry } from './LakeWater.js';
import { Parts, Frame, createTownMaterials, hex } from './TownParts.js';

/**
 * Marcos das cidades da Rodovia do Mar (Jua, Tupi, Maracá e Pitanga; dados de tools/gerar_cidades_mar.py):
 * igrejas e capelas, chafarizes (clássico, de jatos, espelho d'água e monumental), coretos, monumentos,
 * torre do relógio, prefeitura, jardins, pergolados, lagos com passarela, ponte e ilha, anfiteatro,
 * parquinho, porto com cais, barcos, molhe e farol, mercado de peixe, feira, estufa, moinho e relógio de flores.
 *
 * Cada marco é montado em coordenadas locais (frente para +z, ver Frame) e vira poucas malhas por marco.
 * Os pisos das praças (calçadão), gramados, árvores e bancos vêm do planejamento urbano (CityMap).
 * Aqui também ficam as águas (lagos e baía: o carro não entra), pontes, cais e o piso deles.
 */
export const FLOOR_Y = ROAD_Y + 0.15;       // piso das praças (a mesma altura da calçada)
const WATER_Y = 0.09;
const BEACH_WATER = -0.42;                  // lago com prainha: a água fica abaixo do gramado (a bacia vem no relevo do gerador)
const SOLID_CELL = 64;
const WADE = 3.2, WADE_CAR = 0.5;            // m que dá para entrar na água de uma prainha, a pé e de carro

const K = {
  stone: 0xcbc4b4, stoneD: 0x9a9384, stoneL: 0xe4ddcc, white: 0xf4f0e6, cream: 0xe9dfc3, roof: 0xa8452f, roofD: 0x7e3524,
  wood: 0x7b5837, woodL: 0xa8804f, iron: 0x2b2e33, bronze: 0x7a6a45, green: 0x3f7d3b, greenD: 0x2f6330, glassC: 0xb9e6ee,
  gold: 0xe6c458, win: 0x2a3a4c, lamp: 0xffe0a0, red: 0xc0392b, blue: 0x2c6fa8, navy: 0x15405f,
};

// ---------------------------------------------------------------------- pegadas (obstáculos e áreas livres)
/** Pegadas sólidas de um marco, em coordenadas locais: { c: [x, z, raio] } ou { r: [x, z, meia largura, meia profundidade] }. */
function footprint(m) {
  const w = m.w || 0, d = m.d || 0, r = m.r || 0;
  switch (m.t) {
    case 'igreja': return [{ r: [0, 1.5, w / 2 + 0.6, d / 2 + 1.6] }];
    case 'capela': return [{ r: [0, 1.0, w / 2 + 0.5, d / 2 + 1.8] }];
    case 'chafariz': return m.estilo === 'espelho' ? [{ r: [0, 0, w / 2 + 0.9, d / 2 + 0.9] }] : m.estilo === 'jatos' ? [] : [{ c: [0, 0, r + 0.9] }];
    case 'coreto': return [{ c: [0, 0, r + 0.7] }];
    case 'monumento': return [{ c: [0, 0, 3.3] }];
    case 'relogio': return [{ r: [0, 0, 3.4, 3.4] }];
    case 'prefeitura': return [{ r: [0, 0.8, w / 2 + 0.5, d / 2 + 2.2] }];
    case 'mercado': return [{ r: [0, 0, w / 2 + 0.4, d / 2 + 0.4] }];
    case 'pergolado': return pergolaColumns(m).map(([x, z]) => ({ c: [x, z, 0.45] }));
    case 'anfiteatro': return [{ r: [0, m.r * 0.35, m.r + 0.5, m.r * 0.65 + 0.5] }];   // palco e arquibancada
    case 'playground': return [{ r: [0, 0, 7, 5.5] }];
    case 'estufa': return [{ r: [0, 0, w / 2 + 0.3, d / 2 + 0.3] }];
    case 'moinho': return [{ c: [0, 0, 5.4] }];
    case 'relogio_flores': return [{ c: [0, 0, r + 0.6] }];
    case 'farol': return [{ c: [0, 0, 3.4] }];
    case 'bandeiras': return Array.from({ length: m.n || 3 }, (_, k) => ({ c: [(k - ((m.n || 3) - 1) / 2) * 5, 0, 0.5] }));
    case 'jardim': return m.estilo === 'aneis' ? [] : m.r ? [{ c: [0, 0, m.r + 0.4] }] : [{ r: [0, 0, m.w / 2 + 0.3, m.d / 2 + 0.3] }];
    case 'feira': return stallSpots(m).map(([x, z]) => ({ r: [x, z, 1.8, 1.25] }));
    default: return [];
  }
}

function pergolaColumns(m) {
  const out = [], n = Math.max(2, Math.round(m.w / 4.5) + 1);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) out.push([-m.w / 2 + 0.3 + (m.w - 0.6) * i / (n - 1), s * (m.d / 2 - 0.3)]);
  return out;
}

function stallSpots(m) {
  const out = [], cols = Math.max(2, Math.floor(m.w / 8)), rows = 3;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out.push([(i - (cols - 1) / 2) * (m.w / cols), (j - 1) * (m.d / 3.2)]);
  return out;
}

// ---------------------------------------------------------------------- água (geometria 2D)
function prepareWater(w) {
  const P = w.pts, n = P.length;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, area = 0;
  for (let i = 0; i < n; i++) {
    const [x, z] = P[i], [xn, zn] = P[(i + 1) % n];
    x0 = Math.min(x0, x), x1 = Math.max(x1, x), z0 = Math.min(z0, z), z1 = Math.max(z1, z);
    area += x * zn - xn * z;
  }
  return { ...w, x0, x1, z0, z1, ccw: area > 0, n, shoreN: w.trecho || n, beach: w.borda === 'praia', y: 0 };
}

/** Ponto dentro do polígono d'água, distância à borda e o ponto mais perto dela. */
function waterQuery(w, x, z, out) {
  const P = w.pts, n = w.n;
  let inside = false, best = Infinity, bx = 0, bz = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [ax, az] = P[j], [cx, cz] = P[i];
    if ((az > z) !== (cz > z) && x < (cx - ax) * (z - az) / (cz - az) + ax) inside = !inside;
    const dx = cx - ax, dz = cz - az, L2 = dx * dx + dz * dz;
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const qx = ax + dx * t, qz = az + dz * t, d = (x - qx) ** 2 + (z - qz) ** 2;
    if (d < best) best = d, bx = qx, bz = qz;
  }
  out.inside = inside, out.d = Math.sqrt(best), out.qx = bx, out.qz = bz;
  return out;
}

const _wq = { inside: false, d: 0, qx: 0, qz: 0 };

export class Town {
  constructor(map, D) {
    this.map = map;
    this.marcos = D.marcos || [];
    this.waters = (D.aguas || []).map(prepareWater);
    this.walks = [];                 // pontes, píeres e molhe: { x0, z0, x1, z1, w, h0, h1, arch }
    this.islands = [];               // ilhas: { x, z, r, h }
    this.solids = [];                // pegadas no mundo: { x, z, r } ou { x, z, c, s, hw, hd }
    this.animated = [];
    this.icons = [];
    this.group = new Group();
    this.mat = createTownMaterials();
    this.rand = seededRandom(31337);
    for (const m of this.marcos) {
      const c = Math.cos(m.a), s = Math.sin(m.a);
      for (const f of footprint(m)) {
        if (f.c) this.solids.push({ x: m.x + f.c[0] * c + f.c[1] * s, z: m.z - f.c[0] * s + f.c[1] * c, r: f.c[2] });
        else this.solids.push({ x: m.x + f.r[0] * c + f.r[1] * s, z: m.z - f.r[0] * s + f.r[1] * c, c: c, s: -s, hw: f.r[2], hd: f.r[3] });
      }
    }
  }

  // ------------------------------------------------------------------ consultas
  /** Construções, árvores e mobiliário gerados não entram nas pegadas dos marcos nem na água. */
  blocks(x, z, r) {
    return this.solidHit(x, z, r * 0.3) || this.inWater(x, z, 0.5);
  }

  /** Pegadas por célula de 64 m: a montagem pergunta por elas dezenas de milhares de vezes. */
  #solidGrid() {
    const cells = new Map();
    for (const s of this.solids) {
      const R = s.r ?? Math.hypot(s.hw, s.hd);
      for (let i = Math.floor((s.x - R) / SOLID_CELL); i <= Math.floor((s.x + R) / SOLID_CELL); i++)
        for (let j = Math.floor((s.z - R) / SOLID_CELL); j <= Math.floor((s.z + R) / SOLID_CELL); j++) {
          const k = i * 100003 + j;
          cells.has(k) ? cells.get(k).push(s) : cells.set(k, [s]);
        }
    }
    return cells;
  }

  solidHit(x, z, m) {
    const cells = this.solidCells ||= this.#solidGrid(), reach = m * 1.5;      // a folga m de um retângulo girado chega a m√2 no canto
    for (let i = Math.floor((x - reach) / SOLID_CELL); i <= Math.floor((x + reach) / SOLID_CELL); i++)
      for (let j = Math.floor((z - reach) / SOLID_CELL); j <= Math.floor((z + reach) / SOLID_CELL); j++) {
        const list = cells.get(i * 100003 + j);
        if (list && this.#touches(list, x, z, m)) return true;
      }
    return false;
  }

  #touches(list, x, z, m) {
    for (const s of list) {
      if (s.r !== undefined) { if (Math.hypot(x - s.x, z - s.z) < s.r + m) return true; continue; }
      const dx = x - s.x, dz = z - s.z;
      if (Math.abs(dx * s.c + dz * s.s) < s.hw + m && Math.abs(-dx * s.s + dz * s.c) < s.hd + m) return true;
    }
    return false;
  }

  inWater(x, z, margin = 0) {
    for (const w of this.waters) {
      if (x < w.x0 - margin || x > w.x1 + margin || z < w.z0 - margin || z > w.z1 + margin) continue;
      waterQuery(w, x, z, _wq);
      if (_wq.inside || _wq.d < margin) return true;
    }
    return false;
  }

  /** Água em (x, z), longe de pontes, píeres e ilhas: { y, distance (m até a margem), fresh (água doce) } ou null. */
  waterAt(x, z) {
    for (const w of this.waters) {
      if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
      waterQuery(w, x, z, _wq);
      if (!_wq.inside || _wq.d < (w.beach ? 2 : 0.8)) continue;
      if (this.onWalk(x, z) || this.islands.some(i => Math.hypot(x - i.x, z - i.z) < i.r + 1.8)) return null;
      return { y: w.y, distance: _wq.d, fresh: w.tipo !== 'baia' };
    }
    return null;
  }

  walkHeight(x, z) {
    for (const k of this.walks) {
      const dx = k.x1 - k.x0, dz = k.z1 - k.z0, L2 = dx * dx + dz * dz;
      const t = ((x - k.x0) * dx + (z - k.z0) * dz) / L2;
      if (t < -0.002 || t > 1.002) continue;
      const lx = (x - k.x0) - dx * t, lz = (z - k.z0) - dz * t;
      if (lx * lx + lz * lz > (k.w / 2) ** 2) continue;
      const h = k.h0 + (k.h1 - k.h0) * t + k.arch * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
      return k.ground === undefined ? h : h + k.ground - this.map.terrain.heightAt(x, z);   // sobre a bacia do lago: o deck não desce com o fundo
    }
    return null;
  }

  /** Piso: pontes, píeres, molhe, ilha e a passarela em volta dos lagos. */
  surface(x, z, out) {
    const h = this.walkHeight(x, z);
    if (h !== null) { out.onRoad = true, out.height = h; return; }
    for (const i of this.islands) {
      if (Math.hypot(x - i.x, z - i.z) < i.r) { out.onRoad = true, out.height = i.h; return; }
    }
    for (const w of this.waters) {
      if (!w.deck || x < w.x0 - 12 || x > w.x1 + 12 || z < w.z0 - 12 || z > w.z1 + 12) continue;
      waterQuery(w, x, z, _wq);
      if (!_wq.inside && _wq.d < 1.2 + w.deck) { out.onRoad = true, out.height = Math.max(out.height, 0.26); return; }
    }
  }

  /**
   * Quem cai n'água (ou chega perto demais da borda) é empurrado de volta (menos nas pontes, píeres e ilhas). Numa prainha
   * dá para molhar os pés; quem pisa fora de um píer ou de uma ilha volta para cima dele, não para a margem.
   */
  collide(body) {
    const person = body.grounded !== undefined && body.phase !== undefined;
    for (const w of this.waters) {
      const m = w.beach ? (person ? -WADE : -WADE_CAR) : person ? 0.4 : 1.7;   // distância com sinal à margem (> 0 em terra)
      if (body.x < w.x0 - 2 || body.x > w.x1 + 2 || body.z < w.z0 - 2 || body.z > w.z1 + 2) continue;
      const deck = this.nearWalk(body.x, body.z, 1.6);
      if (deck && deck.off <= 0) continue;
      waterQuery(w, body.x, body.z, _wq);
      const sd = _wq.inside ? -_wq.d : _wq.d;
      if (sd >= m) continue;
      let nx = body.x - _wq.qx, nz = body.z - _wq.qz, push = m - sd;
      const l = Math.hypot(nx, nz) || 1e-3;
      nx /= l, nz /= l;
      if (_wq.inside) nx = -nx, nz = -nz;
      if (_wq.inside) {
        const isle = this.islands.find(i => Math.hypot(body.x - i.x, body.z - i.z) < i.r + 1.5);
        if (isle) {
          const dx = isle.x - body.x, dz = isle.z - body.z, d = Math.hypot(dx, dz);
          if (d < isle.r) continue;
          nx = dx / d, nz = dz / d, push = d - isle.r + 0.02;
        } else if (deck) {
          nx = deck.nx, nz = deck.nz, push = deck.push;
        }
      }
      body.x += nx * push, body.z += nz * push;
      if (body.vx !== undefined) {
        const vn = body.vx * nx + body.vz * nz;
        if (vn < 0) body.vx -= 1.2 * vn * nx, body.vz -= 1.2 * vn * nz;
      }
    }
  }

  /** O píer ou a ponte a até `reach` m da borda, e o empurrão { nx, nz, push } para voltar a ele; null se não há. */
  nearWalk(x, z, reach) {
    let best = null;
    for (const k of this.walks) {
      const dx = k.x1 - k.x0, dz = k.z1 - k.z0, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - k.x0) * dx + (z - k.z0) * dz) / L2));
      const ex = k.x0 + dx * t - x, ez = k.z0 + dz * t - z, d = Math.hypot(ex, ez), off = d - k.w / 2;
      if (off < reach && (!best || off < best.off)) best = { off, nx: ex / (d || 1), nz: ez / (d || 1), push: off + 0.05 };
    }
    return best;
  }

  onWalk(x, z) {
    for (const k of this.walks) {
      const dx = k.x1 - k.x0, dz = k.z1 - k.z0, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - k.x0) * dx + (z - k.z0) * dz) / L2));
      if (Math.hypot(x - k.x0 - dx * t, z - k.z0 - dz * t) < k.w / 2 + 0.3) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ montagem
  *buildSteps() {
    this.textures();
    yield;
    // relevo: cada marco (e cada água) é montado como no plano, num grupo na cota do terreno dali (o gerador deixa o
    // chão plano em volta)
    const root = this.group, T = this.map.terrain;
    const onGround = (x, z) => {
      if (!T?.active) return 0;
      this.group = new Group();
      this.group.position.y = T.heightAt(x, z);
      root.add(this.group);
      return this.group.position.y;
    };
    for (const w of this.waters) {            // na cota do gramado em volta (o fundo do lago pode ser uma bacia)
      const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2, [px, pz] = w.pts[0], d = Math.hypot(px - x, pz - z);
      const ground = onGround(px + (px - x) / d * 11, pz + (pz - z) / d * 11);
      w.y = ground + (w.beach ? BEACH_WATER : WATER_Y);
      this.buildWater(w, ground);
      yield;
    }
    for (const m of this.marcos) {
      yield;
      onGround(m.x, m.z);
      const fn = BUILDERS[m.t];
      if (!fn) { console.warn('marco desconhecido', m.t); continue; }
      const parts = new Parts(), F = new Frame(parts, m.x, m.z, m.a, m.y ?? FLOOR_Y);
      const extra = fn.call(this, F, m, parts) || {};
      const meshes = parts.build(this.mat, { cast: extra.cast !== false });
      for (const k of Object.values(meshes)) this.group.add(k);
      if (m.t !== 'jardim' && m.t !== 'medalhao') this.icons.push(m);
    }
    this.group = root;
    for (const s of this.solids) {            // obstáculos dos marcos (o carro e a pessoa batem)
      if (s.r !== undefined) this.map.addCircle([s.x, s.z, s.r]);
      else this.map.addObstacle([s.x, s.z, s.c, s.s, s.hw, s.hd]);
    }
    this.map.group.add(this.group);
  }

  unfreeze() {
    for (const a of this.animated) a.obj.traverse?.(o => { o.matrixAutoUpdate = true; o.matrixWorldAutoUpdate = true; });
    for (const o of this.alwaysUpdate || []) o.matrixAutoUpdate = o.matrixWorldAutoUpdate = true;
  }

  /** Objeto animado: fn(t, dt) é chamada a cada quadro. */
  anim(obj, fn) {
    this.animated.push({ obj, fn });
    return obj;
  }

  update(t) {
    const dt = Math.min(0.1, t - (this.lastT ?? t));
    this.lastT = t;
    this.lakeMat.userData.time.value = t;
    this.waterMap.offset.set((t * 0.011) % 1, (t * 0.006) % 1);
    this.arcMap.offset.x = -(t * 0.9) % 1;
    for (const a of this.animated) a.fn(t, dt);
  }

  setNight(night) {
    this.mat.glow.emissiveIntensity = night ? 2.4 : 0.05;
    this.night = night;
    for (const f of this.nightFns || []) f(night);
  }

  // ------------------------------------------------------------------ texturas e materiais compartilhados
  textures() {
    this.waterMap = createCanvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#3a86ad', g.fillRect(0, 0, w, h);
      const r = seededRandom(5);
      for (let i = 0; i < 110; i++) {
        const x = r() * w, y = r() * h, l = 18 + r() * 40;
        g.strokeStyle = `rgba(${r() < 0.5 ? '210,240,250' : '20,70,110'},${0.1 + r() * 0.16})`, g.lineWidth = 1 + r() * 2;
        for (const dx of [-w, 0, w]) { g.beginPath(), g.moveTo(x + dx, y), g.quadraticCurveTo(x + dx + l / 2, y - 3, x + dx + l, y), g.stroke(); }
      }
    }, 14, 14);
    this.waterMat = new MeshStandardMaterial({ map: this.waterMap, roughness: 0.14, metalness: 0.15, transparent: true, opacity: 0.9 });
    this.waterMat.polygonOffset = true, this.waterMat.polygonOffsetFactor = -2, this.waterMat.polygonOffsetUnits = -2;
    this.lakeMat = createLakeMaterial();
    this.arcMap = createCanvasTexture(64, 8, (g, w, h) => {
      for (let i = 0; i < 4; i++) { g.fillStyle = `rgba(255,255,255,${i % 2 ? 0.28 : 0.85})`; g.fillRect(i * 16, 0, 14, h); }
    }, 5, 1);
    this.arcMat = new MeshBasicMaterial({ map: this.arcMap, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    this.jetMat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.58, depthWrite: false });
    this.wood = createCanvasTexture(64, 64, (g, w, h) => {
      noiseFill(g, w, h, '#9a7448', 600, 0.15);
      g.fillStyle = 'rgba(40,25,10,.45)';
      for (let k = 0; k < 4; k++) g.fillRect(0, k * 16, w, 1.5);
    });
    this.woodMat = new MeshStandardMaterial({ map: this.wood, roughness: 0.85 });
    this.stoneMat = new MeshStandardMaterial({ color: 0xcfc8b8, roughness: 0.9 });
  }

  /** Disco ou retângulo d'água de um chafariz (mesmo material, deslocamento animado). */
  pool(F, shape, y, ...dims) {
    const g = shape === 'disc' ? new CircleGeometry(dims[0], 36) : new PlaneGeometry(dims[0], dims[1]);
    g.rotateX(-Math.PI / 2);
    g.applyMatrix4(F.mat(0, y, 0));
    this.poolGeos(F).push(g);
  }

  poolGeos(F) {
    return F.pool || (F.pool = []);
  }

  flushPools(F) {
    if (!F.pool?.length) return;
    const g = mergeGeometries(F.pool.map(p => (p.index ? p.toNonIndexed() : p)), false);
    const mesh = new Mesh(g, this.waterMat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    F.pool = null;
  }

  /** Jato vertical: cilindro fino e translúcido que pulsa. */
  jet(F, lx, y, lz, h, r = 0.12, phase = 0) {
    const g = new CylinderGeometry(r * 0.35, r, h, 8, 1, true);
    const mesh = new Mesh(g, this.jetMat), p = F.world(lx, lz);
    mesh.position.set(p.x, y + h / 2, p.z);
    this.group.add(mesh);
    const base = y + h / 2;
    this.anim(mesh, (t) => { const k = 1 + 0.1 * Math.sin(t * 7 + phase); mesh.scale.y = k; mesh.position.y = y + h * k / 2; void base; });
    return mesh;
  }

  /** Arco d'água (parábola) de um ponto a outro, com o gradiente correndo. */
  arc(F, a, b, peak, geos, r = 0.07) {
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      pts.push(new Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + peak * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t));
    }
    const g = new TubeGeometry(new CatmullRomCurve3(pts), 18, r, 5, false);
    g.applyMatrix4(F.B);
    geos.push(g);
  }

  flushArcs(geos) {
    if (!geos.length) return;
    const mesh = new Mesh(mergeGeometries(geos, false), this.arcMat);
    this.group.add(mesh);
  }

  // ------------------------------------------------------------------ águas (lagos e baía)
  buildWater(w, ground = 0) {
    const P = w.pts, n = w.n;
    // margem: o contorno vai para fora do polígono (normal média das arestas), orientado pelo sentido da lista
    const parts = new Parts(), F = new Frame(parts, 0, 0, 0, 0), sgn = w.ccw ? 1 : -1;
    const out = i => {
      const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
      let x1 = b[0] - a[0], z1 = b[1] - a[1], x2 = c[0] - b[0], z2 = c[1] - b[1];
      const l1 = Math.hypot(x1, z1) || 1, l2 = Math.hypot(x2, z2) || 1;
      x1 /= l1, z1 /= l1, x2 /= l2, z2 /= l2;
      let nx = (z1 + z2) * sgn, nz = -(x1 + x2) * sgn;
      const l = Math.hypot(nx, nz) || 1;
      return [nx / l, nz / l];
    };
    const mesh = new Mesh(lakeGeometry(P, out, w.y - ground, w.tipo === 'lago', w.beach ? 2.5 : 0), this.lakeMat);
    mesh.receiveShadow = true, mesh.renderOrder = 2;
    this.group.add(mesh);
    if (w.beach) this.beach(w, out, ground, parts);
    const last = w.borda === 'cais' ? Math.min(n - 1, (w.trecho || n) - 1) : n;
    if (w.borda === 'pedra') {
      const stripe = (o0, o1, y0, y1, color) => {      // faixa entre dois deslocamentos (o0 < o1), do nível y0 ao y1
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, ni = out(i), nj = out(j);
          const q = [[P[i][0] + ni[0] * o0, P[i][1] + ni[1] * o0], [P[i][0] + ni[0] * o1, P[i][1] + ni[1] * o1],
            [P[j][0] + nj[0] * o1, P[j][1] + nj[1] * o1], [P[j][0] + nj[0] * o0, P[j][1] + nj[1] * o0]];
          this.quad(parts, q, y0, y1, color);
        }
      };
      stripe(-0.05, 1.15, 0.24, 0.24, K.stone);
      stripe(-0.05, -0.05, WATER_Y - 0.05, 0.24, K.stoneD);
      if (w.deck) this.deckRing(w, out);
    } else if (w.borda === 'cais') {
      for (let i = 0; i < last; i++) {
        const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, nrm = out(i);
        F.box(0.9, 1.25, L + 0.2, mx - nrm[0] * 0.35, -1.0, mz - nrm[1] * 0.35, K.stoneD, ang);
        F.box(1.3, 0.16, L + 0.2, mx - nrm[0] * 0.6, FLOOR_Y - 0.01, mz - nrm[1] * 0.6, K.stoneL, ang);
        if (i % 2 === 0) F.cyl(0.22, 0.26, 0.55, mx - nrm[0] * 1.4, FLOOR_Y, mz - nrm[1] * 1.4, K.iron, 8);
      }
    }
    const built = parts.build(this.mat, { cast: false });
    for (const k of Object.values(built)) this.group.add(k);
  }

  /** Quadrilátero horizontal (y0 → y1 nas pontas: fachada se diferentes), face para cima. */
  quad(parts, q, y0, y1, color) {
    const g = new BufferGeometry();
    if (y0 === y1) {
      g.setAttribute('position', new Float32BufferAttribute(q.flatMap(([x, z]) => [x, y0, z]), 3));
      const up = (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) > 0;
      g.setIndex(up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    } else {
      // parede vertical: a aresta (q[0], q[3]) é a do topo em y1 e em y0 embaixo
      const [a, , , d] = q;
      g.setAttribute('position', new Float32BufferAttribute([a[0], y1, a[1], d[0], y1, d[1], d[0], y0, d[1], a[0], y0, a[1]], 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
    }
    g.computeVertexNormals();
    parts.add('solid', g, new Matrix4(), color);
  }

  /** Prainha: a areia desce do gramado até o fundo, com guarda-sóis e toalhas. */
  beach(w, out, ground, parts) {
    const T = this.map.terrain, at = (x, z) => T.heightAt(x, z) - ground;
    const sand = new Mesh(sandGeometry(w.pts, out, at), surface(new MeshStandardMaterial({ color: 0xdcc8a0, vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'areia'));
    sand.receiveShadow = true, sand.name = 'prainha';
    this.group.add(sand);
    const F = new Frame(parts, 0, 0, 0, 0), cores = [0xe63946, 0xf4a261, 0x2a9d8f, 0x457b9d, 0xe9c46a];
    for (let k = 0; k < 14; k++) {
      const i = Math.round((k + 0.5) * w.n / 14) % w.n, o = out(i), d = 4.2 + (k % 3) * 0.7, x = w.pts[i][0] + o[0] * d, z = w.pts[i][1] + o[1] * d;
      if (this.marcos.some(m => m.t === 'trapiche' && Math.hypot(m.x - x, m.z - z) < 9)) continue;
      const y = at(x, z), c = cores[k % cores.length], a = Math.atan2(o[0], o[1]);
      F.cyl(0.035, 0.035, 2.3, x, y, z, K.white, 6), F.cone(1.35, 0.5, x, y + 1.95, z, c, 10);
      F.box(0.75, 0.03, 1.7, x + Math.cos(a) * 1.3, at(x + Math.cos(a) * 1.3, z - Math.sin(a) * 1.3) + 0.06, z - Math.sin(a) * 1.3, cores[(k + 2) % cores.length], a, 'solid', 0.06);
    }
  }

  /** Passarela de madeira em volta do lago. */
  deckRing(w, out) {
    const P = w.pts, n = w.n, pos = [], uv = [], idx = [], side = [], sideIdx = [], o0 = 1.15, o1 = 1.15 + w.deck;
    let s = 0;
    for (let i = 0; i <= n; i++) {
      const k = i % n, nk = out(k), p = P[k];
      if (i) s += Math.hypot(p[0] - P[(i - 1) % n][0], p[1] - P[(i - 1) % n][1]);
      pos.push(p[0] + nk[0] * o0, 0.27, p[1] + nk[1] * o0, p[0] + nk[0] * o1, 0.27, p[1] + nk[1] * o1);
      uv.push(s / 4, 0, s / 4, 1);
      side.push(p[0] + nk[0] * o1, 0.27, p[1] + nk[1] * o1, p[0] + nk[0] * o1, -0.15, p[1] + nk[1] * o1);
      if (i) { const b = (i - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3), sideIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    // lateral de fora, até dentro do chão (o deck não flutua sobre o gramado)
    const sg = new BufferGeometry();
    sg.setAttribute('position', new Float32BufferAttribute(side, 3));
    sg.setIndex(sideIdx);
    sg.computeVertexNormals();
    this.group.add(new Mesh(sg, new MeshStandardMaterial({ color: K.wood, roughness: 0.9, side: DoubleSide })));
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nrm = g.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    const mesh = new Mesh(g, new MeshStandardMaterial({ map: this.wood, roughness: 0.85, side: DoubleSide }));
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------------ minimapa e mapa do GPS
  drawMap(g, P, k) {
    g.save();
    g.fillStyle = 'rgba(70,140,190,.85)';
    for (const w of this.waters) {
      g.beginPath();
      w.pts.forEach(([x, z], i) => { const [px, py] = P(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.closePath(), g.fill();
    }
    g.restore();
  }

  drawMapTop(g, P, k) {
    g.save();
    for (const m of this.icons) {
      const [x, y] = P(m.x, m.z), r = Math.max(2.5, 6 * k * 4);
      if (m.t === 'igreja' || m.t === 'capela') {
        g.fillStyle = '#fff', g.fillRect(x - r * 0.18, y - r, r * 0.36, r * 2), g.fillRect(x - r * 0.6, y - r * 0.45, r * 1.2, r * 0.36);
      } else if (m.t === 'chafariz' && (m.r || 0) > 8) {
        g.fillStyle = '#7cc4ee', g.strokeStyle = '#fff', g.lineWidth = 1.2, g.beginPath(), g.arc(x, y, r * 0.8, 0, 7), g.fill(), g.stroke();
      } else if (m.t === 'farol') {
        g.fillStyle = '#ffd84a', g.beginPath(), g.arc(x, y, r * 0.7, 0, 7), g.fill();
      }
    }
    g.restore();
  }

  dispose() {
    this.group.traverse(o => { o.geometry?.dispose?.(); });
  }
}

// ======================================================================================================
// marcos
// ======================================================================================================
const rnd = seededRandom(777);
const pick = (list) => list[Math.floor(rnd() * list.length)];

/** Janela (glow) com moldura, na face z = z0 (frente: sinal +1 para +z, -1 para -z). */
function windowBox(F, x, y, z, w, h, face = 1, frame = K.stoneL) {
  F.box(w + 0.35, h + 0.35, 0.12, x, y - 0.17, z, frame);
  F.box(w, h, 0.2, x, y, z + 0.03 * face, K.lamp, 0, 'glow');
}

const BUILDERS = {
  // ---------------------------------------------------------------- igreja matriz
  igreja(F, m) {
    const { w, d, h } = m, cor = hex(m.cor || '#f3ecdc'), roof = hex(m.telha || K.roof), nw = w * 0.74, nd = d - 7, zf = d / 2;
    F.box(w + 1.4, 0.55, d + 1.4, 0, 0, 0, K.stoneD);                                   // embasamento
    F.box(nw, h, nd, 0, 0.55, -3.5, cor);                                                  // nave
    F.gable(nw + 1.0, 4.6, nd + 1.0, 0, 0.55 + h, -3.5, roof, 0, 0.35);
    F.box(w, h * 1.15, 7, 0, 0.55, zf - 3.5, cor);                                         // fachada
    const mid = w - 13;                                                                    // corpo central entre as torres
    F.box(mid, h * 0.5, 1.0, 0, 0.55 + h * 1.15, zf - 0.5, cor);                           // sobe acima da cornija
    F.gable(mid + 0.8, 3.4, 1.3, 0, 0.55 + h * 1.65, zf - 0.55, cor, 0, 0.3);
    F.gable(mid + 1.8, 3.9, 0.5, 0, 0.55 + h * 1.65, zf - 0.2, K.stoneL, 0, 0.1);
    F.box(mid + 0.9, 0.5, 1.6, 0, 0.55 + h * 1.15, zf - 0.6, K.stoneL);                    // cornija
    for (const s of [-1, 1]) {                                                             // torres
      const tx = s * (w / 2 - 3.4), th = h * 2.05;
      F.box(6.8, th, 6.8, tx, 0.55, zf - 3.4, cor);
      F.box(7.4, 0.6, 7.4, tx, 0.55 + th * 0.55, zf - 3.4, K.stoneL);
      F.box(7.4, 0.7, 7.4, tx, 0.55 + th, zf - 3.4, K.stoneL);
      for (const [fx, fz, ry] of [[0, 3.45, 0], [0, -3.45, 0], [3.45, 0, Math.PI / 2], [-3.45, 0, Math.PI / 2]]) {   // sineiras
        F.box(2.0, 3.4, 0.2, tx + fx, 0.55 + th - 4.4, zf - 3.4 + fz, K.win, ry);
        F.box(2.5, 0.3, 0.25, tx + fx, 0.55 + th - 1.0, zf - 3.4 + fz, K.stoneL, ry);
      }
      F.pyramid(7.6, 6.4, tx, 0.55 + th + 0.7, zf - 3.4, roof);
      F.cyl(0.14, 0.14, 2.2, tx, 0.55 + th + 7.0, zf - 3.4, K.gold, 6);
      F.box(1.2, 0.18, 0.18, tx, 0.55 + th + 8.5, zf - 3.4, K.gold);
      windowBox(F, tx, 0.55 + th * 0.3, zf + 0.04, 1.3, 3.0);
    }
    F.box(4.2, 6.2, 0.5, 0, 0.55, zf + 0.05, K.stoneL);                                    // portal
    F.box(3.2, 5.4, 0.3, 0, 0.55, zf + 0.25, K.wood);
    F.box(0.12, 5.4, 0.34, 0, 0.55, zf + 0.26, K.wood);
    F.gable(5.0, 1.5, 0.6, 0, 0.55 + 6.2, zf + 0.15, K.stoneL, 0, 0.1);
    windowBox(F, 0, 0.55 + h * 1.15 + 3.3, zf + 0.06, 2.4, 2.4);                           // rosácea (janela grande)
    F.box(1.0, 1.0, 0.2, 0, 0.55 + h * 1.15 + 3.3, zf + 0.12, K.gold, Math.PI / 4, 'glow');
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {                              // janelas da nave
      const z = -3.5 - nd / 2 + 4.5 + i * (nd - 6) / 3;
      F.box(0.2, 3.7, 1.55, sx * (nw / 2 + 0.02), 0.55 + h * 0.5 - 0.15, z, K.stoneL);
      F.box(0.2, 3.3, 1.15, sx * (nw / 2 + 0.06), 0.55 + h * 0.5 + 0.05, z, K.lamp, 0, 'glow');
    }
    for (let i = 0; i < 3; i++) F.box(9.4 - i * 0.9, 0.18 * (3 - i) + 0.4, 1.0, 0, 0, zf + 0.7 + i * 0.95, i % 2 ? K.stone : K.stoneL);
    return {};
  },

  capela(F, m) {
    const { w, d, h } = m, cor = hex(m.cor || '#f7f4ee');
    F.box(w + 0.9, 0.4, d + 0.9, 0, 0, 0, K.stoneD);
    F.box(w, h, d, 0, 0.4, 0, cor);
    F.gable(w + 1.0, 3.6, d + 1.0, 0, 0.4 + h, 0, K.roof, 0, 0.25);
    F.box(w * 0.5, h + 2.6, 1.4, 0, 0.4, d / 2 - 0.7, cor);                                // espadana com sino
    F.gable(w * 0.5 + 0.4, 2.0, 1.5, 0, 0.4 + h + 2.6, d / 2 - 0.7, K.roof);
    F.box(1.3, 1.9, 0.3, 0, 0.4 + h + 0.2, d / 2 + 0.05, K.win);
    F.sph(0.38, 0, 0.4 + h + 0.9, d / 2 + 0.05, K.bronze, 1, 1.1, 0.8);
    F.box(0.12, 1.0, 0.12, 0, 0.4 + h + 4.7, d / 2 - 0.7, K.gold), F.box(0.55, 0.12, 0.12, 0, 0.4 + h + 5.2, d / 2 - 0.7, K.gold);
    F.box(2.2, 3.4, 0.3, 0, 0.4, d / 2 + 0.05, K.wood);
    F.box(3.0, 0.18, 1.2, 0, 0.0, d / 2 + 0.9, K.stone);
    for (const s of [-1, 1]) {
      windowBox(F, s * (w / 2 + 0.02), 0.4 + h * 0.55, -1, 0.2, 2.2, 1, K.stoneL);
      windowBox(F, s * (w * 0.32), 0.4 + h * 0.5, d / 2 + 0.03, 1.0, 2.0);
    }
    return {};
  },

  // ---------------------------------------------------------------- chafarizes
  chafariz(F, m) {
    const r = m.r || 6, style = m.estilo || 'classico';
    if (style === 'jatos') return BUILDERS.chafarizJatos.call(this, F, m);
    if (style === 'espelho') return BUILDERS.chafarizEspelho.call(this, F, m);
    F.cyl(r + 0.9, r + 0.9, 0.12, 0, 0, 0, K.stoneL, 40);
    F.lathe([[0, 0.05], [r + 0.55, 0.05], [r + 0.55, 0.78], [r + 0.3, 0.82], [r + 0.05, 0.8], [r - 0.05, 0.62], [0, 0.62]], 0, 0, 0, K.stone, 40);
    F.torus(r + 0.28, 0.1, 0, 0.8, 0, K.stoneL, 40);
    this.pool(F, 'disc', 0.7, r - 0.08);
    F.cyl(0.95, 1.1, 0.22, 0, 0.62, 0, K.stoneL, 16);
    const tiers = [{ rr: r * 0.55, y: 1.9 }, { rr: r * 0.28, y: 3.2 }];
    F.cyl(r * 0.1, r * 0.14, 1.4, 0, 0.62, 0, K.stone, 14);
    for (const [i, t] of tiers.entries()) {
      F.lathe([[0, 0], [t.rr * 0.45, -0.18], [t.rr, 0.12], [t.rr + 0.08, 0.34], [t.rr - 0.08, 0.34], [t.rr - 0.18, 0.2], [0, 0.18]], 0, t.y, 0, K.stone, 32);
      this.pool(F, 'disc', t.y + 0.27, t.rr - 0.15);
      if (i === 0) F.cyl(r * 0.07, r * 0.1, 1.1, 0, t.y + 0.1, 0, K.stone, 12);
      // cortina d'água caindo da borda
      const yTop = t.y, yBot = i ? tiers[0].y + 0.3 : 0.7;
      const curtain = new Mesh(new CylinderGeometry(t.rr - 0.05, t.rr + 0.12, yTop - yBot, 24, 1, true), this.jetMat);
      const cp = F.world(0, 0);
      curtain.position.set(cp.x, F.y + (yTop + yBot) / 2, cp.z);
      this.group.add(curtain);
    }
    F.sph(r * 0.1, 0, 3.55, 0, K.gold, 1, 1.2, 1);
    F.box(0.08, 0.6, 0.08, 0, 3.7, 0, K.gold);
    this.jet(F, 0, F.y + 3.5, 0, 1.7 + (style === 'monumental' ? 3.4 : 0), 0.16);
    for (let k = 0; k < 8; k++) {                              // jatos na borda da segunda bacia
      const a = k * Math.PI / 4, jr = tiers[0].rr - 0.2;
      this.jet(F, Math.cos(a) * jr, F.y + 2.2, Math.sin(a) * jr, 0.9, 0.08, k);
    }
    for (let k = 0; k < 6; k++) {                              // golfinhos/pilares nos cantos da bacia
      const a = k * Math.PI / 3 + 0.5;
      F.cyl(0.3, 0.34, 1.0, Math.cos(a) * (r + 0.3), 0, Math.sin(a) * (r + 0.3), K.stoneL, 8);
      F.sph(0.3, Math.cos(a) * (r + 0.3), 1.08, Math.sin(a) * (r + 0.3), K.lamp, 1, 1, 1, 8, 'glow');
    }
    if (style === 'monumental') BUILDERS.monumental.call(this, F, r);
    F.cyl(r + 0.4, r + 0.4, 0.05, 0, 0.74, 0, 0x2f8fd0, 36, false, 'glow');
    this.flushPools(F);
    return {};
  },

  chafarizJatos(F, m) {
    const n = m.n || 9, r = m.r, geos = [], y = WATER_Y - F.y + 0.05;
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      F.cyl(0.28, 0.34, 0.22, x, y, z, K.iron, 8);
      const wa = F.world(x, z), wb = F.world(Math.cos(a) * r * 0.1, Math.sin(a) * r * 0.1);
      this.arc(F, [x, F.y + y + 0.2, z], [Math.cos(a) * r * 0.12, F.y + y + 0.2, Math.sin(a) * r * 0.12], 2.6 + (k % 3) * 0.4, geos, 0.08);
      void wa, void wb;
    }
    F.cyl(0.4, 0.5, 0.3, 0, y, 0, K.iron, 10);
    this.jet(F, 0, F.y + y + 0.3, 0, 4 + n * 0.15, 0.2);
    F.cyl(r * 0.9, r * 0.9, 0.04, 0, y, 0, 0x37a3e0, 32, false, 'glow');
    this.flushArcs(geos);
    return {};
  },

  chafarizEspelho(F, m) {
    const { w, d } = m, n = Math.max(5, Math.round(w / 3.4));
    F.box(w + 1.8, 0.6, 0.9, 0, 0, -d / 2 - 0.45, K.stone), F.box(w + 1.8, 0.6, 0.9, 0, 0, d / 2 + 0.45, K.stone);
    F.box(0.9, 0.6, d, -w / 2 - 0.45, 0, 0, K.stone), F.box(0.9, 0.6, d, w / 2 + 0.45, 0, 0, K.stone);
    F.box(w, 0.4, d, 0, 0, 0, K.navy);
    this.pool(F, 'rect', 0.55, w, d);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 1.6 + (w - 3.2) * i / (n - 1), big = i === 0 || i === n - 1 || i === (n - 1) / 2;
      F.cyl(0.2, 0.24, 0.18, x, 0.4, 0, K.iron, 8);
      this.jet(F, x, F.y + 0.55, 0, big ? 4.6 : 2.2 + (i % 2) * 0.8, big ? 0.17 : 0.11, i);
    }
    F.box(w - 1, 0.05, 0.3, 0, 0.5, -d / 2 + 0.6, 0x3aa6e8, 0, 'glow'), F.box(w - 1, 0.05, 0.3, 0, 0.5, d / 2 - 0.6, 0x3aa6e8, 0, 'glow');
    this.flushPools(F);
    return {};
  },

  monumental(F, r) {
    for (let k = 0; k < 8; k++) {                              // pequenas conchas em volta
      const a = k * Math.PI / 4 + Math.PI / 8, x = Math.cos(a) * (r + 3.1), z = Math.sin(a) * (r + 3.1);
      F.cyl(0.7, 0.9, 0.3, x, 0, z, K.stoneL, 12);
      F.cyl(0.2, 0.28, 1.1, x, 0.3, z, K.stone, 8);
      F.lathe([[0, 0], [0.5, 0.05], [0.7, 0.4], [0.62, 0.4], [0, 0.12]], x, 1.4, z, K.stone, 14);
      this.jet(F, x, F.y + 1.7, z, 1.3, 0.07, k);
    }
    for (let k = 0; k < 12; k++) {                             // canteiros baixos em volta
      const a = k * Math.PI / 6, x = Math.cos(a) * (r + 5.6), z = Math.sin(a) * (r + 5.6);
      F.sph(0.55, x, 0.5, z, pick([0xd0457a, 0xf0b429, 0xffffff, 0x8e5bd9]), 1, 0.8, 1, 8);
    }
  },

  // ---------------------------------------------------------------- medalhão no piso
  medalhao(F, m) {
    const r = m.r, [c1, c2] = (m.cores || ['#222', '#eee']).map(hex);
    const tex = createCanvasTexture(512, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const hx = v => '#' + v.toString(16).padStart(6, '0');
      for (let ring = 0; ring < 8; ring++) {
        const R0 = w / 2 * (1 - ring / 8), seg = 6 + ring * 3;
        for (let s = 0; s < seg; s++) {
          g.fillStyle = (s + ring) % 2 ? hx(c1) : hx(c2);
          g.beginPath(), g.moveTo(w / 2, h / 2), g.arc(w / 2, h / 2, R0, s / seg * Math.PI * 2, (s + 1) / seg * Math.PI * 2), g.closePath(), g.fill();
        }
      }
      g.lineWidth = 6, g.strokeStyle = hx(c1);
      for (let ring = 1; ring < 8; ring++) g.beginPath(), g.arc(w / 2, h / 2, w / 2 * (1 - ring / 8), 0, 7), g.stroke();
    });
    tex.repeat.set(1, 1);
    const mesh = new Mesh(new CircleGeometry(r, 48), new MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(m.x, FLOOR_Y + 0.012, m.z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return {};
  },

  // ---------------------------------------------------------------- coreto
  coreto(F, m) {
    const r = m.r || 6, n = 8, hb = 0.9;
    F.cyl(r + 1.4, r + 1.4, 0.3, 0, 0, 0, K.stone, 8), F.cyl(r + 0.8, r + 0.8, 0.3, 0, 0.3, 0, K.stoneL, 8);
    F.cyl(r, r, hb, 0, 0.6, 0, K.stoneL, 8);
    F.cyl(r - 0.1, r - 0.1, 0.05, 0, 0.6 + hb, 0, K.woodL, 8);
    for (let k = 0; k < n; k++) {
      const a = (k + 0.5) / n * Math.PI * 2, x = Math.cos(a) * (r - 0.5), z = Math.sin(a) * (r - 0.5);
      F.cyl(0.14, 0.17, 3.6, x, 0.6 + hb, z, K.white, 10);
      F.box(0.5, 0.25, 0.5, x, 0.6 + hb + 3.6, z, K.stoneL, -a);
      const bx = Math.cos(a + Math.PI / n) * (r - 0.4), bz = Math.sin(a + Math.PI / n) * (r - 0.4);
      F.box(0.12, 0.8, 2 * (r - 0.5) * Math.sin(Math.PI / n), bx, 0.6 + hb + 0.05, bz, K.stoneL, -(a + Math.PI / n));
    }
    F.cyl(r + 0.5, r + 0.5, 0.4, 0, 0.6 + hb + 3.85, 0, K.white, 8);
    F.cone(r + 1.1, 2.6, 0, 0.6 + hb + 4.25, 0, 0x6f8a6b, 8);
    F.sph(0.32, 0, 0.6 + hb + 6.95, 0, K.gold, 1, 1, 1, 8);
    F.cyl(0.06, 0.06, 0.8, 0, 0.6 + hb + 7.1, 0, K.gold, 6);
    F.sph(0.3, 0, 0.6 + hb + 3.2, 0, K.lamp, 1, 1.2, 1, 8, 'glow');
    for (let k = 0; k < 8; k++) F.sph(0.12, Math.cos(k * Math.PI / 4 + 0.39) * (r + 0.2), 0.6 + hb + 3.7, Math.sin(k * Math.PI / 4 + 0.39) * (r + 0.2), K.lamp, 1, 1, 1, 6, 'glow');
    return {};
  },

  // ---------------------------------------------------------------- monumentos
  monumento(F, m) {
    const style = m.estilo || 'obelisco';
    F.box(6.4, 0.3, 6.4, 0, 0, 0, K.stone), F.box(5.2, 0.3, 5.2, 0, 0.3, 0, K.stoneL), F.box(4.2, 0.4, 4.2, 0, 0.6, 0, K.stone);
    if (style === 'obelisco') {
      F.box(2.4, 1.6, 2.4, 0, 1.0, 0, K.stoneL);
      F.cyl(0.62, 0.95, 9.2, 0, 2.6, 0, K.stoneL, 4, false, 'solid', 1, 1, Math.PI / 4);
      F.pyramid(1.2, 1.4, 0, 11.8, 0, K.gold);
      for (const s of [-1, 1]) F.box(0.1, 1.0, 1.0, s * 1.22, 1.3, 0, K.bronze), F.box(1.0, 1.0, 0.1, 0, 1.3, s * 1.22, K.bronze);
    } else {
      F.box(2.2, 3.0, 2.2, 0, 1.0, 0, K.stoneL), F.box(2.6, 0.3, 2.6, 0, 4.0, 0, K.stone);
      F.box(1.4, 1.0, 0.1, 0, 2.0, 1.13, K.bronze);
      const c = style === 'pescador' ? 0x4f6f7a : K.bronze;
      F.cyl(0.38, 0.48, 1.7, 0, 4.3, 0, c, 10);                              // corpo
      F.sph(0.32, 0, 6.2, 0, c, 1, 1.05, 1, 10);                              // cabeça
      F.cyl(0.62, 0.62, 0.06, 0, 6.35, 0, c, 14);
      F.cyl(0.32, 0.38, 0.34, 0, 6.38, 0, c, 12);                             // chapéu
      F.box(0.14, 1.5, 0.14, 0.52, 4.9, 0.1, c, 0, 'solid', 0, 0.5);
      F.box(0.14, 1.2, 0.14, -0.52, 4.6, 0.05, c, 0, 'solid', 0, -0.4);
      if (style === 'pescador') {
        F.box(0.08, 4.2, 0.08, 0.9, 4.1, 0.2, K.wood, 0, 'solid', 0, 0.1);   // remo
        F.box(0.5, 0.9, 0.06, 0.9, 3.3, 0.2, K.wood);
        F.sph(0.34, -0.55, 4.55, 0.3, 0x7a8f96, 1.8, 0.6, 0.6, 8);          // peixe
      } else F.box(0.1, 1.6, 0.1, 0.65, 6.1, 0, c);
    }
    return {};
  },

  // ---------------------------------------------------------------- torre do relógio
  relogio(F, m) {
    const h = m.h || 26, tex = this.clockFace();
    F.box(5.4, 0.5, 5.4, 0, 0, 0, K.stone), F.box(4.6, 0.5, 4.6, 0, 0.5, 0, K.stoneL);
    F.box(3.4, h - 7, 3.4, 0, 1.0, 0, 0xd9cfb8);
    F.box(3.9, 0.45, 3.9, 0, h * 0.42, 0, K.stoneL);
    F.box(4.2, 5.2, 4.2, 0, h - 6.2, 0, 0xe6dcc3);
    F.box(4.8, 0.5, 4.8, 0, h - 1.0, 0, K.stone);
    F.pyramid(5.2, 5.2, 0, h - 0.5, 0, 0x4d6b5a);
    F.cyl(0.07, 0.07, 1.4, 0, h + 4.6, 0, K.gold, 6), F.sph(0.26, 0, h + 4.4, 0, K.gold, 1, 1, 1, 8);
    for (const s of [-1, 1]) F.box(0.8, 3.0, 0.2, s * 0.9, 1.1, 1.76, K.win), F.box(0.8, 3.0, 0.2, s * 0.9, 1.1, -1.76, K.win);
    const faceMat = new MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 });
    (this.nightFns ||= []).push(n => { faceMat.emissiveIntensity = n ? 0.9 : 0; });
    for (let k = 0; k < 4; k++) {
      const ry = k * Math.PI / 2, grp = new Group(), p = F.world(0, 0);
      grp.position.set(p.x, F.y + h - 3.6, p.z), grp.rotation.y = F.a + ry;
      const face = new Mesh(new PlaneGeometry(3.3, 3.3), faceMat);
      face.position.z = 2.13;
      const hands = this.clockHands(2.1, 1.35);
      hands.position.z = 2.17;
      grp.add(face, hands);
      this.group.add(grp);
      this.anim(grp, () => this.setHands(hands));
    }
    return {};
  },

  prefeitura(F, m) {
    const { w, d, h } = m, cor = 0xefe6d0, zf = d / 2;
    F.box(w + 2, 0.6, d + 2, 0, 0, 0, K.stoneD), F.box(w, h, d, 0, 0.6, 0, cor);
    F.box(w + 0.8, 0.5, d + 0.8, 0, 0.6 + h, 0, K.stoneL);
    F.box(w + 1.0, 0.8, d + 1.0, 0, 0.6 + h + 0.5, 0, K.roofD);
    const n = 6, span = w * 0.55;
    for (let i = 0; i < n; i++) F.cyl(0.42, 0.5, h - 0.4, -span / 2 + span * i / (n - 1), 0.6, zf + 1.6, K.white, 14);   // colunata
    F.box(span + 2.2, 0.6, 3.6, 0, 0.6 + h - 0.4, zf + 0.8, K.stoneL);
    F.gable(span + 2.6, 3.0, 3.8, 0, 0.6 + h + 0.2, zf + 0.8, K.stoneL, 0, 0);
    F.box(span + 2, 0.3, 3.4, 0, 0.6, zf + 0.9, K.stone);
    for (let i = 0; i < 4; i++) F.box(span + 4 + i * 1.4, 0.22, 1.0, 0, i * 0.15, zf + 3.1 + i * 0.7, K.stoneL);
    F.box(3.2, 5.0, 0.3, 0, 0.6, zf + 0.02, K.wood);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      const x = s * (4.6 + i * (w / 2 - 6) / 3);
      if (Math.abs(x) < span / 2 - 1) continue;
      windowBox(F, x, 0.6 + 2.2, zf + 0.04, 1.4, 2.4);
      windowBox(F, x, 0.6 + h - 3.6, zf + 0.04, 1.4, 2.0);
    }
    F.dome(2.8, 0, 0.6 + h + 1.3, -2, K.stoneL, 18), F.cyl(2.8, 2.8, 2.2, 0, 0.6 + h + 1.3, -2, cor, 14);
    F.dome(2.8, 0, 0.6 + h + 3.5, -2, 0x4d6b5a, 18, 0.9);
    F.cyl(0.06, 0.06, 2.0, 0, 0.6 + h + 6.0, -2, K.gold, 6);
    return {};
  },

  bandeiras(F, m) {
    const n = m.n || 3;
    for (let k = 0; k < n; k++) {
      const x = (k - (n - 1) / 2) * 5;
      F.cyl(0.07, 0.1, 9, x, 0, 0, 0xcfd3d6, 8), F.sph(0.14, x, 9.1, 0, K.gold, 1, 1, 1, 8);
      const flag = new Mesh(new PlaneGeometry(2.4, 1.5, 6, 1), new MeshStandardMaterial({ color: [0x2c6fa8, 0xf4f4f0, 0x2e8b57][k % 3], side: DoubleSide, roughness: 0.8 }));
      const p = F.world(x + 1.3, 0);
      flag.position.set(p.x, F.y + 8.0, p.z), flag.rotation.y = F.a;
      this.group.add(flag);
      const pos = flag.geometry.attributes.position, base = Float32Array.from(pos.array);
      this.anim(flag, (t) => {
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(t * 3 + base[i * 3] * 2.2 + k) * 0.16 * (base[i * 3] + 1.2) / 2.4);
        pos.needsUpdate = true;
      });
    }
    return { cast: false };
  },

  // ---------------------------------------------------------------- jardins
  jardim(F, m) {
    const style = m.estilo || 'canteiro', round = !!m.r;
    const tex = BUILDERS.flowerTex.call(this, style);
    const geo = round ? new CircleGeometry(m.r - 0.45, 48) : new PlaneGeometry(m.w - 0.9, m.d - 0.9);
    const y0 = style === 'aneis' ? 0.14 : FLOOR_Y + 0.12 - (F.y - FLOOR_Y);
    if (style === 'aneis') BUILDERS.ringIsland.call(this, F, m);
    else if (round) {
      F.cyl(m.r + 0.1, m.r + 0.1, 0.28, 0, 0, 0, K.stoneL, 48), F.cyl(m.r - 0.35, m.r - 0.35, 0.3, 0, 0, 0, 0x4a3623, 48);
    } else {
      for (const s of [-1, 1]) { F.box(m.w, 0.4, 0.45, 0, 0, s * (m.d / 2 - 0.22), K.stoneL), F.box(0.45, 0.4, m.d - 0.9, s * (m.w / 2 - 0.22), 0, 0, K.stoneL); }
      F.box(m.w - 0.9, 0.3, m.d - 0.9, 0, 0, 0, 0x4a3623);
    }
    if (style !== 'aneis') {
      const mesh = new Mesh(geo, new MeshStandardMaterial({ map: tex, roughness: 0.95 }));
      mesh.rotation.x = -Math.PI / 2;
      const p = F.world(0, 0);
      mesh.position.set(p.x, F.y + 0.31, p.z);
      mesh.rotation.z = -F.a * 0 + (round ? 0 : F.a * 0);
      mesh.rotation.order = 'YXZ', mesh.rotation.y = F.a;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      void y0;
      // tufos de flores em 3D por cima da textura
      const cols = style === 'tulipas' ? [0xe63946, 0xffd166, 0xf78fb3, 0xffffff] : style === 'rosas' ? [0xd62839, 0xff7096, 0xffffff, 0xffc2d1] : [0xffd23f, 0xee4266, 0xffffff, 0x9d4edd, 0xff8c42];
      const count = round ? Math.round(m.r * m.r * 0.35) : Math.round(m.w * m.d * 0.5);
      for (let i = 0; i < Math.min(count, 120); i++) {
        let x, z;
        if (round) { const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * (m.r - 1); x = Math.cos(a) * rr, z = Math.sin(a) * rr; }
        else x = (rnd() - 0.5) * (m.w - 1.6), z = (rnd() - 0.5) * (m.d - 1.6);
        F.sph(0.2 + rnd() * 0.12, x, 0.5, z, pick(cols), 1, 0.7, 1, 6);
      }
    }
    return { cast: false };
  },

  ringIsland(F, m) {
    const R = m.r;
    const tex = createCanvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#3d7a37', g.fillRect(0, 0, w, h);
      const r = seededRandom(11), pal = ['#ff4d6d', '#ffd60a', '#ffffff', '#c77dff', '#ff9e00', '#4cc9f0'];
      for (let ring = 0; ring < 9; ring++) {
        const R0 = w / 2 * (0.97 - ring * 0.1), c = pal[ring % pal.length], n = 40 + ring * 18;
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2 + r() * 0.05;
          g.fillStyle = r() < 0.18 ? pal[Math.floor(r() * pal.length)] : c;
          g.beginPath(), g.arc(w / 2 + Math.cos(a) * R0, h / 2 + Math.sin(a) * R0, 4 + r() * 3, 0, 7), g.fill();
        }
      }
    });
    const mesh = new Mesh(new CircleGeometry(R, 56), new MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(F.x, 0.17, F.z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  },

  flowerTex(style) {
    const cache = this.flowerTex ||= {};
    if (cache[style]) return cache[style];
    return cache[style] = createCanvasTexture(512, 512, (g, w, h) => {
      const r = seededRandom(style.length * 977);
      g.fillStyle = '#356b32', g.fillRect(0, 0, w, h);
      const pals = {
        tulipas: [['#e63946', '#ff6b6b'], ['#ffd166', '#ffe699'], ['#f78fb3', '#ffc2d1'], ['#ffffff', '#f1f1f1'], ['#9d4edd', '#c77dff']],
        rosas: [['#c1121f', '#e5383b'], ['#ff7096', '#ffa6c1'], ['#ffffff', '#ffe5ec']],
        mandala: [['#ff4d6d', '#ff8fa3'], ['#ffd60a', '#ffe566'], ['#ffffff', '#e9ecef'], ['#c77dff', '#e0aaff'], ['#ff9e00', '#ffc971'], ['#4cc9f0', '#90e0ef']],
        canteiro: [['#ffd60a', '#fff3b0'], ['#ee4266', '#ff9db0'], ['#ffffff', '#f8f9fa'], ['#9d4edd', '#d0a2f7'], ['#ff8c42', '#ffc99c']],
      };
      const pal = pals[style] || pals.canteiro;
      const dot = (x, y, s, c) => { g.fillStyle = c[0], g.beginPath(), g.arc(x, y, s, 0, 7), g.fill(); g.fillStyle = c[1], g.beginPath(), g.arc(x - s * 0.25, y - s * 0.25, s * 0.45, 0, 7), g.fill(); };
      if (style === 'tulipas') {
        const rows = 14;
        for (let k = 0; k < rows; k++) {
          const c = pal[k % pal.length];
          for (let x = 8; x < w; x += 15) dot(x + (k % 2) * 6, (k + 0.5) * h / rows, 5 + r() * 2, c);
        }
      } else if (style === 'mandala') {
        const cx = w / 2, cy = h / 2;
        for (let ring = 0; ring < 12; ring++) {
          const R = w / 2 * (0.96 - ring * 0.078), n = Math.max(10, Math.round(R * 0.32)), c = pal[ring % pal.length];
          for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + ring * 0.2; dot(cx + Math.cos(a) * R, cy + Math.sin(a) * R, 6.5 - ring * 0.2, c); }
        }
        g.strokeStyle = '#f4efe2', g.lineWidth = 6;
        for (let k = 0; k < 8; k++) { g.beginPath(), g.moveTo(cx, cy), g.lineTo(cx + Math.cos(k * Math.PI / 4) * w / 2, cy + Math.sin(k * Math.PI / 4) * w / 2), g.stroke(); }
      } else {
        for (let i = 0; i < 520; i++) dot(r() * w, r() * h, 4 + r() * 4, pal[Math.floor(r() * pal.length)]);
      }
    });
  },

  // ---------------------------------------------------------------- pergolado
  pergolado(F, m) {
    const { w, d } = m, cols = pergolaColumns(m);
    for (const [x, z] of cols) F.box(0.5, 3.4, 0.5, x, 0, z, K.white), F.box(0.7, 0.2, 0.7, x, 3.4, z, K.stoneL);
    for (const s of [-1, 1]) F.box(w, 0.28, 0.32, 0, 3.4, s * (d / 2 - 0.3), K.woodL);
    for (let x = -w / 2 + 0.6; x <= w / 2 - 0.5; x += 1.1) F.box(0.18, 0.18, d + 0.8, x, 3.68, 0, K.wood);
    for (let i = 0; i < 18; i++) {                                                   // trepadeira
      const x = (rnd() - 0.5) * (w - 1), z = (rnd() - 0.5) * d;
      F.sph(0.7 + rnd() * 0.5, x, 3.95, z, pick([K.green, K.greenD, 0x4c9a3e]), 1.3, 0.45, 1.1, 7);
      if (rnd() < 0.5) F.sph(0.16, x + 0.3, 3.62, z, pick([0xff4d6d, 0xc77dff, 0xffd60a]), 1, 1, 1, 6);
    }
    for (let k = 0; k < Math.min(3, Math.floor(w / 7)); k++) {
      const x = (k - 1) * 7;
      F.box(1.9, 0.12, 0.55, x, 0.5, 0, K.woodL), F.box(1.9, 0.5, 0.1, x, 0.65, -0.25, K.woodL);
    }
    return {};
  },

  // ---------------------------------------------------------------- ilha, ponte, anfiteatro, parquinho
  ilha(F, m) {
    const r = m.r;
    F.lathe([[0, -1.2], [r + 1.6, -1.2], [r + 1.1, 0.1], [r + 0.5, 0.45], [r, 0.52], [0, 0.52]], 0, 0, 0, 0x6f9c4e, 40);
    F.lathe([[r + 0.2, -1.2], [r + 1.7, -1.2], [r + 1.5, 0.05], [r + 0.3, 0.2]], 0, 0, 0, K.stoneD, 40);
    F.torus(r + 0.3, 0.2, 0, 0.5, 0, K.stone, 40);
    for (let k = 0; k < 7; k++) {
      const a = k * 0.9, rr = r * (0.5 + 0.35 * ((k * 37) % 7) / 7);
      F.sph(0.9 + rnd() * 0.5, Math.cos(a) * rr, 1.0, Math.sin(a) * rr, pick([K.green, K.greenD]), 1.2, 0.8, 1.2, 7);
    }
    this.islands.push({ x: F.x, z: F.z, r: r + 0.3, h: FLOOR_Y + 0.31 + 0.0 + (m.y ?? 0) * 0 });
    this.islands[this.islands.length - 1].h = 0.5;
    return {};
  },

  ponte(F, m) {
    const { x0, z0, x1, z1, larg: w = 3.4 } = m;
    const L = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0), n = Math.round(L / 2.2);
    const h0 = 0.26, h1 = 0.5, arch = 1.1;
    this.walks.push({ x0, z0, x1, z1, w, h0, h1, arch });
    const parts = F.P, G = new Frame(parts, x0, z0, ang, 0);
    const hAt = t => h0 + (h1 - h0) * t + arch * Math.sin(Math.PI * t);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, y0 = hAt(t0), y1 = hAt(t1), seg = L / n, mid = (t0 + t1) / 2;
      const slope = Math.atan2(y1 - y0, seg);
      G.box(w, 0.28, seg + 0.05, 0, (y0 + y1) / 2 - 0.28, (t0 + t1) / 2 * L, K.woodL, 0, 'solid', -slope);
      for (const s of [-1, 1]) {
        G.box(0.12, 0.08, seg + 0.05, s * (w / 2), (y0 + y1) / 2 + 1.0, mid * L, K.stoneL, 0, 'solid', -slope);
        G.box(0.1, 0.1, seg + 0.05, s * (w / 2), (y0 + y1) / 2 + 0.45, mid * L, K.stoneL, 0, 'solid', -slope);
        if (i % 2 === 0) G.box(0.14, 1.0, 0.14, s * (w / 2), y0, t0 * L, K.white);
        if (i % 6 === 0) { G.cyl(0.05, 0.05, 2.0, s * (w / 2), y0, t0 * L, K.iron, 6); G.sph(0.18, s * (w / 2), y0 + 2.15, t0 * L, K.lamp, 1, 1.2, 1, 8, 'glow'); }
      }
    }
    // pilares na água
    for (let i = 1; i < 4; i++) G.box(w - 0.4, 1.6, 0.7, 0, -1.2, L * i / 4, K.stoneD);
    // trilhos como obstáculos (o carro e a pessoa não saem pela lateral)
    for (const s of [-1, 1]) {
      const c = G.world(s * (w / 2 + 0.2), L / 2);
      this.map.addObstacle([c.x, c.z, Math.cos(ang), -Math.sin(ang), 0.12, L / 2 - 0.4]);
    }
    return {};
  },

  /** Concha acústica: palco em meio disco e arquibancada de grama para a frente (+z); `r`: raio da arquibancada. */
  anfiteatro(F, m) {
    const rows = 7, k = m.r / 34;
    for (let i = 0; i < rows; i++) {                    // meios-anéis subindo para longe do palco
      const r0 = (12 + i * 3.1) * k, r1 = r0 + 3.1 * k, hgt = 0.3 + i * 0.32;
      F.lathe([[r0, 0], [r1, 0], [r1, hgt], [r0, hgt], [r0, 0]], 0, 0, 0, i % 2 ? 0x6fa352 : 0x5f9748, 40, 'solid', 0, -Math.PI / 2, Math.PI);
      F.lathe([[r1, 0], [r1, hgt]], 0, 0, 0, K.stoneL, 40, 'solid', 0, -Math.PI / 2, Math.PI);
    }
    F.cyl(11 * k, 11 * k, 1.25, 0, 0, 0, K.woodL, 28, false, 'solid', 1, 1);               // palco (meio disco)
    F.box(22 * k, 1.25, 1.2, 0, 0, 0, K.woodL);
    // concha: meia cúpula atrás do palco, aberta para a plateia (por fora e por dentro) e o arco da boca
    const half = (r, inner) => {
      const g = new SphereGeometry(r, 24, 10, Math.PI, Math.PI, 0, Math.PI / 2);
      if (inner) { const I = g.index.array; for (let q = 0; q < I.length; q += 3) [I[q + 1], I[q + 2]] = [I[q + 2], I[q + 1]]; g.computeVertexNormals(); }
      F.P.add('solid', g, F.mat(0, 1.25, 1.2 * k, 0, 1, 0.9, 1), inner ? K.cream : K.white);
    };
    half(10.4 * k), half(9.9 * k, true);
    F.P.add('solid', new TorusGeometry(10.15 * k, 0.32 * k, 8, 32, Math.PI), F.mat(0, 1.25, 1.2 * k, 0, 1, 0.9, 1), K.stoneL);
    F.box(0.5, 9.5 * k, 0.5, -10.3 * k, 1.25, 0.2, K.stoneL), F.box(0.5, 9.5 * k, 0.5, 10.3 * k, 1.25, 0.2, K.stoneL);
    for (let i = 0; i < 5; i++) F.sph(0.28 * k, (-8 + i * 4) * k, 1.4 + (6.6 - Math.abs(i - 2) * 1.1) * k, 0.6 * k, K.lamp, 1, 1, 1, 6, 'glow');
    return {};
  },

  playground(F) {
    const col = [0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d];
    F.cyl(5.5, 5.5, 0.18, 0, 0, 0, 0xe2cf9d, 28);                                  // areia
    for (const s of [-1, 1]) {                                                    // balanço
      F.box(0.14, 3.0, 0.14, s * 2.6 - 3.5, 0.1, -1.6, K.iron, 0, 'solid', 0, 0.2 * s), F.box(0.14, 3.0, 0.14, s * 2.6 - 3.5, 0.1, 1.6, K.iron, 0, 'solid', 0, 0.2 * s);
    }
    F.box(6.6, 0.18, 0.18, -3.5, 3.1, -1.6, K.red), F.box(6.6, 0.18, 0.18, -3.5, 3.1, 1.6, K.red);
    for (const x of [-4.6, -2.4]) { F.box(0.04, 2.4, 0.04, x - 0.4, 0.7, 0, K.iron), F.box(0.04, 2.4, 0.04, x + 0.4, 0.7, 0, K.iron), F.box(0.9, 0.1, 0.4, x, 0.7, 0, K.blue); }
    F.box(2.0, 0.2, 2.0, 3.2, 1.9, -1.0, col[1]);                                  // escorregador
    for (const [x, z] of [[2.3, -1.9], [4.1, -1.9], [2.3, -0.1], [4.1, -0.1]]) F.box(0.16, 1.9, 0.16, x, 0, z, col[3]);
    F.box(1.0, 0.1, 4.6, 3.2, 1.0, 2.2, 0xf4d35e, 0, 'solid', 0.46);
    F.box(0.14, 0.6, 4.6, 2.6, 1.0, 2.2, col[0], 0, 'solid', 0.46), F.box(0.14, 0.6, 4.6, 3.8, 1.0, 2.2, col[0], 0, 'solid', 0.46);
    F.pyramid(2.9, 1.0, 3.2, 3.8, -1.0, col[0]);
    F.box(3.2, 0.12, 0.2, 0.2, 0.8, 3.3, K.woodL), F.sph(0.15, -1.4, 0.8, 3.3, col[2]), F.sph(0.15, 1.8, 0.8, 3.3, col[2]);
    return {};
  },

  // ---------------------------------------------------------------- porto
  mercado(F, m) {
    const { w, d } = m, tex = m.nome ? this.sign(m.nome, 'Hortifruti · Empório · Restaurantes', '#7a2f1d', '#fff') : this.sign('PEIXARIA', 'Mercado de Peixe', '#0b4a6b', '#fff');
    F.box(w + 1, 0.4, d + 1, 0, 0, 0, K.stoneD);
    F.box(w, 5.2, d, 0, 0.4, 0, 0xf2ede2);
    F.gable(w + 1.4, 3.4, d + 1.4, 0, 5.6, 0, m.nome ? 0x9c4a30 : 0x2f6e8f, 0, 0.2);
    const n = Math.round(w / 5.5), pw = (w - 2) / n;
    for (let i = 0; i < n; i++) {                                                  // arcada da frente
      const x = -w / 2 + 1 + pw * (i + 0.5);
      F.box(pw - 1.4, 3.4, 0.3, x, 0.4, d / 2 + 0.02, 0x0b4a6b);
      F.box(pw - 1.0, 0.5, 0.4, x, 3.8, d / 2 + 0.03, K.stoneL);
      F.box(pw - 1.8, 0.9, 0.7, x, 0.4, d / 2 + 0.7, 0xdfe8ec);
      F.box(pw - 2.0, 0.12, 0.8, x, 1.3, d / 2 + 0.7, K.stoneL);
      F.sph(0.3, x - 0.5, 1.55, d / 2 + 0.7, 0xd9dde0, 1.6, 0.6, 0.7, 7), F.sph(0.3, x + 0.4, 1.55, d / 2 + 0.7, 0xb8c4cc, 1.6, 0.6, 0.7, 7);
    }
    for (let i = 0; i <= n; i++) F.box(0.4, 4.2, 0.4, -w / 2 + 1 + pw * i, 0.4, d / 2 + 0.05, K.white);
    const sw = m.nome ? Math.min(w * 0.36, 11) : w * 0.5;                        // com nome: no frontão, na frente do beiral
    const sign = new Mesh(new PlaneGeometry(sw, sw * 0.31), tex);
    const p = F.world(0, d / 2 + (m.nome ? 0.78 : 0.3));
    sign.position.set(p.x, F.y + (m.nome ? 6.2 : 4.6), p.z), sign.rotation.y = F.a;
    this.group.add(sign);
    for (let i = 0; i < 6; i++) F.box(1.0, 0.75, 0.7, -w / 2 + 2 + i * 1.5 + (i > 2 ? 4 : 0), 0, d / 2 + 2.2, pick([0xe0e6ea, 0x1d6fa5, 0xf2c14e]));
    return {};
  },

  /** Píer de madeira de um lago, de (x, z) para a frente (+z), com um deck largo na ponta para pescar. */
  trapiche(F, m) {
    const L = m.comp, w = m.larg || 3.4, ang = m.a, T = this.map.terrain, ground = T?.active ? T.heightAt(m.x, m.z) : undefined;
    const G = new Frame(F.P, m.x, m.z, ang, 0), end = G.world(0, L), HW = 5.5, HL = 6, H = 0.3;
    const a = G.world(0, 0), h0 = G.world(0, L - HL);
    this.walks.push({ x0: a.x, z0: a.z, x1: end.x, z1: end.z, w, h0: H, h1: H, arch: 0, ground });
    this.walks.push({ x0: h0.x, z0: h0.z, x1: end.x, z1: end.z, w: HW * 2, h0: H, h1: H, arch: 0, ground });
    const plank = (hw, z0, z1) => { for (let z = z0; z < z1 - 0.01; z += 0.5) G.box(hw * 2, 0.07, 0.46, 0, H - 0.07, z + 0.25, Math.round(z * 2) % 3 ? 0x9a7448 : 0x8d683f); };
    plank(w / 2, 0, L - HL), plank(HW, L - HL, L);
    for (const s of [-1, 1]) {
      G.box(0.16, 0.24, L - HL, s * (w / 2 - 0.1), H - 0.31, (L - HL) / 2, K.wood), G.box(0.16, 0.24, HL, s * (HW - 0.1), H - 0.31, L - HL / 2, K.wood);
      for (let z = 1; z < L; z += 5) G.cyl(0.13, 0.15, 5.1, s * (z > L - HL ? HW : w / 2), -4.2, z, K.wood, 8);
      for (let z = 6; z < L; z += 15) G.cyl(0.05, 0.05, 2.6, s * (w / 2 - 0.05), H, z + (s > 0 ? 7 : 0), K.iron, 6), G.sph(0.17, s * (w / 2 - 0.05), H + 2.7, z + (s > 0 ? 7 : 0), K.lamp, 1, 1.2, 1, 8, 'glow');
      G.box(1.7, 0.08, 0.45, s * 3.4, H + 0.42, L - HL + 0.6, K.woodL), G.box(0.1, 0.42, 0.4, s * 3.4 - 0.7, H, L - HL + 0.6, K.iron), G.box(0.1, 0.42, 0.4, s * 3.4 + 0.7, H, L - HL + 0.6, K.iron);
    }
    G.box(w, 0.24, 0.16, 0, H - 0.31, 0.08, K.wood), G.box(HW * 2, 0.24, 0.16, 0, H - 0.31, L - 0.08, K.wood);
    return {};
  },

  pier(F, m) {
    const L = m.comp, w = m.larg || 5, x0 = F.x, z0 = F.z - 3;
    this.walks.push({ x0, z0, x1: x0, z1: z0 + L, w, h0: 0.28, h1: 0.28, arch: 0 });
    const G = new Frame(F.P, x0, z0, 0, 0);
    const deck = new Mesh(new PlaneGeometry(w, L, 1, Math.round(L / 3)), new MeshStandardMaterial({ map: this.wood, roughness: 0.85 }));
    deck.geometry.attributes.uv.array.forEach((v, i, a) => { a[i] = i % 2 ? v * L / 2 : v * w / 2; });
    deck.rotation.x = -Math.PI / 2;
    deck.position.set(x0, 0.28, z0 + L / 2);
    deck.receiveShadow = true;
    this.group.add(deck);
    G.box(w + 0.3, 0.3, L, 0, 0.0, L / 2, K.wood);
    for (let k = 0; k <= L / 6; k++) for (const s of [-1, 1]) {
      G.cyl(0.26, 0.3, 3.2, s * (w / 2), -2.6, k * 6, K.wood, 8);
      G.cyl(0.24, 0.24, 0.5, s * (w / 2), 0.28, k * 6, K.iron, 8);
    }
    for (let k = 1; k <= L / 12; k++) { G.cyl(0.07, 0.07, 3.2, -w / 2, 0.28, k * 12 - 3, K.iron, 6); G.sph(0.2, -w / 2, 3.55, k * 12 - 3, K.lamp, 1, 1.2, 1, 8, 'glow'); }
    G.box(w + 1, 0.4, 1.4, 0, 0.0, L, K.wood);
    // barcos amarrados nas duas bordas
    const nb = m.barcos || 4, cores = [0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d, 0xf1faee, 0xe9c46a, 0x8ecae6];
    for (let k = 0; k < nb; k++) {
      const side = k % 2 ? 1 : -1, z = z0 + 14 + Math.floor(k / 2) * (L - 22) / Math.max(1, Math.ceil(nb / 2) - 1 || 1);
      BUILDERS.boat.call(this, x0 + side * (w / 2 + 2.3), z + (k % 3) * 1.4, 0, cores[(k + (m.x | 0)) % cores.length], 0.97 + rnd() * 0.3);
    }
    return {};
  },

  boat(x, z, ry, cor, esc = 1) {
    const parts = new Parts(), F = new Frame(parts, 0, 0, 0, 0), L = 6.2 * esc, W = 2.2 * esc;
    const sh = new Shape();
    sh.moveTo(0, -L / 2); sh.quadraticCurveTo(W / 2 * 1.1, -L * 0.18, W / 2, L / 2 - 0.4); sh.lineTo(W / 2 * 0.7, L / 2); sh.lineTo(-W / 2 * 0.7, L / 2); sh.lineTo(-W / 2, L / 2 - 0.4);
    sh.quadraticCurveTo(-W / 2 * 1.1, -L * 0.18, 0, -L / 2);
    const g = new ExtrudeGeometry(sh, { depth: 0.9, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    parts.add('solid', g, F.mat(0, -0.45, 0), cor);
    F.box(W * 0.98, 0.1, L * 0.9, 0, 0.42, 0, 0xf4f0e6);
    F.box(W * 0.62, 1.15, L * 0.3, 0, 0.5, L * 0.12, 0xfafafa), F.box(W * 0.7, 0.12, L * 0.34, 0, 1.65, L * 0.12, cor);
    F.box(W * 0.4, 0.4, 0.1, 0, 0.9, L * 0.12 - L * 0.15 - 0.02, K.win);
    F.cyl(0.05, 0.06, 2.6, 0, 0.5, -L * 0.18, K.iron, 6), F.box(0.7, 0.4, 0.05, 0.38, 2.6, -L * 0.18, 0xf2c14e);
    const meshes = parts.build(this.mat, { cast: false }), grp = new Group();
    for (const k of Object.values(meshes)) grp.add(k);
    grp.position.set(x, WATER_Y + 0.05, z), grp.rotation.y = ry;
    const ph = rnd() * 6.28;
    this.group.add(grp);
    this.anim(grp, (t) => { grp.position.y = WATER_Y + 0.05 + Math.sin(t * 1.2 + ph) * 0.05; grp.rotation.z = Math.sin(t * 0.9 + ph) * 0.03; grp.rotation.x = Math.sin(t * 0.7 + ph * 2) * 0.02; });
  },

  molhe(F, m) {
    const P = m.pts, w = m.larg || 8;
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bx - ax, bz - az);
      this.walks.push({ x0: ax, z0: az, x1: bx, z1: bz, w: w - 1.2, h0: 0.5, h1: 0.5, arch: 0 });
      const G = new Frame(F.P, ax, az, ang, 0);
      G.box(w, 2.6, L + 1.2, 0, -2.2, L / 2, K.stoneD);
      G.box(w - 0.6, 0.35, L + 1.0, 0, 0.1, L / 2, K.stone);
      for (const s of [-1, 1]) {
        G.box(0.9, 0.9, L + 1.0, s * (w / 2 - 0.25), 0.45, L / 2, K.stoneD);
        for (let t = 2; t < L; t += 11) { G.cyl(0.07, 0.07, 2.6, s * (w / 2 - 0.25), 1.2, t, K.iron, 6); G.sph(0.18, s * (w / 2 - 0.25), 3.9, t, K.lamp, 1, 1.2, 1, 8, 'glow'); }
      }
      for (let t = 0; t < L; t += 4) for (const s of [-1, 1]) G.box(1.2, 0.8, 1.6, s * (w / 2 + 0.6), -1.9, t + 1, K.stoneD, rnd());
    }
    const last = P[P.length - 1];
    new Frame(F.P, last[0], last[1], 0, 0).box(w + 2, 2.6, w + 2, 0, -2.2, 0, K.stoneD);
    return {};
  },

  farol(F, m) {
    const h = m.h || 24, seg = 6, parts = [];
    F.cyl(3.6, 4.0, 0.9, 0, 0, 0, K.stoneD, 14);
    for (let k = 0; k < seg; k++) {
      const r0 = 2.7 - k * 0.2, r1 = 2.7 - (k + 1) * 0.2;
      F.cyl(r1, r0, h / seg, 0, 0.9 + k * h / seg, 0, k % 2 ? 0xf4f1ea : 0xc8262b, 18);
    }
    F.cyl(2.2, 2.2, 0.45, 0, 0.9 + h, 0, K.iron, 18), F.cyl(2.3, 2.3, 0.2, 0, 0.9 + h + 0.45, 0, K.stoneL, 18);
    F.cyl(1.25, 1.25, 2.4, 0, 0.9 + h + 0.65, 0, 0xfff3c4, 14, false, 'glow');
    F.cone(1.9, 1.7, 0, 0.9 + h + 3.05, 0, 0xa82024, 14);
    F.box(1.0, 2.0, 0.3, 0, 0.9, 2.45, K.wood);
    const beam = new Mesh(new ConeGeometry(2.4, 62, 14, 1, true), new MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.2, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true }));
    beam.geometry.translate(0, -31, 0), beam.geometry.rotateX(Math.PI / 2);
    const pivot = new Group(), p = F.world(0, 0);
    pivot.position.set(p.x, F.y + 0.9 + h + 1.85, p.z);
    pivot.add(beam), pivot.visible = false;
    this.group.add(pivot);
    this.anim(pivot, (t) => { pivot.rotation.y = t * 0.9; });
    (this.nightFns ||= []).push(n => { pivot.visible = n; });
    void parts;
    return {};
  },

  feira(F, m) {
    const colors = [0xd7263d, 0x1b998b, 0xf46036, 0x2e86ab, 0xffc857, 0x8e44ad], goods = [0xe63946, 0xf4a261, 0x80b918, 0xffd166, 0x9b5de5, 0xff7b00];
    stallSpots(m).forEach(([x, z], k) => {
      const c = colors[k % colors.length], a = goods[(k * 2) % goods.length], b = goods[(k * 2 + 3) % goods.length];
      F.box(3.2, 0.12, 1.8, x, 0.85, z, K.woodL), F.box(3.0, 0.85, 1.5, x, 0, z, K.wood);
      for (const [px, pz] of [[-1.5, -0.85], [1.5, -0.85], [-1.5, 0.85], [1.5, 0.85]]) F.cyl(0.05, 0.05, 2.6, x + px, 0, z + pz, K.iron, 6);
      F.box(3.5, 0.08, 2.3, x, 2.6, z, c, 0, 'solid', 0.09);
      for (let i = 0; i < 7; i++) F.box(0.5, 0.1, 2.34, x - 1.5 + i * 0.5, 2.66, z, i % 2 ? 0xffffff : c, 0, 'solid', 0.09);
      F.box(3.5, 0.5, 0.06, x, 2.2, z + 1.15, c);
      for (let i = 0; i < 9; i++) F.sph(0.17, x - 1.2 + (i % 5) * 0.55, 1.12 + (i > 4 ? 0.22 : 0), z + (i > 4 ? 0.2 : -0.1), i % 2 ? a : b, 1, 1, 1, 6);
      F.box(0.7, 0.5, 0.5, x + 1.1, 0.0, z + 1.4, K.woodL);
    });
    return {};
  },

  estufa(F, m) {
    const { w, d } = m, h = 4.4;
    F.box(w + 0.4, 0.5, d + 0.4, 0, 0, 0, K.stoneD);
    F.box(w, h, d, 0, 0.5, 0, K.glassC, 0, 'glass');
    F.gable(w, 3.2, d, 0, 0.5 + h, 0, K.glassC, 0, 0.05);
    for (let i = 0; i <= 6; i++) F.box(0.14, h, 0.14, -w / 2 + w * i / 6, 0.5, d / 2, K.white), F.box(0.14, h, 0.14, -w / 2 + w * i / 6, 0.5, -d / 2, K.white);
    F.box(w, 0.14, 0.14, 0, 0.5 + h, d / 2, K.white), F.box(w, 0.14, 0.14, 0, 0.5 + h, -d / 2, K.white), F.box(0.14, 0.14, d, -w / 2, 0.5 + h, 0, K.white), F.box(0.14, 0.14, d, w / 2, 0.5 + h, 0, K.white);
    F.box(w, 0.14, 0.14, 0, 0.5 + h + 3.2, 0, K.white);
    F.box(2.4, 3.4, 0.1, 0, 0.5, d / 2 + 0.05, K.white);
    for (let i = 0; i < 12; i++) {
      const x = (rnd() - 0.5) * (w - 2), z = (rnd() - 0.5) * (d - 2);
      F.sph(0.5 + rnd() * 0.5, x, 1.0 + rnd() * 0.6, z, pick([0x2f8f46, 0x3fae52, 0x1f7a3a]), 1, 1.3, 1, 7);
      if (rnd() < 0.7) F.sph(0.2, x + 0.2, 1.7, z, pick([0xff4d6d, 0xffd60a, 0xc77dff]), 1, 1, 1, 6);
    }
    F.sph(0.3, 0, 0.5 + h - 0.6, 0, K.lamp, 1, 1, 1, 8, 'glow');
    return {};
  },

  moinho(F) {
    F.cyl(5.2, 5.6, 0.7, 0, 0, 0, K.stoneD, 16);
    F.cyl(2.7, 4.3, 13, 0, 0.7, 0, 0xf1ece0, 18);
    for (let k = 0; k < 3; k++) F.torus(3.9 - k * 0.45, 0.1, 0, 3 + k * 3.8, 0, K.stone, 18, 'solid');
    F.box(1.4, 2.4, 0.3, 0, 0.7, 3.95, K.wood), F.box(1.0, 1.1, 0.3, 0, 7.5, 3.0, K.win), F.box(0.7, 0.8, 0.3, 0, 11, 2.5, K.win);
    F.cone(3.4, 3.6, 0, 13.7, 0, 0x6b4a33, 18), F.cyl(2.9, 2.9, 0.3, 0, 13.55, 0, K.stone, 18);
    F.cyl(0.35, 0.35, 1.6, 0, 14.4, 3.2, K.iron, 8, false, 'solid', 1, 1);
    const blades = new Group(), p = F.world(0, 3.8), mat = new MeshStandardMaterial({ color: 0xe9dfc8, roughness: 0.85, side: DoubleSide });
    const wood = new MeshStandardMaterial({ color: K.wood, roughness: 0.9 });
    for (let k = 0; k < 4; k++) {
      const arm = new Group();
      arm.rotation.z = k * Math.PI / 2;
      const spar = new Mesh(new CylinderGeometry(0.11, 0.14, 11.5, 6), wood);
      spar.position.y = 6.2;
      const sail = new Mesh(new PlaneGeometry(2.2, 8.2), mat);
      sail.position.set(1.25, 7.4, 0.05);
      const frame = new Mesh(new PlaneGeometry(0.1, 8.2), wood);
      frame.position.set(0.15, 7.4, 0.07);
      arm.add(spar, sail, frame);
      blades.add(arm);
    }
    const hub = new Mesh(new SphereGeometry(0.5, 10, 8), wood);
    blades.add(hub);
    blades.position.set(p.x, F.y + 14.4, p.z), blades.rotation.order = 'YXZ', blades.rotation.y = F.a;
    this.group.add(blades);
    this.anim(blades, (t) => { blades.rotation.z = -t * 0.35; });
    return {};
  },

  relogio_flores(F, m) {
    const r = m.r, tex = createCanvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#2f6a35', g.fillRect(0, 0, w, h);
      const rr = seededRandom(3), pal = ['#ff4d6d', '#ffd60a', '#ffffff', '#c77dff', '#ff9e00', '#4cc9f0'];
      for (let ring = 0; ring < 5; ring++) {
        const R = w / 2 * (0.94 - ring * 0.13), n = Math.round(R / 3.4);
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2;
          g.fillStyle = pal[(ring + (i % 2)) % pal.length], g.beginPath(), g.arc(w / 2 + Math.cos(a) * R, h / 2 + Math.sin(a) * R, 6 + rr() * 2, 0, 7), g.fill();
        }
      }
      g.fillStyle = '#f7f2e4', g.font = 'bold 40px system-ui, sans-serif', g.textAlign = 'center', g.textBaseline = 'middle';
      for (let k = 1; k <= 12; k++) { const a = (k - 3) / 12 * Math.PI * 2; g.fillText(String(k), w / 2 + Math.cos(a) * w * 0.4, h / 2 + Math.sin(a) * w * 0.4); }
    });
    F.cyl(r + 0.8, r + 0.9, 0.3, 0, 0, 0, K.stoneL, 40), F.cyl(r + 0.2, r + 0.4, 0.55, 0, 0.0, 0, K.stone, 40);
    const disc = new Mesh(new CircleGeometry(r, 48), new MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    disc.rotation.x = -Math.PI / 2;
    const p = F.world(0, 0);
    disc.position.set(p.x, F.y + 0.56, p.z);
    this.group.add(disc);
    F.cyl(0.7, 0.9, 0.9, 0, 0.5, 0, K.stoneL, 14);
    const hands = new Group();
    hands.position.set(p.x, F.y + 1.5, p.z);
    for (const [len, wd, col] of [[r * 0.58, 0.55, 0x23262b], [r * 0.86, 0.34, 0xc0392b]]) {
      const hand = new Mesh(new PlaneGeometry(wd, len), new MeshStandardMaterial({ color: col, roughness: 0.6, side: DoubleSide }));
      hand.rotation.x = -Math.PI / 2, hand.position.y = col === 0x23262b ? 0 : 0.06;
      const g = new Group();
      hand.position.z = -len / 2;
      g.add(hand), g.userData.len = len;
      hands.add(g);
    }
    this.group.add(hands);
    this.anim(hands, () => {
      const d = new Date(), mi = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + mi / 60;
      hands.children[0].rotation.y = -h / 12 * Math.PI * 2, hands.children[1].rotation.y = -mi / 60 * Math.PI * 2;
    });
    return { cast: false };
  },
};

// ---------------------------------------------------------------------- helpers de textura e relógio
Town.prototype.clockFace = function () { return this.clockTex ||= createCanvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#f6f1e2', g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1d2733', g.lineWidth = 10, g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = '#1d2733', g.font = 'bold 34px Georgia, serif', g.textAlign = 'center', g.textBaseline = 'middle';
  g.beginPath(), g.arc(w / 2, h / 2, w * 0.4, 0, 7), g.lineWidth = 4, g.stroke();
  for (let k = 1; k <= 12; k++) { const a = (k - 3) / 12 * Math.PI * 2; g.fillText(['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][k], w / 2 + Math.cos(a) * w * 0.31, h / 2 + Math.sin(a) * w * 0.31); }
}); };

Town.prototype.clockHands = function (hl, ml) {
  const g = new Group(), mat = new MeshStandardMaterial({ color: 0x1b2026, roughness: 0.6 });
  const h = new Mesh(new PlaneGeometry(0.13, hl * 0.6), mat), mi = new Mesh(new PlaneGeometry(0.09, ml));
  mi.material = mat;
  const hg = new Group(), mg = new Group();
  h.position.y = hl * 0.3, mi.position.y = ml / 2 * 1.0;
  hg.add(h), mg.add(mi), g.add(hg, mg);
  g.userData = { hg, mg };
  return g;
};

Town.prototype.setHands = function (g) {
  const d = new Date(), mi = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + mi / 60;
  g.userData.hg.rotation.z = -h / 12 * Math.PI * 2;
  g.userData.mg.rotation.z = -mi / 60 * Math.PI * 2;
};

Town.prototype.sign = function (title, sub, bg, fg) {
  const tex = createCanvasTexture(512, 160, (g, w, h) => {
    g.fillStyle = bg, g.fillRect(0, 0, w, h);
    g.strokeStyle = fg, g.lineWidth = 6, g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg, g.textAlign = 'center', g.textBaseline = 'middle';
    g.font = 'bold 66px system-ui, sans-serif', g.fillText(title, w / 2, 68);
    g.font = '600 32px system-ui, sans-serif', g.fillText(sub, w / 2, 124);
  });
  const mat = new MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 });
  (this.nightFns ||= []).push(n => { mat.emissiveIntensity = n ? 0.7 : 0; });
  return mat;
};

// Métodos privados (#nome) usados pelos marcos: expostos por nome para BUILDERS chamar com `this`.
for (const k of ['pool', 'poolGeos', 'flushPools', 'jet', 'arc', 'flushArcs', 'quad', 'ringIsland', 'flowerTex', 'monumental', 'boat', 'chafarizJatos', 'chafarizEspelho']) void k;
