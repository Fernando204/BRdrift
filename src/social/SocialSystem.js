import { PartyMatch } from './PartyMatch.js';
import { KIND_NAMES, PLACE_NAMES, trackName } from './names.js';
import { SocialUi } from '../ui/social/SocialUi.js';

const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
const EMPTY = () => ({ friends: [], received: [], sent: [], blocked: [] });

/**
 * Amigos, presença e convites. Quem manda é o servidor: as listas vêm da API e o que muda chega pela conexão do
 * multiplayer, que fica aberta desde o login (menu, treino solo e salas). Aqui só se guarda a última notícia e se pede
 * coisas; a corrida ou o drift combinado com os amigos fica em PartyMatch e as telas em ui/social.
 */
export class SocialSystem {
  constructor(game) {
    this.game = game;
    this.playerId = null;
    this.lists = EMPTY();
    this.loaded = false;
    this.link = 'off';               // off | on | espera (conta aberta em outra janela)
    this.invites = new Map();        // recebidos: id -> convite
    this.asked = new Map();          // enviados: id -> { id, to, name, kind, expiresAt }
    this.match = new PartyMatch(this);
    this.ui = new SocialUi(this);
    this.sentAt = '';
    game.mp.onSocial = m => this.#receive(m);
  }

  get party() { return this.match.party; }
  get mp() { return this.game.mp; }
  get active() { return this.game.session.loggedIn && !this.game.offlineAccount; }
  /** Hora do servidor (ms). */
  now() { return this.mp.serverNow(); }
  friend(id) { return this.lists.friends.find(f => f.id === id) || null; }
  get onlineCount() { return this.link === 'on' ? this.lists.friends.filter(f => f.state?.online).length : 0; }

  // ------------------------------------------------------------------ conta
  start() {
    this.playerId = this.game.session.profile?.playerId || null;
    this.mp.stayOnline();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.#everySecond(), 1000);
    this.refresh();
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.reloading);
    this.lists = EMPTY();
    this.loaded = false;
    this.link = 'off';
    this.playerId = null;
    this.invites.clear();
    this.asked.clear();
    this.match.forget();
    this.ui.reset();
  }

  /** Lê as listas da API (ao entrar, ao voltar de uma queda e quando uma amizade muda). */
  async refresh() {
    if (!this.active) return;
    const run = this.loadRun = {};
    try {
      const lists = await this.game.api.friends();
      if (this.loadRun !== run) return;
      this.lists = lists;
      this.loaded = true;
      this.error = null;
    } catch (err) {
      if (this.loadRun !== run) return;
      this.error = err.message;
    }
    this.ui.changed();
  }

  #refreshSoon() {
    clearTimeout(this.reloading);
    this.reloading = setTimeout(() => this.refresh(), 150);
  }

  /** Diz onde estou quando muda (nas salas o servidor já sabe o mapa; a Ilha do Drift é um lugar dentro da rodovia). */
  #everySecond() {
    const g = this.game, map = g.world.map, f = g.focus;
    if (this.link === 'on') {
      const at = !g.started ? { map: null } : { map: map?.id, ...(g.gym?.active ? { place: 'academia' } : map?.driftway?.inside(f.x, f.z, 40) ? { place: 'ilha' } : {}) };
      const key = JSON.stringify(at);
      if (key !== this.sentAt && this.mp.social({ t: 'at', ...at })) this.sentAt = key;
    }
    const now = this.now();
    for (const [id, i] of this.asked) if (now > i.expiresAt + 3000) this.asked.delete(id);
    for (const [id, i] of this.invites) if (now > i.expiresAt + 3000) this.invites.delete(id);
    this.ui.second();
  }

  // ------------------------------------------------------------------ mensagens do servidor
  #receive(m) {
    switch (m.t) {
      case 'hello': return this.#hello(m);
      case 'offline':
        this.link = 'off';
        this.sentAt = '';
        break;
      case 'kicked':
        if (this.mp.sessionClosed) return this.game.sessionEnded(m.message);   // sessão encerrada em outro aparelho: volta para a entrada
        this.link = 'espera';
        this.match.forget();
        if (!this.mp.room) this.game.iface.toast(m.message);
        break;
      case 'presence': {
        const f = this.friend(m.id);
        if (!f) return this.#refreshSoon();
        const was = f.state?.online;
        f.state = m.state;
        if (m.lastSeen) f.lastSeen = m.lastSeen;
        if (!was && m.state.online) this.ui.cameOnline(f);
        break;
      }
      case 'friends_changed':
        if (m.action === 'requested') this.ui.request(m);
        else if (m.action === 'accepted') this.game.iface.toast(`${m.name} aceitou seu pedido de amizade`, 'ok');
        this.#refreshSoon();
        return;
      case 'invite':
        this.invites.set(m.invite.id, m.invite);
        this.ui.invited(m.invite);
        break;
      case 'invite_sent': this.asked.set(m.id, m); break;
      case 'invite_end': this.#inviteEnd(m); break;
      case 'invite_go': this.#go(m); break;
      case 'social_error':
        this.game.iface.toast(m.message);
        this.ui.changed();                        // o botão que ficou esperando volta
        return;
      case 'party': this.match.onParty(m.party); break;
      case 'party_scores': return this.match.onScores(m);
      case 'party_gone': this.match.onGone(m); break;
      default: return;
    }
    this.ui.changed();
  }

  #hello(m) {
    this.playerId = m.playerId;
    this.sentAt = '';
    if (m.standby) {
      this.link = 'espera';
      if (this.claiming) this.mp.social({ t: 'takeover' });
      this.claiming = false;
      return this.ui.changed();
    }
    this.claiming = false;
    this.link = 'on';
    this.invites.clear();                         // os que ainda valem vêm logo em seguida
    if (this.party) this.mp.social({ t: 'party_get' });
    this.refresh();
  }

  /** "Usar nesta janela": traz a conta para cá (a outra janela sai). */
  claim() {
    this.claiming = true;
    if (this.mp.connected) this.mp.social({ t: 'takeover' });
    else this.mp.stayOnline();
  }

  #inviteEnd(m) {
    const mine = this.asked.has(m.id), toast = (text, kind) => this.game.iface.toast(text, kind);
    const invite = this.invites.get(m.id);
    this.asked.delete(m.id);
    this.invites.delete(m.id);
    this.ui.inviteGone(m.id);
    if (m.reason === 'replaced') return;
    if (mine) {
      if (m.reason === 'accepted') toast(`${m.name} aceitou seu convite`, 'ok');
      else if (m.reason === 'declined') toast(`${m.name} recusou o convite`);
      else if (m.reason === 'expired') toast(`${m.name} não respondeu ao convite`);
      else if (m.reason === 'unavailable') toast(m.message || `O convite para ${m.name} não vale mais`);
    } else if (invite) {
      if (m.reason === 'cancelled') toast(`${m.from} cancelou o convite`);
      else if (m.reason === 'expired') toast(`O convite de ${m.from} venceu`);
      else if (m.reason === 'unavailable') toast(m.message || `O convite de ${m.from} não vale mais`);
    }
  }

  /** Aceitei um convite para a mesma sessão: entro na sala, perto de quem chamou. */
  async #go(m) {
    const g = this.game;
    this.ui.closeAll();
    try {
      await g.playRoom(m.room, null, { near: m });
      g.hud.message(`Você entrou na sessão de ${m.host}`, 4);
    } catch (err) {
      g.iface.loading(false);
      g.iface.toast(err.message);
    }
  }

  // ------------------------------------------------------------------ pedidos
  /** Chama a API, mostra o erro se houver e recarrega as listas. Devolve true se deu certo. */
  async #ask(action, done) {
    try {
      const r = await action();
      if (done) this.game.iface.toast(typeof done === 'function' ? done(r) : done, 'ok');
      await this.refresh();
      return true;
    } catch (err) {
      this.game.iface.toast(err.message);
      this.ui.changed();
      return false;
    }
  }

  add(id, name) { return this.#ask(() => this.game.api.friendRequest(id), r => (r.result === 'accepted' ? `Você e ${name} agora são amigos` : `Pedido enviado para ${name}`)); }
  accept(id, name) { return this.#ask(() => this.game.api.friendAnswer(id, 'accept'), `Você e ${name} agora são amigos`); }
  decline(id) { return this.#ask(() => this.game.api.friendAnswer(id, 'decline')); }
  cancelRequest(id) { return this.#ask(() => this.game.api.friendAnswer(id, 'cancel')); }
  remove(id, name) { return this.#ask(() => this.game.api.friendRemove(id), `${name} saiu da sua lista de amigos`); }
  block(id, name) { return this.#ask(() => this.game.api.friendBlock(id, true), `Você bloqueou ${name}`); }
  unblock(id, name) { return this.#ask(() => this.game.api.friendBlock(id, false), `Você desbloqueou ${name}`); }

  /** Convite já enviado a este amigo e ainda sem resposta. */
  invitedTo(id) { return [...this.asked.values()].find(i => i.to === id) || null; }

  inviteToParty(id) { this.#send({ t: 'invite_party', to: id }); }

  /** "Andar junto": convida para a sala em que estou; fora de uma sala, abre uma só para convidados. */
  async inviteToSession(id) {
    const g = this.game;
    if (!this.mp.inRoom) {
      try {
        const room = await g.api.createSession(g.started ? g.world.mapId : 'salto');
        await g.playRoom(room.id, null);
      } catch (err) {
        g.iface.loading(false);
        return g.iface.toast(err.message);
      }
    }
    this.#send({ t: 'invite_session', to: id });
  }

  cancelInvite(id) { this.#send({ t: 'invite_cancel', id }); }

  answer(id, yes) {
    if (!this.invites.has(id)) return;
    if (yes && this.party) {                      // só dá para estar numa disputa por vez
      const i = this.invites.get(id);
      if (i.kind !== 'session') return this.game.iface.toast('Saia da disputa em que você está antes de aceitar.');
    }
    this.#send({ t: yes ? 'invite_accept' : 'invite_decline', id });
    this.ui.inviteGone(id);
  }

  #send(message) {
    if (!this.mp.social(message)) this.game.iface.toast('Sem conexão com o servidor. Tente de novo em instantes.');
  }

  // ------------------------------------------------------------------ competições
  createParty(kind, rules = {}) { this.#send({ t: 'party_create', kind, ...rules }); }
  setRules(rules) { this.#send({ t: 'party_set', ...rules }); }
  ready(on) { this.#send({ t: 'party_ready', ready: on }); }
  startParty() { this.#send({ t: 'party_start' }); }
  endParty() { this.#send({ t: 'party_end' }); }
  closeParty() { this.#send({ t: 'party_close' }); }
  leaveParty() { this.#send({ t: 'party_leave' }); }
  kick(user) { this.#send({ t: 'party_kick', user }); }

  /** Frase do convite nas notificações. */
  inviteText(i) {
    if (i.kind === 'session') return { title: 'Andar junto', text: `${PLACE_NAMES[i.map] || 'Sala'} · ${i.players}/${i.max} na sala` };
    const p = i.party || {};
    const rules = i.kind === 'race' ? (p.laps > 1 ? `${p.laps} voltas` : '1 volta') : `${p.rounds} rodada${p.rounds > 1 ? 's' : ''} de ${p.seconds} s`;
    return { title: KIND_NAMES[i.kind], text: `${trackName(p.track)} · ${rules} · ${p.players}/${p.max} pilotos` };
  }

  // ------------------------------------------------------------------ jogo
  update(dt) { this.match.update(dt); }
  sortedFriends() {
    const rank = f => (this.link === 'on' && f.state?.online ? 0 : 1);
    return [...this.lists.friends].sort((a, b) => rank(a) - rank(b) || byName(a, b));
  }
}
