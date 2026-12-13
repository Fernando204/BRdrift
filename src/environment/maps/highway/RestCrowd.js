import { Character } from '../../../characters/Character.js';
import { Appearance } from '../../../characters/Appearance.js';
import { angleDiff } from '../../../utils/MathUtils.js';

/**
 * Gente do restaurante "Sabor do Mar": caixa, ajudante de balcão, três cozinheiros, um garçom que
 * circula entre as mesas, clientes sentados (comendo, tomando algo ou conversando) e dois clientes que
 * vão ao buffet e voltam. Só existe com o jogador por perto (SPAWN/DESPAWN); longe, não custa nada.
 * Os modelos e clipes são compartilhados com o resto do jogo (Character cuida de LOD da animação).
 */
const SPAWN = 110, DESPAWN = 170;
const WALK = 1.15;
const SEAT_Y = 0.47;                       // altura da pelve sentada (assento a 0,45 m)
const COOK = { shirt: 0xf2f2f0, pants: 0x2a2d33, shoes: 0x16181c, longSleeves: false, shorts: false };
const STAFF = { shirt: 0xf28a1c, pants: 0x1c2230, shoes: 0x16181c, longSleeves: false, shorts: false };
const SIT_POSES = ['sit', 'sit', 'sitTalk', 'sitBeer'];

export class RestCrowd {
  constructor(complex) {
    this.cx = complex.restaurant ? complex : null;
    this.complex = complex;
    this.agents = [];
    this.active = false;
    this.time = 0;
  }

  update(dt, game, focus) {
    const r = this.complex.restaurant;
    if (!r) return;
    const p = focus || game.controller.state;
    const d = Math.hypot(p.x - r.door.x, p.z - r.door.z);
    if (!this.active && d < SPAWN) this.#spawn(game);
    else if (this.active && d > DESPAWN) return this.#clear();
    if (!this.active) return;
    this.time += dt;
    for (const a of this.agents) this.#step(a, dt, p);
  }

  #clear() {
    for (const a of this.agents) a.char.dispose();
    this.agents.length = 0;
    this.active = false;
  }

  dispose() { this.#clear(); }

  #spawn(game) {
    this.active = true;
    const sp = this.complex.restaurant.spots, scene = game.scene, rnd = Math.random;
    const make = (look, x, z, h) => {
      const char = new Character(look);
      char.standIn(scene, x, z, h);
      return { char, x, z, h, home: { x, z, h }, kind: 'stand', t: rnd() * 6, pose: null };
    };
    const add = a => (this.agents.push(a), a);

    // caixa e ajudante: ficam no balcão, conversando de vez em quando
    const cashier = add(make(Appearance.random(STAFF), sp.cashier.x, sp.cashier.z, sp.cashier.h));
    cashier.kind = 'counter';
    const clerk = add(make(Appearance.random(STAFF), sp.clerk.x, sp.clerk.z, sp.clerk.h));
    clerk.kind = 'counter';
    // cozinheiros: alternam trabalho (mexer na bancada) e pausa
    for (const c of sp.cooks) add(make(Appearance.random(COOK), c.x, c.z, c.h)).kind = 'cook';
    // garçom: ronda pelas mesas
    const w = sp.waiter, wa = add(make(Appearance.random(STAFF), w[0].x, w[0].z, 0));
    wa.kind = 'route', wa.route = w, wa.i = 1, wa.wait = 0;
    // clientes sentados (metade das cadeiras no máximo)
    const seats = this.complex.restaurant.seats, tables = this.complex.restaurant.tables;
    const order = seats.map((_, i) => i).sort(() => rnd() - 0.5).slice(0, Math.min(12, seats.length >> 1));
    for (const i of order) {
      const s = seats[i], t = tables[s.table];
      const yaw = Math.atan2(t.x - s.x, t.z - s.z);
      const a = add(make(Appearance.random(), s.x, s.z, yaw));
      a.kind = 'seated';
      a.pose = SIT_POSES[Math.floor(rnd() * SIT_POSES.length)];
      a.char.sitAt(scene, s.x, SEAT_Y, s.z, yaw, a.pose, { rate: 0.9 + rnd() * 0.2, start: rnd() });
    }
    // clientes que vão ao buffet e voltam pela porta
    for (let k = 0; k < 2; k++) {
      const a = add(make(Appearance.random(), sp.door.x, sp.door.z, 0));
      a.kind = 'route', a.route = [sp.buffet, sp.door, sp.waiter[1], sp.buffet], a.i = 0, a.wait = 2 + k * 5, a.guest = true;
      a.wait = 1 + k * 6;
    }
  }

  #step(a, dt, player) {
    const c = a.char;
    switch (a.kind) {
      case 'counter': {
        a.t += dt;
        // olha para o jogador se ele estiver perto; senão fala com o colega
        const near = Math.hypot(player.x - a.x, player.z - a.z) < 9;
        const face = near ? Math.atan2(player.x - a.x, player.z - a.z) : a.home.h;
        a.h += angleDiff(face, a.h) * Math.min(1, dt * 3);
        c.moveTo(a.x, a.z, a.h, 0);
        const talking = near || (a.t % 14) < 5;
        this.#pose(a, talking ? 'talk' : null);
        return;
      }
      case 'cook': {
        a.t += dt;
        c.moveTo(a.x, a.z, a.h, 0);
        this.#pose(a, (a.t % 12) < 8 ? 'interact' : null);
        return;
      }
      case 'seated': {
        a.t += dt;
        if (a.t > 25 + (a.home.x % 7) * 3) { a.t = 0, a.pose = SIT_POSES[(Math.random() * SIT_POSES.length) | 0], c.setPose(a.pose, { rate: 0.95 }); }
        return;
      }
      case 'route': return this.#walk(a, dt);
    }
  }

  #pose(a, name) {
    if (a.pose === name) return;
    a.pose = name;
    a.char.setPose(name, { rate: 0.9 + (a.home.x % 5) * 0.04 });
  }

  #walk(a, dt) {
    if (a.wait > 0) {
      a.wait -= dt;
      a.char.moveTo(a.x, a.z, a.h, 0);
      this.#pose(a, a.guest ? null : 'talk');
      if (a.wait > 0) return;
      this.#pose(a, null);
    }
    const t = a.route[a.i], dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz);
    if (d < 0.25) {
      a.i = (a.i + 1) % a.route.length;
      a.wait = a.guest ? 3 + Math.random() * 4 : 1 + Math.random() * 3;   // pausa: anota pedido / se serve
      return;
    }
    const step = Math.min(d, WALK * dt);
    a.x += dx / d * step, a.z += dz / d * step;
    a.h += angleDiff(Math.atan2(dx, dz), a.h) * Math.min(1, dt * 6);
    this.#pose(a, null);
    a.char.moveTo(a.x, a.z, a.h, WALK);
  }
}
