import { $ } from '../../utils/Helpers.js';
import { ago, KIND_NAMES, trackName, whereabouts } from '../../social/names.js';
import { carLine, esc, lap, n, ord, paint, photo, pts } from './common.js';

/** Perfil público de um jogador (o seu ou o de outro): ID, carro, números e as últimas disputas entre amigos. */
export class ProfileCard {
  constructor(ui) {
    this.ui = ui;
    this.social = ui.social;
    this.id = null;
    this.data = null;
  }

  /** Busca pelo ID e abre. Devolve a mensagem de erro, se não achou. */
  async show(id) {
    const asked = this.asking = {};
    try {
      const data = await this.ui.game.api.playerProfile(id);
      if (this.asking !== asked) return null;
      this.id = data.id;
      this.data = data;
      this.confirming = null;
      this.ui.openModal('profile');
      return null;
    } catch (err) {
      if (this.ui.modal === 'profile' || !$('tab-friends').getClientRects().length) this.ui.game.iface.toast(err.message);
      return err.message;
    }
  }

  async reload() {
    if (this.ui.modal !== 'profile') return;
    try {
      const data = await this.ui.game.api.playerProfile(this.id);
      if (this.ui.modal === 'profile' && data.id === this.id) this.data = data, this.render();
    } catch { this.ui.closeModal(); }           // bloqueado pelo outro lado, conta apagada
  }

  async click(b) {
    const s = this.social, { id, name } = this.data, what = b.dataset.perfil;
    if (what === 'copiar') return this.ui.copyId(id);
    if (what === 'compartilhar') return this.ui.shareId();
    if ((what === 'remover' || what === 'bloquear') && this.confirming !== what) {      // dois toques: sem janela de confirmação
      this.confirming = what;
      return this.render();
    }
    if (what === 'convidar') {
      this.ui.closeModal();
      this.ui.friends.menuOf = id;
      return this.ui.game.iface.openTab('friends');
    }
    b.disabled = true;
    this.confirming = null;
    const run = { adicionar: () => s.add(id, name), aceitar: () => s.accept(id, name), recusar: () => s.decline(id), cancelar: () => s.cancelRequest(id),
      remover: () => s.remove(id, name), bloquear: () => s.block(id, name), desbloquear: () => s.unblock(id, name) }[what];
    await run?.();
    this.reload();
  }

  render() {
    const p = this.data, s = this.social, self = p.relation === 'self', friend = s.friend(p.id), g = this.ui.game;
    const state = friend && s.link === 'on' ? friend.state : p.state, look = self && g.session.selected;
    const car = state?.car || (look ? { ...look, colors: look.colors } : null), t = p.stats;
    const online = self || state?.online;
    const stat = (v, label) => `<div><b>${v}</b><span>${label}</span></div>`;
    let html = `<div class="caixa-head"><b>${esc(p.name)}</b><span></span><button class="fechar" type="button" data-fechar aria-label="Fechar">✕</button></div>` +
      `<div class="pf-id"><span>ID</span><b>${p.id}</b><button class="btn-small" type="button" data-perfil="copiar">Copiar</button>${self ? '<button class="btn-small" type="button" data-perfil="compartilhar">Compartilhar</button>' : ''}</div>`;
    if (self || friend || p.state) {
      html += `<div class="pf-agora">${photo(this.ui.session, online ? car : null)}<div><em class="${online ? 'on' : ''}">${self ? 'Você' : online ? 'Online' : 'Offline'}</em>` +
        `<p>${online ? esc(self && !state?.online ? 'No menu' : whereabouts(state)) : p.lastSeen || friend?.lastSeen ? `Visto ${ago(friend?.lastSeen || p.lastSeen)}` : ''}</p>${online && state?.car ? `<p>${carLine(state.car)}</p>` : ''}</div></div>`;
    }
    html += `<div class="pf-numeros">${stat(n(t.bestDrift), 'melhor drift')}${stat(t.raceWins, `vitórias em ${n(t.raceFinishes)} corridas de rua`)}${stat(t.trailLevel, 'nível na trilha do Guru')}` +
      `${stat(`${t.friendRaceWins}/${t.friendRaces}`, 'corridas entre amigos vencidas')}${stat(`${t.friendDriftWins}/${t.friendDrifts}`, 'disputas de drift vencidas')}${stat(new Date(p.since).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }), 'joga desde')}</div>`;
    if (p.matches.length) {
      html += '<h4>Últimas disputas entre amigos</h4><ol class="pf-lista">' + p.matches.map(m =>
        `<li><b>${ord(m.place)}</b><span>${KIND_NAMES[m.kind]} · ${esc(trackName(m.track))}<small>${m.players} pilotos${m.winner ? ` · venceu ${esc(m.winner)}` : ''} · ${ago(m.at)}</small></span><i>${m.kind === 'drift' ? pts(m.score) : lap(m.ms)}</i></li>`).join('') + '</ol>';
    }
    paint($('social-card'), html + this.#foot(p));
  }

  #foot(p) {
    const b = (what, label, cls = 'btn') => `<button class="${cls}" type="button" data-perfil="${what}">${label}</button>`;
    const ask = (what, label, sure) => b(what, this.confirming === what ? sure : label, this.confirming === what ? 'btn danger armado' : 'btn danger');
    const block = ask('bloquear', 'Bloquear', 'Bloquear mesmo?');
    const list = {
      self: '', blocked: b('desbloquear', 'Desbloquear'),
      friends: block + ask('remover', 'Remover', 'Remover mesmo?') + (this.social.friend(p.id)?.state?.online ? b('convidar', 'Convidar', 'btn-primary') : ''),
      sent: block + b('cancelar', 'Cancelar pedido'), received: block + b('recusar', 'Recusar') + b('aceitar', 'Aceitar pedido', 'btn-primary'),
      none: block + b('adicionar', 'Adicionar amigo', 'btn-primary'),
    }[p.relation];
    return list ? `<div class="garagem-foot"><span></span>${list}</div>` : '';
  }
}
