/**
 * Pontuação de drift.
 * - Começa a contar quando o carro anda de lado de verdade: velocidade > 6 m/s (~22 km/h) e ângulo de deriva
 *   acima de ~11° (modo drift) ou ~15° (modo normal, com controle de estabilidade: uma curva forte já passa
 *   de 10°, então ali só conta derrapada firme), mantidos por 0,3 s. O tempo de "armar" evita pontuar toque
 *   rápido de volante ou rabeira de um instante; passou dele, os pontos desse trecho entram (nada se perde).
 * - Depois de começar, o drift continua com limites menores (> 5 m/s e ~7°, ~8° no modo normal): não precisa
 *   manter o ângulo inicial o tempo todo, só não deixar o carro realinhar. Curva comum não pontua.
 * - Pontos por segundo = velocidade (m/s) × ângulo (graus) × 0,35 × combo.
 * - O combo sobe 0,5 a cada 2 s de drift contínuo (até ×4).
 * - O drift termina 1,2 s depois de o carro alinhar; batidas (perda brusca de velocidade) zeram o drift.
 *   Em quadros longos (celular lento) a perda de velocidade é medida pela taxa, não só por quadro.
 * Ao terminar, onBank(pontos, duração) é chamado (o servidor converte em moedas).
 */
export const DRIFT_RULES = {
  enterSpeed: 6,        // m/s para começar
  keepSpeed: 5,         // m/s para continuar
  enterAngle: 0.19,     // rad (~11°) para começar, no modo drift
  keepAngle: 0.12,      // rad (~7°) para continuar, no modo drift
  normalEnterAngle: 0.26,   // rad (~15°) para começar, no modo normal
  normalKeepAngle: 0.14,    // rad (~8°) para continuar, no modo normal
  maxAngle: 1.75,       // rad (~100°): além disso o carro rodou
  armTime: 0.3,         // s de derrapada firme antes de a contagem começar
  grace: 1.2,           // s depois de alinhar até o drift terminar
  minBank: 100,         // pontos mínimos para valer moedas
  crashDecel: 4,        // m/s perdidos num quadro...
  crashRate: 40,        // ...e a mais de 40 m/s² (~4 g) = batida; quadro longo de celular lento com freada forte não é
  maxRate: 1400,        // pts/s: abaixo do teto que o servidor aceita (3500), para nenhum drift real ser recusado
};

export class DriftScoring {
  constructor() {
    this.active = false;
    this.points = 0;
    this.combo = 1;
    this.time = 0;
    this.grace = 0;
    this.arming = 0;          // s de derrapada firme ainda sem contar
    this.armedPoints = 0;     // pontos desse trecho, creditados quando o drift começa
    this.startedAt = 0;
    this.angle = 0;
    this.prevSpeed = 0;
    this.onBank = null;     // (pontos, duraçãoMs) => void
    this.onFail = null;     // () => void
  }

  reset() {
    this.active = false;
    this.points = 0;
    this.combo = 1;
    this.time = 0;
    this.grace = 0;
    this.arming = 0;
    this.armedPoints = 0;
  }

  update(dt, ctrl, driving) {
    const R = DRIFT_RULES, s = ctrl.state, speed = Math.hypot(s.vx, s.vz);
    const sinH = Math.sin(s.h), cosH = Math.cos(s.h);
    const vLong = s.vx * sinH + s.vz * cosH, vLat = s.vx * cosH - s.vz * sinH;
    this.angle = Math.atan2(Math.abs(vLat), Math.max(Math.abs(vLong), 0.01));
    const lost = this.prevSpeed - speed, crashed = lost > R.crashDecel && lost > R.crashRate * dt;
    this.prevSpeed = speed;

    if ((this.active || this.arming > 0) && crashed) {
      const failed = this.active;
      this.reset();
      if (failed) this.onFail?.();
      return;
    }
    const sliding = driving && vLong > 0 && this.angle < R.maxAngle;
    const strict = ctrl.driftMode === false;          // modo normal: estabilidade ligada, só conta derrapada firme
    const enterAngle = strict ? R.normalEnterAngle : R.enterAngle, keepAngle = strict ? R.normalKeepAngle : R.keepAngle;
    const rate = combo => Math.min(R.maxRate, speed * (this.angle * 180 / Math.PI) * 0.35 * combo);

    if (!this.active) {
      if (sliding && speed > R.enterSpeed && this.angle > enterAngle) {
        this.arming += dt;
        this.armedPoints += dt * rate(1);
        if (this.arming >= R.armTime) {
          this.active = true;
          this.points = this.armedPoints;
          this.time = this.arming;
          this.grace = R.grace;
          this.startedAt = performance.now() - this.arming * 1000;
          this.arming = this.armedPoints = 0;
        }
      } else if (this.arming > 0) {
        // perdeu a deriva: o "armar" some depressa (um quadro ruim não zera tudo, mas um toque curto não conta)
        const left = Math.max(0, this.arming - dt * 2);
        this.armedPoints *= left / this.arming;
        this.arming = left;
      }
      return;
    }

    if (sliding && speed > R.keepSpeed && this.angle > keepAngle) {
      this.time += dt;
      this.combo = 1 + Math.min(3, Math.floor(this.time / 2) * 0.5);
      this.points += dt * rate(this.combo);
      this.grace = R.grace;
    } else if ((this.grace -= dt) <= 0) {
      const points = Math.round(this.points), duration = performance.now() - this.startedAt;
      this.reset();
      if (points >= R.minBank) this.onBank?.(points, Math.round(duration));
    }
  }

  /** Progresso até o próximo nível de combo (0..1), para a barra do HUD. */
  get comboProgress() {
    return this.combo >= 4 ? 1 : (this.time % 2) / 2;
  }
}
