import { plannedMeters, taxiFare, taxiLevel } from './TaxiFares.js';

const SPOTS_URL = 'assets/maps/pontos-taxi.json';
const TICK = 1, NPC_GAP = 90, NEAR = 60, FAR = 1600;           // s e m: os mesmos do servidor (RoomTaxi.java)
const MIN_TRIP = 350, MAX_JUMP = 80, ARRIVE_SPEED = 4.5, BOARD_SPEED = 5.5, FIRST_BURST = 4;
const COOLDOWN_MS = 6000, ON_FOOT_MS = 20000;

/**
 * Modo Táxi sem internet: faz o papel do servidor (RoomTaxi.java) para um jogador só, com passageiros NPC. Tem os mesmos
 * métodos taxi* do MultiplayerClient e responde com as mesmas mensagens; o TaxiSystem não percebe a diferença.
 */
export class OfflineTaxi {
  /**
   * where() -> { map, x, z, speed, onFoot } do carro do jogador ou null; done(corrida) -> resultado (OfflineServer.taxiDone);
   * send(mensagem); cfg() -> tabela do táxi; xp() -> XP da carreira; name() -> nome do jogador.
   */
  constructor({ where, done, send, cfg, xp, name, clock = () => performance.now(), random = Math.random, load = loadSpots }) {
    Object.assign(this, { where, done, send, cfg, xp, name, clock, random, load });
    this.you = 'eu';
    this.spots = {};
    this.stop();
  }

  get inRoom() { return this.running; }

  /** Começa a partida: busca os pontos e manda o mundo vazio (os passageiros aparecem em seguida). */
  async start() {
    this.running = true;
    this.send({ t: 'taxi_world', npcs: [], drivers: [], requests: [] });
    if (!Object.keys(this.spots).length) this.spots = await this.load();
  }

  stop() {
    this.running = false;
    this.npcs = new Map();
    this.ride = null;
    this.on = false;
    this.map = null;
    this.nextNpc ??= 1;
    this.nextRide ??= 1;
    this.tick = 0;
    this.lastSpawn = 0;
    this.cooldown = 0;
  }

  // ------------------------------------------------------------------ pedidos do jogo (MultiplayerClient)
  taxiToggle(on) {
    if (!on && this.ride) return this.#error('Há uma corrida em andamento: cancele-a antes de encerrar o serviço.');
    this.on = on;
    this.#driver();
  }

  taxiRequest() { this.#error('Sem internet não há outros taxistas: ligue o Modo Táxi e leve os passageiros.'); }
  taxiCancelRequest() {}

  taxiAccept(id) {
    const at = this.where(), n = this.npcs.get(+String(id).slice(1)), cfg = this.cfg();
    if (!this.on) return this.#error('Ative o Modo Táxi para aceitar corridas.');
    if (this.ride) return this.#error('Você já está em uma corrida.');
    if (this.clock() < this.cooldown) return this.#error('Aguarde alguns segundos para aceitar outra corrida.');
    if (!at || !n || n.map !== at.map || n.state !== 'wait') return this.#error('Esse passageiro não está mais esperando.');
    n.state = 'resv';
    this.ride = { id: 'off-' + this.nextRide++, npc: n, phase: 'pickup', level: taxiLevel(cfg, this.xp()), acceptedAt: this.clock(), meters: 0, last: null, footAt: 0 };
    this.#npc(n);
    this.#sendRide();
    this.#driver();
  }

  taxiBoard() {
    const r = this.ride, at = this.where();
    if (!r || r.phase !== 'pickup') return this.#error('Nenhum passageiro para embarcar.');
    const s = r.npc.spot;
    if (!at || at.onFoot || Math.hypot(at.x - s.x, at.z - s.z) > this.cfg().boardRadius || at.speed > BOARD_SPEED)
      return this.#error('Pare ao lado do passageiro para embarcar.');
    r.npc.state = 'in';
    this.#npc(r.npc);
    r.phase = 'ride', r.boardedAt = this.clock(), r.last = { x: at.x, z: at.z };
    this.#sendRide();
  }

  taxiCancel() {
    if (!this.ride) return;
    this.cooldown = this.clock() + COOLDOWN_MS;
    this.#cancel('O taxista cancelou a corrida.');
  }

  // ------------------------------------------------------------------ a cada quadro
  update(dt) {
    if (!this.running) return;
    const at = this.where();
    if (!at) return;
    if (at.map !== this.map) this.#mapChanged(at.map);
    this.#follow(at);
    if ((this.tick -= dt) > 0) return;
    this.tick = TICK;
    const r = this.ride, now = this.clock(), cfg = this.cfg();
    if (r?.phase === 'pickup' && now - r.acceptedAt > cfg.pickupMaxMinutes * 60000) this.#cancel('Tempo para chegar ao passageiro esgotado.');
    else if (r?.phase === 'ride' && now - r.boardedAt > cfg.maxMinutes * 60000) this.#cancel('Tempo máximo da corrida esgotado.');
    this.#spawn(at, now, cfg);
  }

  #mapChanged(map) {
    if (this.ride) this.#cancel('Corrida cancelada: mudança de mapa.');
    for (const id of this.npcs.keys()) this.send({ t: 'taxi_npc_del', id });
    this.npcs.clear();
    this.map = map;
  }

  #follow(at) {
    const r = this.ride;
    if (r?.phase !== 'ride') return;
    const now = this.clock();
    if (at.onFoot) {
      r.footAt ||= now;
      if (now - r.footAt > ON_FOOT_MS) this.#cancel('O taxista abandonou a corrida.');
      return;
    }
    r.footAt = 0;
    const step = Math.hypot(at.x - r.last.x, at.z - r.last.z);
    if (step > 0.5) {                                // parado, o tremor da física não conta como distância
      if (step <= MAX_JUMP) r.meters += step;
      r.last = { x: at.x, z: at.z };
    }
    const d = r.npc.dest;
    if (Math.hypot(at.x - d.rx, at.z - d.rz) <= this.cfg().arriveRadius && at.speed <= ARRIVE_SPEED) this.#complete(r, now);
  }

  #complete(r, now) {
    const n = r.npc;
    this.ride = null;
    this.npcs.delete(n.id);
    this.send({ t: 'taxi_npc_del', id: n.id });
    this.#driver();
    if (!(r.meters >= n.straight * 0.8 - 30)) return this.#end(r, 'invalid', { reason: 'Corrida inválida: a distância percorrida não confere.' });
    try {
      const seconds = Math.max(1, Math.floor((now - r.boardedAt) / 1000));
      const result = this.done({ map: n.map, from: n.spot.id, to: n.dest.id, straight: n.straight, meters: r.meters, seconds });
      this.#end(r, 'done', { result });
      this.send({ t: 'taxi_profile', career: result.career });
      this.#driver();
    } catch (err) {
      this.#end(r, 'invalid', { reason: err.message });
    }
  }

  #cancel(reason) {
    const r = this.ride;
    this.ride = null;
    r.npc.state = 'wait';
    this.#npc(r.npc);
    this.#driver();
    this.#end(r, 'cancelled', { reason });
  }

  // ------------------------------------------------------------------ passageiros
  #spawn(at, now, cfg) {
    const all = this.spots[at.map];
    if (!all || all.length < 2) return;
    const target = Math.min(cfg.maxNpcs, 4 + cfg.npcsPerPlayer), first = this.npcs.size === 0;
    if (this.npcs.size >= target || (!first && now - this.lastSpawn < cfg.spawnSeconds * 1000)) return;
    // quem ficou para trás dá lugar a outro perto do jogador
    for (const n of this.npcs.values()) if (n.state === 'wait' && Math.hypot(n.spot.x - at.x, n.spot.z - at.z) > FAR * 1.5) this.npcs.delete(n.id), this.send({ t: 'taxi_npc_del', id: n.id });
    for (let i = first ? Math.min(target, FIRST_BURST) : 1; i > 0; i--) this.#spawnOne(at, all, cfg);
    this.lastSpawn = now;
  }

  #spawnOne(at, all, cfg) {
    const pick = () => all[Math.floor(this.random() * all.length)];
    for (let tries = 0; tries < 60; tries++) {
      const s = pick(), near = Math.hypot(s.x - at.x, s.z - at.z);
      if (near < NEAR || near > FAR || [...this.npcs.values()].some(n => Math.hypot(n.spot.x - s.x, n.spot.z - s.z) < NPC_GAP)) continue;
      for (let k = 0; k < 40; k++) {
        const d = pick(), dist = Math.hypot(d.x - s.x, d.z - s.z);
        if (dist < MIN_TRIP || plannedMeters(cfg, dist) > cfg.maxRideMeters * 0.85) continue;
        const n = { id: this.nextNpc++, map: at.map, spot: s, dest: d, seed: Math.floor(this.random() * 2 ** 31), state: 'wait', straight: Math.hypot(d.rx - s.x, d.rz - s.z) };
        this.npcs.set(n.id, n);
        return this.#npc(n);
      }
    }
  }

  // ------------------------------------------------------------------ mensagens (as de RoomTaxi.java)
  #error(message) { this.send({ t: 'taxi_error', message }); }

  #driver() {
    this.send({ t: 'taxi_driver', id: this.you, on: this.on, lvl: this.on ? taxiLevel(this.cfg(), this.xp()) : 0, busy: !!this.ride });
  }

  #npc(n) {
    this.send({ t: 'taxi_npc', npc: {
      id: n.id, map: n.map, x: n.spot.x, z: n.spot.z, f: n.spot.f, rx: n.spot.rx, rz: n.spot.rz, seed: n.seed, st: n.state, at: n.spot.street,
      d: n.state === 'wait' ? null : this.you, dn: n.dest.street, dx: n.dest.rx, dz: n.dest.rz, m: Math.round(plannedMeters(this.cfg(), n.straight)),
    } });
  }

  #sendRide() {
    const r = this.ride, n = r.npc, cfg = this.cfg(), planned = plannedMeters(cfg, n.straight), x = cfg.xp;
    this.send({ t: 'taxi_ride', ride: {
      id: r.id, phase: r.phase, kind: 'npc', map: n.map, driverId: this.you, driverName: this.name(), passengerName: 'Passageiro',
      pickupName: n.spot.street, destName: n.dest.street, px: n.spot.x, pz: n.spot.z, dx: n.dest.rx, dz: n.dest.rz, npc: n.id,
      meters: Math.round(planned), seconds: Math.round(planned / cfg.avgSpeed), level: r.level, fare: taxiFare(cfg, r.level, planned),
      xp: Math.round((x.flat + x.perKm * Math.min(x.maxKm, planned / 1000)) * (1 + x.speedBonusMax)),
      coinsPerKm: cfg.levels[r.level - 1].reaisPerKm * cfg.coinsPerReal,
    } });
  }

  #end(r, outcome, extra) {
    this.send({ t: 'taxi_end', id: r.id, outcome, kind: 'npc', driverName: this.name(), passengerName: 'Passageiro', destName: r.npc.dest.street, ...extra });
  }
}

/** Pontos de embarque de cada cidade; o índice é o id do ponto no servidor (tools/gerar_pontos_taxi.mjs). */
export function readSpots(data) {
  return Object.fromEntries(Object.entries(data).map(([map, list]) => [map, list.map(([x, z, f, rx, rz, street], id) => ({ id, x, z, f, rx, rz, street }))]));
}

async function loadSpots() {
  try { return readSpots(await (await fetch(SPOTS_URL)).json()); } catch { return {}; }
}
