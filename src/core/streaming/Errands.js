import { Cancelled, Pacer } from './Pacer.js';

const SLICE_MS = 4;
/** Filas, da mais para a menos importante: o que o jogador pode precisar já, o que vai aparecer na rua, o que pode esperar. */
export const LANE = Object.freeze({ NOW: 0, SOON: 1, LATER: 2 });

/**
 * Preparos curtos fora dos mapas (interiores, carros das vagas, carros expostos), em fatias, como as do MapStreamer. Cada fila faz
 * um por vez, e só a mais importante que tem trabalho anda em cada quadro. Quem precisa do resultado agora chama boost(): a
 * primeira fila termina na frente, com a tela já escura, sem esperar as outras.
 */
export class Errands {
  constructor() {
    this.lanes = Object.values(LANE).map(() => ({ now: null, queue: [] }));      // { name, pacer, fn, resolve }
    this.hurry = false;
    this.log = [];                   // o que cada preparo custou
  }

  get now() { return this.lanes.find(l => l.now)?.now ?? null; }
  get busy() { return !!this.now; }
  get urgent() { return !!this.lanes[LANE.NOW].now; }

  /** Enfileira fn(pacer). A promessa nunca falha: true se terminou, false se foi abandonado (quem precisava compila na hora). */
  run(name, fn, lane = LANE.SOON) {
    return new Promise(resolve => {
      const L = this.lanes[lane];
      L.queue.push({ name, pacer: new Pacer({ background: true }), fn, resolve });
      this.#next(L);
    });
  }

  #next(lane) {
    if (lane.now) return;
    const e = lane.now = lane.queue.shift() || null, urgent = lane === this.lanes[LANE.NOW];
    if (!e) return void (urgent && (this.hurry = false));
    if (urgent && this.hurry) e.pacer.background = false;
    const began = performance.now();
    e.pacer.job(e.fn).then(() => true, err => {
      if (!(err instanceof Cancelled)) console.warn('preparo:', e.name, err);
      return false;
    }).then(ok => {
      this.log.push({ preparo: e.name, ok, s: +((performance.now() - began) / 1000).toFixed(2), trabalho_ms: Math.round(e.pacer.worked), etapas_longas: e.pacer.slow });
      if (this.log.length > 60) this.log.shift();
      lane.now = null;
      e.resolve(ok);
      this.#next(lane);
    });
  }

  /** Uma fatia por quadro, antes de o jogo desenhar. Devolve se havia o que fazer. */
  tick() {
    const e = this.now;
    e?.pacer.tick(SLICE_MS);
    return !!e;
  }

  /** O jogador já está à espera: a primeira fila vai até o fim sem dar a vez aos quadros. */
  boost() {
    const { now } = this.lanes[LANE.NOW];
    if (!now) return;
    this.hurry = true;
    if (now.pacer.background) now.pacer.boost();
  }

  clear() {
    for (const lane of this.lanes) {
      for (const e of lane.queue.splice(0)) e.resolve(false);
      lane.now?.pacer.cancel();
    }
  }
}
