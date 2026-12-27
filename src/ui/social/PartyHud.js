import { $ } from '../../utils/Helpers.js';
import { trackName } from '../../social/names.js';
import { clock } from './LobbyPanel.js';
import { esc, lap, n, paint } from './common.js';

/**
 * Quadro da disputa durante o jogo (coluna da direita): quem falta confirmar, quem ainda está carregando, o placar ao vivo do
 * drift e, na corrida, a espera de quem já chegou. Só o relógio muda todo segundo; o resto, quando chega notícia.
 */
export class PartyHud {
  constructor(ui) {
    this.ui = ui;
    this.social = ui.social;
    this.el = $('disputa-hud');
    this.el.addEventListener('click', e => {
      const what = e.target.closest('button')?.dataset.hud;
      if (what === 'abrir') ui.game.iface.openTab('party');
      else if (what === 'pronto') this.social.ready(this.social.match.mine?.state !== 'pronto');
    });
  }

  render() {
    const m = this.social.match, p = m.party, html = p && this.ui.game.started ? this.#html(m, p) : '';
    this.el.hidden = !html;
    if (html) paint(this.el, html);
  }

  #html(m, p) {
    const head = (title, sub) => `<b class="dh-titulo">${title}</b><span class="dh-sub">${sub}</span>`, now = m.now();
    if (p.phase === 'lobby') {
      const ready = p.members.filter(x => x.state === 'pronto').length, mine = m.mine?.state === 'pronto';
      return head(p.kind === 'race' ? 'Corrida entre amigos' : 'Drift entre amigos', `${esc(trackName(p.track))} · ${ready} de ${p.members.length} prontos`) +
        `<div class="frete-btns"><button type="button" data-hud="abrir">Abrir</button>${m.isHost ? '' : `<button type="button" class="${mine ? '' : 'pri'}" data-hud="pronto">${mine ? 'Não estou pronto' : 'Estou pronto'}</button>`}</div>`;
    }
    if (!m.inTrackRoom) return '';
    if (p.phase === 'loading') {
      const missing = p.members.filter(x => x.playing && !x.loaded).map(x => esc(x.name));
      return head(esc(trackName(p.track)), missing.length ? `Esperando ${missing.join(', ')} · <b data-ate="${p.deadline}">${left(p.deadline, now)}</b>` : 'Todos na pista');
    }
    return p.kind === 'drift' ? this.#drift(m, p, head, now) : this.#race(m, p, head);
  }

  #drift(m, p, head, now) {
    const turn = p.rules.solo && p.members.find(x => x.user === p.turn), waiting = p.phase === 'run' && now < p.goAt;
    const last = p.round >= p.rules.rounds && (!turn || turn === p.members.filter(x => x.playing && !x.out).at(-1));
    const time = p.phase === 'break' ? `<small>${last ? 'resultado em' : turn ? 'próximo em' : 'próxima em'}</small><b data-ate="${p.endAt}">${left(p.endAt, now)}</b>`
      : waiting ? '<small>preparar</small>' : `<b data-ate="${p.endAt}">${left(p.endAt, now)}</b>`;
    const rows = p.members.filter(x => x.playing).map(x => {
      const s = m.scores?.get(x.user);
      return { x, score: s?.score ?? x.score ?? 0, live: s?.live || 0, round: s?.round, combo: s?.combo, best: Math.max(s?.best || 0, x.best || 0) };
    }).sort((a, b) => b.score - a.score || b.best - a.best);
    const who = turn ? `${turn.user === m.me ? 'Sua vez' : `Vez de ${esc(turn.name)}`}` : '';
    return head(`Rodada ${p.round}/${p.rules.rounds}`, who || esc(trackName(p.track))) + `<div class="dh-tempo">${time}</div><ol class="dh-lista">` + rows.map((r, i) =>
      `<li class="${r.x.user === m.me ? 'eu' : ''}${r.x.out ? ' fora' : ''}"><b>${i + 1}</b><span>${esc(r.x.name)}${r.live ? `<em>+${n(r.live)}</em>` : r.x.state === 'desconectado' ? '<em>sem sinal</em>' : r.x.out ? '<em>saiu</em>' : ''}</span><i>${n(r.score)}</i></li>`).join('') + '</ol>';
  }

  /** Corrida: o quadro dela é o do RaceSystem; aqui, só depois da minha chegada, enquanto os outros correm. */
  #race(m, p, head) {
    const races = this.ui.game.race, my = races.my, e = my && races.event(my.id);
    if (!e?.friends || (!my.finish && !my.out)) return '';
    const rows = [...e.entrants].sort((a, b) => (a.place || 99) - (b.place || 99));
    return head(my.out ? 'Fora da corrida' : 'Você chegou', 'Esperando os outros') + '<ol class="dh-lista">' + rows.map(x =>
      `<li class="${x.id === m.me ? 'eu' : ''}"><b>${x.place || '·'}</b><span>${esc(x.name)}</span><i>${x.place ? lap(x.finishMs) : x.out ? 'fora' : 'correndo'}</i></li>`).join('') + '</ol>';
  }
}

export const left = (until, now) => clock(Math.max(0, Math.ceil((until - now) / 1000)));
