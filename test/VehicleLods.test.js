import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BoxGeometry, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { LOD_ERRORS, attachLods, lodGeometry, lodsOf, mergeLods, setLods } from '../src/vehicles/GeometryLods.js';
import { CarLod, ParkedCarsLod, levelFor, updateCarLods } from '../src/vehicles/CarLod.js';
import { addVehicleLight, bindSiteLight, removeVehicleLight, useSiteLights, vehicleLights } from '../src/core/VehicleLights.js';
import { roomLit } from '../src/environment/RoomLight.js';

const FAR = LOD_ERRORS.length - 1;

const wheelsIn = glb => JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')).scenes[0].nodes.length;

/** Quantidade de vértices e de índices de cada primitiva de um .glb: { "malha/primitiva": [vértices, índices] }. */
function primitivesOf(glb) {
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')), out = {};
  json.meshes.forEach((mesh, m) => mesh.primitives.forEach((p, k) => {
    out[m + '/' + k] = [json.accessors[p.attributes.POSITION].count, json.accessors[p.indices].count];
  }));
  return out;
}

/** Malhas de peças do body-kit (Kit_*): ficam escondidas até serem instaladas, no lugar das originais. */
function kitMeshes(glb) {
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  return new Set(json.nodes.filter(n => n.name?.startsWith('Kit_') && n.mesh !== undefined).map(n => n.mesh));
}

function headerOf(file) {
  assert.equal(file.toString('latin1', 0, 4), 'BRLD');
  return JSON.parse(file.subarray(8, 8 + file.readUInt32LE(4)).toString('utf8'));
}

test('os níveis de detalhe de cada modelo conferem com o .glb (senão: npm run lods)', () => {
  const models = [...Object.values(VEHICLES).filter(v => !/carreta/.test(v.model)).map(v => v.model), 'assets/models/wheels/rodas.glb'];
  for (const model of new Set(models)) {
    const sidecar = model.replace(/\.glb$/, '.lod.bin');
    assert.ok(existsSync(sidecar), `falta ${sidecar}`);
    const { errors, prims } = headerOf(readFileSync(sidecar)), found = primitivesOf(readFileSync(model)), kit = kitMeshes(readFileSync(model));
    assert.deepEqual(errors, LOD_ERRORS, sidecar);
    const totals = LOD_ERRORS.map(() => 0);
    let farKit = 0;
    for (const [mesh, primitive, vertices, count, levels] of prims) {
      assert.deepEqual([vertices, count], found[mesh + '/' + primitive], `${sidecar}: malha ${mesh}`);
      levels.forEach(([n], k) => { totals[k] += n; });
      if (kit.has(mesh)) farKit += levels[FAR][0];
    }
    for (let k = 1; k < totals.length; k++) assert.ok(totals[k] <= totals[k - 1], `${sidecar}: nível ${k} maior que o anterior`);
    // a biblioteca de rodas tem um modelo por desenho (um carro usa um ou dois): o limite é por roda
    const far = /rodas/.test(model) ? 500 * wheelsIn(readFileSync(model)) : 5000;
    const shown = (totals[FAR] - farKit) / 3;
    assert.ok(shown < far, `${sidecar}: nível de longe com ${shown} triângulos`);
  }
});

test('arquivo de níveis que não confere com o modelo é ignorado', async () => {
  const geometry = new BoxGeometry(), mesh = new Mesh(geometry), scene = new Group().add(mesh);
  const gltf = { scene, parser: { associations: new Map([[mesh, { meshes: 0, primitives: 0 }]]) } };
  const file = (errors, vertices) => {
    const header = new TextEncoder().encode(JSON.stringify({ errors, prims: [[0, 0, vertices, 36, LOD_ERRORS.map(() => [0, 0])]] }));
    const out = new Uint8Array(8 + header.length);
    out.set([0x42, 0x52, 0x4c, 0x44]), new DataView(out.buffer).setUint32(4, header.length, true), out.set(header, 8);
    return out.buffer;
  };
  assert.equal(await attachLods(gltf, file([1, 2], 24)), false);
  assert.equal(await attachLods(gltf, file(LOD_ERRORS, 25)), false);
  assert.equal(lodsOf(geometry), null);
  assert.equal(lodGeometry(geometry, 2), geometry);
  assert.equal(await attachLods(gltf, file(LOD_ERRORS, 24)), true);
  assert.equal(lodGeometry(geometry, 2).index.count, 0);
});

test('fundir malhas soma os níveis das partes sem copiar os vértices', () => {
  const a = new BoxGeometry(), b = new BoxGeometry();
  setLods(a, LOD_ERRORS.map(() => new Uint16Array([0, 1, 2])));
  const merged = mergeGeometries([a, b]);
  mergeLods(merged, [a, b]);
  const level = lodGeometry(merged, 1);
  assert.equal(level.index.count, 3 + 36);                       // b não tem níveis: entra inteira
  assert.equal(level.index.getX(3), b.index.getX(0) + 24);       // e deslocada pelos vértices de a
  assert.equal(level.attributes.position, merged.attributes.position);
});

test('o nível muda só quando o erro cabe na tela, com folga para não ficar alternando', () => {
  assert.equal(levelFor(0, -1), 0);
  assert.equal(levelFor(0, -1, 1), 1);
  assert.equal(levelFor(0.003, 1), 1);                           // no limite: ainda não simplifica
  assert.equal(levelFor(0.0031, 2), 2);                          // já simplificado: continua
  assert.equal(levelFor(0.0036, 1), 2);
  assert.equal(levelFor(1, 0), FAR);
});

function createCar(first = 0) {
  const scene = new Scene(), root = new Group(), body = new Group(), paint = new MeshStandardMaterial({ color: 0xff0000 });
  const state = { open: false };
  for (const x of [-0.5, 0.5]) {
    const mesh = new Mesh(new BoxGeometry(1, 1, 4), paint);
    mesh.position.x = x, mesh.castShadow = true, mesh.layers.set(2);
    setLods(mesh.geometry, LOD_ERRORS.map((_, k) => mesh.geometry.index.array.slice(0, 36 - 6 * k)));
    body.add(mesh);
  }
  root.add(body), scene.add(root);
  const lod = new CarLod(root, [1, 2], first, () => [{ node: body }], () => state.open);
  const camera = new PerspectiveCamera(60, 16 / 9), full = body.children.slice();
  const run = (distance, frames = 1) => {
    camera.position.set(0, 0.5, distance), camera.updateMatrixWorld();
    for (let i = 0; i < frames; i++) scene.updateMatrixWorld(), updateCarLods(scene, camera, 720);
    return lod.level;
  };
  const seen = () => {
    const list = [];
    body.traverse(o => { if (o.isMesh && o.visible && o.layers.mask === 4) list.push(o); });
    return list;
  };
  return { scene, body, paint, state, lod, run, seen, full };
}

test('carro fundido de longe; modelo completo com a porta aberta e quando a pintura muda', () => {
  const { paint, state, lod, run, seen, full } = createCar();
  assert.equal(run(0, 40), 0);
  assert.equal(seen().length, 1);                                // duas malhas viraram uma
  assert.equal(run(500), FAR);
  assert.equal(seen().length, 1);
  assert.ok(full.every(mesh => !mesh.castShadow));               // a sombra vem da malha única

  state.open = true;
  assert.equal(run(500), -1);
  assert.deepEqual(seen(), full);
  assert.ok(full.every(mesh => mesh.castShadow));
  state.open = false;
  assert.equal(run(500), FAR);

  paint.color.set(0x0000ff);
  run(500, 14);
  assert.equal(lod.level, -1);                                   // aparência nova: mostra o modelo completo...
  assert.equal(run(500, 60), FAR);                               // ...e funde de novo quando ela para de mudar

  lod.dispose();
  assert.deepEqual(seen(), full);
});

test('de dentro do carro de outra pessoa: modelo completo', () => {
  const { run, seen, full } = createCar(1);
  assert.equal(run(3, 40), 1);
  assert.equal(run(1), -1);
  assert.deepEqual(seen(), full);
  assert.equal(run(2.1), 1);
  assert.equal(createCar(0).run(1, 40), 0);                      // o carro de quem joga tem um nível próprio para isso
});

test('carro sem sombra continua sem sombra depois de fundir e de desfazer', () => {
  const { paint, body, lod, run, full } = createCar();
  const casters = () => { let n = 0; body.traverse(o => { if (o.isMesh && o.castShadow && o.visible) n++; }); return n; };
  lod.setCastShadow(false);
  run(10, 40);
  assert.equal(casters(), 0);
  paint.color.set(0x00ff00), run(10, 14);
  assert.equal(lod.level, -1);
  assert.equal(casters(), 0);
  lod.setCastShadow(true);
  assert.equal(casters(), full.length);
  lod.dispose();
});

test('carros estacionados usam o nível do mais próximo e ignoram as vagas vazias', () => {
  const geometry = new BoxGeometry(), scene = new Scene();
  setLods(geometry, LOD_ERRORS.map((_, k) => geometry.index.array.slice(0, 36 - 6 * k)));
  const mesh = new InstancedMesh(geometry, new MeshStandardMaterial(), 2);
  mesh.setMatrixAt(0, new Matrix4().makeScale(0, 0, 0));
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, -300));
  scene.add(mesh);
  const lod = new ParkedCarsLod([mesh]), camera = new PerspectiveCamera(60, 16 / 9);
  camera.updateMatrixWorld();
  updateCarLods(scene, camera, 720);
  assert.equal(lod.level, FAR - 1);
  mesh.setMatrixAt(0, new Matrix4());
  updateCarLods(scene, camera, 720);
  assert.equal(lod.level, 0);
  lod.dispose();
});

test('luzes de um lugar (oficina, refletores) vão em uniforms: valem só na passada dos carros e batem com a conta do Three.js', () => {
  const shader = { uniforms: {} }, point = new PointLight(0xffffff, 5, 13, 1.5), hemi = new HemisphereLight(0x8040ff, 0x102030, 2);
  bindSiteLight(shader);
  const U = shader.uniforms;
  point.position.set(1, 2, 3), hemi.position.set(3, 4, 0);
  addVehicleLight(point), addVehicleLight(hemi);
  assert.equal(U.uSiteOn.value, 0);
  useSiteLights(true);
  assert.equal(U.uSiteOn.value, 1);
  assert.deepEqual(U.uSiteLamp.value[0].toArray(), [1, 2, 3, 13]);
  assert.deepEqual(U.uSiteLampColor.value[0].toArray(), [5, 5, 5, 1.5]);
  assert.equal(U.uSiteLamp.value[1].w, 0);
  // getHemisphereLightIrradiance: mix(chão, céu, 0,5 * dot(normal, direção) + 0,5)
  for (const n of [new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(-0.6, 0, 0.8)]) {
    const w = 0.5 * n.dot(new Vector3(0.6, 0.8, 0)) + 0.5, got = n.clone().applyMatrix3(U.uSiteTilt.value).add(U.uSiteBase.value);
    for (const [axis, c] of [['x', 'r'], ['y', 'g'], ['z', 'b']]) assert.ok(Math.abs(got[axis] - 2 * (hemi.groundColor[c] * (1 - w) + hemi.color[c] * w)) < 1e-9);
  }
  useSiteLights(false);
  assert.equal(U.uSiteOn.value, 0);
  removeVehicleLight(point), removeVehicleLight(hemi);
  assert.equal(vehicleLights.size, 0);
});

test('material iluminado pelo salão não divide o shader com outro de código diferente', () => {
  const plain = roomLit(new MeshStandardMaterial()), special = new MeshStandardMaterial();
  special.onBeforeCompile = shader => { shader.fragmentShader += '// outro'; };
  roomLit(special);
  assert.notEqual(plain.customProgramCacheKey(), special.customProgramCacheKey());
  assert.equal(plain.customProgramCacheKey(), roomLit(new MeshStandardMaterial()).customProgramCacheKey());
  assert.equal(roomLit(plain), plain);
});

test('fusão em etapas: igual à de uma vez, refeita se a pintura muda no meio e sem sobras quando o carro é descartado', () => {
  const picture = bake => bake.frames.flatMap(f => f.near).concat(bake.bakeFar().near)
    .flatMap(({ levels: [g] }) => [...Object.values(g.attributes), g.index]).map(a => [...a.array]);
  const steps = createCar(), whole = createCar();
  for (const _ of steps.lod.prepareSteps());
  whole.lod.prepare();
  assert.ok(steps.lod.bake.far);
  assert.deepEqual(picture(steps.lod.bake), picture(whole.lod.bake));

  const painted = createCar(), job = painted.lod.prepareSteps();
  job.next(), job.next();
  painted.paint.color.set(0x0000ff);
  while (!job.next().done);
  const near = painted.lod.bake.frames[0].near[0].levels[0].attributes.color;
  assert.deepEqual([near.getX(0), near.getZ(0)], [0, 1]);          // a cor nova, não a do começo

  const gone = createCar(), half = gone.lod.prepareSteps();
  half.next(), half.next();
  gone.lod.dispose();
  while (!half.next().done);
  gone.lod.prepare();
  assert.equal(gone.lod.bake, null);
  assert.deepEqual(gone.seen(), gone.full);
});
