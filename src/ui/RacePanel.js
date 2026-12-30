import { $ } from '../utils/Helpers.js';
import { formatLapTime, formatDistance } from '../utils/MathUtils.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { carName } from './GaragePanel.js';
import { raceMode } from '../systems/race/RaceSystem.js';
import { classBadge } from './ClassBadge.js';
import { classOf, classRank } from '../systems/race/CarClass.js';
import { accelerationCurve } from '../vehicles/PerformanceEstimate.js';

const MEDAL = ['', 'Ouro', 'Prata', 'Bronze'];
const pts = v => Math.round(v).toLocaleString('pt-BR') + ' pts';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Math.round(v).toLocaleString('pt-BR');
const ord = v => v + 'º';

/**
 * Painel das corridas de rua, aberto na largada: o percurso (tipo, voltas, distância, prêmios), os recordes e o botão
 * de correr (online: abre a corrida para a sala ou entra na que está aberta; na conta sem internet: larga na hora, com prêmio;
 * offline e no treino solo: sem moedas). Depois da chegada, o mesmo painel mostra o resultado: colocação, tempo, moedas, recorde e a
 * classificação (atualizada enquanto os outros chegam).
 */
export class RacePanel {
  constructor(game, races) {
    this.game = game;
    this.races = races;
    this.open = false;
    this.mode = null;          // 'info' | 'result'
    this.raceId = null;
    this.eventId = null;
    this.result = null;
    this.final = null;
    $('cp-close').addEventListener('click', () => this.close());
    $('corrida-painel').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (b && !b.disabled) this.#act(b.dataset.act);
    });
  }

  /** Informações e o botão de correr. */
  show(raceId) {
    this.mode = 'info';
    this.raceId = raceId;
    this.#open();
    this.#render();
    this.#loadRecords();
  }

  /** Resultado da sua corrida (logo depois da chegada). */
  showResults(eventId, raceId) {
    this.mode = 'result';
    this.eventId = eventId;
    this.raceId = raceId;
    this.result = null;
    this.final = null;
    this.#open();
    this.#render();
    // enquanto os outros chegam (o jogo fica parado com o painel aberto), a classificação se atualiza sozinha
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (!this.open || this.mode !== 'result' || this.final) return void clearInterval(this.timer);
      this.#render();
    }, 500);
  }

  /** O servidor (ou a corrida local) informou colocação, tempo, moedas e recorde. */
  setResult(m) {
    if (this.mode !== 'result' || m.id !== this.eventId) {
      if (!this.races.my || this.races.my.id !== m.id) return;
      this.showResults(m.id, m.race);
    }
    this.result = m;
    this.#render();
  }

  /** Classificação final da corrida. */
  setFinal(m) {
    if (this.mode !== 'result' || m.id !== this.eventId) return;
    this.final = m.results || [];
    this.#render();
  }

  refresh() {
    if (this.open) this.#render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.timer);
    $('corrida-painel').hidden = true;
    this.game.input.releaseAll();
  }

  #open() {
    const g = this.game;
    this.open = true;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    $('corrida-painel').hidden = false;
    $('cp-error').textContent = '';
  }

  async #loadRecords() {
    const g = this.game;
    if (!g.session.loggedIn || this.races.records) return;
    try {
      this.races.records = await g.api.raceRecords();
      this.refresh();
    } catch {
      // sem servidor: fica sem a tabela
    }
  }

  #act(act) {
    if (act === 'close') return this.close();
    if (act === 'race') {
      const id = this.raceId;
      this.close();
      this.races.start(id);
    } else if (act === 'again') {
      this.mode = 'info';
      this.#render();
      this.#loadRecords();
    }
  }

  // ------------------------------------------------------------------ desenho
  #render() {
    const def = this.races.def(this.raceId);
    if (!def) return;
    $('cp-title').textContent = def.name;
    $('cp-sub').textContent = ({ praia: 'Enseada do Sol', aurora: 'Monte Aurora', itavera: 'Itaverá' }[def.map] || 'Salto de Pirapora');
    $('cp-body').innerHTML = this.mode === 'result' ? this.#resultHtml(def) : this.#infoHtml(def);
  }

  #infoHtml(def) {
    const g = this.game, races = this.races, track = races.track(def.id), online = races.online, pays = races.pays;
    const mode = raceMode(def);
    const kind = mode === 'drift' ? 'Desafio de drift' : mode === 'timeattack' ? 'Time attack · 1 volta'
      : def.kind === 'circuit' ? `Circuito · ${def.laps} volta${def.laps > 1 ? 's' : ''}` : 'Arrancada';
    const total = track ? track.total : 0;
    const open = [...races.events.values()].find(e => e.race === def.id && e.map === g.world.mapId && !e.local);
    const recs = races.records?.top?.[def.id] || [];
    const mine = pays ? races.records?.mine?.[def.id] : +localStorage.getItem('corrida-recorde-' + def.id) || 0;
    let html = `<p class="cp-blurb">${esc(def.blurb || '')}</p>` +
      '<div class="cp-facts">' +
      `<div><b>${esc(kind)}</b><span>tipo</span></div>` +
      `<div><b>${formatDistance(total)}</b><span>distância</span></div>` +
      (mode === 'race' ? `<div><b>6 carros</b><span>${online ? 'jogadores da sala + NPCs' : 'você + 5 pilotos NPC'}</span></div>`
        : `<div><b>Sem NPCs</b><span>${online ? 'só os jogadores da sala' : 'só você'}</span></div>`) +
      '</div>';
    const note = races.myNote, mineClass = classOf(note), raceClass = open?.class || mineClass;
    const tooFast = mode === 'race' && classRank(mineClass) > classRank(raceClass);
    if (mode === 'race') {
      html += `<p class="cp-classe">${classBadge(raceClass)}<span><b>Corrida classe ${raceClass}</b>` +
        `<small>Seu carro: ${esc(carName(g.session, g.vehicleId))} ${classBadge(mineClass, note)} ${tooFast ? 'é de classe maior: venha com outro carro ou espere a próxima.'
          : raceClass === mineClass ? 'Os rivais são da mesma classe.' : 'A corrida é de classe maior: vai ser difícil.'}</small></span></p>`;
    }
    if (def.medals) {
      const par = mode === 'timeattack' ? track.parTime(accelerationCurve(VEHICLES[g.vehicleId] || VEHICLES.chevette)) : 0;
      html += '<div class="cp-prizes"><span>Medalhas</span>' + def.medals.map((v, i) =>
        `<b class="p${i + 1}">${MEDAL[i + 1]} ${mode === 'drift' ? pts(v) : formatLapTime(par * v * 1000)}${pays ? ` · <i class="coins">${n(def.prize[i])}</i>` : ''}</b>`).join('') + '</div>';
      if (mode === 'timeattack') html += `<p class="muted small">Tempos para o seu carro (${esc(carName(g.session, g.vehicleId))}); outro carro, outros tempos.</p>`;
    } else if (pays) {
      html += `<div class="cp-prizes"><span>Prêmios</span>${def.prize.map((p, i) => `<b class="p${i + 1}">${ord(i + 1)} <i class="coins">${n(p)}</i></b>`).join('')}</div>`;
    }
    if (!pays) html += `<p class="muted small">${g.session.loggedIn ? 'Treino solo' : 'Offline'}: a prova vale só o resultado. Prêmios em moedas ${g.offlineAccount ? 'em Jogar na cidade' : 'nas salas online'}.</p>`;
    const show = v => (mode === 'drift' ? pts(v) : formatLapTime(v));
    if (recs.length) {
      html += '<div class="cp-recs"><span>Recordes</span><ol>' + recs.map(r =>
        `<li><b>${esc(r.name)}</b><small>${esc(VEHICLES[r.carId] ? carName(g.session, r.carId) : '')}</small><i>${show(mode === 'drift' ? r.score : r.ms)}</i></li>`).join('') + '</ol></div>';
    }
    if (mine) html += `<p class="small">${mode === 'drift' ? 'Sua melhor pontuação' : 'Seu melhor tempo'}: <b>${show(mine)}</b></p>`;
    let label = 'Correr';
    if (open?.phase === 'lobby') {
      const left = Math.max(0, Math.round((open.startsAt - races.now()) / 1000));
      html += `<p class="cp-open">Corrida aberta por <b>${esc(open.hostName)}</b> · ${open.entrants.length} piloto${open.entrants.length > 1 ? 's' : ''} · largada em ${left} s</p>`;
      label = 'Entrar na corrida';
    } else if (open?.phase === 'run') {
      html += '<p class="cp-open run">Corrida em andamento: espere terminar.</p>';
    } else if (online) {
      html += '<p class="muted small">Ao abrir, os outros jogadores da sala têm alguns segundos para chegar à largada; os pilotos NPC completam o grid.</p>';
    }
    const busy = races.busy || open?.phase === 'run' || (tooFast && open?.phase === 'lobby');
    html += `<div class="garagem-foot"><span></span><button class="btn" data-act="close">Agora não</button>` +
      `<button class="btn-primary" data-act="race" ${busy ? 'disabled' : ''}>${label}</button></div>`;
    return html;
  }

  #resultHtml(def) {
    const races = this.races, r = this.result, my = races.my, local = r ? r.local : races.event(this.eventId)?.local;
    const finish = r || (my?.id === this.eventId && my.finish ? { ms: my.finish.ms, place: my.finish.place, valid: my.finish.valid } : null);
    let html = '';
    const mode = raceMode(def), drift = mode === 'drift';
    if (finish) {
      const medal = r?.medal || 0, byMedal = mode !== 'race';
      const podium = byMedal ? medal > 0 && finish.valid !== false : finish.place <= 3 && finish.valid !== false;
      const title = finish.valid === false ? 'Resultado inválido' : byMedal ? (medal ? 'Medalha de ' + MEDAL[medal].toLowerCase() : r ? 'Sem medalha' : 'Chegada')
        : ord(finish.place) + ' lugar';
      html += `<div class="cp-podium ${podium ? 'p' + (byMedal ? medal : finish.place) : ''}"><b>${title}</b>` +
        `<span>${drift && r ? pts(r.score ?? 0) : formatLapTime(finish.ms)}</span></div>`;
      const cells = [];
      if (r && !local) cells.push([r.coins ? `+${n(r.coins)} moedas` : 'Sem prêmio', r.coins ? 'prêmio' : byMedal ? 'só com medalha' : 'só do 1º ao 3º lugar']);
      if (drift && r) cells.push([formatLapTime(finish.ms), 'tempo da descida']);
      if (r?.record) cells.push(['Novo recorde!', drift ? 'sua maior pontuação nesta prova' : 'seu melhor tempo neste percurso']);
      else if (r?.best) cells.push([drift ? pts(r.best) : formatLapTime(r.best), drift ? 'sua maior pontuação' : 'seu melhor tempo']);
      if (local) cells.push(['Treino', 'sem moedas fora das salas online']);
      if (r?.error) cells.push([r.error, '']);
      if (cells.length) html += '<div class="tr-grid">' + cells.map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('') + '</div>';
    } else if (my?.out) {
      html += `<div class="cp-podium"><b>Fora da corrida</b><span>${esc(my.out)}</span></div>`;
    }
    const rows = this.final || this.#liveRows();
    this.raceClass = races.event(this.eventId)?.class ?? (this.classEvent === this.eventId ? this.raceClass : null);
    this.classEvent = this.eventId;
    if (this.raceClass) html += `<p class="cp-classe">${classBadge(this.raceClass)}<span><b>Corrida classe ${this.raceClass}</b></span></p>`;
    if (rows.length) {
      html += '<ol class="cp-class">' + rows.map(x => `<li class="${x.user === races.me ? 'eu' : ''}${x.kind === 'npc' ? ' npc' : ''}">` +
        `<b>${x.place ? ord(x.place) : '–'}</b><span>${esc(x.name)}${x.kind === 'npc' ? ' <em>NPC</em>' : ''}</span>` +
        `<small>${esc(VEHICLES[x.carId] ? carName(this.game.session, x.carId) : '')}</small>` +
        `<i>${drift && x.score !== undefined ? pts(x.score) : x.ms !== undefined ? formatLapTime(x.ms) : x.out ? 'não terminou' : 'correndo…'}</i></li>`).join('') + '</ol>';
    }
    html += '<div class="garagem-foot"><span></span><button class="btn" data-act="again">Ver percurso</button><button class="btn-primary" data-act="close">Continuar</button></div>';
    return html;
  }

  /** Classificação enquanto a corrida continua: quem já chegou em ordem, os outros como "correndo". */
  #liveRows() {
    const races = this.races, e = races.event(this.eventId);
    if (!e) return [];
    const t = races.now() - e.goAt;
    const rows = e.entrants.map(x => ({ name: x.name, kind: 'player', user: x.id, carId: x.carId, ms: x.finishMs, out: x.out }))
      .concat(e.npcs.map(npc => ({ name: npc.name, kind: 'npc', carId: npc.carId, ms: t >= npc.finishMs ? npc.finishMs : undefined })));
    const me = races.my?.id === e.id && races.my.finish ? races.my.finish.ms : undefined;
    for (const row of rows) if (row.user === races.me && row.ms === undefined && me !== undefined) row.ms = me;
    rows.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity));
    let place = 1;
    for (const row of rows) if (row.ms !== undefined) row.place = place++;
    return rows;
  }
}
