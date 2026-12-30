import { GymInterior } from './GymInterior.js';
import { GymPerformer } from './GymPerformer.js';
import { gymPath } from './GymPath.js';
import { gymClipSteps } from './GymClips.js';
import { gymMap } from './GymCities.js';
import { EXERCISES } from './GymExercises.js';
import { GYM, STATION, atGymExit, atKiosk, startOf, stationNear } from './GymLayout.js';
import { GymHud } from '../../ui/GymHud.js';
import { GymPanel } from '../../ui/GymPanel.js';
import { PLACE_NAMES } from '../../social/names.js';
import { CameraMode } from '../../core/Camera.js';
import { characterLibrary } from '../../characters/CharacterLibrary.js';
import { LANE } from '../../core/streaming/Errands.js';
import { angleDiff } from '../../utils/MathUtils.js';
import { $ } from '../../utils/Helpers.js';

const PREPARE_DISTANCE = 150;   // m: perto disso o interior é montado em segundo plano
const RELEASE_DISTANCE = 500;   // m: longe disso ele sai da memória
const DOOR_REACH = 2.4;
const FADE_MS = 240;
const VIEW_DELAY = 400;         // ms: os outros são vistos com este atraso (dá tempo de os toques deles chegarem)
const WALK = 1.9, HURRY = 4.2;  // m/s: aproximação de um aparelho perto; caminho até a barra da disputa
const FAR_VEHICLE = Object.freeze({ x: 1e7, z: 1e7, h: 0, vx: 0, vz: 0 });
/** Ajuste da câmera de fora: altura do corpo no aparelho e ângulo de onde se vê melhor o movimento. */
const VIEW = {
  barra: [0.62, 2.45], paralelas: [0.25, 2.3], flexao: [-0.75, 1.75], abdominal: [-0.75, 1.75], supino: [-0.35, 2.2], rosca: [0, 2.6], ombros: [-0.1, 2.5],
  puxada: [0.05, 0.85], agachamento: [0, 0.75], legpress: [-0.4, 2.2], esteira: [0.15, 2.4], bicicleta: [0.1, 2.3],
};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

/**
 * Academias: liga o prédio de cada cidade (map.gym) ao interior, que é um só para todas (GymInterior), e cuida de tudo o que
 * acontece dentro: entrar e sair, treinar nos aparelhos, ver os outros treinando e disputar a barra fixa.
 *
 * Quem conta as repetições é o servidor (GymFloor): aqui o jogador vê a própria série na hora e manda os toques; o resultado
 * que vale é o que volta em `gym_done`. Sem conta, treina igual, sem recordes.
 */
export class GymManager {
  constructor(game) {
    this.game = game;
    this.site = null;              // GymExterior do mapa atual
    this.interior = null;
    this.preparing = null;
    this.active = false;
    this.busy = false;             // tela escura
    this.saved = null;             // onde o jogador estava na rua
    this.epoch = 0;
    this.linked = false;           // o servidor sabe que estou no salão
    this.mine = null;              // meu treino: { station, phase: walk|wait|work, path, performer, begin, online, match, sent }
    this.workouts = new Map();     // id do jogador → { station, begin, inputs, performer } (os outros)
    this.matches = new Map();      // disputas do salão, como o servidor mandou
    this.ranking = null;
    this.hud = new GymHud(game, this);
    this.panel = new GymPanel(game, this);
    this.cameraBody = { x: 0, y: 0, z: 0, h: 0 };
  }

  get scene() { return this.interior?.scene ?? null; }
  get collisionMap() { return this.interior?.map ?? null; }
  get exteriorFocus() { return this.saved; }
  get farVehicle() { return FAR_VEHICLE; }
  get open() { return this.panel.open; }
  get city() { return this.site?.city ?? null; }
  get mapName() { return this.city && gymMap(this.city); }
  get cityName() { return PLACE_NAMES[this.city] || ''; }
  get me() { return this.game.mp.you; }
  /** O jogador está indo para um aparelho ou nele: as teclas de andar não valem. */
  get controlling() { return !!this.mine; }
  /** Nele, com a câmera do exercício. */
  get training() { return this.active && !!this.mine?.performer; }
  /** Disputa em que estou (preparação, contagem ou valendo). */
  get match() {
    for (const m of this.matches.values()) if (m.phase !== 'over' && m.players.some(p => p.id === this.me && !p.left)) return m;
    return null;
  }

  // ------------------------------------------------------------------ mapa e preparo do interior
  setMap(map) {
    this.reset();
    this.site = map?.gym || null;
    if (!this.site) this.#release();
  }

  #manage() {
    const f = this.game.focus;
    if (!this.site || !f) return;
    const d = Math.hypot(f.x - this.site.door.x, f.z - this.site.door.z);
    if (!this.interior && !this.preparing && !this.failed && d < PREPARE_DISTANCE) this.#ensure().catch(err => { this.failed = true; console.error('Academia: não foi possível montar o interior.', err); });
    else if (this.interior && d > RELEASE_DISTANCE) this.#release();
  }

  #ensure() {
    if (this.interior) return Promise.resolve(this.interior);
    this.preparing ||= (async () => {
      const { world, renderer, settings, player } = this.game;
      let interior = null;
      const build = world.errands.run('academia', async p => {
        await characterLibrary.load?.();
        await p.run(gymClipSteps(characterLibrary.bodies.dj || characterLibrary.bodies.male));
        interior = await p.run(GymInterior.steps(renderer.renderer, { quality: settings.graphicsQuality }));
      }, LANE.NOW);
      if (this.busy) world.errands.boost();
      if (!await build || !interior) throw new Error('montagem interrompida');
      const root = player.character.root;
      const jobs = [world.prepareInterior('academia (GPU)', interior.scene), root && world.prepareInterior('academia: jogador', interior.scene, root)];
      if (this.busy) world.errands.boost();
      await Promise.all(jobs);
      return this.interior = interior;
    })().finally(() => { this.preparing = null; });
    return this.preparing;
  }

  #release() {
    if (!this.interior || this.active || this.busy) return;
    this.interior.dispose();
    this.interior = null;
  }

  // ------------------------------------------------------------------ entrar e sair
  get atDoor() {
    const b = this.game.player.body, d = this.site?.door;
    return !!d && Math.hypot(b.x - d.x, b.z - d.z) < DOOR_REACH;
  }

  async enter() {
    if (this.busy || this.active || !this.site || !this.atDoor) return;
    const g = this.game, epoch = this.epoch;
    this.busy = true;
    this.failed = false;
    g.input.releaseAll();
    try {
      const ready = this.#ensure();
      await this.#fade(true);
      g.world.errands.boost();
      const interior = await ready;
      if (epoch !== this.epoch) return;
      const b = g.player.body, fp = g.player.firstPerson, S = GYM.spawn;
      this.saved = { x: b.x, y: b.y ?? 0, z: b.z, h: b.h, yaw: fp.yaw, pitch: fp.pitch, vx: 0, vz: 0 };
      this.active = true;
      Object.assign(b, { x: S.x, z: S.z, y: 0, h: S.h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
      fp.reset(S.h);
      interior.setUnit(this.cityName);
      this.night = undefined;
      g.player.character.standIn(interior.scene, b.x, b.z, b.h, 0);
      g.remote.setGymScene(interior.scene, this.mapName);
      if (g.mp.inRoom) g.remote.setLocalMap(this.mapName);
      g.cameraController.reset(S.h);
      g.cameraController.mode = CameraMode.CHASE;
      this.link();
      this.#board();
      this.loadRanking();
      g.updateHelp();
      g.hud.message(`Academia Ferro & Giz · ${this.cityName}`, 2.5);
    } catch (err) {
      console.error('Academia: não foi possível entrar.', err);
      g.hud.message('Não foi possível entrar na academia', 2.5);
    } finally {
      await nextFrame();
      if (epoch === this.epoch) await this.#fade(false);
      if (epoch === this.epoch) this.busy = false;
    }
  }

  async exit() {
    if (this.busy || !this.active || this.mine) return;
    const g = this.game, epoch = this.epoch;
    this.busy = true;
    g.input.releaseAll();
    try {
      await this.#fade(true);
      if (epoch !== this.epoch) return;
      this.#restoreExterior();
      if (g.mp.inRoom) g.mp.announceMap(g.world.mapId), g.remote.setLocalMap(g.world.mapId);
      g.hud.message(this.site.street || this.cityName, 2);
    } finally {
      await nextFrame();
      if (epoch === this.epoch) await this.#fade(false), this.busy = false;
    }
  }

  /** Sai na hora, sem transição (fim de partida, reiniciar, troca de mapa). */
  reset() {
    this.epoch++;
    this.panel.close();
    if (this.active) this.#restoreExterior();
    this.busy = false;
    const el = $('fade');
    if (el) el.style.transition = el.style.opacity = '';
  }

  #restoreExterior() {
    const g = this.game, s = this.saved, b = g.player.body;
    this.panel.close();
    this.#drop();
    this.unlink(true);
    this.active = false;
    g.remote.setGymScene(null);
    if (s) {
      const h = s.h + Math.PI;                                  // de costas para a porta, olhando para a rua
      Object.assign(b, { x: s.x, y: s.y, z: s.z, h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
      g.player.firstPerson.reset(h);
    }
    if (!g.player.inVehicle) g.player.character.standIn(g.scene, b.x, b.z, b.h, b.y);
    g.cameraController.reset(b.h);
    g.cameraController.mode = g.cameraModeAfter(g.cameraController.mode);   // no Android, a câmera escolhida nas opções
    this.saved = null;
    this.hud.hide();
    g.updateHelp();
  }

  async #fade(dark) {
    const el = $('fade');
    if (!el) return;
    el.classList.remove('on');
    el.style.transition = `opacity ${FADE_MS}ms ease`;
    el.style.opacity = dark ? '1' : '0';
    await wait(FADE_MS + 30);
    if (!dark) el.style.transition = el.style.opacity = '';
  }

  // ------------------------------------------------------------------ servidor
  /** Avisa ao servidor que estou no salão (ao entrar e ao voltar de uma queda de conexão). */
  link() {
    const { mp, matchRoom } = this.game;
    if (!this.active || !mp.connected || (matchRoom && !mp.inRoom)) return;
    if (mp.inRoom) mp.announceMap(this.mapName);
    mp.gym('enter', { city: this.city });
    this.linked = true;
  }

  /** Conexão perdida ou saída do salão: os outros somem dos aparelhos e o que faço passa a valer só para mim. */
  unlink(tell = false) {
    if (tell && this.linked && this.game.mp.connected) this.game.mp.gym('exit');
    this.linked = false;
    for (const id of [...this.workouts.keys()]) this.#clear(id);
    this.matches.clear();
    this.#gymNotice(null);
    if (this.mine) {
      this.mine.online = false;
      if (this.mine.match) this.mine.match = null, this.stop();
    }
  }

  receive(m) {
    if (!this.active) return;
    switch (m.t) {
      case 'gym_room':
        for (const id of [...this.workouts.keys()]) this.#clear(id);
        this.matches.clear();
        for (const w of m.workouts || []) this.#workout(w);
        for (const x of m.matches || []) this.#onMatch(x);
        break;
      case 'gym_ok':
        if (this.mine?.station.id === m.station) this.mine.granted = true;
        break;
      case 'gym_on':
        if (m.id === this.me) { if (this.mine?.match) this.mine.begin = this.#local(m.begin); }
        else this.#workout(m);
        break;
      case 'gym_in': {
        const w = this.workouts.get(m.id);
        if (w) for (const [t, up] of m.k) w.performer ? w.performer.input(t, up) : w.inputs.push([t, up]);
        break;
      }
      case 'gym_sync': {
        const p = this.mine?.performer;
        if (!p?.model) break;
        const last = m.k.length ? m.k[m.k.length - 1][0] : -1;
        p.setInputs([...m.k, ...p.inputs.filter(k => k[0] > last)]);
        break;
      }
      case 'gym_rep': {                                         // o quadro da disputa; o corpo dos outros conta pelo próprio modelo
        for (const x of this.matches.values()) if (x.phase === 'run') for (const p of x.players) if (p.id === m.id) p.reps = m.reps;
        break;
      }
      case 'gym_off':
        if (m.id !== this.me) this.#stopOther(m.id);
        else if (this.mine?.station.id === m.station && this.mine.performer && !this.mine.sent) this.mine.sent = true, this.stop();
        break;
      case 'gym_done': this.hud.done(m); break;
      case 'gym_board': this.loadRanking(600); break;
      case 'gym_invite': this.#onInvite(m); break;
      case 'gym_invite_end': this.#onInviteEnd(m); break;
      case 'gym_match': this.#onMatch(m.match); break;
      case 'gym_match_end':
        this.matches.delete(m.id);
        this.game.social.ui.inviteGone('academia-' + m.id);
        if (m.message && this.mine?.match === m.id) this.toast(m.message);
        if (this.mine?.match === m.id) this.mine.match = null, this.mine.performer ? this.stop() : this.#drop();
        break;
      case 'gym_error':
        this.toast(m.message);
        if (this.mine && !this.mine.performer && !this.mine.match && /^gym_(busy|station|taken|outside|in_match)/.test(m.code)) this.#drop();
        break;
      default: return;
    }
    this.panel.changed();
  }

  toast(text) { if (text) this.game.hud.message(text, 3); }
  /** Hora do servidor → relógio deste jogo (que não dá saltos). */
  #local(serverTime) { return performance.now() + serverTime - this.game.mp.serverNow(); }

  async loadRanking(delay = 0) {
    if (!this.game.session.loggedIn) return void this.#board();
    clearTimeout(this.rankingTimer);
    this.rankingTimer = setTimeout(async () => {
      try {
        const r = await this.game.api.gymRanking(this.city);
        if (!this.active) return;
        this.ranking = r;
        this.#board();
        this.panel.changed();
      } catch { /* sem conexão: fica o placar que estava */ }
    }, delay);
  }

  #board() {
    const rows = list => (list || []).map((e, i) => [i + 1, e.name, e.reps, e.you]), r = this.game.session.loggedIn ? this.ranking : null;
    const empty = this.game.session.loggedIn ? undefined : 'Entre na sua conta para marcar';
    this.interior?.setBoard({ left: { title: 'Recordes do servidor', rows: rows(r?.server), empty }, right: { title: `Melhores de ${this.cityName}`, rows: rows(r?.city), empty } });
  }

  // ------------------------------------------------------------------ os outros
  #workout({ id, station, begin, k }) {
    if (id === this.me) return;
    this.#clear(id);
    this.workouts.set(id, { station, begin, inputs: (k || []).map(x => [...x]), performer: null });
  }

  #clear(id) {
    this.workouts.get(id)?.performer?.release();
    this.workouts.delete(id);
  }

  #stopOther(id) {
    const w = this.workouts.get(id);
    if (!w) return;
    if (!w.performer) return void this.workouts.delete(id);
    w.performer.stop();
    w.leaving = true;
  }

  #updateOthers(dt) {
    const { remote, mp } = this.game, now = mp.serverNow() - VIEW_DELAY;
    for (const [id, w] of this.workouts) {
      const p = remote.players.get(id), c = p?.character;
      if (!c?.ready || p.map !== this.mapName || p.onFoot !== true) {
        if (w.performer && !p) this.#clear(id);
        continue;
      }
      if (!w.performer) {
        const s = STATION[w.station];
        if (!s || now < w.begin - 8000) continue;
        const f = new GymPerformer(this.interior, c, s);
        if (now < w.begin - f.enterMs) continue;
        w.performer = f;
        if (f.model) f.inputs = w.inputs;
      }
      w.performer.update(now - w.begin, dt);
      if (w.performer.done) this.workouts.delete(id);
    }
  }

  // ------------------------------------------------------------------ meu treino
  #free = s => {
    for (const w of this.workouts.values()) if (w.station === s.id) return false;
    for (const m of this.matches.values()) if (m.phase === 'prep' || m.phase === 'run') for (const p of m.players) if (p.station === s.id && !p.left && !p.done) return false;
    return true;
  };

  stationById(id) { return STATION[id]; }
  startOf(station) { return startOf(station); }

  get nearStation() {
    const b = this.game.player.body;
    return this.active && !this.mine ? stationNear(b.x, b.z, this.#free) : null;
  }

  /** Vai para o aparelho (andando) e começa. match: id da disputa, e aí a barra é a que o servidor reservou. */
  start(station, match = null) {
    if (!this.active || this.busy || this.mine) return;
    const g = this.game, b = g.player.body, to = startOf(station);
    this.panel.close();
    g.input.releaseAll();
    const far = Math.hypot(to.x - b.x, to.z - b.z);
    this.mine = {
      station, match, phase: 'walk', to, path: gymPath(b, to), speed: far > 3 ? HURRY : WALK, performer: null, begin: null,
      online: this.linked, granted: !this.linked || !!match, waited: 0, view: { mode: g.cameraController.mode, yaw: g.player.firstPerson.yaw },
    };
    g.cameraController.mode = CameraMode.CHASE;
    if (this.linked && !match) g.mp.gym('start', { station: station.id });
    this.hud.begin(this.mine);
  }

  /** Parar com segurança: termina o movimento, devolve o peso e solta. Antes de subir no aparelho, só desiste. */
  stop() {
    const w = this.mine;
    if (!w) return;
    if (w.performer) return w.performer.stop();
    if (w.match) return this.leaveMatch();
    if (w.online) this.game.mp.gym('stop', { ms: 0, reps: 0 });
    this.#drop();
  }

  /** Solta na hora (saída do prédio, disputa cancelada antes de começar). */
  #drop() {
    const w = this.mine;
    if (!w) return;
    if (w.performer) w.performer.release(), this.#syncBody();
    this.mine = null;
    this.#restoreView(w);
    this.hud.end();
  }

  #restoreView(w) {
    const cam = this.game.cameraController;
    if (w.view.mode === CameraMode.COCKPIT) cam.mode = CameraMode.COCKPIT, this.game.player.firstPerson.reset(this.game.player.body.h);
    this.game.input.releaseAll();
  }

  #updateMine(dt) {
    const w = this.mine, g = this.game, b = g.player.body;
    if (!w) return;
    if (w.phase === 'walk') this.#walk(w, b, dt);
    if (w.phase === 'wait') {
      b.vx = b.vz = b.speed = 0;
      w.waited += dt;
      const enter = GymPerformer.enterMs(w.station);
      if (w.match) {
        if (!w.told) w.told = true, g.mp.gym('ready');
        const start = this.matches.get(w.match)?.startAt;
        if (start) w.begin = this.#local(start);
        if (w.begin && performance.now() >= w.begin - enter) this.#mount(w);
      } else if (w.granted || w.waited > 2.5) {
        if (!w.granted) w.online = false;                       // o servidor não respondeu: treina assim mesmo, sem valer
        w.begin = performance.now() + enter;
        if (w.online) g.mp.gym('go');
        this.#mount(w);
      }
    }
    if (w.phase !== 'work') return;
    const f = w.performer, ms = performance.now() - w.begin;
    if (f.model && f.phase === 'work' && !f.stopping) {
      const up = g.playing && !this.open && !g.gpsMap.open && this.#pulling();
      if (up !== f.wanted) {
        f.wanted = up;
        const t = Math.max(f.model.tick * 10, f.inputs.length ? f.inputs[f.inputs.length - 1][0] : 0, Math.floor(ms / 10) * 10);
        f.input(t, up ? 1 : 0);
        if (w.online) g.mp.gym('in', { k: [[t, up ? 1 : 0]] });
      }
    }
    const reps = f.reps;
    f.update(ms, dt);
    if (f.reps > reps) this.hud.rep(f);
    this.#syncBody();
    this.#frameView(w, dt);
    if (!f.done) return;
    this.mine = null;
    this.#restoreView(w);
    this.hud.end();
    this.#resultsLater();
  }

  #mount(w) {
    const f = w.performer = new GymPerformer(this.interior, this.game.player.character, w.station);
    w.phase = 'work';
    f.wanted = false;
    f.onWorkEnd = () => {
      if (w.sent) return;
      w.sent = true;
      const ms = Math.max(0, Math.round(f.ms));
      if (w.online) this.game.mp.gym('stop', { ms, reps: f.reps });
      else this.hud.done({ ex: f.ex, reps: f.reps, ms, meters: Math.round(f.meters), offline: true });
    };
  }

  #pulling() {
    const i = this.game.input;
    return i.isDown('accel') || i.isDown('hb') || !!i.gamepad && i.padHeld('a') || !!i.wheel?.active && i.wheel.out.throttle > 0.4;
  }

  #walk(w, b, dt) {
    const p = w.path[0];
    if (p) {
      const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), step = w.speed * dt, last = w.path.length === 1;
      if (d <= Math.max(step, last ? 0.01 : 0.12)) {
        if (last) b.x = p.x, b.z = p.z;
        w.path.shift();
      } else {
        const v = last ? Math.min(w.speed, Math.max(0.7, d * 4)) : w.speed;
        b.vx = dx / d * v, b.vz = dz / d * v, b.speed = v;
        b.x += b.vx * dt, b.z += b.vz * dt;
        b.h += angleDiff(Math.atan2(dx, dz), b.h) * Math.min(1, dt * 10);
        this.#frameView(w, dt);
        return;
      }
    }
    if (w.path.length) return;
    b.vx = b.vz = b.speed = 0;
    const off = angleDiff(w.to.h, b.h);
    b.h += Math.sign(off) * Math.min(Math.abs(off), dt * 7);
    if (Math.abs(off) < 0.02) b.h = w.to.h, w.phase = 'wait';
  }

  /** O corpo físico (rede, colisão, câmera) vai com o personagem do exercício. */
  #syncBody() {
    const b = this.game.player.body, c = this.game.player.character, p = c.root.position, moving = c.track ? 0 : c.speed;
    b.x = p.x, b.y = p.y, b.z = p.z, b.h = c.targetYaw;
    b.vx = Math.sin(b.h) * moving, b.vz = Math.cos(b.h) * moving, b.vy = 0, b.speed = moving, b.grounded = true;
    if (!this.mine?.performer || this.mine.performer.done) b.y = 0, b.vx = b.vz = b.speed = 0;
  }

  /** Leva a câmera, sem tranco, para o ângulo de onde o movimento se vê melhor; depois o mouse manda. */
  #frameView(w, dt) {
    let [lift, side] = VIEW[w.station.ex]; if (side < 1 && w.station.x < 0) side = -side;      // de costas para a parede: a câmera fica para o lado do meio do salão
    const b = this.game.player.body, c = this.cameraBody, fp = this.game.player.firstPerson;
    const on = w.performer && w.performer.phase !== 'exit' && !w.performer.done;
    w.lift = (w.lift || 0) + ((on ? lift : 0) - (w.lift || 0)) * Math.min(1, dt * 2.5);
    c.x = b.x, c.z = b.z, c.y = b.y + w.lift, c.h = b.h;
    if ((w.turned = (w.turned || 0) + dt) < 1.4) fp.yaw += angleDiff(w.station.h + side, fp.yaw) * Math.min(1, dt * 4), fp.pitch += (0 - fp.pitch) * Math.min(1, dt * 4);
  }

  // ------------------------------------------------------------------ disputas
  challenge(id) { this.game.mp.gym('challenge', { to: id }); }
  openGroup() { this.game.mp.gym('open'); }
  join(id) { this.game.mp.gym('join', { id }); }
  launch() { this.game.mp.gym('launch'); }
  leaveMatch() {
    this.game.mp.gym('leave');
    if (this.mine?.match) this.mine.match = null, this.mine.sent = true, this.mine.performer ? this.mine.performer.stop() : this.#drop();
  }

  #onInvite(m) {
    if (m.to === this.me) this.#gymNotice({ key: m.id, name: m.fromName, text: 'desafia você na barra fixa', until: m.expiresAt, total: 30000, answer: yes => this.game.mp.gym('answer', { id: m.id, yes }) });
    else if (m.from === this.me) this.sentInvite = m, this.toast(`Desafio enviado a ${m.toName}`);
  }

  #onInviteEnd(m) {
    this.game.social.ui.inviteGone(m.id);
    if (this.sentInvite?.id === m.id) this.sentInvite = null;
    if (m.from !== this.me) return;
    if (m.reason === 'declined') this.toast(`${m.toName} recusou o desafio`);
    else if (m.reason === 'expired') this.toast(`${m.toName} não respondeu ao desafio`);
    else if (m.reason === 'gone') this.toast(`${m.toName} saiu da academia`);
  }

  #gymNotice(n) {
    const ui = this.game.social?.ui;
    if (!ui) return;
    if (n) ui.gymInvite(n);
    else ui.gymInvitesGone();
  }

  #onMatch(m) {
    const before = this.matches.get(m.id), mine = m.players.find(p => p.id === this.me && !p.left);
    this.matches.set(m.id, m);
    if (m.phase === 'lobby') {
      if (!before && !mine && m.host !== this.me && !this.match) {
        const host = m.players.find(p => p.id === m.host);
        this.#gymNotice({ key: 'academia-' + m.id, name: host?.name || 'Alguém', text: 'abriu uma disputa de barra fixa', until: this.game.mp.serverNow() + 20000, total: 20000, answer: yes => yes && this.join(m.id) });
      }
      return;
    }
    this.game.social.ui.inviteGone('academia-' + m.id);
    if (m.phase === 'prep' && mine && this.mine?.match !== m.id) this.#goToBar(m, mine);
    if (m.phase === 'run' && this.mine?.match === m.id && !this.mine.begin) this.mine.begin = this.#local(m.startAt);
    if (m.phase === 'over') {
      if (this.mine?.match === m.id) this.mine.sent = true, this.stop();
      if (before?.phase !== 'over' && m.players.some(p => p.id === this.me)) this.lastMatch = m, this.#resultsLater();
      setTimeout(() => { if (this.matches.get(m.id) === m) this.matches.delete(m.id); }, 8000);
    }
  }

  #goToBar(m, me) {
    this.sentInvite = null;
    if (this.mine) this.mine.sent = true, this.#drop();
    this.start(STATION[me.station], m.id);
  }

  /** O resultado aparece quando eu já soltei a barra. */
  #resultsLater() {
    if (!this.lastMatch || this.mine) return;
    const m = this.lastMatch;
    this.lastMatch = null;
    this.panel.showResult(m);
  }

  // ------------------------------------------------------------------ ações
  /** Ações de dentro (ou ENTRAR, na porta): [id, texto, tecla]. */
  actions() {
    if (this.busy) return [];
    const key = this.game.input.label('acao'), g = this.game;
    if (!this.active) return this.site && !g.player.inVehicle && !g.player.inPassengerSeat && !g.aboard && this.atDoor ? [['academia-entrar', 'ENTRAR NA ACADEMIA', key]] : [];
    const notices = g.gamepadController.active || g.wheelController.active ? g.social.ui.actions() : [];
    if (this.mine) {
      if (this.mine.performer?.stopping || this.mine.performer?.phase === 'exit') return notices;
      return [[this.mine.match && this.mine.phase !== 'work' ? 'academia-desistir' : 'academia-parar', this.mine.match && this.mine.phase !== 'work' ? 'DESISTIR DA DISPUTA' : this.mine.performer ? 'ENCERRAR' : 'CANCELAR', key], ...notices];
    }
    const list = [], b = g.player.body, s = this.nearStation;
    if (atGymExit(b.x, b.z)) list.push(['academia-sair', 'SAIR DA ACADEMIA', key]);
    if (s) list.push(['academia-treinar', EXERCISES[s.ex].verb.toUpperCase(), list.length ? '' : key]);
    if (atKiosk(b.x, b.z)) list.push(['academia-painel', 'PLACAR E DISPUTAS', list.length ? '' : key]);
    const rival = this.rivalNear;
    if (rival) list.push(['academia-desafiar', `DESAFIAR ${rival.name.toUpperCase()} NA BARRA`, list.length ? '' : key]);
    const m = this.match;
    if (m?.phase === 'lobby' && m.host === this.me && m.players.length > 1) list.push(['academia-comecar', 'COMEÇAR A DISPUTA', '']);
    if (m?.phase === 'lobby') list.push(['academia-desistir', 'SAIR DA DISPUTA', '']);
    return [...list, ...notices];
  }

  get rivalNear() {
    if (!this.linked || this.match || this.sentInvite) return null;
    const b = this.game.player.body;
    let best = null, bd = 2.4;
    for (const p of this.game.remote.players.values()) {
      if (p.map !== this.mapName || p.onFoot !== true || this.workouts.has(p.id) || this.busyWith(p.id)) continue;
      const d = Math.hypot(p.foot.x - b.x, p.foot.z - b.z);
      if (d < bd) bd = d, best = p;
    }
    return best;
  }

  busyWith(id) { return [...this.matches.values()].some(m => m.phase !== 'over' && m.players.some(p => p.id === id && !p.left)); }
  /** Quem está nesta academia comigo. */
  get people() { return [...this.game.remote.players.values()].filter(p => p.map === this.mapName); }
  actionsKey() { return this.site ? this.actions().map(a => a[0] + a[1] + a[2]).join() : ''; }

  run(id) {
    if (id === 'academia-entrar') return void this.enter();
    if (!this.active || this.busy) return;
    if (id === 'academia-sair') return void this.exit();
    if (id === 'academia-treinar') { const s = this.nearStation; if (s) this.start(s); return; }
    if (id === 'academia-parar') return this.stop();
    if (id === 'academia-desistir') return this.leaveMatch();
    if (id === 'academia-painel') return this.panel.show();
    if (id === 'academia-desafiar') { const p = this.rivalNear; if (p) this.challenge(p.id); return; }
    if (id === 'academia-comecar') this.launch();
  }

  // ------------------------------------------------------------------ quadro
  update(dt) {
    if (!this.active) return this.#manage();
    const g = this.game, night = !!g.environment.night;
    if (this.night !== night) this.night = night, this.interior.setNight(night);
    if (this.linked && !g.mp.connected) this.unlink(), this.toast('Sem conexão: o treino continua, sem contar para o ranking');
    else if (!this.linked && !g.matchRoom && g.mp.connected && !this.mine) this.link();
    this.#updateMine(dt);
    this.#updateOthers(dt);
    if (!this.mine) this.#collidePeople();
    this.hud.update(dt);
  }

  /** Pessoas não se atravessam: quem anda desvia. */
  #collidePeople() {
    const b = this.game.player.body, s = this.interior.staff?.root.position;
    const push = (x, z, r) => {
      const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz);
      if (d < r && d > 1e-4) b.x = x + dx / d * r, b.z = z + dz / d * r;
    };
    if (s) push(s.x, s.z, 0.6);
    for (const p of this.people) if (p.onFoot) push(p.foot.x, p.foot.z, 0.6);
  }

  beforeRender(camera) { if (this.active) this.interior.beforeRender(camera); }

  constrainCamera(camera) {
    const p = this.game.player, eye = p.firstPerson.getCameraPosition(p.body);
    this.interior.constrainCamera(camera, eye);
  }
}
