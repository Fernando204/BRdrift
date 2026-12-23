import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { engineFor, buildEngine, lookup, CV, HP, RPM_STEP } from '../src/vehicles/engine/EngineModel.js';
import { PART_CATEGORIES, normalizeParts, setupKey } from '../src/vehicles/engine/Parts.js';
import { estimatePerformance } from '../src/vehicles/PerformanceEstimate.js';

// O modelo de motor calcula torque e potência a partir da física (ar, combustível, turbo, atrito, limites).
// Estes testes conferem a calibração com as fichas reais e as interações entre as peças pedidas: nada de
// percentuais fixos, cada peça depende do resto do conjunto.

const MODELED = Object.keys(VEHICLES).filter(id => VEHICLES[id].engine);
const at = (e, rpm) => lookup(e.table, e.table.full, rpm);
const cv = (e, rpm) => at(e, rpm) * rpm / CV;
const SUPPORT = { injectors: 2, fuelPump: 1, ecu: 2, intercooler: 2, pistons: 2, rods: 1, crank: 1, exhaust: 2, intake: 1, head: 1 };

test('todos os carros usam o motor modelado, menos o caminhão com o diesel original (que aceita troca de motor)', () => {
  assert.deepEqual(MODELED.sort(), ['astra', 'chevette', 'civic', 'civic_type_r', 'escort_xr3', 'gol_g5', 'golf_gti', 'mustang', 'mustang_rtr', 'porsche', 'saveiro']);
  assert.equal(engineFor(VEHICLES.actros, { turbo: 3 }), null);
  assert.ok(engineFor(VEHICLES.actros, { engine: 'gm_ls3_62' }), 'o caminhão recebe um motor trocado');
});

test('motor original: potência e torque a até 6% da ficha do carro real, nos giros certos', () => {
  for (const id of MODELED) {
    const e = engineFor(VEHICLES[id], {}), r = VEHICLES[id].engine.ref, p = e.peak;
    assert.ok(Math.abs(p.powerCv / r.powerCv - 1) < 0.06, `${id}: ${p.powerCv.toFixed(1)} cv (ficha ${r.powerCv})`);
    assert.ok(Math.abs(p.torque / r.torque - 1) < 0.06, `${id}: ${p.torque.toFixed(1)} N·m (ficha ${r.torque})`);
    assert.ok(Math.abs(p.powerRpm - r.powerRpm) <= 400, `${id}: potência a ${p.powerRpm} rpm (ficha ${r.powerRpm})`);
    assert.ok(Math.abs(p.torqueRpm - r.torqueRpm) <= 400, `${id}: torque a ${p.torqueRpm} rpm (ficha ${r.torqueRpm})`);
    // HP = N·m × rpm / 7127 (e cv = / 7023)
    assert.ok(Math.abs(p.powerHp - at(e, p.powerRpm) * p.powerRpm / HP) < 0.5, id);
    assert.equal(e.issues.length, 0, id);
    assert.ok(Math.max(...Object.values(e.stress)) < 0.85, `${id}: o motor original trabalha com folga`);
  }
});

test('desempenho original perto do carro real (0–100 e velocidade máxima)', () => {
  for (const id of MODELED) {
    const r = VEHICLES[id].engine.ref, perf = estimatePerformance(VEHICLES[id], {}, { maxSeconds: 120 });
    assert.ok(perf.zeroTo100 > r.zeroTo100 * 0.8 && perf.zeroTo100 < r.zeroTo100 * 1.25, `${id}: 0–100 ${perf.zeroTo100.toFixed(1)} s (ficha ${r.zeroTo100})`);
    assert.ok(Math.abs(perf.topSpeed / r.topSpeed - 1) < 0.12, `${id}: máx ${perf.topSpeed.toFixed(0)} km/h (ficha ${r.topSpeed})`);
  }
});

test('caráter de cada motor: Civic VTEC gira alto, Astra tem força embaixo, Chevette é um motor antigo', () => {
  const civic = engineFor(VEHICLES.civic, {}), astra = engineFor(VEHICLES.astra, {}), chevette = engineFor(VEHICLES.chevette, {});
  // VTEC: o perfil de potência entra ~5.500 rpm e o torque sobe ali
  assert.ok(at(civic, 5600) > at(civic, 5300) * 1.03, 'o VTEC entra');
  assert.ok(civic.peak.powerRpm >= 6400, 'potência máxima em giro alto');
  // Astra 2.0 8V: torque quase cheio já a 2.000 rpm
  assert.ok(at(astra, 2000) > 0.95 * astra.peak.torque, 'Astra forte embaixo');
  assert.ok(at(civic, 2000) / civic.peak.torque < at(astra, 2000) / astra.peak.torque, 'Civic mais fraco embaixo que o Astra');
  // potência específica (cv por litro): o 1.6 de carburador é bem mais fraco que o VTEC
  assert.ok(chevette.peak.powerCv / chevette.liters < 0.65 * civic.peak.powerCv / civic.liters);
});

test('instalar e remover peças atualiza os valores (cache pela configuração completa)', () => {
  const c = VEHICLES.civic, stock = engineFor(c, {});
  const mod = engineFor(c, { parts: { intake: 2, exhaust: 2, ecu: 1 } });
  assert.ok(mod.peak.powerCv > stock.peak.powerCv + 5);
  assert.equal(engineFor(c, { parts: {} }), stock, 'sem peças volta a ser o original');
  assert.equal(engineFor(c, { parts: { intake: 0, nada: 3 } }), stock, 'opções desconhecidas ou zeradas são ignoradas');
  assert.notEqual(setupKey({ parts: { cam: 1 } }), setupKey({ parts: { cam: 2 } }));
  assert.deepEqual(normalizeParts({ cam: 9, ecu: 1, foo: 2 }), { cam: 2, ecu: 1 });
  const a = estimatePerformance(c, { turbo: 2 }), b = estimatePerformance(c, { turbo: 2, parts: { injectors: 1, ecu: 1, fuelPump: 1 } });
  assert.notEqual(a, b, 'o desempenho também é recalculado');
});

test('escape livre: ganho pequeno no motor original; com turbo baixa a contrapressão e adianta a pressão', () => {
  const c = VEHICLES.civic, stock = engineFor(c, {});
  const na = engineFor(c, { parts: { exhaust: 2 } }).peak.powerCv / stock.peak.powerCv - 1;
  assert.ok(na > 0 && na < 0.06, `aspirado +${(na * 100).toFixed(1)}%`);
  const base = { turbo: 3, parts: { ...SUPPORT, exhaust: 0 } }, without = engineFor(c, base);
  const withEx = engineFor(c, { ...base, parts: { ...base.parts, exhaust: 2 } });
  assert.ok(withEx.points[136].p3 < without.points[136].p3 - 0.1, 'menos contrapressão antes da turbina');
  assert.ok(withEx.peak.powerCv > without.peak.powerCv, 'mais potência');
  // no meio do giro o turbo enche antes: ganho bem maior que o do aspirado no mesmo giro
  const mid = 4500, gainTurbo = at(withEx, mid) / at(without, mid) - 1, gainNa = at(engineFor(c, { parts: { exhaust: 2 } }), mid) / at(stock, mid) - 1;
  assert.ok(gainTurbo > 2 * gainNa && gainTurbo > 0.04, `a ${mid} rpm: turbo +${(gainTurbo * 100).toFixed(1)}%, aspirado +${(gainNa * 100).toFixed(1)}%`);
});

test('bicos maiores sem remapeamento não fazem nada; turbo grande sem alimentação fica limitado pelo combustível', () => {
  const c = VEHICLES.civic;
  const inj = engineFor(c, { turbo: 3, parts: { injectors: 2 } }), kit = engineFor(c, { turbo: 3 });
  assert.equal(inj.peak.powerCv, kit.peak.powerCv);
  assert.ok(inj.issues.some(i => i.part === 'injectors'));
  assert.ok(kit.fuelLimitedFrom > 0, 'turbo grande com a bomba e os bicos originais');
  const fed = engineFor(c, { turbo: 3, parts: { injectors: 2, fuelPump: 1, ecu: 1 } });
  assert.equal(fed.fuelLimitedFrom, 0);
  assert.ok(fed.peak.powerCv > kit.peak.powerCv + 15);
  // bomba pequena segura bico grande
  const pump = engineFor(c, { turbo: 3, parts: { injectors: 2, ecu: 1 } });
  assert.ok(pump.fuelLimitedFrom > 0 && pump.fuelBy === 'bomba de combustível');
});

test('intercooler esfria o ar do turbo e dá potência; sem turbo não faz nada', () => {
  const c = VEHICLES.astra, base = { turbo: 1, parts: { injectors: 1, fuelPump: 1, ecu: 1 } };
  const hot = engineFor(c, base), cold = engineFor(c, { ...base, parts: { ...base.parts, intercooler: 2 } });
  assert.ok(cold.iatMax < hot.iatMax - 25, `${hot.iatMax - 273} → ${cold.iatMax - 273} °C`);
  assert.ok(cold.peak.powerCv > hot.peak.powerCv * 1.05);
  assert.ok(cold.knockMax < hot.knockMax);
  const na = engineFor(c, { parts: { intercooler: 1 } });
  assert.equal(na.peak.powerCv, engineFor(c, {}).peak.powerCv);
  assert.ok(na.issues.some(i => i.part === 'intercooler'));
});

test('comando bravo: mais potência em cima, menos força embaixo', () => {
  const c = VEHICLES.chevette, stock = engineFor(c, {}), cam = engineFor(c, { parts: { cam: 2, head: 1, ecu: 2, injectors: 2 } });
  assert.ok(cam.peak.powerCv > stock.peak.powerCv * 1.15, 'mais potência');
  assert.ok(cam.peak.powerRpm > stock.peak.powerRpm + 500, 'potência mais em cima');
  assert.ok(at(cam, 2000) < at(stock, 2000), 'menos torque a 2.000 rpm');
  // sem o cabeçote (molas), avisa da flutuação de válvula
  assert.ok(engineFor(c, { parts: { cam: 2 } }).issues.some(i => i.part === 'cam'));
});

test('taxa de compressão: alta para aspirado, baixa para turbo (detonação)', () => {
  const c = VEHICLES.civic;
  assert.ok(engineFor(c, { parts: { pistons: 1 } }).peak.torque > engineFor(c, {}).peak.torque * 1.02);
  const hi = engineFor(c, { turbo: 3, parts: { ...SUPPORT, pistons: 1 } }), lo = engineFor(c, { turbo: 3, parts: SUPPORT });
  assert.ok(hi.knockMax > lo.knockMax + 0.03, `detonação ${hi.knockMax} vs ${lo.knockMax}`);
});

test('turbo pequeno enche cedo e engasga em cima; o grande enche tarde e rende mais em giro alto', () => {
  const c = VEHICLES.civic, small = engineFor(c, { turbo: 1, parts: SUPPORT, boost: 0.9 }), big = engineFor(c, { turbo: 3, parts: SUPPORT, boost: 0.9 });
  assert.ok(lookup(small.table, small.table.boost, 3500) > lookup(big.table, big.table.boost, 3500) + 0.2, 'pequeno enche antes');
  assert.ok(small.chokeFrom > 0, 'pequeno chega no limite de vazão');
  assert.ok(cv(big, 7000) > cv(small, 7000) * 1.1, 'grande rende mais em cima');
  assert.ok(big.lag > small.lag, 'grande tem mais atraso');
});

test('pressão do turbo: só a ECU programável ajusta; o motor nunca passa do limite mecânico', () => {
  const c = VEHICLES.astra;
  const noEcu = engineFor(c, { turbo: 2, boost: 1.3 });
  assert.equal(noEcu.boostTarget, noEcu.wastegate);
  assert.ok(noEcu.issues.some(i => i.part === 'ecu'));
  const ecu = engineFor(c, { turbo: 2, parts: { ecu: 2 }, boost: 1.3 });
  assert.equal(ecu.boostTarget, 1.3);
  for (const id of MODELED) {
    const e = engineFor(VEHICLES[id], { turbo: 3, parts: { injectors: 2, fuelPump: 1, ecu: 2, intercooler: 2 }, boost: 3 });
    for (let i = 0; i < e.table.size; i++) assert.ok(e.table.full[i] <= e.torqueCap + 1e-6, id);
    // bielas forjadas aumentam o limite
    assert.ok(engineFor(VEHICLES[id], { parts: { rods: 1 } }).mech.rods > e.mech.rods * 1.5, id);
  }
  // Astra original com turbo médio e ECU: os pistões originais são o limite (aparece no esforço)
  const stressed = engineFor(c, { turbo: 3, parts: { injectors: 2, fuelPump: 1, ecu: 2, intercooler: 2 }, boost: 1.6 });
  assert.ok(stressed.limitedBy.length > 0, `esforço ${JSON.stringify(stressed.stress)}`);
});

test('corte de giro: remapeamento e ECU programável sobem, nunca acima do limite mecânico', () => {
  for (const id of MODELED) {
    const c = VEHICLES[id], stock = engineFor(c, {}), remap = engineFor(c, { parts: { ecu: 1 } });
    const built = engineFor(c, { parts: { ecu: 2, head: 1, rods: 1, crank: 1, injectors: 2 } });
    assert.equal(stock.limiter, c.engine.limiter, id);
    assert.ok(remap.limiter > stock.limiter, id);
    assert.ok(built.limiter > remap.limiter && built.limiter < built.mechRpm, id);
  }
});

test('nitro: potência constante acima do giro de ativação, somada ao motor e limitada pelo motor', () => {
  for (const id of MODELED) {
    const e = engineFor(VEHICLES[id], {});
    assert.ok(e.nitroPeak.powerCv > e.peak.powerCv + 0.8 * e.nitroShotCv - 5, `${id}: ${e.nitroPeak.powerCv} vs ${e.peak.powerCv}`);
    assert.ok(e.nitroPeak.torque <= e.torqueCap + 1e-6);
  }
});

test('todas as peças têm nome, descrição e efeito; cada categoria começa no original', () => {
  for (const c of PART_CATEGORIES) {
    assert.ok(c.options.length >= 2, c.id);
    assert.ok(!c.options[0].fx, `${c.id}: a opção 0 é a original`);
    for (const o of c.options.slice(1)) assert.ok(o.name && o.description && o.fx, `${c.id}: ${o.name}`);
  }
  // nada de NaN ou valores absurdos em nenhuma combinação de uma peça por vez
  for (const id of MODELED) for (const c of PART_CATEGORIES) for (let o = 1; o < c.options.length; o++) for (const turbo of [0, 2]) {
    const e = engineFor(VEHICLES[id], { turbo, parts: { [c.id]: o } });
    assert.ok(Number.isFinite(e.peak.powerCv) && e.peak.powerCv > 0.6 * engineFor(VEHICLES[id], {}).peak.powerCv, `${id} ${c.id}=${o} turbo ${turbo}`);
    assert.ok(e.peak.powerCv < 3 * engineFor(VEHICLES[id], {}).peak.powerCv, `${id} ${c.id}=${o} turbo ${turbo}`);
  }
});

test('o modelo é o mesmo em qualquer lugar: buildEngine direto dá a mesma curva', () => {
  const c = VEHICLES.porsche, a = engineFor(c, { turbo: 2 }), b = buildEngine(c.engine, { turbo: 2 }, c.tuning.turbo.bar);
  for (let rpm = 1000; rpm <= a.limiter; rpm += RPM_STEP * 10) assert.equal(at(a, rpm), at(b, rpm));
});
