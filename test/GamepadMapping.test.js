import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, InputSystem, applyRadialDeadzone } from '../src/systems/InputSystem.js';
import {
  PAD_BUTTONS, PAD_CONTEXTS, PAD_GLYPHS, WHEEL_LABEL, WHEEL_SLOTS,
  assignActions, bindingsOf, buttonFor, commandFor, commandSheet, helpLine, isWheelOnly, padLabel, wheelPages, wheelSlot,
} from '../src/input/gamepad/PadMapping.js';
import { contextOf } from '../src/input/gamepad/GamepadController.js';
import { pickNeighbor, stepRange } from '../src/ui/GamepadNavigator.js';
import { hexToHsv, hsvToHex, typeKey } from '../src/ui/PadDialogs.js';
import { WheelInput } from '../src/input/wheel/WheelInput.js';
import { ProfileStore } from '../src/input/wheel/ProfileStore.js';

// ------------------------------------------------------------------ navegador falso
/** Como o Chrome e o Edge: getGamepads() devolve objetos NOVOS e congelados; os antigos nunca mais mudam. */
function browser(run) {
  const names = ['addEventListener', 'removeEventListener'], old = names.map(n => globalThis[n]);
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const pads = [];
  const world = {
    pad(index, id = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', mapping = 'standard') {
      const state = { buttons: Array(17).fill(0), axes: [0, 0, 0, 0] };
      pads[index] = { index, id, mapping, state };
      return state;
    },
    unplug(index) { pads[index] = undefined; },
    events: {},
  };
  globalThis.addEventListener = (type, handler) => { world.events[type] = handler; };
  globalThis.removeEventListener = () => {};
  const getGamepads = () => Array.from({ length: 4 }, (_, i) => {
    const p = pads[i];
    return p ? Object.freeze({
      index: p.index, id: p.id, mapping: p.mapping, connected: true, axes: Object.freeze(p.state.axes.slice()),
      buttons: Object.freeze(p.state.buttons.map(value => Object.freeze({ pressed: value > 0.1, value }))),
    }) : null;
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads } });
  try {
    return run(world);
  } finally {
    names.forEach((n, i) => { if (old[i] === undefined) delete globalThis[n]; else globalThis[n] = old[i]; });
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  }
}
const B = PAD_BUTTONS;

test('regressão: com leituras congeladas (Chrome/Edge) o jogo enxerga cada botão novo, e não só o da conexão', () => browser(world => {
  const pad = world.pad(0), input = new InputSystem({ gamepadDeadzone: 0.16 });
  input.context.driving = true;
  input.update();
  assert.ok(input.gamepad);
  assert.equal(input.value('accel'), 0);
  pad.buttons[B.rt] = 1, pad.axes[0] = -1;
  input.update();
  assert.equal(input.value('accel'), 1);
  assert.equal(input.value('left'), 1);
  assert.ok(input.buttonPressed('rt'));
  pad.buttons[B.rt] = 0, pad.axes[0] = 0;
  input.update();
  assert.equal(input.value('accel'), 0);
  assert.equal(input.value('left'), 0);
  assert.ok(input.buttonReleased('rt'));
}));

test('toque rápido entre dois quadros lentos não se perde (e vale um quadro só)', () => browser(world => {
  const pad = world.pad(0), input = new InputSystem();
  input.update();
  pad.buttons[B.a] = 1, input.samplePad();
  pad.buttons[B.a] = 0, input.samplePad();
  input.update();
  assert.ok(input.buttonPressed('a'));
  input.update();
  assert.ok(!input.buttonPressed('a') && !input.buttonDown('a') && input.buttonReleased('a'));
  pad.buttons[B.b] = 1, input.samplePad(), input.update();      // segurado: uma borda só
  input.samplePad(), input.update();
  assert.ok(input.buttonDown('b') && !input.buttonPressed('b'));
  pad.buttons[B.b] = 0, input.update();
  assert.ok(input.buttonReleased('b'));
  input.dispose();
}));

test('com dois controles, vale aquele em que o jogador apertou um botão (o outro pode ser um dispositivo fantasma)', () => browser(world => {
  world.pad(0, 'Dispositivo HID (STANDARD GAMEPAD)');
  const real = world.pad(1), input = new InputSystem();
  input.update();
  real.buttons[B.a] = 1;
  input.update();
  assert.equal(input.gamepad.index, 1);
  assert.ok(input.buttonPressed('a'));
  real.buttons[B.a] = 0;
  input.update();
  assert.equal(input.gamepad.index, 1);       // continua nele
}));

test('desligar o controle avisa o jogo ainda com o controle como fonte (para pausar) e volta ao teclado', () => browser(world => {
  const pad = world.pad(0), input = new InputSystem(), seen = [];
  input.onGamepadChange = p => seen.push([!!p, input.source]);
  input.update();
  pad.buttons[B.a] = 1, input.update();
  world.unplug(0), input.update();
  assert.deepEqual(seen.at(-1), [false, 'gamepad']);
  assert.equal(input.source, 'keyboard');
  assert.equal(input.isDown('run'), false);
}));

test('segurar: freio de mão, nitro, correr, pular e pescar mudam com a situação', () => browser(world => {
  const pad = world.pad(0), input = new InputSystem(), held = () => ['hb', 'nitro', 'run', 'pesca'].filter(a => input.isDown(a));
  const press = (...names) => { pad.buttons.fill(0); for (const n of names) pad.buttons[B[n]] = 1; input.update(); };
  input.context.driving = true;
  press('a'), assert.deepEqual(held(), ['hb']);
  press('rb'), assert.deepEqual(held(), ['hb']);
  press('lb'), assert.deepEqual(held(), ['nitro']);
  press('x'), assert.deepEqual(held(), []);
  input.context.driving = false;
  press('a'), assert.deepEqual(held(), ['run']);
  press('leftStick'), assert.deepEqual(held(), ['run']);
  press('x'), assert.deepEqual(held(), ['hb']);              // a tecla do freio de mão pula
  input.context.driving = input.context.boating = true;
  press('a'), assert.ok(held().includes('pesca'));
}));

test('o botão que fechou um menu e os da roda de ações não valem na direção até soltar', () => browser(world => {
  const pad = world.pad(0), input = new InputSystem();
  input.context.driving = true;
  pad.buttons[B.a] = 1, input.update();
  input.consumePad();
  assert.equal(input.isDown('hb'), false);
  assert.equal(input.buttonPressed('a'), false);
  input.update(), assert.equal(input.isDown('hb'), false);   // ainda segurando
  pad.buttons[B.a] = 0, input.update();
  pad.buttons[B.a] = 1, input.update();
  assert.equal(input.isDown('hb'), true);
  input.padCaptured = new Set(['a']);
  assert.equal(input.isDown('hb'), false);
}));

test('teclado e mouse retomam as dicas; tremor e o mousemove parado do navegador não', () => browser(world => {
  const pad = world.pad(0), input = new InputSystem();
  input.update();
  pad.buttons[B.a] = 1, input.update(), pad.buttons[B.a] = 0;
  assert.equal(input.source, 'gamepad');
  assert.equal(input.label('partida'), PAD_GLYPHS.left);
  input.padActiveAt = -Infinity;
  world.events.mousemove({ type: 'mousemove', movementX: 0, movementY: 0 });
  assert.equal(input.source, 'gamepad');
  world.events.mousemove({ type: 'mousemove', movementX: 6, movementY: 0 });
  assert.equal(input.source, 'keyboard');
  assert.equal(input.label('partida'), 'I');
  pad.axes[0] = 0.1, input.update();                          // analógico gasto, dentro da zona morta
  assert.equal(input.source, 'keyboard');
  pad.axes[0] = 0.9, input.update();
  assert.equal(input.source, 'gamepad');
  world.events.keydown({ code: 'KeyW', preventDefault() {} });
  assert.equal(input.source, 'keyboard');
}));

test('zona morta circular: some o tremor, chega a 1 e não gruda nos eixos', () => {
  assert.deepEqual(applyRadialDeadzone(0.1, 0.1, 0.16, []), [0, 0]);
  const full = applyRadialDeadzone(1, 0, 0.16, []);
  assert.ok(Math.abs(full[0] - 1) < 1e-9 && full[1] === 0);
  const slight = applyRadialDeadzone(0.6, 0.1, 0.16, []);
  assert.ok(slight[1] > 0.05);                                // zona morta por eixo zeraria este
});

test('controle comum marcado como volante e sem calibração continua funcionando como controle', () => {
  const data = {}, store = new ProfileStore({ get: (k, d) => data[k] ?? d, set: (k, v) => { data[k] = v; } });
  const pad = { index: 0, id: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', mapping: 'standard', connected: true, axes: [0, 0, 0, 0], buttons: [] };
  const wheel = new WheelInput(store), profile = JSON.parse(JSON.stringify(store.ensure('045e:028e', 'Xbox')));
  store.set({ ...profile, role: 'wheel' });
  assert.equal(wheel.owns(pad), false);
  wheel.calibrating = true;                                   // durante a calibração ele é do painel do volante
  assert.equal(wheel.owns(pad), true);
  wheel.calibrating = false;
  store.set({ ...profile, role: 'wheel', buttons: { action: 0 } });
  assert.equal(wheel.owns(pad), true);
});

// ------------------------------------------------------------------ mapa de comandos
/** Estado com tudo disponível, para as páginas da roda. */
const EVERYTHING = { cockpit: true, driving: true, truck: true, thrusters: true, canEdit: true, city: true };
const wheelKeys = s => wheelPages(s).flatMap(p => p.items).map(i => i.run);

test('toda ação do teclado tem um caminho pelo controle', () => {
  const direct = new Set(PAD_CONTEXTS.flatMap(c => [false, true].flatMap(manual => bindingsOf(c, { manual }).map(b => b[1]))));
  const wheel = new Set(wheelKeys(EVERYTHING));
  const analog = { left: 'steer', right: 'steer', acao: 'context', vooSobe: 'voar', vooDesce: 'voar', vooEsq: 'voar', vooDir: 'voar' };
  // o convite de um amigo só existe quando chega: entra na roda como ação do momento, nunca num toque só (ele leva a outro lugar)
  const invite = assignActions([['convite-sim', 'ACEITAR'], ['convite-nao', 'RECUSAR']], 'car');
  assert.equal(invite.context, null);
  assert.equal(invite.list.length, 2);
  const moment = new Set(['aceitar', 'recusar']);
  const missing = ACTIONS.map(a => a[0]).filter(id => !direct.has(analog[id] || id) && !wheel.has('key:' + id) && !moment.has(id));
  assert.deepEqual(missing, []);
  // a pé também: o que não tem botão está na roda
  const onFoot = new Set(wheelKeys({ canEdit: true, city: true }));
  for (const id of ['lights', 'hazard', 'sigL', 'sigR', 'night', 'cam', 'reset', 'map', 'paint', 'man', 'modo', 'hud', 'diag', 'edit']) assert.ok(onFoot.has('key:' + id), id);
});

test('nenhum botão faz duas coisas na mesma situação, e todos existem', () => {
  for (const context of PAD_CONTEXTS) for (const manual of [false, true]) {
    const buttons = bindingsOf(context, { manual }).map(b => b[0]);
    assert.equal(new Set(buttons).size, buttons.length, context);
    for (const b of buttons) assert.ok(b in PAD_BUTTONS || b === 'ls' || b === 'rs', b);
  }
});

test('comandos por situação', () => {
  assert.equal(commandFor('a', 'car'), 'hb');
  assert.equal(commandFor('a', 'foot'), 'run');
  assert.equal(commandFor('a', 'boat'), 'pesca');
  assert.equal(commandFor('a', 'map'), 'mark');
  assert.equal(commandFor('x', 'car'), 'sigL');
  assert.equal(commandFor('x', 'car', { manual: true }), 'dn');
  assert.equal(commandFor('b', 'car', { manual: true }), 'up');
  assert.equal(commandFor('b', 'foot'), 'context');
  assert.equal(commandFor('a', 'workshop'), null);            // carro no elevador: nada
  for (const c of ['car', 'foot', 'boat', 'boatPassenger', 'passenger']) {
    assert.equal(commandFor('start', c), 'pause');
    assert.equal(commandFor('up', c), 'map');
    assert.equal(commandFor('down', c), 'wheel');
    assert.equal(commandFor('y', c), 'vehicle');
  }
  assert.equal(buttonFor('lookBack', 'foot'), null);
});

test('situação do jogo, da mais específica para a mais geral', () => {
  const g = (o = {}) => ({ playing: true, player: { inVehicle: true }, ...o });
  assert.equal(contextOf(g()), 'car');
  assert.equal(contextOf(g({ player: {} })), 'foot');
  assert.equal(contextOf(g({ player: { inPassengerSeat: true } })), 'passenger');
  assert.equal(contextOf(g({ boating: { active: true, role: 'pilot' } })), 'boat');
  assert.equal(contextOf(g({ boating: { active: true, role: 'passenger' } })), 'boatPassenger');
  assert.equal(contextOf(g({ garages: { seated: true }, player: {} })), 'seat');
  assert.equal(contextOf(g({ workshop: { active: true } })), 'workshop');
  assert.equal(contextOf(g({ panelOpen: true })), 'menu');
  assert.equal(contextOf(g({ playing: false })), 'menu');
  assert.equal(contextOf(g({ gpsMap: { open: true } })), 'map');
  assert.equal(contextOf({}), 'menu');
});

test('rótulos das dicas mudam com a situação', () => {
  assert.equal(padLabel('hb', 'car'), 'Ⓐ');
  assert.equal(padLabel('nitro', 'car'), 'LB');
  assert.equal(padLabel('acao', 'car'), '✚→');
  assert.equal(padLabel('acao', 'foot'), 'Ⓑ');
  assert.equal(padLabel('up', 'car', { manual: true }), 'Ⓑ');
  assert.equal(padLabel('up', 'car'), WHEEL_LABEL);
  assert.equal(padLabel('jato', 'car'), WHEEL_LABEL);
  assert.equal(padLabel('partida', 'foot'), '✚←');
  assert.equal(padLabel('left', 'car'), 'LS ←');
  for (const [id] of ACTIONS) for (const c of PAD_CONTEXTS) assert.ok(padLabel(id, c), id + ' ' + c);
});

test('ações do momento: veículo no Ⓨ, a primeira das outras no botão de interagir e o resto na roda', () => {
  const car = assignActions([['oficina-entrar', 'ENTRAR NA OFICINA', 'G'], ['partida', 'Desligar motor', 'I'], ['sair', 'Sair do carro', 'G'], ['guincho', 'Chamar guincho', '']], 'car');
  assert.deepEqual([car.vehicle, car.context], ['sair', 'oficina-entrar']);
  assert.deepEqual(car.list.map(a => a[2]), ['✚→', '✚←', 'Ⓨ', WHEEL_LABEL]);
  const foot = assignActions([['abrir', 'Abrir porta', 'G'], ['', 'Preparando o pedido…', '']], 'foot');
  assert.equal(foot.vehicle, 'abrir');
  assert.equal(foot.list[0][1], 'Entrar no carro');
  assert.deepEqual(foot.list[1], ['', 'Preparando o pedido…', '']);
  // desistir da corrida, soltar a carreta e parar o abastecimento nunca saem num toque só
  const race = assignActions([['corrida-sair', 'Desistir', ''], ['carreta', 'DESENGATAR CARRETA', 'J']], 'car');
  assert.equal(race.context, null);
  assert.ok(isWheelOnly(['carreta', 'DESENGATAR CARRETA']) && !isWheelOnly(['carreta', 'ENGATAR CARRETA']));
});

test('roda de ações: até 8 por página, com tudo o que estava só no HUD', () => {
  const pages = wheelPages({ ...EVERYTHING, actions: [['sair', 'Sair do carro'], ['', 'aviso']], hud: [{ id: '#taxi-cancel', icon: '✖', text: 'Cancelar', keep: true }], services: [{ id: '#btaxi', icon: '🚕', text: 'Modo táxi' }] });
  for (const p of pages) assert.ok(p.items.length >= 1 && p.items.length <= WHEEL_SLOTS, p.title);
  assert.deepEqual(pages[0].items.map(i => i.run), ['act:sair', 'hud:#taxi-cancel']);
  assert.equal(pages[0].items[1].keep, true);
  assert.ok(pages.flatMap(p => p.items).some(i => i.run === 'hud:#btaxi'));
  assert.ok(!wheelKeys({ noCar: true }).includes('key:lights'));      // no barco ou com o carro guardado: nada de carro
  assert.ok(!wheelKeys({ driving: true }).includes('key:edit'));
});

test('analógico aponta a fatia certa da roda', () => {
  assert.equal(wheelSlot(0, 0, 8), -1);
  assert.equal(wheelSlot(0.2, 0.2, 8), -1);
  assert.equal(wheelSlot(0, -1, 8), 0);
  assert.equal(wheelSlot(1, 0, 8), 2);
  assert.equal(wheelSlot(0, 1, 8), 4);
  assert.equal(wheelSlot(-1, 0, 8), 6);
  assert.equal(wheelSlot(-0.3, -1, 8), 0);
  assert.equal(wheelSlot(0, -1, 0), -1);
});

test('a lista de comandos mostra todas as situações e junta botões iguais', () => {
  const sheet = commandSheet(), car = sheet.find(s => s.context === 'car');
  assert.deepEqual(car.rows.find(r => /Freio de mão/.test(r[1]))[0], ['Ⓐ', 'RB']);
  assert.ok(sheet.every(s => s.title && s.rows.length));
  for (const c of ['car', 'foot', 'boat', 'boatPassenger', 'passenger', 'seat']) assert.ok(helpLine(c).length > 20, c);
});

// ------------------------------------------------------------------ foco, barras, teclado e cor
const rect = (x, y, w = 100, h = 40, group = 0) => ({ left: x, top: y, right: x + w, bottom: y + h, group });

test('foco anda para o vizinho daquele lado, dá a volta na vertical e fica na horizontal', () => {
  const grid = [rect(0, 0), rect(120, 0), rect(240, 0), rect(0, 60), rect(120, 60), rect(240, 60)];
  assert.equal(pickNeighbor(grid, 0, 'right'), 1);
  assert.equal(pickNeighbor(grid, 4, 'up'), 1);
  assert.equal(pickNeighbor(grid, 1, 'down'), 4);
  assert.equal(pickNeighbor(grid, 2, 'right'), -1);
  assert.equal(pickNeighbor(grid, 4, 'down'), 1);
  assert.equal(pickNeighbor([], 0, 'down'), -1);
  assert.equal(pickNeighbor(grid, -1, 'down'), 0);
});

test('todos os itens de uma tela são alcançáveis pelo direcional', () => {
  // cartões em duas colunas, uma barra larga, botões de tamanhos diferentes e as abas em outro grupo
  const screen = [rect(300, 5, 80, 50, 1), rect(400, 5, 80, 50, 1), rect(500, 5, 80, 50, 1), rect(20, 100, 200, 90), rect(240, 100, 200, 90), rect(20, 210, 420, 24),
    rect(20, 250, 60, 30), rect(90, 250, 60, 30), rect(380, 250, 60, 30), rect(20, 300, 420, 44)];
  const seen = new Set([3]), queue = [3];
  while (queue.length) for (const d of ['up', 'down', 'left', 'right']) {
    const n = pickNeighbor(screen, queue[0], d);
    if (n >= 0 && !seen.has(n)) seen.add(n), queue.push(n);
    if (d === 'right') queue.shift();
  }
  assert.equal(seen.size, screen.length);
});

test('barras andam em passos exatos e param nos limites', () => {
  assert.equal(stepRange(0.15, 1, { min: '0.1', max: '0.5', step: '0.05' }), 0.2);
  assert.equal(stepRange(0.5, 1, { min: '0.1', max: '0.5', step: '0.05' }), 0.5);
  assert.equal(stepRange(3, -1, { min: '0', max: '100', step: '1' }, 4), 0);
});

test('teclado na tela: maiúsculas, espaço, apagar e limite do campo', () => {
  assert.equal(typeKey('ab', 'c'), 'abc');
  assert.equal(typeKey('ab', 'ç', { shifted: true }), 'abÇ');
  assert.equal(typeKey('ab', 'space'), 'ab ');
  assert.equal(typeKey('ab', 'backspace'), 'a');
  assert.equal(typeKey('ab', 'clear'), '');
  assert.equal(typeKey('abc', 'd', { maxLength: 3 }), 'abc');
  assert.equal(typeKey('abc', 'd', { maxLength: -1 }), 'abcd');
});

test('cor em matiz, saturação e brilho vai e volta', () => {
  assert.equal(hsvToHex({ h: 0, s: 100, v: 100 }), '#ff0000');
  assert.equal(hsvToHex({ h: 120, s: 100, v: 100 }), '#00ff00');
  assert.equal(hsvToHex({ h: 240, s: 100, v: 100 }), '#0000ff');
  assert.deepEqual(hexToHsv('#ffffff'), { h: 0, s: 0, v: 100 });
  for (const hex of ['#c4161c', '#1f4fb5', '#2e8b57', '#777777']) {
    const back = hsvToHex(hexToHsv(hex));
    for (const i of [1, 3, 5]) assert.ok(Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(back.slice(i, i + 2), 16)) <= 4, hex + ' ' + back);
  }
});
