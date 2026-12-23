/**
 * Tenta de novo, sozinho, até a conexão voltar: 1ª tentativa quase na hora, depois com esperas cada vez maiores
 * (até 10 s). Não sabe o que é uma sala: quem usa diz como tentar (attempt) e mostra o estado (onState).
 *
 * attempt() resolve quando reconectou; se rejeitar com err.fatal, não adianta insistir (sessão expirada, sala encerrada).
 * Estado: { status: 'waiting' | 'trying' | 'failed', attempt, nextAt (ms, performance/Date), message, action }.
 */
export const RETRY_DELAYS = [300, 1000, 2000, 3000, 5000, 8000, 10000];

export class Reconnector {
  constructor({ onState, onDone, now = () => Date.now(), setTimer = (f, ms) => setTimeout(f, ms), clearTimer = t => clearTimeout(t) }) {
    this.onState = onState;
    this.onDone = onDone;
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.run = null;             // a reconexão em andamento: { attempt }
    this.timer = null;
    this.state = null;
  }

  get active() { return !!this.run; }

  start(attempt) {
    if (this.run) return;
    this.run = { attempt, tries: 0, trying: false };
    this.#wait();
  }

  /** "Tentar agora", a rede voltou ou a aba voltou para a frente. */
  retryNow() {
    if (!this.run || this.run.trying || this.state?.status === 'failed') return;
    this.clearTimer(this.timer);
    this.#try();
  }

  /** Saiu da partida: esquece tudo (o resultado de uma tentativa em andamento é ignorado). */
  stop() {
    if (!this.run) return;
    this.run = null;
    this.clearTimer(this.timer);
    this.#set(null);
  }

  #set(state) {
    this.state = state;
    this.onState?.(state);
  }

  #wait(message = '') {
    const run = this.run, delay = RETRY_DELAYS[Math.min(run.tries, RETRY_DELAYS.length - 1)];
    this.#set({ status: 'waiting', attempt: run.tries + 1, nextAt: this.now() + delay, message });
    this.timer = this.setTimer(() => this.#try(), delay);
  }

  async #try() {
    const run = this.run;
    if (!run || run.trying) return;
    run.trying = true;
    run.tries++;
    this.#set({ status: 'trying', attempt: run.tries, nextAt: 0, message: this.state?.message || '' });
    try {
      await run.attempt(() => this.run === run);
      if (this.run !== run) return;
      this.run = null;
      this.#set(null);
      this.onDone?.();
    } catch (err) {
      if (this.run !== run) return;
      run.trying = false;
      if (err?.fatal) this.#set({ status: 'failed', attempt: run.tries, nextAt: 0, message: err.message, action: err.action });
      else this.#wait(err?.reason || '');
    }
  }
}
