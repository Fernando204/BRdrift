import { VEHICLES } from '../../vehicles/vehicles.config.js';
import { Vehicle } from '../../vehicles/Vehicle.js';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { CollisionSystem } from '../CollisionSystem.js';
import { RivalPace } from './RaceTrack.js';
import { accelerationCurve } from '../../vehicles/PerformanceEstimate.js';


const CAR_GAP = 2.3;        // m entre os centros de dois carros lado a lado
const AHEAD = 9;            // m de carro à frente que fazem o NPC mudar de faixa
export const KEEP_MS = 90000;      // os modelos dos NPCs ficam na memória este tempo depois da corrida (a próxima não recarrega)
const SHADOW_RANGE2 = 40 * 40;   // só os NPCs mais perto do jogador projetam sombra
const SHADOW_MAX = 2;

/**
 * Carros dos pilotos NPC de uma corrida: o mesmo carro do jogo (Vehicle "remoto", com motorista) andando pelo
 * percurso no ritmo que o servidor decidiu (RivalPace: passa a chegada no tempo dele, igual em todos os clientes).
 * A faixa de cada um muda para não encostar nos outros NPCs nem no seu carro (só o desenho: o tempo não muda).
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
        proxy: { state: { x: grid.x, z: grid.z, h: grid.h, vf: 0, steer: 0, pitch: 0, roll: 0, brake: true, reverse: false, groundY: track.hasY ? grid.y : undefined }, lightsMode: 0 },
        s: grid.s, lat: grid.lat, vf: 0, token: {},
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
   * Move os NPCs. timeOf(eventId): segundos desde o "VAI" daquele evento; avoid: carros a evitar ([{ x, z }], o seu).
   */
  update(dt, timeOf, avoid, night) {
    this.#work();
    const p = {}, q = {};
    for (const r of this.list) {
      const t = timeOf(r.event);
      const s = r.pace.at(t), track = r.track;
      track.sample(s, p);
      // faixa: a do grid/percurso, afastada de outros carros por perto
      let lat = track.laneAt(r.slot, s, p.w);
      const room = Math.max(0, p.w - 1.1);
      for (const o of this.list) {
        if (o === r || o.event !== r.event) continue;
        const ds = o.s - s, dl = lat - o.lat;
        if (Math.abs(ds) < 7 && Math.abs(dl) < CAR_GAP) lat += (dl >= 0 ? 1 : -1) * (CAR_GAP - Math.abs(dl)) * 0.5 * (1 - Math.abs(ds) / 7);
      }
      for (const a of avoid) {
        const dx = a.x - p.x, dz = a.z - p.z, along = dx * Math.sin(p.h) + dz * Math.cos(p.h);
        if (along < -3 || along > AHEAD) continue;
        const across = -(dx * Math.cos(p.h)) + dz * Math.sin(p.h);   // + = direita
        if (Math.abs(across - lat) < CAR_GAP) lat = across + (across > lat || across > room * 0.5 ? -CAR_GAP : CAR_GAP);
      }
      lat = Math.max(-room, Math.min(room, lat));
      r.lat += (lat - r.lat) * Math.min(1, dt * 2.5);
      const prevS = r.s;
      r.s = s;
      track.point(s, r.lat, p);
      track.point(s + 2, r.lat, q);
      const st = r.proxy.state, v = dt > 0 ? Math.max(0, (s - prevS) / dt) : 0;
      const accel = dt > 0 ? (v - r.vf) / dt : 0;
      r.vf += (v - r.vf) * Math.min(1, dt * 6);
      st.x = p.x, st.z = p.z;
      st.h = t <= 0 ? r.pace.grid.h : Math.atan2(q.x - p.x, q.z - p.z);
      st.vf = r.vf;
      st.vx = Math.sin(st.h) * r.vf, st.vz = Math.cos(st.h) * r.vf;
      st.steer = Math.max(-0.45, Math.min(0.45, Math.atan(2.6 * p.k))) * (t > 0 ? 1 : 0);
      st.roll = Math.max(-0.05, Math.min(0.05, -r.vf * r.vf * p.k * 0.004));
      st.pitch = Math.max(-0.03, Math.min(0.03, -accel * 0.003));
      st.brake = t <= 0 || accel < -2.5;
      // percurso com andares: a altura vem dele; na rua, do piso. Com relevo, o terreno entra sem atraso e só o piso
      // local (meio-fio, rampas) passa pelo filtro, como no carro do jogador (senão o carro afunda nas ladeiras)
      const map = this.game.world.map, T = map?.terrain;
      if (!track.hasY && T?.active) {
        const base = T.heightAt(st.x, st.z), local = map.surfaceHeight(st.x, st.z, st.groundY) - base;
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
    // vidro simples e sem sombra: o NPC é visto de longe e a passada de "transmission" e a de sombra custam por carro
    const v = new Vehicle(gltf, VEHICLES[r.carId], { remote: true, simpleGlass: true, assets: this.game.vehicles.assets });
    v.setColor(r.color);
    v.root.traverse(o => { if (o.isMesh) o.castShadow = false; });
    r.shadow = false;
    r.vehicle = v;
    this.game.scene.add(v.root);
    v.update(0, r.proxy);
    this.#compile(v);
  }

  #buildDriver(r) {
    try {
      r.char = new Character(Appearance.fromSeed('piloto-' + r.name));
      r.char.sitIn(r.vehicle, 'driver');
    } catch (err) {
      r.char = null;   // sem motorista visível: o carro corre igual
    }
  }

  /** Compila os shaders do carro antes de ele aparecer (em paralelo, quando o navegador deixa). */
  #compile(v) {
    const gl = this.game.renderer?.renderer, camera = this.game.cameraController?.camera;
    if (!gl || !camera) return;
    try {
      const done = gl.compileAsync ? gl.compileAsync(v.root, camera, this.game.scene) : gl.compile(v.root, camera, this.game.scene);
      Promise.resolve(done).catch(() => {});
    } catch (err) { /* sem pré-compilação: compila no primeiro desenho */ }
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
      r.vehicle.root.traverse(o => { if (o.isMesh) o.castShadow = want; });
    }
  }
}

function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

