import { $ } from '../utils/Helpers.js';
import { drawHorizon } from '../aviation/FlightDeck.js';

const GEAR = { fixo: ['Trem fixo', ''], baixo: ['Trem baixo', 'ok'], movendo: ['Trem movendo', 'aviso'], recolhido: ['Trem recolhido', ''] };

/** Painel de voo (canto do velocímetro): só existe na tela com o jogador pilotando. Escreve no DOM apenas o que mudou. */
export class FlightHud {
  constructor() {
    this.el = Object.fromEntries(['vel', 'alt', 'vs', 'pot', 'potn', 'trem', 'flap', 'rumo', 'alvo', 'seta', 'aviso', 'nome', 'horizonte'].map(k => [k, $('voo-' + k)]));
    this.ctx = this.el.horizonte.getContext('2d');
    this.last = {};
    this.next = 0;
  }

  show(name) {
    this.last = {};
    this.el.nome.textContent = name;
    $('voo').hidden = false;
    document.body.classList.add('voando');
  }

  hide() {
    $('voo').hidden = true;
    document.body.classList.remove('voando');
  }

  #text(key, value) {
    if (this.last[key] !== value) this.last[key] = value, this.el[key].textContent = value;
  }

  update(i, now) {
    if (now < this.next) return;
    this.next = now + 50;
    this.#text('vel', String(i.kmh)), this.#text('alt', i.altitude.toLocaleString('pt-BR'));
    this.#text('vs', (i.vs > 0.05 ? '▲ ' : i.vs < -0.05 ? '▼ ' : '') + Math.abs(i.vs).toFixed(1).replace('.', ',') + ' m/s');
    this.#text('potn', Math.round(i.power * 100) + '%'), this.#text('rumo', String(i.heading).padStart(3, '0') + '°');
    this.#text('alvo', i.target ? i.target.text : ''), this.#text('aviso', i.warning || '');
    const pot = Math.round(i.power * 100);
    if (pot !== this.last.barra) this.last.barra = pot, this.el.pot.style.height = pot + '%';
    if (i.gear !== this.last.gear) {
      this.last.gear = i.gear;
      const [text, cls] = GEAR[i.gear];
      this.el.trem.textContent = text, this.el.trem.className = cls;
    }
    const flap = i.flaps > 0.05;
    if (flap !== this.last.flap) this.last.flap = flap, this.el.flap.className = flap ? 'ok' : '';
    this.el.aviso.hidden = !i.warning;
    if (i.target) this.el.seta.style.transform = `rotate(${(i.target.bearing * 180 / Math.PI).toFixed(0)}deg)`;
    this.el.seta.hidden = !i.target;
    const g = this.ctx, S = this.el.horizonte.width;
    g.clearRect(0, 0, S, S), g.save(), g.beginPath(), g.arc(S / 2, S / 2, S / 2 - 1, 0, 7), g.clip();
    drawHorizon(g, S / 2, S / 2, S / 2, i.pitch, i.bank);
    g.restore();
  }
}
