import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';

const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8'));
const GROUPS = { mustang_rtr: ['para_choque_dianteiro', 'splitter', 'canards', 'saias', 'para_choque_traseiro', 'difusor', 'aerofolio', 'alargadores', 'capo', 'persiana', 'tomadas_vidro'] };
for (const id of ['golf_gti', 'civic_type_r', 'escort_xr3', 'gol_g5', 'mustang']) GROUPS[id] = ['splitter', 'saias', 'difusor', 'aerofolio', 'alargadores', 'capo'];
GROUPS.civic = ['para_choque_dianteiro', 'splitter', 'canards', 'saias', 'para_choque_traseiro', 'difusor', 'aerofolio', 'alargadores', 'capo', 'defletor'];
GROUPS.porsche = ['splitter', 'canards', 'saias', 'difusor', 'aerofolio', 'alargadores'];
GROUPS.saveiro = ['splitter', 'saias', 'difusor', 'aerofolio', 'alargadores', 'capo', 'santo_antonio', 'capota'];

/** Nomes dos nós do .glb (só o cabeçalho JSON do arquivo). */
function nodeNames(path) {
  const b = readFileSync(new URL('../' + path, import.meta.url));
  return new Set(JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')).nodes.map(n => n.name));
}

for (const [id0, wanted] of Object.entries(GROUPS)) {
const car = catalog.cars.find(c => c.id === id0), config = VEHICLES[id0];

test(`${id0}: catálogo do servidor e configuração do jogo têm as mesmas peças`, () => {
  assert.deepEqual(car.bodyKit.map(k => k.id).sort(), Object.keys(config.bodyKit).sort());
  for (const k of car.bodyKit) {
    assert.equal(k.paintFrom, config.bodyKit[k.id].paintFrom, k.id);
    if (k.paintFrom) assert.ok(car.parts.some(p => p.id === k.paintFrom), k.id);
    assert.ok(k.price > 0 && k.group, k.id);
  }
  const groups = new Set(car.bodyKit.flatMap(k => k.group.split(' ')));
  for (const g of wanted) assert.ok(groups.has(g), g);
});

test(`${id0}: toda peça existe no modelo, junto com as originais que ela substitui`, () => {
  const names = nodeNames(config.model);
  for (const [id, def] of Object.entries(config.bodyKit)) for (const n of [...def.objects, ...(def.replaces || [])]) assert.ok(names.has(n), `${id}: ${n}`);
});

test(`${id0}: peças que podem ficar juntas não disputam a mesma peça original`, () => {
  const kit = car.bodyKit.map(k => ({ ...k, groups: k.group.split(' '), replaces: config.bodyKit[k.id].replaces || [] }));
  for (const a of kit) for (const b of kit) {
    if (a.id < b.id && !a.groups.some(g => b.groups.includes(g))) assert.ok(!a.replaces.some(n => b.replaces.includes(n)), `${a.id} + ${b.id}`);
  }
});

test(`${id0}: capôs do body-kit abrem com o capô`, () => {
  for (const [id, def] of Object.entries(config.bodyKit)) if (id.startsWith('capo_')) assert.ok(def.objects.every(o => config.hood.parts.includes(o)), id);
});
}
