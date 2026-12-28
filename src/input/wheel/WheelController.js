import { $ } from '../../utils/Helpers.js';
import { ActionWheel } from '../../ui/ActionWheel.js';
import { VEHICLE_ACTIONS } from '../gamepad/PadMapping.js';
import { planActions, quickPages, TAXI_ACCEPT } from './WheelCommands.js';

const HOLD_CANCEL = 1000;      // ms segurando para cancelar um serviço em andamento
const HOLD_QUICK = 500;        // ms segurando a ação para abrir o menu rápido (volante sem botão para ele)
const NEW_ACTION = 300;        // ms: o que acabou de aparecer na tela não é aceito por um toque que já vinha
const AFTER_SERVICE = 1200;    // ms depois de uma ação de serviço em que o mesmo botão não abre a porta do carro
const QUICK_IDLE = 10000;      // ms sem uso: o menu rápido fecha sozinho
const DOOR_TIME = 550;         // ms entre abrir a porta e entrar
const PLAN_EVERY = 100;        // ms

const visible = selector => {
  const el = document.querySelector(selector);
  return !!el && !el.disabled && !el.closest('[hidden]');
};

/**
 * Botões do volante durante o jogo. A direção e os pedais vão direto para a física; os menus e painéis são do
 * GamepadNavigator. Aqui ficam a partida (comando próprio), a ação do momento, recusar/cancelar, o menu rápido, o câmbio
 * e os avisos com o nome do botão.
 */
export class WheelController {
  /** @param pad GamepadController (menus e estado da roda de ações) · @param rawActions () => ações do momento */
  constructor(game, input, pad, rawActions) {
    this.game = game;
    this.input = input;
    this.pad = pad;
    this.rawActions = rawActions;
    this.plan = { context: null, vehicle: null };
    this.planKey = '';
    this.planAt = -Infinity;
    this.changedAt = -Infinity;
    this.serviceAt = -Infinity;
    this.actionAt = 0;             // botão de ação apertado, esperando soltar (só quando segurar abre o menu rápido)
    this.hold = null;              // { at, target } cancelando
    this.enterAt = 0;
    this.quickAt = 0;
    this.quick = new ActionWheel(this.#quickInput(), () => ({ ...pad.wheelState(), delivering: game.delivery.working && !game.delivery.order }),
      item => this.#runItem(item), { pages: quickPages, hints: () => 'Escolha com ' + this.#navLabel(), flow: true });
  }

  get wheel() { return this.input.wheel; }

  /** O volante é o que o jogador está usando agora. */
  get active() {
    return this.wheel.active && this.input.source === 'wheel';
  }

  // ------------------------------------------------------------------ quadro
  /** Chamado depois do GamepadController (que já cuidou dos menus neste quadro). */
  update(dt) {
    const { game, wheel: w } = this;
    document.body.classList.toggle('wheel-on', this.active);
    if (!w.active || game.traveling) return this.#reset();
    if (w.pressed('pause') && this.pad.menuButton()) return w.consume(), this.#reset();
    if (!game.playing || this.pad.inMenu) return this.#reset();

    const now = performance.now();
    this.#autoEnter(now);
    if (now - this.planAt > PLAN_EVERY || w.pressed('action') || w.pressed('refuse')) this.#replan(now);
    this.#labels();
    if (this.quick.open) {
      if (w.pressedNow.size) this.quickAt = now;
      if (now - this.quickAt > QUICK_IDLE) this.quick.close();
      else this.quick.update();
      if (!w.resolved.linear) this.#gears();      // com direcional, as borboletas seguem no câmbio
      return;
    }
    if (visible('#taxi-result') && ['action', 'confirm', 'back'].some(id => w.pressed(id))) {
      $('tr-close').click();
      return w.consume();
    }
    if (w.pressed('ignition')) this.#ignition();
    if (w.pressed('camera')) game.cameraController.toggleMode();
    for (const id of ['lights', 'sigL', 'sigR', 'hazard', 'map']) if (w.pressed(id)) this.input.handlers[id]?.();
    if (w.pressed('taxi')) game.taxi.toggleService();
    if (w.pressed('vehicle')) this.#vehicle();
    this.#action(now);
    this.#refuse(now);
    if (w.pressed('quick')) this.#openQuick(now);
    this.#gears();
  }

  #reset() {
    this.quick.close();
    this.actionAt = this.enterAt = 0;
    this.#setHold(null);
  }

  // ------------------------------------------------------------------ partida
  /** Só a partida: liga a qualquer momento, desliga com o carro parado. */
  #ignition() {
    const g = this.game, c = g.controller;
    if (g.garages.seated) return g.toggleIgnition();
    if (!g.player.inVehicle) return;
    if (c.engineOn && c.speedMs > 0.5) return g.hud.message('Pare o carro para desligar o motor', 1.5);
    g.toggleIgnition();
  }

  // ------------------------------------------------------------------ ação do momento
  #replan(now) {
    const g = this.game, taxiOffer = visible('#taxi-accept'), ownVehicle = this.wheel.resolved.bindings.vehicle !== undefined;
    this.planAt = now;
    this.plan = planActions(this.rawActions(), { taxiOffer, ownVehicle });
    const { context, vehicle } = this.plan;
    const offer = context === TAXI_ACCEPT ? g.taxi.offer?.id : context === 'entrega-aceitar' ? g.delivery.offer?.order.id : '';
    const key = [context, offer, vehicle].join('|');
    if (key !== this.planKey) this.planKey = key, this.changedAt = now;
    if (context && !VEHICLE_ACTIONS.has(context)) this.serviceAt = now;
  }

  #action(now) {
    const w = this.wheel;
    if (!w.resolved.holdQuick) {
      if (w.pressed('action')) this.#useAction(now);
      return;
    }
    if (w.pressed('action')) this.actionAt = now;
    if (!this.actionAt) return;
    if (w.held('action')) {
      if (now - this.actionAt >= HOLD_QUICK) this.#openQuick(now);
      return;
    }
    this.actionAt = 0;
    if (!w.consumed.has('action')) this.#useAction(now);
  }

  #useAction(now) {
    const g = this.game, { context } = this.plan;
    if (!context) {
      const quick = this.wheel.quickLabel;
      return void g.hud.message('Nenhuma ação aqui agora' + (quick ? ` · ${quick}: menu rápido` : ''), 1.5);
    }
    if (VEHICLE_ACTIONS.has(context)) {
      if (now - this.serviceAt > AFTER_SERVICE) this.#vehicle();
      return;
    }
    if (now - this.changedAt < NEW_ACTION) return;
    this.serviceAt = now;
    if (context === TAXI_ACCEPT) g.taxi.accept();
    else g.runAction(context);
  }

  /** Entra e sai de carros e do barco (abre a porta e entra em seguida). */
  #vehicle() {
    const g = this.game, { vehicle } = planActions(this.rawActions());
    if (vehicle === 'abrir') g.runAction('abrir'), this.enterAt = performance.now() + DOOR_TIME;
    else if (vehicle) g.runAction(vehicle);
    else if (g.aviation.active) g.aviation.leave();
    else if (g.player.inVehicle) g.hud.message('Pare o carro para sair', 1.5);
    else g.hud.message('Chegue perto da porta do carro', 1.5);
  }

  #autoEnter(now) {
    if (!this.enterAt || now < this.enterAt) return;
    this.enterAt = 0;
    if (this.rawActions().some(a => a[0] === 'entrar')) this.game.runAction('entrar');
  }

  // ------------------------------------------------------------------ recusar e cancelar
  /** Oferta na tela que o botão de recusar dispensa (a mesma ordem do aceitar). */
  get offered() {
    if (this.game.delivery.offer) return 'delivery';
    return visible('#taxi-skip') ? 'taxi' : null;
  }

  /** Serviço em andamento que ele cancela, segurando. */
  get cancellable() {
    if (visible('#taxi-cancel')) return 'taxi';
    return this.game.delivery.order && !this.game.delivery.busy ? 'delivery' : null;
  }

  #refuse(now) {
    const w = this.wheel, g = this.game;
    if (w.pressed('refuse')) {
      const offer = this.offered, target = this.cancellable;
      if (offer) {
        if (now - this.changedAt < NEW_ACTION) return;
        if (offer === 'delivery') g.delivery.refuseOffer();
        else g.taxi.skip(), g.hud.message('Chamada ignorada', 1.2);
        this.planAt = -Infinity;
      } else if (target) this.#setHold({ at: now, target });
    }
    const hold = this.hold;
    if (!hold) return;
    if (this.cancellable !== hold.target) return this.#setHold(null);
    if (!w.held('refuse')) {
      this.#setHold(null);
      return void g.hud.message(`Segure ${w.label('refuse')} para cancelar`, 1.5);
    }
    const t = (now - hold.at) / HOLD_CANCEL;
    this.holdBar.style.width = Math.min(100, t * 100) + '%';
    if (t < 1) return;
    this.#setHold(null);
    w.consume();
    if (hold.target === 'taxi') g.taxi.cancel(true);
    else g.delivery.cancel();
  }

  #setHold(hold) {
    if (!hold && !this.hold) return;
    this.hold = hold;
    if (!this.holdEl) {
      this.holdEl = document.createElement('div');
      this.holdEl.id = 'wheel-hold';
      this.holdEl.innerHTML = '<b></b><div><i></i></div>';
      this.holdBar = this.holdEl.querySelector('i');
      document.body.appendChild(this.holdEl);
    }
    this.holdEl.hidden = !hold;
    if (!hold) return;
    this.holdBar.style.width = '0';
    this.holdEl.firstElementChild.textContent = hold.target === 'delivery' ? 'Continue segurando: cancelar o pedido (a avaliação cai)'
      : this.game.taxi.myReq ? 'Continue segurando: cancelar o pedido de táxi' : 'Continue segurando: cancelar a corrida';
  }

  // ------------------------------------------------------------------ menu rápido
  #openQuick(now) {
    this.actionAt = 0;
    this.#setHold(null);
    this.wheel.consume();
    this.quickAt = now;
    this.quick.show();
  }

  /** O menu rápido lê o volante como a roda lê o controle. */
  #quickInput() {
    const wheel = () => this.input.wheel, any = (...ids) => ids.some(id => wheel().pressed(id));
    const keys = {
      right: () => any('next', 'dpadRight'), left: () => any('prev', 'dpadLeft'), rb: () => any('dpadDown'), lb: () => any('dpadUp'),
      a: () => any('confirm', 'action'), b: () => any('back', 'refuse') || (wheel().pressed('quick') && !any('dpadDown', 'dpadUp')),
    };
    return { axis: () => 0, buttonPressed: name => !!keys[name]?.(), buttonReleased: () => false, buttonHeldMs: () => 0, consumePad: () => wheel().consume(), padCaptured: null };
  }

  #runItem(item) {
    if (item.run === 'work:stop') return this.game.delivery.stopWork();
    this.serviceAt = performance.now();
    this.pad.runItem(item);
  }

  // ------------------------------------------------------------------ câmbio
  /**
   * Marchas pelo volante. Em manual: sequencial (aletas) como sempre. Em automático: a ré nunca engata sozinha;
   * o jogador escolhe pelo botão de ré ou por "descer marcha" parado (e "subir marcha" sai da ré). Com o carro
   * andando, as aletas continuam passando para o manual.
   */
  #gears() {
    const g = this.game, w = this.wheel;
    if (g.playing && g.aviation.active && w.pressed('reverse')) return g.aviation.toggleGear();     // no avião: trem de pouso
    if (!g.playing || !g.player.inVehicle || g.garages.seated) return;
    const c = g.controller, parado = Math.abs(c.state.vf) < 1.5;
    const toReverse = () => { c.setGear(-1); c.onMessage?.('Ré engatada', 1.2); };
    const toDrive = () => { c.setGear(1); c.onMessage?.(c.manual ? 'Primeira marcha' : 'Drive (automático)', 1.2); };
    const blocked = () => c.onMessage?.('Pare o carro para trocar entre ré e frente', 1.5);
    if (w.pressed('reverse')) {
      if (!parado) blocked();
      else if (c.gear === -1) toDrive();
      else toReverse();
      return;
    }
    if (c.manual) {
      if (w.pressed('shiftUp')) c.shiftUp();
      if (w.pressed('shiftDown')) c.shiftDown();
      return;
    }
    if (w.pressed('shiftDown')) {
      if (c.gear >= 0 && c.gear <= 1 && parado) toReverse();
      else if (c.gear !== -1) c.shiftDown();
    }
    if (w.pressed('shiftUp')) {
      if (c.gear === -1) parado ? toDrive() : blocked();
      else c.shiftUp();
    }
  }

  // ------------------------------------------------------------------ mapa
  /** Mapa com o volante: ← → pulam de lugar em lugar, ↑ ↓ dão zoom, confirmar marca o destino. */
  updateMap(dt) {
    const w = this.wheel, map = this.game.gpsMap;
    if (w.pressed('next') || w.pressed('dpadRight')) map.stepPlace(1);
    if (w.pressed('prev') || w.pressed('dpadLeft')) map.stepPlace(-1);
    const zoom = (w.held('dpadUp') ? 1 : 0) - (w.held('dpadDown') ? 1 : 0);
    if (zoom) map.zoomBy(Math.exp(zoom * 1.7 * dt));
    if (w.pressed('confirm')) map.markCenter();
    else if (w.pressed('back') || w.pressed('map')) map.hide();
  }

  // ------------------------------------------------------------------ avisos na tela
  #navLabel() {
    const w = this.wheel, a = w.resolved.linear ? ['prev', 'next'] : ['dpadLeft', 'dpadRight'];
    return a.map(id => w.label(id)).filter(Boolean).join(' / ') || 'o direcional';
  }

  /** Ações do HUD com o botão do volante no lugar da tecla. */
  decorate(actions) {
    const w = this.wheel, { context } = this.plan, vehicle = w.label('vehicle'), quick = w.quickLabel && w.quickLabel + ' (menu)';
    let usedVehicle = false;
    return actions.map(([id, text]) => {
      if (!id) return [id, text, ''];
      if (id === 'partida') return [id, text, w.label('ignition') || quick];
      if (id === context) return [id, text, w.label('action') || quick];
      if (VEHICLE_ACTIONS.has(id) && vehicle && !usedVehicle) return usedVehicle = true, [id, text, vehicle];
      return [id, text, quick];
    });
  }

  /** Muda quando os textos dos botões mudam (o HUD só refaz a lista nessa hora). */
  get actionsKey() {
    return this.active ? this.planKey : '';
  }

  /** Nome do botão nos botões do HUD (o CSS escreve, ver body.wheel-on). */
  #labels() {
    if (!this.active) return;
    const w = this.wheel, quick = w.quickLabel, action = w.label('action') || quick, refuse = w.label('refuse');
    const { context } = this.plan, offered = this.offered, cancel = refuse ? 'segure ' + refuse : quick;
    const set = (selector, text) => {
      const el = document.querySelector(selector);
      if (el && el.dataset.wheel !== text) el.dataset.wheel = text;
    };
    set('#taxi-accept', context === TAXI_ACCEPT ? action : quick);
    set('#taxi-board', context === 'taxi-embarcar' ? action : quick);
    set('#taxi-skip', offered === 'taxi' && refuse ? refuse : quick);
    set('#taxi-cancel', cancel);
    set('#ent-oferta [data-oferta="recusar"]', refuse || quick);
    set('#ent-hud [data-cancelar]', this.cancellable === 'delivery' ? cancel : quick);
    set('#btaxi', w.label('taxi') || quick);
    set('#bchamar', quick);
    set('#frete-abandon', quick);
    set('#tr-close', action);
    set('#pbtn', w.label('pause'));
  }

  help() {
    const w = this.wheel, item = (id, text) => (w.label(id) ? w.label(id) + ' ' + text : '');
    const list = this.game.player?.inVehicle
      ? [item('ignition', 'partida'), item('action', 'ação'), item('refuse', 'recusar (segurar: cancelar)'), item('vehicle', 'sair'),
        w.quickLabel && w.quickLabel + ' menu rápido', w.label('shiftUp') && w.label('shiftUp') + '/' + w.label('shiftDown') + ' marchas', item('camera', 'câmera')]
      : [w.label('vehicle') ? item('vehicle', 'entrar no carro') : item('action', 'entrar no carro / interagir'), w.quickLabel && w.quickLabel + ' menu rápido', item('camera', 'câmera')];
    return list.filter(Boolean).join(' · ');
  }

  /** Barra de dicas nos menus, painéis e no mapa: [[botões], texto]. */
  hints() {
    if (!this.active) return [];
    const w = this.wheel, map = this.game.gpsMap?.open, nav = w.resolved.linear ? ['prev', 'next'] : map ? ['dpadLeft', 'dpadRight'] : ['dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight'];
    const list = map
      ? [[nav, 'Lugares'], [w.resolved.linear ? [] : ['dpadUp', 'dpadDown'], 'Zoom'], [['confirm'], 'Marcar destino'], [['back'], 'Fechar']]
      : this.pad.navigator.focused ? [[nav, 'Mover'], [['confirm'], 'Selecionar'], [['back'], 'Voltar'], [this.pad.navigator.hasTabs ? ['tabPrev', 'tabNext'] : [], 'Abas']] : [];
    return list.map(([ids, text]) => [ids.map(id => w.label(id)).filter(Boolean), text]).filter(([keys]) => keys.length);
  }
}
