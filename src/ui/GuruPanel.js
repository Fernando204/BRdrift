import { evaluateDrift, guruSpeech, DRIFT_CLASSES } from '../vehicles/DriftAdvisor.js';
import { $ } from '../utils/Helpers.js';
import { TrailPanel } from './TrailPanel.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const coins = v => v.toLocaleString('pt-BR');
const PRIORITY = { alta: 'Prioridade alta', media: 'Prioridade média', baixa: 'Capricho' };
const COLORS = { inadequado: '#ff4a3d', cru: '#ff8a1a', meio: '#ffc24a', bom: '#b4dc3c', excelente: '#3ddc84', maquina: '#37d6ff' };
const RING = 2 * Math.PI * 52;

/**
 * Avaliação do Guru do Drift: nota de 0 a 100 do carro em uso, cada componente, pontos fortes, problemas e as peças da
 * loja que mais ajudam. Tudo é recalculado ao abrir (e quando a conta muda com o painel aberto) a partir do que está
 * instalado (Game.tuningSetup); a única lembrança é a última nota que ele deu a cada carro, para comentar a evolução.
 */
export class GuruPanel {
  constructor(game, guru) {
    this.game = game;
    this.guru = guru;
    this.open = false;
    this.visits = 0;
    this.last = new Map();
    this.trail = new TrailPanel(game, this);
    $('guru-abas').addEventListener('click', e => { const b = e.target.closest('button[data-aba]'); if (b) this.tab(b.dataset.aba); });
    $('guru-close').addEventListener('click', () => this.close());
    $('guru-leave').addEventListener('click', () => this.close());
    $('guru-recs').addEventListener('click', e => {
      const b = e.target.closest('button[data-go]');
      if (b) this.#goTo(b.dataset.go);
    });
    game.session.onChange(() => { if (this.open) this.render(), this.trail.renderTrail(), this.trail.renderSkins(); });
  }

  /** Troca de aba: 'trilha', 'pistas', 'skins' ou 'carro' (a avaliação). */
  tab(name) {
    for (const b of $('guru-abas').children) b.classList.toggle('on', b.dataset.aba === name), b.setAttribute('aria-selected', b.dataset.aba === name);
    for (const [id, aba] of [['trilha', 'trilha'], ['pistas', 'pistas'], ['skins', 'skins'], ['guru-body', 'carro']]) $(id).hidden = aba !== name;
    $(name === 'carro' ? 'guru-body' : name).scrollTop = 0;
  }

  show(tab = 'trilha') {
    const g = this.game;
    if (!g.vehicle) return;
    this.open = true;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    $('guru').hidden = false;
    this.render(true);
    this.trail.render();
    this.tab(tab);
  }

  close() {
    if (!this.open) return;
    this.open = false;
    $('guru').hidden = true;
    this.game.input.releaseAll();
  }

  render(speak = false) {
    const g = this.game, shop = g.workshop.performance;
    const report = evaluateDrift(g.vehicles.config, g.tuningSetup(), { shop: { price: key => shop.priceOf(key) } });
    if (speak) {
      $('guru-fala').textContent = `“${guruSpeech(report, { visit: this.visits++, previous: this.last.get(g.carKey) ?? null })}”`;
      this.last.set(g.carKey, report.score);
    }
    const color = COLORS[report.cls.id];
    $('guru').style.setProperty('--nota', color);
    $('guru-car').textContent = report.car;
    $('guru-score').textContent = report.score;
    $('guru-ring').style.strokeDasharray = `${RING * report.score / 100} ${RING}`;
    $('guru-class').textContent = report.cls.name;
    const next = DRIFT_CLASSES.find(c => c.min > report.score);
    $('guru-next').textContent = next ? `Faltam ${next.min - report.score} pontos para “${next.name}”` : 'Nível máximo da avaliação';
    $('guru-parts').innerHTML = report.components.map(c => `<li class="${c.level}"><div><b>${esc(c.name)}</b><span>${c.score}<small>/100 · peso ${c.weight}</small></span></div>`
      + `<i><em style="width:${c.score}%"></em></i><p>${esc(c.text)}</p></li>`).join('');
    const items = (list, empty) => (list.length ? list.map(c => `<li><b>${esc(c.name)}</b> ${esc(c.text)}</li>`).join('') : `<li class="vazio">${empty}</li>`);
    $('guru-good').innerHTML = items(report.strengths, 'Por enquanto, a boa vontade do dono.');
    $('guru-bad').innerHTML = items(report.problems, 'Nada que eu mudaria.');
    this.#renderShop(report, shop);
  }

  #renderShop(report, shop) {
    const g = this.game, reach = g.workshop.reach(), online = shop.online;
    $('guru-recs').innerHTML = report.recommendations.length ? report.recommendations.map(r => {
      const price = r.owned ? '<span class="tag-uso">JÁ COMPRADA</span>' : online && r.price ? `<span class="coins">${coins(r.price)}</span>` : '<span class="muted small">grátis offline</span>';
      const go = reach.ok ? `<button type="button" class="btn-primary" data-go="${r.key}">Ver na oficina</button>` : '';
      return `<li class="${r.priority}"><div class="g-rec"><small>${esc(r.part)}${r.from ? ` · ${esc(r.from)}` : ''} · ${PRIORITY[r.priority]}</small><b>${esc(r.name)}</b><p>${esc(r.why)}</p></div>`
        + `<div class="g-act"><strong>+${r.gain.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} pts</strong>${price}${go}</div></li>`;
    }).join('') : '<li class="vazio">Nada na loja melhora mais este carro para drift. Agora é treino.</li>';
    $('guru-reach').textContent = !report.recommendations.length ? '' : reach.ok ? '“Ver na oficina” leva o carro para o elevador da Drift Garage, já na peça.' : reach.text;
  }

  /** Leva o carro para o elevador e abre a oficina na peça. */
  #goTo(key) {
    if (!this.game.workshop.reach().ok) return this.render();
    this.close();
    this.game.workshop.enter({ item: key });
  }
}
