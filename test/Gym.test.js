import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILES } from '../tools/gerar_academia.mjs';
import { EXERCISES, EXERCISE_IDS, repsAt, seriesSeconds, metersAt } from '../src/environment/gym/GymExercises.js';
import { BARS, CIRCLES, GYM, KIOSK, STATIONS, atGymExit, atKiosk, collideGym, leaveOf, startOf, stationNear } from '../src/environment/gym/GymLayout.js';
import { gymPath } from '../src/environment/gym/GymPath.js';
import { GYM_CITIES, gymCityOf, gymMap } from '../src/environment/gym/GymCities.js';
import { GYM_SITE, GYM_SITES, STYLES, gymFrame } from '../src/environment/gym/GymSites.js';
import { HANG, PullupModel, STEP_MS, TOP, replay } from '../src/environment/gym/PullupModel.js';
import { MOVES, curves } from '../src/environment/gym/GymPoses.js';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';
import { MAPS } from '../src/environment/maps/city/../maps.config.js';

const free = (x, z, R = 0.3) => {
  const b = { x, z };
  collideGym(b, R);
  return Math.hypot(b.x - x, b.z - z) < 0.03 && CIRCLES.every(c => Math.hypot(c[0] - x, c[1] - z) > c[2] + R - 0.05);
};

test('academia: os arquivos do servidor são os que o jogo gera (exercícios, aparelhos, cidades e tentativas na barra)', () => {
  for (const [file, make] of FILES) assert.equal(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), make(), 'rode node tools/gerar_academia.mjs');
});

test('barra fixa: só conta quem passa o queixo e volta a esticar o braço', () => {
  assert.equal(replay([[0, 1], [900, 0]], 2500).reps, 1);
  assert.equal(replay([[0, 1]], 6000).reps, 0, 'ficar em cima não conta');
  assert.equal(replay([[0, 1], [350, 0], [1300, 1], [1650, 0]], 4000).reps, 0, 'meia subida não conta');
  const bounce = [[0, 1]];                                              // quica em cima, sem descer até o fim
  for (let t = 950; t < 9000; t += 500) bounce.push([t, 0], [t + 250, 1]);
  assert.equal(replay(bounce, 9000).reps, 0, 'quicar em cima não conta');
  // a repetição só entra no quadro em que o corpo está de volta embaixo, depois de ter estado em cima
  const m = new PullupModel();
  let was = 0, top = false;
  for (let t = 0; t < 30000; t += STEP_MS) {
    m.press((t % 1900) < 900), m.step();
    if (m.q >= TOP) top = true;
    if (m.reps > was) assert.ok(top && m.q <= HANG + 1e-9), was = m.reps, top = false;
  }
  assert.ok(was >= 10 && was <= 20, `${was} repetições em 30 s`);
});

test('barra fixa: ninguém passa do limite humano, nem com toques perfeitos ou em rajada', () => {
  let best = 0;
  for (let up = 500; up <= 1400; up += 100) for (let down = 500; down <= 1500; down += 100) {
    const k = [];
    for (let t = 0; t < 120000; t += up + down) k.push([t, 1], [t + up, 0]);
    best = Math.max(best, replay(k, 120000).reps);
  }
  assert.ok(best >= 12 && best <= 40, `melhor: ${best}`);
  const burst = Array.from({ length: 3000 }, (_, i) => [i * 40, i & 1]);
  assert.equal(replay(burst, 120000).reps, 0);
});

test('exercícios: repetições e metros crescem com o tempo e param no limite da série', () => {
  for (const id of EXERCISE_IDS) {
    if (id === 'barra') continue;
    const e = EXERCISES[id], end = seriesSeconds(id);
    assert.ok(end > 10, id);
    if (e.speed) assert.ok(metersAt(id, 60) > metersAt(id, 30) && metersAt(id, 30) > 10, id);
    else assert.equal(repsAt(id, e.cycle * 0.9), 0), assert.equal(repsAt(id, e.cycle * 2.02), 2), assert.equal(repsAt(id, end + 1), e.cap, id);
  }
  for (const id of ['supino', 'rosca', 'ombros', 'puxada', 'agachamento', 'legpress', 'flexao', 'abdominal', 'esteira', 'bicicleta', 'barra', 'paralelas']) assert.ok(EXERCISES[id] && STATIONS.some(s => s.ex === id), id);
});

test('exercícios: a entrada acaba na pose em que a repetição começa', () => {
  for (const id of Object.keys(MOVES)) {
    const enter = curves(id, 'enter'), rep = curves(id, 'rep');
    for (const f of Object.keys(rep.fields)) {
      if (!enter.fields[f]) continue;
      const a = enter.read(f, enter.duration), b = rep.read(f, 0);
      a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${id}.${f}: a entrada acaba em ${v.toFixed(3)} e a repetição começa em ${b[i].toFixed(3)}`));
    }
  }
});

test('salão: da entrada dá para andar até todo aparelho, o totem e a saída, e cada um é oferecido onde se chega', () => {
  assert.ok(free(GYM.spawn.x, GYM.spawn.z));
  for (const s of STATIONS) {
    const a = startOf(s), l = leaveOf(s), path = gymPath(GYM.spawn, a);
    assert.ok(path.length > 0, s.id);
    let p = GYM.spawn;
    for (const [i, q] of path.entries()) {
      const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.2);
      for (let k = 0; k <= n; k++) {
        const x = p.x + (q.x - p.x) * k / n, z = p.z + (q.z - p.z) * k / n;
        if (i < path.length - 1) assert.ok(free(x, z), `${s.id}: caminho por dentro de algo em ${x.toFixed(2)}, ${z.toFixed(2)}`);
      }
      p = q;
    }
    assert.ok(Math.hypot(p.x - a.x, p.z - a.z) < 0.01);
    assert.equal(stationNear(a.x, a.z)?.id, s.id);
    const out = { x: l.x, z: l.z };
    collideGym(out);
    assert.ok(Math.hypot(out.x - l.x, out.z - l.z) < 0.5, `${s.id}: termina dentro do aparelho`);
  }
  assert.equal(BARS.length, 6);
  assert.ok(atGymExit(GYM.spawn.x, GYM.halfZ - 0.8) && !atGymExit(0, 0));
  assert.ok([[0, 1], [0, -1], [1, 0], [-1, 0]].some(([x, z]) => atKiosk(KIOSK.x + x, KIOSK.z + z) && free(KIOSK.x + x, KIOSK.z + z)));
});

const FILE = { salto: 'salto_de_pirapora', praia: 'enseada_do_sol' };
test('academias: uma em cada cidade, encostada na rua dela, fora do asfalto, com vagas e estilo próprio', () => {
  assert.deepEqual(Object.keys(GYM_SITES).sort(), [...GYM_CITIES].sort());
  assert.equal(new Set(Object.values(STYLES).map(s => s.accent)).size, 8);
  assert.equal(new Set(Object.values(STYLES).map(s => s.skin + s.front)).size, 8);
  for (const city of GYM_CITIES) {
    assert.ok(MAPS[city], city);
    assert.equal(gymCityOf(gymMap(city)), city);
    const f = FILE[city] || city, D = JSON.parse(readFileSync(`assets/maps/${f}/${f}.json`, 'utf8')), s = GYM_SITES[city], w = gymFrame(s);
    const net = new RoadNetwork(D.ruas.map((r, i) => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10), i })), D.larguras);
    const front = net.nearest(s.x, s.z);
    assert.equal(D.nomes[front[2][5]], s.street, city);
    assert.ok(Math.abs(front[0] - front[2][4] - s.sidewalk) < 0.6, `${city}: frente a ${(front[0] - front[2][4]).toFixed(1)} m do asfalto`);
    const B = GYM_SITE.building;
    for (let u = B.u0; u <= B.u1; u += 2) for (let v = B.v0; v <= B.v1; v += 2) {
      const p = w.toWorld(u, v), q = net.nearest(p.x, p.z), l = w.toLocal(p.x, p.z);
      assert.ok(Math.abs(l.u - u) < 1e-6 && Math.abs(l.v - v) < 1e-6);
      assert.ok(!q || q[0] > q[2][4] + 2, `${city}: prédio sobre a ${D.nomes[q?.[2][5]]}`);
    }
    for (const p of GYM_SITE.spots) assert.ok(p.v - 2.4 > B.v1 && p.v + 2.4 < 0, 'vaga entre a rua e o prédio');
    assert.equal(w.floorAt(w.door.x, w.door.z) !== null, true, 'piso na porta');
  }
});
