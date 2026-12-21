import { Float32BufferAttribute, Group, Matrix4, Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { CollisionSystem } from './CollisionSystem.js';
import { signalPhaseAt } from '../environment/maps/city/StreetFurniture.js';
import { RouteDriver } from './RouteTraffic.js';

export const TRAFFIC = {
  TRAFFIC_ENABLED: true,
  MAX_TRAFFIC_VEHICLES: 8,
  TRAFFIC_SPAWN_DISTANCE: 45,
  TRAFFIC_SPAWN_MAX_DISTANCE: 180,
  TRAFFIC_DESPAWN_DISTANCE: 700,
  TRAFFIC_UPDATE_INTERVAL: 0.12,
  TRAFFIC_MIN_SPEED: 6,
  TRAFFIC_MAX_SPEED: 15,
  TRAFFIC_SAFE_DISTANCE: 8,
};

export const POOL_KEEP_MS = 60000;   // sem cidade por este tempo: o pool de carros do trânsito é liberado
const BRAKING = 4.2;
const _grad = { gx: 0, gz: 0 };
const LATERAL_ACCELERATION = 2.4;
const IMPACT_SPRING = 6;
const JUNCTION_STOP_OFFSET = 5;
const JUNCTION_APPROACH_DISTANCE = 22;
const TRAFFIC_VEHICLE_IDS = ['chevette', 'saveiro', 'gol_g5', 'astra'];
const WRAP = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const dampImpact = (impact, positionKey, velocityKey, dt) => {
  const position = impact[positionKey], velocity = impact[velocityKey];
  const coefficient = velocity + IMPACT_SPRING * position;
  const decay = Math.exp(-IMPACT_SPRING * dt);
  impact[positionKey] = (position + coefficient * dt) * decay;
  impact[velocityKey] = (velocity - IMPACT_SPRING * coefficient * dt) * decay;
};
const nextFrame = () => new Promise(resolve => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(resolve);
  else resolve();
});

export class TrafficSystem {
  constructor(scene, vehicleSystem) {
    this.scene = scene;
    this.vehicleSystem = vehicleSystem;
    this.map = null;
    this.slots = [];
    this.modelIds = [];
    this.trafficMaterials = new Set();
    this.trafficGeometries = new Set();
    this.drivableEdges = [];
    this.spawnTimer = 0;
    this.elapsed = 0;
    this.junctionOwners = new Int32Array(0);
    this.raceActive = false;
    this.routes = null;                 // mapas sem malha de ruas (rodovia): rotas prontas, ver RouteTraffic.js
    this.driver = new RouteDriver(this);
  }

  /** Tira um carro da rua (usado pelo trânsito por rotas). */
  release(car) { this.#deactivateCar(car); }

  /** Mola de impacto (usada pelo trânsito por rotas). */
  damp(impact, positionKey, velocityKey, dt) { dampImpact(impact, positionKey, velocityKey, dt); }

  /** Suspende apenas o trânsito convencional enquanto o jogador participa de uma corrida. */
  setRaceActive(active) {
    if (this.raceActive === active) return;
    this.raceActive = active;
    this.spawnTimer = 0;
    if (active) this.#deactivate();
  }

  async setMap(map) {
    clearTimeout(this.releaseTimer);
    this.#deactivate();
    this.map = null;
    this.routes = null;
    this.junctionOwners = new Int32Array(0);

    if (!TRAFFIC.TRAFFIC_ENABLED) {
      this.#releasePool();
      return;
    }
    if (!map?.network && map?.trafficRoutes) {
      this.routes = map.trafficRoutes();
      if (!this.slots.length) await this.#createPool();
      await this.#ensureTruck();
      this.map = map;
      this.spawnTimer = 0;
      return;
    }
    if (!map?.network) {
      // mapa sem ruas (circuito): o pool fica um tempo na memória; voltar à cidade não baixa os 4 modelos de novo
      this.releaseTimer = setTimeout(() => this.#releasePool(), POOL_KEEP_MS);
      return;
    }

    this.edgesById = map.network.edges.map((edge, id) => {
      const road = map.network.roads[id];
      return road && road.c !== 7 && edge.L > 25 ? { ...edge, id, road } : null;
    });
    this.drivableEdges = this.edgesById.filter(Boolean);
    if (!this.drivableEdges.length) return;
    this.junctionOwners = new Int32Array(map.network.adjacency.length);
    this.junctionOwners.fill(-1);

    if (!this.slots.length) await this.#createPool();
    this.map = map;
    this.spawnTimer = 0;
  }

  /**
   * @param focus  onde nascem e somem os carros (o observador)
   * @param player o jogador na rua (estado do carro ou corpo da pessoa), para o trânsito frear antes dele; null fora da rua
   */
  update(dt, focus, player = null) {
    const map = this.map;
    if (!map || !TRAFFIC.TRAFFIC_ENABLED || this.raceActive) return;
    this.elapsed += dt;
    this.player = player;
    if (this.routes) return this.driver.update(dt, focus, player);

    const maxDistance2 = TRAFFIC.TRAFFIC_DESPAWN_DISTANCE ** 2;
    let activeCount = 0;
    for (const car of this.slots) {
      if (!car.active) continue;
      const dx = car.state.x - focus.x, dz = car.state.z - focus.z;
      // estado inválido (NaN) ou longe demais: sai da rua (um carro com NaN contaminaria quem batesse nele)
      if (!(dx * dx + dz * dz <= maxDistance2) || !Number.isFinite(car.speed)) {
        this.#deactivateCar(car);
        continue;
      }
      activeCount++;
      car.distance2 = dx * dx + dz * dz;
      const tier = car.distance2 < 180 ** 2 ? 0 : car.distance2 < 420 ** 2 ? 1 : 2;
      car.aiTimer += dt;
      if (car.aiTimer >= car.aiInterval[tier]) {
        const aiDt = car.aiTimer;
        car.aiTimer = 0;
        this.#think(car, aiDt);
      }
      this.#move(car, dt);
    }

    if (activeCount >= Math.min(TRAFFIC.MAX_TRAFFIC_VEHICLES, this.slots.length)) return;
    this.spawnTimer += dt;
    if (this.spawnTimer >= 0.8) {
      this.spawnTimer = 0;
      const car = this.slots.find(slot => !slot.active && !slot.truck);
      if (car && this.#spawn(car, focus)) car.active = true;
    }
  }

  collideVehicle(state, vehicleConfig = VEHICLES.chevette) {
    if (this.raceActive) return;
    const halfSize = vehicleConfig.bodyHalfSize || [0.9, 2.2];
    for (const car of this.slots) {
      if (!car.active) continue;
      if (car.route && Math.abs(car.y - (state.groundY ?? 0)) > 2.6) continue;   // viaduto por cima ou por baixo
      const other = car.state;
      const contact = CollisionSystem.vehicleVsVehicle(state, halfSize, other, car.halfSize);
      if (!contact) continue;
      const beforeX = other.x, beforeZ = other.z, beforeVx = other.vx, beforeVz = other.vz, beforeR = other.r || 0;
      CollisionSystem.resolveVehicleContact(state, vehicleConfig.physics, other, VEHICLES[car.vehicleId].physics, contact);
      const heading = other.h, hx = Math.sin(heading), hz = Math.cos(heading);
      const alongRoad = Math.min(TRAFFIC.TRAFFIC_MAX_SPEED, Math.max(0, other.vx * hx + other.vz * hz));   // (o nome errado dava NaN e a tela ficava preta)
      // jogador na frente do carro do trânsito: a batida só tira velocidade dele. Se a velocidade pós-batida virasse
      // a do trajeto, a mola de impacto levava o carro de volta ao trajeto em cima do jogador e os dois aceleravam juntos
      const playerAhead = (state.x - other.x) * hx + (state.z - other.z) * hz > 0;
      car.speed = playerAhead ? Math.min(car.speed, alongRoad) : alongRoad;
      car.targetSpeed = Math.min(car.targetSpeed, car.speed);
      car.impact.x += other.x - beforeX;
      car.impact.z += other.z - beforeZ;
      car.impact.vx = other.vx - Math.sin(heading) * car.speed;
      car.impact.vz = other.vz - Math.cos(heading) * car.speed;
      car.impact.yawRate += other.r - beforeR;
      car.root.position.set(other.x, car.route ? car.y : this.map.surfaceHeight?.(other.x, other.z) ?? 0, other.z);
      state.vf = state.vx * Math.sin(state.h) + state.vz * Math.cos(state.h);
    }
  }

  /** Tira os carros do trânsito perto de um ponto (grid de largada das corridas). */
  clearNear(x, z, radius) {
    for (const car of this.slots) {
      if (car.active && (car.state.x - x) ** 2 + (car.state.z - z) ** 2 < radius * radius) this.#deactivateCar(car);
    }
  }

  collideBody(body, radius = 0.45) {
    if (this.raceActive) return;
    for (const car of this.slots) {
      if (!car.active) continue;
      if (car.route && Math.abs(car.y - (body.y ?? 0)) > 2.6) continue;
      const dx = body.x - car.state.x, dz = body.z - car.state.z;
      if (dx * dx + dz * dz > (car.halfSize[1] + radius + 1) ** 2) continue;
      CollisionSystem.circleVsVehicle(body, radius, car.state, car.halfSize);
    }
  }

  async #createPool() {
    const ids = TRAFFIC_VEHICLE_IDS.filter(id => VEHICLES[id]).slice(0, TRAFFIC.MAX_TRAFFIC_VEHICLES);
    const models = new Map();
    try {
      for (const id of ids) models.set(id, await this.vehicleSystem.acquireModel(id));
    } catch (error) {
      for (const id of models.keys()) this.vehicleSystem.releaseModel(id);
      throw error;
    }

    this.modelIds = ids;
    const glassMaterials = new Map();
    const modelsById = new Map();
    for (let i = 0; i < TRAFFIC.MAX_TRAFFIC_VEHICLES; i++) {
      const id = ids[i % ids.length], config = VEHICLES[id];
      const root = new Group();
      if (!modelsById.has(id)) {
        if (modelsById.size) await nextFrame();
        modelsById.set(id, this.#createTemplate(models.get(id), config, glassMaterials));
      }
      const model = modelsById.get(id).clone(true);
      const wheels = Object.values(config.wheels || {}).map(name => model.getObjectByName(name)).filter(Boolean);
      root.add(model);
      root.traverse(object => {
        object.layers.set(RENDER_LAYERS.VEHICLE);
        if (object.isMesh) object.castShadow = false;
      });
      root.visible = false;
      this.scene.add(root);
      this.slots.push({
        id: i,
        vehicleId: id,
        root,
        wheels,
        halfSize: config.bodyHalfSize || [0.9, 2.2],
        active: false,
        state: { x: 0, z: 0, h: 0, vx: 0, vz: 0, vf: 0, r: 0 },
        impact: { x: 0, z: 0, vx: 0, vz: 0, heading: 0, yawRate: 0 },
        edge: null,
        direction: 1,
        progress: 0,
        nextEdge: null,
        nextDirection: 1,
        nextConnector: null,
        speed: 0,
        targetSpeed: 0,
        cruiseSpeed: 0,
        acceleration: 0,
        safeDistance: 0,
        reaction: 0,
        wheelSpin: 0,
        aiTimer: 0,
        aiInterval: [TRAFFIC.TRAFFIC_UPDATE_INTERVAL, 0.35, 0.8],
        distance2: Infinity,
        junctionPause: 0,
        turnBias: 0,
        connector: null,
        connectorProgress: 0,
        waitingNode: -1,
        waitingSince: Infinity,
        reservedNode: -1,
        clearanceNode: -1,
        clearanceRemaining: 0,
        stopAtNode: false,
      });
    }
  }

  /** Um caminhão para as rotas do posto (só em mapas com rotas; falhou ao carregar: segue sem caminhão). */
  async #ensureTruck() {
    if (this.slots.some(slot => slot.truck)) return;
    try {
      const id = 'actros', config = VEHICLES[id];
      if (!config) return;
      const gltf = await this.vehicleSystem.acquireModel(id);
      this.modelIds.push(id);
      const root = new Group(), model = this.#createTemplate(gltf, config, new Map()).clone(true);
      const wheels = Object.values(config.wheels || {}).map(name => model.getObjectByName(name)).filter(Boolean);
      root.add(model);
      root.traverse(object => {
        object.layers.set(RENDER_LAYERS.VEHICLE);
        if (object.isMesh) object.castShadow = false;
      });
      root.visible = false;
      this.scene.add(root);
      const slot = {
        id: this.slots.length, vehicleId: id, truck: true, root, wheels, halfSize: config.bodyHalfSize || [1.3, 3.4], active: false,
        state: { x: 0, z: 0, h: 0, vx: 0, vz: 0, vf: 0, r: 0 }, impact: { x: 0, z: 0, vx: 0, vz: 0, heading: 0, yawRate: 0 },
        edge: null, direction: 1, progress: 0, nextEdge: null, nextDirection: 1, nextConnector: null, speed: 0, targetSpeed: 0, cruiseSpeed: 0,
        acceleration: 0, safeDistance: 0, reaction: 0, wheelSpin: 0, aiTimer: 0, aiInterval: [TRAFFIC.TRAFFIC_UPDATE_INTERVAL, 0.35, 0.8],
        distance2: Infinity, junctionPause: 0, turnBias: 0, connector: null, connectorProgress: 0, waitingNode: -1, waitingSince: Infinity,
        reservedNode: -1, clearanceNode: -1, clearanceRemaining: 0, stopAtNode: false,
      };
      this.slots.push(slot);
    } catch (error) {
      console.warn('Caminhão do trânsito indisponível:', error);
    }
  }

  #createTemplate(gltf, config, glassMaterials) {
    const model = gltf.scene.clone(true);
    model.updateMatrixWorld(true);
    const inverseRoot = new Matrix4().copy(model.matrixWorld).invert();
    const moving = new Set();
    for (const name of Object.values(config.wheels || {})) {
      for (let object = model.getObjectByName(name); object && object !== model; object = object.parent) moving.add(object);
    }

    const glass = material => {
      if (!material.transmission) return material;
      if (!glassMaterials.has(material)) {
        const copy = material.clone();
        copy.transmission = 0;
        if (!copy.transparent) copy.transparent = true, copy.opacity = Math.min(copy.opacity, 0.5);
        copy.needsUpdate = true;
        glassMaterials.set(material, copy);
        this.trafficMaterials.add(copy);
      }
      return glassMaterials.get(material);
    };
    const byMaterial = new Map(), staticMeshes = [];
    model.traverse(object => {
      if (object.isMesh && !moving.has(object) && !Array.isArray(object.material)) staticMeshes.push(object);
    });

    for (const object of staticMeshes) {
      const material = glass(object.material);
      const geometry = object.geometry.clone();
      for (const name of Object.keys(geometry.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') geometry.deleteAttribute(name);
      }
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const uv = geometry.attributes.uv;
      if (uv) {
        const values = new Float32Array(uv.count * 2);
        for (let i = 0; i < uv.count; i++) {
          values[i * 2] = uv.getX(i);
          values[i * 2 + 1] = uv.getY(i);
        }
        geometry.setAttribute('uv', new Float32BufferAttribute(values, 2));
      } else {
        geometry.setAttribute('uv', new Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
      }
      geometry.applyMatrix4(new Matrix4().multiplyMatrices(inverseRoot, object.matrixWorld));
      const geometries = byMaterial.get(material);
      geometries ? geometries.push(geometry) : byMaterial.set(material, [geometry]);
      object.removeFromParent();
    }

    for (const [material, geometries] of byMaterial) {
      const geometry = mergeGeometries(geometries, false);
      geometries.forEach(part => part.dispose());
      if (!geometry) throw new Error(`Failed to merge traffic vehicle geometry for ${config.name}`);
      geometry.computeBoundingSphere();
      this.trafficGeometries.add(geometry);
      const mesh = new Mesh(geometry, material);
      mesh.name = 'TrafficMergedMesh';
      model.add(mesh);
    }
    return model;
  }

  #releasePool() {
    for (const car of this.slots) car.root.removeFromParent();
    this.slots.length = 0;
    for (const material of this.trafficMaterials) material.dispose();
    this.trafficMaterials.clear();
    for (const geometry of this.trafficGeometries) geometry.dispose();
    this.trafficGeometries.clear();
    for (const id of this.modelIds) this.vehicleSystem.releaseModel(id);
    this.modelIds.length = 0;
    this.drivableEdges.length = 0;
    this.edgesById = [];
  }

  #deactivate() {
    for (const car of this.slots) this.#deactivateCar(car);
  }

  #deactivateCar(car) {
    this.#releaseJunction(car);
    car.active = false;
    car.root.visible = false;
    car.impact.x = car.impact.z = car.impact.vx = car.impact.vz = car.impact.heading = car.impact.yawRate = 0;
    car.state.r = 0;
    car.edge = car.nextEdge = car.connector = null;
    car.route = null;
    car.waitingNode = car.reservedNode = car.clearanceNode = -1;
  }

  #spawn(car, focus) {
    const network = this.map.network;
    let origin = network.project(focus.x, focus.z);
    if (!origin || !this.edgesById[origin.e]) origin = network.nearestDrivable(focus.x, focus.z);
    if (!origin || !this.edgesById[origin.e]) return false;

    for (let attempt = 0; attempt < 36; attempt++) {
      const direction = Math.random() < 0.5 ? -1 : 1;
      const turnBias = Math.random() * 2 - 1;
      const distance = TRAFFIC.TRAFFIC_SPAWN_DISTANCE
        + Math.random() * (TRAFFIC.TRAFFIC_SPAWN_MAX_DISTANCE - TRAFFIC.TRAFFIC_SPAWN_DISTANCE);
      const candidate = this.#walk(origin.e, origin.pos, direction, distance, turnBias);
      if (!candidate) continue;
      const edge = candidate.edge;
      const point = this.#sample(edge, candidate.direction, candidate.progress);
      const dx = point.x - focus.x, dz = point.z - focus.z, distance2 = dx * dx + dz * dz;
      if (distance2 < TRAFFIC.TRAFFIC_SPAWN_DISTANCE ** 2 || distance2 > TRAFFIC.TRAFFIC_SPAWN_MAX_DISTANCE ** 2) continue;
      if (this.map.isOutside?.(point.x, point.z) || !network.isOnRoad(point.x, point.z)) continue;
      if (!this.#spawnSectorAvailable(point.x, point.z, focus, car)) continue;

      car.edge = edge;
      car.direction = candidate.direction;
      car.progress = candidate.progress;
      car.nextEdge = null;
      car.nextConnector = null;
      car.connector = null;
      car.connectorProgress = 0;
      car.speed = 0;
      car.targetSpeed = 0;
      car.impact.x = car.impact.z = car.impact.vx = car.impact.vz = car.impact.heading = car.impact.yawRate = 0;
      car.state.r = 0;
      car.cruiseSpeed = TRAFFIC.TRAFFIC_MIN_SPEED
        + Math.random() * (TRAFFIC.TRAFFIC_MAX_SPEED - TRAFFIC.TRAFFIC_MIN_SPEED);
      car.acceleration = 1.2 + Math.random() * 0.8;
      car.accel = car.acceleration, car.brake = BRAKING, car.grade = 0;   // na rampa (relevo) mudam em #think
      car.safeDistance = TRAFFIC.TRAFFIC_SAFE_DISTANCE + Math.random() * 3;
      car.reaction = 0.7 + Math.random() * 0.35;
      car.aiTimer = 0;
      car.junctionPause = 0;
      car.turnBias = turnBias;
      car.waitingNode = car.reservedNode = car.clearanceNode = -1;
      car.waitingSince = Infinity;
      car.clearanceRemaining = 0;
      car.stopAtNode = false;
      car.wheelSpin = 0;
      car.active = true;
      car.root.visible = true;
      car.state.h = point.h;
      this.#place(car, point);
      return true;
    }
    return false;
  }

  #spawnSectorAvailable(x, z, focus, car) {
    const angle = Math.atan2(x - focus.x, z - focus.z);
    for (const other of this.slots) {
      if (other === car || !other.active) continue;
      const dx = other.state.x - x, dz = other.state.z - z;
      if (dx * dx + dz * dz < 24 ** 2) return false;
      const otherAngle = Math.atan2(other.state.x - focus.x, other.state.z - focus.z);
      if (Math.abs(WRAP(angle - otherAngle)) < 0.25) return false;
    }
    return true;
  }

  #walk(edgeId, progress, direction, distance, turnBias) {
    let edge = this.edgesById[edgeId];
    if (!edge) return null;
    for (let hops = 0; hops < 64; hops++) {
      const available = direction > 0 ? edge.L - progress : progress;
      if (distance <= available) return { edge, direction, progress: progress + direction * distance };
      distance -= available;
      const node = direction > 0 ? edge.b : edge.a;
      const next = this.#chooseNext(edge, node, turnBias);
      if (!next) return null;
      edge = next.edge;
      direction = next.direction;
      progress = direction > 0 ? 0 : edge.L;
    }
    return null;
  }

  #think(car, dt) {
    const edge = car.edge;
    if (!edge) return;
    this.#prepareNext(car);
    const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
    const lookDistance = Math.min(14, Math.max(5, car.speed * 0.9));
    const look = this.#sampleAhead(car, lookDistance);
    const curvature = Math.abs(WRAP(look.h - car.state.h)) / lookDistance;
    let target = car.cruiseSpeed;
    // relevo: a rampa na direção do carro (+ = subida). Subindo, cruzeiro e aceleração menores; descendo, um pouco
    // mais devagar e freando menos (a gravidade empurra). Mapa plano: tudo como sempre
    const T = this.map.terrain;
    if (T?.active) {
      const g = T.gradientAt(car.state.x, car.state.z, _grad), grade = g.gx * Math.sin(car.state.h) + g.gz * Math.cos(car.state.h);
      car.grade = grade;
      car.accel = clamp(car.acceleration - 9.81 * grade * 0.6, 0.25, 3);
      car.brake = Math.max(2, BRAKING - 9.81 * Math.max(0, -grade));
      target *= grade > 0 ? clamp(1 - 1.5 * grade, 0.55, 1) : clamp(1 + 0.6 * grade, 0.8, 1);
    }
    if (curvature > 0.01) target = Math.min(target, Math.sqrt(LATERAL_ACCELERATION / curvature));
    if (car.nextConnector && remaining < JUNCTION_APPROACH_DISTANCE) target = Math.min(target, car.nextConnector.speedLimit);

    const node = car.direction > 0 ? edge.b : edge.a;
    const approaching = remaining <= Math.max(JUNCTION_APPROACH_DISTANCE, car.speed * car.reaction + JUNCTION_STOP_OFFSET + 3);
    const signal = approaching ? this.#signalConstraint(car, node, remaining) : null;
    car.stopAtNode = !!signal?.mustStop;
    if (approaching && !car.stopAtNode && !this.#requestJunction(car, node)) car.stopAtNode = true;
    if (approaching && car.stopAtNode) {
      const stopDistance = Math.max(0, remaining - JUNCTION_STOP_OFFSET);
      target = Math.min(target, Math.sqrt(2 * (car.brake || BRAKING) * stopDistance));
    }
    if (car.junctionPause > 0) target = 0;
    target = Math.min(target, this.#leadSpeed(car));
    car.targetSpeed = Math.max(0, target);
  }

  #prepareNext(car) {
    if (car.nextEdge || car.connector) return;
    const edge = car.edge;
    const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
    if (remaining > Math.max(JUNCTION_APPROACH_DISTANCE, car.speed * 1.5 + 6)) return;
    const node = car.direction > 0 ? edge.b : edge.a;
    const next = this.#chooseNext(edge, node, car.turnBias);
    if (!next) return;
    car.nextEdge = next.edge;
    car.nextDirection = next.direction;
    car.nextConnector = this.#createConnector(edge, car.direction, next.edge, next.direction, car.halfSize[0]);
  }

  #createConnector(from, fromDirection, to, toDirection, halfWidth) {
    const startProgress = fromDirection > 0 ? from.L : 0;
    const endProgress = toDirection > 0 ? 0 : to.L;
    const start = this.#sample(from, fromDirection, startProgress, halfWidth);
    const end = this.#sample(to, toDirection, endProgress, halfWidth);
    const turn = WRAP(end.h - start.h);
    const chord = Math.hypot(end.x - start.x, end.z - start.z);
    if (chord < 0.05 && Math.abs(turn) < 0.05) {
      return { x0: start.x, z0: start.z, x1: start.x, z1: start.z, x2: end.x, z2: end.z, x3: end.x, z3: end.z, h: start.h, arc: new Float32Array(17), length: 0, speedLimit: Infinity };
    }

    const handle = clamp(chord * 0.42, 1.5, 7);
    const x0 = start.x, z0 = start.z;
    const x1 = x0 + Math.sin(start.h) * handle, z1 = z0 + Math.cos(start.h) * handle;
    const x3 = end.x, z3 = end.z;
    const x2 = x3 - Math.sin(end.h) * handle, z2 = z3 - Math.cos(end.h) * handle;
    const arc = new Float32Array(17);
    let previousX = x0, previousZ = z0;
    for (let i = 1; i < arc.length; i++) {
      const t = i / (arc.length - 1), u = 1 - t;
      const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
      const z = u * u * u * z0 + 3 * u * u * t * z1 + 3 * u * t * t * z2 + t * t * t * z3;
      arc[i] = arc[i - 1] + Math.hypot(x - previousX, z - previousZ);
      previousX = x;
      previousZ = z;
    }
    const length = arc[arc.length - 1];
    const radius = length / Math.max(0.12, Math.abs(turn));
    return { x0, z0, x1, z1, x2, z2, x3, z3, h: start.h, arc, length, speedLimit: Math.sqrt(LATERAL_ACCELERATION * radius) };
  }

  #sampleConnector(connector, distance) {
    if (connector.length === 0) return { x: connector.x3, z: connector.z3, h: connector.h };
    const arc = connector.arc;
    const d = clamp(distance, 0, connector.length);
    let low = 0, high = arc.length - 1;
    while (low < high - 1) {
      const mid = (low + high) >> 1;
      if (arc[mid] <= d) low = mid;
      else high = mid;
    }
    const span = arc[low + 1] - arc[low] || 1;
    const t = (low + (d - arc[low]) / span) / (arc.length - 1), u = 1 - t;
    const x = u * u * u * connector.x0 + 3 * u * u * t * connector.x1 + 3 * u * t * t * connector.x2 + t * t * t * connector.x3;
    const z = u * u * u * connector.z0 + 3 * u * u * t * connector.z1 + 3 * u * t * t * connector.z2 + t * t * t * connector.z3;
    const dx = 3 * u * u * (connector.x1 - connector.x0) + 6 * u * t * (connector.x2 - connector.x1) + 3 * t * t * (connector.x3 - connector.x2);
    const dz = 3 * u * u * (connector.z1 - connector.z0) + 6 * u * t * (connector.z2 - connector.z1) + 3 * t * t * (connector.z3 - connector.z2);
    return { x, z, h: Math.atan2(dx, dz) };
  }

  #requestJunction(car, node) {
    if (car.reservedNode === node) return true;
    if (car.reservedNode >= 0) return false;
    if (car.waitingNode !== node) {
      car.waitingNode = node;
      car.waitingSince = this.elapsed;
    }
    const owner = this.junctionOwners[node];
    if (owner >= 0 && owner !== car.id) return false;
    for (const other of this.slots) {
      if (other === car || !other.active || other.waitingNode !== node) continue;
      if (other.waitingSince < car.waitingSince || (other.waitingSince === car.waitingSince && other.id < car.id)) return false;
    }
    this.junctionOwners[node] = car.id;
    car.reservedNode = node;
    car.waitingNode = -1;
    car.waitingSince = Infinity;
    return true;
  }

  #releaseJunction(car) {
    if (car.reservedNode >= 0 && this.junctionOwners[car.reservedNode] === car.id) this.junctionOwners[car.reservedNode] = -1;
    car.reservedNode = -1;
    car.waitingNode = -1;
    car.waitingSince = Infinity;
  }

  #advanceClearance(car, distance) {
    if (car.clearanceNode < 0) return;
    car.clearanceRemaining -= distance;
    if (car.clearanceRemaining <= 0) {
      this.#releaseJunction(car);
      car.clearanceNode = -1;
      car.clearanceRemaining = 0;
    }
  }

  #signalConstraint(car, node, remaining) {
    const signals = this.map.furniture?.signals;
    if (!signals?.length) return null;
    for (const signal of signals) {
      if (signal.edge !== car.edge.id || signal.node !== node || signal.direction !== car.direction) continue;
      const phase = signalPhaseAt(this.map.furniture.time.value, signal.group);
      if (phase === 'green') return null;
      const stopDistance = Math.max(0, remaining - JUNCTION_STOP_OFFSET);
      const canStop = car.speed * car.speed / (2 * (car.brake || BRAKING)) <= stopDistance;
      if (phase === 'yellow' && !canStop) return { mustStop: false };
      return { mustStop: true, speed: Math.sqrt(2 * (car.brake || BRAKING) * stopDistance) };
    }
    return null;
  }

  #chooseNext(edge, node, turnBias = 0) {
    const candidates = this.map.network.adjacency[node]
      .map(id => this.edgesById[id])
      .filter(candidate => candidate && (candidate.id !== edge.id || this.map.network.adjacency[node].length === 1));
    if (!candidates.length) return { edge, direction: edge.a === node ? 1 : -1 };
    const incoming = this.#headingAtNode(edge, node, false);
    let best = null, bestScore = -Infinity;
    for (const candidate of candidates) {
      const direction = candidate.a === node ? 1 : -1;
      const outgoing = this.#headingAtNode(candidate, node, true);
      const turn = WRAP(outgoing - incoming);
      if (Math.abs(turn) > 2.7 && candidates.length > 1) continue;
      const score = -Math.abs(turn) * 0.25 + turnBias * Math.sign(turn) * 0.45;
      if (score > bestScore) best = { edge: candidate, direction }, bestScore = score;
    }
    return best || { edge: candidates[0], direction: candidates[0].a === node ? 1 : -1 };
  }

  #headingAtNode(edge, node, outgoing) {
    const direction = edge.a === node ? 1 : -1;
    const progress = outgoing
      ? direction > 0 ? 0 : edge.L
      : direction > 0 ? edge.L : 0;
    return this.#sample(edge, direction, progress).h;
  }

  #leadSpeed(car) {
    const { x, z, h } = car.state, fx = Math.sin(h), fz = Math.cos(h);
    let target = Infinity;
    for (const other of this.slots) {
      if (other === car || !other.active) continue;
      const dx = other.state.x - x, dz = other.state.z - z;
      const ahead = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
      const samePath = (other.edge === car.edge && other.direction === car.direction)
        || (car.nextEdge === other.edge && car.nextDirection === other.direction)
        || (other.nextEdge === car.edge && other.nextDirection === car.direction);
      if (!samePath || ahead <= 0 || ahead > car.safeDistance + car.speed * car.reaction + car.speed * car.speed / (2 * (car.brake || BRAKING)) + other.halfSize[1] || lateral > 2.2) continue;
      if (Math.cos(other.state.h - h) < 0.65) continue;
      const gap = ahead - car.halfSize[1] - other.halfSize[1];
      const available = Math.max(0, gap - car.safeDistance);
      const brakingTarget = Math.sqrt(other.speed * other.speed + 2 * (car.brake || BRAKING) * available);
      const reactionTarget = Math.max(0, other.speed + (gap - car.safeDistance - car.speed * car.reaction) * 0.75);
      target = Math.min(target, brakingTarget, reactionTarget);
    }
    // o jogador na frente, na faixa (parado, atravessado ou de frente): freia e para antes dele; encostado, não
    // empurra (antes o carro do trânsito voltava a acelerar depois da batida e levava o jogador de ré)
    const p = this.player;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) {
      const dx = p.x - x, dz = p.z - z, ahead = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
      const reach = car.safeDistance + car.speed * car.reaction + car.speed * car.speed / (2 * (car.brake || BRAKING)) + 2.5;
      if (ahead > 0 && ahead < reach + car.halfSize[1] && lateral < 2.4) {
        const gap = ahead - car.halfSize[1] - 2.2;   // até 2,2 m de meio comprimento do carro do jogador
        target = Math.min(target, Math.sqrt(2 * (car.brake || BRAKING) * Math.max(0, gap - 1.5)));
      }
    }
    return target;
  }

  #move(car, dt) {
    if (car.junctionPause > 0) car.junctionPause = Math.max(0, car.junctionPause - dt);
    const braking = car.targetSpeed < car.speed;
    const rate = braking ? car.brake || BRAKING : car.accel || car.acceleration;
    car.speed += clamp(car.targetSpeed - car.speed, -rate * dt, rate * dt);

    let distance = car.speed * dt;
    let transitions = 0;
    while (distance > 1e-5 && car.edge && transitions++ < 4) {
      if (car.connector) {
        const available = car.connector.length - car.connectorProgress;
        const step = Math.min(distance, Math.max(0, available));
        car.connectorProgress += step;
        this.#advanceClearance(car, step);
        distance -= step;
        if (car.connectorProgress + 1e-5 < car.connector.length) break;
        car.edge = car.nextEdge;
        car.direction = car.nextDirection;
        car.progress = car.direction > 0 ? 0 : car.edge.L;
        car.nextEdge = car.nextConnector = car.connector = null;
        car.connectorProgress = 0;
        car.stopAtNode = false;
        continue;
      }

      const edge = car.edge;
      const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
      if (distance <= remaining) {
        const node = car.direction > 0 ? edge.b : edge.a;
        const stopLineDistance = Math.max(0, remaining - JUNCTION_STOP_OFFSET);
        if ((car.reservedNode !== node || car.stopAtNode) && distance >= stopLineDistance) {
          car.progress += car.direction * stopLineDistance;
          this.#advanceClearance(car, stopLineDistance);
          car.speed = 0;
          distance = 0;
          break;
        }
        car.progress += car.direction * distance;
        this.#advanceClearance(car, distance);
        distance = 0;
        continue;
      }

      const node = car.direction > 0 ? edge.b : edge.a;
      if (car.reservedNode !== node || car.stopAtNode) {
        const toStopLine = Math.max(0, remaining - JUNCTION_STOP_OFFSET);
        const step = Math.min(distance, toStopLine);
        car.progress += car.direction * step;
        this.#advanceClearance(car, step);
        distance = 0;
        if (step >= toStopLine - 1e-5) car.speed = 0;
        break;
      }

      this.#prepareNext(car);
      if (!car.nextEdge || !car.nextConnector) {
        car.speed = 0;
        distance = 0;
        break;
      }
      distance -= remaining;
      car.progress = car.direction > 0 ? edge.L : 0;
      car.clearanceNode = node;
      car.clearanceRemaining = car.halfSize[1] + 1.5;
      car.connector = car.nextConnector;
      car.nextConnector = null;
      car.connectorProgress = 0;
    }

    this.#prepareNext(car);
    this.#place(car, this.#sampleAhead(car, 0), dt);
    car.state.vx = Math.sin(car.state.h) * car.speed + car.impact.vx;
    car.state.vz = Math.cos(car.state.h) * car.speed + car.impact.vz;
    car.state.vf = car.state.vx * Math.sin(car.state.h) + car.state.vz * Math.cos(car.state.h);
    car.state.r = car.impact.yawRate;
    car.wheelSpin += car.speed * dt / 0.32;
    for (const wheel of car.wheels) wheel.rotation.x = car.wheelSpin;
    const steer = clamp(WRAP(this.#sampleAhead(car, 8).h - car.state.h), -0.5, 0.5);
    for (let i = 0; i < car.wheels.length; i++) {
      if (i < 2) car.wheels[i].rotation.y = -steer;
    }
  }

  #sampleAhead(car, distance) {
    if (car.connector) {
      const available = car.connector.length - car.connectorProgress;
      if (distance <= available) return this.#sampleConnector(car.connector, car.connectorProgress + distance);
      const nextProgress = car.nextDirection > 0 ? 0 : car.nextEdge.L;
      return this.#sample(car.nextEdge, car.nextDirection, nextProgress + car.nextDirection * (distance - available), car.halfSize[0]);
    }
    const edge = car.edge;
    const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
    if (distance <= remaining) return this.#sample(edge, car.direction, car.progress + car.direction * distance, car.halfSize[0]);
    if (!car.nextEdge || !car.nextConnector) return this.#sample(edge, car.direction, car.direction > 0 ? edge.L : 0, car.halfSize[0]);
    const connectorDistance = distance - remaining;
    if (connectorDistance <= car.nextConnector.length) return this.#sampleConnector(car.nextConnector, connectorDistance);
    const nextProgress = car.nextDirection > 0 ? 0 : car.nextEdge.L;
    return this.#sample(car.nextEdge, car.nextDirection, nextProgress + car.nextDirection * (connectorDistance - car.nextConnector.length), car.halfSize[0]);
  }

  #sample(edge, direction, progress, vehicleHalfWidth = 0.9) {
    const distance = clamp(progress, 0, edge.L);
    const acc = edge.acc, points = edge.P;
    let low = 0, high = acc.length - 1;
    while (low < high - 1) {
      const mid = (low + high) >> 1;
      if (acc[mid] <= distance) low = mid;
      else high = mid;
    }
    const span = acc[low + 1] - acc[low] || 1;
    const t = clamp((distance - acc[low]) / span, 0, 1);
    const x0 = points[low * 2], z0 = points[low * 2 + 1];
    const dx = points[low * 2 + 2] - x0, dz = points[low * 2 + 3] - z0;
    const heading0 = Math.atan2(dx * direction, dz * direction);
    let heading1 = heading0;
    if (direction > 0 && low + 2 < acc.length) {
      heading1 = Math.atan2((points[low * 2 + 4] - points[low * 2 + 2]) * direction, (points[low * 2 + 5] - points[low * 2 + 3]) * direction);
    } else if (direction < 0 && low > 0) {
      heading1 = Math.atan2(points[low * 2 - 2] - points[low * 2], points[low * 2 - 1] - points[low * 2 + 1]);
    }
    const smooth = t * t * (3 - 2 * t);
    const heading = direction > 0
      ? heading0 + WRAP(heading1 - heading0) * smooth
      : heading1 + WRAP(heading0 - heading1) * smooth;
    const halfWidth = this.map.network.halfWidths[edge.road.c] || 2;
    const lane = Math.min(1.65, halfWidth * 0.5, Math.max(0, halfWidth - vehicleHalfWidth - 0.25));
    return {
      x: x0 + dx * t + Math.cos(heading) * lane,
      z: z0 + dz * t - Math.sin(heading) * lane,
      h: heading,
    };
  }

  #place(car, point, dt = 0.12) {
    const impact = car.impact;
    if (dt > 0) {
      dampImpact(impact, 'x', 'vx', dt);
      dampImpact(impact, 'z', 'vz', dt);
      dampImpact(impact, 'heading', 'yawRate', dt);
    }
    const state = car.state;
    state.x = point.x + impact.x;
    state.z = point.z + impact.z;
    state.h = point.h + impact.heading;
    car.root.position.set(state.x, this.map.surfaceHeight?.(state.x, state.z) ?? 0, state.z);
    car.root.rotation.y = state.h;
    const T = this.map.terrain;
    if (T?.active) {
      // relevo: inclinado pela rampa sob as rodas (frente-trás e de um lado ao outro)
      const fx = Math.sin(state.h), fz = Math.cos(state.h), L = car.halfSize[1] * 0.75, W = car.halfSize[0] * 0.9;
      const hf = T.heightAt(state.x + fx * L, state.z + fz * L), hr = T.heightAt(state.x - fx * L, state.z - fz * L);
      const hl = T.heightAt(state.x + fz * W, state.z - fx * W), hd = T.heightAt(state.x - fz * W, state.z + fx * W);
      car.root.rotation.order = 'YXZ';
      car.root.rotation.x = -Math.atan2(hf - hr, 2 * L);
      car.root.rotation.z = Math.atan2(hl - hd, 2 * W);
    }
  }
}
