import { $ } from '../utils/Helpers.js';
import { ACTIONS } from '../systems/InputSystem.js';

const SHADOW_LEVELS = ['off', 'low', 'medium', 'high'];

/**
 * Painéis de Opções e Controles (com troca de teclas) do menu principal.
 * A navegação entre telas fica em Interface.js; aqui só se liga cada opção à ação do Game.
 */
export class Menu {
  /**
   * @param actions { start, resume, restart, pause, selectMap, setGearbox, setDriveMode, setNight, setColor, setVolume, setGraphicsQuality, setShadows, setRenderDistance }
   */
  constructor(game, actions) {
    this.game = game;
    this.actions = actions;
    this.capture = null;        // { action, slot } enquanto espera a nova tecla

    $('pbtn').onpointerdown = e => { e.preventDefault(); if (game.started && !game.paused) actions.pause(); };
    $('o-gb').onclick = this.#segment(v => actions.setGearbox(v === 1));
    $('o-dm').onclick = this.#segment(v => actions.setDriveMode(v === 1));
    $('o-nt').onclick = this.#segment(v => actions.setNight(v === 1));
    $('o-quality').onclick = this.#segment(v => actions.setGraphicsQuality(['low', 'medium', 'high'][v]));
    $('o-diag').onclick = this.#segment(v => actions.setDiagnostics(v === 1));
    $('o-shadow').onclick = this.#segment(v => actions.setShadowQuality(SHADOW_LEVELS[v]));
    $('o-res').oninput = e => actions.setResolutionScale(+e.target.value / 100);
    $('o-distance').oninput = e => actions.setRenderDistance(+e.target.value);
    $('o-vol').oninput = e => actions.setVolume(e.target.value / 100);
    $('o-low').oninput = e => actions.setLowering(e.target.value / 100);
    $('ctlList').onclick = e => {
      const b = e.target.closest('.kbtn');
      if (!b) return;
      this.capture = { action: b.dataset.act, slot: +b.dataset.idx };
      $('ctlmsg').textContent = '';
      this.renderControls();
    };
    $('ctlreset').onclick = () => {
      game.input.resetBindings();
      game.updateHelp();
      $('ctlmsg').textContent = 'Controles restaurados.';
      this.renderControls();
    };
  }

  #segment(handler) {
    return e => {
      const b = e.target.closest('button');
      if (b) handler(+b.dataset.v);
    };
  }

  /** Esc durante a troca de tecla cancela a troca. Retorna true se tratou a tecla. */
  handleEscape() {
    if (!this.capture) return false;
    this.capture = null;
    this.renderControls();
    return true;
  }

  /** Enquanto espera uma tecla nova, consome qualquer tecla. */
  captureKey(code) {
    if (!this.capture) return false;
    const { action, slot } = this.capture;
    this.capture = null;
    if (code !== 'Escape') {
      $('ctlmsg').textContent = this.game.input.rebind(action, slot, code);
      this.game.updateHelp();
    }
    this.renderControls();
    return true;
  }

  renderControls() {
    const input = this.game.input;
    $('ctlList').innerHTML = ACTIONS.map(([id, description]) => '<span>' + description + '</span>' + [0, 1].map(slot => {
      const capturing = this.capture && this.capture.action === id && this.capture.slot === slot;
      return '<button class="kbtn' + (capturing ? ' cap' : '') + '" data-act="' + id + '" data-idx="' + slot + '">' +
        (capturing ? 'Pressione…' : input.keyName(input.bindings[id][slot])) + '</button>';
    }).join('')).join('');
  }

  /** Controle de rebaixamento: posição do carro atual e altura em cm. */
  refreshLowering() {
    const g = this.game;
    $('o-low').value = Math.round((g.settings.lowering[g.vehicleId] ?? 0) * 100);
    $('o-low-value').value = g.loweringCm ? '−' + g.loweringCm + ' cm' : 'Original';
  }

  /** Atualiza o estado visual das opções. */
  refresh() {
    const s = this.game.settings, toggle = (id, on) => document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('on', on(+b.dataset.v)));
    toggle('o-dm', v => (v === 1) === s.driftMode);
    toggle('o-gb', v => (v === 1) === s.manualGearbox);
    toggle('o-nt', v => (v === 1) === s.night);
    $('o-nt-row').hidden = !!this.game.matchRoom;        // online: o ciclo do servidor decide
    $('o-nt-online').hidden = !this.game.matchRoom;
    toggle('o-quality', v => v === ['low', 'medium', 'high'].indexOf(s.graphicsQuality));
    toggle('o-diag', v => (v === 1) === s.diagnostics);
    toggle('o-shadow', v => SHADOW_LEVELS[v] === s.shadowQuality);
    $('o-res').value = Math.round(s.resolutionScale * 100);
    $('o-res-value').value = Math.round(s.resolutionScale * 100) + '%';
    $('o-distance').value = s.renderDistance;
    $('o-distance-value').value = s.renderDistance + ' m';
    const colors = this.game.vehicleColors, swatches = $('o-col');
    if (swatches.dataset.vehicle !== this.game.vehicleId) {   // paleta do carro escolhido
      swatches.replaceChildren();
      swatches.dataset.vehicle = this.game.vehicleId;
      colors.forEach((c, i) => {
        const b = document.createElement('button');
        b.style.background = c;
        b.onclick = () => this.actions.setColor(i);
        swatches.appendChild(b);
      });
    }
    [...swatches.children].forEach((b, i) => b.classList.toggle('on', i === s.colorIndex));
    $('o-vol').value = Math.round(s.volume * 100);
    this.refreshLowering();
  }
}
