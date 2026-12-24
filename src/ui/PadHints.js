import { $ } from '../utils/Helpers.js';
import { PAD_GLYPHS as G, commandSheet } from '../input/gamepad/PadMapping.js';

const STATUS_MS = 4500;      // aviso "controle conectado": some sozinho (fica em cima do minimapa)

/** Textos fixos do HTML que citam tecla ou mouse: [seletor, com o controle]. O original volta com o teclado. */
const TEXTS = [
  ['#workshop-exit', `Sair da oficina (${G.b})`],
  ['.workshop-foot p', 'RS gira a câmera · LT/RT afastam e aproximam'],
];

const MAP_HINTS = gps => [
  ['LS', 'Mover'], ['LT RT', 'Zoom'],
  ...(gps ? [[G.a, 'Marcar destino'], ['LB RB', 'Lugares'], [G.x, 'Limpar destino']] : []),
  [G.y, 'Onde estou'], [G.b, 'Fechar'],
];

/** Um botão do controle como ícone. */
export function padKey(text) {
  const el = document.createElement('kbd');
  el.className = 'pad-key';
  el.dataset.k = el.textContent = text;
  return el;
}

/**
 * Dicas do controle na tela: barra de botões nos menus e no mapa, troca dos textos que citam teclas, aviso de conexão e
 * a lista de comandos (aba Controles). Tudo volta ao normal quando o jogador usa o teclado ou o mouse.
 */
export class PadHints {
  constructor(game, input, pad) {
    this.game = game;
    this.input = input;
    this.pad = pad;
    this.shown = '';
    this.originals = null;
    this.bar = document.createElement('div');
    this.bar.id = 'pad-hints';
    this.bar.hidden = true;
    this.bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.bar);
    this.#sheet();
  }

  update() {
    const list = !this.pad.active ? this.game.wheelController?.hints() ?? [] : this.game.gpsMap?.open ? MAP_HINTS(!!this.game.gpsMap.gps) : this.pad.navigator.hints();
    const screen = this.pad.navigator.screenId || '';
    const key = screen + list.map(h => h.join()).join('|') + this.pad.active;
    if (key === this.shown) return;
    this.shown = key;
    this.bar.hidden = !list.length;
    this.bar.dataset.screen = screen.split('-')[0];     // menu e oficina: ao lado do painel, não em cima dele
    this.bar.replaceChildren(...list.map(([keys, text]) => {
      const item = document.createElement('span');
      item.append(...(Array.isArray(keys) ? keys : keys.split(' ').filter(Boolean)).map(padKey), text);
      return item;
    }));
  }

  sourceChanged() {
    const on = this.pad.active;
    document.body.classList.toggle('pad-on', on);
    this.originals ||= TEXTS.map(([selector]) => $q(selector)?.textContent);
    TEXTS.forEach(([selector, text], i) => {
      const el = $q(selector);
      if (el) el.textContent = on ? text : this.originals[i];
    });
    this.game.gpsMap?.refreshInfo();
    this.refreshLabels();
  }

  /** Teclas escritas uma vez só em painéis que já estão na tela. */
  refreshLabels() {
    const accept = $q('#ent-oferta kbd');
    if (accept) accept.textContent = this.input.label('acao');
    if (this.game.freight?.panel) this.game.freight.panel.shown = '';
  }

  connection(pad) {
    const status = $('controller-status');
    clearTimeout(this.timer);
    status.hidden = !pad;
    if (!pad) return;
    status.textContent = /xbox|xinput/i.test(pad.id) ? 'Controle Xbox conectado' : 'Controle conectado';
    this.timer = setTimeout(() => { if (!this.input.wheel.pad) status.hidden = true; }, STATUS_MS);
  }

  /** Lista de comandos da aba Controles, tirada do mesmo mapa que o jogo usa. */
  #sheet() {
    const root = $('pad-sheet');
    if (!root) return;
    root.replaceChildren(...commandSheet().map(({ title, rows }) => {
      const group = document.createElement('section'), heading = document.createElement('b');
      heading.textContent = title;
      group.append(heading, ...rows.map(([buttons, text]) => {
        const row = document.createElement('div'), keys = document.createElement('span'), label = document.createElement('span');
        keys.append(...buttons.map(padKey));
        label.textContent = text;
        row.append(keys, label);
        return row;
      }));
      return group;
    }));
  }
}

const $q = selector => document.querySelector(selector);
