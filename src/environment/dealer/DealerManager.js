import { Mesh, MeshStandardMaterial, BoxGeometry, Vector3 } from 'three';
import { Character } from '../../characters/Character.js';
import { Appearance } from '../../characters/Appearance.js';
import { characterLibrary } from '../../characters/CharacterLibrary.js';
import { DisplayCars } from '../DisplayCars.js';
import { DealerPanel } from '../../ui/DealerPanel.js';
import { offlineStock } from './DealerStock.js';
import {
  DEALER_LAYOUT as L, ALL_DEALER_SPOTS, DEALER_FLOOR_Y, TURNTABLE_Y, dealerWorldPoint, dealerHeading, spotHeading, atDealerDesk,
} from './DealerLayout.js';

const SHOW_RANGE = 170, HIDE_RANGE = 230;     // m: os carros da vitrine aparecem perto da loja
const SELLER_SPAWN = 140, SELLER_DESPAWN = 175;
const FETCH_RANGE = 400;                      // m: perto assim, a vitrine do dia é pedida ao servidor
const CYCLE_MS = 20 * 60 * 1000;              // um dia do jogo (o mesmo do servidor; vale só para a vitrine offline)

/**
 * Concessionária no jogo: a vitrine do dia (6 carros, do servidor: iguais para todos, trocam a cada dia do
 * jogo) exposta no pátio e nas plataformas giratórias do salão, o vendedor atrás do balcão e o botão
 * FALAR COM O VENDEDOR (a pé, diante do balcão), que abre o painel de compra (DealerPanel).
 */
export class DealerManager {
  constructor(game) {
    this.game = game;
    this.exterior = null;
    this.display = new DisplayCars(game);
    this.panel = new DealerPanel(game, this);
    this.stock = null;          // vitrine do servidor: { cycle, startsAt, endsAt, now, cars, bought }
    this.offset = 0;            // relógio do servidor − relógio local (pela resposta da vitrine)
    this.fetching = null;
    this.fetchFailedAt = 0;
    this.showing = false;
    this.shownKey = '';
    this.seller = null;
  }

  get session() { return this.game.session; }
  get open() { return this.panel.open; }
  get serverNow() { return Date.now() + this.offset; }

  setMap(map) {
    this.reset();
    this.exterior = map?.dealer || null;
  }

  reset() {
    this.panel.close();
    this.display.clear();
    this.showing = false;
    this.shownKey = '';
    this.#removeSeller();
  }

  /** Vitrine atual: a do servidor (logado) ou uma vitrine de enfeite (offline). */
  get offers() {
    if (this.session.loggedIn) return this.stock?.cars || [];
    return offlineStock(Math.floor(Date.now() / CYCLE_MS));
  }

  /** A vitrine do servidor venceu (mudou o dia do jogo)? */
  get expired() {
    return !this.stock || this.serverNow >= this.stock.endsAt;
  }

  /** Pede a vitrine do dia (e o que o jogador já comprou nela). */
  async refresh() {
    if (!this.session.loggedIn) return null;
    if (this.fetching) return this.fetching;
    this.fetching = (async () => {
      try {
        const r = await this.game.api.dealer();
        this.offset = r.now - Date.now();
        this.stock = r;
        return r;
      } catch (err) {
        this.fetchFailedAt = Date.now();
        throw err;
      } finally {
        this.fetching = null;
      }
    })();
    return this.fetching;
  }

  /** Botão FALAR COM O VENDEDOR: a pé, diante do balcão. */
  availableAction() {
    const g = this.game;
    if (!this.exterior || this.open || !g.playing || g.player.inVehicle || g.player.inPassengerSeat || g.boating.active) return null;
    const b = g.player.body;
    return atDealerDesk(b.x, b.z) ? ['concessionaria', 'FALAR COM O VENDEDOR', g.input.label('acao')] : null;
  }

  run() {
    if (this.availableAction()) this.panel.show();
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    if (!this.exterior) return;
    const g = this.game, focus = g.focus, c = dealerWorldPoint(0, -15), d = Math.hypot(focus.x - c.x, focus.z - c.z);
    this.display.setNight(!!g.environment.night);
    if (this.session.loggedIn && d < FETCH_RANGE && this.expired && !this.fetching && Date.now() - this.fetchFailedAt > 15000) {
      this.refresh().then(() => this.panel.open && this.panel.render()).catch(() => {});
    }
    if (!this.showing && d < SHOW_RANGE) this.showing = true;
    else if (this.showing && d > HIDE_RANGE) this.showing = false, this.display.clear(), this.shownKey = '';
    if (this.showing) this.#showOffers();
    this.#updateSeller(dt, d);
    this.panel.tick();
  }

  #showOffers() {
    const offers = this.offers, spin = this.exterior.spin;
    const key = (this.session.loggedIn ? 's' + (this.stock?.cycle ?? '') : 'o' + Math.floor(Date.now() / CYCLE_MS)) + ':' + offers.length;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.display.set(offers.slice(0, ALL_DEALER_SPOTS.length).map((o, i) => {
        const spot = ALL_DEALER_SPOTS[i], p = dealerWorldPoint(spot.u, spot.v);
        return { key: key + ':' + i, carId: o.carId, look: o.look, x: p.x, z: p.z, h: spotHeading(spot) + (spot.inside ? spin : 0), y: this.#siteY() + (spot.inside ? TURNTABLE_Y : DEALER_FLOOR_Y) };
      }));
    }
    // carros do salão giram com as plataformas
    offers.slice(0, ALL_DEALER_SPOTS.length).forEach((o, i) => {
      const spot = ALL_DEALER_SPOTS[i];
      if (!spot.inside) return;
      const p = dealerWorldPoint(spot.u, spot.v);
      this.display.pose(key + ':' + i, p.x, p.z, spotHeading(spot) + spin, this.#siteY() + TURNTABLE_Y);
    });
  }

  /** Relevo: cota do terreno da concessionária (no mapa plano, 0). */
  #siteY() {
    return this.exterior?.root?.position.y || 0;
  }

  // ------------------------------------------------------------------ vendedor
  #updateSeller(dt, d) {
    const g = this.game;
    if (!this.seller && d < SELLER_SPAWN && characterLibrary.ready) this.#spawnSeller();
    else if (this.seller && d > SELLER_DESPAWN) return void this.#removeSeller();
    const s = this.seller;
    if (!s) return;
    const b = g.player.body, near = !g.player.inVehicle && Math.hypot(b.x - s.x, b.z - s.z) < 9;
    const face = near ? Math.atan2(b.x - s.x, b.z - s.z) : s.rest;
    let diff = face - s.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    s.heading += diff * Math.min(1, dt * 4);
    s.char.moveTo(s.x, s.z, s.heading, 0, this.#siteY() + DEALER_FLOOR_Y);
    s.char.setIdleClip(near || this.open ? 'talk' : 'idle');
  }

  #spawnSeller() {
    const look = Appearance.fromSeed('vendedor-drift-br-motors', { body: 'male', shirt: 0xf4f4f2, pants: 0x1d2330, shoes: 0x1b1b1b, longSleeves: true, shorts: false });
    const char = new Character(look);
    const tie = new Mesh(new BoxGeometry(0.07, 0.36, 0.015), new MeshStandardMaterial({ color: 0xc4161c, roughness: 0.5 }));
    char.attach('spine_01', tie, new Vector3(0, 1.28, 0.13));
    const p = dealerWorldPoint(L.seller.u, L.seller.v), rest = dealerHeading(0, 1);
    char.standIn(this.game.scene, p.x, p.z, rest, this.#siteY() + DEALER_FLOOR_Y);
    this.seller = { char, x: p.x, z: p.z, heading: rest, rest, owned: [tie.geometry, tie.material] };
  }

  #removeSeller() {
    if (!this.seller) return;
    this.seller.char.dispose();
    for (const o of this.seller.owned) o.dispose();
    this.seller = null;
  }
}
