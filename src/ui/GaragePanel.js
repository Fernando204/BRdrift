import { $ } from '../utils/Helpers.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { GARAGE_CAPACITY } from '../environment/garage/GarageLayout.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAP_NAMES = { salto: 'Salto de Pirapora', praia: 'Enseada do Sol' };
const n = v => Math.round(v).toLocaleString('pt-BR');

/** Nome do modelo (catálogo do servidor ou, offline, o do jogo). */
export function carName(session, carId) {
  return session.carInfo(carId)?.name || VEHICLES[carId]?.name || carId;
}

/** Cor principal de um carro (para a bolinha de cor): a da carroceria, ou a do capô. */
export function carColor(session, car) {
  const parts = session.carInfo(car.carId)?.parts || [];
  const main = parts.find(p => p.id === 'Carroceria') || parts.find(p => p.id === 'Capo') || parts[0];
  return main ? session.colorOf(car.carId, main.id, car.colors || {}) : (VEHICLES[car.carId]?.colors?.[0] || '#888');
}

/** O que o carro tem de preparação (rótulos curtos). */
export function carMods(car) {
  const out = [];
  if (car.turbo > 0) out.push('Turbo ' + car.turbo);
  if (car.nitroKit) out.push('Nitro');
  if (car.wheels) out.push('Rodas');
  if (car.kit?.length) out.push('Body-kit');
  if (car.lowering > 0.01) out.push('Rebaixado');
  if (car.neonEnabled) out.push('Neon');
  return out;
}

/**
 * Painel da garagem (aberto no pátio dela): os 4 boxes com os carros guardados (pegar um deles), onde está o
 * carro em uso (guardar aqui) e, se a garagem não é do jogador, a compra. Todas as ações vão ao servidor;
 * o painel só mostra o perfil que volta.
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
      if (b && !b.disabled) this.#act(b.dataset.act, b.dataset.car, +b.dataset.bay);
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
    const s = this.session, site = this.site, id = site.id, online = s.loggedIn;
    const info = s.garageInfo(id), cap = s.garageCapacity || GARAGE_CAPACITY;
    $('garagem-title').textContent = (info?.name || 'Garagem ' + site.number) + ' · ' + MAP_NAMES[id.split('-')[0]];
    $('garagem-sub').textContent = site.street;
    const body = $('garagem-body');
    if (!online) {
      body.innerHTML = '<p class="muted">Entre na sua conta para guardar carros nas garagens. No modo offline, troque de carro no menu (aba Jogar).</p>';
      return;
    }
    if (!s.ownsGarage(id)) {
      const price = s.garagePrice, missing = price - s.coins;
      body.innerHTML = `<p>Garagem com ${cap} boxes. Cada garagem guarda até ${cap} carros (o carro em uso conta na garagem onde foi guardado por último).</p>` +
        `<p class="muted small">Você tem ${s.profile.garages.length} de ${s.catalog?.garages?.list.length ?? 6} garagens.</p>` +
        `<div class="garagem-foot"><span>Preço <b class="coins">${n(price)}</b></span>` +
        `<button class="btn-primary" data-act="buy" ${missing > 0 || this.busy ? 'disabled' : ''}>${missing > 0 ? `Faltam ${n(missing)} moedas` : 'Comprar garagem'}</button></div>`;
      return;
    }
    const cars = this.manager.bayCars(id), active = s.selected, fuel = s.profile.fuel || {}, odo = s.profile.odometer || {};
    const room = s.carsIn(id).length < cap, activeHere = active?.garage === id;
    let note = '';
    if (active && !activeHere) {
      note = room ? `Ao pegar outro carro, seu ${esc(carName(s, active.carId))} fica guardado aqui.`
        : `Garagem cheia: ao pegar outro carro, seu ${esc(carName(s, active.carId))} volta a contar na ${esc(s.garageLabel(active.garage))}.`;
    }
    const rows = [];
    for (let i = 0; i < cap; i++) {
      const car = cars[i];
      if (!car) {
        rows.push(`<div class="box vazio"><span class="bnum">${i + 1}</span><span class="bnome muted">Box vazio</span></div>`);
        continue;
      }
      const tank = s.carInfo(car.carId)?.tankLiters, liters = fuel[car.id];
      const fuelText = typeof liters === 'number' && tank ? `${Math.round(liters / tank * 100)}% tanque` : '';
      const mods = carMods(car).map(t => `<i class="chip">${t}</i>`).join('');
      const inUse = active?.id === car.id;
      rows.push(`<div class="box${inUse ? ' uso' : ''}"><span class="bnum">${i + 1}</span>` +
        `<span class="cor" style="background:${carColor(s, car)}"></span>` +
        `<span class="bnome"><b>${esc(carName(s, car.carId))}</b><small class="muted">${[fuelText, typeof odo[car.id] === 'number' ? n(odo[car.id]) + ' km' : ''].filter(Boolean).join(' · ')}</small>${mods ? `<span class="chips-mini">${mods}</span>` : ''}</span>` +
        (inUse ? '<span class="tag-uso">EM USO</span>' : `<button class="btn" data-act="take" data-car="${car.id}" data-bay="${i}" ${this.busy ? 'disabled' : ''}>Usar</button>`) + '</div>');
    }
    const summary = s.profile.garages.map(g => `${esc(s.garageLabel(g))} <b>${s.carsIn(g).length}/${cap}</b>`).join(' · ');
    const store = active && !activeHere
      ? `<div class="garagem-foot"><span class="small">Seu <b>${esc(carName(s, active.carId))}</b> está guardado na ${esc(s.garageLabel(active.garage))}.</span>` +
        `<button class="btn" data-act="store" ${!room || this.busy ? 'disabled' : ''}>${room ? 'Guardar aqui' : 'Sem vaga'}</button></div>` : '';
    body.innerHTML = `<p class="muted small">${s.carsIn(id).length}/${cap} vagas ocupadas${note ? ' · ' + note : ''}</p>` +
      `<div class="boxes">${rows.join('')}</div>${store}<p class="muted small garagem-resumo">Suas garagens: ${summary}</p>`;
  }

  async #act(act, carKey, bay) {
    const g = this.game, s = this.session, site = this.site;
    if (this.busy) return;
    this.busy = true;
    $('garagem-error').textContent = '';
    this.#render();
    try {
      if (act === 'buy') {
        s.set(await g.api.buyGarage(site.id));
        g.hud.setCoins?.(s.coins);
        g.iface.toast(`${s.garageLabel(site.id)} é sua!`, 'gold');
      } else if (act === 'store') {
        const name = carName(s, s.selected?.carId);
        s.set(await g.api.storeCar(site.id));
        g.iface.toast(`${name} guardado na ${s.garageLabel(site.id)}`, 'ok');
      } else if (act === 'take') {
        const before = s.selected, car = s.profile.cars.find(c => c.id === carKey);
        await g.takeCar(carKey, site.id);
        this.manager.placeTaken(site, bay);
        const after = before && s.profile.cars.find(c => c.id === before.id);
        const where = !after ? '' : after.garage === site.id ? ` O ${carName(s, before.carId)} ficou guardado aqui.`
          : ` O ${carName(s, before.carId)} voltou para a ${s.garageLabel(after.garage)}.`;
        g.iface.toast(`Você pegou o ${carName(s, car?.carId)}.${where}`, 'ok');
        this.busy = false;
        this.close();
        return;
      }
    } catch (err) {
      $('garagem-error').textContent = err.message;
    }
    this.busy = false;
    if (this.open) this.#render();
  }
}
