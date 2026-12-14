import { $ } from '../utils/Helpers.js';
import { TURBO_LEVELS, tuningFor, peakFigures } from '../vehicles/Tuning.js';
import { estimatePerformance } from '../vehicles/PerformanceEstimate.js';
import { NITRO_EMPTY } from '../systems/NitroSystem.js';
import { engineFor, dynoCurve, RPM_STEP } from '../vehicles/engine/EngineModel.js';
import { PART_GROUPS, PART_CATEGORIES, TURBO_TEXT, partName, normalizeParts } from '../vehicles/engine/Parts.js';
import { THRUSTER_LEVELS, THRUSTER_TEXT, thrusterLevel, thrusterCruise } from '../vehicles/Thrusters.js';

/** Textos das peças no modo offline (online vêm do catálogo do servidor, com os preços). */
const OFFLINE_CATALOG = {
  turbo: [
    { level: 1, name: 'Turbo básico', price: 0, description: 'Turbina pequena com pouca pressão: enche cedo e dá fôlego nas retomadas.' },
    { level: 2, name: 'Turbo intermediário', price: 0, description: 'Turbina média, intercooler e válvula de alívio: bem mais forte em giro alto.' },
    { level: 3, name: 'Turbo avançado', price: 0, description: 'Turbina grande com a pressão máxima segura para o motor: muito mais força, enche um pouco mais tarde.' },
  ],
  nitroKit: { name: 'Kit de nitro', price: 0, description: 'Solenoides, bicos e botão no painel. Instalado uma vez, fica no carro mesmo com o cilindro vazio.' },
  nitroTank: { name: 'Cilindro de nitro', pricePerKg: 0, description: 'Cilindro cheio de óxido nitroso. Gasta só com o botão apertado; vazio, troque por outro.' },
  thrusters: { levels: THRUSTER_TEXT.slice(1).map((t, i) => ({ level: i + 1, name: t.name, price: 0, description: t.description })) },
};
const CONFIRM_MS = 4000;
const fmt = (v, digits = 1) => v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const coins = n => `<span class="coins">${n.toLocaleString('pt-BR')}</span>`;
const signed = (v, unit) => `${v > 0.5 ? '+' : v < -0.5 ? '−' : '±'}${Math.abs(Math.round(v))} ${unit}`;
const STRESS = [['pistons', 'Pistões'], ['rods', 'Bielas'], ['crank', 'Virabrequim']];
const LIMIT_NAMES = { pistons: 'pistões', rods: 'bielas', crank: 'virabrequim' };

/** Configuração com uma categoria de peça trocada (sem a ECU programável, a pressão volta à da wastegate). */
function withPart(setup, id, option) {
  const parts = { ...setup.parts };
  if (option) parts[id] = option;
  else delete parts[id];
  return { ...setup, parts, boost: id === 'ecu' && option !== 2 ? undefined : setup.boost };
}

/** Faixa de força: giros em que o motor entrega pelo menos 90% da potência máxima. */
function powerBand(E) {
  let lo = 0, hi = 0;
  for (const p of dynoCurve(E, { from: 1000, step: RPM_STEP })) {
    if (p.cv < 0.9 * E.peak.powerCv) continue;
    lo = lo || p.rpm;
    hi = p.rpm;
  }
  return `${lo.toLocaleString('pt-BR')}–${hi.toLocaleString('pt-BR')} rpm`;
}

/** Giro em que o turbo chega a 90% da pressão máxima (0: aspirado). */
function fullBoostRpm(E) {
  if (!E.kit) return 0;
  const { boost } = E.table;
  for (let i = 0; i < boost.length; i++) if (boost[i] >= 0.9 * E.maxBar) return i * RPM_STEP;
  return 0;
}

/** Degrau "bonito" para os eixos do gráfico (1, 2, 2,5 ou 5 × 10^k) com 4 divisões cobrindo o máximo. */
function niceTop(max) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw);
  return step * 4;
}

/**
 * Gráfico do dinamômetro: potência (cv, eixo da esquerda) e torque (N·m, eixo da direita) por giro, do motor
 * atual (linha cheia) e da peça escolhida para comparar (tracejada).
 */
function dynoSvg(E, C) {
  const W = 320, H = 170, L = 30, R = 34, T = 18, B = 20;
  const engines = [E, C].filter(Boolean), curves = engines.map(e => dynoCurve(e, { from: 1000, step: 100 }));
  const xMin = 1000, xMax = Math.ceil(Math.max(...engines.map(e => e.limiter)) / 1000) * 1000;
  const cvTop = niceTop(Math.max(...curves.flat().map(p => p.cv)) * 1.05);
  const nmTop = niceTop(Math.max(...curves.flat().map(p => p.torque)) * 1.05);
  const x = rpm => L + (rpm - xMin) / (xMax - xMin) * (W - L - R);
  const y = (v, top) => H - B - v / top * (H - T - B);
  let svg = `<svg class="perf-dyno" viewBox="0 0 ${W} ${H}" role="img" aria-label="Curvas de potência e torque">`;
  for (let i = 0; i <= 4; i++) {
    const yy = y(i / 4 * cvTop, cvTop).toFixed(1);
    svg += `<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>`
      + `<text class="ax cv" x="${L - 4}" y="${yy}" text-anchor="end">${Math.round(i / 4 * cvTop)}</text>`
      + `<text class="ax nm" x="${W - R + 4}" y="${yy}">${Math.round(i / 4 * nmTop)}</text>`;
  }
  for (let rpm = xMin; rpm <= xMax; rpm += 1000) {
    const xx = x(rpm).toFixed(1);
    svg += `<line class="grid v" x1="${xx}" x2="${xx}" y1="${T}" y2="${H - B}"/><text class="ax" x="${xx}" y="${H - 6}" text-anchor="middle">${rpm / 1000}</text>`;
  }
  const path = (curve, key, top) => curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.rpm).toFixed(1)} ${y(p[key], top).toFixed(1)}`).join('');
  curves.forEach((curve, i) => {
    const dash = i ? ' dash' : '';
    svg += `<path class="cv${dash}" d="${path(curve, 'cv', cvTop)}"/><path class="nm${dash}" d="${path(curve, 'torque', nmTop)}"/>`;
  });
  const pk = E.peak;
  svg += `<circle class="cv" cx="${x(pk.powerRpm).toFixed(1)}" cy="${y(pk.powerCv, cvTop).toFixed(1)}" r="3"/>`
    + `<circle class="nm" cx="${x(pk.torqueRpm).toFixed(1)}" cy="${y(pk.torque, nmTop).toFixed(1)}" r="3"/>`;
  svg += `<text class="lg cv" x="${L}" y="11">— potência (cv)</text><text class="lg nm" x="${W - R}" y="11" text-anchor="end">torque (N·m) —</text>`
    + `<text class="ax" x="${(L + W - R) / 2}" y="11" text-anchor="middle">${C ? '- - comparação' : 'x1000 rpm'}</text>`;
  return svg + '</svg>';
}

/**
 * Seção "Desempenho" da oficina.
 *
 * Carros com motor modelado (config.engine): dinamômetro (curvas de potência e torque do motor atual e da peça
 * escolhida), números medidos na física, carga nas peças internas e avisos do motor, turbo (kits e ajuste da
 * pressão na ECU programável), preparação do motor por grupo (admissão/escape, cabeçote/comando, motor por
 * dentro, alimentação, eletrônica, intercooler) e nitro. Todos os números vêm do modelo de motor
 * (src/vehicles/engine): a oficina não faz conta própria.
 *
 * Carros com a física antiga: turbo (três níveis) e nitro, como antes.
 *
 * Online, as compras vão para a conta (o servidor cobra e grava, como o resto da oficina). Offline, tudo é
 * de graça e fica no navegador (Settings.tuning). Depois de cada mudança, a física do carro é atualizada e,
 * numa sala, os outros jogadores ficam sabendo (turbo, peças e kit fazem parte da aparência do carro).
 */
export class PerformanceShop {
  constructor(game) {
    this.game = game;
    this.compareKey = null;     // peça escolhida para comparar (ex.: 'turbo:2', 'part:cam:1', 'kit', 'tank')
    this.confirm = null;        // { key, until }: compra esperando o segundo clique
    this.busy = false;
    this.tab = 'look';          // aba da oficina: 'look' (visual) ou 'perf' (desempenho)
    this.root = $('workshop-performance');
    this.root?.addEventListener('click', e => this.#click(e));
    // pressão do turbo: mostra o valor enquanto arrasta e aplica ao soltar
    this.root?.addEventListener('input', e => {
      if (e.target.id === 'perf-boost') $('perf-boost-val').textContent = `${fmt(+e.target.value, 2)} bar`;
    });
    this.root?.addEventListener('change', e => {
      if (e.target.id === 'perf-boost' && !this.busy) this.#apply('boost:' + e.target.value);
    });
    $('workshop-tabs')?.addEventListener('click', e => {
      const b = e.target.closest('button[data-tab]');
      if (b) this.setTab(b.dataset.tab);
    });
  }

  /** Troca a aba da oficina (as peças visuais continuam como estavam, inclusive a prévia da pintura). */
  setTab(tab) {
    this.tab = tab;
    for (const b of document.querySelectorAll('#workshop-tabs button')) b.classList.toggle('on', b.dataset.tab === tab);
    const online = this.online;
    $('workshop-online').hidden = tab !== 'look' || !online;
    $('workshop-offline').hidden = tab !== 'look' || online;
    this.root.hidden = tab !== 'perf';
    if (tab === 'perf') this.render();
  }

  get online() {
    const s = this.game.session;
    return s.loggedIn && !!s.catalog;
  }

  get catalog() {
    return (this.online && this.game.session.catalog.performance) || OFFLINE_CATALOG;
  }

  /** O que está instalado no carro em uso. */
  get setup() {
    const g = this.game, id = g.vehicleId;
    if (this.online) {
      const look = g.session.look(g.carKey);
      return {
        turbo: look.turbo | 0, turboOwned: look.turboOwned | 0, nitroKit: !!look.nitroKit, nitro: look.nitro || 0,
        parts: normalizeParts(look.parts), partsOwned: look.partsOwned || {}, boost: typeof look.boost === 'number' ? look.boost : undefined,
        thrusters: thrusterLevel(look.thrusters), thrustersOwned: thrusterLevel(look.thrustersOwned),
      };
    }
    const t = g.settings.tuning[id] || {};
    return {
      turbo: t.turbo | 0, turboOwned: 3, nitroKit: !!t.nitroKit, nitro: t.nitro || 0,
      parts: normalizeParts(t.parts), partsOwned: null, boost: typeof t.boost === 'number' ? t.boost : undefined,
      thrusters: thrusterLevel(t.thrusters), thrustersOwned: THRUSTER_LEVELS.length - 1,
    };
  }

  open() {
    if (!this.root) return;
    this.compareKey = null;
    this.confirm = null;
    $('perf-error').textContent = '';
    this.setTab(this.tab);
  }

  #turboPrice(level) {
    if (!level) return 0;
    return this.catalog.turbo.find(t => t.level === level)?.price ?? 0;
  }

  #turboCost(setup, level) {
    return this.online && level > setup.turboOwned ? this.#turboPrice(level) - this.#turboPrice(setup.turboOwned) : 0;
  }

  /** Preço total de um nível dos ultra propulsores (catálogo do servidor; offline, de graça). */
  #thrusterPrice(level) {
    if (!level) return 0;
    return this.catalog.thrusters?.levels?.find(t => t.level === level)?.price ?? 0;
  }

  /** Como o turbo: subir de nível paga a diferença para o maior já comprado; voltar ou recolocar é de graça. */
  #thrusterCost(setup, level) {
    return this.online && level > setup.thrustersOwned ? this.#thrusterPrice(level) - this.#thrusterPrice(setup.thrustersOwned) : 0;
  }

  #tankPrice(config) {
    return this.online ? Math.ceil(config.tuning.nitro.tankKg * this.catalog.nitroTank.pricePerKg - 1e-9) : 0;
  }

  /** Já comprou a opção da peça (offline tudo é de graça; a original é de todos). */
  #ownsPart(setup, id, option) {
    return !option || !this.online || ((setup.partsOwned?.[id] | 0) & (1 << (option - 1))) !== 0;
  }

  #partCost(setup, id, option) {
    if (this.#ownsPart(setup, id, option)) return 0;
    return this.catalog.parts?.categories?.find(c => c.id === id)?.prices?.[option - 1] ?? 0;
  }

  render() {
    const config = this.game.vehicles.config;
    if (!this.root || !config?.tuning) return;
    if (config.engine) this.#renderEngine(config, this.setup);
    else this.#renderLegacy(config, this.setup);
    $('perf-key').textContent = this.game.input.label('nitro');
    const jets = !!config.thrusters;
    $('perf-jets-wrap').hidden = !jets;
    $('perf-jets').innerHTML = jets ? this.#thrusterCards(config, this.setup) : '';
    $('perf-jet-key').textContent = this.game.input.label('jato');
    $('perf-note').textContent = this.online ? '' : 'grátis no modo offline';
  }

  // ------------------------------------------------------------------ carros com motor modelado

  /** Configuração da peça escolhida (coluna "depois" e linha tracejada do dinamômetro). */
  #compareEngine(setup) {
    const key = this.compareKey;
    if (!key || key === 'tank' || key === 'boost') return null;
    if (key === 'kit') return setup.nitroKit ? null : { ...setup, key, label: 'Com nitro', nitroKit: true, nitro: true };
    const [kind, id, option] = key.split(':');
    if (kind === 'turbo') {
      const level = +id;
      return level === setup.turbo ? null : { ...setup, key, label: TURBO_LEVELS[level].short, turbo: level, boost: undefined, nitro: false };
    }
    if (kind === 'part') return (setup.parts[id] || 0) === +option ? null : { ...withPart(setup, id, +option), key, label: 'Depois', nitro: false };
    return null;
  }

  #renderEngine(config, setup) {
    const E = engineFor(config, setup), spec = config.engine, tn = config.tuning;
    const cmp = this.#compareEngine(setup), C = cmp && engineFor(config, cmp);
    const now = estimatePerformance(config, setup);
    const after = cmp && estimatePerformance(config, cmp, { nitro: cmp.nitro });
    const nowFig = peakFigures(config, tuningFor(config, setup));
    const afterFig = cmp && peakFigures(config, tuningFor(config, cmp), cmp.nitro);
    const mass = config.physics.mass, drive = tn.drivetrain === 'FWD' ? 'Dianteira' : 'Traseira';
    const higher = d => d > 0, lower = d => d < 0;
    const row = (label, a, b, better, unit = '', digits = 0) => {
      const delta = b == null || a == null ? null : b - a;
      const cls = delta == null || Math.abs(delta) < 10 ** -digits / 2 ? '' : (better(delta) ? ' up' : ' down');
      return `<tr><th>${label}</th><td>${fmt(a, digits)}${unit}</td>${cmp ? `<td class="after${cls}">${fmt(b, digits)}${unit}</td>` : ''}</tr>`;
    };
    const text = (label, a, b) => `<tr><th>${label}</th><td>${a}</td>${cmp ? `<td class="after">${b}</td>` : ''}</tr>`;
    const at = (v, rpm) => `${v} <small>@${rpm}</small>`;
    $('perf-stats').innerHTML = `<table class="perf-table"><thead><tr><th></th><th>Atual</th>${cmp ? `<th>${cmp.label}</th>` : ''}</tr></thead><tbody>`
      + row('Potência', nowFig.powerCv, afterFig?.powerCv, higher, ' cv')
      + row('Torque', nowFig.torque, afterFig?.torque, higher, ' N·m')
      + text('Picos (rpm)', at(`${nowFig.powerCv} cv`, nowFig.powerRpm) + ' · ' + at(`${nowFig.torque} N·m`, nowFig.torqueRpm),
        afterFig ? at(`${afterFig.powerCv} cv`, afterFig.powerRpm) + ' · ' + at(`${afterFig.torque} N·m`, afterFig.torqueRpm) : '')
      + text('Faixa de força', powerBand(E), C ? powerBand(C) : '')
      + (E.kit || C?.kit ? row('Pressão do turbo', E.kit ? E.maxBar : 0, C ? (C.kit ? C.maxBar : 0) : null, higher, ' bar', 2) : '')
      + row('Corte de giro', E.limiter, C?.limiter, higher, ' rpm')
      + row('Peso/potência', mass / nowFig.powerCv, afterFig && mass / afterFig.powerCv, lower, ' kg/cv', 1)
      + row('0–100 km/h', now.zeroTo100, after?.zeroTo100, lower, ' s', 1)
      + row('400 m', now.quarterMile, after?.quarterMile, lower, ' s', 1)
      + row('Vel. máxima', now.topSpeed, after?.topSpeed, higher, ' km/h')
      + text('Peso · tração', `${mass} kg · ${drive}`, `${mass} kg · ${drive}`)
      + '</tbody></table>';
    $('perf-dyno').innerHTML = dynoSvg(E, C);
    $('perf-engine').innerHTML = this.#enginePanel(E);
    $('perf-turbo').innerHTML = this.#turboCards(config, setup, E);
    $('perf-parts').innerHTML = this.#partsSection(config, setup, E);
    $('perf-nitro').innerHTML = this.#nitroCards(config, setup,
      `+${spec.nitroShotCv} cv com o botão (acima de ${E.nitroFromRpm.toLocaleString('pt-BR')} rpm)`);
  }

  /** Motor atual: ficha, carga em cada peça interna e o que está limitando a potência. */
  #enginePanel(E) {
    const s = E.spec;
    const fuel = E.fx.efi ? 'injeção eletrônica (convertido)' : E.carb ? 'carburador' : E.cis ? 'injeção mecânica' : 'injeção eletrônica';
    const induction = E.kit ? (E.level ? `${TURBO_TEXT[E.level].name.toLowerCase()} · ${fmt(E.maxBar, 2)} bar` : `turbo de fábrica · ${fmt(E.maxBar, 2)} bar`) : 'aspirado';
    const bars = STRESS.map(([k, name]) => {
      const v = E.stress[k], cls = v > 1 ? 'bad' : v > 0.85 ? 'warn' : 'ok';
      return `<div class="perf-stress ${cls}" title="Torque pedido ÷ torque que a peça aguenta (${Math.round(E.mech[k])} N·m)">`
        + `<span>${name}</span><span class="perf-bar"><i style="width:${Math.min(100, v * 100).toFixed(0)}%"></i></span><b>${Math.round(v * 100)}%</b></div>`;
    }).join('');
    const warn = [];
    if (E.limitedBy.length) warn.push(['bad', `Torque cortado em ${Math.round(E.torqueCap)} N·m: o motor pede mais do que ${E.limitedBy.map(k => LIMIT_NAMES[k]).join(', ')} aguenta${E.limitedBy.length > 1 ? 'm' : ''}. Peças forjadas aguentam mais.`]);
    if (E.fuelLimitedFrom) warn.push(['bad', `Falta combustível a partir de ${E.fuelLimitedFrom.toLocaleString('pt-BR')} rpm (${E.fuelBy}): a mistura empobrece e a potência para de subir.`]);
    if (E.knockMax > 0.02) warn.push(['warn', `Detonação: a ECU atrasa o ponto e perde até ${Math.round(E.knockMax * 100)}% de torque. Intercooler, menos pressão ou pistões de baixa compressão aliviam.`]);
    if (E.chokeFrom) warn.push(['warn', `O compressor chega no limite a partir de ${E.chokeFrom.toLocaleString('pt-BR')} rpm: a pressão cai em giro alto (turbina pequena para o motor).`]);
    for (const issue of E.issues) warn.push(['info', issue.text]);
    return `<div class="perf-engine"><div class="perf-spec"><b>${s.name}</b><span>${fmt(E.liters, 1)} L · ${s.cylinders} cil. · taxa ${fmt(E.compression, 1)}:1 · ${fuel} · ${induction}</span>`
      + `<span>Corte em ${E.limiter.toLocaleString('pt-BR')} rpm · limite mecânico ${E.mechRpm.toLocaleString('pt-BR')} rpm${E.kit ? ` · ar na admissão até ${Math.round(E.iatMax - 273)} °C` : ''}</span></div>`
      + `<div class="perf-stresses">${bars}</div>`
      + (warn.length ? `<ul class="perf-warn">${warn.map(([c, t]) => `<li class="${c}">${t}</li>`).join('')}</ul>` : '')
      + '</div>';
  }

  /** Turbo: original (ou o de fábrica) e os três kits, montados com as peças atuais; e a pressão na ECU. */
  #turboCards(config, setup, E) {
    const cat = this.catalog, stock = config.engine.turbo;
    const cards = [0, 1, 2, 3].map(level => {
      const key = 'turbo:' + level, installed = setup.turbo === level, paid = level <= setup.turboOwned;
      const s = { ...setup, turbo: level, boost: installed ? setup.boost : undefined };
      const T = engineFor(config, s), perf = estimatePerformance(config, s);
      const cost = this.#turboCost(setup, level), full = fullBoostRpm(T);
      const tag = installed ? ['Instalado', 'ok'] : level && paid && this.online ? ['Disponível', 'info'] : level ? ['Não instalado', ''] : ['', ''];
      const name = level ? cat.turbo.find(t => t.level === level)?.name || TURBO_TEXT[level].name : 'Original';
      const description = level ? TURBO_TEXT[level].description
        : stock ? `Turbo original: ${stock.kit.size}, wastegate a ${fmt(stock.bar, 2)} bar.` : TURBO_TEXT[0].description;
      const gain = (T.kit ? `${fmt(T.maxBar, 2)} bar${full ? ` (cheio a ${full.toLocaleString('pt-BR')} rpm)` : ''} · ` : 'Aspirado · ')
        + `${T.peak.powerCv.toFixed(0)} cv · 0–100 ${fmt(perf.zeroTo100)} s · ${Math.round(perf.topSpeed)} km/h`;
      const action = installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
        : `<button type="button" class="btn-small perf-act" data-act="${key}">${level ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Voltar ao original'}</button>`;
      return this.#card(key, name, description, tag, gain, action, installed);
    });
    if (E.kit) cards.push(this.#boostCard(setup, E));
    return cards.join('');
  }

  /** Pressão do turbo: a da wastegate do kit, ou ajustada na ECU programável (controle eletrônico). */
  #boostCard(setup, E) {
    const tune = E.ecu === 2, max = E.kit.maxBar;
    const value = typeof setup.boost === 'number' && tune ? Math.min(max, Math.max(0.2, setup.boost)) : E.wastegate;
    const tag = tune ? ['ECU programável', 'info'] : ['Precisa da ECU programável', ''];
    const short = E.maxBar < E.boostTarget - 0.05;
    const gain = `Pressão alcançada: ${fmt(E.maxBar, 2)} bar${short ? ' (a turbina não sustenta o alvo: precisa de mais giro ou de um kit maior)' : ''}`;
    const extra = `<div class="perf-boost"><input type="range" id="perf-boost" min="0.2" max="${max}" step="0.05" value="${value}"${tune ? '' : ' disabled'} aria-label="Pressão do turbo">`
      + `<output id="perf-boost-val">${fmt(value, 2)} bar</output></div>`;
    const action = tune && typeof setup.boost === 'number'
      ? `<button type="button" class="btn-small perf-act" data-act="boost:reset">Voltar à wastegate (${fmt(E.wastegate, 2)} bar)</button>` : '';
    return this.#card('boost', 'Pressão do turbo',
      `A wastegate ${E.level ? 'do kit ' : ''}segura ${fmt(E.wastegate, 2)} bar. Com a ECU programável a pressão é controlada eletronicamente até ${fmt(max, 2)} bar: mais pressão dá mais torque, mas esquenta o ar, aumenta a detonação e a carga nas peças internas.`,
      tag, gain, action, false, extra);
  }

  /** Preparação do motor, por grupo. */
  #partsSection(config, setup, E) {
    let html = '';
    for (const group of PART_GROUPS) {
      const cats = PART_CATEGORIES.filter(c => c.group === group.id);
      if (!cats.length) continue;
      html += `<div class="section-title">${group.name}</div><div class="perf-items">`
        + cats.map(c => this.#partCard(config, setup, E, c)).join('') + '</div>';
    }
    return html;
  }

  /** Categoria de peça: as opções (original, 1, 2) com o ganho no pico, e a escolhida em detalhe. */
  #partCard(config, setup, E, c) {
    const spec = config.engine, turbo = !!E.kit, installed = setup.parts[c.id] || 0;
    const [kind, id, option] = (this.compareKey || '').split(':');
    const focus = kind === 'part' && id === c.id ? +option : installed;
    const builds = c.options.map((_, i) => i === installed ? E : engineFor(config, withPart(setup, c.id, i)));
    const chips = c.options.map((o, i) => {
      const status = i === installed ? 'instalado' : signed(builds[i].peak.powerCv - E.peak.powerCv, 'cv');
      return `<button type="button" class="perf-opt${i === installed ? ' inst' : ''}${i === focus ? ' sel' : ''}" data-opt="part:${c.id}:${i}">`
        + `${partName(o, spec, turbo)}<small>${status}</small></button>`;
    }).join('');
    const F = builds[focus], key = `part:${c.id}:${focus}`;
    let gain = '';
    if (focus !== installed) {
      gain = `${signed(F.peak.powerCv - E.peak.powerCv, 'cv')} · ${signed(F.peak.torque - E.peak.torque, 'N·m')} no pico`
        + (F.limiter !== E.limiter ? ` · corte ${F.limiter.toLocaleString('pt-BR')} rpm` : '');
      const notes = F.issues.filter(i => i.part === c.id && !E.issues.some(j => j.text === i.text));
      if (notes.length) gain += `<span class="perf-note">${notes.map(i => i.text).join(' ')}</span>`;
    }
    const cost = this.#partCost(setup, c.id, focus);
    const action = focus === installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
      : `<button type="button" class="btn-small perf-act" data-act="${key}">${focus ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Voltar ao original'}</button>`;
    const tag = installed ? ['Preparado', 'ok'] : ['Original', ''];
    return this.#card(key, partName(c, spec, turbo), c.options[focus].description, tag, gain, action, installed > 0, `<div class="perf-opts">${chips}</div>`);
  }

  // ------------------------------------------------------------------ física antiga

  /** Configuração da peça escolhida (para a coluna "depois"). */
  #compareLegacy(setup) {
    let key = this.compareKey;
    if (!/^(turbo:[0-3]|kit|tank)$/.test(key || '')) key = null;   // peça de motor/pressão: só nos carros modelados
    if (!key) key = setup.turbo < 3 ? 'turbo:' + (setup.turbo + 1) : !setup.nitroKit ? 'kit' : null;
    if (!key || key === 'tank') return null;
    if (key === 'kit') return { key, label: 'com nitro', turbo: setup.turbo, nitroKit: true, nitro: true };
    const level = +key.split(':')[1];
    if (level === setup.turbo) return null;
    return { key, label: TURBO_LEVELS[level].short.toLowerCase(), turbo: level, nitroKit: setup.nitroKit, nitro: false };
  }

  #renderLegacy(config, setup) {
    const cat = this.catalog, tn = config.tuning;
    const now = estimatePerformance(config, setup);
    const nowFig = peakFigures(config, tuningFor(config, setup));
    const cmp = this.#compareLegacy(setup);
    const after = cmp && estimatePerformance(config, cmp, { nitro: cmp.nitro });
    const afterFig = cmp && peakFigures(config, tuningFor(config, cmp), cmp.nitro);
    const row = (label, a, b, better, unit = '', digits = 0) => {
      const delta = b == null || a == null ? null : b - a;
      const cls = delta == null || Math.abs(delta) < 10 ** -digits / 2 ? '' : (better(delta) ? ' up' : ' down');
      return `<tr><th>${label}</th><td>${fmt(a, digits)}${unit}</td>${cmp ? `<td class="after${cls}">${fmt(b, digits)}${unit}</td>` : ''}</tr>`;
    };
    const higher = d => d > 0, lower = d => d < 0;
    $('perf-stats').innerHTML = `<table class="perf-table"><thead><tr><th></th><th>Atual</th>${cmp ? `<th>${cmp.label}</th>` : ''}</tr></thead><tbody>`
      + row('Potência', nowFig.powerCv, afterFig?.powerCv, higher, ' cv')
      + row('Torque', nowFig.torque, afterFig?.torque, higher, ' N·m')
      + row('0–100 km/h', now.zeroTo100, after?.zeroTo100, lower, ' s', 1)
      + row('Vel. máxima', now.topSpeed, after?.topSpeed, higher, ' km/h')
      + `<tr><th>Peso</th><td>${config.physics.mass} kg</td>${cmp ? `<td class="after">${config.physics.mass} kg</td>` : ''}</tr>`
      + `<tr><th>Tração</th><td>${tn.drivetrain === 'FWD' ? 'Dianteira' : 'Traseira'}</td>${cmp ? `<td class="after">${tn.drivetrain === 'FWD' ? 'Dianteira' : 'Traseira'}</td>` : ''}</tr>`
      + '</tbody></table>';

    // turbo: original + três níveis
    const turbo = [0, 1, 2, 3].map(level => {
      const key = 'turbo:' + level, info = level ? cat.turbo.find(t => t.level === level) : null;
      const installed = setup.turbo === level, paid = level <= setup.turboOwned;
      const perf = estimatePerformance(config, { turbo: level, nitroKit: setup.nitroKit });
      const fig = peakFigures(config, tuningFor(config, { turbo: level }));
      const cost = this.#turboCost(setup, level);
      const tag = installed ? ['Instalado', 'ok'] : level && paid && this.online ? ['Disponível', 'info'] : level ? ['Não instalado', ''] : ['', ''];
      const gain = level
        ? `+${fmt(tn.turbo.bar[level - 1], 2)} bar · ${fig.powerCv} cv · 0–100 ${fmt(perf.zeroTo100)} s · ${Math.round(perf.topSpeed)} km/h`
        : `${tn.turbo.stockBar ? 'Turbo de fábrica · ' : 'Aspirado · '}${fig.powerCv} cv · 0–100 ${fmt(perf.zeroTo100)} s · ${Math.round(perf.topSpeed)} km/h`;
      const action = installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
        : `<button type="button" class="btn-small perf-act" data-act="${key}">${level ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Voltar ao original'}</button>`;
      return this.#card(key, level ? info.name : 'Original', level ? info.description : 'Motor como veio de fábrica.', tag, gain, action, installed);
    }).join('');

    $('perf-dyno').innerHTML = '';
    $('perf-engine').innerHTML = '';
    $('perf-parts').innerHTML = '';
    $('perf-turbo').innerHTML = turbo;
    $('perf-nitro').innerHTML = this.#nitroCards(config, setup, `+${Math.round(tn.nitro.gain * 100)}% de torque com o botão`);
  }

  // ------------------------------------------------------------------ ultra propulsores (caminhão)

  /** Os quatro níveis (e "sem propulsores"): velocidade máxima, arrancada e o consumo de diesel com o jato. */
  #thrusterCards(config, setup) {
    const cat = this.catalog.thrusters?.levels || OFFLINE_CATALOG.thrusters.levels;
    const base = config.fuel ? `${config.fuel.highwayKmL.toLocaleString('pt-BR')} km/l` : '';
    return [0, 1, 2, 3, 4].map(level => {
      const key = 'jet:' + level, installed = setup.thrusters === level, paid = level <= setup.thrustersOwned;
      const info = level ? cat.find(t => t.level === level) : null;
      const name = info?.name || THRUSTER_TEXT[level].name, description = info?.description || THRUSTER_TEXT[level].description;
      const tag = installed ? ['Instalado', 'ok'] : level && paid && this.online ? ['Disponível', 'info'] : level ? ['Não instalado', ''] : ['', ''];
      let gain;
      if (level) {
        const lv = THRUSTER_LEVELS[level], perf = estimatePerformance(config, { thrusters: level }, { thrusters: true, maxSeconds: 60 });
        const cruise = thrusterCruise(config, level), coupled = thrusterCruise(config, level, true);
        gain = `<span class="perf-jet" style="--jet:${lv.color}">até ${lv.topSpeedKmh} km/h</span> · 0–100 ${fmt(perf.zeroTo100)} s · 400 m ${fmt(perf.quarterMile)} s`
          + `<span class="perf-note">Diesel com o jato: até ${Math.round(cruise.fullLph).toLocaleString('pt-BR')} L/h acelerando; `
          + `~${Math.round(cruise.lph).toLocaleString('pt-BR')} L/h a ${lv.topSpeedKmh} km/h (${fmt(cruise.kmL, 2)} km/l; com a carreta ${fmt(coupled.kmL, 2)} km/l)`
          + `${base ? `. Sem o jato: ${base} na estrada` : ''}.</span>`;
      } else {
        const perf = estimatePerformance(config, {});
        gain = `Só o motor: ${Math.round(perf.topSpeed)} km/h · 0–100 ${fmt(perf.zeroTo100)} s`;
      }
      const cost = this.#thrusterCost(setup, level);
      const action = installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
        : `<button type="button" class="btn-small perf-act" data-act="${key}">${level ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Tirar os propulsores'}</button>`;
      return this.#card(key, name, description, tag, gain, action, installed);
    }).join('');
  }

  // ------------------------------------------------------------------ comum

  /** Kit de nitro e cilindro. */
  #nitroCards(config, setup, boostText) {
    const cat = this.catalog, tn = config.tuning;
    const kitPerf = estimatePerformance(config, { ...setup, nitroKit: true }, { nitro: true });
    const kitTag = setup.nitroKit ? ['Instalado', 'ok'] : ['Não instalado', ''];
    const kitAction = setup.nitroKit ? '' : this.online ? this.#buyButton('kit', `Comprar · ${coins(cat.nitroKit.price)}`, cat.nitroKit.price)
      : `<button type="button" class="btn-small perf-act" data-act="kit">Instalar</button>`;
    const kit = this.#card('kit', cat.nitroKit.name, cat.nitroKit.description, kitTag,
      `${boostText} · 0–100 ${fmt(kitPerf.zeroTo100)} s · ${Math.round(kitPerf.topSpeed)} km/h`, kitAction, setup.nitroKit);
    const charge = setup.nitroKit ? Math.min(tn.nitro.tankKg, setup.nitro) : 0, full = charge >= tn.nitro.tankKg - 0.005;
    const tankTag = !setup.nitroKit ? ['Não instalado', ''] : charge > NITRO_EMPTY ? ['Disponível', 'info'] : ['Esgotado', 'bad'];
    const price = this.#tankPrice(config);
    const tankAction = !setup.nitroKit ? `<button type="button" class="btn-small perf-act" disabled>Precisa do kit</button>`
      : full ? `<button type="button" class="btn-small perf-act" disabled>Cheio</button>`
        : price ? this.#buyButton('tank', `Comprar cilindro · ${coins(price)}`, price)
          : `<button type="button" class="btn-small perf-act" data-act="tank">Encher</button>`;
    const pct = Math.round(charge / tn.nitro.tankKg * 100);
    const tank = this.#card('tank', cat.nitroTank.name, cat.nitroTank.description, tankTag,
      `${fmt(tn.nitro.tankKg)} kg · ~${Math.round(tn.nitro.tankKg / tn.nitro.flowKgS)} s de nitro`
      + `<span class="perf-charge"><i style="width:${pct}%"></i></span><span class="perf-kg">${fmt(charge)} de ${fmt(tn.nitro.tankKg)} kg</span>`,
      tankAction, false);
    return kit + tank;
  }

  #card(key, name, description, [tag, tagClass], gain, action, on, extra = '') {
    const selected = this.compareKey === key ? ' sel' : '';
    return `<div class="perf-item${on ? ' on' : ''}${selected}" data-key="${key}">`
      + `<div class="perf-top"><b>${name}</b>${tag ? `<span class="perf-tag ${tagClass}">${tag}</span>` : ''}</div>`
      + extra + `<div class="perf-desc">${description}</div>${gain ? `<div class="perf-gain">${gain}</div>` : ''}`
      + (action ? `<div class="perf-actions">${action}</div>` : '') + '</div>';
  }

  /** Botão de compra: o primeiro clique pede confirmação (moedas não são gastas por engano). */
  #buyButton(key, label, cost) {
    const asking = this.confirm?.key === key && this.confirm.until > performance.now();
    const short = this.game.session.coins < cost;
    return `<button type="button" class="btn-small perf-act buy${asking ? ' confirm' : ''}" data-act="${key}" data-cost="${cost}"${short ? ' disabled title="Moedas insuficientes"' : ''}>`
      + (asking ? `Confirmar −${cost.toLocaleString('pt-BR')}?` : label) + '</button>';
  }

  async #click(e) {
    if (e.target.closest('.perf-boost')) return;        // o controle da pressão se aplica sozinho (change)
    const opt = e.target.closest('button.perf-opt');
    if (opt) {
      this.compareKey = opt.dataset.opt;
      this.render();
      return;
    }
    const button = e.target.closest('button.perf-act');
    const card = e.target.closest('.perf-item');
    if (!button) {
      if (card && card.dataset.key !== this.compareKey) this.compareKey = card.dataset.key, this.render();
      return;
    }
    if (button.disabled || this.busy) return;
    const key = button.dataset.act, cost = +button.dataset.cost || 0;
    if (card) this.compareKey = card.dataset.key;
    if (cost > 0 && !(this.confirm?.key === key && this.confirm.until > performance.now())) {
      this.confirm = { key, until: performance.now() + CONFIRM_MS };
      this.render();
      setTimeout(() => { if (this.confirm?.key === key && this.confirm.until <= performance.now()) this.confirm = null, this.render(); }, CONFIRM_MS + 50);
      return;
    }
    this.confirm = null;
    await this.#apply(key);
  }

  /**
   * Faz o serviço: online pela API (o servidor cobra), offline no navegador.
   * key: 'kit' | 'tank' | 'turbo:<nível>' | 'part:<categoria>:<opção>' | 'boost:<bar>' | 'boost:reset' | 'jet:<nível>'
   */
  async #apply(key) {
    const g = this.game, carId = g.carKey, config = g.vehicles.config;   // online: o id do carro; offline: o modelo
    const [kind, a, b] = key.split(':');
    $('perf-error').textContent = '';
    this.busy = true;
    try {
      let message;
      if (this.online) {
        const r = kind === 'kit' ? await g.api.nitroKit(carId)
          : kind === 'tank' ? await g.api.nitroTank(carId)
            : kind === 'part' ? await g.api.part(carId, a, +b)
              : kind === 'boost' ? await g.api.boost(carId, a === 'reset' ? null : +a)
                : kind === 'jet' ? await g.api.thrusters(carId, +a)
                  : await g.api.turbo(carId, +a);
        g.session.set(r.profile);
        g.hud.setCoins?.(r.profile.coins);
        message = r.cost ? `Serviço feito: −${r.cost} moedas` : kind === 'boost' ? 'Pressão ajustada' : 'Peça trocada';
      } else {
        const s = g.settings, t = s.tuning[carId] || (s.tuning[carId] = { turbo: 0, nitroKit: false, nitro: 0, parts: {} });
        if (kind === 'kit') t.nitroKit = true;
        else if (kind === 'tank') t.nitro = config.tuning.nitro.tankKg;
        else if (kind === 'part') {
          const next = withPart({ parts: normalizeParts(t.parts), boost: t.boost }, a, +b);
          t.parts = next.parts;
          if (next.boost === undefined) delete t.boost;
        } else if (kind === 'boost') {
          if (a === 'reset') delete t.boost;
          else t.boost = +a;
        } else if (kind === 'jet') {
          if (+a) t.thrusters = thrusterLevel(+a);
          else delete t.thrusters;
        } else {
          if (t.turbo !== +a) delete t.boost;      // outro kit, outra wastegate
          t.turbo = +a;
        }
        g.saveSettings();
        message = kind === 'boost' ? 'Pressão ajustada' : kind === 'jet' && !+a ? 'Propulsores retirados' : 'Peça instalada';
      }
      g.applyTuning();                 // física e nitro do carro na hora
      if (kind !== 'tank') g.mp.announceLook();   // turbo, peças e kit fazem parte da aparência na sala
      g.iface.toast(message, 'ok');
    } catch (err) {
      $('perf-error').textContent = err.message;
    } finally {
      this.busy = false;
      this.render();
    }
  }
}
