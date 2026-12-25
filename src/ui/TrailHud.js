import { $ } from '../utils/Helpers.js';
import { OVERTIME } from '../drift/Challenge.js';
import { LAST, clock, colorOf, levelAt, nf, placeOf, skinById } from '../drift/Trail.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FAILED = { time: 'O tempo acabou', crash: 'Bateu: este nível pede volta limpa' };

/** Telas de uma tentativa da trilha: contagem, painel durante o desafio, resultado e a conquista da skin lendária. */
export class TrailHud {
  constructor(trail) {
    this.trail = trail;
    this.root = $('desafio');
    $('desafio-sair').addEventListener('click', () => trail.stop('Desafio encerrado: a pista é sua'));
    $('desafio-fim').addEventListener('click', e => {
      const act = e.target.closest('button[data-act]')?.dataset.act, n = trail.challenge?.level.n;
      if (act) this.#act(act, n);
    });
    $('conquista').addEventListener('click', e => {
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act) this.#closeAward(act === 'usar');
    });
  }

  get counting() { return this.shownCount !== undefined; }

  begin(c) {
    const l = c.level;
    this.shownCount = undefined;
    document.body.classList.add('em-desafio');
    this.root.style.setProperty('--arena', colorOf(l));
    $('desafio-nome').innerHTML = `<b>Nível ${l.n}</b> ${esc(l.name)}`;
    $('desafio-metas').innerHTML = c.goals.map(g => `<li><span>${g.short}</span><b></b><i><em></em></i></li>`).join('');
    this.rows = [...$('desafio-metas').children].map(li => ({ li, value: li.querySelector('b'), bar: li.querySelector('em') }));
    this.root.hidden = false;
    this.update(c);
  }

  countdown(n) {
    this.shownCount = n;
    const el = $('desafio-conta');
    el.hidden = false;
    el.textContent = n > 0 ? n : 'VAI!';
    el.classList.remove('bate'), void el.offsetWidth, el.classList.add('bate');
    if (n <= 0) setTimeout(() => { el.hidden = true; }, 700);
  }

  update(c) {
    const over = c.overtime, text = over ? '+' + Math.max(0, OVERTIME + c.left).toFixed(1).replace('.', ',') : clock(c.left);
    if (text !== this.timeShown) $('desafio-tempo').textContent = this.timeShown = text;
    this.root.classList.toggle('acabando', c.left < 10), this.root.classList.toggle('extra', over);
    c.goals.forEach((g, k) => {
      const row = this.rows[k], v = c.value(g), t = g.text(v);
      if (t !== row.text) row.value.textContent = row.text = t;
      row.bar.style.width = `${g.clean ? (v ? 0 : 100) : Math.min(100, v / g.need * 100)}%`;
      row.li.classList.toggle('ok', c.met(g));
    });
  }

  end() {
    document.body.classList.remove('em-desafio');
    this.root.hidden = $('desafio-fim').hidden = $('conquista').hidden = $('desafio-conta').hidden = true;
    this.award = null;
  }

  /** @param outcome resposta do servidor (ou a local) quando venceu; null: perdeu, salvando ou erro. */
  result(c, outcome, { saving = false, error = '' } = {}) {
    const l = c.level, won = c.state === 'won', next = levelAt(l.n + 1), skin = outcome?.skin && skinById(outcome.skin);
    this.root.hidden = true;
    const el = $('desafio-fim');
    el.style.setProperty('--arena', won ? '#3ddc84' : '#ff6a4d');
    const goals = c.goals.map(g => `<li class="${c.met(g) ? 'ok' : 'falta'}"><span>${esc(g.label)}</span><b>${g.text(c.value(g))}</b></li>`).join('');
    const reward = !won ? '' : saving ? '<p class="muted">Registrando na sua conta…</p>' : error ? `<p class="form-error">O resultado não foi registrado: ${esc(error)}</p>`
      : outcome.first && !outcome.offline ? `<div class="premio"><small>Recompensa</small><b class="coins">+${nf(outcome.coins)}</b></div>`
        : `<p class="muted">${outcome.offline ? 'Sem conta, o progresso fica neste navegador e não paga moedas.' : 'Nível já concluído antes: vale o recorde, a recompensa sai uma vez só.'}</p>`;
    $('desafio-fim-corpo').innerHTML = `<small>NÍVEL ${l.n} · ${esc(placeOf(l)).toUpperCase()}</small><h2>${won ? 'Desafio concluído' : FAILED[c.reason] || 'Não foi desta vez'}</h2>`
      + `<p class="nivel-nome">${esc(l.name)}${outcome?.record ? ' <span class="selo">NOVO RECORDE</span>' : ''}</p><ul class="desafio-lista">${goals}</ul>`
      + (won ? reward : `<div class="quase"><i><em style="width:${Math.round(c.progress * 100)}%"></em></i><span>${Math.round(c.progress * 100)}% do caminho</span></div><p class="dica">“${esc(l.tip)}”</p>`)
      + (won && !saving && l.n === LAST ? '<p class="muted">Você fechou todos os níveis publicados. A trilha continua no próximo capítulo.</p>' : '');
    const btn = (act, text, main) => `<button type="button" class="${main ? 'btn-primary' : 'btn'}" data-act="${act}">${text}</button>`;
    $('desafio-fim-botoes').innerHTML = saving ? '' : skin ? btn('skin', 'Ver a recompensa lendária', true)
      : (won && !error && next ? btn('proximo', `Nível ${next.n}: ${esc(next.name)}`, true) : btn('repetir', 'Tentar de novo', true))
        + (won && !error && next ? btn('repetir', 'Repetir') : '') + btn('trilha', 'Ver a trilha') + btn('livre', 'Andar livre');
    el.hidden = false;
    el.querySelector('.btn-primary')?.focus({ preventScroll: true });
    this.pendingSkin = skin;
    if (skin) this.awardTimer = setTimeout(() => { if (this.trail.open && this.pendingSkin === skin) this.#showAward(skin); }, 2200);
  }

  #act(act, n) {
    const t = this.trail;
    if (act === 'skin') return this.#showAward(this.pendingSkin);
    if (act === 'proximo') return void t.start(n + 1);
    if (act === 'repetir') return void t.start(n);
    t.stop();
    if (act === 'trilha') t.game.guru.panel.show('trilha');
  }

  /** Conquista: a câmera gira em volta do carro já com a skin nova. */
  #showAward(skin) {
    clearTimeout(this.awardTimer);
    if (this.award) return;
    const t = this.trail, g = t.game, el = $('conquista');
    this.award = { skin, since: performance.now(), heading: g.controller.state.h };
    $('desafio-fim').hidden = true;
    el.style.setProperty('--c1', skin.colors[0]), el.style.setProperty('--c2', skin.colors[1]), el.style.setProperty('--c3', skin.colors[2]);
    $('conquista-nivel').textContent = `MARCO DO NÍVEL ${skin.level}`;
    $('conquista-nome').textContent = skin.name;
    $('conquista-texto').textContent = skin.tagline;
    $('conquista-raios').innerHTML = Array.from({ length: 46 }, (_, k) => `<i style="--x:${(k * 37) % 100}%;--d:${(k * 0.173 % 2.6).toFixed(2)}s;--t:${(2.6 + k * 0.31 % 2.4).toFixed(2)}s;--c:var(--c${k % 3 + 1})"></i>`).join('');
    $('conquista-usar').hidden = !t.compatible;
    el.hidden = false;
    if (t.compatible) g.vehicle?.setSkin(skin.id);          // prévia: só é usada se o jogador escolher
    g.audio.playNitroStart?.();
    $('conquista-usar').focus({ preventScroll: true });
  }

  /** Câmera da conquista (Game a chama depois da câmera normal). */
  camera(camera, state) {
    if (!this.award) return false;
    const t = (performance.now() - this.award.since) / 1000, a = this.award.heading + 0.6 + t * 0.32, ease = 1 - Math.exp(-t * 1.4), r = 10 - 4.4 * ease;
    camera.position.set(state.x + Math.sin(a) * r, (state.groundY || 0) + 3.6 - 2.1 * ease + 0.25 * Math.sin(t * 0.5), state.z + Math.cos(a) * r);
    camera.lookAt(state.x, (state.groundY || 0) + 0.95, state.z);
    camera.updateMatrixWorld(true);
    return true;
  }

  async #closeAward(use) {
    const t = this.trail, skin = this.award?.skin;
    if (!skin) return;
    try { if (use) await t.wear(skin.id), t.game.iface.toast(skin.name + ' aplicada no carro', 'gold'); else t.game.restoreLook(); } catch (err) { t.game.restoreLook(), t.game.iface.toast('Skin guardada no inventário, mas não aplicada: ' + err.message); }
    t.stop();
    t.game.guru.panel.show('skins');
  }

  /** Esc: fecha o resultado ou a conquista. */
  escape() {
    if (this.award) return void this.#closeAward(false);
    if (this.pendingSkin) return this.#showAward(this.pendingSkin);
    this.trail.stop();
  }
}
