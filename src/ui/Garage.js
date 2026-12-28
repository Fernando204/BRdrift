import { $ } from '../utils/Helpers.js';
import { isMotorcycle, vehicleConfig } from '../vehicles/registry.js';
import { DEFAULT_NEON_COLOR, NEON_PALETTE } from '../vehicles/Neon.js';
import { normalizeFairyLights } from '../vehicles/FairyLights.js';
import { FairyLightsPicker, fairyLightsName } from './FairyLightsPicker.js';
import { colorName, FINISHES, hexOf, swatchOf, typeOf, withType } from '../vehicles/Finishes.js';
import { renderPaintTypes } from './PaintTypes.js';
import { ORIGINAL, rimSizes, tireSize, wheelSetup } from '../vehicles/WheelSize.js';

const PALETTE = ['#e9e9e6', '#151618', '#a7abae', '#6b6e72', '#b01522', '#f28c28', '#f2b705', '#2e8b57', '#1f4fb5', '#5b2a86', '#00a3a3', '#ff4fa3', ...FINISHES.map(f => f.hex)];
/** Body-kit com mais peças que isto ganha títulos por parte do carro (grupo da peça no catálogo). */
const KIT_SECTIONS_FROM = 8;
const KIT_SECTIONS = { para_choque_dianteiro: 'Para-choque dianteiro', splitter: 'Splitter dianteiro', canards: 'Canards', saias: 'Saias laterais', para_choque_traseiro: 'Para-choque traseiro',
  difusor: 'Difusor traseiro', aerofolio: 'Aerofólio', alargadores: 'Alargadores de para-lama', capo: 'Capô', persiana: 'Persiana', defletor: 'Defletor do vidro traseiro', tomadas_vidro: 'Vidro lateral',
  santo_antonio: 'Santo antônio', capota: 'Capota' };
const NO_WHEELS = Object.freeze({ front: { id: null, rim: null, color: null, tire: null }, rear: { id: null, rim: null, color: null, tire: null } });
const sameWheels = (a, b) => ['front', 'rear'].every(axle => ['id', 'rim', 'color', 'tire'].every(key => a[axle][key] === b[axle][key]));

/**
 * Personalização da oficina (painel da Auto Mecânica Pirapora, dentro do jogo): escolhe uma cor e clica
 * nas peças (ou pinta o carro inteiro com desconto), instala ou tira peças do body-kit, troca as rodas,
 * ajusta a altura e paga. Tudo aparece na hora no próprio carro do jogador, em cima do elevador;
 * "Desfazer" ou sair sem confirmar volta ao que foi pago. Quem abre e fecha é o WorkshopManager.
 */
export class Garage {
  constructor(game, iface) {
    this.game = game;
    this.iface = iface;
    this.color = PALETTE[4];
    this.paintType = 'normal';  // tipo de pintura que vai com a cor (PAINT_TYPES)
    this.pending = {};          // peça -> cor escolhida (ainda não paga)
    this.full = false;
    this.lowering = 0;
    this.kit = [];              // peças do body-kit que ficarão instaladas (prévia)
    this.wheels = NO_WHEELS;    // modelo e aro escolhidos para cada eixo (wheelSetup)
    this.axle = 'both';         // eixo que a lista de rodas e os aros mudam: both, front ou rear
    this.neonEnabled = false;
    this.neonColor = DEFAULT_NEON_COLOR;
    this.fairyLights = null;    // pisca-pisca ("cores:efeito" ou null)

    const palette = $('garage-palette');
    for (const c of PALETTE) {
      const b = document.createElement('button');
      b.style.background = swatchOf(c);
      b.dataset.color = c;
      b.title = colorName(c);
      b.type = 'button';
      palette.appendChild(b);
    }
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.title = 'Outra cor';
    custom.setAttribute('aria-label', 'Escolher outra cor');
    palette.appendChild(custom);
    palette.addEventListener('click', e => {
      const b = e.target.closest('button[data-color]');
      if (b) this.#pickColor(b.dataset.color);
    });
    custom.addEventListener('input', () => this.#pickColor(custom.value));
    $('garage-paint-type').addEventListener('click', e => {
      const b = e.target.closest('button[data-type]');
      if (!b) return;
      this.paintType = b.dataset.type;
      if (this.full || this.moto) this.#preview();
      this.#renderPalette();
    });
    $('garage-type-only').addEventListener('click', () => this.#applyTypeOnly());

    const wheelPalette = $('garage-wheel-palette');
    wheelPalette.innerHTML = '<button type="button" class="stock" data-color="" title="Cor do modelo" aria-label="Cor do modelo">↺</button>' + PALETTE.map(c =>
      `<button type="button" data-color="${c}" title="${colorName(c)}" aria-label="Rodas: ${colorName(c)}" style="background:${swatchOf(c)}"></button>`).join('') +
      '<input type="color" title="Outra cor" aria-label="Escolher outra cor para as rodas">';
    wheelPalette.addEventListener('click', e => {
      const b = e.target.closest('button[data-color]');
      if (b) this.#setWheel('color', b.dataset.color || null);
    });
    wheelPalette.querySelector('input').addEventListener('input', e => this.#setWheel('color', e.target.value));

    const neonPalette = $('garage-neon-palette');
    for (const color of NEON_PALETTE) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.neon = color;
      button.title = color;
      button.setAttribute('aria-label', `Neon ${color}`);
      button.style.background = color;
      neonPalette.appendChild(button);
    }

    $('garage-parts').addEventListener('click', e => {
      const b = e.target.closest('.part');
      if (!b) return;
      const id = b.dataset.part;
      if (this.pending[id]?.toLowerCase() === this.paint.toLowerCase()) delete this.pending[id];   // clicar de novo desfaz
      else this.pending[id] = this.paint;
      this.full = false;
      this.#preview();
    });
    $('full-paint').addEventListener('change', e => {
      this.full = e.target.checked;
      this.#preview();
    });
    $('garage-kit').addEventListener('click', e => {
      const b = e.target.closest('[data-kit]');
      if (b) this.#toggleKit(b.dataset.kit);
    });
    $('garage-wheels').addEventListener('click', e => {
      const b = e.target.closest('[data-wheel]');
      if (!b) return;
      this.#setWheel('id', b.dataset.wheel || null);
    });
    $('garage-rims').addEventListener('click', e => {
      const b = e.target.closest('[data-rim]');
      if (b) this.#setWheel('rim', +b.dataset.rim || null);
    });
    $('garage-tires').addEventListener('click', e => {
      const b = e.target.closest('[data-tire]');
      if (b) this.#setWheel('tire', b.dataset.tire || null);
    });
    $('garage-axles').addEventListener('click', e => {
      const b = e.target.closest('[data-axle]');
      if (!b) return;
      this.axle = b.dataset.axle;
      this.render();
    });
    $('garage-kit-original').addEventListener('click', () => {
      this.kit = [];
      this.#preview();
    });
    $('garage-height').addEventListener('input', e => {
      this.lowering = +e.target.value / 100;
      this.#preview();
    });
    $('garage-neon-enabled').addEventListener('change', e => {
      this.neonEnabled = e.target.checked;
      this.#preview();
    });
    $('garage-neon-color').addEventListener('input', e => {
      this.neonColor = e.target.value;
      this.#renderNeon();
      this.#preview();
    });
    for (const button of $('garage-neon-palette').querySelectorAll('button[data-neon]')) {
      button.addEventListener('click', () => {
        this.neonColor = button.dataset.neon;
        this.#renderNeon();
        this.#preview();
      });
    }
    this.fairy = new FairyLightsPicker($('garage-fairy'), style => {
      this.fairyLights = style;
      this.#preview();
    });
    $('garage-undo').addEventListener('click', () => this.reset());
    $('garage-confirm').addEventListener('click', () => this.#confirm());
  }

  get session() { return this.game.session; }
  /** Modelo do carro em uso (catálogo, peças, preços). */
  get carId() { return this.game.vehicleId; }
  /** O carro em uso na conta (pelo id: pode haver dois do mesmo modelo). */
  get look() { return this.session.look(this.game.carKey); }

  /** Moto: uma peça só (Pintura), que acompanha a cor escolhida; nada de kit, rodas, altura, neon ou pisca-pisca. */
  get moto() { return isMotorcycle(this.carId); }

  /** Cor escolhida com o tipo de pintura. */
  get paint() { return withType(this.color, this.paintType); }

  /** Abre a oficina para o carro ativo, sem alterações pendentes. */
  open() {
    this.pending = {};
    this.full = false;
    this.paintType = typeOf(this.#bodyColor()).id;
    if (this.moto) this.color = hexOf(this.#bodyColor());
    this.lowering = this.look.lowering || 0;
    this.kit = [...(this.look.kit || [])];
    this.wheels = this.#paidWheels();
    this.neonEnabled = !!this.look.neonEnabled;
    this.neonColor = /^#[\da-f]{6}$/i.test(this.look.neonColor || '') ? this.look.neonColor : DEFAULT_NEON_COLOR;
    this.fairyLights = normalizeFairyLights(this.look.fairyLights);
    this.render();
  }

  /** Volta o carro para a aparência paga (ao desfazer ou sair da oficina). */
  reset() {
    this.open();
    this.game.vehicle?.applyLook(this.look);
  }

  #pickColor(hex) {
    this.color = hex;
    if (this.full || this.moto) this.#preview();
    this.#renderPalette();
  }

  #bodyColor() {
    const parts = this.session.carInfo(this.carId)?.parts || [], body = parts.find(p => p.id === 'Carroceria') || parts[0];
    return body ? this.session.colorOf(this.carId, body.id, this.look.colors) : '';
  }

  /** Peças que se pintam agora: as do carro (menos as originais trocadas pelo kit) e as do body-kit instaladas. */
  #paintable(car) {
    const replaced = this.#replacedBy(this.kit);
    return [...car.parts.filter(p => !replaced.has(p.id)), ...(car.bodyKit || []).filter(k => k.paintFrom && this.kit.includes(k.id))];
  }

  /** Aplica só o tipo de pintura, cada peça com a cor que tem; carro de uma cor só vira pintura completa (com desconto). */
  #applyTypeOnly() {
    const car = this.session.carInfo(this.carId);
    if (!car) return;
    const now = { ...this.look.colors, ...this.#wanted() };
    const next = this.#paintable(car).map(p => [p.id, withType(this.session.colorOf(this.carId, p.id, now), this.paintType)]);
    const paid = next.filter(([id, paint]) => paint.toLowerCase() !== this.session.colorOf(this.carId, id, this.look.colors).toLowerCase());
    this.full = paid.length === next.length && new Set(next.map(([, paint]) => paint.toLowerCase())).size === 1;
    if (this.full) this.color = next[0][1].split(':')[0], this.pending = {};
    else this.pending = Object.fromEntries(paid);
    this.#preview();
  }

  /** Cores finais das peças (pagas + pendentes) para a prévia e o carrinho. */
  #wanted() {
    const car = this.session.carInfo(this.carId);
    if (!car) return {};
    if (this.moto) return this.paint.toLowerCase() === this.#bodyColor().toLowerCase() ? {} : { Pintura: this.paint };
    if (this.full) return Object.fromEntries([...car.parts.map(p => p.id), ...this.kit].map(id => [id, this.paint]));
    return this.pending;
  }

  #preview() {
    const look = this.look;
    this.game.vehicle?.applyLook({
      skin: Object.keys(this.#wanted()).length ? null : look.skin,      // pintar tira a skin da trilha (ela fica no inventário)
      colors: { ...look.colors, ...this.#wanted() },
      lowering: this.lowering,
      kit: this.kit,
      ...this.#wheelLook(),
      neonEnabled: this.neonEnabled,
      neonColor: this.neonColor,
      fairyLights: this.fairyLights,
    });
    this.render();
  }

  /**
   * Instala ou tira uma peça do body-kit (na ordem do catálogo). Peças do mesmo grupo (os aerofólios, por
   * exemplo) são alternativas: instalar uma tira a outra. O par de saias tem dois grupos, um por lado.
   */
  #toggleKit(id) {
    const car = this.session.carInfo(this.carId);
    const on = new Set(this.kit);
    if (on.has(id)) {
      on.delete(id);
      delete this.pending[id];   // a peça saiu: não pinta
    } else {
      on.add(id);
      for (const part of this.#replacedBy([id])) delete this.pending[part];   // a peça original some: não pinta
      const groups = k => k?.group?.split(' ') || [], mine = groups(car?.bodyKit?.find(k => k.id === id));
      for (const other of car?.bodyKit || []) {
        if (other.id !== id && groups(other).some(g => mine.includes(g)) && on.delete(other.id)) delete this.pending[other.id];   // a outra opção sai
      }
    }
    this.kit = (car?.bodyKit || []).map(k => k.id).filter(k => on.has(k));
    this.#preview();
  }

  /** Peças pintáveis originais que somem com as peças do kit indicadas. */
  #replacedBy(kit) {
    const defs = vehicleConfig(this.carId)?.bodyKit || {};
    return new Set(kit.flatMap(id => defs[id]?.replaces || []));
  }

  #paidWheels() {
    return wheelSetup(vehicleConfig(this.carId), this.look);
  }

  /** Escolhas de roda como a conta as guarda (null na traseira: igual à dianteira). */
  #wheelLook() {
    const { front, rear } = this.wheels;
    return { wheels: front.id, wheelsRear: rear.id === front.id ? null : rear.id || ORIGINAL, rimFront: front.rim, rimRear: rear.rim,
      wheelColor: front.color, wheelColorRear: rear.color === front.color ? null : rear.color || ORIGINAL,
      tireLook: front.tire, tireLookRear: rear.tire === front.tire ? null : rear.tire || ORIGINAL };
  }

  /** Muda o modelo ('id'), o aro ('rim'), a cor ('color') ou o pneu ('tire') do eixo selecionado (ou dos dois). */
  #setWheel(key, value) {
    const next = axle => (this.axle === 'both' || this.axle === axle ? { ...this.wheels[axle], [key]: value } : this.wheels[axle]);
    this.wheels = { front: next('front'), rear: next('rear') };
    this.#preview();
  }

  #wheelsChanged() {
    return !sameWheels(this.wheels, this.#paidWheels());
  }

  #neonChanged() {
    return !!this.look.neonEnabled !== this.neonEnabled ||
      (this.look.neonColor || DEFAULT_NEON_COLOR).toLowerCase() !== this.neonColor.toLowerCase();
  }

  #fairyChanged() {
    return normalizeFairyLights(this.look.fairyLights) !== this.fairyLights;
  }

  #kitChanged() {
    const now = this.look.kit || [];
    return now.length !== this.kit.length || this.kit.some(id => !now.includes(id));
  }

  #costs() {
    const s = this.session, look = this.look;
    const paint = s.paintCost(this.carId, look.colors, this.full ? {} : this.moto ? this.#wanted() : this.pending, this.full ? this.paint : null, this.kit);
    const height = s.suspensionCost(this.carId, look.lowering || 0, this.lowering);
    const kit = s.kitCost(this.carId, look.kitOwned || [], this.kit);
    const wheels = s.wheelItems(look, this.wheels).reduce((sum, [, price]) => sum + price, 0);
    return { paint, height, kit, wheels, total: paint + height + kit + wheels };
  }

  #renderPalette() {
    for (const b of $('garage-palette').querySelectorAll('button')) b.classList.toggle('on', b.dataset.color.toLowerCase() === this.color.toLowerCase());
    renderPaintTypes($('garage-paint-type'), this.paintType, this.color);
  }

  #renderNeon() {
    $('garage-neon-enabled').checked = this.neonEnabled;
    $('garage-neon-color').value = this.neonColor;
    for (const b of $('garage-neon-palette').querySelectorAll('button[data-neon]')) {
      b.classList.toggle('on', b.dataset.neon.toLowerCase() === this.neonColor.toLowerCase());
    }
  }

  render() {
    const s = this.session, car = s.carInfo(this.carId), cfg = vehicleConfig(this.carId);
    if (!car || !s.profile) return;
    const look = this.look, price = s.catalog.paintPartPrice, moto = this.moto;
    $('garage-type-only').hidden = $('garage-pecas').hidden = $('garage-efeitos').hidden = moto;
    $('garage-moto-paint').hidden = !moto;
    $('moto-paint-price').textContent = price;
    $('part-price').textContent = price;
    $('cm-price').textContent = s.catalog.suspensionPricePerCm;
    $('paint-note').textContent = this.full ? 'carro inteiro' : '';
    $('full-paint').checked = this.full;
    this.#renderPalette();
    this.#renderNeon();
    this.fairy.render(this.fairyLights);
    const wanted = this.#wanted(), paintable = this.#paintable(car);
    const preview = { ...look.colors, ...wanted };   // peça do kit sem cor própria acompanha a de origem
    $('garage-parts').innerHTML = paintable.map(p => {
      const current = s.colorOf(this.carId, p.id, look.colors);
      const next = wanted[p.id];
      const changed = next && next.toLowerCase() !== current.toLowerCase(), shown = s.colorOf(this.carId, p.id, preview);
      return `<button type="button" class="part${changed ? ' changed' : ''}" data-part="${p.id}">` +
        `<span class="dot" style="background:${swatchOf(shown)}"></span><span class="pname">${p.name}${typeOf(shown).surface ? `<br><span class="muted small">${typeOf(shown).name}</span>` : ''}</span>` +
        (changed && !this.full ? `<span class="pcost">${price}</span>` : '') + '</button>';
    }).join('');

    this.#renderKit(car, look);
    if (!moto) this.#renderWheels(look);

    const maxCm = car.maxDropCm, cm = Math.round(this.lowering * maxCm);
    $('garage-height').value = Math.round(this.lowering * 100);
    $('garage-height-value').value = cm ? `−${cm} cm` : 'Original';
    $('garage-height').title = `Até −${maxCm} cm`;

    const { paint, height, total } = this.#costs(), lines = [];
    if (paint) lines.push([this.full ? 'Pintura completa (−10%)' : moto ? 'Pintura da moto' : `Pintura (${Object.keys(this.pending).length} peça(s))`, paint]);
    lines.push(...this.#kitLines(car, look));
    if (this.#wheelsChanged()) lines.push(...this.#wheelLines(look));
    if (height) lines.push([`Suspensão (${cm ? '−' + cm + ' cm' : 'original'})`, height]);
    if (this.#neonChanged()) lines.push([`Neon: ${this.neonEnabled ? this.neonColor : 'desativado'}`, 0]);
    if (this.#fairyChanged()) lines.push([`Pisca-pisca: ${fairyLightsName(this.fairyLights)}`, 0]);
    $('cart-lines').innerHTML = lines.map(([t, v]) => `<div><span>${t}</span><span>${v}</span></div>`).join('') || '<div><span>Nenhuma alteração</span></div>';
    $('garage-total').textContent = total;
    const changed = paint || height || this.#heightChanged() || this.#kitChanged() || this.#wheelsChanged() || this.#neonChanged() || this.#fairyChanged();
    $('garage-confirm').disabled = !changed || total > s.coins;
    $('garage-error').textContent = total > s.coins ? `Faltam ${total - s.coins} moedas.` : '';
    $('workshop-car').textContent = cfg?.name || '';
  }

  /** Lista do body-kit: instalada ou original (na prévia) e o preço, ou "comprada" se já foi paga. */
  #renderKit(car, look) {
    const kit = car.bodyKit || [], owned = look.kitOwned || [], paid = look.kit || [];
    $('garage-kit-section').hidden = !kit.length;
    $('garage-kit-empty').hidden = !!kit.length;
    if (!kit.length) return;
    let section = null;
    // na oficina com títulos, a ordem é a dos títulos (cada parte do carro aparece uma vez só)
    const names = Object.keys(KIT_SECTIONS), order = k => names.indexOf(k.group?.split(' ')[0]);
    const sections = kit.length > KIT_SECTIONS_FROM && kit.every(k => order(k) >= 0);
    const shown = sections ? [...kit].sort((a, b) => order(a) - order(b)) : kit;
    $('garage-kit').innerHTML = shown.map(k => {
      // muitas peças: um título por parte do carro (o primeiro grupo da peça)
      const title = sections ? KIT_SECTIONS[k.group.split(' ')[0]] : null;
      const heading = title && title !== section ? `<p class="kit-section">${section = title}</p>` : '';
      const on = this.kit.includes(k.id), changed = on !== paid.includes(k.id);
      const status = owned.includes(k.id) ? '<span class="powned">comprada</span>' : `<span class="pcost">${k.price}</span>`;
      return heading + `<button type="button" class="part${on ? ' on' : ''}${changed ? ' changed' : ''}" data-kit="${k.id}" aria-pressed="${on}">` +
        `<span class="kbox"></span><span class="pname">${k.name}<br><span class="muted small">${on ? 'Instalada' : 'Original'}</span></span>${status}</button>`;
    }).join('');
    $('garage-kit-original').disabled = !this.kit.length;
  }

  /** Rodas: "Original" e as que podem ir no carro, com o preço ou "comprada". */
  #renderWheels(look) {
    const list = this.session.wheelsFor(this.carId), owned = look.wheelsOwned || [], paid = this.#paidWheels(), cfg = vehicleConfig(this.carId);
    const axles = this.axle === 'both' ? ['front', 'rear'] : [this.axle], name = id => list.find(w => w.id === id)?.name || 'Original';
    const has = (setup, key, value) => axles.every(a => setup[a][key] === value);
    // eixos: o que está em cada um, com a medida do pneu
    const size = axle => { const t = tireSize(cfg, this.wheels[axle].rim); return t.label ? ` · ${t.label}` : ''; };
    for (const b of $('garage-axles').querySelectorAll('[data-axle]')) {
      const on = b.dataset.axle === this.axle, a = b.dataset.axle;
      b.classList.toggle('on', on), b.setAttribute('aria-pressed', on);
      if (a !== 'both') b.querySelector('small').textContent = name(this.wheels[a].id) + size(a);
    }
    // aros: só os que cabem no carro
    const rims = rimSizes(cfg), price = this.session.catalog?.rimPrice ?? 0;
    $('garage-rims-section').hidden = !rims.length;
    $('garage-rims').innerHTML = [null, ...rims].map(rim => {
      const on = has(this.wheels, 'rim', rim), t = tireSize(cfg, rim), grow = (t.ratio - 1) * 100;
      const cost = !rim ? '' : look.rimsOwned?.includes(rim) ? '<span class="powned">comprado</span>' : `<span class="pcost">${price}</span>`;
      const about = rim ? `${t.label} · ${Math.abs(grow) < 0.05 ? 'raio de fábrica' : `raio ${grow > 0 ? '+' : '−'}${Math.abs(grow).toFixed(1).replace('.', ',')}%`}` : 'diâmetro de fábrica';
      return `<button type="button" class="part${on ? ' on' : ''}${on && !has(paid, 'rim', rim) ? ' changed' : ''}" data-rim="${rim || ''}" aria-pressed="${on}">` +
        `<span class="kbox radio"></span><span class="pname">${rim ? 'Aro ' + rim : 'Padrão'}<br><span class="muted small">${about}</span></span>${cost}</button>`;
    }).join('');
    // modelo de pneu (só o desenho)
    const tires = this.session.tiresFor(this.carId);
    $('garage-tires-section').hidden = !tires.length;
    $('garage-tires').innerHTML = [{ id: null, name: 'Original', about: 'o pneu que vem com a roda' }, ...tires].map(t => {
      const on = has(this.wheels, 'tire', t.id), changed = on && !has(paid, 'tire', t.id);
      const cost = !t.id ? '' : look.tireLooksOwned?.includes(t.id) ? '<span class="powned">comprado</span>' : `<span class="pcost">${t.price}</span>`;
      return `<button type="button" class="part${on ? ' on' : ''}${changed ? ' changed' : ''}" data-tire="${t.id || ''}" aria-pressed="${on}">` +
        `<span class="kbox radio"></span><span class="pname">${t.name}<br><span class="muted small">${t.about}</span></span>${cost}</button>`;
    }).join('');
    // cor do aro
    $('wheel-paint-price').textContent = this.session.catalog?.paintPartPrice ?? 0;
    for (const b of $('garage-wheel-palette').querySelectorAll('button')) b.classList.toggle('on', has(this.wheels, 'color', b.dataset.color || null));
    $('garage-wheels-section').hidden = !list.length;
    const item = (id, name, status) => {
      const on = has(this.wheels, 'id', id), changed = on && !has(paid, 'id', id);
      return `<button type="button" class="part${on ? ' on' : ''}${changed ? ' changed' : ''}" data-wheel="${id || ''}" aria-pressed="${on}">` +
        `<span class="kbox radio"></span><span class="pname">${name}</span>${status}</button>`;
    };
    $('garage-wheels').innerHTML = item(null, 'Original', '') + list.map(w =>
      item(w.id, w.name, owned.includes(w.id) ? '<span class="powned">comprada</span>' : `<span class="pcost">${w.price}</span>`)).join('');
  }

  /** Linhas do carrinho: o que falta comprar, ou a troca de graça entre rodas e aros que já são do carro. */
  #wheelLines(look) {
    const items = this.session.wheelItems(look, this.wheels);
    if (items.length) return items;
    const { front, rear } = this.wheels, stock = [front, rear].every(a => !a.id && !a.rim && !a.color && !a.tire);
    return [[stock ? 'Rodas: voltar às originais' : 'Rodas: montar o que já foi pago', 0]];
  }

  /** Linhas do carrinho para o body-kit: peças novas (com preço), recolocadas e tiradas (grátis). */
  #kitLines(car, look) {
    const owned = look.kitOwned || [], paid = look.kit || [];
    const name = id => car.bodyKit.find(k => k.id === id)?.name || id;
    const lines = [];
    for (const id of this.kit) {
      if (paid.includes(id)) continue;
      const price = car.bodyKit.find(k => k.id === id)?.price ?? 0;
      lines.push(owned.includes(id) ? [`Recolocar ${name(id)} (já comprada)`, 0] : [`Body-kit: ${name(id)}`, price]);
    }
    const removed = paid.filter(id => !this.kit.includes(id));
    if (removed.length) lines.push([this.kit.length ? `Voltar ao original: ${removed.map(name).join(', ')}` : 'Body-kit: voltar ao original', 0]);
    return lines;
  }

  #heightChanged() {
    return Math.abs((this.look.lowering || 0) - this.lowering) > 1e-6;
  }

  async #confirm() {
    const api = this.game.api, carId = this.game.carKey;
    const { paint, height } = this.#costs();
    $('garage-confirm').disabled = true;
    try {
      let spent = 0;
      if (this.#kitChanged()) {
        const r = await api.bodyKit(carId, this.kit);
        this.session.set(r.profile);
        spent += r.cost;
      }
      if (this.#wheelsChanged()) {
        const r = await api.wheels(carId, this.#wheelLook());
        this.session.set(r.profile);
        spent += r.cost;
      }
      if (paint) {
        const r = this.full ? await api.paint(carId, null, this.paint) : await api.paint(carId, this.#wanted(), null);
        this.session.set(r.profile);
        spent += r.cost;
      }
      if (height || this.#heightChanged()) {
        const r = await api.suspension(carId, this.lowering);
        this.session.set(r.profile);
        spent += r.cost;
      }
      if (this.#neonChanged()) {
        if (this.game.session.loggedIn) {
          const r = await api.neon(carId, this.neonEnabled, this.neonColor);
          this.session.set(r.profile);
        } else {
          this.game.settings.neon[carId] = { enabled: this.neonEnabled, color: this.neonColor };
          this.game.settings.save();
        }
      }
      if (this.#fairyChanged()) this.session.set((await api.fairyLights(carId, this.fairyLights)).profile);
      this.iface.toast(spent ? `Serviço feito: −${spent} moedas` : 'Alterações salvas', 'ok');
      this.game.onLookChanged();
      this.open();
    } catch (err) {
      $('garage-error').textContent = err.message;
      this.render();
    }
  }
}
