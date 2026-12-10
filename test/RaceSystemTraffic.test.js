import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { RaceSystem } from '../src/systems/race/RaceSystem.js';
import { RACES } from '../src/systems/race/races.data.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';

function createDocumentStub() {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      addEventListener() {},
      classList: { add() {}, remove() {} },
      hidden: true,
      textContent: '',
    });
    return elements.get(id);
  };
  const context = {
    clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillText() {},
  };
  return {
    getElementById: element,
    createElement: () => ({ getContext: () => context }),
  };
}

test('race participation suspends traffic and finish, abandon, cancellation, and map change restore it', () => {
  const previousDocument = globalThis.document;
  globalThis.document = createDocumentStub();
  try {
    const def = RACES[0];
    const track = new RaceTrack(def);
    const trafficStates = [];
    let leaveRequests = 0;
    const game = {
      scene: new Group(),
      mp: { inRoom: false, you: 'me', raceLeave() { leaveRequests++; } },
      traffic: {
        setRaceActive(active) { trafficStates.push(active); },
      },
      world: {
        mapId: def.map,
        map: { raceStarts: { get: () => ({ track }), setState() {} } },
      },
      hud: { message() {} },
      input: { releaseAll() {} },
    };
    const races = new RaceSystem(game);
    races.rivals.preload = () => {};
    races.panel.showResults = () => {};

    const join = id => races.handle({
      t: 'race_event',
      event: { id, race: def.id, map: def.map, phase: 'lobby', entrants: [{ id: 'me', slot: 0 }] },
    });

    join('event-finish');
    assert.equal(trafficStates.at(-1), true, 'joining a race must suspend city traffic');
    races.handle({ t: 'race_finish', id: 'event-finish', user: 'me', ms: 1000, place: 1, valid: true });
    assert.equal(trafficStates.at(-1), false, 'finishing must restore city traffic');

    join('event-abandon');
    game.mp.inRoom = true;
    races.leave();
    assert.equal(trafficStates.at(-1), false, 'abandoning must restore city traffic immediately');
    assert.equal(leaveRequests, 1, 'online abandon must still notify the server');
    game.mp.inRoom = false;

    join('event-cancel');
    races.handle({ t: 'race_event_del', id: 'event-cancel' });
    assert.equal(trafficStates.at(-1), false, 'cancelling the event must restore city traffic');

    join('event-error');
    races.handle({ t: 'race_error', message: 'Falha de corrida' });
    assert.equal(trafficStates.at(-1), false, 'a race error must restore city traffic');

    join('event-map-change');
    races.onMapChanged();
    assert.equal(trafficStates.at(-1), false, 'changing maps must restore city traffic');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
