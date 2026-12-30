import { $ } from '../utils/Helpers.js';
import { appBridge } from '../platform/AppBridge.js';
import { clamp } from '../utils/MathUtils.js';
import { PAD_GLYPHS as G } from '../input/gamepad/PadMapping.js';

/**
 * Mapa em tela cheia (tecla M): arrastar move, roda/pinça dá zoom, clique numa rua marca o destino,
 * botão direito limpa. O destino só existe em mapas com GPS (a cidade); os que só desenham o mapa
 * (a rodovia, com fullMapView) abrem sem ele.
 */
export class GpsMap {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.view = { x: 0, z: 0, s: 0.3 };
    this.pointers = new Map();
    this.dragged = false;
    this.canvas = $('gpscv');
    this.ctx = this.canvas.getContext('2d');
    // instruções do GPS (a cidade): os lugares do mapa (restaurantes, postos, garagens...) também viram destino
    this.info = 'Clique num lugar ou numa rua para marcar o destino · passe o mouse sobre os ícones para ver o nome · arraste para mover · '
      + 'roda do mouse ou pinça para zoom · botão direito limpa · <b>M</b> ou <b>Esc</b> fecha';
    if (appBridge.android) this.info = 'Toque num lugar ou numa rua para marcar o destino';
    this.hover = null;                    // lugar sob o ponteiro (cartão com o nome)
    this.#bind();
  }

  get gps() {
    return this.game.world.map?.gps;
  }

  show(focus) {
    const map = this.game.world.map;
    if (!this.gps && !map?.fullMapView) {
      this.game.hud.message('O mapa com GPS est\xE1 dispon\xEDvel em Salto de Pirapora', 2.5);
      return;
    }
    this.open = true;
    this.game.input.releaseAll();
    Object.assign(this.view, this.gps
      ? { x: focus.x, z: focus.z, s: Math.min(innerWidth, innerHeight) / 1400 }
      : map.fullMapView(innerWidth, innerHeight, focus));
    // sem GPS: sem destino (nem o botão de limpar) e sem o crédito do OpenStreetMap
    $('gpslimpa').hidden = $('gpsosm').hidden = !this.gps;
    if (appBridge.android) this.#address();
    this.placeIndex = -1;
    this.refreshInfo();
    $('gps').hidden = false;
    this.#resize();
  }

  /** Android: onde o jogador está (no HUD do computador, o cartão #top). */
  #address() {
    const city = document.body.classList.contains('cidade'), clock = $('clock');
    $('gpslocal').hidden = !city;
    if (!city) return;
    $('gpslocal-rua').textContent = $('time').textContent;
    $('gpslocal-cidade').textContent = $('city-name').textContent + (clock.hidden ? '' : ' · ' + clock.textContent);
  }

  /** Nome do botão de confirmar (a) ou voltar (b) do controle ou do volante. */
  #button(name) {
    return this.game.wheelController?.active ? this.game.input.wheel.label(name === 'a' ? 'confirm' : 'back') : G[name];
  }

  /** Controle ou volante em uso: a mira fica no centro da tela e o mapa anda embaixo dela. */
  get pad() {
    return (this.game.input.source === 'gamepad' && !!this.game.input.gamepad) || !!this.game.wheelController?.active;
  }

  /** Instruções do topo (as do controle ou as do mouse e teclado). */
  refreshInfo() {
    if (!this.open) return;
    const map = this.game.world.map;
    if (this.pad) $('gpsinfo').textContent = this.gps ? 'Leve o lugar ou a rua até a mira para marcar o destino' : 'Mapa do trecho';
    else if (this.gps) $('gpsinfo').innerHTML = this.info;
    else $('gpsinfo').textContent = map.fullMapInfo?.(this.game.focus) || 'Arraste para mover \xB7 roda do mouse ou pin\xE7a para zoom \xB7 M ou Esc fecha';
    this.#aim();
  }

  hide() {
    this.open = false;
    this.hover = null;
    $('gps').hidden = true;
    this.pointers.clear();
    this.game.loop.resetClock();
  }

  #resize() {
    const r = Math.min(devicePixelRatio, 2);
    this.canvas.width = innerWidth * r;
    this.canvas.height = innerHeight * r;
    this.draw();
  }

  draw() {
    if (!this.open) return;
    const g = this.ctx, r = this.canvas.width / innerWidth, W = innerWidth, H = innerHeight, v = this.view;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.fillStyle = this.game.world.map.fullMapBackground || '#1d2a1f';
    g.fillRect(0, 0, W, H);
    this.game.world.map.drawFullMap(g, (x, z, out) => (out[0] = W / 2 + (x - v.x) * v.s, out[1] = H / 2 + (z - v.z) * v.s, out), v.s, this.game.focus, this.game.remote);
    if (this.hover) this.#card(g, this.hover, W, H);
    if (this.pad) this.#crosshair(g, W / 2, H / 2);
  }

  #crosshair(g, x, y) {
    g.save();
    g.lineCap = 'round';
    for (const [color, width] of [['rgba(0,0,0,.65)', 5], ['#ffffff', 2]]) {
      g.strokeStyle = color, g.lineWidth = width;
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.moveTo(x + dx * 7, y + dy * 7), g.lineTo(x + dx * 18, y + dy * 18);
      g.stroke();
    }
    g.restore();
  }

  // ------------------------------------------------------------------ comandos do controle (mira no centro)
  /** Lugar embaixo da mira: mostra o cartão dele, como o mouse por cima. */
  #aim() {
    this.hover = this.pad ? this.#placeAt(innerWidth / 2, innerHeight / 2) : null;
    this.draw();
  }

  /** Anda no mapa (px da tela). */
  pan(dx, dy) {
    const v = this.view, L = this.game.world.map.half ?? Infinity;
    v.x = clamp(v.x + dx / v.s, -L, L), v.z = clamp(v.z + dy / v.s, -L, L);
    this.#aim();
  }

  zoomBy(factor) {
    this.#zoom(factor, innerWidth / 2, innerHeight / 2);
    this.#aim();
  }

  recenter() {
    const { x, z } = this.game.focus;
    this.view.x = x, this.view.z = z, this.placeIndex = -1;
    this.#aim();
  }

  /** Próximo lugar (ou o anterior), do mais perto do jogador ao mais longe: a mira pula para ele. */
  stepPlace(direction) {
    const places = this.gps && this.game.world.map.places;
    if (!places?.length) return;
    const f = this.game.focus, order = [...places].sort((a, b) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z));
    this.placeIndex = this.placeIndex < 0 ? (direction > 0 ? 0 : order.length - 1) : (this.placeIndex + direction + order.length) % order.length;
    const p = order[this.placeIndex];
    this.view.x = p.x, this.view.z = p.z;
    this.hover = p;
    this.draw();
  }

  markCenter() {
    if (this.gps) this.#mark(innerWidth / 2, innerHeight / 2, this.hover);
  }

  clearDestination() {
    this.gps?.clear();
    this.refreshInfo();
  }

  /** Ponto do mundo na tela do mapa (px CSS). */
  #screen(x, z) {
    const v = this.view;
    return [innerWidth / 2 + (x - v.x) * v.s, innerHeight / 2 + (z - v.z) * v.s];
  }

  /** Lugar (ícone) sob o ponto da tela, ou null (mapas sem lugares: null). */
  #placeAt(px, py) {
    const map = this.game.world.map;
    return this.gps && map?.placeAt ? map.placeAt(px, py, (x, z) => this.#screen(x, z), this.view.s) : null;
  }

  #setHover(place) {
    if (place === this.hover) return;
    this.hover = place;
    this.canvas.style.cursor = place ? 'pointer' : '';
    this.draw();
  }

  /** Cartão do lugar sob o ponteiro: nome, descrição e a dica (ou "destino marcado"), com um anel em volta do ícone. */
  #card(g, p, W, H) {
    const [x, y] = this.#screen(p.x, p.z), r = Math.max(10, p.size(this.view.s));
    const chosen = !!this.gps?.destination && this.gps.placeName === p.name;
    g.save();
    g.lineWidth = 3, g.strokeStyle = '#ffffff';
    g.beginPath(), g.arc(x, y, r + 5, 0, Math.PI * 2), g.stroke();
    const hint = chosen ? '✓ Destino marcado' : this.pad ? this.#button('a') + ' define como destino' : 'Clique para definir como destino';
    const font = { name: '700 15px "Segoe UI", system-ui, sans-serif', sub: '500 12.5px "Segoe UI", system-ui, sans-serif', hint: '600 12px "Segoe UI", system-ui, sans-serif' };
    const width = k => (g.font = font[k], g.measureText(k === 'name' ? p.name : k === 'sub' ? p.sub || '' : hint).width);
    const w = Math.min(W - 16, Math.max(width('name'), width('sub'), width('hint')) + 26), h = p.sub ? 70 : 52;
    const bx = Math.max(8, Math.min(W - w - 8, x - w / 2));
    let by = y - r - 14 - h;
    if (by < 74) by = y + r + 14;                           // sem espaço em cima (instruções): embaixo do ícone
    g.fillStyle = 'rgba(12,16,24,.93)', g.strokeStyle = chosen ? '#38d96b' : 'rgba(255,255,255,.22)', g.lineWidth = 1.5;
    g.beginPath(), g.roundRect(bx, by, w, h, 10), g.fill(), g.stroke();
    g.textAlign = 'left', g.textBaseline = 'top';
    g.fillStyle = '#ffffff', g.font = font.name, g.fillText(p.name, bx + 13, by + 9);
    if (p.sub) g.fillStyle = 'rgba(232,236,242,.78)', g.font = font.sub, g.fillText(p.sub, bx + 13, by + 30);
    g.fillStyle = chosen ? '#38d96b' : '#ffcf6a', g.font = font.hint, g.fillText(hint, bx + 13, by + h - 20);
    g.restore();
  }

  #zoom(f, mx, my) {
    const W = innerWidth, H = innerHeight, v = this.view;
    const wx = v.x + (mx - W / 2) / v.s, wz = v.z + (my - H / 2) / v.s;
    const map = this.game.world.map;
    v.s = clamp(v.s * f, map.fullMapMinScale ?? 0.06, 5);
    const L = map.half;
    v.x = clamp(wx - (mx - W / 2) / v.s, -L, L);
    v.z = clamp(wz - (my - H / 2) / v.s, -L, L);
    this.draw();
  }

  /** Marca o destino no ponto da tela: o lugar embaixo dele ou a rua mais próxima. */
  #mark(px, py, place = this.#placeAt(px, py)) {
    const close = this.pad ? `<b>${this.#button('b')}</b> fecha` : '<b>M</b> ou <b>Esc</b> fecha';
    if (place) {
      if (this.game.world.map.setPlaceDestination(place)) {
        this.gps.update(this.game.focus, 1);
        $('gpsinfo').innerHTML = `Destino: <b>${escapeHtml(place.name)}</b> · ${this.pad ? '' : 'clique em outro lugar ou numa rua para trocar · '}${close}`;
      } else $('gpsinfo').textContent = `Não há rua até ${place.name}.`;
      this.hover = place;
      this.draw();
      return;
    }
    const x = this.view.x + (px - innerWidth / 2) / this.view.s, z = this.view.z + (py - innerHeight / 2) / this.view.s;
    if (this.gps.setDestination(x, z)) {
      this.gps.update(this.game.focus, 1), this.draw();
      if (this.pad) $('gpsinfo').innerHTML = (this.gps.hasDestination ? 'Destino marcado · ' : 'Você já está aqui · ') + close;
    } else $('gpsinfo').textContent = this.pad ? 'Leve a mira para mais perto de uma rua.' : 'Clique mais perto de uma rua para marcar o destino.';
  }

  #bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, button: e.button });
      this.dragged = this.pointers.size > 1;
    });
    c.addEventListener('pointermove', e => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {                           // mouse passando por cima: nome do lugar sob o ponteiro
        if (e.pointerType === 'mouse') this.#setHover(this.#placeAt(e.clientX, e.clientY));
        return;
      }
      if (this.pointers.size === 2) {     // pinça
        const [a, b] = [...this.pointers.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.clientX, p.y = e.clientY;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y);
        if (d0 > 0) this.#zoom(d1 / d0, (a.x + b.x) / 2, (a.y + b.y) / 2);
        this.dragged = true;
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX, p.y = e.clientY;
      if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 5) this.dragged = true;
      if (this.dragged) this.view.x -= dx / this.view.s, this.view.z -= dy / this.view.s, this.draw();
    });
    const release = e => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      this.pointers.delete(e.pointerId);
      if (this.dragged || e.type === 'pointercancel') {
        if (!this.pointers.size) this.dragged = false;
        return;
      }
      if (!this.gps) return;              // mapa sem GPS: clicar não marca nada
      if (p.button === 2) {
        this.gps.clear();
        this.draw();
        return;
      }
      // clique (ou toque) num lugar do mapa: o lugar vira o destino
      this.#mark(e.clientX, e.clientY);
    };
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.pointers.size) this.#setHover(null); });
    c.addEventListener('pointerup', release);
    c.addEventListener('pointercancel', release);
    c.addEventListener('wheel', e => { e.preventDefault(); this.#zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    $('gpsfecha').onclick = () => this.hide();
    $('gpslimpa').onclick = () => { this.gps?.clear(); this.draw(); };
    $('gpsmais').onclick = () => this.#zoom(1.4, innerWidth / 2, innerHeight / 2);
    $('gpsmenos').onclick = () => this.#zoom(1 / 1.4, innerWidth / 2, innerHeight / 2);
    addEventListener('resize', () => this.open && this.#resize());
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}
