import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDeadzone, InputSystem } from '../src/systems/InputSystem.js';

test('deadzone filters small drift and remaps the remaining analog range', () => {
  assert.equal(applyDeadzone(0.1, 0.2), 0);
  assert.equal(applyDeadzone(-0.2, 0.2), 0);
  assert.equal(applyDeadzone(1, 0.2), 1);
  assert.ok(Math.abs(applyDeadzone(-0.6, 0.2) + 0.5) < 1e-12);
});

test('Gamepad API values provide progressive movement, triggers, and one-frame button presses', () => {
  const oldAdd = globalThis.addEventListener;
  const oldRemove = globalThis.removeEventListener;
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[0] = { pressed: true, value: 1 };
  buttons[6] = { pressed: true, value: 0.25 };
  buttons[7] = { pressed: true, value: 0.65 };
  const pad = { connected: true, index: 0, id: 'Xbox Controller', axes: [-0.5, 0.5, 0, 0], buttons };
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad] } });

  try {
    const input = new InputSystem({ gamepadDeadzone: 0.2 });
    input.update();
    assert.equal(input.source, 'gamepad');
    assert.equal(input.buttonPressed('a'), true);
    assert.equal(input.isDown('run'), true);              // a pé, A corre
    assert.equal(input.isDown('hb'), false);
    input.context.driving = true;
    assert.equal(input.isDown('hb'), true);               // dirigindo, A é o freio de mão…
    assert.equal(input.isDown('nitro'), false);           // …e não mais o nitro (LB)
    assert.equal(input.nitroButtonDown(true, 80), false); // este é só o do volante
    assert.equal(input.value('accel'), 0.65);
    assert.equal(input.value('brake'), 0.25);
    input.context.driving = false;
    assert.ok(Math.abs(input.movement().forward + 0.375) < 1e-12);
    assert.ok(Math.abs(input.movement().right + 0.375) < 1e-12);
    input.update();
    assert.equal(input.buttonPressed('a'), false);
    input.dispose();
  } finally {
    if (oldAdd === undefined) delete globalThis.addEventListener;
    else globalThis.addEventListener = oldAdd;
    if (oldRemove === undefined) delete globalThis.removeEventListener;
    else globalThis.removeEventListener = oldRemove;
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  }
});
