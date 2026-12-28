import { MeshStandardMaterial, Mesh, CylinderGeometry, BoxGeometry, Vector3 } from 'three';
import { Character } from '../characters/Character.js';
import { Appearance } from '../characters/Appearance.js';
import { $ } from '../utils/Helpers.js';
import { fishPrice, kgText } from './FishRules.js';

/**
 * Caixa térmica e peixaria. O peixeiro fica atrás do balcão da peixaria (environment/maps/city/
 * FishMarket.js); a pé, perto dele, aparece "Vender", que abre a tela com os peixes da caixa: o
 * jogador marca quais vender e recebe as moedas (o servidor confere e paga). O mesmo painel, aberto
 * pelo botão 🐟 do HUD, mostra a caixa em qualquer lugar e permite soltar peixes (abrir espaço).
 */
const SELL_RANGE = 3.6;          // m do jogador até o peixeiro
const SPAWN_RADIUS = 140, DESPAWN_RADIUS = 170;

export class FishShop {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.mode = 'box';           // 'sell' (na peixaria) · 'box' (ver/soltar)
    this.selected = new Set();
    this.seller = null;
    this.busy = false;
    $('caixa-close').addEventListener('click', () => this.close());
    $('caixa-sell').addEventListener('click', () => this.#sell());
    $('caixa-release').addEventListener('click', () => this.#release());
    $('caixa-all').addEventListener('change', e => {
      this.selected = new Set(e.target.checked ? this.box.map(f => f.id) : []);
      this.#render();
    });
    $('caixa-list').addEventListener('change', e => {
      const id = e.target.closest('[data-fish]')?.dataset.fish;
      if (!id) return;
      if (e.target.checked) this.selected.add(id);
      else this.selected.delete(id);
      this.#render();
    });
    $('peixes').addEventListener('click', () => (this.open ? this.close() : this.show('box')));
    game.session.onChange(() => { this.#chip(); if (this.open) this.#render(); });
  }

  get market() { return this.game.world.map?.fishMarket || null; }
  get session() { return this.game.session; }
  get box() { return this.session.profile?.fishBox || []; }
  get boxSize() { return this.session.catalog?.fishBoxSize ?? 10; }
  spec(id) { return this.session.catalog?.fish?.find(s => s.id === id); }

  /** A pé, perto do peixeiro? */
  canSell() {
    const g = this.game, m = this.market;
    if (!m || !g.playing || g.player.inVehicle || g.boating.active || this.open) return false;
    const b = g.player.body;
    return Math.hypot(b.x - m.seller.x, b.z - m.seller.z) < SELL_RANGE;
  }

  /** Abre a tela: 'sell' na peixaria, 'box' para ver a caixa. */
  show(mode) {
    const g = this.game;
    if (!g.playing && !this.open) return;
    if (!this.session.loggedIn) return g.hud.message('Entre na sua conta para guardar e vender peixes', 3);
    this.mode = mode;
    this.open = true;
    this.selected = new Set(mode === 'sell' ? this.box.map(f => f.id) : []);
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();   // o mouse precisa clicar na tela
    $('caixa').hidden = false;
    $('caixa-error').textContent = '';
    this.#render();
    if (mode === 'sell') this.#say(this.box.length ? 'Peixeiro: "Bom dia! Deixa eu ver o que você pescou."' : 'Peixeiro: "Volte quando tiver peixe fresco!"');
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('caixa').hidden = true;
    this.game.input.releaseAll();
  }

  /** Fim de partida / troca de mapa: fecha a tela e tira o peixeiro da cena. */
  reset() {
    this.close();
    if (this.seller) {
      this.seller.char.dispose();
      for (const o of this.seller.owned) o.dispose();      // avental e touca: o personagem não os libera
    }
    this.seller = null;
  }

  update(dt) {
    this.#chip();
    const m = this.market, focus = this.game.focus;
    if (!m) {
      if (this.seller) this.reset();
      return;
    }
    const d = Math.hypot(focus.x - m.seller.x, focus.z - m.seller.z);
    if (!this.seller && d < SPAWN_RADIUS) this.#spawn(m);
    else if (this.seller && (d > DESPAWN_RADIUS || this.seller.market !== m)) return void this.reset();
    if (!this.seller) return;
    // de pé atrás do balcão; olha para quem chega perto
    const s = this.seller, b = this.game.player.body;
    const near = !this.game.player.inVehicle && Math.hypot(b.x - s.x, b.z - s.z) < 12;
    const face = near ? Math.atan2(b.x - s.x, b.z - s.z) : m.seller.h;
    let diff = face - s.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    s.heading += diff * Math.min(1, dt * 4);
    s.phase += dt;
    s.char.moveTo(s.x, s.z, s.heading, 0);
    s.char.setIdleClip(near ? 'talk' : 'idle');          // gesticula falando com quem chega
    s.char.setPose(this.open && this.mode === 'sell' ? 'pickUp' : null);   // pesando/embalando o peixe
  }

  #spawn(m) {
    const look = Appearance.fromSeed('peixeiro', { body: 'male', shirt: 0x355f86, pants: 0x2c3340, shoes: 0xf2f2f0, longSleeves: false, shorts: false });
    const char = new Character(look);
    // avental de borracha amarelo (preso ao tronco) e touca branca (presa à cabeça)
    const apron = new Mesh(new BoxGeometry(0.4, 0.62, 0.02), new MeshStandardMaterial({ color: 0xf2b630, roughness: 0.55 }));
    char.attach('spine_01', apron, new Vector3(0, 1.0, 0.16));
    const cap = new Mesh(new CylinderGeometry(0.105, 0.112, 0.09, 14), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
    char.attach('Head', cap, new Vector3(0, 1.77, -0.01));
    char.standIn(this.game.scene, m.seller.x, m.seller.z, m.seller.h);
    this.seller = { char, market: m, x: m.seller.x, z: m.seller.z, heading: m.seller.h, phase: 0, owned: [apron.geometry, apron.material, cap.geometry, cap.material] };
  }

  // ------------------------------------------------------------------ tela
  #render() {
    const box = this.box, sell = this.mode === 'sell';
    for (const id of [...this.selected]) if (!box.some(f => f.id === id)) this.selected.delete(id);
    $('caixa-title').textContent = sell ? 'Peixaria' : 'Caixa térmica';
    $('caixa-count').textContent = `${box.length}/${this.boxSize} peixes`;
    $('caixa-hint').textContent = sell
      ? 'Marque os peixes que quer vender. O peixeiro paga pelo peso.'
      : 'Venda na peixaria da Enseada do Sol (ícone de peixe no mapa). Soltar abre espaço na caixa.';
    $('caixa-all').checked = box.length > 0 && this.selected.size === box.length;
    $('caixa-all').disabled = !box.length;
    $('caixa-list').innerHTML = box.length ? box.map(f => {
      const s = this.spec(f.species), price = fishPrice(s, f.weightKg);
      return `<label class="peixe" data-fish="${f.id}"><input type="checkbox"${this.selected.has(f.id) ? ' checked' : ''}>` +
        `<span class="pnome">${s?.name || f.species}</span><span class="ppeso">${kgText(f.weightKg)}</span><span class="pvalor">${price}</span></label>`;
    }).join('') : '<p class="muted small">A caixa está vazia. Pesque na margem de um lago ou do mar, ou no barco da Enseada do Sol.</p>';
    const total = box.filter(f => this.selected.has(f.id)).reduce((sum, f) => sum + fishPrice(this.spec(f.species), f.weightKg), 0);
    $('caixa-total').textContent = total;
    $('caixa-sell').hidden = !sell;
    $('caixa-sell').disabled = this.busy || !this.selected.size;
    $('caixa-sell').textContent = this.selected.size ? `Vender ${this.selected.size} peixe(s)` : 'Vender';
    $('caixa-release').disabled = this.busy || !this.selected.size;
  }

  async #sell() {
    const g = this.game, ids = [...this.selected];
    if (!ids.length || this.busy) return;
    if (g.mode === 'solo') return void ($('caixa-error').textContent = 'No treino solo a peixaria não compra: venda nas salas online ou no táxi.');
    this.busy = true;
    $('caixa-error').textContent = '';
    try {
      const r = await g.api.fishSell(ids);
      this.session.set(r.profile);
      this.selected.clear();
      const coins = `${r.coins} moeda${r.coins === 1 ? '' : 's'}`;
      g.hud.message(`Vendido: +${coins}`, 3);
      this.#say(`Peixeiro: "Peixe bonito! Aqui estão suas ${coins}."`);
    } catch (err) {
      $('caixa-error').textContent = err.message;
    } finally {
      this.busy = false;
      this.#render();
    }
  }

  async #release() {
    const ids = [...this.selected];
    if (!ids.length || this.busy) return;
    this.busy = true;
    try {
      this.session.set(await this.game.api.fishRelease(ids));
      this.selected.clear();
      this.game.hud.message(ids.length > 1 ? `${ids.length} peixes soltos` : 'Peixe solto', 2);
    } catch (err) {
      $('caixa-error').textContent = err.message;
    } finally {
      this.busy = false;
      this.#render();
    }
  }

  #say(text) {
    $('caixa-fala').textContent = text;
  }

  /** Botão 🐟 n/10 no HUD: na praia ou com peixe na caixa (logado, jogando). */
  #chip() {
    const g = this.game, show = g.started && this.session.loggedIn && (!!this.market || this.box.length > 0 || g.fishing.active);
    const text = show ? `${this.box.length}/${this.boxSize}` : '';
    if (text === this.chipText) return;
    this.chipText = text;
    $('peixes').hidden = !show;
    $('peixes').textContent = text;
    $('peixes').classList.toggle('cheia', this.box.length >= this.boxSize);
  }
}
