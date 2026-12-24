import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

const IDS = ['ducktail_classico', 'ducktail_esportivo', 'ducktail_largo', 'ducktail_agressivo'];
const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8')).cars.find(c => c.id === 'chevette');
const config = VEHICLES.chevette;
const glb = readFileSync(new URL('../' + config.model, import.meta.url));
const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const meshOf = name => gltf.meshes[gltf.nodes.find(n => n.name === name)?.mesh];
const box = name => meshOf(name).primitives.map(p => gltf.accessors[p.attributes.POSITION])
  .reduce((b, a) => ({ min: b.min.map((v, i) => Math.min(v, a.min[i])), max: b.max.map((v, i) => Math.max(v, a.max[i])) }), { min: [9, 9, 9], max: [-9, -9, -9] });

test('Chevette: catálogo e jogo têm as mesmas peças, e os quatro ducktails são opções de aerofólio', () => {
  assert.deepEqual(catalog.bodyKit.map(k => k.id).sort(), Object.keys(config.bodyKit).sort());
  for (const id of IDS) {
    const item = catalog.bodyKit.find(k => k.id === id);
    assert.equal(item.group, 'aerofolio');
    assert.equal(item.paintFrom, config.bodyKit[id].paintFrom);
    for (const name of [...config.bodyKit[id].objects, ...(config.bodyKit[id].replaces || [])]) assert.ok(meshOf(name), `${id}: ${name}`);
  }
});

test('Ducktails: medidas do Chevette, simétricos, cada um com a sua altura e largura', () => {
  const size = IDS.map(id => box(config.bodyKit[id].objects[0]));
  size.forEach((b, i) => {
    assert.ok(Math.abs(b.min[0] + b.max[0]) < 1e-3, `${IDS[i]} simétrico`);
    assert.ok(b.max[0] <= 0.80, `${IDS[i]} não passa da largura do carro`);
    assert.ok(b.min[1] > 0.785 && b.max[1] < 1.04, `${IDS[i]} acima das lanternas e abaixo do vidro`);
    assert.ok(b.min[2] < -1.93 && b.max[2] < -1.55, `${IDS[i]} na borda da tampa`);
  });
  const height = size.map(b => b.max[1]), width = size.map(b => b.max[0]);
  assert.ok(height[0] < height[2] && height[2] < height[1] && height[1] < height[3], 'clássico < largo < esportivo < agressivo');
  assert.equal(Math.max(...width), width[2], 'o largo é o mais largo');
});

test('Ducktails: malha e materiais enxutos', () => {
  for (const id of IDS) {
    const prims = meshOf(config.bodyKit[id].objects[0]).primitives;
    assert.ok(prims.length <= 3, `${id}: ${prims.length} materiais`);
    assert.ok(prims.reduce((n, p) => n + gltf.accessors[p.indices].count / 3, 0) < 7000, id);
  }
});
