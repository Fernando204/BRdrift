import { $ } from '../utils/Helpers.js';

/**
 * Pilotar o barco de pesca da praia (Boat.js). A pé, perto do barco, aparece "Entrar no barco";
 * pilotando: W/S (acelerar/frear) motor para frente e ré, A/D leme. Para descer, encoste no pier ou
 * na areia ("Descer do barco"). O personagem fica de pé no leme, atrás da cabine.
 */
const BOARD_RANGE = 4.5;   // m do jogador até o barco para poder entrar

export class Boating {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.shown = '';
  }

  get boat() { return this.game.world.map?.coast?.vessel || null; }
  get state() { return this.boat?.state || null; }

  /** A pé, perto do barco (no pier ou na beira)? */
  canBoard() {
    const g = this.game, b = this.boat;
    if (this.active || !b || g.player.inVehicle || !g.playing) return false;
    const body = g.player.body, s = b.state;
    return Math.hypot(body.x - s.x, body.z - s.z) < BOARD_RANGE + 2.5 && b.speed < 1.5;
  }

  /** Pilotando, encostado no pier ou na areia: onde desce. */
  landing() {
    const b = this.boat;
    if (!this.active || !b || b.speed > 2) return null;
    const s = b.state, fx = Math.sin(s.h), fz = Math.cos(s.h), coast = this.game.world.map.coast;
    const half = b.kind.length / 2 - 0.9;
    for (const k of [0, half, -half]) {            // centro, proa e popa
      const spot = coast.landingFor(s.x + fx * k, s.z + fz * k);
      if (spot) return spot;
    }
    return null;
  }

  board() {
    if (!this.canBoard()) return;
    const g = this.game, b = this.boat, c = g.player.character;
    this.active = true;
    b.piloted = true;
    b.model.add(c.root);                     // de pé no leme, olhando para a proa
    c.root.position.fromArray(b.helm);
    c.root.rotation.set(0, 0, 0);
    c.root.scale.setScalar(1);
    c.legL.rotation.set(0, 0, 0), c.legR.rotation.set(0, 0, 0);
    c.armL.rotation.set(-0.35, 0, 0), c.armR.rotation.set(-0.9, 0, 0.1);
    g.player.setVisible(true);
    g.player.firstPerson.setEnabled(false);
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    this.savedZoom = g.cameraController.zoom;
    g.cameraController.zoom = Math.max(g.cameraController.zoom, 1);
    g.cameraController.heading = b.state.h;
    g.hud.message(`${g.input.label('accel')}/${g.input.label('brake')} motor · ${g.input.label('left')}/${g.input.label('right')} leme · encoste no pier para descer`, 4);
    g.updateHelp();
  }

  /** Desce no pier/areia (ou, com force, onde der: fim de partida, troca de mapa). */
  leave(force = false) {
    if (!this.active) return false;
    const g = this.game, b = this.boat, spot = this.landing();
    if (!spot && !force) {
      g.hud.message('Encoste no pier ou na areia para descer', 2.5);
      return false;
    }
    const body = g.player.body, at = spot || { x: b.state.x, z: b.state.z, y: 0 };
    this.active = false;
    b.piloted = false;
    body.x = at.x, body.z = at.z, body.y = at.y, body.vx = body.vz = body.vy = 0;
    body.h = Math.atan2(at.x - b.state.x, at.z - b.state.z);
    g.player.character.standIn(g.scene, body.x, body.z, body.h);
    g.player.firstPerson.reset?.(body.h);
    g.player.firstPerson.setEnabled(true);
    g.cameraController.zoom = this.savedZoom ?? g.cameraController.zoom;
    this.#panel(null);
    g.updateHelp();
    return true;
  }

  /** Fim de partida / troca de mapa: desce de qualquer jeito e o barco volta a atracar. */
  reset() {
    if (this.active) this.leave(true);
    this.boat?.moor();
    this.#panel(null);
  }

  update(dt) {
    if (!this.active) return;
    const g = this.game, b = this.boat;
    if (!b) return void (this.active = false);
    const input = g.input, T = (input.isDown('accel') ? 1 : 0) - (input.isDown('brake') ? 1 : 0);
    const S = (input.isDown('left') ? 1 : 0) - (input.isDown('right') ? 1 : 0);
    b.step(dt, T, S, performance.now() / 1000);
    const knots = b.speed * 1.944;
    this.#panel(`${Math.round(knots)} nós`, `${Math.round(b.speed * 3.6)} km/h`);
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
