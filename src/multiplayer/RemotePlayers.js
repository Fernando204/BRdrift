import { indicatorsLive } from '../vehicles/VehicleElectrics.js';
import { smokeFromBits } from '../vehicles/TireHeat.js';
import { Vector3, Box3, Mesh, BoxGeometry, MeshBasicMaterial } from 'three';
import { createVehicle } from '../vehicles/createVehicle.js';
import { vehicleConfig } from '../vehicles/registry.js';
import { engineFor } from '../vehicles/engine/EngineModel.js';
import { Character } from '../characters/Character.js';
import { Appearance } from '../characters/Appearance.js';
import { CollisionSystem } from '../systems/CollisionSystem.js';
import { angleDiff } from '../utils/MathUtils.js';
import { TrailerRig } from '../vehicles/TrailerRig.js';
import { CargoMeshes } from '../freight/CargoModels.js';
import { decodeRig, RIG_VALUES } from '../freight/RigNet.js';

const INTERP_DELAY = 120;      // ms: desenha os outros um pouco no passado para interpolar entre dois estados
const LABEL_RANGE = 160;       // m: nomes só aparecem perto
const AIR_LABEL_RANGE = 1200;    // m: quem está voando se vê de mais longe
const PREPARE_LIMIT_MS = 6000;   // quanto um carro espera os shaders antes de aparecer assim mesmo
const CAR_RADIUS = 1.0;        // colisão simples: dois círculos por carro (frente e traseira)
const CAR_HALF = 1.05;
const MOTO_RADIUS = 0.45;      // a moto é estreita: os mesmos dois círculos, menores
const bodyRadius = config => (config?.kind === 'moto' ? MOTO_RADIUS : CAR_RADIUS);
const PERSON_RADIUS = 0.32;
const _rigPts = [];            // pontos [x, z, ...] dos círculos da carreta de um jogador (reaproveitado)
const _v = new Vector3();

/**
 * Flags do estado enviadas pela rede (bits).
 * ON_FOOT: o jogador está a pé (o pacote traz também o personagem); AIR: pulando; DOOR: porta do
 * motorista aberta; BOAT_PILOT/BOAT_PASSENGER: personagem anexado ao barco compartilhado.
 */
export const STATE_FLAGS = {
  BRAKE: 1, REVERSE: 2, LIGHTS_SHIFT: 2, IND_L: 16, IND_R: 32, ENGINE: 64,
  ON_FOOT: 128, AIR: 256, DOOR: 512, HIDDEN: 1024, BOAT_PILOT: 2048, BOAT_PASSENGER: 4096,
  // NITRO: nitro ligado (o servidor tira o bit de quem não tem carga); THROTTLE: acelerando (alívio do turbo)
  NITRO: 8192, THROTTLE: 16384,
  // NO_CAR: o carro dele está guardado numa garagem (não está no mundo: não aparece nem colide)
  NO_CAR: 32768,
  // ultra propulsores (caminhão): JET_ON ligados (bocal aceso), JET disparando (chama)
  JET_ON: 65536, JET: 131072,
  // 1 << 18 a 1 << 21: as outras portas e o capô (OPENING_FLAGS, vehicles/Openings.js)
  // 1 << 22 a 1 << 26: fumaça dos pneus (smokeBits, vehicles/TireHeat.js)
};

/**
 * Os outros jogadores da sala: carro (modelo compartilhado, aparência comprada) e personagem 3D
 * (aparência calculada pelo nome, igual em todos os clientes). Os estados recebidos são interpolados
 * (desenhados 120 ms no passado, entre dois pacotes), então nada teleporta nem treme.
 *
 * Dirigindo, o personagem aparece sentado ao volante (mãos acompanhando o volante). Passageiros ficam
 * vinculados ao banco do veículo do motorista; ao sair, ambos passam a acompanhar o estado a pé recebido.
 *
 * Numa sala dá para ir de um mapa ao outro pelo túnel: só aparecem (no mundo, nos mapas e na colisão)
 * os jogadores que estão no mesmo mapa que você.
 */
export class RemotePlayers {
  constructor(scene, vehicles, camera, labelLayer) {
    this.scene = scene;
    this.clubScene = null;
    this.boat = null;
    this.boatPassengerSeats = new Map();
    this.vehicles = vehicles;       // VehicleSystem (modelos com contagem de uso)
    this.camera = camera;
    this.labelLayer = labelLayer;
    this.players = new Map();       // id -> jogador remoto
    this.passengerDriver = new Map();  // passageiro -> motorista
    this.driverPassenger = new Map();  // motorista -> passageiro
    this.localDriverVehicles = new Map();
    this.localMap = null;           // mapa em que você está
    this.onSeatLost = null;
    this.taxiPoints = [];           // pontos do táxi desenhados nos mapas (TaxiSystem)
    this.taxiLevels = new Map();    // id -> nível de quem está em serviço (vale mesmo antes do jogador aparecer)
    this.flames = null;             // NitroFlames (chama do nitro dos outros)
    this.smoke = null;              // TireSmoke (fumaça dos pneus dos outros)
    this.pavedAt = null;            // (x, z, y) => asfalto?
    this.onNitroStart = null;       // (jogador) ligou o nitro: som do tranco
    this.onBlowOff = null;          // (jogador, bar) tirou o pé com o turbo cheio: som do alívio
    this.neonNight = false;
  }

  get count() { return this.players.size; }

  setNeonNight(night) {
    this.neonNight = !!night;
    for (const player of this.players.values()) player.vehicle?.setNeonNight(this.neonNight);
  }

  /** Quantos estão no mesmo mapa que você. */
  get countHere() {
    let n = 0;
    for (const p of this.players.values()) if (this.#here(p)) n++;
    return n;
  }

  #here(p) {
    return !this.localMap || !p.map || p.map === this.localMap;
  }

  setClubScene(scene) {
    this.clubScene = scene;
    for (const p of this.players.values()) this.#refresh(p);
  }

  /** Dentro de uma academia: a cena dela e o mapa dela ('academia_<cidade>'); null ao sair. */
  setGymScene(scene, map = null) {
    this.gymScene = scene;
    this.gymMap = map;
    for (const p of this.players.values()) this.#refresh(p);
  }

  setBoat(boat) {
    this.boat = boat;
    for (const p of this.players.values()) if (p.boatRole) this.#attachBoatCharacter(p);
  }

  setBoatSeats(info) {
    this.boatPassengerSeats.clear();
    for (const passenger of info?.passengers || []) this.boatPassengerSeats.set(passenger.id, passenger.seat);
    for (const p of this.players.values()) if (p.boatRole === 'passenger') this.#attachBoatCharacter(p);
  }

  #sceneFor(p) {
    if (p.map?.startsWith('academia_')) return p.map === this.gymMap ? this.gymScene : null;
    return p.map === 'club' ? this.clubScene : this.scene;
  }

  /** Você mudou de mapa (túnel): mostra só quem está nele. */
  setLocalMap(map) {
    this.localMap = map;
    for (const p of this.players.values()) this.#refresh(p);
  }

  /** Outro jogador mudou de mapa. */
  setMap(id, map) {
    const p = this.players.get(id);
    if (!p) return;
    p.map = map;
    if (map !== 'praia') p.boatRole = null, p.boatSeat = undefined;
    this.#refresh(p);
  }

  #refresh(p) {
    p.snapshots.length = 0;                   // posições do mapa antigo não valem mais
    const here = this.#here(p);
    const scene = this.#sceneFor(p);
    if (p.boatRole && this.boat && p.map === 'praia') this.#attachBoatCharacter(p);
    else if (scene && p.character.root.parent !== scene) scene.add(p.character.root);
    if (p.vehicle) p.vehicle.root.visible = here && p.map !== 'club' && !p.map?.startsWith('academia_') && !p.passengerDriverId && !p.boatRole;
    if (p.rigView) p.rigView.rig.root.visible = !!p.vehicle?.root.visible;
    p.character.root.visible = here && !!scene;
    p.onFoot = undefined;                     // reposiciona o personagem no próximo pacote
  }

  async add({ id, name, look, map, seatDriverId }) {
    if (this.players.has(id)) return;
    const p = {
      id, name, look, map, vehicle: null, carId: null, loading: null, snapshots: [], color: playerColor(id),
      proxy: { state: { x: 0, z: 0, h: 0, vf: 0, steer: 0, pitch: 0, roll: 0, brake: false, reverse: false }, lightsMode: 0, indicatorLeftOn: false, indicatorRightOn: false },
      foot: { x: 0, y: 0, z: 0, h: 0, speed: 0, air: false },   // personagem a pé (interpolado)
      onFoot: undefined, passengerDriverId: null, boatRole: null, boatSeat: undefined, taxiLevel: 0, sign: null,
      nitroOn: false, nitroLevel: 0, throttle: false, jetLevel: 0,
      character: new Character(Appearance.player(name), { npc: false }),
      label: document.createElement('div'),
    };
    p.label.className = 'player-tag';
    p.label.textContent = name;
    p.taxiLevel = this.taxiLevels.get(id) || 0;
    p.label.classList.toggle('taxi', p.taxiLevel > 0);
    this.labelLayer.appendChild(p.label);
    this.players.set(id, p);
    await this.#loadCar(p);
    if (seatDriverId) this.setPassenger(id, seatDriverId);
  }

  remove(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.passengerDriverId) this.clearPassenger(id);
    for (const [passengerId, driverId] of this.passengerDriver) {
      if (driverId === id) {
        this.onSeatLost?.(passengerId, id);
        this.clearPassenger(passengerId);
      }
    }
    this.players.delete(id);
    p.label.remove();
    p.character.dispose();
    this.#unloadCar(p);
  }

  clear() {
    for (const id of [...this.players.keys()]) this.remove(id);
  }

  setLook(id, look) {
    const p = this.players.get(id);
    if (!p) return;
    p.look = look;
    if (look.carId !== p.carId) this.#loadCar(p);
    else p.vehicle?.applyLook(look);
  }

  /** Taxista em serviço (level > 0) ou não (0): nome com selo e a plaquinha de TÁXI no teto do carro. */
  setTaxi(id, level) {
    if (level) this.taxiLevels.set(id, level | 0); else this.taxiLevels.delete(id);
    const p = this.players.get(id);
    if (!p) return;
    p.taxiLevel = level | 0;
    p.label.classList.toggle('taxi', p.taxiLevel > 0);
    this.#applySign(p);
  }

  #applySign(p) {
    p.sign?.removeFromParent();
    p.sign?.geometry.dispose();
    p.sign?.material.dispose();
    p.sign = null;
    if (!p.vehicle || !p.taxiLevel) return;
    const model = p.vehicle.model, box = new Box3().setFromObject(model), root = p.vehicle.root;
    const top = Math.max(1.2, box.max.y - root.position.y);
    const rear = p.vehicle.isMotorcycle && p.vehicle.config.wheels.rear;   // moto não tem teto: a placa vai atrás da rabeta
    p.sign = new Mesh(rear ? new BoxGeometry(0.28, 0.1, 0.05) : new BoxGeometry(0.55, 0.14, 0.2), new MeshBasicMaterial({ color: 0xffc928 }));
    if (rear) p.sign.position.set(0, rear.radius * 2 + 0.12, rear.at[1] - rear.radius * 1.05);
    else p.sign.position.set(0, top + 0.1, 0);
    model.add(p.sign);
  }

  /** Onde o jogador está agora (a pé: a pessoa; no carro: o carro; passageiro: o carro do motorista) ou null. */
  positionOf(id) {
    const p = this.players.get(id);
    if (!p || !p.snapshots.length && !p.passengerDriverId) return null;
    const driver = p.passengerDriverId && this.players.get(p.passengerDriverId);
    const s = driver ? driver.proxy.state : p.onFoot ? p.foot : p.proxy.state;
    return { x: s.x, z: s.z };
  }

  /** Jogadores com posição conhecida, para os mapas: fn(estado {x, z, h}, nome, cor). A pé, a posição da pessoa. */
  forEachOnMap(fn) {
    for (const p of this.players.values()) if (p.snapshots.length && this.#here(p)) {
      const driver = p.passengerDriverId && this.players.get(p.passengerDriverId);
      const localVehicle = p.passengerDriverId && this.localDriverVehicles.get(p.passengerDriverId);
      fn((p.boatRole && this.boat?.state) || driver?.proxy.state || (localVehicle && {
        x: localVehicle.root.position.x, z: localVehicle.root.position.z, h: localVehicle.root.rotation.y,
      }) || (p.onFoot ? p.foot : p.proxy.state), p.name, p.color);
    }
  }

  pushState(id, values, flags) {
    const p = this.players.get(id);
    if (!p || values.length < 8 || !this.#here(p)) return;
    p.snapshots.push({ t: performance.now(), v: values, f: flags });
    if (p.snapshots.length > 20) p.snapshots.shift();
  }

  async #loadCar(p) {
    const carId = vehicleConfig(p.look?.carId) ? p.look.carId : 'chevette';
    const token = (p.loading = {});
    const gltf = await this.vehicles.acquireModel(carId);
    if (p.loading !== token || !this.players.has(p.id)) {   // saiu ou trocou de carro enquanto carregava
      this.vehicles.releaseModel(carId);
      return;
    }
    const vehicle = createVehicle(gltf, vehicleConfig(carId), { remote: true, assets: this.vehicles.assets });
    const look = p.look;
    vehicle.applyLook(look);
    // vai à GPU antes de aparecer; com a aba escondida não há quadros, e o carro não espera por eles
    const ready = this.prepareCar?.(vehicle);
    if (ready) await Promise.race([ready, new Promise(r => setTimeout(r, PREPARE_LIMIT_MS))]);
    if (p.loading !== token || !this.players.has(p.id)) {
      vehicle.dispose();
      this.vehicles.releaseModel(carId);
      return;
    }
    this.#unloadCar(p);
    p.vehicle = vehicle;
    p.carId = carId;
    if (p.look !== look) vehicle.applyLook(p.look);   // mudou enquanto isso
    p.vehicle.setNeonNight(this.neonNight);
    p.vehicle.root.visible = this.#here(p) && !p.passengerDriverId && !p.boatRole && !p.noCar;
    this.scene.add(p.vehicle.root);
    if (p.onFoot === false && !p.passengerDriverId) p.character.sitIn(p.vehicle, 'driver');
    this.#attachPassenger(p);
    this.#attachPassengers(p.id);
    this.#applySign(p);
  }

  #unloadCar(p) {
    this.#dropRig(p);
    if (!p.vehicle) return;
    p.sign = null;
    for (const [passengerId, driverId] of this.passengerDriver) {
      if (driverId === p.id) {
        this.onSeatLost?.(passengerId, p.id);
        this.clearPassenger(passengerId);
      }
    }
    if (p.character.seat?.vehicle === p.vehicle || p.character.transition?.vehicle === p.vehicle) p.character.detach();
    p.vehicle.dispose();
    this.vehicles.releaseModel(p.carId);
    p.vehicle = null;
    p.carId = null;
  }

  setPassenger(passengerId, driverId, driverVehicle = null) {
    const p = this.players.get(passengerId);
    if (!p || passengerId === driverId) return;
    if (p.passengerDriverId && p.passengerDriverId !== driverId) this.clearPassenger(passengerId);
    p.passengerDriverId = driverId;
    this.passengerDriver.set(passengerId, driverId);
    this.driverPassenger.set(driverId, passengerId);
    if (driverVehicle) this.localDriverVehicles.set(driverId, driverVehicle);
    if (p.vehicle) p.vehicle.root.visible = false;
    this.#attachPassenger(p);
  }

  clearPassenger(passengerId) {
    const p = this.players.get(passengerId);
    const driverId = this.passengerDriver.get(passengerId);
    const localDriver = this.localDriverVehicles.get(driverId);
    this.passengerDriver.delete(passengerId);
    if (driverId) {
      this.driverPassenger.delete(driverId);
      this.localDriverVehicles.delete(driverId);
    }
    if (!p) return;
    p.passengerDriverId = null;
    if (p.vehicle) p.vehicle.root.visible = this.#here(p);
    p.snapshots.length = 0;
    p.onFoot = undefined;
    const driver = localDriver || this.players.get(driverId)?.vehicle;
    const state = this.players.get(driverId)?.proxy.state || (driver && {
      x: driver.root.position.x, z: driver.root.position.z, h: driver.root.rotation.y,
    });
    if (driver && state && (p.character.seat?.vehicle === driver || p.character.transition?.vehicle === driver)) {
      const [lx, lz] = driver.config.door.standPoint, c = Math.cos(state.h), s = Math.sin(state.h);
      const x = state.x - lx * c + lz * s, z = state.z + lx * s + lz * c;
      const y = this.groundAt ? this.groundAt(x, z, state.groundY) : 0;
      p.foot.x = x, p.foot.y = y, p.foot.z = z, p.foot.h = state.h, p.foot.speed = 0, p.foot.air = false;
      if (p.character.seat?.vehicle === driver) p.character.exitVehicle(this.scene, x, y, z, state.h);
      else p.character.standIn(this.scene, x, z, state.h, y);
    } else if (p.character.seat || p.character.transition) p.character.detach();
  }

  #attachPassengers(driverId) {
    for (const [passengerId, id] of this.passengerDriver) {
      if (id === driverId) this.#attachPassenger(this.players.get(passengerId));
    }
  }

  #attachPassenger(p) {
    if (!p || !p.vehicle || !p.passengerDriverId) return;
    const driver = this.localDriverVehicles.get(p.passengerDriverId) || this.players.get(p.passengerDriverId)?.vehicle;
    if (!driver || p.character.seat?.vehicle === driver || p.character.transition?.vehicle === driver) return;
    p.vehicle.root.visible = false;
    if (p.character.root.parent === this.scene) p.character.enterVehicle(driver, 'passenger', this.scene);
    else p.character.sitIn(driver, 'passenger');
  }

  #attachBoatCharacter(p) {
    const boat = this.boat;
    if (!boat || !p.boatRole) return;
    const seat = p.boatRole === 'pilot' ? 'pilot' : this.boatPassengerSeats.get(p.id) ?? 0;
    const spot = seat === 'pilot' ? boat.helm : boat.passengerSpot(seat);
    if (p.character.root.parent !== boat.model || p.boatSeat !== seat) {
      p.character.standIn(boat.model, spot[0], spot[2], 0, spot[1]);
      p.boatSeat = seat;
    }
    p.character.root.visible = true;
    if (p.vehicle) p.vehicle.root.visible = false;
  }

  findPassengerTarget(body) {
    let nearest = null, nearestDistance = Infinity;
    for (const p of this.players.values()) {
      if (!p.vehicle || p.noCar || p.onFoot !== false || p.passengerDriverId || p.boatRole || this.driverPassenger.has(p.id) || !this.#here(p)) continue;
      const state = p.proxy.state, stand = vehicleConfig(p.carId).door.standPoint;
      const lx = -stand[0], lz = stand[1], c = Math.cos(state.h), s = Math.sin(state.h);
      const x = state.x + lx * c + lz * s, z = state.z - lx * s + lz * c;
      const distance = Math.hypot(body.x - x, body.z - z);
      if (distance <= 1.8 && distance < nearestDistance) {
        nearest = { id: p.id, vehicle: p.vehicle, state, config: vehicleConfig(p.carId) };
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  /** Interpola cada jogador entre os dois estados que cercam o instante (agora − 120 ms). */
  update(dt) {
    const renderTime = performance.now() - INTERP_DELAY;
    for (const p of this.players.values()) {
      const snaps = p.snapshots;
      if (p.passengerDriverId) {
        this.#attachPassenger(p);
        continue;
      }
      if (!snaps.length || !this.#here(p)) continue;
      while (snaps.length > 2 && snaps[1].t <= renderTime) snaps.shift();
      const a = snaps[0], b = snaps[1] || a;
      const span = b.t - a.t, k = span > 0 ? Math.min(1, Math.max(0, (renderTime - a.t) / span)) : 1;
      const s = p.proxy.state, A = a.v, B = b.v, f = b.f;
      if (f & (STATE_FLAGS.BOAT_PILOT | STATE_FLAGS.BOAT_PASSENGER)) {
        p.boatRole = f & STATE_FLAGS.BOAT_PILOT ? 'pilot' : 'passenger';
        p.onFoot = undefined;
        this.#attachBoatCharacter(p);
        continue;
      }
      if (p.boatRole) {
        p.boatRole = null;
        p.boatSeat = undefined;
        if (p.vehicle) p.vehicle.root.visible = this.#here(p) && !p.passengerDriverId;
      }
      if (!p.vehicle) continue;
      const footA = !!(a.f & STATE_FLAGS.ON_FOOT), footB = !!(f & STATE_FLAGS.ON_FOOT);
      // carro (a pé, ele está estacionado: só posição e direção)
      s.x = A[0] + (B[0] - A[0]) * k;
      s.z = A[1] + (B[1] - A[1]) * k;
      s.h = A[2] + angleDiff(B[2], A[2]) * k;
      const car = (i, v, foot) => (foot ? 0 : v[i]);
      s.steer = car(5, A, footA) + (car(5, B, footB) - car(5, A, footA)) * k;
      s.pitch = car(6, A, footA) + (car(6, B, footB) - car(6, A, footA)) * k;
      s.roll = car(7, A, footA) + (car(7, B, footB) - car(7, A, footA)) * k;
      s.vf = car(8, A, footA) + (car(8, B, footB) - car(8, A, footA)) * k;
      // andares: o piso perto da altura que ele mandou (pacotes antigos sem ela: perto de onde ele estava)
      const hint = footB ? B[8] : B[9];
      const gy = this.groundAt ? this.groundAt(s.x, s.z, hint ?? s.groundY) : 0;
      const base = this.terrainAt ? this.terrainAt(s.x, s.z, hint ?? s.groundY) : null;
      if (base !== null) {
        // relevo: o terreno entra sem atraso; só o piso local (meio-fio, rampas, andares) passa pelo filtro
        s.groundLocal = s.groundY === undefined || s.groundLocal === undefined ? gy - base : s.groundLocal + (gy - base - s.groundLocal) * Math.min(1, dt * 15);
        s.groundY = base + s.groundLocal;
      } else s.groundY = s.groundY === undefined ? gy : s.groundY + (gy - s.groundY) * Math.min(1, dt * 15);
      s.brake = !!(f & STATE_FLAGS.BRAKE);
      s.reverse = !!(f & STATE_FLAGS.REVERSE);
      p.proxy.lightsMode = (f >> STATE_FLAGS.LIGHTS_SHIFT) & 3;
      p.proxy.indicators = (f & STATE_FLAGS.IND_L ? 1 : 0) | (f & STATE_FLAGS.IND_R ? 2 : 0);
      const blink = (performance.now() % 660) < 330;
      p.proxy.indicatorLeftOn = blink && indicatorsLive(p.proxy) && !!(f & STATE_FLAGS.IND_L);
      p.proxy.indicatorRightOn = blink && indicatorsLive(p.proxy) && !!(f & STATE_FLAGS.IND_R);
      p.proxy.engineOn = !!(f & STATE_FLAGS.ENGINE);
      p.vehicle.openings.flags = f;
      const noCar = !!(f & STATE_FLAGS.NO_CAR);
      if (noCar !== !!p.noCar) p.noCar = noCar;
      if (p.vehicle.root.visible === noCar) p.vehicle.root.visible = !noCar;
      p.vehicle.update(dt, p.proxy);
      this.#updateRig(p, A, B, k, footA, footB, dt);
      this.#updatePerformance(p, f, footB, dt);
      this.#updateSmoke(p, A, B, footA || footB, f, dt);
      this.#updateCharacter(p, A, B, footA, footB, k, f);
    }
  }

  // ------------------------------------------------------------------ carreta e carga dos outros (ver RigNet)
  /** Carreta (e carga) no fim do pacote: depois dos 10 números de quem dirige ou dos 9 de quem está a pé. */
  #rigOf(v, foot) {
    const at = foot ? 9 : 10;
    const rig = v.length >= at + RIG_VALUES ? decodeRig(v[at]) : null;
    return rig && { ...rig, x: v[at + 1], z: v[at + 2], h: v[at + 3] };
  }

  #dropRig(p) {
    const view = p.rigView;
    p.rigToken = null;
    if (!view) return;
    view.cargo?.dispose();
    view.rig.dispose();
    p.rigView = null;
  }

  async #makeRig(p, cfg) {
    const token = (p.rigToken = {});
    let gltf;
    try {
      gltf = await this.vehicles.assets.loadGLTF(cfg.model);
    } catch { p.rigToken = null; return; }
    if (p.rigToken !== token || !this.players.has(p.id) || !p.vehicle) return;
    const rig = new TrailerRig(gltf, cfg);
    this.scene.add(rig.root);
    p.rigView = { rig, cargo: null, x: 0, z: 0, spinX: undefined, spinZ: undefined };
  }

  #updateRig(p, A, B, k, footA, footB, dt) {
    const cfg = vehicleConfig(p.carId)?.trailer, rb = cfg && this.#rigOf(B, footB), view = p.rigView;
    if (!rb) return void (view && this.#dropRig(p));
    if (!view) return void (p.rigToken || this.#makeRig(p, cfg));
    const ra = this.#rigOf(A, footA) || rb, s = p.proxy.state, rig = view.rig;
    const x = ra.x + (rb.x - ra.x) * k, z = ra.z + (rb.z - ra.z) * k, h = ra.h + angleDiff(rb.h, ra.h) * k;
    rig.root.visible = p.vehicle.root.visible;
    rig.place(x, s.groundY || 0, z, h);
    rig.setCoupled(rb.coupled);
    rig.syncWheels(p.vehicle?.wheelsMounted, p.vehicle?.wheelColor);
    if (rb.coupled && view.spinX !== undefined) rig.roll((x - view.spinX) * Math.sin(h) + (z - view.spinZ) * Math.cos(h));
    view.spinX = x;
    view.spinZ = z;
    rig.light({ brake: s.brake, lights: p.proxy.lightsMode, reverse: s.reverse, left: p.proxy.indicatorLeftOn, right: p.proxy.indicatorRightOn });
    // carga: mesma peça por peça do jogador; some quando o contrato acaba
    if (view.cargo && view.cargo.variant !== rb.variant) view.cargo.dispose(), view.cargo = null;
    if (rb.variant && !view.cargo && cfg.deck) {
      let seed = 0;
      for (const ch of String(p.id)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      view.cargo = new CargoMeshes(rb.variant, cfg.deck, seed % 997 + 1);
      rig.root.add(view.cargo.group);
    }
    if (view.cargo && view.cargo.count !== rb.count) view.cargo.setCount(rb.count);
    view.x = x; view.z = z; view.h = h;
  }

  /** Círculos de colisão ao longo da carreta de um jogador (mundo). */
  #rigCircles(p, out) {
    const view = p.rigView, cfg = vehicleConfig(p.carId)?.trailer;
    if (!view || !cfg || !view.rig.root.visible || view.h === undefined) return;
    const sh = Math.sin(view.h), ch = Math.cos(view.h);
    for (const dz of cfg.collisionPoints) out.push(view.x + sh * dz, view.z + ch * dz);
  }

  /**
   * Nitro e turbo dos outros, pelos bits do estado (sem pacotes a mais): chama no escape com a mesma
   * entrada progressiva do seu carro, e o alívio do turbo quando ele tira o pé (só se o carro tem turbo).
   */
  #updatePerformance(p, f, onFoot, dt) {
    const tuning = vehicleConfig(p.carId)?.tuning, s = p.proxy.state;
    const nitroOn = !onFoot && !!(f & STATE_FLAGS.NITRO);
    if (nitroOn && !p.nitroOn) this.onNitroStart?.(p);
    p.nitroOn = nitroOn;
    p.nitroLevel += ((nitroOn ? 1 : 0) - p.nitroLevel) * (1 - Math.exp(-dt / (nitroOn ? 0.35 : 0.1)));
    if (p.nitroLevel < 1e-3) p.nitroLevel = 0;
    if (p.nitroLevel > 0.02) this.flames?.emit(p.vehicle, tuning?.exhaust, s, p.nitroLevel, dt);
    // ultra propulsores (caminhão): bocal aceso com eles ligados, chama com a turbina enchendo como no seu
    if (p.vehicle?.thrusterPods) {
      const jet = !onFoot && !!(f & STATE_FLAGS.JET);
      p.jetLevel += ((jet ? 1 : 0) - p.jetLevel) * (1 - Math.exp(-dt / (jet ? 0.3 : 0.12)));
      if (p.jetLevel < 1e-3) p.jetLevel = 0;
      p.vehicle.updateThrusters(!onFoot && !!(f & STATE_FLAGS.JET_ON), p.jetLevel, performance.now() / 1000);
      const nozzles = p.vehicle.thrusterNozzles;
      if (nozzles && p.jetLevel > 0.05) this.flames?.emit(p.vehicle, nozzles, s, p.jetLevel, dt, 2.1 + 0.15 * p.vehicle.thrusterPods.level, p);
    }
    const throttle = !onFoot && !!(f & STATE_FLAGS.THROTTLE);
    if (p.throttle && !throttle && tuning && Math.abs(s.vf) > 8) {
      const level = Math.max(0, Math.min(3, p.look?.turbo | 0)), config = vehicleConfig(p.carId);
      // motor modelado: a pressão que o turbo dele mantém (kit, peças e o ajuste da ECU, como no carro dele)
      const e = engineFor(config, { engine: p.look?.engine, turbo: level, parts: p.look?.parts, boost: p.look?.boost });
      const bar = e ? e.boostTarget
        : (level ? tuning.turbo.bar[level - 1] : 0) + (tuning.turbo.stockBar || 0);
      if (bar > 0) this.onBlowOff?.(p, bar * 0.8);
    }
    p.throttle = throttle;
  }

  /**
   * Fumaça dos pneus dos outros: a intensidade de cada eixo vem nos bits do estado; para onde a borracha raspa sai do
   * movimento do carro (de lado) e, patinando, do giro das rodas de trás (para trás).
   */
  #updateSmoke(p, A, B, onFoot, f, dt) {
    if (!this.smoke || !this.pavedAt) return;
    const burn = p.burn ||= { level: new Float64Array(4), vx: new Float64Array(4), vz: new Float64Array(4), rub: new Float64Array(4) };
    const { rear, front } = onFoot || p.noCar ? { rear: 0, front: 0 } : smokeFromBits(f), s = p.proxy.state, blend = 1 - Math.exp(-dt / 0.12);
    s.vx = onFoot ? 0 : B[3], s.vz = onFoot ? 0 : B[4];
    const sh = Math.sin(s.h), ch = Math.cos(s.h), side = s.vx * ch - s.vz * sh;
    for (let i = 0; i < 4; i++) {
      const spin = i > 1 ? -9 * rear : 0;
      burn.level[i] += ((i > 1 ? rear : front) - burn.level[i]) * blend;
      if (burn.level[i] < 0.01) burn.level[i] = 0;
      burn.vx[i] = ch * side + sh * spin, burn.vz[i] = -sh * side + ch * spin;
      burn.rub[i] = burn.level[i] * 12;
    }
    if (p.vehicle.root.visible) this.smoke.emitCar(p, vehicleConfig(p.carId).tireContacts, s, burn, this.pavedAt, dt);
  }

  /** O nitro dos outros mais alto que se ouve daqui (0..1, cai com a distância). */
  nitroLoudness(x, z) {
    let loud = 0;
    for (const p of this.players.values()) {
      if (!p.nitroLevel || !this.#here(p)) continue;
      const s = p.proxy.state, d = Math.hypot(s.x - x, s.z - z);
      loud = Math.max(loud, p.nitroLevel / (1 + (d / 15) ** 2));
    }
    return loud;
  }

  /** Volume (0..1) de um som do jogador p ouvido daqui. */
  loudnessAt(p, x, z) {
    const s = p.proxy.state;
    return 1 / (1 + (Math.hypot(s.x - x, s.z - z) / 15) ** 2);
  }

  /** Personagem: sentado ao volante ou a pé (posição, direção e velocidade interpoladas). */
  #updateCharacter(p, A, B, footA, footB, k, f) {
    const c = p.character, foot = p.foot, scene = this.#sceneFor(p);
    if (!scene) return;
    const cabin = this.aircraft?.seatOf(p.id);     // pilotando: sentado na cabine do avião dele
    if (cabin) {
      if (p.cabin !== cabin) p.cabin = cabin, p.onFoot = undefined, c.sitIn(cabin, 'driver');
      c.root.visible = true;
      foot.x = B[3], foot.z = B[4], foot.y = B[5];
      return;
    }
    if (p.cabin) this.leaveCabin(p.id);
    c.root.visible = !(f & STATE_FLAGS.HIDDEN);
    if (footB) {
      const from = footA ? A : B;
      foot.x = from[3] + (B[3] - from[3]) * k;
      foot.z = from[4] + (B[4] - from[4]) * k;
      foot.y = from[5] + (B[5] - from[5]) * k;
      foot.h = from[6] + angleDiff(B[6], from[6]) * k;
      foot.speed = from[7] + (B[7] - from[7]) * k;
      foot.air = !!(f & STATE_FLAGS.AIR);
    }
    if (footB !== p.onFoot) {
      const first = p.onFoot === undefined;
      p.onFoot = footB;
      if (footB) {
        // saiu do carro: levanta e sai pela porta (sem animação se acabou de aparecer)
        if (!first && c.seat) c.exitVehicle(scene, foot.x, foot.y, foot.z, foot.h);
        else if (c.transition?.kind !== 'exit') c.standIn(scene, foot.x, foot.z, foot.h, foot.y);
      } else if (first || !c.root.parent) {
        c.sitIn(p.vehicle, 'driver');
      } else {
        c.enterVehicle(p.vehicle, 'driver', scene);   // entrou: senta e fecha a porta
      }
    }
    if (footB) c.setNetState(foot.x, foot.y, foot.z, foot.h, foot.speed, foot.air);
  }

  /** O avião dele saiu de cena (ou ele desceu): o personagem volta para o mundo. */
  leaveCabin(id) {
    const p = this.players.get(id);
    if (!p?.cabin) return;
    p.cabin = null, p.onFoot = undefined;
    p.character.detach();
    this.#sceneFor(p)?.add(p.character.root);
    p.character.root.visible = false;              // o próximo pacote diz onde e se aparece
  }

  /** Nomes acima dos carros, ou da cabeça de quem está a pé (posição projetada na tela). */
  updateLabels(visible) {
    const cam = this.camera, w = innerWidth, h = innerHeight;
    for (const p of this.players.values()) {
      const el = p.label;
      const driver = p.passengerDriverId && this.players.get(p.passengerDriverId);
      const localVehicle = p.passengerDriverId && this.localDriverVehicles.get(p.passengerDriverId);
      const state = (p.boatRole && this.boat?.state) || driver?.proxy.state || (localVehicle && {
        x: localVehicle.root.position.x, z: localVehicle.root.position.z, groundY: localVehicle.root.position.y,
      }) || p.proxy.state;
      const air = this.aircraft?.positionOf(p.id);
      if (air) _v.set(air.x, air.y + 4, air.z);
      else if (p.onFoot && !driver) _v.set(p.foot.x, p.foot.y + p.character.height + 0.35, p.foot.z);
      else _v.set(state.x, (state.groundY || 0) + 2, state.z);   // no relevo e nos andares, em cima do carro (não enterrado)
      const dist = _v.distanceTo(cam.position);
      _v.project(cam);
      const show = visible && p.vehicle && p.snapshots.length && this.#here(p) && _v.z < 1 && dist < (air ? AIR_LABEL_RANGE : LABEL_RANGE);
      if (!show) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      el.style.display = '';
      el.style.transform = `translate(${((_v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - _v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
      el.style.opacity = String(Math.max(0.35, 1 - dist / (air ? AIR_LABEL_RANGE : LABEL_RANGE)));
    }
  }

  /**
   * Colisão simples entre o seu carro e os dos outros: cada carro vira dois círculos (frente e traseira);
   * quem está a pé é um círculo pequeno (o carro para em vez de atravessar a pessoa).
   * Só o seu carro é empurrado (cada cliente cuida do próprio), perdendo velocidade na direção do impacto.
   */
  collideLocal(state, config) {
    const own = bodyRadius(config);
    for (const p of this.players.values()) {
      if (!p.vehicle || p.passengerDriverId || p.boatRole || !p.snapshots.length || !this.#here(p)) continue;
      const o = p.proxy.state, other = bodyRadius(vehicleConfig(p.carId));
      for (const sa of [-1, 1]) {
        const ax = state.x + Math.sin(state.h) * CAR_HALF * sa, az = state.z + Math.cos(state.h) * CAR_HALF * sa;
        for (const sb of [-1, 1]) {
          if (p.noCar) break;                    // carro guardado na garagem: não está na rua
          pushCircle(state, ax, az, o.x + Math.sin(o.h) * CAR_HALF * sb, o.z + Math.cos(o.h) * CAR_HALF * sb, own + other);
        }
        if (p.onFoot) pushCircle(state, ax, az, p.foot.x, p.foot.z, own + PERSON_RADIUS);
      }
      // carreta do outro jogador: círculos ao longo dela contra os dois círculos do seu carro
      _rigPts.length = 0;
      this.#rigCircles(p, _rigPts);
      for (let i = 0; i < _rigPts.length; i += 2) {
        for (const sa of [-1, 1]) pushCircle(state, state.x + Math.sin(state.h) * CAR_HALF * sa, state.z + Math.cos(state.h) * CAR_HALF * sa, _rigPts[i], _rigPts[i + 1], own + 1.35);
      }
    }
  }

  /** Você a pé: não atravessa os carros (parados) nem as pessoas da sala. */
  collideBody(body) {
    for (const p of this.players.values()) {
      if (!p.vehicle || p.passengerDriverId || p.boatRole || !p.snapshots.length || !this.#here(p)) continue;
      if (!p.noCar) CollisionSystem.circleVsVehicle(body, PERSON_RADIUS, p.proxy.state, vehicleConfig(p.carId).bodyHalfSize);
      _rigPts.length = 0;
      this.#rigCircles(p, _rigPts);
      for (let i = 0; i < _rigPts.length; i += 2) pushCircle(body, body.x, body.z, _rigPts[i], _rigPts[i + 1], PERSON_RADIUS + 1.35);
      if (!p.onFoot) continue;
      let dx = body.x - p.foot.x, dz = body.z - p.foot.z;
      const d = Math.hypot(dx, dz), min = PERSON_RADIUS * 2;
      if (d >= min || d < 1e-4) continue;
      dx /= d, dz /= d;
      body.x += dx * (min - d);
      body.z += dz * (min - d);
    }
  }
}

/** Empurra o carro (state) para fora de um círculo: o ponto (ax, az) do carro contra (bx, bz). */
function pushCircle(state, ax, az, bx, bz, min) {
  let dx = ax - bx, dz = az - bz;
  const d = Math.hypot(dx, dz);
  if (d >= min || d < 1e-4) return;
  dx /= d, dz /= d;
  state.x += dx * (min - d);
  state.z += dz * (min - d);
  const vn = state.vx * dx + state.vz * dz;
  if (vn < 0) state.vx -= 1.4 * vn * dx, state.vz -= 1.4 * vn * dz, state.vx *= 0.85, state.vz *= 0.85;
}

/** Cor fixa e bem visível para cada jogador (a partir do id), evitando o vermelho do próprio jogador. */
function playerColor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${40 + (h % 280)}, 85%, 58%)`;
}
