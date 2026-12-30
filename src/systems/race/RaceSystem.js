import { RACES } from './races.data.js';
import { RaceMarkers } from './RaceMarkers.js';
import { RaceRivals } from './RaceRivals.js';
import { TRACK } from './RaceTrack.js';
import { accelerationCurve } from '../../vehicles/PerformanceEstimate.js';
import { carNote, classOf, rivalCars, rivalPar } from './CarClass.js';
import { VEHICLES } from '../../vehicles/vehicles.config.js';
import { formatLapTime } from '../../utils/MathUtils.js';
import { RacePanel } from '../../ui/RacePanel.js';
import { $ } from '../../utils/Helpers.js';
import { circuitDef, circuitOf, circuitTrack, isFriendRace } from '../../social/Circuits.js';
import { RaceBarriers } from '../../social/RaceBarriers.js';

const START_RADIUS = 14;       // m da linha de largada para o botão aparecer
const START_SPEED = 7;         // m/s: devagar o bastante
const COUNTDOWN = 3;           // s de semáforo antes do "VAI"
const LOCAL_LEAD_MS = 5000;    // offline: do botão ao "VAI"
const NPC_PACE = [1.04, 1.24]; // offline: o mesmo ritmo do servidor (application.yml, game.race)
const NPC_NAMES = ['Juninho', 'Rafa Turbo', 'Dudu', 'Bia Rocha', 'Léo Grau', 'Marcão', 'Kadu', 'Gabi Lima', 'Carol Nitro', 'Zeca'];
const NPC_COLORS = ['#d62828', '#1d3557', '#f4a261', '#2a9d8f', '#e9c46a', '#264653', '#111111', '#6a4c93', '#ff7b00', '#3a86ff'];
const WRONG_WAY_S = 1.2;       // s andando para trás no percurso antes do aviso de contramão
const RESEND_MS = 3000;        // checkpoint sem resposta do servidor por este tempo: manda de novo
const ord = n => n + 'º';

/** Elemento do HUD cuja escrita só vai ao DOM quando o valor muda (o HUD roda todo quadro; reescrever o mesmo texto invalida o layout). */
const views = new Map();
function view(id) {
  const node = $(id);
  let v = views.get(id);
  if (!v || v.node !== node) {
    v = {
      node,
      set textContent(text) { text = String(text); if (this.node.textContent !== text) this.node.textContent = text; },
      set hidden(hidden) { if (this.node.hidden !== hidden) this.node.hidden = hidden; },
    };
    views.set(id, v);
  }
  return v;
}

/** Percurso da prova em coordenadas do mundo, montado uma vez por pista (antes era re-amostrado a cada desenho do minimapa). */
const ROUTE_PATHS = new WeakMap();
function routePath(track) {
  let path = ROUTE_PATHS.get(track);
  if (path) return path;
  path = new Path2D();
  const p = {}, end = track.closed ? track.lap : track.total;
  for (let s = 0, k = 0; s <= end + 0.01; s += 10, k++) {
    track.sample(Math.min(s, end), p);
    k ? path.lineTo(p.x, p.z) : path.moveTo(p.x, p.z);
  }
  if (track.closed) path.closePath();
  ROUTE_PATHS.set(track, path);
  return path;
}
const MEDALS = ['', 'OURO', 'PRATA', 'BRONZE'];
/** Modo da prova: 'race' (com NPCs), 'timeattack' ou 'drift' (sem NPCs, medalhas). */
export const raceMode = def => def?.mode || 'race';

/** Medalha (1 ouro .. 3 bronze, 0 nenhuma): time attack pelo tempo do carro (múltiplos do tempo de referência), drift pelos pontos. */
export function medalFor(def, track, carId, ms, score) {
  if (!def?.medals) return 0;
  const par = raceMode(def) === 'timeattack' ? track.parTime(accelerationCurve(VEHICLES[carId] || VEHICLES.chevette)) : 0;
  for (let i = 0; i < def.medals.length; i++) {
    const ok = raceMode(def) === 'drift' ? score >= def.medals[i] : ms <= par * def.medals[i] * 1000;
    if (ok) return i + 1;
  }
  return 0;
}

/**
 * Corridas de rua. Online, quem manda é o servidor (mp/RoomRace.java): ele abre a corrida, sorteia o grid e os
 * pilotos NPC com o tempo de cada um, mede os checkpoints e paga. Este módulo mostra tudo: largadas abertas no mapa,
 * espera, grid (o carro vai para a vaga), semáforo, portais dos checkpoints, posição, volta e tempo, os carros dos
 * NPCs e o resultado. No treino solo e offline a corrida é local (mesmas regras, sem moedas).
 *
 * Evento (do servidor ou local): { id, race, map, phase: 'lobby'|'run', host, hostName, startsAt, goAt,
 * class: 'D'..'S' (só nas corridas com NPCs), entrants: [{ id, name, carId, note, slot, cp, finishMs, place, out }], npcs: [{ slot, name, carId, color, finishMs }] }
 *
 * Queda de conexão (held): a corrida continua aqui, com o relógio do servidor e os NPCs, e o servidor guarda a vaga. Os
 * tempos dos checkpoints ficam em my.times; ao voltar (race_world), os que o servidor não viu vão no race_resume.
 */
export class RaceSystem {
  constructor(game) {
    this.game = game;
    this.events = new Map();
    this.my = null;               // minha participação: { id, raceId, track, cps, slot, cp, s, placed, finish, out }
    this.markers = new RaceMarkers(game.scene);
    this.markers.ground = (x, z, ref) => game.world?.map?.terrain?.heightAt(x, z, ref) ?? 0;   // relevo
    this.rivals = new RaceRivals(game);
    this.panel = new RacePanel(game, this);
    this.records = null;
    this.localSeq = 0;
    this.standings = [];
    this.standTimer = 0;
    this.shownBox = null;
    this.goShown = 0;
    this.lastCount = null;
    this.announced = new Set();
    this.held = false;            // correndo sem conexão, com a vaga guardada no servidor
    this.ended = null;            // corrida que acabou sem mim: mostra o resultado guardado
    this.left = null;             // corrida abandonada sem conexão: avisa o servidor na volta
    this.barriers = null;         // corrida entre amigos: fechamentos da pista, só enquanto ela dura
  }

  get mp() { return this.game.mp; }
  get online() { return !!this.mp.inRoom; }
  /** No relógio e com o id do servidor: na sala, ou na corrida que continua sem conexão. */
  get #shared() { return this.online || this.held; }
  get me() { return this.#shared ? this.mp.you : 'me'; }
  /** Hora do servidor (online) ou a local, em ms. */
  now() { return Date.now() + (this.#shared ? this.mp.clockOffset || 0 : 0); }
  /**
   * Relógio dos NPCs: anda com o tempo de cada quadro (como a física do seu carro) e corrige aos poucos a diferença para
   * a hora do servidor. Com a hora crua, cada acerto do relógio e cada quadro irregular viraria um pulo dos carros.
   */
  #rivalClock(dt, now) {
    const next = (this.clock ?? now) + dt * 1000, error = now - next;
    this.clock = Math.abs(error) > 500 ? now : next + error * Math.min(1, dt * 2);
    return this.clock;
  }
  get starts() { return this.game.world.map?.raceStarts || null; }
  def(raceId) { return isFriendRace(raceId) ? circuitDef(raceId, this.#lapsOf(raceId)) : RACES.find(r => r.id === raceId) || null; }
  track(raceId) { return isFriendRace(raceId) ? this.friendTrack(raceId, this.#lapsOf(raceId)) : this.starts?.get(raceId)?.track || null; }
  /** As voltas de uma corrida entre amigos quem escolhe é o anfitrião: vêm no evento. */
  #lapsOf(raceId) {
    for (const e of this.events.values()) if (e.race === raceId) return e.laps;
    return undefined;
  }

  /** Pista de uma disputa entre amigos, com as alturas certas no mapa montado. */
  friendTrack(id, laps) {
    const track = circuitTrack(id, laps), map = this.game.world.map;
    if (track?.y && !track.sited && map?.siteY) {       // prédio no relevo: as alturas dos andares somam a cota do terreno dele
      const p = track.sample(0), base = map.siteY(p.x, p.z) ?? 0;
      for (let i = 0; i < track.y.length; i++) track.y[i] += base;
      track.sited = true;
    }
    if (track && !track.hasY && !track.ground && map?.terrain?.active) track.setGrade((x, z, ref) => map.terrain.heightAt(x, z, ref));
    return track;
  }
  /** Esperando a largada ou correndo (ainda sem chegar). */
  get busy() { return !!this.my && !this.my.finish && !this.my.out; }
  get racing() { return this.busy && this.event(this.my.id)?.phase === 'run'; }
  /** Carro preso no grid até o "VAI". */
  get frozen() {
    const e = this.my && this.event(this.my.id);
    return !!(e && e.phase === 'run' && this.my.placed && this.now() < e.goAt && !this.my.out);
  }
  event(id) { return this.events.get(id) || null; }

  // ------------------------------------------------------------------ mensagens do servidor
  handle(m) {
    switch (m.t) {
      case 'race_world': this.#onWorld(m.events || []); break;
      case 'race_event': this.#upsert(m.event); break;
      case 'race_event_del': this.#remove(m.id, true); break;
      case 'race_away': {
        const en = this.#entrant(m.id, m.user);
        if (en) en.away = m.away;
        if (this.my?.id === m.id && m.user !== this.me && !this.my.out)
          this.game.hud.message(m.away ? `${m.name} ficou sem conexão: a vaga está guardada` : `${m.name} voltou`, 2.5);
        break;
      }
      case 'race_cp': {
        const en = this.#entrant(m.id, m.user);
        if (en) en.cp = m.cp;
        break;
      }
      case 'race_finish': {
        const en = this.#entrant(m.id, m.user);
        if (en) en.finishMs = m.ms, en.place = m.place, en.valid = m.valid;
        if (this.my?.id === m.id && m.user === this.me) this.#finished(m.ms, m.place, m.valid);
        else if (this.my?.id === m.id) this.game.hud.message(`${m.name} chegou em ${ord(m.place)} · ${formatLapTime(m.ms)}`, 2.5);
        this.panel.refresh();
        break;
      }
      case 'race_out': {
        const en = this.#entrant(m.id, m.user);
        if (en) en.out = m.reason;
        if (this.my?.id === m.id && m.user === this.me) this.#out(m.reason);
        this.panel.refresh();
        break;
      }
      case 'race_result':
        this.#showEnded(m);
        if (m.balance !== undefined) this.game.session.setCoins(m.balance);
        this.panel.setResult(m);
        this.records = null;     // recordes mudaram: recarrega na próxima vez
        break;
      case 'race_end':
        this.#showEnded(m);
        this.panel.setFinal(m);
        break;
      case 'race_error':
        if (this.busy) this.#out(m.message || 'A corrida foi encerrada.');
        else this.game.hud.message(m.message || 'Não foi possível entrar na corrida.', 3);
        this.pending = null;
        break;
    }
  }

  /** Entrou ou voltou à sala: as corridas como estão. A minha, se continuou sem conexão, segue de onde está. */
  #onWorld(events) {
    const mine = this.my && !this.event(this.my.id)?.local ? this.my.id : null, back = events.some(e => e.id === mine);
    this.held = false;
    for (const id of [...this.events.keys()]) if (!this.events.get(id).local && id !== mine) this.#remove(id, false);
    for (const e of events) {
      const en = e.entrants?.find(x => x.id === this.me);
      if (this.left === e.id && en && !en.out) en.out = 'Abandonou a corrida.', this.mp.raceLeave();
      this.#upsert(e);
    }
    this.left = null;
    if (!mine) return;
    if (back) return this.my && this.#resume();
    const { finish, out } = this.my;
    if (!finish && !out) this.game.hud.message('A corrida terminou enquanto você estava sem conexão.', 4);
    if (!finish) this.ended = mine;             // o resultado guardado vem em seguida (race_result, race_end)
    this.#remove(mine, false);
  }

  /** Resultado guardado de uma corrida que acabou enquanto eu estava sem conexão: abre o painel. */
  #showEnded(m) {
    if (this.ended !== m.id) return;
    this.ended = null;
    this.panel.showResults(m.id, m.race);
  }

  /** De volta à minha corrida: o servidor já me tirou ou contou a chegada, ou faltam os checkpoints que ele não viu. */
  #resume() {
    const my = this.my, en = this.#entrant(my.id, this.me);
    if (!en || my.finish || my.out) return;
    if (en.out) return this.#out(en.out);
    if (en.place) return this.#finished(en.finishMs, en.place, en.valid);
    this.game.iface?.toast?.('Conexão de volta: você continua na corrida', 'gold');
    this.#passed();
  }

  /** Manda ao servidor os checkpoints que ele ainda não confirmou (com sinal bom ele mede sozinho e ignora). */
  #passed() {
    const my = this.my, seen = this.#entrant(my.id, this.me)?.cp ?? 0;
    my.sentAt = performance.now();
    if (!this.online || (my.times.length <= seen && my.score === undefined)) return;
    this.mp.raceResume(my.id, seen, my.times.slice(seen), my.score);
  }

  #entrant(eventId, user) {
    return this.event(eventId)?.entrants?.find(x => x.id === user) || null;
  }

  #upsert(e) {
    const old = this.events.get(e.id);
    this.events.set(e.id, e);
    const mine = e.entrants?.find(x => x.id === this.me);
    if (mine && (!this.my || this.my.id !== e.id) && !mine.finishMs && !mine.out) this.#join(e, mine);
    if (this.my?.id === e.id && mine) this.my.slot = mine.slot;
    if (!mine && this.my?.id === e.id && !this.my.finish) {   // saí da espera
      this.#clearMine();
    }
    if (e.phase === 'run' && old?.phase !== 'run') this.#started(e);
    if (e.phase === 'lobby' && !old && !mine && e.map === this.game.world.mapId && !this.announced.has(e.id)) {
      this.announced.add(e.id);
      const left = Math.max(0, Math.round((e.startsAt - this.now()) / 1000));
      this.game.hud.message(`${e.hostName || 'Alguém'} abriu a corrida ${this.def(e.race)?.name || ''}${e.class ? ` (classe ${e.class})` : ''}: vá até a largada (${left} s)`, 5);
    }
    this.pending = null;
  }

  #remove(id, ended) {
    const e = this.events.get(id);
    if (!e) return;
    this.events.delete(id);
    this.rivals.remove(id);
    this.starts?.setState(e.race, 'idle');
    if (this.my?.id === id) {
      if (ended && !this.my.finish && !this.my.out) this.game.hud.message('A corrida foi encerrada.', 3);
      this.#clearMine();
    }
  }

  // ------------------------------------------------------------------ entrar, largar, sair
  /** Botão "Correr"/"Entrar" do painel. */
  start(raceId) {
    const g = this.game, start = this.starts?.get(raceId);
    if (!start) return;
    if (!g.player.inVehicle) return void g.hud.message('Entre no carro para correr.', 2.5);
    if (g.taxi.busy) return void g.hud.message('Termine a corrida de táxi antes de correr.', 3);
    if (this.busy) return void g.hud.message('Você já está numa corrida.', 2);
    if (this.online) {
      this.pending = raceId;
      this.mp.raceOpen(raceId);
      return;
    }
    this.#localEvent(raceId);
  }

  /** A corrida vale moedas: nas salas e na cidade da conta jogada sem internet. */
  get pays() { return this.online || this.game.mode === 'offline'; }

  go() {
    if (this.online) this.mp.raceGo();
  }

  /** Sai da espera ou abandona. */
  leave(reason = 'Abandonou a corrida.') {
    if (!this.my) return;
    const e = this.event(this.my.id);
    if (this.#shared && !e?.local) {
      const en = this.#entrant(this.my.id, this.me);
      if (en) en.out = reason;
      this.#out(reason);
      if (this.online) this.mp.raceLeave();
      else this.left = this.my.id;
    }
    else if (e) {
      const en = e.entrants.find(x => x.id === this.me);
      if (en && !en.finishMs) en.out = reason;
      if (!this.my.finish) this.#out(reason);
      this.#remove(e.id, false);
    }
  }

  /** Drift terminado (DriftScoring): no desafio de drift, os pontos entram na prova. */
  onDriftBank(points) {
    const my = this.my, e = my && this.event(my.id);
    if (!e || my.mode !== 'drift' || my.finish || my.out || this.now() < e.goAt) return;
    my.driftBank += points;
  }

  /** Saiu da partida, trocou de mapa, menu: tira tudo (o servidor já trata a saída da sala e a troca de mapa). */
  reset() {
    if (this.held && this.busy) this.left = this.my.id;
    this.held = false;
    for (const id of [...this.events.keys()]) {
      const e = this.events.get(id);
      if (e.local) this.#remove(id, false);
    }
    this.#clearMine();
    this.panel.close();
  }

  /** A conexão caiu: a minha corrida continua (true se ainda estou nela); as dos outros somem. */
  onConnectionLost() {
    const e = this.my && this.event(this.my.id);
    if (!e || e.local || this.my.out) {
      this.onMapChanged();
      return false;
    }
    this.held = true;
    for (const id of [...this.events.keys()]) if (id !== e.id) this.#remove(id, false);
    for (const x of e.entrants) if (x.id !== this.me) x.away = true;     // sem notícias deles até voltar
    return this.busy;
  }

  /** Mudou de mapa (túnel) ou saiu da sala: os NPCs e marcadores do mapa anterior somem. */
  onMapChanged() {
    this.rivals.remove(null, { now: true });
    this.rivals.flush();
    this.reset();
    if (!this.online) this.events.clear();
  }

  #join(e, mine) {
    const track = this.track(e.race);
    if (!track) return;
    const def = this.def(e.race);
    this.my = { id: e.id, raceId: e.race, track, def, mode: raceMode(def), cps: track.checkpoints(), slot: -1, cp: 0, s: 0, placed: false, finish: null, out: null, driftBank: 0, times: [] };
    if (e.phase === 'run' && this.now() > e.goAt && mine.slot >= 0) {      // corrida já andando (o jogo reabriu): segue de onde parou
      const my = this.my;
      my.cp = mine.cp || 0;
      my.times.length = my.cp;
      my.placed = true;
      my.s = my.cp ? this.#cpS(my.cp - 1) : track.gridSlot(mine.slot).s;
      my.lost = !!e.friends;                   // a página reabriu no meio da corrida entre amigos: volta para o último checkpoint
    }
    this.#syncTraffic();
    this.lastCount = null;
    this.panel.close();
    this.markers.setRoute(track);
    this.markers.setGates(null, null);
    this.gateKey = null;                       // senão o 1º portal não aparecia ao trocar de corrida sem passar por nenhum
    if (this.my.mode === 'race') this.rivals.preload(rivalCars(e.class || this.myClass).slice(0, 4));
  }

  /** Nota e classe do seu carro, com o que está instalado nele. */
  get myNote() { return carNote(this.game.vehicleId, this.game.tuningSetup?.() || {}); }
  get myClass() { return classOf(this.myNote); }

  #clearMine() {
    this.my = null;
    this.barriers?.dispose();
    this.barriers = null;
    this.#syncTraffic();
    this.markers.hide();
    this.#showBox(false);
    this.#semaphore(null);
  }

  /** O evento passou para "correndo": quem está nele vai para a vaga do grid. */
  #started(e) {
    const mine = e.entrants?.find(x => x.id === this.me);
    if (!mine || this.my?.id !== e.id) return;
    this.my.slot = mine.slot;
    if (!this.my.placed) this.#placeOnGrid();
  }

  #placeOnGrid() {
    const g = this.game, my = this.my, ctrl = g.controller;
    if (!ctrl || my.slot < 0) return;
    if (!g.player.inVehicle) g.enterVehicle?.();
    const slot = my.track.gridSlot(my.slot), s = ctrl.state;
    s.x = slot.x, s.z = slot.z, s.h = slot.h;
    if (my.track.hasY) s.groundY = slot.y;          // prédio: na vaga do andar certo (o piso é escolhido pela altura)
    else if (slot.g !== undefined) s.groundY = slot.g;
    ctrl.resetMotion();
    if (!ctrl.engineOn) ctrl.engineOn = true;
    g.cameraController.heading = slot.h;
    g.traffic.clearNear?.(slot.x, slot.z, 60);
    g.boundary?.reset();
    my.placed = true;
    my.s = slot.s;
  }

  // ------------------------------------------------------------------ corrida local (treino solo e offline)
  #localEvent(raceId) {
    const g = this.game, track = this.track(raceId), carId = g.vehicleId, now = this.now();
    const note = this.myNote, classId = classOf(note);
    const par = rivalPar(raceId, carId, track.parTime(accelerationCurve(VEHICLES[carId])), note);
    let seed = (Date.now() ^ 0x5bd1e995) >>> 0;
    const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const slots = [0, 1, 2, 3, 4, 5].sort(() => rand() - 0.5);
    const names = NPC_NAMES.slice().sort(() => rand() - 0.5);
    const cars = rivalCars(classId);
    const npcs = [], withNpcs = raceMode(this.def(raceId)) === 'race';
    for (let j = 0; withNpcs && j < TRACK.SLOTS - 1; j++) {
      const frac = (j + 0.15 + 0.7 * rand()) / (TRACK.SLOTS - 1);
      npcs.push({
        slot: slots[j + 1], name: names[j], carId: cars[Math.floor(rand() * cars.length)] || carId,
        color: NPC_COLORS[Math.floor(rand() * NPC_COLORS.length)],
        finishMs: Math.round(par * 1000 * (NPC_PACE[0] + (NPC_PACE[1] - NPC_PACE[0]) * frac)),
      });
    }
    const name = g.session.profile?.username || 'Você';
    const e = {
      id: 'local-' + (++this.localSeq), race: raceId, map: g.world.mapId, phase: 'lobby', local: true, host: 'me', hostName: name, mode: raceMode(this.def(raceId)),
      ...(withNpcs ? { class: classId } : {}),
      startsAt: now, entrants: [{ id: 'me', name, carId, note, slot: slots[0], cp: 0 }], npcs: [],
    };
    this.#upsert(e);
    this.#upsert({ ...e, phase: 'run', goAt: now + LOCAL_LEAD_MS, npcs, entrants: e.entrants.map(x => ({ ...x })) });
  }

  /** Corrida local: acaba alguns segundos depois de todos chegarem; quem demora demais está fora. */
  #localClock(e, now) {
    const last = e.goAt + Math.max(0, ...e.npcs.map(n => n.finishMs));
    const mine = this.my?.id === e.id ? this.my : null;
    if (mine && !mine.finish && !mine.out && now > last + 120000) return void this.leave('Tempo esgotado.');
    const doneAt = mine?.finish ? Math.max(last, mine.finishedAt) : last;
    if ((!mine || mine.finish || mine.out) && now > doneAt + 6000) this.#remove(e.id, false);
  }

  /** Corrida local acabou para mim: a classificação sai na hora (os NPCs têm tempo fixo). */
  #localFinish(ms, score = 0) {
    const my = this.my, e = this.event(my.id);
    const en = e.entrants.find(x => x.id === 'me');
    en.finishMs = ms;
    en.score = score;
    const place = 1 + e.npcs.filter(n => n.finishMs < ms).length;
    en.place = place;
    const medal = medalFor(my.def, my.track, this.game.vehicleId, ms, score);
    this.#finished(ms, place, true);
    const drift = my.mode === 'drift', best = this.#localBest(e.race, drift ? score : ms, drift);
    const paid = this.pays && this.#paidOffline(e, my, ms, score, place, medal);
    this.panel.setResult({ id: e.id, race: e.race, ms, place, valid: true, coins: 0, local: !paid, best, record: best === (drift ? score : ms), medal, score, ...paid });
    this.panel.setFinal({ id: e.id, race: e.race, results: this.#localResults(e) });
  }

  /** Conta jogada sem internet: o prêmio entra agora e a prova vai na fila para o servidor conferir. */
  #paidOffline(e, my, ms, score, place, medal) {
    const g = this.game, drift = my.mode === 'drift', times = [...my.times];
    if (times.length !== my.cps.length * (my.def.laps || 1) || times.some(t => !Number.isFinite(t))) return null;
    const rank = my.mode === 'race' ? place : medal;
    const paid = g.offline.server.raceDone({ race: e.race, times, score, npcs: e.npcs.map(n => n.finishMs), prize: (rank && my.def.prize[rank - 1]) || 0,
      place: my.mode === 'race' ? place : 1, value: drift ? score : ms, higher: drift });
    g.session.setCoins(paid.balance);
    this.records = null;
    return paid;
  }

  #localResults(e) {
    const rows = e.entrants.map(x => ({ name: x.name, kind: 'player', user: x.id, carId: x.carId, ms: x.finishMs ?? undefined, score: x.score, out: x.out }))
      .concat(e.npcs.map(n => ({ name: n.name, kind: 'npc', carId: n.carId, ms: n.finishMs })));
    if (e.mode === 'drift') rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    else rows.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity));
    let place = 1;
    for (const r of rows) if (r.ms !== undefined) r.place = place++;
    return rows;
  }

  /**
   * Chave do recorde local (navegador). Com relevo, as corridas do mapa são outras (subidas e descidas): o recorde fica
   * numa chave própria (@relevo) e não se mistura com o do mapa plano.
   */
  #recordKey(raceId) {
    return 'corrida-recorde-' + raceId + (this.game.world?.map?.terrain?.active ? '@relevo' : '');
  }

  #localBest(raceId, value, higher = false) {
    const key = this.#recordKey(raceId);
    let best = +localStorage.getItem(key) || 0;
    if (!best || (higher ? value > best : value < best)) localStorage.setItem(key, String(value)), best = value;
    return best;
  }

  // ------------------------------------------------------------------ minha corrida
  #finished(ms, place, valid) {
    const my = this.my;
    if (!my || my.finish) return;
    my.finish = { ms, place, valid };
    this.#syncTraffic();
    my.finishedAt = this.now();
    const friends = this.event(my.id)?.friends;
    this.markers.hide();                 // chegou: o resultado fica no painel
    this.#showBox(false);
    this.#semaphore(null);
    if (friends) {                       // o resultado sai quando todos chegarem (PartyMatch)
      this.game.hud.message(valid === false ? 'Chegada: o tempo não foi aceito pelo servidor' : this.event(my.id).attack ? `Você terminou as voltas · melhor ${formatLapTime(this.#laps(my).best ?? ms)}` : `Chegada! ${ord(place)} lugar · ${formatLapTime(ms)}`, 4);
      return;
    }
    this.game.hud.message(valid === false ? `Chegada: ${formatLapTime(ms)} (tempo inválido)` : `Chegada! ${ord(place)} lugar · ${formatLapTime(ms)}`, 4);
    this.panel.showResults(my.id, my.raceId);
  }

  #out(reason) {
    if (!this.my || this.my.out) return;
    this.my.out = reason;
    this.#syncTraffic();
    this.game.hud.message('Fora da corrida: ' + reason, 3.5);
    this.markers.hide();
    this.#showBox(false);
    this.#semaphore(null);
  }

  #syncTraffic() {
    this.game.traffic.setRaceActive(this.busy || !!(this.my && this.event(this.my.id)?.friends));   // entre amigos, a pista fica fechada até o último
  }

  /** Checkpoint por checkpoint, igual ao servidor (distância até o centro do checkpoint menor que o raio). */
  #track(dt) {
    const g = this.game, my = this.my, e = this.event(my.id), ctrl = g.controller;
    if (!e || !ctrl) return;
    const t = (this.now() - e.goAt) / 1000;
    if (t < 0 || my.finish || my.out) return;
    const s = ctrl.state, n = my.cps.length, total = n * my.track.laps, gy = s.groundY ?? 0;
    if (!e.local && this.online && my.times.length > (this.#entrant(e.id, this.me)?.cp ?? 0) && performance.now() - my.sentAt > RESEND_MS) this.#passed();
    if (my.cp >= total) return;                 // cruzou a chegada: esperando o servidor (ou a conexão)
    if (g.player.inVehicle) {
      // posição no percurso: entre o último checkpoint passado e o próximo (não adianta cortar caminho)
      const lo = my.cp ? this.#cpS(my.cp - 1) - 30 : my.track.minS, hi = this.#cpS(my.cp) + 25;
      const proj = my.track.project(s.x, s.z, my.s, lo, hi, gy);
      if (proj.d < 45) my.s = proj.s;
      if (e.friends) this.#wrongWay(dt, s, proj);
      const c = my.cps[my.cp % n], last = my.lastPos || s;
      const level = !my.track.hasY || Math.abs(gy - c.y) < 3;     // prédio: no andar do checkpoint
      if (level && segmentDistance(c.x, c.z, last.x, last.z, s.x, s.z) <= c.r) {
        my.cp++;
        my.times[my.cp - 1] = Math.round(t * 1000);
        if (my.cp < total && my.cp % n === 0) g.hud.message(`Volta ${my.cp / n + 1} de ${my.track.laps}`, 2);
        if (my.cp >= total) {
          const ms = Math.round(t * 1000), score = my.mode === 'drift' ? Math.round(my.driftBank + (g.drift.active ? g.drift.points : 0)) : 0;
          my.score = score;
          if (e.local) this.#localFinish(ms, score);
          else {
            my.doneMs = ms;
            if (my.mode === 'drift') this.mp.raceScore(score);
            g.hud.message(this.held ? 'Chegada! O resultado sai quando a conexão voltar' : my.mode === 'drift' ? `Chegada! ${score.toLocaleString('pt-BR')} pontos de drift` : 'Chegada! Conferindo o tempo…', 2.5);
          }
        }
        if (!e.local && !my.finish) this.#passed();
      }
      my.lastPos = { x: s.x, z: s.z };
    }
    this.#gates();
  }

  /** Contramão: o carro anda contra o sentido do percurso por mais de um instante. */
  #wrongWay(dt, s, proj) {
    const my = this.my, p = my.track.sample(proj.s, this.wayPoint ||= {});
    const along = s.vx * Math.sin(p.h) + s.vz * Math.cos(p.h);
    my.back = along < -4 && proj.d < 20 ? (my.back || 0) + dt : 0;
    if (my.back > WRONG_WAY_S) my.back = -1.5, this.game.hud.message('Contramão! O percurso é para o outro lado', 2);
  }

  /** Tempos das voltas pelos checkpoints: { last, best } em ms (undefined antes de fechar a primeira). */
  #laps(my) {
    const n = my.cps.length, out = {};
    for (let k = n; k <= my.times.length; k += n) {
      const ms = my.times[k - 1] - (k > n ? my.times[k - n - 1] : 0);
      if (!Number.isFinite(ms)) continue;
      out.last = ms;
      if (!(out.best < ms)) out.best = ms;
    }
    return out;
  }

  /** "Voltar à pista" na corrida entre amigos: no meio do percurso, onde o carro estava, virado para o lado certo. */
  recover() {
    const my = this.my, g = this.game;
    if (!this.busy || !this.event(my.id)?.friends || !my.placed || this.now() < this.event(my.id).goAt) return false;
    g.placeCar({ ...my.track.sample(my.s) }, my.track.hasY);
    my.lastPos = null;
    return true;
  }

  /** Distância de corrida do checkpoint k (contando as voltas). */
  #cpS(k) {
    const my = this.my, n = my.cps.length;
    return Math.floor(k / n) * my.track.lap + my.cps[k % n].s;
  }

  #gates() {
    const my = this.my, n = my.cps.length, total = n * my.track.laps;
    const gate = k => {
      if (k >= total) return null;
      const c = my.cps[k % n], last = k === total - 1, lapEnd = my.track.closed && k % n === n - 1;
      return { ...c, kind: last ? 'finish' : lapEnd ? 'lap' : 'cp' };
    };
    const a = gate(my.cp), b = gate(my.cp + 1), key = my.cp;
    if (this.gateKey === key) return;
    this.gateKey = key;
    this.markers.setGates(a, b);
  }

  // ------------------------------------------------------------------ quadro a quadro
  update(dt) {
    const g = this.game, mapId = g.world.mapId, now = this.now(), night = !!g.environment.night;
    // largadas: cor da barra de luz e NPCs das corridas em andamento neste mapa
    const states = new Map();
    for (const e of this.events.values()) {
      if (e.map !== mapId) continue;
      if (!this.my && !e.local) {                       // o jogo reabriu (ou o mapa acabou de montar) com a minha vaga guardada
        const mine = e.entrants?.find(x => x.id === this.me);
        if (mine && !mine.finishMs && !mine.out) {
          this.#join(e, mine);
          if (this.my) this.my.slot = mine.slot;
        }
      }
      states.set(e.race, e.phase);
      const track = this.track(e.race);
      if (e.phase === 'run' && track && !this.rivals.has(e.id) && e.npcs?.length) this.rivals.ensure(e, track);
      if (e.local && e.phase === 'run') this.#localClock(e, now);
    }
    for (const s of this.starts?.list || []) s.state !== (states.get(s.def.id) || 'idle') && this.starts.setState(s.def.id, states.get(s.def.id) || 'idle');
    const ctrl = g.controller, avoid = ctrl && g.player.inVehicle ? [ctrl.state] : [];
    const clock = this.#rivalClock(dt, now);
    this.rivals.update(dt, id => (clock - (this.event(id)?.goAt ?? clock)) / 1000, avoid, night);
    if (this.rivals.list.length) this.rivals.pushTraffic(g.traffic);
    this.markers.update(dt);
    this.#scoreboard(dt);
    if (this.my) {
      if (this.my.out || this.my.finish || !this.event(this.my.id)) return void this.#showBox(false);
      const e = this.event(this.my.id);
      if (e.phase === 'run' && !this.my.placed && this.my.slot >= 0) this.#placeOnGrid();
      if (e.friends && !this.barriers) this.barriers = new RaceBarriers(g.scene, g.world.map, circuitOf(e.race), this.my.track);
      if (this.my.lost) this.my.lost = false, this.recover();
      this.#track(dt);
      this.#hud(e, now, dt);
    }
  }

  /**
   * Placar do Vertical Park (térreo do prédio): o melhor resultado de cada prova de lá. Online vem do servidor
   * (recarregado a cada minuto quando o jogador está perto); offline, os recordes guardados no navegador.
   */
  async #scoreboard(dt) {
    const g = this.game, parking = g.world.map?.parking;
    if (!parking || (this.boardTimer = (this.boardTimer ?? 0) - dt) > 0) return;
    this.boardTimer = 60;
    const f = g.focus, c = parking.center;
    if (!c || Math.hypot(f.x - c.x, f.z - c.z) > 250) return void (this.boardTimer = 5);
    const defs = RACES.filter(r => r.indoor && r.map === g.world.mapId);
    let top = {};
    if (g.session.loggedIn) {
      try { this.records = await g.api.raceRecords(); top = this.records.top || {}; } catch { /* sem servidor */ }
      if (g.world.map?.parking !== parking) return;      // trocou de mapa durante a consulta: este prédio já foi liberado
    }
    const rows = defs.map(def => {
      const best = top[def.id]?.[0], drift = raceMode(def) === 'drift';
      if (best) return { name: def.name, holder: best.name, value: drift ? Math.round(best.score).toLocaleString('pt-BR') + ' pts' : formatLapTime(best.ms) };
      const mine = +localStorage.getItem(this.#recordKey(def.id)) || 0;
      return { name: def.name, holder: mine ? 'você (treino)' : '—', value: mine ? (drift ? mine.toLocaleString('pt-BR') + ' pts' : formatLapTime(mine)) : '—' };
    });
    parking.setRecords(rows);
  }

  /** Seu carro contra os carros dos NPCs (dentro do passo da física). */
  collide(state, halfSize) {
    if (this.rivals.list.length) this.rivals.collideVehicle(state, halfSize);
    this.barriers?.collide(state, halfSize);
  }

  // ------------------------------------------------------------------ botões
  /** Ações do HUD: entrar na corrida pela largada, largar antes, sair. */
  actions() {
    const g = this.game, my = this.my, e = my && this.event(my.id);
    if (e && !my.finish && !my.out) {
      if (my.cp >= my.cps.length * my.track.laps) return [];      // já cruzou a chegada: esperando a confirmação
      if (e.phase === 'lobby') {
        const list = [];
        if (e.host === this.me && this.online) list.push(['corrida-largar', 'LARGAR AGORA']);
        list.push(['corrida-sair', 'SAIR DA CORRIDA']);
        return list;
      }
      const ctrl = g.controller;
      if (this.now() >= e.goAt && ctrl && Math.abs(ctrl.speedMs) < 2) return [['corrida-sair', 'ABANDONAR CORRIDA']];
      return [];
    }
    const near = this.nearStart();
    if (!near || this.panel.open) return [];
    const open = [...this.events.values()].find(x => x.race === near.def.id && x.map === g.world.mapId);
    if (open?.phase === 'run') return [];
    return [['corrida-painel', (open ? 'ENTRAR NA CORRIDA: ' : 'CORRIDA: ') + near.def.name.toUpperCase()]];
  }

  run(id) {
    if (id === 'corrida-painel') {
      const near = this.nearStart();
      if (this.game.vehicle?.isMotorcycle) return void this.game.hud.message('As corridas são só para carros: volte com um carro para largar.', 3.5);
      if (near) this.panel.show(near.def.id);
    } else if (id === 'corrida-largar') this.go();
    else if (id === 'corrida-sair') this.leave();
  }

  /** Largada perto do seu carro (dirigindo devagar, perto da linha). */
  nearStart() {
    const g = this.game, ctrl = g.controller;
    if (!g.player.inVehicle || !ctrl || g.garages?.active || g.workshop?.active) return null;
    if (Math.abs(ctrl.speedMs) > START_SPEED) return null;
    const s = ctrl.state;
    let best = null, bestD = START_RADIUS;
    for (const st of this.starts?.list || []) {
      if (st.indoor && Math.abs((s.groundY ?? 0) - st.y) > 2.5) continue;     // prédio: só no andar da largada
      const d = Math.hypot(s.x - st.x, s.z - st.z);
      if (d < bestD) best = st, bestD = d;
    }
    return best;
  }

  /** Chave do que muda nos botões (para o HUD só refazer quando precisa). */
  actionsKey() {
    return this.actions().map(a => a[0] + a[1]).join();
  }

  // ------------------------------------------------------------------ HUD
  #hud(e, now, dt) {
    const my = this.my, def = this.def(e.race);
    this.#showBox(true);
    view('corrida-nome').textContent = (def?.name || '') + (e.class ? ` · classe ${e.class}` : '');
    if (e.phase === 'lobby') {
      const left = Math.max(0, Math.ceil((e.startsAt - now) / 1000));
      view('corrida-espera').hidden = false;
      view('corrida-espera').textContent = this.held ? 'Sem conexão: a sua vaga no grid está guardada' : `Largada em ${left} s · ${e.entrants.length} piloto${e.entrants.length > 1 ? 's' : ''}` +
        (e.host === this.me ? ' · você pode largar agora' : ` · aberta por ${e.hostName || ''}`);
      view('corrida-main').hidden = true;
      this.#list(e.entrants.map(x => ({ name: x.name, me: x.id === this.me })), false);
      return;
    }
    view('corrida-espera').hidden = true;
    view('corrida-main').hidden = false;
    const t = (now - e.goAt) / 1000;
    this.#semaphore(t);
    const n = my.cps.length, laps = my.track.laps;
    if ((this.standTimer -= dt) <= 0) {
      this.standTimer = 0.25;
      this.standings = this.#standings(e, t);
    }
    const pos = this.standings.findIndex(r => r.me) + 1;
    const shownMs = my.finish ? my.finish.ms : my.doneMs ?? Math.max(0, t * 1000), lap = Math.min(laps, Math.floor(my.cp / n) + 1);
    if (my.mode === 'drift') {
      const pts = Math.round(my.driftBank + (t > 0 && this.game.drift.active ? this.game.drift.points : 0));
      view('corrida-pos').textContent = pts.toLocaleString('pt-BR');
      view('corrida-de').textContent = ' pts';
    } else if (my.mode === 'timeattack') {
      view('corrida-pos').textContent = 'TA';
      view('corrida-de').textContent = '';
    } else {
      view('corrida-pos').textContent = pos ? ord(pos) : '–';
      view('corrida-de').textContent = '/' + this.standings.length;
    }
    view('corrida-tempo').textContent = formatLapTime(shownMs);
    view('corrida-volta').textContent = my.mode === 'drift' ? this.#nextMedalText(my, 0, Math.round(my.driftBank))
      : my.mode === 'timeattack' ? this.#nextMedalText(my, shownMs, 0)
        : e.friends && my.track.closed && my.cp >= n ? `Volta ${lap}/${laps} · melhor ${formatLapTime(this.#laps(my).best)}`
          : my.track.closed ? `Volta ${lap}/${laps}` : 'Arrancada';
    const next = my.cps[my.cp % n], ctrl = this.game.controller;
    view('corrida-cp').textContent = my.finish || my.cp >= n * laps ? 'Chegou!' : next && ctrl
      ? `Checkpoint ${my.cp + 1}/${n * laps} · ${Math.round(Math.hypot(ctrl.state.x - next.x, ctrl.state.z - next.z))} m` : '';
    this.#list(this.standings, true);
  }

  /** Próxima medalha ao alcance (time attack: o tempo dela; drift: os pontos dela). */
  #nextMedalText(my, ms, score) {
    const def = my.def;
    if (!def?.medals) return '';
    if (my.mode === 'drift') {
      for (let i = def.medals.length - 1; i >= 0; i--) if (score < def.medals[i]) return `${MEDALS[i + 1]}: ${def.medals[i].toLocaleString('pt-BR')} pts`;
      return 'OURO garantido!';
    }
    my.par ??= my.track.parTime(accelerationCurve(VEHICLES[this.game.vehicleId] || VEHICLES.chevette));
    for (let i = 0; i < def.medals.length; i++) if (ms <= my.par * def.medals[i] * 1000) return `${MEDALS[i + 1]} até ${formatLapTime(my.par * def.medals[i] * 1000)}`;
    return 'Sem medalha';
  }

  /** Posições: quem chegou (pelo tempo) e depois quem está mais adiante no percurso. */
  #standings(e, t) {
    const my = this.my, rows = [];
    for (const x of e.entrants) {
      if (x.out && x.id !== this.me) continue;
      let s = 0;
      if (x.id === this.me) s = my.s + (my.cp >= my.cps.length * my.track.laps ? 1e5 : 0);
      else {
        const rp = this.game.remote.players.get(x.id), st = rp?.proxy?.state;
        x.hint ??= my.track.gridSlot(Math.max(0, x.slot)).s;
        if (st) {
          const p = my.track.project(st.x, st.z, x.hint);
          if (p.d < 45) x.hint = p.s;
        }
        s = x.hint;
      }
      rows.push({ name: x.name, me: x.id === this.me, done: x.finishMs ?? (x.id === this.me ? my.finish?.ms : undefined), s, out: x.out, away: x.away && x.id !== this.me });
    }
    for (const r of this.rivals.list.filter(r => r.event === e.id)) {
      const npc = e.npcs.find(n => n.slot === r.slot);
      rows.push({ name: r.name, npc: true, done: npc && t * 1000 >= npc.finishMs ? npc.finishMs : undefined, s: r.s });
    }
    for (const n of e.npcs) if (!rows.some(r => r.npc && r.name === n.name)) rows.push({ name: n.name, npc: true, done: t * 1000 >= n.finishMs ? n.finishMs : undefined, s: 0 });
    rows.sort((a, b) => (a.done !== undefined || b.done !== undefined)
      ? (a.done ?? Infinity) - (b.done ?? Infinity) : b.s - a.s);
    return rows;
  }

  #list(rows, ranked) {
    const html = rows.slice(0, 8).map((r, i) => `<li class="${r.me ? 'eu' : ''}${r.npc ? ' npc' : ''}">` +
      `${ranked ? `<b>${i + 1}</b>` : ''}<span>${escapeHtml(r.name)}</span>` +
      `${r.done !== undefined ? `<small>${formatLapTime(r.done)}</small>` : r.out ? '<small>fora</small>' : r.away ? '<small>sem sinal</small>' : ''}</li>`).join('');
    const el = $('corrida-lista');
    if (this.listNode !== el || this.listHtml !== html) this.listNode = el, this.listHtml = html, el.innerHTML = html;   // sem ler innerHTML (serializa o DOM) todo quadro
  }

  #showBox(show) {
    if (this.shownBox === show) return;
    this.shownBox = show;
    $('corrida').hidden = !show;
  }

  /** O mesmo semáforo, para as rodadas de drift entre amigos (t: segundos desde a largada; null apaga). */
  countdown(t) { this.#semaphore(t); }

  /** Semáforo: 3, 2, 1 nos últimos segundos antes do "VAI" e o VAI! por um segundo. */
  #semaphore(t) {
    const el = $('semaforo');
    let count = null;
    if (t !== null && t < 0 && t >= -COUNTDOWN) count = Math.ceil(-t);
    else if (t !== null && t >= 0 && t < 1.2) count = 0;
    if (count === this.lastCount) return;
    this.lastCount = count;
    el.hidden = count === null;
    if (count === null) return;
    $('semaforo-txt').textContent = count ? String(count) : 'VAI!';
    el.className = count ? 'luz-' + count : 'luz-vai';
    if (count) this.game.audio.playBlink?.(true);
  }

  // ------------------------------------------------------------------ mapas (minimapa e GPS)
  /** Percurso da sua corrida, próximo checkpoint e os NPCs, por cima do minimapa e do mapa do GPS. */
  drawOverlay(g, P, scale, full) {
    const mapId = this.game.world.mapId;
    for (const e of this.events.values()) {
      if (e.map !== mapId) continue;
      const st = this.starts?.get(e.race);
      if (!st) continue;
      const [x, y] = P(st.x, st.z), r = full ? 13 : 9;
      g.strokeStyle = e.phase === 'lobby' ? '#2bd96b' : '#ff3030', g.lineWidth = full ? 3 : 2.5;
      g.beginPath(), g.arc(x, y, r, 0, Math.PI * 2), g.stroke();
    }
    const my = this.my;
    if (!my || my.out) return;
    const t = my.track, p = {};
    const width = Math.max(3, full ? 3 * scale : 3);
    g.strokeStyle = 'rgba(255,140,20,.9)', g.lineWidth = width, g.lineCap = g.lineJoin = 'round';
    if (typeof Path2D === 'function') {
      // P é uma transformação afim (mundo -> canvas): lê a matriz e desenha o percurso pré-montado de uma vez
      let o = P(0, 0);
      const e = o[0], f = o[1];
      o = P(1, 0);
      const a = o[0] - e, b = o[1] - f;
      o = P(0, 1);
      const c = o[0] - e, d = o[1] - f;
      g.save();
      g.transform(a, b, c, d, e, f);
      g.lineWidth = width / (Math.hypot(a, b) || 1);
      g.stroke(routePath(t));
      g.restore();
    } else {
      g.beginPath();
      const end = t.closed ? t.lap : t.total;
      for (let s = 0, k = 0; s <= end + 0.01; s += 10, k++) {
        t.sample(Math.min(s, end), p);
        const [x, y] = P(p.x, p.z);
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      if (t.closed) g.closePath();
      g.stroke();
    }
    this.barriers?.draw(g, P, full);
    if (!my.finish) {
      const c = my.cps[my.cp % my.cps.length], [x, y] = P(c.x, c.z);
      g.fillStyle = '#ff8a1a', g.strokeStyle = '#fff', g.lineWidth = 2;
      g.beginPath(), g.arc(x, y, full ? 8 : 5, 0, Math.PI * 2), g.fill(), g.stroke();
    }
    g.fillStyle = '#ffd23f';
    for (const d of this.rivals.dots(my.id)) {
      const [x, y] = P(d.x, d.z);
      g.beginPath(), g.arc(x, y, full ? 5 : 3.5, 0, Math.PI * 2), g.fill();
    }
  }
}

/** Menor distância de (px, pz) ao segmento a-b (passou pelo checkpoint entre dois quadros). */
function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
