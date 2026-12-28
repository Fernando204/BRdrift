import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FlightModel } from '../src/aviation/FlightModel.js';
import { AIRCRAFT } from '../src/aviation/aircraft.config.js';
import { arrivalPoint, destinationFor, headingTo } from '../src/aviation/Routes.js';
import { AIRPORTS } from '../src/environment/airport/airports.config.js';
import { AirportLayout } from '../src/environment/airport/AirportLayout.js';

const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/aviation.json', import.meta.url)));
const flat = { ground: () => ({ y: 0 }), hit: () => false }, dt = 1 / 60;
const run = (m, s, fn = () => {}, world = flat) => { for (let t = 0; t < s && !m.crashed; t += dt) fn(t), m.step(dt, world); return m; };
const each = fn => Object.entries(AIRCRAFT).forEach(([id, c]) => fn(new FlightModel(c), c, id));

test('catálogo do servidor e modelos do jogo são os mesmos', () => {
  assert.deepEqual(catalog.aircraft.map(a => a.id).sort(), Object.keys(AIRCRAFT).sort());
  for (const a of catalog.aircraft) assert.ok(a.price > 0, a.id);
  const ids = Object.values(AIRPORTS).flatMap(a => a.hangars).sort();
  assert.deepEqual(catalog.hangars.map(h => h.id).sort(), ids);
  for (const h of catalog.hangars) assert.ok(h.price > 0, h.id);
});

test('parado, com o motor em marcha lenta, o avião assenta nas três rodas e não anda', () => each((m, c, id) => {
  m.place(0, 0, 0, 0);
  run(m, 4);
  assert.equal(m.contacts, 3, id);
  assert.ok(m.speed < 0.3, `${id}: ${m.speed}`);
  assert.equal(m.crashed, null, id);
}));

test('sem velocidade não há sustentação: puxar o nariz parado ou devagar não tira o avião do chão', () => each((m, c, id) => {
  m.place(0, 0, 0, 0);
  const y = m.pos.y;
  run(m, 12, () => { m.controls.pitch = 1, m.controls.throttle = m.speed < c.speeds.stall * 0.55 ? 0.6 : 0; });
  assert.ok(m.pos.y < y + 0.6, `${id}: subiu ${m.pos.y - y}`);
}));

test('decola dentro da pista anunciada', () => each((m, c, id) => {
  m.place(0, 0, 0, 0);
  m.controls.throttle = 1;
  for (let t = 0; t < 60 && m.pos.y < 15 && !m.crashed; t += dt) m.controls.pitch = m.speed > c.speeds.rotate ? 0.35 : 0, m.step(dt, flat);
  assert.equal(m.crashed, null, id);
  assert.ok(m.pos.y >= 15 && m.pos.z < 900, `${id}: ${m.pos.z.toFixed(0)} m`);
  assert.ok(Math.abs(m.pos.x) < 6, `${id} saiu ${m.pos.x.toFixed(1)} m do eixo`);
}));

test('sem motor o avião perde altitude; com motor, mantém a velocidade perto da máxima anunciada', () => each((m, c, id) => {
  m.launch(0, 400, 0, 0, c.speeds.stall * 1.4), m.controls.throttle = 0;
  run(m, 20);
  assert.ok(m.pos.y < 400, id);
  m.launch(0, 400, 0, 0, c.speeds.cruise), m.controls.throttle = 1;
  run(m, 60);
  assert.ok(Math.abs(m.speed / c.speeds.max - 1) < 0.12, `${id}: ${m.speed.toFixed(0)} de ${c.speeds.max}`);
}));

test('devagar demais e de nariz alto, estola e perde altitude; baixando o nariz, recupera', () => each((m, c, id) => {
  m.launch(0, 1500, 0, 0, c.speeds.cruise), m.controls.throttle = 0;
  let stalled = false;
  run(m, 40, () => { m.controls.pitch = stalled ? 0 : 1, stalled ||= m.speed < c.speeds.stall * 0.98; });
  assert.ok(stalled, id);
  m.controls.throttle = 1, m.controls.pitch = 0;
  run(m, 22);
  assert.equal(m.crashed, null, id);
  assert.ok(m.speed > c.speeds.stall, id);
  assert.ok(m.vel.y > -0.25 * m.speed, `${id}: continua mergulhando`);
}));

test('solto num mergulho, sai dele sozinho', () => each((m, c, id) => {
  m.launch(0, 1800, 0, 0, c.speeds.cruise, -1), m.controls.throttle = 0.3;
  run(m, 15);
  assert.equal(m.crashed, null, id);
  assert.ok(m.vel.y > -0.3 * m.speed, `${id}: ${m.vel.y.toFixed(0)} m/s`);
}));

test('inclinar as asas faz curva para o lado da asa baixa', () => each((m, c, id) => {
  for (const s of [-1, 1]) {
    m.launch(0, 400, 0, 0, c.speeds.cruise), m.controls.throttle = 0.7;
    run(m, 1.2, () => { m.controls.roll = Math.abs(m.bank) < 0.6 ? s : 0; });
    const b = m.bank, h = m.heading;
    run(m, 3, () => { m.controls.roll = (b - m.bank) * 3; });
    const turn = Math.atan2(Math.sin(m.heading - h), Math.cos(m.heading - h));
    assert.ok(Math.abs(b) > 0.15 && Math.abs(turn) > 0.05, id);
    assert.equal(Math.sign(-turn), Math.sign(s), `${id}: comando ${s}, girou ${turn.toFixed(2)}`);   // rumo cresce para a esquerda
  }
}));

test('pousa e para na pista; de nariz para o chão, bate', () => each((m, c, id) => {
  m.launch(0, 40, 0, 0, c.speeds.stall * 1.35, -0.05), m.controls.gear = true;
  let z0 = null;
  for (let t = 0; t < 90 && !m.crashed && !(m.contacts && m.speed < 1); t += dt) {
    const h = m.pos.y - m.cg.y, vz = h > 9 ? -3 : h > 3 ? -1.6 : -0.7;
    if (m.onGround) m.controls.throttle = m.controls.pitch = 0, m.controls.brake = 1;
    else m.controls.pitch = Math.max(-1, Math.min(1, (vz - m.vel.y) * 0.22)), m.controls.throttle = Math.max(0, Math.min(1, 0.28 + (c.speeds.stall * 1.3 - m.speed) * 0.12)) * (h < 5 ? 0.3 : 1);
    m.step(dt, flat);
    if (m.touch) z0 ??= m.pos.z;
  }
  assert.equal(m.crashed, null, id);
  assert.ok(m.pos.z - z0 < 480, `${id}: ${(m.pos.z - z0).toFixed(0)} m de corrida`);
  m.launch(0, 120, 0, 0, c.speeds.cruise, -0.7);
  run(m, 8);
  assert.ok(m.crashed, id);
}));

test('bater numa construção e cair na água encerram o voo', () => {
  const m = new FlightModel(AIRCRAFT.sabia);
  m.launch(0, 60, 0, 0, 50);
  run(m, 6, undefined, { ground: () => ({ y: 0 }), hit: (x, y, z) => z > 100 });
  assert.equal(m.crashed?.reason ?? m.crashed, 'obstaculo');
  m.launch(0, 20, 0, 0, 40, -0.3);
  run(m, 6, undefined, { ground: () => ({ y: 0, water: true }), hit: () => false });
  assert.equal(m.crashed?.reason ?? m.crashed, 'agua');
});

test('os três têm caráter próprio: o esportivo rola mais, o executivo é o mais rápido e o monomotor o mais lento', () => {
  const roll = c => { const m = new FlightModel(c).launch(0, 400, 0, 0, c.speeds.cruise); m.controls.throttle = 0.7, m.controls.roll = 1; run(m, 0.6); return Math.abs(m.bank); };
  const { sabia, carcara, albatroz } = AIRCRAFT;
  assert.ok(roll(carcara) > 1.3 * roll(sabia) && roll(carcara) > 1.3 * roll(albatroz));
  assert.ok(albatroz.speeds.max > carcara.speeds.max && carcara.speeds.max > sabia.speeds.max);
  assert.ok(albatroz.gear.retract && !sabia.gear.retract && !carcara.gear.retract);
});

test('de qualquer cidade se chega a todas as outras, alinhado com a pista e dentro do espaço aéreo', () => {
  for (const a in AIRPORTS) for (const b in AIRPORTS) {
    if (a === b) continue;
    assert.notEqual(destinationFor(a, headingTo(a, b)), a);
    const L = new AirportLayout(b), p = arrivalPoint(L, a), t = L.thresholds.find(t => t.end === p.end);
    assert.ok(Math.hypot(p.x, p.z) < L.site.airspace - 400, `${a} → ${b} fora do espaço aéreo`);
    assert.ok(p.height >= 100, `${a} → ${b}`);
    if (!t) continue;
    const dx = t.x - p.x, dz = t.z - p.z;
    assert.ok(Math.abs(dx * Math.cos(p.h) - dz * Math.sin(p.h)) < 1, `${a} → ${b}: fora do eixo da pista`);
    assert.ok(dx * Math.sin(p.h) + dz * Math.cos(p.h) >= 1000, `${a} → ${b}: perto demais`);
  }
});
