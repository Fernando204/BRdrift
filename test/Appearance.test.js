import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Appearance, HAIRS, BODIES } from '../src/characters/Appearance.js';
import { mulberry32 } from '../src/environment/club/ClubLayout.js';

test('mesmo nome gera a mesma aparência (todos os clientes veem o mesmo personagem)', () => {
  assert.deepEqual(Appearance.fromSeed('fernando'), Appearance.fromSeed('fernando'));
  assert.equal(Appearance.key(Appearance.fromSeed('ana')), Appearance.key(Appearance.fromSeed('ana')));
});

test('nomes diferentes variam a aparência', () => {
  const keys = new Set();
  for (let i = 0; i < 40; i++) keys.add(Appearance.key(Appearance.fromSeed('jogador' + i)));
  assert.ok(keys.size > 30, `só ${keys.size} aparências diferentes em 40 nomes`);
});

test('aparência sempre válida: corpo, cabelo do corpo, escala humana', () => {
  for (let i = 0; i < 200; i++) {
    const look = Appearance.random();
    assert.ok(BODIES.includes(look.body));
    assert.ok(HAIRS[look.body].includes(look.hair));
    assert.ok(look.scale > 0.9 && look.scale <= 1.0);
    if (look.beard) assert.equal(look.body, 'male');
    if (look.shorts) assert.equal(look.longSleeves, false);
  }
});

test('campos fixos (uniforme) são respeitados', () => {
  const look = Appearance.random({ shirt: 0x127c6a, pants: 0x2a2f3b, shorts: false });
  assert.equal(look.shirt, 0x127c6a);
  assert.equal(look.pants, 0x2a2f3b);
  assert.equal(look.shorts, false);
});

test('aparência de NPC pode usar uma semente compartilhada', () => {
  const create = () => Appearance.random(undefined, mulberry32(42));
  assert.deepEqual(create(), create());
});
