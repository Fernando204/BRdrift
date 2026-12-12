import { $ } from '../utils/Helpers.js';
import {
  RULES, CITY_NAMES, cargoName, generateContracts, cycleAt, cycleEndsAt, totalKm, legsKm, rewardOf, stopPay, stopDeadlineMin,
  abandonPenalty, tonsAtLeg,
} from '../freight/FreightRules.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');
const kmText = v => (v < 10 ? v.toFixed(1).replace('.', ',') : String(Math.round(v))) + ' km';
const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const VARIANT_NAMES = { toras: 'toras', serrada: 'madeira serrada', vigas: 'vigas em I', barras: 'feixes de barras de aço' };

/**
 * Interface do transporte de cargas: a Central de Fretes (lista de contratos com os detalhes de cada um, aberta no centro de
 * carga) e o painel compacto que acompanha o frete (carga restante, próxima cidade, progresso, distância, prazo e ganho).
 */
export class FreightPanel {
  constructor(game, system) {
    this.game = game;
    this.system = system;
    this.open = false;
    this.contracts = [];
    this.sel = 0;
    this.cycle = -1;
    this.armed = 0;
    this.shown = '';
    $('central-close').addEventListener('click', () => this.close());
    $('central-list').addEventListener('click', e => {
      const b = e.target.closest('[data-i]');
      if (b) this.sel = +b.dataset.i, this.render();
    });
    $('central-detail').addEventListener('click', async e => {
      const b = e.target.closest('button[data-accept]');
      if (!b || b.disabled) return;
      b.disabled = true;
      const err = await this.system.accept(this.contracts[this.sel]);
      if (err) $('central-error').textContent = err, b.disabled = false;
    });
    $('frete-act').addEventListener('click', () => this.system.unload());
    $('frete-abandon').addEventListener('click', () => this.#abandon());
  }

  get city() { return this.system.mapId; }

  show() {
    const g = this.game;
    this.open = true;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    this.cycle = cycleAt(Date.now());
    this.contracts = generateContracts(this.city, this.cycle);
    this.sel = 0;
    $('central').hidden = false;
    $('central-error').textContent = '';
    $('central-fala').textContent = `Central de Fretes de ${CITY_NAMES[this.city]}: contratos de madeira e ferro para as outras cidades. Escolha um para ver os detalhes.`;
    this.render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('central').hidden = true;
    this.game.input.releaseAll();
  }

  /** Relógio da troca dos contratos (a cada ciclo a lista muda). */
  tick() {
    if (!this.open) return;
    const left = cycleEndsAt(this.cycle) - Date.now();
    if (left <= 0) {
      this.cycle = cycleAt(Date.now());
      this.contracts = generateContracts(this.city, this.cycle);
      this.sel = Math.min(this.sel, this.contracts.length - 1);
      this.render();
    }
    const t = 'Novos contratos em ' + clock(left);
    if ($('central-timer').textContent !== t) $('central-timer').textContent = t;
  }

  render() {
    $('central-list').innerHTML = this.contracts.map((c, i) => {
      const route = c.stops.map(s => CITY_NAMES[s.city]).join(' → ');
      return `<button type="button" class="contrato ${c.cargo}${i === this.sel ? ' sel' : ''}" data-i="${i}">
        <span class="c-top"><span>${esc(cargoName(c.cargo))} · ${c.tons} t</span><span class="d-pay">${n(rewardOf(c))}</span></span>
        <span class="c-sub">${esc(route)}</span>
        <span class="c-tags"><i>${c.stops.length} ${c.stops.length > 1 ? 'paradas' : 'parada'}</i><i>≈ ${kmText(totalKm(c))}</i>${c.urgent ? '<i class="urg">PRAZO</i>' : ''}</span>
      </button>`;
    }).join('');
    this.#detail();
  }

  #detail() {
    const c = this.contracts[this.sel], box = $('central-detail');
    if (!c) return void (box.innerHTML = '');
    const legs = legsKm(c);
    const steps = [`<li><b>Carregar</b> ${c.tons} t de ${esc(VARIANT_NAMES[c.variant])} aqui, em ${esc(CITY_NAMES[c.origin])}</li>`];
    c.stops.forEach((s, i) => {
      const dl = stopDeadlineMin(c, i);
      steps.push(`<li><b>${i === c.stops.length - 1 ? 'Entregar o restante' : 'Entregar parte'}</b> (${s.tons} t) em ${esc(CITY_NAMES[s.city])} · ${kmText(legs[i])}${dl ? ` · até ${dl} min` : ''} · <b>${n(stopPay(c, i))}</b></li>`);
    });
    const hub = this.game.world.map.hubs?.carga, prob = hub && this.system.problem(hub);
    const why = this.system.busy ? 'Aguarde...' : this.system.run ? 'Você já tem um contrato em andamento.' : prob;
    const online = this.system.online;
    box.innerHTML = `<h4>${esc(cargoName(c.cargo))} · ${esc(VARIANT_NAMES[c.variant])}</h4>
      <ol>${steps.join('')}</ol>
      <div class="d-grid">
        <span>Quantidade</span><b>${c.tons} t (${c.tons} peças na carreta)</b>
        <span>Distância total</span><b>≈ ${kmText(totalKm(c))}</b>
        <span>Paradas</span><b>${c.stops.length}</b>
        <span>Prazo</span><b>${c.urgent ? 'Sim: no prazo +' + Math.round(RULES.pay.urgentBonus * 100) + '%, atrasado −' + Math.round((1 - RULES.pay.lateFactor) * 100) + '%' : 'Sem prazo'}</b>
        <span>Se abandonar</span><b>multa de ${n(abandonPenalty(c))}</b>
        <span>Recompensa</span><b class="d-pay">${n(rewardOf(c))} moedas</b>
      </div>
      ${online ? '' : '<div class="d-warn">Modo offline: o frete funciona, mas não paga moedas.</div>'}
      ${why ? `<div class="d-warn">${esc(why)}</div>` : ''}
      <button class="pri" type="button" data-accept ${why ? 'disabled' : ''}>Aceitar e carregar</button>`;
  }

  // ------------------------------------------------------------------ painel durante o frete
  #abandon() {
    const sys = this.system, b = $('frete-abandon');
    if (!sys.run || sys.busy || sys.phase !== 'idle') return;
    if (performance.now() > this.armed) {      // 1º toque arma; o 2º (em 4 s) confirma
      this.armed = performance.now() + 4000;
      b.textContent = `Confirmar (multa ${n(abandonPenalty(sys.run.c))})`;
      b.classList.add('armed');
      setTimeout(() => { if (performance.now() >= this.armed) b.textContent = 'Abandonar', b.classList.remove('armed'); }, 4100);
      return;
    }
    this.armed = 0;
    b.textContent = 'Abandonar';
    b.classList.remove('armed');
    sys.abandon();
  }

  renderHud() {
    const sys = this.system, run = sys.run, box = $('frete');
    if (!run) {
      if (!box.hidden) box.hidden = true, this.shown = '';
      return;
    }
    const c = run.c, stop = c.stops[run.idx], tons = tonsAtLeg(c, run.idx);
    const dl = stopDeadlineMin(c, run.idx);
    const left = dl === null ? null : run.startedAt + dl * 60000 - Date.now();
    const act = sys.action();
    const unloading = act && act[0] === 'frete-descarregar';
    const km = sys.nowKm;
    const hop = sys.hop;
    const nextLabel = hop?.kind === 'tunnel' ? `túnel → ${CITY_NAMES[hop.to] || 'Rodovia do Mar'}` : hop?.kind === 'exit' ? `saída ${CITY_NAMES[hop.city]}` : 'centro de descarga';
    const key = [run.c.id, run.idx, tons, sys.phase, sys.busy, km !== null ? Math.round(km * 10) : '', left !== null ? Math.round(left / 1000) : '', run.earned, act?.[1] || '', this.armed > performance.now()].join('|');
    if (key === this.shown) return;
    this.shown = key;
    box.hidden = false;
    $('frete-ganho').textContent = run.earned ? '+' + n(run.earned) : '';
    $('frete-title').textContent = `${cargoName(c.cargo)} · ${tons} t`;
    $('frete-sub').textContent = sys.phase === 'loading' ? 'Carregando...' : sys.phase === 'unloading' ? 'Descarregando...'
      : `Próxima: ${CITY_NAMES[stop.city]} (${run.idx + 1}/${c.stops.length})`;
    $('frete-steps').innerHTML = c.stops.map((_, i) => `<i class="${i < run.idx ? 'ok' : i === run.idx ? 'now' : ''}"></i>`).join('');
    const rows = [];
    if (km !== null) rows.push(['Distância', (sys.mapId === stop.city ? '' : '≈ ') + kmText(km)]);
    rows.push(['Entregar', `${stop.tons} t · ${nextLabel}`]);
    if (left !== null) rows.push(['Prazo', `<b class="${left < 0 ? 'late' : ''}">${left < 0 ? 'atrasado' : clock(left)}</b>`]);
    rows.push(['Paga', n(stopPay(c, run.idx, left !== null && left < 0))]);
    $('frete-info').innerHTML = rows.map(([a, b]) => `<span>${a}</span>${b.startsWith('<b') ? b : `<b>${esc(b)}</b>`}`).join('');
    const btn = $('frete-act');
    btn.hidden = !unloading;
    btn.disabled = sys.busy;
    if (unloading) btn.textContent = `Descarregar ${stop.tons} t (${this.game.input.label('acao')})`;
    else if (act && act[1]) $('frete-sub').textContent = act[1];
  }
}
