import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftScoring, DRIFT_RULES } from '../src/systems/DriftScoring.js';

const DT = 1 / 60;
const deg = d => d * Math.PI / 180;

// relógio simulado: a duração que o placar informa ao servidor vem de performance.now()
const realNow = performance.now;
let clock = 0;
performance.now = () => clock;
test.after(() => { performance.now = realNow; });

/** Carro virado para +z (h = 0) andando a `speed` m/s com `angle` graus de deriva. */
function car(speed, angle) {
  return { state: { h: 0, vx: speed * Math.sin(deg(angle)), vz: speed * Math.cos(deg(angle)) } };
}

/** Roda o placar por `seconds` com o carro nesse estado; devolve o que foi pago. */
function run(score, ctrl, seconds, banked = []) {
  score.onBank = (points, duration) => banked.push({ points, duration });
  for (let t = 0; t < seconds; t += DT) clock += DT * 1000, score.update(DT, ctrl, true);
  return banked;
}

test('derrapada firme de ~12° a 12 m/s já começa a contar (antes exigia 15°)', () => {
  const score = new DriftScoring();
  run(score, car(12, 12), 0.2);
  assert.equal(score.active, false);            // ainda "armando": 0,3 s de derrapada firme
  run(score, car(12, 12), 0.2);
  assert.equal(score.active, true);
  assert.ok(score.points > 0);
});

test('o trecho do "armar" também entra na pontuação (nada se perde)', () => {
  const score = new DriftScoring();
  run(score, car(15, 25), DRIFT_RULES.armTime + DT);
  assert.ok(score.active);
  const expected = 15 * 25 * 0.35 * DRIFT_RULES.armTime;       // pontos por segundo × tempo armado
  assert.ok(score.points > expected * 0.9, `pontos ${score.points} deveria passar de ${expected * 0.9}`);
  assert.ok(score.time >= DRIFT_RULES.armTime);
});

test('curva normal (deriva de poucos graus) não pontua, por mais que dure', () => {
  const score = new DriftScoring();
  const banked = run(score, car(25, 6), 6);
  run(score, car(25, 0), 3, banked);
  assert.equal(score.active, false);
  assert.equal(banked.length, 0);
});

test('toque rápido de volante (rabeira de um instante) não conta', () => {
  const score = new DriftScoring();
  const banked = [];
  run(score, car(20, 30), 0.15, banked);        // menos que o tempo de armar
  run(score, car(20, 1), 3, banked);
  assert.equal(score.active, false);
  assert.equal(banked.length, 0);
  assert.equal(score.arming, 0);
});

test('oscilar em volta do ângulo mínimo não acumula "armar" para sempre', () => {
  const score = new DriftScoring();
  for (let i = 0; i < 600; i++) clock += DT * 1000, score.update(DT, car(20, i % 4 < 1 ? 13 : 4), true);   // 25% do tempo acima, 75% abaixo
  assert.equal(score.active, false);
});

test('devagar demais não pontua, mesmo de lado', () => {
  const score = new DriftScoring();
  const banked = run(score, car(4, 50), 5);
  assert.equal(score.active, false);
  assert.equal(banked.length, 0);
});

test('de ré ou fora do carro não pontua', () => {
  const score = new DriftScoring();
  const reverse = { state: { h: 0, vx: 0, vz: -15 } };
  run(score, reverse, 3);
  assert.equal(score.active, false);
  const on = car(20, 30);
  for (let t = 0; t < 2; t += DT) clock += DT * 1000, score.update(DT, on, false);   // a pé
  assert.equal(score.active, false);
});

test('depois de começar, o drift continua com ângulo menor (~8°) sem pausar', () => {
  const score = new DriftScoring();
  run(score, car(20, 30), 1);
  assert.ok(score.active);
  const before = score.points;
  run(score, car(20, 8), 1);                     // abaixo dos 10° de entrada, acima dos 7° para continuar
  assert.ok(score.active);
  assert.ok(score.points > before + 20 * 8 * 0.35 * 0.9, 'o trecho de 8° deve somar pontos');
  assert.equal(score.grace, DRIFT_RULES.grace);  // sem entrar na tolerância de saída
});

test('o combo sobe a cada 2 s de drift contínuo, até ×4', () => {
  const score = new DriftScoring();
  run(score, car(15, 25), 2.1);
  assert.equal(score.combo, 1.5);
  run(score, car(15, 25), 12);
  assert.equal(score.combo, 4);
});

test('drift terminado paga os pontos uma vez, depois de a tolerância acabar', () => {
  const score = new DriftScoring();
  const banked = run(score, car(18, 30), 3);
  assert.equal(banked.length, 0);                // ainda dentro do drift
  run(score, car(18, 0), DRIFT_RULES.grace - 0.2, banked);
  assert.equal(banked.length, 0);                // alinhou, mas ainda na tolerância
  run(score, car(18, 0), 0.5, banked);
  assert.equal(banked.length, 1);
  assert.ok(banked[0].points >= DRIFT_RULES.minBank);
  assert.ok(banked[0].duration >= 0);
  assert.equal(score.active, false);
  run(score, car(18, 0), 3, banked);
  assert.equal(banked.length, 1);                // não paga duas vezes
});

test('drift curto demais (abaixo do mínimo) não paga nada', () => {
  const score = new DriftScoring();
  const banked = run(score, car(7, 11), 0.5);    // começa a contar, mas rende poucos pontos
  assert.ok(score.active);
  run(score, car(7, 0), 3, banked);
  assert.equal(banked.length, 0);
});

test('retomar o drift dentro da tolerância mantém o mesmo drift e o combo', () => {
  const score = new DriftScoring();
  run(score, car(20, 30), 2.5);
  const combo = score.combo;
  const banked = run(score, car(20, 0), 0.8);
  run(score, car(20, -30), 1, banked);           // vira para o outro lado e volta a derrapar
  assert.equal(banked.length, 0);
  assert.ok(score.active);
  assert.ok(score.combo >= combo);
});

test('batida zera o drift (e avisa), perda brusca de velocidade durante o "armar" só cancela', () => {
  const score = new DriftScoring();
  let failed = 0;
  score.onFail = () => failed++;
  const banked = run(score, car(25, 30), 2);
  assert.ok(score.active);
  score.update(DT, car(10, 30), true);           // 15 m/s perdidos de uma vez
  assert.equal(score.active, false);
  assert.equal(failed, 1);
  assert.equal(score.points, 0);
  run(score, car(10, 0), 3, banked);
  assert.equal(banked.length, 0);

  const arming = new DriftScoring();
  arming.onFail = () => failed++;
  run(arming, car(25, 30), 0.1);
  assert.ok(arming.arming > 0);
  arming.update(DT, car(10, 30), true);
  assert.equal(arming.arming, 0);
  assert.equal(failed, 1);                       // sem "falha" na tela: ainda nem tinha começado
});

test('quadro longo (celular lento) com freada forte não é batida; a batida de verdade continua zerando', () => {
  const score = new DriftScoring();
  run(score, car(25, 30), 2);
  assert.ok(score.active);
  clock += 140;
  score.update(0.14, car(20.5, 30), true);       // 4,5 m/s em 0,14 s = 32 m/s²: freio de mão num quadro demorado
  assert.equal(score.active, true);
  clock += 140;
  score.update(0.14, car(12, 30), true);         // 8,5 m/s em 0,14 s = 60 m/s²: bateu
  assert.equal(score.active, false);
});

test('modo normal (com estabilidade) só pontua derrapada firme; modo drift começa com ângulo menor', () => {
  const normal = new DriftScoring(), drift = new DriftScoring();
  const strict = { ...car(25, 12), driftMode: false }, loose = { ...car(25, 12), driftMode: true };
  for (let t = 0; t < 3; t += DT) clock += DT * 1000, normal.update(DT, strict, true), drift.update(DT, loose, true);
  assert.equal(normal.active, false, 'curva forte (12°) em modo normal não é drift');
  assert.equal(drift.active, true, 'o mesmo ângulo em modo drift é');
  const hard = { ...car(25, 20), driftMode: false };
  for (let t = 0; t < 1; t += DT) clock += DT * 1000, normal.update(DT, hard, true);
  assert.equal(normal.active, true, 'derrapada firme (20°) conta nos dois modos');
});

test('os pontos nunca passam do teto por segundo que o servidor aceita', () => {
  const score = new DriftScoring();
  const banked = run(score, car(60, 80), 10);
  run(score, car(60, 0), 2, banked);
  assert.equal(banked.length, 1);
  assert.ok(banked[0].points <= DRIFT_RULES.maxRate * banked[0].duration / 1000, 'passou do teto de pontos por segundo');
  assert.ok(DRIFT_RULES.maxRate <= 1500);
  assert.ok(banked[0].duration >= 500, 'o servidor recusa drift de menos de 0,5 s');
});
