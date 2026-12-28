import {
  RULES, newCareer, levelFor, restaurantById, restaurantsIn, generateOrders, validateOrder, cycleAt, settle, applyDelivery,
  applyCancel, deadlineOf, prepOf, spotOf, customerName, round3,
} from './DeliveryRules.js';
import { carAtRestaurant, atDoor } from './RestaurantSites.js';
import { RestaurantLife } from './RestaurantLife.js';
import { DeliveryPanel } from '../ui/DeliveryPanel.js';
import { nextHop } from '../freight/FreightRules.js';

const STORE = 'brdrift.entregas.v1';
const OFFER_FIRST = 4, OFFER_EVERY = 10, OFFER_SECONDS = 25;   // s: primeira oferta, intervalo e tempo para responder
const DELIVER_RADIUS = 14;                                     // m do carro (ou da pessoa) até a porta do cliente
const IMPACT_DROP = 5.5;                                       // m/s perdidos de um quadro para o outro: batida forte

/**
 * Entregas de comida: trabalhar como entregador, receber e aceitar pedidos, retirar a comida no restaurante, levar até o
 * cliente e receber (pagamento, avaliação e progressão). Funciona com qualquer carro do jogador, no solo e nas salas.
 *
 * Online quem confere e paga é o servidor (/api/delivery: o pedido aceito fica guardado na conta e volta ao entrar de novo);
 * offline a carreira e o pedido ficam no navegador (sem moedas). As contas são as mesmas (DeliveryRules).
 *
 * Fluxo: no restaurante (a pé na porta/balcão ou de carro no pátio) abre-se o painel dele: começar a trabalhar e os pedidos
 * disponíveis. Trabalhando, chegam ofertas (aceitar/recusar). Aceito, o GPS leva ao restaurante; a comida fica pronta depois
 * do preparo e é retirada com uma interação; aí o GPS leva ao cliente, que espera na porta, e a entrega é outra interação.
 * Cancelar encerra o pedido (a avaliação cai). Um pedido nunca é pago duas vezes: aqui o estado e `busy`; no servidor, o
 * pedido em andamento da conta, a lista dos encerrados e o bloqueio otimista do documento.
 */
export class DeliverySystem {
  constructor(game) {
    this.game = game;
    this.career = newCareer();
    this.online = false;
    this.order = null;            // pedido aceito + { phase: 'pickup' | 'deliver', acceptedAt, pickedAt, prep, impacts }
    this.working = false;
    this.base = null;             // restaurante onde começou a trabalhar (as ofertas preferem ele)
    this.offer = null;            // oferta na tela: { order, until }
    this.offerClock = OFFER_FIRST;
    this.refused = new Set();
    this.busy = false;
    this.clockOffset = 0;         // relógio do servidor - relógio local (ms)
    this.guideKey = '';
    this.guideClock = 0;
    this.lastSpeed = 0;
    this.hitCooldown = 0;
    this.life = new RestaurantLife(game);
    this.panel = new DeliveryPanel(game, this);
  }

  get map() { return this.game.world?.map; }
  get mapId() { return this.game.world?.mapId; }
  get district() { return this.map?.restaurants || null; }
  get session() { return this.game.session; }
  now() { return Date.now() + (this.online ? this.clockOffset : 0); }

  // ------------------------------------------------------------------ conta
  /** Depois do login ou ao entrar offline: carreira e pedido em andamento (servidor ou navegador). */
  async restore() {
    this.reset();
    this.online = !!this.session.loggedIn;
    if (!this.online) return void this.#loadLocal();
    try {
      this.#adopt(await this.game.api.deliveryState());
    } catch { /* sem servidor: sem carreira */ }
  }

  /** Saiu da partida ou trocou de conta: some tudo da tela (online o pedido continua guardado no servidor). */
  reset() {
    this.order = null;
    this.working = false;
    this.offer = null;
    this.busy = false;
    this.life.clear();
    this.panel.closeAll();
    this.#release();
  }

  /** Fim da partida (menu): some da tela; o pedido e a carreira continuam (servidor ou navegador). */
  endMatch() {
    this.working = false;
    this.offer = null;
    this.life.clear();
    this.panel.closeAll();
    this.#release();
  }

  /** Partida nova (o mapa acabou de ser montado): liga o movimento dos restaurantes desta cidade. */
  onMatchStart() {
    this.life.clear();
    const d = this.district;
    if (d) {
      d.level = this.career.level;
      d.onInterior = (entry, built) => (built ? this.life.activate(entry) : this.life.deactivate(entry));
      for (const e of d.list) if (e.interior) this.life.activate(e);
    }
    this.guideKey = '';
  }

  onMapChanged() {
    this.offer = null;
    this.panel.closeOffer();
    this.onMatchStart();
  }

  #adopt(st) {
    if (!st) return;
    if (st.career) this.career = { ...newCareer(), ...st.career };
    this.clockOffset = st.active?.serverNow ? st.active.serverNow - Date.now() : this.clockOffset;
    const a = st.active;
    this.order = a ? { ...a.order, meters: a.meters, prep: a.prep, acceptedAt: a.acceptedAt, pickedAt: a.pickedAt ?? null, phase: a.pickedAt ? 'deliver' : 'pickup', impacts: this.order?.id === a.order.id ? this.order.impacts : 0 } : null;
    if (typeof st.coins === 'number' && this.session.loggedIn) this.session.setCoins(st.coins);
    if (st.expired) this.game.iface.toast(st.expired);
    if (this.district) this.district.level = this.career.level;
    this.guideKey = '';
  }

  #loadLocal() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s?.career) this.career = { ...newCareer(), ...s.career };
      this.order = s?.order || null;
    } catch { /* armazenamento indisponível */ }
  }

  #saveLocal() {
    if (this.online) return;
    try { localStorage.setItem(STORE, JSON.stringify({ career: this.career, order: this.order })); } catch { /* cheio ou bloqueado */ }
  }

  async #resync() {
    if (!this.online) return;
    try { this.#adopt(await this.game.api.deliveryState()); } catch { /* fica como está */ }
  }

  // ------------------------------------------------------------------ onde o jogador está
  /** Restaurante em que o jogador está agora (a pé na porta/balcão ou de carro no pátio, devagar), ou null. */
  restaurantHere() {
    const d = this.district, g = this.game;
    if (!d || !g.player) return null;
    if (g.player.inVehicle) {
      const s = g.controller?.state;
      if (!s) return null;
      return d.list.find(e => carAtRestaurant(e.site, s.x, s.z, g.controller.speedMs)) || null;
    }
    if (g.player.inPassengerSeat) return null;
    const b = g.player.body;
    return b ? d.list.find(e => atDoor(e.site, b.x, b.z)) || null : null;
  }

  /** O jogador (a pé ou de carro, devagar) está na porta do cliente? */
  atCustomer() {
    const o = this.order, g = this.game;
    if (!o || o.phase !== 'deliver' || o.destCity !== this.mapId) return false;
    const spot = spotOf(o.destCity, o.spot), p = g.player.inVehicle ? g.controller.state : g.player.body;
    if (!spot || !p) return false;
    if (g.player.inVehicle && g.controller.speedMs > 3) return false;
    return Math.min(Math.hypot(p.x - spot.x, p.z - spot.z), Math.hypot(p.x - spot.rx, p.z - spot.rz)) <= DELIVER_RADIUS;
  }

  /** Segundos de preparo que faltam (0: pronto). */
  prepLeft() {
    const o = this.order;
    return o ? Math.max(0, (o.acceptedAt + o.prep * 1000 - this.now()) / 1000) : 0;
  }

  /** Segundos que faltam para o prazo da entrega (negativo: atrasado); null antes da retirada. */
  timeLeft() {
    const o = this.order;
    return o?.pickedAt ? deadlineOf(o) - (this.now() - o.pickedAt) / 1000 : null;
  }

  // ------------------------------------------------------------------ ações (botão de ação do jogo)
  /** [id, texto] (id vazio: só uma dica) ou null. */
  action() {
    if (this.panel.open || this.busy || !this.district) return null;
    if (this.offer) return ['entrega-aceitar', 'ACEITAR PEDIDO'];
    const o = this.order;
    if (o?.phase === 'deliver' && this.atCustomer()) return ['entrega-entregar', 'ENTREGAR PEDIDO'];
    const here = this.restaurantHere();
    if (o?.phase === 'pickup' && here?.rest.id === o.restaurant) {
      const left = this.prepLeft();
      return left > 0 ? ['', `Preparando o pedido… ${Math.ceil(left)} s`] : ['entrega-retirar', 'RETIRAR PEDIDO'];
    }
    if (here) return ['entrega-restaurante', here.rest.name.toUpperCase()];
    return null;
  }

  /** Texto que muda quando o botão muda (o jogo refaz os botões só quando ele muda). */
  actionKey() {
    const a = this.action();
    return a ? a[0] + a[1] : '';
  }

  runAction(id) {
    if (id === 'entrega-restaurante') {
      const here = this.restaurantHere();
      if (here) this.panel.showRestaurant(here);
    } else if (id === 'entrega-retirar') this.pickup();
    else if (id === 'entrega-entregar') this.deliver();
    else if (id === 'entrega-aceitar' && this.offer) this.acceptOffer();
  }

  // ------------------------------------------------------------------ trabalho e ofertas
  startWork(restId) {
    const g = this.game;
    if (g.freight?.run) return 'Termine o frete antes de trabalhar com entregas.';
    if (g.taxi?.ride) return 'Termine a corrida de táxi antes de trabalhar com entregas.';
    this.working = true;
    this.base = restId;
    this.offerClock = this.order ? OFFER_EVERY : OFFER_FIRST;
    g.hud.message('Você está trabalhando como entregador: os pedidos vão chegar', 3);
    return null;
  }

  stopWork() {
    this.working = false;
    this.offer = null;
    this.panel.closeOffer();
    this.game.hud.message('Trabalho de entregador encerrado', 2.5);
  }

  /** Pedidos que um restaurante oferece agora (sem os recusados e o que já está com o jogador). */
  ordersOf(restId) {
    return generateOrders(restId, cycleAt(this.now()), this.career).filter(o => !this.refused.has(o.id) && o.id !== this.order?.id);
  }

  #nextOffer() {
    const g = this.game, here = g.focus, list = restaurantsIn(this.mapId).filter(r => r.minLevel <= this.career.level);
    if (!list.length || !here) return null;
    // o restaurante base, ou um dos mais perto do jogador (até 1,5 km)
    const near = list.map(r => ({ r, d: Math.hypot(r.entrance[0] - here.x, r.entrance[1] - here.z) })).filter(x => x.d < 1500 || x.r.id === this.base)
      .sort((a, b) => a.d - b.d).slice(0, 4);
    const pool = [...near.map(x => x.r)];
    if (this.base && Math.random() < 0.55) pool.unshift(restaurantById(this.base));
    for (const r of pool) {
      if (!r || r.city !== this.mapId) continue;
      const orders = this.ordersOf(r.id);
      if (orders.length) return orders[Math.floor(Math.random() * orders.length)];
    }
    return null;
  }

  async acceptOffer() {
    const o = this.offer?.order;
    if (!o) return;
    const err = await this.accept(o);
    if (err) this.game.iface.toast(err), this.refuseOffer(true);
  }

  refuseOffer(silent = false) {
    if (!this.offer) return;
    this.refused.add(this.offer.order.id);
    this.offer = null;
    this.offerClock = OFFER_EVERY;
    this.panel.closeOffer();
    if (!silent) this.game.hud.message('Pedido recusado', 1.5);
  }

  // ------------------------------------------------------------------ pedido
  /** Aceita um pedido (do painel do restaurante ou de uma oferta). Retorna o texto do erro, ou null. */
  async accept(order) {
    const g = this.game;
    if (this.busy) return 'Aguarde…';
    if (this.order) return 'Termine ou cancele o pedido atual.';
    if (g.freight?.run) return 'Termine o frete antes de pegar pedidos.';
    const bad = validateOrder(order, this.career, this.now());
    if (bad) return bad;
    this.busy = true;
    try {
      if (this.online) this.#adopt(await g.api.deliveryAccept(order));
      else {
        this.order = { ...order, prep: prepOf(order), acceptedAt: Date.now(), pickedAt: null, phase: 'pickup', impacts: 0 };
        this.#saveLocal();
      }
    } catch (err) {
      this.busy = false;
      if (err.status === 409 || err.status === 404) await this.#resync();
      return err.message || 'Não foi possível aceitar o pedido.';
    } finally {
      this.busy = false;
    }
    this.offer = null;
    this.panel.closeOffer();
    this.refused.add(order.id);
    const rest = restaurantById(order.restaurant);
    g.audio?.playFreight?.('bell', 0.5);
    g.hud.message(this.restaurantHere()?.rest.id === rest.id ? `Pedido aceito: ${order.items}. Aguarde o preparo e retire no balcão` : `Pedido aceito: retire no ${rest.name} (siga o GPS)`, 4);
    this.guideKey = '';
    return null;
  }

  async pickup() {
    const o = this.order, g = this.game;
    if (!o || o.phase !== 'pickup' || this.busy) return;
    if (this.prepLeft() > 0) return void g.hud.message(`A comida ainda está sendo preparada (${Math.ceil(this.prepLeft())} s)`, 2);
    this.busy = true;
    try {
      if (this.online) this.#adopt(await g.api.deliveryPickup(o.id));
      else {
        o.pickedAt = Date.now();
        o.phase = 'deliver';
        this.#saveLocal();
      }
    } catch (err) {
      g.iface.toast('Retirada não registrada: ' + err.message);
      if (err.status === 409 || err.status === 404) await this.#resync();
      return;
    } finally {
      this.busy = false;
    }
    const entry = this.district?.entry(o.restaurant);
    if (entry) this.life.handOver(entry);
    g.audio?.playFreight?.('thud', 0.5);
    const spot = spotOf(o.destCity, o.spot);
    g.hud.message(`Pedido retirado! Entregue para ${customerName(o)} · ${spot.address}`, 4);
    this.guideKey = '';
  }

  async deliver() {
    const o = this.order, g = this.game;
    if (!o || o.phase !== 'deliver' || this.busy) return;
    this.busy = true;
    const before = { ...this.career };
    let outcome = 'done', result = null, levelUp = false, coins = null;
    try {
      if (this.online) {
        const r = await g.api.deliveryDeliver(o.id, o.impacts || 0);
        outcome = r.outcome, result = r.result, levelUp = r.levelUp;
        this.career = { ...newCareer(), ...r.career };
        coins = r.coins;
        if (typeof coins === 'number') this.session.setCoins(coins);
      } else {
        const elapsed = (Date.now() - o.pickedAt) / 1000;
        if (elapsed > deadlineOf(o) * RULES.time.expireFactor) {
          outcome = 'expired';
          this.career = applyCancel(this.career, RULES.rating.expired);
        } else {
          result = settle(o, this.career, elapsed, o.impacts || 0);
          this.career = applyDelivery(this.career, o, result);
          levelUp = this.career.level > before.level;
        }
      }
    } catch (err) {
      this.busy = false;
      g.iface.toast('Entrega não registrada: ' + err.message);
      if (err.status === 409 || err.status === 404) await this.#resync();
      return;
    }
    this.busy = false;
    this.order = null;
    this.#saveLocal();
    if (this.district) this.district.level = this.career.level;
    this.life.customerReceives();
    this.#release();
    g.audio?.playFreight?.('bell', 0.9);
    this.panel.showResult({ order: o, outcome, result, levelUp, before, career: this.career, online: this.online });
    this.offerClock = OFFER_EVERY;
  }

  /** Cancela o pedido em andamento (o painel pede confirmação antes). */
  async cancel() {
    const o = this.order, g = this.game;
    if (!o || this.busy) return;
    this.busy = true;
    try {
      if (this.online) this.#adopt(await g.api.deliveryCancel(o.id));
      else {
        this.career = applyCancel(this.career, o.phase === 'deliver' ? RULES.rating.cancelAfter : RULES.rating.cancelBefore);
        this.order = null;
      }
    } catch (err) {
      g.iface.toast('Não foi possível cancelar: ' + err.message);
      if (err.status === 404) await this.#resync();
      return;
    } finally {
      this.busy = false;
    }
    this.order = null;
    this.#saveLocal();
    this.life.setCustomer(null);
    this.#release();
    g.iface.toast('Pedido cancelado: a sua avaliação caiu para ' + this.career.rating.toFixed(2).replace('.', ','));
    this.offerClock = OFFER_EVERY;
  }

  /** Offline: pedido esquecido vence sozinho (online quem vence é o servidor, na próxima conversa). */
  #expireLocal() {
    const o = this.order;
    if (this.online || !o) return;
    const T = RULES.time, now = Date.now();
    const late = o.phase === 'pickup' ? now - o.acceptedAt > T.pickupWindow * 1000 : (now - o.pickedAt) / 1000 > deadlineOf(o) * T.expireFactor;
    if (!late) return;
    this.career = applyCancel(this.career, RULES.rating.expired);
    this.order = null;
    this.#saveLocal();
    this.life.setCustomer(null);
    this.#release();
    this.game.iface.toast(o.phase === 'pickup' ? 'O pedido venceu: a comida não foi retirada a tempo.' : 'O pedido venceu: o cliente desistiu de esperar.');
  }

  // ------------------------------------------------------------------ GPS e marcadores
  /** Aponta o GPS para o restaurante (retirada), o cliente (entrega) ou o túnel (pedido de outra cidade). */
  #guide() {
    const o = this.order, map = this.map, gps = map?.gps, d = this.district;
    if (!o || !gps) return;
    let target = null, name = '', key = '';
    if (o.phase === 'pickup' ? o.city !== this.mapId : o.destCity !== this.mapId) {
      const city = o.phase === 'pickup' ? o.city : o.destCity, hop = nextHop(this.mapId, city);
      const t = (map.tunnels || []).find(x => x.to === hop.to);
      if (t) target = { x: t.x, z: t.z }, name = `${t.name} · pedido em ${cityName(city)}`;
      key = `${o.id}|tunel|${this.mapId}`;
    } else if (o.phase === 'pickup') {
      const r = restaurantById(o.restaurant);
      target = { x: r.entrance[0], z: r.entrance[1] }, name = r.name, key = `${o.id}|pickup`;
    } else {
      const s = spotOf(o.destCity, o.spot);
      target = { x: s.rx, z: s.rz }, name = `Cliente: ${customerName(o)}`, key = `${o.id}|deliver`;
    }
    if (d) d.highlight = o.phase === 'pickup' && o.city === this.mapId ? o.restaurant : null;
    if (d) d.customer = o.phase === 'deliver' && o.destCity === this.mapId ? (() => { const s = spotOf(o.destCity, o.spot); return { x: s.x, z: s.z, name: customerName(o) }; })() : null;
    // o GPS volta para o pedido quando a etapa muda ou quando o jogador limpa o destino
    if (key === this.guideKey && gps.destination) return;
    this.guideKey = key;
    if (!target) return;
    if (!gps.setDestination(target.x, target.z, name)) {
      const p = map.network?.nearestDrivable(target.x, target.z);
      if (p) gps.setDestination(p.x, p.z, name);
    }
    gps.autoClear = false;
    gps.timer = 0;
    this.guideName = name;
  }

  /** Devolve o GPS ao normal (sem pedido). */
  #release() {
    const gps = this.map?.gps, d = this.district;
    if (gps && this.guideName && gps.placeName === this.guideName) gps.clear();
    if (gps) gps.autoClear = true;
    if (d) d.highlight = null, d.customer = null;
    this.guideName = null;
    this.guideKey = '';
  }

  // ------------------------------------------------------------------ a cada quadro
  update(dt) {
    const g = this.game;
    if (!g.started || !this.map) return;
    this.life.update(dt);
    const o = this.order;
    if (o) {
      this.#expireLocal();
      if ((this.guideClock -= dt) <= 0) this.guideClock = 0.5, this.#guide();
      // cliente na porta (só na entrega e na cidade certa)
      if (this.order?.phase === 'deliver' && this.order.destCity === this.mapId) {
        const s = spotOf(o.destCity, o.spot);
        this.life.setCustomer({ x: s.x, z: s.z, f: s.f, seed: o.id });
        this.#impacts(dt);
      } else this.life.setCustomer(null);
    }
    // ofertas enquanto trabalha (sem pedido em andamento)
    if (this.working && !this.order && !this.busy) {
      if (this.offer && this.now() > this.offer.until) this.refuseOffer(true), g.hud.message('A oferta expirou', 1.5);
      else if (!this.offer && !this.panel.open && (this.offerClock -= dt) <= 0) {
        this.offerClock = OFFER_EVERY;
        const order = this.#nextOffer();
        if (order) {
          this.offer = { order, until: this.now() + OFFER_SECONDS * 1000 };
          this.panel.showOffer(this.offer);
          g.audio?.playFreight?.('bell', 0.4);
        }
      }
    }
    this.panel.tick(dt);
  }

  /** Batidas fortes durante a entrega (a comida sofre): perda brusca de velocidade com o carro andando. */
  #impacts(dt) {
    const g = this.game;
    this.hitCooldown -= dt;
    if (!g.player.inVehicle || !g.controller) { this.lastSpeed = 0; return; }
    const v = g.controller.speedMs;
    if (this.lastSpeed - v > IMPACT_DROP && this.lastSpeed > 7 && this.hitCooldown <= 0) {
      this.order.impacts = (this.order.impacts || 0) + 1;
      this.hitCooldown = 1.2;
      g.hud.message(`Cuidado! A comida chacoalhou (${this.order.impacts}× ${this.order.special === 'fragil' ? '· pedido frágil' : ''})`, 2);
      this.#saveLocal();
    }
    this.lastSpeed = v;
  }

  /** Estatísticas para o painel. */
  stats() {
    const c = this.career;
    return { ...c, onTimePct: c.deliveries ? Math.round(c.onTime / c.deliveries * 100) : 0, level: levelFor(c.xp, c.rating, c.level), rating: round3(c.rating) };
  }
}

function cityName(city) {
  return { salto: 'Salto de Pirapora', praia: 'Enseada do Sol', jua: 'Jua', tupi: 'Tupi', maraca: 'Maracá', pitanga: 'Pitanga', aurora: 'Monte Aurora', itavera: 'Itaverá' }[city] || city;
}

