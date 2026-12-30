import { $ } from '../utils/Helpers.js';
import { EXERCISES } from '../environment/gym/GymExercises.js';
import { esc, paint } from './social/common.js';

const DONE_SECONDS = 6;
export const clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
export const metersText = m => (m >= 1000 ? (m / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(m) + ' m');

/**
 * Interface de quem treina: o placar do exercício embaixo da tela (nome, repetições, tempo e, na barra, o fôlego), a contagem
 * regressiva e o quadro da disputa, com o líder em destaque. Só escreve no DOM o que mudou.
 */
export class GymHud {
  constructor(game, gym) {
    this.game = game;
    this.gym = gym;
    this.box = $('academia-hud');
    this.board = $('academia-disputa');
    this.countEl = $('academia-contagem');
    this.fields = Object.fromEntries(['nome', 'valor', 'unidade', 'tempo', 'folego', 'dica'].map(k => [k, $('academia-' + k)]));
    this.shown = {};
    this.doneLeft = 0;
    this.board.addEventListener('click', e => {
      const what = e.target.closest('button')?.dataset.academia;
      if (what) gym.run(what);
    });
  }

  #text(name, value) {
    if (this.shown[name] === value) return;
    this.shown[name] = value;
    this.fields[name].textContent = value;
  }

  begin(w) {
    this.doneLeft = 0;
    this.box.className = 'p' + (w.station.ex === 'barra' ? ' barra' : '');
    this.#text('nome', EXERCISES[w.station.ex].name);
    this.box.hidden = false;
    this.moment = null;
  }

  /** Repetição que valeu: o número pulsa. */
  rep(f) {
    const el = this.fields.valor;
    el.classList.remove('pulsa');
    void el.offsetWidth;
    el.classList.add('pulsa');
    this.game.audio?.playBlink?.(true);
    this.rhythmLeft = 1.2, this.rhythm = f.model?.rhythm || 0;
  }

  end() { if (!this.doneLeft) this.box.hidden = true; this.#count(''); }
  hide() { this.doneLeft = 0, this.end(), this.board.hidden = true; }

  /** Resultado da série (o que o servidor validou). */
  done(m) {
    const e = EXERCISES[m.ex], cardio = !!e.cardio;
    if (!m.reps && !m.meters) { if (!this.gym.mine) this.box.hidden = true; return; }
    this.result = {
      ex: m.ex, value: cardio ? metersText(m.meters) : m.reps, unit: cardio ? '' : m.reps === 1 ? 'repetição' : 'repetições',
      time: clockText(m.ms / 1000),
      note: m.offline ? (this.game.session.loggedIn ? 'Sem conexão: não entrou no histórico' : 'Entre na sua conta para guardar os recordes')
        : m.serverRecord ? 'Novo recorde do servidor' : m.cityRecord ? `Novo recorde de ${this.gym.cityName}` : m.personal ? 'Seu novo recorde' : m.best ? `Seu recorde: ${cardio ? metersText(m.best) : m.best}` : '',
      star: !!(m.serverRecord || m.cityRecord || m.personal),
    };
    this.doneLeft = DONE_SECONDS;
    this.#showResult();
  }

  #showResult() {
    const r = this.result;
    this.box.className = 'p feito' + (r.star ? ' recorde' : '');
    this.box.hidden = false;
    this.#text('nome', EXERCISES[r.ex].name), this.#text('valor', String(r.value)), this.#text('unidade', r.unit), this.#text('tempo', r.time), this.#text('dica', r.note);
  }

  #count(text, kind = '') {
    if (this.shown.count === text) return;
    this.shown.count = text;
    this.countEl.hidden = !text;
    this.countEl.className = kind;
    this.countEl.textContent = text;
    if (text && kind !== 'espera') this.game.audio?.playBlink?.(text !== 'JÁ');
  }

  update(dt) {
    const w = this.gym.mine, g = this.game;
    if (w && !this.doneLeft) this.#working(w, dt);
    else if (this.doneLeft && (this.doneLeft -= dt) <= 0) this.doneLeft = 0, this.box.hidden = !w, w && this.begin(w);
    this.#countdown(w);
    if ((this.boardTimer = (this.boardTimer || 0) - dt) <= 0) this.boardTimer = 0.25, this.#match();
    if (g.interfaceHidden) this.#count('');
  }

  #working(w, dt) {
    const f = w.performer, key = this.game.input.label('acao'), touch = document.body.classList.contains('touch');
    if (!f) {
      this.#text('valor', ''), this.#text('unidade', ''), this.#text('tempo', '');
      this.#text('dica', w.match ? (w.phase === 'wait' ? 'Esperando os outros chegarem à barra' : 'Indo para a sua barra') : 'Indo para o aparelho');
      this.#breath(null);
      return;
    }
    const e = f.info, s = Math.max(0, f.ms) / 1000;
    this.#text('valor', e.cardio ? metersText(f.meters) : String(f.reps));
    this.#text('unidade', e.cardio ? '' : f.reps === 1 ? 'repetição' : 'repetições');
    this.#text('tempo', clockText(s));
    this.#breath(f.model);
    let hint = f.stopping || f.phase === 'exit' ? 'Encerrando' : f.phase === 'enter' ? 'Preparar' : touch ? 'Toque em Encerrar para parar' : `${key} encerra`;
    if (f.model && f.phase === 'work' && !f.stopping) {
      const m = f.model, up = touch ? 'o acelerador' : this.game.input.label('accel');
      if ((this.rhythmLeft = (this.rhythmLeft || 0) - dt) > 0 && m.rhythm) hint = m.rhythm > 0 ? 'No ritmo' : 'Quicou: gasta mais fôlego';
      else if (m.over) hint = 'As mãos cansaram';
      else if (m.failed) hint = `Faltou força: solte ${up} e respire`;
      else if (m.armed) hint = `Queixo passou: solte ${up} e desça até o fim`;
      else if (m.up) hint = 'Suba até o queixo passar a barra';
      else if (m.q > 0.03) hint = m.partial && !m.ready ? 'Não valeu: desça até estender os braços' : 'Desça até estender os braços';
      else hint = `Segure ${up} para subir${touch ? '' : ` · ${key} encerra`}`;
    }
    this.#text('dica', hint);
  }

  #breath(m) {
    const v = m ? Math.round(m.energy * 100) : -1, top = m ? Math.round(m.grip * 100) : 100;
    if (this.shown.breath === v && this.shown.grip === top) return;
    this.shown.breath = v, this.shown.grip = top;
    this.fields.folego.hidden = v < 0;
    this.fields.folego.className = 'faixa' + (v < 22 ? ' pouco' : '');
    this.fields.folego.firstElementChild.style.width = Math.max(0, v) + '%';
    this.fields.folego.style.setProperty('--teto', top + '%');
  }

  #countdown(w) {
    if (!w?.match) return this.#count('');
    const m = this.gym.matches.get(w.match);
    if (!m) return this.#count('');
    if (!m.startAt) return this.#count('');
    const left = (m.startAt - this.game.mp.serverNow()) / 1000;
    if (left > 0) this.#count(left > 3 ? 'Preparar' : String(Math.ceil(left)), left > 3 ? 'espera' : '');
    else this.#count(left > -0.9 ? 'JÁ' : '', 'vai');
  }

  /** Quadro da disputa (a minha, ou a que está valendo no salão). */
  #match() {
    const g = this.gym, m = g.match || [...g.matches.values()].find(x => x.phase !== 'over' && x.phase !== 'lobby') || [...g.matches.values()].find(x => x.phase === 'lobby');
    this.board.hidden = !m;
    if (!m) return;
    const now = this.game.mp.serverNow(), me = g.me, mine = m.players.some(p => p.id === me && !p.left), title = m.kind === 'duel' ? 'Desafio na barra' : 'Disputa de barra';
    const live = p => (p.id === me && g.mine?.match === m.id && g.mine.performer ? Math.max(p.reps, g.mine.performer.reps) : p.reps);
    if (m.phase === 'lobby') {
      paint(this.board, `<b class="dh-titulo">${title}</b><span class="dh-sub">${m.players.length} de ${m.max} · ${mine ? (m.host === me ? 'comece quando todos entrarem' : 'esperando o começo') : 'há vaga'}</span>`
        + `<ol class="dh-lista">${m.players.map((p, i) => `<li class="${p.id === me ? 'eu' : ''}"><b>${i + 1}</b><span>${esc(p.name)}</span></li>`).join('')}</ol>`
        + `<div class="frete-btns">${mine ? (m.host === me ? `<button type="button" class="pri" data-academia="academia-comecar"${m.players.length < 2 ? ' disabled' : ''}>Começar</button>` : '') + '<button type="button" data-academia="academia-desistir">Sair</button>' : ''}</div>`);
      return;
    }
    const rows = [...m.players].sort((a, b) => (a.left ? 1 : 0) - (b.left ? 1 : 0) || live(b) - live(a)), top = Math.max(...rows.map(live)), run = m.phase === 'run';
    const sub = run ? `<b>${clockText(Math.max(0, (m.endAt - now) / 1000))}</b> para acabar` : m.startAt ? 'Vai começar' : 'Todos para as barras';
    paint(this.board, `<b class="dh-titulo">${title}</b><span class="dh-sub">${sub}</span><ol class="dh-lista">` + rows.map((p, i) =>
      `<li class="${[p.id === me && 'eu', run && top > 0 && live(p) === top && !p.left && 'lider', p.left && 'fora'].filter(Boolean).join(' ')}"><b>${i + 1}</b><span>${esc(p.name)}${p.left ? '<em>saiu</em>' : p.done ? '<em>terminou</em>' : !run ? `<em>${p.ready ? 'pronto' : 'a caminho'}</em>` : ''}</span><i>${live(p)}</i></li>`).join('') + '</ol>');
  }
}
