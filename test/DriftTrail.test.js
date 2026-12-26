// Trilha do Guru: dados iguais nos dois lados, dificuldade crescente e a conta de cada tentativa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chapterOf, goalsOf, LAST, LEVELS, levelAt, mapOf, MILESTONE, nextMilestone, skinAt, SKINS, skinReachable } from '../src/drift/Trail.js';
import { Challenge, OVERTIME } from '../src/drift/Challenge.js';
import { ARENA_IDS } from '../src/environment/maps/arena/arenas.config.js';
import { FINISHES, legendPaint, PAINT_TYPES } from '../src/vehicles/Finishes.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const idle = { active: false, points: 0, combo: 1, time: 0, angle: 0 };
const drifting = o => ({ ...idle, active: true, ...o });

test('trilha: cliente e servidor usam o mesmo arquivo', () => {
  assert.equal(read('src/drift/trail.json'), read('server/src/main/resources/drift-trail.json'));
  assert.match(read('server/src/main/java/br/com/cargame/trail/TrailService.java'), new RegExp(`OVERTIME\\s*=\\s*${OVERTIME}\\b`));
});

test('trilha: ao menos 50 níveis em sequência, cada um com capítulo, lugar que existe e exigências variadas', () => {
  assert.ok(LAST >= 50);
  const places = new Set(['ilha', ...ARENA_IDS]), kinds = new Set();
  LEVELS.forEach((l, i) => {
    assert.equal(l.n, i + 1);
    assert.ok(chapterOf(l.n), `nível ${l.n} sem capítulo`);
    assert.ok(places.has(l.arena), l.arena);
    assert.ok(l.time >= 30 && l.reward > 0 && l.name && l.goals.points > 0);
    if (l.goals.single) assert.ok(l.goals.single <= l.goals.points);
    Object.keys(l.goals).forEach(k => kinds.add(k));
    for (const g of goalsOf(l)) assert.ok(g.label && typeof g.text(0) === 'string');
  });
  assert.deepEqual([...new Set(LEVELS.map(l => l.arena))].sort(), [...places].sort(), 'toda pista tem desafio');
  for (const k of ['single', 'combo', 'drifts', 'hold', 'angle', 'speed', 'clean']) assert.ok(kinds.has(k), k);
  assert.equal(mapOf(levelAt(1)), 'rodovia');
});

test('trilha: exigência e prêmio crescem de dez em dez níveis', () => {
  const avg = (from, f) => LEVELS.slice(from, from + 10).reduce((s, l) => s + f(l), 0) / 10;
  for (let k = 10; k + 10 <= LAST; k += 10) {
    assert.ok(avg(k, l => l.goals.points / l.time) > avg(k - 10, l => l.goals.points / l.time) * 1.1, `pontos por segundo no trecho ${k}`);
    assert.ok(avg(k, l => l.reward) > avg(k - 10, l => l.reward), `prêmio no trecho ${k}`);
  }
});

test('marcos: uma skin a cada 50 níveis, que não está na oficina', () => {
  SKINS.forEach((s, i) => {
    assert.equal(s.level, (i + 1) * MILESTONE);
    assert.equal(legendPaint(s.id), s.paint);
    assert.ok(!FINISHES.some(f => (f.paint || f.hex) === s.paint) && !PAINT_TYPES.some(t => s.paint.endsWith(':' + t.id)), `${s.id} à venda`);
  });
  assert.equal(nextMilestone(0), 50), assert.equal(nextMilestone(49), 50), assert.equal(nextMilestone(50), 100);
  assert.equal(skinAt(50).id, 'fenix');
  assert.ok(skinReachable(skinAt(50)));
});

const level = (goals, time = 10) => ({ n: 1, arena: 'ilha', time, goals, reward: 1 });
test('tentativa: o drift em andamento já conta e encerra na hora', () => {
  const c = new Challenge(level({ points: 1000 }));
  c.onBank(600);
  assert.equal(c.update(0.1, drifting({ points: 300 }), 15), 'run');
  assert.equal(c.update(0.1, drifting({ points: 400 }), 15), 'won');
  assert.equal(c.report('x').points, 1000);
});

test('tentativa: tempo esgotado perde, menos o drift que já estava valendo, com limite', () => {
  const lost = new Challenge(level({ points: 1000 }, 1));
  assert.equal(lost.update(1.1, idle, 5), 'lost'), assert.equal(lost.reason, 'time');
  const c = new Challenge(level({ points: 1000 }, 1));
  assert.equal(c.update(1.1, drifting({ points: 500 }), 15), 'run'), assert.ok(c.overtime);
  assert.equal(c.update(OVERTIME, drifting({ points: 700 }), 15), 'lost');
});

test('tentativa: batida só encerra o nível que pede para não bater', () => {
  const crash = goals => { const c = new Challenge(level(goals)); c.update(0.016, drifting({ points: 10 }), 20); c.update(0.016, idle, 8); return c; };
  assert.equal(crash({ points: 1000 }).state, 'run');
  const c = crash({ points: 1000, clean: true });
  assert.equal(c.state, 'lost'), assert.equal(c.reason, 'crash');
});

test('tentativa: ângulo, velocidade, combo, drifts seguidos e drift único', () => {
  const c = new Challenge(level({ points: 100, angle: { deg: 30, secs: 1 }, speed: { kmh: 50, secs: 1 }, combo: 3, single: 90, drifts: { n: 2, min: 80 }, hold: 2 }, 60));
  c.onBank(90), c.onBank(20);
  for (let i = 0; i < 11; i++) c.update(0.1, drifting({ points: 50, angle: 0.4, combo: 2, time: 1 }), 15);
  assert.equal(c.stats.angleSecs, 0, '23° não vale 30°');
  assert.ok(c.stats.speedSecs > 1 && c.stats.drifts === 1);
  let s;
  for (let i = 0; i < 11; i++) s = c.update(0.1, drifting({ points: 85, angle: 0.6, combo: 3, time: 2.1 }), 10);
  assert.equal(s, 'won');
});
