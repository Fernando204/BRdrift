import { DEFAULT_NEON_COLOR } from '../vehicles/Neon.js';
import { colorName } from '../vehicles/Finishes.js';
import { isMotorcycle } from '../vehicles/registry.js';
import { wheelColors } from '../vehicles/WheelSize.js';

const MAP_NAMES = { salto: 'Salto de Pirapora', praia: 'Enseada do Sol', aurora: 'Monte Aurora', itavera: 'Itaverá' };

/**
 * Estado do jogador no cliente: perfil (moedas, carros, aparência) e catálogo de preços.
 * Quem precisa saber de mudanças registra-se com onChange (topo da tela, oficina, garagens, concessionária...).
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

  /**
   * Carro da conta pela chave: o id dele (o jogador pode ter vários do mesmo modelo) ou, offline e nos
   * pedidos antigos, o modelo. Sem carro, uma aparência original do modelo.
   */
  look(key) {
    const cars = this.profile?.cars || [];
    return cars.find(c => c.id === key) || cars.find(c => c.carId === key)
      || { id: null, carId: key, garage: null, colors: {}, lowering: 0, kit: [], kitOwned: [], wheels: null, wheelsRear: null, rimFront: null, rimRear: null, wheelColor: null, wheelColorRear: null, tireLook: null, tireLookRear: null, tireLooksOwned: [], wheelsOwned: [], rimsOwned: [], neonEnabled: false, neonColor: DEFAULT_NEON_COLOR, fairyLights: null, skin: null };
  }

  /** Carro em uso (aparência completa) ou null. */
  get selected() {
    const id = this.profile?.selectedCar;
    return id ? this.profile.cars.find(c => c.id === id) || null : null;
  }

  // ------------------------------------------------------------------ garagens
  get garageCapacity() { return this.catalog?.garages?.capacity ?? 4; }
  get garagePrice() { return this.catalog?.garages?.price ?? 5000; }
  garageInfo(id) { return this.catalog?.garages?.list.find(g => g.id === id) || null; }
  ownsGarage(id) { return !!this.profile?.garages?.includes(id); }
  /** Carros guardados na garagem (o carro em uso conta na garagem dele). As motos têm as próprias vagas: motosIn. */
  carsIn(garage) { return this.storedIn(garage, false); }
  motosIn(garage) { return this.storedIn(garage, true); }
  storedIn(garage, moto) { return (this.profile?.cars || []).filter(c => c.garage === garage && (c.kind === 'moto') === moto); }
  get motoCapacity() { return this.catalog?.garages?.motoCapacity ?? 4; }
  capacityFor(moto) { return moto ? this.motoCapacity : this.garageCapacity; }
  /** Moto à venda na loja de motos: { id, name, price, colors }. */
  motoInfo(id) { return this.catalog?.motorcycles?.find(m => m.id === id) || null; }
  ownedCount(model) { return (this.profile?.cars || []).filter(c => c.carId === model).length; }
  /** Cor (sem o tipo de pintura) de um carro ou moto da conta, para as fotos. */
  swatch(car) {
    return this.colorOf(car.carId, this.carInfo(car.carId)?.parts[0]?.id, car.colors || {}).split(':')[0];
  }
  /** Preço de transportar um carro entre duas garagens (mesma regra do servidor: na mesma cidade é mais barato). */
  transportPrice(from, to) {
    const t = this.catalog?.garages?.transport, a = this.garageInfo(from)?.map;
    return (a && a === this.garageInfo(to)?.map ? t?.sameCity : t?.otherCity) ?? 0;
  }
  /** "Garagem 2 · Salto de Pirapora" */
  garageLabel(id) {
    const g = this.garageInfo(id);
    return g ? `${g.name} · ${MAP_NAMES[g.map] || g.map}` : 'Garagem';
  }

  /** Modelo do catálogo. Uma moto vira um "carro" de uma peça só, a pintura: o que a oficina faz nela. */
  carInfo(carId) {
    if (!isMotorcycle(carId)) return this.catalog?.cars.find(c => c.id === carId);
    const moto = this.motoInfo(carId);
    return moto && { id: moto.id, name: moto.name, parts: [{ id: 'Pintura', name: 'Pintura', defaultColor: moto.colors[0] }], bodyKit: [], rims: [], maxDropCm: 0 };
  }

  /**
   * Mesma regra do servidor: peças que mudam de cor × preço; carro inteiro (com as peças do body-kit
   * instaladas) = soma − desconto.
   */
  paintCost(carId, current, wanted, fullColor, kit = []) {
    const car = this.carInfo(carId), price = this.catalog?.paintPartPrice ?? 0;
    if (!car) return 0;
    const paintable = kit.filter(id => car.bodyKit?.find(k => k.id === id)?.paintFrom);   // a persiana é toda preta: não se pinta
    if (fullColor) return Math.round((car.parts.length + paintable.length) * price * (1 - this.catalog.fullPaintDiscount));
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

  /** Modelos de pneu para o carro: os que trocam de aro (o caminhão, não). */
  tiresFor(carId) {
    return this.carInfo(carId)?.rims?.length ? this.catalog?.tireLooks || [] : [];
  }

  /**
   * Mesma regra do servidor: cada modelo de roda ou de pneu e cada aro são cobrados uma vez por carro (valem para os dois eixos); os comprados, a
   * roda original e o aro de fábrica são de graça.
   * Pintar o aro custa uma peça por eixo que muda de cor; voltar à cor do modelo é de graça.
   * @param setup { front: { id, rim, color, tire }, rear: { id, rim, color, tire } } (wheelSetup)
   * @returns [[nome, preço]] do que falta comprar
   */
  wheelItems(look, setup) {
    const both = key => [...new Set([setup.front[key], setup.rear[key]])].filter(Boolean);
    const price = this.catalog?.rimPrice ?? 0, list = this.wheelsFor(look.carId), paid = wheelColors(look);
    return [
      ...both('id').filter(id => !look.wheelsOwned?.includes(id)).map(id => list.find(w => w.id === id)).filter(Boolean).map(w => [`Rodas: ${w.name}`, w.price]),
      ...both('rim').filter(rim => !look.rimsOwned?.includes(rim)).map(rim => [`Aro ${rim} com pneus`, price]),
      ...both('tire').filter(id => !look.tireLooksOwned?.includes(id)).map(id => this.catalog?.tireLooks?.find(t => t.id === id)).filter(Boolean).map(t => [`Pneus: ${t.name}`, t.price]),
      ...['front', 'rear'].filter(axle => setup[axle].color && setup[axle].color.toLowerCase() !== paid[axle]?.toLowerCase())
        .map(axle => [`Pintar as rodas ${axle === 'front' ? 'dianteiras' : 'traseiras'}: ${colorName(setup[axle].color)}`, this.catalog?.paintPartPrice ?? 0]),
    ];
  }

  suspensionCost(carId, from, to) {
    const car = this.carInfo(carId);
    if (!car) return 0;
    return Math.ceil(Math.abs(to - from) * car.maxDropCm - 1e-9) * this.catalog.suspensionPricePerCm;
  }
}
