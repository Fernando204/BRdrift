import { RADIO_SONGS, RADIO_STATIONS } from '../systems/MusicSystem.js';
import { colorName, swatchOf } from '../vehicles/Finishes.js';
import { $ } from '../utils/Helpers.js';
import { ACTIONS } from '../systems/InputSystem.js';
import { WheelSettings } from './WheelSettings.js';

const SHADOW_LEVELS = ['off', 'low', 'medium', 'high'];
const SPEED_FX = ['off', 'low', 'high'];

/**
 * Painéis de Opções e Controles (com troca de teclas) do menu principal.
 * A navegação entre telas fica em Interface.js; aqui só se liga cada opção à ação do Game.
 */
export class Menu {
  /**
   * @param actions { start, resume, restart, pause, selectMap, setGearbox, setDriveMode, setNight, setColor, setVolume, setMusicVolume, setRadioStation, setRadioSong, nextSong, setGraphicsQuality, setShadows, setRenderDistance }
   */
  constructor(game, actions) {
    this.game = game;
    this.actions = actions;
    this.capture = null;        // { action, slot } enquanto espera a nova tecla
    this.wheel = new WheelSettings(game);

    $('pbtn').onpointerdown = e => { e.preventDefault(); if (game.started && !game.paused) actions.pause(); };
    $('o-gb').onclick = this.#segment(v => actions.setGearbox(v === 1));
    $('o-dm').onclick = this.#segment(v => actions.setDriveMode(v === 1));
    $('o-nt').onclick = this.#segment(v => actions.setNight(v === 1));
    $('o-quality').onclick = this.#segment(v => actions.setGraphicsQuality(['low', 'medium', 'high'][v]));
    $('o-diag').onclick = this.#segment(v => actions.setDiagnostics(v === 1));
    $('o-shadow').onclick = this.#segment(v => actions.setShadowQuality(SHADOW_LEVELS[v]));
    $('o-res').oninput = e => actions.setResolutionScale(+e.target.value / 100);
    $('o-cam').onclick = this.#segment(v => actions.setFirstPerson(!!v));
    $('o-speedfx').onclick = this.#segment(v => actions.setSpeedEffects(SPEED_FX[v]));
    $('o-distance').oninput = e => actions.setRenderDistance(+e.target.value);
    $('o-vol').oninput = e => actions.setVolume(e.target.value / 100);
    $('o-music').oninput = e => actions.setMusicVolume(e.target.value / 100);
    for (const [id, options, set] of [['o-station', RADIO_STATIONS, actions.setRadioStation], ['o-song', RADIO_SONGS, actions.setRadioSong]]) {
      $(id).replaceChildren(...Object.entries(options).map(([value, label]) => new Option(label, value)));
      $(id).onchange = e => set(e.target.value);
    }
    $('o-next').onclick = () => actions.nextSong();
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
    const padSettings = [
      ['pad-camera', 'gamepadCameraSensitivity'],
      ['pad-deadzone', 'gamepadDeadzone'],
      ['pad-steering', 'gamepadSteeringSensitivity'],
    ];
    for (const [id, key] of padSettings) {
      $(id).oninput = e => {
        game.settings[key] = +e.target.value;
        game.saveSettings();
        this.refreshControllerSettings();
      };
    }
    $('pad-invert-y').onchange = e => {
      game.settings.gamepadInvertY = e.target.checked;
      game.saveSettings();
    };
    $('pad-rumble').onchange = e => {
      game.settings.gamepadRumble = e.target.checked;
      game.saveSettings();
      if (e.target.checked) game.gamepadController?.vibrate(0.5, 0.5, 250);
    };
    $('pad-reset').onclick = () => {
      game.settings.gamepadCameraSensitivity = 1;
      game.settings.gamepadDeadzone = 0.16;
      game.settings.gamepadInvertY = false;
      game.settings.gamepadRumble = true;
      game.settings.gamepadSteeringSensitivity = 1;
      game.saveSettings();
      this.refreshControllerSettings();
    };
    this.refreshControllerSettings();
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

  refreshControllerSettings() {
    const settings = this.game.settings;
    $('pad-camera').value = settings.gamepadCameraSensitivity;
    $('pad-camera-value').value = settings.gamepadCameraSensitivity.toFixed(2) + '×';
    $('pad-deadzone').value = settings.gamepadDeadzone;
    $('pad-deadzone-value').value = Math.round(settings.gamepadDeadzone * 100) + '%';
    $('pad-steering').value = settings.gamepadSteeringSensitivity;
    $('pad-steering-value').value = settings.gamepadSteeringSensitivity.toFixed(2) + '×';
    $('pad-invert-y').checked = settings.gamepadInvertY;
    $('pad-rumble').checked = settings.gamepadRumble;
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
    toggle('o-cam', v => !!v === s.firstPersonCamera);
    toggle('o-speedfx', v => SPEED_FX[v] === s.speedEffects);
    $('o-station').value = s.radioStation;
    $('o-song').value = s.radioSong;
    $('o-song').disabled = $('o-next').disabled = s.radioStation === 'off';
    $('o-now').textContent = this.game.music?.title || (s.radioStation === 'off' ? 'Rádio desligado' : s.radioSong === 'pista' ? 'Toca ao entrar numa pista' : 'Toca no carro e nas pistas');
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
        b.style.background = swatchOf(c);
        b.title = colorName(c);
        b.onclick = () => this.actions.setColor(i);
        swatches.appendChild(b);
      });
    }
    [...swatches.children].forEach((b, i) => b.classList.toggle('on', i === s.colorIndex));
    $('o-vol').value = Math.round(s.volume * 100);
    $('o-music').value = Math.round(s.musicVolume * 100);
    this.refreshLowering();
  }
}
