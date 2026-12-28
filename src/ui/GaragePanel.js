import { $ } from '../utils/Helpers.js';
import { carPhoto } from './CarSheet.js';
import { vehicleConfig } from '../vehicles/registry.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAP_NAMES = { salto: 'Salto de Pirapora', praia: 'Enseada do Sol', aurora: 'Monte Aurora', itavera: 'Itaverá' };
const n = v => Math.round(v).toLocaleString('pt-BR');

/** Nome do modelo (catálogo do servidor ou, offline, o do jogo). */
export function carName(session, carId) {
  return session.carInfo(carId)?.name || vehicleConfig(carId)?.name || carId;
}

/**
 * Painel da garagem. Na garagem do jogador (no pátio ou dentro dela): as vagas, em duas categorias que não se misturam,
 * CARROS e MOTOCICLETAS, com o que está em cada uma, RETIRAR (sai com o veículo) e GUARDAR (o que está em uso). Na que ainda
 * não é dele, o preço e a compra. Quem confere vaga, dono e moedas é o servidor. Offline, só explica que as garagens são online.
 */
export class GaragePanel {
  constructor(game, manager) {
    this.game = game;
    this.manager = manager;
    this.open = false;
    this.site = null;
    this.busy = false;
    this.moto = false;             // aba aberta
    $('garagem-close').addEventListener('click', () => this.close());
    $('garagem').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (b && !b.disabled) this.#act(b.dataset.act, b.dataset.id);
    });
    game.session.onChange(() => { if (this.open) this.#render(); });
  }

  get session() { return this.game.session; }

  show(site) {
    const g = this.game;
    this.site = site;
    this.open = true;
    this.moto = !!g.vehicle?.isMotorcycle;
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
    const s = this.session, site = this.site, id = site.id;
    $('garagem-title').textContent = 'Garagem ' + site.number + ' · ' + MAP_NAMES[id.split('-')[0]];
    $('garagem-sub').textContent = site.street;
    const body = $('garagem-body');
    if (!s.loggedIn) {
      body.innerHTML = '<p class="muted">Entre na sua conta para guardar carros e motos nas garagens. No modo offline, troque de carro no menu (aba Jogar).</p>';
      return;
    }
    if (s.ownsGarage(id)) return void (body.innerHTML = this.#slots(s, id));
    const price = s.garagePrice, missing = price - s.coins;
    const summary = s.profile.garages.map(g => `${esc(s.garageLabel(g))} <b>${s.carsIn(g).length}/${s.garageCapacity} carros, ${s.motosIn(g).length}/${s.motoCapacity} motos</b>`).join(' · ');
    body.innerHTML = `<p>Galpão com ${s.garageCapacity} vagas de carro e ${s.motoCapacity} de moto. Entre a pé para escolher um veículo, ou com ele para guardá-lo aqui. ` +
      'O que está em uso conta na garagem onde foi guardado por último.</p>' +
      `<p class="muted small">Você tem ${s.profile.garages.length} de ${s.catalog?.garages?.list.length ?? 6} garagens: ${summary}</p>` +
      `<div class="garagem-foot"><span>Preço <b class="coins">${n(price)}</b></span>` +
      `<button class="btn-primary" data-act="buy" ${missing > 0 || this.busy ? 'disabled' : ''}>${missing > 0 ? `Faltam ${n(missing)} moedas` : 'Comprar garagem'}</button></div>`;
  }

  /** Abas e as vagas da categoria aberta. */
  #slots(s, id) {
    const m = this.manager, g = this.game, moto = this.moto, used = s.selected, off = this.busy ? 'disabled' : '';
    const tab = (on, label) => `<button type="button" role="tab" data-act="${on ? 'motos' : 'carros'}" class="${moto === on ? 'on' : ''}" aria-selected="${moto === on}">${label} <small>${s.storedIn(id, on).length}/${s.capacityFor(on)}</small></button>`;
    const rows = Array.from(m.bayCars(id, moto), (car, i) => {
      if (!car) return `<div class="vaga vazia">Vaga ${i + 1} livre</div>`;
      const out = car.id === used?.id && !m.stored, name = esc(carName(s, car.carId));
      const note = out ? `na rua · a vaga ${i + 1} é ${moto ? 'dela' : 'dele'}` : `na vaga ${i + 1}`;
      const act = out ? '<span class="tag-uso">EM USO</span>' : `<button class="btn-primary" data-act="take" data-id="${esc(car.id)}" ${g.player.inVehicle ? 'disabled' : off}>Retirar</button>`;
      return `<div class="vaga">${carPhoto(car.carId, s.swatch(car))}<span><b>${name}</b><small class="muted">${note}</small></span>${act}</div>`;
    }).join('');
    let foot = '<span class="muted small">Chegue a pé para retirar, ou com o veículo para guardar.</span>';
    if (g.player.inVehicle && used) {
      const label = used.kind === 'moto' ? 'a moto' : 'o carro', room = m.roomFor(id);
      foot = `<span class="muted small">${room ? `Você está com ${label}: ${esc(carName(s, used.carId))}` : `Sem vaga de ${used.kind === 'moto' ? 'moto' : 'carro'} nesta garagem`}</span><button class="btn-primary" data-act="store" ${room ? off : 'disabled'}>Guardar ${label}</button>`;
    } else if (m.active || !g.player.inVehicle) foot = '<span class="muted small">Retirar sai direto para a rua com o veículo ligado.</span>';
    return `<div class="garagem-abas" role="tablist">${tab(false, 'Carros')}${tab(true, 'Motocicletas')}</div><div class="vagas">${rows}</div><div class="garagem-foot">${foot}<button class="btn" data-act="close">Fechar</button></div>`;
  }

  async #act(act, id) {
    const g = this.game, s = this.session, site = this.site;
    if (act === 'close') return this.close();
    if (act === 'carros' || act === 'motos') return this.moto = act === 'motos', this.#render();
    if (this.busy) return;
    if (act === 'take') return this.close(), void this.manager.takeOut(id);
    if (act === 'store') return this.close(), void this.manager.enter(true);
    if (act !== 'buy') return;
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
