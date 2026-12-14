import { storage } from '../utils/Helpers.js';
import { STORAGE_KEYS } from '../utils/Constants.js';
import { WheelInput } from '../input/wheel/WheelInput.js';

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
  ['partida', 'Dar partida / desligar', ['KeyI', '']],
  ['modo', 'Modo normal / drift', ['KeyB', '']],
  ['carreta', 'Engatar / desengatar carreta', ['KeyJ', '']],
  ['jato', 'Ultra propulsores (ligar / desligar)', ['KeyU', '']],
  ['pesca', 'Pescar / puxar a linha (barco)', ['Space', '']],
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
const GAMEPAD_BUTTONS = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7,
  back: 8, start: 9, leftStick: 10, rightStick: 11,
  up: 12, down: 13, left: 14, right: 15,
};
const GAMEPAD_LABELS = {
  accel: 'RT', brake: 'LT', left: 'LS ←', right: 'LS →', run: 'LS', hb: 'LB',
  nitro: 'A', up: 'B', dn: 'X', acao: 'A', partida: 'A',
  cam: 'RS', map: 'View', pesca: 'A',
};

export function applyDeadzone(value, deadzone) {
  const magnitude = Math.abs(value);
  if (magnitude <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (magnitude - deadzone) / (1 - deadzone));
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
    this.source = 'keyboard';
    this.context = { driving: false };
    this.context.boating = false;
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
    if (action === 'run' && this.buttonDown('leftStick')) return 1;
    if (action === 'hb' && this.context.driving && this.buttonDown('lb')) return 1;
    const w = this.context.driving && this.wheel.active ? this.wheel.out : null;
    if (action === 'hb' && w && w.handbrake > 0.5) return 1;
    let pad = 0;
    if (action === 'pesca' && this.context.boating) pad = this.buttonDown('a') ? 1 : 0;
    if (action === 'accel') pad = this.context.driving ? Math.max(this.trigger('rt'), w ? w.throttle : 0) : Math.max(0, this.movement().forward);
    else if (action === 'brake') pad = this.context.driving ? Math.max(this.trigger('lt'), w ? w.brake : 0) : Math.max(0, -this.movement().forward);
    else if (action === 'left') pad = this.context.driving ? Math.max(0, -this.axis('leftX'), w ? -w.steer : 0) : Math.max(0, -this.movement().right);
    else if (action === 'right') pad = this.context.driving ? Math.max(0, this.axis('leftX'), w ? w.steer : 0) : Math.max(0, this.movement().right);
    return Math.max(keyboard, pad);
  }

  /** Lê o controle uma vez por quadro. Mantém apenas o controle local ativo entre vários conectados. */
  update() {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const connected = Array.from(pads || []).filter(pad => pad?.connected);
    this.connectedPads = connected;
    this.wheel.update(connected);
    // o caminho do controle padrão só enxerga o que não é volante: o volante tem pipeline e perfil próprios
    const standard = connected.filter(pad => !this.wheel.owns(pad));
    let selected = standard.find(pad => pad.index === this.gamepad?.index);
    if (!selected && standard.length) {
      selected = standard.find(pad => /xbox|xinput/i.test(pad.id)) || standard[0];
    }
    if (selected?.index !== this.gamepad?.index || !!selected !== !!this.gamepad) {
      this.gamepad = selected || null;
      this.gamepadButtons = [];
      this.onGamepadChange?.(this.gamepad);
      this.#setSource(this.gamepad ? 'gamepad' : 'keyboard');
    }

    this.gamepadPressed.clear();
    if (this.gamepad) {
      const buttons = this.gamepad.buttons || [];
      for (const [name, index] of Object.entries(GAMEPAD_BUTTONS)) {
        const button = buttons[index];
        const down = !!button && (button.pressed || (button.value || 0) > 0.5);
        if (down && !this.gamepadButtons[index]) this.gamepadPressed.add(name);
        this.gamepadButtons[index] = down;
      }
      const dz = this.deadzone;
      this.axes[0] = applyDeadzone(this.gamepad.axes?.[0] || 0, dz);
      this.axes[1] = applyDeadzone(this.gamepad.axes?.[1] || 0, dz);
      this.axes[2] = applyDeadzone(this.gamepad.axes?.[2] || 0, dz);
      this.axes[3] = applyDeadzone(this.gamepad.axes?.[3] || 0, dz);
      if (this.gamepadPressed.size || this.axes.some(axis => Math.abs(axis) > 0.08) || this.trigger('lt') > 0.08 || this.trigger('rt') > 0.08) {
        this.#setSource('gamepad');
      }
    } else {
      this.axes.fill(0);
      this.gamepadButtons = [];
    }
    if (this.wheel.activity) this.#setSource('wheel');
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
    const button = this.gamepad.buttons?.[GAMEPAD_BUTTONS[name]];
    return Math.max(0, Math.min(1, button?.value ?? (button?.pressed ? 1 : 0)));
  }

  buttonDown(name) {
    const index = GAMEPAD_BUTTONS[name];
    return index !== undefined && !!this.gamepadButtons[index];
  }

  buttonPressed(name) {
    return this.gamepadPressed.has(name);
  }

  nitroButtonDown(driving, speedKmh) {
    return !!(driving && speedKmh > 50 && ((this.gamepad && this.buttonDown('a')) || (this.wheel.active && this.wheel.held('nitro'))));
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
      const id = { acao: 'action', partida: 'ignition', cam: 'camera', nitro: 'nitro', up: 'shiftUp', dn: 'shiftDown', hb: 'handbrake', menu: 'pause' }[action];
      const n = id && this.wheel.profile?.buttons[id];
      if (Number.isInteger(n)) return 'Botão ' + (n + 1);
      if (action === 'accel' || action === 'brake') return 'Pedal';
      if (action === 'left' || action === 'right') return 'Volante';
    }
    if (this.source === 'gamepad' && this.gamepad) {
      if (action === 'acao') return this.context.driving ? 'Ⓨ' : 'Ⓐ';
      return GAMEPAD_LABELS[action] || this.keyName(this.bindings[action].find(c => c) || '');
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
    if (!e.pointerType || e.pointerType === 'mouse') this.#setSource('keyboard');
  };

  #onMouseActivity = () => this.#setSource('keyboard');

  #setSource(source) {
    if (this.source === source) return;
    this.source = source;
    this.onSourceChange?.(source);
  }

  dispose() {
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
