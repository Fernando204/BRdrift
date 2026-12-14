import { $ } from '../utils/Helpers.js';

const FLAME_SCALE = 2.1;        // partículas do jato: bem maiores e mais longas que as do nitro

/**
 * Ultra propulsores do veículo em uso (vehicles/Thrusters.js): a tecla de ligar/desligar (U), quando eles ficam
 * proibidos, o painel no HUD, a chama (turbinas e partículas) e o som.
 *
 * Ligados, disparam com o acelerador (a física faz o resto). Ficam proibidos (e desligam sozinhos) numa corrida,
 * onde o servidor anularia a volta (velocidade impossível entre checkpoints), e numa corrida de táxi, onde a
 * corrida rápida demais seria recusada. Sair do caminhão também desliga.
 */
export class ThrusterSystem {
  constructor(game) {
    this.game = game;
    this.time = 0;
    this.shown = null;              // o que o painel mostra (só redesenha quando muda)
    this.onMessage = null;          // (texto, segundos)
    this.el = $('jet');
    // toque/clique no painel também liga e desliga (sem ficar com o foco: o Espaço do freio de mão não "clica" nele)
    this.el?.addEventListener('click', e => { e.currentTarget.blur(); this.toggle(); });
  }

  /** Motivo de estarem proibidos agora ('' = liberados). */
  blockedReason() {
    const g = this.game;
    if (g.race?.racing) return 'Ultra propulsores não são permitidos em corridas';
    if (g.taxi?.busy && g.player?.inVehicle) return 'Ultra propulsores desligados durante a corrida de táxi';
    return '';
  }

  /** Tecla U (ou toque no painel): liga ou desliga. */
  toggle() {
    const g = this.game, ctrl = g.controller;
    if (!g.playing || !g.player?.inVehicle || !ctrl) return;
    const T = ctrl.tuning?.thrusters;
    if (!T) {
      if (g.vehicles.config?.thrusters) this.#say('Sem ultra propulsores: instale na oficina (aba Desempenho)', 2.5);
      return;
    }
    if (ctrl.thrustersOn) {
      ctrl.thrustersOn = false;
      this.#say('Ultra propulsores desligados', 1.6);
      return;
    }
    const why = this.blockedReason();
    if (why) return this.#say(why, 2.5);
    ctrl.thrustersOn = true;
    g.audio?.playNitroStart?.(1.3);
    this.#say(ctrl.engineOn
      ? `Ultra propulsores LIGADOS · nível ${T.level} (até ${T.topSpeedKmh} km/h): acelere para disparar`
      : 'Ultra propulsores ligados: dê partida no motor para disparar', 2.6);
  }

  /** Antes da física: tira os propulsores de quem não tem mais, de quem saiu do caminhão e de onde são proibidos. */
  update(dt, ctrl) {
    this.time += dt;
    if (!ctrl) return;
    if (!ctrl.tuning?.thrusters) {
      if (ctrl.thrustersOn || ctrl.thrustLevel) ctrl.thrustersOn = false, ctrl.thrustLevel = ctrl.thrust = ctrl.thrustFrac = ctrl.thrustFuelLph = 0;
      return;
    }
    if (!ctrl.thrustersOn) return;
    if (!this.game.player?.inVehicle) {
      ctrl.thrustersOn = false;
      return;
    }
    const why = this.blockedReason();
    if (why) ctrl.thrustersOn = false, this.#say(why, 3);
  }

  /** Bits do estado enviado à sala: ligados e disparando (os outros veem o bocal aceso e a chama). */
  get armed() {
    const ctrl = this.game.controller;
    return !!(ctrl?.thrustersOn && ctrl.engineOn && ctrl.tuning?.thrusters);
  }

  get firing() {
    return this.armed && this.game.controller.thrustLevel > 0.05;
  }

  /** Turbinas e partículas do seu caminhão neste quadro (antes do vehicle.update, que atualiza as matrizes). */
  visuals(vehicle, ctrl, dt) {
    if (!vehicle?.thrusterPods) return;
    vehicle.updateThrusters(this.armed, ctrl.thrustLevel, this.time);
    const nozzles = vehicle.thrusterNozzles;
    if (nozzles && ctrl.thrustLevel > 0.05) {
      this.game.flames.emit(vehicle, nozzles, ctrl.state, ctrl.thrustLevel, dt, FLAME_SCALE + 0.15 * vehicle.thrusterPods.level, this);
    }
  }

  /** Volume do jato para o som: chama-piloto ligada e a turbina com o acelerador. */
  get loudness() {
    const ctrl = this.game.controller;
    return this.armed ? Math.max(0.1, ctrl.thrustLevel) : 0;
  }

  /** Painel no HUD (junto aos mostradores): nível, estado, empuxo e consumo. */
  hud(ctrl, visible) {
    const el = this.el, T = visible ? ctrl?.tuning?.thrusters : null;
    if (!el) return;
    if (!T) {
      if (!el.hidden) el.hidden = true, this.shown = null;
      return;
    }
    const blocked = !ctrl.thrustersOn && !!this.blockedReason();
    const state = blocked ? 'blocked' : !ctrl.thrustersOn ? 'off' : !ctrl.engineOn ? 'nomotor' : ctrl.thrustLevel > 0.05 ? 'fire' : 'ready';
    const lph = Math.round((ctrl.thrustFuelLph || 0) / 5) * 5, bar = Math.round(Math.min(1, ctrl.thrustFrac || 0) * 40);
    const key = `${T.level}|${state}|${lph}|${bar}|${this.game.input.label('jato')}`;
    if (key === this.shown) return;
    const first = this.shown === null || !this.shown.startsWith(T.level + '|');
    this.shown = key;
    el.hidden = false;
    if (first) {
      el.style.setProperty('--jet', T.color);
      $('jet-level').textContent = `N${T.level} · ${T.topSpeedKmh} km/h`;
    }
    el.dataset.state = state;
    $('jet-state').textContent = { blocked: 'PROIBIDO', off: 'DESLIGADO', nomotor: 'SEM MOTOR', fire: 'JATO', ready: 'PRONTO' }[state];
    $('jet-bar').style.width = `${bar * 2.5}%`;
    $('jet-fuel').textContent = ctrl.thrustersOn && ctrl.engineOn
      ? `${lph.toLocaleString('pt-BR')} L/h de diesel`
      : `${this.game.input.label('jato')} liga/desliga`;
  }

  #say(text, seconds) {
    this.onMessage?.(text, seconds);
  }
}
