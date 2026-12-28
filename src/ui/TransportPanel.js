import { $ } from '../utils/Helpers.js';
import { carName } from './GaragePanel.js';
import { carPhoto } from './CarSheet.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');

/**
 * Transporte de carros e motos: um guincho leva os escolhidos para outra garagem do jogador, na hora, sem
 * dirigir até lá. Abre no quadro dentro de qualquer garagem ou no pátio dela. O jogador escolhe o destino e
 * marca os carros (de qualquer garagem); o preço é por carro (mesma cidade ou outra) e quem cobra é o
 * servidor. O carro em uso só vai se estiver guardado: na rua, está com o jogador.
 */
export class TransportPanel {
  constructor(game, manager) {
    this.game = game;
    this.manager = manager;
    this.open = false;
    this.busy = false;
    this.dest = null;              // garagem de destino
    this.chosen = new Set();       // ids dos carros marcados
    $('transporte-close').addEventListener('click', () => this.close());
    $('transporte').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (b && !b.disabled) b.dataset.act === 'send' ? this.#send() : this.close();
    });
    $('transporte').addEventListener('change', e => {
      const t = e.target;
      if (t.name === 'transporte-destino') this.dest = t.value;
      else if (t.name === 'transporte-carro') t.checked ? this.chosen.add(t.value) : this.chosen.delete(t.value);
      else return;
      $('transporte-error').textContent = '';
      this.render();
    });
    game.session.onChange(() => { if (this.open) this.render(); });
  }

  get session() { return this.game.session; }

  /** here: a garagem onde o jogador está (o destino sugerido, se tiver vaga). */
  show(here) {
    const g = this.game, free = this.session.profile.garages.filter(id => this.#free(id, false) + this.#free(id, true) > 0);
    this.dest = free.includes(here) ? here : free[0] ?? null;
    this.chosen.clear();
    this.open = true;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    $('transporte').hidden = false;
    $('transporte-error').textContent = '';
    this.render();
    $('transporte-cars').scrollTop = 0;
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('transporte').hidden = true;
    this.game.input.releaseAll();
  }

  /** Vagas livres de carro ou de moto numa garagem. */
  #free(garage, moto) {
    return garage ? this.session.capacityFor(moto) - this.session.storedIn(garage, moto).length : 0;
  }

  /** O carro em uso está na rua (com o jogador), e não guardado num galpão. */
  #onStreet(car) {
    return car.id === this.session.profile.selectedCar && !this.manager.stored;
  }

  render() {
    const s = this.session;
    if (!s.loggedIn) return this.close();
    const mine = s.profile.garages, cars = s.profile.cars;
    for (const id of this.chosen) {
      const car = cars.find(c => c.id === id);
      if (!car || car.garage === this.dest || this.#onStreet(car)) this.chosen.delete(id);
    }
    const count = this.chosen.size, going = moto => cars.filter(c => this.chosen.has(c.id) && (c.kind === 'moto') === moto).length;
    const left = moto => this.#free(this.dest, moto) - going(moto);
    const off = this.busy ? 'disabled' : '';
    $('transporte-dest').innerHTML = mine.map(g => {
      const full = !this.#free(g, false) && !this.#free(g, true);
      return `<label class="${full ? 'cheia' : ''}"><input type="radio" name="transporte-destino" value="${g}" ${g === this.dest ? 'checked' : ''} ${full ? 'disabled' : off}>` +
        `<span>${esc(s.garageLabel(g))}</span><small>${s.carsIn(g).length}/${s.garageCapacity} carros · ${s.motosIn(g).length}/${s.motoCapacity} motos${full ? ' · cheia' : ''}</small></label>`;
    }).join('');
    $('transporte-cars').innerHTML = mine.filter(g => cars.some(c => c.garage === g)).map(g => `<h4>${esc(s.garageLabel(g))}</h4>` + [...s.carsIn(g), ...s.motosIn(g)].map(car => {
      const street = this.#onStreet(car), here = g === this.dest, on = this.chosen.has(car.id);
      const blocked = !this.dest || street || here || (!on && left(car.kind === 'moto') <= 0);
      const note = street ? 'em uso, na rua' : here ? 'já está no destino' : this.dest ? `<b class="coins">${n(s.transportPrice(g, this.dest))}</b>` : '';
      return `<label class="${blocked ? 'cheia' : ''}"><input type="checkbox" name="transporte-carro" value="${esc(car.id)}" ${on ? 'checked' : ''} ${blocked ? 'disabled' : off}>` +
        `${carPhoto(car.carId, s.swatch(car))}<span>${esc(carName(s, car.carId))}</span><small>${note}</small></label>`;
    }).join('')).join('');
    const cost = this.#cost(), missing = cost - s.coins;
    const info = !this.dest ? 'Todas as suas garagens estão cheias: compre mais uma para abrir vaga.'
      : !count ? `Marque o que vai para lá (vagas livres: ${left(false)} de carro, ${left(true)} de moto).`
        : `${count} ${count === 1 ? 'veículo' : 'veículos'} por <b class="coins">${n(cost)}</b>`;
    const label = this.busy ? 'Transportando…' : missing > 0 ? `Faltam ${n(missing)} moedas` : 'Transportar';
    $('transporte-foot').innerHTML = `<span>${info}</span><button class="btn" data-act="close">Fechar</button>` +
      `<button class="btn-primary" data-act="send" ${!count || missing > 0 || this.busy ? 'disabled' : ''}>${label}</button>`;
  }

  #cost() {
    const s = this.session;
    return s.profile.cars.reduce((sum, c) => sum + (this.chosen.has(c.id) ? s.transportPrice(c.garage, this.dest) : 0), 0);
  }

  async #send() {
    if (this.busy || !this.chosen.size || !this.dest) return;
    const g = this.game, s = this.session, ids = [...this.chosen], dest = this.dest;
    this.busy = true;
    $('transporte-error').textContent = '';
    this.render();
    try {
      const { profile } = await g.api.transportCars(ids, dest);
      this.chosen.clear();
      s.set(profile);
      g.hud.setCoins?.(s.coins);
      this.manager.carsMoved(ids);
      const name = ids.length === 1 ? carName(s, s.look(ids[0]).carId) : `${ids.length} veículos`;
      g.iface.toast(`Transporte concluído: ${name} na ${s.garageLabel(dest)}.`, 'gold');
    } catch (err) {
      $('transporte-error').textContent = err.message;
    }
    this.busy = false;
    if (this.open) this.render();
  }
}
