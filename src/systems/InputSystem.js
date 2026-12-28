import { storage } from '../utils/Helpers.js';
import { STORAGE_KEYS } from '../utils/Constants.js';
import { WheelInput } from '../input/wheel/WheelInput.js';
import { PAD_BUTTONS, padLabel } from '../input/gamepad/PadMapping.js';

/** Ações do jogo: [id, descrição, [tecla principal, tecla alternativa]]. */
export const ACTIONS = [
  ['accel', 'Acelerar', ['KeyW', 'ArrowUp']],
  ['brake', 'Frear / r\xE9', ['KeyS', 'ArrowDown']],
  ['left', 'Virar \xE0 esquerda', ['KeyA', 'ArrowLeft']],
  ['right', 'Virar \xE0 direita', ['KeyD', 'ArrowRight']],
  ['run', 'Correr', ['ShiftLeft', '']],
  ['hb', 'Freio de m\xE3o', ['Space', '']],
  // o Shift esquerdo j\xE1 sobe marcha (e corre a p\xE9): o nitro fica no Z, e d\xE1 para trocar em Controles
  ['nitro', 'Nitro (segurar)', ['KeyZ', '']],
  ['sigL', 'Seta esquerda', ['KeyQ', '']],
  ['sigR', 'Seta direita', ['KeyE', '']],
  ['hazard', 'Pisca-alerta', ['KeyH', '']],
  ['lights', 'Far\xF3is', ['KeyL', '']],
  ['cabine', 'Luz interna (1ª pessoa)', ['KeyK', '']],
  ['night', 'Dia / noite', ['KeyN', '']],
  ['cam', 'Trocar c\xE2mera', ['KeyC', '']],
  ['reset', 'Voltar \xE0 pista', ['KeyR', '']],
  ['map', 'Mapa / GPS', ['KeyM', '']],
  ['paint', 'Trocar pintura', ['KeyP', '']],
  ['up', 'Subir marcha', ['ShiftLeft', 'KeyF']],
  ['dn', 'Descer marcha', ['ControlLeft', 'KeyV']],
  ['man', 'Manual / autom\xE1tico', ['KeyT', '']],
  ['edit', 'Modo de edição', ['KeyX', '']],
  ['acao', 'Porta / entrar / sair', ['KeyG', '']],
  ['abertura', 'Abrir / fechar portas e cap\xF4', ['KeyO', '']],
  ['partida', 'Dar partida / desligar', ['KeyI', '']],
  ['modo', 'Modo normal / drift', ['KeyB', '']],
  ['carreta', 'Engatar / desengatar carreta', ['KeyJ', '']],
  ['jato', 'Ultra propulsores (ligar / desligar)', ['KeyU', '']],
  ['pesca', 'Pesca: fisgar / puxar a linha', ['Space', '']],
  ['vooPotMais', 'Avião: mais potência', ['KeyW', '']],
  ['vooPotMenos', 'Avião: menos potência (em zero, freia)', ['KeyS', '']],
  ['vooSobe', 'Avião: puxar o nariz (sobe)', ['ArrowDown', 'Numpad5']],
  ['vooDesce', 'Avião: baixar o nariz (desce)', ['ArrowUp', 'Numpad8']],
  ['vooEsq', 'Avião: rolar à esquerda', ['ArrowLeft', 'Numpad4']],
  ['vooDir', 'Avião: rolar à direita', ['ArrowRight', 'Numpad6']],
  ['vooLemeE', 'Avião: leme à esquerda', ['KeyA', '']],
  ['vooLemeD', 'Avião: leme à direita', ['KeyD', '']],
  ['vooFreio', 'Avião: frear as rodas', ['Space', '']],
  ['vooTrem', 'Avião: trem de pouso (no ar)', ['KeyG', '']],
  ['vooDestino', 'Avião: próximo destino', ['KeyB', '']],
  ['radioEstacao', 'Rádio: trocar estação', ['Comma', '']],
  ['radioMusica', 'Rádio: próxima música', ['Period', '']],
  ['aceitar', 'Convite de amigo: aceitar', ['Digit1', '']],
  ['recusar', 'Convite de amigo: recusar', ['Digit2', '']],
  ['hud', 'Ocultar / mostrar a interface', ['Digit9', 'Numpad9']],
  ['diag', 'Painel de desempenho', ['F3', '']],
];

const KEY_NAMES = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Espa\xE7o',
  ShiftLeft: 'Shift', ControlLeft: 'Ctrl', AltLeft: 'Alt', Enter: 'Enter', Tab: 'Tab', Backquote: '`',
  Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
};
const PREVENT_DEFAULT = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F3'];
const normalizeCode = code => (code === 'ShiftRight' ? 'ShiftLeft' : code === 'ControlRight' ? 'ControlLeft' : code);
/** Ação do teclado → comando do volante; e as que, sem botão, estão no menu rápido dele. */
const WHEEL_COMMANDS = {
  acao: 'action', partida: 'ignition', cam: 'camera', nitro: 'nitro', up: 'shiftUp', dn: 'shiftDown', hb: 'handbrake',
  lights: 'lights', sigL: 'sigL', sigR: 'sigR', hazard: 'hazard', map: 'map', vooSobe: 'shiftUp', vooDesce: 'shiftDown', vooTrem: 'reverse',
};
const QUICK_COMMANDS = new Set(['partida', 'cam', 'lights', 'sigL', 'sigR', 'hazard', 'map', 'man', 'reset', 'modo', 'cabine', 'carreta', 'jato', 'paint', 'night', 'hud', 'radioEstacao', 'radioMusica', 'vooDestino']);
const PAD_NAMES = Object.keys(PAD_BUTTONS);
const PAD_AWAKE_AXIS = 0.2, PAD_AWAKE_TRIGGER = 0.12;   // abaixo disso é ruído: não troca as dicas para o controle
const SAMPLE_MS = 12;                                    // leitura do controle entre um quadro e outro
const MOUSE_QUIET_MS = 400;                              // mouse logo depois do controle (esbarrão, Steam): ignora

/** O botão conta como apertado? Os gatilhos são analógicos: só depois da metade. */
function isPressed(pad, index) {
  const button = pad.buttons?.[index];
  if (!button) return false;
  if (index === PAD_BUTTONS.lt || index === PAD_BUTTONS.rt) return (button.value ?? (button.pressed ? 1 : 0)) > 0.5;
  return button.pressed || (button.value || 0) > 0.5;
}

export function applyDeadzone(value, deadzone) {
  const magnitude = Math.abs(value);
  if (magnitude <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (magnitude - deadzone) / (1 - deadzone));
}

/** Zona morta circular de um analógico (a câmera não "gruda" nos eixos): escreve em out[i] e out[i + 1]. */
export function applyRadialDeadzone(x, y, deadzone, out, i = 0) {
  const length = Math.hypot(x, y);
  const k = length <= deadzone ? 0 : Math.min(1, (length - deadzone) / (1 - deadzone)) / length;
  out[i] = x * k;
  out[i + 1] = y * k;
  return out;
}

/**
 * Teclado, toque e Gamepad API. Mantém bindings, lê analógicos/gatilhos uma vez por quadro e dispara
 * ações pontuais (faróis, câmera...) quando o jogo está em andamento.
 */
export class InputSystem {
  constructor(settings = null, wheel = null) {
    this.down = {};                          // código da tecla (ou "@ação" para toque) -> pressionada
    this.defaults = Object.fromEntries(ACTIONS.map(a => [a[0], a[2]]));
    this.bindings = Object.fromEntries(ACTIONS.map(a => [a[0], a[2].slice()]));
    const saved = storage.get(STORAGE_KEYS.bindings, null);
    if (saved) for (const id in this.defaults) if (Array.isArray(saved[id]) && saved[id].length === 2) this.bindings[id] = saved[id].map(String);

    this.handlers = {};                      // ação -> função (ações pontuais)
    this.interceptor = null;                 // (código, evento) => true se consumiu a tecla
    this.onEscape = null;
    this.isPlaying = () => false;            // ações e preventDefault só durante o jogo
    this.settings = settings;
    this.gamepad = null;
    this.gamepadButtons = [];
    this.gamepadPressed = new Set();
    this.gamepadReleased = new Set();
    this.gamepadSince = [];                  // quando cada botão desceu (ms)
    this.padConsumed = new Set();            // botões que valem como soltos até o jogador soltá-los (fecharam um menu)
    this.padCaptured = null;                 // Set: botões em uso por outra tela (roda de ações), fora da direção
    this.padSeen = new Map();                // índice do pad -> botões apertados na última leitura
    this.padActiveAt = -Infinity;
    this.wheelActiveAt = -Infinity;
    this.padTapped = new Set();              // apertados em algum momento desde o último quadro (samplePad)
    this.sampler = null;
    this.source = 'keyboard';
    this.context = { driving: false };
    this.context.boating = false;
    this.context.fishing = false;
    this.context.pad = 'menu';               // situação do controle (PadMapping): carro, a pé, barco, menu…
    this.context.manual = false;
    this.onGamepadChange = null;
    this.onSourceChange = null;
    this.axes = [0, 0, 0, 0];
    this.wheel = wheel || new WheelInput();   // volantes e controles com mapeamento próprio (perfil calibrado)
    this.connectedPads = [];
    this.onUpdate = null;                    // () => void, depois de cada leitura (painel do volante)
    this.movementInput = { forward: 0, right: 0 };

    this.releaseAll = this.releaseAll.bind(this);
    addEventListener('keydown', this.#onKeyDown);
    addEventListener('keyup', this.#onKeyUp);
    addEventListener('blur', this.releaseAll);
    addEventListener('gamepadconnected', this.#onGamepadConnected);
    addEventListener('gamepaddisconnected', this.#onGamepadDisconnected);
    addEventListener('pointerdown', this.#onPointerActivity, true);
    addEventListener('pointermove', this.#onPointerActivity, true);
    addEventListener('mousemove', this.#onMouseActivity, true);
    addEventListener('wheel', this.#onMouseActivity, true);
  }

  /** A ação está ativa por teclado, toque ou controle. */
  isDown(action) {
    return this.value(action) > 0;
  }

  /** Valor analógico (0..1) ou digital de uma ação existente. */
  value(action) {
    const keyboard = this.bindings[action].some(code => code && this.down[code]) || !!this.down['@' + action] ? 1 : 0;
    const driving = this.context.driving;
    if (action === 'run' && !driving && !this.context.fishing && (this.padHeld('a') || this.padHeld('leftStick'))) return 1;
    if (action === 'hb' && (driving ? this.padHeld('a') || this.padHeld('rb') : this.padHeld('x'))) return 1;   // a pé: pular
    if (action === 'nitro' && driving && this.padHeld('lb')) return 1;
    const w = this.context.driving && this.wheel.active ? this.wheel.out : null;
    if (action === 'hb' && w && w.handbrake > 0.5) return 1;
    let pad = 0;
    if (action === 'pesca' && (this.context.boating || this.context.fishing)) pad = this.padHeld('a') ? 1 : 0;
    if (action === 'accel') pad = this.context.driving ? Math.max(this.trigger('rt'), w ? w.throttle : 0) : Math.max(0, this.movement().forward);
    else if (action === 'brake') pad = this.context.driving ? Math.max(this.trigger('lt'), w ? w.brake : 0) : Math.max(0, -this.movement().forward);
    else if (action === 'left') pad = this.context.driving ? Math.max(0, -this.axis('leftX'), w ? -w.steer : 0) : Math.max(0, -this.movement().right);
    else if (action === 'right') pad = this.context.driving ? Math.max(0, this.axis('leftX'), w ? w.steer : 0) : Math.max(0, this.movement().right);
    return Math.max(keyboard, pad);
  }

  /** Pads que o navegador mostra agora (a API pode estar bloqueada pela página que embute o jogo). */
  #readPads() {
    try {
      const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      return Array.from(pads || []).filter(pad => pad?.connected);
    } catch {
      return [];
    }
  }

  /**
   * Com o PC lento um quadro passa de 100 ms, e um toque rápido começa e termina entre dois deles: a leitura por quadro
   * não o veria. Esta roda num temporizador, só com um controle conectado, e guarda esses toques para o próximo quadro.
   */
  samplePad() {
    const pad = this.gamepad && this.#readPads().find(p => p.index === this.gamepad.index);
    if (pad) for (const name of PAD_NAMES) if (isPressed(pad, PAD_BUTTONS[name])) this.padTapped.add(name);
  }

  #sample(on) {
    if (on === !!this.sampler) return;
    clearInterval(this.sampler);
    this.sampler = on ? setInterval(() => this.samplePad(), SAMPLE_MS) : null;
    this.sampler?.unref?.();                 // nos testes (Node) não segura o processo
  }

  /** Controle em uso: continua o mesmo até alguém apertar um botão em outro (dispositivo fantasma, segundo controle). */
  #choosePad(standard) {
    let current = null, woke = null, currentWoke = false;
    for (const pad of standard) {
      let mask = 0;
      const buttons = pad.buttons || [];
      for (let i = 0; i < buttons.length && i < 31; i++) if (buttons[i].pressed || (buttons[i].value || 0) > 0.5) mask |= 1 << i;
      const pressedNow = (mask & ~(this.padSeen.get(pad.index) || 0)) !== 0;
      this.padSeen.set(pad.index, mask);
      if (pad.index === this.gamepad?.index) current = pad, currentWoke = pressedNow;
      else if (pressedNow && !woke) woke = pad;
    }
    if (current && (!woke || currentWoke)) return current;
    return woke || standard.find(pad => /xbox|xinput/i.test(pad.id)) || standard[0] || null;
  }

  /** Lê o controle uma vez por quadro. Mantém apenas o controle local ativo entre vários conectados. */
  update() {
    const connected = this.#readPads();
    this.connectedPads = connected;
    this.wheel.update(connected);
    // o caminho do controle padrão só enxerga o que não é volante: o volante tem pipeline e perfil próprios
    const selected = this.#choosePad(connected.filter(pad => !this.wheel.owns(pad)));
    const changed = selected?.index !== this.gamepad?.index || !!selected !== !!this.gamepad;
    // SEMPRE a leitura deste quadro: no Chrome e no Edge cada getGamepads() devolve objetos novos e os antigos ficam
    // congelados. Guardar o primeiro (só trocando quando mudava o índice) deixava o controle "conectado", mas sem efeito.
    this.gamepad = selected;
    if (changed) {
      this.gamepadButtons = [];
      this.padTapped.clear();
      this.onGamepadChange?.(this.gamepad);
      this.#setSource(this.gamepad ? 'gamepad' : 'keyboard');
    }

    this.#sample(!!this.gamepad);
    this.gamepadPressed.clear();
    this.gamepadReleased.clear();
    if (this.gamepad) {
      const now = performance.now();
      for (const name of PAD_NAMES) {
        const index = PAD_BUTTONS[name];
        const down = isPressed(this.gamepad, index) || (this.padTapped.has(name) && !this.gamepadButtons[index]);
        if (down && !this.gamepadButtons[index]) this.gamepadPressed.add(name), this.gamepadSince[index] = now;
        else if (!down && this.gamepadButtons[index]) this.gamepadReleased.add(name);
        if (!down) this.padConsumed.delete(name);
        this.gamepadButtons[index] = down;
      }
      this.padTapped.clear();
      const dz = this.deadzone, axes = this.gamepad.axes || [];
      this.axes[0] = applyDeadzone(axes[0] || 0, dz);
      this.axes[1] = applyDeadzone(axes[1] || 0, dz);
      applyRadialDeadzone(axes[2] || 0, axes[3] || 0, dz, this.axes, 2);
      if (this.gamepadPressed.size || this.axes.some(axis => Math.abs(axis) > PAD_AWAKE_AXIS)
        || this.trigger('lt') > PAD_AWAKE_TRIGGER || this.trigger('rt') > PAD_AWAKE_TRIGGER) {
        this.padActiveAt = now;
        this.#setSource('gamepad');
      }
    } else {
      this.axes.fill(0);
      this.gamepadButtons = [];
      this.padConsumed.clear();
    }
    if (this.wheel.activity) this.wheelActiveAt = performance.now(), this.#setSource('wheel');
    this.onUpdate?.();
  }

  get deadzone() {
    return Math.max(0, Math.min(0.5, Number(this.settings?.gamepadDeadzone ?? 0.16)));
  }

  axis(name) {
    const index = { leftX: 0, leftY: 1, rightX: 2, rightY: 3 }[name];
    return index === undefined ? 0 : this.axes[index];
  }

  trigger(name) {
    if (!this.gamepad) return 0;
    const button = this.gamepad.buttons?.[PAD_BUTTONS[name]];
    return Math.max(0, Math.min(1, button?.value ?? (button?.pressed ? 1 : 0)));
  }

  /** Botão fisicamente apertado. */
  buttonDown(name) {
    const index = PAD_BUTTONS[name];
    return index !== undefined && !!this.gamepadButtons[index];
  }

  /** Botão apertado e livre para a direção (não fechou um menu agora nem está em uso pela roda de ações). */
  padHeld(name) {
    return this.buttonDown(name) && !this.padConsumed.has(name) && !this.padCaptured?.has(name);
  }

  buttonPressed(name) {
    return this.gamepadPressed.has(name);
  }

  buttonReleased(name) {
    return this.gamepadReleased.has(name);
  }

  /** Há quantos ms o botão está (ou esteve, no quadro em que soltou) apertado. */
  buttonHeldMs(name) {
    return performance.now() - (this.gamepadSince[PAD_BUTTONS[name]] ?? performance.now());
  }

  /** Os botões apertados agora só voltam a valer depois de soltos (o Ⓐ que fechou um menu não puxa o freio de mão). */
  consumePad() {
    for (const name of PAD_NAMES) if (this.buttonDown(name)) this.padConsumed.add(name);
    this.gamepadPressed.clear();
  }

  /** Nitro no botão do volante, só acima de 50 km/h (no controle é o LB, em value('nitro')). */
  nitroButtonDown(driving, speedKmh) {
    return !!(driving && speedKmh > 50 && this.wheel.active && this.wheel.held('nitro'));
  }

  /** Tecla da ação ou botão de toque ("@ação") pressionado (sem o controle). */
  held(action, touch = true) {
    return this.bindings[action].some(code => code && this.down[code]) || (touch && !!this.down['@' + action]);
  }

  /** Botão de toque da ação pressionado (só o toque). */
  touched(action) {
    return !!this.down['@' + action];
  }

  /**
   * Movimento a pé (frente/trás, esquerda/direita), de -1 a 1.
   * @param touchSides false: ◀ ▶ da tela de toque não entram no movimento (em 1ª pessoa eles giram a visão)
   */
  movement(touchSides = true) {
    const forward = -this.axis('leftY') + (this.held('accel') ? 1 : 0) - (this.held('brake') ? 1 : 0);
    const right = this.axis('leftX') + (this.held('right', touchSides) ? 1 : 0) - (this.held('left', touchSides) ? 1 : 0);
    this.movementInput.forward = Math.max(-1, Math.min(1, forward));
    this.movementInput.right = Math.max(-1, Math.min(1, right));
    return this.movementInput;
  }

  on(action, handler) {
    this.handlers[action] = handler;
  }

  releaseAll() {
    for (const k in this.down) this.down[k] = 0;
  }

  /** Botão de toque que fica "pressionado" enquanto o dedo está em cima (acelerar, frear, virar). */
  bindHoldButton(element, action) {
    const key = '@' + action;
    element.addEventListener('pointerdown', e => { this.down[key] = 1; e.preventDefault(); });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) element.addEventListener(type, () => { this.down[key] = 0; });
  }

  // ------------------------------------------------------------------ nomes e reconfiguração
  keyName(code) {
    return code ? KEY_NAMES[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ') : '—';
  }

  /** Nome da tecla principal de uma ação (para textos de ajuda). */
  label(action) {
    if (this.source === 'wheel' && this.wheel.active) {
      const label = this.wheel.label(WHEEL_COMMANDS[action]);
      if (label) return label;
      if (QUICK_COMMANDS.has(action) && this.wheel.quickLabel) return this.wheel.quickLabel + ' (menu)';
      if (action === 'accel' || action === 'brake') return 'Pedal';
      if (action === 'left' || action === 'right') return 'Volante';
    }
    if (this.source === 'gamepad' && this.gamepad) {
      return padLabel(action, this.context.pad, this.context);
    }
    return this.keyName(this.bindings[action].find(c => c) || '');
  }

  /** Associa a tecla a (ação, posição); se ela já era usada em outra ação, remove de lá. Retorna aviso ou "". */
  rebind(action, slot, code) {
    let notice = '';
    if (code === 'Delete' || code === 'Backspace') this.bindings[action][slot] = '';
    else {
      for (const [id, description] of ACTIONS) {
        this.bindings[id].forEach((c, i) => {
          if (c === code && !(id === action && i === slot)) {
            this.bindings[id][i] = '';
            if (id !== action) notice = this.keyName(code) + ' foi movida de “' + description + '”.';
          }
        });
      }
      this.bindings[action][slot] = code;
    }
    this.save();
    return notice;
  }

  resetBindings() {
    for (const [id, , keys] of ACTIONS) this.bindings[id] = keys.slice();
    this.save();
  }

  save() {
    storage.set(STORAGE_KEYS.bindings, this.bindings);
  }

  // ------------------------------------------------------------------ eventos
  #onKeyDown = e => {
    const code = normalizeCode(e.code);
    if (this.interceptor && this.interceptor(code, e)) return;
    if (code === 'Escape') {
      if (!e.repeat) this.onEscape?.();
      return;
    }
    this.down[code] = 1;
    this.#setSource('keyboard');
    const playing = this.isPlaying();
    if (playing && !e.repeat) {
      for (const action in this.handlers) if (this.bindings[action].includes(code)) this.handlers[action]();
    }
    if (playing && PREVENT_DEFAULT.includes(code)) e.preventDefault();
  };

  #onKeyUp = e => {
    this.down[normalizeCode(e.code)] = 0;
  };

  #onGamepadConnected = e => {
    if (!this.gamepad && !this.wheel.owns(e.gamepad)) {
      this.gamepad = e.gamepad;
      this.onGamepadChange?.(this.gamepad);
      this.#setSource('gamepad');
    }
  };

  #onGamepadDisconnected = e => {
    if (this.gamepad?.index === e.gamepad.index) {
      this.gamepad = null;
      this.gamepadButtons = [];
      this.axes.fill(0);
      this.onGamepadChange?.(null);
      if (this.source === 'gamepad') this.#setSource('keyboard');
    }
  };

  #onPointerActivity = e => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (e.type === 'pointermove') return void this.#onMouseActivity({ type: 'mousemove', movementX: e.movementX, movementY: e.movementY });
    this.#setSource('keyboard');
  };

  /** Mouse mexido de verdade: o Chrome repete mousemove parado quando a página muda embaixo do ponteiro. */
  #onMouseActivity = e => {
    if (e?.type === 'mousemove' && !e.movementX && !e.movementY) return;
    if (this.source === 'gamepad' && performance.now() - this.padActiveAt < MOUSE_QUIET_MS) return;
    if (this.source === 'wheel' && performance.now() - this.wheelActiveAt < MOUSE_QUIET_MS) return;
    this.#setSource('keyboard');
  };

  #setSource(source) {
    if (this.source === source) return;
    this.source = source;
    this.onSourceChange?.(source);
  }

  dispose() {
    this.#sample(false);
    removeEventListener('keydown', this.#onKeyDown);
    removeEventListener('keyup', this.#onKeyUp);
    removeEventListener('blur', this.releaseAll);
    removeEventListener('gamepadconnected', this.#onGamepadConnected);
    removeEventListener('gamepaddisconnected', this.#onGamepadDisconnected);
    removeEventListener('pointerdown', this.#onPointerActivity, true);
    removeEventListener('pointermove', this.#onPointerActivity, true);
    removeEventListener('mousemove', this.#onMouseActivity, true);
    removeEventListener('wheel', this.#onMouseActivity, true);
  }
}
