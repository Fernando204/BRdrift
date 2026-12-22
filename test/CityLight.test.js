import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib, MeshPhysicalMaterial, MeshBasicMaterial } from 'three';
import { LAMP, LAMP_CELL, LAMPS_PER_CELL, LampField } from '../src/environment/LampField.js';
import { cityLight, isPlainShader, lightMaterial, polishPaint } from '../src/vehicles/CityLight.js';

test('cada célula guarda as lâmpadas mais fortes, com o tipo e o alcance', () => {
  const f = new LampField();
  for (let k = 0; k < 8; k++) f.add(6 + k * 3, 7.5, 6, 25);
  f.add(500, 5, 500, 14, LAMP.TUNNEL);
  const cell = f.cell(0, 0);
  assert.equal(cell.length, LAMPS_PER_CELL * 4);
  assert.equal(cell[0], 6);                                   // a de cima da célula vem primeiro
  assert.deepEqual([cell[3] % 256, Math.floor(cell[3] / 256)], [25, LAMP.STREET]);
  const far = f.cell(Math.floor(500 / LAMP_CELL), Math.floor(500 / LAMP_CELL));
  assert.deepEqual([far[3] % 256, Math.floor(far[3] / 256), far[7]], [14, LAMP.TUNNEL, 0]);   // as vagas ficam com alcance 0
  assert.equal(f.cell(-20, -20)[3], 0);
});

test('lâmpada nova refaz as células que já tinham sido lidas', () => {
  const f = new LampField();
  assert.equal(f.cell(0, 0)[3], 0);
  f.add(5, 7, 5, 20);
  assert.equal(f.cell(0, 0)[3], 20);
});

test('rua iluminada tem mais cidade em volta do que a estrada escura', () => {
  const f = new LampField();
  for (let x = -100; x <= 100; x += 30) f.add(x, 7.5, 0, 25);
  assert.ok(f.density(0, 0) > 0.5);
  assert.equal(f.density(1000, 0), 0);
});

test('o shader dos carros recebe a luz da cidade (os trechos trocados ainda existem no Three.js)', () => {
  const shader = { uniforms: {}, fragmentShader: ShaderLib.physical.fragmentShader };
  cityLight(shader);
  assert.equal(shader.fragmentShader.match(/carEnvironment\(/g).length, 3);      // a macro e os dois usos (difuso e reflexo)
  assert.match(shader.fragmentShader, /texelFetch\(uLampGrid/);
  assert.ok(shader.uniforms.uLampGrid.value.isDataTexture);
});

test('materiais do carro: com a luz continuam podendo ser fundidos; o pneu perde o brilho branco', () => {
  const tire = new MeshPhysicalMaterial({ name: 'Borracha_Pneu', sheen: 1 }), basic = new MeshBasicMaterial();
  lightMaterial(tire), lightMaterial(basic);
  assert.equal(tire.sheen, 0);
  assert.ok(isPlainShader(tire));
  assert.notEqual(basic.onBeforeCompile, cityLight);
  const paint = new MeshPhysicalMaterial({ roughness: 0.6 });
  polishPaint(paint);
  assert.ok(paint.roughness <= 0.3 && paint.clearcoat === 1);
});
