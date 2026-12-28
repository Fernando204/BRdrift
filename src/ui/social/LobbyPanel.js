import { $ } from '../../utils/Helpers.js';
import { formatDistance } from '../../utils/MathUtils.js';
import { circuitDef, circuitOf, circuits } from '../../social/Circuits.js';
import { classRank } from '../../systems/race/CarClass.js';
import { classBadge } from '../ClassBadge.js';
import { carLabel, esc, paint, photo } from './common.js';
import { resultTable } from './results.js';

const CLASS_LIMITS = [[-1, 'Livre'], [0, 'D'], [1, 'C'], [2, 'B'], [3, 'A']];
const SECONDS = [30, 60, 90, 120, 180, 300];
const CRITERIA = [['soma', 'Soma das rodadas', 'Vence quem somar mais pontos em todas as rodadas.'], ['rodada', 'Melhor rodada', 'Vale só a rodada em que você fez mais pontos.'],
  ['drift', 'Maior drift', 'Vale o maior drift de uma vez só, sem alinhar o carro.']];
const STATES = { pronto: 'Pronto', aguardando: 'Aguardando', desconectado: 'Desconectado' };
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Miniatura do traçado, com a largada marcada. */
const drawings = new Map();
export function circuitSvg(c) {
  if (drawings.has(c.id)) return drawings.get(c.id);
  const p = circuitDef(c.id).pts, step = Math.max(1, Math.floor(p.length / 2 / 140)), at = [];
  for (let i = 0; i < p.length / 2; i += step) at.push([p[i * 2], p[i * 2 + 1]]);
  const X = at.map(q => q[0]), Z = at.map(q => q[1]), x = Math.min(...X), z = Math.min(...Z), w = Math.max(...X) - x, h = Math.max(...Z) - z, m = Math.max(w, h, 1) * 0.12;
  const svg = `<svg class="tracado" viewBox="${[x - m, z - m, w + 2 * m, h + 2 * m].map(v => v.toFixed(0)).join(' ')}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">` +
    `<path d="M${at.map(q => `${q[0].toFixed(0)} ${q[1].toFixed(0)}`).join('L')}${c.kind === 'circuit' ? 'Z' : ''}"/></svg>`;
  drawings.set(c.id, svg);
  return svg;
}

/** Aba da disputa: pista e regras (só o anfitrião muda), pilotos, convites e a largada. */
export class LobbyPanel {
  constructor(ui) {
    this.ui = ui;
    this.social = ui.social;
    this.root = $('tab-party');
    this.root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b && !b.disabled) this.#click(b);
    });
  }

  #click(b) {
    const s = this.social, d = b.dataset;
    if (d.pista) this.picking = false, s.setRules({ track: d.pista });
    else if (d.trocar) this.picking = !this.picking, this.render();
    else if (d.regra) s.setRules({ [d.regra]: d.regra === 'criterion' ? d.valor : d.valor === 'true' ? true : d.valor === 'false' ? false : +d.valor });
    else if (d.chamar) s.inviteToParty(d.chamar), b.disabled = true;
    else if (d.tirar) s.kick(d.tirar);
    else if (d.lobby === 'pronto') s.ready(s.match.mine?.state !== 'pronto');
    else if (d.lobby === 'largar') s.startParty();
    else if (d.lobby === 'parar') s.endParty();
    else if (d.lobby === 'sair') s.match.leave();
    else if (d.lobby === 'fechar') s.closeParty();
    else if (d.lobby === 'pista') this.ui.game.resume();
    else if (d.lobby === 'perfil') this.ui.profile.show(d.id);
  }

  render() {
    const s = this.social, p = s.party;
    if (!p) return void paint(this.root, '<h2>Disputa</h2><p class="muted">Você não está em nenhuma disputa. Organize uma na aba Amigos.</p>');
    const m = s.match, host = m.isHost, race = p.kind === 'race', track = circuitOf(p.track);
    const hostName = p.members.find(x => x.user === p.host)?.name || '';
    const html = `<div class="am-topo"><h2>${race ? 'Corrida entre amigos' : 'Drift entre amigos'}</h2><span class="muted">${host ? 'Você é o anfitrião' : `Anfitrião: ${esc(hostName)}`}</span></div>` +
      `<div class="lb-colunas"><div class="lb-regras">${this.#track(p, track, host && !m.running)}${this.#rules(p, track, host && !m.running)}</div>` +
      `<div class="lb-pilotos">${this.#members(p, host)}${this.#invites(p)}${this.#foot(p, host)}</div></div>` +
      (p.results ? `<section class="lb-ultima"><h3>Última disputa</h3>${resultTable(p, m.me)}</section>` : '');
    paint(this.root, html);
  }

  #track(p, c, edit) {
    const race = p.kind === 'race';
    let html = `<div class="lb-pista">${circuitSvg(c)}<div><h3>${esc(c.name)}</h3><p class="lb-lugar">${esc(c.place)} · ${formatDistance(c.length)} ${c.kind === 'circuit' ? 'por volta' : 'até a chegada'}</p>` +
      `<p>${esc(c.blurb)}</p><p class="lb-nota">${race ? `<b>Na corrida:</b> ${esc(c.closed)}` : '<b>No drift:</b> a pista fica como ela é, sem nenhuma barreira.'}</p>` +
      `${edit ? `<button class="btn" type="button" data-trocar="1">${this.picking ? 'Fechar a lista' : 'Trocar de pista'}</button>` : ''}</div></div>`;
    if (edit && this.picking) {
      const list = circuits.filter(x => (race ? x.race : x.drift)), places = [...new Set(list.map(x => x.place))];
      html += '<div class="lb-escolha">' + (places.length < 8 ? places.map(place => `<h4>${esc(place)}</h4>${this.#cards(list.filter(x => x.place === place), p.track)}`).join('') : this.#cards(list, p.track, true)) + '</div>';
    }
    return html;
  }

  #cards(list, now) {
    return `<div class="pista-grade">${list.map(x => `<button type="button" data-pista="${x.id}" class="${x.id === now ? 'on' : ''}">${circuitSvg(x)}<span>${esc(x.name)}<small>${esc(x.place)} · ${formatDistance(x.length)}</small></span></button>`).join('')}</div>`;
  }

  #rules(p, c, edit) {
    const r = p.rules, row = (label, body) => `<div class="row"><span>${label}</span>${body}</div>`;
    const seg = (key, now, options) => (edit ? `<div class="seg">${options.map(([v, label]) => `<button type="button" data-regra="${key}" data-valor="${v}" class="${v === now ? 'on' : ''}">${label}</button>`).join('')}</div>`
      : `<b class="lb-valor">${options.find(([v]) => v === now)?.[1] ?? now}</b>`);
    const step = (key, now, min, max, unit = '') => (edit ? `<div class="lb-passo"><button type="button" class="btn-small" data-regra="${key}" data-valor="${now - 1}" ${now <= min ? 'disabled' : ''} aria-label="Menos">−</button><b>${now}${unit}</b>` +
      `<button type="button" class="btn-small" data-regra="${key}" data-valor="${now + 1}" ${now >= max ? 'disabled' : ''} aria-label="Mais">+</button></div>` : `<b class="lb-valor">${now}${unit}</b>`);
    let html = '<div class="lb-lista">';
    if (p.kind === 'race') {
      if (c.kind === 'circuit') {
        html += row('Vale', seg('attack', r.attack, [[false, 'Ordem de chegada'], [true, 'Melhor volta']]));
        html += row('Voltas', step('laps', r.laps, 1, 10));
      } else html += row('Vale', '<b class="lb-valor">Primeiro a chegar</b>');
      html += row('Classe máxima do carro', seg('maxClass', r.maxClass, CLASS_LIMITS));
    } else {
      html += row('Formato', seg('solo', r.solo, [[false, 'Todos juntos'], [true, 'Um de cada vez']]));
      html += row('Rodadas', step('rounds', r.rounds, 1, 10));
      html += row('Tempo da rodada', seg('seconds', r.seconds, SECONDS.map(v => [v, v < 60 ? `${v} s` : v % 60 ? clock(v) : `${v / 60} min`])));
      html += row('Vale', seg('criterion', r.criterion, CRITERIA.map(k => [k[0], k[1]])));
    }
    html += row('Máximo de pilotos', step('max', p.max, Math.max(2, p.members.length), 8));
    html += '</div>';
    if (p.kind === 'drift') html += `<p class="muted small">${CRITERIA.find(k => k[0] === r.criterion)[2]} Os pontos são calculados pelo servidor, com as regras do drift do jogo.</p>`;
    return html;
  }

  #members(p, host) {
    const over = x => p.kind === 'race' && p.rules.maxClass >= 0 && classRank(x.class) > p.rules.maxClass;
    return `<h3>Pilotos <i>${p.members.length}/${p.max}</i></h3><ul class="lb-membros">` + p.members.map(x => {
      const me = x.user === this.social.match.me;
      return `<li class="${x.state}${me ? ' eu' : ''}">${photo(this.ui.session, this.#car(x, me))}<button class="am-quem" type="button" data-lobby="perfil" data-id="${x.playerId}"><b>${esc(x.name)}${me ? ' (você)' : ''}</b>` +
        `<small>${esc(carLabel(x.carId))} ${x.class ? classBadge(x.class, x.note) : ''}${over(x) ? ' <em class="ruim">acima da classe</em>' : ''}</small></button>` +
        `<span class="lb-estado">${x.user === p.host ? 'Anfitrião' : STATES[x.state]}</span>${host && !me ? `<button class="fechar" type="button" data-tirar="${x.user}" title="Remover da disputa" aria-label="Remover ${esc(x.name)}">✕</button>` : ''}</li>`;
    }).join('') + '</ul>';
  }

  /** As cores do carro vêm da presença (amigos) ou do meu perfil; no lobby só vai o modelo. */
  #car(x, me) {
    const own = me ? this.ui.session.selected : this.social.friend(x.playerId)?.state?.car;
    return own?.carId === x.carId ? own : { carId: x.carId, colors: {} };
  }

  #invites(p) {
    const s = this.social;
    if (s.match.running) return '';
    if (p.members.length >= p.max) return '<p class="muted small">A disputa está cheia.</p>';
    const inside = new Set(p.members.map(x => x.playerId)), list = s.sortedFriends().filter(f => f.state?.online && !inside.has(f.id));
    if (!list.length) return '<p class="muted small lb-sem">Nenhum outro amigo online agora. Quem entrar aparece aqui para você chamar.</p>';
    return `<h4>Chamar</h4><ul class="lb-chamar">${list.map(f => {
      const i = s.invitedTo(f.id), busy = ['race', 'drift', 'lobby-race', 'lobby-drift'].includes(f.state.activity);
      return `<li><span>${esc(f.name)}</span>${i ? `<small>Convidado · <b data-vence="${i.expiresAt}">${Math.max(0, Math.ceil((i.expiresAt - s.now()) / 1000))} s</b></small>` : busy ? '<small>em outra disputa</small>'
        : `<button class="btn-small" type="button" data-chamar="${f.id}">Convidar</button>`}</li>`;
    }).join('')}</ul>`;
  }

  #foot(p, host) {
    const m = this.social.match, b = (what, label, cls = 'btn', off = false) => `<button class="${cls}" type="button" data-lobby="${what}" ${off ? 'disabled' : ''}>${label}</button>`;
    if (m.running) {
      return `<div class="lb-pe"><p>${p.phase === 'loading' ? 'Indo para a pista…' : 'Disputa em andamento.'}</p><div>${b('sair', 'Abandonar', 'btn danger')}${host ? b('parar', 'Encerrar disputa', 'btn danger') : ''}${m.inTrackRoom ? b('pista', 'Voltar à pista', 'btn-primary') : ''}</div></div>`;
    }
    const waiting = p.members.filter(x => x.user !== p.host && x.state === 'aguardando').map(x => x.name), here = p.members.filter(x => x.state !== 'desconectado').length;
    const why = here < 2 ? 'Chame pelo menos um amigo.' : waiting.length ? `Falta confirmar: ${waiting.map(esc).join(', ')}.` : 'Todos prontos.';
    const ready = m.mine?.state === 'pronto';
    return host ? `<div class="lb-pe"><p>${why}</p><div>${b('fechar', 'Encerrar', 'btn danger')}${b('largar', 'Iniciar', 'btn-primary', here < 2 || waiting.length > 0)}</div></div>`
      : `<div class="lb-pe"><p>${ready ? 'Esperando o anfitrião iniciar.' : 'Confirme quando o carro estiver pronto.'}</p><div>${b('sair', 'Sair', 'btn danger')}${b('pronto', ready ? 'Não estou pronto' : 'Estou pronto', ready ? 'btn' : 'btn-primary')}</div></div>`;
  }
}
