import { BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, DoubleSide, Vector3 } from 'three';
import { carve, matrixTo, mirrorBox } from './GeometrySplit.js';

/**
 * O que abre e fecha no carro: portas, capô (ou tampa do motor, ou a cabine basculante do caminhão). Cada abertura tem a sua
 * dobradiça, o seu ângulo e o seu movimento, e se mexe sem depender das outras. Tudo vem da configuração do carro:
 *
 *  door      porta da frente esquerda; a direita é o espelho (as mesmas peças com "Direita/Direito" no nome)
 *  rearDoor  porta de trás esquerda, só nos carros de quatro portas; a direita é o espelho
 *  hood      capô, tampa do motor ou cabine
 *
 * Cada bloco: { hinge: [x, y, z], openAngle (rad), parts: [nomes no modelo], carve: { nome: [regras] } (pedaços de malhas
 * compartilhadas, ver GeometrySplit.js; carveRight: só na porta direita, com as medidas da esquerda), cut (porta desenhada só na textura: ver cutPanel), mirror: [peças da esquerda copiadas
 * para a direita quando o modelo não as traz], standPoint: [x, z] (onde se fica para usar), time (s) }.
 *
 * Para acrescentar outra abertura (porta-malas, tampa da caçamba): um bloco na configuração e uma linha em definitions();
 * animação, interação, sincronia online e nível de detalhe já valem para tudo o que está em `list`.
 */

/** Bits do estado enviado à sala (STATE_FLAGS.DOOR, o 512, é o da porta do motorista desde sempre). */
export const OPENING_FLAGS = { fl: 512, fr: 1 << 18, rl: 1 << 19, rr: 1 << 20, hood: 1 << 21 };
const DOOR_NAMES = { fl: 'porta do motorista', fr: 'porta do passageiro', rl: 'porta traseira esquerda', rr: 'porta traseira direita' };
const TIME = { door: 0.9, hood: 1.5 };
const REACH = { door: 1.8, hood: 1.9 };   // m do ponto de uso
const CLOSE_SPEED = 2;                     // m/s: andando, o que ficou aberto fecha
const GLASS = /Vidro|Glass/i;

const smooth = t => t * t * t * (t * (6 * t - 15) + 10);
const mirrored = name => name.replace(/Esquerd([ao])/g, 'Direit$1');

export class Opening {
  constructor(id, kind, name, group, spec, side) {
    this.id = id;
    this.kind = kind;
    this.name = name;
    this.group = group;
    this.axis = kind === 'door' ? 'y' : 'x';
    this.openAngle = spec.openAngle * side;
    this.time = spec.time || TIME[kind];
    this.reach = spec.reach || REACH[kind];
    this.point = [spec.standPoint[0] * side, spec.standPoint[1]];
    this.verbs = spec.verbs || ['Abrir', 'Fechar'];
    /** A cabine basculada não deixa ninguém entrar nem ligar o motor. */
    this.blocksEntry = !!spec.blocksEntry;
    this.target = 0;              // 0 fechada, 1 aberta
    this.progress = 0;            // andamento do movimento (0 a 1, tempo constante)
  }

  /** Abertura de 0 a 1, com arranque e parada suaves. */
  get amount() {
    return smooth(this.progress);
  }

  get open() {
    return this.target > 0;
  }

  get moving() {
    return this.progress !== this.target;
  }

  get closed() {
    return this.progress === 0 && this.target === 0;
  }

  get label() {
    return `${this.verbs[this.open ? 1 : 0]} ${this.name}`;
  }

  update(dt) {
    if (!this.moving) return;
    const step = dt / this.time, d = this.target - this.progress;
    this.progress = Math.abs(d) <= step ? this.target : this.progress + Math.sign(d) * step;
    this.group.rotation[this.axis] = this.openAngle * this.amount;
  }

  /** Vai direto para a posição, sem animação. */
  snap(target) {
    this.target = this.progress = target;
    this.group.rotation[this.axis] = this.openAngle * this.amount;
  }
}

/** Aberturas de um carro, montadas no modelo dele. */
export class Openings {
  /** @param owned Set das geometrias que são só deste carro (Vehicle.dispose as libera) */
  constructor(model, config, owned) {
    this.model = model;
    this.owned = owned;
    this.list = [];
    this.byId = {};
    this.pieces = [];             // pedaços separados: { mesh, from } (a pintura deles é a da peça de origem)
    model.updateMatrixWorld(true);
    const { door, rearDoor, hood } = config;
    this.#add('fl', 'door', door, 1);
    this.#add('fr', 'door', door, -1);
    if (rearDoor) this.#add('rl', 'door', rearDoor, 1), this.#add('rr', 'door', rearDoor, -1);
    // chapas do cofre que o modelo desenhou junto com o capô: ficam no carro
    this.fixed = this.#aside('Cofre_Chapas', hood?.fixed);
    if (hood) this.#add('hood', 'hood', hood, 1);
    // o que o modelo traz no lugar do motor: some enquanto o cofre montado aparece
    this.fill = this.#aside('Cofre_Enchimento', hood?.fill);
    this.modelEngine = this.#aside('Cofre_Do_Modelo', hood?.modelEngine);
  }

  get(id) {
    return this.byId[id] || null;
  }

  #aside(name, rules) {
    if (!rules) return null;
    const group = new Group();
    group.name = name;
    this.model.add(group);
    for (const [from, list] of Object.entries(rules)) for (const piece of this.#carve(from, from, list)) group.attach(piece);
    return group;
  }

  /** Tudo o que não pode ser fundido com o resto do carro. */
  get groups() {
    return [...this.list.map(o => o.group), this.fixed, this.fill, this.modelEngine].filter(Boolean);
  }

  #add(id, kind, spec, side) {
    const model = this.model, name = n => (side < 0 ? mirrored(n) : n);
    const found = spec.parts.map(n => (side < 0 && name(n) === n ? null : model.getObjectByName(name(n))));
    // sem a peça principal não há o que abrir (a porta do motorista existe sempre: é por ela que se entra)
    if (id !== 'fl' && !found[0] && !spec.cut && !spec.carve) return;
    const group = new Group();
    group.name = 'Abertura_' + id;
    group.position.set(spec.hinge[0] * side, spec.hinge[1], spec.hinge[2]);
    model.add(group);
    model.updateMatrixWorld(true);
    for (const part of found) if (part) group.attach(part);
    for (const [from, rules] of Object.entries({ ...spec.carve, ...(side < 0 ? spec.carveRight : null) })) {
      for (const piece of this.#carve(from, name(from), side < 0 ? rules.map(r => ({ ...r, box: mirrorBox(r.box) })) : rules)) group.attach(piece);
    }
    if (spec.cut) this.#cut(group, spec.cut, side);
    if (side < 0) for (const n of spec.mirror || []) if (!model.getObjectByName(mirrored(n))) this.#mirror(group, n);
    model.updateMatrixWorld(true);
    const opening = new Opening(id, kind, spec.name || DOOR_NAMES[id], group, spec, side);
    if (kind === 'hood') for (const other of this.list) if (spec.carries?.includes(other.id)) group.attach(other.group);
    group.traverse(o => {
      o.userData.vehicleInteraction ||= id;
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      if (GLASS.test([].concat(o.material)[0].name)) o.renderOrder = 2;
    });
    model.updateMatrixWorld(true);
    this.list.push(this.byId[id] = opening);
  }

  /** Pedaços das malhas de um objeto do modelo que pertencem a esta abertura. */
  #carve(from, name, rules) {
    const source = this.model.getObjectByName(name) || this.model.getObjectByName(from), out = [], meshes = [];
    if (!source) return console.warn(`Peça não encontrada para separar: "${from}".`), out;
    source.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const mesh of meshes) {
      const parent = mesh.parent, own = rules.filter(r => !r.material || r.material === mesh.material.name);
      const geometry = own.length && carve(mesh, matrixTo(mesh, this.model), own);
      if (geometry) out.push(this.#piece(geometry, mesh, parent, source.name));
    }
    return out;
  }

  #piece(geometry, mesh, parent, from) {
    const piece = new Mesh(geometry, mesh.material);
    piece.name = `${from}_Separado`;
    piece.position.copy(mesh.position), piece.quaternion.copy(mesh.quaternion), piece.scale.copy(mesh.scale);
    parent.add(piece);
    piece.updateMatrixWorld(true);
    this.owned.add(geometry);
    if (mesh.geometry !== geometry) this.owned.add(mesh.geometry);
    this.pieces.push({ mesh: piece, from });
    return piece;
  }

  /** Copia uma peça do lado esquerdo (já presa à porta dela) para o direito. */
  #mirror(group, name) {
    const source = this.model.getObjectByName(name);
    if (!source) return;
    source.traverse(o => {
      if (!o.isMesh) return;
      const copy = new Mesh(o.geometry, o.material);
      copy.name = mirrored(o.name);
      new Matrix4().makeScale(-1, 1, 1).multiply(matrixTo(o, this.model)).decompose(copy.position, copy.quaternion, copy.scale);
      this.model.add(copy);
      copy.updateMatrixWorld(true);
      group.attach(copy);
    });
  }

  /** Porta que só existe na textura (caminhão): recorta a chapa no contorno e faz a face de dentro e a borda dela. */
  #cut(group, spec, side) {
    const source = this.model.getObjectByName(spec.from), meshes = [];
    source?.traverse(o => { if (o.isMesh && o.material.name === spec.material) meshes.push(o); });
    const box = side < 0 ? mirrorBox(spec.box) : spec.box;
    for (const mesh of meshes) {
      const parent = mesh.parent, shell = carve(mesh, matrixTo(mesh, this.model), [{ box, tri: true }]);
      if (!shell) continue;
      const { panel, rest } = cutPanel(shell, matrixTo(mesh, this.model), spec.outline);
      shell.dispose();
      if (rest) this.#piece(rest, mesh, parent, source.name).name = 'Cabine_Lado';
      if (!panel) continue;
      group.attach(this.#piece(panel, mesh, parent, source.name));
      const lining = new Mesh(liningOf(panel, matrixTo(mesh, this.model), spec, side), new MeshStandardMaterial({ name: 'Forro_Porta', color: 0x2a2c2f, roughness: 0.85, side: DoubleSide }));
      this.owned.add(lining.geometry);
      this.model.add(lining);
      lining.updateMatrixWorld(true);
      group.attach(lining);
    }
  }

  /** Alguma aberta ou em movimento (o nível de detalhe volta ao modelo completo, com as peças soltas). */
  get anyOpen() {
    for (const o of this.list) if (o.progress > 0 || o.target > 0) return true;
    return false;
  }

  /** Algo aberto que impede de entrar no carro ou dar partida (cabine basculada). */
  get blocking() {
    return this.list.find(o => o.blocksEntry && !o.closed) || null;
  }

  closeAll() {
    for (const o of this.list) o.target = 0;
  }

  /** Mudança de carro, de lugar ou fim de partida: fecha tudo na hora. */
  reset() {
    for (const o of this.list) o.snap(0);
  }

  update(dt, speed = 0) {
    if (Math.abs(speed) > CLOSE_SPEED) this.closeAll();
    for (const o of this.list) o.update(dt);
  }

  /** Abertura mais perto de quem está a pé (body e vs no mundo), ou null fora do alcance de todas. */
  nearest(body, vs) {
    const c = Math.cos(vs.h), s = Math.sin(vs.h), dx = body.x - vs.x, dz = body.z - vs.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    let best = null, least = Infinity;
    for (const o of this.list) {
      const d = Math.hypot(lx - o.point[0], lz - o.point[1]);
      if (d <= o.reach && d < least) best = o, least = d;
    }
    return best;
  }

  /** Bits das que estão abertas, para a sala. */
  get flags() {
    let f = 0;
    for (const o of this.list) if (o.open) f |= OPENING_FLAGS[o.id];
    return f;
  }

  set flags(f) {
    for (const o of this.list) o.target = f & OPENING_FLAGS[o.id] ? 1 : 0;
  }
}

// ------------------------------------------------------------------ recorte da porta do caminhão

/**
 * Corta uma chapa lateral por um contorno convexo no plano (z, y) do carro. Os triângulos que atravessam o contorno são divididos
 * na linha dele, então a porta sai com a borda reta e o resto da chapa fica com o vão certo.
 * @param outline [[z, y], ...] em sentido horário ou anti-horário
 */
export function cutPanel(geometry, toCar, outline) {
  const { position: P, normal: N, uv: T } = geometry.attributes, index = geometry.index.array, v = new Vector3();
  const vertex = i => {
    v.fromBufferAttribute(P, i).applyMatrix4(toCar);
    return [P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), T ? T.getX(i) : 0, T ? T.getY(i) : 0, v.z, v.y];
  };
  const area = outline.reduce((s, [z, y], i) => { const [z2, y2] = outline[(i + 1) % outline.length]; return s + z * y2 - z2 * y; }, 0), turn = Math.sign(area);
  const edges = outline.map(([z, y], i) => { const [z2, y2] = outline[(i + 1) % outline.length]; return p => turn * ((z2 - z) * (p[9] - y) - (y2 - y) * (p[8] - z)); });
  const clip = (poly, side, sign) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = side(a) * sign, db = side(b) * sign;
      if (da >= 0) out.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) out.push(a.map((x, k) => x + (b[k] - x) * da / (da - db)));
    }
    return out.length > 2 ? out : null;
  };
  const inner = [], outer = [];
  for (let i = 0; i < index.length; i += 3) {
    let poly = [vertex(index[i]), vertex(index[i + 1]), vertex(index[i + 2])];
    for (const edge of edges) {
      const off = clip(poly, edge, -1);
      if (off) outer.push(off);
      if (!(poly = clip(poly, edge, 1))) break;
    }
    if (poly) inner.push(poly);
  }
  const build = polys => {
    const p = [], n = [], t = [];
    for (const poly of polys) for (let k = 1; k + 1 < poly.length; k++) for (const q of [poly[0], poly[k], poly[k + 1]]) p.push(q[0], q[1], q[2]), n.push(q[3], q[4], q[5]), t.push(q[6], q[7]);
    if (!p.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new Float32BufferAttribute(t, 2));
    g.setIndex([...Array(p.length / 3).keys()]);
    return g;
  };
  return { panel: build(inner), rest: build(outer) };
}

/** Face de dentro de uma porta recortada (a mesma chapa, recuada) e a borda que a liga à de fora. */
function liningOf(panel, toCar, { outline, thickness = 0.06 }, side) {
  const P = panel.attributes.position, N = [], out = [], v = new Vector3(), pts = [];
  for (let i = 0; i < P.count; i++) pts.push(v.fromBufferAttribute(P, i).applyMatrix4(toCar).clone());
  for (let i = 0; i < pts.length; i += 3) for (const j of [i, i + 2, i + 1]) out.push(pts[j].x - side * thickness, pts[j].y, pts[j].z), N.push(-side, 0, 0);
  // borda: liga cada trecho do contorno que existe na chapa
  const onEdge = (p, [z, y], [z2, y2]) => Math.abs((z2 - z) * (p.y - y) - (y2 - y) * (p.z - z)) / Math.hypot(z2 - z, y2 - y) < 2e-3;
  outline.forEach((a, k) => {
    const b = outline[(k + 1) % outline.length], cz = (outline.reduce((s, p) => s + p[0], 0)) / outline.length, cy = (outline.reduce((s, p) => s + p[1], 0)) / outline.length;
    let nz = b[1] - a[1], ny = a[0] - b[0];
    const l = Math.hypot(nz, ny) || 1;
    if (nz * ((a[0] + b[0]) / 2 - cz) + ny * ((a[1] + b[1]) / 2 - cy) < 0) nz = -nz, ny = -ny;
    for (let i = 0; i < pts.length; i += 3) for (let j = 0; j < 3; j++) {
      const p = pts[i + j], q = pts[i + (j + 1) % 3];
      if (!onEdge(p, a, b) || !onEdge(q, a, b)) continue;
      const pi = p.x - side * thickness, qi = q.x - side * thickness;
      out.push(p.x, p.y, p.z, q.x, q.y, q.z, qi, q.y, q.z, p.x, p.y, p.z, qi, q.y, q.z, pi, p.y, p.z);
      for (let n = 0; n < 6; n++) N.push(0, ny / l, nz / l);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  g.setAttribute('normal', new Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(out.length / 3 * 2), 2));
  g.setIndex([...Array(out.length / 3).keys()]);
  return g;
}
