/** Leva um gerador (uma montagem em etapas) até o fim, de uma vez, e devolve o resultado dele. */
export function finish(steps) {
  let s;
  do s = steps.next(); while (!s.done);
  return s.value;
}

/** Montagem interrompida: ninguém mais precisa do que ela estava fazendo. */
export class Cancelled extends Error {
  constructor() { super('montagem cancelada'); this.name = 'Cancelled'; }
}

/** `yield PAUSE`: não adianta insistir neste quadro (o driver ainda está compilando); a montagem continua no próximo. */
export const PAUSE = Symbol('pausa');

const SLOW_MS = 10;
const FRONT_MS = 40;         // com a tela de carregamento na frente: tempo sem devolver o controle ao navegador

/**
 * Ritmo de uma montagem demorada (um mapa) que não pode travar o jogo.
 *
 * Quem monta escreve o trabalho em etapas pequenas: geradores (cada `yield` é um ponto em que dá para parar), levados por
 * `run()`, ou funções async que chamam `step()` entre uma parte e outra. Enquanto há tempo na fatia, elas nem percebem a
 * parada. Acabou a fatia, a montagem espera a próxima:
 * - em segundo plano (background), uma fatia de poucos ms por quadro, dada por `tick(ms)` depois de o jogo desenhar;
 * - na frente, fatias de 40 ms, só para o navegador desenhar a tela de carregamento e atender a rede.
 * `boost()` passa a montagem para a frente no meio do caminho (o jogador chegou antes de ela terminar).
 *
 * `guard` { enter(), leave() }: o que a montagem muda de global e precisa voltar ao lugar enquanto ela está parada, porque o
 * jogo continua rodando (ver placeCityExtras em citySites.js).
 */
export class Pacer {
  constructor({ background = false, guard = null } = {}) {
    this.background = background;
    this.guard = guard;
    this.cancelled = false;
    this.deadline = 0;
    this.resume = null;        // montagem esperando a próxima fatia
    this.driven = null;        // gerador levado dentro do próprio tick (drive)
    this.inside = false;
    this.worked = 0;           // ms de trabalho, e a etapa mais longa (o que ainda pode atrasar um quadro)
    this.longest = 0;
    this.longestAt = '';
    this.slow = [];            // etapas de mais de SLOW_MS: as que vale a pena dividir
    this.label = '';
  }

  #enter(ms) {
    if (this.cancelled) throw new Cancelled();
    this.guard?.enter();
    this.inside = true;
    this.began = this.checked = performance.now();
    this.deadline = this.began + ms;
  }

  #leave() {
    if (!this.inside) return;
    this.inside = false;
    this.worked += performance.now() - this.began;
    this.guard?.leave();
  }

  /** Entre duas etapas: continua se ainda há tempo, senão espera a próxima fatia. */
  async step(label) {
    if (this.#checkpoint(label)) await this.#next();
  }

  #checkpoint(label) {
    const now = performance.now(), took = now - this.checked;
    if (this.inside && took > this.longest) this.longest = took, this.longestAt = label || this.label;
    if (this.inside && took > SLOW_MS && this.slow.length < 40) this.slow.push([label || this.label, Math.round(took)]);
    this.checked = now;
    if (label) this.label = label;
    return !this.inside || this.cancelled || now >= this.deadline;
  }

  async #next() {
    this.#leave();
    if (this.cancelled) throw new Cancelled();
    if (this.background) this.#enter(await new Promise(resolve => (this.resume = resolve)));
    else await breath(), this.#enter(FRONT_MS);
  }

  /** Leva um gerador até o fim, parando quando a fatia acaba. */
  async run(steps, label) {
    if (label) this.label = label;
    for (;;) {
      const s = steps.next();
      if (typeof s.value === 'string' && !s.done) this.label = s.value;
      if (this.#checkpoint() || (s.value === PAUSE && !s.done)) await this.#next();
      if (s.done) return s.value;
    }
  }

  /**
   * Como run(), mas em segundo plano as etapas rodam dentro do tick(), e não logo depois dele: para o que desenha (o tick vem
   * antes do desenho do quadro, que cobre o que ficou na tela).
   */
  async drive(steps, label) {
    if (label) this.label = label;
    while (this.background) {
      this.#leave();
      if (this.cancelled) throw new Cancelled();
      const s = await new Promise((resolve, reject) => (this.driven = { steps, resolve, reject }));
      if (s?.done) return await this.#next(), s.value;
    }
    return this.run(steps);
  }

  #advance(ms) {
    const { steps, resolve, reject } = this.driven;
    try {
      this.#enter(ms);
      for (;;) {
        const s = steps.next();
        if (typeof s.value === 'string' && !s.done) this.label = s.value;
        const over = this.#checkpoint();
        if (s.done) return this.driven = null, resolve(s);
        if (over || s.value === PAUSE) return;
      }
    } catch (err) {
      this.driven = null, reject(err);
    } finally {
      this.#leave();
    }
  }

  /** Espera uma promessa (rede, decodificação) sem segurar a fatia nem o que é global. */
  async wait(promise) {
    this.#leave();
    const value = await promise;
    await this.#next();
    return value;
  }

  /** Começo e fim de uma montagem inteira. */
  async job(fn) {
    try {
      await this.#next();
      return await fn(this);
    } finally {
      this.#leave();
      this.done = true;
    }
  }

  /** Uma fatia de `ms` para quem está em segundo plano (roda logo depois deste quadro; drive(), agora mesmo). */
  tick(ms) {
    if (this.driven) return this.#advance(ms);
    const go = this.resume;
    this.resume = null;
    go?.(ms);
  }

  boost() {
    this.background = false;
    if (this.driven) return this.driven.resolve(null), void (this.driven = null);
    this.tick(FRONT_MS);
  }

  cancel() {
    this.cancelled = true;
    if (this.driven) return this.driven.reject(new Cancelled()), void (this.driven = null);
    this.tick(0);
  }
}

/** Devolve o controle ao navegador (e não setTimeout, que ele atrasa quando a aba está em segundo plano). */
const waiting = [];
let channel = null;
function breath() {
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
    channel.port1.unref?.();                     // no Node (testes), não segura o processo
  }
  return new Promise(resolve => {
    waiting.push(resolve);
    channel.port2.postMessage(0);
  });
}
