/** Maior salto do relógio do aparelho que conta como tempo passado (app fechado ou celular dormindo). */
const MAX_GAP_MS = 60 * 60 * 1000;

/**
 * Relógio da fila offline: só anda para a frente. O do aparelho pode estar errado, ou ser acertado sozinho quando a
 * internet volta; com o jogo aberto quem conta é o cronômetro do navegador. Um intervalo grande demais é encurtado, o que
 * não atrapalha: o servidor só confere se as atividades couberam no tempo que passou (OfflineService).
 */
export class OfflineClock {
  constructor(last = 0, date = () => Date.now(), timer = () => performance.now()) {
    this.date = date;
    this.timer = timer;
    this.value = last || date();
    this.wall = this.value;           // hora do aparelho na última leitura
    this.tick = timer();
  }

  now() {
    const wall = this.date(), tick = this.timer();
    const played = Math.max(0, tick - this.tick), gap = wall - this.wall - played;
    this.value += Math.round(played + Math.max(0, Math.min(MAX_GAP_MS, gap)));
    this.wall = wall;
    this.tick = tick;
    return this.value;
  }
}
