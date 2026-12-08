import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEYS } from '../src/utils/Constants.js';
import { Settings } from '../src/core/Settings.js';
import { DEFAULT_NEON_COLOR } from '../src/vehicles/Neon.js';

/** localStorage falso só para o teste; devolve o mapa para podermos gravar dados "antigos" ou corrompidos. */
function fakeStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return values;
}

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

test('neon offline é guardado por carro e desligar mantém a cor', t => {
  fakeStorage(t);
  const settings = new Settings(6);
  settings.neon.civic = { enabled: true, color: '#ff1838' };
  settings.neon.chevette = { enabled: false, color: '#25d366' };
  settings.save();

  const restored = new Settings(6);
  assert.deepEqual(restored.neon.civic, { enabled: true, color: '#ff1838' });
  assert.deepEqual(restored.neon.chevette, { enabled: false, color: '#25d366' });
  assert.equal(restored.neon.astra, undefined);
});

test('neon offline ignora dados salvos inválidos', t => {
  const values = fakeStorage(t);
  values.set(STORAGE_KEYS.options, JSON.stringify({
    neon: { civic: { enabled: 1, color: 'azul' }, chevette: null, astra: 'x', gol_g5: { enabled: true, color: '#12ab9f' } },
  }));

  const settings = new Settings(6);
  assert.deepEqual(settings.neon.civic, { enabled: true, color: DEFAULT_NEON_COLOR });   // cor inválida volta ao padrão
  assert.equal(settings.neon.chevette, undefined);
  assert.equal(settings.neon.astra, undefined);
  assert.deepEqual(settings.neon.gol_g5, { enabled: true, color: '#12ab9f' });           // cor livre, fora da paleta
});

test('sem neon salvo, nenhum carro tem neon', t => {
  fakeStorage(t);
  assert.deepEqual(new Settings(6).neon, {});
});
