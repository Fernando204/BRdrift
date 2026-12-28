import { $ } from '../utils/Helpers.js';
import { isMotorcycle } from '../vehicles/registry.js';
import { carBadge } from './ClassBadge.js';
import { TURBO_LEVELS, tuningFor, peakFigures } from '../vehicles/Tuning.js';
import { estimatePerformance, estimateBraking, estimateGrip } from '../vehicles/PerformanceEstimate.js';
import { estimateConsumption } from '../vehicles/FuelModel.js';
import { NITRO_EMPTY } from '../systems/NitroSystem.js';
import { engineFor, dynoCurve, RPM_STEP } from '../vehicles/engine/EngineModel.js';
import { PART_GROUPS, PART_CATEGORIES, TURBO_TEXT, partName, normalizeParts, partCategory, setupKey } from '../vehicles/engine/Parts.js';
import { ENGINE_IDS, ENGINE_GROUPS, SIZE_NAMES, engineById, originalEngineId, swapId, originalEngineInfo } from '../vehicles/engine/Engines.js';
import { chassisFor } from '../vehicles/Chassis.js';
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

/** Categorias da oficina (abas) e as subcategorias de cada uma. */
const SUBS = {
  look: [['paint', 'Pintura'], ['body', 'Carroceria'], ['wheels', 'Rodas'], ['suspension', 'Suspensão e direção']],
  perf: [['engine', 'Motor'], ['turbo', 'Turbo'], ['ecu', 'Eletrônica'], ['nitro', 'Nitro'], ['transmission', 'Transmissão'], ['brakes', 'Freios'], ['tires', 'Pneus']],
};
/** Ícones (traço, 24×24) das subcategorias. */
const ICONS = {
  paint: '<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-4 2-4 4 0 1.5-1 2.5-2 3 3 1 7 0 8-3"/>',
  body: '<path d="M3 15l2-5c.4-1 1.3-1.6 2.3-1.6h9.4c1 0 1.9.6 2.3 1.6l2 5v3H3z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
  wheels: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>',
  suspension: '<path d="M12 2v3M12 19v3"/><path d="M7 5h10L7 8.5h10L7 12h10L7 15.5h10L7 19h10"/>',
  engine: '<path d="M4 10h3V8h6v2h3l2 2h2v5h-2l-2 2H8l-2-2H4z"/><path d="M9 8V5h4"/>',
  turbo: '<path d="M12 12a2 2 0 1 0 4 0 4 4 0 1 0-8 0 6 6 0 1 0 12 0 8 8 0 0 0-8-8"/>',
  ecu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  nitro: '<path d="M10 2h4M11 2v3h2V2"/><rect x="8" y="5" width="8" height="17" rx="3"/><path d="M8 11h8"/>',
  transmission: '<circle cx="6" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v10M12 7v10M18 7v5H6"/>',
  brakes: '<circle cx="11" cy="13" r="8"/><circle cx="11" cy="13" r="2.5"/><rect x="15" y="2.5" width="6" height="9" rx="2.5"/>',
  tires: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
};
const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id] || ''}</svg>`;

const CONFIRM_MS = 4000;
const fmt = (v, digits = 1) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const int = v => v == null || !Number.isFinite(v) ? '—' : Math.round(v).toLocaleString('pt-BR');
const coins = n => `<span class="coins">${n.toLocaleString('pt-BR')}</span>`;
const signed = (v, unit) => `${v > 0.5 ? '+' : v < -0.5 ? '−' : '±'}${Math.abs(Math.round(v))} ${unit}`;
const STRESS = [['pistons', 'Pistões'], ['rods', 'Bielas'], ['crank', 'Virabrequim']];
const LIMIT_NAMES = { pistons: 'pistões', rods: 'bielas', crank: 'virabrequim' };
const FUEL_SYSTEM = { carb: 'carburador', cis: 'injeção mecânica (K-Jetronic)', mpfi: 'injeção eletrônica multiponto', di: 'injeção direta' };
const LAYOUT = { I4: '4 cilindros em linha', I5: '5 cilindros em linha', I6: '6 cilindros em linha', V6: 'V6', F6: 'boxer de 6 cilindros', V8: 'V8', V10: 'V10', W12: 'W12', W16: 'W16' };
/** Peças de cada subcategoria da aba Desempenho (e da Suspensão, na Estética). */
const SUB_PARTS = {
  turbo: ['intercooler'], ecu: ['ecu'], transmission: ['gearbox', 'finalDrive', 'differential', 'clutch'],
  brakes: ['brakeDiscs', 'brakePads', 'brakeCalipers', 'brakeSystem', 'handbrake'], tires: ['tires'], suspension: ['suspension', 'steering'],
};
/** Grupos de preparação do motor na subcategoria Motor (o intercooler fica no Turbo e a ECU na Eletrônica). */
const ENGINE_PREP_GROUPS = ['air', 'head', 'bottom', 'fuel'];

/**
 * Barras da ficha comparativa: rótulo, chave da medida, unidade, casas, sentido (1 = mais é melhor) e
 * escala (0..1) para o tamanho da barra.
 */
const BARS = [
  ['Potência', 'power', 'cv', 0, 1, v => Math.sqrt(v / 1100)],
  ['Torque', 'torque', 'N·m', 0, 1, v => Math.sqrt(v / 1400)],
  ['Peso', 'mass', 'kg', 0, -1, v => v / 2200],
  ['0–100 km/h', 'zeroTo100', 's', 1, -1, v => 1 - (v - 2) / 18],
  ['Vel. máxima', 'top', 'km/h', 0, 1, v => v / 360],
  ['Frenagem 100–0', 'stop', 'm', 1, -1, v => 1 - (v - 24) / 40],
  ['Aderência', 'grip', 'g', 2, 1, v => (v - 0.8) / 0.75],
  ['Consumo urbano', 'kmlCity', 'km/l', 1, 1, v => v / 18],
  ['Consumo estrada', 'kmlRoad', 'km/l', 1, 1, v => v / 22],
];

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
 * atual (linha cheia) e da peça ou motor escolhido para comparar (tracejada).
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
 * Oficina completa (Auto Mecânica Pirapora): navegação por categorias e a parte de desempenho.
 *
 * Duas categorias, cada uma com subcategorias independentes:
 *  - ESTÉTICA: Pintura (cores e neon), Carroceria (body-kit), Rodas e Suspensão (altura e molas/amortecedores).
 *    Pintura, body-kit, rodas e altura são da Garage.js (carrinho com Confirmar); as molas são compradas aqui.
 *  - DESEMPENHO: Motor (motor instalado com ficha técnica e dinamômetro, troca de motor e preparação),
 *    Turbo, Eletrônica (ECU e pressão), Nitro e propulsores, Transmissão (câmbio, diferencial, embreagem),
 *    Freios (discos, pastilhas, pinças, sistema e freio de mão) e Pneus.
 *
 * Escolher uma peça (ou um motor) compara: a ficha do carro no topo mostra barras de antes e depois (potência,
 * torque, peso, 0–100, velocidade máxima, frenagem, aderência e consumo, medidos com a física do jogo) e o cartão
 * mostra nível atual e após, preço, prós e contras. Nada é número de enfeite: tudo vem da física (EngineModel,
 * Chassis, PhysicsSystem) e é o que o carro passa a fazer.
 *
 * Online, as compras vão para a conta (o servidor cobra e grava). Offline, tudo é de graça e fica no navegador
 * (Settings.tuning). Depois de cada mudança, a física do carro é atualizada e, numa sala, os outros ficam sabendo.
 */
export class PerformanceShop {
  constructor(game) {
    this.game = game;
    this.compareKey = null;     // peça escolhida para comparar (ex.: 'engine:gm_ls3_62', 'turbo:2', 'part:cam:1', 'kit')
    this.confirm = null;        // { key, until }: compra esperando o segundo clique
    this.busy = false;
    this.tab = 'look';          // 'look' (Estética) ou 'perf' (Desempenho)
    this.sub = { look: 'paint', perf: 'engine' };
    this.engineFilter = 'all';
    this.root = $('workshop-performance');
    this.view = $('perf-view');
    this.susp = $('ws-susp');
    for (const el of [this.root, this.susp]) {
      el?.addEventListener('click', e => this.#click(e));
      // pressão do turbo: mostra o valor enquanto arrasta e aplica ao soltar
      el?.addEventListener('input', e => {
        if (e.target.id === 'perf-boost') $('perf-boost-val').textContent = `${fmt(+e.target.value, 2)} bar`;
      });
      el?.addEventListener('change', e => {
        if (e.target.id === 'perf-boost' && !this.busy) this.#apply('boost:' + e.target.value);
      });
    }
    $('workshop-tabs')?.addEventListener('click', e => {
      const b = e.target.closest('button[data-tab]');
      if (b) this.setTab(b.dataset.tab);
    });
    $('ws-sub')?.addEventListener('click', e => {
      const b = e.target.closest('button[data-sub]');
      if (b) this.setSub(b.dataset.sub);
    });
  }

  /** Troca a categoria (as peças visuais continuam como estavam, inclusive a prévia da pintura). */
  setTab(tab) {
    if (this.moto) tab = 'look';
    this.tab = tab;
    this.compareKey = null;
    for (const b of document.querySelectorAll('#workshop-tabs button')) {
      b.classList.toggle('on', b.dataset.tab === tab);
      b.setAttribute('aria-selected', b.dataset.tab === tab);
    }
    const online = this.online;
    $('workshop-online').hidden = tab !== 'look' || !online;
    $('workshop-offline').hidden = tab !== 'look' || online;
    this.root.hidden = tab !== 'perf';
    this.render();
  }

  /** Troca a subcategoria da categoria atual. */
  setSub(sub) {
    this.sub[this.tab] = sub;
    this.compareKey = null;
    this.confirm = null;
    this.render();
    const body = this.root?.closest('.ws-corpo');
    if (body) body.scrollTop = 0;
  }

  /**
   * Abre a loja numa peça: categoria e subcategoria dela, já escolhida para comparar (nada é comprado).
   * @param key 'part:<categoria>:<opção>' | 'turbo:<nível>' | 'engine:<id>'
   */
  goTo(key) {
    const [kind, id] = key.split(':');
    const sub = kind === 'part' ? Object.keys(SUB_PARTS).find(s => SUB_PARTS[s].includes(id)) || 'engine' : kind;
    const tab = Object.keys(SUBS).find(t => SUBS[t].some(([s]) => s === sub));
    this.sub[tab] = sub;
    this.engineFilter = 'all';
    this.setTab(tab);
    this.compareKey = key;
    this.render();
    const root = tab === 'perf' ? this.root : this.susp;
    (root?.querySelector('.perf-item.sel') || root?.querySelector('.ws-detail') || root?.querySelector(`[data-opt="${key}"]`)?.closest('.perf-item'))?.scrollIntoView({ block: 'center' });
  }

  /** Quanto custa instalar agora: 0 se já é do jogador, undefined no modo offline (tudo liberado). */
  priceOf(key) {
    if (!this.online) return undefined;
    const [kind, a, b] = key.split(':'), setup = this.setup, config = this.game.vehicles.config;
    return kind === 'part' ? this.#partCost(setup, a, +b) : kind === 'turbo' ? this.#turboCost(setup, +a) : this.#engineCost(config, setup, a);
  }

  /** Moto na oficina: só a pintura. */
  get moto() { return isMotorcycle(this.game.vehicleId); }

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
        engine: look.engine || undefined, enginesOwned: look.enginesOwned || [],
        turbo: look.turbo | 0, turboOwned: look.turboOwned | 0, nitroKit: !!look.nitroKit, nitro: look.nitro || 0,
        parts: normalizeParts(look.parts), partsOwned: look.partsOwned || {}, boost: typeof look.boost === 'number' ? look.boost : undefined,
        thrusters: thrusterLevel(look.thrusters), thrustersOwned: thrusterLevel(look.thrustersOwned), lowering: look.lowering || 0,
        rimFront: look.rimFront ?? null, rimRear: look.rimRear ?? null,
      };
    }
    const t = g.settings.tuning[id] || {};
    return {
      engine: t.engine || undefined, enginesOwned: null,
      turbo: t.turbo | 0, turboOwned: 3, nitroKit: !!t.nitroKit, nitro: t.nitro || 0,
      parts: normalizeParts(t.parts), partsOwned: null, boost: typeof t.boost === 'number' ? t.boost : undefined,
      thrusters: thrusterLevel(t.thrusters), thrustersOwned: THRUSTER_LEVELS.length - 1, lowering: g.settings.lowering?.[id] ?? 0,
    };
  }

  open() {
    if (!this.root) return;
    this.compareKey = null;
    this.confirm = null;
    $('perf-error').textContent = '';
    this.setTab(this.tab);
  }

  // ------------------------------------------------------------------ preços e posse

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

  #partPrice(id, option) {
    return option ? this.catalog.parts?.categories?.find(c => c.id === id)?.prices?.[option - 1] ?? 0 : 0;
  }

  #partCost(setup, id, option) {
    return this.#ownsPart(setup, id, option) ? 0 : this.#partPrice(id, option);
  }

  /** Porte do cofre do carro (o do catálogo do servidor, ou o de vehicles.config.js offline). */
  #bay(config) {
    return this.game.session.carInfo?.(this.game.vehicleId)?.engineBay ?? config.engineBay?.size ?? 2;
  }

  /** Preço de instalar o motor no carro (motor + adaptação ao cofre), como o servidor calcula. */
  #enginePrice(config, id) {
    const e = this.catalog.engines?.list?.find(x => x.id === id);
    if (!e) return 0;
    const over = Math.max(0, e.size - this.#bay(config));
    return Math.round(e.price * (1 + (this.catalog.engines.adaptationFactor ?? 0.25) * over) / 10) * 10;
  }

  #engineCost(config, setup, id) {
    if (!this.online || !id || id === originalEngineId(config) || setup.enginesOwned?.includes(id)) return 0;
    return this.#enginePrice(config, id);
  }

  // ------------------------------------------------------------------ medidas (física do jogo, com cache)

  /** Números do carro com a configuração, todos medidos com a física (ver PerformanceEstimate e FuelModel). */
  #metrics(config, setup) {
    const key = config.name + '|' + setupKey(setup) + '|' + (setup.nitro === true ? 'n' : '');
    this.metricCache ||= new Map();
    let m = this.metricCache.get(key);
    if (m) return m;
    const t = tuningFor(config, setup), fig = peakFigures(config, t, setup.nitro === true);
    const perf = estimatePerformance(config, setup, { nitro: setup.nitro === true });
    const br = estimateBraking(config, setup), fuel = estimateConsumption(config, setup);
    m = {
      power: fig.powerCv, torque: fig.torque, mass: t.chassis.mass.total, front: t.chassis.mass.frontPct * 100,
      zeroTo100: perf.zeroTo100, top: perf.topSpeed, quarter: perf.quarterMile, stop: br.stop100, hb80: br.hb80, hbLocked: br.hbLocked,
      fadeStop: br.fadeStop, grip: estimateGrip(config, setup), kmlCity: fuel.city, kmlRoad: fuel.highway, chassis: t.chassis, tuning: t,
    };
    if (this.metricCache.size > 120) this.metricCache.clear();
    this.metricCache.set(key, m);
    return m;
  }

  /** Configuração da peça ou motor escolhido para comparar (coluna "depois", barras e linha tracejada). */
  #compareSetup(config, setup) {
    const key = this.compareKey;
    if (!key || key === 'tank' || key === 'boost') return null;
    if (key === 'kit') return setup.nitroKit ? null : { ...setup, label: 'Com nitro', nitroKit: true, nitro: true };
    const [kind, id, option] = key.split(':');
    if (kind === 'engine') {
      const target = swapId(config, id) || undefined;
      return target === (swapId(config, setup.engine) || undefined) ? null : { ...setup, engine: target, boost: undefined, label: 'Com o motor' };
    }
    if (kind === 'turbo') {
      const level = +id;
      return level === setup.turbo ? null : { ...setup, turbo: level, boost: undefined, label: TURBO_LEVELS[level].short };
    }
    if (kind === 'part') return (setup.parts[id] || 0) === +option ? null : { ...withPart(setup, id, +option), label: 'Depois' };
    return null;
  }

  // ------------------------------------------------------------------ desenho

  render() {
    const config = this.game.vehicles.config;
    if (!this.root || !config?.tuning) return;
    const setup = this.setup, moto = this.moto;
    $('workshop-tabs').hidden = $('ws-stats').hidden = moto;
    this.#renderNav();
    if (!moto) $('ws-stats').innerHTML = this.#statsPanel(config, setup);
    if (this.tab === 'look') {
      const sub = moto ? 'paint' : this.sub.look;
      for (const el of document.querySelectorAll('#workshop-online [data-sub], #workshop-offline [data-sub]')) el.hidden = el.dataset.sub !== sub;
      this.susp.hidden = sub !== 'suspension';
      this.susp.innerHTML = sub === 'suspension' ? this.#suspensionView(config, setup) : '';
      return;
    }
    this.susp.hidden = true;
    const sub = this.sub.perf, E = engineFor(config, setup);
    const views = {
      engine: () => this.#engineView(config, setup, E),
      turbo: () => this.#turboView(config, setup, E),
      ecu: () => this.#ecuView(config, setup, E),
      nitro: () => this.#nitroView(config, setup, E),
      transmission: () => this.#transmissionView(config, setup, E),
      brakes: () => this.#brakesView(config, setup, E),
      tires: () => this.#tiresView(config, setup, E),
    };
    this.view.innerHTML = (views[sub] || views.engine)();
  }

  #renderNav() {
    const subs = this.moto ? SUBS.look.slice(0, 1) : SUBS[this.tab], now = this.moto ? 'paint' : this.sub[this.tab];
    $('ws-sub').innerHTML = subs.map(([id, name]) =>
      `<button type="button" role="tab" data-sub="${id}" class="${now === id ? 'on' : ''}" aria-selected="${now === id}">${icon(id)}<span>${name}</span></button>`).join('');
  }

  /**
   * Painel fixo do lado direito da tela, sempre visível na oficina (as duas categorias): o resumo do carro e a ficha
   * comparativa com todos os atributos; escolhendo uma peça ou um motor, as barras mostram o depois por cima.
   */
  #statsPanel(config, setup) {
    const cmp = this.#compareSetup(config, setup);
    const hint = cmp ? '' : '<p class="ws-stats-hint">Escolha uma peça ou um motor para comparar antes e depois.</p>';
    return `<div class="ws-stats-head"><b>${config.name}</b></div>`
      + `<div class="ws-sheet">${this.#sheet(config, setup, cmp)}</div>` + this.#bars(config, setup, cmp) + hint;
  }

  /** Resumo do carro: motor, classe nas corridas (com a peça escolhida, antes e depois), potência, peso e distribuição, tração. */
  #sheet(config, setup, cmp) {
    const id = this.game.vehicleId, now = carBadge(id, setup), after = cmp ? carBadge(id, cmp) : now;
    const badge = `<span title="Classe e nota nas corridas">${now}${after === now ? '' : ' → ' + after}</span>`;
    const t = tuningFor(config, setup), c = t.chassis, E = t.engine, fig = peakFigures(config, t);
    const name = E ? E.spec.name : originalEngineInfo(config).name;
    const drive = config.tuning.drivetrain === 'FWD' ? 'tração dianteira' : 'tração traseira';
    const swapped = swapId(config, setup.engine) ? '<span class="perf-tag info">motor trocado</span>' : '';
    return `<div class="ws-sheet-row"><span class="ws-ico">${icon('engine')}</span><b>${name}</b>${swapped}${badge}</div>`
      + `<div class="ws-sheet-row muted small"><span>${int(fig.powerCv)} cv · ${int(fig.torque)} N·m</span><span>${int(c.mass.total)} kg · ${fmt(c.mass.frontPct * 100, 0)}% na frente · ${drive}</span></div>`;
  }

  /**
   * Ficha comparativa: uma barra por atributo, a atual cheia e a de depois (peça escolhida) por cima, verde se
   * melhora e vermelha se piora, com os números.
   */
  #bars(config, setup, cmp, only) {
    const now = this.#metrics(config, setup), after = cmp && this.#metrics(config, cmp);
    const rows = BARS.filter(r => !only || only.includes(r[1])).map(([label, key, unit, digits, sense, scale]) => {
      const a = now[key], b = after?.[key];
      const w = v => v == null || !Number.isFinite(v) ? 0 : Math.max(2, Math.min(100, scale(v) * 100));
      const delta = b == null || a == null ? 0 : b - a;
      const tiny = Math.abs(delta) < 0.5 * 10 ** -digits;
      const cls = tiny || !after ? '' : delta * sense > 0 ? 'up' : 'down';
      const val = v => (digits ? fmt(v, digits) : int(v));
      return `<div class="ws-bar ${cls}"><span class="lbl">${label}</span>`
        + `<span class="track"><i class="now" style="width:${w(a).toFixed(1)}%"></i>${after ? `<i class="after" style="width:${w(b).toFixed(1)}%"></i>` : ''}</span>`
        + `<span class="val">${val(a)}${after && !tiny ? ` <b>→ ${val(b)}</b>` : ''} <small>${unit}</small></span></div>`;
    }).join('');
    const legend = after ? `<div class="ws-bars-legend"><span><i class="now"></i>atual</span><span><i class="after"></i>${cmp.label || 'depois'}</span><span class="muted">medido na física do jogo</span></div>` : '';
    return `<div class="ws-bars">${rows}${legend}</div>`;
  }

  // ------------------------------------------------------------------ Motor

  /** Ficha técnica de um motor (no carro: peso no conjunto, consumo e distribuição com ele). */
  #engineSheet(config, E, setup) {
    const s = E.spec, m = this.#metrics(config, setup);
    const fuel = E.fx.efi && E.carb ? 'injeção eletrônica (convertido)' : FUEL_SYSTEM[s.fuelSystem] || 'injeção eletrônica';
    const induction = E.kit ? `turbo ${E.level ? `(kit ${TURBO_TEXT[E.level].name.toLowerCase()})` : `de fábrica (${E.kit.size})`} · ${fmt(E.maxBar, 2)} bar` : 'aspirado';
    const kgfm = E.peak.torque / 9.80665;
    const rows = [
      ['Configuração', `${LAYOUT[s.layout] || s.layout} · ${s.cylinders} cil.`],
      ['Cilindrada', `${fmt(E.liters, 1)} L (${int(E.liters * 1000)} cm³)`],
      ['Diâmetro × curso', `${fmt(s.bore, 1)} × ${fmt(s.stroke, 1)} mm`],
      ['Taxa de compressão', `${fmt(E.compression, 1)}:1`],
      ['Alimentação', fuel],
      ['Aspiração', induction],
      ['Potência', `${int(E.peak.powerCv)} cv <small>a ${int(E.peak.powerRpm)} rpm</small>`],
      ['Torque', `${int(E.peak.torque)} N·m <small>(${fmt(kgfm, 1)} kgfm) a ${int(E.peak.torqueRpm)} rpm</small>`],
      ['Faixa de força', powerBand(E)],
      ['Corte de giro', `${int(E.limiter)} rpm`],
      ['Peso do conjunto', `${int(s.weight ?? originalEngineInfo(config).weight)} kg · porte ${SIZE_NAMES[s.size ?? 2] || ''}`],
      ['Consumo no carro', `${fmt(m.kmlCity)} km/l cidade · ${fmt(m.kmlRoad)} km/l estrada`],
    ];
    return `<dl class="ws-spec">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`
      + (s.ref?.source ? `<p class="ws-source">Referência: ${s.ref.source}</p>` : '');
  }

  #engineView(config, setup, E) {
    const cmp = this.#compareSetup(config, setup), C = cmp && engineFor(config, cmp);
    let html = '';
    html += `<div class="section-title"><span class="ws-st">${icon('engine')}Motor instalado</span></div>`;
    if (E) {
      html += `<div class="ws-card"><div class="ws-card-head"><b>${E.spec.name}</b><span class="muted small">${E.spec.brand || ''}${E.spec.from ? ` · ${E.spec.from}` : ''}</span></div>`
        + this.#engineSheet(config, E, setup) + dynoSvg(E, C) + '</div>'
        + this.#enginePanel(E, config, setup);
    } else {
      const o = originalEngineInfo(config);
      html += `<div class="ws-card"><div class="ws-card-head"><b>${o.name}</b><span class="muted small">motor original</span></div>`
        + `<p class="perf-desc">Diesel original com a curva de torque antiga do jogo: sem preparação nem ajuste. Para preparar, troque o motor (qualquer motor da lista cabe no cofre do caminhão).</p>`
        + `<dl class="ws-spec"><dt>Peso do conjunto</dt><dd>${int(o.weight)} kg</dd><dt>Torque</dt><dd>${int(config.physics.maxTorque)} N·m (curva do jogo)</dd></dl></div>`;
    }
    html += this.#swapSection(config, setup, E);
    if (E) {
      html += `<div class="section-title">Preparação do motor <span class="muted small perf-hint">as peças compradas valem para o motor instalado</span></div>`;
      for (const group of PART_GROUPS.filter(g => ENGINE_PREP_GROUPS.includes(g.id))) {
        const cats = PART_CATEGORIES.filter(c => c.group === group.id);
        html += `<div class="ws-group">${group.name}</div><div class="perf-items">` + cats.map(c => this.#partCard(config, setup, E, c)).join('') + '</div>';
      }
    }
    return html;
  }

  /** Troca de motor: filtro por tipo, lista com os números de série e o escolhido em detalhe (ficha e compatibilidade). */
  #swapSection(config, setup, E) {
    const orig = originalEngineId(config), installed = swapId(config, setup.engine) || orig;
    const [kind, focusId] = (this.compareKey || '').split(':');
    const focus = kind === 'engine' ? focusId || orig || '' : null;
    const filters = [['all', 'Todos'], ...ENGINE_GROUPS.map(g => [g.id, g.name])];
    const ids = ENGINE_IDS.filter(id => {
      if (this.engineFilter === 'all') return true;
      const g = ENGINE_GROUPS.find(x => x.id === this.engineFilter);
      return g.test(engineById(id));
    });
    let html = `<div class="section-title">Troca de motor <span class="muted small perf-hint">${ENGINE_IDS.length} motores · qualquer motor em qualquer carro</span></div>`
      + `<div class="ws-filter">${filters.map(([id, name]) => `<button type="button" data-filter="${id}" class="${this.engineFilter === id ? 'on' : ''}">${name}</button>`).join('')}</div>`;
    const row = id => {
      const spec = engineById(id), stock = engineFor(config, { engine: id });
      const isOrig = id === orig, on = id === installed;
      const owned = isOrig || !this.online || setup.enginesOwned?.includes(id);
      const status = on ? '<span class="perf-tag ok">Instalado</span>' : isOrig ? '<span class="perf-tag">Original</span>'
        : owned && this.online ? '<span class="perf-tag info">Comprado</span>' : this.online ? coins(this.#enginePrice(config, id)) : '';
      return `<button type="button" class="ws-eng${on ? ' on' : ''}${focus === id ? ' sel' : ''}" data-engine="${id}">`
        + `<span class="n"><b>${spec.name}</b><small>${spec.brand || ''}${spec.from ? ` · ${spec.from}` : ''}</small></span>`
        + `<span class="f">${int(stock.peak.powerCv)} cv<small>${int(stock.peak.torque)} N·m · ${int(spec.weight)} kg</small></span>`
        + `<span class="s">${status}</span></button>`;
    };
    if (!orig) {
      // caminhão: o diesel original não está na lista (não é modelado), mas dá para voltar a ele
      const on = !swapId(config, setup.engine);
      html += `<button type="button" class="ws-eng${on ? ' on' : ''}${focus === '' ? ' sel' : ''}" data-engine=""><span class="n"><b>${originalEngineInfo(config).name}</b><small>original</small></span>`
        + `<span class="f">${int(config.tuning.powerCv)} cv<small>${int(originalEngineInfo(config).weight)} kg</small></span><span class="s">${on ? '<span class="perf-tag ok">Instalado</span>' : '<span class="perf-tag">Original</span>'}</span></button>`;
    }
    html += `<div class="ws-eng-list">${ids.map(row).join('')}</div>`;
    if (focus !== null && focus !== undefined) html += this.#swapDetail(config, setup, E, focus || null);
    return html;
  }

  /** O motor escolhido na lista: ficha técnica no carro, compatibilidade, avisos e o botão. */
  #swapDetail(config, setup, E, id) {
    const target = swapId(config, id);
    const installed = (swapId(config, setup.engine) || null) === (target || null);
    const cmp = { ...setup, engine: target || undefined, boost: undefined };
    const T = engineFor(config, cmp), now = this.#metrics(config, setup), after = this.#metrics(config, cmp);
    const c = after.chassis, bay = this.#bay(config), spec = target ? engineById(target) : null;
    const notes = [];
    if (spec) {
      const over = Math.max(0, spec.size - bay);
      notes.push(['info', over
        ? `Maior que o cofre (porte ${SIZE_NAMES[spec.size]} num cofre ${SIZE_NAMES[bay]}): a oficina adapta subchassi, coxins e reforços (+${c.mass.adaptKg} kg, +${Math.round(over * (this.catalog.engines?.adaptationFactor ?? 0.25) * 100)}% no preço).`
        : 'Cabe no cofre sem adaptação: só coxins e chicote.']);
    }
    const dm = c.mass.total - now.mass;
    notes.push([Math.abs(dm) > 60 ? 'warn' : 'info', `Peso: ${signed(dm, 'kg')} (${int(after.mass)} kg) · ${fmt(after.front, 1)}% na frente (agora ${fmt(now.front, 1)}%). ${after.front > now.front + 1.5 ? 'Mais peso na frente: o carro tende a sair de frente e a traseira alivia.' : after.front < now.front - 1.5 ? 'Mais peso atrás: mais tração na traseira e a traseira mais "pêndulo".' : ''}`]);
    const torque = T ? T.peak.torque : config.physics.maxTorque;
    if (torque > c.clutch.cap) notes.push(['bad', `A embreagem instalada aguenta ${int(c.clutch.cap)} N·m e este motor faz ${int(torque)} N·m: ela patina e a força não chega às rodas. Troque a embreagem (Transmissão).`]);
    if (config.tuning.drivetrain === 'FWD' && torque > 2.2 * (now.torque || 1)) notes.push(['warn', 'Tração dianteira com muito torque: as rodas da frente patinam e o carro sai de frente na aceleração. Pneus melhores ajudam.']);
    if (after.stop > now.stop + 1) notes.push(['warn', `Mais peso para parar: a frenagem 100–0 piora para ${fmt(after.stop)} m. Considere os freios.`]);
    if (after.kmlCity < now.kmlCity * 0.8) notes.push(['info', `Bebe mais: ${fmt(after.kmlCity)} km/l na cidade (agora ${fmt(now.kmlCity)}).`]);
    else if (after.kmlCity > now.kmlCity * 1.15) notes.push(['info', `Mais econômico: ${fmt(after.kmlCity)} km/l na cidade (agora ${fmt(now.kmlCity)}).`]);
    const cost = this.#engineCost(config, setup, target);
    const label = target ? 'Instalar este motor' : 'Voltar ao motor original';
    const action = installed ? '<span class="perf-tag ok">Instalado</span>' : cost > 0 ? this.#buyButton(`engine:${target}`, `Comprar e instalar · ${coins(cost)}`, cost)
      : `<button type="button" class="btn-small perf-act" data-act="engine:${target || ''}">${target && this.online ? 'Instalar (já comprado)' : label}</button>`;
    const sheet = T ? this.#engineSheet(config, T, cmp) : `<p class="perf-desc">${originalEngineInfo(config).name}: o diesel original, com a curva antiga do jogo.</p>`;
    const name = T ? T.spec.name : originalEngineInfo(config).name;
    return `<div class="ws-card ws-detail"><div class="ws-card-head"><b>${name}</b><span class="muted small">${target ? `${spec.brand} · ${spec.from}` : 'motor original'}</span></div>`
      + `<div class="ws-levels"><span>Agora: <b>${E ? E.spec.name : originalEngineInfo(config).name}</b></span><span>Depois: <b>${name}</b></span></div>`
      + sheet + `<ul class="perf-warn">${notes.map(([k, t]) => `<li class="${k}">${t}</li>`).join('')}</ul>`
      + `<div class="perf-actions">${action}</div></div>`;
  }

  /** Motor atual: carga em cada peça interna e o que está limitando a potência. */
  #enginePanel(E, config, setup) {
    const bars = STRESS.map(([k, name]) => {
      const v = E.stress[k], cls = v > 1 ? 'bad' : v > 0.85 ? 'warn' : 'ok';
      return `<div class="perf-stress ${cls}" title="Torque pedido ÷ torque que a peça aguenta (${Math.round(E.mech[k])} N·m)">`
        + `<span>${name}</span><span class="perf-bar"><i style="width:${Math.min(100, v * 100).toFixed(0)}%"></i></span><b>${Math.round(v * 100)}%</b></div>`;
    }).join('');
    const warn = [];
    if (E.limitedBy.length) warn.push(['bad', `Torque cortado em ${Math.round(E.mechCap)} N·m: o motor pede mais do que ${E.limitedBy.map(k => LIMIT_NAMES[k]).join(', ')} aguenta${E.limitedBy.length > 1 ? 'm' : ''}. Peças forjadas aguentam mais.`]);
    if (E.ecuLimitedFrom) warn.push(['info', `A ECU segura o torque em ${Math.round(E.ecuCap)} N·m a partir de ${int(E.ecuLimitedFrom)} rpm (platô de fábrica). O remapeamento sobe o limite e a ECU programável tira (Eletrônica).`]);
    if (E.fuelLimitedFrom) warn.push(['bad', `Falta combustível a partir de ${int(E.fuelLimitedFrom)} rpm (${E.fuelBy}): a mistura empobrece e a potência para de subir.`]);
    if (E.knockMax > 0.02) warn.push(['warn', `Detonação: a ECU atrasa o ponto e perde até ${Math.round(E.knockMax * 100)}% de torque. Intercooler, menos pressão ou pistões de baixa compressão aliviam.`]);
    if (E.chokeFrom) warn.push(['warn', `O compressor chega no limite a partir de ${int(E.chokeFrom)} rpm: a pressão cai em giro alto (turbina pequena para o motor).`]);
    const clutch = chassisFor(config, setup).clutch.cap;
    const peak = Math.max(E.peak.torque, setup.nitroKit ? E.nitroPeak.torque : 0);
    if (peak > clutch) warn.push(['bad', `A embreagem aguenta ${int(clutch)} N·m e o motor faz ${int(peak)} N·m${setup.nitroKit ? ' (com nitro)' : ''}: ela patina. Troque a embreagem (Transmissão).`]);
    for (const issue of E.issues) warn.push(['info', issue.text]);
    return `<div class="perf-engine"><div class="perf-spec"><b>Carga nas peças internas</b><span>Limite mecânico ${int(E.mechRpm)} rpm${E.kit ? ` · ar na admissão até ${Math.round(E.iatMax - 273)} °C` : ''}</span></div>`
      + `<div class="perf-stresses">${bars}</div>`
      + (warn.length ? `<ul class="perf-warn">${warn.map(([c, t]) => `<li class="${c}">${t}</li>`).join('')}</ul>` : '')
      + '</div>';
  }

  // ------------------------------------------------------------------ Turbo, Eletrônica, Nitro

  #turboView(config, setup, E) {
    const cmp = this.#compareSetup(config, setup), C = E && cmp && engineFor(config, cmp);
    let html = '';
    if (E) html += dynoSvg(E, C);
    html += `<div class="section-title"><span class="ws-st">${icon('turbo')}Kits de turbo</span></div><div class="perf-items">${E ? this.#turboCards(config, setup, E) : this.#legacyTurboCards(config, setup)}</div>`;
    if (E) {
      html += `<div class="section-title">Intercooler</div><div class="perf-items">${this.#partCard(config, setup, E, partCategory('intercooler'))}</div>`;
      if (E.kit) html += `<div class="section-title">Pressão</div><div class="perf-items">${this.#boostCard(setup, E)}</div>`;
    }
    return html;
  }

  #ecuView(config, setup, E) {
    if (!E) return `<div class="ws-card"><p class="perf-desc">O diesel original do caminhão não tem gerenciamento ajustável. Troque o motor (Motor) para usar ECU, remapeamento e controle da pressão.</p></div>`;
    const cmp = this.#compareSetup(config, setup), C = cmp && engineFor(config, cmp);
    let html = dynoSvg(E, C);
    const info = [
      ['Gerenciamento', ['Original', 'Remapeado (chip)', 'Programável'][E.ecu] + (E.carb && !E.fx.efi ? ' (motor de carburador)' : '')],
      ['Corte de giro', `${int(E.limiter)} rpm <small>(limite mecânico ${int(E.mechRpm)} rpm)</small>`],
      ['Limitador de velocidade', E.speedLimit ? `${E.speedLimit} km/h (ECU original)` : 'sem limitador'],
      ['Limite de torque da ECU', Number.isFinite(E.ecuCap) ? `${int(E.ecuCap)} N·m` : 'nenhum'],
    ];
    html += `<div class="section-title"><span class="ws-st">${icon('ecu')}Central eletrônica</span></div><div class="ws-card"><dl class="ws-spec">${info.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
    html += `<div class="perf-items">${this.#partCard(config, setup, E, partCategory('ecu'))}</div>`;
    if (E.kit) html += `<div class="section-title">Pressão do turbo</div><div class="perf-items">${this.#boostCard(setup, E)}</div>`;
    return html;
  }

  #nitroView(config, setup, E) {
    const boost = E ? `+${E.spec.nitroShotCv} cv com o botão (acima de ${int(E.nitroFromRpm)} rpm)` : `+${Math.round(config.tuning.nitro.gain * 100)}% de torque com o botão`;
    let html = '';
    html += `<div class="section-title"><span class="ws-st">${icon('nitro')}Nitro</span> <span class="muted small perf-hint">segure <kbd>${this.game.input.label('nitro')}</kbd> acelerando</span></div>`
      + `<div class="perf-items">${this.#nitroCards(config, setup, boost)}</div>`;
    if (config.thrusters) {
      html += `<div class="section-title">Ultra propulsores <span class="muted small perf-hint">liga/desliga com <kbd>${this.game.input.label('jato')}</kbd> · disparam acelerando</span></div>`
        + `<div class="perf-items">${this.#thrusterCards(config, setup)}</div>`;
    }
    return html;
  }

  /** Turbo: original (ou o de fábrica) e os três kits, montados com as peças atuais. */
  #turboCards(config, setup, E) {
    const cat = this.catalog, stock = E.spec.turbo;
    return [0, 1, 2, 3].map(level => {
      const key = 'turbo:' + level, installed = setup.turbo === level, paid = level <= setup.turboOwned;
      const s = { ...setup, turbo: level, boost: installed ? setup.boost : undefined };
      const T = engineFor(config, s), perf = estimatePerformance(config, s);
      const cost = this.#turboCost(setup, level), full = fullBoostRpm(T);
      const tag = installed ? ['Instalado', 'ok'] : level && paid && this.online ? ['Disponível', 'info'] : level ? ['Não instalado', ''] : ['', ''];
      const name = level ? cat.turbo.find(t => t.level === level)?.name || TURBO_TEXT[level].name : 'Original';
      const description = level ? TURBO_TEXT[level].description
        : stock ? `Turbo original: ${stock.kit.size}, wastegate a ${fmt(stock.bar, 2)} bar.` : TURBO_TEXT[0].description;
      const gain = (T.kit ? `${fmt(T.maxBar, 2)} bar${full ? ` (cheio a ${int(full)} rpm)` : ''} · ` : 'Aspirado · ')
        + `${T.peak.powerCv.toFixed(0)} cv · 0–100 ${fmt(perf.zeroTo100)} s · ${Math.round(perf.topSpeed)} km/h`;
      const action = installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
        : `<button type="button" class="btn-small perf-act" data-act="${key}">${level ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Voltar ao original'}</button>`;
      return this.#card(key, name, description, tag, gain, action, installed);
    }).join('');
  }

  /** Turbo do diesel original do caminhão (física antiga). */
  #legacyTurboCards(config, setup) {
    const cat = this.catalog, tn = config.tuning;
    return [0, 1, 2, 3].map(level => {
      const key = 'turbo:' + level, info = level ? cat.turbo.find(t => t.level === level) : null;
      const installed = setup.turbo === level, paid = level <= setup.turboOwned;
      const s = { ...setup, turbo: level }, perf = estimatePerformance(config, s);
      const fig = peakFigures(config, tuningFor(config, s));
      const cost = this.#turboCost(setup, level);
      const tag = installed ? ['Instalado', 'ok'] : level && paid && this.online ? ['Disponível', 'info'] : level ? ['Não instalado', ''] : ['', ''];
      const gain = level
        ? `+${fmt(tn.turbo.bar[level - 1], 2)} bar · ${fig.powerCv} cv · 0–100 ${fmt(perf.zeroTo100)} s · ${Math.round(perf.topSpeed)} km/h`
        : `${tn.turbo.stockBar ? 'Turbo de fábrica · ' : 'Aspirado · '}${fig.powerCv} cv · 0–100 ${fmt(perf.zeroTo100)} s · ${Math.round(perf.topSpeed)} km/h`;
      const action = installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
        : `<button type="button" class="btn-small perf-act" data-act="${key}">${level ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Voltar ao original'}</button>`;
      return this.#card(key, level ? info.name : 'Original', level ? info.description : 'Motor como veio de fábrica.', tag, gain, action, installed);
    }).join('');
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
          + `<span class="perf-note">Diesel com o jato: até ${int(cruise.fullLph)} L/h acelerando; `
          + `~${int(cruise.lph)} L/h a ${lv.topSpeedKmh} km/h (${fmt(cruise.kmL, 2)} km/l; com a carreta ${fmt(coupled.kmL, 2)} km/l)`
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

  // ------------------------------------------------------------------ Transmissão, Freios, Pneus, Suspensão

  #transmissionView(config, setup, E) {
    const cmp = this.#compareSetup(config, setup), c = chassisFor(config, setup), after = cmp && chassisFor(config, cmp);
    const ratios = r => r.slice(2).map(v => fmt(v, 2)).join(' · ');
    const torque = E ? Math.max(E.peak.torque, setup.nitroKit ? E.nitroPeak.torque : 0) : config.physics.maxTorque;
    const info = [
      ['Relações (com diferencial)', ratios(c.physics.gearRatios) + (after && after.physics.gearRatios !== c.physics.gearRatios ? `<br><b class="ws-after">${ratios(after.physics.gearRatios)}</b>` : '')],
      ['Tempo de troca', `${int((E ? E.shiftTime : 0.3) * 1000)} ms`],
      ['Embreagem aguenta', `${int(c.clutch.cap)} N·m <small>(motor: ${int(torque)} N·m${torque > c.clutch.cap ? ' · PATINA' : ''})</small>` + (after && after.clutch.cap !== c.clutch.cap ? ` <b class="ws-after">→ ${int(after.clutch.cap)} N·m</b>` : '')],
      ['Tração', config.tuning.drivetrain === 'FWD' ? 'dianteira' : 'traseira'],
    ];
    return `<div class="section-title"><span class="ws-st">${icon('transmission')}Transmissão</span></div><div class="ws-card"><dl class="ws-spec">${info.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`
      + `<div class="perf-items">${SUB_PARTS.transmission.map(id => this.#partCard(config, setup, E, partCategory(id))).join('')}</div>`;
  }

  #brakesView(config, setup, E) {
    const cmp = this.#compareSetup(config, setup), m = this.#metrics(config, setup), a = cmp && this.#metrics(config, cmp);
    const B = m.chassis.brakes, H = m.chassis.handbrake, aB = a?.chassis.brakes, aH = a?.chassis.handbrake;
    const chg = (x, y, f) => (y != null && Math.abs(y - x) > 1e-6 ? ` <b class="ws-after">→ ${f(y)}</b>` : '');
    const info = [
      ['Freio de pé', `${fmt(B.force / 1000, 1)} kN${chg(B.force, aB?.force, v => `${fmt(v / 1000, 1)} kN`)} <small>(${config.brakes?.text || ''})</small>`],
      ['Balanço frente/trás', `${Math.round(B.bias * 100)}/${Math.round(100 - B.bias * 100)}${chg(B.bias, aB?.bias, v => `${Math.round(v * 100)}/${Math.round(100 - v * 100)}`)} <small>(ideal ${Math.round(B.idealBias * 100)}/${Math.round(100 - B.idealBias * 100)})</small>`],
      ['Resposta do sistema', `${int(B.response * 1000)} ms${chg(B.response, aB?.response, v => `${int(v * 1000)} ms`)}`],
      ['Fadiga a partir de', `${int(B.fadeT)} °C${chg(B.fadeT, aB?.fadeT, v => `${int(v)} °C`)}`],
      ['100–0 com o freio quente', `${fmt(m.fadeStop)} m${chg(m.fadeStop, a?.fadeStop, v => `${fmt(v)} m`)} <small>(depois de 5 freadas de 140 a 60 km/h)</small>`],
      ['Freio de mão', `${fmt(H.force / 1000, 1)} kN${chg(H.force, aH?.force, v => `${fmt(v / 1000, 1)} kN`)} · 80–0 em ${fmt(m.hb80)} m${chg(m.hb80, a?.hb80, v => `${fmt(v)} m`)} · ${m.hbLocked ? 'trava a traseira em reta' : 'em reta freia sem travar'}${a && a.hbLocked !== m.hbLocked ? ` <b class="ws-after">→ ${a.hbLocked ? 'trava' : 'não trava'}</b>` : ''}`],
    ];
    const limited = m.stop < 32 ? '<p class="muted small">Os freios já passam do que os pneus aguentam: a distância agora depende dos pneus (Pneus).</p>' : '';
    return `<div class="section-title"><span class="ws-st">${icon('brakes')}Sistema de freios</span></div><div class="ws-card"><dl class="ws-spec">${info.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${limited}</div>`
      + `<div class="ws-group">Freio de pé</div><div class="perf-items">${['brakeDiscs', 'brakePads', 'brakeCalipers', 'brakeSystem'].map(id => this.#partCard(config, setup, E, partCategory(id))).join('')}</div>`
      + `<div class="ws-group">Freio de mão</div><div class="perf-items">${this.#partCard(config, setup, E, partCategory('handbrake'))}</div>`;
  }

  #tiresView(config, setup, E) {
    const cmp = this.#compareSetup(config, setup), c = chassisFor(config, setup), after = cmp && chassisFor(config, cmp);
    const T = c.tires, aT = after?.tires;
    const pct = v => `${v >= 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`;
    const info = [
      ['Aderência do composto', `${pct(T.mu)}${aT && aT.mu !== T.mu ? ` <b class="ws-after">→ ${pct(aT.mu)}</b>` : ''}`],
      ['Resposta (rigidez)', `${pct(T.stiff)}${aT && aT.stiff !== T.stiff ? ` <b class="ws-after">→ ${pct(aT.stiff)}</b>` : ''}`],
      ['Resistência à rolagem', `${pct(T.crr)}${aT && aT.crr !== T.crr ? ` <b class="ws-after">→ ${pct(aT.crr)}</b>` : ''}`],
      ['Fora do asfalto', `${pct(T.offroad)}${aT && aT.offroad !== T.offroad ? ` <b class="ws-after">→ ${pct(aT.offroad)}</b>` : ''}`],
      ['Carga por eixo', `frente ${pct(c.gripF)} · trás ${pct(c.gripR)} <small>(aderência pelo peso no eixo, sensibilidade do pneu à carga)</small>`],
    ];
    return `<div class="section-title"><span class="ws-st">${icon('tires')}Pneus</span></div><div class="ws-card"><dl class="ws-spec">${info.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`
      + `<div class="perf-items">${this.#partCard(config, setup, E, partCategory('tires'))}</div>`;
  }

  /** Estética > Suspensão: molas e amortecedores (a altura fica no carrinho da Garage, logo acima). */
  #suspensionView(config, setup) {
    const cmp = this.#compareSetup(config, setup), c = chassisFor(config, setup), a = cmp && chassisFor(config, cmp);
    const pct = v => `${Math.round(v * 100)}%`;
    const info = [
      ['Rolagem e arfagem', `${pct(c.suspension.roll)} do original${a ? ` <b class="ws-after">→ ${pct(a.suspension.roll)}</b>` : ''}`],
      ['Centro de gravidade', `${fmt(c.mass.cgHeight * 100, 1)} cm do chão${a && Math.abs(a.mass.cgHeight - c.mass.cgHeight) > 1e-4 ? ` <b class="ws-after">→ ${fmt(a.mass.cgHeight * 100, 1)} cm</b>` : ''}`],
      ['Transferência de peso', `${pct(c.physics.transferHeight / 0.35)} da original${a ? ` <b class="ws-after">→ ${pct(a.physics.transferHeight / 0.35)}</b>` : ''}`],
      ['Ângulo de esterço (modo drift)', `${Math.round(c.physics.steerLock)}°${a && a.physics.steerLock !== c.physics.steerLock ? ` <b class="ws-after">→ ${Math.round(a.physics.steerLock)}°</b>` : ''}`],
      ['Ganho em curva (cambagem)', `+${fmt(c.suspension.camber * 100, 1)}%${a ? ` <b class="ws-after">→ +${fmt(a.suspension.camber * 100, 1)}%</b>` : ''}`],
    ];
    return `<div class="section-title"><span class="ws-st">${icon('suspension')}Suspensão e direção</span></div>`
      + `<div class="ws-card"><dl class="ws-spec">${info.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`
      + `<div class="perf-items">${this.#partCard(config, setup, engineFor(config, setup), partCategory('suspension'))}${this.#partCard(config, setup, engineFor(config, setup), partCategory('steering'))}</div>`;
  }

  // ------------------------------------------------------------------ cartões de peças

  /**
   * Categoria de peça (motor ou chassi): as opções em botões (nível 0 = original), a escolhida em detalhe com
   * nível atual e após, preço, descrição, prós e contras e o efeito.
   */
  #partCard(config, setup, E, c) {
    if (!c) return '';
    const spec = E?.spec, turbo = !!E?.kit, installed = setup.parts[c.id] || 0, engine = !c.group || PART_GROUPS.some(g => g.id === c.group);
    const [kind, id, option] = (this.compareKey || '').split(':');
    const focus = kind === 'part' && id === c.id ? +option : installed;
    const builds = engine && E ? c.options.map((_, i) => (i === installed ? E : engineFor(config, withPart(setup, c.id, i)))) : null;
    const max = c.options.length - 1;
    const chips = c.options.map((o, i) => {
      const owned = this.#ownsPart(setup, c.id, i);
      const status = i === installed ? 'instalado' : builds ? signed(builds[i].peak.powerCv - E.peak.powerCv, 'cv')
        : i === 0 ? 'original' : owned && this.online ? 'comprado' : this.online ? `${this.#partPrice(c.id, i).toLocaleString('pt-BR')} moedas` : `nível ${i}`;
      return `<button type="button" class="perf-opt${i === installed ? ' inst' : ''}${i === focus ? ' sel' : ''}" data-opt="part:${c.id}:${i}">`
        + `${partName(o, spec, turbo)}<small>${status}</small></button>`;
    }).join('');
    const opt = c.options[focus], key = `part:${c.id}:${focus}`;
    let gain = '';
    if (focus !== installed && builds) {
      const F = builds[focus];
      gain = `${signed(F.peak.powerCv - E.peak.powerCv, 'cv')} · ${signed(F.peak.torque - E.peak.torque, 'N·m')} no pico`
        + (F.limiter !== E.limiter ? ` · corte ${int(F.limiter)} rpm` : '');
      const notes = F.issues.filter(i => i.part === c.id && !E.issues.some(j => j.text === i.text));
      if (notes.length) gain += `<span class="perf-note">${notes.map(i => i.text).join(' ')}</span>`;
    }
    const pros = opt.pros?.length || opt.cons?.length
      ? `<ul class="ws-proscons">${(opt.pros || []).map(t => `<li class="pro">${t}</li>`).join('')}${(opt.cons || []).map(t => `<li class="con">${t}</li>`).join('')}</ul>` : '';
    const price = this.#partPrice(c.id, focus), cost = this.#partCost(setup, c.id, focus);
    const levels = `<div class="ws-levels"><span>Nível atual: <b>${installed}/${max}</b> ${installed ? partName(c.options[installed], spec, turbo) : 'original'}</span>`
      + (focus !== installed ? `<span>Após: <b>${focus}/${max}</b>${this.online && focus ? ` · ${cost ? coins(price) : 'já comprado'}` : ''}</span>` : '') + '</div>';
    const action = focus === installed ? '' : cost > 0 ? this.#buyButton(key, `Comprar · ${coins(cost)}`, cost)
      : `<button type="button" class="btn-small perf-act" data-act="${key}">${focus ? (this.online ? 'Instalar (já pago)' : 'Instalar') : 'Voltar ao original'}</button>`;
    const tag = installed ? [`Nível ${installed}`, 'ok'] : ['Original', ''];
    return this.#card(key, partName(c, spec, turbo), opt.description, tag, gain, action, installed > 0,
      `<div class="perf-opts">${chips}</div>${levels}${pros}`);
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
    const filter = e.target.closest('button[data-filter]');
    if (filter) {
      this.engineFilter = filter.dataset.filter;
      this.render();
      return;
    }
    const eng = e.target.closest('button[data-engine]');
    if (eng) {
      this.compareKey = 'engine:' + eng.dataset.engine;
      this.confirm = null;
      this.render();
      this.#scrollTo('.ws-detail');
      return;
    }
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

  /** Rola o painel até o elemento (o detalhe do motor escolhido). */
  #scrollTo(selector) {
    const el = this.view?.querySelector(selector), panel = this.root?.closest('.ws-corpo');
    if (el && panel) panel.scrollTop = Math.max(0, el.offsetTop - 16);
  }

  /**
   * Faz o serviço: online pela API (o servidor cobra), offline no navegador.
   * key: 'engine:<id>' | 'kit' | 'tank' | 'turbo:<nível>' | 'part:<categoria>:<opção>' | 'boost:<bar>' | 'boost:reset' | 'jet:<nível>'
   */
  async #apply(key) {
    const g = this.game, carId = g.carKey, config = g.vehicles.config;   // online: o id do carro; offline: o modelo
    const [kind, a, b] = key.split(':');
    $('perf-error').textContent = '';
    this.busy = true;
    try {
      let message;
      if (this.online) {
        const r = kind === 'engine' ? await g.api.engine(carId, swapId(config, a) || null)
          : kind === 'kit' ? await g.api.nitroKit(carId)
            : kind === 'tank' ? await g.api.nitroTank(carId)
              : kind === 'part' ? await g.api.part(carId, a, +b)
                : kind === 'boost' ? await g.api.boost(carId, a === 'reset' ? null : +a)
                  : kind === 'jet' ? await g.api.thrusters(carId, +a)
                    : await g.api.turbo(carId, +a);
        g.session.set(r.profile);
        g.hud.setCoins?.(r.profile.coins);
        message = r.cost ? `Serviço feito: −${r.cost} moedas` : kind === 'boost' ? 'Pressão ajustada' : kind === 'engine' ? 'Motor trocado' : 'Peça trocada';
      } else {
        const s = g.settings, t = s.tuning[carId] || (s.tuning[carId] = { turbo: 0, nitroKit: false, nitro: 0, parts: {} });
        if (kind === 'engine') {
          const target = swapId(config, a);
          if ((t.engine || null) !== (target || null)) delete t.boost;   // outro motor, outra wastegate
          if (target) t.engine = target;
          else delete t.engine;
        } else if (kind === 'kit') t.nitroKit = true;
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
        message = kind === 'boost' ? 'Pressão ajustada' : kind === 'engine' ? (swapId(config, a) ? 'Motor instalado' : 'Motor original de volta')
          : kind === 'jet' && !+a ? 'Propulsores retirados' : 'Peça instalada';
      }
      g.applyTuning();                 // física, consumo e nitro do carro na hora
      if (kind !== 'tank') g.mp.announceLook();   // motor, turbo, peças e kit fazem parte da aparência na sala
      g.iface.toast(message, 'ok');
    } catch (err) {
      $('perf-error').textContent = err.message;
    } finally {
      this.busy = false;
      this.render();
    }
  }
}
