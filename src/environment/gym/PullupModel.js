/**
 * A barra fixa, como física simples e determinística: o jogador só diz quando puxa e quando solta (`press`); a posição do
 * corpo q (0 = suspenso com os braços estendidos, 1 = queixo acima da barra), o fôlego e a contagem saem daqui.
 *
 * O servidor roda O MESMO modelo (gym/PullupModel.java) com os mesmos toques: a contagem que vale é a dele, então não existe
 * mensagem de "fiz uma repetição" para alguém falsificar. Por isso: passos fixos de 10 ms e só + − × ÷ e comparações, que dão
 * exatamente o mesmo resultado em JavaScript e em Java. Mudou algo aqui, mude lá (GymParity: tools/gerar_academia.mjs).
 *
 * Repetição válida: sair da suspensão completa (q ≤ HANG), passar o queixo da barra (q ≥ TOP) e voltar à suspensão completa.
 * Meio movimento não conta, e puxar de novo antes de estender os braços também não.
 *
 * Fôlego: puxar custa, segurar em cima custa, e o teto dele baixa a cada repetição. No ritmo certo (puxar logo depois de
 * estender os braços, sem quicar) a subida custa menos: é o que separa 10 repetições de 25.
 */
export const STEP_MS = 10;
export const HANG = 0.03, TOP = 0.97;
export const RHYTHM_MIN = 15, RHYTHM_MAX = 45;       // passos parado embaixo que contam como "no ritmo"
const DT = 0.01;
const PULL = 1.45, PULL_TIRED = 0.55;                // 1/s: velocidade da subida descansado e no fim das forças
const LOWER = 1.5, FAIL = 0.85;                      // 1/s: descer controlado e despencar sem força
const ACCEL = 14;                                    // 1/s: quão rápido a velocidade chega ao alvo
const COST = 0.05, COST_TOP = 0.1, COST_HANG = 0.004;   // fôlego por segundo... (subida: por unidade de q)
const RHYTHM_COST = 0.62, BOUNCE_COST = 1.45;
const BREATH = 0.05;                                 // 1/s: fôlego recuperado na suspensão, parado
const GRIP_TIME = 0.0042, GRIP_REP = 0.016;          // pegada perdida por segundo e por repetição

export class PullupModel {
  constructor() {
    this.tick = 0;            // passos de 10 ms desde o começo
    this.q = 0;
    this.v = 0;
    this.energy = 1;
    this.grip = 1;            // teto do fôlego; em zero, as mãos escorregam
    this.up = false;
    this.reps = 0;
    this.ready = true;        // braços estendidos: a próxima subida pode valer
    this.armed = false;       // já passou o queixo nesta subida
    this.failed = false;      // faltou força: só volta a puxar depois de soltar
    this.rest = 100;          // passos parado embaixo
    this.factor = 1;          // custo desta subida
    this.rhythm = 0;          // 1 no ritmo, -1 quicou, 0 normal (para a interface)
    this.over = false;        // as mãos escorregaram
    this.partial = 0;         // tentativas incompletas
    this.lastRep = 0;         // passo em que a última repetição valeu (desempate dos rankings)
  }

  press(up) {
    if (up === this.up) return;
    this.up = up;
    if (!up) { this.failed = false; return; }
    if (this.q <= HANG) {
      const bounced = this.rest < RHYTHM_MIN, good = !bounced && this.rest <= RHYTHM_MAX && this.reps > 0;
      this.factor = bounced ? BOUNCE_COST : good ? RHYTHM_COST : 1;
      this.rhythm = bounced ? -1 : good ? 1 : 0;
    }
  }

  step() {
    if (this.over) return;
    this.tick++;
    const pulling = this.up && !this.failed;
    let target;
    if (pulling && this.q < 1) {
      const f = this.energy > 0.5 ? 1 : this.energy * 2;
      target = PULL_TIRED + (PULL - PULL_TIRED) * f;
    } else if (pulling) target = 0;
    else target = this.failed ? -FAIL : -LOWER;
    this.v = this.v + (target - this.v) * ACCEL * DT;
    let q = this.q + this.v * DT;
    if (q >= 1) q = 1, this.v = 0;
    if (q <= 0) q = 0, this.v = 0;
    const climbed = q - this.q;
    this.q = q;
    if (climbed > 0) this.energy = this.energy - climbed * COST * this.factor * (1 + (1 - this.grip) * 2);
    if (q >= TOP) this.energy = this.energy - COST_TOP * DT;
    if (q <= HANG) {
      this.rest++;
      this.energy = this.energy + (BREATH * this.grip - COST_HANG) * DT;
    } else this.rest = 0;
    this.grip = this.grip - GRIP_TIME * DT;
    if (this.energy > this.grip) this.energy = this.grip;
    if (this.energy <= 0) {
      this.energy = 0;
      if (q > HANG) this.failed = true;
    }
    // contagem
    if (q >= TOP && this.ready) this.armed = true, this.ready = false;
    if (q > 0.2 && this.ready && this.v < 0) this.ready = false, this.partial++;      // desceu sem ter chegado lá em cima
    if (q <= HANG && !this.ready) {
      if (this.armed) this.reps++, this.lastRep = this.tick, this.grip = this.grip - GRIP_REP;
      this.armed = false;
      this.ready = true;
    }
    if (this.grip <= 0) this.grip = 0, this.over = true;
  }

  /** Avança até o instante `ms` (desde o começo). */
  advance(ms) {
    while (!this.over && (this.tick + 1) * STEP_MS <= ms) this.step();
  }
}

/** Refaz uma tentativa a partir dos toques [[ms, puxa 0/1], ...] até `ms`. */
export function replay(inputs, ms) {
  const m = new PullupModel();
  for (const [t, up] of inputs) {
    if (t > ms) break;
    m.advance(t);
    m.press(!!up);
  }
  m.advance(ms);
  return m;
}
