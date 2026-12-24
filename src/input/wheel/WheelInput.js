import { steerOutput, steerDegrees, pedalOutput, readSource, bindingActive } from './AxisChannel.js';
import { ProfileStore, isConfigured } from './ProfileStore.js';
import { resolveBindings, shortLabel } from './WheelCommands.js';
import { classifyPad, deviceKey, deviceName } from './deviceId.js';

/**
 * Volante / controle com mapeamento próprio. Escolhe o dispositivo, aplica o perfil calibrado e entrega
 * valores prontos por papel (direção, acelerador, freio, embreagem, freio de mão, botões).
 *
 * É chamado uma vez por quadro pelo InputSystem com a lista de pads já lida (nenhuma leitura extra do
 * navegador) e não aloca objetos no laço: `out` e os vetores são reaproveitados.
 */
export class WheelInput {
  constructor(store = new ProfileStore()) {
    this.store = store;
    this.pad = null;             // pad bruto do quadro (para o painel e a calibração)
    this.key = '';
    this.profile = null;
    this.active = false;         // há dispositivo com perfil configurado
    this.out = {
      hasSteer: false, steer: 0, steerDeg: 0,
      throttle: 0, brake: 0, clutch: 0, handbrake: 0,
    };
    this.down = {};
    this.pressedNow = new Set();
    this.prev = {};
    this.resolved = resolveBindings();   // botões que valem (com os substitutos), refeito quando o perfil muda
    this.ids = [];
    this.consumed = new Set();   // valem como soltos até o jogador soltá-los (fecharam uma tela)
    this.suspended = false;      // o painel está esperando um botão: nenhum comando dispara
    this.#roleCache = new Map();
    this.#cacheVersion = -1;
    this.onChange = null;        // (pad|null) => void quando o dispositivo ativo muda
    this.calibrating = false;    // calibração aberta (WheelSettings)
  }

  #roleCache;
  #cacheVersion;
  #resolvedFrom = null;

  /** Papel do pad: perfil gravado > nome/mapeamento. 'unknown' sem perfil segue o caminho do controle. */
  roleOf(pad) {
    if (this.#cacheVersion !== this.store.version) this.#roleCache.clear(), this.#cacheVersion = this.store.version;
    const id = pad.index + '|' + pad.id;
    let role = this.#roleCache.get(id);
    if (role === undefined) {
      const profile = this.store.get(deviceKey(pad));
      role = classifyPad(pad, profile?.role);
      // mapeamento fora do padrão e nome desconhecido (volante com nome genérico, perfil de outro endereço do
      // site): não dá para tratar como Xbox sem ler eixos errados, então vai para o pipeline calibrável
      if (role === 'unknown') role = 'wheel';
      // controle comum marcado como volante, mas sem calibração (desistiu no meio, F5): ficaria mudo nos dois caminhos
      else if (role === 'wheel' && !isConfigured(profile) && classifyPad(pad) === 'gamepad') role = 'uncalibrated';
      this.#roleCache.set(id, role);
    }
    return role;
  }

  /** O pad deve ser tratado como volante (e não como controle padrão)? */
  owns(pad) {
    const role = this.roleOf(pad);
    return role === 'wheel' || (role === 'uncalibrated' && this.calibrating);
  }

  /** @param connected pads conectados deste quadro */
  update(connected) {
    let chosen = null;
    for (const pad of connected) {
      if (!this.owns(pad)) continue;
      if (this.pad && pad.index === this.pad.index && pad.id === this.pad.id) { chosen = pad; break; }
      if (!chosen || (!isConfigured(this.store.get(deviceKey(chosen))) && isConfigured(this.store.get(deviceKey(pad))))) chosen = pad;
    }
    const previous = this.pad;
    this.pad = chosen;
    if ((chosen?.index ?? -1) !== (previous?.index ?? -1) || chosen?.id !== previous?.id) {
      this.key = chosen ? deviceKey(chosen) : '';
      this.profile = chosen ? this.store.ensure(this.key, deviceName(chosen)) : null;
      this.onChange?.(chosen);
    }
    this.#compute();
  }

  /** Recarrega o perfil do dispositivo atual (após salvar/editar no painel). */
  refresh() {
    if (!this.pad) return;
    this.profile = this.store.ensure(this.key, deviceName(this.pad));
  }

  #compute() {
    const o = this.out, pad = this.pad, p = this.profile;
    this.pressedNow.clear();
    this.active = !!(pad && isConfigured(p));
    if (!this.active) {
      o.hasSteer = false; o.steer = o.steerDeg = o.throttle = o.brake = o.clutch = o.handbrake = 0;
      for (const a in this.down) this.down[a] = false;
      return;
    }
    o.hasSteer = !!p.steer;
    if (p.steer) {
      const raw = pad.axes?.[p.steer.index] || 0;
      o.steer = steerOutput(raw, p.steer);
      o.steerDeg = steerDegrees(raw, p.steer);
    } else o.steer = o.steerDeg = 0;
    o.throttle = p.throttle ? pedalOutput(readSource(pad, p.throttle), p.throttle) : 0;
    o.brake = p.brake ? pedalOutput(readSource(pad, p.brake), p.brake) : 0;
    o.clutch = p.clutch ? pedalOutput(readSource(pad, p.clutch), p.clutch) : 0;
    let hb = p.handbrake ? pedalOutput(readSource(pad, p.handbrake), p.handbrake) : 0;
    if (this.#resolvedFrom !== p) this.#resolve(p);
    const { bindings } = this.resolved;
    for (let i = 0; i < this.ids.length; i++) {
      const action = this.ids[i], on = bindingActive(pad, bindings[action]);
      if (!on) this.consumed.delete(action);
      else if (this.suspended) this.consumed.add(action);
      const free = on && !this.consumed.has(action);
      if (free && !this.prev[action]) this.pressedNow.add(action);
      this.prev[action] = on;
      this.down[action] = free;
    }
    if (this.down.handbrake) hb = 1;
    o.handbrake = hb;
  }

  /** Perfil novo ou editado: os botões apertados agora não disparam o comando que acabaram de receber. */
  #resolve(p) {
    const edited = this.#resolvedFrom?.key === p.key;
    this.#resolvedFrom = p;
    this.resolved = resolveBindings(p.buttons);
    this.ids = Object.keys(this.resolved.bindings).filter(id => this.resolved.bindings[id] !== undefined);
    this.prev = {}, this.down = {};
    this.consumed.clear();
    if (edited) for (const id of this.ids) if (bindingActive(this.pad, this.resolved.bindings[id])) this.consumed.add(id);
  }

  /** Os botões apertados agora só voltam a valer depois de soltos (o que fechou uma tela não age no jogo). */
  consume() {
    for (const id of this.ids) if (this.prev[id]) this.consumed.add(id), this.down[id] = false;
    this.pressedNow.clear();
  }

  /** Nome do botão de um comando, já com o substituto ("Botão 5", "✚↓"), ou ''. */
  label(id) {
    if (!this.active) return '';
    if (this.#resolvedFrom !== this.profile) this.#resolve(this.profile);
    return shortLabel(this.profile.buttons, this.resolved.bindings[id]);
  }

  /** Como abrir o menu rápido: o botão dele ou segurar o de ação. */
  get quickLabel() {
    const own = this.label('quick');
    return own || !this.resolved.holdQuick ? own : 'segure ' + this.label('action');
  }

  /** Borda de subida do botão da ação neste quadro. */
  pressed(action) {
    return this.pressedNow.has(action);
  }

  held(action) {
    return !!this.down[action];
  }

  /**
   * O volante é quem está dirigindo? Só deixa de ser quando outra coisa esterça (setas do teclado ou o controle): o freio de
   * mão no espaço, uma tecla de câmera ou o mouse não mudam a resposta da direção no meio da curva.
   */
  steering(source, otherSteer) {
    if (otherSteer || source === 'gamepad') this.steers = false;
    else if (source === 'wheel') this.steers = true;
    return this.active && !!this.steers;
  }

  /** Alguma entrada relevante acima de ruído (para trocar a fonte ativa). */
  get activity() {
    const o = this.out;
    return this.active && (Math.abs(o.steer) > 0.08 || o.throttle > 0.08 || o.brake > 0.08 || o.clutch > 0.08 || this.pressedNow.size > 0);
  }
}
