import { $ } from '../utils/Helpers.js';
import { Gauges } from './Gauges.js';
import { formatLapTime } from '../utils/MathUtils.js';

/** Informações durante a partida: tempo/rua, mensagens, mostradores, minimapa, setas, ações e destino do GPS. */
export class HUD {
  constructor() {
    this.root = $('hud');
    this.gauges = new Gauges($('gg'), $('gt'));
    this.minimap = $('mini');
    this.minimapCtx = this.minimap.getContext('2d');
    this.messageTimer = 0;
    this.actionsSignature = '';
    this.onAction = null;   // (id) => void
    $('acao').addEventListener('pointerdown', e => {
      const b = e.target.closest('button');
      if (b && b.dataset.acao) e.preventDefault(), this.onAction?.(b.dataset.acao);
    });
  }

  show() {
    this.root.style.display = 'block';
    $('hud-coins').hidden = this.coins == null;   // volta junto (a oficina esconde o HUD inteiro enquanto está aberta)
  }

  hide() {
    this.root.style.display = 'none';
    $('drift').hidden = true;
    $('hud-coins').hidden = true;
    $('posto').hidden = true;
    $('barco').hidden = true;
  }

  /** Medidor de drift: pontos, combo e barra até o próximo combo; escreve no DOM só quando muda. */
  setDrift(drift) {
    if (this.driftHold > 0) return;   // mostrando o resultado (pago ou perdido)
    const el = this.driftEl ??= { root: $('drift'), points: $('drift-points'), combo: $('drift-combo'), bar: $('drift-bar') };
    if (!drift.active) {
      if (!el.root.hidden) el.root.hidden = true;
      return;
    }
    if (el.root.hidden) el.root.hidden = false, el.root.classList.remove('fail', 'banked');
    const pts = Math.round(drift.points);
    if (pts !== this.driftShown) el.points.textContent = (this.driftShown = pts).toLocaleString('pt-BR');
    const combo = 'x' + drift.combo.toFixed(1).replace('.0', '');
    if (combo !== this.comboShown) el.combo.textContent = this.comboShown = combo;
    el.bar.style.width = Math.round(drift.comboProgress * 100) + '%';
  }

  #holdDrift(cls, text) {
    const root = $('drift');
    root.hidden = false;
    root.classList.remove('fail', 'banked');
    root.classList.add(cls);
    if (text != null) $('drift-points').textContent = text;
    this.driftShown = -1;
    this.driftHold = 1.4;
  }

  driftBanked(points) { this.#holdDrift('banked', points.toLocaleString('pt-BR')); }
  driftFail() { this.#holdDrift('fail'); }

  /** Moedas no canto (null esconde: modo offline e treino solo). Vale até a próxima chamada, mesmo com o HUD escondido e mostrado de novo. */
  showCoins(coins) {
    this.coins = coins;
    $('hud-coins').hidden = coins == null;
    if (coins != null) this.setCoins(coins);
  }

  /** Novo saldo (só muda o número: se as moedas não estão à vista, continuam escondidas). */
  setCoins(coins) {
    if (this.coins == null) return;
    this.coins = coins;
    $('hud-coins').textContent = coins.toLocaleString('pt-BR');
  }

  /** Hora do jogo no modo online ("18:42"); null esconde. */
  setClock(text) {
    const el = $('clock');
    el.hidden = !text;
    if (text) el.textContent = '\u{1F552} ' + text;
  }

  message(text, seconds = 3) {
    const el = $('msg');
    el.textContent = text;
    el.style.opacity = 1;
    this.messageTimer = seconds;
  }

  clearMessage() { this.messageTimer = 0, $('msg').style.opacity = 0; }

  /** Conta o tempo das mensagens (só enquanto o jogo roda, como antes). */
  tick(dt) {
    if (this.messageTimer > 0 && (this.messageTimer -= dt) <= 0) $('msg').style.opacity = 0;
    if (this.driftHold > 0 && (this.driftHold -= dt) <= 0) $('drift').hidden = true;
  }

  /**
   * Botões de ação contextuais. Recebe uma chave numérica do estado e só monta a lista
   * (arrays e textos) quando a chave muda.
   */
  updateActions(key, build) {
    if (key === this.actionsKey) return;
    this.actionsKey = key;
    this.setActions(build());
  }

  /** Mostradores e setas do carro: só com o jogador dentro dele. */
  setCarPanel(show) {
    if (show === this.carPanel) return;
    this.carPanel = show;
    for (const id of ['sp', 'sg']) $(id).style.display = show ? '' : 'none';
  }

  setMapMode(map) {
    document.body.classList.toggle('cidade', map.bodyClass === 'cidade');
    if (map.title) $('city-name').textContent = '\u{1F4CD} ' + map.title, $('city-credit').textContent = map.credit || '';
  }

  setLap(lap) {
    $('lap').textContent = lap;
  }

  setBest(ms) {
    $('best').textContent = ms ? formatLapTime(ms) : '–';
  }

  setTimerText(text) {
    if (text === this.timerText) return;
    this.timerText = text;
    (this.timeEl || (this.timeEl = $('time'))).textContent = text;
  }

  setHelp(text) {
    $('help').textContent = text;
  }

  fadeHelpLater() {
    clearTimeout(this.helpTimer);
    this.helpTimer = setTimeout(() => ($('help').style.opacity = 0), 9e3);
  }

  /** Mostra a ajuda de novo por alguns segundos (trocou entre teclado e controle). */
  showHelp() {
    $('help').style.opacity = '';
    this.fadeHelpLater();
  }

  setDriveModeButton(drift) {
    $('bmodo').textContent = drift ? '💨 Modo drift' : '🚗 Modo normal';
  }

  /** Destino do GPS ("◆ Rua X · 1,2 km"). */
  setDestination(gps) {
    const html = !gps || !gps.hasDestination || !gps.label ? null : gps.routeFound ? "<span style='color:#d48cff'>◆</span> " + gps.label : gps.label;
    // compara com o último texto escrito: o innerHTML lido volta com outras aspas e nunca era igual (refazia o DOM a cada quadro)
    if (html === this.destinationHtml) return;
    this.destinationHtml = html;
    const el = $('dest');
    el.hidden = html === null;
    if (html !== null) el.innerHTML = html;
  }

  /** Setas e farol no painel (escreve no DOM só quando algo muda). */
  setSignals(ctrl) {
    const lights = ctrl.activeLights;
    const key = (ctrl.indicatorLeftOn ? 1 : 0) | (ctrl.indicatorRightOn ? 2 : 0) | (lights << 2) | (ctrl.manual ? 16 : 0);
    if (key === this.signalsKey) return;
    this.signalsKey = key;
    const el = this.signalEls || (this.signalEls = { sl: $('sl'), sr: $('sr'), hl: $('hl'), gm: $('gm'), lights: $('tlights') });
    el.sl.classList.toggle('on', ctrl.indicatorLeftOn);
    el.sr.classList.toggle('on', ctrl.indicatorRightOn);
    el.hl.className = lights === 2 ? 'hi' : lights ? 'lo' : '';
    el.gm.textContent = ctrl.manual ? 'M' : 'A';
    // controles de toque: botão dos faróis aceso e as marchas +/− só no câmbio manual
    el.lights.className = el.lights.className.replace(/\s*\b(lo|hi)\b/g, '') + (lights === 2 ? ' hi' : lights ? ' lo' : '');
    document.body.classList.toggle('manual', !!ctrl.manual);
  }

  /** Botões de ação contextuais (só refaz o HTML quando mudam). */
  setActions(actions) {
    const sig = actions.map(a => a[0] + a[1] + (a[2] || '')).join('|');   // com a tecla: ela muda entre teclado e controle
    if (sig === this.actionsSignature) return;
    this.actionsSignature = sig;
    $('acao').innerHTML = actions.map(([id, text, key]) =>
      "<button data-acao='" + id + "'" + (id ? '' : ' disabled') + '>' + text + (key && key !== '—' ? " <kbd data-k='" + key + "'>" + key + '</kbd>' : '') + '</button>').join('');
  }

  draw(ctrl, map, focus, remote, car = null, nitro = null) {
    const kit = !!nitro?.kit;   // botão N₂O (toque) só aparece com o kit de nitro instalado
    if (kit !== this.nitroKit) this.nitroKit = kit, document.body.classList.toggle('nitro-kit', kit);
    this.gauges.draw(ctrl, car, nitro);
    map.drawMinimap(this.minimapCtx, this.minimap, focus, remote);
  }
}
