import { Mesh, BoxGeometry, MeshStandardMaterial, PointLight } from 'three';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { Character } from '../characters/Character.js';
import { Appearance } from '../characters/Appearance.js';
import { siteLayout, frameOf, diningTables, inLot, WALL } from './RestaurantSites.js';

/**
 * Movimento dos restaurantes: atendente no balcão, cozinheiro na chapa e clientes que chegam pela calçada, entram pela porta,
 * sentam (sozinhos ou em dupla, conversando), ficam um tempo comendo, levantam e vão embora; alguns só passam no balcão,
 * pegam a sacola para viagem e saem. Na varanda também há mesas. E, no endereço da entrega, o cliente que espera na porta.
 *
 * Só existe perto: o restaurante "acorda" quando o salão dele é montado (RestaurantDistrict, a ~85 m) e some quando o salão é
 * liberado. Poucos personagens por restaurante (no máximo 8, contando a equipe) e no máximo 13 no total.
 *
 * Os caminhos são pontos do referencial do terreno (u, v): calçada → porta (entre os balizadores) → corredor do salão (entre as
 * fileiras de mesas) → ao lado da cadeira → senta. Na volta, o caminho ao contrário até a outra ponta da calçada.
 */
const WALK = 1.25;                  // m/s (cada cliente varia um pouco)
const MAX_PER_PLACE = 8, MAX_TOTAL = 13;
const BUSY = { fastfood: 4, hamburgueria: 4, lanchonete: 4, pizzaria: 3, brasileira: 3, mexicano: 3, japones: 3, tradicional: 3 };
const LIGHTS_PER_PLACE = 2, RIGS = 2;   // luzes de teto por salão e salões iluminados ao mesmo tempo (os montados)
const LIGHT_DAY = 16, LIGHT_NIGHT = 30, LIGHT_RANGE = 15;
const BAG_GEO = new BoxGeometry(0.28, 0.32, 0.18);
const BAG_MAT = new MeshStandardMaterial({ color: 0xff8a1f, roughness: 0.7 });
let seedCounter = 1;

export class RestaurantLife {
  constructor(game) {
    this.game = game;
    this.places = new Map();       // entry do RestaurantDistrict -> movimento dele
    this.customer = null;          // cliente da entrega (na porta da casa)
    this.leaving = [];             // clientes da entrega que já receberam a sacola e voltam para casa
    this.layerClock = 0;
    this.playerLit = false;
    // Luz dos salões: o sol não entra (telhado) e a cidade não tem luz ambiente, então quem está lá dentro ficaria escuro.
    // Luzes quentes de teto, só na passada do carro (RENDER_LAYERS.VEHICLE): o salão, a equipe, os clientes e o jogador a
    // pé lá dentro são desenhados nessa passada; o resto da cidade não muda. As luzes ficam sempre na cena (apagadas e
    // longe quando não há salão perto), então o número de luzes nunca muda e nenhum shader é recompilado no caminho.
    this.lights = [];
    for (let i = 0; i < LIGHTS_PER_PLACE * RIGS; i++) {
      const l = new PointLight(0xffdcae, 0, LIGHT_RANGE, 1.6);
      l.layers.set(RENDER_LAYERS.VEHICLE);
      l.position.set(0, -500, 0);
      game.scene.add(l);
      this.lights.push(l);
    }
  }

  get scene() { return this.game.scene; }
  get map() { return this.game.world?.map; }
  get count() {
    let n = 0;
    for (const p of this.places.values()) n += p.people.length + p.staff.length;
    return n + (this.customer?.char ? 1 : 0) + this.leaving.length;
  }

  // ------------------------------------------------------------------ restaurantes (chamado pelo RestaurantDistrict)
  /** O salão do restaurante foi montado (jogador perto): põe a equipe e alguns clientes já sentados. */
  activate(entry) {
    if (this.places.has(entry)) return;
    const site = entry.site, L = siteLayout(site), f = frameOf(site), B = L.building;
    const place = { entry, site, L, f, staff: [], people: [], clock: 2 + Math.random() * 3, tables: [], counterSlots: [0, 1].map(i => ({ i, busy: false })) };
    // mesas: as do salão (cadeiras em pares) e as da varanda
    const inner = entry.seats || [];
    for (let i = 0; i + 1 < inner.length; i += 2) place.tables.push({ seats: [inner[i], inner[i + 1]], inside: true, busy: false });
    const out = entry.npcSpots.filter(s => s.kind === 'sit');
    for (let i = 0; i < out.length;) {
      const pair = out[i + 1] && Math.abs(out[i + 1].v - out[i].v) < 0.2 && Math.abs(out[i + 1].u - out[i].u) < 1.6 ? 2 : 1;
      place.tables.push({ seats: out.slice(i, i + pair), inside: false, busy: false });
      i += pair;
    }
    // equipe: atendente atrás do balcão e cozinheiro na chapa
    const clerk = this.#char(`clerk-${entry.rest.id}`);
    const c = f.toWorld(L.clerk.u, L.clerk.v);
    clerk.standIn(this.scene, c.x, c.z, f.heading(0, -1), this.#y(c.x, c.z));
    clerk.setIdleClip('talk');
    const cook = this.#char(`cook-${entry.rest.id}`);
    const k = f.toWorld((B.u0 + B.u1) / 2 + 0.4, B.v1 - WALL - 1.25);
    cook.standIn(this.scene, k.x, k.z, f.heading(0, 1), this.#y(k.x, k.z));
    cook.setPose('interact', { rate: 0.8 });
    place.staff.push(clerk, cook);
    place.clerk = clerk;
    this.places.set(entry, place);
    // casa já com movimento: metade das mesas da meta ocupadas, com tempos diferentes
    const target = this.#target(place);
    for (let i = 0; i < Math.ceil(target / 2) && this.#room(place); i++) this.#spawnParty(place, true);
  }

  deactivate(entry) {
    const place = this.places.get(entry);
    if (!place) return;
    for (const c of place.staff) c.dispose();
    for (const p of place.people) p.char.dispose();
    this.places.delete(entry);
  }

  clear() {
    for (const entry of [...this.places.keys()]) this.deactivate(entry);
    this.setCustomer(null);
    for (const l of this.leaving) l.char.dispose();
    this.leaving = [];
  }

  /** O atendente entrega a sacola (gesto). */
  handOver(entry) {
    const place = this.places.get(entry);
    if (!place?.clerk) return;
    place.clerk.setPose('interact');
    setTimeout(() => { if (this.places.get(entry) === place) place.clerk.setPose(null); }, 2600);
  }

  // ------------------------------------------------------------------ cliente da entrega
  /** spot: { x, z, f, seed } (o endereço do pedido) ou null. O cliente espera na porta e acena quando o carro chega. */
  setCustomer(spot) {
    if (this.customer && (!spot || this.customer.seed !== spot.seed)) {
      this.customer.char?.dispose();
      this.customer = null;
    }
    if (spot && !this.customer) this.customer = { ...spot, char: null };
  }

  /** Entregou: o cliente pega a sacola e entra em casa. */
  customerReceives() {
    const c = this.customer;
    if (!c?.char) return this.setCustomer(null);
    const bag = new Mesh(BAG_GEO, BAG_MAT);
    c.char.setGesture(null);
    c.char.holdInHand('right', bag);
    this.leaving.push({ char: c.char, x: c.x, z: c.z, h: c.f + Math.PI, wait: 1.2, life: 6 });
    this.customer = null;
  }

  // ------------------------------------------------------------------ a cada quadro
  update(dt) {
    const map = this.map;
    if (!map) return;
    for (const place of this.places.values()) this.#step(place, dt);
    if ((this.layerClock -= dt) <= 0) this.layerClock = 0.2, this.#light();
    this.#stepCustomer(dt);
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i];
      if ((l.life -= dt) <= 0) { l.char.dispose(); this.leaving.splice(i, 1); continue; }
      if ((l.wait -= dt) > 0) continue;
      l.x += Math.sin(l.h) * WALK * dt, l.z += Math.cos(l.h) * WALK * dt;
      l.char.moveTo(l.x, l.z, l.h, WALK, this.#y(l.x, l.z));
    }
  }

  /**
   * Acende o teto dos salões montados (os dois mais perto) e põe na passada iluminada quem está no terreno deles: equipe,
   * clientes e o jogador a pé. Quem está na calçada volta para a passada normal da cidade.
   */
  #light() {
    const g = this.game, focus = g.focus, sun = g.lighting?.sun;
    const day = sun ? Math.max(0, Math.min(1, (sun.intensity - 0.15) / 2.45)) : 1;
    const power = LIGHT_NIGHT + (LIGHT_DAY - LIGHT_NIGHT) * day;
    const lit = [...this.places.values()].sort((a, b) => dist(a, focus) - dist(b, focus)).slice(0, RIGS);
    this.lights.forEach((l, i) => {
      const place = lit[Math.floor(i / LIGHTS_PER_PLACE)];
      if (!place) { l.intensity = 0, l.position.y = -500; return; }
      const L = place.L, B = L.building, C = L.counter, k = i % LIGHTS_PER_PLACE;
      // uma sobre o meio do salão, outra sobre o balcão (ilumina também a cozinha pelo passa-pratos)
      const v = k === 0 ? (B.v0 + C.v0) / 2 : C.v1 + 0.6, p = place.f.toWorld((B.u0 + B.u1) / 2, v);
      l.position.set(p.x, (place.entry.siteY || 0) + place.entry.floorY + 2.55, p.z);   // abaixo do forro (sem mancha estourada no teto)
      l.intensity = power * (k === 0 ? 1 : 0.75);
      l.updateMatrixWorld();
    });
    for (const place of this.places.values()) {
      const on = lit.includes(place);
      for (const c of place.staff) setLayer(c, on);
      for (const p of place.people) {
        const pos = p.char.root.position;
        setLayer(p.char, on && inLot(place.site, pos.x, pos.z, 0.3));
      }
    }
    // o jogador a pé dentro de um terreno iluminado
    const pl = g.player, me = pl?.character;
    if (!me) return;
    if (pl.inVehicle || pl.inPassengerSeat) { this.playerLit = false; return; }
    const b = pl.body, inside = !!b && lit.some(place => inLot(place.site, b.x, b.z, 0.3));
    if (inside !== this.playerLit || (inside && me.layer !== RENDER_LAYERS.VEHICLE)) {
      setLayer(me, inside);
      this.playerLit = inside;
    }
  }

  #stepCustomer() {
    const c = this.customer, focus = this.game.focus;
    if (!c || !focus) return;
    const d = Math.hypot(c.x - focus.x, c.z - focus.z);
    if (!c.char && d < 90 && this.count < MAX_TOTAL + 1) {
      c.char = this.#char('cliente-' + c.seed);
      c.char.standIn(this.scene, c.x, c.z, c.f, this.#y(c.x, c.z));
    } else if (c.char && d > 130) {
      c.char.dispose();
      c.char = null;
    }
    if (c.char) c.char.setGesture(d < 38 ? 'wave' : null);
  }

  #target(place) {
    return Math.min(place.tables.length, BUSY[place.entry.rest.cat] || 3);
  }

  #room(place) {
    return place.people.length + place.staff.length + 2 <= MAX_PER_PLACE && this.count + 2 <= MAX_TOTAL;
  }

  #step(place, dt) {
    // chega gente nova de tempos em tempos, até a casa ficar com o movimento dela
    if ((place.clock -= dt) <= 0) {
      place.clock = 7 + Math.random() * 9;
      const parties = place.tables.filter(t => t.busy).length + place.counterSlots.filter(s => s.busy).length;
      if (parties < this.#target(place) + 1 && this.#room(place)) this.#spawnParty(place, false);
    }
    for (let i = place.people.length - 1; i >= 0; i--) {
      const p = place.people[i];
      if (p.state === 'walk') this.#walk(place, p, dt);
      else if (p.state === 'stay' && (p.timer -= dt) <= 0) this.#leave(place, p);
      if (p.state === 'gone') {
        p.char.dispose();
        place.people.splice(i, 1);
      }
    }
  }

  /** Grupo novo: dupla ou pessoa sozinha numa mesa livre, ou alguém que só vai ao balcão (para viagem). */
  #spawnParty(place, seated) {
    const free = place.tables.filter(t => !t.busy), slot = place.counterSlots.find(s => !s.busy);
    const takeaway = !seated && slot && (Math.random() < 0.3 || !free.length);
    if (takeaway) {
      slot.busy = true;
      const p = this.#person(place, { kind: 'counter', slot });
      p.path = this.#pathCounter(place, p);
      return;
    }
    if (!free.length) return;
    const table = free[Math.floor(Math.random() * free.length)];
    table.busy = true;
    const n = table.seats.length > 1 && Math.random() < 0.65 ? 2 : 1;
    const stay = 30 + Math.random() * 45;
    for (let k = 0; k < n; k++) {
      const seat = table.seats[k];
      const p = this.#person(place, { kind: 'seat', seat, table, inside: table.inside, talk: n > 1 });
      p.party = n;
      if (seated) this.#sit(place, p, stay * (0.25 + Math.random() * 0.6));
      else {
        p.path = this.#pathSeat(place, p);
        p.delay = k * 0.9;                       // a dupla chega junto, um atrás do outro
        p.stayFor = stay;
      }
    }
  }

  #person(place, extra) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const p = { char: this.#char(`cliente-${place.entry.rest.id}-${seedCounter++}`), state: 'walk', i: 0, side, speed: WALK * (0.88 + Math.random() * 0.24), delay: 0, ...extra };
    place.people.push(p);
    return p;
  }

  // ------------------------------------------------------------------ caminhos (referencial do terreno)
  #sidewalk(place) { return -(place.site.walk || 2.6) * 0.5; }

  #street(place, side, u) {
    const sw = this.#sidewalk(place), far = place.site.w / 2 + 10;
    return [[side * far, sw], [u, sw]];
  }

  #pathSeat(place, p) {
    const L = place.L, D = L.door, s = p.seat;
    if (!p.inside) {                             // varanda: da calçada até o lado da cadeira
      return [...this.#street(place, p.side, s.u), [s.u, Math.max(0.5, s.v - 0.8)], [s.u, s.v - 0.55]];
    }
    // corredor da frente (entre a fachada e a primeira fileira) até a coluna livre ao lado da mesa, por ela até a fileira e
    // de lado até o assento (as mesas ficam alinhadas em colunas: entre duas colunas sempre há passagem)
    const B = L.building, lo = B.u0 + WALL + 0.45, hi = B.u1 - WALL - 0.45, front = D.v + 0.95;
    let sgn = Math.sign(D.u - s.u) || 1;
    if (s.u + sgn * 1.3 < lo || s.u + sgn * 1.3 > hi) sgn = -sgn;
    const col = Math.max(lo, Math.min(hi, s.u + sgn * 1.3)), au = s.u + sgn * 0.82;
    return [...this.#street(place, p.side, D.u), [D.u, D.v - 1.5], [D.u, front], [col, front], [col, s.v], [au, s.v]];
  }

  /** Balcão (para viagem): pela coluna livre entre as mesas mais perto da porta até a frente do balcão. */
  #pathCounter(place, p) {
    const L = place.L, D = L.door, C = L.counter, u = C.u0 + 1.1 + p.slot.i * 1.4, front = D.v + 0.95, q = C.v0 - 0.6;
    const cols = diningTables(place.site).flatMap(([tu]) => [tu - 1.3, tu + 1.3]);
    const col = cols.length ? cols.reduce((a, b) => (Math.abs(b - D.u) < Math.abs(a - D.u) ? b : a)) : D.u;
    return [...this.#street(place, p.side, D.u), [D.u, D.v - 1.5], [D.u, front], [col, front], [col, q], [u, q]];
  }

  #walk(place, p, dt) {
    if (p.delay > 0) {                           // ainda não apareceu (vem logo atrás do outro)
      p.delay -= dt;
      p.char.root.visible = false;
      if (p.delay > 0) return;
      p.char.root.visible = true;
    }
    const path = p.path, f = place.f;
    if (!p.pos) {
      p.pos = { u: path[0][0], v: path[0][1] };
      p.i = 1;
      const w = f.toWorld(p.pos.u, p.pos.v);
      p.char.standIn(this.scene, w.x, w.z, 0, this.#y(w.x, w.z));
    }
    let step = p.speed * dt;
    while (step > 0 && p.i < path.length) {
      const [tu, tv] = path[p.i], du = tu - p.pos.u, dv = tv - p.pos.v, d = Math.hypot(du, dv);
      if (d <= step) { p.pos.u = tu, p.pos.v = tv, p.i++, step -= d; continue; }
      p.pos.u += du / d * step, p.pos.v += dv / d * step;
      p.dir = [du / d, dv / d];
      step = 0;
    }
    const w = f.toWorld(p.pos.u, p.pos.v), dir = p.dir || [0, 1];
    if (p.i < path.length) return void p.char.moveTo(w.x, w.z, f.heading(dir[0], dir[1]), p.speed, this.#y(w.x, w.z));
    // chegou ao fim do caminho
    if (p.leaving) { p.state = 'gone'; return; }
    if (p.kind === 'seat') return void this.#sit(place, p, p.stayFor);
    // balcão: pede, espera e sai com a sacola
    p.char.moveTo(w.x, w.z, f.heading(0, 1), 0, this.#y(w.x, w.z));
    p.char.setPose('interact');
    place.clerk?.setPose('interact');
    setTimeout(() => place.clerk?.setPose(null), 2500);
    p.state = 'stay';
    p.timer = 8 + Math.random() * 7;
  }

  #sit(place, p, seconds) {
    const s = p.seat, f = place.f, w = f.toWorld(s.u, s.v);
    p.char.sitAt(this.scene, w.x, s.y + (place.entry.siteY || 0), w.z, f.heading(s.face[0], s.face[1]), p.talk && Math.random() < 0.7 ? 'sitTalk' : 'sit', { rate: 0.85 + Math.random() * 0.3 });
    p.state = 'stay';
    p.timer = seconds;
    p.seated = true;
  }

  /** Levanta (ou sai do balcão) e faz o caminho de volta até a outra ponta da calçada. */
  #leave(place, p) {
    const back = (p.path || (p.kind === 'seat' ? this.#pathSeat(place, p) : this.#pathCounter(place, p))).slice().reverse();
    back[back.length - 1] = [-p.side * (place.site.w / 2 + 10), this.#sidewalk(place)];   // sai pelo outro lado
    if (p.seated) {
      const s = p.seat, start = back[0], w = place.f.toWorld(start[0], start[1]);
      p.char.standUp(this.scene, w.x, w.z, place.f.heading(s.face[0], s.face[1]), this.#y(w.x, w.z));
      p.seated = false;
    }
    if (p.kind === 'counter') {
      p.char.setPose(null);
      p.char.holdInHand('right', new Mesh(BAG_GEO, BAG_MAT));
      p.slot.busy = false;
    }
    p.path = back;
    p.pos = { u: back[0][0], v: back[0][1] };
    p.i = 1;
    p.leaving = true;
    p.state = 'walk';
    // a mesa fica livre quando o último da dupla levantar
    if (p.table && !place.people.some(q => q !== p && q.table === p.table && !q.leaving)) p.table.busy = false;
  }

  /** Para os testes: quantas luzes de salão estão acesas. */
  get litLights() { return this.lights.filter(l => l.intensity > 0).length; }

  #char(seed) {
    return new Character(Appearance.fromSeed('restaurante-' + seed));
  }

  #y(x, z) {
    return this.map?.surfaceHeight?.(x, z) ?? 0;
  }
}

function dist(place, focus) {
  return focus ? Math.hypot(place.site.x - focus.x, place.site.z - focus.z) : 0;
}

/** Passada iluminada (luz do salão) ou a normal da cidade. */
function setLayer(char, lit) {
  const layer = lit ? RENDER_LAYERS.VEHICLE : RENDER_LAYERS.WORLD;
  if (char.layer !== layer) char.setLayer(layer);
}
