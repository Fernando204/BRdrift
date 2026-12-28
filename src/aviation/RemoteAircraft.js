import { Quaternion, Vector3 } from 'three';
import { AircraftView } from './AircraftView.js';
import { AircraftVoice } from './AircraftSound.js';
import { aircraftConfig } from './aircraft.config.js';

const LOAD_AT = 1500, DROP_AT = 1900;           // m da câmera: até onde o modelo de outro jogador fica carregado
const HEAR = 700, VOICES = 2;                   // m, e quantos aviões dos outros se ouvem ao mesmo tempo
const STALE = 6;                                // s sem notícia de um avião voando: some
const SNAP = 60;                                // m de erro em que o avião pula em vez de deslizar
export const AIR_VALUES = 16;
const _t = new Vector3(), _q = new Quaternion();

/**
 * Aviões dos outros jogadores. A rede manda poucos estados por segundo (menos ainda de quem está longe), então cada avião
 * anda sozinho pela velocidade recebida e corrige o erro aos poucos: fica liso tanto a 12 quanto a 2 mensagens por segundo.
 * O modelo só é carregado por perto; de longe, sobra o ponto no mapa.
 */
export class RemoteAircraft {
  constructor(game, library) {
    this.game = game;
    this.library = library;
    this.planes = new Map();                    // jogador → avião
  }

  get size() { return this.planes.size; }

  /** Avião com que o jogador está fora do hangar ({model, color}) ou null. */
  setLook(id, look) {
    const p = this.planes.get(id);
    if (!look || !aircraftConfig(look.model)) return void (p && this.remove(id));
    if (p) {
      if (p.model === look.model && p.color === look.color) return;
      this.remove(id);
    }
    this.planes.set(id, {
      id, model: look.model, color: look.color, view: null, voice: null, loading: false, known: false, at: 0, bits: 0, throttle: 0,
      pos: new Vector3(), q: new Quaternion(), vel: new Vector3(), goal: new Vector3(), goalQ: new Quaternion(),
      look: { engine: false, throttle: 0, gear: 1, flaps: 0, surfaces: { pitch: 0, roll: 0, yaw: 0 }, spin: [0, 0, 0], compress: [0, 0, 0], steer: 0 },
    });
  }

  push(id, v) {
    const p = this.planes.get(id);
    if (!p || !Array.isArray(v) || v.length !== AIR_VALUES || !v.every(Number.isFinite)) return;
    p.goal.set(v[0], v[1], v[2]), p.goalQ.set(v[3], v[4], v[5], v[6]).normalize(), p.vel.set(v[7], v[8], v[9]);
    p.at = performance.now(), p.bits = v[15];
    const l = p.look;
    l.throttle = v[10], l.gear = v[11], l.surfaces.pitch = v[12], l.surfaces.roll = v[13], l.surfaces.yaw = v[14], l.engine = !!(v[15] & 2);
    if (!p.known || p.pos.distanceTo(p.goal) > SNAP) p.pos.copy(p.goal), p.q.copy(p.goalQ);
    p.known = true;
  }

  remove(id) {
    const p = this.planes.get(id);
    if (!p) return;
    this.planes.delete(id);
    this.#unload(p);
  }

  /** O jogador foi para outra cidade (ou voltou): a posição antiga não vale. */
  forget(id) {
    const p = this.planes.get(id);
    if (p) p.known = false, this.#unload(p);
  }

  onMap() { for (const id of this.planes.keys()) this.forget(id); }
  clear() { for (const id of [...this.planes.keys()]) this.remove(id); }

  #here(p) {
    const r = this.game.remote.players.get(p.id);
    return p.known && !!r && r.map === this.game.world.mapId;
  }

  /** Cabine em que o jogador `id` está sentado (Character.sitIn), se o modelo está carregado e ele está a bordo. */
  seatOf(id) {
    const p = this.planes.get(id);
    return p?.view && p.bits & 2 && p.view.level === 0 && this.#here(p) ? p.view.seat : null;
  }

  /** Onde está o avião que o jogador pilota, ou null. */
  positionOf(id) { const p = this.planes.get(id); return p && p.bits & 2 && this.#here(p) ? p.pos : null; }

  /** Algum avião no chão a menos de r metros? */
  near(x, z, r) {
    for (const p of this.planes.values()) if (this.#here(p) && Math.hypot(p.pos.x - x, p.pos.z - z) < r + aircraftConfig(p.model).radius) return true;
    return false;
  }

  /** Aviões no chão, para carros e pessoas não atravessarem. */
  forEachGrounded(fn) {
    for (const p of this.planes.values()) if (p.view && p.bits & 1 && this.#here(p)) fn(p.pos, p.q, aircraftConfig(p.model));
  }

  async #load(p) {
    p.loading = true;
    try {
      const gltf = await this.library.acquire(p.model);
      if (this.planes.get(p.id) !== p || !this.#here(p)) return void this.library.release(p.model);
      p.view = new AircraftView(gltf, p.model, { color: p.color });
      p.view.place(p.pos, p.q), p.view.rpm = p.look.engine ? 0.5 : 0;
      this.game.scene.add(p.view.root);
    } catch (err) {
      console.warn('Avião de outro jogador:', err);
    } finally {
      p.loading = false;
    }
  }

  #unload(p) {
    p.voice?.dispose(), p.voice = null;
    if (!p.view) return;
    this.game.remote.leaveCabin(p.id);
    p.view.dispose(), p.view = null;
    this.library.release(p.model);
  }

  update(dt, now) {
    if (!this.planes.size) return;
    const cam = this.game.cameraController.camera.position, playing = this.game.playing;
    const heard = [];
    for (const p of this.planes.values()) {
      if (!this.#here(p)) { if (p.view) this.#unload(p); continue; }
      const age = (now - p.at) / 1000, d = p.pos.distanceTo(cam);
      if (age > STALE && !(p.bits & 1)) { p.known = false, this.#unload(p); continue; }
      const run = Math.min(age, 1.2), k = 1 - Math.exp(-dt * 5);
      p.pos.addScaledVector(p.vel, age < 1.2 ? dt : 0);
      p.pos.lerp(_t.copy(p.goal).addScaledVector(p.vel, run), k);
      p.q.slerp(p.goalQ, 1 - Math.exp(-dt * 7));
      if (!p.view) { if (d < LOAD_AT && !p.loading) this.#load(p); continue; }
      if (d > DROP_AT) { this.#unload(p); continue; }
      const roll = _t.set(0, 0, 1).applyQuaternion(p.q).dot(p.vel), r = p.view.config.gear.radius;
      if (p.bits & 1) for (let i = 0; i < 3; i++) p.look.spin[i] += roll / r * dt;
      p.look.compress.fill(p.bits & 1 ? 0.06 : 0);
      p.view.place(p.pos, p.q), p.view.updateLod(this.game.cameraController.camera), p.view.apply(p.look, dt);
      if (d < HEAR && p.look.engine) heard.push([d, p]); else p.voice?.dispose(), p.voice = null;
    }
    heard.sort((a, b) => a[0] - b[0]);
    heard.forEach(([d, p], i) => {
      if (i >= VOICES || !playing) return void (p.voice?.dispose(), p.voice = null);
      if (!this.game.audio.ctx) return;
      p.voice ||= new AircraftVoice(this.game.audio, p.view.config);
      p.voice.update({ rpm: p.view.rpm, throttle: p.look.throttle, speed: p.vel.length(), distance: d, inside: false, stall: false });
    });
  }
}
