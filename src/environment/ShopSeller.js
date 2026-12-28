import { Appearance } from '../characters/Appearance.js';
import { Character } from '../characters/Character.js';
import { characterLibrary } from '../characters/CharacterLibrary.js';

const SPAWN = 90, DESPAWN = 120;   // m

/** Quem atende atrás do balcão de uma loja: aparece quando o jogador chega perto, vira para ele e conversa. */
export class ShopSeller {
  /** @param seed aparência; look: roupas (Appearance) */
  constructor(game, seed, look) {
    this.game = game;
    this.seed = seed, this.look = look;
    this.char = null;
  }

  /** @param at { x, z, y, rest } lugar no mundo e rumo de descanso; d: distância do jogador à loja; talking: painel aberto */
  update(dt, at, d, talking) {
    if (!this.char) {
      if (d > SPAWN || !characterLibrary.ready) return;
      this.char = new Character(Appearance.fromSeed(this.seed, this.look));
      this.heading = at.rest;
      this.char.standIn(this.game.scene, at.x, at.z, at.rest, at.y);
    } else if (d > DESPAWN) return void this.remove();
    const b = this.game.player.body, near = !this.game.player.inVehicle && Math.hypot(b.x - at.x, b.z - at.z) < 9;
    const turn = (near ? Math.atan2(b.x - at.x, b.z - at.z) : at.rest) - this.heading;
    this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 4);
    this.char.moveTo(at.x, at.z, this.heading, 0, at.y);
    this.char.setIdleClip(near || talking ? 'talk' : 'idle');
  }

  remove() {
    this.char?.dispose();
    this.char = null;
  }
}
