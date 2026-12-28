import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { Character } from '../characters/Character.js';
import { Appearance } from '../characters/Appearance.js';
import { characterLibrary } from '../characters/CharacterLibrary.js';
import { PAVE_Y, SHOP } from '../environment/airport/AirportLayout.js';
import { AircraftShopPanel } from '../ui/AircraftShopPanel.js';

const SPAWN = 45, DESPAWN = 65;

/** Loja de aviões do aeroporto: a pessoa que atende no balcão e o painel. Nenhum avião fica exposto no cenário. */
export class AirportShop {
  constructor(aviation) {
    this.aviation = aviation;
    this.game = aviation.game;
    this.panel = new AircraftShopPanel(this.game, aviation);
    this.seller = null;
  }

  get open() { return this.panel.open; }
  /** Estúdio que toma o lugar do mundo na tela enquanto o painel está aberto. */
  get studio() { return this.panel.open ? this.panel.studio : null; }

  setMap() { this.reset(); }
  reset() { this.panel.close(), this.#removeSeller(); }

  update(dt) {
    const A = this.aviation.airport, g = this.game;
    this.panel.update(dt);
    if (!A) return;
    const L = A.layout, f = g.focus, at = L.toWorld(L.shop.u, SHOP.seller.v), d = Math.hypot(f.x - at.x, f.z - at.z);
    if (!this.seller && d < SPAWN && characterLibrary.ready && !this.aviation.active) this.#spawnSeller(at, L.heading(0, -1), A.y + PAVE_Y);
    else if (this.seller && (d > DESPAWN || this.aviation.active)) return void this.#removeSeller();
    const s = this.seller;
    if (!s) return;
    const b = g.player.body, near = !g.player.inVehicle && Math.hypot(b.x - s.x, b.z - s.z) < 9;
    const diff = (near ? Math.atan2(b.x - s.x, b.z - s.z) : s.rest) - s.h;
    s.h += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 4);
    s.char.moveTo(s.x, s.z, s.h, 0, s.y);
    s.char.setIdleClip(near || this.open ? 'talk' : 'idle');
  }

  #spawnSeller({ x, z }, rest, y) {
    const L = this.aviation.airport.layout, female = L.id.length % 2 === 0;
    const char = new Character(Appearance.fromSeed('loja-de-avioes-' + L.id, { body: female ? 'female' : 'male', shirt: 0xf4f4f2, pants: 0x18243a, shoes: 0x1b1b1b, longSleeves: true, shorts: false }));
    const tie = new Mesh(new BoxGeometry(0.06, 0.3, 0.015), new MeshStandardMaterial({ color: this.aviation.airport.layout.site.accent ?? 0x1f4e8c, roughness: 0.6 }));
    char.attach('spine_01', tie, new Vector3(0, 1.3, 0.13));
    char.standIn(this.game.scene, x, z, rest, y);
    this.seller = { char, x, z, y, h: rest, rest, owned: [tie.geometry, tie.material] };
  }

  #removeSeller() {
    if (!this.seller) return;
    this.seller.char.dispose();
    for (const o of this.seller.owned) o.dispose();
    this.seller = null;
  }

  action() {
    const g = this.game, b = g.player.body, L = this.aviation.airport?.layout;
    if (!L || g.player.inVehicle || !L.atDesk(b.x, b.z)) return null;
    return ['aviao-loja', 'FALAR COM A LOJA DE AVIÕES', g.input.label('acao')];
  }

  show() { this.panel.show(); }
}
