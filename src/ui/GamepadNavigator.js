import { PadKeyboard, PadColorPicker } from './PadDialogs.js';
import { PAD_GLYPHS as G } from '../input/gamepad/PadMapping.js';

// .perf-item: cartão da oficina clicável (compara a peça). Com botões dentro, o foco vai neles e o Ⓧ compara
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), .perf-item:not(:has(button, input))';
const TEXT_INPUT = 'input:not([type]), input[type="text"], input[type="password"], input[type="email"], input[type="search"], textarea';
const WHEEL_NAV = { up: 'dpadUp', down: 'dpadDown', left: 'dpadLeft', right: 'dpadRight', a: 'confirm', b: 'back' };
const DIRECTIONS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const FIRST_REPEAT = 0.36, REPEAT = 0.12;
const CHANGE_DELAY = 350;   // ms parado para avisar que a barra foi "solta" (é aí que a oficina online cobra/aplica)

const $ = s => document.querySelector(s);

/**
 * Vizinho do retângulo `from` na direção pedida: o mais perto, preferindo o que está alinhado e no mesmo grupo (barra
 * de abas x painel). Sem ninguém naquele lado: em cima/embaixo dá a volta; para os lados, fica onde está (-1).
 * @param rects [{ left, right, top, bottom, group }]
 */
export function pickNeighbor(rects, from, direction) {
  const [dx, dy] = DIRECTIONS[direction], a = rects[from];
  if (!a) return rects.length ? 0 : -1;
  const vertical = dy !== 0, sign = dx + dy;
  const lo = vertical ? 'top' : 'left', hi = vertical ? 'bottom' : 'right', cl = vertical ? 'left' : 'top', ch = vertical ? 'right' : 'bottom';
  const mid = r => (r[lo] + r[hi]) / 2, cross = r => (r[cl] + r[ch]) / 2;
  let best = -1, bestScore = Infinity, wrap = -1, wrapScore = Infinity;
  rects.forEach((r, i) => {
    if (i === from) return;
    const ahead = (mid(r) - mid(a)) * sign;
    const overlap = Math.min(a[ch], r[ch]) - Math.max(a[cl], r[cl]);
    const aside = overlap > 0 ? Math.abs(cross(r) - cross(a)) * 0.15 : (Math.abs(cross(r) - cross(a)) + 40) * (vertical ? 0.35 : 1);
    const other = r.group !== a.group ? 1e4 : 0;
    // "à frente" exige passar da borda (com folga): itens da mesma linha não contam para cima/baixo
    const gap = sign > 0 ? r[lo] - a[hi] : a[lo] - r[hi];
    if (ahead > 1 && gap > -Math.min(a[hi] - a[lo], r[hi] - r[lo]) * 0.5) {
      const score = Math.max(gap, 0) + aside * (vertical ? 1 : 2.5) + other;
      if (score < bestScore) bestScore = score, best = i;
    } else if (ahead < -1) {
      const score = ahead + aside * 0.5 + other;
      if (score < wrapScore) wrapScore = score, wrap = i;
    }
  });
  if (best >= 0) return best;
  return vertical ? wrap : -1;
}

/** Valor da barra depois de um passo (sem os erros de soma dos decimais). */
export function stepRange(value, direction, { min = 0, max = 100, step = 1 }, times = 1) {
  const s = Number(step) || 1, next = Number(value) + direction * s * times;
  return Number(Math.max(+min, Math.min(+max, +min + Math.round((next - min) / s) * s)).toFixed(6));
}

/** Caixinha de marcar e amostra de cor são pequenas, mas ocupam a linha toda: vale o retângulo do rótulo delas. */
function rowOf(el) {
  return el.matches('input[type="checkbox"], input[type="radio"], input[type="color"]') ? el.closest('label, .row') || el : el;
}

/** Identidade de um elemento que sobrevive à tela ser redesenhada (os painéis refazem o HTML a cada clique). */
function identity(el) {
  if (!el) return '';
  if (el.id) return '#' + el.id;
  const row = el.closest('[data-fish], .room');
  return [el.closest('[id]')?.id, el.tagName, JSON.stringify(el.dataset), el.name || '', el.type === 'radio' ? el.value : '',
    row ? JSON.stringify(row.dataset) + (row.querySelector('[data-room]')?.dataset.room || '') : '',
    Object.keys(el.dataset).length || el.matches('input') ? '' : el.textContent.trim()].join('|');
}

/**
 * Navegação dos menus, lojas e painéis pelo controle (e pelo volante): foco visível, direcional/analógico, abas em
 * LB/RB, barras e listas com ← →, teclado e seletor de cor na tela. Com o mouse ou o teclado em uso o foco some; o
 * primeiro toque no controle só o traz de volta (não aciona nada sem querer).
 */
export class GamepadNavigator {
  constructor(game, input) {
    this.game = game;
    this.input = input;
    this.focused = null;
    this.lastKey = '';
    this.lastRect = null;
    this.screenId = null;
    this.held = '';
    this.timer = 0;
    this.steps = 0;
    this.pendingChange = null;
    this.keyboard = new PadKeyboard();
    this.color = new PadColorPicker();
  }

  /** Telas por ordem de prioridade: id, onde estão os botões, como voltar e as abas. */
  #screen() {
    const g = this.game;
    if (this.keyboard.open) return { id: 'keyboard', roots: [this.keyboard.root], back: () => this.keyboard.close() };
    if (this.color.open) return { id: 'color', roots: [this.color.root], back: () => this.color.close() };
    if (!$('#loading')?.hidden) return { id: 'loading', roots: [] };
    if (g.social?.ui.modal) return { id: 'social-' + g.social.ui.modal, roots: [$('#social-card')], first: '#social-card .btn-primary', back: () => g.social.ui.closeModal() };
    if (g.iface?.screen === 'hub' && g.iface.drawer) return { id: g.iface.drawer.id, roots: [g.iface.drawer], first: '.gaveta:not([hidden]) .on', back: () => g.iface.closeDrawer() };
    if (g.iface?.screen === 'hub') return { id: 'hub-' + g.iface.tab, roots: [$('#screen-hub'), $('#topbar')], tabs: '#tabs button', first: this.#hubFirst(), back: () => this.#hubBack() };
    if (g.iface?.screen === 'auth') {
      const a = g.iface.auth, tabs = a.view === 'login' || a.view === 'register';
      return {
        id: tabs ? 'auth' : 'auth-' + a.view, roots: [$('#screen-auth')], tabs: tabs ? '#auth-tabs button' : null,
        first: $('#auth-offline').hidden ? a.firstField : '#auth-offline', back: () => a.back(),
      };
    }
    if (g.iface?.screen) {
      const s = g.iface.screen;
      return {
        id: s, roots: [$('#screen-' + s)], tabs: null, first: s === 'pause' ? '#pause-resume' : null,
        back: () => { if (s === 'pause') g.resume(); },
      };
    }
    if (g.workshop?.inService) return { id: 'workshop', roots: [$('#workshop')], tabs: '#ws-sub button', bigTabs: '#workshop-tabs button', orbit: true, first: '#ws-sub button.on', back: () => g.workshop.exit() };
    if (g.fishShop?.open) return { id: 'fish', roots: [$('#caixa')], first: '#caixa-list input', back: () => g.fishShop.close() };
    if (g.garages?.transport.open) return { id: 'transport', roots: [$('#transporte')], first: '#transporte-cars input:not(:disabled)', back: () => g.garages.transport.close() };
    if (g.garages?.open) return { id: 'garage', roots: [$('#garagem')], first: '#garagem-body button', back: () => g.garages.panel.close() };
    if (g.aviation?.shop.panel.open) return { id: 'aviao-loja', roots: [$('#hangar-loja')], first: '#aviao-lista button', back: () => ($('#aviao-ficha [data-act="cancel"]') || $('#aviao-loja-close')).click() };
    if (g.aviation?.yard.panel.open) return { id: 'hangar', roots: [$('#hangar')], first: '#hangar-body button:not(:disabled)', back: () => g.aviation.yard.panel.close() };
    if (g.guru?.open) return { id: 'guru', roots: [$('#guru .guru-body:not([hidden])'), $('#guru .garagem-foot')], tabs: '#guru-abas button', first: '#guru-leave', back: () => g.guru.panel.close() };
    if (g.dealer?.open) return { id: 'dealer', roots: [$('#concessionaria')], first: '#loja-cars button', back: () => this.#dealerBack() };
    if (g.motoShop?.open) return { id: 'moto-loja', roots: [$('#moto-loja')], first: '#moto-lista button', back: () => ($('#moto-ficha [data-act="cancel"]') || $('#moto-loja-close')).click() };
    if (g.gym?.open) return { id: 'academia', roots: [$('#academia-painel')], tabs: '.ac-abas button', first: g.gym.panel.mode === 'resultado' ? '.ac-pe .btn-primary' : '.ac-corpo button', back: () => g.gym.panel.close() };
    if (g.race?.panel.open) return { id: 'race', roots: [$('#corrida-painel')], first: '#cp-body .btn-primary', back: () => g.race.panel.close() };
    if (g.freight?.panel.open) return { id: 'freight', roots: [$('#central')], first: '#central-list button', back: () => g.freight.panel.close() };
    if (g.delivery?.panel.resultOpen) return { id: 'delivery-result', roots: [$('#ent-resultado')], first: '#ent-resultado .pri', back: () => g.delivery.panel.closeResult() };
    if (g.delivery?.panel.open) return { id: 'delivery', roots: [$('#ent-painel')], tabs: '.ent-abas button', first: '#ent-trabalho button', back: () => g.delivery.panel.closeRestaurant() };
    if (g.gpsMap?.open) return { id: 'gps', roots: [$('#gps')], back: () => g.gpsMap.hide() };   // volante; o controle usa o mapa direto
    if (g.vehicleCustomization?.open) return { id: 'custom', roots: [$('#customPanel')], first: '#customPalette button', back: () => g.vehicleCustomization.close() };
    return null;
  }

  get active() {
    return !!this.#screen();
  }

  #hubFirst() {
    const g = this.game;
    if (g.iface.tab === 'controls') return '#pad-sheet';       // com o controle na mão, os comandos dele
    if (g.iface.tab !== 'play') return null;
    return g.started ? '#resume-play' : g.offlineAccount ? '#play-city' : g.session.loggedIn ? '#play-global' : '#play-solo';
  }

  #hubBack() {
    const g = this.game;
    if (g.menu.capture) g.menu.handleEscape();
    else if (g.iface.stepBack()) return;
    else if (g.started && g.paused) g.iface.showPause(g.matchDescription());
    else if (g.iface.tab !== 'play') g.iface.showTab('play');
  }

  /** Na escolha da garagem, volta para a vitrine; na vitrine, fecha. */
  #dealerBack() {
    const cancel = $('#loja-buy:not([hidden]) [data-act="cancel"]');
    if (cancel) cancel.click();
    else this.game.dealer.panel.close();
  }

  /** Tira o foco da tela (o mapa e a desconexão assumem). */
  release() {
    this.screenId = null;
    this.#setFocused(null);
  }

  /** Voltar da tela aberta. Retorna false quando não havia nenhuma. */
  back() {
    const screen = this.#screen();
    if (!screen) return false;
    screen.back?.();
    return true;
  }

  /** Botão do controle ou o comando equivalente do volante (direcional, confirmar, voltar) pela borda de subida. */
  #pressed(name) {
    if (this.input.buttonPressed(name)) return true;
    const w = this.input.wheel, id = WHEEL_NAV[name];
    return !!id && w.active && w.pressed(id);
  }

  /** A tela aberta tem abas? (dica das borboletas do volante) */
  get hasTabs() {
    return !!this.#screen()?.tabs;
  }

  /** Direção pedida agora (direcional ou analógico esquerdo), ou ''. */
  #direction() {
    const input = this.input;
    for (const d in DIRECTIONS) if (input.buttonDown(d) || (input.wheel.active && input.wheel.held(WHEEL_NAV[d]))) return d;
    if (input.wheel.active) for (const d of ['next', 'prev']) if (input.wheel.held(d)) return d;   // volante sem direcional: um por um
    const x = input.axis('leftX'), y = input.axis('leftY');
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.55) return '';
    return Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
  }

  update(dt) {
    const input = this.input, screen = this.#screen();
    if (!screen) {
      this.screenId = null;
      this.#setFocused(null);
      return false;
    }
    if (!input.gamepad && !input.wheel.active) {
      this.#setFocused(null);
      return true;
    }
    const direction = this.#direction();
    if (screen.id !== this.screenId) {         // tela nova: o direcional que a abriu não anda nela
      this.screenId = screen.id;
      this.held = direction;
      this.timer = Infinity;
      if (this.focused && !screen.roots.some(r => r?.contains(this.focused))) this.#setFocused(null);
      this.lastKey = '', this.lastRect = null;
    }
    // mouse/teclado em uso: sem foco do controle na tela; o primeiro toque no controle só mostra onde ele está
    if (input.source !== 'gamepad' && !input.wheel.active) {
      this.#setFocused(null);
      return true;
    }
    const candidates = this.#candidates(screen.roots);
    if (!candidates.length) {
      this.#setFocused(null);
      if (this.#pressed('b')) screen.back?.();
      return true;
    }
    const hidden = !this.focused;
    if (!candidates.includes(this.focused)) this.#recover(candidates, screen);
    if (hidden && !input.wheel.active) {
      this.held = direction, this.timer = Infinity;
      if (!this.#pressed('b')) return true;
    }

    if (!direction) this.held = '', this.steps = 0;
    else if (direction !== this.held) this.held = direction, this.timer = FIRST_REPEAT, this.steps = 0, this.#go(direction, candidates, screen);
    else if ((this.timer -= dt) <= 0) this.timer = REPEAT, this.steps++, this.#go(direction, candidates, screen);

    this.#scroll(screen, dt);
    if (screen.id === 'keyboard') return this.#keyboardButtons();
    if (input.buttonPressed('lb') || (input.wheel.active && input.wheel.pressed('tabPrev'))) this.#cycleTab(screen, -1);
    if (input.buttonPressed('rb') || (input.wheel.active && input.wheel.pressed('tabNext'))) this.#cycleTab(screen, 1);
    if (!screen.orbit) {
      if (input.buttonPressed('rt')) this.#page(1, candidates);
      if (input.buttonPressed('lt')) this.#page(-1, candidates);
    } else if (input.buttonPressed('y')) this.#cycleTab({ tabs: screen.bigTabs }, 1);
    else if (input.buttonPressed('x')) this.#card()?.click();
    if (this.#pressed('a')) this.#confirm();
    else if (this.#pressed('b')) screen.back?.();
    return true;
  }

  /** Atalhos do teclado na tela. */
  #keyboardButtons() {
    const keys = { x: 'backspace', y: 'space', lb: 'shift', rb: 'symbols', start: 'done' };
    for (const b in keys) if (this.keyboard.open && this.input.buttonPressed(b)) this.keyboard.press(keys[b]);
    if (this.keyboard.open && this.#pressed('a')) this.focused?.click();
    else if (this.#pressed('b')) this.keyboard.close();
    return true;
  }

  // ------------------------------------------------------------------ foco
  #candidates(roots) {
    const list = [];
    for (const root of roots) {
      if (!root) continue;
      for (const el of root.querySelectorAll(FOCUSABLE)) {
        if (el.getClientRects().length && !el.closest('[hidden]')) list.push(el);
      }
    }
    return list;
  }

  /** O elemento em foco sumiu (tela redesenhada, item vendido): volta para o mesmo, o vizinho ou o principal da tela. */
  #recover(candidates, screen) {
    const same = this.lastKey && candidates.find(el => identity(el) === this.lastKey);
    if (same) return this.#setFocused(same);
    if (this.lastRect) {
      const { x, y } = this.lastRect;
      let best = null, distance = Infinity;
      for (const el of candidates) {
        const r = el.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
        if (d < distance) distance = d, best = el;
      }
      if (distance < 260) return this.#setFocused(best);
    }
    const first = screen.first && $(screen.first);
    this.#setFocused(candidates.includes(first) ? first : candidates.find(el => !el.matches('.fechar, .custom-x')) || candidates[0]);
  }

  #setFocused(element) {
    if (element !== this.focused) this.#flushChange();
    this.focused?.classList.remove('gamepad-focus');
    this.focused = element;
    if (!element) return;
    element.classList.add('gamepad-focus');
    element.focus({ preventScroll: true });
    element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.#remember();
  }

  #remember() {
    const r = this.focused.getBoundingClientRect();
    this.lastKey = identity(this.focused);
    this.lastRect = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  #go(direction, candidates, screen) {
    if (direction === 'next' || direction === 'prev') {
      const n = candidates.length, at = candidates.indexOf(this.focused);
      return this.#setFocused(candidates[(at + (direction === 'next' ? 1 : -1) + n) % n]);
    }
    const horizontal = direction === 'left' || direction === 'right';
    if (horizontal && this.focused?.matches('input[type="range"], input[type="checkbox"], select')) return this.#adjust(direction === 'left' ? -1 : 1);
    if (!horizontal && this.#scrollTall(direction === 'down' ? 1 : -1)) return;
    const rects = candidates.map(el => {
      const { left, right, top, bottom } = rowOf(el).getBoundingClientRect();
      return { left, right, top, bottom, group: screen.roots.findIndex(r => r?.contains(el)) };
    });
    const next = pickNeighbor(rects, candidates.indexOf(this.focused), direction);
    if (next >= 0) this.#setFocused(candidates[next]);
  }

  /** Item em foco maior que a tela (a lista de comandos): cima/baixo rolam até a borda dele antes de sair. */
  #scrollTall(direction) {
    const box = this.#scroller();
    if (!box) return false;
    const el = this.focused.getBoundingClientRect(), view = box.getBoundingClientRect();
    if (el.height < view.height) return false;
    if (direction > 0 ? el.bottom <= view.bottom + 4 : el.top >= view.top - 4) return false;
    box.scrollTop += direction * view.height * 0.35;
    return true;
  }

  /** LT/RT: pula mais ou menos uma tela para cima ou para baixo. */
  #page(direction, candidates) {
    const box = this.#scroller(), height = (box?.clientHeight || innerHeight) * 0.8;
    const y = this.focused.getBoundingClientRect().top + direction * height;
    let best = null, distance = Infinity;
    for (const el of candidates) {
      if (box && !box.contains(el)) continue;
      const d = Math.abs(el.getBoundingClientRect().top - y);
      if (d < distance) distance = d, best = el;
    }
    if (best) this.#setFocused(best);
  }

  #scroller() {
    for (let el = this.focused; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  }

  /** RS: rola o painel (texto sem botões: ranking, "sobre o serviço"). Na oficina ele gira a câmera (GamepadController). */
  #scroll(screen, dt) {
    const y = this.input.axis('rightY');
    if (!y || screen.orbit) return;
    let box = this.#scroller();
    if (!box) box = screen.roots.flatMap(r => (r ? [r, ...r.querySelectorAll('.panel, .caixa-card')] : [])).find(el => el.scrollHeight > el.clientHeight + 4 && el.getClientRects().length);
    if (box) box.scrollTop += y * 900 * dt;
  }

  #cycleTab(screen, direction) {
    if (!screen.tabs) return;
    const tabs = [...document.querySelectorAll(screen.tabs)].filter(b => b.getClientRects().length);
    if (!tabs.length) return;
    const selected = tabs.findIndex(b => b.classList.contains('on'));
    tabs[(selected + direction + tabs.length) % tabs.length].click();
    this.#setFocused(null);
    this.lastKey = '', this.lastRect = null;
    const next = this.#screen();
    if (next) this.screenId = next.id, this.#recover(this.#candidates(next.roots), next);
  }

  /** Cartão de peça da oficina em volta do botão em foco. */
  #card() {
    const card = this.focused?.closest('.perf-item');
    return card === this.focused ? null : card;
  }

  // ------------------------------------------------------------------ usar
  #adjust(direction) {
    const el = this.focused;
    if (el.matches('input[type="range"]')) {
      const next = stepRange(el.value, direction, el, this.steps > 24 ? 4 : this.steps > 10 ? 2 : 1);
      if (next === Number(el.value)) return;
      el.value = String(next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      clearTimeout(this.pendingChange?.timer);
      this.pendingChange = { el, timer: setTimeout(() => this.#flushChange(), CHANGE_DELAY) };
    } else if (el.matches('select')) {
      if (!el.options.length) return;
      el.selectedIndex = (el.selectedIndex + direction + el.options.length) % el.options.length;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.checked !== direction > 0) el.click();
  }

  /** A barra parou (ou perdeu o foco): agora vale como o mouse soltando o botão. */
  #flushChange() {
    const p = this.pendingChange;
    if (!p) return;
    this.pendingChange = null;
    clearTimeout(p.timer);
    p.el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  #confirm() {
    const el = this.focused;
    if (!el) return;
    this.#remember();
    const reopen = target => { this.screenId = null; this.#setFocused(target?.isConnected ? target : null); this.input.consumePad(); };
    if (el.matches('input[type="color"]')) return void this.color.show(el, reopen);
    if (el.matches('select')) return this.#adjust(1);
    if (el.matches(TEXT_INPUT)) return void this.keyboard.show(el, reopen);
    if (el.id === 'wh-cal' && !this.#calibrationConfirmed()) return;
    el.click();
  }

  /** Calibrar é para volantes: tira o controle da navegação até acabar, então pede um segundo Ⓐ. */
  #calibrationConfirmed() {
    if (!this.input.gamepad || performance.now() < (this.calibrateUntil || 0)) return true;
    this.calibrateUntil = performance.now() + 5000;
    this.game.iface.toast(`Calibrar é só para volantes: este controle já está pronto para usar. Aperte ${G.a} de novo se quiser calibrar mesmo assim.`);
    return false;
  }

  /** Dicas do rodapé para a tela aberta: [[botões, texto]]. */
  hints() {
    const s = this.#screen();
    if (!s || s.id === 'loading' || !this.focused) return [];
    if (s.id === 'keyboard') return [[G.a, 'Digitar'], [G.x, 'Apagar'], [G.y, 'Espaço'], ['LB', 'Maiúsculas'], ['RB', 'Símbolos'], ['Menu', 'Concluir'], [G.b, 'Fechar']];
    const el = this.focused, list = [];
    if (this.game.menu?.capture) return [[G.b, 'Cancelar (a tecla nova é no teclado)']];
    const sheet = el.id === 'pad-sheet';
    if (sheet) list.push(['✚↑ ✚↓ RS', 'Rolar']);
    else if (el.matches('input[type="range"], select')) list.push(['✚← ✚→', 'Ajustar']);
    else list.push([G.a, el.matches(TEXT_INPUT) ? 'Escrever' : el.matches('input[type="color"]') ? 'Escolher cor' : el.matches('input[type="checkbox"], input[type="radio"]') ? 'Marcar' : 'Selecionar']);
    if (s.orbit && this.#card() && !el.matches('.perf-opt')) list.push([G.x, 'Comparar']);
    if (s.id !== 'auth' && s.id !== 'starter' && !(s.id === 'hub-play' && !this.game.started)) list.push([G.b, s.id === 'pause' ? 'Continuar' : 'Voltar']);
    if (s.tabs) list.push(['LB RB', s.id === 'workshop' ? 'Categorias' : 'Abas']);
    if (s.bigTabs) list.push([G.y, 'Estética / Desempenho']);
    if (s.orbit) list.push(['RS', 'Girar a câmera'], ['LT RT', 'Zoom']);
    else if (!sheet && this.#scroller()) list.push(['RS', 'Rolar']);
    return list;
  }
}
