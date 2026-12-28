import { $ } from '../utils/Helpers.js';
import { MotoStudio } from '../vehicles/MotoStudio.js';
import { MOTORCYCLE_IDS, vehicleConfig } from '../vehicles/registry.js';
import { carFigures, carPhoto } from './CarSheet.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');
const MAP_OF = id => id.split('-')[0];

/**
 * Loja de motos: a lista de modelos de um lado, a ficha e a compra do outro e a moto escolhida girando no meio, em 3D
 * (MotoStudio). A moto comprada vai para uma vaga de moto de uma garagem do jogador; quem cobra e confere é o servidor.
 */
export class MotoShopPanel {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.studio = null;
    this.busy = false;
    this.model = MOTORCYCLE_IDS[0];
    this.color = null;
    this.garage = null;
    this.confirming = false;
    const el = this.el = $('moto-loja');
    $('moto-loja-close').addEventListener('click', () => this.close());
    el.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const d = b.dataset;
      if (d.model) this.select(d.model);
      else if (d.color) this.color = d.color, this.studio?.setColor(d.color), this.render();
      else if (d.act === 'buy') this.confirming = true, this.render();
      else if (d.act === 'cancel') this.confirming = false, this.render();
      else if (d.act === 'confirm') this.#buy();
    });
    el.addEventListener('change', e => { if (e.target.name === 'moto-garagem') this.garage = e.target.value, this.render(); });
    // arrastar gira a moto; a roda aproxima
    const stage = $('moto-palco');
    let id = -1, x = 0, y = 0;
    stage.addEventListener('pointerdown', e => { id = e.pointerId, x = e.clientX, y = e.clientY, stage.setPointerCapture(id); });
    stage.addEventListener('pointermove', e => { if (e.pointerId === id) this.studio?.orbit(e.clientX - x, e.clientY - y), x = e.clientX, y = e.clientY; });
    for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, e => { if (e.pointerId === id) id = -1; });
    stage.addEventListener('wheel', e => { e.preventDefault(); if (this.studio) this.studio.zoom = Math.max(0.6, Math.min(1.5, this.studio.zoom * (1 + e.deltaY * 0.001))); }, { passive: false });
    game.session.onChange(() => this.render());
  }

  get session() { return this.game.session; }

  /** @param model moto já escolhida (a que o jogador estava olhando) */
  show(model) {
    const g = this.game;
    if (this.open) return;
    this.open = true, this.confirming = false;
    this.studio = new MotoStudio(g.environment.environmentMap ?? g.scene.environment, g.vehicles);
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    this.el.hidden = false;
    document.body.classList.add('na-loja-de-motos');
    $('moto-loja-error').textContent = '';
    this.#say(this.session.loggedIn ? 'Vendedor: "E aí! Escolhe uma que eu te mostro de todos os lados."' : 'Vendedor: "Pode olhar à vontade! Para comprar, entre na sua conta."');
    this.select(model || this.model);
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    document.body.classList.remove('na-loja-de-motos');
    this.studio.dispose(), this.studio = null;
    this.game.input.releaseAll();
  }

  update(dt) {
    if (!this.open) return;
    const a = $('moto-lista').getBoundingClientRect(), b = $('moto-ficha').getBoundingClientRect(), wide = b.left > a.right;
    this.studio.update(dt, wide ? { left: a.right, right: innerWidth - b.left, bottom: 40 } : { left: 0, right: 0, bottom: innerHeight - Math.min(a.top, b.top) });
  }

  async select(id) {
    this.model = id, this.confirming = false;
    const colors = vehicleConfig(id).colors;
    if (!colors?.includes(this.color)) this.color = colors?.[0] || null;
    this.render();
    try {
      await this.studio.show(id, this.color);
    } catch {
      $('moto-loja-error').textContent = 'Não foi possível carregar esta moto. Tente de novo.';
    }
    this.render();
  }

  render() {
    if (!this.open) return;
    const s = this.session, cfg = vehicleConfig(this.model), info = s.motoInfo(this.model), f = carFigures(this.model), ref = cfg.engine.ref;
    $('moto-lista').innerHTML = MOTORCYCLE_IDS.map(id => {
      const c = vehicleConfig(id), price = s.motoInfo(id)?.price, on = id === this.model;
      return `<button type="button" class="aviao-item${on ? ' on' : ''}" data-model="${id}" aria-pressed="${on}">${carPhoto(id, (on && this.color) || c.colors[0])}` +
        `<span class="muted small">${esc(c.category)}</span><b>${esc(c.short || c.name)}</b>${price ? `<span class="coins">${n(price)}</span>` : ''}</button>`;
    }).join('');
    $('moto-carregando').hidden = !this.studio?.loading;
    const bars = [['Velocidade', ref.topSpeed / 300], ['Potência', f.cv / f.top.cv], ['Leveza', 1.15 - f.mass / 380], ['Economia', cfg.fuel.cityKmL / 42]]
      .map(([k, x]) => `<div class="aviao-barra"><span>${k}</span><i><b style="width:${Math.round(Math.max(0.04, Math.min(1, x)) * 100)}%"></b></i></div>`).join('');
    const rows = [['Motor', cfg.engine.name], ['Potência', n(f.cv) + ' cv'], ['Torque', n(f.torque) + ' N·m'], ['Velocidade máxima', n(ref.topSpeed) + ' km/h'],
      ...(ref.zeroTo100 ? [['0 a 100 km/h', String(ref.zeroTo100).replace('.', ',') + ' s']] : []), ['Peso', n(f.mass) + ' kg'], ['Freios', cfg.brakes.text], ['Tanque', cfg.fuel.tankLiters + ' litros'], ['Consumo na cidade', cfg.fuel.cityKmL + ' km/l']];
    const colors = cfg.colors.map((c, i) => `<button type="button" data-color="${c}" style="--c:${c}" aria-label="Cor ${i + 1}" aria-pressed="${c === this.color}"></button>`).join('');
    $('moto-ficha').innerHTML = `<span class="muted">${esc(cfg.category)}</span><h3>${esc(cfg.name)}</h3><p>${esc(cfg.about)}</p>${bars}` +
      `<dl>${rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>` +
      `<div class="aviao-cores" role="group" aria-label="Cor">${colors}</div><div class="aviao-compra">${this.#footer(info, s)}</div>`;
  }

  #footer(info, s) {
    if (!s.loggedIn) return '<div class="garagem-foot"><span class="muted small">As motos são da conta: entre nela para comprar</span></div>';
    if (!info) return '';
    const price = `<span>Preço <b class="coins">${n(info.price)}</b></span>`, cap = s.motoCapacity, mine = s.profile.garages;
    const free = mine.filter(g => s.motosIn(g).length < cap), missing = info.price - s.coins, has = s.ownedCount(this.model);
    if (!free.length) return `<p class="aviao-nota">As ${cap} vagas de moto das suas garagens estão ocupadas. Compre outra garagem (placa À VENDA no pátio).</p><div class="garagem-foot">${price}<button class="btn-primary" disabled>Sem vaga</button></div>`;
    if (!this.confirming || missing > 0) return `${has ? `<p class="aviao-nota">Você já tem ${has === 1 ? 'uma destas' : has + ' destas'}.</p>` : ''}<div class="garagem-foot">${price}<button class="btn-primary" data-act="buy" ${missing > 0 ? 'disabled' : ''}>${missing > 0 ? `Faltam ${n(missing)} moedas` : 'Comprar'}</button></div>`;
    if (!free.includes(this.garage)) this.garage = free.find(g => MAP_OF(g) === this.game.world.mapId) || free[0];
    return `<p class="aviao-nota">Guardar em qual garagem?</p><div class="loja-garagens">${mine.map(g => {
      const count = s.motosIn(g).length, full = count >= cap;
      return `<label class="${full ? 'cheia' : ''}"><input type="radio" name="moto-garagem" value="${g}" ${g === this.garage ? 'checked' : ''} ${full ? 'disabled' : ''}><span>${esc(s.garageLabel(g))}</span><small>${count}/${cap} motos${full ? ' · cheia' : ''}</small></label>`;
    }).join('')}</div><div class="garagem-foot"><span class="muted small">Saldo depois: ${n(s.coins - info.price)}</span><button class="btn" data-act="cancel">Voltar</button><button class="btn-primary" data-act="confirm" ${this.busy ? 'disabled' : ''}>Confirmar</button></div>`;
  }

  async #buy() {
    const g = this.game, s = this.session, id = this.model, name = vehicleConfig(id).name, at = this.garage;
    if (this.busy || !at) return;
    this.busy = true;
    $('moto-loja-error').textContent = '';
    this.render();
    try {
      const r = await g.api.buyMotorcycle(id, this.color, at, s.ownedCount(id));
      this.confirming = false;
      s.set(r.profile);
      g.hud.setCoins?.(s.coins);
      g.iface.toast(`${name} comprada! Está na ${s.garageLabel(at)}.`, 'gold');
      this.#say(`Vendedor: "Fechado! Sua ${name} já está na ${s.garageLabel(at)}. Boa estrada!"`);
    } catch (err) {
      $('moto-loja-error').textContent = err.message;
      // a conta pode ter mudado (compra que chegou sem resposta, outra janela): mostra como ela está
      await g.api.me().then(p => s.set(p)).catch(() => {});
      this.confirming = false;
    }
    this.busy = false;
    this.render();
  }

  #say(text) { $('moto-loja-fala').textContent = text; }
}
