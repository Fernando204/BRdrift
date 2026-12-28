import { $ } from '../utils/Helpers.js';
import { AIRCRAFT, AIRCRAFT_IDS, aircraftConfig } from '../aviation/aircraft.config.js';
import { AircraftStudio } from '../aviation/AircraftStudio.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');
const kmh = v => n(v * 3.6) + ' km/h';
export const aircraftPhoto = (id, color) => `<span class="aviao-foto" style="background-image:url(assets/ui/aircraft/${id}.webp);--cor:${color || 'transparent'}" role="img" aria-label=""></span>`;

/**
 * Loja de aviões: a lista de modelos de um lado, a ficha e a compra do outro e o avião escolhido girando no meio, em 3D
 * (AircraftStudio, desenhado no lugar do mundo). O avião comprado vai para um hangar do jogador com vaga.
 */
export class AircraftShopPanel {
  constructor(game, aviation) {
    this.game = game;
    this.aviation = aviation;
    this.open = false;
    this.studio = null;
    this.busy = false;
    this.model = AIRCRAFT_IDS[0];
    this.color = null;
    this.hangar = null;
    this.confirming = false;
    const el = this.el = $('hangar-loja');
    $('aviao-loja-close').addEventListener('click', () => this.close());
    el.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const d = b.dataset;
      if (d.model) this.select(d.model);
      else if (d.color) this.color = d.color, this.studio?.view?.setColor(d.color), this.render();
      else if (d.act === 'cabin') this.studio?.setCabin(!this.studio.cabin), this.render();
      else if (d.act === 'buy') this.confirming = true, this.render();
      else if (d.act === 'cancel') this.confirming = false, this.render();
      else if (d.act === 'confirm') this.#buy();
    });
    el.addEventListener('change', e => { if (e.target.name === 'aviao-hangar') this.hangar = e.target.value, this.render(); });
    // arrastar gira o avião; a roda aproxima
    const stage = $('aviao-palco');
    let id = -1, x = 0, y = 0;
    stage.addEventListener('pointerdown', e => { id = e.pointerId, x = e.clientX, y = e.clientY, stage.setPointerCapture(id); });
    stage.addEventListener('pointermove', e => { if (e.pointerId === id) this.studio?.orbit(e.clientX - x, e.clientY - y), x = e.clientX, y = e.clientY; });
    for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, e => { if (e.pointerId === id) id = -1; });
    stage.addEventListener('wheel', e => { e.preventDefault(); if (this.studio) this.studio.zoom = Math.max(0.55, Math.min(1.5, this.studio.zoom * (1 + e.deltaY * 0.001))); }, { passive: false });
    game.session.onChange(() => this.render());
  }

  show() {
    const g = this.game;
    if (this.open) return;
    this.open = true, this.confirming = false;
    this.studio = new AircraftStudio(g.environment.environmentMap ?? g.scene.environment, this.aviation.library);
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    this.el.hidden = false;
    document.body.classList.add('na-loja-de-avioes');
    $('aviao-loja-error').textContent = '';
    this.#say(g.session.loggedIn ? 'Atendente: "Bem-vindo ao hangar de vendas! Escolha um modelo que eu mostro ele por inteiro."'
      : 'Atendente: "Fique à vontade para olhar! Para comprar, entre na sua conta."');
    this.select(this.model);
    if (!this.aviation.catalog) this.#catalog();
  }

  async #catalog() {
    const v = this.aviation;
    try {
      if (this.game.session.loggedIn) await v.refresh();
      else v.catalog = await this.game.api.aviationCatalog();
    } catch (err) {
      $('aviao-loja-error').textContent = err.message;
    }
    this.render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    document.body.classList.remove('na-loja-de-avioes');
    this.studio.dispose(), this.studio = null;
    this.game.input.releaseAll();
  }

  update(dt) {
    if (!this.open) return;
    const L = $('aviao-lista').getBoundingClientRect(), R = $('aviao-ficha').getBoundingClientRect(), wide = R.left > L.right;
    this.studio.update(dt, wide ? { left: L.right, right: innerWidth - R.left, bottom: 40 } : { left: 0, right: 0, bottom: innerHeight - Math.min(L.top, R.top) });
  }

  async select(id) {
    this.model = id, this.confirming = false;
    const info = this.aviation.modelInfo(id);
    if (!this.color || !info?.colors.includes(this.color)) this.color = info?.colors[0] || AIRCRAFT_COLORS[id];
    this.render();
    try {
      await this.studio.show(id, this.color);
    } catch {
      $('aviao-loja-error').textContent = 'Não foi possível carregar este avião. Tente de novo.';
    }
    this.render();
  }

  render() {
    if (!this.open) return;
    const v = this.aviation, s = this.game.session, info = v.modelInfo(this.model), cfg = aircraftConfig(this.model);
    $('aviao-lista').innerHTML = AIRCRAFT_IDS.map(id => {
      const m = v.modelInfo(id);
      return `<button type="button" class="aviao-item${id === this.model ? ' on' : ''}" data-model="${id}" aria-pressed="${id === this.model}">${aircraftPhoto(id)}` +
        `<span class="muted small">${esc(m?.category || AIRCRAFT[id].category)}</span><b>${esc(m?.name || id)}</b>${m ? `<span class="coins">${n(m.price)}</span>` : ''}</button>`;
    }).join('');
    $('aviao-carregando').hidden = !this.studio?.loading;
    const bars = Object.entries({ Velocidade: cfg.bars.velocidade, Manobra: cfg.bars.manobra, Estabilidade: cfg.bars.estabilidade })
      .map(([k, x]) => `<div class="aviao-barra"><span>${k}</span><i><b style="width:${Math.round(x * 100)}%"></b></i></div>`).join('');
    const rows = [['Velocidade máxima', kmh(cfg.speeds.max)], ['Cruzeiro', kmh(cfg.speeds.cruise)], ['Decola a', kmh(cfg.speeds.rotate)], ['Pista para decolar', n(cfg.runway) + ' m'],
      ['Motor', cfg.specs.motor], ['Trem de pouso', cfg.specs.trem], ['Lugares', cfg.specs.lugares], ['Envergadura', String(cfg.span).replace('.', ',') + ' m']];
    $('aviao-ficha').innerHTML = `<span class="muted">${esc(info?.category || '')} · inspirado no ${esc(cfg.ref)}</span><h3>${esc(info?.name || '')}</h3><p>${esc(info?.about || '')}</p>${bars}` +
      `<dl>${rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>` +
      `<div class="aviao-cores" role="group" aria-label="Pintura">${(info?.colors || []).map((c, i) => `<button type="button" data-color="${c}" style="--c:${c}" aria-label="Pintura ${i + 1}" aria-pressed="${c === this.color}"></button>`).join('')}` +
      `<button type="button" class="btn" data-act="cabin">${this.studio?.cabin ? 'Ver por fora' : 'Ver a cabine'}</button></div><div class="aviao-compra">${this.#footer(info, s, v)}</div>`;
  }

  #footer(info, s, v) {
    if (!info) return '';
    const price = `<span>Preço <b class="coins">${n(info.price)}</b></span>`;
    if (!s.loggedIn) return `<div class="garagem-foot">${price}<span class="muted small">Entre na sua conta para comprar</span></div>`;
    const mine = v.data?.hangars || [], free = mine.filter(h => v.aircraftIn(h).length < v.capacity);
    if (!mine.length) return `<p class="aviao-nota">Você ainda não tem hangar. Compre um no pátio deste aeroporto (placa À VENDA): sem ele não há onde guardar o avião.</p><div class="garagem-foot">${price}<button class="btn-primary" disabled>Precisa de hangar</button></div>`;
    if (!free.length) return `<p class="aviao-nota">Seus hangares estão cheios (${v.capacity} aviões em cada). Compre outro hangar, nesta ou em outra cidade.</p><div class="garagem-foot">${price}<button class="btn-primary" disabled>Sem vaga</button></div>`;
    const missing = info.price - s.coins;
    if (!this.confirming || missing > 0) return `<div class="garagem-foot">${price}<button class="btn-primary" data-act="buy" ${missing > 0 ? 'disabled' : ''}>${missing > 0 ? `Faltam ${n(missing)} moedas` : 'Comprar'}</button></div>`;
    if (!free.includes(this.hangar)) this.hangar = free.find(h => v.hangarInfo(h)?.map === this.game.world.mapId) || free[0];
    return `<p class="aviao-nota">Entregar em qual hangar?</p><div class="loja-garagens">${mine.map(h => {
      const count = v.aircraftIn(h).length, full = count >= v.capacity;
      return `<label class="${full ? 'cheia' : ''}"><input type="radio" name="aviao-hangar" value="${h}" ${h === this.hangar ? 'checked' : ''} ${full ? 'disabled' : ''}><span>${esc(v.hangarLabel(h))}</span><small>${count}/${v.capacity}${full ? ' · cheio' : ''}</small></label>`;
    }).join('')}</div><div class="garagem-foot"><span class="coins" title="Preço">${n(info.price)}</span><button class="btn" data-act="cancel">Voltar</button><button class="btn-primary" data-act="confirm" ${this.busy ? 'disabled' : ''}>Confirmar</button></div>`;
  }

  async #buy() {
    const g = this.game, v = this.aviation, info = v.modelInfo(this.model);
    if (this.busy || !info || !this.hangar) return;
    this.busy = true;
    $('aviao-loja-error').textContent = '';
    this.render();
    try {
      const at = this.hangar;
      v.bought(await g.api.buyAircraft(this.model, this.color, at));
      this.confirming = false;
      g.iface.toast(`${info.name} comprado! Está no ${v.hangarLabel(at)}.`, 'gold');
      this.#say(`Atendente: "Parabéns! O ${info.name} já está no ${v.hangarLabel(at)}. Bons voos!"`);
    } catch (err) {
      $('aviao-loja-error').textContent = err.message;
      v.refresh().catch(() => {});
    }
    this.busy = false;
    this.render();
  }

  #say(text) { $('aviao-loja-fala').textContent = text; }
}

const AIRCRAFT_COLORS = { sabia: '#f2f1ec', carcara: '#c8151b', albatroz: '#f4f4f2' };
