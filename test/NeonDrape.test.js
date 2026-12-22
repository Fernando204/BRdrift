import test from 'node:test';
import assert from 'node:assert/strict';
import { liftSteps } from '../src/vehicles/Neon.js';

const grid = (nx, ny, f) => Float32Array.from({ length: nx * ny }, (_, i) => f(i % nx, Math.floor(i / nx)));

test('halo do neon: numa ladeira a malha não muda', () => {
  const H = grid(8, 9, (i, j) => i * 0.06 - j * 0.04), before = H.slice();
  liftSteps(H, 8, 9);
  H.forEach((h, i) => assert.ok(Math.abs(h - before[i]) < 1e-6));
});

test('halo do neon: antes da guia o ponto sobe à calçada, dos dois lados e nos dois eixos', () => {
  const H = grid(9, 9, i => (i >= 5 ? 0.18 : 0));
  liftSteps(H, 9, 9);
  for (let j = 0; j < 9; j++) assert.ok(Math.abs(H[j * 9 + 4] - 0.18) < 1e-6 && H[j * 9 + 3] === 0);
  const V = grid(9, 9, (i, j) => (j < 4 ? 0.18 : 0));
  liftSteps(V, 9, 9);
  for (let i = 0; i < 9; i++) assert.ok(Math.abs(V[4 * 9 + i] - 0.18) < 1e-6 && V[5 * 9 + i] === 0);
});
