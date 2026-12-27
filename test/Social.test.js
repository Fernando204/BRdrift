import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { PartyMatch } from '../src/social/PartyMatch.js';
import { RaceBarriers } from '../src/social/RaceBarriers.js';
import { circuitOf, circuitTrack } from '../src/social/Circuits.js';
import { ago, cleanId, whereabouts } from '../src/social/names.js';

test('ID digitado de qualquer jeito vira o formato do servidor', () => {
  for (const text of ['BR-PBRJ-P284', 'br-pbrj-p284', ' br pbrj p284 ', 'brpbrjp284', 'Me adiciona no BRdrift! Meu ID de jogador é BR-PBRJ-P284']) assert.equal(cleanId(text), 'BR-PBRJ-P284');
  assert.equal(cleanId('  '), '');
});

test('presença: quem está offline nunca aparece num lugar', () => {
  assert.equal(whereabouts({ online: false, map: 'salto', activity: 'sala' }), 'Offline');
  assert.equal(whereabouts({ online: true, map: 'rodovia', place: 'ilha', activity: 'treino' }), 'Treinando em Ilha do Drift');
  assert.equal(whereabouts({ online: true, activity: 'menu' }), 'No menu');
  assert.equal(ago(1000, 1000 + 3 * 3600e3), 'há 3 h');
});

// ------------------------------------------------------------------ barreiras
function canvas(run) {
  const old = globalThis.document, ctx = new Proxy({}, { get: () => () => ({}), set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }) };
  try { return run(); } finally { globalThis.document = old; }
}

test('barreiras: seguram o carro dos dois lados e somem da cena no fim', () => canvas(() => {
  const scene = new Group(), c = circuitOf('circuito'), b = new RaceBarriers(scene, { surfaceHeight: () => 0 }, c, circuitTrack('circuito', 1));
  assert.ok(scene.children.length >= 2);
  const [x0, z0, x1, z1] = c.barriers[60], L = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / L, nz = (x1 - x0) / L, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  for (const side of [1, -1]) {
    const s = { x: mx + nx * side * 5, z: mz + nz * side * 5, h: Math.atan2(-nx * side, -nz * side), vx: -nx * side * 30, vz: -nz * side * 30, r: 0 };
    for (let i = 0; i < 120; i++) s.x += s.vx / 60, s.z += s.vz / 60, b.collide(s, [0.82, 2.12]);
    assert.ok(((s.x - mx) * nx + (s.z - mz) * nz) * side > 1.5, 'atravessou a barreira');
  }
  b.dispose();
  assert.equal(scene.children.length, 0);
}));

// ------------------------------------------------------------------ disputa
function match({ started = true, mode = 'solo' } = {}) {
  const calls = [], game = {
    started, mode, mp: { you: 'eu', room: null, connected: true, serverNow: () => 1000, social: m => calls.push(m.t) }, vehicle: { root: { visible: true } }, player: {},
    controller: {}, remote: { players: new Map() }, world: { mapId: 'salto' }, drift: { reset() {} },
    whereAmI: () => ({ kind: 'solo', map: 'salto', position: { map: 'salto', x: 1, z: 2 } }), placeCar: slot => calls.push(['vaga', slot.s]),
    playRoom: async (id, _p, o) => { calls.push(['sala', id, !!o.party]); game.mode = 'party'; game.mp.room = { id }; }, playSolo: async (m, at) => { calls.push(['solo', m, at.x]); game.mode = 'solo'; },
    exitToMenu() { calls.push('menu'); }, iface: { toast: t => calls.push(['aviso', t]), loading() {} },
    race: { countdown() {}, panel: { close() {} }, friendTrack: (id, laps) => circuitTrack(id, laps) },
  };
  const ui = { closeAll() {}, changed() {}, joinedParty() {}, partyGone() {}, showResults: () => calls.push('resultado') };
  return { m: new PartyMatch({ game, ui, leaveParty: () => calls.push('sair') }), game, calls };
}
const party = (over = {}) => ({ id: 'p', kind: 'drift', host: 'eu', phase: 'loading', track: 'sakura', map: 'sakura', room: 'R', deadline: 90, goAt: 7000, endAt: 37000, round: 1,
  rules: { rounds: 1, seconds: 30, solo: false, criterion: 'soma' }, members: [{ user: 'eu', name: 'Eu', playing: true }, { user: 'b', name: 'B', playing: true }], ...over });
const settle = () => new Promise(r => setTimeout(r, 5));

test('disputa: vai para a sala uma vez, espera na vaga e volta para onde estava', async () => {
  const { m, game, calls } = match();
  m.onParty(party());
  m.onParty(party());                                   // o servidor repete o estado a cada mudança
  await settle();
  assert.equal(calls.filter(c => c[0] === 'sala').length, 1);
  assert.ok(calls.includes('party_loaded'));
  assert.equal(m.hold, true);
  m.onParty(party({ phase: 'run' }));
  assert.equal(m.hold, true);                           // contagem
  game.mp.serverNow = () => 7001;
  assert.equal(m.hold, false);
  m.onParty(party({ phase: 'lobby', results: { rows: [] } }));
  assert.ok(calls.includes('resultado'));
  m.onGone({ reason: 'left' });
  await settle();
  assert.deepEqual(calls.at(-1), ['solo', 'salto', 1]);
});

test('drift individual: quem espera a vez fica preso e some da pista', async () => {
  const { m, game } = match();
  const solo = o => party({ phase: 'run', rules: { rounds: 1, seconds: 30, solo: true, criterion: 'soma' }, ...o });
  m.onParty(party());
  await settle();
  game.mp.serverNow = () => 8000;
  m.onParty(solo({ turn: 'b' }));
  assert.equal(m.hold, true);
  assert.equal(game.vehicle.root.visible, false);
  m.onParty(solo({ turn: 'eu', goAt: 7500 }));
  assert.equal(m.hold, false);
  assert.equal(game.vehicle.root.visible, true);
});

test('quem saiu ou não está disputando não é levado para a pista', async () => {
  const { m, calls } = match();
  m.onParty(party({ members: [{ user: 'eu', name: 'Eu', playing: true, out: 'Saiu da pista.' }, { user: 'b', name: 'B', playing: true }] }));
  await settle();
  assert.equal(calls.length, 0);
});
