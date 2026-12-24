import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { evaluateDrift, driftScore, driftClass, guruSpeech, DRIFT_WEIGHTS } from '../src/vehicles/DriftAdvisor.js';
import { partCategory, partName, ALL_PART_IDS } from '../src/vehicles/engine/Parts.js';
import { chassisFor } from '../src/vehicles/Chassis.js';
import { engineFor } from '../src/vehicles/engine/EngineModel.js';
import { engineById } from '../src/vehicles/engine/Engines.js';
import { DRIFT_GARAGE, GURU_SPOT, driftWorkshopSolids } from '../src/environment/workshop/DriftWorkshopLayout.js';

const DRIFT = { differential: 2, steering: 2, tires: 4, suspension: 2, handbrake: 2, clutch: 2 };
const score = (id, setup = {}) => evaluateDrift(VEHICLES[id], setup).score;
const component = (r, id) => r.components.find(c => c.id === id);
/** Instala a recomendação como a oficina faria. */
function install(setup, key) {
  const [kind, a, b] = key.split(':');
  return kind === 'turbo' ? { ...setup, turbo: +a } : kind === 'engine' ? { ...setup, engine: a } : { ...setup, parts: { ...setup.parts, [a]: +b } };
}

test('Guru: os pesos somam 100 e as classes seguem a tabela', () => {
  assert.equal(Object.values(DRIFT_WEIGHTS).reduce((a, b) => a + b), 100);
  const at = s => driftClass(s).name;
  assert.deepEqual([0, 29, 30, 49, 50, 69, 70, 84, 85, 94, 95, 100].map(at), [
    'Muito inadequado para drift', 'Muito inadequado para drift', 'Precisa de bastante preparação', 'Precisa de bastante preparação',
    'Preparação intermediária', 'Preparação intermediária', 'Bom carro para drift', 'Bom carro para drift',
    'Excelente preparação', 'Excelente preparação', 'Máquina de drift', 'Máquina de drift']);
});

test('Guru: a nota vem do que está instalado (Chevette original, preparado e completo)', () => {
  const stock = score('chevette'), prep = score('chevette', { turbo: 2, parts: DRIFT, lowering: 0.5 });
  const full = score('chevette', { engine: 'nissan_sr20det', parts: DRIFT, lowering: 0.5 });
  assert.ok(stock >= 30 && stock < 50, `original ${stock}`);
  assert.ok(prep >= 70 && prep < 90, `preparado ${prep}`);
  assert.ok(full > prep, `com SR20DET ${full}`);
  assert.ok(score('mustang_rtr') > score('mustang') && score('mustang_rtr', { parts: DRIFT, lowering: 0.5 }) >= 90);
});

test('Guru: todo carro, de fábrica e preparado, tem nota, textos e conselhos válidos', () => {
  for (const id in VEHICLES) for (const setup of [{}, { parts: DRIFT }, { turbo: 3, parts: { ...DRIFT, suspension: 3, tires: 3 } }]) {
    const r = evaluateDrift(VEHICLES[id], setup);
    assert.ok(r.score >= 0 && r.score <= 100, id);
    assert.equal(r.components.length, 7);
    for (const c of r.components) assert.ok(c.text.length > 15 && !/undefined|NaN|null/.test(c.text), `${id}: ${c.text}`);
    assert.ok(!/undefined|NaN|null/.test(guruSpeech(r)), id);
  }
});

test('Guru: tração dianteira é avaliada pelo que consegue fazer, sem nota fixa', () => {
  const stock = score('golf_gti'), prep = score('golf_gti', { parts: DRIFT, lowering: 0.5 }), r = evaluateDrift(VEHICLES.golf_gti, {});
  assert.ok(prep > stock + 15, `${stock} → ${prep}`);          // direção, pneu, suspensão e freio de mão contam
  assert.ok(prep < 70, 'dianteiro não vira "bom carro para drift"');
  assert.match(component(r, 'traction').text, /dianteira/);
  assert.ok(!r.recommendations.some(x => x.group === 'differential'), 'blocante não resolve num dianteiro');
});

test('Guru: exagero não é nota máxima (motor gigante, suspensão dura em carro fraco, slick sem motor)', () => {
  const part = (setup, id) => component(evaluateDrift(VEHICLES.chevette, setup), id).score;
  assert.ok(part({ engine: 'bugatti_w16_80', turbo: 3 }, 'power') < part({ engine: 'nissan_sr20det' }, 'power'));
  assert.ok(part({ parts: { suspension: 3 } }, 'suspension') < part({ parts: { suspension: 2 } }, 'suspension'));
  assert.ok(part({ parts: { tires: 3 } }, 'tires') < part({}, 'tires'));
  assert.ok(part({ parts: { tires: 4 } }, 'tires') > part({}, 'tires'));
});

test('Guru: os textos falam dos números da física e das peças instaladas', () => {
  const setup = { turbo: 2, parts: { ...DRIFT, steering: 1 } }, r = evaluateDrift(VEHICLES.chevette, setup), P = chassisFor(VEHICLES.chevette, setup).physics;
  assert.match(component(r, 'power').text, new RegExp(`^${Math.round(engineFor(VEHICLES.chevette, setup).peak.powerCv)} cv`));
  assert.match(component(r, 'steering').text, new RegExp(`^${P.steerLock}° .*kit de ângulo \\(mangas`));
  assert.match(component(r, 'traction').text, /diferencial bloqueado \(soldado\)/);
  assert.match(component(r, 'tires').text, /^Pneu de drift/);
  assert.match(component(r, 'suspension').text, /^Coilover de rua/);
});

test('Guru: só recomenda o que existe na loja, não está no carro e sobe a nota pelo tanto que diz', () => {
  for (const [id, setup] of [['chevette', {}], ['chevette', { turbo: 2, parts: DRIFT }], ['mustang', {}], ['mustang_rtr', {}], ['civic', {}], ['porsche', { turbo: 1 }], ['actros', {}]]) {
    const config = VEHICLES[id], now = driftScore(config, setup).score, r = evaluateDrift(config, setup), E = engineFor(config, setup);
    assert.ok(r.recommendations.length > 0 || r.score > 80, id);
    for (const rec of r.recommendations) {
      const [kind, a, b] = rec.key.split(':');
      if (kind === 'part') {
        assert.ok(ALL_PART_IDS.includes(a));
        assert.equal(rec.name, partName(partCategory(a).options[+b], E?.spec, !!E?.kit));
        assert.notEqual(setup.parts?.[a] || 0, +b);
      } else if (kind === 'turbo') assert.notEqual(setup.turbo || 0, +a);
      else assert.equal(rec.name, engineById(a).name);
      const after = driftScore(config, install(setup, rec.key)).score;
      assert.ok(Math.abs(after - now - rec.gain) < 1e-6 && rec.gain > 0, `${id} ${rec.key}`);
    }
    assert.equal(new Set(r.recommendations.map(x => x.group)).size, r.recommendations.length, 'uma por categoria');
  }
});

test('Guru: seguindo os conselhos a nota sobe e o conselho atendido some', () => {
  let setup = {}, last = score('chevette');
  for (let i = 0; i < 4; i++) {
    const rec = evaluateDrift(VEHICLES.chevette, setup).recommendations[0];
    setup = install(setup, rec.key);
    const r = evaluateDrift(VEHICLES.chevette, setup);
    assert.ok(r.score > last, `${rec.name}: ${last} → ${r.score}`);
    assert.ok(!r.recommendations.some(x => x.key === rec.key));
    last = r.score;
  }
  assert.ok(last >= 85, `depois de quatro conselhos: ${last}`);
});

test('Guru: peça já comprada aparece como do jogador; a fala muda com a visita e com a evolução', () => {
  const shop = { price: key => (key === 'part:steering:2' ? 0 : 500) }, r = evaluateDrift(VEHICLES.chevette, {}, { shop });
  assert.equal(r.recommendations.find(x => x.key === 'part:steering:2').owned, true);
  assert.equal(r.recommendations.find(x => x.group === 'differential').price, 500);
  assert.notEqual(guruSpeech(r, { visit: 0 }), guruSpeech(r, { visit: 1 }));
  assert.match(guruSpeech(r, { previous: r.score - 12 }), new RegExp(`Eram ${r.score - 12}, agora são ${r.score}`));
  assert.match(guruSpeech(r, { previous: r.score + 5 }), /piorou/);
});

test('Guru: fica fora das paredes e do caminho dos dois portões', () => {
  const { u, v } = GURU_SPOT;
  for (const [u0, v0, u1, v1] of driftWorkshopSolids()) assert.ok(u < u0 - 0.3 || u > u1 + 0.3 || v < v0 - 0.3 || v > v1 + 0.3);
  for (const g of DRIFT_GARAGE.gates) assert.ok(u < g.u0 - 1 || u > g.u1 + 1);
});
