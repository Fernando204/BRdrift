import { Vector3 } from 'three';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { HUB } from './FreightSites.js';
import {
  CITY_NAMES, cargoName, validate, nextHop, remainingKm, stopPay, stopDeadlineMin, tonsAtLeg, abandonPenalty,
} from './FreightRules.js';
import { CargoMeshes } from './CargoModels.js';
import { FreightPanel } from '../ui/FreightPanel.js';

/**
 * Transporte de cargas (carreta do Actros): contratos, carregar, entregar, GPS e pagamento.
 *
 * Fluxo: no centro de CARGA de uma cidade, parado na vaga com a carreta engatada, abre-se a Central de Fretes; ao aceitar,
 * o pórtico põe a mercadoria na carreta (peça por peça) e o GPS leva ao centro de DESCARGA da 1ª parada (cruzando os túneis, se for
 * outra cidade). Em cada parada o jogador estaciona na vaga e confirma: a quantidade da parada sai da carreta e o servidor paga.
 * A última entrega encerra o contrato. Quem confere e paga é o servidor (FreightService): aqui só se mostra e se pede.
 *
 * Estado: `run` = { c: contrato, idx: parada atual, earned, startedAt, legAt } (null: sem frete); `phase`: idle | loading | unloading
 * (durante a operação o caminhão fica parado: Game lê `holding`).
 */
const LIFT = 3.4;                 // m: altura de onde a peça desce / para onde sobe
const PIECE_TIME = 0.55;          // s: uma peça descendo (ou subindo) do gancho
const MIN_OP = 2.4, MAX_OP = 6;   // s: duração do carregamento / descarregamento inteiro
const GUIDE_EVERY = 0.5;

const _v = new Vector3();

export class FreightSystem {
  constructor(game) {
    this.game = game;
    this.run = null;
    this.phase = 'idle';
    this.anim = null;
    this.cargo = null;             // CargoMeshes na carreta (ou null)
    this.busy = false;             // esperando o servidor
    this.guideKey = '';
    this.guideTimer = 0;
    this.myDest = null;
    this.hudTimer = 0;
    this.message = '';
    this.nowKm = null;
    this.panel = new FreightPanel(game, this);
  }

  get map() { return this.game.world?.map; }
  get mapId() { return this.game.world?.mapId; }
  get session() { return this.game.session; }
  get online() { return this.session.loggedIn; }
  get trailer() { return this.game.trailer; }
  get ctrl() { return this.game.controller; }
  get active() { return !!this.run; }
  get holding() { return this.phase !== 'idle'; }
  get truck() { return !!(this.trailer.cfg && this.trailer.root && this.game.player.inVehicle); }
  get stop() { return this.run ? this.run.c.stops[this.run.idx] : null; }

  // ------------------------------------------------------------------ conta
  /** Depois do login: retoma o contrato que ficou em andamento no servidor. */
  async restore() {
    this.reset();
    if (!this.online) return;
    try {
      const r = await this.game.api.freightActive();
      if (r?.active) this.#adopt(r.active);
    } catch { /* sem servidor: sem contrato */ }
  }

  #adopt(a) {
    this.run = { c: a.contract, idx: a.stop, earned: a.earned || 0, startedAt: a.startedAt || Date.now(), legAt: a.legAt || a.startedAt || Date.now() };
    this.guideKey = '';
    this.panel.renderHud();
  }

  /** Sai da partida / troca de conta: some tudo (o contrato continua guardado no servidor). */
  reset() {
    this.#dropCargo();
    this.phase = 'idle';
    this.anim = null;
    this.busy = false;
    this.run = null;
    this.release();
    this.panel.close();
    this.panel.renderHud();
    this.#restCranes();
  }

  // ------------------------------------------------------------------ medidas do conjunto
  /** Cavalo + carreta: pontas, rumo e velocidade (para saber se estão dentro da vaga). */
  rig() {
    const K = this.ctrl.state, T = this.trailer.state, c = this.trailer.coupled;
    const sh = Math.sin(T.h), ch = Math.cos(T.h);
    return {
      front: { x: K.x + Math.sin(K.h) * HUB.rig.front, z: K.z + Math.cos(K.h) * HUB.rig.front },
      rear: { x: T.x + sh * HUB.rig.rear, z: T.z + ch * HUB.rig.rear },
      heading: K.h, speed: this.ctrl.speedMs, coupled: c,
    };
  }

  /** Motivo de não poder operar neste centro agora, ou null. */
  problem(hub) {
    if (!this.truck) return 'Só o caminhão com a carreta transporta cargas';
    if (!this.trailer.coupled) return 'Engate a carreta';
    const r = this.rig();
    return hub.zoneProblem(r.front, r.rear, r.heading, r.speed);
  }

  // ------------------------------------------------------------------ ações do jogo
  /** [id, texto] (id vazio: só uma dica) ou null. */
  action() {
    if (this.phase !== 'idle' || this.busy || this.panel.open) return null;
    const m = this.map, g = this.game;
    if (!m?.hubs || !this.trailer.cfg || !g.player.inVehicle || g.garages.stored) return null;
    const K = this.ctrl.state;
    const inCarga = m.hubs.carga.inLot(K.x, K.z, 5), inDesc = m.hubs.descarga.inLot(K.x, K.z, 5);
    if (!inCarga && !inDesc) return null;
    if (!this.run) {
      const problem = inCarga && this.problem(m.hubs.carga);
      if (inCarga) return problem ? ['', problem] : ['frete-central', 'CENTRAL DE FRETES'];
      return ['', 'Vá ao centro de CARGA para pegar um contrato'];
    }
    if (this.run && inCarga && !inDesc) return ['', 'Contrato em andamento: siga o GPS até a entrega'];
    const stop = this.stop;
    if (stop.city !== this.mapId) return ['', `Nenhuma entrega em ${CITY_NAMES[this.mapId]}: a carga vai para ${CITY_NAMES[stop.city]}`];
    const prob = this.problem(m.hubs.descarga);
    return prob ? ['', prob] : ['frete-descarregar', `DESCARREGAR ${stop.tons} t`];
  }

  runAction(id) {
    if (id === 'frete-central') this.panel.show();
    else if (id === 'frete-descarregar') this.unload();
  }

  // ------------------------------------------------------------------ aceitar e carregar
  /** Chamado pela Central. Retorna o texto do erro (ou null: começou a carregar). */
  async accept(contract) {
    if (this.busy || this.phase !== 'idle') return 'Aguarde...';
    if (this.run) return 'Termine ou abandone o contrato atual.';
    const bad = validate(contract) || (contract.origin !== this.mapId ? `Este contrato sai de ${CITY_NAMES[contract.origin]}.` : null);
    if (bad) return bad;
    const hub = this.map?.hubs?.carga;
    const prob = hub && this.problem(hub);
    if (!hub || prob) return prob || 'Vá ao centro de carga.';
    this.busy = true;
    let adopted = null;
    try {
      if (this.online) adopted = await this.game.api.freightAccept(contract);
    } catch (err) {
      this.busy = false;
      return err.message;
    }
    this.busy = false;
    if (adopted?.active) this.#adopt(adopted.active);
    else this.run = { c: contract, idx: 0, earned: 0, startedAt: Date.now(), legAt: Date.now() };
    this.panel.close();
    this.#startOperation('load', contract.tons);
    return null;
  }

  // ------------------------------------------------------------------ descarregar
  async unload() {
    const stop = this.stop, hub = this.map?.hubs?.descarga;
    if (!stop || !hub || this.phase !== 'idle' || this.busy) return;
    const prob = stop.city !== this.mapId ? 'Esta carga não vai para esta cidade' : this.problem(hub);
    if (prob) return void this.game.hud.message(prob, 2.5);
    this.busy = true;
    this.panel.renderHud();
    const idx = this.run.idx;
    let paid = null;
    try {
      paid = this.online ? await this.game.api.freightDeliver(this.run.c.id, idx) : null;
    } catch (err) {
      this.busy = false;
      this.game.iface.toast('Entrega não registrada: ' + err.message);
      if (err.status === 409 || err.status === 404) await this.restore();   // o servidor discorda do estado: ressincroniza
      this.panel.renderHud();
      return;
    }
    this.busy = false;
    if (!this.run || this.run.idx !== idx) return;   // abandonou/ressincronizou enquanto esperava
    this.result = paid || { paid: 0, late: this.#late(idx), local: true };
    this.#startOperation('unload', stop.tons);
  }

  #late(idx) {
    const m = stopDeadlineMin(this.run.c, idx);
    return m !== null && Date.now() - this.run.startedAt > m * 60000;
  }

  // ------------------------------------------------------------------ operação (animação do pórtico)
  #startOperation(kind, tons) {
    const hub = kind === 'load' ? this.map.hubs.carga : this.map.hubs.descarga;
    this.#ensureCargo(kind === 'load' ? 0 : this.#remaining());
    const dur = Math.min(MAX_OP, Math.max(MIN_OP, tons * 0.2)), pieceTime = Math.min(PIECE_TIME, Math.max(0.14, dur / Math.max(1, tons)));
    this.phase = kind === 'load' ? 'loading' : 'unloading';
    this.anim = { kind, hub, left: tons, total: tons, pieceTime, sub: -0.6, started: false };   // sub < 0: pausa antes da 1ª peça
    this.game.audio.playFreight('alarm', 0.8);
    this.game.hud.message(kind === 'load' ? 'Carregando...' : 'Descarregando...', 2);
    this.panel.renderHud();
  }

  /** Toneladas que estão na carreta agora. */
  #remaining() {
    return this.run ? tonsAtLeg(this.run.c, this.run.idx) : 0;
  }

  #stepOperation(dt) {
    const a = this.anim, cargo = this.cargo;
    if (!a || !cargo) return void this.#finishOperation();
    a.sub += dt;
    const hub = a.hub, load = a.kind === 'load';
    if (a.sub < 0) return void this.#aimCrane(hub, cargo, load ? cargo.count : cargo.count - 1, 1);
    // a peça atual: carregar -> índice = count (a que vai aparecer); descarregar -> count - 1 (a que vai sair)
    if (!a.started) {
      a.started = true;
      a.i = load ? cargo.count : cargo.count - 1;
      if (load) cargo.setCount(cargo.count + 1);
      a.pt = 0;
    }
    const i = a.i;
    a.pt += dt / a.pieceTime;
    const t = Math.min(1, a.pt), ease = t * t * (3 - 2 * t), p = load ? ease : 1 - ease;
    cargo.drop(i, p, LIFT);
    this.#aimCrane(hub, cargo, i, 1 - p);
    if (a.pt >= 1) {
      a.started = false;
      this.game.audio.playFreight('thud', 0.7);
      if (!load) { cargo.drop(i, 1, LIFT); cargo.setCount(cargo.count - 1); }
      if (--a.left <= 0) this.#finishOperation();
    }
  }

  /** Gancho sobre a peça `i` (no lugar dela na carreta), `lift` 0..1 de quanto está erguida. */
  #aimCrane(hub, cargo, i, lift) {
    if (!hub.crane || !this.trailer.root || i < 0) return;
    const s = cargo.slot(Math.max(0, i));
    this.trailer.root.localToWorld(_v.set(s.x, s.y, s.z));
    const p = hub.toLocal(_v.x, _v.z);
    hub.moveCrane(p.u, p.v, s.y + 0.45 + LIFT * lift * lift + 0.3);
  }

  #finishOperation() {
    const a = this.anim, load = a?.kind === 'load';
    this.anim = null;
    this.phase = 'idle';
    this.#restCranes();
    const g = this.game, run = this.run;
    if (!run) return;
    if (load) {
      this.cargo?.setCount(run.c.tons);
      g.hud.message(`${run.c.tons} t de ${cargoName(run.c.cargo).toLowerCase()} carregadas: siga o GPS até ${CITY_NAMES[run.c.stops[0].city]}`, 4);
    } else {
      this.#delivered();
    }
    this.guideKey = '';
    this.panel.renderHud();
  }

  #delivered() {
    const g = this.game, run = this.run, r = this.result || {}, stop = run.c.stops[run.idx];
    const pay = r.local ? 0 : (r.paid ?? stopPay(run.c, run.idx, !!r.late));
    run.earned += pay;
    if (r.coins !== undefined) this.session.setCoins(r.coins), g.hud.setCoins(r.coins);
    g.audio.playFreight('bell', 0.9);
    const late = r.late ? ' (atrasada)' : '';
    const money = r.local ? ' · modo offline: sem pagamento' : ` · +${pay.toLocaleString('pt-BR')} moedas${late}`;
    g.iface.toast(`Entrega em ${CITY_NAMES[stop.city]}: ${stop.tons} t${money}`, 'gold');
    run.idx++;
    run.legAt = Date.now();
    if (run.idx >= run.c.stops.length) {
      g.iface.toast(`Contrato concluído: ${run.earned.toLocaleString('pt-BR')} moedas no total`, 'gold');
      g.hud.message('Contrato concluído!', 3.5);
      this.run = null;
      this.#dropCargo();
      this.release();
    } else {
      this.cargo?.setCount(this.#remaining());
      g.hud.message(`Próxima parada: ${CITY_NAMES[run.c.stops[run.idx].city]}`, 3.5);
    }
    this.result = null;
  }

  // ------------------------------------------------------------------ abandonar
  async abandon() {
    if (!this.run || this.busy || this.phase !== 'idle') return;
    this.busy = true;
    let penalty = abandonPenalty(this.run.c);
    try {
      if (this.online) {
        const r = await this.game.api.freightAbandon(this.run.c.id);
        penalty = r.penalty;
        this.session.setCoins(r.coins), this.game.hud.setCoins(r.coins);
      } else penalty = 0;
    } catch (err) {
      this.busy = false;
      this.game.iface.toast('Não foi possível abandonar: ' + err.message);
      return;
    }
    this.busy = false;
    this.run = null;
    this.#dropCargo();
    this.release();
    this.game.iface.toast(penalty ? `Contrato abandonado: multa de ${penalty.toLocaleString('pt-BR')} moedas` : 'Contrato abandonado');
    this.panel.renderHud();
  }

  // ------------------------------------------------------------------ carga na carreta
  #ensureCargo(count) {
    const root = this.trailer.root, run = this.run;
    if (!root || !run) return;
    if (this.cargo && this.cargo.group.parent !== root) this.#dropCargo();
    if (!this.cargo) {
      const deck = VEHICLES[this.trailer.carId]?.trailer?.deck;
      if (!deck) return;
      let seed = 0;
      for (const ch of run.c.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      this.cargo = new CargoMeshes(run.c.variant, deck, seed % 997 + 1);
      root.add(this.cargo.group);
    }
    this.cargo.setCount(count);
  }

  #dropCargo() {
    this.cargo?.dispose();
    this.cargo = null;
  }

  #restCranes() {
    const hubs = this.map?.hubs;
    if (hubs) hubs.carga.restCrane(), hubs.descarga.restCrane();
  }

  /** Mantém a carga na carreta (trocou de mapa, de carro, recarregou o contrato...). */
  #syncCargo() {
    if (this.phase !== 'idle') return;
    if (!this.run) return void (this.cargo && this.#dropCargo());
    if (!this.trailer.root) return void (this.cargo && this.#dropCargo());
    if (!this.cargo || this.cargo.group.parent !== this.trailer.root) this.#dropCargo(), this.#ensureCargo(this.#remaining());
    else if (this.cargo.count !== this.#remaining()) this.cargo.setCount(this.#remaining());
  }

  // ------------------------------------------------------------------ GPS
  /** Troca de mapa (túnel): recalcula o destino do GPS e põe a carreta de novo atrás do cavalo. */
  onMapChanged() {
    this.guideKey = '';
    this.myDest = null;
    this.#restCranes();
    this.panel.renderHud();
  }

  /** Devolve o GPS ao normal (sem frete). */
  release() {
    const gps = this.map?.gps;
    if (gps && this.myDest && gps.destination === this.myDest) gps.clear();
    if (gps) {
      gps.autoClear = true;
      this.#tint(gps, 0xc04dff);
    }
    this.myDest = null;
    this.guideKey = '';
    this.#markTargets(null);
  }

  #tint(gps, color) {
    gps.marker.traverse(o => o.material?.color?.setHex(color));
  }

  #markTargets(hub) {
    const hubs = this.map?.hubs;
    if (!hubs) return;
    hubs.carga.isTarget = hubs.descarga.isTarget = false;
    if (hub) hub.isTarget = true;
  }

  #guide() {
    const run = this.run, m = this.map, gps = m?.gps;
    if (!run || !m) return void (this.nowKm = null);
    const target = run.c.stops[run.idx].city, hop = nextHop(this.mapId, target);
    const key = `${this.mapId}>${target}>${hop.kind}${hop.to || hop.city || ''}`;
    let routeKm = 0, s = 0;
    if (m.project && this.mapId === 'rodovia') s = m.project(this.ctrl.state.x, this.ctrl.state.z).s;
    if (gps) {
      if (key !== this.guideKey) this.#aim(gps, m, hop, key);
      const r = gps.route, K = this.ctrl.state;
      routeKm = (r && gps.destination === this.myDest ? r.L : Math.hypot((gps.marker.position.x - K.x), (gps.marker.position.z - K.z)) * 1.25) / 1000;
    }
    this.nowKm = remainingKm(this.mapId, target, { routeKm, s });
    this.hop = hop;
  }

  #aim(gps, m, hop, key) {
    this.guideKey = key;
    this.#markTargets(null);
    if (hop.kind === 'hub') {
      const hub = m.hubs.descarga, c = hub.center(), e = hub.toWorld(HUB.driveways[0], -2);
      gps.setDestination(e.x, e.z);
      gps.marker.position.set(c.x, gps.terrain ? gps.terrain.heightAt(c.x, c.z) : 0, c.z);
      this.#tint(gps, 0xff9a2e);
      this.#markTargets(hub);
    } else if (hop.kind === 'tunnel') {
      const t = (m.tunnels || []).find(x => x.to === hop.to);
      if (t) {
        const p = t.world(0, -14);
        if (!gps.setDestination(p.x, p.z)) gps.setDestination(t.x, t.z);
        gps.marker.position.set(t.x, gps.terrain ? gps.terrain.heightAt(t.x, t.z) : 0, t.z);
      }
      this.#tint(gps, 0x4fc3ff);
    }
    gps.autoClear = false;
    this.myDest = gps.destination;
    gps.timer = 0;
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    this.#syncCargo();
    if (this.phase !== 'idle') this.#stepOperation(dt);
    if ((this.guideTimer -= dt) <= 0) {
      this.guideTimer = GUIDE_EVERY;
      this.#guide();
    }
    if ((this.hudTimer -= dt) <= 0) {
      this.hudTimer = 0.25;
      this.panel.renderHud();
    }
    this.panel.tick();
  }

  /** O panel da Central trava o jogo; durante a operação o caminhão também fica parado. */

}
