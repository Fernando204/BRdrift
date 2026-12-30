import { RADIO_STATIONS } from '../../systems/MusicSystem.js';
import { $ } from '../../utils/Helpers.js';
import { clamp } from '../../utils/MathUtils.js';
import { GamepadNavigator } from '../../ui/GamepadNavigator.js';
import { ActionWheel } from '../../ui/ActionWheel.js';
import { PadHints } from '../../ui/PadHints.js';
import { assignActions, buttonFor, commandFor, helpLine } from './PadMapping.js';

const LOOK_SPEED = 2.4;          // rad/s com o analógico todo inclinado (sensibilidade 1×)
const LOOK_CURVE = 1.6;          // expoente: miras finas perto do centro
const TAP_MS = 350;              // View mais curto que isso troca a câmera; segurando, RS dá zoom
const DOOR_TIME = 550;           // ms entre abrir a porta e entrar sozinho
const STOPPED = 1.2;             // m/s: o mesmo limite que o jogo usa para sair do carro

/**
 * Botões do HUD que só existiam para o mouse/toque e entram na roda: [seletor, ícone, texto (senão, o do botão), confirma].
 * Embarcar, aceitar entrega e descarregar ficam de fora: já são ações do momento.
 */
const HUD_NOW = [
  ['#taxi-accept', '✔', 'Aceitar corrida'],
  ['#taxi-skip', '✖', 'Ignorar chamada'],
  ['#taxi-cancel', '✖', 'Cancelar corrida', true],
  ['#ent-oferta [data-oferta="recusar"]', '✖', 'Recusar entrega'],
  ['#ent-hud [data-cancelar]', '✖', '', true],
  ['#frete-abandon', '✖', '', true],
];
const HUD_SERVICES = [['#btaxi', '🚕'], ['#bchamar', '🚖'], ['#peixes', '🐟']];

const visible = el => !!el && !el.disabled && !el.closest('[hidden]');
const curve = v => Math.sign(v) * Math.abs(v) ** LOOK_CURVE;

/** Situação do jogo para o mapa de comandos do controle (PadMapping). */
export function contextOf(game) {
  if (game.gpsMap?.open) return 'map';
  if (game.gamepadNavigator?.keyboard?.open) return 'keyboard';
  if (!game.playing || game.panelOpen || game.vehicleCustomization?.open) return 'menu';
  if (game.workshop?.active) return 'workshop';
  if (game.garages?.seated) return 'seat';
  if (game.aviation?.active) return 'plane';
  if (game.boating?.active) return game.boating.role === 'pilot' ? 'boat' : 'boatPassenger';
  if (game.player?.inPassengerSeat) return 'passenger';
  if (game.fishing?.onShore) return 'fishing';
  return game.player?.inVehicle ? 'car' : 'foot';
}

/**
 * Controle no padrão Xbox dentro do jogo: lê os botões do InputSystem, descobre a situação e executa o comando do
 * PadMapping. Cuida também da câmera no analógico direito, da roda de ações, das dicas na tela e da vibração.
 */
export class GamepadController {
  /** @param rawActions () => ações do momento, com as teclas (Game) */
  constructor(game, input, rawActions) {
    this.game = game;
    this.input = input;
    this.rawActions = rawActions;
    this.navigator = new GamepadNavigator(game, input);
    this.wheel = new ActionWheel(input, () => this.wheelState(), item => this.runItem(item));
    this.hints = new PadHints(game, input, this);
    this.inMenu = false;
    this.enterAt = 0;             // hora de entrar no carro depois de abrir a porta (0 = nada marcado)
    this.zoomed = false;
    this.lookingBack = false;
    this.last = null;             // velocidade do quadro anterior (vibração nas batidas)
  }

  /** O controle é o que o jogador está usando agora. */
  get active() {
    return !!this.input.gamepad && this.input.source === 'gamepad';
  }

  /** Atualiza a situação do controle (chamado também pelo updateHelp do jogo). Retorna true se mudou. */
  sync() {
    const c = this.input.context, pad = contextOf(this.game), manual = !!this.game.controller?.manual;
    const changed = pad !== c.pad || manual !== c.manual;
    c.pad = pad, c.manual = manual;
    if (changed) this.hints.refreshLabels();
    return changed;
  }

  help() {
    return helpLine(this.input.context.pad, { manual: this.input.context.manual, nitro: !!this.game.nitro?.kit });
  }

  /** Ações do HUD com o botão do controle no lugar da tecla (com o controle em uso). */
  decorate(actions) {
    return this.active ? assignActions(actions, this.input.context.pad, this.input.context).list : actions;
  }

  // ------------------------------------------------------------------ quadro
  update(dt) {
    const { game, input } = this;
    if (this.sync() && input.source === 'gamepad') game.updateHelp();
    this.hints.update();
    if (game.traveling) return void this.#reset();
    if (input.gamepad && input.buttonPressed('start') && this.menuButton()) return void input.consumePad();

    const onWheel = !!game.wheelController?.active, map = game.gpsMap?.open && (this.active || onWheel);
    if (map) this.navigator.release(), onWheel ? game.wheelController.updateMap(dt) : this.#updateMap(dt);
    const inMenu = map || this.navigator.update(dt);
    // o botão que fechou a tela não vira freio de mão, pulo ou pesca no quadro seguinte
    if (this.inMenu && !inMenu) input.consumePad(), input.wheel.consume();
    this.inMenu = inMenu;
    if (inMenu || !input.gamepad || !game.playing) return void this.#reset();

    this.#autoEnter();
    this.#rumble(dt);
    if (this.wheel.update()) return;
    if (visible($('taxi-result')) && (input.buttonPressed('a') || input.buttonPressed('b'))) {
      $('tr-close').click();
      return void input.consumePad();
    }
    if (input.buttonReleased('back')) {
      if (!this.zoomed && input.buttonHeldMs('back') < TAP_MS && !game.boating.active) input.handlers.cam?.();
      this.zoomed = false;
    }
    const context = input.context.pad;
    for (const button of [...input.gamepadPressed]) {
      const command = commandFor(button, context, input.context);
      if (command) this.#run(command);
      if (contextOf(game) !== context) break;     // abriu uma tela, entrou ou saiu do carro
    }
  }

  /** Fora do jogo (menus, viagem): nada pendente nem roda aberta. */
  #reset() {
    this.wheel.close();
    this.enterAt = 0;
    this.last = null;
  }

  /** Menu: pausa e continua; numa tela aberta, fecha. Retorna false para a própria tela tratar (teclado na tela). */
  menuButton() {
    const g = this.game, nav = this.navigator;
    if (nav.keyboard.open || nav.color.open || g.menu.capture) return false;
    if (g.gpsMap.open) return g.gpsMap.hide(), true;
    if (g.panelOpen || g.vehicleCustomization.open) return nav.back(), true;
    if (!g.started || g.workshop.active || !$('loading').hidden) return true;
    if (g.paused) g.resume();
    else this.wheel.close(), g.pause();
    return true;
  }

  // ------------------------------------------------------------------ comandos
  #run(command) {
    const g = this.game, input = this.input;
    switch (command) {
      case 'vehicle': return this.#vehicle();
      case 'context': return this.#context();
      case 'pause': return g.pause();
      case 'wheel': return this.wheel.show();
      case 'click': return void g.vehicleCustomization.interact();
      case 'accel':                                    // motor desligado: o acelerador dá a partida
        if (g.player.inVehicle && !g.controller.engineOn && !(g.controller.startTimer > 0)) g.toggleIgnition();
        return;
      case 'partida':
        if (g.player.inVehicle && g.controller.engineOn && g.controller.speedMs > STOPPED) {
          return g.hud.message('Pare o carro para desligar o motor', 1.5);     // ✚← esbarrado em movimento
        }
        return input.handlers.partida?.();
      case 'edit':
        if (g.session.loggedIn) return g.hud.message('No modo online a pintura é feita na oficina', 2);
        return input.handlers.edit?.();
      // de apertar: os mesmos comandos das teclas; os de segurar (freio de mão, nitro, correr…) são lidos pelo jogo
      case 'sigL': case 'sigR': case 'hazard': case 'up': case 'dn': case 'map': case 'pesca': case 'vooTrem': case 'vooDestino':
        return input.handlers[command]?.();
    }
  }

  /** Ⓨ: entra e sai de carros e do barco. Com a porta fechada, abre e entra em seguida. */
  #vehicle() {
    const g = this.game, { vehicle } = assignActions(this.rawActions(), this.input.context.pad, this.input.context);
    if (vehicle === 'abrir') {
      g.runAction('abrir');
      this.enterAt = performance.now() + DOOR_TIME;
    } else if (vehicle) g.runAction(vehicle);
    else if (g.aviation.active) g.aviation.leave();
    else if (g.player.inVehicle) g.hud.message('Pare o carro para sair', 1.5);
    else if (!g.gym.active && !g.garages.active && !g.club.active && !g.residence.active) g.hud.message('Chegue perto da porta do carro', 1.5);
  }

  #autoEnter() {
    if (!this.enterAt || performance.now() < this.enterAt) return;
    this.enterAt = 0;
    if (this.rawActions().some(a => a[0] === 'entrar')) this.game.runAction('entrar');
  }

  /** Interagir: a ação do momento; dirigindo sem nenhuma, a chamada de táxi na tela ou os faróis. */
  #context() {
    const g = this.game, { context } = assignActions(this.rawActions(), this.input.context.pad, this.input.context);
    if (context) return void g.runAction(context);
    if (this.input.context.pad !== 'car') return;
    if (visible($('taxi-accept'))) g.taxi.accept();
    else this.input.handlers.lights?.();
  }

  // ------------------------------------------------------------------ roda de ações
  wheelState() {
    const g = this.game, c = g.controller, dirigindo = !!g.player.inVehicle;
    const away = g.garages.active || g.garages.stored || g.gym.active || g.club.active || g.residence.active;
    const read = ([selector, icon, text, keep]) => {
      const el = document.querySelector(selector);
      return visible(el) ? { id: selector, icon, text: text || el.textContent.replace(/^[^\p{L}\d]+/u, '').trim(), keep } : null;
    };
    return {
      actions: this.rawActions(),
      hud: HUD_NOW.map(read).filter(Boolean),
      services: HUD_SERVICES.map(read).filter(Boolean),
      noCar: away || g.aboard || g.player.inPassengerSeat,
      plane: g.aviation.active && { gear: !!g.aviation.plane?.flight.config.gear.retract },
      cockpit: g.inCockpit, cabinLight: !!c?.cabinLight,
      lights: c?.activeLights, manual: !!c?.manual, engineOn: !!c?.engineOn, driving: dirigindo,
      city: !!g.world.map?.gps, drift: g.settings.driftMode,
      truck: g.trailer.active, thrusters: !!c?.tuning?.thrusters && dirigindo,
      canEdit: !dirigindo && !g.session.loggedIn && !g.aboard && !g.player.inPassengerSeat, editing: g.editMode,
      hudHidden: g.interfaceHidden, radio: RADIO_STATIONS[g.music?.station],
    };
  }

  runItem({ run }) {
    const at = run.indexOf(':'), kind = run.slice(0, at), id = run.slice(at + 1), g = this.game;
    if (kind === 'act') return void g.runAction(id);
    if (kind === 'key') return void this.input.handlers[id]?.();
    if (id === '#btaxi') return void g.taxi.toggleService();        // estes dois reagem ao toque, não ao clique
    if (id === '#bchamar') return void g.taxi.callTaxi();
    document.querySelector(id)?.click();
  }

  // ------------------------------------------------------------------ mapa
  #updateMap(dt) {
    const { input } = this, map = this.game.gpsMap;
    const x = input.axis('leftX') + input.axis('rightX') + (input.buttonDown('right') ? 1 : 0) - (input.buttonDown('left') ? 1 : 0);
    const y = input.axis('leftY') + input.axis('rightY') + (input.buttonDown('down') ? 1 : 0) - (input.buttonDown('up') && this.mapArmed ? 1 : 0);
    if (!input.buttonDown('up')) this.mapArmed = true;       // o ✚↑ que abriu o mapa não o arrasta
    if (x || y) map.pan(clamp(x, -1, 1) * 620 * dt, clamp(y, -1, 1) * 620 * dt);
    const zoom = input.trigger('rt') - input.trigger('lt');
    if (Math.abs(zoom) > 0.08) map.zoomBy(Math.exp(zoom * 1.7 * dt));
    for (const button of [...input.gamepadPressed]) {
      switch (commandFor(button, 'map')) {
        case 'mark': map.markCenter(); break;
        case 'clear': map.clearDestination(); break;
        case 'center': map.recenter(); break;
        case 'placeNext': map.stepPlace(1); break;
        case 'placePrev': map.stepPlace(-1); break;
        case 'back': map.hide(); break;
      }
      if (!map.open) break;
    }
    if (!map.open) this.mapArmed = false;
  }

  // ------------------------------------------------------------------ câmera
  /** Analógico direito, zoom e olhar para trás; chamado depois da física, antes da câmera do quadro. */
  updateCamera(dt) {
    const { game, input } = this, cam = game.cameraController, settings = game.settings;
    const back = input.padHeld('rightStick') && buttonFor('lookBack', input.context.pad) !== null && game.playing && !this.inMenu;
    if (back !== this.lookingBack) this.lookingBack = back, cam.lookYaw = back ? Math.PI : 0, cam.lookPitch = 0;
    if (back) return void (cam.idleTime = 0);
    if (!input.gamepad || !game.playing || this.wheel.open || game.gpsMap.open || game.panelOpen || game.vehicleCustomization.open) return;
    const x = curve(input.axis('rightX')), y = curve(input.axis('rightY')), speed = settings.gamepadCameraSensitivity * LOOK_SPEED * dt;
    const down = y * (settings.gamepadInvertY ? -1 : 1);       // analógico para baixo = olhar para baixo
    if (game.workshop.active) {
      if (!game.workshop.inService || this.navigator.keyboard.open || this.navigator.color.open) return;
      cam.lookYaw += x * speed;
      cam.lookPitch = clamp(cam.lookPitch + down * speed, -0.35, 0.9);
      const zoom = input.trigger('lt') - input.trigger('rt');
      if (Math.abs(zoom) > 0.08) cam.zoom = clamp(cam.zoom * Math.exp(zoom * 1.2 * dt), 0.5, 2.5);
      return;
    }
    if (input.buttonDown('back') && Math.abs(input.axis('rightY')) > 0.25) {
      cam.zoom = clamp(cam.zoom * Math.exp(input.axis('rightY') * 1.4 * dt), 0.5, 2.5);
      this.zoomed = true;
      return;
    }
    if (!x && !y) return;
    const fp = game.player.firstPerson;
    if (!game.player.inVehicle && !game.aboard && !game.garages.seated) {   // a pé e de carona: a mira
      fp.yaw -= x * speed;
      fp.pitch = clamp(fp.pitch - down * speed, -1.55, 1.55);
      return;
    }
    cam.idleTime = 0;
    if (cam.mode === 1 && !game.boating.active) {               // dentro do carro
      cam.lookYaw = clamp(cam.lookYaw - x * speed, -2.6, 2.6);
      cam.lookPitch = clamp(cam.lookPitch - down * speed, -0.6, 0.6);
    } else {                                                     // de fora: a câmera dá a volta no veículo
      cam.lookYaw += x * speed;
      cam.lookPitch = clamp(cam.lookPitch + down * speed, -0.35, 0.9);
    }
  }

  // ------------------------------------------------------------------ vibração e conexão
  vibrate(strong, weak, duration) {
    if (!this.active || this.game.settings.gamepadRumble === false) return;
    const motor = this.input.gamepad.vibrationActuator;
    try {
      motor?.playEffect?.('dual-rumble', { startDelay: 0, duration, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
    } catch { /* navegador sem vibração */ }
  }

  /** Batida (a velocidade muda de uma vez), nitro e peixe na linha. */
  #rumble(dt) {
    const g = this.game, s = g.player.inVehicle ? g.controller.state : null, before = this.last;
    if (s && before && Math.hypot(s.x - before.x, s.z - before.z) < 5) {
      const jolt = Math.hypot(s.vx - before.vx, s.vz - before.vz) - 25 * dt;
      if (jolt > 1.5) this.vibrate(Math.min(1, 0.35 + jolt / 14), Math.min(1, jolt / 10), 220);
    }
    this.last = s ? { x: s.x, z: s.z, vx: s.vx, vz: s.vz } : null;
    const nitro = !!s && g.controller.nitroOn, bite = g.fishing.state === 'bite', now = performance.now();
    if ((nitro || bite) && now > (this.buzzAt || 0)) this.buzzAt = now + 180, this.vibrate(bite ? 0.6 : 0.12, bite ? 0.9 : 0.3, 200);
  }

  /** Controle ligou ou desligou (ficou sem pilha): no meio do jogo, pausa em vez de deixar o carro solto. */
  onConnection(pad) {
    const g = this.game;
    this.hints.connection(pad);
    if (pad || this.input.source !== 'gamepad') return;
    this.#reset();
    this.navigator.release();
    if (g.playing && !g.panelOpen && !g.workshop.active) {
      if (g.gpsMap.open) g.gpsMap.hide();
      g.pause();
    }
    g.iface.toast('Controle desconectado: ligue de novo ou use o teclado e o mouse');
  }

  /** Teclado/mouse ↔ controle: troca as dicas na hora. */
  onSourceChange() {
    if (this.input.source !== 'gamepad') this.wheel.close();
    this.hints.sourceChanged();
  }
}
