import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, BufferGeometry, BufferAttribute, MeshBasicMaterial } from 'three';
import { Pacer, PAUSE, Cancelled, finish } from '../src/core/streaming/Pacer.js';
import { Errands, LANE } from '../src/core/streaming/Errands.js';
import { ShaderBank } from '../src/core/streaming/ShaderBank.js';
import { MapStreamer, weigh } from '../src/core/streaming/MapStreamer.js';
import { sharedTexture } from '../src/environment/textures.js';

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); };
/** Quadros de jogo até `done()` (ou o limite). */
async function frames(tick, done, limit = 400) {
  let n = 0;
  while (!done() && n++ < limit) tick(), await settle();
  assert.ok(done(), 'não terminou em ' + limit + ' quadros');
  return n;
}
const busy = ms => { const t = performance.now(); while (performance.now() - t < ms); };

test('Pacer: em segundo plano só trabalha dentro das fatias e devolve o que mudou de global', async () => {
  let global = 'jogo', done = false;
  const p = new Pacer({ background: true, guard: { enter: () => (global = 'montagem'), leave: () => (global = 'jogo') } });
  const seen = [];
  p.job(async () => p.run((function* () { for (let i = 0; i < 6; i++) seen.push(global), busy(2), yield 'etapa'; })())).then(() => (done = true));
  await settle();
  assert.equal(seen.length, 0, 'sem fatia não começa');
  const n = await frames(() => { assert.equal(global, 'jogo'); p.tick(3); }, () => done);
  assert.ok(n >= 3, 'dividiu em vários quadros: ' + n);
  assert.deepEqual(new Set(seen), new Set(['montagem']));
  assert.equal(global, 'jogo');
});

test('Pacer: drive roda dentro do tick, PAUSE encerra a fatia e boost termina na frente', async () => {
  const p = new Pacer({ background: true });
  let inTick = false, out = null, steps = 0;
  p.job(() => p.drive((function* () { for (let i = 0; i < 50; i++) { if (p.background) assert.ok(inTick); steps++; yield PAUSE; } return 'fim'; })())).then(v => (out = v));
  await settle();
  p.tick(5);
  await settle();
  for (let i = 0; i < 3; i++) inTick = true, p.tick(50), inTick = false;
  await settle();
  assert.equal(steps, 3);
  p.boost();
  await frames(() => {}, () => out === 'fim');
  assert.equal(steps, 50);
});

test('Pacer: cancelar interrompe com Cancelled, parado em run ou em drive', async () => {
  for (const how of ['run', 'drive']) {
    const p = new Pacer({ background: true });
    let err = null;
    p.job(() => p[how]((function* () { for (;;) yield PAUSE; })())).catch(e => (err = e));
    await settle(), p.tick(5), await settle(), p.tick(5), await settle();
    p.cancel();
    await settle();
    assert.ok(err instanceof Cancelled, how);
  }
});

test('finish leva o gerador ao fim e devolve o resultado', () => {
  assert.equal(finish((function* () { yield; yield 'x'; return 7; })()), 7);
});

test('Errands: um por vez, em ordem; falha não trava a fila; boost termina sem quadros', async () => {
  const e = new Errands(), log = [], warn = console.warn;
  console.warn = () => {};
  const slow = e.run('rua', async p => p.run((function* () { for (;;) yield PAUSE; })()));
  const a = e.run('a', async p => { await p.run((function* () { log.push('a1'); yield PAUSE; log.push('a2'); })()); }, LANE.NOW);
  const b = e.run('b', async () => { log.push('b'); throw new Error('de propósito'); }, LANE.NOW);
  const c = e.run('c', async p => p.run((function* () { for (let i = 0; i < 5; i++) yield PAUSE; log.push('c'); })()), LANE.NOW);
  await settle();
  e.boost();
  assert.deepEqual(await Promise.all([a, b, c]), [true, false, true]);
  console.warn = warn;
  assert.deepEqual(log, ['a1', 'a2', 'b', 'c']);
  assert.equal(e.hurry, false);
  assert.equal(e.now.name, 'rua', 'a outra fila não atrasou estas, nem foi apressada');
  e.clear();
  assert.equal(await slow, false);
  assert.equal(e.busy, false);
});

test('sharedTexture: criada uma vez e nenhum mapa a solta', () => {
  let made = 0, freed = 0;
  const make = () => (made++, { dispose: () => freed++ });
  const t = sharedTexture('teste', make);
  assert.equal(sharedTexture('teste', make), t);
  t.dispose();
  assert.deepEqual([made, freed], [1, 0]);
});

test('ShaderBank: segura os programas em uso e solta os mais antigos acima do limite', () => {
  const programs = Array.from({ length: 520 }, (_, i) => ({ id: i, cacheKey: 'k' + i, usedTimes: 1, type: 'MeshStandardMaterial', destroy() { this.gone = true; } }));
  const gl = { info: { programs }, properties: { get: () => ({}) } };
  const bank = new ShaderBank(gl);
  bank.keep(), bank.keep();
  assert.equal(programs.length, 520, 'em uso: nenhum sai, nem acima do limite');
  assert.ok(programs.every(p => p.usedTimes === 2), 'cada um é segurado uma vez só');
  const old = programs.slice(0, 100);
  for (const p of old) p.usedTimes--;              // os materiais deles foram descartados
  bank.keep();
  assert.equal(programs.length, 480);
  assert.equal(old.filter(p => p.gone).length, 40);
});

function host(log) {
  const map = id => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(300), 3));
    const group = new Group().add(new Mesh(g, new MeshBasicMaterial()));
    return { id, group, start: [0, 0], tunnels: [] };
  };
  return {
    place: id => (log.placed = id), position: () => log.at || { x: 0, z: 0 }, canStream: id => id !== 'circuito',
    create: async (id, pacer) => { log.made.push(id); await pacer.run((function* () { for (let i = 0; i < 5; i++) yield PAUSE; })()); return map(id); },
    ready() {}, eyes: () => null, sleep: m => (m.asleep = true), wake: m => (m.asleep = false), keepShaders() {},
    free: m => log.freed.push(m.id), warmer: { *essential() { yield PAUSE; return (function* () { yield PAUSE; })(); } }, map,
  };
}
const fresh = memoryGb => { const log = { made: [], freed: [] }, h = host(log), s = new MapStreamer(h, { memoryGb }); s.active = h.map('salto'); return { log, h, s }; };

test('MapStreamer: prevê pela direção e pela velocidade, e só mapas que podem ser preparados', () => {
  const { s } = fresh(8), city = { tunnels: [{ to: 'praia', x: 0, z: 800 }, { to: 'rodovia', x: 0, z: -800 }, { to: 'circuito', x: 0, z: 20 }] };
  assert.equal(s.predict(city, { x: 0, z: 0, vx: 0, vz: 25 }).id, 'praia');
  assert.equal(s.predict(city, { x: 0, z: 0, vx: 0, vz: -25 }).id, 'rodovia');
  assert.equal(s.predict(city, { x: 0, z: 0, vx: 0, vz: 0 }), null, 'parado e longe: nada');
  assert.equal(s.predict(city, { x: 0, z: 700, vx: 0, vz: 0 }).id, 'praia', 'parado perto da boca');
});

test('MapStreamer: prepara em segundo plano, entrega na hora, guarda o anterior e reaproveita', async () => {
  const { log, h, s } = fresh(8), salto = s.active;
  s.prepare('praia');
  await frames(() => s.tick(1, 16), () => !s.job);
  assert.ok(s.isReady('praia'));
  assert.equal(log.placed, 'salto', 'o global volta ao mapa ativo');
  const { map } = await s.take('praia', 'salto');
  s.active = map, s.park(salto);
  assert.equal(salto.asleep, true);
  assert.ok(s.isReady('salto'));
  const back = await s.take('salto', 'praia');
  assert.equal(back.map, salto);
  assert.equal(salto.asleep, false);
  assert.deepEqual(log.made, ['praia']);
  assert.ok(h);
});

test('MapStreamer: chegar antes de terminar conclui a mesma montagem', async () => {
  const { log, s } = fresh(8);
  s.prepare('praia');
  await settle(), s.tick(1, 16), await settle();
  const { map } = await s.take('praia', 'salto');
  assert.equal(map.id, 'praia');
  assert.deepEqual(log.made, ['praia']);
});

test('MapStreamer: limite de mapas guardados pela memória, e o descarte é um por quadro', async () => {
  for (const [gb, max] of [[8, 2], [4, 1], [2, 0]]) {
    const { log, h, s } = fresh(gb);
    for (const id of ['a', 'b', 'c', 'd']) s.park(h.map(id));
    assert.equal(s.parked.size, max, gb + ' GB');
    const before = log.freed.length;
    s.tick(1, 16);
    assert.equal(log.freed.length, before + 1);
    while (s.trash.length) s.tick(1, 16);
    assert.deepEqual(log.freed, ['a', 'b', 'c', 'd'].slice(0, 4 - max));
    s.clear();
    while (s.trash.length) s.tick(1, 16);
    assert.equal(log.freed.length, 4, 'nada fica preso');
  }
});

test('MapStreamer: desistir do túnel cancela a montagem', async () => {
  const { log, s } = fresh(8), city = { tunnels: [{ to: 'praia', x: 0, z: 0 }] };
  s.prepare('praia');
  await settle();
  log.at = { x: 0, z: 1500 };
  for (let i = 0; i < 25; i++) s.watch(0.3, city, { x: 0, z: 1500, vx: 0, vz: 20 });
  assert.equal(s.job, null);
  await settle();
  assert.equal(s.isReady('praia'), false);
});

test('weigh conta cada buffer uma vez, mesmo dividido entre malhas', () => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(300), 3));
  const m = new MeshBasicMaterial();
  assert.equal(weigh(new Group().add(new Mesh(g, m), new Mesh(g, m))), 2400);
});

test('MapStreamer: quem sai antes de o mapa ir inteiro à GPU o encontra sem remontar, e ele termina depois', async () => {
  const { log, s } = fresh(8), salto = s.active;
  const { map } = await s.take('praia', 'salto');
  assert.ok(s.partial.has(map));
  s.active = map, s.park(salto);
  const back = await s.take('salto', 'praia');
  s.active = back.map, s.park(map);
  assert.ok(s.partial.has(map), 'guardado pela metade');
  s.prepare('praia');
  await frames(() => s.tick(1, 16), () => !s.job);
  assert.ok(!s.partial.has(map) && s.isReady('praia'));
  assert.deepEqual([log.made, log.freed, s.trash.length], [['praia'], [], 0]);
});

test('MapStreamer: begin() começa a montagem que take() entrega; chegando pelo ar, vai tudo antes', async () => {
  const { log, s } = fresh(8);
  s.begin('praia', true);
  assert.equal(s.job.wide, true);
  const { map } = await s.take('praia', 'salto');
  assert.equal(map.id, 'praia');
  assert.deepEqual(log.made, ['praia']);
  s.park(map), s.clear();
  s.active = { id: 'salto', tunnels: [] };
  s.prepare('rodovia');                                    // preparado para o túnel...
  await frames(() => s.tick(1, 16), () => s.job?.essential || !s.job);
  s.begin('rodovia', true);                                // ...mas a viagem é de avião
  const air = await s.take('rodovia', 'salto');
  assert.ok(!s.partial.has(air.map), 'nada ficou para depois');
});

test('MapStreamer: salto de posição só pede preparo com o mapa pela metade, e o novo lugar passa à frente', async () => {
  const { h, s } = fresh(8), spots = [], essential = h.warmer.essential;
  h.warmer.essential = (g, at) => (spots.push(at.x), essential(g, at));
  assert.equal(s.leapt({ x: 9000, z: 0 }), false, 'mapa inteiro na GPU: nada a fazer');
  const { map } = await s.take('praia', 'salto');
  s.active = map;
  assert.equal(s.leapt({ x: 0, z: 0 }), false, 'na boca do túnel');
  assert.equal(s.leapt({ x: 3, z: 0 }), false, 'dirigindo');
  assert.equal(s.leapt({ x: 4000, z: 0 }), true);
  await s.settle({ x: 4000, z: 0, h: 0 });
  assert.deepEqual(spots, [0, 4000]);
  assert.equal(s.leapt({ x: 4001, z: 0 }), false);
  await frames(() => s.tick(1, 16), () => !s.job);
  assert.ok(!s.partial.has(map) && !s.trash.length);
  assert.equal(s.leapt({ x: 0, z: 0 }), false, 'terminou: pode aparecer em qualquer lugar');
});

test('MapStreamer: quem já entra longe da chegada (posição gravada) conta como salto', async () => {
  const { s } = fresh(8);
  s.active = (await s.take('praia', 'salto')).map;
  assert.equal(s.leapt({ x: 0, z: 2000 }), true);
});
