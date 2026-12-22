import { PAD_GLYPHS } from '../input/gamepad/PadMapping.js';

/**
 * Janelas para o que o navegador só oferece ao teclado e ao mouse: um teclado na tela (login, senhas, nomes de sala,
 * código de cor) e um seletor de cor em três barras. Quem move o foco é o GamepadNavigator, como em qualquer tela.
 */

const PAGES = {
  letters: ['1234567890', 'qwertyuiop', 'asdfghjklç', 'zxcvbnm_-.'],
  symbols: ['!@#$%&*()?', '+=/\\|<>[]{', '}:;,\'"`~^¨', 'áàâãéêíóôõ', 'úüñºª€£§°¹'],
};
const SPECIAL = [['shift', 'Maiúsculas', 'lb'], ['symbols', 'Símbolos', 'rb'], ['space', 'Espaço', 'y'], ['backspace', 'Apagar', 'x'], ['clear', 'Limpar', null], ['done', 'Concluir', 'start']];

/** Texto depois da tecla, respeitando o tamanho máximo do campo (maxLength −1 = sem limite). */
export function typeKey(value, key, { shifted = false, maxLength = -1 } = {}) {
  if (key === 'clear') return '';
  if (key === 'backspace') return Array.from(value).slice(0, -1).join('');
  const text = key === 'space' ? ' ' : shifted ? key.toLocaleUpperCase('pt-BR') : key;
  return maxLength >= 0 && value.length + text.length > maxLength ? value : value + text;
}

export class PadKeyboard {
  constructor() {
    this.root = null;
    this.target = null;
    this.onClose = null;
  }

  get open() { return !!this.root; }

  show(target, onClose) {
    this.target = target;
    this.onClose = onClose;
    this.shifted = false;
    this.page = 'letters';
    this.before = target.value;
    const root = this.root = document.createElement('section');
    root.id = 'controller-keyboard';
    root.className = 'controller-keyboard';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Teclado na tela');
    root.innerHTML = '<div class="controller-keyboard-panel"><b></b><output></output><div class="controller-keys"></div></div>';
    const label = target.closest('label')?.querySelector('span')?.textContent || target.getAttribute('aria-label') || target.placeholder || 'Texto';
    root.querySelector('b').textContent = label;
    root.addEventListener('click', e => {
      const b = e.target.closest('button[data-key]');
      if (b) this.press(b.dataset.key);
    });
    document.body.appendChild(root);
    this.#render();
    return root;
  }

  #render() {
    const keys = this.root.querySelector('.controller-keys');
    keys.replaceChildren();
    for (const row of PAGES[this.page]) {
      const line = document.createElement('div');
      line.className = 'controller-key-row';
      for (const ch of row) line.appendChild(this.#key(ch, this.shifted ? ch.toLocaleUpperCase('pt-BR') : ch));
      keys.appendChild(line);
    }
    const line = document.createElement('div');
    line.className = 'controller-key-row special';
    for (const [key, text, glyph] of SPECIAL) {
      const b = this.#key(key, key === 'symbols' && this.page === 'symbols' ? 'Letras' : text);
      if (glyph) b.insertAdjacentHTML('beforeend', ` <kbd class="pad-key" data-k="${PAD_GLYPHS[glyph]}">${PAD_GLYPHS[glyph]}</kbd>`);
      if (key === 'shift') b.classList.toggle('on', this.shifted);
      line.appendChild(b);
    }
    keys.appendChild(line);
    this.#value();
  }

  #key(key, text) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.key = key;
    b.textContent = text;
    return b;
  }

  /** Uma tecla do teclado na tela ou um atalho do controle. */
  press(key) {
    const t = this.target;
    if (!t) return;
    if (key === 'done') return this.close();
    if (key === 'shift') this.shifted = !this.shifted, this.#render();
    else if (key === 'symbols') this.page = this.page === 'letters' ? 'symbols' : 'letters', this.#render();
    else {
      t.value = typeKey(t.value, key, { shifted: this.shifted, maxLength: t.maxLength });
      t.dispatchEvent(new Event('input', { bubbles: true }));
      this.#value();
    }
  }

  #value() {
    const t = this.target;
    this.root.querySelector('output').textContent = (t.type === 'password' ? '•'.repeat(t.value.length) : t.value) + '▏';
  }

  close() {
    if (!this.root) return;
    const t = this.target;
    this.root.remove();
    this.root = this.target = null;
    if (t.value !== this.before) t.dispatchEvent(new Event('change', { bubbles: true }));
    this.onClose?.(t);
  }
}

// ------------------------------------------------------------------ cor

export function hexToHsv(hex) {
  const n = parseInt(String(hex).slice(1), 16) || 0, r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: Math.round(h * 60) % 360, s: Math.round(max ? d / max * 100 : 0), v: Math.round(max * 100) };
}

export function hsvToHex({ h, s, v }) {
  const f = n => {
    const k = (n + h / 60) % 6;
    return Math.round((v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return '#' + f(5) + f(3) + f(1);
}

export class PadColorPicker {
  constructor() {
    this.root = null;
    this.target = null;
    this.onClose = null;
  }

  get open() { return !!this.root; }

  show(target, onClose) {
    this.target = target;
    this.onClose = onClose;
    this.hsv = hexToHsv(target.value);
    const root = this.root = document.createElement('section');
    root.id = 'controller-color';
    root.className = 'controller-keyboard';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Escolher cor');
    const bar = (id, label, max) => `<label class="pad-color-row"><span>${label}</span><input type="range" id="pad-color-${id}" min="0" max="${max}" step="${id === 'h' ? 5 : 2}"><output></output></label>`;
    root.innerHTML = `<div class="controller-keyboard-panel pad-color"><b>${target.getAttribute('aria-label') || target.title || 'Escolher cor'}</b><i class="pad-color-swatch"></i>` +
      bar('h', 'Matiz', 355) + bar('s', 'Saturação', 100) + bar('v', 'Brilho', 100) + '<button type="button" class="btn-primary wide" id="pad-color-done">Concluir</button></div>';
    root.addEventListener('input', e => {
      const id = e.target.id.slice(-1);
      if (!(id in this.hsv)) return;
      e.stopPropagation();
      this.hsv[id] = +e.target.value;
      target.value = hsvToHex(this.hsv);
      target.dispatchEvent(new Event('input', { bubbles: true }));
      this.#render();
    });
    root.querySelector('#pad-color-done').addEventListener('click', () => this.close());
    document.body.appendChild(root);
    this.#render();
    return root;
  }

  #render() {
    const { h, s, v } = this.hsv, root = this.root;
    root.querySelector('.pad-color-swatch').style.background = hsvToHex(this.hsv);
    for (const [id, text] of [['h', h + '°'], ['s', s + '%'], ['v', v + '%']]) {
      const input = root.querySelector('#pad-color-' + id);
      input.value = this.hsv[id];
      input.nextElementSibling.textContent = text;
    }
    root.querySelector('#pad-color-h').style.background = 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
    root.querySelector('#pad-color-s').style.background = `linear-gradient(90deg,${hsvToHex({ h, s: 0, v })},${hsvToHex({ h, s: 100, v })})`;
    root.querySelector('#pad-color-v').style.background = `linear-gradient(90deg,#000,${hsvToHex({ h, s, v: 100 })})`;
  }

  close() {
    if (!this.root) return;
    const t = this.target;
    this.root.remove();
    this.root = this.target = null;
    t.dispatchEvent(new Event('change', { bubbles: true }));
    this.onClose?.(t);
  }
}
