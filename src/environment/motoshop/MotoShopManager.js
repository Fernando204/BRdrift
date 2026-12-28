import { DisplayCars } from '../DisplayCars.js';
import { ShopSeller } from '../ShopSeller.js';
import { MotoShopPanel } from '../../ui/MotoShopPanel.js';
import { MOTORCYCLE_IDS, vehicleConfig } from '../../vehicles/registry.js';
import {
  MOTO_SHOP_LAYOUT as L, MOTO_SPOTS, MOTO_FLOOR_Y, MOTO_STAND_Y, motoShopWorldPoint, motoShopHeading, motoSpotHeading, motoSpotNear, atMotoShopDesk,
} from './MotoShopLayout.js';

const SHOW_RANGE = 90, HIDE_RANGE = 125;     // m: as motos expostas só existem perto da loja (só a do mapa atual)

/**
 * Loja de motos no jogo: os modelos expostos (carregados perto da loja, descartados longe), quem atende no balcão e os
 * botões: falar com o vendedor ou ver a moto que está ao lado; os dois abrem o painel de compra (MotoShopPanel).
 */
export class MotoShopManager {
  constructor(game) {
    this.game = game;
    this.exterior = null;
    this.display = new DisplayCars(game);
    this.panel = new MotoShopPanel(game);
    this.seller = new ShopSeller(game, 'loja-de-motos', { body: 'male', shirt: 0xd9641a, pants: 0x2b3446, shoes: 0x1a1512, longSleeves: false, shorts: false });
    this.showing = false;
  }

  get open() { return this.panel.open; }
  /** Estúdio que toma o lugar do mundo na tela enquanto o painel está aberto. */
  get studio() { return this.panel.open ? this.panel.studio : null; }

  setMap(map) {
    this.reset();
    this.exterior = map?.motoShop || null;
  }

  reset() {
    this.panel.close();
    this.display.clear();
    this.showing = false;
    this.seller.remove();
  }

  /** A pé: diante do balcão (falar) ou ao lado de uma moto exposta (ver essa). */
  availableAction() {
    const g = this.game;
    if (!this.exterior || this.open || !g.playing || g.player.inVehicle || g.player.inPassengerSeat || g.aboard) return null;
    const b = g.player.body, key = g.input.label('acao');
    if (atMotoShopDesk(b.x, b.z)) return ['loja-motos', 'FALAR COM O VENDEDOR', key];
    const id = MOTORCYCLE_IDS[motoSpotNear(b.x, b.z)?.model];
    return id ? ['loja-motos:' + id, 'VER ' + vehicleConfig(id).name.toUpperCase(), key] : null;
  }

  run(action) {
    if (this.availableAction()) this.panel.show(action.split(':')[1]);
  }

  update(dt) {
    this.panel.update(dt);
    if (!this.exterior) return;
    const f = this.game.focus, c = motoShopWorldPoint(0, -12), d = Math.hypot(f.x - c.x, f.z - c.z), base = this.exterior.root.position.y;
    if (!this.showing && d < SHOW_RANGE) this.showing = true;
    else if (this.showing && d > HIDE_RANGE) this.showing = false, this.display.clear();
    if (this.showing) this.#showBikes(base);
    const p = motoShopWorldPoint(L.seller.u, L.seller.v);
    this.seller.update(dt, { ...p, y: base + MOTO_FLOOR_Y, rest: motoShopHeading(0, 1) }, d, this.open);
  }

  #showBikes(base) {
    const spin = this.exterior.spin;
    if (!this.display.count) {
      this.display.set(MOTO_SPOTS.map((spot, i) => {
        const id = MOTORCYCLE_IDS[spot.model], colors = vehicleConfig(id).colors, p = motoShopWorldPoint(spot.u, spot.v);
        // a repetida, lá fora, em outra cor
        return { key: 'moto' + i, carId: id, look: { colors: { Pintura: colors[spot.inside ? 0 : 1] } }, x: p.x, z: p.z, h: motoSpotHeading(spot), y: base + (spot.inside ? MOTO_STAND_Y : MOTO_FLOOR_Y), shadow: !spot.inside };
      }));
    }
    MOTO_SPOTS.forEach((spot, i) => {
      if (!spot.inside) return;
      const p = motoShopWorldPoint(spot.u, spot.v);
      this.display.pose('moto' + i, p.x, p.z, motoSpotHeading(spot) + spin, base + MOTO_STAND_Y);
    });
  }
}
