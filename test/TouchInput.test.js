import test from 'node:test';
import assert from 'node:assert/strict';
import { InputSystem } from '../src/systems/InputSystem.js';

test('botões de toque ("@ação") também movem o personagem a pé', () => {
  const oldAdd = globalThis.addEventListener;
  const oldRemove = globalThis.removeEventListener;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  try {
    const input = new InputSystem({});
    assert.deepEqual({ ...input.movement() }, { forward: 0, right: 0 });
    input.down['@accel'] = 1;
    input.down['@left'] = 1;
    assert.deepEqual({ ...input.movement() }, { forward: 1, right: -1 });
    assert.equal(input.isDown('accel'), true);
    input.down['@brake'] = 1;   // acelerar e frear juntos se anulam, como no teclado
    input.down['@left'] = 0;
    input.down['@right'] = 1;
    assert.deepEqual({ ...input.movement() }, { forward: 0, right: 1 });
    input.releaseAll();
    assert.deepEqual({ ...input.movement() }, { forward: 0, right: 0 });
  } finally {
    globalThis.addEventListener = oldAdd;
    globalThis.removeEventListener = oldRemove;
  }
});

test('◀ ▶ de toque contam como direção (carro) e podem ficar fora do movimento a pé (1ª pessoa)', () => {
  const oldAdd = globalThis.addEventListener;
  const oldRemove = globalThis.removeEventListener;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  try {
    const input = new InputSystem({});
    input.down['@left'] = 1;
    assert.equal(input.held('left'), true);           // o carro lê held(): toque vira o volante
    assert.equal(input.held('left', false), false);
    assert.equal(input.touched('left'), true);
    assert.equal(input.movement(false).right, 0);     // 1ª pessoa: ◀ gira a visão, não anda de lado
    assert.equal(input.movement().right, -1);
    input.down.KeyA = 1;                              // o teclado continua andando de lado
    assert.equal(input.movement(false).right, -1);
  } finally {
    globalThis.addEventListener = oldAdd;
    globalThis.removeEventListener = oldRemove;
  }
});
