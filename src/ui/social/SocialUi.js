import { $ } from '../../utils/Helpers.js';
import { FriendsPanel } from './FriendsPanel.js';
import { LobbyPanel } from './LobbyPanel.js';
import { ProfileCard } from './ProfileCard.js';
import { PartyHud, left } from './PartyHud.js';
import { resultCard } from './results.js';
import { copyText, esc, paint } from './common.js';

const REQUEST_MS = 15000;      // o aviso de pedido de amizade some sozinho (ele continua na aba Amigos)

/** Telas dos amigos: abas do menu, cartão (perfil e resultado), avisos de convite e o quadro durante o jogo. */
export class SocialUi {
  constructor(social) {
    this.social = social;
    this.modal = null;             // null | 'profile' | 'result'
    this.notices = [];             // { key, until, invite? | request? }
    this.friends = new FriendsPanel(this);
    this.lobby = new LobbyPanel(this);
    this.profile = new ProfileCard(this);
    this.hud = new PartyHud(this);
    $('chip-eu').addEventListener('click', () => { if (social.playerId) this.profile.show(social.playerId); });
    $('social-modal').addEventListener('click', e => {
      if (e.target.id === 'social-modal') return this.closeModal();
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if ('fechar' in b.dataset) this.closeModal();
      else if (b.dataset.perfil) this.profile.click(b);
      else if (b.dataset.fim) this.#afterResult(b.dataset.fim);
    });
    $('avisos').addEventListener('click', e => {
      const b = e.target.closest('button'), box = e.target.closest('[data-aviso]');
      if (b && box) this.#answer(this.notices.find(x => x.key === box.dataset.aviso), b.dataset.resposta === 'sim');
    });
  }

  get game() { return this.social.game; }
  get session() { return this.game.session; }
  get #tab() { const i = this.game.iface; return i.screen === 'hub' ? i.tab : null; }

  // ------------------------------------------------------------------ atualização
  /** Chegou notícia: refaz só o que está à vista. */
  changed() {
    this.#badges();
    if (this.#tab === 'friends') this.friends.render();
    if (this.#tab === 'party') this.lobby.render();
    if (this.modal === 'profile') this.profile.render();
    this.hud.render();
  }

  /** Relógios das telas (validade dos convites, tempo da rodada): só o texto deles, uma vez por segundo. */
  second() {
    const now = this.social.now();
    for (const el of document.querySelectorAll('[data-vence]')) el.textContent = Math.max(0, Math.ceil((+el.dataset.vence - now) / 1000)) + ' s';
    if (!this.game.started) this.hud.el.hidden = true;
    else this.hud.render();
    for (const el of this.hud.el.querySelectorAll('[data-ate]')) el.textContent = left(+el.dataset.ate, now);
    const gone = this.notices.filter(x => now > x.until);
    if (gone.length) this.notices = this.notices.filter(x => !gone.includes(x)), this.#drawNotices();
    if (this.#tab === 'friends') this.friends.render();
  }

  #badges() {
    const s = this.social, el = $('friends-count'), asks = s.lists.received.length, on = s.onlineCount;
    el.hidden = !asks && !on;
    el.textContent = asks || on;
    el.className = 'aba-n' + (asks ? ' pedido' : '');
    el.title = asks ? 'Pedidos de amizade esperando' : 'Amigos online';
    $('tab-party-btn').hidden = !s.party;
    if (s.party) $('tab-party-btn').textContent = s.party.kind === 'race' ? 'Corrida' : 'Drift';
  }

  /** A aba foi aberta no menu. */
  opened(tab) {
    this.#badges();
    if (tab === 'friends') this.friends.render();
    else if (this.social.party) this.lobby.render();
    else this.game.iface.showTab('friends');
  }

  pauseMenu() {
    const p = this.social.party;
    $('pause-party').hidden = !p;
    if (p) $('pause-party').textContent = p.kind === 'race' ? 'Corrida entre amigos' : 'Drift entre amigos';
    $('pause-friends').textContent = this.social.onlineCount ? `Amigos (${this.social.onlineCount} online)` : 'Amigos';
  }

  reset() {
    this.closeModal();
    this.notices = [];
    this.#drawNotices();
    this.changed();
  }

  // ------------------------------------------------------------------ cartão
  openModal(kind) {
    const g = this.game;
    this.modal = kind;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    $('social-card').className = 'caixa-card ' + (kind === 'result' ? 'corrida-card disputa-card' : 'perfil-card');
    $('social-modal').hidden = false;
    if (kind === 'profile') this.profile.render();
  }

  closeModal() {
    if (!this.modal) return;
    this.modal = null;
    $('social-modal').hidden = true;
    this.game.input.releaseAll();
  }

  closeAll() {
    this.closeModal();
    this.lobby.picking = false;
  }

  showResults() {
    const m = this.social.match;
    this.openModal('result');
    paint($('social-card'), resultCard(m.party, m.me, m.backLabel));
  }

  #afterResult(what) {
    this.closeModal();
    if (what === 'voltar') this.social.match.leave();
    else this.game.iface.openTab('party');
  }

  partyGone() {
    if (this.modal === 'result') this.closeModal();
    if (this.#tab === 'party') this.game.iface.showTab('friends');
  }

  // ------------------------------------------------------------------ convites e pedidos
  /** Convida um amigo; corrida ou drift sem disputa aberta: cria uma e abre a preparação. */
  invite(id, kind) {
    const s = this.social;
    if (kind === 'session') return s.inviteToSession(id);
    if (!s.party) s.createParty(kind);
    s.inviteToParty(id);
    if (kind !== 'party') this.whenParty = true;
  }

  create(kind) {
    this.social.createParty(kind);
    this.whenParty = true;
  }

  /** Entrei numa disputa (criei ou aceitei um convite): mostra a preparação, se não estou dirigindo. */
  joinedParty() {
    if (this.whenParty || this.game.iface.screen === 'hub') this.game.iface.openTab('party');
    this.whenParty = false;
  }

  invited(i) {
    if (this.notices.some(x => x.key === i.id)) return;
    this.notices.push({ key: i.id, until: i.expiresAt, total: 60000, invite: i });
    this.game.audio?.playBlink?.(true);
    this.#drawNotices();
  }

  inviteGone(id) {
    if (!this.notices.some(x => x.key === id)) return;
    this.notices = this.notices.filter(x => x.key !== id);
    this.#drawNotices();
  }

  /** Academia: desafio na barra ou disputa aberta no salão. n: { key, name, text, until, total, answer(sim) }. */
  gymInvite(n) {
    if (this.notices.some(x => x.key === n.key)) return;
    this.notices.push({ key: n.key, until: n.until, total: n.total, gym: n });
    this.game.audio?.playBlink?.(true);
    this.#drawNotices();
  }

  gymInvitesGone() {
    if (!this.notices.some(x => x.gym)) return;
    this.notices = this.notices.filter(x => !x.gym);
    this.#drawNotices();
  }

  request(m) {
    const key = 'pedido-' + m.id;
    this.notices = this.notices.filter(x => x.key !== key);
    this.notices.push({ key, until: this.social.now() + REQUEST_MS, total: REQUEST_MS, request: m });
    this.#drawNotices();
  }

  cameOnline(f) { this.game.iface.toast(`${f.name} entrou no jogo`, 'ok'); }

  #answer(x, yes) {
    if (!x) return;
    if (x.invite) return this.social.answer(x.key, yes);
    if (x.gym) return this.inviteGone(x.key), x.gym.answer(yes);
    this.notices = this.notices.filter(y => y !== x);
    this.#drawNotices();
    yes ? this.social.accept(x.request.id, x.request.name) : this.social.decline(x.request.id);
  }

  /** Teclas 1 e 2 (ou o controle): respondem o aviso mais antigo. */
  answerFirst(yes) { if (this.notices.length) this.#answer(this.notices[0], yes); }

  /** Para o controle e o volante: os avisos também aparecem nas ações. */
  actions() {
    const x = this.notices[0];
    if (!x) return [];
    const name = (x.invite || x.gym || x.request).name.toUpperCase();
    return [['convite-sim', `ACEITAR ${x.invite ? 'CONVITE' : x.gym ? 'DESAFIO' : 'PEDIDO'} DE ${name}`, ''], ['convite-nao', 'RECUSAR', '']];
  }
  get actionsKey() { return this.notices[0]?.key || ''; }

  #drawNotices() {
    const input = this.game.input, now = this.social.now(), keys = a => (document.body.classList.contains('touch') ? '' : `<kbd>${input.label(a)}</kbd>`);
    paint($('avisos'), this.notices.slice(0, 3).map((x, i) => {
      const who = (x.invite || x.gym || x.request).name, t = x.invite && this.social.inviteText(x.invite), first = i === 0;
      const text = x.gym ? x.gym.text : x.invite ? (x.invite.kind === 'session' ? 'chama você para andar junto' : x.invite.kind === 'race' ? 'chama você para uma corrida' : 'chama você para uma disputa de drift') : 'quer ser seu amigo';
      return `<div class="aviso" data-aviso="${x.key}"><p><b>${esc(who)}</b> ${text}</p>${t ? `<small>${esc(t.text)}</small>` : ''}` +
        `<div class="aviso-botoes"><button class="btn" type="button" data-resposta="nao">Recusar${first ? keys('recusar') : ''}</button><button class="btn-primary" type="button" data-resposta="sim">Aceitar${first ? keys('aceitar') : ''}</button></div>` +
        `<i class="faixa"><i style="animation-duration:${x.total}ms;animation-delay:${Math.round(x.until - now - x.total)}ms"></i></i></div>`;
    }).join(''));
  }

  // ------------------------------------------------------------------ ID
  async copyId(id = this.social.playerId) {
    if (id) this.game.iface.toast(await copyText(id) ? `ID ${id} copiado` : `Seu ID é ${id}`, 'ok');
  }

  /** Celular: a folha de compartilhar do sistema; computador: copia um texto pronto com o ID. */
  async shareId() {
    const id = this.social.playerId, text = `Me adiciona no BRdrift! Meu ID de jogador é ${id}`;
    if (!id) return;
    if (navigator.share && document.body.classList.contains('touch')) {
      try { return void await navigator.share({ title: 'BRdrift', text }); } catch (err) { if (err.name === 'AbortError') return; }
    }
    this.game.iface.toast(await copyText(text) ? 'Mensagem com o seu ID copiada: é só colar para o amigo' : `Seu ID é ${id}`, 'ok');
  }
}
