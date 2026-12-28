import { Challenge } from './Challenge.js';
import { LAST, levelAt, mapOf, placeOf, skinAt, skinById } from './Trail.js';
import { TrailHud } from '../ui/TrailHud.js';

const STORE = 'br-drift-trilha', COUNTDOWN = 3.2;

/**
 * Trilha de desafios do Guru do Drift dentro do jogo: guarda o progresso (na conta; sem conta, no navegador e sem moedas), leva o
 * carro à pista do nível, faz a contagem, acompanha a tentativa (Challenge) e entrega o resultado. As pistas continuam livres:
 * nada disto roda enquanto o jogador só passeia.
 */
export class DriftTrail {
  constructor(game) {
    this.game = game;
    this.phase = 'idle';            // 'idle' | 'travel' | 'count' | 'run' | 'result'
    this.challenge = null;
    this.run = null;                // id da tentativa no servidor
    this.hud = new TrailHud(this);
  }

  // ------------------------------------------------------------------ progresso
  get online() { return this.game.session.loggedIn; }
  get saved() {
    if (this.online) return this.game.session.profile.trail || { level: 0, best: {}, skins: [] };
    return this.local ||= this.#read();
  }
  get level() { return this.saved.level; }
  /** Nível a disputar agora (null com a trilha publicada inteira concluída). */
  get current() { return levelAt(this.level + 1); }
  get skins() { return this.saved.skins || []; }
  best(n) { return this.saved.best?.[n] ?? this.saved.best?.['n' + n] ?? 0; }
  unlocked(n) { return n <= this.level + 1 && n <= LAST; }

  #read() {
    try { const v = JSON.parse(localStorage.getItem(STORE)); if (v && Number.isInteger(v.level)) return { level: Math.max(0, Math.min(LAST, v.level)), best: v.best || {}, skins: (v.skins || []).filter(skinById), worn: v.worn || {} }; } catch { /* sem armazenamento */ }
    return { level: 0, best: {}, skins: [], worn: {} };
  }
  #write() { try { localStorage.setItem(STORE, JSON.stringify(this.local)); } catch { /* sem armazenamento */ } }

  // ------------------------------------------------------------------ skins
  /** Skin no carro em uso (id) ou null. */
  get worn() { return this.online ? this.game.session.look(this.game.carKey).skin || null : this.saved.worn[this.game.vehicleId] || null; }
  get compatible() { return this.game.vehicleId !== 'actros' && !this.game.vehicle?.isMotorcycle; }

  async wear(id) {
    const g = this.game;
    if (this.online) {
      g.session.set(await g.api.skin(g.carKey, id));
      return g.onLookChanged();                 // aplica no carro e avisa a sala: os outros também veem
    }
    this.saved.worn[g.vehicleId] = id || undefined, this.#write();
    g.vehicle.setSkin(this.worn);
  }

  // ------------------------------------------------------------------ tentativa
  get active() { return this.phase !== 'idle'; }
  get running() { return this.phase === 'count' || this.phase === 'run'; }
  get open() { return this.phase === 'result'; }

  /** O que impede de começar agora (texto) ou null. */
  blocked() {
    const g = this.game;
    if (g.reconnector.active) return 'Sem conexão: espere a internet voltar.';
    if (g.taxi.busy) return 'Termine a corrida do táxi primeiro.';
    if (g.race.busy) return 'Você está numa corrida. Termine ou desista dela primeiro.';
    if (g.freight.active) return 'Termine o frete primeiro.';
    if (g.delivery.order) return 'Termine a entrega primeiro.';
    if (g.vehicle?.isMotorcycle) return 'As pistas de drift são só para carros: volte com um carro.';
    if (g.garages.stored) return 'Seu carro está na garagem: tire ele de lá primeiro.';
    return null;
  }

  /** Começa o nível n: entra no carro, viaja se a pista for outra, posiciona na largada e conta. */
  async start(n) {
    const g = this.game, level = levelAt(n);
    if (!level || !this.unlocked(n) || this.phase === 'travel') return;
    const why = this.blocked();
    if (why) return void g.hud.message(why, 3.5);
    this.stop();
    this.phase = 'travel';
    try {
      if (!g.player.inVehicle) g.player.enter(g.vehicle, g.controller, false);
      if (g.world.mapId !== mapOf(level)) await this.travel(mapOf(level), placeOf(level));
      if (g.world.mapId !== mapOf(level)) return void (this.phase = 'idle');
      this.run = this.online ? (await g.api.trailStart(n)).run : null;
    } catch (err) {
      this.phase = 'idle';
      return void g.iface.toast('Não deu para começar o desafio: ' + err.message);
    }
    this.challenge = new Challenge(level);
    this.#place();
    g.drift.reset();
    this.count = COUNTDOWN;
    this.phase = 'count';
    g.hud.clearMessage();
    this.hud.begin(this.challenge);
  }

  /** Vai para uma pista (id do mapa) para andar livre. */
  travel(mapId, name) {
    return this.game.travelTo(mapId, { name });
  }

  #place() {
    const g = this.game, s = g.controller.state, p = g.world.map.startLine, engine = g.controller.engineOn;
    if (p) s.x = p.x, s.z = p.z, s.h = p.h;
    g.controller.resetMotion();
    if (!engine) g.controller.engineOn = true;
    g.controller.gear = Math.max(g.controller.gear, 1);
    g.cameraController.heading = s.h;
    g.skidMarks.clear(), g.smoke.clear();
    this.hold = { x: s.x, z: s.z, h: s.h };
  }

  /** Desiste ou sai: a pista volta a ser livre. */
  stop(message = '') {
    if (this.phase === 'idle') return;
    this.phase = 'idle', this.challenge = null, this.run = null;
    this.hud.end();
    if (message) this.game.hud.message(message, 2.5);
  }

  /** Drift terminado: true se foi de uma tentativa. */
  onBank(points) {
    if (this.phase !== 'run') return false;
    this.challenge.onBank(points);
    return true;
  }

  update(dt) {
    const g = this.game;
    if (this.phase === 'count') {
      const before = Math.ceil(this.count - 0.2), s = g.controller.state;
      this.count -= dt;
      s.x = this.hold.x, s.z = this.hold.z, s.h = this.hold.h, s.vx = s.vz = s.r = s.vf = 0;    // parado na largada; dá para subir o giro
      g.drift.reset();
      const now = Math.ceil(this.count - 0.2);
      if (now !== before || !this.hud.counting) this.hud.countdown(now);
      if (this.count <= 0) this.phase = 'run';
    } else if (this.phase === 'run') {
      if (!g.player.inVehicle) return void this.stop('Desafio encerrado: você saiu do carro');
      const s = g.controller.state, end = this.challenge.update(dt, g.drift, Math.hypot(s.vx, s.vz));
      this.hud.update(this.challenge);
      if (end !== 'run') this.#finish(end === 'won');
    }
  }

  async #finish(won) {
    const g = this.game, c = this.challenge, n = c.level.n, run = this.run;
    this.phase = 'result', this.run = null;
    g.drift.reset(), g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    if (!won) return this.hud.result(c, null);
    if (!this.online) return this.hud.result(c, this.#saveLocal(n, c.stats.points));
    this.hud.result(c, null, { saving: true });
    try {
      const { outcome, profile } = await g.api.trailFinish(c.report(run));
      g.session.set(profile);
      if (this.challenge === c) this.hud.result(c, outcome);
    } catch (err) {
      if (this.challenge === c) this.hud.result(c, null, { error: err.message });
    }
  }

  #saveLocal(n, points) {
    const v = this.saved, first = n === v.level + 1, skin = first ? skinAt(n)?.id : null, record = points > this.best(n);
    if (first) v.level = n;
    if (record) v.best[n] = points;
    if (skin && !v.skins.includes(skin)) v.skins.push(skin);
    this.#write();
    return { first, coins: 0, skin: skin || null, best: this.best(n), record, offline: true };
  }
}
