import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { tuningFor } from '../src/vehicles/Tuning.js';
import { engineFor, CV } from '../src/vehicles/engine/EngineModel.js';
import { ENGINE_IDS, SWAP_ENGINES, engineById, engineSpecFor } from '../src/vehicles/engine/Engines.js';
import { chassisFor, coupledPhysics } from '../src/vehicles/Chassis.js';
import { estimatePerformance } from '../src/vehicles/PerformanceEstimate.js';
import { estimateConsumption, fuelModelFor, fuelModel } from '../src/vehicles/FuelModel.js';
import { gearRatiosFor } from '../src/vehicles/ChassisParts.js';
import { Settings } from '../src/core/Settings.js';
import { GAME } from '../src/utils/Constants.js';

// Troca de motor: qualquer motor da biblioteca em qualquer carro, com a física de verdade (curva calculada, peso,
// centro de gravidade, inércia, embreagem, consumo). Estes testes conferem a calibração dos motores com as fichas
// reais e que a troca muda o carro inteiro, não só um número na tela.

const CARS = Object.keys(VEHICLES);
const FLAT = {
  surfaceUnder(_s, out) { out.onRoad = true; out.distance = 0; out.height = 0; return out; },
  forEachObstacleNear() {},
  collideVehicle() {},
  updateProgress() {},
};

test('biblioteca: cada motor bate a ficha real (potência e torque a até 6%, giros a até 500 rpm) e trabalha com folga', () => {
  for (const [id, spec] of Object.entries(SWAP_ENGINES)) {
    const e = engineFor(VEHICLES.chevette, { engine: id }), r = spec.ref, p = e.peak;
    assert.equal(e.spec.name, spec.name, id);
    assert.ok(Math.abs(p.powerCv / r.powerCv - 1) < 0.06, `${id}: ${p.powerCv.toFixed(1)} cv (ficha ${r.powerCv})`);
    assert.ok(Math.abs(p.torque / r.torque - 1) < 0.06, `${id}: ${p.torque.toFixed(1)} N·m (ficha ${r.torque})`);
    assert.ok(Math.abs(p.powerRpm - r.powerRpm) <= 500, `${id}: potência a ${p.powerRpm} rpm (ficha ${r.powerRpm})`);
    assert.ok(Math.abs(p.torqueRpm - r.torqueRpm) <= 500, `${id}: torque a ${p.torqueRpm} rpm (ficha ${r.torqueRpm})`);
    assert.equal(e.issues.length, 0, id);
    assert.ok(Math.max(...Object.values(e.stress)) < 0.9, `${id}: o motor de série trabalha com folga`);
    assert.ok(e.knockMax < 0.01, `${id}: sem detonação de série`);
    assert.ok(spec.weight > 50 && spec.size >= 1 && spec.size <= 6 && spec.kitBars.length === 3, id);
  }
});

test('categorias pedidas existem: 1.0 a 2.0 de 4 cilindros, 2.0 e 2.5 turbo, 6 cilindros 3.0 e 3.5, V6, V8, V8 5.0 aspirado, V10, W12 e W16', () => {
  const all = ENGINE_IDS.map(id => engineFor(VEHICLES.chevette, { engine: id }));
  const has = f => all.some(f);
  for (const L of [1.0, 1.4, 1.6, 1.8, 2.0]) assert.ok(has(e => e.spec.cylinders === 4 && !e.kit && Math.abs(e.liters - L) < 0.06), `${L} 4 cil.`);
  for (const L of [2.0, 2.5]) assert.ok(has(e => e.kit && Math.abs(e.liters - L) < 0.06), `${L} turbo`);
  for (const L of [3.0, 3.5]) assert.ok(has(e => e.spec.cylinders === 6 && Math.abs(e.liters - L) < 0.12), `${L} 6 cil.`);
  assert.ok(has(e => e.spec.layout === 'V6'), 'V6');
  assert.ok(has(e => e.spec.layout === 'V8' && !e.kit && Math.abs(e.liters - 5.0) < 0.05), 'V8 5.0 aspirado');
  for (const layout of ['V8', 'V10', 'W12', 'W16']) assert.ok(has(e => e.spec.layout === layout), layout);
  // referências: Opala, Omega, Mustang, 911, BMW, Mercedes, Nissan, Toyota, Audi, Volkswagen
  const text = ENGINE_IDS.map(id => `${engineById(id).brand} ${engineById(id).from} ${engineById(id).name}`).join(' | ');
  for (const ref of ['Opala', 'Omega', 'Mustang', '911', 'BMW', 'Mercedes', 'Nissan', 'Toyota', 'Audi', 'Volkswagen']) assert.ok(text.includes(ref), ref);
});

test('todos os carros recebem todos os motores e andam com eles (física completa, números finitos)', () => {
  for (const car of CARS) {
    for (const id of ENGINE_IDS) {
      const setup = { engine: id, parts: { clutch: 3 } }, t = tuningFor(VEHICLES[car], setup);
      assert.ok(t.engine, `${car} + ${id}`);
      assert.equal(engineSpecFor(VEHICLES[car], id).aero, (VEHICLES[car].chassis || VEHICLES[car].engine).aero, `${car}: arrasto é do carro`);
      const ctrl = new VehicleController(VEHICLES[car]);
      ctrl.tuning = t;
      ctrl.engineOn = true;
      const input = { accel: 1, brake: 0, handbrake: 0, steer: 0 };
      for (let s = 0; s < 4; s += GAME.physicsStep) PhysicsSystem.step(ctrl, input, FLAT, GAME.physicsStep);
      // até um 1.0 tira o caminhão de 8 t do lugar (devagar); os carros saem bem
      assert.ok(Number.isFinite(ctrl.state.vf) && ctrl.state.vf > (car === 'actros' ? 1 : 3), `${car} + ${id}: ${ctrl.state.vf}`);
    }
  }
});

test('o motor trocado muda o comportamento: um 1.0 deixa o Chevette lento; um V8 muito mais rápido', () => {
  const c = VEHICLES.chevette;
  const stock = estimatePerformance(c, {}), small = estimatePerformance(c, { engine: 'vw_ea111_10' });
  const v8 = estimatePerformance(c, { engine: 'gm_ls3_62', parts: { clutch: 2 } });
  assert.ok(small.zeroTo100 > stock.zeroTo100 + 1, `1.0: ${small.zeroTo100} s`);
  assert.ok(v8.zeroTo100 < stock.zeroTo100 / 1.8, `V8: ${v8.zeroTo100} s`);
  assert.ok(v8.topSpeed > stock.topSpeed + 50, `V8: ${v8.topSpeed} km/h`);
  // o caminhão também troca o diesel (física antiga) por um motor modelado
  const truck = tuningFor(VEHICLES.actros, { engine: 'bugatti_w16_80', parts: { clutch: 3 } });
  assert.ok(truck.engine && truck.engine.peak.powerCv > 950);
});

test('o peso do motor muda a massa, o centro de gravidade (para o lado do motor) e a inércia', () => {
  const ch = VEHICLES.chevette, stock = chassisFor(ch, {}).mass, w16 = chassisFor(ch, { engine: 'bugatti_w16_80' }).mass;
  const small = chassisFor(ch, { engine: 'vw_ea111_10' }).mass;
  assert.equal(stock.total, ch.physics.mass);
  assert.equal(stock.frontPct, ch.physics.cgToRear / ch.physics.wheelbase, 'original igual à ficha');
  assert.ok(w16.total > stock.total + 290, `W16: ${w16.total} kg (com os reforços)`);
  assert.ok(w16.frontPct > stock.frontPct + 0.05, 'motor pesado na frente: mais peso no eixo dianteiro');
  assert.ok(w16.yawInertia > stock.yawInertia, 'mais inércia de guinada');
  assert.ok(small.total < stock.total && small.frontPct < stock.frontPct, 'motor leve: menos peso na frente');
  // motor traseiro (Porsche): um motor mais pesado leva o peso para trás
  const p = VEHICLES.porsche, pStock = chassisFor(p, {}).mass, pHeavy = chassisFor(p, { engine: 'gm_250s_opala' }).mass;
  assert.ok(pHeavy.frontPct < pStock.frontPct - 0.01, `Porsche: ${pStock.frontPct} → ${pHeavy.frontPct}`);
  // a física usa: carga estática por eixo e transferência
  const P = chassisFor(ch, { engine: 'bugatti_w16_80' }).physics;
  assert.ok(P.cgToFront < ch.physics.cgToFront && P.cgToRear > ch.physics.cgToRear);
  assert.ok(Math.abs(P.cgToFront + P.cgToRear - ch.physics.wheelbase) < 1e-9);
  // pneus: o eixo que ganhou peso ganha menos aderência que peso (sai de frente)
  const c = chassisFor(ch, { engine: 'bugatti_w16_80' });
  assert.ok(c.gripF < 1 && c.gripR > 0.98, `${c.gripF} ${c.gripR}`);
  // a carreta do caminhão soma o motor trocado ao conjunto
  const truck = chassisFor(VEHICLES.actros, { engine: 'vw_ea111_10' });
  assert.ok(coupledPhysics(VEHICLES.actros, truck).mass < VEHICLES.actros.trailer.coupledPhysics.mass - 900);
});

test('o consumo segue o motor: 1.0 econômico, 2.0 no meio, V8 e W16 bebem muito', () => {
  const c = VEHICLES.chevette;
  const km = id => estimateConsumption(c, id ? { engine: id, parts: { clutch: 3 } } : {}).city;
  const stock = km(null), small = km('vw_ea111_10'), two = km('nissan_sr20de'), v8 = km('gm_ls3_62'), w16 = km('bugatti_w16_80');
  assert.ok(small > stock && small > two, `1.0 ${small.toFixed(1)} · original ${stock.toFixed(1)} · 2.0 ${two.toFixed(1)}`);
  assert.ok(two > v8 && v8 > w16, `2.0 ${two.toFixed(1)} · V8 ${v8.toFixed(1)} · W16 ${w16.toFixed(1)}`);
  assert.ok(w16 < stock / 3, `W16 ${w16.toFixed(1)} km/l`);
  // marcha lenta: o W16 queima muito mais parado
  const idle = (setup) => { const m = fuelModelFor(c, setup), e = engineFor(c, setup); return m.a * e.idle / 1000; };
  assert.ok(idle({ engine: 'bugatti_w16_80' }) > 3 * idle({}), 'marcha lenta do W16');
  assert.equal(fuelModelFor(c, {}), fuelModel(c), 'sem troca, o consumo calibrado do carro');
});

test('embreagem: a original patina com um motor muito mais forte; a reforçada passa tudo', () => {
  const c = VEHICLES.chevette, setup = { engine: 'gm_ls3_62' };
  const run = parts => {
    const ctrl = new VehicleController(c);
    ctrl.tuning = tuningFor(c, { ...setup, parts });
    ctrl.engineOn = true;
    let slipped = false;
    for (let s = 0; s < 3; s += GAME.physicsStep) {
      PhysicsSystem.step(ctrl, { accel: 1, brake: 0, handbrake: 0, steer: 0 }, FLAT, GAME.physicsStep);
      slipped ||= ctrl.clutchSlipping;
    }
    return { slipped, v: ctrl.state.vf };
  };
  const stock = run({}), strong = run({ clutch: 2 });
  assert.ok(stock.slipped && !strong.slipped);
  assert.ok(strong.v > stock.v, `3 s: ${stock.v.toFixed(1)} → ${strong.v.toFixed(1)} m/s`);
  assert.ok(chassisFor(c, { parts: { clutch: 3 } }).clutch.cap >= 1700);
});

test('transmissão: relações curtas mantêm a última marcha, diferencial muda todas e o sequencial troca mais rápido', () => {
  const P = VEHICLES.chevette.physics, close = gearRatiosFor(P, { gearbox: 1 }), short = gearRatiosFor(P, { finalDrive: 1 });
  assert.equal(close.at(-1), P.gearRatios.at(-1));
  assert.ok(close[2] < P.gearRatios[2], '1ª mais longa');
  assert.ok(close[2] / close[3] < P.gearRatios[2] / P.gearRatios[3], 'marchas mais próximas');
  assert.ok(Math.abs(short.at(-1) / P.gearRatios.at(-1) - 1.15) < 0.01);
  assert.ok(engineFor(VEHICLES.chevette, { parts: { gearbox: 2 } }).shiftTime < 0.1);
  const longFd = estimatePerformance(VEHICLES.chevette, { parts: { finalDrive: 1 } });
  assert.ok(longFd.zeroTo100 < estimatePerformance(VEHICLES.chevette, {}).zeroTo100, 'relação curta acelera mais');
});

test('persistência offline: o motor trocado e as peças de chassi voltam ao recarregar (e ids inválidos são descartados)', () => {
  const store = {};
  globalThis.localStorage ??= { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const s = new Settings();
  s.tuning.chevette = { turbo: 1, nitroKit: false, nitro: 0, parts: { clutch: 2, brakePads: 1, tires: 3, suspension: 2 }, engine: 'gm_ls3_62' };
  s.tuning.civic = { turbo: 0, nitroKit: false, nitro: 0, parts: {}, engine: 'nao_existe' };
  s.save();
  const back = new Settings();
  assert.equal(back.tuning.chevette.engine, 'gm_ls3_62');
  assert.deepEqual(back.tuning.chevette.parts, { clutch: 2, brakePads: 1, tires: 3, suspension: 2 });
  assert.equal(back.tuning.civic.engine, undefined);
});

test('desempenho: o chassi efetivo é calculado uma vez por configuração (cache), não a cada passo', () => {
  const a = chassisFor(VEHICLES.civic, { engine: 'nissan_sr20det', parts: { brakePads: 2 } });
  const b = chassisFor(VEHICLES.civic, { engine: 'nissan_sr20det', parts: { brakePads: 2 } });
  assert.equal(a, b);
  const ctrl = new VehicleController(VEHICLES.civic);
  ctrl.tuning = tuningFor(VEHICLES.civic, { engine: 'nissan_sr20det' });
  ctrl.engineOn = true;
  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) PhysicsSystem.step(ctrl, { accel: 1, brake: 0, handbrake: 0, steer: 0.2 }, FLAT, GAME.physicsStep);
  const us = (performance.now() - t0) / 20000 * 1000;
  assert.ok(us < 20, `${us.toFixed(2)} µs por passo`);
  void CV;
});
