import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { after, test } from 'node:test';
import { GAME } from '../src/utils/Constants.js';
import { MOTORCYCLES } from '../src/vehicles/motorcycles.config.js';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { MOTORCYCLE_IDS, isMotorcycle, vehicleConfig, vehicleKind } from '../src/vehicles/registry.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { CITY_SITES, placeCityExtras } from '../src/environment/maps/citySites.js';
import {
  MOTO_SHOP_LAYOUT as L, MOTO_SPOTS, MOTO_STAND_RADIUS as R, atMotoShopDesk, motoShopBlocks, motoShopFloorAt, motoShopSolids, motoShopToLocal,
  motoShopWorldPoint, motoSpotNear, motoShopRect,
} from '../src/environment/motoshop/MotoShopLayout.js';
import {
  INTERIOR, INTERIOR_BAYS, INTERIOR_CAR_DOOR, INTERIOR_FURNITURE, INTERIOR_MOTO_BAYS, INTERIOR_SPAWN, MOTO_BAY_WIDTH, TRANSPORT_ZONE, bayPoint,
  interiorWalls, motoBaySide,
} from '../src/environment/garage/GarageLayout.js';

const CATALOG = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url)));
after(() => placeCityExtras('salto'));

test('motos: registro próprio, igual ao catálogo do servidor, sem id repetido com carro e com modelo, LOD e foto', () => {
  assert.deepEqual(MOTORCYCLE_IDS, CATALOG.motorcycles.map(m => m.id));
  assert.equal(CATALOG.garages.motoCapacity, 4);
  for (const m of CATALOG.motorcycles) {
    const cfg = vehicleConfig(m.id);
    assert.ok(isMotorcycle(m.id) && vehicleKind(m.id) === 'moto' && !VEHICLES[m.id] && !CATALOG.cars.some(c => c.id === m.id), m.id);
    assert.equal(cfg.name, m.name);
    assert.equal(cfg.fuel.tankLiters, m.tankLiters);
    assert.deepEqual(cfg.colors, m.colors);
    assert.ok(cfg.colors.length >= 2);
    // toda moto se pinta: tem o material da pintura e, se a cor está na textura, a regra que acha a lataria nela
    const glb = readFileSync(new URL('../' + cfg.model, import.meta.url)), gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
    const paint = gltf.materials.filter(x => x.name.startsWith(cfg.paintMaterial));
    assert.ok(paint.length, m.id + ' sem pintura');
    assert.equal(paint.some(x => x.pbrMetallicRoughness.baseColorTexture), !!cfg.paintMask, m.id);
    // garupa atrás do piloto
    assert.ok(cfg.rider.pillion.hip[1] < cfg.rider.hip[1] - 0.2 && cfg.rider.pillion.peg.length === 3, m.id);
    assert.ok(m.price > 0 && cfg.about && cfg.category);
    for (const f of [`assets/ui/cars/${m.id}.webp`, cfg.model]) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
  }
  assert.equal(vehicleKind('civic'), 'carro');
  assert.equal(vehicleConfig('toString'), undefined);
});

test('motos: aceleram, freiam e fazem curva sem sair de lado, na velocidade da ficha', () => {
  const flat = { surfaceUnder(_s, o) { o.onRoad = true, o.distance = 0, o.height = 0; return o; }, forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {} };
  const run = (c, s, input) => { for (let t = 0; t < s; t += GAME.physicsStep) PhysicsSystem.step(c, { accel: 0, brake: 0, handbrake: 0, steer: 0, ...input }, flat, GAME.physicsStep); };
  for (const [id, cfg] of Object.entries(MOTORCYCLES)) {
    const c = new VehicleController(cfg);
    c.engineOn = true;
    run(c, 70, { accel: 1 });
    const top = c.speedMs * 3.6;
    assert.ok(Math.abs(top - cfg.engine.ref.topSpeed) / cfg.engine.ref.topSpeed < 0.08, `${id}: ${top.toFixed(0)} km/h`);
    run(c, 25, { brake: 1 });
    assert.ok(Math.abs(c.speedMs) < 1.6, `${id}: freada e ré (${c.speedMs.toFixed(1)} m/s)`);
    const k = new VehicleController(cfg);
    k.engineOn = true, k.setDriftMode?.(true);
    run(k, 5, { accel: 1 });
    run(k, 4, { accel: 0.5, steer: 1 });
    const s = k.state, slip = Math.abs(Math.atan2(Math.sin(Math.atan2(s.vx, s.vz) - s.h), Math.cos(Math.atan2(s.vx, s.vz) - s.h)));
    assert.ok(Number.isFinite(s.x) && slip < 0.35, `${id}: escorregou ${slip.toFixed(2)}`);
  }
});

test('loja de motos: em toda cidade com concessionária, longe dela, com piso, balcão e exposição alcançáveis', () => {
  for (const [map, S] of Object.entries(CITY_SITES)) {
    assert.equal(!!S.motos, !!S.dealer, map);
    if (!S.motos) continue;
    assert.ok(Math.hypot(S.motos.x - S.dealer.x, S.motos.z - S.dealer.z) > 1000, map);
    placeCityExtras(map);
    assert.equal(L.map, map);
    const p = motoShopWorldPoint(3, -9), l = motoShopToLocal(p.x, p.z);
    assert.ok(Math.abs(l.u - 3) < 1e-9 && Math.abs(l.v + 9) < 1e-9);
    assert.ok(motoShopFloorAt(p.x, p.z) !== null && motoShopBlocks(p.x, p.z) && !motoShopBlocks(p.x + 80, p.z));
    const beside = motoShopWorldPoint(22, -12);
    assert.ok(!motoShopBlocks(beside.x, beside.z, 0, [beside.x, beside.z, Math.cos(L.rotation), -Math.sin(L.rotation), 9, 9]), 'vizinho encostado some');
    const desk = motoShopWorldPoint(0, L.desk.v1 + 0.9);
    assert.ok(atMotoShopDesk(desk.x, desk.z));
  }
  assert.deepEqual([...new Set(MOTO_SPOTS.map(s => s.model))].sort(), MOTORCYCLE_IDS.map((_, i) => i));
  const solids = motoShopSolids();
  MOTO_SPOTS.forEach((s, i) => {
    for (const r of solids) assert.ok(!(s.u + R > r[0] && s.u - R < r[2] && s.v + R > r[1] && s.v - R < r[3]), `disco ${i} encosta em ${r}`);
    MOTO_SPOTS.forEach((o, j) => { if (j > i) assert.ok(Math.hypot(o.u - s.u, o.v - s.v) > 2 * R + 0.7, `discos ${i} e ${j} juntos`); });
    const at = motoShopWorldPoint(s.u + (s.u < 0 ? 1 : -1) * (R + 0.5), s.v);
    assert.equal(motoSpotNear(at.x, at.z), s);
  });
  for (let v = 0; v > L.desk.v1 + 0.6; v -= 0.25) {
    for (const s of MOTO_SPOTS) assert.ok(Math.hypot(s.u, s.v - v) > R + 0.5, 'caminho até o balcão');
    for (const r of solids) assert.ok(!(0.35 > r[0] && -0.35 < r[2] && v + 0.35 > r[1] && v - 0.35 < r[3]), `caminho bate em ${r}`);
  }
  assert.equal(motoShopRect(0, 0, 2, 2).length, 6);
});

test('garagem: 4 vagas de moto que não encostam em carro, porta, móvel nem uma na outra, e dá para chegar em todas', () => {
  assert.equal(INTERIOR_MOTO_BAYS.length, CATALOG.garages.motoCapacity);
  const box = (x, z, hw, hl) => [x - hw, z - hl, x + hw, z + hl], hit = (a, b, m = 0) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
  const fixed = [...interiorWalls(), ...INTERIOR_FURNITURE], T = TRANSPORT_ZONE;
  for (const bay of INTERIOR_MOTO_BAYS) for (const [id, cfg] of Object.entries(MOTORCYCLES)) {
    const [hw, hl] = cfg.bodyHalfSize, b = box(bay.x, bay.z, hw, hl), p = motoBaySide(bay), me = box(p.x, p.z, 0.32, 0.32);
    assert.ok(2 * hw < MOTO_BAY_WIDTH, `${id} não cabe na vaga`);
    for (const r of fixed) assert.ok(!hit(b, r) && !hit(me, r), `${id} na vaga ${bay.index}: ${r}`);
    assert.ok(bay.x + MOTO_BAY_WIDTH / 2 <= INTERIOR_CAR_DOOR.x0 + 0.01 && !hit(b, [T.x0, T.z0, T.x1, T.z1]));
    assert.ok(!hit(me, b), `${id}: o piloto aparece dentro da moto`);
    assert.ok(Math.hypot(INTERIOR_SPAWN.x - bay.x, INTERIOR_SPAWN.z - bay.z) > 5 && bay.z + hl < INTERIOR.z1 - INTERIOR.wall);
    for (const car of INTERIOR_BAYS) for (const [cid, c] of Object.entries(VEHICLES)) {
      const k = c.garageScale ?? 1, [cw, cl] = c.bodyHalfSize || [0.9, 2.2], body = box(car.x, car.z, cw * k, cl * k), q = bayPoint(car, c.door.standPoint[0] * k, c.door.standPoint[1] * k);
      assert.ok(!hit(b, body, 0.7), `${id} e ${cid} apertados`);
      assert.ok(!hit(me, body), `${id}: não dá para chegar na moto com ${cid} na vaga`);
      assert.ok(!hit(box(q.x, q.z, 0.32, 0.32), b), `${cid}: porta bloqueada pela moto`);
    }
  }
});
