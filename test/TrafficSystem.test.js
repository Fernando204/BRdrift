import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Uint16BufferAttribute } from 'three';
import { TrafficSystem, TRAFFIC } from '../src/systems/TrafficSystem.js';

function createMap() {
  const points = [[-100, -100, 100, -100], [100, -100, 100, 100], [100, 100, -100, 100], [-100, 100, -100, -100]];
  const nodes = [[-100, -100], [100, -100], [100, 100], [-100, 100]];
  const edges = points.map((P, id) => ({
    a: id,
    b: (id + 1) % 4,
    L: 200,
    P,
    acc: [0, 200],
    n: id,
  }));
  const network = {
    edges,
    roads: points.map((_, id) => ({ c: 0, n: id, P: points[id], e: id })),
    adjacency: [[0, 3], [0, 1], [1, 2], [2, 3]],
    nodeXY: nodes.flat(),
    halfWidths: { 0: 3 },
    project: () => ({ e: 0, pos: 100 }),
    isOnRoad: () => true,
  };
  return {
    network,
    furniture: { signals: [], time: { value: 0 } },
    isOutside: () => false,
    surfaceHeight: () => 0.04,
  };
}

function createSystem() {
  const scene = new Group();
  const acquired = [];
  const model = new Group();
  const material = new MeshStandardMaterial();
  model.add(new Mesh(new BoxGeometry(1, 1, 1), material));
  model.add(new Mesh(new BoxGeometry(1, 1, 1), material));
  const wheel = new Mesh(new BoxGeometry(0.4, 0.4, 0.2), material);
  wheel.name = 'Roda_Dianteira_Esquerda';
  model.add(wheel);
  const vehicleSystem = {
    async acquireModel(id) {
      acquired.push(id);
      return { scene: model };
    },
    releaseModel() {},
  };
  return { traffic: new TrafficSystem(scene, vehicleSystem), scene, acquired, vehicleSystem };
}

test('creates a capped, reusable vehicle pool from shared vehicle models', async () => {
  const { traffic, scene, acquired } = createSystem();
  await traffic.setMap(createMap());
  assert.equal(traffic.slots.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
  assert.ok(acquired.length < traffic.slots.length);
  assert.equal(scene.children.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
  const meshes = [];
  traffic.slots[0].root.traverse(object => { if (object.isMesh) meshes.push(object); });
  assert.equal(meshes.length, 2);
  let repeatedModelGeometry;
  traffic.slots[4].root.traverse(object => {
    if (object.name === 'TrafficMergedMesh') repeatedModelGeometry = object.geometry;
  });
  assert.equal(meshes.find(mesh => mesh.name === 'TrafficMergedMesh').geometry, repeatedModelGeometry);

  await traffic.setMap({ id: 'circuito' });
  assert.equal(traffic.slots.length, 0);
  assert.equal(scene.children.length, 0);
});

test('normalizes mixed UV attribute storage before merging vehicle meshes', async () => {
  const { traffic, vehicleSystem } = createSystem();
  const model = new Group();
  const material = new MeshStandardMaterial();
  const floatUvs = new BoxGeometry(1, 1, 1);
  const integerUvs = new BoxGeometry(1, 1, 1);
  const uv = integerUvs.getAttribute('uv');
  const values = new Uint16Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    values[i * 2] = uv.getX(i);
    values[i * 2 + 1] = uv.getY(i);
  }
  integerUvs.setAttribute('uv', new Uint16BufferAttribute(values, 2));
  model.add(new Mesh(floatUvs, material), new Mesh(integerUvs, material));
  vehicleSystem.acquireModel = async () => ({ scene: model });

  await traffic.setMap(createMap());
  const merged = traffic.slots[0].root.getObjectByName('TrafficMergedMesh');
  assert.ok(merged);
  assert.ok(merged.geometry.getAttribute('uv').array instanceof Float32Array);
});

test('spawns traffic along connected city roads and collides with the player body', async () => {
  const { traffic } = createSystem();
  await traffic.setMap(createMap());
  const focus = { x: 0, z: 0 };

  for (let i = 0; i < 12; i++) traffic.update(0.8, focus);
  const active = traffic.slots.filter(car => car.active);
  assert.ok(active.length > 0);
  assert.ok(active.length <= TRAFFIC.MAX_TRAFFIC_VEHICLES);

  const car = active[0];
  assert.ok(Math.hypot(car.state.x - focus.x, car.state.z - focus.z) >= TRAFFIC.TRAFFIC_SPAWN_DISTANCE);
  const body = { x: car.state.x, z: car.state.z, h: 0, vx: 0, vz: 0 };
  traffic.collideBody(body);
  assert.ok(Math.hypot(body.x - car.state.x, body.z - car.state.z) > 0);

  const before = active.map(slot => [slot.state.x, slot.state.z]);
  for (let i = 0; i < 30; i++) traffic.update(0.12, focus);
  assert.ok(active.some((slot, i) => Math.hypot(slot.state.x - before[i][0], slot.state.z - before[i][1]) > 0.1));
});

test('projects traffic spawns away from a nearby nondrivable dirt road', async () => {
  const map = createMap();
  map.network.roads[0].c = 7;
  map.network.nearestDrivable = () => ({ e: 1, pos: 100 });
  const { traffic } = createSystem();
  await traffic.setMap(map);

  for (let i = 0; i < 12; i++) traffic.update(0.8, { x: 0, z: 0 });
  assert.ok(traffic.slots.some(car => car.active));
});

test('slows for a red signal in the direction of travel', async () => {
  const map = createMap();
  const { traffic } = createSystem();
  await traffic.setMap(map);
  const focus = { x: 0, z: 0 };
  for (let i = 0; i < 8 && !traffic.slots.some(car => car.active); i++) traffic.update(0.8, focus);

  const car = traffic.slots.find(slot => slot.active);
  assert.ok(car);
  car.speed = 12;
  car.cruiseSpeed = 14;
  map.furniture.signals = [{
    x: car.state.x + Math.sin(car.state.h) * 12,
    z: car.state.z + Math.cos(car.state.h) * 12,
    h: car.state.h,
    group: 0,
  }];
  map.furniture.time.value = 14000;
  traffic.update(TRAFFIC.TRAFFIC_UPDATE_INTERVAL, focus);
  assert.ok(car.targetSpeed < 9);
});
