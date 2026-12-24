import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { RaceSystem } from '../src/systems/race/RaceSystem.js';
import { TaxiSystem } from '../src/systems/TaxiSystem.js';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';

const DEF = RACES.find(r => (r.mode || 'race') === 'race' && !r.indoor);

function stage() {
  const old = globalThis.document, elements = new Map();
  const element = () => ({ addEventListener() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} }, dataset: {}, style: {}, hidden: true, textContent: '', innerHTML: '' });
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = {
    getElementById: id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement: () => ({ ...element(), getContext: () => ctx }),
  };
  const track = new RaceTrack(DEF), sent = [], shown = [];
  const state = { x: 0, z: 0, h: 0, groundY: 0 };
  const game = {
    scene: new Group(), vehicleId: 'chevette', environment: {},
    mp: { inRoom: true, you: 'eu', clockOffset: 0, raceLeave: () => sent.push(['leave']), raceScore() {}, raceResume: (...a) => sent.push(['resume', ...a]) },
    traffic: { setRaceActive() {}, clearNear() {}, setObstacles() {} }, drift: { active: false, points: 0 },
    controller: { state, speedMs: 20, engineOn: true, resetMotion() {} }, player: { inVehicle: true }, cameraController: {},
    remote: { players: new Map() }, session: { setCoins() {} }, audio: {},
    world: { mapId: DEF.map, map: { raceStarts: { list: [], get: () => ({ track }), setState() {} } } },
    hud: { message() {} }, iface: { toast() {} }, input: { releaseAll() {} },
  };
  const races = new RaceSystem(game);
  races.rivals.preload = races.rivals.update = races.rivals.ensure = () => {};
  races.markers.update = races.markers.setGates = races.markers.setRoute = () => {};
  races.panel.showResults = (...a) => shown.push(a);
  races.panel.setResult = races.panel.setFinal = races.panel.refresh = () => {};
  const event = (over = {}, me = {}) => ({ id: 'e1', race: DEF.id, map: DEF.map, phase: 'run', goAt: Date.now() - 60000, host: 'eu', npcs: [], entrants: [{ id: 'eu', name: 'Eu', slot: 0, cp: 0, ...me }], ...over });
  const cps = track.checkpoints();
  const pass = k => { const c = cps[k % cps.length]; state.x = c.x, state.z = c.z, state.groundY = c.y ?? 0; races.my.lastPos = null; races.update(1 / 60); };
  return { races, game, sent, shown, event, pass, cps, end: () => { globalThis.document = old; } };
}

test('queda na corrida: continua contando sem conexão e manda os tempos ao voltar', () => {
  const s = stage();
  try {
    s.races.handle({ t: 'race_event', event: s.event() });
    s.pass(0);
    assert.equal(s.races.my.cp, 1);
    s.races.handle({ t: 'race_cp', id: 'e1', user: 'eu', cp: 1 });
    s.sent.length = 0;
    s.game.mp.inRoom = false;
    assert.equal(s.races.onConnectionLost(), true);
    assert.equal(s.races.racing, true);
    s.pass(1); s.pass(2);
    assert.equal(s.races.my.cp, 3);
    assert.deepEqual(s.sent, [], 'sem conexão não há para quem mandar');
    const { x, z } = s.game.controller.state;
    s.game.mp.inRoom = true;
    s.races.handle({ t: 'race_world', events: [s.event({}, { cp: 1 })] });
    assert.equal(s.races.my.cp, 3, 'não volta para o começo');
    assert.deepEqual([s.game.controller.state.x, s.game.controller.state.z], [x, z], 'nem para o grid');
    assert.equal(s.sent.length, 1);
    const [, id, from, times] = s.sent[0];
    assert.equal(id, 'e1'); assert.equal(from, 1); assert.equal(times.length, 2);
    assert.ok(times[0] >= 60000 && times[1] >= times[0]);
  } finally { s.end(); }
});

test('abandonar sem conexão avisa o servidor na volta', () => {
  const s = stage();
  try {
    s.races.handle({ t: 'race_event', event: s.event() });
    s.game.mp.inRoom = false;
    s.races.onConnectionLost();
    s.races.leave();
    assert.deepEqual(s.sent, []);
    s.game.mp.inRoom = true;
    s.races.handle({ t: 'race_world', events: [s.event()] });
    assert.deepEqual(s.sent, [['leave']]);
    assert.equal(s.races.busy, false);
  } finally { s.end(); }
});

test('na volta o servidor já me tirou, ou a corrida acabou: o jogo acompanha', () => {
  const s = stage();
  try {
    s.races.handle({ t: 'race_event', event: s.event() });
    s.game.mp.inRoom = false; s.races.onConnectionLost(); s.game.mp.inRoom = true;
    s.races.handle({ t: 'race_world', events: [s.event({}, { out: 'Ficou sem conexão tempo demais.' })] });
    assert.equal(s.races.my.out, 'Ficou sem conexão tempo demais.');
    s.races.handle({ t: 'race_world', events: [] });
    s.races.handle({ t: 'race_event', event: s.event({ id: 'e2' }) });
    s.game.mp.inRoom = false; s.races.onConnectionLost(); s.game.mp.inRoom = true;
    s.races.handle({ t: 'race_world', events: [] });
    assert.equal(s.races.my, null);
    s.races.handle({ t: 'race_end', id: 'e2', race: DEF.id, results: [] });
    assert.deepEqual(s.shown, [['e2', DEF.id]]);
  } finally { s.end(); }
});

test('o jogo reaberto entra na corrida guardada a partir do último checkpoint', () => {
  const s = stage();
  try {
    const { x } = s.game.controller.state;
    s.races.handle({ t: 'race_world', events: [s.event({}, { cp: 2 })] });
    assert.equal(s.races.my.cp, 2);
    s.races.update(1 / 60);
    assert.equal(s.game.controller.state.x, x);
  } finally { s.end(); }
});

test('GPS: a queda e a volta não apagam o destino', () => {
  const s = stage();
  try {
    const gps = { destination: { x: 1, z: 2 }, autoClear: true, beam: { visible: true }, clear() { this.destination = null; }, setDestination(x, z) { this.destination = { x, z }; } };
    const game = { mp: { inRoom: true, you: 'eu' }, world: { mapId: 'salto', map: { gps } }, scene: new Group(), hud: { message() {} }, iface: { toast() {} }, session: {} };
    const taxi = new TaxiSystem(game);
    taxi.stop(true);
    taxi.handle({ t: 'taxi_world', npcs: [], drivers: [], requests: [] });
    assert.deepEqual(gps.destination, { x: 1, z: 2 });
    // com corrida de táxi: ela é cancelada, o caminho fica
    const ride = { id: 9, phase: 'ride', kind: 'npc', driverId: 'eu', passengerName: 'Ana', dx: 5, dz: 6 };
    taxi.handle({ t: 'taxi_ride', ride });
    taxi.stop(true);
    assert.deepEqual([gps.destination, gps.autoClear, taxi.ride], [{ x: 5, z: 6 }, true, null]);
    // cancelada de verdade: some como antes
    taxi.handle({ t: 'taxi_ride', ride });
    taxi.handle({ t: 'taxi_end', outcome: 'cancelled' });
    assert.equal(gps.destination, null);
  } finally { s.end(); }
});
