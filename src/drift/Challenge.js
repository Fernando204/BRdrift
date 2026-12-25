import { DRIFT_RULES } from '../systems/DriftScoring.js';
import { goalsOf } from './Trail.js';

/** s: um drift que já estava valendo quando o tempo acabou ainda pode terminar. O servidor usa o mesmo valor (TrailService.OVERTIME). */
export const OVERTIME = 5;

/**
 * Uma tentativa de um nível da trilha: só contas, sem tela nem rede. Soma o que o DriftScoring do jogo mede (a pontuação é a
 * mesma do drift livre) e diz quando as exigências foram cumpridas. O drift em andamento já conta: cumpriu, acabou.
 */
export class Challenge {
  constructor(level) {
    this.level = level;
    this.goals = goalsOf(level);
    this.left = level.time;
    this.banked = 0;          // pontos dos drifts terminados
    this.count = 0;           // drifts terminados que valeram o mínimo do nível
    this.stats = { points: 0, single: 0, combo: 1, drifts: 0, hold: 0, angleSecs: 0, speedSecs: 0, crashes: 0 };
    this.prevSpeed = null;
    this.state = 'run';       // 'run' | 'won' | 'lost'
    this.reason = '';         // por que perdeu: 'time' | 'crash'
  }

  get overtime() { return this.left <= 0; }

  onBank(points) {
    if (this.state !== 'run') return;
    this.banked += points;
    if (points >= (this.level.goals.drifts?.min ?? 0)) this.count++;
    this.stats.single = Math.max(this.stats.single, points);
  }

  /** @param drift DriftScoring já atualizado neste quadro  @param speed m/s */
  update(dt, drift, speed) {
    if (this.state !== 'run') return this.state;
    const s = this.stats, g = this.level.goals, R = DRIFT_RULES;
    this.left -= dt;
    const lost = (this.prevSpeed ?? speed) - speed;
    this.prevSpeed = speed;
    if (lost > R.crashDecel && lost > R.crashRate * dt) {
      s.crashes++;
      if (g.clean) return this.#end('lost', 'crash');
    }
    const live = drift.active ? Math.round(drift.points) : 0;
    s.points = this.banked + live;
    s.drifts = this.count + (live > 0 && live >= (g.drifts?.min ?? Infinity) ? 1 : 0);
    if (drift.active) {
      s.single = Math.max(s.single, live), s.combo = Math.max(s.combo, drift.combo), s.hold = Math.max(s.hold, drift.time);
      if (g.angle && drift.angle * 180 / Math.PI >= g.angle.deg) s.angleSecs += dt;
      if (g.speed && speed * 3.6 >= g.speed.kmh) s.speedSecs += dt;
    }
    if (this.goals.every(o => this.met(o))) return this.#end('won');
    if (this.left <= 0 && (!drift.active || this.left <= -OVERTIME)) return this.#end('lost', 'time');
    return this.state;
  }

  value(goal) { return this.stats[goal.key]; }
  met(goal) { return goal.clean ? this.stats.crashes === 0 : this.stats[goal.key] >= goal.need; }
  /** 0..1 do conjunto das exigências, para dizer o quanto faltou. */
  get progress() {
    const list = this.goals.filter(g => !g.clean);
    return list.reduce((sum, g) => sum + Math.min(1, this.value(g) / g.need), 0) / list.length;
  }

  report(run) {
    const s = this.stats, r = v => Math.round(v * 100) / 100;
    return { run, points: s.points, single: Math.min(s.single, s.points), combo: s.combo, drifts: s.drifts, hold: r(s.hold), angleSecs: r(s.angleSecs), speedSecs: r(s.speedSecs), crashes: s.crashes };
  }

  #end(state, reason = '') { return this.reason = reason, this.state = state; }
}
