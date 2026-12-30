import { Mesh, ConeGeometry, CylinderGeometry, MeshBasicMaterial, AdditiveBlending, DoubleSide, Group } from 'three';
import { Character } from '../characters/Character.js';
import { Appearance } from '../characters/Appearance.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { formatDistance } from '../utils/MathUtils.js';
import { $ } from '../utils/Helpers.js';

/**
 * Modo Táxi multiplayer.
 *
 * Quem manda é o servidor (RoomTaxi): ele cria os passageiros NPC, guarda os pedidos de táxi dos jogadores, reserva a
 * corrida para o primeiro taxista que aceita, mede a distância e o tempo, paga e dá o XP. Aqui no cliente fica só
 * o que se vê e o que se pede: o botão do serviço, a lista de ofertas, o painel da corrida, os passageiros desenhados
 * (a aparência vem da semente do servidor: todos veem a mesma pessoa), os marcadores e a tela de resultado.
 *
 * Mensagens do servidor: taxi_world, taxi_driver, taxi_npc, taxi_npc_del, taxi_req, taxi_req_del, taxi_myreq,
 * taxi_ride, taxi_end, taxi_profile, taxi_error (ver RoomTaxi.java).
 */
export const LEVEL_THEME = [
  { color: '#9aa3ad', stars: 1 },
  { color: '#4cc38a', stars: 2 },
  { color: '#3b9cff', stars: 3 },
  { color: '#b07bff', stars: 4 },
  { color: '#ffc928', stars: 5, elite: true },
];
export const levelTheme = level => LEVEL_THEME[Math.max(1, Math.min(LEVEL_THEME.length, level || 1)) - 1];
export const levelStars = level => '★'.repeat(levelTheme(level).stars);

/** Cidades onde o táxi trabalha (as do servidor: taxi-spots.json). */
export const TAXI_MAPS = ['salto', 'jua', 'tupi', 'maraca', 'pitanga', 'praia', 'aurora', 'itavera'];

const RENDER_RANGE = 170;        // passageiros a menos disso (m) ganham corpo 3D
const DROP_RANGE = 250;          // e o perdem acima disso (histerese)
const MAX_BODIES = 8;            // corpos 3D ao mesmo tempo
const ARROW_RANGE = 380;         // setas amarelas sobre quem espera (só para quem está em serviço)
const OFFER_RANGE = 1400;        // m: ofertas mais longe que isso não aparecem
const BOARD_SPEED = 5;           // m/s: parado o bastante para embarcar
const WALK_SPEED = 1.7;
const PASSENGER_SPEED = 9;       // m/s: tempo de chegada estimado do táxi (passageiro)

const reais = v => 'R$ ' + v.toFixed(2).replace('.', ',');
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class TaxiSystem {
  constructor(game) {
    this.game = game;
    this.cfg = null;                 // tabela da carreira (GET /api/taxi/rates)
    this.career = null;              // carreira do jogador (servidor)
    this.drivers = new Map();        // id -> { on, lvl, busy }
    this.npcs = new Map();           // id -> passageiro do servidor + corpo 3D (se perto)
    this.requests = new Map();       // pedidos de táxi em aberto (só para quem está em serviço)
    this.ride = null;                // minha corrida (como taxista ou passageiro)
    this.myReq = null;               // meu pedido: { id, st, t }
    this.offer = null;               // { kind: 'npc' | 'req', id }
    this.dismissed = new Map();      // ofertas ignoradas -> até quando
    this.leaving = [];               // passageiros que acabaram de descer e se afastam
    this.pendingOff = false;         // encerrar o serviço assim que a corrida for cancelada
    this.armed = 0;                  // confirmação de cancelamento (segundo toque até esta hora)
    this.shown = '';
    this.panelClock = 0;
    this.mapClock = 0;
    this.points = [];                // pontos desenhados nos mapas
    this.arrowGeo = new ConeGeometry(0.28, 0.55, 4);
    this.arrowMat = new MeshBasicMaterial({ color: 0xffc928 });
    this.pickup = this.#buildBeam(0xffc928);
    this.bound = false;
    this.#bindDom();
  }

  /** Quem manda no táxi: o servidor da sala ou, na conta jogada sem internet, o próprio aparelho (OfflineTaxi). */
  get mp() { return this.game.mode === 'offline' ? this.game.offlineTaxi : this.game.mp; }
  get map() { return this.game.world?.map; }
  get me() { return this.mp.you; }
  get on() { return !!this.drivers.get(this.me)?.on; }
  get level() { return this.career?.level || this.drivers.get(this.me)?.lvl || 1; }
  /** O táxi atende no mapa atual (as cidades; não a rodovia nem o circuito)? */
  get inCity() { return TAXI_MAPS.includes(this.game.world?.mapId); }
  get mapId() { return this.game.world?.mapId; }
  /** Passageiros e pedidos que estão na cidade onde o jogador está. */
  get hereNpcs() { return [...this.npcs.values()].filter(n => !n.map || n.map === this.mapId); }
  get hereRequests() { return [...this.requests.values()].filter(r => !r.map || r.map === this.mapId); }
  get active() { return this.mp.inRoom; }
  /** Com corrida em andamento o táxi não pode sair do mapa (o servidor cancela a corrida ao mudar de mapa). */
  get busy() { return !!this.ride; }
  get isDriver() { return this.ride?.driverId === this.me; }
  get isPassenger() { return !!this.ride && !this.isDriver; }

  // ------------------------------------------------------------------ ciclo de vida
  /** Chamado ao entrar numa sala (o servidor manda o mundo logo depois do welcome). */
  async start() {
    this.#refreshButtons();
    if (!this.cfg) {
      try { this.cfg = await this.game.api.taxiRates(); } catch { /* sem tabela: só os textos sem estimativa */ }
    }
  }

  /** Saiu da sala ou da partida: some tudo (o servidor guarda o estado; ao voltar ele reenvia). lost: a conexão caiu. */
  stop(lost = false) {
    for (const n of this.npcs.values()) this.#dropBody(n), this.#dropArrow(n);
    for (const l of this.leaving) l.char.dispose();
    this.leaving = [];
    this.npcs.clear();
    this.requests.clear();
    this.drivers.clear();
    this.#clearRide(lost);
    this.myReq = null;
    this.offer = null;
    this.pendingOff = false;
    this.points = [];
    if (this.game.remote) this.game.remote.taxiPoints = this.points, this.game.remote.taxiLevels.clear();
    this.pickup.visible = false;
    this.shown = '';
    this.#refreshButtons();
    $('taxi').hidden = true;
    $('taxi-result').hidden = true;
  }

  onMapChanged() {
    // o servidor cancela corrida e pedido ao trocar de mapa (taxi_end/taxi_myreq chegam em seguida)
    this.pickup.visible = false;
  }

  /** O carro vai ser trocado: tira o passageiro do modelo antigo (que será descartado). */
  detachPassenger() {
    for (const n of this.npcs.values()) if (n.char?.seat) n.char.detach(), n.seated = null;
  }

  shiftTimers() { /* a corrida é medida pelo servidor */ }

  // ------------------------------------------------------------------ mensagens do servidor
  handle(m) {
    switch (m.t) {
      case 'taxi_world': return this.#onWorld(m);
      case 'taxi_driver': return this.#onDriver(m);
      case 'taxi_npc': return this.#upsertNpc(m.npc);
      case 'taxi_npc_del': return this.#removeNpc(m.id);
      case 'taxi_req':
        this.requests.set(m.req.id, m.req);
        if (this.on && !this.ride) this.game.iface.toast(`Pedido de táxi: ${m.req.name}`, 'gold');
        return;
      case 'taxi_req_del': this.requests.delete(m.id); this.dismissed.delete(m.id); return;
      case 'taxi_myreq': return this.#onMyRequest(m);
      case 'taxi_ride': return this.#onRide(m.ride);
      case 'taxi_end': return this.#onEnd(m);
      case 'taxi_profile': this.career = m.career; this.#refreshButtons(); return;
      case 'taxi_error': this.game.hud.message(m.message, 3); return;
      default: return;
    }
  }

  #onWorld(m) {
    if (m.partial) {
      this.requests.clear();
      for (const r of m.requests || []) this.requests.set(r.id, r);
      return;
    }
    const seen = new Set();
    for (const n of m.npcs || []) seen.add(n.id), this.#upsertNpc(n);
    for (const id of [...this.npcs.keys()]) if (!seen.has(id)) this.#removeNpc(id, true);
    this.drivers.clear();
    for (const d of m.drivers || []) this.#onDriver(d);
    this.requests.clear();
    for (const r of m.requests || []) this.requests.set(r.id, r);
    if (m.ride) this.#onRide(m.ride); else this.#clearRide();
    this.#refreshButtons();
  }

  #onDriver(d) {
    if (d.on) this.drivers.set(d.id, { on: true, lvl: d.lvl, busy: !!d.busy });
    else this.drivers.delete(d.id);
    this.game.remote?.setTaxi(d.id, d.on ? d.lvl : 0);
    if (d.id === this.me) {
      if (d.on) this.game.hud.message('Modo táxi ligado: aguardando passageiros', 2.5);
      else this.requests.clear(), this.offer = null;
      this.#refreshButtons();
    }
  }

  #onMyRequest(m) {
    const text = {
      accepted: 'Um taxista aceitou seu pedido!', expired: 'Nenhum taxista aceitou o pedido a tempo.', cancelled: 'Pedido cancelado.',
      nodrivers: 'Os taxistas saíram de serviço: pedido cancelado.',
    }[m.st];
    if (m.st === 'searching') this.myReq = { id: m.id, st: 'searching', t: performance.now(), drivers: m.drivers };
    else {
      this.myReq = null;
      if (text) this.game.hud.message(text, 3);
    }
    this.#refreshButtons();
  }

  #onRide(ride) {
    const first = !this.ride || this.ride.id !== ride.id;
    this.ride = ride;
    this.myReq = null;
    this.offer = null;
    this.armed = 0;
    const gps = this.map?.gps;
    if (gps && this.inCity) {
      gps.autoClear = false;
      gps.beam.visible = true;
      if (ride.phase === 'pickup') {
        if (this.isDriver) {
          gps.setDestination(ride.px, ride.pz);
          gps.beam.visible = ride.kind !== 'npc';
        } else gps.clear();
      } else gps.setDestination(ride.dx, ride.dz);
    }
    if (first) {
      this.game.hud.message(this.isDriver ? `Corrida aceita: ${ride.passengerName}` : `${ride.driverName} aceitou sua corrida!`, 3);
    } else if (ride.phase === 'ride') {
      this.game.hud.message(`Em viagem · ${ride.destName}`, 3);
    }
    this.#refreshButtons();
  }

  #onEnd(m) {
    const ride = this.ride, wasDriver = this.isDriver;
    this.#clearRide();
    if (m.outcome === 'done' && m.result) {
      if (m.result.career) this.career = m.result.career;
      this.#showResult(m, wasDriver || m.driverName === this.game.session.profile?.username);
      this.game.api.me().then(p => { this.game.session.set(p); this.game.hud.setCoins(p.coins); }).catch(() => {});
    } else {
      this.game.hud.message(m.reason || 'Corrida cancelada', 3.5);
      if (m.outcome === 'invalid') this.game.iface.toast(m.reason || 'Corrida não registrada');
    }
    if (this.pendingOff) {
      this.pendingOff = false;
      this.mp.taxiToggle(false);
    }
    void ride;
    this.#refreshButtons();
  }

  /** keepRoute: a conexão caiu; o destino continua no GPS e some ao chegar, como um marcado pelo jogador. */
  #clearRide(keepRoute = false) {
    const had = !!this.ride;
    this.ride = null;
    this.pickup.visible = false;
    const gps = this.map?.gps;
    if (!gps || !had) return;                 // sem corrida, o destino é do jogador (ou de outro serviço)
    if (keepRoute) gps.autoClear = gps.beam.visible = true;
    else gps.autoClear = true, gps.beam.visible = true, gps.clear();
  }

  // ------------------------------------------------------------------ passageiros NPC (estado do servidor)
  #upsertNpc(s) {
    let n = this.npcs.get(s.id);
    if (!n) {
      n = { id: s.id, char: null, seated: null, arrow: null, y: 0 };
      this.npcs.set(s.id, n);
    }
    const before = n.st;
    Object.assign(n, s);
    if (before === undefined || before === s.st) return;
    // transições visíveis para todos: reservado (para de acenar), embarcado (senta no carro) e liberado (volta ao ponto)
    if (s.st === 'in') {
      n.boarding = true;
      if (s.d === this.me) this.#openDoor(this.game.vehicle, 1.9);
    } else if (before === 'in') {
      this.#dropBody(n);
    }
  }

  #removeNpc(id, silent = false) {
    const n = this.npcs.get(id);
    if (!n) return;
    this.npcs.delete(id);
    this.#dropArrow(n);
    if (!silent && n.char && n.seated) this.#alight(n);
    else this.#dropBody(n);
  }

  /** Chegou ao destino: o passageiro desce pela porta e se afasta; some depois de alguns segundos. */
  #alight(n) {
    const vehicle = n.seated, driver = this.#driverState(n.d);
    if (!vehicle || !driver) return this.#dropBody(n);
    const side = 1, c = Math.cos(driver.h), s = Math.sin(driver.h);
    const x = driver.x - c * 1.25 * side, z = driver.z + s * 1.25 * side;
    const y = this.map?.surfaceHeight?.(x, z) ?? 0;
    n.char.setPose(null);
    n.char.exitVehicle(this.game.scene, x, y, z, driver.h - Math.PI / 2);
    this.#openDoor(vehicle, 1.8);
    this.leaving.push({ char: n.char, x, z, h: driver.h - Math.PI / 2, wait: 1.4, life: 6, y });
    n.char = null;
    n.seated = null;
  }

  #dropBody(n) {
    if (n.char) n.char.dispose();
    n.char = null;
    n.seated = null;
  }

  #dropArrow(n) {
    if (n.arrow) n.arrow.removeFromParent(), n.arrow = null;
  }

  #openDoor(vehicle, seconds) {
    if (!vehicle?.passengerDoor) return;
    vehicle.passengerDoorTarget = 1;
    setTimeout(() => { if (vehicle) vehicle.passengerDoorTarget = 0; }, seconds * 1000);
  }

  /** Posição e direção do carro do taxista d (o seu ou o de um jogador remoto). */
  #driverState(id) {
    if (id === this.me) return this.game.controller?.state;
    return this.game.remote.players.get(id)?.proxy.state;
  }

  #vehicleOf(id) {
    return id === this.me ? this.game.vehicle : this.game.remote.players.get(id)?.vehicle;
  }

  // ------------------------------------------------------------------ botões
  #bindDom() {
    $('btaxi').addEventListener('pointerdown', e => { e.preventDefault(); this.toggleService(); });
    $('bchamar').addEventListener('pointerdown', e => { e.preventDefault(); this.callTaxi(); });
    $('taxi-accept').addEventListener('click', () => this.accept());
    $('taxi-skip').addEventListener('click', () => this.skip());
    $('taxi-board').addEventListener('click', () => this.board());
    $('taxi-cancel').addEventListener('click', () => this.cancel());
    $('tr-close').addEventListener('click', () => { $('taxi-result').hidden = true; });
  }

  /** Botão "Modo táxi": liga e desliga o serviço (com corrida em andamento, pede confirmação antes de cancelá-la). */
  toggleService() {
    const g = this.game;
    if (!this.mp.inRoom) return void g.hud.message('O Modo Táxi funciona nas salas online (sala global ou privada).', 3);
    if (this.myReq || this.isPassenger) return void g.hud.message('Termine sua corrida como passageiro antes de trabalhar.', 3);
    if (this.on) {
      if (this.ride) {
        if (performance.now() > this.armed) {
          this.armed = performance.now() + 4000;
          return void g.hud.message('Há uma corrida em andamento! Toque de novo para cancelá-la e encerrar o serviço.', 4);
        }
        this.pendingOff = true;
        this.mp.taxiCancel();
        return;
      }
      this.mp.taxiToggle(false);
      g.hud.message('Modo táxi desligado', 2);
    } else {
      if (!this.inCity) return void g.hud.message('O táxi só atende dentro das cidades.', 3);
      this.mp.taxiToggle(true);
    }
  }

  /** Botão "Chamar táxi": pede uma corrida até o destino marcado no GPS (ou cancela o pedido em aberto). */
  callTaxi() {
    const g = this.game;
    if (!this.mp.inRoom) return;
    if (this.myReq) return void this.mp.taxiCancelRequest();
    if (!this.inCity) return void g.hud.message('O táxi só atende dentro das cidades.', 3);
    const dest = this.map?.gps?.destination;
    if (!dest) {
      g.hud.message(`Marque o destino no mapa (${g.input.label('map')}) e use Chamar táxi de novo.`, 4);
      if (!g.gpsMap.open) g.gpsMap.show(g.focus);
      return;
    }
    this.mp.taxiRequest(dest.x, dest.z);
  }

  accept() {
    if (!this.offer || this.ride) return;
    this.mp.taxiAccept((this.offer.kind === 'npc' ? 'N' : '') + this.offer.id);
  }

  skip() {
    if (!this.offer) return;
    this.dismissed.set((this.offer.kind === 'npc' ? 'N' : '') + this.offer.id, performance.now() + 60000);
    this.offer = null;
  }

  board() {
    if (this.canBoard()) this.mp.taxiBoard();
  }

  /** Cancelar: pedido em aberto, corrida (com confirmação no segundo toque se já houver passageiro a bordo; confirmed: já confirmou). */
  cancel(confirmed = false) {
    if (this.myReq) return void this.mp.taxiCancelRequest();
    if (!this.ride) return;
    if (this.ride.phase === 'ride' && !confirmed && performance.now() > this.armed) {
      this.armed = performance.now() + 4000;
      return void this.game.hud.message('Passageiro a bordo! Toque em Cancelar de novo para confirmar (sem pagamento).', 4);
    }
    this.mp.taxiCancel();
  }

  canBoard() {
    const r = this.ride, g = this.game;
    if (!r || !this.isDriver || r.phase !== 'pickup' || r.kind !== 'npc' || !g.player.inVehicle) return false;
    const s = g.controller.state, boardRadius = this.cfg?.boardRadius ?? 14;
    return Math.hypot(s.x - r.px, s.z - r.pz) <= boardRadius && g.controller.speedMs <= BOARD_SPEED;
  }

  /** Ação contextual (tecla de ação, toque ou controle): embarcar o passageiro que espera ao lado. */
  action() {
    return this.canBoard() ? ['taxi-embarcar', 'EMBARCAR PASSAGEIRO'] : null;
  }

  #refreshButtons() {
    const inRoom = this.mp.inRoom, b = $('btaxi'), c = $('bchamar');
    b.hidden = !inRoom;
    c.hidden = !inRoom || this.on || !!this.ride || this.game.mode === 'offline';   // sem internet não há outros taxistas
    const on = this.on;
    b.textContent = on ? 'Modo táxi: ligado' : 'Modo táxi: desligado';
    b.classList.toggle('on', on);
    b.classList.toggle('work', on && !!this.ride);
    b.setAttribute('aria-pressed', String(on));
    c.textContent = this.myReq ? 'Cancelar pedido' : 'Chamar táxi';
    this.shown = '';
  }

  // ------------------------------------------------------------------ a cada quadro
  update(dt) {
    if (!this.mp.inRoom || !this.game.world?.map) return;
    const now = performance.now();
    this.#updateBodies(dt);
    this.#updateLeaving(dt);
    this.#updateMarkers(now);
    if ((this.panelClock -= dt) <= 0) {
      this.panelClock = 0.25;
      this.#chooseOffer(now);
      this.#updatePanel(now);
    }
    if ((this.mapClock -= dt) <= 0) {
      this.mapClock = 0.5;
      this.#updateMapPoints();
    }
  }

  #focusXZ() {
    const f = this.game.focus;
    return f ? { x: f.x, z: f.z } : { x: 0, z: 0 };
  }

  /** Corpos 3D dos passageiros: só os próximos (e os que estão num carro), sempre no máximo MAX_BODIES. */
  #updateBodies(dt) {
    if (!this.inCity) return;
    const f = this.#focusXZ(), map = this.map, scene = this.game.scene;
    let bodies = 0;
    for (const n of this.npcs.values()) if (n.char) bodies++;
    for (const n of this.npcs.values()) {
      if (n.map && n.map !== this.mapId) {        // de outra cidade: sem corpo aqui
        if (n.char) this.#dropBody(n), bodies--;
        continue;
      }
      if (n.st === 'in') {
        this.#updateSeated(n, scene);
        continue;
      }
      const d = Math.hypot(n.x - f.x, n.z - f.z);
      if (n.char) {
        if (n.seated) { n.char.detach(); n.seated = null; n.char.standIn(scene, n.x, n.z, n.f, n.y); }   // voltou ao ponto
        if (d > DROP_RANGE) { this.#dropBody(n); bodies--; continue; }
        n.char.setGesture(n.st === 'wait' ? 'wave' : null);
        n.char.moveTo(n.x, n.z, n.f, 0, n.y);
      } else if (d < RENDER_RANGE && bodies < MAX_BODIES) {
        n.char = new Character(Appearance.fromSeed('taxi' + n.seed));   // a mesma pessoa em todos os clientes
        n.y = map.surfaceHeight?.(n.x, n.z) ?? 0;
        n.char.standIn(scene, n.x, n.z, n.f, n.y);
        bodies++;
      }
    }
  }

  /** Passageiro no carro do taxista (o meu ou o de outro jogador): senta no banco do passageiro ou, na moto, na garupa. */
  #updateSeated(n, scene) {
    const vehicle = this.#vehicleOf(n.d);
    if (!vehicle) {
      if (n.char) this.#dropBody(n);
      return;
    }
    if (!n.char) {
      n.char = new Character(Appearance.fromSeed('taxi' + n.seed));
      n.y = this.map.surfaceHeight?.(n.x, n.z) ?? 0;
      n.char.standIn(scene, n.x, n.z, n.f, n.y);
      n.boarding = n.boarding ?? false;
    }
    if (n.char.seat?.vehicle === vehicle || n.char.transition?.vehicle === vehicle) return;
    n.char.setGesture(null);
    n.char.setPose(n.seed % 2 ? 'talk' : null);                 // às vezes vai conversando
    if (n.boarding && n.char.root.parent === scene) n.char.enterVehicle(vehicle, 'passenger', scene);
    else n.char.sitIn(vehicle, 'passenger');
    n.boarding = false;
    n.seated = vehicle;
  }

  #updateLeaving(dt) {
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i];
      l.life -= dt;
      if (l.life <= 0) { l.char.dispose(); this.leaving.splice(i, 1); continue; }
      if (l.char.transition) continue;
      if ((l.wait -= dt) > 0) { l.char.moveTo(l.x, l.z, l.h, 0, l.y); continue; }
      l.x += Math.sin(l.h) * WALK_SPEED * dt;                    // afasta-se do carro, na direção da calçada
      l.z += Math.cos(l.h) * WALK_SPEED * dt;
      l.char.setGesture(null);
      l.char.moveTo(l.x, l.z, l.h, WALK_SPEED, this.map.surfaceHeight?.(l.x, l.z) ?? l.y);
    }
  }

  // ------------------------------------------------------------------ marcadores no mundo
  #buildBeam(color) {
    const beam = new Mesh(new CylinderGeometry(0.55, 0.55, 40, 16, 1, true),
      new MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide, forceSinglePass: true, blending: AdditiveBlending }));
    beam.position.y = 22.7;                            // começa acima da cabeça: não ofusca o passageiro
    const sign = new Mesh(new ConeGeometry(0.28, 0.5, 4), new MeshBasicMaterial({ color }));
    sign.rotation.x = Math.PI;
    sign.position.y = 2.25;
    const g = new Group();
    g.add(beam, sign);
    g.visible = false;
    g.traverse(o => o.layers.set(RENDER_LAYERS.VEHICLE));   // transparentes desenhados na passada do carro
    this.game.scene.add(g);
    g.userData.sign = sign;
    return g;
  }

  #updateMarkers(now) {
    const r = this.ride, bob = Math.sin(now / 300) * 0.08;
    // feixe sobre o passageiro que o taxista deve buscar
    let target = null;
    if (r && this.isDriver && r.phase === 'pickup') {
      if (r.kind === 'npc') target = { x: r.px, z: r.pz };
      else target = this.game.remote.positionOf(r.passengerId) || { x: r.px, z: r.pz };
    }
    this.pickup.visible = !!target && this.inCity;
    if (target) {
      this.pickup.position.set(target.x, this.map.surfaceHeight?.(target.x, target.z) ?? 0, target.z);
      this.pickup.rotation.y += 0.025;
      this.pickup.userData.sign.position.y = 2.25 + bob;
    }
    // setas sobre quem espera: só para o taxista em serviço, e só perto
    const f = this.#focusXZ(), show = this.on && !this.ride && this.inCity;
    for (const n of this.npcs.values()) {
      const want = show && n.st === 'wait' && (!n.map || n.map === this.mapId) && Math.hypot(n.x - f.x, n.z - f.z) < ARROW_RANGE;
      if (!want) { if (n.arrow) this.#dropArrow(n); continue; }
      if (!n.arrow) {
        n.arrow = new Mesh(this.arrowGeo, this.arrowMat);
        n.arrow.rotation.x = Math.PI;
        n.arrow.layers.set(RENDER_LAYERS.VEHICLE);
        this.game.scene.add(n.arrow);
        n.y = this.map.surfaceHeight?.(n.x, n.z) ?? 0;
      }
      n.arrow.position.set(n.x, n.y + 2.55 + bob, n.z);
      n.arrow.rotation.y += 0.03;
    }
  }

  #updateMapPoints() {
    const pts = this.points;
    pts.length = 0;
    if (this.inCity) {
      if (this.on && !this.ride) {
        for (const n of this.hereNpcs) if (n.st === 'wait') pts.push({ x: n.x, z: n.z, color: '#ffc928', label: '' });
        for (const q of this.hereRequests) pts.push({ x: q.x, z: q.z, color: '#4cc3ff', big: true, label: q.name });
      }
      const r = this.ride;
      if (r) {
        if (this.isDriver && r.phase === 'pickup') {
          const at = r.kind === 'npc' ? { x: r.px, z: r.pz } : this.game.remote.positionOf(r.passengerId) || { x: r.px, z: r.pz };
          pts.push({ x: at.x, z: at.z, color: '#ffc928', big: true, label: r.passengerName });
        }
        pts.push({ x: r.dx, z: r.dz, color: '#d48cff', big: true, label: r.destName });
      }
    }
    if (this.game.remote) this.game.remote.taxiPoints = pts;
  }

  // ------------------------------------------------------------------ ofertas
  /** O passageiro/pedido mais perto que ainda não foi ignorado vira a oferta do painel. */
  #chooseOffer(now) {
    if (!this.on || this.ride || !this.inCity) { this.offer = null; return; }
    for (const [id, until] of this.dismissed) if (until < now) this.dismissed.delete(id);
    const f = this.#focusXZ();
    const rank = o => {          // distância "de oferta": pedidos de jogadores têm preferência (250 m a menos)
      const s = o.kind === 'npc' ? this.npcs.get(o.id) : this.requests.get(o.id);
      return s ? Math.hypot(s.x - f.x, s.z - f.z) - (o.kind === 'npc' ? 0 : 250) : Infinity;
    };
    const valid = o => o && (o.kind === 'npc' ? this.npcs.get(o.id)?.st === 'wait' : this.requests.has(o.id)) && !this.dismissed.has(o.kind === 'npc' ? 'N' + o.id : o.id);
    let best = null, bestD = OFFER_RANGE;
    for (const n of this.hereNpcs) {
      if (n.st !== 'wait' || this.dismissed.has('N' + n.id)) continue;
      const o = { kind: 'npc', id: n.id }, d = rank(o);
      if (d < bestD) best = o, bestD = d;
    }
    for (const q of this.hereRequests) {
      if (this.dismissed.has(q.id)) continue;
      const o = { kind: 'req', id: q.id }, d = rank(o);
      if (d < bestD) best = o, bestD = d;
    }
    // mantém a oferta atual (o painel não pisca), a menos que outro passageiro esteja bem mais perto
    if (valid(this.offer) && rank(this.offer) <= bestD + 120) return;
    this.offer = best;
  }

  // ------------------------------------------------------------------ painel
  #theme() {
    return levelTheme(this.level);
  }

  /** Estimativas (mesma fórmula do servidor, só para mostrar): tarifa do meu nível e XP máximo de uma corrida de m metros. */
  #estimate(meters) {
    const cfg = this.cfg, lv = cfg?.levels?.[this.level - 1];
    if (!cfg || !lv) return null;
    const fare = Math.max(1, Math.floor(lv.reaisPerKm * cfg.coinsPerReal * meters / 1000));
    const x = cfg.xp;
    return {
      fare, reais: lv.reaisPerKm * meters / 1000, seconds: meters / cfg.avgSpeed,
      xp: Math.round((x.flat + x.perKm * Math.min(x.maxKm, meters / 1000)) * (1 + x.speedBonusMax)),
    };
  }

  #updatePanel(now) {
    const el = $('taxi'), g = this.game, r = this.ride;
    const showing = this.on || !!r || !!this.myReq;
    el.hidden = !showing;
    if (!showing) { this.shown = ''; return; }
    const theme = this.#theme(), lvName = this.cfg?.levels?.[this.level - 1]?.name || 'Novato';
    el.style.setProperty('--lv', theme.color);
    el.classList.toggle('elite', !!theme.elite);
    const lines = [];       // [rótulo, valor]
    let title = '', sub = '', accept = false, skip = false, board = false, cancel = false, cancelText = 'Cancelar';
    const s = g.controller?.state;
    if (this.myReq) {
      title = 'Procurando motorista…';
      const wait = Math.max(0, Math.round((this.cfg?.requestSeconds ?? 90) - (now - this.myReq.t) / 1000));
      sub = `${this.myReq.drivers || 1} taxista(s) em serviço · ${wait}s`;
      cancel = true;
      cancelText = 'Cancelar pedido';
    } else if (r && this.isDriver) {
      const toPickup = r.phase === 'pickup';
      const at = !toPickup ? { x: r.dx, z: r.dz } : r.kind === 'npc' ? { x: r.px, z: r.pz } : g.remote.positionOf(r.passengerId) || { x: r.px, z: r.pz };
      const d = s ? Math.hypot(s.x - at.x, s.z - at.z) : 0;
      if (toPickup) {
        board = this.canBoard();
        title = r.kind === 'npc' ? 'A caminho do embarque' : `Buscar ${r.passengerName}`;
        sub = board ? 'Passageiro ao lado: toque em Embarcar'
          : d < 40 ? (r.kind === 'npc' ? 'Pare ao lado dele' : 'Pare perto: ele entra no banco do passageiro')
            : `${formatDistance(d)} · siga o GPS`;
        lines.push(['Embarque', formatDistance(d) + ' · ' + (r.pickupName || r.passengerName)]);
      } else {
        title = 'Transportando passageiro';
        sub = d < 40 ? 'Pare para o passageiro descer' : `${formatDistance(d)} até o destino`;
        lines.push(['Restante', formatDistance(d)]);
      }
      lines.push(['Destino', r.destName]);
      lines.push(['Viagem', `${formatDistance(r.meters)} · ~${clock(r.seconds)}`]);
      lines.push(['Valor previsto', `${reais(r.coinsPerKm / (this.cfg?.coinsPerReal || 5) * r.meters / 1000)} · ${r.fare} moedas`]);
      lines.push(['XP até', '+' + r.xp]);
      cancel = true;
      cancelText = toPickup ? 'Cancelar corrida' : 'Cancelar (sem pagamento)';
    } else if (r) {
      const driver = g.remote.positionOf(r.driverId), me = this.#focusXZ();
      const d = driver ? Math.hypot(driver.x - me.x, driver.z - me.z) : null;
      if (r.phase === 'pickup') {
        title = 'Táxi a caminho';
        sub = d != null && d < 30 ? 'Chegou! Entre no banco do passageiro' : `${r.driverName} está chegando`;
        if (d != null) lines.push(['Chegada', `~${clock(d / PASSENGER_SPEED)} · ${formatDistance(d)}`]);
      } else {
        title = 'Em viagem';
        const dd = Math.hypot(me.x - r.dx, me.z - r.dz);
        sub = dd < 40 ? 'Chegando ao destino' : `${formatDistance(dd)} até o destino`;
      }
      lines.push(['Motorista', r.driverName + (r.level ? ' · ' + levelStars(r.level) : '')]);
      lines.push(['Destino', r.destName]);
      lines.push(['Valor estimado', `${r.fare} moedas`]);
      lines.push(['Estado', r.phase === 'pickup' ? 'Aguardando embarque' : 'Em andamento']);
      cancel = r.phase === 'pickup';
      cancelText = 'Cancelar corrida';
    } else if (this.offer) {
      const o = this.offer.kind === 'npc' ? this.npcs.get(this.offer.id) : this.requests.get(this.offer.id);
      if (o) {
        const d = s ? Math.hypot(s.x - o.x, s.z - o.z) : 0, est = this.#estimate(o.m);
        title = this.offer.kind === 'npc' ? 'Passageiro esperando' : `Pedido de ${o.name}`;
        sub = this.offer.kind === 'npc' ? (o.at || 'Calçada') : 'Pedido de corrida';
        lines.push(['Até o embarque', formatDistance(d)]);
        lines.push(['Destino', o.dn]);
        lines.push(['Viagem', est ? `${formatDistance(o.m)} · ~${clock(est.seconds)}` : formatDistance(o.m)]);
        if (est) {
          lines.push(['Valor previsto', `${reais(est.reais)} · ${est.fare} moedas`]);
          lines.push(['XP até', '+' + est.xp]);
        }
        accept = skip = true;
      }
    }
    if (!title) {
      title = this.on ? 'Disponível' : '';
      sub = this.on ? (this.hereNpcs.length ? 'Procurando passageiro…' : 'Aguardando passageiros na cidade') : '';
    }
    const key = [title, sub, lines.map(l => l.join(':')).join('|'), accept, skip, board, cancel, cancelText, lvName, this.career?.xp].join('#');
    if (key === this.shown) return;
    this.shown = key;
    $('taxi-title').textContent = title;
    $('taxi-sub').textContent = sub;
    $('taxi-info').innerHTML = lines.map(([k, v]) => `<span>${k}</span><b>${esc(String(v))}</b>`).join('');
    $('taxi-level').textContent = `${levelStars(this.level)} ${lvName.toUpperCase()}`;
    $('taxi-accept').hidden = !accept;
    $('taxi-skip').hidden = !skip;
    $('taxi-board').hidden = !board;
    $('taxi-cancel').hidden = !cancel;
    $('taxi-cancel').textContent = cancelText;
    // barra de XP do taxista (só em serviço)
    const c = this.career, bar = $('taxi-xp');
    bar.hidden = !(this.on && c);
    if (c) {
      const span = c.nextLevelXp ? c.nextLevelXp - c.levelMinXp : 1, pct = c.nextLevelXp ? Math.min(100, (c.xp - c.levelMinXp) / span * 100) : 100;
      $('taxi-xpbar').style.width = pct + '%';
      $('taxi-xptext').textContent = c.nextLevelXp ? `${c.xp.toLocaleString('pt-BR')} / ${c.nextLevelXp.toLocaleString('pt-BR')} XP` : `${c.xp.toLocaleString('pt-BR')} XP · nível máximo`;
    }
  }

  // ------------------------------------------------------------------ resultado da corrida
  #showResult(m, asDriver) {
    const res = m.result, c = res.career, lv = res.level, theme = levelTheme(lv);
    const card = document.querySelector('.taxi-card');
    card.style.setProperty('--lv', theme.color);
    $('tr-badge').textContent = `${levelStars(lv)} ${(c.levelName || '').toUpperCase()}`;
    $('tr-title').textContent = asDriver ? 'Corrida concluída' : 'Você chegou!';
    $('tr-sub').textContent = asDriver ? `${m.passengerName} · ${m.destName}` : `${m.driverName} · ${m.destName}`;
    const km = res.meters / 1000, rate = c.coinsPerKm / (this.cfg?.coinsPerReal || 5);
    const cells = [
      [formatDistance(res.meters), 'distância percorrida'],
      [clock(res.seconds), 'tempo de viagem'],
    ];
    if (asDriver) {
      cells.push([`+${res.coins} moedas`, `${reais(km * rate)} (tarifa de ${reais(rate)}/km)`], [`+${res.xp} XP`, 'conquistado']);
    } else cells.push([`-${res.charged} moedas`, 'valor da corrida']);
    $('tr-grid').innerHTML = cells.map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
    const up = $('tr-levelup');
    up.hidden = !(asDriver && res.levelUp);
    if (!up.hidden) up.textContent = `NOVO NÍVEL: ${c.levelName} ${levelStars(lv)} · ${reais(c.reaisPerKm)}/km`;
    $('tr-progress-text').parentElement.hidden = !asDriver;
    if (asDriver) {
      const span = c.nextLevelXp ? c.nextLevelXp - c.levelMinXp : 1, pct = c.nextLevelXp ? (c.xp - c.levelMinXp) / span * 100 : 100;
      $('tr-bar').style.width = '0%';
      requestAnimationFrame(() => requestAnimationFrame(() => { $('tr-bar').style.width = Math.min(100, pct) + '%'; }));
      $('tr-progress-text').textContent = c.nextLevelXp
        ? `${c.xp.toLocaleString('pt-BR')} / ${c.nextLevelXp.toLocaleString('pt-BR')} XP para o próximo nível`
        : `${c.xp.toLocaleString('pt-BR')} XP · nível máximo`;
    }
    $('taxi-result').hidden = false;
  }
}

function esc(s) {
  return s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}
