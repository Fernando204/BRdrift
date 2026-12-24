import { DEFAULT_STEER, DEFAULT_PEDAL } from './AxisChannel.js';
import { WIZARD_BUTTONS } from './ProfileStore.js';
import { assignBinding, commandName, FALLBACK } from './WheelCommands.js';

/**
 * Assistente de calibração por captura: nenhum índice de eixo/botão é presumido. O jogador executa o gesto
 * pedido e o assistente descobre qual eixo variou (em relação ao repouso medido no início), em que direção
 * (polaridade do pedal) e até onde (limites). Botões entram por borda de subida e botões já pressionados
 * no início são ignorados até serem soltos.
 */
export const CAL_STEPS = [
  { id: 'steer', type: 'steer', text: 'Gire o volante todo para a ESQUERDA, depois todo para a DIREITA e deixe no centro.' },
  { id: 'throttle', type: 'pedal', text: 'Pise fundo no ACELERADOR e solte.' },
  { id: 'brake', type: 'pedal', text: 'Pise fundo no FREIO e solte.' },
  { id: 'clutch', type: 'pedal', text: 'Pise fundo na EMBREAGEM e solte (opcional).' },
  { id: 'handbrake', type: 'any', text: 'Acione o FREIO DE MÃO: alavanca ou botão (opcional).' },
  ...WIZARD_BUTTONS.map(id => (
    { id, type: 'button', text: 'Pressione o botão ou direcional para: ' + commandName(id)
      + (FALLBACK[id] ? ' (opcional: sem ele, vale o de “' + commandName(FALLBACK[id]) + '”).' : ' (opcional).') })),
];

const MIN_EXCURSION = 0.35;     // variação mínima de um eixo para contar como "movido"
const STEER_SIDE = 0.3;         // quanto cada lado do volante precisa ter sido percorrido
const RELEASE = 0.15;           // volta ao repouso (fração da excursão) para o pedal ser considerado solto
const BASELINE_MS = 500;
const BASELINE_FRAMES = 10;

const btnValue = b => (b ? Math.max(b.value || 0, b.pressed ? 1 : 0) : 0);

export class Calibrator {
  constructor(steps = CAL_STEPS) {
    this.steps = steps;
    this.reset();
  }

  reset() {
    this.running = false;
    this.done = false;
    this.index = -1;
    this.phase = 'idle';          // idle | baseline | step
    this.notice = '';
    this.result = null;           // { steer, throttle, brake, clutch, handbrake, buttons }
  }

  get step() {
    return this.steps[this.index] || null;
  }

  get prompt() {
    if (this.done) return 'Calibração concluída. Teste os comandos abaixo e salve.';
    if (this.phase === 'baseline') return 'Solte o volante e os pedais e não toque em nada…';
    return this.step ? this.step.text : '';
  }

  start(pad, now = 0) {
    this.reset();
    this.running = true;
    this.phase = 'baseline';
    this.index = 0;
    this.t0 = now;
    this.frames = 0;
    this.result = { steer: null, throttle: null, brake: null, clutch: null, handbrake: null, buttons: {} };
    const na = pad?.axes?.length || 0, nb = pad?.buttons?.length || 0;
    this.base = new Float64Array(na); this.noiseLo = new Float64Array(na).fill(Infinity); this.noiseHi = new Float64Array(na).fill(-Infinity);
    this.sum = new Float64Array(na);
    this.bbase = new Float64Array(nb);
    this.#clearStep(na, nb);
  }

  #clearStep(na, nb) {
    this.lo = new Float64Array(na); this.hi = new Float64Array(na);
    this.blo = new Float64Array(nb); this.bhi = new Float64Array(nb);
    this.armed = new Uint8Array(nb);
    this.axArmed = new Uint8Array(na);      // eixo visto em repouso nesta etapa (para direcionais/"hat")
    this.axLast = new Float64Array(na);
    this.axStable = new Uint8Array(na);
    this.centerSince = null;
  }

  #beginStep() {
    this.phase = 'step';
    const na = this.base.length, nb = this.bbase.length;
    this.#clearStep(na, nb);
    this.axLast.set(this.base);
    this.lo.set(this.base); this.hi.set(this.base);
    this.blo.set(this.bbase); this.bhi.set(this.bbase);
    // botões só "armam" depois de vistos soltos no quadro atual: o botão que acabou de ser atribuído, ainda
    // pressionado, não é capturado de novo pela etapa seguinte
    this.centerSince = null;
    this.progress = 0;
  }

  /** Chamar uma vez por quadro com o pad bruto. */
  feed(pad, now = 0) {
    if (!this.running || !pad) return;
    const axes = pad.axes || [], buttons = pad.buttons || [];
    if (this.phase === 'baseline') {
      for (let i = 0; i < this.base.length; i++) {
        const v = axes[i] || 0;
        this.sum[i] += v;
        if (v < this.noiseLo[i]) this.noiseLo[i] = v;
        if (v > this.noiseHi[i]) this.noiseHi[i] = v;
      }
      this.frames++;
      for (let j = 0; j < this.bbase.length; j++) this.bbase[j] = btnValue(buttons[j]);
      if (this.frames >= BASELINE_FRAMES && now - this.t0 >= BASELINE_MS) {
        for (let i = 0; i < this.base.length; i++) this.base[i] = this.sum[i] / this.frames;
        this.#beginStep();
      }
      return;
    }
    if (this.phase !== 'step' || !this.step) return;
    for (let i = 0; i < this.base.length; i++) {
      const v = axes[i] || 0;
      if (v < this.lo[i]) this.lo[i] = v;
      if (v > this.hi[i]) this.hi[i] = v;
    }
    for (let j = 0; j < this.bbase.length; j++) {
      const v = btnValue(buttons[j]);
      if (v < 0.3) this.armed[j] = 1;
      if (v > this.bhi[j]) this.bhi[j] = v;
    }
    const type = this.step.type;
    if (type === 'steer') this.#steer(axes, now);
    else if (type === 'pedal') this.#pedal(axes, buttons, false);
    else if (type === 'any') this.#pedal(axes, buttons, true);
    else this.#button(buttons, false, axes);
  }

  #noise(i) {
    return Math.max(0, this.noiseHi[i] - this.noiseLo[i]);
  }

  #usedAxes() {
    const used = new Map();   // índice → direção (+1/-1) já usada por um pedal; direção 0 = direção/qualquer
    const r = this.result;
    if (r.steer) used.set(r.steer.index, 0);
    for (const role of ['throttle', 'brake', 'clutch', 'handbrake']) {
      const p = r[role];
      if (p && p.src === 'axis') used.set(p.index, Math.sign(p.full - p.rest));
    }
    return used;
  }

  #bestSteerAxis() {
    const used = this.#usedAxes();
    let best = -1, score = 0;
    for (let i = 0; i < this.base.length; i++) {
      if (used.has(i)) continue;
      const s = Math.min(this.hi[i] - this.base[i], this.base[i] - this.lo[i]);
      if (s > score && s >= STEER_SIDE && s > this.#noise(i) * 3) best = i, score = s;
    }
    return best;
  }

  #steer(axes, now) {
    const i = this.#bestSteerAxis();
    this.progress = i < 0 ? 0 : 0.7;
    if (i < 0) { this.centerSince = null; return; }
    const near = Math.abs((axes[i] || 0) - this.base[i]) <= 0.2;
    if (near) this.centerSince ??= now;
    else this.centerSince = null;
    this.progress = near ? 0.9 : 0.7;
    if (this.centerSince !== null && now - this.centerSince >= 400) this.finishStep();
  }

  /** Candidato a pedal: eixo com maior excursão (usado só se for direção oposta num eixo já usado). */
  #bestPedalAxis() {
    const used = this.#usedAxes();
    let best = -1, exc = 0, dir = 1;
    for (let i = 0; i < this.base.length; i++) {
      const up = this.hi[i] - this.base[i], down = this.base[i] - this.lo[i];
      const e = Math.max(up, down), d = up >= down ? 1 : -1;
      if (used.has(i) && (used.get(i) === 0 || used.get(i) === d)) continue;   // combinado: só direção oposta
      if (e > exc && e >= MIN_EXCURSION && e > this.#noise(i) * 4) best = i, exc = e, dir = d;
    }
    return { index: best, exc, dir };
  }

  #pedal(axes, buttons, allowButton) {
    const c = this.#bestPedalAxis();
    if (c.index >= 0) {
      const cur = Math.abs((axes[c.index] || 0) - this.base[c.index]);
      this.progress = cur <= RELEASE * c.exc ? 0.95 : 0.6;
      if (cur <= RELEASE * c.exc) this.finishStep();
      return;
    }
    this.progress = 0;
    if (allowButton) { this.#button(buttons, true, axes); return; }
    // pedal ligado a botão analógico (sem eixo): aceita o que variou ≥ 0.5 e foi solto
    for (let j = 0; j < this.bbase.length; j++) {
      if (this.#buttonUsed(j) || this.bhi[j] - this.bbase[j] < 0.5) continue;
      if (btnValue(buttons[j]) <= 0.15) { this.#assignPedal({ src: 'button', index: j, rest: this.bbase[j], full: this.bhi[j] }); return; }
    }
  }

  #buttonUsed(j) {
    const r = this.result;
    return Object.values(r.buttons).includes(j) ||
      ['throttle', 'brake', 'clutch', 'handbrake'].some(role => r[role]?.src === 'button' && r[role].index === j);
  }

  #assignButton(binding, forHandbrake) {
    // o mesmo botão só pode ter duas funções se uma for dos menus e a outra de dirigir
    const lost = assignBinding(this.result.buttons, forHandbrake ? 'handbrake' : this.step.id, binding);
    this.notice = lost.length ? 'O botão foi movido de “' + lost.map(commandName).join('”, “') + '”, que ficou sem botão.' : '';
    this.#next();
  }

  /**
   * Botão (borda de subida) ou, se nenhum botão foi apertado, direção de um eixo ainda não usado que saltou
   * para um valor e ficou estável (direcional/"hat" exposto como eixo: um valor por direção).
   */
  #button(buttons, forHandbrake = false, axes = null) {
    for (let j = 0; j < buttons.length; j++) {
      if (!this.armed[j] || btnValue(buttons[j]) < 0.6) continue;
      this.#assignButton(j, forHandbrake);
      return;
    }
    if (!axes) return;
    const used = this.#usedAxes();
    for (let i = 0; i < this.base.length; i++) {
      const v = axes[i] || 0, dev = Math.abs(v - this.base[i]);
      if (used.has(i) || this.#noise(i) > 0.05) continue;
      if (dev < 0.05) { this.axArmed[i] = 1; this.axStable[i] = 0; }
      else if (this.axArmed[i] && dev >= 0.1) {
        this.axStable[i] = Math.abs(v - this.axLast[i]) < 0.02 ? Math.min(255, this.axStable[i] + 1) : 0;
        if (this.axStable[i] >= 3) {
          this.axArmed[i] = 0;
          this.#assignButton({ axis: i, value: v }, forHandbrake);
          return;
        }
      }
      this.axLast[i] = v;
    }
  }

  #assignPedal(p) {
    this.result[this.step.id] = { ...DEFAULT_PEDAL, ...p };
    this.#next();
  }

  /** Conclui a etapa atual com o que já foi captado (útil p/ volante sem autocentragem). */
  finishStep() {
    if (!this.running || this.phase !== 'step' || !this.step) return false;
    const s = this.step;
    if (s.type === 'steer') {
      const i = this.#bestSteerAxis();
      if (i < 0) return false;
      this.result.steer = { ...DEFAULT_STEER, index: i, min: this.lo[i], center: this.base[i], max: this.hi[i] };
      this.#next();
      return true;
    }
    if (s.type === 'pedal' || s.type === 'any') {
      const c = this.#bestPedalAxis();
      if (c.index < 0) return false;
      const i = c.index;
      this.#assignPedal({ src: 'axis', index: i, rest: this.base[i], full: c.dir > 0 ? this.hi[i] : this.lo[i] });
      return true;
    }
    return false;
  }

  /** Pula todas as perguntas de botões que restam. */
  skipRest() {
    if (!this.running || this.phase !== 'step') return;
    this.index = this.steps.length - 1;
    this.#next();
  }

  /** Pula a etapa atual (o papel fica sem atribuição). */
  skip() {
    if (this.running && this.phase === 'step') this.#next();
  }

  cancel() {
    this.reset();
  }

  #next() {
    this.index++;
    if (this.index >= this.steps.length) {
      this.running = false;
      this.done = true;
      this.phase = 'idle';
      return;
    }
    this.#beginStep();
  }

  /** Copia o resultado para um perfil (mantém role, tuning e o que não foi recalibrado). */
  applyTo(profile) {
    const r = this.result;
    if (!r) return profile;
    for (const k of ['steer', 'throttle', 'brake', 'clutch', 'handbrake']) profile[k] = r[k] || null;
    // botões: o que foi captado vence; o resto (ex.: faróis atribuídos no painel) é mantido
    for (const [action, b] of Object.entries(r.buttons)) {
      assignBinding(profile.buttons, action, b);
    }
    return profile;
  }
}
