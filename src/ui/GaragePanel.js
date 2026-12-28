import { $ } from '../utils/Helpers.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { GARAGE_CAPACITY } from '../environment/garage/GarageLayout.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAP_NAMES = { salto: 'Salto de Pirapora', praia: 'Enseada do Sol', aurora: 'Monte Aurora', itavera: 'Itaverá' };
const n = v => Math.round(v).toLocaleString('pt-BR');

/** Nome do modelo (catálogo do servidor ou, offline, o do jogo). */
export function carName(session, carId) {
  return session.carInfo(carId)?.name || VEHICLES[carId]?.name || carId;
}

/**
 * Painel da garagem que ainda não é do jogador (no pátio dela): quanto custa, quantas garagens ele tem e a
 * compra (o servidor cobra). Offline, só explica que as garagens são do modo online. As garagens do jogador
 * não abrem painel: o botão do pátio leva direto ao interior (GarageManager).
 */
export class GaragePanel {
  constructor(game, manager) {
    this.game = game;
    this.manager = manager;
    this.open = false;
    this.site = null;
    this.busy = false;
    $('garagem-close').addEventListener('click', () => this.close());
    $('garagem').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (b && !b.disabled) this.#act(b.dataset.act);
    });
    game.session.onChange(() => { if (this.open) this.#render(); });
  }

  get session() { return this.game.session; }

  show(site) {
    const g = this.game;
    this.site = site;
    this.open = true;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();   // o mouse precisa clicar na tela
    $('garagem').hidden = false;
    $('garagem-error').textContent = '';
    this.#render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('garagem').hidden = true;
    this.game.input.releaseAll();
  }

  #render() {
    const s = this.session, site = this.site, id = site.id, cap = s.garageCapacity || GARAGE_CAPACITY;
    $('garagem-title').textContent = 'Garagem ' + site.number + ' · ' + MAP_NAMES[id.split('-')[0]];
    $('garagem-sub').textContent = site.street;
    const body = $('garagem-body');
    if (!s.loggedIn) {
      body.innerHTML = '<p class="muted">Entre na sua conta para guardar carros nas garagens. No modo offline, troque de carro no menu (aba Jogar).</p>';
      return;
    }
    if (s.ownsGarage(id)) {
      body.innerHTML = `<p>Esta garagem é sua: ${s.carsIn(id).length}/${cap} carros. Chegue perto do galpão (a pé ou de carro) e entre.</p>` +
        '<div class="garagem-foot"><span></span><button class="btn-primary" data-act="close">Ok</button></div>';
      return;
    }
    const price = s.garagePrice, missing = price - s.coins;
    const summary = s.profile.garages.map(g => `${esc(s.garageLabel(g))} <b>${s.carsIn(g).length}/${cap}</b>`).join(' · ');
    body.innerHTML = `<p>Galpão com ${cap} vagas. Entre a pé para escolher um carro, ou de carro para guardá-lo aqui. ` +
      'O carro em uso conta na garagem onde foi guardado por último.</p>' +
      `<p class="muted small">Você tem ${s.profile.garages.length} de ${s.catalog?.garages?.list.length ?? 6} garagens: ${summary}</p>` +
      `<div class="garagem-foot"><span>Preço <b class="coins">${n(price)}</b></span>` +
      `<button class="btn-primary" data-act="buy" ${missing > 0 || this.busy ? 'disabled' : ''}>${missing > 0 ? `Faltam ${n(missing)} moedas` : 'Comprar garagem'}</button></div>`;
  }

  async #act(act) {
    const g = this.game, s = this.session, site = this.site;
    if (act === 'close') return this.close();
    if (act !== 'buy' || this.busy) return;
    this.busy = true;
    $('garagem-error').textContent = '';
    this.#render();
    try {
      s.set(await g.api.buyGarage(site.id));
      g.hud.setCoins?.(s.coins);
      g.iface.toast(`${s.garageLabel(site.id)} é sua! Entre a pé ou de carro.`, 'gold');
      this.busy = false;
      this.close();
      return;
    } catch (err) {
      $('garagem-error').textContent = err.message;
    }
    this.busy = false;
    if (this.open) this.#render();
  }
}
