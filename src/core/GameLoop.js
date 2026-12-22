import { GAME } from '../utils/Constants.js';

const IDLE_INTERVAL = 1000 / 30 - 3;   // ms (a folga evita perder um quadro por arredondamento)

/**
 * Laço principal com requestAnimationFrame; entrega o tempo do quadro limitado a GAME.maxFrameTime.
 * Com o jogo parado (isIdle: menu de pausa, mapa em tela cheia) desenha 30 vezes por segundo: a placa de vídeo descansa.
 */
export class GameLoop {
  constructor(onFrame, isIdle = () => false) {
    this.onFrame = onFrame;
    this.isIdle = isIdle;
    this.last = performance.now();
    this.running = false;
    this.tick = this.tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.tick);
  }

  /** Zera o relógio (depois de pausas), para o próximo quadro não "pular" no tempo. */
  resetClock() {
    this.last = performance.now();
  }

  tick(now) {
    if (!this.running) return;
    requestAnimationFrame(this.tick);
    if (now - this.last < IDLE_INTERVAL && this.isIdle()) return;
    const dt = Math.min((now - this.last) / 1e3, GAME.maxFrameTime);
    this.last = now;
    this.onFrame(dt, now);
  }
}
