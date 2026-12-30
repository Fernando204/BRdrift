import { $ } from '../utils/Helpers.js';
import { EXERCISES, GROUPS } from '../environment/gym/GymExercises.js';
import { PLACE_NAMES, ago } from '../social/names.js';
import { esc, n, ord, paint, plural } from './social/common.js';
import { clockText, metersText } from './GymHud.js';

const TABS = [['disputa', 'Disputas'], ['ranking', 'Rankings'], ['eu', 'Meu histórico']];
const OUTCOME = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };

/** Totem da academia (disputas, rankings, histórico) e o resultado de uma disputa. */
export class GymPanel {
  constructor(game, gym) {
    this.game = game;
    this.gym = gym;
    this.el = $('academia-painel');
    this.mode = null;              // null | 'totem' | 'resultado'
    this.tab = 'disputa';
    this.scope = 'cidade';
    this.me = null;
    this.el.addEventListener('click', e => {
      if (e.target === this.el) return this.close();
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const d = b.dataset;
      if ('fechar' in d) this.close();
      else if (d.aba) this.#open(d.aba);
      else if (d.escopo) this.scope = d.escopo, this.render();
      else if (d.desafiar) this.asked = d.desafiar, gym.challenge(d.desafiar), this.render();
      else if (d.entrar) gym.join(d.entrar);
      else if (d.faz === 'abrir') gym.openGroup();
      else if (d.faz === 'comecar') gym.launch();
      else if (d.faz === 'sair') gym.leaveMatch();
      else if (d.faz === 'de-novo') this.close(), gym.challenge(d.rival);
    });
  }

  get open() { return !!this.mode; }

  #show(mode) {
    const g = this.game;
    this.mode = mode;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    this.el.hidden = false;
  }

  show() {
    this.asked = null;
    this.#show('totem');
    this.#open(this.tab);
  }

  showResult(m) {
    this.result = m;
    this.#show('resultado');
    this.render();
    this.gym.loadRanking(500);
  }

  close() {
    if (!this.mode) return;
    this.mode = null;
    this.el.hidden = true;
    this.game.input.releaseAll();
  }

  #open(tab) {
    this.tab = tab;
    if (tab === 'eu' && this.game.session.loggedIn) {
      this.game.api.gymMe().then(me => { this.me = me; this.changed(); }).catch(err => { this.error = err.message; this.changed(); });
    }
    if (tab === 'ranking') this.gym.loadRanking();
    this.render();
  }

  changed() { if (this.mode) this.render(); }

  render() {
    this.gym.match?.phase === 'prep' && this.mode === 'totem' ? this.close() : paint(this.el.firstElementChild, this.mode === 'resultado' ? this.#resultHtml() : this.#totemHtml());
  }

  // ------------------------------------------------------------------ totem
  #totemHtml() {
    const body = !this.game.session.loggedIn ? '<p class="ac-vazio">Entre na sua conta para disputar a barra, guardar o histórico e aparecer nos rankings. Sem conta, os aparelhos funcionam do mesmo jeito.</p>'
      : this.tab === 'disputa' ? this.#matches() : this.tab === 'ranking' ? this.#ranking() : this.#mine();
    return `<div class="caixa-head"><b id="ac-titulo">Ferro &amp; Giz</b><span class="muted">${esc(this.gym.cityName)}</span><button class="fechar" type="button" data-fechar aria-label="Fechar">✕</button></div>`
      + `<div class="ac-abas" role="tablist">${TABS.map(([id, name]) => `<button type="button" role="tab" data-aba="${id}" aria-selected="${id === this.tab}" class="${id === this.tab ? 'on' : ''}">${name}</button>`).join('')}</div><div class="ac-corpo">${body}</div>`;
  }

  #matches() {
    const g = this.gym, m = g.match, me = g.me;
    if (!g.linked) return '<p class="ac-vazio">Sem conexão com o servidor. As disputas voltam quando ela voltar.</p>';
    if (m) {
      const host = m.host === me;
      return `<h4>Sua disputa</h4><ul class="ac-lista">${m.players.map(p => `<li class="${p.id === me ? 'eu' : ''}"><span>${esc(p.name)}</span><small>${p.id === m.host ? 'abriu a disputa' : ''}</small></li>`).join('')}</ul>`
        + `<p class="muted">Cada um tem a sua barra. Vence quem fizer mais repetições válidas em até 2 minutos.</p>`
        + `<div class="ac-pe"><button class="btn" type="button" data-faz="sair">Sair da disputa</button>${host ? `<button class="btn-primary" type="button" data-faz="comecar"${m.players.length < 2 ? ' disabled' : ''}>Começar</button>` : ''}</div>`;
    }
    const lobbies = [...g.matches.values()].filter(x => x.phase === 'lobby'), people = g.people, running = [...g.matches.values()].some(x => x.phase === 'prep' || x.phase === 'run');
    return (lobbies.length ? `<h4>Disputas abertas</h4><ul class="ac-lista">${lobbies.map(x => `<li><span>${esc(x.players.find(p => p.id === x.host)?.name || 'Disputa')}</span><small>${x.players.length} de ${x.max}</small><button class="btn-primary" type="button" data-entrar="${x.id}">Entrar</button></li>`).join('')}</ul>` : '')
      + `<h4>Desafiar alguém</h4>` + (people.length ? `<ul class="ac-lista">${people.map(p => {
        const busy = g.busyWith(p.id), asked = g.sentInvite?.to === p.id;
        return `<li><span>${esc(p.name)}</span><small>${busy ? 'numa disputa' : g.workouts.has(p.id) ? 'treinando' : ''}</small><button class="btn" type="button" data-desafiar="${p.id}"${busy || g.sentInvite ? ' disabled' : ''}>${asked ? 'Desafio enviado' : 'Desafiar'}</button></li>`;
      }).join('')}</ul>` : '<p class="ac-vazio">Ninguém mais nesta academia agora. Quem entrar aqui aparece nesta lista.</p>')
      + `<h4>Disputa em grupo</h4><p class="muted">Abra uma disputa e quem estiver na academia recebe o aviso. São 6 barras, uma por pessoa, com a mesma contagem para todos.</p>`
      + `<div class="ac-pe"><button class="${people.length ? 'btn-primary' : 'btn'}" type="button" data-faz="abrir"${running ? ' disabled' : ''}>${running ? 'Barras em uso' : 'Abrir disputa'}</button></div>`;
  }

  #ranking() {
    const r = this.gym.ranking;
    if (!r) return '<p class="ac-vazio">Carregando os rankings…</p>';
    const list = this.scope === 'cidade' ? r.city : this.scope === 'servidor' ? r.server : r.history;
    const scopes = [['cidade', `Em ${this.gym.cityName}`], ['servidor', 'Servidor'], ['historico', 'Recordes históricos']];
    const rows = list.map((e, i) => `<li class="${e.you ? 'eu' : ''}${i === 0 ? ' primeiro' : ''}"><b>${this.scope === 'historico' ? '·' : i + 1}</b><span>${esc(e.name)}<small>${esc(PLACE_NAMES[e.city] || '')} · ${ago(e.at)}</small></span><i>${e.reps}</i></li>`).join('');
    return `<div class="seg ac-escopo">${scopes.map(([id, name]) => `<button type="button" data-escopo="${id}" class="${id === this.scope ? 'on' : ''}">${esc(name)}</button>`).join('')}</div>`
      + `<p class="muted">${this.scope === 'historico' ? 'Cada vez que a melhor marca do servidor caiu.' : 'Mais repetições válidas de barra fixa numa única tentativa.'}</p>`
      + (rows ? `<ol class="ac-rank">${rows}</ol>` : '<p class="ac-vazio">Nenhuma marca ainda. A primeira repetição válida abre o quadro.</p>');
  }

  #mine() {
    const m = this.me;
    if (!m) return `<p class="ac-vazio">${this.error ? esc(this.error) : 'Carregando o seu histórico…'}</p>`;
    const total = Object.values(m.exercises).reduce((a, t) => a + t.reps, 0);
    const groups = Object.entries(GROUPS).map(([id, name]) => {
      const rows = Object.entries(EXERCISES).filter(([ex, e]) => e.group === id && m.exercises[ex]).map(([ex, e]) => {
        const t = m.exercises[ex];
        return `<li><span>${e.name}<small>${plural(t.sets, 'série', 'séries')} · ${clockText(t.seconds)}</small></span><small>${e.cardio ? metersText(t.meters) : n(t.reps) + ' no total'}</small><i>${e.cardio ? metersText(t.best) : t.best}</i></li>`;
      }).join('');
      return rows && `<h4>${name}</h4><ul class="ac-rank recordes">${rows}</ul>`;
    }).join('');
    const last = m.history.map(s => {
      const e = EXERCISES[s.exercise];
      return `<li><span>${e?.name || s.exercise}<small>${esc(PLACE_NAMES[s.city] || '')} · ${ago(s.at)}</small></span><small class="${s.outcome || ''}">${s.outcome ? `${OUTCOME[s.outcome]} · ${ord(s.place)} de ${s.of}` : clockText(s.seconds)}</small><i>${s.meters ? metersText(s.meters) : s.reps}</i></li>`;
    }).join('');
    return `<div class="pf-numeros"><div><b>${m.bestBar || '–'}</b><span>recorde na barra</span></div><div><b>${m.serverRank ? ord(m.serverRank) : '–'}</b><span>no ranking do servidor</span></div><div><b>${n(total)}</b><span>repetições no total</span></div>`
      + `<div><b>${m.matches}</b><span>disputas</span></div><div><b>${m.wins}</b><span>vitórias</span></div><div><b>${m.losses}</b><span>derrotas${m.draws ? ` · ${plural(m.draws, 'empate', 'empates')}` : ''}</span></div></div>`
      + (groups || '<p class="ac-vazio">Você ainda não treinou. Chegue perto de um aparelho para começar.</p>') + (last ? `<h4>Últimas séries</h4><ul class="ac-rank recordes">${last}</ul>` : '');
  }

  // ------------------------------------------------------------------ resultado
  #resultHtml() {
    const m = this.result, me = this.gym.me, mine = m.players.find(p => p.id === me), rows = [...m.players].sort((a, b) => a.place - b.place), first = rows.filter(p => p.place === 1);
    const title = mine?.outcome === 'win' ? 'Você venceu' : mine?.outcome === 'draw' ? 'Empate' : `${first[0]?.name || ''} venceu`;
    const best = this.gym.ranking?.server?.[0], own = this.gym.ranking?.server?.find(e => e.you) || this.gym.ranking?.city?.find(e => e.you), rival = m.kind === 'duel' && rows.find(p => p.id !== me && !p.left);
    return `<div class="caixa-head"><b>${esc(title)}</b><span class="muted">${m.kind === 'duel' ? 'Desafio na barra' : 'Disputa de barra'}</span><button class="fechar" type="button" data-fechar aria-label="Fechar">✕</button></div>`
      + `<ol class="ac-podio">${rows.map(p => `<li class="${[p.place === 1 && 'primeiro', p.id === me && 'eu', p.left && 'fora'].filter(Boolean).join(' ')}"><b>${ord(p.place)}</b><span>${esc(p.name)}${p.id === me ? '<small>você</small>' : ''}${p.left ? '<small>saiu antes do fim</small>' : ''}</span><i>${p.reps}<small>${p.reps === 1 ? 'repetição' : 'repetições'}</small></i></li>`).join('')}</ol>`
      + `<div class="ac-recordes"><span>Seu recorde <b>${Math.max(own?.reps || 0, mine?.reps || 0) || '–'}</b></span><span>Recorde do servidor <b>${best ? `${best.reps} · ${esc(best.name)}` : '–'}</b></span></div>`
      + `<div class="ac-pe">${rival ? `<button class="btn" type="button" data-faz="de-novo" data-rival="${rival.id}">Pedir revanche</button>` : ''}<button class="btn-primary" type="button" data-fechar>Continuar</button></div>`;
  }
}
