import { $ } from '../utils/Helpers.js';
import { aircraftConfig } from '../aviation/aircraft.config.js';
import { aircraftPhoto } from './AircraftShopPanel.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');

/** Hangar (aberto a pé junto dele): comprar ou, no próprio, ver as vagas e retirar um avião. Mesmo cartão das garagens. */
export class HangarPanel {
  constructor(game, aviation) {
    this.game = game;
    this.aviation = aviation;
    this.open = false;
    this.busy = false;
    this.hangar = null;
    $('hangar-close').addEventListener('click', () => this.close());
    $('hangar').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (!b || b.disabled) return;
      if (b.dataset.act === 'buy') this.#buy();
      else if (b.dataset.act === 'out') this.#takeOut(b.dataset.id);
      else if (b.dataset.act === 'recover') this.#recover();
    });
    game.session.onChange(() => this.render());
  }

  show(hangar) {
    const g = this.game;
    this.hangar = hangar, this.open = true;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    $('hangar').hidden = false;
    $('hangar-error').textContent = '';
    this.render();
    if (g.session.loggedIn && (!this.aviation.data || this.aviation.stale)) {
      this.aviation.refresh().then(() => { this.aviation.stale = false; }).catch(err => { $('hangar-error').textContent = err.message; });
    }
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('hangar').hidden = true;
    this.game.input.releaseAll();
  }

  render() {
    if (!this.open) return;
    const v = this.aviation, s = this.game.session, id = this.hangar.id, info = v.hangarInfo(id), body = $('hangar-body');
    $('hangar-title').textContent = `Hangar ${this.hangar.number}`;
    $('hangar-sub').textContent = v.airport?.layout.site.name || '';
    if (!s.loggedIn) return void (body.innerHTML = '<p class="muted">Entre na sua conta para comprar um hangar e guardar aviões.</p>');
    if (!v.data || !info) return void (body.innerHTML = '<p class="muted">Carregando…</p>');
    const others = v.data.hangars.filter(h => h !== id).map(h => `${esc(v.hangarLabel(h))} <b>${v.aircraftIn(h).length}/${v.capacity}</b>`).join(' · ');
    if (!v.ownsHangar(id)) {
      const missing = info.price - s.coins;
      body.innerHTML = `<p>Hangar com ${v.capacity} vagas para aviões, de qualquer porte. É preciso ter um para comprar aviões na loja do terminal.</p>` +
        `<p class="muted small">${others ? 'Seus hangares: ' + others : 'Você ainda não tem hangar.'}</p>` +
        `<div class="garagem-foot"><span>Preço <b class="coins">${n(info.price)}</b></span><button class="btn-primary" data-act="buy" ${missing > 0 || this.busy ? 'disabled' : ''}>${missing > 0 ? `Faltam ${n(missing)} moedas` : 'Comprar hangar'}</button></div>`;
      return;
    }
    const list = v.aircraftIn(id), out = v.data.aircraftOut;
    const bays = Array.from({ length: v.capacity }, (_, i) => {
      const a = list.find(x => x.bay === i);
      if (!a) return `<div class="vaga vazia"><span>Vaga ${i + 1} livre</span></div>`;
      const m = v.modelInfo(a.model), cfg = aircraftConfig(a.model), away = a.id === out;
      return `<div class="vaga">${aircraftPhoto(a.model, a.color)}<div><b>${esc(m?.name || a.model)}</b><span class="muted small"><i class="cor" style="--c:${esc(a.color)}"></i>${esc(m?.category || '')} · até ${n(cfg.speeds.max * 3.6)} km/h</span></div>` +
        (away ? '<span class="tag-uso">Fora</span>' : `<button class="btn-primary" data-act="out" data-id="${esc(a.id)}" ${this.busy || out ? 'disabled' : ''}>Retirar</button>`) + '</div>';
    }).join('');
    const lost = out && !v.plane ? '<button class="btn" data-act="recover">Trazer de volta o avião que está fora</button>' : '';
    body.innerHTML = `<div class="vagas">${bays}</div><p class="muted small">${out ? 'Um avião fica fora por vez: para guardar, pare com ele diante da porta.' : 'O avião retirado espera no pátio, diante da porta, com você a bordo.'}</p>` +
      (others ? `<p class="muted small">Outros hangares: ${others}</p>` : '') + (lost ? `<div class="garagem-foot"><span></span>${lost}</div>` : '');
  }

  async #run(job) {
    if (this.busy) return;
    this.busy = true;
    $('hangar-error').textContent = '';
    this.render();
    try { await job(); } catch (err) { $('hangar-error').textContent = err.message; }
    this.busy = false;
    this.render();
  }

  #buy() {
    const v = this.aviation, id = this.hangar.id;
    return this.#run(async () => {
      v.bought(await this.game.api.buyHangar(id));
      this.game.iface.toast(`${v.hangarLabel(id)} é seu!`, 'gold');
    });
  }

  #takeOut(aircraft) {
    return this.#run(async () => {
      const id = this.hangar.id;
      this.close();
      try { await this.aviation.takeOut(aircraft, id); } catch (err) { this.show(this.hangar); throw err; }
    });
  }

  #recover() {
    return this.#run(async () => this.aviation.setData(await this.game.api.recoverAircraft()));
  }
}
