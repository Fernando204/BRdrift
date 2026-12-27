import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CIRCUITS } from '../src/social/circuits.data.js';
import { circuitDef } from '../src/social/Circuits.js';
import { RaceTrack } from '../src/systems/race/RaceTrack.js';
import { ARENAS } from '../src/environment/maps/arena/arenas.config.js';
import { buildLayout } from '../src/environment/maps/arena/ArenaLayout.js';

const server = JSON.parse(readFileSync(new URL('../server/src/main/resources/circuits.json', import.meta.url)));
const segment = (x, z, [a, b, c, d]) => { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a - dx * t, z - b - dz * t); };

test('o servidor e o jogo têm as mesmas pistas e os mesmos checkpoints', () => {
  assert.deepEqual(server.map(c => c.id), CIRCUITS.map(c => c.id));
  for (const c of server) {
    const cps = new RaceTrack(circuitDef(c.id, 1)).checkpoints();
    assert.equal(cps.length, c.checkpoints.length, c.id);
    cps.forEach((p, i) => assert.ok(Math.hypot(p.x - c.checkpoints[i][0], p.z - c.checkpoints[i][1]) < 0.2, c.id + ' checkpoint ' + i));
  }
});

test('oito vagas de largada por pista aberta, dentro da pista e longe das barreiras', () => {
  for (const c of CIRCUITS) {
    if (c.base?.includes('vertical')) continue;
    const t = new RaceTrack(circuitDef(c.id, 2)), slots = Array.from({ length: 8 }, (_, i) => t.gridSlot(i));
    slots.forEach((a, i) => {
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(a.x - slots[j].x, a.z - slots[j].z) > 2, `${c.id}: vagas ${i} e ${j}`);
      for (const b of c.barriers) assert.ok(segment(a.x, a.z, b) > 2.4, `${c.id}: vaga ${i} na barreira`);
    });
  }
});

test('com as barreiras de corrida, nenhum carro sai do traçado das arenas', () => {
  for (const id of Object.keys(ARENAS)) {
    if (id === 'show') continue;                       // salão aberto: conferido abaixo
    const L = buildLayout(ARENAS[id]), c = CIRCUITS.find(x => x.id === id), half = ARENAS[id].half;
    const flood = barriers => {
      const seen = new Set(), key = (x, z) => x + ',' + z, open = [[Math.round(L.start.x), Math.round(L.start.z)]];
      let far = 0;
      while (open.length) {
        const [x, z] = open.pop();
        if (seen.has(key(x, z)) || L.field.at(x, z) > -0.9 || barriers.some(b => segment(x, z, b) < 0.95)) continue;
        seen.add(key(x, z));
        const p = L.nearest(x, z);
        far = Math.max(far, Math.hypot(p.x - x, p.z - z) - half);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) open.push([x + dx, z + dz]);
      }
      return far;
    };
    assert.ok(flood([]) > 8, id + ': sem barreiras há saída (é o cenário do drift)');
    assert.ok(flood(c.barriers) < 1.5, id + ': com barreiras não há');
  }
  const show = CIRCUITS.find(x => x.id === 'show').barriers;
  for (let x = -23; x <= 23; x++) assert.ok(show.some(b => segment(x, 0, b) < 0.5), 'muro entre os palcos');
  for (let x = -8; x <= 8; x++) assert.ok(show.some(b => segment(x, 49.6, b) < 0.5), 'saída fechada');
});
