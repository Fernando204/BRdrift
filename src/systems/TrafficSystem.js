import { Float32BufferAttribute, Group, Matrix4, Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES } from '../vehicles/vehicles.config.js';
import { RENDER_LAYERS } from '../utils/Constants.js';
import { CollisionSystem } from './CollisionSystem.js';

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

const TRAFFIC_VEHICLE_IDS = ['chevette', 'saveiro', 'gol_g5', 'astra'];
const WRAP = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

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
  }

  async setMap(map) {
    this.#deactivate();
    this.map = null;

    if (!TRAFFIC.TRAFFIC_ENABLED || !map?.network) {
      this.#releasePool();
      return;
    }

    this.map = map;
    this.edgesById = map.network.edges.map((edge, id) => {
      const road = map.network.roads[id];
      return road && road.c !== 7 && edge.L > 25 ? { ...edge, id, road } : null;
    });
    this.drivableEdges = this.edgesById.filter(Boolean);
    if (!this.drivableEdges.length) return;

    if (!this.slots.length) await this.#createPool();
    this.spawnTimer = 0;
  }

  update(dt, focus) {
    const map = this.map;
    if (!map || !TRAFFIC.TRAFFIC_ENABLED) return;

    const maxDistance2 = TRAFFIC.TRAFFIC_DESPAWN_DISTANCE ** 2;
    let activeCount = 0;
    for (const car of this.slots) {
      if (!car.active) continue;
      const dx = car.state.x - focus.x, dz = car.state.z - focus.z;
      if (dx * dx + dz * dz > maxDistance2) {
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
      const car = this.slots.find(slot => !slot.active);
      if (car && this.#spawn(car, focus)) car.active = true;
    }
  }

  collideVehicle(state) {
    for (const car of this.slots) {
      if (!car.active) continue;
      const other = car.state, size = car.halfSize;
      const dx = state.x - other.x, dz = state.z - other.z;
      if (dx * dx + dz * dz > (size[1] + 2.5) ** 2) continue;
      const beforeX = state.x, beforeZ = state.z;
      CollisionSystem.circleVsVehicle(state, 1.25, other, size);
      const pushX = state.x - beforeX, pushZ = state.z - beforeZ;
      const pushLength = Math.hypot(pushX, pushZ);
      if (pushLength > 1e-4) {
        const nx = pushX / pushLength, nz = pushZ / pushLength;
        const into = state.vx * nx + state.vz * nz;
        if (into < 0) {
          state.vx -= 1.3 * into * nx;
          state.vz -= 1.3 * into * nz;
          state.vf = state.vx * Math.sin(state.h) + state.vz * Math.cos(state.h);
        }
      }
    }
  }

  collideBody(body, radius = 0.45) {
    for (const car of this.slots) {
      if (!car.active) continue;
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
      if (!modelsById.has(id)) modelsById.set(id, this.#createTemplate(models.get(id), config, glassMaterials));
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
        state: { x: 0, z: 0, h: 0, vx: 0, vz: 0, vf: 0 },
        edge: null,
        direction: 1,
        progress: 0,
        nextEdge: null,
        nextDirection: 1,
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
        junctionWait: 0,
      });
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
    car.active = false;
    car.root.visible = false;
    car.edge = car.nextEdge = null;
  }

  #spawn(car, focus) {
    const network = this.map.network;
    let origin = network.project(focus.x, focus.z);
    if (!origin || !this.edgesById[origin.e]) origin = network.nearestDrivable(focus.x, focus.z);
    if (!origin || !this.edgesById[origin.e]) return false;

    for (let attempt = 0; attempt < 36; attempt++) {
      const direction = Math.random() < 0.5 ? -1 : 1;
      const distance = TRAFFIC.TRAFFIC_SPAWN_DISTANCE
        + Math.random() * (TRAFFIC.TRAFFIC_SPAWN_MAX_DISTANCE - TRAFFIC.TRAFFIC_SPAWN_DISTANCE);
      const candidate = this.#walk(origin.e, origin.pos, direction, distance);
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
      car.speed = 0;
      car.targetSpeed = 0;
      car.cruiseSpeed = TRAFFIC.TRAFFIC_MIN_SPEED
        + Math.random() * (TRAFFIC.TRAFFIC_MAX_SPEED - TRAFFIC.TRAFFIC_MIN_SPEED);
      car.acceleration = 1.2 + Math.random() * 0.8;
      car.safeDistance = TRAFFIC.TRAFFIC_SAFE_DISTANCE + Math.random() * 3;
      car.reaction = 0.7 + Math.random() * 0.35;
      car.aiTimer = 0;
      car.junctionPause = 0;
      car.junctionWait = 0;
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

  #walk(edgeId, progress, direction, distance) {
    let edge = this.edgesById[edgeId];
    if (!edge) return null;
    for (let hops = 0; hops < 64; hops++) {
      const available = direction > 0 ? edge.L - progress : progress;
      if (distance <= available) return { edge, direction, progress: progress + direction * distance };
      distance -= available;
      const node = direction > 0 ? edge.b : edge.a;
      const next = this.#chooseNext(edge, node);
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
    const look = this.#sampleAhead(car, 9);
    const turn = Math.abs(WRAP(look.h - car.state.h));
    let target = car.cruiseSpeed * (1 - 0.48 * clamp(turn / 1.15, 0, 1));
    target = Math.max(TRAFFIC.TRAFFIC_MIN_SPEED * 0.55, target);

    if (remaining < 18) {
      target = Math.min(target, Math.sqrt(2 * 3.2 * Math.max(0, remaining - 3)));
      if (this.#junctionOccupied(car, edge, remaining)) {
        car.junctionWait += dt;
        if (car.junctionWait < 2) target = 0;
      } else car.junctionWait = 0;
    }
    if (car.junctionPause > 0) target = 0;
    target = Math.min(target, this.#leadSpeed(car));
    target = Math.min(target, this.#signalSpeed(car));
    car.targetSpeed = Math.max(0, target);
  }

  #prepareNext(car) {
    if (car.nextEdge) return;
    const edge = car.edge;
    const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
    if (remaining > 18) return;
    const node = car.direction > 0 ? edge.b : edge.a;
    const next = this.#chooseNext(edge, node);
    if (next) car.nextEdge = next.edge, car.nextDirection = next.direction;
  }

  #chooseNext(edge, node) {
    const candidates = this.map.network.adjacency[node]
      .map(id => this.edgesById[id])
      .filter(candidate => candidate && (candidate.id !== edge.id || this.map.network.adjacency[node].length === 1));
    if (!candidates.length) return { edge, direction: edge.a === node ? -1 : 1 };
    const incoming = this.#headingAtNode(edge, node, false);
    let best = null, bestScore = -Infinity;
    for (const candidate of candidates) {
      const direction = candidate.a === node ? 1 : -1;
      const outgoing = this.#headingAtNode(candidate, node, true);
      const bend = Math.abs(WRAP(outgoing - incoming));
      const score = Math.random() - bend * 0.32;
      if (score > bestScore) best = { edge: candidate, direction }, bestScore = score;
    }
    return best;
  }

  #headingAtNode(edge, node, outgoing) {
    const direction = edge.a === node ? 1 : -1;
    const progress = outgoing
      ? direction > 0 ? 0 : edge.L
      : direction > 0 ? edge.L : 0;
    return this.#sample(edge, direction, progress).h;
  }

  #junctionOccupied(car, edge, remaining) {
    if (remaining > 9) return false;
    const node = car.direction > 0 ? edge.b : edge.a;
    const x = this.map.network.nodeXY[node * 2], z = this.map.network.nodeXY[node * 2 + 1];
    for (const other of this.slots) {
      if (other === car || !other.active || other.id > car.id) continue;
      const dx = other.state.x - x, dz = other.state.z - z;
      if (dx * dx + dz * dz < 10 ** 2) return true;
    }
    return false;
  }

  #leadSpeed(car) {
    const { x, z, h } = car.state, fx = Math.sin(h), fz = Math.cos(h);
    let target = Infinity;
    for (const other of this.slots) {
      if (other === car || !other.active) continue;
      const dx = other.state.x - x, dz = other.state.z - z;
      const ahead = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
      if (ahead <= 0 || ahead > car.safeDistance + car.speed * car.reaction || lateral > 2.5) continue;
      if (Math.cos(other.state.h - h) < 0.65) continue;
      const gap = ahead - car.halfSize[1] - other.halfSize[1];
      target = Math.min(target, Math.max(0, other.speed + (gap - car.safeDistance) * 0.65));
    }
    return target;
  }

  #signalSpeed(car) {
    const signals = this.map.furniture?.signals;
    if (!signals?.length) return Infinity;
    const { x, z, h } = car.state, fx = Math.sin(h), fz = Math.cos(h);
    let target = Infinity;
    for (const signal of signals) {
      if (Math.abs(Math.cos(signal.h - h)) < 0.72) continue;
      const dx = signal.x - x, dz = signal.z - z;
      const forward = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
      if (forward < 0 || forward > 30 || lateral > 11) continue;
      const phase = ((this.map.furniture.time.value / 1000 + (signal.group > 0.5 ? 13 : 0)) % 24 + 24) % 24;
      if (phase < 10) continue;
      const stopDistance = Math.max(0, forward - 4.5);
      const signalSpeed = phase < 13 ? Math.sqrt(2 * 2.5 * stopDistance) : Math.sqrt(2 * 3.5 * stopDistance);
      target = Math.min(target, signalSpeed);
    }
    return target;
  }

  #move(car, dt) {
    if (car.junctionPause > 0) car.junctionPause = Math.max(0, car.junctionPause - dt);
    const braking = car.targetSpeed < car.speed;
    const rate = braking ? 4.2 : car.acceleration;
    car.speed += clamp(car.targetSpeed - car.speed, -rate * dt, rate * dt);

    let distance = car.speed * dt;
    while (distance > 0 && car.edge) {
      const edge = car.edge;
      const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
      if (distance <= remaining) {
        car.progress += car.direction * distance;
        distance = 0;
      } else {
        distance -= remaining;
        const node = car.direction > 0 ? edge.b : edge.a;
        const next = car.nextEdge
          ? { edge: car.nextEdge, direction: car.nextDirection }
          : this.#chooseNext(edge, node);
        if (!next) { car.speed = 0; break; }
        car.edge = next.edge;
        car.direction = next.direction;
        car.progress = car.direction > 0 ? 0 : car.edge.L;
        car.nextEdge = null;
        car.junctionWait = 0;
        if (Math.random() < 0.2) car.junctionPause = 0.25 + Math.random() * 0.55;
      }
    }

    this.#prepareNext(car);
    this.#place(car, this.#sampleAhead(car, 0), dt);
    car.state.vx = Math.sin(car.state.h) * car.speed;
    car.state.vz = Math.cos(car.state.h) * car.speed;
    car.state.vf = car.speed;
    car.wheelSpin += car.speed * dt / 0.32;
    for (const wheel of car.wheels) wheel.rotation.x = car.wheelSpin;
    const steer = clamp(WRAP(this.#sampleAhead(car, 8).h - car.state.h), -0.5, 0.5);
    for (let i = 0; i < car.wheels.length; i++) {
      if (i < 2) car.wheels[i].rotation.y = -steer;
    }
  }

  #sampleAhead(car, distance) {
    const edge = car.edge;
    const remaining = car.direction > 0 ? edge.L - car.progress : car.progress;
    if (distance <= remaining) return this.#sample(edge, car.direction, car.progress + car.direction * distance);
    if (!car.nextEdge) return this.#sample(edge, car.direction, car.direction > 0 ? edge.L : 0);
    const nextProgress = car.nextDirection > 0 ? 0 : car.nextEdge.L;
    return this.#sample(car.nextEdge, car.nextDirection, nextProgress + car.nextDirection * (distance - remaining));
  }

  #sample(edge, direction, progress) {
    const distance = direction > 0 ? progress : edge.L - progress;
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
    const heading = Math.atan2(dx * direction, dz * direction);
    const halfWidth = this.map.network.halfWidths[edge.road.c] || 2;
    const lane = Math.min(1.15, halfWidth * 0.38);
    return {
      x: x0 + dx * t + Math.cos(heading) * lane,
      z: z0 + dz * t - Math.sin(heading) * lane,
      h: heading,
    };
  }

  #place(car, point, dt = 0.12) {
    const state = car.state;
    const turnRate = Math.min(1.1, Math.max(0.3, car.speed * 0.14));
    state.h += clamp(WRAP(point.h - state.h), -turnRate * dt, turnRate * dt);
    state.x = point.x;
    state.z = point.z;
    car.root.position.set(point.x, this.map.surfaceHeight?.(point.x, point.z) ?? 0, point.z);
    car.root.rotation.y = state.h;
  }
}
