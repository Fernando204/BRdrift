const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([type="color"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const WHEEL_NAV = { up: 'dpadUp', down: 'dpadDown', left: 'dpadLeft', right: 'dpadRight', a: 'confirm', b: 'back' };

export class GamepadNavigator {
  constructor(game, input) {
    this.game = game;
    this.input = input;
    this.focused = null;
    this.repeatDirection = '';
    this.repeatTimer = 0;
    this.horizontalRepeatDirection = '';
    this.horizontalRepeatTimer = 0;
    this.keyboard = null;
    this.textTarget = null;
    this.shifted = false;
  }

  get active() {
    return !!this.#roots().length;
  }

  /** Botão do controle ou o comando equivalente do volante (direcional, confirmar, voltar) pela borda de subida. */
  #pressed(name) {
    if (this.input.buttonPressed(name)) return true;
    const w = this.input.wheel, id = WHEEL_NAV[name];
    return !!id && w.active && w.pressed(id);
  }

  update(dt) {
    const roots = this.#roots();
    if ((!this.input.gamepad && !this.input.wheel.active) || !roots.length) {
      this.#setFocused(null);
      return false;
    }

    const candidates = this.#candidates(roots);
    if (!candidates.length) return true;
    if (!candidates.includes(this.focused)) this.#setFocused(candidates[0]);

    if (this.#pressed('up') || this.#pressed('down')) {
      this.#move(this.#pressed('up') ? -1 : 1, candidates);
      this.repeatDirection = '';
    } else {
      const axis = this.input.axis('leftY');
      const direction = axis < -0.55 ? -1 : axis > 0.55 ? 1 : 0;
      this.#repeat(direction, dt, candidates);
    }

    if (this.input.buttonPressed('lb')) this.#cycleTab(-1);
    if (this.input.buttonPressed('rb')) this.#cycleTab(1);
    const horizontal = this.input.axis('leftX');
    const horizontalButton = this.#pressed('left') ? -1 : this.#pressed('right') ? 1 : 0;
    const horizontalDirection = horizontalButton || (Math.abs(horizontal) > 0.6 ? Math.sign(horizontal) : 0);
    if (horizontalButton) {
      if (this.#adjustable()) this.#adjust(horizontalButton);
      else this.#move(horizontalButton, candidates);
      this.horizontalRepeatDirection = '';
    } else if (this.#adjustable()) {
      this.#repeatHorizontal(horizontalDirection, dt, true);
    } else {
      this.#repeatHorizontal(horizontalDirection, dt, false, candidates);
    }
    if (this.#pressed('a')) this.#confirm();
    if (this.#pressed('b')) this.gamepadBack();
    return true;
  }

  gamepadBack() {
    if (this.keyboard) {
      this.#closeKeyboard();
      return true;
    }
    if (this.game.workshop.inService) {
      this.game.workshop.exit();
      return true;
    }
    if (this.game.fishShop.open) {
      this.game.fishShop.close();
      return true;
    }
    if (this.game.garages.open || this.game.dealer.open) {
      this.game.garages.panel.close();
      this.game.dealer.panel.close();
      return true;
    }
    if (this.game.gpsMap.open) {
      this.game.gpsMap.hide();
      return true;
    }
    if (this.game.vehicleCustomization.open) {
      this.game.vehicleCustomization.close();
      return true;
    }
    if (this.game.iface.screen === 'pause') {
      this.game.resume();
      return true;
    }
    if (this.game.iface.screen === 'hub') {
      if (this.game.started && this.game.paused) this.game.iface.showPause(this.game.matchDescription());
      else if (this.game.iface.tab !== 'play') this.game.iface.showTab('play');
      return true;
    }
    return false;
  }

  #roots() {
    const g = this.game;
    if (this.keyboard) return [this.keyboard];
    if (g.workshop?.inService) return [document.querySelector('#workshop')];
    if (g.fishShop?.open) return [document.querySelector('#caixa')];
    if (g.garages?.open) return [document.querySelector('#garagem')];
    if (g.dealer?.open) return [document.querySelector('#concessionaria')];
    if (g.gpsMap?.open) return [document.querySelector('#gps')];
    if (g.vehicleCustomization?.open) return [document.querySelector('#customPanel')];
    if (g.iface?.screen === 'hub') return [document.querySelector('#topbar'), document.querySelector('#screen-hub')];
    if (g.iface?.screen) return [document.querySelector('#screen-' + g.iface.screen)];
    return [];
  }

  #candidates(roots) {
    return roots.flatMap(root => root ? [...root.querySelectorAll(FOCUSABLE)] : [])
      .filter(el => el.getClientRects().length && !el.closest('[hidden]'));
  }

  #repeat(direction, dt, candidates) {
    if (!direction) {
      this.repeatDirection = '';
      this.repeatTimer = 0;
      return;
    }
    if (direction !== this.repeatDirection) {
      this.repeatDirection = direction;
      this.repeatTimer = 0.35;
      this.#move(direction, candidates);
      return;
    }
    this.repeatTimer -= dt;
    if (this.repeatTimer <= 0) {
      this.repeatTimer = 0.16;
      this.#move(direction, candidates);
    }
  }

  #repeatHorizontal(direction, dt, adjust, candidates = []) {
    if (!direction) {
      this.horizontalRepeatDirection = '';
      this.horizontalRepeatTimer = 0;
      return;
    }
    if (direction !== this.horizontalRepeatDirection) {
      this.horizontalRepeatDirection = direction;
      this.horizontalRepeatTimer = 0.35;
      if (adjust) this.#adjust(direction);
      else this.#move(direction, candidates);
      return;
    }
    this.horizontalRepeatTimer -= dt;
    if (this.horizontalRepeatTimer <= 0) {
      this.horizontalRepeatTimer = 0.12;
      if (adjust) this.#adjust(direction);
      else this.#move(direction, candidates);
    }
  }

  #adjustable() {
    return !!this.focused?.matches('input[type="range"], input[type="checkbox"], select');
  }

  #move(direction, candidates) {
    const index = candidates.indexOf(this.focused);
    this.#setFocused(candidates[(index + direction + candidates.length) % candidates.length]);
  }

  #setFocused(element) {
    this.focused?.classList.remove('gamepad-focus');
    this.focused = element;
    if (!element) return;
    element.classList.add('gamepad-focus');
    element.focus({ preventScroll: true });
    element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  #cycleTab(direction) {
    const selector = this.game.workshop.inService ? '#workshop-tabs button'
      : this.game.iface.screen === 'hub' ? '#tabs button:not([hidden])'
        : this.game.iface.screen === 'auth' ? '#auth-tabs button' : null;
    if (!selector) return;
    const tabs = [...document.querySelectorAll(selector)].filter(button => button.getClientRects().length);
    if (!tabs.length) return;
    const selected = tabs.findIndex(button => button.classList.contains('on'));
    const next = tabs[(selected + direction + tabs.length) % tabs.length];
    next.click();
    this.#setFocused(next);
  }

  #adjust(direction) {
    const el = this.focused;
    if (!el) return;
    if (el.matches('input[type="range"]')) {
      const min = Number(el.min || 0), max = Number(el.max || 100), step = Number(el.step || 1);
      el.value = String(Math.max(min, Math.min(max, Number(el.value) + direction * step)));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el instanceof HTMLSelectElement && el.options.length) {
      el.selectedIndex = (el.selectedIndex + direction + el.options.length) % el.options.length;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.matches('input[type="checkbox"]')) {
      el.checked = direction > 0;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  #confirm() {
    const el = this.focused;
    if (!el) return;
    if (el.matches('input:not([type]), input[type="text"], input[type="password"], input[type="email"], input[type="search"], textarea')) {
      this.#openKeyboard(el);
      return;
    }
    el.click();
  }

  #openKeyboard(target) {
    this.textTarget = target;
    const keyboard = document.createElement('section');
    keyboard.id = 'controller-keyboard';
    keyboard.className = 'controller-keyboard';
    keyboard.setAttribute('role', 'dialog');
    keyboard.setAttribute('aria-label', 'Teclado virtual');
    keyboard.innerHTML = '<div class="controller-keyboard-panel"><b>Teclado</b><output></output><div class="controller-keys"></div></div>';
    const keys = keyboard.querySelector('.controller-keys');
    for (const row of ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']) {
      const line = document.createElement('div');
      line.className = 'controller-key-row';
      for (const character of row) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = character;
        button.dataset.key = character;
        line.appendChild(button);
      }
      keys.appendChild(line);
    }
    for (const [label, key] of [['@', '@'], ['.', '.'], ['_', '_'], ['-', '-'], ['Shift', 'Shift'], ['Espaço', ' '], ['Apagar', 'Backspace'], ['Limpar', 'Clear'], ['Concluir', 'Done']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.dataset.key = key;
      keys.appendChild(button);
    }
    keyboard.addEventListener('click', event => {
      const button = event.target.closest('button[data-key]');
      if (!button) return;
      this.#type(button.dataset.key);
    });
    document.body.appendChild(keyboard);
    this.keyboard = keyboard;
    this.#updateKeyboardValue();
    this.#setFocused(this.#candidates([keyboard])[0]);
  }

  #type(key) {
    const target = this.textTarget;
    if (!target) return;
    if (key === 'Done') return this.#closeKeyboard();
    if (key === 'Shift') {
      this.shifted = !this.shifted;
      for (const button of this.keyboard.querySelectorAll('button[data-key]')) {
        if (button.dataset.key.length === 1 && /[a-z]/i.test(button.dataset.key)) {
          button.textContent = this.shifted ? button.dataset.key.toUpperCase() : button.dataset.key.toLowerCase();
        }
      }
      return;
    }
    if (key === 'Clear') target.value = '';
    else if (key === 'Backspace') target.value = target.value.slice(0, -1);
    else if (target.maxLength < 0 || target.value.length < target.maxLength) {
      target.value += key.length === 1 && /[a-z]/i.test(key) ? (this.shifted ? key.toUpperCase() : key.toLowerCase()) : key;
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
    this.#updateKeyboardValue();
  }

  #updateKeyboardValue() {
    const output = this.keyboard?.querySelector('output');
    if (!output || !this.textTarget) return;
    output.textContent = this.textTarget.type === 'password' ? '•'.repeat(this.textTarget.value.length) : this.textTarget.value;
  }

  #closeKeyboard() {
    this.keyboard?.remove();
    this.keyboard = null;
    const target = this.textTarget;
    this.textTarget = null;
    this.#setFocused(target);
  }
}
