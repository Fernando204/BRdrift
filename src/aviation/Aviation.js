import { Vector3 } from 'three';
import { FlightHud } from '../ui/FlightHud.js';
import { AIRPORTS, airportIn } from '../environment/airport/airports.config.js';
import { AircraftLibrary, AircraftView } from './AircraftView.js';
import { AircraftVoice } from './AircraftSound.js';
import { AircraftStudio } from './AircraftStudio.js';
import { AirportShop } from './AirportShop.js';
import { CrashFx } from './CrashFx.js';
import { FlightDeck } from './FlightDeck.js';
import { FlightModel } from './FlightModel.js';
import { FlightWorld } from './FlightWorld.js';
import { HangarYard } from './HangarYard.js';
import { RemoteAircraft } from './RemoteAircraft.js';
import { arrivalPoint, headingTo, destinationFor } from './Routes.js';
import { aircraftConfig } from './aircraft.config.js';

const SEND_EVERY = 1000 / 12, SEND_IDLE = 500;
const SLOW = 1.6;                       // m/s: parado o bastante para descer e guardar
const CEILING = 1500;                   // m acima do aeroporto: o avião para de subir
const WARN_BORDER = 900;                // m antes do fim do espaço aéreo em que o HUD mostra para onde se vai
const WRECK_TIME = 2.6;                 // s vendo a queda antes do resgate
const PREPARE_S = 50;           // s antes do limite do espaço aéreo: a cidade do rumo começa a ser preparada
const CRASH_TEXT = { agua: 'O avião caiu na água', pouso: 'Pouso duro demais: o trem não aguentou', obstaculo: 'O avião bateu', chao: 'O avião bateu no chão' };
const VIEW = { low: 1300, medium: 2000, high: 2400 };       // m: até onde se vê voando alto
const _p = new Vector3(), _d = new Vector3();
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/**
 * Aviação: o avião do jogador (retirar, embarcar, pilotar, descer, guardar), a loja e os hangares do aeroporto, os voos entre
 * cidades e os aviões dos outros. O servidor é o dono do que cada conta tem; aqui fica o voo.
 *
 * Só existe física para o avião que está sendo pilotado, e só existem modelos carregados para o que se vê: este avião, os dos
 * outros por perto e os guardados num hangar aberto.
 */
export class Aviation {
  constructor(game) {
    this.game = game;
    this.library = new AircraftLibrary(game.assets);
    this.data = null;                    // { aircraft, hangars, aircraftOut } da conta
    this.catalog = null;
    this.plane = null;                   // { id, model, color, name, flight, view, look }
    this.active = false;                 // o jogador está a bordo
    this.busy = false;
    this.wreck = null;
    this.wanted = null;                  // destino escolhido (id da cidade) ou null: pelo rumo
    this.prepareAt = 0;                  // ms: quando a próxima cidade pode voltar a ser preparada
    this.state = { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, groundY: 0 };       // para a câmera, os mapas e as sombras
    this.look = { engine: false, throttle: 0, gear: 1, flaps: 0, surfaces: { pitch: 0, roll: 0, yaw: 0 }, spin: [0, 0, 0], compress: [0, 0, 0], steer: 0 };
    this.readings = { kmh: 0, altitude: 0, vs: 0, power: 0, heading: 0, pitch: 0, bank: 0, gear: 'fixo', flaps: 0, target: null, warning: '' };
    this.deck = null;
    this.net = { at: 0, values: new Array(16).fill(0) };
    this.fx = new CrashFx(game.scene);
    this.hud = new FlightHud();
    this.remote = new RemoteAircraft(game, this.library);
    this.yard = new HangarYard(this);
    this.shop = new AirportShop(this);
  }

  get session() { return this.game.session; }
  get airport() { return this.game.world.map?.airport || null; }
  get open() { return this.shop.open || this.yard.panel.open; }
  get speed() { return this.plane?.flight.speed ?? 0; }
  get stopped() { return !!this.plane && this.plane.flight.onGround && this.speed < SLOW; }
  /** Pilotando de verdade (fora a queda e o resgate). */
  get flying() { return this.active && !this.wreck; }

  // ------------------------------------------------------------------ conta
  async refresh() {
    const s = this.session;
    if (!s.loggedIn) return void (this.data = null);
    const [catalog, data] = await Promise.all([this.catalog || this.game.api.aviationCatalog(), this.game.api.aviation()]);
    this.catalog = catalog, this.setData(data);
  }

  setData(data) {
    this.data = data;
    this.yard.onData();
    this.shop.panel.render(), this.yard.panel.render();
  }

  /** Compra: resposta com o saldo novo. */
  bought(r) {
    this.session.setCoins(r.coins);
    this.game.hud.setCoins(r.coins);
    this.setData(r.aviation);
  }

  modelInfo(id) { return this.catalog?.aircraft.find(a => a.id === id) || null; }
  hangarInfo(id) { return this.catalog?.hangars.find(h => h.id === id) || null; }
  hangarLabel(id) { const h = this.hangarInfo(id); return h ? `${h.name} · ${AIRPORTS[h.map].name}` : id; }
  ownsHangar(id) { return !!this.data?.hangars.includes(id); }
  aircraftIn(hangar) { return (this.data?.aircraft || []).filter(a => a.hangar === hangar).sort((a, b) => a.bay - b.bay); }
  get capacity() { return this.catalog?.capacity ?? 3; }

  /** A partida começou: aviões que ficaram fora (queda de conexão, aba fechada) voltam para o hangar. */
  async onMatchStart() {
    if (!this.session.loggedIn) return void (this.data = null);
    try {
      await this.refresh();
      if (this.data.aircraftOut && !this.plane) this.setData(await this.game.api.recoverAircraft());
    } catch { /* sem conexão: os painéis pedem de novo */ }
  }

  setMap(map) {
    this.world = map?.airport ? new FlightWorld(map) : null;
    this.fx.clear();
    this.yard.setMap(map), this.shop.setMap(map), this.remote.onMap();
    if (this.plane && !this.traveling) this.#giveBack();       // foi embora de carro: o avião volta sozinho para o hangar
  }

  /** Fim da partida. */
  reset() {
    if (this.active) this.#step(false, true);
    if (this.plane) this.#giveBack(true);
    this.wreck = null, this.wanted = null;
    this.fx.clear();
    this.remote.clear(), this.yard.reset(), this.shop.reset();
  }

  /** O avião sai de cena e volta para o hangar dele no servidor. */
  #giveBack(keepalive = false) {
    this.#removePlane();
    this.game.api.recoverAircraft(keepalive).then(d => this.setData(d)).catch(() => { if (this.data) this.stale = true; });
  }

  // ------------------------------------------------------------------ retirar e guardar
  /** Motivo para não sair voando agora, ou null. */
  get blocked() {
    const g = this.game;
    if (this.plane) return 'Você já tem um avião fora do hangar';
    if (g.taxi.busy) return 'Termine a corrida de táxi antes de voar';
    if (g.freight.active) return 'Entregue o frete antes de voar';
    if (g.delivery.order) return 'Entregue o pedido antes de voar';
    if (g.race.busy || g.social.match.hold || g.social.match.onTrack || g.mode === 'party') return 'Termine a disputa antes de voar';
    return null;
  }

  /** O pátio diante do hangar está livre? */
  exitClear(hangar, radius) {
    const g = this.game, spot = this.airport.layout.hangarExit(hangar), car = g.garages.stored ? null : g.controller.state;
    if (car && Math.hypot(car.x - spot.x, car.z - spot.z) < radius + 3) return 'Tire o carro da frente do hangar';
    if (this.remote.near(spot.x, spot.z, radius + 7)) return 'Há outro avião na frente do hangar';
    return null;
  }

  async takeOut(aircraftId, hangarId) {
    const g = this.game, own = this.data?.aircraft.find(a => a.id === aircraftId), hangar = this.airport?.layout.hangars.find(h => h.id === hangarId);
    if (!own || !hangar || this.busy) return;
    const cfg = aircraftConfig(own.model), reason = this.blocked || this.exitClear(hangar, cfg.radius);
    if (reason) throw new Error(reason);
    this.busy = true;
    let gltf = null;
    try {
      gltf = await this.library.acquire(own.model);
      const view = new AircraftView(gltf, own.model, { color: own.color });
      try {
        this.setData(await g.api.takeOutAircraft(aircraftId, hangarId));
      } catch (err) {
        view.dispose(), this.library.release(own.model);
        throw err;
      }
      const spot = this.airport.layout.hangarExit(hangar), flight = new FlightModel(cfg);
      this.plane = { id: own.id, model: own.model, color: own.color, name: this.modelInfo(own.model)?.name || cfg.ref, flight, view };
      await g.renderer.compile(view.root, g.cameraController.camera, g.scene);
      flight.place(spot.x, spot.z, spot.h, this.world.height(spot.x, spot.z, this.airport.y + 1));
      flight.step(1 / 60, this.world);
      g.scene.add(view.root);
      this.#sync(0);
      g.mp.airOn(true);
      this.board();
    } finally {
      this.busy = false;
    }
  }

  /** Hangar do jogador diante do qual o avião está parado. */
  get storeSpot() {
    if (!this.stopped || !this.airport) return null;
    const p = this.plane.flight.pos, h = this.airport.layout.hangarAt(p.x, p.z, true);
    if (!h || !this.ownsHangar(h.id)) return null;
    const own = this.data.aircraft.find(a => a.id === this.plane.id);
    return { ...h, full: own?.hangar !== h.id && this.aircraftIn(h.id).length >= this.capacity };
  }

  async store() {
    const spot = this.storeSpot, g = this.game;
    if (!spot || this.busy) return;
    if (spot.full) return g.hud.message('Este hangar está cheio', 2.5);
    this.busy = true;
    try {
      const data = await g.api.storeAircraft(spot.id);
      const L = this.airport.layout, name = this.plane.name;
      if (this.active) this.#step(true);
      this.#removePlane();
      this.setData(data);
      const b = g.player.body, h = L.hangars.find(x => x.id === spot.id), p = L.toWorld(h.u + 9, -40);       // a pé, ao lado da porta
      if (Math.hypot(b.x - p.x, b.z - p.z) > 25) this.#stand(p.x, p.z, L.heading(-0.3, -1));
      g.hud.message(`${name} guardado no ${this.hangarInfo(spot.id)?.name || 'hangar'}`, 3);
    } catch (err) {
      g.hud.message(err.message, 3);
    } finally {
      this.busy = false;
    }
  }

  #removePlane() {
    const p = this.plane;
    if (!p) return;
    this.plane = null;
    p.view.dispose();
    this.library.release(p.model);
    this.#silence();
    this.game.mp.airOn(false);
  }

  // ------------------------------------------------------------------ embarcar e descer
  get canBoard() {
    const g = this.game, p = this.plane;
    if (!p || this.active || this.busy || g.player.inVehicle || g.player.inPassengerSeat || g.boating.active) return false;
    const b = g.player.body, at = p.flight.pos;
    p.view.point('Porta', _p);
    return Math.hypot(b.x - _p.x, b.z - _p.z) < 3.4 || Math.hypot(b.x - at.x, b.z - at.z) < aircraftConfig(p.model).radius * 0.55;
  }

  board() {
    const g = this.game, p = this.plane;
    if (!p || this.active) return;
    this.active = true;
    this.wreck = null;
    this.savedZoom = g.cameraController.zoom, this.savedMode = g.cameraController.mode;
    g.player.firstPerson.setEnabled(false);
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    g.vehicleCustomization.close();
    g.player.character.sitIn(p.view.seat, 'driver');
    g.cameraController.mode = 0;
    g.cameraController.zoom = 1;
    g.cameraController.flight.set = false;
    g.cameraController.reset(p.flight.heading);
    this.deck = new FlightDeck(), p.view.setScreen(this.deck.texture);
    this.voice = new AircraftVoice(g.audio, p.flight.config, { cabin: true });
    this.look.engine = true;
    this.far = g.settings.renderDistance, this.farSet = 0, this.agl = 0;
    this.hud.show(p.name);
    g.updateHelp();
    g.hud.message(this.#hint(), 5);
  }

  #hint() {
    const g = this.game, k = a => g.input.label(a);
    if (document.body.classList.contains('touch')) return 'Segure POT + até o fim, siga a pista e puxe o nariz para decolar';
    if (g.gamepadController.active) return 'RT aumenta a potência · LS puxa o nariz · LB/RB leme';
    if (g.wheelController.active) return 'Pedal: potência · borboletas: nariz · volante: rolagem e bequilha';
    return `${k('vooPotMais')} potência · ${k('vooSobe')} nariz para cima · ${k('vooLemeE')}/${k('vooLemeD')} leme e bequilha`;
  }

  leave() {
    if (!this.flying) return false;
    if (!this.stopped) return this.game.hud.message('Pare o avião no chão para descer', 2), false;
    this.#step(true);
    return true;
  }

  /** Tira o jogador do avião (spot: ao lado da porta). */
  #step(beside, silent = false) {
    const g = this.game, p = this.plane;
    if (!this.active) return;
    this.active = false;
    this.look.engine = false;
    this.#silence();
    this.deck?.dispose(), this.deck = null;
    this.hud.hide();
    this.#view(0, true);
    g.cameraController.zoom = this.savedZoom ?? 1, g.cameraController.mode = g.cameraModeAfter(this.savedMode ?? 1);
    if (p) {
      p.view.point('Porta', _p);
      p.flight.controls.throttle = 0;
      if (beside) this.#stand(_p.x, _p.z, p.flight.heading + Math.PI / 2);
    }
    if (silent) this.#stand(g.controller.state.x + 2, g.controller.state.z, 0);
    g.updateHelp();
  }

  #stand(x, z, h) {
    const g = this.game, b = g.player.body;
    b.x = x, b.z = z, b.h = h, b.vx = b.vz = b.vy = 0, b.speed = 0, b.grounded = true;
    b.y = g.world.map.surfaceHeight?.(x, z, this.airport ? this.airport.y + 1 : undefined) ?? 0;
    g.player.character.standIn(g.scene, x, z, h, b.y);
    g.player.firstPerson.reset(h);
    g.player.firstPerson.setEnabled(true);
    g.cameraController.reset(h);
    g.boundary.reset();
  }

  #silence() { this.voice?.dispose(), this.voice = null; }

  // ------------------------------------------------------------------ comandos
  toggleGear() {
    const p = this.plane;
    if (!this.flying || !p.flight.config.gear.retract) return;
    if (p.flight.onGround) return void this.game.hud.message('Trem travado no chão', 1.5);
    p.flight.controls.gear = !p.flight.controls.gear;
    this.voice?.once('gear');
  }

  /** Próximo destino da carta: automático (pelo rumo) ou uma cidade. */
  nextDestination(step = 1) {
    if (!this.flying) return;
    const here = this.game.world.mapId, list = [null, ...Object.keys(AIRPORTS).filter(id => id !== here)];
    this.wanted = list[(list.indexOf(this.wanted) + step + list.length) % list.length];
    this.game.hud.message(this.wanted ? `Destino: ${this.game.mapName(this.wanted)} · voe até o fim do espaço aéreo` : 'Destino automático: a cidade para onde o nariz aponta', 3);
  }

  #controls(dt) {
    const { input } = this.game, f = this.plane.flight, c = f.controls, held = a => input.held(a) ? 1 : 0;
    const pad = input.gamepad, w = input.wheel.active ? input.wheel : null, ground = f.onGround;
    let pitch = held('vooSobe') - held('vooDesce') + input.axis('leftY'), roll = held('vooDir') - held('vooEsq') + input.axis('leftX');
    let yaw = held('vooLemeD') - held('vooLemeE') + (input.padHeld('rb') ? 1 : 0) - (input.padHeld('lb') ? 1 : 0);
    let lever = held('vooPotMais') - held('vooPotMenos') + (pad ? input.trigger('rt') - input.trigger('lt') : 0);
    let brake = held('vooFreio') || (c.throttle < 0.01 && (held('vooPotMenos') || (pad && input.trigger('lt') > 0.2 ? input.trigger('lt') : 0))) || (pad && input.padHeld('a') ? 1 : 0);
    if (w) {
      roll += w.out.steer * 1.5;
      pitch += (w.held('shiftUp') ? 1 : 0) - (w.held('shiftDown') ? 1 : 0);
      if (input.source === 'wheel') {
        if (w.out.throttle > 0.02 || this.pedal) this.pedal = w.out.throttle > 0.02, c.throttle += (w.out.throttle - c.throttle) * Math.min(1, dt * 5);
        if (ground) brake = Math.max(brake, w.out.brake, w.out.handbrake || 0);
        else lever -= w.out.brake;
      }
    }
    c.pitch = clamp(pitch, -1, 1), c.roll = clamp(roll, -1, 1);
    c.throttle = clamp(c.throttle + clamp(lever, -1, 1) * dt * 0.62, 0, 1);
    c.brake = clamp(+brake, 0, 1);
    c.yaw = clamp(yaw + (ground ? c.roll : 0), -1, 1);         // no chão a rolagem também vira a bequilha
  }

  // ------------------------------------------------------------------ por quadro
  /** O que existe no aeroporto e no céu além do avião do jogador (também com um painel aberto). */
  updateScene(dt) {
    const camera = this.game.cameraController.camera;
    this.yard.update(), this.yard.updateLod(camera);
    this.shop.update(dt), this.remote.update(dt, performance.now()), this.fx.update(dt);
  }

  /** O voo do jogador: comandos, física, câmera, painel, som e rede. */
  update(dt) {
    const g = this.game, now = performance.now(), p = this.plane;
    if (!p) return;
    if (this.wreck) return this.#wreck(dt);
    const f = p.flight;
    if (this.active) {
      const wasGround = f.onGround;
      this.#controls(dt);
      f.touch = null;
      f.step(dt, this.world);
      const top = this.airport.y + CEILING;
      if (f.pos.y > top && f.vel.y > 0) f.vel.y *= Math.exp(-dt * Math.min(3, (f.pos.y - top) / 40));
      if (f.crashed) return this.#crash(f.crashed);
      if (f.touch && !wasGround) this.#touchdown(f.touch);
      this.#border();
      if (!this.plane) return;
    }
    this.#sync(dt);
    if (this.active) {
      this.#read(now);
      this.#view(dt);
      this.voice?.update({ rpm: p.view.rpm, throttle: f.throttle, speed: f.speed, distance: 0, inside: g.cameraController.mode === 1, stall: f.stalled });
    }
    this.#send(now);
  }

  #touchdown(t) {
    this.voice?.once('touch', 0.4 + t.sink / 4);
    const text = t.sink < 1 ? 'Pouso manteiga!' : t.sink < 2.2 ? 'Bom pouso' : 'Pouso firme';
    if (t.time > 6) this.game.hud.message(text, 2);
    this.game.gamepadController.vibrate(Math.min(1, t.sink / 4), 0.3, 160);
  }

  /** Leva a física para o modelo, o personagem e quem segue o avião (câmera, mapas, sombras). */
  #sync(dt) {
    const { flight: f, view } = this.plane, l = this.look, s = this.state, g = this.game;
    view.place(f.origin(_p), f.q);
    l.throttle = f.throttle, l.gear = f.gear, l.flaps = f.flaps, l.surfaces = f.surfaces;
    f.wheels.forEach((w, i) => { l.spin[i] = w.spin, l.compress[i] = w.compress; });
    l.steer = f.onGround ? f.surfaces.yaw * f.config.gear.steer / (1 + (f.speed / 11) ** 2) : 0;
    view.apply(l, dt);
    if (this.active) view.forced = g.cameraController.mode === 1 ? 0 : null;
    else view.forced = null;
    view.updateLod(g.cameraController.camera);
    s.x = f.pos.x, s.y = f.pos.y, s.z = f.pos.z, s.h = f.heading, s.vx = f.vel.x, s.vz = f.vel.z, s.groundY = f.pos.y;
    if (!this.active) return;
    const b = g.player.body;
    b.x = f.pos.x, b.y = f.pos.y, b.z = f.pos.z, b.h = s.h, b.vx = s.vx, b.vz = s.vz, b.grounded = true;
  }

  #read(now) {
    const f = this.plane.flight, r = this.readings, cfg = f.config, A = this.airport;
    const floor = this.world.height(f.pos.x, f.pos.z, f.pos.y), agl = f.pos.y - floor - cfg.cg[1];
    this.agl = agl;
    r.kmh = Math.round(f.speed * 3.6), r.altitude = Math.max(0, Math.round(agl < 60 ? agl : f.pos.y - A.y - cfg.cg[1])), r.vs = f.vel.y;
    r.power = f.controls.throttle, r.pitch = f.pitch, r.bank = f.bank, r.flaps = f.flaps;
    r.heading = ((Math.round(180 - f.heading * 180 / Math.PI) % 360) + 360) % 360;
    r.gear = !cfg.gear.retract ? 'fixo' : f.gear > 0.98 ? 'baixo' : f.gear < 0.02 ? 'recolhido' : 'movendo';
    const slow = !f.onGround && f.speed < cfg.speeds.stall * 1.12;
    r.warning = f.stalled || slow ? 'ESTOL: BAIXE O NARIZ' : f.vel.y < -14 && agl < -f.vel.y * 7 ? 'PUXE!'
      : r.gear === 'recolhido' && agl < 90 && f.vel.y < -1 && f.speed < cfg.speeds.cruise * 0.75 ? 'BAIXE O TREM' : f.pos.y > A.y + CEILING ? 'TETO DE VOO' : '';
    // rota: a cabeceira mais perto ou, chegando ao fim do espaço aéreo (ou com destino escolhido), a próxima cidade
    const out = Math.hypot(f.pos.x, f.pos.z), left = A.site.airspace - out, dest = this.wanted || (left < WARN_BORDER ? destinationFor(this.game.world.mapId, f.heading) : null);
    const t = r.target ||= { text: '', bearing: 0 };
    if (dest) {
      t.text = `${this.game.mapName(dest)} em ${(Math.max(0, left) / 1000).toFixed(1).replace('.', ',')} km`;
      t.bearing = this.wanted ? headingTo(this.game.world.mapId, dest) : f.heading;
    } else {
      const d = Math.hypot(A.site.x - f.pos.x, A.site.z - f.pos.z);
      t.text = `${A.site.code} ${d < 950 ? Math.round(d / 50) * 50 + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km'}`;
      t.bearing = Math.atan2(A.site.x - f.pos.x, A.site.z - f.pos.z);
    }
    t.bearing = f.heading - t.bearing;                       // à direita do nariz: positivo
    this.hud.update(r, now);
    if (this.game.cameraController.mode === 1) this.deck?.draw(r, now);
  }

  /** Quanto se vê: cresce com a altura (de cima a cidade inteira aparece, com menos detalhe) e volta ao normal no chão. */
  #view(dt, restore = false) {
    const g = this.game, base = g.settings.renderDistance, top = Math.max(base, VIEW[g.settings.graphicsQuality] || VIEW.medium);
    const want = restore ? base : base + (top - base) * clamp((this.agl - 25) / 260, 0, 1);
    this.far = restore ? base : this.far + (want - this.far) * Math.min(1, dt * 1.2);
    const wall = g.world.map?.forest?.wall;
    if (wall) wall.visible = restore || this.agl < 18;
    g.world.map?.terrainMesh?.setRim(!restore && this.agl > 18);
    if (!restore && Math.abs(this.far - (this.farSet || base)) < 40) return;
    this.farSet = restore ? 0 : this.far;
    g.setViewDistance(this.far);
  }

  // ------------------------------------------------------------------ queda e resgate
  #crash({ reason, speed }) {
    const g = this.game, f = this.plane.flight;
    this.wreck = { t: WRECK_TIME };
    this.voice?.once(reason === 'agua' ? 'splash' : 'crash', 0.5 + speed / 60), this.look.engine = false;
    this.fx.burst(f.pos, reason === 'agua', clamp(speed / 30, 0.6, 1.6));
    g.gamepadController.vibrate(1, 1, 500);
    this.hud.el.aviso.hidden = true;
    this.#sync(0);
    this.plane.view.root.visible = reason === 'agua' ? false : speed < 14;
    this.voice?.update({ rpm: 0, throttle: 0, speed: 0, distance: 0, inside: false, stall: false });
    this.hud.hide();
    g.hud.message(CRASH_TEXT[reason] + '. O resgate já vem.', 4);
  }

  #wreck(dt) {
    if ((this.wreck.t -= dt) > 0) return void this.#send(performance.now());
    this.rescue('Você foi resgatado. O avião voltou para o hangar, sem custo.');
  }

  /** Volta ao aeroporto da cidade; o avião vai para o hangar dele. */
  rescue(text) {
    const g = this.game, L = this.airport.layout, home = L.hangars[0], p = L.toWorld(home.u + 9, -38);
    this.wreck = null;
    this.#step(false);
    this.#giveBack();
    this.#stand(p.x, p.z, L.heading(-0.3, -1));
    g.flashScreen();
    g.hud.message(text, 5);
  }

  // ------------------------------------------------------------------ voo entre cidades
  #border() {
    const f = this.plane.flight, A = this.airport, r = Math.hypot(f.pos.x, f.pos.z), g = this.game;
    if (this.traveling) return;
    const outward = (f.vel.x * f.pos.x + f.vel.z * f.pos.z) / (r || 1);
    if (outward <= 0) return;
    if (r < A.site.airspace) {
      const now = performance.now();
      if ((A.site.airspace - r) / outward > PREPARE_S || now < this.prepareAt || g.reconnector.active) return;
      this.prepareAt = now + 4000;                            // (a curva muda o destino: não troca a cada quadro)
      return void g.streamer.prepare(this.wanted || destinationFor(g.world.mapId, f.heading), null, true);
    }
    if (g.reconnector.active) {                               // sem conexão o outro mapa não carregaria: meia-volta
      f.launch(f.pos.x * 0.96, f.pos.y, f.pos.z * 0.96, Math.atan2(-f.pos.x, -f.pos.z), Math.max(f.speed, f.config.speeds.cruise * 0.8), 0);
      g.flashScreen(), g.hud.message('Sem conexão: os voos entre cidades voltam com a internet', 3);
      return;
    }
    const to = this.wanted || destinationFor(g.world.mapId, f.heading);
    this.travel(to);
  }

  /** Troca de cidade em voo: tela de viagem, outro mapa e o avião já na aproximação do aeroporto de lá. */
  async travel(to) {
    const g = this.game, f = this.plane.flight, from = g.world.mapId;
    if (this.traveling || !airportIn(to)) return;
    const keep = { speed: clamp(f.speed, f.config.speeds.stall * 1.5, f.config.speeds.cruise), agl: f.pos.y - this.airport.y, throttle: f.controls.throttle, gear: f.controls.gear };
    this.traveling = true;
    this.wanted = null;
    this.game.input.releaseAll();
    this.voice?.update({ rpm: 0.4, throttle: 0.2, speed: f.speed * 0.5, distance: 90, inside: true, stall: false });
    let ok = false;
    try {
      ok = await g.flyTo(to);
      const A = this.airport, at = arrivalPoint(A.layout, from);
      f.launch(at.x, A.y + at.height, at.z, at.h, Math.min(keep.speed, f.config.speeds.stall * 1.7), 0);
      f.controls.throttle = f.throttle = 0.4;
      if (f.config.gear.retract) f.controls.gear = keep.gear && keep.speed < f.config.gear.limit;
      this.agl = f.pos.y - A.y;
      g.cameraController.flight.set = false;
      this.far = g.settings.renderDistance, this.farSet = 0;
      this.#sync(0);
      this.#view(10);
      const spot = A.layout.carSpot;
      if (ok) g.parkCarAt(spot);
    } finally {
      this.traveling = false;
      g.endTravel(ok ? `${this.airport.site.name}: pista ${this.airport.layout.thresholds.map(t => t.number).join('/')} à frente` : 'Não foi possível chegar à outra cidade');
    }
  }

  // ------------------------------------------------------------------ rede
  #send(now) {
    const g = this.game, f = this.plane?.flight;
    if (!f || !g.mp.inRoom || g.traveling) return;
    const idle = !this.active;
    if (now - this.net.at < (idle ? SEND_IDLE : SEND_EVERY)) return;
    this.net.at = now;
    const v = this.net.values, s = f.surfaces;
    f.origin(_p);
    v[0] = _p.x, v[1] = _p.y, v[2] = _p.z, v[3] = f.q.x, v[4] = f.q.y, v[5] = f.q.z, v[6] = f.q.w;
    v[7] = f.vel.x, v[8] = f.vel.y, v[9] = f.vel.z, v[10] = f.throttle, v[11] = f.gear, v[12] = s.pitch, v[13] = s.roll, v[14] = s.yaw;
    v[15] = (f.onGround ? 1 : 0) | (this.active && !this.wreck ? 2 : 0) | (f.stalled ? 4 : 0);
    g.mp.sendAirState(v);
  }

  /** Voltou para a sala: o avião que continua fora aparece de novo para os outros. */
  onRoom(players) {
    this.remote.clear();
    for (const p of players) if (p.air) this.remote.setLook(p.id, p.air), p.airState && this.remote.push(p.id, p.airState);
    if (this.plane) this.game.mp.airOn(true);
  }

  // ------------------------------------------------------------------ ações na tela
  actions() {
    const g = this.game, key = g.input.label('acao');
    if (this.active) {
      if (this.wreck || this.traveling || this.busy) return [];
      if (!this.stopped) return [];
      const out = [], spot = this.storeSpot;
      if (spot) out.push(spot.full ? ['', `${this.hangarInfo(spot.id)?.name}: cheio`, ''] : ['aviao-guardar', `GUARDAR NO ${(this.hangarInfo(spot.id)?.name || 'HANGAR').toUpperCase()}`, key]);
      out.push(['aviao-sair', 'DESEMBARCAR', spot && !spot.full ? '' : key]);
      if (!this.airport.layout.contains(this.state.x, this.state.z)) out.push(['aviao-resgate', 'Chamar o resgate', '']);
      return out;
    }
    const list = [];
    if (this.canBoard) list.push(['aviao-embarcar', 'EMBARCAR NO AVIÃO', key]);
    if (g.player.inVehicle || g.player.inPassengerSeat) return list;
    const shop = this.shop.action(), yard = this.yard.action();
    if (shop) list.push(shop);
    if (yard) list.push(yard);
    return list;
  }

  actionsKey() { return this.game.world.map?.airport ? this.actions().map(a => a[0] + a[1]).join() : ''; }

  run(id) {
    if (id === 'aviao-embarcar') { if (this.canBoard) this.board(); }
    else if (id === 'aviao-sair') this.leave();
    else if (id === 'aviao-guardar') this.store();
    else if (id === 'aviao-resgate') { if (this.stopped) this.rescue('O resgate levou você ao aeroporto. O avião está no hangar.'); }
    else if (id === 'aviao-loja') this.shop.show();
    else if (id === 'aviao-hangar') this.yard.open();
    else if (id === 'aviao-trem') this.toggleGear();
    else if (id === 'aviao-destino') this.nextDestination();
  }

  /** Foto do modelo para os painéis (tools/gerar_fotos_avioes.mjs). */
  async photo(id, color) {
    const studio = new AircraftStudio(this.game.scene.environment, this.library);
    try { return await studio.photo(this.game.renderer.renderer, id, color); } finally { studio.dispose(); }
  }

  closePanels() { this.shop.panel.close(), this.yard.panel.close(); }

  /** A posição que a conta guarda enquanto se voa: o pátio, diante do primeiro hangar. */
  get groundSpot() {
    const L = this.airport.layout, p = L.toWorld(L.hangars[0].u + 9, -38);
    return { x: p.x, z: p.z, h: L.heading(-0.3, -1) };
  }

  /** O personagem de volta ao banco do piloto (o jogo o pôs de pé ao trocar de carro no menu). */
  reseat() { this.game.player.character.sitIn(this.plane.view.seat, 'driver'); }

  /** Carros e pessoas não atravessam aviões parados: três círculos ao longo da fuselagem. */
  collide(body, r) {
    if (!this.airport) return;
    const push = (pos, q, cfg) => {
      if (Math.hypot(body.x - pos.x, body.z - pos.z) > cfg.length) return;
      _d.set(0, 0, 1).applyQuaternion(q);
      for (const k of [-0.3, 0, 0.3]) {
        let dx = body.x - pos.x - _d.x * k * cfg.length, dz = body.z - pos.z - _d.z * k * cfg.length;
        const d = Math.hypot(dx, dz), min = r + cfg.length * 0.085 + 0.2;
        if (d >= min || d < 1e-4) continue;
        dx /= d, dz /= d;
        body.x += dx * (min - d), body.z += dz * (min - d);
        const vn = body.vx * dx + body.vz * dz;
        if (vn < 0) body.vx -= vn * dx * 1.2, body.vz -= vn * dz * 1.2;
      }
    };
    const p = this.plane;
    if (p && !this.active) push(p.flight.pos, p.flight.q, p.flight.config);
    this.remote.forEachGrounded(push);
    this.yard.forEachParked(push);
  }

  /** O que a câmera precisa saber (Camera.js). */
  get cameraContext() {
    const p = this.plane, c = this.camera ||= { pos: new Vector3(), eye: new Vector3() };
    c.pos.copy(p.flight.pos), c.q = p.flight.q, c.speed = p.flight.speed, c.top = p.flight.config.speeds.max;
    c.distance = p.flight.config.camera.distance, c.height = p.flight.config.camera.height;
    if (this.game.cameraController.mode === 1) p.view.point('Olho', c.eye);
    return c;
  }
}
