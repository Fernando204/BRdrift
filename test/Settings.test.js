import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEYS } from '../src/utils/Constants.js';
import { Settings } from '../src/core/Settings.js';

test('neon offline mantém estado e cor entre sessões', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });

  const settings = new Settings(6);
  settings.neon.astra = { enabled: true, color: '#00e5ff' };
  settings.save();

  const restored = new Settings(6);
  assert.deepEqual(restored.neon.astra, { enabled: true, color: '#00e5ff' });
});
