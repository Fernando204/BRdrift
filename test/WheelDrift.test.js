// Drift com volante: um piloto com reflexo de gente (150 ms de atraso, mãos a 800°/s num volante de 900°, pé que leva
// 0,2 s para afundar) precisa conseguir segurar, dosar, recuperar e trocar de lado. Piloto perfeito não serve de prova.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { tuningFor } from '../src/vehicles/Tuning.js';
import { WheelInput } from '../src/input/wheel/WheelInput.js';
import { ProfileStore, defaultProfile } from '../src/input/wheel/ProfileStore.js';

const FLAT = { surfaceUnder(_s, o) { o.onRoad = true; o.distance = 0; o.height = 0; return o; }, forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {} };
const DT = 1 / 120, DELAY = 0.15, HAND = 800 / 450, FOOT = 5;
const PREP = { turbo: 2, parts: { differential: 1, handbrake: 2, tires: 4, clutch: 1 } };
const RTR = ['mustang_rtr', {}, 60, 2], CHEVETTE = ['chevette', PREP, 60, 2];
const deg = r => r * 180 / Math.PI;
/** Ângulo de derrapagem (graus): + = numa curva para a esquerda. Mão positiva (direita) é contra-esterço nela. */
const slide = c => { const s = c.state; return -deg(Math.atan2(s.vx * Math.cos(s.h) - s.vz * Math.sin(s.h), s.vx * Math.sin(s.h) + s.vz * Math.cos(s.h))); };

class Driver {
  constructor([id, setup, kmh, gear], { kp = 0.01, kd = 0.006, tuning = {}, dt = DT } = {}) {
    const c = this.car = new VehicleController(VEHICLES[id]);
    c.tuning = tuningFor(VEHICLES[id], setup);
    c.engineOn = c.manual = c.driftMode = true;
    c.gear = gear;
    c.state.vz = c.state.vf = kmh / 3.6;
    Object.assign(this, { kp, kd, dt, hand: 0, foot: 0, started: false, seen: [], input: { accel: 0, brake: 0, handbrake: 0, steer: 0, steerDirect: true, speedSens: 0.6, assist: 0.5, ...tuning } });
  }
  /** Um passo com a mão (fração do curso) e o pé dados. */
  drive(hand, foot, handbrake = 0) {
    this.hand = hand, this.foot = foot;
    PhysicsSystem.step(this.car, Object.assign(this.input, { steer: hand, accel: foot, handbrake }), FLAT, this.dt);
    this.seen.push(slide(this.car), deg(this.car.state.r));
  }
  /** Um passo mirando `target` graus com o pé em torno de `gas`; começa com o freio de mão. */
  aim(target, gas) {
    const lag = 2 * Math.round(DELAY / this.dt), n = this.seen.length, b = this.seen[n - 2 - lag] ?? 0, r = this.seen[n - 1 - lag] ?? 0, side = Math.sign(target);
    if (!this.started && b + r * 0.25 > 14) this.started = true;
    const want = this.started ? Math.max(-1, Math.min(1, (b - target) * this.kp + (r - target * 0.8) * this.kd)) : -0.22, h = HAND * this.dt, f = FOOT * this.dt;
    // atravessando de um lado para o outro o pé alivia; no lado certo, dosa pelo ângulo que falta
    const press = !this.started || !target ? 0 : b * side < -3 ? 0.25 : Math.max(0, Math.min(1, gas + 0.02 * (Math.abs(target) - b * side) - 0.003 * (r * side - 20)));
    this.drive(this.hand + Math.max(-h, Math.min(h, want - this.hand)), this.foot + Math.max(-f, Math.min(f, press - this.foot)), this.started ? 0 : 1);
  }
  run(secs, step) {
    const angles = [];
    for (let i = 0, n = Math.round(secs / this.dt); i < n; i++) { step(i * this.dt); angles.push(slide(this.car)); }
    return angles;
  }
}
const drifting = (car, options, gas = 0.7) => { const d = new Driver(car, options); d.run(3, () => d.aim(25, gas)); return d; };
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const spread = a => Math.max(...a) - Math.min(...a);
const fmt = a => a.filter((_, i) => i % 30 === 0).map(x => x.toFixed(0)).join(' ');

test('teste 1: com o pé em parte e pequenas correções, o ângulo fica quase constante', () => {
  for (const [car, gas] of [[RTR, 0.5], [CHEVETTE, 0.7]]) {
    const d = drifting(car, { kp: 0.02, kd: 0.008 }, gas), a = d.run(5, () => d.aim(25, gas)), late = a.slice(120);
    assert.ok(Math.min(...late) > 8 && Math.max(...late) < 45, `${car[0]}: ${fmt(a)}`);
    assert.ok(spread(a.slice(360)) < 8, `${car[0]}: varia ${spread(a.slice(360)).toFixed(0)}° nos 2 s finais (${fmt(a)})`);
  }
});

test('teste 2: mais pedal, mais ângulo, aos poucos; o carro não roda na hora', () => {
  const held = gas => { const d = drifting(RTR, { kp: 0.02, kd: 0.008 }), hand = d.hand, a = d.run(1.5, () => d.drive(hand, gas)); return a; };
  const ends = [0, 0.3, 0.6, 1].map(g => mean(held(g).slice(80, 110)));
  for (let i = 1; i < 4; i++) assert.ok(ends[i] > ends[i - 1] - 0.5, `mão parada, por pedal: ${ends.map(x => x.toFixed(0)).join(' < ')}`);
  assert.ok(ends[3] > ends[0] + 15, ends.join(' '));
  // subindo o pedal devagar com correções: o ângulo cresce e continua sob controle
  const d = drifting(RTR, { kp: 0.02, kd: 0.008 }, 0.3), a = d.run(4, t => d.aim(25, 0.3 + 0.25 * t));
  assert.ok(Math.max(...a) < 50 && Math.min(...a.slice(120)) > 8, fmt(a));
});

test('teste 3: aliviar o pé e contra-esterçar recupera aos poucos', () => {
  for (const car of [RTR, ['mustang_rtr', {}, 85, 3], CHEVETTE]) {
    const d = drifting(car), a = d.run(3, () => d.aim(0, 0));
    assert.ok(Math.max(...a.map(Math.abs)) < 50, fmt(a));
    assert.ok(Math.max(...a.slice(240).map(Math.abs)) < 6, `${car[0]} ${car[3]}ª: ${fmt(a)}`);
    for (let i = 1; i < a.length; i++) assert.ok(Math.abs(a[i] - a[i - 1]) < 2, 'sem tranco');
  }
});

test('teste 4: contra-esterço de menos deixa rodar; na medida segura; demais joga para o outro lado', () => {
  // "na medida" é a mão média de um drift já assentado, não a de um instante no meio de uma correção
  const after = extra => { const d = drifting(RTR, { kp: 0.02, kd: 0.008 }), hands = []; d.run(5, () => { d.aim(25, 0.7); hands.push(d.hand); }); const hand = mean(hands.slice(360)); return d.run(1.25, () => d.drive(hand + extra, 0.7)); };
  const less = after(-0.3), right = after(0), more = after(0.3), at = (a, s) => a[Math.round(s / DT)];
  assert.ok(at(less, 1.2) > at(right, 1.2) + 20, `de menos: ${fmt(less)}`);
  assert.ok(at(more, 0.7) < 5, `demais: ${fmt(more)}`);
  assert.ok(Math.abs(at(right, 1.2) - 25) < 15, `na medida: ${fmt(right)}`);
  // e a rapidez depende de quanto: resposta progressiva da mão
  const small = after(0.05), mid = after(0.12);
  assert.ok(at(small, 0.5) > at(mid, 0.5) && at(mid, 0.5) > at(more, 0.5) - 0.5, `${at(small, 0.5)} ${at(mid, 0.5)} ${at(more, 0.5)}`);
});

// ---- contra-esterço e inércia: a mão controla a rotação, mas o carro continua indo para onde a massa dele vai
const STEER_KIT = ['chevette', { ...PREP, parts: { ...PREP.parts, steering: 2 } }, 60, 2];
/** Drift assentado para a esquerda; depois a mão vai (a 800°/s) para a média dela + `extra(t)` graus de volante. */
function counter(car, extra, secs = 1, press = null, gas = 0.7) {
  const d = new Driver(car, { kp: 0.02, kd: 0.008 }), s = d.car.state, hands = [], feet = [], out = [];
  d.run(5, () => { d.aim(25, gas); hands.push(d.hand), feet.push(d.foot); });
  const hand = mean(hands.slice(360)), foot = mean(feet.slice(360)), h = HAND * DT;
  let was = Math.atan2(s.vx, s.vz);
  d.run(secs, t => {
    const want = Math.max(-1, Math.min(1, hand + extra(t) / 450));
    d.drive(d.hand + Math.max(-h, Math.min(h, want - d.hand)), press ?? foot);
    const now = Math.atan2(s.vx, s.vz), turn = Math.atan2(Math.sin(now - was), Math.cos(now - was)) / DT, b = slide(d.car);
    was = now;
    out.push({ b, r: deg(s.r), turn: deg(turn), side: -s.vx * Math.cos(s.h) + s.vz * Math.sin(s.h), front: s.fyFront, wheels: deg(s.steer) });
  });
  return out;
}
const at = (o, t) => o[Math.round(t / DT)];
const show = o => o.filter((_, i) => i % 12 === 0).map(x => `β${x.b.toFixed(0)} r${x.r.toFixed(0)} curso${x.turn.toFixed(0)}`).join(' | ');

test('contra-esterço: a trajetória continua para a esquerda e muda aos poucos, conforme a mão', () => {
  for (const car of [CHEVETTE, STEER_KIT, RTR]) {
    const [none, light, mid, full] = [0, 45, 90, 180].map(e => counter(car, () => e));
    // leve e moderado: 0,4 s depois o carro ainda faz a curva para a esquerda, sem ser jogado para a direita
    for (const o of [light, mid]) assert.ok(o.slice(0, 48).every(x => x.turn > 15), `${car[0]}: ${show(o)}`);
    // o movimento de lado não some na hora, nem com a mão toda
    for (const o of [light, mid, full]) assert.ok(at(o, 0.2).side > at(o, 0).side * 0.75, `${car[0]}: ${show(o)}`);
    // mais mão, mais efeito, sem degrau: rotação e força da frente em ordem
    for (const k of ['r', 'front']) assert.ok(at(none, 0.3)[k] > at(light, 0.3)[k] && at(light, 0.3)[k] > at(mid, 0.3)[k] && at(mid, 0.3)[k] > at(full, 0.3)[k], `${car[0]} ${k}`);
  }
});

test('contra-esterço: a força da frente se inverte ao longo do volante, sem zona morta nem salto', () => {
  // estado congelado: 50 km/h, 25° de ângulo, girando 30°/s; só a mão muda
  const front = hand => {
    const d = new Driver(CHEVETTE), s = d.car.state;
    for (let i = 0; i < 70; i++) { s.h = 0, s.r = 30 / 57.3, s.vx = s.lastVx = -Math.sin(25 / 57.3) * 13.9, s.vz = s.lastVz = Math.cos(25 / 57.3) * 13.9; d.drive(hand / 450, 0.6); }
    return { f: s.fyFront, w: deg(s.steer) };
  };
  const o = []; for (let h = -90; h <= 360; h += 30) o.push(front(h));
  const top = Math.max(...o.map(x => Math.abs(x.f)));
  for (let i = 1; i < o.length; i++) {
    assert.ok(Math.abs(o[i].f - o[i - 1].f) < top * 0.28, `30° de volante mudam ${((o[i].f - o[i - 1].f) / top * 100).toFixed(0)}% da força`);
    assert.ok(o[i].w - o[i - 1].w > 0.6, 'cada grau da mão chega às rodas');
  }
  assert.ok(o.at(-1).f < -0.9 * top, 'e com a mão toda o pneu entrega tudo o que tem');
});

test('contra-esterço: tirar a mão devolve o ângulo, e correções rápidas não jogam o carro', () => {
  for (const car of [CHEVETTE, RTR]) {
    const back = counter(car, t => (t < 0.2 ? 60 : -90), 1.3, 1);      // tira a mão e pisa
    assert.ok(at(back, 1.25).b > at(back, 0.4).b + 5, `${car[0]}: ${show(back)}`);
    const quick = counter(car, t => (Math.sin(t * 2 * Math.PI * 3) > 0 ? 45 : -45), 1);
    assert.ok(quick.every(x => x.turn > 15 && x.b > 5 && x.b < 50), `${car[0]}: ${show(quick)}`);
    for (const o of [back, quick]) for (let i = 1; i < o.length; i++) assert.ok(Math.abs(o[i].r - o[i - 1].r) < 8, 'a guinada muda sem tranco');
  }
});

test('teste 5: transição para o outro lado e de volta, sem rodar', () => {
  for (const car of [RTR, ['mustang_rtr', {}, 85, 3]]) {
    const d = drifting(car, { kp: 0.008, kd: 0.006 }), a = d.run(5, t => d.aim(t < 2.5 ? -25 : 25, 0.7));
    assert.ok(Math.min(...a.slice(0, 300)) < -12 && Math.max(...a.slice(360)) > 12, `${car[3]}ª: ${fmt(a)}`);
    assert.ok(Math.max(...a.map(Math.abs)) < 70, fmt(a));
  }
});

test('teste 6: Chevette preparado e V8 seguram o drift, com exigências diferentes', () => {
  const need = (car, target, gas) => { const d = drifting(car, { kp: 0.02, kd: 0.008 }, gas), feet = [], a = d.run(5, () => { d.aim(target, gas); feet.push(d.foot); }); return { a, foot: mean(feet.slice(240)), kmh: d.car.speedMs * 3.6 }; };
  const v8 = need(RTR, 25, 0.5), light = need(CHEVETTE, 25, 0.7);
  for (const x of [v8, light]) assert.ok(Math.min(...x.a.slice(120)) > 6 && Math.max(...x.a) < 50, fmt(x.a));
  assert.ok(light.foot > v8.foot + 0.08, `pé médio: Chevette ${light.foot.toFixed(2)}, V8 ${v8.foot.toFixed(2)}`);
});

// ---- zerinho: parte parado, solta a traseira com um toque no freio de mão e segura o círculo com a mão e o pé
const FULL_PREP = { turbo: 3, parts: { intake: 2, exhaust: 2, head: 1, cam: 1, pistons: 1, rods: 1, injectors: 1, fuelPump: 1, ecu: 2, intercooler: 1, differential: 1, handbrake: 2, tires: 4, clutch: 2, suspension: 2 } };
/** @param want raio pedido (m) em cada instante; negativo = parar o zerinho. A técnica (T) é a de quem já pegou o jeito do carro. */
function donut(id, setup, T, want, secs) {
  const d = new Driver([id, setup, 0, 1]), s = d.car.state, out = [], lag = Math.round(DELAY / DT);
  let on = false, kick = 0, exit = false;
  const radius = [];
  d.run(secs, t => {
    const i = Math.max(0, out.length - lag), seen = out[i] || { b: 0, r: 0, v: 0, R: 9 }, R = want(t);
    exit ||= R < 0;
    if (!on && seen.b > 12 && seen.r > 40) on = true;
    let hand = -0.6, foot = 1, hb = 0;
    if (!on && d.car.speedMs > 3.3 && seen.b < 15 && kick < 0.45) hb = 1, kick += DT;
    if (exit) hand = Math.max(-1, Math.min(1, seen.b * 0.01 + seen.r * 0.004)), foot = 0;
    else if (on) {
      const dR = Math.max(-3, Math.min(3, R - seen.R)), db = seen.b - T.b;
      hand = Math.max(-1, Math.min(1, T.h0 + db * T.kp + (seen.r - 95) * T.kr + dR * T.kR)), foot = Math.max(0, Math.min(1, T.g - db * T.kg + dR * T.kv));
    }
    const h = HAND * DT, f = FOOT * DT;
    d.drive(d.hand + Math.max(-h, Math.min(h, hand - d.hand)), d.foot + Math.max(-f, Math.min(f, foot - d.foot)), hb);
    const v = Math.hypot(s.vx, s.vz), r = deg(s.r);
    out.push({ t, b: slide(d.car), r, v, R: v / Math.max(0.4, s.r) });
  });
  return out;
}
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const log = o => o.filter((_, i) => i % 60 === 0).map(x => `${x.b.toFixed(0)}°/${x.R.toFixed(1)}m`).join(' ');
const TECH = { light: { h0: -0.0362, b: 38.5771, kp: 0.0175, kr: 0.0066, kR: 0.1197, g: 0.9043, kg: 0.0093, kv: 0.0255 },
  full: { h0: 0.0532, b: 46.0422, kp: 0.0088, kr: 0.0067, kR: 0.0701, g: 0.7454, kg: -0.0015, kv: 0.1006 } };

test('zerinho: o Chevette modificado começa, segura e muda o raio do círculo, e sai sem rodar', () => {
  for (const [name, setup, T] of [['102 cv', PREP, TECH.light], ['completo', FULL_PREP, TECH.full]]) {
    const o = donut('chevette', setup, T, t => (t < 9 ? 3 : t < 15 ? 6 : t < 18 ? 3 : -1), 22), part = (a, b) => o.filter(x => x.t > a && x.t < b);
    assert.ok(o.filter(x => x.t < 18 && x.v > 1.5).every(x => Math.abs(x.b) < 90), `${name}: rodou: ${log(o)}`);
    const small = part(5, 9), wide = part(11, 15);
    for (const p of [small, wide]) assert.ok(p.filter(x => x.b > 12 && x.r > 35).length > p.length * 0.9, `${name}: de lado e girando o tempo todo: ${log(o)}`);
    assert.ok(median(wide.map(x => x.R)) > median(small.map(x => x.R)) * 1.3, `${name}: raio ${median(small.map(x => x.R)).toFixed(1)} → ${median(wide.map(x => x.R)).toFixed(1)} m`);
    assert.ok(part(21, 22).every(x => Math.abs(x.b) < 8 && Math.abs(x.r) < 15), `${name}: saiu do zerinho: ${log(o)}`);
  }
});

test('zerinho: o pé manda na velocidade em que as rodas patinam, sem pular de agarrada para o corte de giro', () => {
  for (const [id, setup] of [['chevette', FULL_PREP], ['mustang_rtr', {}]]) {
    const spin = [0.6, 0.7, 0.8, 0.9, 1].map(foot => {
      const d = new Driver([id, setup, 0, 1]), s = d.car.state;
      s.omega = new Float64Array(4), s.slipLat = new Float64Array(4), s.tireLat = new Float64Array(4);
      for (let i = 0; i < 300; i++) { if (i < 40) s.omega[2] = s.omega[3] = 50; s.vx = -3, s.vz = 3, s.r = 0, s.h = 0, s.lastVx = -3, s.lastVz = 3; d.drive(0, foot); }
      return (s.omega[2] + s.omega[3]) / 2 * d.car.physics.wheelRadiusRear * 3.6;
    });
    for (let i = 1; i < spin.length; i++) assert.ok(spin[i] >= spin[i - 1] - 1, `${id}: ${spin.map(x => x.toFixed(0))}`);
    assert.ok(new Set(spin.map(x => Math.round(x / 4))).size >= 3, `${id}: roda (km/h) por pé: ${spin.map(x => x.toFixed(0))}`);
  }
});

test('cada carro tem o seu ângulo de esterço, e o kit da oficina soma ao dele', () => {
  const lock = (id, steering) => { const d = new Driver([id, { parts: { steering } }, 15, 1], { tuning: { assist: 0, speedSens: 0 } }); for (let i = 0; i < 40; i++) d.drive(1, 0); return -deg(d.car.state.steer); };
  const at = (id, k) => Math.abs(lock(id, k));
  assert.ok(at('mustang_rtr', 0) > at('civic_type_r', 0) + 5);
  assert.ok(Math.abs(at('chevette', 1) - at('chevette', 0) - 8) < 0.5 && Math.abs(at('chevette', 2) - at('chevette', 0) - 17) < 0.5);
});

test('gente de reflexos e jeitos diferentes não roda à toa', () => {
  let spins = 0, n = 0;
  for (const car of [RTR, ['mustang_rtr', {}, 85, 3], CHEVETTE]) for (const kp of [0.01, 0.02, 0.03]) for (const kd of [0.006, 0.01]) {
    const d = new Driver(car, { kp, kd });
    n++;
    if (d.run(8, () => d.aim(25, 0.7)).some(x => Math.abs(x) > 90)) spins++;
  }
  assert.ok(spins <= n * 0.2, `${spins} de ${n} rodaram`);
});

test('o ângulo das rodas é proporcional à mão, dos dois lados e derrapando ou não', () => {
  const road = (hand, beta, tuning = {}) => {
    const d = new Driver(RTR, { tuning: { assist: 0, speedSens: 0, ...tuning } }), s = d.car.state;
    for (let i = 0; i < 40; i++) { s.h = 0, s.r = 0, s.vx = -Math.sin(beta) * 16, s.vz = Math.cos(beta) * 16; d.drive(hand, 0.3); }
    return deg(s.steer);
  };
  for (const beta of [0, 0.3, 0.6]) for (const h of [0.1, 0.25, 0.5, 1]) {
    assert.ok(Math.abs(road(h, beta) / (42 * h) - 1) < 0.02, `mão ${h}, β ${beta}: ${road(h, beta).toFixed(1)}°`);
    assert.ok(Math.abs(road(h, beta) + road(-h, beta)) < 0.2, 'simétrico');
  }
  assert.ok(Math.abs(road(0, 0, { assist: 0.5 })) < 0.01, 'reto e no centro, as rodas ficam retas');
  assert.ok(Math.abs(road(1, 0, { steerMax: 30 / 57.3 }) - 30) < 1, 'limite do jogador');
});

test('volante de verdade (Gamepad API): cada grau e cada milímetro de pedal chegam às rodas, e o freio de mão no teclado não muda a direção', () => {
  const mem = {}, store = new ProfileStore({ get: (k, d) => mem[k] ?? d, set: (k, v) => { mem[k] = v; } }, 'w');
  const pad = { id: 'G29 (Vendor: 046d Product: c24f)', index: 0, connected: true, mapping: '', axes: [0, 1, 1], buttons: [] };
  const wheel = new WheelInput(store);
    const prof = defaultProfile('046d:c24f', 'G29');
  prof.steer = { index: 0, min: -1, center: 0, max: 1, deadzone: 0 }, prof.throttle = { src: 'axis', index: 1, rest: 1, full: -1, deadzone: 0 };
  wheel.update([pad]);
  store.set(prof);
  wheel.refresh();
  let last = -2;
  for (let x = -1; x <= 1; x += 1 / 256) {
    pad.axes[0] = x, pad.axes[1] = -x;
    wheel.update([{ ...pad, axes: pad.axes.slice() }]);
    assert.ok(wheel.out.steer > last, `degrau perto de ${x}`);
    assert.ok(Math.abs(wheel.out.throttle - (x + 1) / 2) < 0.01);
    last = wheel.out.steer;
  }
  assert.equal(wheel.steering('wheel', 0), true);
  assert.equal(wheel.steering('keyboard', 0), true, 'espaço ou mouse: o volante continua mandando');
  assert.equal(wheel.steering('keyboard', 1), false, 'seta do teclado: passa para o teclado');
  assert.equal(wheel.steering('keyboard', 0), false, 'e fica nele até o volante se mexer');
  assert.equal(wheel.steering('wheel', 0), true);
});

test('em alta velocidade, um toque no volante não deixa o carro balançando', () => {
  for (const id of ['chevette', 'mustang_rtr']) {
    const d = new Driver([id, {}, 150, 5]), yaw = [];
    d.run(3, t => { d.drive(t < 0.2 ? 0.08 : 0, 0.4); yaw.push(Math.abs(deg(d.car.state.r))); });
    assert.ok(Math.max(...yaw.slice(24)) > 5, 'o toque vira o carro');
    assert.ok(Math.max(...yaw.slice(120)) < 1.5, `${id}: ainda guina ${Math.max(...yaw.slice(120)).toFixed(1)}°/s depois de 1 s`);
  }
});

test('com volante o resultado também não depende dos quadros por segundo', () => {
  const end = dt => { const d = new Driver(RTR, { dt }); d.run(1, t => t < 0.6 ? d.drive(-0.22, 0, 1) : d.drive(0.1, 0.6)); d.run(1.2, () => d.drive(0.12, 0.6)); return slide(d.car); };
  const ref = end(1 / 240);
  for (const dt of [1 / 118, 1 / 144]) assert.ok(Math.abs(end(dt) - ref) < 6, `${(1 / dt).toFixed(0)} passos/s: ${end(dt).toFixed(1)}° x ${ref.toFixed(1)}°`);
});
