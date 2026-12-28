import { carBadge } from './ClassBadge.js';
import { carPhoto } from './CarSheet.js';
import { $ } from '../utils/Helpers.js';
import { carName } from './GaragePanel.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');
const MAP_OF = id => id.split('-')[0];

/**
 * Painel da concessionária (aberto falando com o vendedor): os carros da vitrine de hoje, com raridade,
 * cor, o que os tunados têm e o preço; ao comprar, o jogador escolhe a garagem para onde o carro vai (só as
 * com vaga). Mostra quanto falta para a vitrine trocar (a cada dia do jogo).
 */
export class DealerPanel {
  constructor(game, manager) {
    this.game = game;
    this.manager = manager;
    this.open = false;
    this.choosing = null;        // vaga da vitrine sendo comprada (escolha da garagem)
    this.garage = null;
    this.busy = false;
    this.timerText = '';
    $('loja-close').addEventListener('click', () => this.close());
    $('concessionaria').addEventListener('click', e => {
      const b = e.target.closest('button[data-buy], button[data-act]');
      if (!b || b.disabled) return;
      if (b.dataset.buy !== undefined) return this.#choose(+b.dataset.buy);
      if (b.dataset.act === 'cancel') return this.#choose(null);
      if (b.dataset.act === 'confirm') this.#buy();
    });
    $('concessionaria').addEventListener('change', e => {
      if (e.target.name === 'loja-garagem') this.garage = e.target.value, this.render();
    });
    game.session.onChange(() => { if (this.open) this.render(); });
  }

  get session() { return this.game.session; }

  show() {
    const g = this.game;
    this.open = true;
    this.choosing = null;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    $('concessionaria').hidden = false;
    $('loja-error').textContent = '';
    if (!this.session.loggedIn) this.#say('Vendedor: "Abra sua conta para comprar: no modo offline os carros estão todos liberados no menu."');
    else this.#say('Vendedor: "Bem-vindo à DRIFT BR MOTORS! Os carros mudam todo dia, às 6 da manhã. Algum te interessou?"');
    this.render();
    if (this.session.loggedIn && this.manager.expired) this.manager.refresh().then(() => this.render()).catch(err => {
      $('loja-error').textContent = err.message;
    });
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.choosing = null;
    $('concessionaria').hidden = true;
    this.game.input.releaseAll();
  }

  /** Relógio da troca da vitrine (chamado a cada quadro pelo DealerManager). */
  tick() {
    if (!this.open) return;
    const st = this.manager.stock;
    let text = '';
    if (this.session.loggedIn && st) {
      const left = Math.max(0, st.endsAt - this.manager.serverNow), m = Math.floor(left / 60000), sec = Math.floor(left / 1000) % 60;
      text = `Novos carros em ${m}:${String(sec).padStart(2, '0')}`;
      if (left <= 0 && !this.manager.fetching) this.manager.refresh().then(() => { this.choosing = null; this.render(); this.#say('Vendedor: "Chegaram carros novos!"'); }).catch(() => {});
    }
    if (text !== this.timerText) this.timerText = text, $('loja-timer').textContent = text;
  }

  render() {
    const s = this.session, offers = this.manager.offers, st = this.manager.stock, online = s.loggedIn;
    const bought = new Set(online ? st?.bought || [] : []);
    if (online && !st) {
      $('loja-cars').innerHTML = '<p class="muted">Carregando a vitrine…</p>';
      $('loja-buy').hidden = true;
      return;
    }
    $('loja-cars').innerHTML = offers.map(o => {
      const sold = bought.has(o.slot), cls = ['oferta', o.rarity || 'comum', sold ? 'vendida' : '', this.choosing === o.slot ? 'escolhida' : ''].join(' ');
      const tags = (o.rarityName ? `<i class="rar ${o.rarity}">${esc(o.rarityName.toUpperCase())}</i>` : '') + (o.tuned ? '<i class="tun">TUNADO</i>' : '');
      const mods = o.tuned && o.mods?.length ? `<ul class="o-mods">${o.mods.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : '';
      const action = !online ? '<span class="muted small">só online</span>'
        : sold ? '<span class="tag-uso">COMPRADO</span>'
          : `<button class="btn-primary" data-buy="${o.slot}" ${this.busy || s.coins < o.price ? 'disabled' : ''}>${s.coins < o.price ? 'Sem moedas' : 'Comprar'}</button>`;
      return `<div class="${cls}">${carPhoto(o.carId, o.color)}<div class="o-top"><b>${esc(o.name || carName(s, o.carId))}</b>${carBadge(o.carId, o.look || {})}</div>` +
        `<div class="o-tags">${tags}</div>${mods}<div class="o-foot">${online ? `<span class="coins">${n(o.price)}</span>` : '<span></span>'}${action}</div></div>`;
    }).join('');
    this.#renderChooser();
  }

  #renderChooser() {
    const s = this.session, el = $('loja-buy'), o = this.manager.offers.find(x => x.slot === this.choosing);
    el.hidden = !o;
    if (!o) return;
    const cap = s.garageCapacity, mine = s.profile.garages, here = this.game.world.mapId;
    const free = mine.filter(g => s.carsIn(g).length < cap);
    if (!free.length) {
      el.innerHTML = `<p><b>Suas garagens estão cheias</b> (${mine.length} × ${cap} carros).</p>` +
        `<p class="muted small">Compre outra garagem por ${n(s.garagePrice)} moedas: são 3 em Salto de Pirapora, 3 na Enseada do Sol, 3 em Monte Aurora e 3 em Itaverá (placa À VENDA no pátio).</p>` +
        '<div class="garagem-foot"><span></span><button class="btn" data-act="cancel">Voltar</button></div>';
      return;
    }
    if (!free.includes(this.garage)) this.garage = free.find(g => MAP_OF(g) === here) || free[0];
    el.innerHTML = `<p>Comprar <b>${esc(o.name)}</b> por <b class="coins">${n(o.price)}</b>. Para qual garagem ele vai?</p>` +
      '<div class="loja-garagens">' + mine.map(g => {
        const count = s.carsIn(g).length, full = count >= cap;
        return `<label class="${full ? 'cheia' : ''}"><input type="radio" name="loja-garagem" value="${g}" ${g === this.garage ? 'checked' : ''} ${full ? 'disabled' : ''}>` +
          `<span>${esc(s.garageLabel(g))}</span><small>${count}/${cap}${full ? ' · cheia' : ''}</small></label>`;
      }).join('') + '</div>' +
      `<div class="garagem-foot"><span class="muted small">Saldo depois: ${n(s.coins - o.price)}</span><button class="btn" data-act="cancel">Cancelar</button>` +
      `<button class="btn-primary" data-act="confirm" ${this.busy ? 'disabled' : ''}>Confirmar compra</button></div>`;
  }

  #choose(slot) {
    this.choosing = slot;
    $('loja-error').textContent = '';
    if (slot !== null) {
      const o = this.manager.offers.find(x => x.slot === slot);
      this.#say(o?.rarity === 'raro' ? `Vendedor: "Esse ${o.name} é raridade, não aparece todo dia!"`
        : o?.tuned ? `Vendedor: "Esse ${o.name} já vem preparado, é só acelerar."` : `Vendedor: "Ótima escolha! Para onde eu mando o ${o?.name}?"`);
    }
    this.render();
  }

  async #buy() {
    const g = this.game, s = this.session, st = this.manager.stock, o = this.manager.offers.find(x => x.slot === this.choosing);
    if (!o || !st || this.busy || !this.garage) return;
    this.busy = true;
    $('loja-error').textContent = '';
    this.render();
    try {
      const r = await g.api.dealerBuy(st.cycle, o.slot, this.garage);
      s.set(r.profile);
      g.hud.setCoins?.(s.coins);
      st.bought = [...(st.bought || []), o.slot];
      g.iface.toast(`${o.name} comprado! Está na ${s.garageLabel(this.garage)}.`, 'gold');
      this.#say(`Vendedor: "Negócio fechado! O ${o.name} já está na ${s.garageLabel(this.garage)}. Volte sempre!"`);
      this.choosing = null;
    } catch (err) {
      $('loja-error').textContent = err.message;
      if (err.code === 'stock_changed') await this.manager.refresh().catch(() => {}), this.choosing = null;
    }
    this.busy = false;
    this.render();
  }

  #say(text) {
    $('loja-fala').textContent = text;
  }
}
