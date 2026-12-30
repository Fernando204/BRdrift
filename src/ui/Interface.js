import { ARENAS } from '../environment/maps/arena/arenas.config.js';
import { $ } from '../utils/Helpers.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { vehicleConfig } from '../vehicles/registry.js';
import { carMeters, carPhoto, carTags } from './CarSheet.js';
import { trackSvg } from './TrackOutline.js';
import { swatchOf } from '../vehicles/Finishes.js';
import { AccountPanel } from './AccountPanel.js';
import { AuthScreen } from './AuthScreen.js';
import { Garage } from './Garage.js';
import { levelStars, levelTheme } from '../systems/TaxiSystem.js';
import { appBridge } from '../platform/AppBridge.js';

const MAP_NAMES = { circuito: 'Circuito', salto: 'Salto de Pirapora', praia: 'Enseada do Sol', itavera: 'Itaverá', ...Object.fromEntries(Object.values(ARENAS).map(a => [a.id, a.name])) };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Telas fora do jogo: entrada (AuthScreen), carro inicial, menu principal (jogar, ranking, opções,
 * controles e conta, em AccountPanel) e pausa. Chama o Game para as ações e lê o perfil da Session. Carros novos se compram na
 * concessionária da cidade e se trocam nas garagens (environment/dealer e environment/garage).
 */
export class Interface {
  constructor(game) {
    this.game = game;
    this.root = $('ui');
    this.screen = null;
    this.tab = 'play';
    this.soloMap = 'circuito';
    this.garage = new Garage(game, this);   // usada pela oficina física (painel dentro do jogo)
    this.auth = new AuthScreen(game, this);
    this.account = new AccountPanel(game, this);
    this.#bindHub();
    this.#bindPause();
    game.session.onChange(p => this.#onProfile(p));
  }

  // ------------------------------------------------------------------ telas
  show(screen) {
    this.screen = screen;
    this.root.hidden = screen === null;
    for (const s of ['auth', 'starter', 'hub', 'pause']) $('screen-' + s).hidden = s !== screen;
    $('topbar').hidden = screen !== 'hub';
    this.root.dataset.screen = screen || '';
    this.#closeDrawers();
    if (screen !== 'auth') this.auth.clear();
    if (screen === 'hub') this.showTab(this.tab);
    if (screen === 'starter') this.#renderStarter();
    if (screen === 'auth' || screen === 'starter') this.game.showroom?.compose(screen);
  }

  hide() {
    this.show(null);
  }

  get open() { return this.screen !== null; }

  setOffline(offline) {
    this.root.classList.toggle('offline', offline);
  }

  /** Conta guardada no aparelho, sem internet: some o que depende do servidor (salas, amigos, ranking, dados da conta). */
  setNoInternet(on) {
    this.root.classList.toggle('sem-internet', on);
    $('app-online-text').textContent = on ? 'Com internet, volte para as salas, os amigos e as lojas. O que você ganhou aqui vai junto.'
      : 'Esta é a versão offline do app. Entre na sua conta uma vez com internet: depois dá para jogar nela mesmo sem conexão.';
    $('app-online-card').hidden = !on && !appBridge.canGoOnline;
    $('logout').hidden = on;
    this.renderPending();
  }

  /** O que já foi ganho sem internet e ainda não chegou ao servidor. */
  renderPending() {
    const o = this.game.offline, el = $('offline-fila');
    if (!o || !this.game.offlineAccount) return;
    const n = o.pendingWork, coins = o.pendingCoins;
    el.textContent = o.syncing ? 'Enviando seu progresso para a conta…'
      : !n ? 'Tudo enviado para a sua conta.'
        : `${n} ${n > 1 ? 'atividades guardadas' : 'atividade guardada'}${coins ? ` (${coins > 0 ? '+' : '−'}${Math.abs(coins).toLocaleString('pt-BR')} moedas)` : ''}: ${o.error?.status === 401 ? 'entre de novo na conta, com internet, para enviar.' : 'vai para a conta quando houver internet.'}`;
  }

  loading(text) {
    $('loading').hidden = !text;
    if (text) $('loading-text').textContent = text;
  }

  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => el.classList.add('out'), 3200);
    setTimeout(() => el.remove(), 3600);
  }

  /** Cartaz do carro em uso no menu: nome, classe, tração e as barras de desempenho (com o que está instalado nele). */
  #renderCaption() {
    const g = this.game, id = g.vehicleId, cfg = vehicleConfig(id);
    const setup = g.tuningSetup?.() || {}, html = cfg ? `<small>${cfg.kind === 'moto' ? 'Sua moto' : 'Seu carro'}</small><h1>${esc(cfg.name)}</h1>${carTags(id, setup)}${carMeters(id, setup)}` : '';
    if (html !== this.captionHtml) $('car-caption').innerHTML = this.captionHtml = html;
  }

  // ------------------------------------------------------------------ gavetas do Jogar (pistas do treino, salas)
  #openDrawer(id) {
    this.#closeDrawers();
    this.drawer = $('gaveta-' + id);
    this.drawer.hidden = false;
    if (id === 'salas') this.#loadRooms();
  }

  #closeDrawers() {
    if (this.drawer) this.drawer.hidden = true;
    this.drawer = null;
  }

  /** Fecha a gaveta aberta (Esc, voltar do controle e do Android). Retorna false se não havia nenhuma. */
  closeDrawer() {
    if (!this.drawer) return false;
    this.#closeDrawers();
    return true;
  }

  /** Um passo para trás dentro da tela: gaveta, formulário da conta ou recuperação de senha. Retorna false se não havia o que fechar. */
  stepBack() {
    if (this.screen === 'auth') return this.auth.back();
    return this.closeDrawer() || (this.screen === 'hub' && this.tab === 'conta' && this.account.closeForm());
  }

  #pickTrack(id) {
    this.soloMap = id;
    for (const x of $('solo-map').children) x.classList.toggle('on', x.dataset.map === id);
    $('solo-nome').textContent = MAP_NAMES[id];
    $('solo-pista').innerHTML = trackSvg(id);
  }

  // ------------------------------------------------------------------ entrar / criar conta
  /** O servidor envia e-mails? Sem envio, somem o e-mail do cadastro, o "esqueci minha senha" e o vínculo em Conta. */
  setMail(on) {
    this.mailOn = !!on;
    document.body.classList.toggle('com-email', this.mailOn);
    $('auth-user-rotulo').textContent = this.mailOn ? 'E-mail ou nome de usuário' : 'Nome de usuário';
    this.account.renderNotice(this.game.session.profile);
  }

  /** Tela de login. status: servidor que não responde (e oferece o modo offline); notice: por que o jogador voltou para cá. */
  showAuth(status = '', offlineAvailable = false, notice = '') {
    this.show('auth');
    this.auth.open(status, offlineAvailable, notice);
    this.game.loadAuthOptions();
  }

  // ------------------------------------------------------------------ carro inicial
  #renderStarter() {
    // só os carros marcados como iniciais no catálogo do servidor (os outros saem na concessionária)
    const starters = (this.game.session.catalog?.cars || []).filter(c => c.starter && VEHICLES[c.id]).map(c => c.id);
    const ids = starters.length ? starters : ['chevette', 'saveiro'];
    const cards = ids.map(id => this.#carCard(id, VEHICLES[id], `<button class="btn-primary wide" data-starter="${id}">Escolher</button>`));
    $('starter-cards').innerHTML = cards.join('');
    $('starter-cards').onclick = async e => {
      const b = e.target.closest('button[data-starter]');
      if (!b) return;
      b.disabled = true;
      try { await this.game.chooseStarter(b.dataset.starter); } catch (err) { this.toast(err.message); b.disabled = false; }
    };
  }

  #carCard(id, cfg, actions) {
    return `<div class="car-card">${carPhoto(id, swatchOf(cfg.colors[0]))}<h2>${esc(cfg.name)}</h2>${carTags(id)}${carMeters(id)}${actions}</div>`;
  }

  // ------------------------------------------------------------------ menu principal
  #bindHub() {
    $('tabs').addEventListener('click', e => {
      const b = e.target.closest('button[data-tab]');
      if (b) this.showTab(b.dataset.tab);
    });
    // cópia offline do app Android: o cartão "Jogar online" pede ao app para abrir a versão online
    $('app-online-card').hidden = !appBridge.canGoOnline;
    $('app-go-online').addEventListener('click', () => { this.game.offline?.save(); appBridge.canGoOnline ? appBridge.goOnline() : location.reload(); });
    $('play-city').addEventListener('click', () => this.#play(() => this.game.playCity()));
    $('logout').addEventListener('click', () => this.game.logout());
    $('play-global').addEventListener('click', () => this.#play(() => this.game.playRoom('global')));
    $('play-solo').addEventListener('click', () => this.#play(() => this.game.playSolo(this.soloMap)));
    $('solo-map').insertAdjacentHTML('beforeend', Object.values(ARENAS).map(a => `<button data-map="${a.id}">${a.name}</button>`).join(''));
    for (const b of $('solo-map').children) b.type = 'button', b.insertAdjacentHTML('afterbegin', trackSvg(b.dataset.map));
    this.#pickTrack(this.soloMap);
    $('screen-hub').addEventListener('click', e => {
      const b = e.target.closest('button[data-gaveta]');
      if (b) b.dataset.gaveta ? this.#openDrawer(b.dataset.gaveta) : this.#closeDrawers();
    });
    $('room-map').insertAdjacentHTML('beforeend', `<optgroup label="Arenas de drift">${Object.values(ARENAS).map(a => `<option value="${a.id}">${a.name}</option>`).join('')}</optgroup>`);
    $('solo-map').addEventListener('click', e => {
      const b = e.target.closest('button[data-map]');
      if (!b) return;
      this.#pickTrack(b.dataset.map);
      this.#closeDrawers();
    });
    $('offline-cars').addEventListener('click', e => {
      const b = e.target.closest('button[data-car]');
      if (b) this.game.selectVehicle(b.dataset.car).then(() => {
        this.#renderOfflineCars();
        this.#renderCaption();
      });
    });
    $('rooms-refresh').addEventListener('click', () => this.#loadRooms());
    $('room-list').addEventListener('click', e => {
      const b = e.target.closest('button[data-room]');
      if (!b) return;
      const pass = b.closest('.room').querySelector('input')?.value || '';
      if (!pass) return void ($('play-error').textContent = 'Digite a senha da sala.');
      this.#play(() => this.game.playRoom(b.dataset.room, pass));
    });
    $('create-room').addEventListener('submit', e => {
      e.preventDefault();
      const name = $('room-name').value.trim(), pass = $('room-pass').value, map = $('room-map').value;
      this.#play(async () => {
        const room = await this.game.api.createRoom(name, pass, map);
        await this.game.playRoom(room.id, pass);
      });
    });
  }

  async #play(action) {
    $('play-error').textContent = '';
    try {
      await action();
    } catch (err) {
      $('play-error').textContent = err.message;
      this.loading(false);
    }
  }

  showTab(tab) {
    if (tab === 'garage' || tab === 'shop') tab = 'play';   // oficina, loja e garagem ficam na cidade
    if (tab === 'conta' && (!this.game.session.loggedIn || this.game.offlineAccount)) tab = 'play';
    this.account.closeForm();
    this.tab = tab;
    for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === tab);
    for (const t of ['play', 'friends', 'party', 'ranking', 'options', 'controls', 'conta']) $('tab-' + t).hidden = t !== tab;
    $('screen-hub').dataset.tab = tab;
    this.#closeDrawers();
    this.game.showroom?.compose(tab === 'play' ? 'hub' : 'folha');
    this.#renderCaption();
    $('resume-card').hidden = !this.game.started;
    if (tab === 'play') {
      $('resume-info').textContent = this.game.matchDescription();
      this.#loadRooms();
      this.#renderOfflineCars();
      $('city-nome').textContent = this.game.offlineAccount ? MAP_NAMES[this.game.offlineCity] || 'Salto de Pirapora' : '';
      this.renderPending();
    }
    if (tab === 'friends' || tab === 'party') this.game.social.ui.opened(tab);
    if (tab === 'ranking') this.#loadRanking();
    if (tab === 'conta') this.account.load();
    if (tab === 'options') this.game.menu.refresh();
    if (tab === 'controls') this.game.menu.renderControls(), this.game.menu.refreshControllerSettings();
  }

  #renderOfflineCars() {
    $('offline-cars').innerHTML = Object.entries(VEHICLES).map(([id, cfg]) =>
      `<button data-car="${id}" class="${id === this.game.vehicleId ? 'on' : ''}">${esc(cfg.name)}</button>`).join('');
  }

  async #loadRooms() {
    if (!this.game.session.loggedIn || this.game.offlineAccount) return;
    try {
      const rooms = await this.game.api.rooms();
      const global = rooms.find(r => r.id === 'global');
      $('global-count').textContent = global ? global.players : 0;
      const priv = rooms.filter(r => r.isPrivate);
      $('salas-resumo').textContent = priv.length ? `${priv.length} ${priv.length > 1 ? 'salas abertas' : 'sala aberta'} agora.` : 'Com senha, para correr só com os amigos.';
      $('room-list').innerHTML = priv.length ? priv.map(r =>
        `<div class="room"><div class="room-main"><div class="room-name">${esc(r.name)}</div>` +
        `<div class="room-meta">${MAP_NAMES[r.map] || r.map} · ${r.players}/${r.maxPlayers} jogadores${r.mine ? ' · sua sala' : ''}</div></div>` +
        `<input type="password" placeholder="Senha" maxlength="32" aria-label="Senha da sala ${esc(r.name)}">` +
        `<button class="btn" data-room="${esc(r.id)}">Entrar</button></div>`).join('')
        : '<p class="muted small">Nenhuma sala aberta. Crie uma abaixo e chame os amigos.</p>';
    } catch (err) {
      $('room-list').innerHTML = `<p class="muted small">${esc(err.message)}</p>`;
    }
  }

  /** Carreira de taxista (servidor): nível, XP até o próximo, corridas, distância e dinheiro. */
  async #loadTaxiCareer() {
    const el = $('taxi-career'), s = this.game.session;
    el.hidden = true;
    if (!s.loggedIn) return;
    try {
      const c = await this.game.api.taxiCareer(), theme = levelTheme(c.level);
      const pct = c.nextLevelXp ? Math.min(100, (c.xp - c.levelMinXp) / (c.nextLevelXp - c.levelMinXp) * 100) : 100;
      const n = v => v.toLocaleString('pt-BR');
      el.style.setProperty('--lv', theme.color);
      el.innerHTML = `<h3>Carreira de taxista <span class="placa">${levelStars(c.level)} ${esc(c.levelName)}</span></h3>` +
        `<div class="faixa"><i style="width:${pct}%"></i></div>` +
        `<small class="muted">${n(c.xp)} XP${c.nextLevelXp ? ` · faltam ${n(c.nextLevelXp - c.xp)} para o próximo nível` : ' · nível máximo'} · tarifa R$ ${c.reaisPerKm.toFixed(2).replace('.', ',')}/km</small>` +
        `<div class="tc-grid"><div><b>${n(c.rides)}</b>corridas</div><div><b>${(c.meters / 1000).toFixed(1).replace('.', ',')} km</b>transportados</div>` +
        `<div><b class="coins">${n(c.coins)}</b>recebidos</div><div><b>${n(c.bestRideXp)}</b>melhor corrida (XP)</div></div>`;
      el.hidden = false;
    } catch { /* sem servidor: sem carreira */ }
  }

  async #loadRanking() {
    const s = this.game.session, p = s.profile;
    this.#loadTaxiCareer();
    if (p) {
      $('my-stats').innerHTML = `<div class="stat"><b>${p.bestDrift.toLocaleString('pt-BR')}</b><span>seu melhor drift</span></div>` +
        `<div class="stat"><b>${p.totalDriftPoints.toLocaleString('pt-BR')}</b><span>pontos no total</span></div>` +
        `<div class="stat"><b class="coins">${p.coins.toLocaleString('pt-BR')}</b><span>moedas</span></div>`;
    }
    try {
      const rows = await this.game.api.leaderboard();
      $('ranking-body').innerHTML = rows.length ? rows.map((r, i) =>
        `<tr class="${p && r.username === p.username ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.username)}</td>` +
        `<td>${r.bestDrift.toLocaleString('pt-BR')}</td><td>${r.totalDriftPoints.toLocaleString('pt-BR')}</td></tr>`).join('')
        : '<tr><td colspan="4" class="muted">Ninguém pontuou ainda. Seja o primeiro!</td></tr>';
    } catch (err) {
      $('ranking-body').innerHTML = `<tr><td colspan="4" class="muted">${esc(err.message)}</td></tr>`;
    }
  }

  #onProfile(p) {
    this.account.renderNotice(p);
    if (!p) return;
    $('chip-name').textContent = p.username;
    $('chip-avatar').textContent = p.username[0].toUpperCase();
    $('chip-coins').textContent = p.coins.toLocaleString('pt-BR');
  }

  // ------------------------------------------------------------------ pausa
  #bindPause() {
    $('pause-resume').addEventListener('click', () => this.game.resume());
    $('pause-restart').addEventListener('click', () => this.game.restart());
    $('pause-exit').addEventListener('click', () => this.game.exitToMenu());
    // opções durante a partida: abre o menu principal sem sair da sala (o jogo continua pausado)
    $('pause-options').addEventListener('click', () => {
      this.tab = 'options';
      this.show('hub');
    });
    for (const tab of ['friends', 'party']) $('pause-' + tab).addEventListener('click', () => this.openTab(tab));
    // direto na lista de comandos do controle
    $('pause-controls').addEventListener('click', () => {
      this.tab = 'controls';
      this.show('hub');
      $('pad-sheet').scrollIntoView({ block: 'start' });
    });
    $('resume-play').addEventListener('click', () => this.game.resume());
    $('resume-exit').addEventListener('click', () => this.game.exitToMenu());
  }

  /** Abre o menu numa aba; no meio da partida, ela fica pausada atrás. */
  openTab(tab) {
    if (this.game.started && !this.game.paused) this.game.pause();
    this.tab = tab;
    this.show('hub');
  }

  showPause(info) {
    $('pause-info').textContent = info;
    this.game.social.ui.pauseMenu();
    this.show('pause');
  }
}
