import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_CYCLE_MS, hourAt, daylight, clockText, NIGHT_BELOW } from '../src/environment/DayCycle.js';

test('um dia inteiro dura 20 minutos e a hora é a mesma para o mesmo instante do servidor', () => {
  assert.equal(DAY_CYCLE_MS, 20 * 60 * 1000);
  const t = 1_795_000_000_000;
  assert.equal(hourAt(t), hourAt(t + DAY_CYCLE_MS));
  assert.ok(Math.abs(hourAt(t + 50_000) - ((hourAt(t) + 1) % 24)) < 1e-9, '1 hora do jogo = 50 s');
});

test('meio-dia é dia pleno, meia-noite é noite, e o entardecer fica entre os dois', () => {
  const noon = daylight(12), midnight = daylight(0), dusk = daylight(18.75);
  assert.equal(noon.light, 1);
  assert.equal(midnight.light, 0);
  assert.ok(dusk.light > 0.1 && dusk.light < 0.9);
  assert.ok(dusk.tint > 0.8, 'pôr do sol alaranjado');
  assert.ok(noon.tint < 0.01 && midnight.tint < 0.01);
  assert.ok(daylight(5.5).light < NIGHT_BELOW && daylight(7).light > NIGHT_BELOW);
});

test('o sol nasce a leste, fica alto ao meio-dia e nunca rente ao chão', () => {
  const morning = daylight(8).sun, noon = daylight(12).sun, evening = daylight(17).sun;
  assert.ok(morning[0] > 0 && evening[0] < 0);
  assert.ok(noon[1] > morning[1]);
  for (let h = 0; h < 24; h += 0.25) {
    const s = daylight(h).sun;
    assert.ok(Math.abs(Math.hypot(...s) - 1) < 1e-9);
    assert.ok(s[1] > 0.2, `luz vinda de cima às ${h} h`);
  }
});

test('relógio do HUD', () => {
  assert.equal(clockText(0), '00:00');
  assert.equal(clockText(18.7), '18:42');
  assert.equal(clockText(23.999), '23:59');
});
