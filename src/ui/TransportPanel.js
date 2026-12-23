import { $ } from '../utils/Helpers.js';
import { swatchOf } from '../vehicles/Finishes.js';
import { carName } from './GaragePanel.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');

/**
 * Transporte de carros: um guincho leva os carros escolhidos para outra garagem do jogador, na hora, sem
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
    const g = this.game, free = this.session.freeGarages();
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

  /** O carro em uso está na rua (com o jogador), e não guardado num galpão. */
  #onStreet(car) {
    return car.id === this.session.profile.selectedCar && !this.manager.stored;
  }

  render() {
    const s = this.session;
    if (!s.loggedIn) return this.close();
    const mine = s.profile.garages, cap = s.garageCapacity, cars = s.profile.cars;
    for (const id of this.chosen) {
      const car = cars.find(c => c.id === id);
      if (!car || car.garage === this.dest || this.#onStreet(car)) this.chosen.delete(id);
    }
    const free = this.dest ? cap - s.carsIn(this.dest).length : 0, count = this.chosen.size;
    const off = this.busy ? 'disabled' : '';
    $('transporte-dest').innerHTML = mine.map(g => {
      const used = s.carsIn(g).length, full = used >= cap;
      return `<label class="${full ? 'cheia' : ''}"><input type="radio" name="transporte-destino" value="${g}" ${g === this.dest ? 'checked' : ''} ${full ? 'disabled' : off}>` +
        `<span>${esc(s.garageLabel(g))}</span><small>${used}/${cap}${full ? ' · cheia' : ''}</small></label>`;
    }).join('');
    $('transporte-cars').innerHTML = mine.filter(g => s.carsIn(g).length).map(g => `<h4>${esc(s.garageLabel(g))}</h4>` + s.carsIn(g).map(car => {
      const street = this.#onStreet(car), here = g === this.dest, on = this.chosen.has(car.id);
      const blocked = !this.dest || street || here || (!on && count >= free);
      const note = street ? 'em uso, na rua' : here ? 'já está no destino' : this.dest ? `<b class="coins">${n(s.transportPrice(g, this.dest))}</b>` : '';
      return `<label class="${blocked ? 'cheia' : ''}"><input type="checkbox" name="transporte-carro" value="${esc(car.id)}" ${on ? 'checked' : ''} ${blocked ? 'disabled' : off}>` +
        `<i class="cor" style="background:${esc(swatchOf(this.#color(car)))}"></i><span>${esc(carName(s, car.carId))}</span><small>${note}</small></label>`;
    }).join('')).join('');
    const cost = this.#cost(), missing = cost - s.coins;
    const info = !this.dest ? 'Todas as suas garagens estão cheias: compre mais uma para abrir vaga.'
      : !count ? `Marque os carros que vão para lá (${free} ${free === 1 ? 'vaga' : 'vagas'}).`
        : `${count} ${count === 1 ? 'carro' : 'carros'} por <b class="coins">${n(cost)}</b>`;
    const label = this.busy ? 'Transportando…' : missing > 0 ? `Faltam ${n(missing)} moedas` : 'Transportar';
    $('transporte-foot').innerHTML = `<span>${info}</span><button class="btn" data-act="close">Fechar</button>` +
      `<button class="btn-primary" data-act="send" ${!count || missing > 0 || this.busy ? 'disabled' : ''}>${label}</button>`;
  }

  #color(car) {
    const first = this.session.carInfo(car.carId)?.parts[0]?.id;
    return this.session.colorOf(car.carId, first, car.colors || {});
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
      const name = ids.length === 1 ? carName(s, s.look(ids[0]).carId) : `${ids.length} carros`;
      g.iface.toast(`Transporte concluído: ${name} na ${s.garageLabel(dest)}.`, 'gold');
    } catch (err) {
      $('transporte-error').textContent = err.message;
    }
    this.busy = false;
    if (this.open) this.render();
  }
}
