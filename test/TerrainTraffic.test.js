// Etapa 6 do relevo: trânsito na rampa (velocidade e pose) e o perfil das corridas com as subidas e descidas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { TrafficSystem, TRAFFIC } from '../src/systems/TrafficSystem.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { accelerationCurve } from '../src/vehicles/PerformanceEstimate.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

// rua reta de 1 km em x (com a volta pelo outro lado, para o carro não ficar sem caminho); relevo: rampa `grade` em x
function createMap(grade) {
  const points = [[-500, -100, 500, -100], [500, -100, 500, 100], [500, 100, -500, 100], [-500, 100, -500, -100]];
  const len = [1000, 200, 1000, 200];
  const edges = points.map((P, id) => ({ a: id, b: (id + 1) % 4, L: len[id], P, acc: [0, len[id]], n: id }));
  const heightAt = x => grade * x;
  const terrain = grade === null ? undefined : {
    active: true, heightAt, gradientAt: (x, z, out) => (out.gx = grade, out.gz = 0, out),
  };
  return {
    network: {
      edges, roads: points.map((P, id) => ({ c: 0, n: id, P, e: id })), adjacency: [[0, 3], [0, 1], [1, 2], [2, 3]],
      nodeXY: [-500, -100, 500, -100, 500, 100, -500, 100], halfWidths: { 0: 3 },
      project: () => ({ e: 0, pos: 10 }), isOnRoad: () => true,
    },
    furniture: { signals: [], time: { value: 0 } },
    isOutside: () => false,
    surfaceHeight: x => (grade === null ? 0 : heightAt(x)) + 0.04,
    terrain,
  };
}

async function createTraffic(map) {
  const model = new Group(), material = new MeshStandardMaterial();
  model.add(new Mesh(new BoxGeometry(1, 1, 1), material));
  const traffic = new TrafficSystem(new Group(), { async acquireModel() { return { scene: model }; }, releaseModel() {} });
  await traffic.setMap(map);
  return traffic;
}

/** Um carro no começo da reta (x = -490), a 12 m/s de cruzeiro; anda `seconds` e devolve a velocidade e a pose. */
async function cruise(grade, seconds = 40) {
  const traffic = await createTraffic(createMap(grade)), car = traffic.slots[0], edge = traffic.edgesById[0];
  Object.assign(car, {
    active: true, edge, direction: 1, progress: 10, nextEdge: null, nextConnector: null, connector: null, connectorProgress: 0,
    speed: 0, targetSpeed: 0, cruiseSpeed: 12, acceleration: 1.6, safeDistance: TRAFFIC.TRAFFIC_SAFE_DISTANCE, reaction: 0.75,
    turnBias: 0, aiTimer: 0, waitingNode: -1, reservedNode: -1, clearanceNode: -1, waitingSince: Infinity, clearanceRemaining: 0,
  });
  car.root.visible = true;
  const focus = { x: -400, z: -100 };
  let maxV = 0;
  for (let t = 0; t < seconds; t += 1 / 30) {
    traffic.spawnTimer = -Infinity;
    traffic.update(1 / 30, focus);
    focus.x = car.state.x, focus.z = car.state.z;
    maxV = Math.max(maxV, car.speed);
  }
  return { v: car.speed, maxV, pitch: car.root.rotation.x, roll: car.root.rotation.z, x: car.state.x };
}

test('trânsito: numa subida de 10% vai a no máximo 85% da velocidade do plano, inclinado com a rampa (até 2°)', async () => {
  const flat = await cruise(null), up = await cruise(0.1), down = await cruise(-0.08);
  assert.ok(up.maxV <= 0.85 * flat.maxV + 1e-9, `plano ${flat.maxV.toFixed(2)} x subida ${up.maxV.toFixed(2)} m/s`);
  assert.ok(down.maxV < flat.maxV && down.maxV > 0.85 * flat.maxV, `descida ${down.maxV.toFixed(2)} m/s`);
  assert.ok(Math.abs(-up.pitch - Math.atan(0.1)) < 2 * Math.PI / 180, `pitch ${up.pitch} x rampa ${Math.atan(0.1)}`);
  assert.ok(Math.abs(down.pitch - Math.atan(0.08)) < 2 * Math.PI / 180, `pitch na descida ${down.pitch}`);
  assert.ok(Math.abs(up.roll) < 1e-9);
  assert.equal(flat.pitch, 0, 'sem relevo, sem inclinação');
});

// ---------------------------------------------------------------------- corridas
const sprint = () => new RaceTrack({ id: 'teste', kind: 'sprint', pts: [0, 0, 0, 800], hw: [5, 5], startAt: 0 });

test('corridas: com o relevo, a subida deixa o tempo de referência maior e a descida, menor; sem ele, nada muda', () => {
  const curve = accelerationCurve(VEHICLES.chevette);
  const flat = sprint().parTime(curve);
  const same = sprint();
  same.setGrade(() => 0);
  assert.ok(Math.abs(same.parTime(curve) - flat) < 1e-9, 'rampa zero = plano');
  const up = sprint(), down = sprint();
  up.setGrade((x, z) => 0.08 * z);
  down.setGrade((x, z) => -0.08 * z);
  assert.ok(up.parTime(curve) > flat * 1.05, `subida ${up.parTime(curve).toFixed(2)} x plano ${flat.toFixed(2)} s`);
  assert.ok(down.parTime(curve) < flat, `descida ${down.parTime(curve).toFixed(2)} s`);
  assert.ok(Math.abs(up.grade[10] - 0.08) < 1e-6);
});
