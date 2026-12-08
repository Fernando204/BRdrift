import { DEFAULT_NEON_COLOR } from '../vehicles/Neon.js';

/**
 * Estado do jogador no cliente: perfil (moedas, carros, aparência) e catálogo de preços.
 * Quem precisa saber de mudanças registra-se com onChange (topo da tela, oficina, loja...).
 * Os preços aqui servem só para mostrar; quem cobra é sempre o servidor.
 */
export class Session {
  constructor(api) {
    this.api = api;
    this.profile = null;
    this.catalog = null;
    this.offline = false;
    this.listeners = new Set();
  }

  get loggedIn() { return !!this.profile; }
  get coins() { return this.profile?.coins ?? 0; }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  set(profile) {
    this.profile = profile;
    for (const fn of this.listeners) fn(profile);
  }

  setCoins(coins) {
    if (!this.profile) return;
    this.set({ ...this.profile, coins });
  }

  owns(carId) {
    return !!this.profile?.cars.some(c => c.carId === carId);
  }

  look(carId) {
    return this.profile?.cars.find(c => c.carId === carId) || { carId, colors: {}, lowering: 0, kit: [], kitOwned: [], wheels: null, wheelsOwned: [], neonEnabled: false, neonColor: DEFAULT_NEON_COLOR };
  }

  carInfo(carId) {
    return this.catalog?.cars.find(c => c.id === carId);
  }

  /**
   * Mesma regra do servidor: peças que mudam de cor × preço; carro inteiro (com as peças do body-kit
   * instaladas) = soma − desconto.
   */
  paintCost(carId, current, wanted, fullColor, kit = []) {
    const car = this.carInfo(carId), price = this.catalog?.paintPartPrice ?? 0;
    if (!car) return 0;
    if (fullColor) return Math.round((car.parts.length + kit.length) * price * (1 - this.catalog.fullPaintDiscount));
    let changed = 0;
    for (const [part, hex] of Object.entries(wanted)) if (hex.toLowerCase() !== this.colorOf(carId, part, current).toLowerCase()) changed++;
    return changed * price;
  }

  /** Cor atual de uma peça (ou peça do body-kit: sem cor própria, a da peça paintFrom). */
  colorOf(carId, id, colors) {
    const car = this.carInfo(carId);
    if (colors[id]) return colors[id];
    const kit = car?.bodyKit?.find(k => k.id === id);
    if (kit?.paintFrom) return this.colorOf(carId, kit.paintFrom, colors);
    return car?.parts.find(p => p.id === id)?.defaultColor || car?.defaultColor || '#ffffff';
  }

  /** Mesma regra do servidor: só as peças do body-kit ainda não compradas são cobradas. */
  kitCost(carId, owned, wanted) {
    const kit = this.carInfo(carId)?.bodyKit || [];
    return wanted.reduce((sum, id) => sum + (owned.includes(id) ? 0 : kit.find(k => k.id === id)?.price ?? 0), 0);
  }

  /** Rodas que podem ir no carro: todas menos a original dele (essa é a "Original"). */
  wheelsFor(carId) {
    return (this.catalog?.wheels || []).filter(w => w.fromCar !== carId);
  }

  /** Mesma regra do servidor: roda nova é cobrada uma vez por carro; as compradas e a original são de graça. */
  wheelCost(carId, owned, id) {
    if (!id || owned.includes(id)) return 0;
    return this.wheelsFor(carId).find(w => w.id === id)?.price ?? 0;
  }

  suspensionCost(carId, from, to) {
    const car = this.carInfo(carId);
    if (!car) return 0;
    return Math.ceil(Math.abs(to - from) * car.maxDropCm - 1e-9) * this.catalog.suspensionPricePerCm;
  }
}
