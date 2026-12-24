import { wheelPages, wheelSlot } from '../input/gamepad/PadMapping.js';

const TAP_MS = 260;            // soltou antes disso: a roda fica aberta (Ⓐ usa, Ⓑ fecha)
const RADIUS = 182;            // px do centro até o meio de cada ação (na vertical; WIDER na horizontal)
const WIDER = 1.22;
const CAPTURED = new Set(['a', 'b', 'x', 'y', 'lb', 'rb', 'left', 'right', 'up', 'down']);

/**
 * Roda de ações do controle: segure ✚↓, aponte com o analógico direito e solte; ou dê um toque para ela ficar aberta.
 * O jogo continua andando (gatilhos e analógico esquerdo seguem valendo); os outros botões ficam com a roda.
 */
export class ActionWheel {
  /**
   * @param getState () => estado para as páginas · @param run (item) => executa a ação escolhida
   * @param options pages: monta as páginas · hints: () => { choose, pages } textos do centro · flow: depois da última ação vem a
   *   próxima página e a roda já abre fixa (volante)
   */
  constructor(input, getState, run, { pages = wheelPages, hints = null, flow = false } = {}) {
    this.input = input;
    this.getState = getState;
    this.run = run;
    this.buildPages = pages;
    this.hints = hints;
    this.flow = flow;
    this.open = false;
    this.pinned = false;
    this.page = 0;
    this.slot = -1;
    this.pages = [];
    this.shown = '';
    this.root = null;
  }

  show() {
    this.#dom();
    this.open = true;
    this.pinned = this.flow;
    this.slot = -1;
    this.title = '';                       // abre em "Agora" quando há o que fazer; senão, em "Carro"
    this.page = 0;
    this.input.padCaptured = CAPTURED;
    this.root.hidden = false;
    this.#refresh();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.hidden = true;
    this.input.padCaptured = null;
    this.input.consumePad();
  }

  /** Retorna true enquanto a roda está com os botões. */
  update() {
    if (!this.open) return false;
    const input = this.input;
    this.#refresh();
    const count = this.pages[this.page]?.items.length || 0;
    if (input.buttonPressed('rb')) this.#turn(1);
    else if (input.buttonPressed('lb')) this.#turn(-1);
    else {
      const aimed = wheelSlot(input.axis('rightX'), input.axis('rightY'), count);
      if (aimed >= 0) this.slot = aimed;
      else if (input.buttonPressed('right')) this.#step(1, count);
      else if (input.buttonPressed('left')) this.#step(-1, count);
    }
    if (input.buttonPressed('b')) this.close();
    else if (input.buttonPressed('a')) this.#use();
    else if (this.pinned && input.buttonPressed('down')) this.close();
    else if (!this.pinned && input.buttonReleased('down')) {
      if (input.buttonHeldMs('down') < TAP_MS && this.slot < 0) this.pinned = true;
      else if (this.slot >= 0) this.#use();
      else this.close();
    }
    if (this.open) this.#paint();
    return true;
  }

  #use() {
    const item = this.pages[this.page]?.items[this.slot];
    if (!item) return;
    if (item.keep) this.pinned = true;      // pede confirmação: a roda continua aberta no mesmo lugar
    else this.close();
    this.run(item);
  }

  #step(step, count) {
    const next = Math.max(this.slot, step > 0 ? -1 : 0) + step;
    if (!this.flow || this.pages.length < 2 || (next >= 0 && next < count)) return void (this.slot = (next + count) % count);
    this.#turn(step);
    this.slot = step > 0 ? 0 : this.pages[this.page].items.length - 1;
  }

  #turn(step) {
    const n = this.pages.length;
    if (!n) return;
    this.page = (this.page + step + n) % n;
    this.title = this.pages[this.page].title;
    this.slot = -1;
  }

  /** O estado muda com a roda aberta (chegou um pedido, saiu do lugar): mantém a página pelo título. */
  #refresh() {
    this.pages = this.buildPages(this.getState());
    const at = this.pages.findIndex(p => p.title === this.title);
    this.page = at >= 0 ? at : Math.min(this.page, this.pages.length - 1);
    this.title = this.pages[this.page]?.title || '';
    if (this.slot >= (this.pages[this.page]?.items.length || 0)) this.slot = -1;
  }

  #dom() {
    if (this.root) return;
    this.root = document.createElement('div');
    this.root.className = 'padwheel';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Roda de ações');
    this.root.innerHTML = '<div class="pw-ring"></div><div class="pw-center"><small></small><b></b><span></span></div>';
    this.ring = this.root.firstElementChild;
    this.center = this.root.lastElementChild;
    document.body.appendChild(this.root);
    this.shown = '';
  }

  #paint() {
    const page = this.pages[this.page], items = page?.items || [];
    const key = page?.title + '|' + items.map(i => i.icon + i.text).join('|') + '#' + this.pages.length;
    if (key !== this.shown) {
      this.shown = key;
      this.ring.replaceChildren(...items.map((item, i) => {
        const el = document.createElement('div'), a = i / items.length * Math.PI * 2;
        el.className = 'pw-item';
        el.style.transform = `translate(-50%,-50%) translate(${(Math.sin(a) * RADIUS * WIDER).toFixed(1)}px,${(-Math.cos(a) * RADIUS).toFixed(1)}px)`;
        const icon = document.createElement('i'), text = document.createElement('span');
        icon.textContent = item.icon, text.textContent = item.text;
        el.append(icon, text);
        return el;
      }));
      this.center.children[0].textContent = page ? page.title : '';
      this.center.children[2].textContent = this.pages.length > 1 ? `${this.hints ? '' : 'LB '}‹ ${this.page + 1}/${this.pages.length} ›${this.hints ? '' : ' RB'}` : '';
    }
    [...this.ring.children].forEach((el, i) => el.classList.toggle('on', i === this.slot));
    const text = items[this.slot]?.text || this.hints?.() || 'Escolha com RS';
    if (this.center.children[1].textContent !== text) this.center.children[1].textContent = text;
  }
}
