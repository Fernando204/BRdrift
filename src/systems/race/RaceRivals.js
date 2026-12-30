import { prepareCar } from '../../environment/DisplayCars.js';
import { VEHICLES } from '../../vehicles/vehicles.config.js';
import { Vehicle } from '../../vehicles/Vehicle.js';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { CollisionSystem } from '../CollisionSystem.js';
import { RivalPace } from './RaceTrack.js';
import { accelerationCurve } from '../../vehicles/PerformanceEstimate.js';

const CAR_GAP = 2.3;        // m entre os centros de dois carros lado a lado
const CAR_WIDTH = 1.9;      // m: menos que isso de lado, o carro da frente está no caminho
const CAR_LENGTH = 4.8;
const LAT_ACCEL = 5;        // m/s² de lado ao mudar de faixa
const MAX_LAG = 1.6;        // s que um NPC pode ficar atrás do horário, segurando atrás de alguém
const CATCH_UP = 0.12;      // recupera o atraso andando até 12% mais rápido
const HOLD_BRAKE = 8;       // m/s² ao segurar atrás de alguém
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const KEEP_MS = 90000;      // os modelos dos NPCs ficam na memória este tempo depois da corrida (a próxima não recarrega)
const SHADOW_RANGE2 = 40 * 40;   // só os NPCs mais perto do jogador projetam sombra
const SHADOW_MAX = 2;
const PREPARE_LIMIT_MS = 3000;   // preparo do carro antes de aparecer; passou disso, aparece assim mesmo (a contagem dura 5 s)

/**
 * Carros dos pilotos NPC de uma corrida: o mesmo carro do jogo (Vehicle "remoto", com motorista) andando pelo
 * percurso no ritmo que o servidor decidiu (RivalPace: passa a chegada no tempo dele, igual em todos os clientes).
 * A faixa de cada um muda para não encostar nos outros NPCs nem no seu carro; sem espaço, segura atrás por até
 * MAX_LAG s e recupera (o tempo de chegada não muda).
 * Eles são sólidos para o seu carro (empurram) e tiram o trânsito do caminho.
 */
export class RaceRivals {
  constructor(game) {
    this.game = game;
    this.list = [];          // { key, event, slot, carId, color, name, pace, vehicle, char, proxy, s, lat, last }
    this.queue = [];         // montagem dos carros e motoristas: uma tarefa por quadro, sem travada na largada
    this.holds = new Set();  // modelos já usados, mantidos por KEEP_MS: { carId, timer }
    this.warming = new Set();
  }

  /**
   * Aquece o modelo dos carros que provavelmente vão correr (o servidor só sorteia os NPCs na largada),
   * para que o download e a leitura do GLB não aconteçam durante a contagem.
   */
  preload(carIds) {
    for (const id of carIds) {
      if (!VEHICLES[id] || this.warming.has(id) || [...this.holds].some(h => h.carId === id)) continue;
      this.warming.add(id);
      this.game.vehicles.acquireModel(id).then(() => this.#hold(id), () => {}).finally(() => this.warming.delete(id));
    }
  }

  /** Solta de uma vez os modelos que estavam guardados (troca de mapa). */
  flush() {
    for (const h of this.holds) {
      clearTimeout(h.timer);
      this.game.vehicles.releaseModel(h.carId);
    }
    this.holds.clear();
  }

  /** Adia a liberação de um modelo já adquirido: se outra corrida pedir o mesmo carro, ele já está pronto. */
  #hold(carId) {
    const h = { carId, timer: 0 };
    h.timer = setTimeout(() => {
      this.holds.delete(h);
      this.game.vehicles.releaseModel(carId);
    }, KEEP_MS);
    this.holds.add(h);
  }

  /** NPCs de um evento (cria os que faltam). npcs: [{ slot, name, carId, color, finishMs }] */
  ensure(event, track) {
    for (const n of event.npcs || []) {
      const key = event.id + ':' + n.slot;
      if (this.list.some(r => r.key === key)) continue;
      const carId = VEHICLES[n.carId] ? n.carId : 'chevette';
      const pace = new RivalPace(track, accelerationCurve(VEHICLES[carId]), n.slot, n.finishMs / 1000, hash(key));
      const grid = track.gridSlot(n.slot);
      const r = {
        key, event: event.id, slot: n.slot, carId, color: n.color, name: n.name, pace, track, vehicle: null, char: null,
        proxy: { state: { x: grid.x, z: grid.z, h: grid.h, vf: 0, steer: 0, pitch: 0, roll: 0, brake: true, reverse: false, groundY: track.hasY ? grid.y : grid.g }, lightsMode: 0 },
        s: grid.s, lat: grid.lat, latV: 0, h: grid.h, vf: 0, lastV: 0, accel: 0, lag: 0, lagRate: 0, block: null, sides: new Map(), token: {},
      };
      this.list.push(r);
      this.#load(r);
    }
  }

  /** Tira os NPCs de um evento (ou de todos). `now`: solta o modelo na hora, em vez de guardá-lo para a próxima corrida. */
  remove(eventId = null, { now = false } = {}) {
    for (const r of [...this.list]) {
      if (eventId && r.event !== eventId) continue;
      this.list.splice(this.list.indexOf(r), 1);
      r.token = null;
      r.char?.dispose();
      if (r.vehicle) {
        r.vehicle.dispose();
        if (now) this.game.vehicles.releaseModel(r.carId);
        else this.#hold(r.carId);
      }
    }
  }

  has(eventId) { return this.list.some(r => r.event === eventId); }

  /**
   * Move os NPCs. timeOf(eventId): segundos desde o "VAI" daquele evento; avoid: carros a evitar (o seu: o estado dele).
   * O lugar no percurso vem do RivalPace; aqui cada piloto escolhe a faixa (desvia de quem está perto, sempre pelo mesmo
   * lado até passar) e, sem espaço para passar, segura o ritmo atrás de quem está na frente e recupera depois.
   */
  update(dt, timeOf, avoid, night) {
    this.#work();
    const p = {}, others = this.#playersOnTrack(avoid);
    for (const r of this.list) {
      const t = timeOf(r.event), track = r.track, st = r.proxy.state;
      const s = this.#advance(r, t, dt), v = r.vf;
      track.sample(s, p);
      const room = Math.max(0, p.w - 1.1);
      const want = t <= 0 ? track.gridSlot(r.slot).lat : this.#lane(r, s, v, p.w, room, others);
      // direção: velocidade e aceleração de lado limitadas, como quem vira o volante (nada de escorregar de lado)
      const reach = Math.min(1, v / 5), maxV = Math.min(2.6, 0.6 + 0.08 * v) * reach;
      const wish = clamp((clamp(want, -room, room) - r.lat) * 1.5, -maxV, maxV);
      r.latV += clamp(wish - r.latV, -LAT_ACCEL * dt, LAT_ACCEL * dt);
      if (t <= 0) r.latV = 0;
      r.lat += r.latV * dt;
      r.s = s;
      track.drivePoint(s, r.lat, p);
      const ease = k => Math.min(1, dt * k), h = t <= 0 || v < 0.3 ? r.h : p.h - Math.atan2(r.latV, Math.max(4, v));
      r.h += Math.atan2(Math.sin(h - r.h), Math.cos(h - r.h)) * ease(12);
      const accel = dt > 0 ? (v - r.lastV) / dt : 0;
      r.lastV = v;
      r.accel += (accel - r.accel) * ease(6);
      st.x = p.x, st.z = p.z, st.h = r.h, st.vf = v;
      st.vx = Math.sin(r.h) * v, st.vz = Math.cos(r.h) * v;
      const steer = t > 0 ? clamp(Math.atan(2.6 * p.k), -0.45, 0.45) : 0;
      st.steer += (steer - st.steer) * ease(8);
      st.roll += (clamp(-v * v * p.k * 0.004, -0.05, 0.05) - st.roll) * ease(5);
      st.pitch += (clamp(-r.accel * 0.003, -0.03, 0.03) - st.pitch) * ease(5);
      st.brake = t <= 0 || r.accel < -2.5;
      // percurso com andares: a altura vem dele; na rua, do piso. Com relevo, o terreno entra sem atraso e só o piso
      // local (meio-fio, rampas) passa pelo filtro, como no carro do jogador (senão o carro afunda nas ladeiras)
      const map = this.game.world.map, T = map?.terrain;
      if (!track.hasY && T?.active) {
        const base = T.heightAt(st.x, st.z, st.groundY), local = map.surfaceHeight(st.x, st.z, st.groundY) - base;
        st.groundLocal = st.groundLocal === undefined ? local : st.groundLocal + (local - st.groundLocal) * Math.min(1, dt * 15);
        st.groundY = base + st.groundLocal;
      } else {
        const gy = track.hasY ? p.y : map?.surfaceHeight?.(st.x, st.z, st.groundY) ?? 0;
        st.groundY = st.groundY === undefined || track.hasY ? gy : st.groundY + (gy - st.groundY) * Math.min(1, dt * 15);
      }
      r.proxy.lightsMode = night ? 1 : 0;
      r.vehicle?.update(dt, r.proxy);
    }
    this.#shadows(avoid[0]);
  }

  /**
   * Distância de corrida do quadro. r.lag: segundos atrás do horário (segurando atrás de alguém); recupera sozinho e
   * volta a zero antes da chegada, que continua no tempo do servidor.
   */
  #advance(r, t, dt) {
    const pace = r.pace, sched = pace.speedAt(t - r.lag);
    const limit = Math.min(MAX_LAG, Math.max(0, pace.finish - t) * CATCH_UP * 0.5);
    let rate = r.lag > 0 ? -Math.min(CATCH_UP, r.lag * 0.8) : 0;
    if (r.block !== null && t > 0 && sched > 1 && r.lag < limit) rate = clamp(1 - r.block / sched, 0, 0.8) * Math.min(1, 2 * (1 - r.lag / limit));
    const step = HOLD_BRAKE / Math.max(4, sched) * dt;         // freia e solta como um carro, sem tranco
    r.lagRate += clamp(rate - r.lagRate, -step, step);
    r.lag = Math.max(0, r.lag + r.lagRate * dt);
    if (r.lag === 0) r.lagRate = Math.max(0, r.lagRate);
    r.vf = pace.speedAt(t - r.lag) * (1 - r.lagRate);
    return pace.at(t - r.lag);
  }

  /** Faixa que o piloto quer agora; r.block: velocidade de quem está na frente sem espaço para passar (null: livre). */
  #lane(r, s, v, w, room, others) {
    const track = r.track, base = track.laneAt(r.slot, s, w);
    let want = base;
    r.block = null;
    const consider = (key, os, olat, ov) => {
      let ds = os - s;
      if (track.closed) ds -= Math.round(ds / track.lap) * track.lap;
      const closing = Math.max(0, v - ov), known = r.sides.get(key);
      if (ds < -CAR_LENGTH - 1 || ds > 9 + closing * 1.8 + (known ? 6 : 0)) return void r.sides.delete(key);
      if (Math.abs(want - olat) < CAR_GAP) {
        const fits = side => Math.abs(olat + side * CAR_GAP) <= room + 0.2;
        const near = r.lat >= olat ? 1 : -1;
        const side = known && fits(known) ? known : fits(near) ? near : fits(-near) ? -near : 0;
        if (side) r.sides.set(key, side), want = olat + side * CAR_GAP;
        else if (Math.abs(ds) < CAR_LENGTH) want = near * room;     // rua estreita, lado a lado: cada um no seu canto
      }
      if (ds > 1 && ds < CAR_LENGTH + 1.5 + closing * 0.3 + closing * closing / (2 * HOLD_BRAKE) && Math.abs(r.lat - olat) < CAR_WIDTH) r.block = Math.min(r.block ?? Infinity, Math.max(0, ov - 0.5));
    };
    for (const o of this.list) if (o !== r && o.event === r.event) consider(o.key, o.s, o.lat, o.vf);
    for (const o of others) if (o.track === track) consider(o.key, o.s, o.lat, o.v);
    return want;
  }

  /** Seu carro no referencial de cada percurso com NPCs por perto: { key, track, s, lat, v }. */
  #playersOnTrack(avoid) {
    const out = [], p = {};
    avoid.forEach((a, i) => {
      const seen = new Set();
      for (const r of this.list) {
        if (seen.has(r.track)) continue;
        const o = r.proxy.state;
        if ((o.x - a.x) ** 2 + (o.z - a.z) ** 2 > 60 * 60) continue;
        const q = r.track.project(a.x, a.z, r.s, r.s - 62, r.s + 62, r.track.hasY ? a.groundY ?? null : null);
        r.track.sample(q.s, p);
        const dx = a.x - p.x, dz = a.z - p.z, lat = -dx * Math.cos(p.h) + dz * Math.sin(p.h);
        if (Math.abs(lat) > p.w + 6) continue;
        seen.add(r.track);
        out.push({ key: 'carro-' + i, track: r.track, s: q.s, lat, v: (a.vx || 0) * Math.sin(p.h) + (a.vz || 0) * Math.cos(p.h) });
      }
    });
    return out;
  }

  /** Seu carro contra os NPCs: eles não se mexem com a batida (o tempo deles é fixo); você é empurrado. */
  collideVehicle(state, halfSize) {
    for (const r of this.list) {
      const o = r.proxy.state;
      if ((o.x - state.x) ** 2 + (o.z - state.z) ** 2 > 64) continue;
      const half = VEHICLES[r.carId].bodyHalfSize || [0.9, 2.2];
      const c = CollisionSystem.vehicleVsVehicle(state, halfSize, o, half);
      if (!c) continue;
      const k = Math.min(c.penetration + 0.01, 0.6);
      state.x += c.nx * k, state.z += c.nz * k;
      const rel = (state.vx - o.vx) * c.nx + (state.vz - o.vz) * c.nz;
      if (rel < 0) state.vx -= 1.3 * rel * c.nx, state.vz -= 1.3 * rel * c.nz;
      state.vf = state.vx * Math.sin(state.h) + state.vz * Math.cos(state.h);
    }
  }

  /** A pé: não atravessa os carros dos NPCs. */
  collideBody(body) {
    for (const r of this.list) {
      const o = r.proxy.state;
      if ((o.x - body.x) ** 2 + (o.z - body.z) ** 2 > 36) continue;
      CollisionSystem.circleVsVehicle(body, 0.45, o, VEHICLES[r.carId].bodyHalfSize || [0.9, 2.2]);
    }
  }

  /** O trânsito da cidade sai da frente (empurrado como se batesse num carro pesado). */
  pushTraffic(traffic) {
    if (traffic.raceActive) return;
    const ghost = { x: 0, z: 0, h: 0, vx: 0, vz: 0, vf: 0 };
    for (const r of this.list) {
      const o = r.proxy.state;
      ghost.x = o.x, ghost.z = o.z, ghost.h = o.h, ghost.vx = o.vx || 0, ghost.vz = o.vz || 0, ghost.vf = o.vf;
      traffic.collideVehicle(ghost, VEHICLES[r.carId]);
    }
  }

  /** Pontos para o minimapa: { x, z, name }. */
  dots(eventId) {
    return this.list.filter(r => r.event === eventId).map(r => ({ x: r.proxy.state.x, z: r.proxy.state.z, name: r.name }));
  }

  async #load(r) {
    const token = r.token;
    let gltf;
    try {
      gltf = await this.game.vehicles.acquireModel(r.carId);
    } catch (err) {
      console.warn('Carro do piloto NPC não carregou:', r.carId, err);
      return;
    }
    if (r.token !== token || !this.list.includes(r)) return void this.game.vehicles.releaseModel(r.carId);
    this.queue.push({ r, token, gltf, step: 'car' });
  }

  /** Uma tarefa de montagem por quadro: primeiro os carros de todos os NPCs, depois os motoristas. */
  #work() {
    const job = this.queue.shift();
    if (!job) return;
    const { r, token } = job, alive = r.token === token && this.list.includes(r);
    if (job.step === 'car') {
      if (!alive) return void this.game.vehicles.releaseModel(r.carId);
      try {
        this.#buildCar(r, job.gltf);
      } catch (err) {
        console.warn('Carro do piloto NPC não montou:', r.carId, err);
        if (!r.vehicle) this.game.vehicles.releaseModel(r.carId);
        return;
      }
      this.queue.push({ r, token, step: 'driver' });
    } else if (alive && r.vehicle) {
      this.#buildDriver(r);
    }
  }

  #buildCar(r, gltf) {
    // sem sombra: o NPC é visto de longe e a passada de sombra custa por carro
    const v = new Vehicle(gltf, VEHICLES[r.carId], { remote: true, assets: this.game.vehicles.assets });
    v.setColor(r.color);
    v.setCastShadow(false);
    r.shadow = false;
    r.vehicle = v;
    v.update(0, r.proxy);
  }

  #buildDriver(r) {
    try {
      r.char = new Character(Appearance.fromSeed('piloto-' + r.name));
      r.char.sitIn(r.vehicle, 'driver');
    } catch (err) {
      r.char = null;   // sem motorista visível: o carro corre igual
    }
    this.#enter(r, r.vehicle);
  }

  /** O carro só entra na cena depois de fundido e na GPU, em fatias: na contagem da largada, todos juntos travariam a tela. */
  async #enter(r, v) {
    const { token } = r, ready = this.game.world?.errands && prepareCar(this.game, v);
    if (ready) await Promise.race([ready, new Promise(done => setTimeout(done, PREPARE_LIMIT_MS))]);
    if (r.token === token && r.vehicle === v) this.game.scene.add(v.root);
  }

  /** Só os NPCs mais perto de você projetam sombra (cada carro na passada de sombra custa um desenho a mais). */
  #shadows(ref) {
    const near = [];
    if (ref) {
      for (const r of this.list) {
        if (!r.vehicle) continue;
        const o = r.proxy.state, d = (o.x - ref.x) ** 2 + (o.z - ref.z) ** 2;
        if (d < SHADOW_RANGE2) near.push([d, r]);
      }
      near.sort((a, b) => a[0] - b[0]);
    }
    const on = new Set(near.slice(0, SHADOW_MAX).map(n => n[1]));
    for (const r of this.list) {
      if (!r.vehicle) continue;
      const want = on.has(r);
      if (want === r.shadow) continue;
      r.shadow = want;
      r.vehicle.setCastShadow(want);
    }
  }
}

function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

