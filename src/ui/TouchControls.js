import { $ } from '../utils/Helpers.js';
import { appBridge } from '../platform/AppBridge.js';

const SLOP = 28;   // px: o polegar pode escorregar um pouco para fora do botão sem soltá-lo

/** Realce de toque na hora (o :active do Android chega ~100 ms depois do dedo e some em toques rápidos). */
function flash(button) {
  button.classList.add('tap');
  clearTimeout(button.tapTimer);
  button.tapTimer = setTimeout(() => button.classList.remove('tap'), 160);
}

/**
 * Controles de tela de toque: detecta o aparelho, mostra os botões e liga cada botão à ação do jogo.
 *
 * Os botões de segurar (direção, pedais, freio de mão, nitro) ficam em "zonas" (#tl à esquerda, #tr à
 * direita). Cada dedo é seguido pelo seu pointerId: vários dedos ao mesmo tempo (acelerar e virar,
 * acelerar e puxar o freio de mão) e deslizar o polegar de um botão para o vizinho troca a ação sem
 * precisar soltar a tela. O estado vai para o InputSystem como "@ação", igual ao teclado.
 */
export class TouchControls {
  constructor(game) {
    this.game = game;
    this.input = game.input;
    this.pointers = new Map();   // pointerId -> { action, rects }
    this.holdButtons = [...document.querySelectorAll('#touch .tzone .tb[data-k]')];
    this.held = new Set();
    for (const zone of document.querySelectorAll('#touch .tzone')) this.#bindZone(zone);
    // botão de segurar fora de uma zona: comportamento simples de antes
    document.querySelectorAll('#touch .tb[data-k]').forEach(b => {
      if (!b.closest('.tzone')) game.input.bindHoldButton(b, b.dataset.k);
    });

    const ready = () => game.started && game.vehicleReady;
    const tap = (selector, handler) => document.querySelectorAll('#touch ' + selector).forEach(b => b.addEventListener('pointerdown', e => {
      e.preventDefault();
      flash(b);
      handler(b);
    }));
    // realce imediato no toque também nos botões do topo e nas ações do momento (a lista de ações é
    // refeita pelo HUD, por isso o ouvinte fica no contêiner)
    for (const id of ['hudbtns', 'acao']) {
      $(id)?.addEventListener('pointerdown', e => {
        const b = e.target.closest?.('button');
        if (b) flash(b);
      }, true);
    }
    tap('[data-s]', b => ready() && game.controller.toggleIndicator(+b.dataset.s));
    tap('[data-f]', b => ready() && (b.dataset.f === 'L' ? game.controller.cycleLights() : game.toggleNight()));
    tap('[data-g]', b => {
      const g = b.dataset.g;
      if (!ready()) return;
      g === 'up' ? game.controller.shiftUp() : g === 'dn' ? game.controller.shiftDown() : game.controller.toggleGearbox();
    });
    tap('[data-a]', b => ready() && game.runAction(b.dataset.a));
    tap('[data-x="more"]', () => this.toggleTray());

    // dedo que sai da tela por outro caminho (app em segundo plano, aba escondida): nada fica preso
    const releaseTouches = () => {
      this.pointers.clear();
      this.#sync();
    };
    addEventListener('blur', releaseTouches);
    document.addEventListener('visibilitychange', () => document.hidden && releaseTouches());

    const coarse = (navigator.maxTouchPoints > 0 || 'ontouchstart' in window || matchMedia('(pointer:coarse)').matches)
      && !matchMedia('(hover:hover) and (pointer:fine)').matches;
    if (coarse || appBridge.inApp) this.enable();
    addEventListener('touchstart', () => this.enable(), { once: true, passive: true });
    addEventListener('contextmenu', e => document.body.classList.contains('touch') && e.preventDefault());
  }

  /** Liga o modo toque uma única vez (menos resolução e sombras menores para aliviar o aparelho). */
  enable() {
    if (document.body.classList.contains('touch')) return;
    document.body.classList.add('touch');
    if (appBridge.inApp) document.body.classList.add('app');
    if (appBridge.android) this.#androidLayout();
    $('touch').style.display = 'block';
    this.game.renderer.enableLowPower();
    this.#fitGauges();
    addEventListener('resize', () => this.#fitGauges());
    this.game.resize();
  }

  /** Android: o minimapa é o botão do mapa; o endereço só aparece com o mapa aberto e a câmera se troca nas opções (hud.css). */
  #androidLayout() {
    const mini = this.game.hud.minimap;
    document.body.classList.add('android');
    mini.setAttribute('role', 'button');
    mini.setAttribute('aria-label', 'Abrir o mapa');
    // click, e não pointerdown: o mapa abre depois que o dedo sai, sem que o mesmo toque marque um destino nele
    mini.addEventListener('click', () => this.game.started && this.game.vehicleReady && this.game.runAction('map'));
  }

  /** Barra "⋯" no topo: setas, pisca-alerta, câmbio, dia/noite e pintura (usados de vez em quando). */
  toggleTray(open = !$('tx').classList.contains('open')) {
    $('tx').classList.toggle('open', open);
    $('tmore').setAttribute('aria-expanded', String(open));
  }

  /** Painel compacto (conta-giros e velocímetro) embaixo, no centro; um pouco maior em tablets. */
  #fitGauges() {
    const short = Math.min(innerWidth, innerHeight), gauges = this.game.hud.gauges;
    gauges.setCompact(true, short >= 700 ? 1.35 : short >= 480 ? 1.15 : 1);
    document.body.style.setProperty('--gauge-w', gauges.width * gauges.scale + 'px');   // setas coladas ao painel
  }

  // ------------------------------------------------------------------ zonas de segurar
  #bindZone(zone) {
    const buttons = [...zone.querySelectorAll('.tb[data-k]')];
    zone.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { zone.setPointerCapture(e.pointerId); } catch { /* ponteiro já foi embora */ }
      // retângulos lidos uma vez por toque (nada de layout forçado a cada movimento do dedo)
      const rects = buttons.filter(b => b.offsetParent !== null).map(b => [b, b.getBoundingClientRect()]);
      this.pointers.set(e.pointerId, { action: null, rects });
      this.#track(e);
    });
    zone.addEventListener('pointermove', e => this.pointers.has(e.pointerId) && this.#track(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      zone.addEventListener(type, e => {
        if (this.pointers.delete(e.pointerId)) this.#sync();
      });
    }
  }

  #track(e) {
    const p = this.pointers.get(e.pointerId);
    const action = this.#hit(p.rects, e.clientX, e.clientY);
    if (action === p.action) return;
    p.action = action;
    this.#sync();
  }

  /** Botão sob o dedo; fora de todos, o mais próximo a até SLOP px (ou nenhum). */
  #hit(rects, x, y) {
    let best = null, bestDistance = SLOP;
    for (const [button, r] of rects) {
      const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d === 0) return button.dataset.k;
      if (d < bestDistance) best = button.dataset.k, bestDistance = d;
    }
    return best;
  }

  /** Junta o que todos os dedos seguram e passa ao InputSystem (e ao visual "pressionado"). */
  #sync() {
    const held = new Set();
    for (const p of this.pointers.values()) if (p.action) held.add(p.action);
    for (const button of this.holdButtons) {
      const action = button.dataset.k, on = held.has(action);
      if (on !== this.held.has(action) || on !== button.classList.contains('down')) {
        this.input.down['@' + action] = on ? 1 : 0;
        button.classList.toggle('down', on);
      }
    }
    this.held = held;
  }
}
