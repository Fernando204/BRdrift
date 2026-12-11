import test from 'node:test';
import assert from 'node:assert/strict';
import { steerOutput, pedalOutput, shape } from '../src/input/wheel/AxisChannel.js';
import { parseDeviceId, deviceKey, classifyPad } from '../src/input/wheel/deviceId.js';
import { ProfileStore, sanitizeProfile, defaultProfile } from '../src/input/wheel/ProfileStore.js';
import { Calibrator } from '../src/input/wheel/Calibration.js';
import { WheelInput } from '../src/input/wheel/WheelInput.js';
import { InputSystem } from '../src/systems/InputSystem.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

const memory = () => { const m = {}; return { get: (k, f) => (k in m ? JSON.parse(m[k]) : f), set: (k, v) => { m[k] = JSON.stringify(v); } }; };
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b);
const pad = (id, axes, buttons = [], extra = {}) => ({
  connected: true, index: 0, id, mapping: '', axes, buttons: buttons.map(v => ({ pressed: v > 0.5, value: v })), ...extra,
});

test('direção: centro deslocado e curso assimétrico chegam a ±1 e 0 no centro', () => {
  const cfg = { index: 0, invert: false, min: -0.8, center: 0.1, max: 1, deadzone: 0, saturation: 1, gamma: 1, rotationDeg: 900, gameRotationDeg: 900 };
  near(steerOutput(0.1, cfg), 0);
  near(steerOutput(1, cfg), 1);
  near(steerOutput(-0.8, cfg), -1);
  near(steerOutput(-0.35, cfg), -0.5);
  near(steerOutput(0.55, cfg), 0.5);
  near(steerOutput(1, { ...cfg, invert: true }), -1);
});

test('direção: giro do jogo menor que o físico antecipa o batente; zona morta reescala sem salto', () => {
  const cfg = { index: 0, invert: false, min: -1, center: 0, max: 1, deadzone: 0.1, saturation: 1, gamma: 1, rotationDeg: 900, gameRotationDeg: 450 };
  near(steerOutput(0.5, { ...cfg, deadzone: 0 }), 1);
  near(steerOutput(0.25, { ...cfg, deadzone: 0 }), 0.5);
  near(shape(0.1, 0.1), 0);
  assert.ok(shape(0.11, 0.1) < 0.02);                   // logo acima da zona morta: quase zero (sem degrau)
  near(shape(0.5, 0, 1, 2), 0.25);                      // curva gamma
});

test('pedais: qualquer polaridade/repouso vira 0..1 (corrige o defeito do jogo antigo)', () => {
  const a = { src: 'axis', index: 2, rest: -1, full: 1, invert: false, deadzone: 0, saturation: 1, gamma: 1 };
  const b = { ...a, rest: 1, full: -1 };                // repouso em +1, fundo em -1
  const c = { ...a, rest: 0, full: -1 };                // pedal combinado: centro = solto
  near(pedalOutput(-1, a), 0); near(pedalOutput(1, a), 1);
  near(pedalOutput(1, b), 0); near(pedalOutput(-1, b), 1); near(pedalOutput(0, b), 0.5);
  near(pedalOutput(0.4, c), 0); near(pedalOutput(-0.5, c), 0.5);
  near(pedalOutput(-1, { ...b, invert: true }), 0);
});

test('identificação: Chrome, Firefox e fallback; classificação volante × controle', () => {
  const chrome = parseDeviceId('PXN-V900 (STANDARD GAMEPAD Vendor: 11FF Product: 3331)');
  assert.deepEqual([chrome.vendor, chrome.product, chrome.name], ['11ff', '3331', 'PXN-V900']);
  assert.equal(parseDeviceId('046d-c24f-Logitech G29').name, 'Logitech G29');
  assert.equal(deviceKey(pad('Volante X (Vendor: 1234 Product: abcd)', [0])), '1234:abcd');
  assert.match(deviceKey(pad('Generic USB Joystick', [0, 0, 0], [0, 0])), /^generic-usb-joystick:3a2b$/);
  assert.equal(classifyPad(pad('PXN-V900 (Vendor: 11ff Product: 3331)', [])), 'wheel');
  assert.equal(classifyPad(pad('Xbox 360 Controller (XInput STANDARD GAMEPAD)', [], [], { mapping: 'standard' })), 'gamepad');
  assert.equal(classifyPad(pad('Generic USB Joystick', [])), 'unknown');
  assert.equal(classifyPad(pad('Generic USB Joystick', []), 'wheel'), 'wheel');   // escolha do jogador vence
});

test('perfis: validação, persistência versionada e dados inválidos não derrubam nada', () => {
  const store = memory();
  const ps = new ProfileStore(store, 'w');
  const p = defaultProfile('11ff:3331', 'PXN');
  p.steer = { index: 0, min: -1, center: 0, max: 1, rotationDeg: 900 };
  p.throttle = { index: 2, rest: 1, full: -1 };
  p.buttons = { shiftUp: 4, shiftDown: 99, bogus: 1 };
  ps.set(p);
  const again = new ProfileStore(store, 'w').get('11ff:3331');
  assert.equal(again.steer.index, 0);
  assert.equal(again.throttle.rest, 1);
  assert.deepEqual(again.buttons, { shiftUp: 4 });
  assert.equal(sanitizeProfile('lixo').steer, null);
  assert.equal(sanitizeProfile({ steer: { index: -3 }, tuning: { assist: 9 } }).tuning.assist, 1);
  assert.ok(new ProfileStore({ get: () => 'quebrado', set() {} }).profiles.size === 0);
});

// simula um volante: eixo 0 direção, eixos 1 e 2 pedais com repouso em +1 (invertidos), eixo 3 parado
function driveCalibration(cal, frames) {
  let t = 0;
  for (const f of frames) { for (let i = 0; i < (f.n ?? 1); i++) { cal.feed(f.pad, t); t += 20; } }
}
const W = (axes, buttons = []) => pad('Volante (Vendor: 11ff Product: 3331)', axes, buttons.length ? buttons : Array(12).fill(0));

test('calibração: descobre direção, pedais invertidos e botões sem presumir índices', () => {
  const cal = new Calibrator();
  cal.start(W([0, 1, 1, 0.5]), 0);
  driveCalibration(cal, [{ pad: W([0.01, 1, 1, 0.5]), n: 40 }]);            // repouso
  assert.equal(cal.step.id, 'steer');
  driveCalibration(cal, [
    { pad: W([-0.5, 1, 1, 0.5]) }, { pad: W([-1, 1, 1, 0.5]) }, { pad: W([0.5, 1, 1, 0.5]) },
    { pad: W([1, 1, 1, 0.5]) }, { pad: W([0.01, 1, 1, 0.5]), n: 40 },
  ]);
  assert.equal(cal.result.steer.index, 0);
  near(cal.result.steer.min, -1); near(cal.result.steer.max, 1);
  assert.equal(cal.step.id, 'throttle');
  driveCalibration(cal, [{ pad: W([0, 0, 1, 0.5]) }, { pad: W([0, -1, 1, 0.5]) }, { pad: W([0, 1, 1, 0.5]), n: 3 }]);
  assert.equal(cal.result.throttle.index, 1);
  assert.equal(cal.result.throttle.rest, 1); assert.equal(cal.result.throttle.full, -1);
  driveCalibration(cal, [{ pad: W([0, 1, -1, 0.5]) }, { pad: W([0, 1, 1, 0.5]), n: 3 }]);   // freio no eixo 2 (eixo 3 é fantasma)
  assert.equal(cal.result.brake.index, 2);
  cal.skip();                                                                 // embreagem
  cal.skip();                                                                 // freio de mão
  assert.equal(cal.step.id, 'shiftUp');
  const held = Array(12).fill(0); held[4] = 1;
  driveCalibration(cal, [{ pad: W([0, 1, 1, 0.5]), n: 2 }, { pad: W([0, 1, 1, 0.5], held) }]);
  assert.equal(cal.result.buttons.shiftUp, 4);
  assert.equal(cal.step.id, 'shiftDown');
  driveCalibration(cal, [{ pad: W([0, 1, 1, 0.5], held), n: 5 }]);          // segue segurando: não pode cascatear
  assert.equal(cal.step.id, 'shiftDown');
  assert.equal(cal.result.buttons.shiftDown, undefined);
  driveCalibration(cal, [{ pad: W([0, 1, 1, 0.5]), n: 2 }]);
  const b5 = Array(12).fill(0); b5[5] = 1;
  driveCalibration(cal, [{ pad: W([0, 1, 1, 0.5], b5) }]);
  assert.equal(cal.result.buttons.shiftDown, 5);
});

test('calibração: pedais combinados num eixo só (acelera para um lado, freia para o outro)', () => {
  const cal = new Calibrator();
  cal.start(W([0, 0]), 0);
  driveCalibration(cal, [{ pad: W([0, 0]), n: 40 }]);
  cal.skip();                                                                 // pula a direção
  driveCalibration(cal, [{ pad: W([0, 1]) }, { pad: W([0, 0]), n: 3 }]);
  assert.equal(cal.result.throttle.index, 1);
  driveCalibration(cal, [{ pad: W([0, -1]) }, { pad: W([0, 0]), n: 3 }]);
  assert.equal(cal.result.brake.index, 1);
  assert.ok(cal.result.brake.full < 0 && cal.result.throttle.full > 0);
});

test('calibração: botões já pressionados no início são ignorados; eixo parado não é aceito como pedal', () => {
  const cal = new Calibrator();
  const stuck = Array(12).fill(0); stuck[7] = 1;
  cal.start(W([0, 0.9], stuck), 0);
  driveCalibration(cal, [{ pad: W([0, 0.9], stuck), n: 40 }]);
  cal.skip(); cal.skip(); cal.skip(); cal.skip(); cal.skip();                 // até o 1º botão
  assert.equal(cal.step.id, 'shiftUp');
  driveCalibration(cal, [{ pad: W([0, 0.9], stuck), n: 5 }]);
  assert.equal(cal.step.id, 'shiftUp');                                       // botão 7 grudado não conta
  const no = cal.finishStep();
  assert.equal(no, false);
});

test('WheelInput: aplica o perfil, entrega saídas e bordas de botão; sem perfil fica inativo', () => {
  const store = new ProfileStore(memory(), 'w');
  const wheel = new WheelInput(store);
  const p = W([0.5, 1, 1, 0]);
  wheel.update([p]);
  assert.equal(wheel.active, false);                                          // reconhecido, mas sem calibração
  assert.equal(wheel.owns(p), true);
  const prof = defaultProfile('11ff:3331', 'PXN');
  prof.steer = { index: 0, min: -1, center: 0, max: 1 };
  prof.throttle = { index: 1, rest: 1, full: -1 };
  prof.buttons = { shiftUp: 4 };
  store.set(prof);
  wheel.update([p]); wheel.refresh(); wheel.update([p]);
  assert.equal(wheel.active, true);
  near(wheel.out.steer, 0.5, 0.02);
  near(wheel.out.throttle, 0, 0.001);
  const pushed = W([0, -1, 1, 0], [0, 0, 0, 0, 1]);
  wheel.update([pushed]);
  assert.ok(wheel.out.throttle > 0.95);
  assert.equal(wheel.pressed('shiftUp'), true);
  wheel.update([pushed]);
  assert.equal(wheel.pressed('shiftUp'), false);
  wheel.update([]);                                                           // desconectou
  assert.equal(wheel.active, false); assert.equal(wheel.out.steer, 0);
});

test('InputSystem: volante vira fonte própria e o controle Xbox continua no caminho antigo', () => {
  const g = globalThis, old = { a: g.addEventListener, r: g.removeEventListener, n: Object.getOwnPropertyDescriptor(g, 'navigator') };
  const store = new ProfileStore(memory(), 'w');
  const prof = defaultProfile('11ff:3331', 'PXN');
  prof.steer = { index: 0, min: -1, center: 0, max: 1 };
  prof.throttle = { index: 1, rest: -1, full: 1 };
  prof.brake = { index: 2, rest: -1, full: 1 };
  store.set(prof);
  const wheelPad = pad('PXN-V900 (Vendor: 11ff Product: 3331)', [0.5, 1, -1, 0], Array(12).fill(0), { index: 1 });
  const xbox = pad('Xbox Controller', [0, 0, 0, 0], Array.from({ length: 16 }, () => 0), { index: 0 });
  xbox.buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  g.addEventListener = () => {}; g.removeEventListener = () => {};
  Object.defineProperty(g, 'navigator', { configurable: true, value: { getGamepads: () => [xbox, wheelPad] } });
  try {
    const input = new InputSystem({ gamepadDeadzone: 0.2 }, new WheelInput(store));
    input.update();
    assert.equal(input.gamepad.index, 0);                                     // o volante não vira o "controle"
    assert.equal(input.source, 'wheel');                                      // direção a 50% = atividade
    input.context.driving = true;
    near(input.value('accel'), 1, 0.01);
    near(input.value('brake'), 0, 0.01);
    near(input.value('right'), 0.5, 0.02);
    assert.equal(input.value('left'), 0);
    assert.equal(input.axis('leftX'), 0);                                     // eixos do volante não vazam para os menus
    input.dispose();
  } finally {
    g.addEventListener = old.a; g.removeEventListener = old.r;
    if (old.n) Object.defineProperty(g, 'navigator', old.n); else delete g.navigator;
  }
});

// ---- física: esterço direto do volante
const map = { surfaceUnder(_s, r) { r.onRoad = true; r.distance = 0; }, forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {} };
function carAt(speed) {
  return {
    physics: VEHICLES.chevette.physics, driftMode: false, gear: 3, manual: true, rpm: 4000, throttle: 0, shiftTimer: 0, autoShiftTimer: 0,
    steerInput: 0, engineSound: 0.5, setGear(g) { this.gear = g; }, stockEngine: null, engine: null, tuning: null,
    state: { x: 0, z: 0, h: 0, vx: 0, vz: speed, r: 0, vf: speed, ax: 0, ay: 0, steer: 0, pitch: 0, roll: 0, slipFront: 0, slipRear: 0, slipAngleFront: 0, slipAngleRear: 0, escCut: 1, fyRear: 0 },
  };
}

test('física: esterço direto responde sem o atraso do filtro do teclado e ignora a normalização por velocidade com speedSens 0', () => {
  const run = (input, speed = 25, steps = 3) => {
    const c = carAt(speed);
    for (let i = 0; i < steps; i++) PhysicsSystem.step(c, input, map, 0.0085);
    return c;
  };
  const keyboard = run({ accel: 0, brake: 0, handbrake: false, steer: 1 });
  const wheel = run({ accel: 0, brake: 0, handbrake: false, steer: 1, steerDirect: true, speedSens: 0, assist: 0 });
  assert.ok(wheel.steerInput > keyboard.steerInput * 3, `direto ${wheel.steerInput} vs teclado ${keyboard.steerInput}`);
  assert.ok(Math.abs(wheel.state.steer) > Math.abs(keyboard.state.steer));   // 0.55 rad de curso mesmo a 90 km/h
  const arcade = run({ accel: 0, brake: 0, handbrake: false, steer: 1, steerDirect: true, speedSens: 1, assist: 0 }, 25, 40);
  const prop = run({ accel: 0, brake: 0, handbrake: false, steer: 1, steerDirect: true, speedSens: 0, assist: 0 }, 25, 40);
  assert.ok(Math.abs(prop.state.steer) > Math.abs(arcade.state.steer));
  const half = run({ accel: 0, brake: 0, handbrake: false, steer: 0.5, steerDirect: true, speedSens: 0, assist: 0 }, 25, 40);
  near(Math.abs(half.state.steer) / Math.abs(prop.state.steer), 0.5, 0.05);  // proporcional ao volante
  const left = run({ accel: 0, brake: 0, handbrake: false, steer: -1, steerDirect: true, speedSens: 0, assist: 0 }, 25, 40);
  near(left.state.steer, -prop.state.steer, 1e-6);                           // simétrica
});

test('física: sem steerDirect o comportamento do teclado/controle é idêntico ao anterior', () => {
  const a = carAt(20), b = carAt(20);
  for (let i = 0; i < 60; i++) {
    PhysicsSystem.step(a, { accel: 0.5, brake: 0, handbrake: false, steer: 0.7 }, map, 0.0085);
    PhysicsSystem.step(b, { accel: 0.5, brake: 0, handbrake: false, steer: 0.7, speedSens: 0, assist: 0 }, map, 0.0085);   // campos de volante ignorados
  }
  assert.equal(a.state.h, b.state.h); assert.equal(a.state.vx, b.state.vx);
});

// ---- direcional do volante (eixo "hat"), ré manual e navegação por volante
test('calibração: direcional exposto como eixo (um valor por direção) vira botão; segurar não cascateia', () => {
  const cal = new Calibrator();
  const H = (hat, buttons = []) => W([0, 1, 1, 0.5, 1.2857, hat], buttons);
  cal.start(H(1.2857), 0);
  driveCalibration(cal, [{ pad: H(1.2857), n: 40 }]);
  while (cal.step.id !== 'dpadUp') cal.skip();                                // até "Direcional ↑"
  assert.equal(cal.step.id, 'dpadUp');
  driveCalibration(cal, [{ pad: H(1.2857), n: 2 }, { pad: H(-1), n: 5 }]);   // pressiona "cima"
  assert.deepEqual(cal.result.buttons.dpadUp, { axis: 5, value: -1 });
  driveCalibration(cal, [{ pad: H(-1), n: 6 }]);                              // segura: não pode capturar de novo
  assert.equal(cal.step.id, 'dpadDown');
  driveCalibration(cal, [{ pad: H(1.2857), n: 2 }, { pad: H(0.1429), n: 5 }]);
  assert.deepEqual(cal.result.buttons.dpadDown, { axis: 5, value: 0.1429 });
  cal.skipRest();
  assert.equal(cal.done, true);
});

test('perfil: ligação de eixo/direcional é validada e ativada pelo valor do eixo', async () => {
  const { bindingActive, sameBinding } = await import('../src/input/wheel/AxisChannel.js');
  const p = sanitizeProfile({ buttons: { dpadUp: { axis: 5, value: -1 }, dpadDown: { axis: 'x', value: 1 }, back: 3 } });
  assert.deepEqual(p.buttons, { dpadUp: { axis: 5, value: -1 }, back: 3 });
  const dev = W([0, 0, 0, 0, 0, -1]);
  assert.equal(bindingActive(dev, p.buttons.dpadUp), true);
  assert.equal(bindingActive(W([0, 0, 0, 0, 0, 1.2857]), p.buttons.dpadUp), false);
  assert.equal(sameBinding({ axis: 5, value: -1 }, { axis: 5, value: -0.95 }), true);
});

test('WheelInput: o direcional (eixo) dispara borda de subida e serve à navegação', () => {
  const store = new ProfileStore(memory(), 'w');
  const prof = defaultProfile('11ff:3331', 'PXN');
  prof.steer = { index: 0, min: -1, center: 0, max: 1 };
  prof.buttons = { dpadDown: { axis: 5, value: 0.1429 }, confirm: 2 };
  store.set(prof);
  const wheel = new WheelInput(store);
  wheel.update([W([0, 1, 1, 0, 0, 1.2857])]);
  assert.equal(wheel.pressed('dpadDown'), false);
  wheel.update([W([0, 1, 1, 0, 0, 0.1429])]);
  assert.equal(wheel.pressed('dpadDown'), true);
  wheel.update([W([0, 1, 1, 0, 0, 0.1429])]);
  assert.equal(wheel.pressed('dpadDown'), false);
});

test('física: com volante a ré não engata sozinha no automático; engatada, o acelerador dá ré', () => {
  const base = { brake: 1, accel: 0, handbrake: false, steer: 0 };
  const keyboard = carAt(0); keyboard.manual = false; keyboard.gear = 1;
  const wheel = carAt(0); wheel.manual = false; wheel.gear = 1;
  for (let i = 0; i < 20; i++) {
    PhysicsSystem.step(keyboard, base, map, 0.0085);
    PhysicsSystem.step(wheel, { ...base, manualReverse: true }, map, 0.0085);
  }
  assert.equal(keyboard.gear, -1);                                            // comportamento antigo preservado
  assert.equal(wheel.gear, 1);                                                // volante: só o jogador engata a ré
  const rev = carAt(0); rev.manual = false; rev.gear = -1;
  for (let i = 0; i < 200; i++) PhysicsSystem.step(rev, { accel: 1, brake: 0, handbrake: false, steer: 0, manualReverse: true }, map, 0.0085);
  assert.equal(rev.gear, -1);                                                 // não volta sozinho para a 1ª
  assert.ok(rev.state.vf < -0.5, 'deveria andar de ré: ' + rev.state.vf);     // acelerador = ré
});
