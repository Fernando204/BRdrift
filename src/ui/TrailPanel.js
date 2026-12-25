import { $ } from '../utils/Helpers.js';
import { ARENAS } from '../environment/maps/arena/arenas.config.js';
import { TRAIL, LAST, LEVELS, SKINS, chapterOf, clock, colorOf, goalsOf, levelAt, mapOf, nextMilestone, nf, placeOf, skinAt, skinById, skinReachable } from '../drift/Trail.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const swatch = s => `background:conic-gradient(from 210deg at 30% 20%,${s.colors[0]},${s.colors[1]} 28%,${s.colors[2]} 52%,${s.colors[0]} 76%,${s.colors[1]})`;

/** Abas Trilha, Pistas e Skins do painel do Guru do Drift. O estado vem todo de DriftTrail; aqui só se desenha e se clica. */
export class TrailPanel {
  constructor(game, panel) {
    this.game = game;
    this.panel = panel;
    this.selected = null;
    $('trilha').addEventListener('click', e => {
      const n = e.target.closest('button[data-n]')?.dataset.n;
      if (n) this.selected = +n, this.renderTrail();
      if (e.target.closest('#trilha-ir')) this.#go(() => this.game.trail.start(this.selected));
    });
    $('pistas').addEventListener('click', e => {
      const id = e.target.closest('button[data-map]')?.dataset.map;
      if (id) this.#go(() => this.#visit(id));
    });
    $('skins').addEventListener('click', e => {
      const b = e.target.closest('button[data-skin]');
      if (b) this.#wear(b.dataset.skin || null, b);
    });
  }

  get trail() { return this.game.trail; }

  /** Fecha o painel e faz (se nada impedir). */
  #go(fn) {
    const why = this.trail.blocked();
    if (why) return void ($('guru-aviso').textContent = why);
    this.panel.close();
    fn();
  }

  #visit(id) {
    const g = this.game;
    if (g.world.mapId === id) return void g.hud.message('Você já está nessa pista', 2.5);
    if (!g.player.inVehicle) g.player.enter(g.vehicle, g.controller, false);
    this.trail.travel(id, 'Drift Tour');
  }

  async #wear(id, button) {
    button.disabled = true;
    try { await this.trail.wear(id); $('guru-aviso').textContent = id ? `${skinById(id).name} aplicada no carro em uso.` : 'Pintura original de volta.'; } catch (err) { $('guru-aviso').textContent = err.message; }
    this.renderSkins();
  }

  render() {
    $('guru-aviso').textContent = '';
    this.selected = null;
    this.renderTrail(), this.renderTracks(), this.renderSkins();
  }

  renderTrail() {
    const t = this.trail, done = t.level, now = t.current, mark = nextMilestone(done), skin = skinAt(mark), from = mark - TRAIL.milestone;
    this.selected ??= now?.n ?? LAST;
    $('trilha-resumo').innerHTML = `<div class="tr-nivel"><small>${now ? 'NÍVEL ATUAL' : 'TRILHA PUBLICADA'}</small><b>${now ? now.n : '100%'}</b><span>${now ? esc(chapterOf(now.n)?.name || '') : 'concluída'}</span></div>`
      + `<div class="tr-barra"><div><span>${done} de ${LAST} níveis concluídos</span><span>${skin ? `Próximo marco: nível ${mark}` : ''}</span></div><i><em style="width:${Math.min(100, (done - from) / TRAIL.milestone * 100)}%"></em></i></div>`
      + (skin ? `<div class="tr-marco" title="${esc(skin.tagline)}"><i style="${swatch(skin)}"></i><div><small>${skinReachable(skin) ? 'RECOMPENSA LENDÁRIA' : 'PRÓXIMA TEMPORADA'}</small><b>${esc(skin.name)}</b></div></div>` : '');
    $('trilha-mapa').innerHTML = TRAIL.chapters.map(c => `<section><h4>${esc(c.name)} <span>${c.from}–${c.to}</span></h4><div class="tr-linha">`
      + LEVELS.slice(c.from - 1, c.to).map(l => {
        const state = l.n <= done ? 'feito' : l.n === done + 1 ? 'atual' : 'preso', s = skinAt(l.n);
        return `<button type="button" data-n="${l.n}" class="${state}${s ? ' lenda' : ''}${l.n === this.selected ? ' on' : ''}" style="--arena:${colorOf(l)}" aria-label="Nível ${l.n}, ${{ feito: 'concluído', atual: 'disponível', preso: 'bloqueado' }[state]}">${s ? '★' : state === 'feito' ? '✓' : l.n}${s || state === 'feito' ? `<small>${l.n}</small>` : ''}</button>`;
      }).join('') + '</div></section>').join('')
      + SKINS.filter(s => !skinReachable(s)).map(s => `<section class="futuro"><h4>Nível ${s.level} <span>em breve</span></h4><p>${esc(s.name)}: ${esc(s.tagline)}</p></section>`).join('');
    this.#renderLevel(levelAt(this.selected), done);
  }

  #renderLevel(l, done) {
    const t = this.trail, open = t.unlocked(l.n), first = l.n > done, best = t.best(l.n), here = this.game.world.mapId === mapOf(l), skin = skinAt(l.n);
    $('trilha-nivel').style.setProperty('--arena', colorOf(l));
    $('trilha-nivel').innerHTML = `<small>NÍVEL ${l.n} · ${esc(placeOf(l)).toUpperCase()}</small><h3>${esc(l.name)}</h3><p class="dica">“${esc(l.tip)}”</p>`
      + `<div class="tr-dados"><div><small>Tempo</small><b>${clock(l.time)}</b></div><div><small>Pontos</small><b>${nf(l.goals.points)}</b></div><div><small>Recompensa</small><b class="coins">${nf(l.reward)}</b></div></div>`
      + `<ul class="desafio-lista">${goalsOf(l).map(g => `<li><span>${esc(g.label)}</span></li>`).join('')}</ul>`
      + (skin ? `<div class="tr-lenda"><i style="${swatch(skin)}"></i><div><small>SKIN LENDÁRIA EXCLUSIVA</small><b>${esc(skin.name)}</b></div></div>` : '')
      + (best ? `<p class="muted small">Seu recorde: ${nf(best)} pontos</p>` : '')
      + (!first ? '<p class="muted small">Já concluído: vale repetir pelo recorde, sem nova recompensa.</p>' : !t.online ? '<p class="muted small">Sem conta: o progresso fica neste navegador e não paga moedas.</p>' : '')
      + (open ? `<button type="button" id="trilha-ir" class="btn-primary">${here ? 'Começar desafio' : `Ir para ${esc(placeOf(l))} e começar`}</button>` : `<button type="button" class="btn" disabled>Conclua o nível ${l.n - 1} para liberar</button>`);
  }

  renderTracks() {
    const here = this.game.world.mapId, t = this.trail;
    const card = (id, a) => {
      const count = LEVELS.filter(l => mapOf(l) === id), won = count.filter(l => l.n <= t.level).length;
      return `<li style="--a:${a.color};--b:${a.color2}" class="pista-${id}"><div class="pt-capa"><svg viewBox="${a.box || '-160 -150 320 300'}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="${a.path}"/></svg></div>`
        + `<div class="pt-info"><small>${esc(a.place)}</small><h3>${esc(a.name)}</h3><p>${esc(a.blurb)}</p><span>${esc(a.feel)}</span><span>${won}/${count.length} desafios</span></div>`
        + `<button type="button" class="${here === id ? 'btn' : 'btn-primary'}" data-map="${id}"${here === id ? ' disabled' : ''}>${here === id ? 'Você está aqui' : 'Andar livre'}</button></li>`;
    };
    $('pistas-lista').innerHTML = card('rodovia', { name: 'Ilha do Drift', place: 'Rodovia do Mar, km 1,7', color: '#ff4d3a', color2: '#ffc24a', blurb: 'O complexo de casa: anel largo, pátio de 360° e a Drift Garage do Guru.', feel: 'Anel largo · treino', path: 'M0-117a117 117 0 1 0 .1 0zM-30-45a35 35 0 1 0 .1 0z' })
      + Object.values(ARENAS).map(a => card(a.id, { ...a, path: outline(a), box: frame(a) })).join('');
  }

  renderSkins() {
    const t = this.trail, worn = t.worn;
    $('skins-lista').innerHTML = SKINS.map(s => {
      const own = t.skins.includes(s.id), on = worn === s.id;
      return `<li class="${own ? 'minha' : 'presa'}" style="--c1:${s.colors[0]};--c2:${s.colors[1]};--c3:${s.colors[2]}"><div class="sk-capa" style="${swatch(s)}"><em>LENDÁRIA</em>${own ? '' : `<strong>Nível ${s.level}</strong>`}</div>`
        + `<div><small>EXCLUSIVA DA TRILHA</small><h3>${esc(s.name)}</h3><p>${esc(s.tagline)}</p></div>`
        + (own ? `<button type="button" class="${on ? 'btn' : 'btn-primary'}" data-skin="${on ? '' : s.id}"${t.compatible ? '' : ' disabled'}>${!t.compatible ? 'Não serve no caminhão' : on ? 'Voltar à minha pintura' : 'Usar neste carro'}</button>`
          : `<button type="button" class="btn" disabled>${skinReachable(s) ? `Faltam ${s.level - t.level} níveis` : 'Em breve na trilha'}</button>`) + '</li>';
    }).join('');
  }
}
/** Enquadramento da capa: o traçado com folga. */
function frame(a) { const X = a.line.map(p => p[0]), Z = a.line.map(p => p[1]), x = Math.min(...X), z = Math.min(...Z), w = Math.max(...X) - x, h = Math.max(...Z) - z, m = Math.max(w, h) * 0.16; return [x - m, z - m, w + 2 * m, h + 2 * m].map(v => v.toFixed(0)).join(' '); }
/** Traçado da pista para a capa, a partir do eixo dela. */
function outline(a) { return 'M' + a.line.filter((_, i) => i % 2 === 0).map(([x, z]) => `${x.toFixed(0)} ${z.toFixed(0)}`).join('L') + 'Z'; }
