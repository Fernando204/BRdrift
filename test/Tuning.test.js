import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { tuningFor, powerMultiplier, peakMultiplier, engineTorque, BLOW_OFF_MIN } from '../src/vehicles/Tuning.js';
import { estimatePerformance } from '../src/vehicles/PerformanceEstimate.js';
import { NitroSystem } from '../src/systems/NitroSystem.js';
import { speedFxIntensity } from '../src/core/SpeedEffects.js';
import { GAME } from '../src/utils/Constants.js';
import { PART_IDS, ALL_PART_IDS, partCategory, TURBO_KITS } from '../src/vehicles/engine/Parts.js';
import { CHASSIS_PART_IDS } from '../src/vehicles/ChassisParts.js';
import { ENGINE_IDS, engineById } from '../src/vehicles/engine/Engines.js';

// Turbo e nitro entram na física de verdade (torque do motor → câmbio → tração → pneus). Estes testes
// garantem que cada peça melhora todos os carros, que o motor respeita o limite de cada um e que o
// nitro só gasta (e só funciona) com carga.

const CARS = Object.keys(VEHICLES);
// carros com motor modelado (config.engine) e os que seguem com a física antiga (só o caminhão, com o diesel original)
const MODELED = CARS.filter(id => VEHICLES[id].engine);
const LEGACY = CARS.filter(id => !VEHICLES[id].engine);
// preparação que dá suporte ao turbo (alimentação, ECU, intercooler, motor forjado)
const SUPPORT = { injectors: 2, fuelPump: 1, ecu: 2, intercooler: 2, pistons: 2, rods: 1, crank: 1, exhaust: 2, intake: 1, head: 1 };
const FLAT = {
  surfaceUnder(_s, out) { out.onRoad = true; out.distance = 0; out.height = 0; return out; },
  forEachObstacleNear() {},
  collideVehicle() {},
  updateProgress() {},
};

test('todos os carros têm parâmetros de desempenho completos', () => {
  for (const id of CARS) {
    const t = VEHICLES[id].tuning;
    assert.ok(t, id);
    assert.ok(t.powerCv > 0 && ['FWD', 'RWD'].includes(t.drivetrain), id);
    assert.equal(t.turbo.bar.length, 3, id);
    assert.ok(t.turbo.bar[0] < t.turbo.bar[1] && t.turbo.bar[1] < t.turbo.bar[2], id);
    assert.ok(t.maxTorqueMul > 1 && t.maxTorqueMul <= 2, id);
    assert.ok(t.nitro.tankKg > 0 && t.nitro.flowKgS > 0 && t.nitro.gain > 0, id);
    assert.ok(t.exhaust.length >= 1 && t.exhaust.every(p => p.length === 3 && p[2] < -1.5), id);
  }
});

test('o cilindro de nitro de cada carro é o mesmo no jogo e no catálogo do servidor', () => {
  const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8'));
  for (const id of CARS) {
    const car = catalog.cars.find(c => c.id === id);
    assert.ok(car, `${id} no catálogo`);
    assert.equal(car.nitro.tankKg, VEHICLES[id].tuning.nitro.tankKg, id);
    assert.equal(car.nitro.flowKgS, VEHICLES[id].tuning.nitro.flowKgS, id);
  }
  assert.deepEqual(catalog.performance.turbo.map(t => t.level), [1, 2, 3]);
  const prices = catalog.performance.turbo.map(t => t.price);
  assert.ok(prices[0] < prices[1] && prices[1] < prices[2], 'turbo maior custa mais');
});

test('as peças do catálogo do servidor são as do jogo: de motor nos carros com motor modelado, de chassi em todos', () => {
  const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8'));
  const parts = catalog.performance.parts;
  assert.deepEqual([...parts.cars].sort(), Object.keys(VEHICLES).filter(id => VEHICLES[id].engine).sort());
  assert.deepEqual([...parts.stockTurbo].sort(), parts.cars.filter(id => VEHICLES[id].engine.turbo).sort());
  assert.deepEqual(parts.categories.map(c => c.id), ALL_PART_IDS);
  for (const c of parts.categories) {
    assert.equal(c.prices.length, partCategory(c.id).options.length - 1, c.id);
    assert.ok(c.prices.every(p => Number.isInteger(p) && p > 0), c.id);
    assert.equal(c.scope === 'car', CHASSIS_PART_IDS.includes(c.id), `${c.id}: peça de chassi vale para qualquer carro`);
  }
  assert.equal(parts.maxBoost, Math.max(...TURBO_KITS.filter(Boolean).map(k => k.maxBar)));
});

test('troca de motor: o catálogo do servidor tem todos os motores do jogo com o mesmo porte, e cada carro o seu original e o cofre', () => {
  const catalog = JSON.parse(readFileSync(new URL('../server/src/main/resources/catalog.json', import.meta.url), 'utf8'));
  const list = catalog.performance.engines.list;
  assert.deepEqual(list.map(e => e.id).sort(), [...ENGINE_IDS].sort());
  for (const e of list) {
    const spec = engineById(e.id);
    assert.equal(e.size, spec.size, e.id);
    assert.equal(e.turbo, !!spec.turbo, e.id);
    assert.ok(Number.isInteger(e.price) && e.price > 0, e.id);
  }
  for (const car of catalog.cars) {
    assert.equal(car.engine, VEHICLES[car.id].engine?.id ?? null, car.id);
    assert.equal(car.engineBay, VEHICLES[car.id].engineBay.size, car.id);
  }
  // mais potência custa mais (na média por faixa)
  const price = id => list.find(e => e.id === id).price;
  assert.ok(price('vw_ea111_10') < price('gm_ls3_62') && price('gm_ls3_62') < price('bugatti_w16_80'));
});

test('sem peças, a física é exatamente a original (multiplicador 1)', () => {
  for (const id of CARS) {
    const run = tuned => {
      const ctrl = new VehicleController(VEHICLES[id]);
      ctrl.engineOn = true;
      ctrl.tuning = tuned ? tuningFor(VEHICLES[id], {}) : null;
      const input = { accel: true, brake: false, handbrake: false, steer: 0 };
      for (let t = 0; t < 12; t += GAME.physicsStep) PhysicsSystem.step(ctrl, input, FLAT, GAME.physicsStep);
      return ctrl.state.vf;
    };
    assert.equal(run(true), run(false), id);
  }
});

test('física antiga: cada nível de turbo deixa o carro mais rápido (vel. máxima e 0–100)', () => {
  for (const id of LEGACY) {
    const runs = [0, 1, 2, 3].map(turbo => estimatePerformance(VEHICLES[id], { turbo }));
    for (let i = 1; i < 4; i++) {
      assert.ok(runs[i].topSpeed > runs[i - 1].topSpeed + 2, `${id}: vel. máx. nível ${i} (${runs[i].topSpeed} vs ${runs[i - 1].topSpeed})`);
      assert.ok(runs[i].zeroTo100 <= runs[i - 1].zeroTo100 + 0.02, `${id}: 0–100 nível ${i} (${runs[i].zeroTo100} vs ${runs[i - 1].zeroTo100})`);
    }
    // diferença perceptível entre o original e o avançado: no 0–100 ou, nos carros que já saem limitados
    // pela aderência dos pneus (Mustang RTR), na velocidade máxima
    const quicker = runs[0].zeroTo100 - runs[3].zeroTo100, faster = runs[3].topSpeed - runs[0].topSpeed;
    assert.ok(quicker > 0.25 || faster > 25, `${id}: 0–100 −${quicker.toFixed(2)} s, máx +${faster.toFixed(1)} km/h`);
    assert.ok(faster > 10, `${id}: máx +${faster.toFixed(1)} km/h`);
  }
});

test('o nitro acelera mais e dá velocidade máxima maior, com e sem turbo', () => {
  for (const id of CARS) {
    for (const turbo of [0, 3]) {
      const off = estimatePerformance(VEHICLES[id], { turbo, nitroKit: true });
      const on = estimatePerformance(VEHICLES[id], { turbo, nitroKit: true }, { nitro: true });
      // dianteira com mais de 300 cv: até 100 km/h quem manda é o pneu (o nitro só faz patinar e trocar de marcha antes)
      const by = VEHICLES[id].tuning.drivetrain === 'FWD' && VEHICLES[id].tuning.powerCv > 300 ? 'quarterMile' : 'zeroTo100';
      assert.ok(on[by] < off[by], `${id} turbo ${turbo}: ${by} ${off[by]} → ${on[by]}`);
      assert.ok(on.topSpeed > off.topSpeed, `${id} turbo ${turbo}: máx ${off.topSpeed} → ${on.topSpeed}`);
    }
  }
});

test('motor modelado: com a preparação de suporte, cada turbo maior dá mais potência e o carro fica mais rápido', () => {
  for (const id of MODELED) {
    const power = [0, 1, 2, 3].map(turbo => tuningFor(VEHICLES[id], { turbo, parts: turbo ? SUPPORT : {} }).engine.peak.powerCv);
    for (let i = 1; i < 4; i++) assert.ok(power[i] > power[i - 1] + 5, `${id}: ${power.map(Math.round)} cv`);
    const stock = estimatePerformance(VEHICLES[id], {}), big = estimatePerformance(VEHICLES[id], { turbo: 3, parts: SUPPORT });
    assert.ok(big.topSpeed > stock.topSpeed + 10 || VEHICLES[id].engine.speedLimit, `${id}: máx ${stock.topSpeed} → ${big.topSpeed}`);
    // tração dianteira com mais de 300 cv de fábrica: até 100 km/h quem manda é o pneu; o ganho aparece no quarto de milha
    const gripLimited = VEHICLES[id].tuning.drivetrain === 'FWD' && VEHICLES[id].tuning.powerCv > 300, by = gripLimited ? 'quarterMile' : 'zeroTo100';
    assert.ok(big[by] < stock[by] - 0.2, `${id}: ${by} ${stock[by]} → ${big[by]}`);
  }
});

/** Controlador só com o necessário para powerMultiplier. */
function rig(id, setup) {
  const ctrl = new VehicleController(VEHICLES[id]);
  ctrl.tuning = tuningFor(VEHICLES[id], setup);
  return ctrl;
}

test('o nitro entra aos poucos e corta rápido ao soltar', () => {
  const ctrl = rig('actros', { nitroKit: true }), dt = 1 / 120;
  ctrl.nitroOn = true;
  let t = 0;
  for (; t < 0.1; t += dt) powerMultiplier(ctrl, 1, 5000, true, dt);
  assert.ok(ctrl.nitroLevel > 0.1 && ctrl.nitroLevel < 0.4, `0,1 s: ${ctrl.nitroLevel}`);
  for (; t < 1.5; t += dt) powerMultiplier(ctrl, 1, 5000, true, dt);
  assert.ok(ctrl.nitroLevel > 0.95, `1,5 s: ${ctrl.nitroLevel}`);
  ctrl.nitroOn = false;
  for (let s = 0; s < 0.3; s += dt) powerMultiplier(ctrl, 1, 5000, true, dt);
  assert.ok(ctrl.nitroLevel < 0.06, `0,3 s depois de soltar: ${ctrl.nitroLevel}`);
  // sem o kit o botão não faz nada
  const noKit = rig('actros', { nitroKit: false });
  noKit.nitroOn = true;
  for (let s = 0; s < 1; s += dt) powerMultiplier(noKit, 1, 5000, true, dt);
  assert.equal(noKit.nitroLevel, 0);
  assert.equal(noKit.torqueMul, 1);
});

test('o turbo tem atraso, enche só acima do giro de trabalho e o maior demora mais', () => {
  const dt = 1 / 120, fill = level => {
    const ctrl = rig('actros', { turbo: level });
    for (let t = 0; t < 0.2; t += dt) powerMultiplier(ctrl, 1, 6000, true, dt);
    return ctrl.boostFrac;
  };
  assert.ok(fill(1) > fill(3), 'turbo avançado enche mais devagar');
  assert.ok(fill(3) < 0.5, 'nada de pressão instantânea');
  const low = rig('actros', { turbo: 2 });
  for (let t = 0; t < 3; t += dt) powerMultiplier(low, 1, 1500, true, dt);
  assert.ok(low.boostFrac < 0.01, 'em giro baixo não enche');
  const full = rig('actros', { turbo: 2 });
  for (let t = 0; t < 3; t += dt) powerMultiplier(full, 1, 6500, true, dt);
  assert.ok(full.boostFrac > 0.97);
  assert.ok(Math.abs(full.manifold - full.tuning.maxBar) < 0.05, `manômetro ${full.manifold}`);
  // sem acelerar: vácuo no coletor
  for (let t = 0; t < 1; t += dt) powerMultiplier(full, 0, 3000, true, dt);
  assert.ok(full.manifold < -0.3, `vácuo ${full.manifold}`);
});

test('tirar o pé com o turbo cheio abre a válvula de alívio (uma vez); sem pressão, não', () => {
  const dt = 1 / 120, ctrl = rig('actros', { turbo: 3 });
  for (let t = 0; t < 2; t += dt) powerMultiplier(ctrl, 1, 6000, true, dt);
  powerMultiplier(ctrl, 0, 6000, true, dt);
  powerMultiplier(ctrl, 0, 6000, true, dt);
  assert.equal(ctrl.blowOffs, 1);
  assert.ok(ctrl.blowOffBar > BLOW_OFF_MIN);
  const idle = rig('actros', { turbo: 3 });
  for (let t = 0; t < 2; t += dt) powerMultiplier(idle, 1, 1200, true, dt);
  powerMultiplier(idle, 0, 1200, true, dt);
  assert.equal(idle.blowOffs, 0);
});

test('motor modelado: o turbo enche com atraso até a pressão que a turbina sustenta naquele giro', () => {
  const dt = 1 / 120, E = id => tuningFor(VEHICLES.civic, { turbo: id, parts: SUPPORT }).engine;
  const run = (level, rpm, seconds) => {
    const ctrl = rig('civic', { turbo: level, parts: SUPPORT });
    for (let t = 0; t < seconds; t += dt) engineTorque(ctrl, ctrl.tuning.engine, 1, rpm, true, dt);
    return ctrl;
  };
  // a turbina grande enche mais tarde (menos pressão a 3.500 rpm) e demora mais (atraso)
  assert.ok(E(3).table.boost[70] < E(1).table.boost[70], 'pressão a 3.500 rpm: turbo grande < pequeno');
  assert.ok(run(3, 6500, 0.2).boostFrac < run(1, 6500, 0.2).boostFrac, 'o grande demora mais');
  const full = run(2, 6500, 3);
  assert.ok(Math.abs(full.manifold - full.tuning.engine.points[130].boost) < 0.05, `manômetro ${full.manifold}`);
  assert.ok(full.engineTorque > tuningFor(VEHICLES.civic, {}).engine.peak.torque * 1.2, 'com pressão o torque sobe');
  for (let t = 0; t < 1; t += dt) engineTorque(full, full.tuning.engine, 0, 3000, true, dt);
  assert.ok(full.manifold < -0.3, `vácuo ${full.manifold}`);
});

test('física antiga: turbo avançado com nitro respeita o limite de torque de cada motor', () => {
  for (const id of LEGACY) {
    const ctrl = rig(id, { turbo: 3, nitroKit: true }), dt = 1 / 120;
    ctrl.nitroOn = true;
    let max = 0;
    for (let t = 0; t < 3; t += dt) max = Math.max(max, powerMultiplier(ctrl, 1, 6500, true, dt));
    assert.ok(max <= VEHICLES[id].tuning.maxTorqueMul + 1e-9, `${id}: ${max}`);
    assert.ok(peakMultiplier(ctrl.tuning, true) <= VEHICLES[id].tuning.maxTorqueMul + 1e-9);
  }
});

test('motor modelado: turbo, nitro e pressão no máximo nunca passam do limite mecânico do motor', () => {
  for (const id of MODELED) {
    const ctrl = rig(id, { turbo: 3, nitroKit: true, parts: { ...SUPPORT, rods: 0, pistons: 0 }, boost: 5 }), dt = 1 / 120, E = ctrl.tuning.engine;
    ctrl.nitroOn = true;
    let max = 0;
    for (let rpm = 2000; rpm <= E.limiter; rpm += 250) for (let t = 0; t < 0.5; t += dt) max = Math.max(max, engineTorque(ctrl, E, 1, rpm, true, dt));
    assert.ok(max <= E.torqueCap + 1e-6, `${id}: ${max} > ${E.torqueCap}`);
    assert.ok(E.nitroPeak.torque <= E.torqueCap + 1e-6);
  }
});

/** Jogo mínimo para o NitroSystem (offline, ou numa sala). */
function fakeGame({ loggedIn = false, inRoom = false, kit = true, charge = 2.3 } = {}) {
  const messages = [];
  const game = {
    session: { loggedIn, look: () => ({ nitroKit: kit, nitro: charge }), profile: { cars: [] } },
    settings: { tuning: { chevette: { turbo: 0, nitroKit: kit, nitro: charge } } },
    saved: 0,
    saveSettings() { this.saved++; },
    mp: { inRoom },
    api: { nitro: async () => ({ charge }) },
    controller: null,
  };
  const nitro = new NitroSystem(game);
  nitro.onMessage = text => messages.push(text);
  nitro.useCar('chevette', VEHICLES.chevette);
  return { game, nitro, messages };
}

const driving = () => ({ engineOn: true, gear: 3, throttle: 1, nitroOn: false });

test('nitro: gasta só com o botão apertado e acelerando, e para na hora ao soltar', () => {
  const { game, nitro } = fakeGame(), ctrl = driving(), flow = VEHICLES.chevette.tuning.nitro.flowKgS;
  game.controller = ctrl;
  for (let i = 0; i < 60; i++) nitro.update(1 / 60, ctrl, true);
  assert.equal(nitro.status, 'active');
  assert.ok(ctrl.nitroOn);
  assert.ok(Math.abs(2.3 - nitro.charge - flow) < 1e-9, `gastou ${2.3 - nitro.charge}`);
  nitro.update(1 / 60, ctrl, false);
  assert.equal(nitro.status, 'ready');
  assert.equal(ctrl.nitroOn, false);
  const after = nitro.charge;
  for (let i = 0; i < 60; i++) nitro.update(1 / 60, ctrl, false);
  assert.equal(nitro.charge, after, 'solto não gasta');
  assert.equal(game.settings.tuning.chevette.nitro, Math.round(after * 1000) / 1000, 'gravado ao soltar (offline)');
  // tirando o pé, em ponto morto ou de ré o nitro não liga
  for (const c of [{ ...driving(), throttle: 0 }, { ...driving(), gear: 0 }, { ...driving(), gear: -1 }, { ...driving(), engineOn: false }]) {
    nitro.update(0.5, c, true);
    assert.equal(c.nitroOn, false);
    nitro.update(0.01, c, false);
  }
  assert.equal(nitro.charge, after);
});

test('nitro: acaba sozinho quando o cilindro esvazia e não liga sem carga ou sem kit', () => {
  const { game, nitro, messages } = fakeGame({ charge: 0.05 }), ctrl = driving();
  game.controller = ctrl;
  for (let i = 0; i < 120; i++) nitro.update(1 / 60, ctrl, true);
  assert.equal(nitro.charge, 0);
  assert.equal(nitro.status, 'empty');
  assert.equal(ctrl.nitroOn, false);
  assert.ok(messages.some(m => /esgotado/i.test(m)));
  nitro.update(1 / 60, ctrl, false);
  nitro.update(1 / 60, ctrl, true);
  assert.equal(ctrl.nitroOn, false, 'sem carga não liga');
  const noKit = fakeGame({ kit: false });
  noKit.nitro.update(1 / 60, ctrl, true);
  assert.equal(noKit.nitro.status, 'none');
  assert.equal(ctrl.nitroOn, false);
  assert.ok(noKit.messages.some(m => /kit/i.test(m)));
});

test('nitro na sala: liga o bit do estado e a carga final é a do servidor', () => {
  const { game, nitro } = fakeGame({ loggedIn: true, inRoom: true }), ctrl = driving();
  game.controller = ctrl;
  nitro.update(0.5, ctrl, true);
  assert.ok(nitro.roomFlag);
  nitro.update(0.01, ctrl, false);
  assert.equal(nitro.roomFlag, false);
  nitro.serverReport({ carId: 'chevette', charge: 2.2, tank: 2.3, active: false, empty: false });
  assert.equal(nitro.charge, 2.2);
  // o servidor recusou (sem carga para ele): desliga aqui também
  nitro.update(0.1, ctrl, true);
  assert.ok(nitro.active);
  nitro.serverReport({ carId: 'chevette', charge: 0, tank: 2.3, active: false, empty: true });
  assert.equal(nitro.active, false);
  assert.equal(ctrl.nitroOn, false);
  assert.equal(nitro.charge, 0);
});

test('efeitos de velocidade: desligados abaixo de 125 km/h e crescendo até o máximo em 250', () => {
  assert.equal(speedFxIntensity(0), 0);
  assert.equal(speedFxIntensity(124.9), 0);
  assert.ok(speedFxIntensity(125) > 0 && speedFxIntensity(125) < 0.15);
  assert.equal(speedFxIntensity(150), 0.25);
  assert.equal(speedFxIntensity(180), 0.5);
  assert.equal(speedFxIntensity(210), 0.75);
  assert.equal(speedFxIntensity(250), 1);
  assert.equal(speedFxIntensity(400), 1);
  let last = 0;
  for (let k = 125; k <= 260; k += 1) {
    const v = speedFxIntensity(k);
    assert.ok(v >= last, `${k} km/h`);
    last = v;
  }
});
