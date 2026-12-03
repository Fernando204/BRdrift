import { $ } from '../utils/Helpers.js';
import { TURBO_LEVELS, tuningFor, peakFigures } from '../vehicles/Tuning.js';
import { estimatePerformance } from '../vehicles/PerformanceEstimate.js';
import { NITRO_EMPTY } from '../systems/NitroSystem.js';

/** Textos das peças no modo offline (online vêm do catálogo do servidor, com os preços). */
const OFFLINE_CATALOG = {
  turbo: [
    { level: 1, name: 'Turbo básico', price: 0, description: 'Turbina pequena com pouca pressão: enche cedo e dá fôlego nas retomadas.' },
    { level: 2, name: 'Turbo intermediário', price: 0, description: 'Turbina média, intercooler e válvula de alívio: bem mais forte em giro alto.' },
    { level: 3, name: 'Turbo avançado', price: 0, description: 'Turbina grande com a pressão máxima segura para o motor: muito mais força, enche um pouco mais tarde.' },
  ],
  nitroKit: { name: 'Kit de nitro', price: 0, description: 'Solenoides, bicos e botão no painel. Instalado uma vez, fica no carro mesmo com o cilindro vazio.' },
  nitroTank: { name: 'Cilindro de nitro', pricePerKg: 0, description: 'Cilindro cheio de óxido nitroso. Gasta só com o botão apertado; vazio, troque por outro.' },
};
const CONFIRM_MS = 4000;
const fmt = (v, digits = 1) => v == null ? '—' : v.toFixed(digits).replace('.', ',');
const coins = n => `<span class="coins">${n.toLocaleString('pt-BR')}</span>`;

/**
 * Seção "Desempenho" da oficina: turbo (três níveis), kit de nitro e cilindro, com os números do carro
 * (potência, torque, 0–100, velocidade máxima, peso e tração) antes e depois, medidos pela própria física.
 *
 * Online, as compras vão para a conta (o servidor cobra e grava, como o resto da oficina). Offline, tudo é
 * de graça e fica no navegador (Settings.tuning). Depois de cada mudança, a física do carro é atualizada e,
 * numa sala, os outros jogadores ficam sabendo (turbo e kit fazem parte da aparência do carro).
 */
export class PerformanceShop {
  constructor(game) {
    this.game = game;
    this.compareKey = null;     // peça escolhida para comparar (ex.: 'turbo:2', 'kit', 'tank')
    this.confirm = null;        // { key, until }: compra esperando o segundo clique
    this.busy = false;
    this.tab = 'look';          // aba da oficina: 'look' (visual) ou 'perf' (desempenho)
    this.root = $('workshop-performance');
    this.root?.addEventListener('click', e => this.#click(e));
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
      const look = g.session.look(id);
      return { turbo: look.turbo | 0, turboOwned: look.turboOwned | 0, nitroKit: !!look.nitroKit, nitro: look.nitro || 0 };
    }
    const t = g.settings.tuning[id] || {};
    return { turbo: t.turbo | 0, turboOwned: 3, nitroKit: !!t.nitroKit, nitro: t.nitro || 0 };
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

  #tankPrice(config) {
    return this.online ? Math.ceil(config.tuning.nitro.tankKg * this.catalog.nitroTank.pricePerKg - 1e-9) : 0;
  }

  /** Configuração da peça escolhida (para a coluna "depois"). */
  #compareSetup(setup) {
    let key = this.compareKey;
    if (!key) key = setup.turbo < 3 ? 'turbo:' + (setup.turbo + 1) : !setup.nitroKit ? 'kit' : null;
    if (!key || key === 'tank') return null;
    if (key === 'kit') return { key, label: 'com nitro', turbo: setup.turbo, nitroKit: true, nitro: true };
    const level = +key.split(':')[1];
    if (level === setup.turbo) return null;
    return { key, label: TURBO_LEVELS[level].short.toLowerCase(), turbo: level, nitroKit: setup.nitroKit, nitro: false };
  }

  render() {
    const g = this.game, config = g.vehicles.config;
    if (!this.root || !config?.tuning) return;
    const setup = this.setup, cat = this.catalog, tn = config.tuning;
    const now = estimatePerformance(config, setup);
    const nowFig = peakFigures(config, tuningFor(config, setup));
    const cmp = this.#compareSetup(setup);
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

    // nitro: kit e cilindro
    const kitPerf = estimatePerformance(config, { turbo: setup.turbo, nitroKit: true }, { nitro: true });
    const kitTag = setup.nitroKit ? ['Instalado', 'ok'] : ['Não instalado', ''];
    const kitAction = setup.nitroKit ? '' : this.online ? this.#buyButton('kit', `Comprar · ${coins(cat.nitroKit.price)}`, cat.nitroKit.price)
      : `<button type="button" class="btn-small perf-act" data-act="kit">Instalar</button>`;
    const kit = this.#card('kit', cat.nitroKit.name, cat.nitroKit.description, kitTag,
      `+${Math.round(tn.nitro.gain * 100)}% de torque com o botão · 0–100 ${fmt(kitPerf.zeroTo100)} s · ${Math.round(kitPerf.topSpeed)} km/h`, kitAction, setup.nitroKit);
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

    $('perf-turbo').innerHTML = turbo;
    $('perf-nitro').innerHTML = kit + tank;
    $('perf-key').textContent = g.input.label('nitro');
    $('perf-note').textContent = this.online ? '' : 'grátis no modo offline';
  }

  #card(key, name, description, [tag, tagClass], gain, action, on) {
    const selected = this.compareKey === key ? ' sel' : '';
    return `<div class="perf-item${on ? ' on' : ''}${selected}" data-key="${key}">`
      + `<div class="perf-top"><b>${name}</b>${tag ? `<span class="perf-tag ${tagClass}">${tag}</span>` : ''}</div>`
      + `<div class="perf-desc">${description}</div><div class="perf-gain">${gain}</div>`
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

  /** Faz o serviço: online pela API (o servidor cobra), offline no navegador. */
  async #apply(key) {
    const g = this.game, carId = g.vehicleId, config = g.vehicles.config;
    $('perf-error').textContent = '';
    this.busy = true;
    try {
      let message;
      if (this.online) {
        const r = key === 'kit' ? await g.api.nitroKit(carId)
          : key === 'tank' ? await g.api.nitroTank(carId)
            : await g.api.turbo(carId, +key.split(':')[1]);
        g.session.set(r.profile);
        g.hud.setCoins?.(r.profile.coins);
        message = r.cost ? `Serviço feito: −${r.cost} moedas` : 'Peça trocada';
      } else {
        const s = g.settings, t = s.tuning[carId] || (s.tuning[carId] = { turbo: 0, nitroKit: false, nitro: 0 });
        if (key === 'kit') t.nitroKit = true;
        else if (key === 'tank') t.nitro = config.tuning.nitro.tankKg;
        else t.turbo = +key.split(':')[1];
        g.saveSettings();
        message = 'Peça instalada';
      }
      g.applyTuning();                 // física e nitro do carro na hora
      if (key !== 'tank') g.mp.announceLook();   // turbo e kit fazem parte da aparência na sala
      g.iface.toast(message, 'ok');
    } catch (err) {
      $('perf-error').textContent = err.message;
    } finally {
      this.busy = false;
      this.render();
    }
  }
}
