import { EXERCISES, ENTER_SECONDS, EXIT_RATE, beltSpeed, metersAt, repPosition, repsAt } from './GymExercises.js';
import { MOVES, partsAt } from './GymPoses.js';
import { clipName } from './GymClips.js';
import { DECK_Y } from './GymEquipment.js';
import { leaveOf, startOf } from './GymLayout.js';
import { PullupModel, STEP_MS } from './PullupModel.js';

const clamp01 = v => Math.min(1, Math.max(0, v));
const TREAD_STOP = 1.6;       // s: a esteira perde a velocidade antes de alguém descer

/** Duração (s) de uma etapa do movimento. */
const stageSeconds = (ex, stage) => { const keys = MOVES[ex][stage]; return keys[keys.length - 1][0]; };

/**
 * Alguém num aparelho: do primeiro gesto até voltar a ficar de pé. O corpo (clipe no instante t), a peça móvel do aparelho e a
 * contagem saem do mesmo número, então nunca se desencontram. Vale para o jogador e para os outros da sala.
 *
 * O tempo entra de fora (`ms` desde o começo da contagem, negativo durante a entrada); na barra, quem manda é o PullupModel,
 * movido pelos toques. Parar (`stop`) termina o movimento em curso, devolve o peso e só então solta o personagem.
 */
export class GymPerformer {
  constructor(interior, character, station) {
    this.interior = interior;
    this.character = character;
    this.station = station;
    this.ex = station.ex;
    this.info = EXERCISES[this.ex];
    this.mover = interior.movers.get(station.id) || null;
    this.enterMs = ENTER_SECONDS[this.ex] * 1000;
    this.model = this.info.manual ? new PullupModel() : null;
    this.phase = 'enter';          // enter → work → exit → done
    this.stopping = false;
    this.reps = 0;
    this.meters = 0;
    this.ms = -this.enterMs;       // contagem (a que vale para o servidor ao parar)
    this.q = 0;
    this.belt = 0;
    this.exitTime = 0;
    this.inputs = [];
    this.applied = 0;
    if (this.ex === 'esteira') this.from = startOf(station), this.to = leaveOf(station);
  }

  /** Duração da entrada (ms), antes da contagem. */
  static enterMs(station) { return ENTER_SECONDS[station.ex] * 1000; }

  get done() { return this.phase === 'done'; }

  // ------------------------------------------------------------------ barra
  /** Toque [ms, puxa]: entra na conta quando o modelo chegar lá. Atrasado, a conta é refeita desde o começo. */
  input(t, up) {
    this.inputs.push([t, up]);
    if (t < this.model.tick * STEP_MS) this.#replay();
  }

  /** Lista corrigida pelo servidor. */
  setInputs(list) {
    this.inputs = list.map(k => [...k]);
    this.#replay();
  }

  #replay() {
    const until = this.model.tick * STEP_MS;
    this.model = new PullupModel();
    this.applied = 0;
    this.#runModel(until);
  }

  #runModel(ms) {
    const m = this.model;
    while (this.applied < this.inputs.length && this.inputs[this.applied][0] <= ms) {
      const [t, up] = this.inputs[this.applied++];
      m.advance(t);
      m.press(!!up);
    }
    m.advance(ms);
  }

  // ------------------------------------------------------------------ quadro
  /** Pede para parar: no meio de uma repetição, ela termina antes. */
  stop() { this.stopping = true; }

  update(ms, dt) {
    if (this.phase === 'enter') {
      if (this.stopping) this.exitTime = clamp01(1 + ms / this.enterMs) * this.enterMs / 1000, this.#toExit(true);
      else if (ms >= 0) this.phase = 'work';
      else return this.#enter(this.enterMs / 1000 + ms / 1000);
    }
    if (this.phase === 'work') this.#work(ms, dt);
    if (this.phase === 'exit') this.#exit(dt);
  }

  #place(stage, t) {
    const s = this.station;
    this.character.setTrack(clipName(this.ex, stage), t, s.x, 0, s.z, s.h);
    this.mover?.set(partsAt(this.ex, stage, t));
  }

  #enter(t) {
    if (this.ex === 'esteira') return this.#walkBelt(clamp01(t / (this.enterMs / 1000)), 1);
    this.#place('enter', Math.max(0, t));
  }

  /** Sobe na esteira (sign 1) ou desce dela de frente para o corredor (−1). */
  #walkBelt(k, sign) {
    const s = this.station, a = sign > 0 ? this.from : s, b = sign > 0 ? s : this.to, c = this.character;
    const on = sign > 0 ? clamp01((k - 0.28) / 0.2) : 1 - clamp01((k - 0.5) / 0.2), moving = k > 0 && k < 1;
    c.releaseTrack();
    c.root.position.set(a.x + (b.x - a.x) * k, DECK_Y * on, a.z + (b.z - a.z) * k);
    c.targetYaw = s.h + (sign > 0 ? 0 : Math.PI);
    c.speed = moving ? 0.9 : 0, c.grounded = true, c.turning = false;
  }

  #run(speed, dt) {
    const s = this.station, c = this.character;
    c.releaseTrack();
    c.root.position.set(s.x, DECK_Y, s.z);
    c.targetYaw = s.h, c.speed = speed, c.grounded = true, c.turning = false;
    this.belt += speed * dt;
    this.mover?.set({ belt: [this.belt] });
  }

  #work(ms, dt) {
    const e = this.info, s = ms / 1000;
    if (this.model) {
      if (this.stopping && this.model.up) this.input(Math.max(this.model.tick, 0) * STEP_MS, 0);
      this.#runModel(ms);
      const m = this.model;
      this.ms = ms;
      this.reps = m.reps;
      if (m.over) this.q = Math.max(0, this.q - dt * 0.9);        // as mãos cansaram: desce o que falta e solta
      else this.q = clamp01(m.q + m.v * ((ms - m.tick * STEP_MS) / 1000));
      this.#place('rep', this.q);
      if ((this.stopping || m.over) && this.q <= 0) this.#toExit(false);
      return;
    }
    if (e.cardio) {
      this.ms = Math.min(ms, e.maxSeconds * 1000);
      this.meters = metersAt(this.ex, s);
      const end = this.stopping || s >= e.maxSeconds;
      if (this.ex === 'esteira') {
        if (end) return this.#toExit(false);
        this.speed = beltSpeed(this.ex, s);
        return this.#run(this.speed, dt);
      }
      const turns = s / e.cycle;
      if (end && this.turn !== undefined && Math.floor(turns) !== this.turn) return this.#toExit(false);
      this.turn = Math.floor(turns);
      this.q = turns - this.turn;
      return this.#place('rep', this.q);
    }
    const n = repsAt(this.ex, s);
    if (n >= e.cap || (this.stopping && (n > this.reps || s < 0.12))) {
      this.reps = n;
      this.ms = n * e.cycle * 1000;
      return this.#toExit(false);
    }
    this.reps = n;
    this.ms = ms;
    this.q = repPosition(s / e.cycle - n);
    this.#place('rep', this.q);
  }

  /** early: desistiu durante a entrada, volta do ponto em que estava. */
  #toExit(early) {
    this.phase = 'exit';
    this.early = early;
    if (!early) this.exitTime = this.ex === 'esteira' ? 0 : stageSeconds(this.ex, MOVES[this.ex].exit ? 'exit' : 'enter');
    if (early && this.ex === 'esteira') this.exitTime = TREAD_STOP;
    this.left = this.exitTime;
    this.onWorkEnd?.();
  }

  #exit(dt) {
    if (this.ex === 'esteira') {
      this.exitTime += dt;
      const slow = 1 - clamp01(this.exitTime / TREAD_STOP);
      if (slow > 0) return this.#run((this.speed || 0) * slow, dt);
      const k = clamp01((this.exitTime - TREAD_STOP) / 1.6);
      this.#walkBelt(k, -1);
      if (k >= 1) this.#finish();
      return;
    }
    const own = !this.early && MOVES[this.ex].exit;
    this.left -= dt * (own ? 1 : EXIT_RATE);
    if (this.left <= 0) {
      this.#place(own ? 'exit' : 'enter', own ? this.exitTime : 0);
      return this.#finish();
    }
    this.#place(own ? 'exit' : 'enter', own ? this.exitTime - this.left : this.left);
  }

  #finish() {
    this.release();
    const at = leaveOf(this.station), c = this.character;
    c.root.position.set(at.x, 0, at.z);
    c.yaw = c.targetYaw = this.ex === 'esteira' ? at.h + Math.PI : at.h;
    c.speed = 0;
  }

  /** Solta o personagem e devolve o aparelho ao lugar, na hora (fim normal, saída da academia, queda). */
  release() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.character.releaseTrack();
    this.mover?.rest();
  }
}
