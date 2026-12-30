import { Group, HemisphereLight, MeshStandardMaterial, Sphere, Vector3 } from 'three';
import { addVehicleLight, removeVehicleLight } from '../../../core/VehicleLights.js';
import { Interchange } from './Interchange.js';
import { createDriftMaterials, ColorBuf } from './DriftKit.js';
import { buildTrack } from './DriftTrack.js';
import { buildStands } from './DriftStands.js';
import { buildFacilities } from './DriftFacilities.js';
import { buildXmasTree } from './DriftXmasTree.js';
import { DriftCrowd } from './DriftCrowd.js';
import { DriftParked } from './DriftParked.js';
import { DriftWorkshop } from '../../workshop/DriftWorkshop.js';
import { DriftCollision } from './DriftCollision.js';
import { LAMP } from '../../LampField.js';
import { TERMINAL, buildTerminal } from '../arena/ArenaTerminal.js';
import { drawDriftMap, drawDriftLabel } from './DriftMap.js';
import { DRIFT_EXIT, FLOOR_Y, CENTER, ISLAND_R, PAVED, surfaceKind, inPerimeter, respawnAt, visitRoute, NPC_STALLS, MOUTH, WORKSHOP_SITE, PLINTH, GANTRY, polar, ring } from './DriftLayout.js';

/**
 * Ilha do Drift: o complexo de drift da Rodovia do Mar (km 1,7, à direita da ida), com pista de raio variável, pátio de
 * 360°, arquibancadas com público, oficina, estacionamento, praça e serviço. O acesso é um trevo igual aos das cidades
 * (Interchange.js, com a faixa de desaceleração mais longa), então entra-se e sai-se nos dois sentidos sem cruzar o
 * trânsito.
 *
 * Aqui ficam a ligação com o mapa (piso, colisão, limites, noite, mapas e o que é desenhado a cada distância) e o
 * referencial; medidas e consultas em DriftLayout.js, colisão em DriftCollision.js e o desenho em DriftTrack.js,
 * DriftStands.js, DriftCrowd.js e DriftFacilities.js (tudo em um Group girado para o eixo da rodovia: x = u, z = v).
 */
const CAR = [0.95, 2.25];                       // meia largura e meio comprimento (o mesmo carro das muretas da ponte)

/** Referencial rígido do complexo: origem no eixo da rodovia em s = DRIFT_EXIT.s, v para a direita da ida, u para a frente. */
export class DriftFrame {
  constructor(o) {
    this.x = o.x, this.z = o.z, this.rot = o.h - Math.PI / 2;
    this.c = Math.cos(this.rot), this.s = Math.sin(this.rot);
  }
  world(u, v, out = { x: 0, z: 0 }) { return out.x = this.x + u * this.c + v * this.s, out.z = this.z - u * this.s + v * this.c, out; }
  local(x, z, out = { u: 0, v: 0 }) { const dx = x - this.x, dz = z - this.z; return out.u = dx * this.c - dz * this.s, out.v = dx * this.s + dz * this.c, out; }
  /** Rumo no mundo de uma direção (du, dv) do complexo. */
  heading(du, dv) { return Math.atan2(du, dv) + this.rot; }
}

export class DriftComplex {
  constructor(hw, kit) {
    Object.assign(this, DRIFT_EXIT);
    this.hw = hw, this.kit = kit;
    this.frame = new DriftFrame(hw.world(this.s, 0));
    this.center = this.frame.world(CENTER.u, CENTER.v);
    this.radius = ISLAND_R;
    this.inter = new Interchange(this, hw, kit);
  }

  /** Em etapas: materiais e malhas (o mapa chama logo depois de criar). */
  *build() {
    const M = yield* createDriftMaterials(this.hw);
    this.mat = M.mat, this.signs = M.signs, this.decals = M.decals, this.sponsors = M.sponsors, this.materials = M, this.maps = M.maps;
    yield;
    this.group = new Group();
    this.group.name = this.name;
    this.group.position.set(this.frame.x, 0, this.frame.z);
    this.group.rotation.y = this.frame.rot;
    // o que se vê de longe, de médio e só de perto
    this.far = new Group(), this.mid = new Group(), this.near = new Group();
    this.group.add(this.far, this.mid, this.near);
    this.access = new Group();                                          // o trevo é feito no referencial do mundo
    this.inter.build(this.access);
    yield 'ilha: trevo';
    // esfera do complexo inteiro, para as malhas que mudam de instâncias. Não usar frustumCulled = false: a passada de
    // sombra do Renderer tem uma câmera que não vê nada, e uma malha sem descarte seria desenhada de novo nela.
    this.bounds = new Sphere(new Vector3(CENTER.u, 0, CENTER.v), 340);
    this.updaters = [];                                                 // (camLocal, camera) => void, por quadro
    this.time = { value: 0 };                                           // relógio das bandeiras
    this.lampBuf = new ColorBuf();
    yield* buildTrack(this);
    yield* buildStands(this);
    yield* buildFacilities(this);
    yield 'ilha: árvore';
    buildXmasTree(this);
    yield 'ilha: publico';
    buildTerminal(this, this.terminalBuf = new ColorBuf());           // painel das arenas (Drift Tour)
    this.add(this.terminalBuf.mesh(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })), 'mid');
    yield 'ilha: oficina';
    this.workshop = new DriftWorkshop(this, WORKSHOP_SITE);
    yield;
    this.crowd = new DriftCrowd(this);
    yield;
    this.parked = new DriftParked(this.group);
    this.add(this.lampBuf.mesh(this.mat.lamp, { cast: false }), 'mid');
    for (const [buf, mat] of [[this.decalBuf, this.mat.decals], [this.signBuf, this.mat.signs]]) this.add(buf.mesh(mat), 'near');
    this.collision = new DriftCollision([...this.workshop.solids(), { ...TERMINAL, rot: 0, tag: 'painel' }]);
    // refletores sobre os carros: a conta é feita no shader deles (VehicleLights.js), a luz não entra na cena
    this.carLight = new HemisphereLight(0xe9f1ff, 0x6a6d74, 0);
    addVehicleLight(this.carLight);
    this.hw.group.add(this.group, this.access);
    this.setNight(false);
  }

  /** Lâmpada (LED) que ilumina os carros, no referencial do complexo. */
  lampAt(u, y, v, reach) {
    const p = this.frame.world(u, v);
    this.hw.lamps.add(p.x, y, p.z, reach, LAMP.LED);
  }

  /** Acrescenta uma malha (ignora null) no nível de detalhe `lod`. */
  add(mesh, lod = 'far') {
    if (mesh) this[lod].add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------------ física
  #l = { u: 0, v: 0 };
  #c = { u: 0, v: 0 };

  /** Piso em (x, z): out.height e out.onRoad; false fora do complexo. */
  surface(x, z, level, out) {
    if (this.inter.surface(x, z, level, out)) return true;
    if (level > 2.6) return false;
    const { u, v } = this.frame.local(x, z, this.#l), kind = v > MOUTH - 7 ? surfaceKind(u, v) : null;
    if (!kind) return false;
    return out.onRoad = PAVED[kind], out.height = FLOOR_Y, true;
  }

  curbNormal(x, z, out) { return this.inter.curbNormal(x, z, out); }

  /** O ponto está no complexo ou no trevo? (limites do mapa) */
  contains(x, z) {
    const { u, v } = this.frame.local(x, z, this.#l);
    return inPerimeter(u, v, 1.5) || this.inter.contains(x, z);
  }

  /** Dentro da cerca do complexo (sem o trevo)? */
  inside(x, z, slack = 0) {
    const { u, v } = this.frame.local(x, z, this.#l);
    return v > MOUTH && inPerimeter(u, v, slack);
  }

  /** Muros, prédios e postes; true se o corpo está no complexo ou no trevo (aí as muretas da ponte não valem). */
  /** half: meia largura e meio comprimento do veículo (encosta de verdade nos carros parados e nos muros). */
  collide(body, extent, radius, pushDir, half = CAR) {
    const F = this.frame, p = F.local(body.x, body.z, this.#c), level = body.groundY ?? body.y ?? 0;
    let inIt = false;
    if (level < 2.6 && p.v > MOUTH - 7 && inPerimeter(p.u, p.v, 3)) {
      inIt = p.v > MOUTH + 1;
      const car = body.h !== undefined && radius > 0.6;
      this.collision.resolve(p, car ? body.h - F.rot : 0, car ? half : null, radius, (nu, nv, d) => pushDir(body, nu * F.c + nv * F.s, -nu * F.s + nv * F.c, d));
    }
    return this.inter.collide(body, extent, pushDir) || inIt;
  }

  /** Largada dos desafios do Guru: na pista, debaixo do pórtico. */
  get startLine() {
    const p = polar(GANTRY.phi, ring.rc(GANTRY.phi)), r = respawnAt(p.u, p.v, 0), w = this.frame.world(r.u, r.v);
    return { x: w.x, z: w.z, h: r.h + this.frame.rot };
  }

  /** Chegada de quem volta de uma arena: no bulevar, ao lado do painel. */
  get arrival() {
    const w = this.frame.world(TERMINAL.arrival.u, TERMINAL.arrival.v);
    return { x: w.x, z: w.z, h: Math.PI / 2 + this.frame.rot };
  }

  /** Está diante do painel das arenas? */
  atTerminal(x, z) {
    const { u, v } = this.frame.local(x, z, this.#l);
    return v < TERMINAL.v + 1 && Math.hypot(u - TERMINAL.u, v - TERMINAL.v) < TERMINAL.range;
  }

  /** "Voltar à pista" dentro do complexo. */
  respawn(state) {
    const F = this.frame, { u, v } = F.local(state.x, state.z, this.#l), r = respawnAt(u, v, state.h - F.rot), p = F.world(r.u, r.v);
    state.x = p.x, state.z = p.z, state.h = r.h + F.rot;
  }

  // ------------------------------------------------------------------ trânsito
  /** Visitas do trânsito (Interchange.routes): entra, estaciona, fica um pouco e volta para a rodovia. */
  visits() {
    const F = this.frame, pt = ([u, v, lim], o) => ({ ...F.world(u, v), y: FLOOR_Y, v: lim, ...o });
    return [['ida', 'ida'], ['ida', 'volta'], ['volta', 'ida'], ['volta', 'volta']].map(([from, to], i) => {
      const r = visitRoute(NPC_STALLS[i]), same = p => p[0] === r.back[0] && p[1] === r.back[1];
      return {
        from, to, name: 'estacionamento ' + (i + 1), weight: 1.1,
        pts: [...r.enter.map(p => pt(p, same(p) ? { tag: 'back' } : null)), pt(r.stop, { dwell: [20, 60] }), ...r.leave.map((p, k) => pt(p, k ? null : { brk: true }))],
      };
    });
  }

  // ------------------------------------------------------------------ por quadro
  #cam = { u: 0, v: 0 };
  updateView(camera, s, fogFar = 700) {
    const c = camera.position, d = Math.hypot(c.x - this.center.x, c.z - this.center.z), reach = Math.min(fogFar, this.hw.viewDistance + 400);
    this.access.visible = Math.abs(s - this.s) < 1300 + 500;
    this.group.visible = d < reach + ISLAND_R;
    if (!this.group.visible) return;
    this.mid.visible = d < Math.min(reach, 520) + 170;
    this.near.visible = d < 460;
    const cam = this.frame.local(c.x, c.z, this.#cam);
    this.crowd.updateView(cam, camera, d);
    this.parked.updateView(cam);
    for (const f of this.updaters) f(cam, camera, d);
  }

  /** Público, telão, bandeiras e carros em exposição; longe daqui não custa nada. */
  updateLife(dt, game, focus) {
    const d = Math.hypot(focus.x - this.center.x, focus.z - this.center.z);
    this.workshop.updateCars(game, focus, this.#plinthCar());
    this.parked.update(game, d);
    const lamp = this.night && !game.workshop?.active && this.inside(focus.x, focus.z, 2) ? 1.5 : 0;
    this.carLight.intensity += (lamp - this.carLight.intensity) * Math.min(1, dt * 2.5);
    if (d > 900) return void (this.carLight.intensity = 0);
    this.time.value = (this.time.value + dt) % 3600;
    this.crowd.update(dt, game, focus);
    const { u, v } = this.frame.local(focus.x, focus.z, this.#l);
    if (d < 320) this.screen(this.time.value, game.drift, this.onTrack(u, v));
  }

  #plinth = null;
  /** Carro de drift no pedestal da entrada. */
  #plinthCar() {
    if (this.#plinth) return this.#plinth;
    const p = this.frame.world(PLINTH.u, PLINTH.v);
    return this.#plinth = [{ key: 'pedestal', carId: 'porsche', look: {}, shadow: false, x: p.x, z: p.z, h: this.frame.rot + PLINTH.rot, y: PLINTH.h }];
  }

  /** Na área de pista (anel, pátio de 360°, ligações e escape)? */
  onTrack(u, v) {
    const k = surfaceKind(u, v);
    return k === 'pista' || k === 'escape' || k === 'brita' || k === 'miolo';
  }

  setNight(night) {
    this.night = night;
    this.materials.setNight(night);
  }

  /** Nome do lugar no HUD, no lugar do quilômetro. */
  placeName(focus) {
    const { u, v } = this.frame.local(focus.x, focus.z, this.#l), kind = surfaceKind(u, v);
    const where = kind === 'pista' || kind === 'escape' || kind === 'brita' || kind === 'miolo' ? 'pista' : this.workshop && Math.hypot(u + 22, v - 240) < 24 ? 'oficina' : u > 14 && v < 257 ? 'estacionamento' : null;
    return this.name + (where ? ' · ' + where : '');
  }

  drawMap(g, P, scale) { drawDriftMap(this, g, P, scale); }
  drawLabel(g, P, scale) { drawDriftLabel(this, g, P, scale); }

  setCarLight(on) { on ? addVehicleLight(this.carLight) : removeVehicleLight(this.carLight); }

  dispose() {
    if (this.carLight) removeVehicleLight(this.carLight);
    this.crowd?.dispose();
    this.parked?.dispose();
    this.workshop?.dispose();
    for (const t of Object.values(this.mat || {})) t.map?.dispose?.();
    this.maps?.mask.dispose();      // (o ruído é de todos os mapas)
  }
}
