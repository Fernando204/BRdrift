import { Vector3 } from 'three';
import { $ } from '../utils/Helpers.js';
import { angleDiff } from '../utils/MathUtils.js';

const BOARD_RANGE = 7;
const BOAT_STATE_INTERVAL = 1000 / 12;
const _world = new Vector3();

/** Pilotagem e ocupação compartilhada da lancha da praia. */
export class Boating {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.role = null;
    this.pilotId = null;
    this.passengers = [];
    this.pendingBoard = false;
    this.samples = [];
    this.lastStateSent = 0;
    this.shown = '';
  }

  get boat() { return this.game.world.map?.coast?.vessel || null; }
  get state() { return this.boat?.state || null; }

  canBoard() {
    const g = this.game, b = this.boat;
    if (this.active || this.pendingBoard || !b || g.player.inVehicle || !g.playing) return false;
    if (this.pilotId && this.passengers.length >= 3) return false;
    return Math.hypot(g.player.body.x - b.state.x, g.player.body.z - b.state.z) < BOARD_RANGE
      && b.speed < 1.5;
  }

  get boardLabel() {
    return this.pilotId ? 'ENTRAR COMO PASSAGEIRO' : 'PILOTAR O BARCO';
  }

  landing() {
    const b = this.boat;
    if (!this.active || !b || b.speed > 2) return null;
    return this.#landingAt(b.state.x, b.state.z, b.state.h);
  }

  #landingAt(x, z, heading) {
    const b = this.boat, coast = this.game.world.map?.coast;
    if (!b || !coast) return null;
    const fx = Math.sin(heading), fz = Math.cos(heading), half = b.kind.length / 2 - 0.9;
    for (const k of [0, half, -half]) {
      const spot = coast.landingFor(x + fx * k, z + fz * k);
      if (spot) return spot;
    }
    return null;
  }

  board() {
    if (!this.canBoard()) return;
    if (this.game.mp.inRoom) {
      this.pendingBoard = true;
      this.game.mp.requestBoatBoard();
      this.game.hud.message('Solicitando lugar no barco…', 2);
      return;
    }
    this.#occupyLocal('pilot');
  }

  leave(force = false) {
    if (!this.active) return false;
    const spot = this.landing();
    if (!spot && !force) {
      this.game.hud.message('Encoste no pier ou na areia para descer', 2.5);
      return false;
    }
    if (this.game.mp.inRoom && !force) {
      this.exitSpot = spot;
      this.game.mp.leaveBoat();
      return true;
    }
    this.#leaveLocal(spot || this.#safeLanding());
    if (!this.game.mp.inRoom) this.boat.piloted = false;
    return true;
  }

  reset() {
    if (this.game.mp.inRoom && this.active) this.game.mp.leaveBoat();
    if (this.active) this.#leaveLocal(this.landing() || this.#safeLanding());
    if (!this.game.mp.inRoom || !this.pilotId) this.boat?.moor();
    if (this.boat) this.boat.piloted = !!this.pilotId;
    this.pilotId = null;
    this.passengers = [];
    this.pendingBoard = false;
    this.samples.length = 0;
    this.#panel(null);
  }

  setSharedInfo(info) {
    const previousRole = this.role;
    this.pilotId = info?.pilot || null;
    this.passengers = Array.isArray(info?.passengers) ? info.passengers.slice() : [];
    this.pendingBoard = false;
    const you = this.game.mp.you;
    const passenger = this.passengers.find(item => item.id === you);
    this.role = this.pilotId === you ? 'pilot' : passenger ? 'passenger' : null;
    this.passengerSeat = passenger?.seat ?? 0;

    const b = this.game.world.mapId === 'praia' ? this.boat : null;
    if (b) {
      b.piloted = !!this.pilotId;
      if (!this.pilotId) {
        this.samples.length = 0;
        if (previousRole) {
          const spot = this.exitSpot || this.#landingAt(b.state.x, b.state.z, b.state.h) || this.#safeLanding();
          b.moor();
          this.#leaveLocal(spot);
        } else b.moor();
      } else if (Array.isArray(info?.state) && info.state.length === 15) {
        this.receiveState(info.state);
      }
    }

    if (this.role && !this.active && this.game.matchRoom && b) this.#occupyLocal(this.role);
    else if (previousRole && !this.role) {
      const spot = this.exitSpot || this.#landingAt(b?.state.x, b?.state.z, b?.state.h) || this.#safeLanding();
      this.#leaveLocal(spot);
    } else if (this.role) this.#placeLocalCharacter();
  }

  receiveState(values) {
    if (!Array.isArray(values) || values.length !== 15) return;
    if (this.pilotId === this.game.mp.you) return;
    this.samples.push({ time: performance.now(), values });
    if (this.samples.length > 20) this.samples.shift();
    if (this.samples.length === 1) this.boat?.applyNetworkState(values);
  }

  update(dt) {
    const b = this.boat;
    if (!b) {
      if (this.active) this.#leaveLocal(null);
      return;
    }
    if (this.role === 'pilot') {
      const input = this.game.input;
      const throttle = (input.isDown('accel') ? 1 : 0) - (input.isDown('brake') ? 1 : 0);
      const rudder = (input.isDown('left') ? 1 : 0) - (input.isDown('right') ? 1 : 0);
      b.step(dt, throttle, rudder, this.game.mp.inRoom ? this.game.mp.serverNow() / 1000 : performance.now() / 1000);
      const now = performance.now();
      if (this.game.mp.inRoom && now - this.lastStateSent >= BOAT_STATE_INTERVAL) {
        this.lastStateSent = now;
        this.game.mp.sendBoatState(now, b.networkState());
      }
      this.#panel(`${Math.round(b.speed * 1.944)} nós`, `${Math.round(b.speed * 3.6)} km/h`);
    } else if (this.pilotId && this.game.mp.inRoom) {
      this.#updateRemoteBoat(dt);
      if (this.role === 'passenger') this.#panel('Passageiro', 'Você não está pilotando');
    }
    if (this.active) this.#syncBody();
  }

  #updateRemoteBoat(dt) {
    const b = this.boat;
    if (!b || !this.samples.length) return;
    const renderTime = performance.now() - 120;
    while (this.samples.length > 2 && this.samples[1].time <= renderTime) this.samples.shift();
    const a = this.samples[0], next = this.samples[1] || a;
    const span = next.time - a.time;
    const k = span > 0 ? Math.min(1, Math.max(0, (renderTime - a.time) / span)) : 1;
    const values = a.values.map((value, i) => {
      const delta = i === 2 ? angleDiff(next.values[i], value) : next.values[i] - value;
      return value + delta * k;
    });
    b.applyNetworkState(values);
    b.updateRemote(dt);
  }

  #occupyLocal(role) {
    const g = this.game;
    this.role = role;
    this.active = true;
    const b = this.boat;
    if (b) b.piloted = true;
    this.savedZoom = g.cameraController.zoom;
    g.player.setView('full');
    g.player.firstPerson.setEnabled(false);
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    g.cameraController.zoom = Math.max(g.cameraController.zoom, 1);
    this.#placeLocalCharacter();
    g.updateHelp();
  }

  #placeLocalCharacter() {
    const b = this.boat, character = this.game.player.character;
    if (!b || !this.role) return;
    const spot = this.role === 'pilot' ? b.helm : b.passengerSpot(this.passengerSeat || 0);
    character.standIn(b.model, spot[0], spot[2], 0, spot[1]);
    this.game.cameraController.heading = b.state.h;
  }

  #syncBody() {
    const body = this.game.player.body, b = this.boat;
    if (!b) return;
    b.model.updateWorldMatrix(true, false);
    this.game.player.character.root.getWorldPosition(_world);
    body.x = _world.x, body.y = _world.y, body.z = _world.z;
    body.vx = b.state.vx, body.vz = b.state.vz, body.h = b.state.h;
    body.grounded = true;
  }

  #safeLanding() {
    const b = this.boat;
    if (!b) return null;
    const m = b.mooring;
    return this.#landingAt(m.x, m.z, m.h) || { x: m.x, z: m.z - 5, y: 0 };
  }

  #leaveLocal(spot) {
    if (!this.active) return;
    const g = this.game, b = this.boat, body = g.player.body;
    const at = spot || this.#safeLanding() || { x: body.x, z: body.z, y: 0 };
    const boatState = b?.state;
    this.active = false;
    this.role = null;
    this.exitSpot = null;
    body.x = at.x, body.z = at.z, body.y = at.y || 0, body.vx = body.vz = body.vy = 0;
    body.h = boatState ? Math.atan2(at.x - boatState.x, at.z - boatState.z) : 0;
    g.player.character.standIn(g.scene, body.x, body.z, body.h, body.y);
    g.player.firstPerson.reset?.(body.h);
    g.player.firstPerson.setEnabled(true);
    g.cameraController.zoom = this.savedZoom ?? g.cameraController.zoom;
    this.#panel(null);
    g.updateHelp();
  }

  #panel(title, sub = '') {
    const key = title === null ? null : title + '|' + sub;
    if (key === this.shown) return;
    this.shown = key;
    const el = $('barco');
    el.hidden = key === null;
    if (key !== null) $('barco-speed').textContent = title, $('barco-sub').textContent = sub;
  }
}
