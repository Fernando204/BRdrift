import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FAIRY_COLORS, FAIRY_EFFECTS, DEFAULT_FAIRY_LIGHTS, normalizeFairyLights, placeBulbs } from '../src/vehicles/FairyLights.js';
import { PAD, XMAS_TREE, surfaceKind } from '../src/environment/maps/highway/DriftLayout.js';

/** Caixa de [x0,y0,z0] a [x1,y1,z1] como peça do carro. */
function box([x0, y0, z0], [x1, y1, z1], paint, part = 0) {
  const positions = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) positions.push(x, y, z);
  return { positions, index: [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3], paint, part };
}
const body = box([-0.8, 0.3, -2], [0.8, 1.1, 2], true);

test('pisca-pisca: só valem as opções das listas, e o servidor tem as mesmas', () => {
  assert.equal(normalizeFairyLights(DEFAULT_FAIRY_LIGHTS), DEFAULT_FAIRY_LIGHTS);
  for (const bad of [null, undefined, 5, '', 'colorido', 'x:pisca', 'colorido:x', 'colorido:pisca:x']) assert.equal(normalizeFairyLights(bad), null);
  const java = readFileSync(new URL('../server/src/main/java/br/com/cargame/garage/GarageService.java', import.meta.url), 'utf8');
  assert.ok(java.includes(`"^(${FAIRY_COLORS.map(c => c.id).join('|')}):(${FAIRY_EFFECTS.map(e => e.id).join('|')})$"`));
});

test('lâmpadas cobrem os cinco lados da lataria, encostadas nela e sem se amontoar', () => {
  const b = placeBulbs([body]);
  assert.ok(b.count > 500 && b.count < 1600, `${b.count} lâmpadas`);
  const sides = new Set();
  for (let i = 0; i < b.count; i++) {
    const [x, y, z] = b.position.slice(i * 3, i * 3 + 3), n = b.normal.slice(i * 3, i * 3 + 3);
    sides.add(n.map(Math.round).join());
    const out = Math.max(Math.abs(x) - 0.8, Math.abs(z) - 2, y - 1.1);
    assert.ok(out > 0.005 && out < 0.02, 'na superfície');
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(x - b.position[j * 3], y - b.position[j * 3 + 1], z - b.position[j * 3 + 2]) > 0.069);
  }
  assert.equal(sides.size, 5, 'nada embaixo do carro');
  assert.ok(b.wires.length / 2 > b.count * 0.8, 'fios ligados');
});

test('vidro na frente da lataria não recebe lâmpada, e a porta leva as dela', () => {
  const glass = box([0.79, 0.7, -0.6], [0.85, 1.05, 0.6], false), door = box([0.7, 0.35, -0.6], [0.84, 0.68, 0.6], true, 1);
  const b = placeBulbs([body, glass, door]);
  let onDoor = 0;
  for (let i = 0; i < b.count; i++) {
    const [x, y, z] = b.position.slice(i * 3, i * 3 + 3);
    if (x > 0.8 && Math.abs(z) < 0.58 && y > 0.71 && y < 1.04) assert.fail('lâmpada no vidro');
    if (b.part[i] === 1) onDoor++, assert.ok(x > 0.8);
  }
  assert.ok(onDoor > 10);
  for (let k = 0; k < b.wires.length; k += 2) assert.equal(b.part[b.wires[k]], b.part[b.wires[k + 1]], 'fio não liga a porta ao resto');
});

test('árvore de Natal: no centro do pátio de 360°, com asfalto em volta para girar', () => {
  const { u, v, base, r, h } = XMAS_TREE;
  assert.ok(u === PAD.u && v === PAD.v && h > 20 && PAD.r - base > 25);
  for (let a = 0; a < 6.28; a += 0.05) for (let d = 0; d < PAD.r - 1; d += 0.5) assert.equal(surfaceKind(u + Math.sin(a) * d, v + Math.cos(a) * d), 'pista');
  assert.ok(base < r);
});
