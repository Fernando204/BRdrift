import { Group, Mesh, Vector3, CylinderGeometry, TorusGeometry, BoxGeometry, MeshStandardMaterial } from 'three';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { characterLibrary } from '../../characters/CharacterLibrary.js';
import { angleDiff } from '../../utils/MathUtils.js';
import { finish } from '../../core/streaming/Pacer.js';
import { interiorFloorAt, mulberry32 } from './ClubLayout.js';
import { collideInterior } from './ClubInterior.js';
import {
  NPC_RADIUS, findPath, danceSlots, BAR_SPOTS, TABLE_SPOTS, VIP_SEATS, GUTO_SEATS, GUTO_BOOTH, BARTENDER_STATIONS,
  RESTROOM_SPOTS, VIP_RAIL_SPOTS, DJ_SPOT, DJ_ROUTE, CLUB_ENTRY, crowdSize,
} from './ClubNavigation.js';

/**
 * Gente na boate (só à noite): o Guto no camarote do VIP com a cerveja e três acompanhantes, o DJ na
 * cabine, o bartender atrás do balcão, gente dançando na pista (sozinha ou em rodinhas) e gente
 * circulando entre o bar, as mesas, a pista, o VIP e os banheiros.
 *
 * Cada pessoa é um Character (o CharacterManager cuida de LOD e frequência da animação); aqui ficam
 * só as decisões (o que fazer, para onde ir) e o movimento: caminho pelo grafo de ClubNavigation,
 * desvio dos outros (e do jogador) e colisão com paredes e móveis. Ninguém atravessa ninguém: quem
 * anda desvia e, se mesmo assim encostar, os dois são separados.
 *
 * Desempenho: as decisões rodam só com o jogador dentro (a boate parada não gasta nada); os modelos e
 * clipes são compartilhados (cópias leves); o interior não tem luzes com sombra.
 */
const WALK = [1.05, 1.35];          // m/s (cada pessoa tem o seu passo)
const ARRIVE = 0.22;                // m: chegou no ponto do caminho
const SEPARATION = 0.62;            // m: distância mínima entre duas pessoas
const BEAT_RATE = 126 / 120;        // os clipes assados são de 120 BPM; a pista pulsa a ~126
const DANCES = ['dance', 'danceMirror', 'danceBounce', 'danceSway', 'danceHandsUp'];
const ACTIVITIES = [['bar', 0.28], ['table', 0.18], ['dance', 0.3], ['vip', 0.1], ['rail', 0.06], ['restroom', 0.08]];
const EVENING_COLORS = [0x111114, 0x7a0f26, 0x1d2f5c, 0xd4af37, 0xf2f2f0, 0x5b2a86, 0xb01522, 0x0e5a4a];
/**
 * Altura do Guto no jogo (m). O arquivo do modelo veio em escala reduzida (~1,12 m): ele é aumentado
 * por igual (mesma escala nos três eixos), então rosto, roupas e proporções ficam exatamente como no original.
 */
export const GUTO_HEIGHT = 1.76;


export class ClubCrowd {
  constructor(scene, { quality = 'medium', seed = null } = {}) {
    this.scene = scene;
    this.quality = quality;
    this.seed = seed;
    this.random = Math.random;
    this.authoritative = true;
    this.agents = [];
    this.isOpen = false;
    this.leaving = false;
    this.time = 0;
    this.slots = groupSlots(danceSlots());
    this.taken = new Map();        // lugar -> pessoa (vagas de dança, balcão, mesas, sofás...)
    this.props = this.#props();
    this.spawnQueue = [];
    this.spawnTimer = 0;
  }

  get count() { return this.agents.length; }
  get active() { return this.agents.length > 0 || this.spawnQueue.length > 0; }

  setSeed(seed) {
    if (this.seed === seed) return;
    this.seed = seed;
    this.dispose(false);
  }

  setAuthority(authoritative) {
    this.authoritative = authoritative;
  }

  snapshot() {
    return this.agents.map(a => {
      const action = a.char.pose && a.char.animator?.actions[a.char.pose];
      const duration = action?.getClip().duration || 1;
      return {
        id: a.id,
        x: a.char.root.position.x, y: a.char.root.position.y, z: a.char.root.position.z,
        h: a.char.yaw, speed: a.char.speed, pose: a.char.pose, rate: a.char.poseRate ?? 1,
        phase: action ? ((action.time / duration) % 1) : 0, prop: !!a.prop?.visible,
      };
    });
  }

  applySnapshot(agents) {
    if (!Array.isArray(agents)) return false;
    const ids = new Set(agents.map(state => state.id));
    if (agents.some(state => !this.agents.some(a => a.id === state.id))) return false;
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (ids.has(a.id)) continue;
      this.#release(a);
      a.char.dispose();
      this.agents.splice(i, 1);
    }
    for (const state of agents) {
      const a = this.agents.find(agent => agent.id === state.id), c = a.char;
      a.remoteState = state;
      if (c.pose !== state.pose) c.setPose(state.pose, { rate: state.rate });
      else if (state.pose) c.poseRate = state.rate;
      const action = state.pose && c.animator?.actions[state.pose];
      if (action) action.time = state.phase * action.getClip().duration;
      if (a.prop) a.prop.visible = !!state.prop;
      a.task = { kind: 'remote' };
    }
    return true;
  }

  #rand() { return this.random(); }
  #pick(list) { return list[Math.floor(this.#rand() * list.length)]; }
  #between([a, b]) { return a + this.#rand() * (b - a); }

  // ------------------------------------------------------------------ abrir e fechar
  /**
   * Abre a noite: cria a equipe, o camarote do Guto e os frequentadores. Com seed compartilhada,
   * a população online é fixa entre clientes e independente da qualidade gráfica.
   * arriving: o jogador está dentro (todo mundo entra pela porta, aos poucos); senão já estão nos lugares.
   */
  open(options) {
    finish(this.openSteps(options));
  }

  /** O mesmo em etapas (Pacer), uma pessoa por vez. Fechar ou esvaziar a boate no meio interrompe a criação. */
  *openSteps({ hour = null, arriving = false } = {}) {
    if (this.isOpen && !this.leaving) return;
    this.dispose(false);
    this.random = this.seed === null ? Math.random : mulberry32(this.seed);
    this.nextAgentId = 0;
    this.isOpen = true;
    this.leaving = false;
    characterLibrary.ensureExtraClips();
    const plan = [['dj'], ['bartender'], ['guto'], ['host', 0], ['host', 1], ['host', 2]];
    const n = this.seed === null ? crowdSize(hour, this.quality) : crowdSize(null, 'high');
    const dancers = Math.round(n * 0.55);
    for (let i = 0; i < n; i++) plan.push([i < dancers ? 'dancer' : 'patron']);
    if (arriving) {
      this.spawnQueue = plan;
      this.spawnTimer = 0;
    } else {
      const opening = this.opening = {};
      for (const [role, k] of plan) {
        yield 'boate: pessoa';
        if (this.opening !== opening) return;
        this.#spawn(role, k, false);
      }
    }
  }

  /** Fecha: quem está dentro vai embora pela porta (immediate: somem na hora, jogador fora). */
  close(immediate = false) {
    this.isOpen = false;
    this.spawnQueue = [];
    if (immediate) return void this.dispose(false);
    this.leaving = true;
    if (!this.authoritative) return;
    for (const a of this.agents) this.#leave(a);
  }

  /** Objetos 3D de todos (para compilar os shaders antes de aparecerem). */
  roots() {
    return this.agents.map(a => a.char.root);
  }

  /** Corpos com modelo próprio que esta noite usa (o Guto): carregados antes de abrir. */
  static preload() {
    return characterLibrary.loadBody('guto').catch(() => null);
  }

  // ------------------------------------------------------------------ criação
  #spawn(role, k, arriving) {
    const a = {
      id: this.nextAgentId++, role, index: k, char: null, x: CLUB_ENTRY.x + (this.#rand() - 0.5) * 0.8, z: CLUB_ENTRY.z, y: 0, h: 0,
      speed: 0, walk: this.#between(WALK), path: null, onArrive: null, task: null, timer: 0, stuck: 0, spot: null,
      seated: null, leaving: false, wait: 0,
    };
    a.char = new Character(this.#look(role, k));   // Guto sem o modelo carregado: o Character usa o corpo masculino
    a.char.lookLimit = 1.3;
    this.#dress(a);
    this.agents.push(a);
    if (arriving) {
      a.y = interiorFloorAt(a.x, a.z);
      a.char.standIn(this.scene, a.x, a.z, 0, a.y);
    }
    this.#start(a, arriving);
    return a;
  }

  #look(role, k = 0) {
    if (role === 'guto') {
      const model = characterLibrary.has('guto') ? characterLibrary.bodies.guto.height : GUTO_HEIGHT;
      return { ...Appearance.random({ body: 'male' }, this.random), body: 'guto', scale: GUTO_HEIGHT / model, walkStyle: 'normal' };
    }
    if (role === 'host') {
      const dress = [[0x7a0f26, 0xb01522], [0x111114, 0x1d2f5c], [0xd4af37, 0xf2f2f0]][k % 3][this.#rand() < 0.5 ? 0 : 1];   // cada uma de uma cor
      return Appearance.random({ body: 'female', shirt: dress, pants: dress, shoes: 0x111111, shorts: false, longSleeves: false, walkStyle: 'formal' }, this.random);
    }
    if (role === 'dj') return Appearance.random({ body: 'male', shirt: 0x15151a, pants: 0x1d2433, shoes: 0xf2f2f0, longSleeves: false, shorts: false }, this.random);
    // bartender: camisa branca de manga comprida e calça preta (visível no balcão escuro)
    if (role === 'bartender') return Appearance.random({ body: this.#rand() < 0.5 ? 'male' : 'female', shirt: 0xe9e6df, pants: 0x141416, shoes: 0x101012, longSleeves: true, shorts: false }, this.random);
    const look = Appearance.random({ shorts: this.#rand() < 0.08 }, this.random);
    if (this.#rand() < 0.45) look.shirt = this.#pick(EVENING_COLORS);
    return look;
  }

  /** Acessórios: cerveja do Guto, fones do DJ, coqueteleira do bartender. */
  #dress(a) {
    const P = this.props, c = a.char;
    if (a.role === 'guto') {
      const bottle = new Group();
      bottle.add(new Mesh(P.bottleBody, P.amber), new Mesh(P.bottleNeck, P.amber), new Mesh(P.label, P.labelMat), new Mesh(P.cap, P.metal));
      // long neck na mão direita fechada (o gargalo para o lado do polegar), em tamanho real
      for (const o of bottle.children) o.position.y -= 0.04;   // segura pelo corpo da garrafa, não pela base
      c.holdInHand('r', bottle, { along: 0.07, palm: 0.035 });
      a.prop = bottle;
    } else if (a.role === 'dj') {
      const phones = new Group(), band = new Mesh(P.band, P.black);
      band.rotation.z = Math.PI / 2;
      band.rotation.y = Math.PI / 2;
      phones.add(band);
      for (const s of [-1, 1]) {
        const cup = new Mesh(P.cup, P.black);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(s * 0.095, -0.09, 0);
        phones.add(cup);
      }
      const top = (a.char.look.body === 'female' ? 1.767 : 1.81) - 0.05;
      c.attach('Head', phones, new Vector3(0, top - 0.03, -0.01));
    } else if (a.role === 'bartender') {
      const shaker = new Mesh(P.shaker, P.metal);
      shaker.visible = false;
      c.holdInHand('r', shaker, { along: 0.07, palm: 0.04 });
      a.prop = shaker;
    }
  }

  #props() {
    const std = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.4, ...extra });
    const neck = new CylinderGeometry(0.012, 0.03, 0.09, 12).translate(0, 0.145, 0);
    return {
      bottleBody: new CylinderGeometry(0.031, 0.031, 0.15, 14).translate(0, 0.025, 0),
      bottleNeck: neck,
      label: new CylinderGeometry(0.0315, 0.0315, 0.06, 14, 1, true).translate(0, 0.03, 0),
      cap: new CylinderGeometry(0.014, 0.014, 0.012, 10).translate(0, 0.195, 0),
      amber: std(0x5a2a08, { roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.92 }),
      labelMat: std(0xd8c27a, { roughness: 0.6 }),
      metal: std(0xc9ced4, { roughness: 0.25, metalness: 0.9 }),
      black: std(0x16161a, { roughness: 0.5 }),
      band: new TorusGeometry(0.1, 0.012, 6, 18, Math.PI),
      cup: new CylinderGeometry(0.042, 0.042, 0.03, 14),
      shaker: new CylinderGeometry(0.036, 0.03, 0.18, 14),
      box: new BoxGeometry(1, 1, 1),
    };
  }

  // ------------------------------------------------------------------ papéis
  /** Primeira coisa que cada um faz (andando desde a porta ou já no lugar). */
  #start(a, arriving) {
    switch (a.role) {
      case 'dj': return this.#goTo(a, arriving, DJ_SPOT.x, DJ_SPOT.z, DJ_SPOT.h, () => this.#djLoop(a), DJ_ROUTE);
      case 'bartender': return this.#bartender(a, arriving);
      case 'guto': return this.#sitGroup(a, GUTO_SEATS.guto, arriving, 'sitBeer');
      case 'host': return this.#sitGroup(a, GUTO_SEATS.hosts[a.index], arriving, a.index === 2 ? 'sitTalk' : this.#pick(['sitTalk', 'sit']));
      case 'dancer': return this.#danceActivity(a, arriving, true);
      default: return this.#nextActivity(a, arriving);
    }
  }

  #djLoop(a) {
    a.char.setPose('djMix', { rate: BEAT_RATE, start: 0 });
    a.char.lookAtViewer = false;
    a.task = { kind: 'dj' };
  }

  // Guto e acompanhantes: sentados no camarote do meio
  #sitGroup(a, seat, arriving, clip) {
    const sitNow = () => {
      a.char.sitAt(this.scene, seat.x, seat.y, seat.z, seat.h, clip, { start: this.#rand() });
      a.seated = seat;
      a.x = seat.x, a.z = seat.z;
      a.task = { kind: 'vipGroup', clip, timer: this.#between([8, 16]) };
      if (a.role === 'host') {
        a.char.lookAtViewer = false;
        a.char.lookLimit = 1.75;
      }
    };
    if (!arriving) return sitNow();
    const stand = a.role === 'guto' ? [-12.95, seat.z] : a.index === 2 ? [seat.x + 0.45, seat.z] : [-12.95, seat.z];
    const approach = [-12.1, seat.z + (seat.z < GUTO_SEATS.guto.z ? -1.45 : 1.45)];
    this.#walk(a, approach[0], approach[1], () => this.#walk(a, stand[0], stand[1], () => this.#sitDown(a, seat, clip, sitNow), true), false);
  }

  /** Senta com o clipe de sentar, deslizando até o assento; depois chama `done`. */
  #sitDown(a, seat, clip, done) {
    const c = a.char, from = c.root.position.clone(), to = c.seatedRoot(seat.x, seat.y, seat.z, seat.h);
    a.h = seat.h;
    c.yaw = c.targetYaw = seat.h;
    c.setPose('sitEnter');
    a.task = { kind: 'transition', t: 0, dur: 1.0, from, to, done };
  }

  /** Levanta (clipe de levantar) até o ponto em pé e chama `done`. */
  #standUp(a, x, z, done) {
    const c = a.char, from = c.root.position.clone(), y = interiorFloorAt(x, z), to = new Vector3(x, y, z);
    c.sitting = null;
    c.setPose('sitExit');
    a.seated = null;
    a.task = {
      kind: 'transition', t: 0, dur: 0.85, from, to, done: () => {
        a.x = x, a.z = z, a.y = y;
        c.standUp(this.scene, x, z, a.h, y);
        done();
      },
    };
  }

  // bartender: entre as estações do balcão (atendendo quem está no bar) e a bancada do fundo
  #bartender(a, arriving) {
    if (!arriving) {
      const s = this.#pick(BARTENDER_STATIONS.filter(s => s.counter));
      a.x = s.x, a.z = s.z, a.h = s.h;
      a.char.standIn(this.scene, s.x, s.z, s.h, 0);
      return this.#bartendWork(a, s);
    }
    this.#goTo(a, true, BARTENDER_STATIONS[2].x, BARTENDER_STATIONS[2].z, BARTENDER_STATIONS[2].h, () => this.#bartendWork(a, BARTENDER_STATIONS[2]));
  }

  #bartendWork(a, station) {
    a.spot = station;
    let clip, time;
    if (!station.counter) clip = 'pickUp', time = 1.65;
    else {
      const serving = this.#barCustomerNear(station.z);
      const options = serving ? [['interact', 2], ['bartendShake', 4.5], ['talk', 4]] : [['bartendWipe', 5], ['bartendShake', 4], ['interact', 2]];
      [clip, time] = this.#pick(options);
      time *= 0.8 + this.#rand() * 0.5;
    }
    a.char.setPose(clip, { start: 0 });
    if (a.prop) a.prop.visible = clip === 'bartendShake';
    a.task = {
      kind: 'work', timer: time, done: () => {
        a.char.setPose(null);
        if (a.prop) a.prop.visible = false;
        // o próximo: um cliente no balcão (vai até ele), a bancada do fundo ou outra estação
        const customer = this.#barCustomerNear(null);
        let next;
        if (customer && this.#rand() < 0.6) next = BARTENDER_STATIONS.filter(s => s.counter).sort((p, q) => Math.abs(p.z - customer.z) - Math.abs(q.z - customer.z))[0];
        else next = this.#pick(BARTENDER_STATIONS.filter(s => s !== station && (s.counter || station.counter)));
        this.#goTo(a, true, next.x, next.z, next.h, () => this.#bartendWork(a, next), null, true);
      },
    };
  }

  /** Alguém em pé no balcão (perto de z, ou qualquer um com z null)? */
  #barCustomerNear(z) {
    let best = null;
    for (const [spot, who] of this.taken) {
      if (!BAR_SPOTS.includes(spot) || who.task?.kind !== 'bar') continue;
      if (z === null) return spot;
      if (Math.abs(spot.z - z) < 0.9) best = spot;
    }
    return best;
  }

  // ------------------------------------------------------------------ frequentadores
  #nextActivity(a, arriving = true) {
    if (!this.isOpen || a.leaving) return this.#leave(a);
    let total = 0;
    const weights = ACTIVITIES.map(([k, w]) => [k, a.last === k ? w * 0.3 : w]);
    for (const [, w] of weights) total += w;
    let r = this.#rand() * total;
    for (const [kind, w] of weights) {
      if ((r -= w) > 0) continue;
      a.last = kind;
      if (this.#try(a, kind, arriving)) return;
      break;
    }
    for (const kind of ['bar', 'dance', 'table', 'rail']) if (this.#try(a, kind, arriving)) return;
    // tudo ocupado: dá uma volta e tenta de novo
    a.char.setPose(null);
    a.task = { kind: 'wait', timer: this.#between([3, 6]), done: () => this.#nextActivity(a) };
  }

  #try(a, kind, arriving) {
    switch (kind) {
      case 'dance': return this.#danceActivity(a, arriving, false);
      case 'bar': return this.#standActivity(a, BAR_SPOTS, arriving, 'bar', [10, 24], () => this.#pick(['talk', null, 'interact']));
      case 'table': return this.#standActivity(a, TABLE_SPOTS.flat(), arriving, 'table', [12, 28], () => 'talk');
      case 'rail': return this.#standActivity(a, VIP_RAIL_SPOTS, arriving, 'rail', [8, 18], () => this.#pick([null, 'talk']));
      case 'restroom': return arriving ? this.#standActivity(a, RESTROOM_SPOTS, true, 'restroom', [6, 12], () => null) : false;
      case 'vip': return this.#vipSeat(a, arriving);
      default: return false;
    }
  }

  /** Reserva um lugar livre da lista (o mais perto de quem já está por perto, para formar rodinhas). */
  #reserve(a, list, prefer = null) {
    const free = list.filter(s => !this.taken.has(s));
    if (!free.length) return null;
    const spot = prefer ? prefer(free) : this.#pick(free);
    this.taken.set(spot, a);
    a.spot = spot;
    return spot;
  }

  #release(a) {
    if (a.spot && this.taken.get(a.spot) === a) this.taken.delete(a.spot);
    a.spot = null;
  }

  #standActivity(a, list, arriving, kind, duration, clipFn) {
    // nas mesas, prefere uma mesa onde já há alguém (conversa em grupo)
    const prefer = kind === 'table' ? free => free.find(s => [...this.taken.keys()].some(t => t.table === s.table)) || this.#pick(free) : null;
    const spot = this.#reserve(a, list, prefer);
    if (!spot) return false;
    const begin = () => {
      const clip = clipFn();
      a.char.setPose(clip, { start: this.#rand(), rate: 0.9 + this.#rand() * 0.2 });
      a.task = { kind, timer: this.#between(duration), done: () => { this.#release(a); this.#nextActivity(a); } };
      if (kind === 'table') a.char.lookTarget = TABLE_CENTERS[spot.table];
    };
    this.#goTo(a, arriving, spot.x, spot.z, spot.h, begin);
    return true;
  }

  /** Dançar numa vaga livre da pista (perto de quem já dança, às vezes: grupinhos). */
  #danceActivity(a, arriving, dedicated) {
    const prefer = free => {
      const busy = this.slots.filter(s => this.taken.has(s)).map(s => s.group);
      const near = free.filter(s => busy.includes(s.group));
      return near.length && this.#rand() < 0.6 ? this.#pick(near) : this.#pick(free);
    };
    const slot = this.#reserve(a, this.slots, prefer);
    if (!slot) return false;
    const begin = () => {
      a.char.lookAtViewer = this.#rand() < 0.3;
      a.rounds = dedicated ? 99 : 2 + Math.floor(this.#rand() * 4);
      this.#danceRound(a, slot);
    };
    this.#goTo(a, arriving, slot.x, slot.z, slot.h, begin);
    return true;
  }

  #danceRound(a, slot) {
    // vira para o grupo (ou para o DJ) e dança um clipe por um tempo; depois uma pausa curta
    const face = this.#danceFacing(slot);
    a.h = face;
    a.char.moveTo(a.x, a.z, face, 0, a.y);
    const clip = this.#pick(DANCES.filter(d => d !== a.dance));
    a.dance = clip;
    a.char.setPose(clip, { rate: BEAT_RATE * (0.9 + this.#rand() * 0.2), start: this.#rand() });
    a.task = {
      kind: 'dance', timer: this.#between([8, 18]), done: () => {
        if (--a.rounds <= 0 && !this.leaving) {
          this.#release(a);
          a.role = 'patron';
          return this.#nextActivity(a);
        }
        a.char.setPose(this.#rand() < 0.5 ? 'talk' : null, { start: this.#rand() });
        a.task = { kind: 'pause', timer: this.#between([2, 5]), done: () => this.#danceRound(a, slot) };
      },
    };
  }

  /** Para onde a pessoa dança: o centro da rodinha (quem está no mesmo grupo) ou o palco. */
  #danceFacing(slot) {
    let x = 0, z = 0, n = 0;
    for (const s of this.slots) if (s.group === slot.group && s !== slot && this.taken.has(s)) x += s.x, z += s.z, n++;
    if (n) return Math.atan2(x / n - slot.x, z / n - slot.z);
    return Math.atan2(0 - slot.x, 9 - slot.z) + (this.#rand() - 0.5) * 0.6;
  }

  #vipSeat(a, arriving) {
    const list = VIP_SEATS.filter(s => s.booth !== GUTO_BOOTH);
    const prefer = free => free.find(s => [...this.taken.keys()].some(t => t.booth === s.booth && t !== s)) || this.#pick(free);
    const seat = this.#reserve(a, list, prefer);
    if (!seat) return false;
    const sitNow = () => {
      a.char.sitAt(this.scene, seat.seat.x, seat.seat.y, seat.seat.z, seat.h, this.#pick(['sitTalk', 'sit']), { start: this.#rand() });
      a.seated = seat.seat;
      a.task = {
        kind: 'vip', timer: this.#between([15, 32]), done: () => this.#standUp(a, seat.stand[0], seat.stand[1], () => {
          this.#walk(a, seat.approach[0], seat.approach[1], () => { this.#release(a); this.#nextActivity(a); });
        }),
      };
    };
    if (!arriving) {
      a.h = seat.h;
      return sitNow(), true;
    }
    this.#walk(a, seat.approach[0], seat.approach[1], () => this.#walk(a, seat.stand[0], seat.stand[1], () =>
      this.#sitDown(a, { ...seat.seat, h: seat.h }, 'sitTalk', sitNow), true));
    return true;
  }

  // ------------------------------------------------------------------ indo embora
  #leave(a) {
    a.leaving = true;
    const go = () => {
      this.#release(a);
      a.char.setPose(null);
      if (a.prop && a.role === 'bartender') a.prop.visible = false;
      const route = a.role === 'dj' ? [...DJ_ROUTE].reverse().slice(1) : null;
      const path = route ? route.concat(findPath(route[route.length - 1][0], route[route.length - 1][1], CLUB_ENTRY.x, CLUB_ENTRY.z)) : null;
      this.#walk(a, CLUB_ENTRY.x, CLUB_ENTRY.z, () => { a.gone = true; }, false, path);
      a.leaveDeadline = 90;          // emperrou de vez: some assim mesmo
    };
    if (a.seated) {
      const s = a.seated, stand = a.role === 'guto' || a.role === 'host' ? [-12.95, s.z] : VIP_SEATS.find(v => v.seat === s)?.stand || [-12.95, s.z];
      if (a.role === 'host' && a.index === 2) stand[0] = s.x + 0.45, stand[1] = s.z;
      this.#standUp(a, stand[0], stand[1], go);
    } else if (a.task?.kind === 'transition') {
      const done = a.task.done;
      a.task.done = () => { done(); this.#leave(a); };
    } else go();
  }

  // ------------------------------------------------------------------ movimento
  /** Vai até (x, z) e vira para h; já está lá se não estiver chegando (põe direto). */
  #goTo(a, arriving, x, z, h, done, route = null, direct = false) {
    if (!arriving) {
      a.x = x, a.z = z, a.h = h, a.y = interiorFloorAt(x, z);
      a.char.standIn(this.scene, x, z, h, a.y);
      return done();
    }
    this.#walk(a, x, z, () => {
      a.x = x, a.z = z, a.h = h;     // encaixa no lugar (a colisão pode ter deixado a poucos centímetros)
      a.char.moveTo(a.x, a.z, h, 0, a.y);
      a.task = { kind: 'turn', timer: 0.35, done };
    }, direct, route);
  }

  /** Anda até (x, z): `path` é uma rota fixa (a do DJ), alcançada pelo grafo a partir de onde a pessoa está. */
  #walk(a, x, z, done, direct = false, path = null) {
    a.char.setPose(null);
    a.char.lookTarget = null;
    if (path?.length) a.path = findPath(a.x, a.z, path[0][0], path[0][1]).concat(path.slice(1).map(p => [...p]));
    else a.path = direct ? [[x, z]] : findPath(a.x, a.z, x, z);
    a.onArrive = done;
    a.task = { kind: 'walk' };
    a.stuck = 0;
  }

  update(dt, player) {
    if (!this.authoritative) {
      for (const a of this.agents) {
        const state = a.remoteState;
        if (!state) continue;
        const k = Math.min(1, dt * 12);
        a.x += (state.x - a.x) * k, a.y += (state.y - a.y) * k, a.z += (state.z - a.z) * k;
        a.h += angleDiff(state.h, a.h) * k;
        a.speed = state.speed;
        a.char.setNetState(a.x, a.y, a.z, a.h, a.speed, false);
      }
      return;
    }
    this.time += dt;
    if (this.spawnQueue.length && (this.spawnTimer -= dt) <= 0) {
      const [role, k] = this.spawnQueue.shift();
      this.#spawn(role, k, true);
      this.spawnTimer = role === 'patron' || role === 'dancer' ? 0.9 + this.#rand() * 1.4 : 0.6;
    }
    for (const a of this.agents) {
      this.#think(a, dt);
      if (a.leaving && (a.leaveDeadline -= dt) <= 0) a.gone = true;
    }
    for (const a of this.agents) if (a.task?.kind === 'walk') this.#move(a, dt, player);
    this.#separate(player);
    for (const a of this.agents) {
      if (a.task?.kind === 'walk') a.char.moveTo(a.x, a.z, a.h, a.speed, a.y);
      if (a.role === 'host' && !a.leaving) a.char.lookTarget = this.#gutoHead();
    }
    // quem chegou na porta indo embora some
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (!a.gone) continue;
      this.#release(a);
      a.char.dispose();
      this.agents.splice(i, 1);
    }
    if (this.leaving && !this.agents.length) this.leaving = false;
  }

  #gutoHead() {
    const g = this.agents.find(b => b.role === 'guto');
    return g ? (this.gutoLook ||= { x: 0, z: 0 }, this.gutoLook.x = g.x, this.gutoLook.z = g.z, this.gutoLook) : null;
  }

  #think(a, dt) {
    const t = a.task;
    if (!t) return;
    if (t.kind === 'transition') {
      t.t += dt;
      const k = Math.min(1, t.t / t.dur), e = k * k * (3 - 2 * k);
      a.char.root.position.lerpVectors(t.from, t.to, e);
      if (k >= 1) { a.task = null; t.done(); }
      return;
    }
    if (t.kind === 'vipGroup') {
      // Guto alterna entre beber e conversar; as acompanhantes entre conversar e ouvir
      if ((t.timer -= dt) <= 0) {
        const clips = a.role === 'guto' ? ['sitBeer', 'sitTalkBeer'] : ['sitTalk', 'sit', 'sitTalk'];
        t.clip = clips.find(c => c !== t.clip) || clips[0];
        if (a.role === 'host' && a.index === 2) t.clip = 'sitTalk';
        a.char.setPose(t.clip, { start: 0 });
        t.timer = this.#between(a.role === 'guto' ? [9, 15] : [6, 14]);
      }
      if (a.role === 'guto') {   // olha para quem está falando com ele
        a.lookIn = (a.lookIn ?? 0) - dt;
        if (a.lookIn <= 0) {
          a.lookIn = this.#between([2.5, 6]);
          const hosts = this.agents.filter(b => b.role === 'host' && b.seated);
          a.char.lookTarget = hosts.length && this.#rand() < 0.75 ? this.#pick(hosts) : null;
          a.char.lookAtViewer = !a.char.lookTarget;
          a.char.lookLimit = 1.6;
        }
      }
      return;
    }
    if (t.timer !== undefined && (t.timer -= dt) <= 0 && t.done) {
      const done = t.done;
      a.task = null;
      done();
    }
  }

  #move(a, dt, player) {
    const target = a.path[0];
    if (!target) return this.#arrive(a);
    let dx = target[0] - a.x, dz = target[1] - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < ARRIVE) {
      a.path.shift();
      if (!a.path.length) return this.#arrive(a);
      return;
    }
    dx /= dist, dz /= dist;
    // desvio: empurrão lateral de quem está à frente (gente parada, outros andando e o jogador)
    let sx = 0, sz = 0;
    const avoid = (ox, oz, weight) => {
      const rx = a.x - ox, rz = a.z - oz, d = Math.hypot(rx, rz);
      if (d > 1.3 || d < 1e-4) return;
      const ahead = -(rx * dx + rz * dz) / d;           // > 0: o outro está na frente
      if (ahead < -0.2) return;
      const push = (1.3 - d) / 1.3 * weight;
      let lx = -dz, lz = dx;                             // lado esquerdo do caminho
      if (lx * rx + lz * rz < 0) lx = -lx, lz = -lz;     // desvia para o lado de onde a pessoa já está
      sx += lx * push * (0.6 + ahead) + rx / d * push * 0.4;
      sz += lz * push * (0.6 + ahead) + rz / d * push * 0.4;
    };
    for (const b of this.agents) if (b !== a && !b.seated && !b.gone) avoid(b.x, b.z, b.task?.kind === 'walk' ? 0.7 : 1);
    if (player) avoid(player.x, player.z, 1.2);
    let mx = dx + sx * 1.4, mz = dz + sz * 1.4;
    const m = Math.hypot(mx, mz) || 1;
    mx /= m, mz /= m;
    const step = Math.min(a.walk * dt, dist);
    const px = a.x, pz = a.z;
    a.x += mx * step, a.z += mz * step;
    const body = this.tmpBody || (this.tmpBody = { x: 0, z: 0, y: 0 });
    body.x = a.x, body.z = a.z, body.y = a.y;
    collideInterior(body, NPC_RADIUS);
    a.x = body.x, a.z = body.z;
    const floor = interiorFloorAt(a.x, a.z);
    a.y += (floor - a.y) * Math.min(1, dt * 12);
    const moved = Math.hypot(a.x - px, a.z - pz);
    a.speed = moved / Math.max(dt, 1e-4);
    if (moved > 1e-3) a.h = Math.atan2(a.x - px, a.z - pz);
    // emperrou (alguém parado no caminho): tenta de novo pelo grafo; depois de muito tempo, segue em frente
    a.stuck = moved < a.walk * dt * 0.25 ? a.stuck + dt : Math.max(0, a.stuck - dt);
    if (a.stuck > 1.6) {
      a.stuck = 0;
      const last = a.path[a.path.length - 1];
      a.path = findPath(a.x, a.z, last[0], last[1]);
      a.wait = (a.wait || 0) + 1;
      if (a.wait > 4) a.x = target[0], a.z = target[1], a.wait = 0;
    }
  }

  #arrive(a) {
    a.speed = 0;
    a.wait = 0;
    const done = a.onArrive;
    a.onArrive = null;
    a.task = null;
    a.char.moveTo(a.x, a.z, a.h, 0, a.y);
    done?.();
  }

  /** Ninguém sobreposto: quem anda cede para quem está parado; o jogador não é empurrado aqui. */
  #separate(player) {
    const list = this.agents;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.seated || a.task?.kind === 'transition') continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.seated || b.task?.kind === 'transition') continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d >= SEPARATION || d < 1e-5) continue;
        const pen = SEPARATION - d, aw = a.task?.kind === 'walk', bw = b.task?.kind === 'walk';
        const ka = aw && !bw ? 1 : !aw && bw ? 0 : 0.5;
        if (!aw && !bw) continue;   // dois parados (vagas já são espaçadas)
        a.x -= dx / d * pen * ka, a.z -= dz / d * pen * ka;
        b.x += dx / d * pen * (1 - ka), b.z += dz / d * pen * (1 - ka);
      }
      if (player && a.task?.kind === 'walk') {
        const dx = a.x - player.x, dz = a.z - player.z, d = Math.hypot(dx, dz), min = SEPARATION;
        if (d < min && d > 1e-5) a.x += dx / d * (min - d), a.z += dz / d * (min - d);
      }
    }
  }

  // ------------------------------------------------------------------ jogador × NPCs
  /** Obstáculos redondos (para o controle a pé do jogador): cada pessoa da boate. */
  forEachCircle(x, z, fn) {
    for (const a of this.agents) {
      if (Math.abs(a.x - x) > 2 || Math.abs(a.z - z) > 2) continue;
      const c = a.circle || (a.circle = [0, 0, 0.3]);
      c[0] = a.seated ? a.seated.x + 0.25 * Math.sin(a.seated.h ?? a.h) : a.x;
      c[1] = a.seated ? a.seated.z + 0.25 * Math.cos(a.seated.h ?? a.h) : a.z;
      fn(c);
    }
  }

  dispose(full = true) {
    this.opening = null;
    for (const a of this.agents) a.char.dispose();
    this.agents = [];
    this.taken.clear();
    this.spawnQueue = [];
    this.isOpen = false;
    this.leaving = false;
    if (full) {
      for (const v of Object.values(this.props)) v.dispose?.();
    }
  }
}

const TABLE_CENTERS = [[8.2, -1], [8.2, 3], [-3.8, -5], [3.8, -5]].map(([x, z]) => ({ x, z }));

/**
 * Vagas da pista em grupinhos: vizinhas a menos de 1,6 m formam um grupo (até 4); cada vaga sabe
 * para onde olhar quando dança sozinha (o palco) — com gente no grupo, olha para o meio dele.
 */
function groupSlots(points) {
  const rnd = mulberry32(5), slots = points.map(([x, z]) => ({ x, z, h: Math.atan2(-x, 9 - z), group: -1 }));
  let g = 0;
  for (const s of slots) {
    if (s.group >= 0) continue;
    s.group = g;
    let size = 1;
    const max = 1 + Math.floor(rnd() * 4);
    for (const o of slots) {
      if (size >= max) break;
      if (o.group < 0 && Math.hypot(o.x - s.x, o.z - s.z) < 1.6) o.group = g, size++;
    }
    g++;
  }
  return slots;
}
