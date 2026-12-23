import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { OPENING_FLAGS, Openings } from '../src/vehicles/Openings.js';
import { LOD_ERRORS, lodsOf, setLods } from '../src/vehicles/GeometryLods.js';
import { EngineBay } from '../src/vehicles/engine/EngineBay.js';
import { engineSpecFor, SWAP_ENGINES } from '../src/vehicles/engine/Engines.js';
import { STATE_FLAGS } from '../src/multiplayer/RemotePlayers.js';

const FOUR_DOORS = new Set(['golf_gti', 'gol_g5', 'astra', 'civic_type_r']);

function nodeNames(model) {
  const glb = readFileSync(new URL('../' + model, import.meta.url));
  return new Set(JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')).nodes.map(n => n.name));
}

test('configuração: toda peça citada existe no modelo; portas de trás só nos carros de quatro portas', () => {
  for (const [id, cfg] of Object.entries(VEHICLES)) {
    const names = nodeNames(cfg.model);
    assert.ok(cfg.hood, id + ' sem capô');
    assert.equal(!!cfg.rearDoor, FOUR_DOORS.has(id), id);
    assert.equal(names.has('Porta_Traseira_Esquerda'), FOUR_DOORS.has(id), id);
    for (const spec of [cfg.door, cfg.rearDoor, cfg.hood]) {
      if (!spec) continue;
      const cited = [...spec.parts, ...Object.keys({ ...spec.carve, ...spec.carveRight, ...spec.fill, ...spec.fixed, ...spec.modelEngine })];
      for (const n of cited) assert.ok(names.has(n), `${id}: "${n}"`);
    }
  }
});

/** Carro de mentira: duas portas próprias, capô e uma malha única com os vidros das duas portas. */
function fakeCar() {
  const model = new Group(), paint = new MeshStandardMaterial({ name: 'Pintura' }), glass = new MeshStandardMaterial({ name: 'Vidro' });
  const box = (name, s, p, m = paint) => { const o = new Mesh(new BoxGeometry(...s), m); o.name = name; o.position.set(...p); model.add(o); return o; };
  box('Porta_Esquerda', [0.05, 0.6, 1], [0.8, 0.5, 0]), box('Porta_Direita', [0.05, 0.6, 1], [-0.8, 0.5, 0]), box('Capo', [1.2, 0.03, 1], [0, 0.9, 1.4]);
  const panes = [1, -1].map(x => new BoxGeometry(0.02, 0.3, 0.8).translate(x * 0.8, 1, 0));
  const windows = new Mesh(mergeGeometries(panes), glass);
  windows.name = 'Vidros';
  setLods(windows.geometry, LOD_ERRORS.map(() => windows.geometry.index.array.slice()));
  model.add(windows);
  const config = {
    door: { hinge: [0.8, 0, 0.5], openAngle: -1, standPoint: [1.4, 0], parts: ['Porta_Esquerda'], carve: { Vidros: [{ box: [0.5, 0.5, -0.6, 1, 1.3, 0.6] }] } },
    hood: { name: 'capô', hinge: [0, 0.9, 0.9], openAngle: -0.9, standPoint: [0, 2.6], parts: ['Capo'] },
  };
  return { model, windows, openings: new Openings(model, config, new Set()) };
}
const boxOf = (o, model) => { model.updateMatrixWorld(true); return new Box3().setFromObject(o); };
const run = (o, s) => { for (let t = 0; t < s; t += 1 / 60) o.update(1 / 60); };

test('cada abertura se mexe sozinha, na própria dobradiça, e volta exatamente para o lugar', () => {
  const { model, openings } = fakeCar(), { fl, fr, hood } = openings.byId;
  assert.deepEqual(openings.list.map(o => o.id), ['fl', 'fr', 'hood']);
  const before = openings.list.map(o => boxOf(o.group, model));
  fl.target = 1;
  let last = 0;
  for (let i = 0; i < 90; i++) { openings.update(1 / 60); assert.ok(fl.amount >= last - 1e-9 && fl.amount - last < 0.05, 'sem saltos'); last = fl.amount; }
  assert.equal(fl.amount, 1);
  assert.ok(fr.closed && hood.closed);
  assert.ok(boxOf(fl.group, model).max.x > before[0].max.x + 0.5, 'abre para fora');
  assert.ok(Math.abs(boxOf(fl.group, model).max.z - 0.5) < 0.06, 'a borda da dobradiça não sai do lugar');
  fr.target = hood.target = 1;
  run(openings, 2);
  assert.ok(boxOf(fr.group, model).min.x < before[1].min.x - 0.5);
  assert.ok(boxOf(hood.group, model).max.y > 1.5);
  assert.ok(Math.abs(boxOf(hood.group, model).min.z - 0.9) < 0.05, 'o capô continua preso atrás');
  openings.closeAll();
  run(openings, 2);
  assert.ok(!openings.anyOpen);
  openings.list.forEach((o, i) => { const b = boxOf(o.group, model); assert.ok(b.min.distanceTo(before[i].min) < 1e-9 && b.max.distanceTo(before[i].max) < 1e-9, o.id); });
});

test('o vidro separado vai para a porta certa, com os níveis de detalhe, e nada se perde', () => {
  const { model, openings } = fakeCar();
  for (const [id, sign] of [['fl', 1], ['fr', -1]]) {
    const pane = openings.byId[id].group.children.find(o => o.name === 'Vidros_Separado');
    const b = boxOf(pane, model);
    assert.ok(sign * b.min.x > 0 && sign * b.max.x > 0, id);
    assert.equal(pane.geometry.index.count, 36);
    assert.ok(lodsOf(pane.geometry).every(l => l.length === 36));
  }
  assert.equal(model.getObjectByName('Vidros'), undefined, 'não sobrou nada na malha de origem');
});

test('andando, o que ficou aberto fecha; o estado vai e volta pelos bits da sala, sem usar os de outra coisa', () => {
  const { openings } = fakeCar(), other = fakeCar().openings;
  openings.get('hood').target = 1, openings.get('fr').target = 1;
  other.flags = openings.flags;
  assert.deepEqual(other.list.map(o => o.open), [false, true, true]);
  run(openings, 2);
  openings.update(1 / 60, 5);
  assert.equal(openings.flags, 0);
  assert.equal(OPENING_FLAGS.fl, STATE_FLAGS.DOOR);
  const used = Object.entries(STATE_FLAGS).filter(([k, v]) => k !== 'DOOR' && !/SHIFT/.test(k)).map(([, v]) => v);
  for (const bit of Object.values(OPENING_FLAGS)) assert.ok(used.every(v => !(v & bit)), String(bit));
});

test('a abertura oferecida é a mais perto de quem está a pé', () => {
  const { openings } = fakeCar(), vs = { x: 10, z: 5, h: Math.PI / 2 };   // frente do carro para +x
  assert.equal(openings.nearest({ x: 12.6, z: 5 }, vs).id, 'hood');
  assert.equal(openings.nearest({ x: 10, z: 5 - 1.4 }, vs).id, 'fl');
  assert.equal(openings.nearest({ x: 10, z: 5 + 1.4 }, vs).id, 'fr');
  assert.equal(openings.nearest({ x: 20, z: 5 }, vs), null);
});

test('cofre: cada carro mostra um motor próprio, dentro do vão e abaixo do capô, também com motor trocado e turbo', () => {
  const shapes = new Set();
  for (const [id, cfg] of Object.entries(VEHICLES)) {
    const setups = [{}, { turbo: 3 }, ...Object.keys(SWAP_ENGINES).map(engine => ({ engine, turbo: 1 }))];
    for (const setup of setups) {
      const bay = new EngineBay(cfg, setup, null, 1.2);
      if (bay.modelEngine) { assert.ok(['mustang_rtr', 'civic_type_r'].includes(id), id); continue; }
      const { box } = bay, b = cfg.hood.bay, label = `${id} ${JSON.stringify(setup)}`;
      assert.ok([...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite), label);
      assert.ok(box.max.y < Math.max(...b.top) - 0.02, `${label}: alto demais ${box.max.y.toFixed(2)}`);
      assert.ok(box.max.x <= b.a + 0.01 && box.min.x >= -b.a - 0.01, `${label}: largo demais ${box.max.x.toFixed(2)}`);
      if (!b.rear) assert.ok(box.max.z <= b.z[1] - 0.02, `${label}: passa do radiador ${box.max.z.toFixed(2)}`);
      assert.ok(box.max.x - box.min.x > 0.35 && box.max.y - box.min.y > 0.3, `${label}: pequeno demais`);
      if (!Object.keys(setup).length) {
        let n = 0;
        bay.group.traverse(o => { if (o.isMesh) n += o.geometry.attributes.position.count; });
        shapes.add(n);
        assert.ok(n < 60000, `${label}: ${n} vértices`);
      }
      bay.dispose();
    }
  }
  assert.equal(shapes.size, Object.values(VEHICLES).filter(c => !c.hood.modelEngine).length, 'nenhum cofre igual a outro');
  assert.ok(engineSpecFor(VEHICLES.chevette, null));
});
