/**
 * Conexão WebSocket do multiplayer (/ws, autenticada pelo cookie de login).
 * Envia o estado do jogador (carro e, a pé, o personagem) ~12 vezes por segundo enquanto algo muda;
 * parado, só 2 vezes por segundo (o suficiente para quem entra na sala te ver). Repassa ao jogo o que
 * chega dos outros jogadores.
 */
const SEND_INTERVAL = 1000 / 12;
const IDLE_INTERVAL = 500;
const BOAT_SEND_INTERVAL = 1000 / 12;
/** Sem internet o navegador demora minutos para fechar o WebSocket: o jogo pergunta a cada 5 s e desiste sem resposta. */
export const HEARTBEAT = { every: 5000, timeout: 9000, tick: 1000 };
const CONNECT_TIMEOUT = 10000, JOIN_TIMEOUT = 10000;
/** Esperas para religar sozinho fora das salas (amigos e convites precisam da conexão aberta também no menu). */
const REVIVE_DELAYS = [500, 2000, 5000, 10000, 20000];
/** Número desta janela: o servidor distingue uma reconexão dela de outra aba com a mesma conta. */
const WINDOW_ID = Math.random().toString(36).slice(2, 12);

export class MultiplayerClient {
  constructor() {
    this.ws = null;
    this.room = null;            // { id, name, map, isPrivate, ... } depois do "welcome"
    this.clubInfo = null;
    this.you = null;
    this.lastSent = 0;
    this.lastBoatSent = 0;
    this.pending = null;         // { resolve, reject } do join em andamento
    this.state = [];             // último estado enviado (reaproveitado)
    this.lastFlags = -1;
    this.clockSamples = [];      // medidas do ping: { rtt, offset }
    this.pingSentAt = 0;
    this.clockOffset = 0;        // relógio do servidor − relógio local (welcome e pong trazem a hora do servidor)
    // eventos (o Game/RemotePlayers preenchem)
    this.onPlayerJoin = null;    // ({id, name, look})
    this.onPlayerLeave = null;   // (id)
    this.onState = null;         // (id, p, f)
    this.onLook = null;          // (id, look)
    this.onMap = null;           // (id, map)   outro jogador atravessou o túnel
    this.onSeat = null;          // ({driver, passenger})
    this.onUnseat = null;        // ({driver, passenger})
    this.onSeatError = null;     // (mensagem)
    this.onClubInfo = null;      // ({seed, host, agents?})
    this.onClubSnapshot = null;  // (agents)
    this.onBoatSeats = null;     // ({pilot, passengers, state?})
    this.onBoatState = null;     // (values)
    this.onBoatError = null;     // (mensagem)
    this.onTaxi = null;          // (mensagem taxi_*) estado compartilhado do táxi: passageiros, pedidos, corridas
    this.onRace = null;          // (mensagem race_*) corridas de rua: largadas abertas, corridas em andamento, resultados
    this.onGym = null;           // (mensagem gym_*) academias: quem treina, disputas de barra, convites, recordes
    this.onNitro = null;         // ({carId, charge, tank, active, empty}) o servidor desligou ou recusou o nitro
    this.onDisconnect = null;    // (motivo, kicked) kicked: o servidor derrubou esta janela (conta aberta em outra)
    this.onSocial = null;        // (mensagem) amigos, presença, convites e competições; também { t: 'offline' } e { t: 'kicked' }
    this.askedAt = 0;            // ping sem resposta desde quando (0: nada pendente)
    this.deadline = 0;
    this.wanted = false;         // manter a conexão aberta mesmo fora das salas
    this.opening = null;         // conexão sendo aberta: { promise, cancel }
    this.reviveTries = 0;
  }

  get connected() { return this.ws?.readyState === WebSocket.OPEN; }
  get inRoom() { return this.connected && !!this.room; }

  /** Hora do servidor agora (ms desde 1970): a mesma para todos os jogadores (ciclo de dia e noite). */
  serverNow() { return Date.now() + this.clockOffset; }

  /** Conta aberta: a conexão fica de pé no menu e no treino solo, e volta sozinha se cair (numa sala, quem cuida é o Reconnector). */
  stayOnline() {
    this.wanted = true;
    this.reviveTries = 0;
    this.#revive();
  }

  #revive() {
    clearTimeout(this.reviveTimer);
    if (!this.wanted || this.connected || this.opening) return;
    const delay = REVIVE_DELAYS[Math.min(this.reviveTries++, REVIVE_DELAYS.length - 1)];
    this.reviveTimer = setTimeout(() => { if (this.wanted && !this.connected) this.connect().catch(() => this.#revive()); }, delay);
  }

  /** Mensagem de amigos, convites e competições; false se não há conexão. */
  social(message) {
    this.#send(message);
    return this.connected;
  }

  connect() {
    if (this.connected) return Promise.resolve();
    if (this.opening) return this.opening.promise;
    this.#drop(null);
    let cancel;
    const promise = new Promise((resolve, reject) => {
      const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + location.pathname.replace(/[^/]*$/, '') + 'ws?w=' + WINDOW_ID;
      const ws = new WebSocket(url);
      this.ws = ws;
      const fail = cancel = () => reject(new Error('Não foi possível conectar ao servidor multiplayer.'));
      const limit = setTimeout(() => { if (this.ws === ws) this.#drop(null); fail(); }, CONNECT_TIMEOUT);
      ws.onopen = () => {
        clearTimeout(limit);
        this.reviveTries = 0;
        this.#startHeartbeat();
        resolve();
      };
      ws.onerror = () => { clearTimeout(limit); fail(); };
      ws.onclose = () => { clearTimeout(limit); fail(); this.#drop('Conexão com o servidor perdida.'); };
      ws.onmessage = e => { this.askedAt = 0; this.#receive(e.data); };
    });
    const opening = this.opening = { promise, cancel };
    promise.catch(() => {}).finally(() => { if (this.opening === opening) this.opening = null; });
    return promise;
  }

  /** Larga a conexão atual na hora (sem esperar o navegador fechar); message: avisa o jogo, se estava numa sala. */
  #drop(message) {
    const ws = this.ws, wasInRoom = !!this.room, kicked = this.kickedMessage, opening = this.opening;
    this.opening = null;
    opening?.cancel();
    clearInterval(this.beat);
    this.ws = null;
    this.room = null;
    this.clubInfo = null;
    this.askedAt = 0;
    this.kickedMessage = null;
    if (ws) {
      ws.onopen = ws.onerror = ws.onclose = ws.onmessage = null;
      ws.close();
    }
    const pending = this.pending;
    this.pending = null;
    pending?.reject(new Error('Conexão encerrada.'));
    if (kicked) this.wanted = false;               // a outra janela assumiu a conta: insistir derrubaria uma à outra sem parar
    if (ws && message) this.onSocial?.(kicked ? { t: 'kicked', message: kicked } : { t: 'offline' });
    if (wasInRoom && message) this.onDisconnect?.(kicked || message, !!kicked);
    else if (message) this.#revive();
  }

  #startHeartbeat() {
    let last = performance.now(), lastPing = last;
    this.askedAt = 0;
    clearInterval(this.beat);
    this.beat = setInterval(() => {
      const now = performance.now(), late = now - last > HEARTBEAT.tick * 3;
      last = now;
      // o jogo ficou parado (mapa carregando, aba em segundo plano): a resposta pode estar na fila, conta de novo
      if (late && this.askedAt) this.askedAt = now;
      if (this.askedAt && now - this.askedAt > this.deadline) return this.#drop('Conexão com o servidor perdida.');
      if (!this.askedAt && now - lastPing >= HEARTBEAT.every) lastPing = now, this.#ask(HEARTBEAT.timeout);
    }, HEARTBEAT.tick);
  }

  #ask(timeout) {
    if (!this.askedAt) this.askedAt = performance.now();
    this.deadline = timeout;
    this.pingSentAt = performance.now();
    this.#send({ t: 'ping' });
  }

  /** O navegador avisou que a rede caiu, ou um pedido à API falhou: confere já, com prazo curto. */
  check() {
    if (this.connected) this.#ask(2500);
  }

  /** Entra numa sala; resolve com os jogadores já presentes. */
  async join(roomId, password) {
    await this.connect();
    return new Promise((resolve, reject) => {
      const limit = setTimeout(() => this.#drop(null), JOIN_TIMEOUT);
      this.pending = { resolve: m => { clearTimeout(limit); resolve(m); }, reject: err => { clearTimeout(limit); reject(err); } };
      this.#send({ t: 'join', room: roomId, password });
    });
  }

  leave() {
    if (this.connected && this.room) this.#send({ t: 'leave' });
    this.room = null;
    this.clubInfo = null;
    this.#revive();                            // saiu da partida com a conexão caída: volta a tentar por conta própria
  }

  disconnect() {
    this.wanted = false;
    this.leave();
    this.#drop(null);
  }

  /** Aparência mudou (oficina, troca de carro): o servidor relê do banco e avisa a sala. */
  announceLook() {
    if (this.connected) this.#send({ t: 'look' });
  }

  /** Atravessou o túnel: passa a ver (e ser visto por) quem está no outro mapa. */
  announceMap(map) {
    if (this.inRoom) this.#send({ t: 'map', map });
  }

  announceClubSnapshot(agents) {
    if (this.inRoom && this.clubInfo?.host === this.you) this.#send({ t: 'club_snapshot', agents });
  }

  requestPassengerSeat(driverId) {
    if (this.inRoom) this.#send({ t: 'seat', driver: driverId });
  }

  leavePassengerSeat() {
    if (this.inRoom) this.#send({ t: 'unseat' });
  }

  // ------------------------------------------------------------------ táxi (o servidor valida e decide tudo)
  taxiToggle(on) { this.#send({ t: 'taxi_toggle', on: !!on }); }
  taxiRequest(dx, dz) { this.#send({ t: 'taxi_request', dx, dz }); }
  taxiCancelRequest() { this.#send({ t: 'taxi_cancel_request' }); }
  taxiAccept(id) { this.#send({ t: 'taxi_accept', id }); }
  taxiBoard() { this.#send({ t: 'taxi_board' }); }
  taxiCancel() { this.#send({ t: 'taxi_cancel' }); }
  raceOpen(race) { this.#send({ t: 'race_open', race }); }
  raceGo() { this.#send({ t: 'race_go' }); }
  raceLeave() { this.#send({ t: 'race_leave' }); }
  /** Checkpoints a partir de `from` (ms desde a largada) que o servidor pode não ter visto: sem sinal ou sem conexão. */
  raceResume(id, from, times, score) { this.#send({ t: 'race_resume', id, from, times, score: Math.round(score ?? -1) }); }
  raceScore(points) { this.#send({ t: 'race_score', points: Math.round(points) }); }

  /** Academias (ver GymHub no servidor): valem numa sala e também no treino solo, com a conta conectada. */
  gym(type, data) { this.#send({ t: 'gym_' + type, ...data }); }

  requestBoatBoard() {
    if (this.inRoom) this.#send({ t: 'boat_board' });
  }

  leaveBoat() {
    if (this.inRoom) this.#send({ t: 'boat_leave' });
  }

  sendBoatState(now, values) {
    if (!this.inRoom || now - this.lastBoatSent < BOAT_SEND_INTERVAL) return;
    this.lastBoatSent = now;
    this.#send({ t: 'boat_state', p: values });
  }

  /** O meu avião saiu do hangar (o servidor lê qual é) ou voltou para ele. */
  airOn(on) { if (this.inRoom) this.#send({ t: 'air', on }); }

  /** Estado do avião (16 valores, ver Aviation.js); a cadência é de quem chama. */
  sendAirState(values) { if (this.inRoom) this.#send({ t: 'air_state', p: values }); }

  /**
   * Estado: dirigindo, [x, z, h, vx, vz, esterço, arfagem, rolagem, vel. longitudinal, altura do piso]; a pé,
   * [carro x, z, h, personagem x, z, y, direção, velocidade, altura do piso do carro] + flags (bits, ver STATE_FLAGS).
   */
  sendState(now, values, flags) {
    const elapsed = now - this.lastSent;
    if (!this.inRoom || elapsed < SEND_INTERVAL) return;
    if (elapsed < IDLE_INTERVAL && flags === this.lastFlags && !this.#changed(values)) return;   // nada mudou
    this.lastSent = now;
    this.lastFlags = flags;
    const p = this.state;
    p.length = values.length;
    for (let i = 0; i < values.length; i++) p[i] = values[i];
    this.ws.send(JSON.stringify({ t: 's', p, f: flags }));
  }

  /**
   * Hora do servidor pela resposta do ping: conta metade da ida e volta e, entre as últimas medidas, vale a de menor
   * atraso (uma resposta que demorou na rede não desloca o relógio).
   */
  #syncClock(time) {
    const rtt = Math.max(0, performance.now() - this.pingSentAt);
    this.clockSamples.push({ rtt, offset: time + rtt / 2 - Date.now() });
    if (this.clockSamples.length > 8) this.clockSamples.shift();
    this.clockOffset = this.clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
  }

  #changed(values) {
    const p = this.state;
    if (p.length !== values.length) return true;
    for (let i = 0; i < values.length; i++) if (Math.abs(p[i] - values[i]) > 0.004) return true;
    return false;
  }

  #send(obj) {
    if (this.connected) this.ws.send(JSON.stringify(obj));
  }

  #receive(text) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    switch (m.t) {
      case 'welcome':
        if (m.time) this.clockOffset = m.time - Date.now(), this.clockSamples = [];
        this.room = m.room;
        this.you = m.you;
        this.lastFlags = -1;               // manda o estado inteiro já no próximo quadro
        this.state.length = 0;
        this.clubInfo = m.club || null;
        if (this.clubInfo) this.onClubInfo?.(this.clubInfo);
        if (m.boat) this.onBoatSeats?.(m.boat);
        this.pending?.resolve(m);
        this.pending = null;
        break;
      case 'error':
        if (this.pending) { this.pending.reject(Object.assign(new Error(m.message), { code: m.code })); this.pending = null; }
        break;
      case 'join': this.onPlayerJoin?.(m.player); break;
      case 'leave': this.onPlayerLeave?.(m.id); break;
      case 's': this.onState?.(m.id, m.p, m.f); break;
      case 'look': this.onLook?.(m.id, m.look); break;
      case 'map': this.onMap?.(m.id, m.map); break;
      case 'seat': this.onSeat?.({ driver: m.driver, passenger: m.passenger }); break;
      case 'unseat': this.onUnseat?.({ driver: m.driver, passenger: m.passenger }); break;
      case 'seat_error': this.onSeatError?.(m.message); break;
      case 'boat_seats': this.onBoatSeats?.(m); break;
      case 'boat_state': this.onBoatState?.(m.p); break;
      case 'air': this.onAir?.(m.id, m.look); break;
      case 'air_state': this.onAirState?.(m.id, m.p); break;
      case 'boat_error': this.onBoatError?.(m.message); break;
      case 'club_host':
        this.clubInfo = { ...this.clubInfo, seed: m.seed, host: m.host || null, agents: m.agents };
        this.onClubInfo?.(this.clubInfo);
        if (m.agents) this.onClubSnapshot?.(m.agents);
        break;
      case 'club_snapshot':
        if (this.clubInfo) this.clubInfo = { ...this.clubInfo, agents: m.agents };
        this.onClubSnapshot?.(m.agents);
        break;
      case 'nitro': this.onNitro?.(m); break;
      case 'kicked': this.kickedMessage = m.message, this.sessionClosed = !!m.session; break;
      case 'hello':
        this.you = m.you;
        if (m.time) this.clockOffset = m.time - Date.now(), this.clockSamples = [];
        this.onSocial?.(m);
        break;
      case 'pong': if (m.time) this.#syncClock(m.time); break;
      default:
        if (m.t?.startsWith('taxi_')) this.onTaxi?.(m);
        else if (m.t?.startsWith('race_')) this.onRace?.(m);
        else if (m.t?.startsWith('gym_')) this.onGym?.(m);
        else this.onSocial?.(m);
        break;
    }
  }
}
