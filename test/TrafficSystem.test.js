import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture, Uint16BufferAttribute } from 'three';
import { TrafficSystem, TRAFFIC, POOL_KEEP_MS } from '../src/systems/TrafficSystem.js';
import { associateTrafficSignal, signalPhaseAt } from '../src/environment/maps/city/StreetFurniture.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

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

function createCrossroadMap() {
  const points = [
    [-100, 0, 0, 0],
    [0, 0, 100, 0],
    [0, -100, 0, 0],
    [0, 0, 0, 100],
  ];
  const edges = points.map((P, id) => ({
    a: [0, 4, 2, 4][id],
    b: [4, 1, 4, 3][id],
    L: 100,
    P,
    acc: [0, 100],
    n: id,
  }));
  return {
    network: {
      edges,
      roads: points.map((P, id) => ({ c: 0, n: id, P, e: id })),
      adjacency: [[0], [1], [2], [3], [0, 1, 2, 3]],
      nodeXY: [-100, 0, 100, 0, 0, -100, 0, 100, 0, 0],
      halfWidths: { 0: 4 },
      project: () => ({ e: 0, pos: 50 }),
      isOnRoad: () => true,
    },
    furniture: { signals: [], time: { value: 0 } },
    isOutside: () => false,
    surfaceHeight: () => 0,
  };
}

function createCurveMap() {
  const P = [-20, 0, 0, 0, 0, 20];
  return {
    network: {
      edges: [{ a: 0, b: 1, L: 40, P, acc: [0, 20, 40], n: 0 }],
      roads: [{ c: 0, n: 0, P, e: 0 }],
      adjacency: [[0], [0]],
      nodeXY: [-20, 0, 0, 20],
      halfWidths: { 0: 4 },
      project: () => ({ e: 0, pos: 20, d: 0 }),
      isOnRoad: () => true,
    },
    furniture: { signals: [], time: { value: 0 } },
    isOutside: () => false,
    surfaceHeight: () => 0,
  };
}

function placeTestCar(traffic, car, edgeId, direction, distanceToNode, speed = 0) {
  const edge = traffic.edgesById[edgeId];
  const node = direction > 0 ? edge.b : edge.a;
  car.active = true;
  car.root.visible = true;
  car.edge = edge;
  car.direction = direction;
  car.progress = direction > 0 ? edge.L - distanceToNode : distanceToNode;
  car.nextEdge = car.nextConnector = car.connector = null;
  car.connectorProgress = 0;
  car.speed = speed;
  car.targetSpeed = speed;
  car.cruiseSpeed = speed;
  car.acceleration = 2;
  car.safeDistance = TRAFFIC.TRAFFIC_SAFE_DISTANCE;
  car.reaction = 0.75;
  car.turnBias = 0;
  car.aiTimer = 0;
  car.waitingNode = car.reservedNode = car.clearanceNode = -1;
  car.waitingSince = Infinity;
  car.clearanceRemaining = 0;
  const P = edge.P, dx = P[2] - P[0], dz = P[3] - P[1];
  const h = Math.atan2(dx * direction, dz * direction);
  const progress = car.progress / edge.L;
  const lane = Math.min(1.65, 2, 4 - car.halfSize[0] - 0.25);
  car.state.x = P[0] + dx * progress + Math.cos(h) * lane;
  car.state.z = P[1] + dz * progress - Math.sin(h) * lane;
  car.state.h = h;
  car.state.vx = Math.sin(h) * speed;
  car.state.vz = Math.cos(h) * speed;
  return node;
}

test('creates a capped, reusable vehicle pool from shared vehicle models', async () => {
  const { traffic, scene, acquired } = createSystem();
  await traffic.setMap(createMap());
  assert.equal(traffic.slots.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
  assert.ok(acquired.length < traffic.slots.length);
  assert.equal(scene.children.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
  const geometries = slot => {
    const list = [];
    slot.root.traverse(object => { if (object.isMesh) list.push(object.geometry); });
    return list;
  };
  assert.equal(geometries(traffic.slots[0]).length, 2);      // carroceria (duas caixas fundidas) e roda
  assert.deepEqual(geometries(traffic.slots[0]), geometries(traffic.slots[4]));   // mesmo modelo, mesmas geometrias

  // mapa sem ruas: o pool fica escondido na memória (voltar à cidade não baixa os modelos de novo)...
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await traffic.setMap({ id: 'circuito' });
    assert.equal(traffic.slots.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
    assert.ok(traffic.slots.every(slot => !slot.active && !slot.root.visible));
    // ...e é liberado se a cidade não voltar dentro do prazo
    mock.timers.tick(POOL_KEEP_MS);
    assert.equal(traffic.slots.length, 0);
    assert.equal(scene.children.length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('keeps traffic inactive while its vehicle pool is assembled across frames', async () => {
  const previousRequestAnimationFrame = globalThis.requestAnimationFrame;
  const frames = [];
  globalThis.requestAnimationFrame = callback => frames.push(callback);
  try {
    const { traffic } = createSystem();
    const map = createMap();
    const ready = traffic.setMap(map);

    while (traffic.map !== map) {
      await new Promise(resolve => setImmediate(resolve));
      if (traffic.map === map) break;
      assert.equal(traffic.map, null);
      assert.ok(traffic.slots.length < TRAFFIC.MAX_TRAFFIC_VEHICLES);
      const callback = frames.shift();
      assert.equal(typeof callback, 'function');
      callback(0);
    }

    await ready;
    assert.equal(traffic.slots.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
    assert.ok(traffic.slots.every(slot => !slot.active && !slot.root.visible));
  } finally {
    if (previousRequestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRequestAnimationFrame;
  }
});

test('keeps the vehicle pool when the city comes back before the release delay', async () => {
  const { traffic, acquired } = createSystem();
  await traffic.setMap(createMap());
  const created = acquired.length;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await traffic.setMap({ id: 'circuito' });
    mock.timers.tick(POOL_KEEP_MS - 1000);
    await traffic.setMap(createMap());
    mock.timers.tick(POOL_KEEP_MS * 2);          // o temporizador antigo foi cancelado
    assert.equal(traffic.slots.length, TRAFFIC.MAX_TRAFFIC_VEHICLES);
    assert.equal(acquired.length, created);       // nenhum modelo foi baixado de novo
  } finally {
    mock.timers.reset();
  }
});

test('normalizes mixed UV attribute storage before merging vehicle meshes', async () => {
  const { traffic, vehicleSystem } = createSystem();
  const model = new Group();
  const material = new MeshStandardMaterial({ map: new Texture() });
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
  const merged = [];
  traffic.slots[0].root.traverse(object => { if (object.isMesh) merged.push(object.geometry); });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].getAttribute('position').count, 48);
  assert.ok(merged[0].getAttribute('uv').array instanceof Float32Array);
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
  const node = car.direction > 0 ? car.edge.b : car.edge.a;
  const remaining = 12;
  car.progress = car.direction > 0 ? car.edge.L - remaining : remaining;
  car.speed = 12;
  car.cruiseSpeed = 14;
  map.furniture.signals = [{ edge: car.edge.id, node, direction: car.direction, group: 0 }];
  map.furniture.time.value = 14000;
  traffic.update(TRAFFIC.TRAFFIC_UPDATE_INTERVAL, focus);
  assert.ok(car.targetSpeed < 9);
});

test('follows reverse-directed edges without jumping to the opposite endpoint', async () => {
  const { traffic } = createSystem();
  await traffic.setMap(createMap());
  const car = traffic.slots[0];
  placeTestCar(traffic, car, 0, -1, 180, 4);
  car.cruiseSpeed = car.targetSpeed = 4;
  car.acceleration = 0;
  const before = car.state.x;

  traffic.update(0.05, { x: 0, z: 0 });

  assert.ok(car.state.x < before);
  assert.ok(Math.abs(car.state.x - before) < 1);
});

test('shares the intersection lock fairly and never forces entry after a timeout', async () => {
  const maxVehicles = TRAFFIC.MAX_TRAFFIC_VEHICLES;
  TRAFFIC.MAX_TRAFFIC_VEHICLES = 2;
  try {
    const { traffic } = createSystem();
    await traffic.setMap(createCrossroadMap());
    const [first, second] = traffic.slots;
    const node = placeTestCar(traffic, first, 0, 1, 15, 0);
    placeTestCar(traffic, second, 1, -1, 15, 0);
    first.cruiseSpeed = 0;
    second.cruiseSpeed = 8;

    for (let i = 0; i < 30; i++) traffic.update(0.12, { x: 0, z: 0 });
    assert.equal(first.reservedNode, node);
    assert.equal(second.reservedNode, -1);
    assert.equal(second.edge.id, 1);
    assert.ok(second.direction > 0 ? second.edge.L - second.progress >= 5 : second.progress >= 5);

    first.cruiseSpeed = 5;
    for (let i = 0; i < 120 && second.reservedNode !== node; i++) traffic.update(0.12, { x: 0, z: 0 });
    assert.equal(second.reservedNode, node);
  } finally {
    TRAFFIC.MAX_TRAFFIC_VEHICLES = maxVehicles;
  }
});

test('keeps a following vehicle behind a stopped vehicle on the same lane', async () => {
  const maxVehicles = TRAFFIC.MAX_TRAFFIC_VEHICLES;
  TRAFFIC.MAX_TRAFFIC_VEHICLES = 2;
  try {
    const { traffic } = createSystem();
    await traffic.setMap(createMap());
    const [lead, follower] = traffic.slots;
    placeTestCar(traffic, lead, 0, 1, 80, 0);
    placeTestCar(traffic, follower, 0, 1, 115, 12);
    lead.cruiseSpeed = 0;
    follower.cruiseSpeed = 14;

    for (let i = 0; i < 60; i++) traffic.update(0.05, { x: 0, z: 0 });

    const gap = (lead.progress - follower.progress) - lead.halfSize[1] - follower.halfSize[1];
    assert.ok(gap > 0);
    assert.ok(follower.speed < 12);
  } finally {
    TRAFFIC.MAX_TRAFFIC_VEHICLES = maxVehicles;
  }
});

test('uses the visual signal cycle for green, yellow, and red', () => {
  assert.equal(signalPhaseAt(0, 0), 'green');
  assert.equal(signalPhaseAt(10000, 0), 'yellow');
  assert.equal(signalPhaseAt(13000, 0), 'red');
  assert.equal(signalPhaseAt(13000, 1), 'green');
});

test('associates a signal with one incoming road movement, not every nearby direction', () => {
  const network = createCrossroadMap().network;
  network.project = () => ({ e: 0, pos: 92, d: 2 });
  const signal = associateTrafficSignal(network, -8, 0, Math.PI / 2, 1);
  assert.deepEqual(
    { edge: signal.edge, node: signal.node, direction: signal.direction },
    { edge: 0, node: 4, direction: 1 },
  );
  network.project = () => ({ e: 0, pos: 92, d: 20 });
  assert.equal(associateTrafficSignal(network, -8, 0, 0, 0), null);
});

test('smoothly follows a curved road without abrupt heading or position changes', async () => {
  const maxVehicles = TRAFFIC.MAX_TRAFFIC_VEHICLES;
  TRAFFIC.MAX_TRAFFIC_VEHICLES = 1;
  try {
    const { traffic } = createSystem();
    await traffic.setMap(createCurveMap());
    const car = traffic.slots[0];
    placeTestCar(traffic, car, 0, 1, 26, 4);
    const t = car.progress / 20;
    const smooth = t * t * (3 - 2 * t);
    const heading = Math.PI / 2 * (1 - smooth);
    car.state.x = -20 + car.progress + Math.cos(heading) * 1.65;
    car.state.z = -Math.sin(heading) * 1.65;
    car.state.h = heading;
    car.cruiseSpeed = car.targetSpeed = 4;
    car.acceleration = 0;
    let maxStep = 0, maxTurn = 0;
    for (let i = 0; i < 50; i++) {
      const before = { x: car.state.x, z: car.state.z, h: car.state.h };
      traffic.update(0.05, { x: 0, z: 0 });
      const step = Math.hypot(car.state.x - before.x, car.state.z - before.z);
      maxStep = Math.max(maxStep, step);
      maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(car.state.h - before.h), Math.cos(car.state.h - before.h))));
    }
    assert.ok(maxStep < 0.5, `largest position step: ${maxStep}`);
    assert.ok(maxTurn < 0.3, `largest heading step: ${maxTurn}`);
  } finally {
    TRAFFIC.MAX_TRAFFIC_VEHICLES = maxVehicles;
  }
});

test('transitions through a turn connector continuously', async () => {
  const maxVehicles = TRAFFIC.MAX_TRAFFIC_VEHICLES;
  TRAFFIC.MAX_TRAFFIC_VEHICLES = 1;
  try {
    const { traffic } = createSystem();
    await traffic.setMap(createMap());
    const car = traffic.slots[0];
    placeTestCar(traffic, car, 0, 1, 8, 2);
    car.cruiseSpeed = car.targetSpeed = 2;
    car.acceleration = 2;
    let maxStep = 0, maxTurn = 0;
    for (let i = 0; i < 150 && car.edge.id === 0; i++) {
      const before = { x: car.state.x, z: car.state.z, h: car.state.h };
      traffic.update(0.05, { x: 0, z: 0 });
      maxStep = Math.max(maxStep, Math.hypot(car.state.x - before.x, car.state.z - before.z));
      maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(car.state.h - before.h), Math.cos(car.state.h - before.h))));
    }
    assert.notEqual(
      car.edge.id,
      0,
      `vehicle remained on edge 0 at ${car.progress}`,
    );
    assert.ok(maxStep < 0.5, `largest position step: ${maxStep}`);
    assert.ok(maxTurn < 0.4, `largest heading step: ${maxTurn}`);
  } finally {
    TRAFFIC.MAX_TRAFFIC_VEHICLES = maxVehicles;
  }
});

test('resolves oriented player-to-traffic body contact without a circular approximation', async () => {
  const { traffic } = createSystem();
  await traffic.setMap(createMap());
  const car = traffic.slots[0];
  car.active = true;
  car.state = { x: 0, z: 0, h: 0, vx: 0, vz: 0, vf: 0 };
  const player = { x: 1.5, z: 0, h: 0, vx: -2, vz: 0, vf: 0 };

  traffic.collideVehicle(player, VEHICLES.chevette);

  assert.ok(player.x > 1.5);
  assert.ok(player.vx > -2);
});

test('suspends all conventional traffic during a race and restores it one spawn at a time', async () => {
  const { traffic } = createSystem();
  await traffic.setMap(createMap());
  const focus = { x: 0, z: 0 };
  for (let i = 0; i < 12 && !traffic.slots.some(car => car.active); i++) traffic.update(0.8, focus);
  assert.ok(traffic.slots.some(car => car.active), 'test needs at least one active traffic car');

  traffic.setRaceActive(true);
  assert.equal(traffic.slots.some(car => car.active), false);
  const player = { x: 0, z: 0, h: 0, vx: 1, vz: 0, vf: 1, r: 0 };
  traffic.collideVehicle(player, VEHICLES.chevette);
  assert.deepEqual([player.x, player.z, player.vx, player.vz], [0, 0, 1, 0]);

  for (let i = 0; i < 12; i++) traffic.update(0.8, focus);
  assert.equal(traffic.slots.some(car => car.active), false, 'race mode must prevent traffic updates and respawns');

  traffic.setRaceActive(false);
  for (let i = 0; i < 12 && !traffic.slots.some(car => car.active); i++) {
    const activeBefore = traffic.slots.filter(car => car.active).length;
    traffic.update(0.8, focus);
    const activeAfter = traffic.slots.filter(car => car.active).length;
    assert.ok(activeAfter - activeBefore <= 1, 'traffic restoration must spawn at most one car per interval');
  }
  assert.ok(traffic.slots.some(car => car.active), 'traffic should resume after the race');
});

test('a head-on hit keeps every state finite and the traffic car stops instead of pushing the player', async () => {
  const { traffic } = createSystem();
  await traffic.setMap(createMap());
  const car = traffic.slots[0];
  placeTestCar(traffic, car, 0, 1, 100, 10);
  const h = car.state.h, fx = Math.sin(h), fz = Math.cos(h);
  // jogador de frente, a 50 km/h, já encostando no para-choque do carro do trânsito
  const player = { x: car.state.x + fx * 4.4, z: car.state.z + fz * 4.4, h: h + Math.PI, vx: -fx * 14, vz: -fz * 14, vf: 14, r: 0 };
  for (let i = 0; i < 300; i++) {
    traffic.spawnTimer = -Infinity;                 // só este carro na rua
    traffic.update(1 / 60, player, player);         // o jogador é o observador e o obstáculo
    traffic.collideVehicle(player, VEHICLES.chevette);
    player.x += player.vx / 60, player.z += player.vz / 60;
    player.vx *= 0.98, player.vz *= 0.98;           // rolamento (o carro do jogador está sem motor)
  }
  for (const v of [player.x, player.z, player.vx, player.vz, car.state.x, car.state.z, car.speed]) assert.ok(Number.isFinite(v));
  assert.ok(car.speed < 0.5, `o carro do trânsito parou (${car.speed})`);
  assert.ok(Math.hypot(player.vx, player.vz) < 2, `o jogador não é empurrado (${Math.hypot(player.vx, player.vz)})`);
});
