import { AnimationMixer, LoopOnce, LoopRepeat } from 'three';
import { characterLibrary } from './CharacterLibrary.js';

/** Velocidades de referência (m/s) caso o arquivo de animações não traga as medidas. */
const DEFAULT_SPEEDS = { walk: 1.0, walkFormal: 1.0, jog: 5.3, sprint: 8.2 };
const FADE = 9;               // 1/s: transições suaves (~0,25 s)
const ONE_SHOTS = new Set(['jumpStart', 'jumpLand', 'sitEnter', 'sitExit']);

/**
 * Máquina de estados de animação de um personagem.
 *
 * Estados: move (parado/andando/correndo, com pulo e aterrissagem), drive (dirigindo), sit (sentado de
 * passageiro), enter/exit (sentar no banco / levantar dele) e pose (um clipe em loop: conversar,
 * interagir...). Cada clipe tem um peso que se aproxima suavemente do peso-alvo do estado atual, então
 * qualquer troca de estado vira uma transição (crossfade), nunca um corte.
 *
 * Locomoção: espaço de mistura 1D pela velocidade real (parado → caminhada → trote → corrida). Os
 * ciclos ficam sincronizados por uma fase comum e a velocidade de reprodução acompanha a velocidade
 * real; com velocidade zero o ciclo para (sem "andar no lugar"). Andando de costas, o ciclo roda ao contrário.
 */
export class CharacterAnimator {
  constructor(model) {
    this.model = model;
    this.mixer = new AnimationMixer(model.scene);
    this.actions = {};
    for (const [name, clip] of Object.entries(model.body.clips)) {
      const action = this.mixer.clipAction(clip);
      action.weight = 0;           // peso atual (suavizado)
      action.target = 0;
      action.setLoop(ONE_SHOTS.has(name) ? LoopOnce : LoopRepeat, Infinity);
      action.clampWhenFinished = true;
      this.actions[name] = action;
    }
    this.actionList = Object.values(this.actions);   // o mesmo conjunto até o fim (percorrido a cada quadro)
    const s = characterLibrary.speeds;
    this.walkClip = model.look.walkStyle === 'formal' && this.actions.walkFormal ? 'walkFormal' : 'walk';
    this.points = [                                   // [clipe, velocidade em que ele está puro]
      ['idle', 0],
      [this.walkClip, s.Walk_Loop || DEFAULT_SPEEDS.walk],
      ['jog', s.Jog_Fwd_Loop || DEFAULT_SPEEDS.jog],
      ['sprint', s.Sprint_Loop || DEFAULT_SPEEDS.sprint],
    ];
    this.state = 'move';
    this.pose = null;              // clipe em loop no estado "pose"
    this.idleClip = 'idle';        // 'talk' para NPCs conversando
    this.speed = 0;                // m/s; negativo = andando de costas
    this.grounded = true;
    this.phase = 0;                // fase comum dos ciclos de locomoção (0..1)
    this.air = 0;                  // s no ar
    this.landTimer = 0;
    this.oneShotTime = 0;
  }

  /**
   * Muda de estado (move, drive, sit, enter, exit, pose). `clip` = clipe do estado pose; `rate` = velocidade
   * dele; `start` (0..1) = de onde ele começa, se não estava tocando (NPCs iguais não ficam sincronizados).
   */
  setState(state, clip = null, rate = 1, start = null) {
    this.poseRate = rate ?? 1;
    if (state === this.state && clip === this.pose) return;
    this.state = state;
    this.pose = clip;
    this.oneShotTime = 0;
    if (state === 'enter') this.#restart('sitEnter');
    if (state === 'exit') this.#restart('sitExit');
    const a = state === 'pose' ? this.actions[clip] : null;
    if (a && ONE_SHOTS.has(clip)) this.#restart(clip);
    else if (a && start !== null && a.weight === 0) a.time = start * a.getClip().duration;
  }

  /**
   * Quadro imposto: o corpo fica exatamente no instante `time` (s) do clipe, sem mistura. Quem toca escolhe o tempo a cada quadro
   * (exercícios da academia: o corpo, o aparelho e a contagem andam juntos). Aceita clipes que o corpo ganhou depois de pronto.
   */
  track(name, time) {
    let a = this.actions[name];
    if (!a) {
      const clip = this.model.body.clips[name];
      if (!clip) return false;
      a = this.actions[name] = this.mixer.clipAction(clip);
      a.setLoop(LoopRepeat, Infinity);
      this.actionList.push(a);
    }
    for (const x of this.actionList) x.weight = 0;
    a.weight = 1;
    this.state = 'track', this.pose = null;
    this.tracked = a, this.trackTime = time;
    return true;
  }

  /** Volta à locomoção parado, sem transição (a pose do último quadro já é a de pé). */
  untrack() {
    if (this.state !== 'track') return;
    for (const x of this.actionList) x.weight = 0;
    const idle = this.actions.idle;
    idle.weight = 1, idle.time = 0;
    this.state = 'move', this.tracked = null;
  }

  /** Duração do clipe de entrar/sair (para o Character sincronizar o deslocamento). */
  duration(name) {
    return this.actions[name]?.getClip().duration ?? 1;
  }

  /** Avança a animação. dt pode ser maior que um quadro (personagens distantes atualizam menos vezes). */
  update(dt) {
    for (const a of this.actionList) a.target = 0;
    const A = this.actions;
    switch (this.state) {
      case 'move': this.#move(dt); break;
      case 'drive': A.drive.target = 1; break;
      case 'sit': A[this.pose || 'sit'].target = 1; break;
      case 'enter': A.sitEnter.target = 1; break;
      case 'exit': A.sitExit.target = 1; break;
      case 'track': {
        const a = this.tracked;
        a.target = 1;
        a.timeScale = 0;
        a.time = Math.max(0, Math.min(this.trackTime, a.getClip().duration - 1e-4));
        break;
      }
      case 'pose': {
        const a = A[this.pose] || A.idle;
        a.target = 1;
        a.timeScale = this.poseRate ?? 1;
        break;
      }
      default: A.idle.target = 1;
    }
    this.oneShotTime += dt;

    let sum = 0;
    const k = Math.min(1, dt * FADE);
    for (const a of this.actionList) {
      a.weight += (a.target - a.weight) * k;
      if (a.target === 0 && a.weight < 0.01) a.weight = 0;
      sum += a.weight;
    }
    for (const a of this.actionList) {
      const w = sum > 0 ? a.weight / sum : 0;    // pesos somam 1: nunca mistura com a pose de referência
      if (w > 0) {
        if (!a.isRunning() && !(a.loop === LoopOnce && a.time > 0)) a.play();
        a.enabled = true;
        a.setEffectiveWeight(w);
      } else if (a.enabled && a.weight === 0) {
        a.stop();
      }
    }
    this.mixer.update(dt);
  }

  #restart(name) {
    const a = this.actions[name];
    if (!a) return;
    a.reset();
    a.weight = Math.max(a.weight, 0.001);
    a.play();
  }

  #move(dt) {
    const A = this.actions;
    // pulo: impulso → no ar → aterrissagem
    if (!this.grounded) {
      if (this.air === 0) this.#restart('jumpStart');
      this.air += dt;
      const startDone = this.air > A.jumpStart.getClip().duration * 0.55;
      (startDone ? A.jumpLoop : A.jumpStart).target = 1;
      return;
    }
    if (this.air > 0.25) {             // aterrissou depois de um pulo de verdade (não um degrau)
      this.landTimer = 0.4;
      this.#restart('jumpLand');
      A.jumpLand.time = A.jumpLand.getClip().duration * 0.25;
    }
    this.air = 0;
    if (this.landTimer > 0) {
      this.landTimer -= dt;
      A.jumpLand.target = 1;
      return;
    }

    // espaço de mistura pela velocidade
    const v = Math.abs(this.speed), P = this.points;
    let i = 0;
    while (i < P.length - 2 && v > P[i + 1][1]) i++;
    const [c0, s0] = P[i], [c1, s1] = P[i + 1];
    const t = Math.min(1, Math.max(0, (v - s0) / (s1 - s0)));
    const idle = c0 === 'idle' ? (this.idleClip in A ? this.idleClip : 'idle') : c0;
    A[idle].target = 1 - t;
    A[c1].target += t;

    // fase comum: ciclo misturado com a mesma passada da velocidade real
    let cycle = 0, speedAt = 0, total = 0;
    for (const [clip] of P) {
      if (clip === 'idle') continue;
      const w = A[clip].target;
      if (!w) continue;
      cycle += A[clip].getClip().duration * w;
      speedAt += this.#clipSpeed(clip) * w;
      total += w;
    }
    if (total > 0) {
      cycle /= total, speedAt /= total;
      const rate = Math.min(1.8, Math.max(0.5, v / Math.max(speedAt, 0.1)));
      this.phase = (this.phase + Math.sign(this.speed || 1) * dt * rate / cycle + 1) % 1;
    }
    for (const [clip] of P) {
      if (clip === 'idle') continue;
      const a = A[clip];
      a.timeScale = 0;                   // o tempo é imposto pela fase comum
      a.time = this.phase * a.getClip().duration;
    }
  }

  #clipSpeed(clip) {
    return this.points.find(p => p[0] === clip)?.[1] || 1;
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model.scene);
  }
}
