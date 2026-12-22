import { Mesh, Vector3, BoxGeometry, CylinderGeometry, MeshStandardMaterial } from 'three';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { characterLibrary } from '../../characters/CharacterLibrary.js';
import { RENDER_LAYERS } from '../../utils/Constants.js';
import { WORKSHOP_FLOOR_Y, LIFT_POINT, PIRAPORA_FRAME } from './WorkshopLayout.js';

const WALK = 1.15;                  // m/s
const SPAWN = 130, DESPAWN = 180;   // m do jogador: o mecânico só existe perto da oficina
const UNIFORM = { body: 'male', shirt: 0x1f3b73, pants: 0x1f3b73, shoes: 0x1b1b1b, longSleeves: true, shorts: false };

/**
 * Postos de trabalho do mecânico no galpão (u, v do terreno, para onde olha e o que faz). Os caminhos
 * passam por três pontos (lado esquerdo, frente, lado direito) para nunca cortar o elevador.
 */
const STATIONS = {
  bench: { u: -8.5, v: -22.0, face: [-1, 0], clip: 'interact', time: [5, 8], hub: 'left' },
  chest: { u: -7.15, v: -16.8, face: [0, 1], clip: 'pickUp', time: [1.6, 2.4], hub: 'left' },
  engine: { u: -5.6, v: -25.95, face: [0, -1], clip: 'interact', time: [5, 9], hub: 'left' },
  jack: { u: 3.48, v: -23.3, face: [0, -1], clip: 'fixing', time: [6, 10], hub: 'right' },
  tires: { u: 8.4, v: -25.7, face: [1, 0], clip: 'pickUp', time: [1.6, 2.4], hub: 'right' },
  car: { u: -2.75, v: LIFT_POINT.v + 0.7, face: [1, -0.2], clip: 'interact', time: [4, 7], hub: 'left' },
};
const HUBS = { left: { u: -5.5, v: -18.5 }, front: { u: 0, v: -15.2 }, right: { u: 4.8, v: -18.5 } };

/**
 * Mecânico da oficina: macacão azul e boné, trabalhando na bancada, no motor do cavalete, no macaco
 * (ajoelhado), no carrinho de ferramentas e no rack de pneus; quando um carro entra no elevador, vai
 * até ele e trabalha ao lado. Fica na camada do carro: recebe a mesma luz do serviço que o carro.
 */
export class WorkshopMechanic {
  constructor(scene) {
    this.scene = scene;
    this.frame = PIRAPORA_FRAME;
    this.char = null;
    this.u = STATIONS.bench.u;
    this.v = STATIONS.bench.v;
    this.station = null;
    this.path = [];
    this.timer = 0;
    this.carInService = false;
  }

  get present() { return !!this.char; }

  /** Cria/remove conforme a distância do jogador e anima o trabalho. */
  update(dt, focus, site) {
    this.siteY = site?.root?.position.y || 0;   // relevo: cota do terreno da oficina (no mapa plano, 0)
    this.frame = site?.frame ?? PIRAPORA_FRAME;
    const p = this.frame.worldPoint(0, -20), d = Math.hypot(focus.x - p.x, focus.z - p.z);
    if (!site || d > DESPAWN) return void this.dispose();
    if (!this.char && d < SPAWN && characterLibrary.ready) this.#spawn();
    if (!this.char) return;
    if (this.path.length) return this.#walk(dt);
    if ((this.timer -= dt) <= 0) this.#next();
  }

  /** Um carro subiu no elevador (true) ou saiu (false): o mecânico vai até ele ou volta ao serviço. */
  setCar(inService) {
    if (this.carInService === inService) return;
    this.carInService = inService;
    if (this.char) this.#goTo(inService ? 'car' : 'bench');
  }

  #spawn() {
    const look = Appearance.random(UNIFORM);
    const c = new Character(look);
    const top = (look.body === 'male' ? 1.81 : 1.767) - 0.04;
    const capMat = new MeshStandardMaterial({ color: 0x1f3b73, roughness: 0.7 });
    const cap = new Mesh(new CylinderGeometry(0.1, 0.118, 0.085, 16), capMat);
    const visor = new Mesh(new BoxGeometry(0.19, 0.012, 0.11), capMat);
    visor.position.set(0, -0.035, 0.13);
    cap.add(visor);
    c.attach('Head', cap, new Vector3(0, top, -0.005));
    // flanela vermelha no bolso de trás
    const rag = new Mesh(new BoxGeometry(0.12, 0.2, 0.02), new MeshStandardMaterial({ color: 0xb3161c, roughness: 0.9 }));
    c.attach('pelvis', rag, new Vector3(-0.1, 0.92, -0.14));
    c.setLayer(RENDER_LAYERS.VEHICLE);
    c.lookAtViewer = true;
    this.char = c;
    this.owned = [capMat, cap.geometry, visor.geometry, rag.geometry, rag.material];
    const s = STATIONS[this.carInService ? 'car' : 'bench'];
    this.u = s.u, this.v = s.v;
    this.#place();
    this.#arrive(this.carInService ? 'car' : 'bench');
  }

  #place(speed = 0, face = null) {
    const p = this.frame.worldPoint(this.u, this.v);
    const h = face ? this.frame.heading(face[0], face[1]) : this.heading ?? 0;
    this.heading = h;
    const y = (this.siteY || 0) + WORKSHOP_FLOOR_Y;
    if (!this.char.root.parent) this.char.standIn(this.scene, p.x, p.z, h, y);
    else this.char.moveTo(p.x, p.z, h, speed, y);
  }

  #next() {
    if (this.carInService) {
      // ao lado do carro: alterna entre mexer nele e conversar com o cliente
      const clip = Math.random() < 0.7 ? 'interact' : 'talk';
      this.char.setPose(clip, { start: Math.random() });
      this.timer = 4 + Math.random() * 4;
      return;
    }
    const options = Object.keys(STATIONS).filter(k => k !== 'car' && k !== this.station);
    this.#goTo(options[Math.floor(Math.random() * options.length)]);
  }

  #goTo(name) {
    const to = STATIONS[name], from = STATIONS[this.station] || STATIONS.bench;
    this.target = name;
    const path = [HUBS[from.hub]];
    if (from.hub !== to.hub) path.push(HUBS.front, HUBS[to.hub]);
    path.push(to);
    this.path = path.map(p => ({ u: p.u, v: p.v }));
    this.char.setPose(null);
  }

  #walk(dt) {
    const t = this.path[0], du = t.u - this.u, dv = t.v - this.v, d = Math.hypot(du, dv);
    if (d < 0.12) {
      this.path.shift();
      if (!this.path.length) this.#arrive(this.target);
      return;
    }
    const step = Math.min(d, WALK * dt);
    this.u += du / d * step, this.v += dv / d * step;
    this.#place(WALK, [du, dv]);
  }

  #arrive(name) {
    const s = STATIONS[name];
    this.station = name;
    this.u = s.u, this.v = s.v;
    this.#place(0, s.face);
    this.char.setPose(s.clip, { start: 0 });
    this.timer = s.time[0] + Math.random() * (s.time[1] - s.time[0]);
  }

  dispose() {
    if (!this.char) return;
    this.char.dispose();
    for (const o of this.owned) o.dispose();
    this.char = null;
    this.path = [];
    this.station = null;
  }
}
