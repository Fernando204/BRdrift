import { CameraMode } from '../../core/Camera.js';
import { $ } from '../../utils/Helpers.js';
import { isMotorcycle, vehicleConfig } from '../../vehicles/registry.js';
import { LANE } from '../../core/streaming/Errands.js';
import { DisplayCars } from '../DisplayCars.js';
import { GaragePanel, carName } from '../../ui/GaragePanel.js';
import { TransportPanel } from '../../ui/TransportPanel.js';
import {
  CAR_EXIT, WALK_EXIT, STORE_SPOT, INTERIOR_BAYS, INTERIOR_MOTO_BAYS, motoBaySide, INTERIOR_SPAWN, GARAGE_FLOOR_Y,
  inCarZone, inFootZone, insideGarageBuilding, atInteriorExit, atTransportBoard, bayPoint,
} from './GarageLayout.js';

const MAX_SPEED = 3;           // m/s: de carro, o botão só aparece devagar
const SEAT_RANGE = 1.6;        // m da porta do motorista de um carro parado: aparece ENTRAR NO carro
const PREPARE_DISTANCE = 140;  // m: perto disso o interior é montado (num momento ocioso)
const CARS_DISTANCE = 320;     // m: longe disso os carros das vagas saem da memória
const RELEASE_DISTANCE = 700;  // m: longe disso o interior sai da memória
const FADE_MS = 280;
const STARTER_MS = 900;        // a partida antes de a tela escurecer
const DOOR_CLOSE_MS = 4500;    // depois que o carro sai, o portão fecha
const MAP_NAMES = { salto: 'Salto de Pirapora', praia: 'Enseada do Sol', aurora: 'Monte Aurora', itavera: 'Itaverá' };
/** Carro "longe de tudo": dentro do galpão (ou com o carro guardado) o jogador a pé não esbarra nele. */
const FAR_VEHICLE = Object.freeze({ x: 1e7, z: 1e7, h: 0, vx: 0, vz: 0 });

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Dois quadros desenhados (a cena nova já aparece) ou, com a aba escondida (sem quadros), no máximo 250 ms. */
const nextFrame = () => Promise.race([
  new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  new Promise(resolve => setTimeout(resolve, 250)),
]);
const idle = () => new Promise(resolve => (window.requestIdleCallback ? requestIdleCallback(() => resolve(), { timeout: 400 }) : setTimeout(resolve, 30)));

/**
 * Garagens no jogo. Por fora são galpões (GarageExterior); chegando perto, o botão do pátio leva ao interior
 * (GarageInterior, um cenário próprio, como o prédio do protagonista), onde ficam os carros daquela garagem
 * estacionados lado a lado, cada um na vaga dele (a vaga vem do servidor), e as motos nas vagas delas. São 4 vagas de carro e
 * 4 de moto, que não se misturam. O painel VAGAS (GaragePanel) mostra as oito e também retira e guarda.
 *
 *   a pé (junto à fachada)  ──ENTRAR NA GARAGEM──▶ interior, logo depois da porta
 *   de carro (no pátio)     ──ENTRAR COM O CARRO──▶ o carro fica guardado aqui e o jogador desce ao lado dele
 *                                                    (só se couber: garagem cheia, só a pé)
 *   interior: SAIR A PÉ (porta) ──▶ pátio, a pé (o carro guardado continua guardado: o jogador fica sem carro)
 *   interior: TRANSPORTAR CARROS (quadro) ──▶ TransportPanel: leva carros para outra garagem sem dirigir (também no pátio)
 *   interior: ENTRAR NO carro, DAR PARTIDA ──▶ pátio, ao volante desse carro, com o motor ligado
 *
 * Com o carro guardado, o carro do jogador não está no mundo: fica escondido dentro do galpão (sólido), sem
 * física, e os outros jogadores não o veem (bit NO_CAR do estado). Quem manda é o servidor: guardar
 * (store) e sair com um carro (select). O carro em uso conta na garagem onde foi guardado por último.
 */
export class GarageManager {
  constructor(game) {
    this.game = game;
    this.exterior = null;          // GarageExterior do mapa atual
    this.interior = null;          // GarageInterior (montado sob demanda, o mesmo para todas as garagens)
    this.display = new DisplayCars(game, () => this.interior?.scene, v => this.#prepareCar(v));
    this.panel = new GaragePanel(game, this);
    this.transport = new TransportPanel(game, this);
    this.place = 'street';         // 'street' | 'inside'
    this.site = null;              // garagem em que o jogador está (dentro)
    this.seat = null;              // { car, vehicle, bay }: sentado num carro do interior
    this.stored = null;            // id da garagem onde está guardado o carro do jogador (ele está sem carro)
    this.busy = false;
    this.preparing = null;
    this.stockAt = 0;
    this.failed = false;
    this.savedCameraMode = null;
    this.epoch = 0;
    this.doorTimers = new Map();
  }

  get session() { return this.game.session; }
  get open() { return this.panel.open || this.transport.open; }
  get active() { return this.place === 'inside'; }
  get seated() { return !!this.seat; }
  get scene() { return this.interior?.scene ?? null; }
  get collisionMap() { return this.interior?.map ?? null; }
  get farVehicle() { return FAR_VEHICLE; }
  /** Onde o jogador "está" no mundo enquanto está dentro: diante da porta de pedestre (minimapa, GPS, rede). */
  get exteriorFocus() {
    if (!this.site) return this.game.player.body;
    const p = this.site.frame.toWorld(WALK_EXIT.u, WALK_EXIT.v);
    return { x: p.x, z: p.z, h: this.site.frame.heading(0, 1), y: GARAGE_FLOOR_Y };
  }

  setMap(map) {
    this.reset();
    this.exterior = map?.garages || null;
    if (!this.exterior) this.#release();
  }

  /**
   * Fim de partida, reinício, troca de mapa: sai do interior na hora (a pé, diante da porta) e o carro guardado
   * volta ao mundo (o jogo põe o carro onde a partida mandar).
   */
  reset() {
    this.epoch++;
    this.closePanels();
    if (this.active) this.#leave();
    this.display.clear();
    this.busy = false;
    this.#unstore();
    for (const t of this.doorTimers.values()) clearTimeout(t);
    this.doorTimers.clear();
    const el = $('fade');
    if (el) el.style.transition = el.style.opacity = '';
  }

  closePanels() {
    this.panel.close();
    this.transport.close();
  }

  /**
   * O transporte levou estes carros (o perfil já é o novo). O carro guardado do jogador passa a estar na garagem
   * nova, e dentro do galpão os carros das vagas mudam na hora.
   */
  carsMoved(ids) {
    const active = this.session.selected;
    if (this.stored && active && ids.includes(active.id)) this.stored = active.garage;
    if (this.active) this.#showCars();
  }

  /**
   * Voltou numa sala online com o carro guardado (a posição salva do carro fica dentro de um galpão): continua
   * guardado e o jogador, a pé.
   */
  restoreStored() {
    const st = this.game.controller?.state, s = st && this.exterior?.sites.find(x => insideGarageBuilding(x.site, st.x, st.z));
    if (!s) return false;
    this.stored = this.session.selected?.garage || s.site.id;   // o transporte pode ter levado o carro para outra garagem
    if (this.game.vehicle) this.game.vehicle.root.visible = false;
    return true;
  }

  /** O carro em uso cabe nesta garagem? (o que já conta aqui tem a vaga dele) */
  roomFor(id) {
    const s = this.session, active = s.selected;
    const moto = active?.kind === 'moto';
    return active?.garage === id || s.storedIn(id, moto).length < s.capacityFor(moto);
  }

  /** Carros (ou motos) da garagem pela vaga de cada um (índice = vaga; vazia = undefined). */
  bayCars(id, moto = false) {
    const bays = new Array(this.session.capacityFor(moto)), cars = this.session.storedIn(id, moto);
    for (const car of cars) if (Number.isInteger(car.bay) && car.bay >= 0 && car.bay < bays.length && !bays[car.bay]) bays[car.bay] = car;
    for (const car of cars) {
      if (bays.includes(car)) continue;
      const free = bays.findIndex(b => !b);
      if (free >= 0) bays[free] = car;
    }
    return bays;
  }

  // ------------------------------------------------------------------ botões
  /** Botões de agora: no pátio (um), dentro (sair, entrar num carro) ou sentado (partida, levantar). */
  actions() {
    const g = this.game, key = g.input.label('acao');
    if (this.busy) return [];
    if (this.active) {
      if (this.seat) return [['partida', 'DAR PARTIDA', g.input.label('partida')], ['garagem-levantar', this.seat.bike ? 'DESCER DA MOTO' : 'SAIR DO CARRO', key]];
      const list = [], b = g.player.body, near = this.#nearestCar(b.x, b.z);
      if (near) list.push(['garagem-sentar', (near.bike ? 'SUBIR: ' : 'ENTRAR: ') + carName(this.session, near.car.carId).toUpperCase(), key]);
      if (atTransportBoard(b.x, b.z)) list.push(['garagem-transporte', 'TRANSPORTAR VEÍCULOS', key]);
      if (atInteriorExit(b.x, b.z)) list.push(['garagem-sair', 'SAIR A PÉ', key]);
      if (!near) list.push(['garagem-vagas', 'VER AS VAGAS', '']);
      return list;
    }
    const a = this.outsideAction();
    return a ? [a, ...this.transportAction(a)] : [];
  }

  /** No pátio de uma garagem do jogador, junto com o botão de entrar (outside: o de outsideAction). */
  transportAction(outside) {
    return outside && outside[0] !== 'garagem-painel' ? [['garagem-vagas', 'VER AS VAGAS', ''], ['garagem-transporte', 'TRANSPORTAR VEÍCULOS', '']] : [];
  }

  /** No pátio: ENTRAR NA GARAGEM (a pé), ENTRAR COM O CARRO (cabe), GARAGEM CHEIA ou a garagem à venda. */
  outsideAction() {
    const g = this.game;
    if (!this.exterior || this.open || this.busy || !g.playing || g.gym.active || g.club.active || g.residence.active || g.workshop.active
      || g.aboard || g.player.inPassengerSeat) return null;
    const inCar = g.player.inVehicle;
    if (inCar && g.controller.speedMs > MAX_SPEED) return null;
    const p = inCar ? g.controller.state : g.player.body, s = this.#siteAt(p.x, p.z, inCar);
    if (!s) return null;
    const id = s.site.id, n = s.site.number, key = g.input.label('acao'), session = this.session;
    if (!session.loggedIn) return ['garagem-painel', 'GARAGEM ' + n, key];
    if (!session.ownsGarage(id)) return ['garagem-painel', `GARAGEM ${n} · À VENDA`, key];
    if (!inCar) return ['garagem-entrar', 'ENTRAR NA GARAGEM ' + n, key];
    const moto = g.vehicle?.isMotorcycle;
    return this.roomFor(id) ? ['garagem-entrar-carro', moto ? 'ENTRAR COM A MOTO' : 'ENTRAR COM O CARRO', key]
      : ['garagem-cheia', `GARAGEM ${n}: SEM VAGA DE ${moto ? 'MOTO' : 'CARRO'}`, key];
  }

  run(id) {
    const g = this.game, p = g.player.inVehicle ? g.controller.state : g.player.body;
    if (id === 'garagem-painel') {
      const s = this.#siteAt(p.x, p.z, g.player.inVehicle);
      if (s) this.panel.show(s.site);
    } else if (id === 'garagem-vagas') {
      const s = this.active ? this.site : this.#siteAt(p.x, p.z, g.player.inVehicle);
      if (s && !this.busy) this.panel.show(s.site);
    } else if (id === 'garagem-transporte') {
      const s = this.active ? this.site : this.#siteAt(p.x, p.z, g.player.inVehicle);
      if (s && !this.busy) this.transport.show(s.site.id);
    } else if (id === 'garagem-entrar') this.enter(false);
    else if (id === 'garagem-entrar-carro') this.enter(true);
    else if (id === 'garagem-cheia') g.hud.message(`Garagem cheia: não cabe mais ${g.vehicle?.isMotorcycle ? 'uma moto' : 'um carro'}. Desça e entre a pé.`, 3.5);
    else if (id === 'garagem-sair') this.exitOnFoot();
    else if (id === 'garagem-sentar') this.sit();
    else if (id === 'garagem-levantar') this.standUp();
  }

  #siteAt(x, z, inCar) {
    return this.exterior?.sites.find(s => (inCar ? inCarZone(s.site, x, z) : inFootZone(s.site, x, z))) || null;
  }

  // ------------------------------------------------------------------ por quadro
  update(dt) {
    const g = this.game;
    this.display.setNight(false);
    if (this.exterior) {
      const online = this.session.loggedIn;
      for (const s of this.exterior.sites) this.exterior.setForSale(s.site.id, online && !this.session.ownsGarage(s.site.id));
    }
    if (this.stored && g.vehicle?.root.visible) g.vehicle.root.visible = false;
    if (this.seat?.bike) this.seat.vehicle.update(dt, this.seat.pose);   // recolhe o descanso, apoia o pé
    if (!this.active) this.#manage();
  }

  /** Dentro: o carro em que o jogador está sentado é a câmera (ao volante, ou de fora em volta dele). */
  cameraContext(c) {
    if (!this.seat) return;
    const v = this.seat.vehicle;
    c.onFoot = false;
    c.vehicleModel = v.model;
    c.cockpitOffset = vehicleConfig(this.seat.car.carId).cockpitCamera;
    c.vehicleState = this.seat.state;
    c.forceChase = false;
  }

  constrainCamera(camera) {
    if (this.active) this.interior?.constrainCamera(camera);
  }

  #manage() {
    const focus = this.game.focus;
    if (!this.exterior || !focus) return;
    let d = Infinity, near = null;
    for (const s of this.exterior.sites) {
      const q = Math.hypot(focus.x - s.site.x, focus.z - s.site.z);
      if (q < d) d = q, near = s;
    }
    if (!this.interior && !this.preparing && !this.failed && d < PREPARE_DISTANCE) {
      this.#ensureInterior().catch(err => { this.failed = true; console.error('Garagem: não foi possível montar o interior.', err); });
    } else if (d > RELEASE_DISTANCE) this.#release();
    if (this.interior && !this.busy && d < PREPARE_DISTANCE) this.#stock(near);
    else if (d > CARS_DISTANCE && this.display.count) this.display.clear();
  }

  /** Perto de uma garagem do jogador: os carros das vagas dela já ficam prontos lá dentro, e o que ele dirige também. */
  #stock(s) {
    const now = performance.now(), id = s.site.id, session = this.session;
    if (now < this.stockAt || !session.loggedIn || !session.ownsGarage(id)) return;
    this.stockAt = now + 500;
    const list = this.#carsIn(id, true), active = session.selected, first = list.findIndex(c => c.key === active?.id);
    if (first > 0) list.unshift(...list.splice(first, 1));       // o do jogador primeiro
    if (active && vehicleConfig(active.carId) && this.roomFor(id) && !list.some(c => c.key === active.id)) {
      list.unshift({ key: active.id, carId: active.carId, look: active, x: 0, z: 0, h: 0, y: 0.02, scale: vehicleConfig(active.carId).garageScale });
    }
    this.display.set(list);
  }

  /** Carro de uma vaga à GPU: com as luzes do interior e, porque o jogador pode sair com ele, com as da rua. */
  async #prepareCar(v) {
    const { world } = this.game;
    if (!this.interior || !world.renderer) return;
    if (v.lod) await world.errands.run('vaga (níveis)', p => p.run(v.lod.prepareSteps()), LANE.NOW);      // e a versão de longe
    if (v.lod?.disposed) return;
    await world.prepareInterior('vaga', this.interior.scene, v.root);
    world.prepareInStreet('vaga (rua)', v.root, LANE.LATER);
  }

  #ensureInterior() {
    if (this.interior) return Promise.resolve(this.interior);
    this.preparing ||= (async () => {
      const { GarageInterior } = await import('./GarageInterior.js');
      await idle();
      const interior = new GarageInterior();
      interior.scene.environment = this.game.scene.environment;   // reflexo da pintura dos carros
      const { world, player } = this.game;
      const root = player.character.root;                          // o personagem também vai para lá
      const jobs = [world.prepareInterior('garagem', interior.scene), root && world.prepareInterior('garagem: jogador', interior.scene, root)];
      if (this.busy) world.errands.boost();                        // alguém já está entrando
      await Promise.all(jobs);
      this.interior = interior;
      return interior;
    })().finally(() => { this.preparing = null; });
    return this.preparing;
  }

  #release() {
    if (this.active || this.busy || !this.interior) return;
    this.display.clear();
    this.interior.dispose();
    this.interior = null;
  }

  // ------------------------------------------------------------------ entrar e sair
  /** Entra a pé ou com o carro (que fica guardado aqui: o servidor confere a vaga). */
  async enter(byCar) {
    const g = this.game, p = byCar ? g.controller.state : g.player.body, s = this.#siteAt(p.x, p.z, byCar);
    if (!s || this.busy || this.active) return;
    const id = s.site.id, session = this.session;
    if (byCar) {
      if (!this.roomFor(id)) return void g.hud.message('Garagem cheia: entre a pé', 3);
      const active = session.selected;
      this.busy = true;
      try {
        if (active && active.garage !== id) session.set(await g.api.storeCar(id));
      } catch (err) {
        this.busy = false;
        g.hud.message(err.message, 3);
        return;
      }
      this.busy = false;
    }
    await this.#transition(async () => {
      const interior = await this.#ensureInterior();
      interior.setSite(s.site, MAP_NAMES[g.world.mapId] || '');
      this.site = s;
      this.savedCameraMode = g.cameraController.mode;
      let spawn = INTERIOR_SPAWN;
      if (byCar) {
        this.#storeCar(s);
        const active = session.selected, i = this.bayCars(id, active?.kind === 'moto').findIndex(c => c?.id === active?.id);
        if (i >= 0 && vehicleConfig(active.carId)) spawn = this.#besideBay(active.carId, i);   // desce ao lado do próprio carro, já na vaga dele
      }
      this.place = 'inside';
      this.#showCars();
      for (const c of this.shown) this.display.get(c.key)?.vehicle?.openings?.reset();   // como ficam guardados: tudo fechado
      if (byCar) await this.display.shown(session.selected?.id, 1500);
      this.#placeIn(spawn.x, spawn.z, spawn.h);
      g.cameraController.mode = g.defaultCameraMode;
      const info = session.garageLabel(id), count = moto => `${session.storedIn(id, moto).length}/${session.capacityFor(moto)} ${moto ? 'motos' : 'carros'}`;
      const used = session.selected, bike = used?.kind === 'moto';
      g.hud.message(byCar ? `${bike ? 'Moto guardada' : 'Carro guardado'}: ${carName(session, used?.carId)} · ${info} (${count(bike)})` : `${info} · ${count(false)} · ${count(true)}`, 3);
    }, 'Não foi possível entrar na garagem');
  }

  /** O carro do jogador fica guardado no galpão: some do mundo, sem física, e o jogador desce dele. */
  #storeCar(s) {
    const g = this.game, ctrl = g.controller, st = ctrl.state, p = s.frame.toWorld(STORE_SPOT.u, STORE_SPOT.v);
    ctrl.resetMotion();
    if (g.player.inVehicle) g.player.exit(g.vehicle, ctrl, g.world.map, false);
    ctrl.stopEngine();
    g.vehicle.openings.reset();
    st.x = p.x, st.z = p.z, st.h = s.frame.heading(0, 1);
    st.groundY = undefined;
    ctrl.resetMotion();
    g.fuel.flush();
    this.stored = s.site.id;
    g.vehicle.root.visible = false;
    g.updateHelp();
  }

  /** Volta ao pátio a pé, diante da porta (o carro guardado continua guardado). */
  async exitOnFoot() {
    if (!this.active || this.busy) return;
    await this.#transition(() => {
      const g = this.game, s = this.site;
      this.#leave();
      const p = s.frame.toWorld(WALK_EXIT.u, WALK_EXIT.v), h = s.frame.heading(0, 1), b = g.player.body;
      Object.assign(b, { x: p.x, y: GARAGE_FLOOR_Y, z: p.z, h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
      g.player.firstPerson.reset(h);
      g.player.character.standIn(g.scene, b.x, b.z, h, b.y);
      g.cameraController.reset(h);
      g.hud.message(this.stored ? 'Seu carro está guardado: ' + this.session.garageLabel(this.stored) : s.site.street, 2.5);
    });
  }

  /** Senta no carro mais perto (pela porta do motorista). */
  sit() {
    const g = this.game, b = g.player.body, near = this.active && !this.busy && !this.seat && this.#nearestCar(b.x, b.z);
    if (!near) return;
    this.seat = near;
    g.input.releaseAll();
    if (g.player.firstPerson.pointerLocked) g.player.firstPerson.exitPointerLock();
    near.vehicle.doorTarget = 0;
    g.player.character.sitIn(near.vehicle, 'driver');
    g.cameraController.reset(near.state.h);
    g.hud.message(`${carName(this.session, near.car.carId)}: dê partida (${g.input.label('partida')}) para sair com ${near.bike ? 'ela' : 'ele'}`, 3);
  }

  /** Desce do carro do interior, ao lado da porta do motorista. */
  standUp() {
    const seat = this.seat;
    if (!seat || this.busy) return;
    this.seat = null;
    const q = this.#besideBay(seat.car.carId, seat.bay);
    this.#placeIn(q.x, q.z, q.h);
    if (seat.bike) seat.vehicle.settle(), seat.vehicle.update(0, seat.pose);   // de volta ao descanso
  }

  /** Partida no carro do interior: a tela escurece e o jogador sai com ele pelo portão, ao volante. */
  async ignite() {
    const seat = this.seat;
    if (!seat || this.busy) return;
    const g = this.game, s = this.site, car = seat.car, epoch = this.epoch;
    this.busy = true;
    g.audio.init?.();
    g.audio.playStarter();
    await wait(STARTER_MS);
    if (epoch !== this.epoch) return;
    this.busy = false;
    await this.#leaveWith(car, s);
  }

  /** Botão RETIRAR do painel de vagas: sai com o carro ou a moto sem precisar ir até a vaga. */
  async takeOut(id) {
    const g = this.game, car = this.session.profile?.cars.find(c => c.id === id);
    const s = this.active ? this.site : this.#siteAt(g.player.body.x, g.player.body.z, false);
    if (!car || !s || this.busy || g.player.inVehicle || car.garage !== s.site.id) return;
    if (this.seat) this.standUp();
    g.audio.init?.();
    g.audio.playStarter();
    await this.#leaveWith(car, s);
  }

  /** Tela escura e o jogador no pátio, ao volante (ou na moto), com o motor ligado. */
  async #leaveWith(car, s) {
    const g = this.game;
    await this.#transition(async () => {
      if (car.id !== this.session.profile?.selectedCar) await g.takeCar(car.id, s.site.id);   // o servidor confere
      else g.onLookChanged();
      if (this.session.profile?.selectedCar !== car.id) throw new Error('carro não trocado');
      const mode = this.savedCameraMode;
      this.#leave();
      this.#unstore();
      const ctrl = g.controller, st = ctrl.state, p = s.frame.toWorld(CAR_EXIT.u, CAR_EXIT.v);
      st.x = p.x, st.z = p.z, st.h = s.frame.heading(0, 1);
      st.groundY = undefined;
      ctrl.resetMotion();
      g.world.errands.boost();
      await g.vehicleWarm;
      g.player.enter(g.vehicle, ctrl, false);
      ctrl.engineOn = true;                                  // sai com o motor ligado
      g.player.firstPerson.setEnabled(false);
      g.cameraController.mode = g.cameraModeAfter(mode ?? CameraMode.COCKPIT);
      g.cameraController.reset(st.h);
      g.updateHelp();
      this.#openDoorFor(s.site.id);
      g.hud.message(`Saindo da garagem: ${carName(this.session, car.carId)}`, 2.5);
    }, `Não foi possível sair com ${isMotorcycle(car.carId) ? 'essa moto' : 'esse carro'}`);
  }

  /** Portão abre (o carro sai) e fecha sozinho depois. */
  #openDoorFor(id) {
    this.exterior?.setDoor(id, true, true);   // o carro acabou de passar: já aberto
    clearTimeout(this.doorTimers.get(id));
    this.doorTimers.set(id, setTimeout(() => { this.exterior?.setDoor(id, false); this.doorTimers.delete(id); }, DOOR_CLOSE_MS));
  }

  /** Volta o carro guardado ao mundo (ele estará onde o jogo puser o carro). */
  #unstore() {
    if (!this.stored) return;
    this.stored = null;
    if (this.game.vehicle) this.game.vehicle.root.visible = true;
  }

  /** Sai do interior (sem mexer no jogador): tira os carros da cena e volta a câmera de antes. */
  #leave() {
    const g = this.game, seat = this.seat;
    this.seat = null;
    this.place = 'street';
    if (g.player.character.seat) g.player.character.detach();   // antes de descartar o carro em que estava sentado
    if (seat) this.display.drop(seat.car.id);                   // os outros continuam prontos enquanto o jogador está por perto
    this.shown = [];
    this.interior?.setCars([]);
    if (this.savedCameraMode !== null) g.cameraController.mode = g.cameraModeAfter(this.savedCameraMode);
    this.savedCameraMode = null;
    this.site = null;
  }

  // ------------------------------------------------------------------ interior
  /** Carros desta garagem nas vagas (o carro em uso só aparece se estiver guardado aqui). */
  #showCars() {
    const list = this.#carsIn(this.site.site.id);
    this.shown = list;
    this.display.set(list);
    this.interior.setCars(list.map(c => ({ x: c.x, z: c.z, h: c.h, half: (vehicleConfig(c.carId).bodyHalfSize || [0.9, 2.2]).map(v => v * (vehicleConfig(c.carId).garageScale ?? 1)) })));
  }

  /** Os carros nas vagas da garagem `id`. all: também o carro em uso, mesmo fora dela. */
  #carsIn(id, all = false) {
    const activeId = this.session.profile?.selectedCar, list = [];
    for (const moto of [false, true]) this.bayCars(id, moto).forEach((car, i) => {
      if (!car || !vehicleConfig(car.carId) || (!all && car.id === activeId && this.stored !== id)) return;
      const bay = (moto ? INTERIOR_MOTO_BAYS : INTERIOR_BAYS)[i];
      if (bay) list.push({ key: car.id, carId: car.carId, look: car, x: bay.x, z: bay.z, h: bay.h || 0, y: 0.02, bay: i, scale: vehicleConfig(car.carId).garageScale });
    });
    return list;
  }

  /** Onde se fica em pé junto da vaga: na porta do motorista, ou na frente da moto. */
  #besideBay(carId, i) {
    if (isMotorcycle(carId)) return { ...motoBaySide(INTERIOR_MOTO_BAYS[i]), h: 0 };
    const cfg = vehicleConfig(carId), k = cfg.garageScale ?? 1, [lx, lz] = cfg.door.standPoint;
    return { ...bayPoint(INTERIOR_BAYS[i], lx * k + 0.25, lz * k), h: Math.PI / 2 };
  }

  /** Carro parado cuja porta do motorista (ou moto cuja frente) está perto de (x, z): { car, vehicle, state, pose, bay, bike }. */
  #nearestCar(x, z) {
    let best = null, bestD = SEAT_RANGE;
    for (const c of this.shown || []) {
      const item = this.display.get(c.key);
      if (!item?.vehicle) continue;
      const bike = isMotorcycle(c.carId), cfg = vehicleConfig(c.carId), k = cfg.garageScale ?? 1, [lx, lz] = cfg.door.standPoint;
      const q = bike ? motoBaySide(INTERIOR_MOTO_BAYS[c.bay]) : bayPoint(INTERIOR_BAYS[c.bay], lx * k, lz * k), d = Math.hypot(x - q.x, z - q.z);
      if (d < bestD) bestD = d, best = { car: c.look, vehicle: item.vehicle, state: item.pose.state, pose: item.pose, bay: c.bay, bike };
    }
    return best;
  }

  /** Põe o jogador (corpo, personagem, mira e câmera) no interior, a pé. */
  #placeIn(x, z, h) {
    const g = this.game, b = g.player.body, fp = g.player.firstPerson;
    Object.assign(b, { x, y: 0.02, z, h, vx: 0, vz: 0, vy: 0, speed: 0, grounded: true });
    fp.reset(h);
    fp.setEnabled(true);
    g.player.character.standIn(this.interior.scene, x, z, h, 0.02);
    g.cameraController.reset(h);
  }

  /** Tela escura, troca e tela clara; uma transição antiga (depois de um reset) não aplica nada. */
  async #transition(swap, failMessage = null) {
    const g = this.game, epoch = this.epoch;
    this.busy = true;
    g.input.releaseAll();
    try {
      await this.#fade(true);
      if (epoch !== this.epoch) return;
      g.world.errands.boost();                               // o que ainda faltava preparar termina agora
      await swap();
    } catch (err) {
      console.error('Garagem:', err);
      if (failMessage) g.hud.message(failMessage + (err?.message && !/carro não trocado/.test(err.message) ? ': ' + err.message : ''), 3);
    } finally {
      await nextFrame();
      if (epoch === this.epoch) await this.#fade(false);
      this.busy = false;
      g.updateHelp();
    }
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
}
