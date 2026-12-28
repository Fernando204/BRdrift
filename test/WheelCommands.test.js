import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileStore, defaultProfile, sanitizeProfile, BUTTON_ACTIONS } from '../src/input/wheel/ProfileStore.js';
import { WheelInput } from '../src/input/wheel/WheelInput.js';
import { WheelController } from '../src/input/wheel/WheelController.js';
import { assignBinding, conflictsOf, pedalOn, planActions, quickPages, resolveBindings, shortLabel, TAXI_ACCEPT } from '../src/input/wheel/WheelCommands.js';

const memory = () => { const m = {}; return { get: (k, f) => (k in m ? JSON.parse(m[k]) : f), set: (k, v) => { m[k] = JSON.stringify(v); } }; };
const ID = 'PXN-V900 (Vendor: 11ff Product: 3331)';
const pad = (...on) => ({ connected: true, index: 0, id: ID, mapping: '', axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: on.includes(i), value: on.includes(i) ? 1 : 0 })) });
function wheelWith(buttons) {
  const store = new ProfileStore(memory(), 'w');
  store.set({ ...defaultProfile('11ff:3331', 'PXN'), steer: { index: 0, min: -1, center: 0, max: 1 }, buttons });
  return new WheelInput(store);
}
/** Perfil gravado pela versão anterior: um botão por comando, sem os comandos novos. */
const OLD = { shiftUp: 4, shiftDown: 5, ignition: 6, camera: 7, nitro: 8, action: 0, pause: 9, dpadUp: 12, dpadDown: 13, dpadLeft: 14, dpadRight: 15, confirm: 1, back: 2 };

test('perfil antigo: nada se perde e os comandos novos já têm botão', () => {
  assert.deepEqual(sanitizeProfile({ version: 1, buttons: OLD }).buttons, OLD);
  const { bindings: b, linear, holdQuick } = resolveBindings(OLD);
  for (const id in OLD) assert.equal(b[id], OLD[id], id);
  assert.equal(b.refuse, OLD.back);
  assert.equal(b.quick, OLD.dpadDown);
  assert.equal(b.vehicle, undefined);
  assert.equal(linear, false);
  assert.equal(holdQuick, false);
  assert.equal(b.tabNext, OLD.shiftUp);
});

test('poucos botões: borboletas andam nos menus, ação confirma e, segurada, abre o menu rápido', () => {
  const r = resolveBindings({ shiftUp: 4, shiftDown: 5, action: 0 });
  assert.equal(r.linear, true);
  assert.deepEqual([r.bindings.next, r.bindings.prev, r.bindings.confirm], [4, 5, 0]);
  assert.equal(r.holdQuick, true);
  // o substituto não rouba um botão que já tem função dirigindo
  assert.equal(resolveBindings({ back: 3, lights: 3 }).bindings.refuse, undefined);
});

test('conflitos: só na mesma situação; o botão novo vence e quem perdeu é informado', () => {
  const b = { action: 0, confirm: 0, lights: 3, pause: 9 };
  assert.deepEqual(conflictsOf(b, 'action'), []);                    // dirigindo × menus: pode
  assert.deepEqual(assignBinding(b, 'refuse', 3), ['lights']);
  assert.deepEqual(b, { action: 0, confirm: 0, pause: 9, refuse: 3 });
  assert.deepEqual(assignBinding(b, 'back', 9), ['pause']);          // pausar vale nas duas
  assert.equal(pedalOn({ throttle: { src: 'button', index: 7 } }, 7), 'throttle');
  assert.equal(pedalOn({ throttle: { src: 'axis', index: 7 } }, 7), null);
});

test('partida e ação nunca disparam juntas, nem num perfil importado com o mesmo botão', () => {
  const w = wheelWith({ ignition: 6, action: 6, confirm: 1 });
  w.update([pad()]);
  w.update([pad(6)]);
  assert.equal(w.pressed('ignition'), true);
  assert.equal(w.pressed('action'), false);
  w.update([pad()]);
  w.update([pad(1)]);
  assert.equal(w.pressed('ignition'), false);
  assert.equal(w.pressed('action'), true);                            // a ação usa o de confirmar
});

test('ação do momento: nunca é a partida; aceitar vem antes de sair do carro', () => {
  const parked = [['partida', 'Dar partida'], ['sair', 'Sair do carro']];
  assert.deepEqual(planActions([['partida', 'x']]), { context: null, vehicle: null });
  assert.equal(planActions(parked).context, 'sair');                  // sem botão próprio: como sempre foi
  assert.equal(planActions(parked, { ownVehicle: true }).context, null);
  assert.equal(planActions(parked, { ownVehicle: true }).vehicle, 'sair');
  assert.equal(planActions(parked, { taxiOffer: true }).context, TAXI_ACCEPT);
  assert.equal(planActions([['entrega-retirar', 'RETIRAR'], ...parked], { taxiOffer: true }).context, 'entrega-retirar');
  assert.equal(planActions([['corrida-sair', 'Abandonar'], ['', 'dica'], ['pescar', 'Pescar']]).context, null);
  assert.equal(planActions([['garagem-sentar', 'ENTRAR'], ['garagem-transporte', 'TRANSPORTAR']]).context, 'garagem-sentar');
});

test('menu rápido: página de serviços com táxi e entregas', () => {
  const pages = quickPages({ actions: [['partida', 'Dar partida']], services: [{ id: '#btaxi', icon: '🚕', text: 'Modo táxi' }], delivering: true, driving: true });
  assert.equal(pages[1].title, 'Serviços');
  assert.deepEqual(pages[1].items.map(i => i.run), ['hud:#btaxi', 'work:stop']);
  assert.equal(pages.flatMap(p => p.items).filter(i => i.run === 'hud:#btaxi').length, 1);
});

test('botão que fechou uma tela, ou que acabou de ser atribuído, só vale depois de solto', () => {
  const w = wheelWith(OLD);
  w.update([pad()]); w.update([pad(1)]);
  assert.equal(w.pressed('confirm'), true);
  w.consume();
  w.update([pad(1)]);
  assert.equal(w.held('confirm'), false);
  w.update([pad()]); w.update([pad(1)]);
  assert.equal(w.pressed('confirm'), true);
  w.suspended = true;
  w.update([pad()]); w.update([pad(3)]);
  w.store.set({ ...w.profile, buttons: { ...OLD, lights: 3 } });
  w.refresh(); w.suspended = false;
  w.update([pad(3)]);
  assert.equal(w.pressed('lights'), false);
  w.update([pad()]); w.update([pad(3)]);
  assert.equal(w.pressed('lights'), true);
});

test('nomes dos botões nas dicas', () => {
  const w = wheelWith({ ...OLD, dpadDown: { axis: 3, value: 0.14 } });
  w.update([pad()]);
  assert.equal(w.label('action'), 'Botão 1');
  assert.equal(w.quickLabel, '✚↓');
  assert.equal(shortLabel({}, { axis: 3, value: 0.14 }), 'Direcional');
  const few = wheelWith({ action: 0 });
  few.update([pad()]);
  assert.equal(few.quickLabel, 'segure Botão 1');
  assert.ok(BUTTON_ACTIONS.every(a => a.length === 4));
});

// ---- o controlador, com um jogo de mentira
function stage(buttons, setup = {}) {
  const log = [], hidden = new Set(['#taxi-accept', '#taxi-skip', '#taxi-cancel', '#taxi-result']), state = { t: 1e6, actions: [] };
  const element = () => ({ dataset: {}, style: {}, classList: { toggle() {} }, hidden: false, set innerHTML(_) {}, appendChild() {}, querySelector: element, firstElementChild: { textContent: '' }, closest: () => null, click() { log.push('click'); } });
  const real = { document: globalThis.document, now: performance.now };
  globalThis.document = {
    body: { classList: { toggle() {} }, appendChild() {} }, createElement: element, getElementById: element,
    querySelector: s => ({ ...element(), closest: () => (hidden.has(s) ? {} : null) }),
  };
  performance.now = () => state.t;
  const wheel = wheelWith(buttons), call = name => (...a) => log.push([name, ...a].join(' ').trim());
  const game = {
    playing: true, player: { inVehicle: true }, garages: {}, aviation: { active: false }, controller: { engineOn: true, speedMs: 10, state: { vf: 10 }, gear: 2, manual: true, shiftUp: call('up'), shiftDown: call('dn') },
    hud: { message: t => log.push('msg ' + t) }, toggleIgnition: call('ignition'), runAction: call('run'), cameraController: { toggleMode: call('cam') },
    taxi: { accept: call('taxi-accept'), skip: call('taxi-skip'), cancel: call('taxi-cancel'), offer: null, toggleService: call('taxi-toggle') },
    delivery: { offer: null, order: null, busy: false, acceptOffer: call('ent-accept'), refuseOffer: call('ent-refuse'), cancel: call('ent-cancel') }, ...setup,
  };
  const c = new WheelController(game, { wheel, source: 'wheel', handlers: {} }, { inMenu: false, navigator: {}, menuButton: () => true, wheelState: () => ({}) }, () => state.actions);
  c.quick.show = () => { log.push('quick'); };
  const frame = (ms, ...on) => { state.t += ms; wheel.update([pad(...on)]); c.update(ms / 1000); };
  return { log, hidden, state, game, frame, end: () => { globalThis.document = real.document; performance.now = real.now; } };
}

test('controlador: partida só na partida, e não desliga andando', () => {
  const s = stage(OLD);
  try {
    s.frame(500); s.frame(16, 6);
    assert.match(s.log.pop(), /Pare o carro/);
    s.game.controller.speedMs = 0;
    s.frame(16); s.frame(16, 6);
    assert.deepEqual(s.log.splice(0), ['ignition']);
    s.state.actions = [['partida', 'Desligar motor']];
    s.frame(500); s.frame(500, 0);
    assert.ok(!s.log.includes('ignition'));
  } finally { s.end(); }
});

test('controlador: aceitar e recusar ofertas, com carência para a que acabou de aparecer', () => {
  const s = stage(OLD);
  try {
    s.frame(500);
    s.hidden.delete('#taxi-accept'); s.hidden.delete('#taxi-skip'); s.game.taxi.offer = { id: 7 };
    s.frame(16, 0);
    assert.deepEqual(s.log.splice(0), []);                             // apareceu agora: o toque já vinha
    s.frame(400); s.frame(16, 0);
    assert.deepEqual(s.log.splice(0), ['taxi-accept']);
    s.frame(16); s.frame(16, 2);
    assert.equal(s.log.splice(0)[0], 'taxi-skip');
    // a oferta sumiu com o carro parado: o segundo toque não abre a porta
    s.hidden.add('#taxi-accept'); s.hidden.add('#taxi-skip');
    s.state.actions = [['sair', 'Sair do carro']];
    s.frame(16); s.frame(200, 0);
    assert.deepEqual(s.log.splice(0), []);
    s.frame(1500); s.frame(16, 0);
    assert.deepEqual(s.log.splice(0), ['run sair']);
  } finally { s.end(); }
});

test('controlador: cancelar exige segurar; soltar antes só avisa', () => {
  const s = stage(OLD);
  try {
    s.game.delivery.order = { id: 1 };
    s.frame(500); s.frame(16, 2); s.frame(400, 2); s.frame(16);
    assert.deepEqual(s.log.splice(0), ['msg Segure Botão 3 para cancelar']);
    s.frame(16, 2); s.frame(500, 2); s.frame(600, 2); s.frame(600, 2);
    assert.deepEqual(s.log.splice(0), ['ent-cancel']);
  } finally { s.end(); }
});

test('controlador: com poucos botões, toque age ao soltar e segurar abre o menu rápido', () => {
  const s = stage({ shiftUp: 4, shiftDown: 5, action: 0 });
  try {
    s.state.actions = [['entrega-retirar', 'RETIRAR PEDIDO']];
    s.frame(500); s.frame(400); s.frame(16, 0);
    assert.deepEqual(s.log, []);
    s.frame(100);
    assert.deepEqual(s.log.splice(0), ['run entrega-retirar']);
    s.frame(16, 0); s.frame(600, 0); s.frame(16);
    assert.deepEqual(s.log.splice(0), ['quick']);
    s.frame(16, 4);
    assert.deepEqual(s.log, ['up']);
  } finally { s.end(); }
});
