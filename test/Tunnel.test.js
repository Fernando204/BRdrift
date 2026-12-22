import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, MeshBasicMaterial, DoubleSide, Raycaster, Vector3 } from 'three';
import { hillGeometry } from '../src/environment/maps/city/Tunnel.js';

// larguras em uso: trevos da rodovia (9,4), cidades (11) e rodovia (24)
for (const W of [9.4, 11, 24]) test(`o morro não tampa a boca do túnel de ${W} m`, () => {
  const faceW = W + 29, hill = new Mesh(hillGeometry(faceW, (W - 11) / 2, W), new MeshBasicMaterial({ side: DoubleSide }));
  hill.updateMatrixWorld();
  const hits = (x, y) => new Raycaster(new Vector3(x, y, -20), new Vector3(0, 0, 1), 0, 90).intersectObject(hill).length;
  for (let x = -W / 2 + 0.1; x < W / 2; x += 0.5) for (const y of [0.5, 2, 4.5, 8]) assert.equal(hits(x, y), 0, `x=${x} y=${y}`);
  // fora da parede de concreto o corte continua fechado
  for (const x of [-faceW / 2 - 1, faceW / 2 + 1]) assert.ok(hits(x, 3) > 0);
});
