import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroundMaps, MASK_AREA } from '../src/environment/maps/highway/DriftGround.js';
import { treeGeometry } from '../src/environment/maps/highway/DriftGreenery.js';
import { INNER_TREES, PAD, PERIM } from '../src/environment/maps/highway/DriftLayout.js';

test('mapas do chão: pequenos, cobrem o complexo e sabem onde há piso e árvore', () => {
  const { noise, mask, kinds, cell } = createGroundMaps(), N = mask.image.width, at = (u, v) => Math.floor((v - MASK_AREA.v) / cell) * N + Math.floor((u - MASK_AREA.u) / cell);
  assert.ok(noise.image.width <= 256 && N <= 384);
  assert.ok(MASK_AREA.u <= -PERIM.u && MASK_AREA.u + MASK_AREA.size >= PERIM.u);
  assert.equal(kinds[at(PAD.u, PAD.v)], 'pista');
  assert.ok(mask.image.data[at(INNER_TREES[0].u, INNER_TREES[0].v) * 4 + 2] > 80, 'terra ao pé da árvore');
});

test('árvores: leves, com versão de longe mais simples, do tamanho das antigas', () => {
  for (const kind of ['tree', 'tall', 'palm']) {
    const [near, far] = [false, true].map(f => treeGeometry(kind, f)), tris = g => g.index.count / 3;
    assert.ok(tris(near) <= 360, `${kind}: ${tris(near)}`);
    assert.ok(tris(far) <= 130 && tris(far) < tris(near) / 1.5, `${kind} longe: ${tris(far)}`);
    near.computeBoundingBox();
    assert.ok(near.boundingBox.max.y > 5 && near.boundingBox.max.y < 8 && near.boundingBox.min.y <= 0, kind);
    for (const v of near.attributes.position.array) assert.ok(Number.isFinite(v));
  }
});
