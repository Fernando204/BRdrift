import { $ } from '../../utils/Helpers.js';
import { ago, cleanId, whereabouts } from '../../social/names.js';
import { carLine, copyText, esc, paint, photo, plural } from './common.js';

/** Aba Amigos do menu: seu ID, busca, pedidos, quem está online (carro e lugar) e os convites. */
export class FriendsPanel {
  constructor(ui) {
    this.ui = ui;
    this.social = ui.social;
    this.menuOf = null;              // amigo com as opções de convite abertas
    const root = this.root = $('tab-friends');
    root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b && !b.disabled) this.#click(b);
    });
    $('am-busca').addEventListener('submit', e => {
      e.preventDefault();
      this.#search();
    });
    $('am-busca-id').addEventListener('input', () => { $('am-erro').textContent = ''; });
  }

  async #search() {
    const id = cleanId($('am-busca-id').value), error = $('am-erro');
    if (!id) return void (error.textContent = 'Digite ou cole o ID do jogador.');
    error.textContent = '';
    const problem = await this.ui.profile.show(id);
    if (problem) error.textContent = problem;
    else $('am-busca-id').value = '';
  }

  #click(b) {
    const s = this.social, { id, nome } = b.dataset;
    if ('copiar' in b.dataset) return this.ui.copyId();
    if ('convidarFora' in b.dataset) return this.ui.shareId();
    if (b.dataset.criar) return this.ui.create(b.dataset.criar);
    if (b.dataset.usar) return s.claim();
    if (b.dataset.tentar) return s.refresh();
    switch (b.dataset.acao) {
      case 'perfil': return this.ui.profile.show(id);
      case 'aceitar': b.disabled = true; return s.accept(id, nome);
      case 'recusar': b.disabled = true; return s.decline(id);
      case 'cancelar': b.disabled = true; return s.cancelRequest(id);
      case 'desbloquear': b.disabled = true; return s.unblock(id, nome);
      case 'convidar':
        this.menuOf = this.menuOf === id ? null : id;
        return this.render();
      case 'desconvidar': return s.cancelInvite(b.dataset.convite);
      default:
    }
    if (b.dataset.chamar) {
      this.menuOf = null;
      this.ui.invite(id, b.dataset.chamar);
      this.render();
    }
  }

  render() {
    const s = this.social, { received, sent, blocked } = s.lists;
    $('am-meu-id').textContent = s.playerId || '–';
    for (const b of this.root.querySelectorAll('[data-criar]')) b.disabled = s.link !== 'on' || !!s.party;
    let html = '';
    if (s.link === 'espera') html += '<div class="am-aviso"><p>Sua conta está aberta em outra janela. Amigos e convites funcionam numa janela por vez.</p><button class="btn" type="button" data-usar="1">Usar nesta janela</button></div>';
    else if (s.error && !s.loaded) html += `<div class="am-aviso"><p>${esc(s.error)}</p><button class="btn" type="button" data-tentar="1">Tentar de novo</button></div>`;
    else if (s.link === 'off' && s.loaded) html += '<div class="am-aviso"><p>Sem conexão em tempo real. Religando: quem está online aparece assim que ela voltar.</p></div>';
    if (received.length) html += this.#section(plural(received.length, 'pedido recebido', 'pedidos recebidos'), received.map(p => this.#request(p, true)), 'pedidos');
    const friends = s.sortedFriends(), online = friends.filter(f => s.link === 'on' && f.state?.online), rest = friends.filter(f => !online.includes(f));
    if (online.length) html += this.#section(`Online <i>${online.length}</i>`, online.map(f => this.#friend(f)), 'online');
    if (rest.length) html += this.#section(`${s.link === 'on' ? 'Offline' : 'Seus amigos'} <i>${rest.length}</i>`, rest.map(f => this.#offline(f)));
    if (s.loaded && !friends.length) {
      html += '<div class="am-vazio"><h3>Ninguém na lista ainda</h3><p>Passe o seu ID para um amigo ou cole o dele em “Adicionar pelo ID”. Quando ele aceitar, você vê aqui o carro e o lugar em que ele está e pode chamar para correr.</p></div>';
    } else if (!s.loaded && !s.error) html += '<p class="muted">Carregando a sua lista…</p>';
    if (sent.length) html += this.#section('Pedidos enviados', sent.map(p => this.#request(p, false)));
    if (blocked.length) html += this.#section('Bloqueados', blocked.map(p => this.#blocked(p)));
    paint($('am-listas'), html);
  }

  #section(title, rows, cls = '') { return `<section class="am-secao ${cls}"><h3>${title}</h3>${rows.join('')}</section>`; }

  #who(p, line) {
    return `<button class="am-quem" type="button" data-acao="perfil" data-id="${p.id}"><b>${esc(p.name)}</b><small>${line}</small></button>`;
  }

  #request(p, received) {
    const d = `data-id="${p.id}" data-nome="${esc(p.name)}"`;
    return `<div class="am-linha">${this.#who(p, p.id)}<span class="am-botoes">${received
      ? `<button class="btn" type="button" data-acao="recusar" ${d}>Recusar</button><button class="btn-primary" type="button" data-acao="aceitar" ${d}>Aceitar</button>`
      : `<button class="btn" type="button" data-acao="cancelar" ${d}>Cancelar pedido</button>`}</span></div>`;
  }

  #blocked(p) {
    return `<div class="am-linha">${this.#who(p, 'Não pode convidar nem adicionar você')}<span class="am-botoes"><button class="btn" type="button" data-acao="desbloquear" data-id="${p.id}" data-nome="${esc(p.name)}">Desbloquear</button></span></div>`;
  }

  #offline(f) {
    const seen = this.social.link === 'on' && f.lastSeen ? `Visto ${ago(f.lastSeen)}` : this.social.link === 'on' ? 'Offline' : 'Esperando a conexão';
    return `<div class="am-linha fora">${this.#who(f, seen)}</div>`;
  }

  #friend(f) {
    const s = this.social, st = f.state, invited = s.invitedTo(f.id), left = invited ? Math.max(0, Math.ceil((invited.expiresAt - s.now()) / 1000)) : 0;
    const busy = ['race', 'drift'].includes(st.activity);
    const action = invited ? `<span class="am-espera">Convite enviado · <b data-vence="${invited.expiresAt}">${left} s</b></span><button class="btn" type="button" data-acao="desconvidar" data-id="${f.id}" data-convite="${invited.id}">Cancelar</button>`
      : `<button class="${this.menuOf === f.id ? 'btn-primary' : 'btn'}" type="button" data-acao="convidar" data-id="${f.id}" aria-expanded="${this.menuOf === f.id}">Convidar</button>`;
    return `<div class="am-linha on">${photo(this.ui.session, st.car)}${this.#who(f, `<em>${esc(whereabouts(st))}</em>${st.car ? `<span>${carLine(st.car)}</span>` : ''}`)}<span class="am-botoes">${action}</span>${this.menuOf === f.id && !invited ? this.#inviteMenu(f, busy) : ''}</div>`;
  }

  #inviteMenu(f, busy) {
    const s = this.social, p = s.party, opt = (kind, title, sub, off = false) => `<button type="button" data-chamar="${kind}" data-id="${f.id}" ${off ? 'disabled' : ''}><b>${title}</b><small>${sub}</small></button>`;
    if (busy) return '<div class="am-opcoes"><p class="muted">Está no meio de uma disputa. Convide quando terminar.</p></div>';
    if (p) {
      const full = p.members.length >= p.max, name = p.kind === 'race' ? 'Para a sua corrida' : 'Para a sua disputa de drift';
      return `<div class="am-opcoes">${opt('party', name, s.match.running ? 'Espere a disputa terminar' : full ? 'Está cheia' : `${p.members.length} de ${p.max} pilotos`, full || s.match.running)}</div>`;
    }
    const here = s.mp.inRoom;
    return `<div class="am-opcoes">${opt('session', 'Andar junto', here ? 'Vem para a sala em que você está' : 'Abre uma sala só para vocês')}${opt('race', 'Corrida', 'Você escolhe a pista e as voltas')}${opt('drift', 'Drift', 'Rodadas com pontos')}</div>`;
  }
}
