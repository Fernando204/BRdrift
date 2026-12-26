// Pistas de drift: espaço livre, nada em cima da pista e o servidor conhecendo todas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARENA_IDS, ARENAS } from '../src/environment/maps/arena/arenas.config.js';
import { arenaCrowd, buildLayout, pitCrew } from '../src/environment/maps/arena/ArenaLayout.js';
import { DriftCollision } from '../src/environment/maps/highway/DriftCollision.js';

const java = f => readFileSync(new URL('../server/src/main/java/br/com/cargame/' + f, import.meta.url), 'utf8');
const layouts = ARENA_IDS.map(id => [id, buildLayout(ARENAS[id])]);
/** Pontos de um retângulo girado, a cada ~2 m. */
function* cells(r) {
  const c = Math.cos(r.rot), s = Math.sin(r.rot);
  for (let i = -r.hw; i <= r.hw; i += Math.min(2, r.hw * 2)) for (let j = -r.hd; j <= r.hd; j += Math.min(2, r.hd * 2)) yield [r.u + i * c + j * s, r.v - i * s + j * c];
}

test('são ao menos cinco pistas, com traçado, lugar e tema próprios', () => {
  assert.ok(ARENA_IDS.length >= 5);
  for (const k of ['name', 'place', 'theme', 'color', 'feel']) assert.equal(new Set(ARENA_IDS.map(id => ARENAS[id][k])).size, ARENA_IDS.length, k);
  assert.equal(new Set(layouts.map(([, L]) => Math.round(L.length))).size, ARENA_IDS.length);
});

test('o servidor aceita todas: posição, mensagens, salas e reboque', () => {
  for (const f of ['position/PositionService.java', 'mp/GameSocketHandler.java', 'mp/RoomService.java', 'freight/TrailerController.java'])
    for (const id of ARENA_IDS) assert.ok(java(f).includes(`"${id}"`), `${id} em ${f}`);
});

for (const [id, L] of layouts) {
  test(`${id}: entrada, largada, Guru e traçado com folga dos muros`, () => {
    assert.ok(L.field.at(L.spawn.x, L.spawn.z) < -2.5, 'entrada');
    assert.ok(L.field.at(L.start.x, L.start.z) < -4, 'largada');
    assert.ok(L.field.at(ARENAS[id].guru[0], ARENAS[id].guru[1]) < -0.6, 'Guru');
    for (const p of L.line) assert.ok(L.field.at(p.x, p.z) < -4, `traçado em ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
  });
  test(`${id}: arquibancadas fora da pista, com público e boxes com equipe`, () => {
    assert.ok(L.stands.length >= 3 && L.pits[0].n >= 6);
    for (const s of L.solids.rects.filter(r => r.tag === 'arquibancada')) for (const [x, z] of cells(s)) assert.ok(L.field.at(x, z) > 0, `arquibancada em ${x.toFixed(0)}, ${z.toFixed(0)}`);
    assert.ok(arenaCrowd(L.stands).length > 300 && pitCrew(L.pits).length >= 5);
  });
  test(`${id}: o carro cabe no traçado inteiro e o muro não deixa atravessar`, () => {
    const col = new DriftCollision([], L.solids);
    for (const p of L.line) { let hit = 0; col.resolve({ u: p.x, v: p.z }, p.h, [0.95, 2.25], 0, () => hit++); assert.equal(hit, 0, `batida no meio da pista em ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`); }
    for (const w of L.walls.filter((_, i) => i % 7 === 0)) {
      const at = { u: (w.a[0] + w.b[0]) / 2, v: (w.a[1] + w.b[1]) / 2 }; let push = 0;
      col.resolve(at, 0, null, 0.45, (_x, _z, d) => { push = Math.max(push, d); });
      assert.ok(push > 0.1, `muro sem colisão em ${at.u.toFixed(0)}, ${at.v.toFixed(0)}`);
    }
  });
}
