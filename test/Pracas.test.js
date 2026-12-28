import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RoadNetwork } from '../src/environment/maps/city/RoadNetwork.js';

test('pisos das praças: nenhum vazio (gerador) e nenhum em cima de rua', () => {
  for (const id of ['jua', 'tupi', 'maraca', 'pitanga', 'aurora', 'itavera']) {
    const D = JSON.parse(readFileSync(new URL(`../assets/maps/${id}/${id}.json`, import.meta.url)));
    const net = new RoadNetwork(D.ruas.map(r => ({ c: r[0], n: r[1], P: r.slice(2).map(v => v / 10) })), D.larguras);
    assert.ok(D.pracas.length, id);
    D.pracas.forEach((t, i) => {
      assert.ok(t.length >= 6 && t.length % 6 === 0, `${id}: piso ${i} vazio`);
      for (let k = 0; k < t.length; k += 6) for (let a = 0; a < 10; a++) for (let b = 0; b < 10 - a; b++) {
        const u = (a + 0.3) / 10.6, v = (b + 0.3) / 10.6, w = 1 - u - v;
        const x = (u * t[k] + v * t[k + 2] + w * t[k + 4]) / 10, z = (u * t[k + 1] + v * t[k + 3] + w * t[k + 5]) / 10;
        assert.ok(!net.isOnRoad(x, z), `${id}: piso ${i} em cima da rua em ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    });
  }
});
