import { $ } from '../utils/Helpers.js';
import { Calibrator } from '../input/wheel/Calibration.js';
import { assignBinding, commandName, conflictsOf, pedalOn, resolveBindings, shortLabel, FALLBACK } from '../input/wheel/WheelCommands.js';
import { BUTTON_ACTIONS, isConfigured } from '../input/wheel/ProfileStore.js';
import { steerOutput, steerDegrees, pedalOutput, readSource, bindingLabel, bindingActive } from '../input/wheel/AxisChannel.js';
import { deviceKey, deviceName, classifyPad } from '../input/wheel/deviceId.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const GROUPS = [['drive', 'Dirigindo'], ['services', 'Táxi, entregas e ações'], ['menus', 'Menus e painéis']];
const PEDAL_NAMES = { throttle: 'acelerador', brake: 'freio', clutch: 'embreagem', handbrake: 'freio de mão' };
const PEDALS = [['throttle', 'Acelerador'], ['brake', 'Freio'], ['clutch', 'Embreagem'], ['handbrake', 'Freio de mão']];

/**
 * Painel "Volante e controles personalizados" (aba Controles): escolha do dispositivo, assistente de
 * calibração, medidores ao vivo (eixos e botões brutos + saída já condicionada), curvas, zonas mortas,
 * inversões, rotação, atribuição de botões e perfis por dispositivo.
 * Só trabalha enquanto a aba está visível; os elementos são criados uma vez e atualizados no lugar.
 */
export class WheelSettings {
  constructor(game) {
    this.game = game;
    this.input = game.input;
    this.store = game.input.wheel.store;
    this.root = $('wheel-settings');
    this.cal = new Calibrator();
    this.selected = -1;          // índice do pad escolhido
    this.capture = null;         // ação de botão esperando um clique do volante
    this.prevRole = 'auto';
    this.sig = '';
    this.axisEls = [];
    this.btnEls = [];
    if (!this.root) return;
    this.#build();
    this.input.onUpdate = () => this.tick();
  }

  // ------------------------------------------------------------------ estrutura
  #build() {
    const meter = (id, label) => `<div class="wh-meter"><span>${label}</span><div class="wh-bar"><i id="${id}"></i></div><output id="${id}-v">0%</output></div>`;
    const slider = (id, label, min, max, step) => `<div class="row"><label for="${id}">${label}</label><span class="distance-control"><input id="${id}" type="range" min="${min}" max="${max}" step="${step}"><output id="${id}-v"></output></span></div>`;
    const check = (id, label) => `<label class="controller-invert"><input id="${id}" type="checkbox"> ${label}</label>`;
    this.root.innerHTML = `
      <h3>Volante e controles personalizados</h3>
      <p class="muted small">Funciona com volantes (qualquer marca) e com controles de mapeamento diferente do Xbox: o jogo descobre os eixos e botões pela calibração, sem presumir modelo.</p>
      <div class="row"><label for="wh-device">Dispositivo</label><select id="wh-device"></select></div>
      <p id="wh-status" class="muted small"></p>
      <div class="wh-actions">
        <button class="btn" id="wh-cal" type="button">Calibrar</button>
        <label class="wh-role">Tratar como <select id="wh-role"><option value="auto">Automático</option><option value="wheel">Volante / personalizado</option><option value="gamepad">Controle padrão (Xbox)</option></select></label>
        <button class="btn" id="wh-reset" type="button">Apagar perfil</button>
      </div>
      <div id="wh-wizard" class="wh-wizard" hidden>
        <b id="wh-prompt"></b>
        <div class="wh-bar"><i id="wh-prog"></i></div>
        <p id="wh-notice" class="muted small"></p>
        <div class="wh-actions"><button class="btn" id="wh-finish" type="button">Concluir etapa</button><button class="btn" id="wh-skip" type="button">Pular</button><button class="btn" id="wh-skiprest" type="button">Pular os botões restantes</button><button class="btn" id="wh-cancel" type="button">Cancelar</button></div>
      </div>
      <div id="wh-live" class="wh-live" hidden>
        <div class="wh-steer"><div class="wh-bar wh-bipolar"><i id="wh-steer"></i></div><output id="wh-steer-v">0°</output></div>
        ${meter('wh-thr', 'Acelerador')}${meter('wh-brk', 'Freio')}${meter('wh-clu', 'Embreagem')}${meter('wh-hb', 'Freio de mão')}
        <div class="wh-raw"><b>Eixos brutos</b><div id="wh-axes" class="wh-axes"></div><b>Botões</b><div id="wh-btns" class="wh-btns"></div></div>
        <h4>Direção</h4>
        ${slider('wh-s-dz', 'Zona morta', 0, 0.3, 0.005)}
        ${slider('wh-s-gamma', 'Curva (1 = linear; maior = mais suave no centro)', 0.5, 2.5, 0.05)}
        ${slider('wh-s-rot', 'Giro total do volante (graus)', 90, 2700, 10)}
        ${slider('wh-s-game', 'Giro usado no jogo (graus)', 90, 2700, 10)}
        ${check('wh-s-inv', 'Inverter direção')}
        <h4>Pedais</h4>
        ${slider('wh-p-dz', 'Zona morta dos pedais', 0, 0.3, 0.005)}
        ${slider('wh-t-gamma', 'Curva do acelerador', 0.5, 2.5, 0.05)}
        ${slider('wh-b-gamma', 'Curva do freio', 0.5, 2.5, 0.05)}
        <div class="wh-inverts">${check('wh-t-inv', 'Inverter acelerador')}${check('wh-b-inv', 'Inverter freio')}${check('wh-c-inv', 'Inverter embreagem')}</div>
        <h4>Comportamento do carro</h4>
        ${slider('wh-speed', 'Esterço diminui com a velocidade (0 = proporcional ao volante)', 0, 1, 0.05)}
        ${slider('wh-lock', 'Limite do ângulo das rodas no modo drift (o do carro vale se for menor)', 25, 60, 1)}
        ${slider('wh-assist', 'As rodas acompanham a derrapada (cáster; 0 = só a sua mão)', 0, 1, 0.05)}
        ${slider('wh-smooth', 'Suavização do volante (0 = resposta imediata)', 0, 1, 0.05)}
        <h4>Botões</h4>
        <p class="muted small">Clique num comando e aperte o botão do volante. A partida é separada da ação do momento. Um botão pode ter uma função dirigindo e outra nos menus; duas na mesma situação é conflito, e vale a última escolhida.</p>
        <p id="wh-conflict" class="wh-conflict" role="status" hidden></p>
        <div id="wh-buttons" class="wh-buttons"></div>
        <div class="wh-actions"><button class="btn" id="wh-export" type="button">Exportar perfil</button><button class="btn" id="wh-import" type="button">Importar perfil</button></div>
        <textarea id="wh-json" class="wh-json" rows="3" spellcheck="false" hidden></textarea>
      </div>`;
    const on = (id, ev, fn) => { $(id)[ev] = fn; };
    on('wh-device', 'onchange', e => { this.selected = +e.target.value; this.#cancelCal(); this.sig = ''; });
    on('wh-cal', 'onclick', () => this.#startCal());
    on('wh-finish', 'onclick', () => this.cal.finishStep());
    on('wh-skip', 'onclick', () => this.cal.skip());
    on('wh-skiprest', 'onclick', () => this.cal.skipRest());
    on('wh-cancel', 'onclick', () => this.#cancelCal());
    on('wh-role', 'onchange', e => this.#edit(p => { p.role = e.target.value; }));
    on('wh-reset', 'onclick', () => { const k = this.#key(); if (k) this.store.remove(k), this.#refreshWheel(), this.sig = ''; });
    const bind = (id, apply) => { $(id).oninput = $(id).onchange = e => { const t = e.target; apply(t.type === 'checkbox' ? t.checked : +t.value); }; };
    const steer = fn => v => this.#edit(p => { if (p.steer) fn(p.steer, v); });
    const pedal = (role, fn) => v => this.#edit(p => { if (p[role]) fn(p[role], v); });
    bind('wh-s-dz', steer((c, v) => { c.deadzone = v; }));
    bind('wh-s-gamma', steer((c, v) => { c.gamma = v; }));
    bind('wh-s-rot', steer((c, v) => { const same = c.gameRotationDeg >= c.rotationDeg; c.rotationDeg = v; if (same || c.gameRotationDeg > v) c.gameRotationDeg = v; }));
    bind('wh-s-game', steer((c, v) => { c.gameRotationDeg = v; }));
    bind('wh-s-inv', steer((c, v) => { c.invert = v; }));
    bind('wh-p-dz', v => this.#edit(p => { for (const [r] of PEDALS) if (p[r]) p[r].deadzone = v; }));
    bind('wh-t-gamma', pedal('throttle', (c, v) => { c.gamma = v; }));
    bind('wh-b-gamma', pedal('brake', (c, v) => { c.gamma = v; }));
    bind('wh-t-inv', pedal('throttle', (c, v) => { c.invert = v; }));
    bind('wh-b-inv', pedal('brake', (c, v) => { c.invert = v; }));
    bind('wh-c-inv', pedal('clutch', (c, v) => { c.invert = v; }));
    bind('wh-speed', v => this.#edit(p => { p.tuning.speedSensitivity = v; }));
    bind('wh-lock', v => this.#edit(p => { p.tuning.steerLockDeg = v; }));
    bind('wh-smooth', v => this.#edit(p => { p.tuning.smoothing = v; }));
    bind('wh-assist', v => this.#edit(p => { p.tuning.assist = v; }));
    $('wh-buttons').onclick = e => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      this.#notice('');
      if (b.dataset.clear) this.capture = null, this.#edit(p => { delete p.buttons[b.dataset.act]; });
      else this.capture = this.capture === b.dataset.act ? null : b.dataset.act, this.capRef = null;
      this.sig = '';
    };
    $('wh-export').onclick = () => { const t = $('wh-json'); t.hidden = false; t.value = this.store.exportJson(this.#key()); t.select(); };
    $('wh-import').onclick = () => {
      const t = $('wh-json');
      if (t.hidden || !t.value.trim()) { t.hidden = false; t.value = ''; t.placeholder = 'Cole aqui o perfil exportado e clique em Importar de novo'; return; }
      if (this.store.importJson(t.value, this.#key())) { t.hidden = true; this.#refreshWheel(); this.sig = ''; }
      else t.value = 'Perfil inválido.';
    };
  }

  // ------------------------------------------------------------------ dispositivo / perfil
  #pad() {
    const pads = this.input.connectedPads;
    return pads.find(p => p.index === this.selected) || pads[0] || null;
  }

  #key() {
    const pad = this.#pad();
    return pad ? deviceKey(pad) : '';
  }

  #profile() {
    const pad = this.#pad();
    return pad ? this.store.ensure(deviceKey(pad), deviceName(pad)) : null;
  }

  /** Edita uma cópia do perfil e grava (os controles ao vivo refletem no próximo quadro). */
  #edit(fn) {
    const base = this.#profile();
    if (!base) return;
    const copy = JSON.parse(JSON.stringify(base));
    fn(copy);
    this.store.set(copy);
    this.#refreshWheel();
    this.#fillControls(this.#profile());
  }

  #notice(text) {
    const el = $('wh-conflict');
    el.hidden = !text;
    el.textContent = text;
  }

  #refreshWheel() {
    this.input.wheel.refresh();
    this.game.updateHelp?.();
  }

  #startCal() {
    const pad = this.#pad();
    if (!pad) return;
    this.prevRole = this.#profile().role;
    if (classifyPad(pad, this.prevRole) !== 'wheel') this.#edit(p => { p.role = 'wheel'; });   // sai do caminho do controle padrão
    this.input.wheel.calibrating = true;
    this.cal.start(pad, performance.now());
    this.capture = null;
  }

  #cancelCal() {
    if (!this.cal.running) return;
    this.input.wheel.calibrating = false;
    this.cal.cancel();
    const p = this.#profile();
    if (p && !isConfigured(p) && this.prevRole !== p.role) this.#edit(c => { c.role = this.prevRole; });
  }

  #finishCal() {
    this.saved = true;
    this.input.wheel.calibrating = false;
    this.#edit(p => {
      this.cal.applyTo(p);
      const rot = p.steer?.rotationDeg;
      if (p.steer && rot && !p.steer.gameRotationDeg) p.steer.gameRotationDeg = rot;
    });
    this.cal.reset();
    this.sig = '';
  }

  // ------------------------------------------------------------------ quadro
  get visible() {
    return !!this.root && !$('ui').hidden && !$('tab-controls').hidden && !$('topbar').hidden;
  }

  tick() {
    const w = this.input.wheel;
    if (!this.visible) this.capture = null;
    w.suspended = this.visible && (this.cal.running || !!this.capture);   // o botão pedido não aciona nada no menu
    if (!this.visible) return;
    const pad = this.#pad(), pads = this.input.connectedPads;
    const sig = pads.map(p => p.index + p.id).join('|') + '#' + (pad?.index ?? -1) + (this.cal.running ? 'c' : '') + (this.capture || '') + (this.#profile()?.role || '');
    if (sig !== this.sig) this.#renderStatic(pad, pads), this.sig = sig;
    if (!pad) return;
    if (this.cal.done) this.#finishCal();      // última etapa pode terminar por clique (Pular), fora do feed
    const profile = this.#profile();
    if (this.cal.running) {
      this.cal.feed(pad, performance.now());
      if (this.cal.done) this.#finishCal();
      $('wh-prompt').textContent = this.cal.prompt;
      $('wh-prog').style.width = Math.round((this.cal.progress || 0) * 100) + '%';
      $('wh-notice').textContent = this.cal.notice || '';
      $('wh-skiprest').hidden = this.cal.step?.type !== 'button';
    } else if (this.capture) {
      const binding = this.#captureBinding(pad, profile);
      if (binding !== null) {
        const act = this.capture;
        this.capture = null;
        const pedal = pedalOn(profile, binding), name = shortLabel({}, binding);
        if (pedal) this.#notice(`${name} já é o pedal de ${PEDAL_NAMES[pedal]}: escolha outro para “${commandName(act)}”.`);
        else {
          let lost = [];
          this.#edit(p => { lost = assignBinding(p.buttons, act, binding); });
          this.#notice(lost.length ? `Conflito: ${name} era de “${lost.map(commandName).join('”, “')}”, que ficou sem botão próprio.` : '');
        }
        this.sig = '';
      }
    }
    this.#renderLive(pad, profile);
  }

  /** Botão apertado ou direcional (eixo que saltou e ficou estável num valor) desde o início da captura. */
  #captureBinding(pad, profile) {
    const b = pad.buttons, a = pad.axes;
    if (!this.capRef || this.capRef.length !== a.length) this.capRef = Float64Array.from(a), this.capLast = Float64Array.from(a), this.capStable = new Uint8Array(a.length), this.capHeld = new Set(Array.from(b, (x, j) => (x.pressed || x.value > 0.3 ? j : -1)));
    for (let j = 0; j < b.length; j++) {
      const on = b[j].pressed || b[j].value > 0.6;
      if (!on) this.capHeld.delete(j);                       // o botão que abriu a captura só conta depois de solto
      else if (!this.capHeld.has(j)) return j;
    }
    const used = new Set([profile.steer?.index, ...['throttle', 'brake', 'clutch', 'handbrake'].map(r => profile[r]?.src === 'axis' ? profile[r].index : undefined)]);
    for (let i = 0; i < a.length; i++) {
      if (used.has(i)) continue;
      const v = a[i] || 0;
      if (Math.abs(v - this.capRef[i]) < 0.1) { this.capStable[i] = 0; this.capLast[i] = v; continue; }
      this.capStable[i] = Math.abs(v - this.capLast[i]) < 0.02 ? Math.min(255, this.capStable[i] + 1) : 0;
      this.capLast[i] = v;
      if (this.capStable[i] >= 3) return { axis: i, value: v };
    }
    return null;
  }

  #renderStatic(pad, pads) {
    const sel = $('wh-device');
    sel.innerHTML = pads.length
      ? pads.map(p => `<option value="${p.index}"${p.index === pad?.index ? ' selected' : ''}>${esc(deviceName(p))} — ${p.axes.length} eixos, ${p.buttons.length} botões</option>`).join('')
      : '<option>Nenhum dispositivo detectado</option>';
    const live = $('wh-live'), wizard = $('wh-wizard');
    if (!pad) {
      $('wh-status').textContent = 'Conecte o volante/controle e mexa nele ou aperte um botão (o navegador só o revela depois disso).';
      live.hidden = true; wizard.hidden = true; $('wh-cal').disabled = true;
      return;
    }
    const p = this.#profile();
    const kind = this.input.wheel.roleOf(pad);   // o mesmo critério usado no jogo
    $('wh-cal').disabled = false;
    $('wh-role').value = p.role;
    $('wh-status').textContent = (this.saved ? 'Calibração salva. ' : '') + (isConfigured(p)
      ? `Perfil calibrado (${kind === 'wheel' ? 'volante / personalizado' : 'controle padrão'}). Mapeamento do navegador: ${pad.mapping || 'não padrão'}.`
      : kind === 'wheel'
        ? 'Dispositivo reconhecido como volante, mas ainda sem calibração: clique em Calibrar.'
        : 'Tratado como controle padrão (Xbox). Se for um volante ou um controle diferente, clique em Calibrar.');
    wizard.hidden = !this.cal.running;
    live.hidden = false;
    this.#buildRaw(pad);
    this.#fillControls(p);
    const { bindings, holdQuick, linear } = resolveBindings(p.buttons);
    const row = ([id, label]) => {
      const waiting = this.capture === id, own = p.buttons[id], clash = conflictsOf(p.buttons, id);
      let note = '';
      if (clash.length) note = `<small class="wh-clash">⚠ mesmo botão de “${clash.map(commandName).join('”, “')}”</small>`;
      else if (own === undefined && bindings[id] !== undefined) note = `<small>usa o de “${commandName(FALLBACK[id])}”: ${esc(shortLabel(p.buttons, bindings[id]))}</small>`;
      else if (id === 'quick' && holdQuick) note = `<small>segure ${esc(shortLabel(p.buttons, bindings.action))}</small>`;
      else if (id === 'vehicle' && own === undefined && bindings.action !== undefined) note = '<small>usa o de ação, com o carro parado</small>';
      else if (id === 'dpadUp' && linear && bindings.next !== undefined) note = '<small>sem direcional: as marchas andam pelos menus</small>';
      return `<span>${label}${note}</span><button type="button" class="kbtn${waiting ? ' cap' : ''}${clash.length ? ' clash' : ''}" data-act="${id}">${waiting ? 'Pressione…' : bindingLabel(own)}</button><button type="button" class="btn-small" data-act="${id}" data-clear="1" aria-label="Limpar ${label}">×</button>`;
    };
    $('wh-buttons').innerHTML = GROUPS.map(([group, title]) => `<b class="wh-group">${title}</b>` + BUTTON_ACTIONS.filter(a => a[3] === group).map(row).join('')).join('');
    this.rowEls = Array.from($('wh-buttons').querySelectorAll('.kbtn'));
  }

  #buildRaw(pad) {
    const a = $('wh-axes'), b = $('wh-btns');
    a.innerHTML = Array.from(pad.axes, (_, i) => `<div class="wh-axis"><span>E${i}</span><div class="wh-bar wh-bipolar"><i></i></div><output>0.00</output></div>`).join('');
    b.innerHTML = Array.from(pad.buttons, (_, i) => `<span class="wh-led" title="Botão ${i + 1}">${i + 1}</span>`).join('');
    this.axisEls = Array.from(a.children, el => [el.querySelector('i'), el.querySelector('output')]);
    this.btnEls = Array.from(b.children);
  }

  #fillControls(p) {
    const set = (id, v, fmt) => { const el = $(id); if (el.type === 'checkbox') el.checked = !!v; else el.value = v; const o = $(id + '-v'); if (o) o.value = fmt ? fmt(v) : v; };
    const s = p.steer;
    set('wh-s-dz', s?.deadzone ?? 0, v => Math.round(v * 100) + '%');
    set('wh-s-gamma', s?.gamma ?? 1, v => (+v).toFixed(2));
    set('wh-s-rot', s?.rotationDeg ?? 900, v => v + '°');
    set('wh-s-game', s?.gameRotationDeg ?? 900, v => v + '°');
    set('wh-s-inv', s?.invert);
    set('wh-p-dz', p.throttle?.deadzone ?? 0.03, v => Math.round(v * 100) + '%');
    set('wh-t-gamma', p.throttle?.gamma ?? 1, v => (+v).toFixed(2));
    set('wh-b-gamma', p.brake?.gamma ?? 1, v => (+v).toFixed(2));
    set('wh-t-inv', p.throttle?.invert); set('wh-b-inv', p.brake?.invert); set('wh-c-inv', p.clutch?.invert);
    set('wh-speed', p.tuning.speedSensitivity, v => Math.round(v * 100) + '%');
    set('wh-lock', p.tuning.steerLockDeg, v => +v >= 60 ? 'todo' : v + '°');
    set('wh-smooth', p.tuning.smoothing, v => Math.round(v * 100) + ' ms');
    set('wh-assist', p.tuning.assist, v => Math.round(v * 100) + '%');
  }

  #renderLive(pad, p) {
    const axes = pad.axes, buttons = pad.buttons;
    if (this.axisEls.length !== axes.length || this.btnEls.length !== buttons.length) { this.sig = ''; return; }
    for (let i = 0; i < axes.length; i++) {
      const v = axes[i] || 0, [bar, out] = this.axisEls[i];
      bar.style.transform = `translateX(${(v * 50).toFixed(1)}%)`;
      out.textContent = v.toFixed(2);
    }
    for (let j = 0; j < buttons.length; j++) this.btnEls[j].classList.toggle('on', buttons[j].pressed || buttons[j].value > 0.5);
    const bar = (id, v) => { $(id).style.width = Math.round(v * 100) + '%'; $(id + '-v').value = Math.round(v * 100) + '%'; };
    if (p.steer) {
      const raw = axes[p.steer.index] || 0, v = steerOutput(raw, p.steer);
      $('wh-steer').style.transform = `translateX(${(v * 50).toFixed(1)}%)`;
      $('wh-steer-v').value = Math.round(steerDegrees(raw, p.steer)) + '°';
    }
    bar('wh-thr', p.throttle ? pedalOutput(readSource(pad, p.throttle), p.throttle) : 0);
    bar('wh-brk', p.brake ? pedalOutput(readSource(pad, p.brake), p.brake) : 0);
    bar('wh-clu', p.clutch ? pedalOutput(readSource(pad, p.clutch), p.clutch) : 0);
    for (const el of this.rowEls) el.classList.toggle('on', bindingActive(pad, p.buttons[el.dataset.act]));
    const held = bindingActive(pad, p.buttons.handbrake);
    bar('wh-hb', held ? 1 : p.handbrake ? pedalOutput(readSource(pad, p.handbrake), p.handbrake) : 0);
  }
}
