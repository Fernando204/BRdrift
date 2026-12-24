// Física do drift: pneus, rodas, diferencial e o que o carro faz por causa das forças (sem ajuda escondida).
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../src/vehicles/vehicles.config.js';
import { VehicleController } from '../src/vehicles/VehicleController.js';
import { PhysicsSystem } from '../src/systems/PhysicsSystem.js';
import { tuningFor } from '../src/vehicles/Tuning.js';
import { tire, tireForce, tireCurve, tireShape, MU_LONG, SLIDE } from '../src/vehicles/TireModel.js';
import { axle, solveAxle } from '../src/vehicles/Differential.js';
import { GAME } from '../src/utils/Constants.js';

const DT = GAME.physicsStep;
const FLAT = { surfaceUnder(_s, o) { o.onRoad = true; o.distance = 0; o.height = 0; return o; }, forEachObstacleNear() {}, collideVehicle() {}, updateProgress() {} };
const OFF = { accel: 0, brake: 0, handbrake: 0, steer: 0, digitalPedal: true };
const deg = r => r * 180 / Math.PI;
const PREP = { turbo: 2, parts: { differential: 1, handbrake: 2, tires: 4, clutch: 1 } };
/** Ângulo de deriva do carro (graus): + = derrapa numa curva para a esquerda (a traseira saiu para a direita). */
const drift = c => { const s = c.state; return -deg(Math.atan2(s.vx * Math.cos(s.h) - s.vz * Math.sin(s.h), s.vx * Math.sin(s.h) + s.vz * Math.cos(s.h))); };
/** Quanto a banda de rodagem das rodas traseiras corre a mais que o carro (km/h). */
const spin = c => ((c.state.omega[2] + c.state.omega[3]) / 2 * (c.physics.wheelRadiusRear ?? c.physics.wheelRadius) - c.state.vf) * 3.6;
function rig(id, setup, kmh, gear, config = VEHICLES[id]) {
  const c = new VehicleController(config);
  c.tuning = tuningFor(config, setup);
  c.engineOn = c.manual = c.driftMode = true;
  c.gear = gear;
  c.state.vz = c.state.vf = kmh / 3.6;
  return c;
}
/** Roda `secs`; `input` pode ser função de (t, carro); `watch` é chamado a cada passo. */
function run(c, input, secs, watch, dt = DT) {
  for (let t = 0; t < secs; t += dt) {
    PhysicsSystem.step(c, { ...OFF, ...(typeof input === 'function' ? input(t, c) : input) }, FLAT, dt);
    watch?.(c, t);
  }
  return c;
}
/** Piloto de teclado: olha o ângulo a cada 80 ms e aperta esquerda, direita ou nada; puxa o freio de mão até o carro sair. */
function pilot(target, { gas = 1, pull = 1, side = 1 } = {}) {
  let next = 0, key = 0, pulling = pull > 0;
  return (t, c) => {
    const b = drift(c) * side;
    if (b > 13 || t > pull) pulling = false;
    if (pulling) return { handbrake: 1, steer: -side };
    if (t >= next) {
      next = t + 0.08;
      const e = target - b - deg(c.state.r) * side * 0.25;
      key = Math.abs(e) < 4 ? 0 : e > 0 ? -side : side;
    }
    return { accel: typeof gas === 'function' ? gas(b) : gas, steer: key };
  };
}
/** Coloca o carro numa derrapada estável (graus) e devolve o controlador. */
const sliding = (id, setup, kmh, gear, target, secs = 2.5) => run(rig(id, setup, kmh, gear), pilot(target), secs);

// ---------------------------------------------------------------- pneu e diferencial
test('pneu: pico em ρ = 1, queda progressiva até o atrito de deslizamento e círculo de atrito', () => {
  const curve = tireCurve(), f = (wr, tan) => ({ ...tireForce(wr, 20, tan, 20, 4000, 1, curve, 0.3) });
  assert.ok(Math.abs(tireShape(curve, 1) - 1) < 1e-9);
  let last = 1;
  for (let rho = 1.1; rho < 60; rho *= 1.2) {
    const D = tireShape(curve, rho);
    assert.ok(D < last && D > SLIDE - 0.01 && last - D < 0.06, `ρ ${rho.toFixed(1)}: ${D}`);
    last = D;
  }
  // a mesma velocidade da roda e do carro não faz força; girar mais empurra, girar menos freia
  assert.equal(f(20, 0).fx, 0);
  assert.ok(f(21, 0).fx > 0 && f(19, 0).fx < 0);
  // patinando, o pneu perde força de lado (é isso que solta a traseira)
  const cornering = -f(20, 0.12).fy, spinning = -f(32, 0.12).fy;
  assert.ok(spinning < cornering * 0.4, `de lado ${cornering.toFixed(0)} N rolando, ${spinning.toFixed(0)} N patinando`);
  for (let wr = 0; wr < 60; wr += 3) for (let tan = -2; tan <= 2; tan += 0.25) {
    const { fx, fy } = f(wr, tan);
    assert.ok(Math.hypot(fx / (MU_LONG * 4000), fy / 4000) < 1 + 1e-9, 'fora do círculo de atrito');
  }
});

test('diferencial: aberto a roda leve dispara, blocante divide o torque, soldado iguala as duas', () => {
  // roda 0 quase sem aderência (de dentro da curva), roda 1 apoiada
  const speeds = lock => {
    let w0 = 30, w1 = 30, transfer = 0;
    for (let i = 0; i < 40; i++) {
      solveAxle(-100 - (w0 - 30) * 2, -100 - (w1 - 30) * 200, 200, 400, 1200, 5, w0 - w1, lock);
      w0 += axle.d0, w1 += axle.d1, transfer = axle.transfer;
    }
    return { gap: w0 - w1, transfer };
  };
  const open = speeds(5), lsd = speeds(250), welded = speeds(1e9);
  assert.ok(open.gap > 20, `aberto: ${open.gap}`);
  assert.ok(lsd.gap < open.gap * 0.8 && lsd.gap > 1, `blocante: ${lsd.gap}`);
  assert.ok(Math.abs(welded.gap) < 1e-6 && welded.transfer > lsd.transfer, `soldado: ${welded.gap}`);
});

test('diferencial no carro: em curva as rodas de trás giram diferente; soldado giram juntas e o carro resiste a virar', () => {
  const turn = part => { const c = rig('chevette', { parts: { differential: part } }, 25, 2); run(c, { accel: 0.3, steer: 1 }, 2); return { gap: Math.abs(c.state.omega[3] - c.state.omega[2]), yaw: Math.abs(c.state.r) / c.state.vf }; };
  const open = turn(0), welded = turn(2);
  assert.ok(open.gap > 2, `aberto: ${open.gap.toFixed(2)} rad/s entre as rodas`);
  assert.ok(welded.gap < 0.05, `soldado: ${welded.gap.toFixed(3)} rad/s`);
  assert.ok(welded.yaw < open.yaw, `curva por metro: aberto ${open.yaw.toFixed(3)}, soldado ${welded.yaw.toFixed(3)}`);
});

// ---------------------------------------------------------------- 1. potência e aderência em reta
test('arrancada: carro forte patina atrás e pega aos poucos; as rodas da frente só rolam', () => {
  const c = rig('mustang_rtr', {}, 0, 1);
  let max = 0, front = 0;
  run(c, { accel: 1 }, 3, () => { max = Math.max(max, spin(c)); front = Math.max(front, Math.abs(c.state.omega[0] * (c.physics.wheelRadiusFront ?? c.physics.wheelRadius) - c.state.vf) * 3.6); });
  assert.ok(max > 20, `patinou só +${max.toFixed(0)} km/h`);
  assert.ok(front < 2, `dianteiras fora do ritmo do chão: ${front.toFixed(1)} km/h`);
  assert.ok(Math.abs(drift(c)) < 1, 'em reta, sem esterço, segue reto');
  // tirando o pé, as rodas voltam à velocidade do carro em instantes (e não de um passo para o outro)
  const w = rig('mustang_rtr', {}, 0, 1);
  run(w, { accel: 1 }, 1);
  const before = spin(w);
  PhysicsSystem.step(w, OFF, FLAT, DT);
  assert.ok(spin(w) > before * 0.6, 'a roda tem inércia');
  run(w, {}, 0.8);
  assert.ok(spin(w) < 2, `ainda patina ${spin(w).toFixed(1)} km/h`);
  // o Chevette original não tem força para isso
  let weak = 0;
  const v = rig('chevette', {}, 0, 1);
  run(v, { accel: 1 }, 3, () => { weak = Math.max(weak, spin(v)); });
  assert.ok(weak < max / 4, `Chevette patinou +${weak.toFixed(0)} km/h`);
});

// ---------------------------------------------------------------- 2 a 4. início e manutenção do drift
test('início em baixa e em alta velocidade; com acelerador constante e contra-esterço o drift se mantém', () => {
  for (const [kmh, gear] of [[45, 2], [95, 3]]) {
    const c = rig('mustang_rtr', {}, kmh, gear);
    let inside = 0, n = 0, max = 0;
    run(c, pilot(28), 7, (_c, t) => { const b = drift(c); max = Math.max(max, Math.abs(b)); if (t > 1.5) { n++; if (b > 11 && b < 60) inside++; } });
    assert.ok(max < 90, `${kmh} km/h: rodou`);
    assert.ok(inside / n > 0.75, `${kmh} km/h: em drift ${(inside / n * 100).toFixed(0)}% do tempo`);
  }
});

test('só apertar o volante em baixa velocidade não derrapa: precisa de força, velocidade ou freio de mão', () => {
  for (const id of ['chevette', 'mustang_rtr', 'porsche']) {
    let max = 0;
    const c = rig(id, {}, 40, 2);
    run(c, { steer: 1 }, 2, () => { max = Math.max(max, Math.abs(drift(c))); });
    assert.ok(max < 14, `${id}: ${max.toFixed(0)}° sem acelerador nem freio`);
  }
});

// ---------------------------------------------------------------- 5 e 6. ângulo pelo acelerador e pelo contra-esterço
test('acelerador e contra-esterço controlam o ângulo; mão e pé soltos não alinham o carro sozinho', () => {
  const after = (input, secs = 1) => { const c = sliding('mustang_rtr', {}, 65, 2, 28); const from = drift(c); run(c, input, secs); return drift(c) - from; };
  const hold = after({ accel: 1 }), lift = after({}), counter = after({ accel: 1, steer: 1 }), into = after({ accel: 1, steer: -1 });
  assert.ok(hold > lift + 5, `pé no fundo ${hold.toFixed(0)}°, pé solto ${lift.toFixed(0)}°`);
  assert.ok(counter < hold - 5, `contra-esterço ${counter.toFixed(0)}°, sem ele ${hold.toFixed(0)}°`);
  assert.ok(into > counter + 10, `para dentro ${into.toFixed(0)}°`);
  assert.ok(hold > -3, `acelerando de mãos soltas o ângulo caiu sozinho ${hold.toFixed(0)}°`);
});

test('tirar o pé e contra-esterçar recupera aos poucos, sem tranco', () => {
  const c = sliding('mustang_rtr', {}, 65, 2, 28), from = drift(c);
  let jump = 0, last = c.state.r;
  run(c, pilot(0, { gas: 0, pull: 0 }), 2.5, () => { jump = Math.max(jump, Math.abs(c.state.r - last)); last = c.state.r; });
  assert.ok(from > 15 && Math.abs(drift(c)) < 8, `${from.toFixed(0)}° → ${drift(c).toFixed(0)}°`);
  assert.ok(jump < 0.15, `guinada mudou ${jump.toFixed(2)} rad/s num passo`);
});

test('sem aderência nada gira o carro: nem volante, nem acelerador, nem uma correção escondida', () => {
  const c = rig('mustang_rtr', {}, 60, 2), s = c.state;
  c.chassis = { ...c.chassis, tires: { ...c.chassis.tires, mu: 1e-6 } };
  s.h = 0.6;                                       // andando de lado, 34° fora do rumo
  run(c, t => ({ accel: 1, steer: t < 1 ? 1 : -1 }), 2);
  assert.ok(Math.abs(s.h - 0.6) < 0.01, `o carro girou ${deg(s.h - 0.6).toFixed(2)}° sem força nos pneus`);
  // só o ar freia o carro (pelo eixo dele): a direção em que ele anda quase não muda
  assert.ok(Math.abs(deg(Math.atan2(s.vx, s.vz))) < 2, `e a direção mudou ${deg(Math.atan2(s.vx, s.vz)).toFixed(1)}°`);
});

// ---------------------------------------------------------------- 7. transições
test('transição: troca o lado da derrapada passando pelo zero, sem tranco e sem rodar', () => {
  const c = sliding('mustang_rtr', {}, 80, 3, 25);
  assert.ok(drift(c) > 12, 'começa numa derrapada para a esquerda');
  let min = 0, max = 0, jump = 0, last = drift(c);
  run(c, pilot(25, { side: -1, pull: 0.5 }), 3.5, () => { const b = drift(c); jump = Math.max(jump, Math.abs(b - last)); last = b; min = Math.min(min, b); max = Math.max(max, b); });
  assert.ok(min < -12, `não chegou ao outro lado: ${min.toFixed(0)}°`);
  assert.ok(min > -90 && max < 70, 'rodou');
  assert.ok(jump < 3, `pulou ${jump.toFixed(1)}° num passo`);
});

// ---------------------------------------------------------------- 8 e 9. carros e marchas
test('carros: a mesma manobra dá respostas diferentes, na ordem da força, da tração e da preparação', () => {
  const power = (id, setup = {}) => { const c = rig(id, setup, 50, 2); let max = 0; run(c, { accel: 1, steer: -1 }, 2.5, () => { max = Math.max(max, Math.min(90, drift(c))); }); return max; };
  const rtr = power('mustang_rtr'), stock = power('chevette'), prep = power('chevette', PREP), civic = power('civic'), porsche = power('porsche');
  const list = `RTR ${rtr.toFixed(0)}° · Chevette ${stock.toFixed(0)}° · preparado ${prep.toFixed(0)}° · Civic ${civic.toFixed(0)}° · Porsche ${porsche.toFixed(0)}°`;
  assert.ok(rtr > 60 && prep > 20 && rtr > prep, list);
  assert.ok(stock < 15 && civic < 15, list);
  assert.ok(porsche < rtr, list);
  // tração dianteira: quem patina é a frente
  const c = rig('civic_type_r', {}, 0, 1);
  run(c, { accel: 1 }, 1);
  assert.ok(c.state.omega[0] > c.state.omega[2] * 1.15, `dianteira ${c.state.omega[0].toFixed(0)}, traseira ${c.state.omega[2].toFixed(0)} rad/s`);
});

test('tração integral: as quatro rodas puxam e o carro escapa menos que com a mesma força só atrás', () => {
  const base = VEHICLES.mustang_rtr, awd = { ...base, name: 'AWD de teste', tuning: { ...base.tuning, drivetrain: 'AWD' } };
  const angle = config => { const c = rig('', {}, 50, 2, config); let max = 0; run(c, { accel: 1, steer: -1 }, 1.5, () => { max = Math.max(max, drift(c)); }); return max; };
  const c = rig('', {}, 0, 1, awd), rwd = rig('', {}, 0, 1, base);
  run(c, { accel: 1 }, 1), run(rwd, { accel: 1 }, 1);
  assert.ok(c.state.vf > rwd.state.vf * 1.15, `arrancada: AWD ${c.state.vf.toFixed(1)} m/s, RWD ${rwd.state.vf.toFixed(1)} m/s`);
  assert.ok(spin(c) < spin(rwd) / 4, `patina +${spin(c).toFixed(1)} x +${spin(rwd).toFixed(1)} km/h`);
  assert.ok(angle(awd) < angle(base), `AWD ${angle(awd).toFixed(0)}° x RWD ${angle(base).toFixed(0)}°`);
});

test('marchas: a mais curta patina e solta mais a traseira; a comprida demais não sustenta', () => {
  const slip = gear => { const c = rig('mustang_rtr', {}, 60, gear); let max = 0; run(c, { accel: 1, steer: -0.6 }, 1.2, () => { max = Math.max(max, spin(c)); }); return max; };
  const [second, third, fifth] = [2, 3, 5].map(slip);
  assert.ok(second > third && third > fifth, `2ª +${second.toFixed(0)}, 3ª +${third.toFixed(0)}, 5ª +${fifth.toFixed(0)} km/h`);
  assert.ok(fifth < 6, `5ª +${fifth.toFixed(0)} km/h`);
});

test('potência insuficiente encerra o drift: o Chevette original solta com o freio de mão, mas não segura', () => {
  const c = rig('chevette', {}, 65, 2);
  let max = 0;
  run(c, pilot(28), 5, () => { max = Math.max(max, drift(c)); });
  assert.ok(max > 11, `nem saiu de lado: ${max.toFixed(0)}°`);
  assert.ok(Math.abs(drift(c)) < 12, `ficou em ${drift(c).toFixed(0)}° sem força para isso`);
});

// ---------------------------------------------------------------- estabilidade numérica
test('o resultado não depende dos quadros por segundo', () => {
  const end = fps => { const n = Math.ceil(1 / fps / DT), dt = 1 / fps / n, c = rig('mustang_rtr', {}, 65, 2); run(c, t => t < 0.5 ? { handbrake: 1, steer: -1 } : { accel: 0.7, steer: 0.5 }, 2 - 1e-9, null, dt); return c; };
  const ref = end(240);
  for (const fps of [30, 60, 144]) {
    const c = end(fps), d = Math.hypot(c.state.x - ref.state.x, c.state.z - ref.state.z);
    assert.ok(d < 1.5, `${fps} fps: ${d.toFixed(2)} m de diferença em 2 s`);
    assert.ok(Math.abs(drift(c) - drift(ref)) < 8, `${fps} fps: ${drift(c).toFixed(1)}° x ${drift(ref).toFixed(1)}°`);
  }
});

test('nenhum carro explode com entradas aleatórias, e parado ele assenta', () => {
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const id of Object.keys(VEHICLES)) {
    const c = rig(id, {}, 80, 2);
    let hold = OFF;
    run(c, () => { if (rnd() < 0.04) hold = { accel: rnd(), brake: rnd() < 0.2 ? 1 : 0, handbrake: rnd() < 0.2 ? 1 : 0, steer: rnd() * 2 - 1 }; return hold; }, 12, () => {
      const s = c.state;
      assert.ok(Number.isFinite(s.x + s.z + s.h + s.r + s.vx + s.vz + s.omega[0] + s.omega[3]), id);
      assert.ok(Math.hypot(s.vx, s.vz) < 90 && Math.max(...s.omega) < 500, `${id}: velocidade sem sentido`);
    });
    run(c, { brake: 1 }, 8);
    const { x, z } = c.state;
    c.gear = 0;
    run(c, {}, 2);
    assert.ok(Math.hypot(c.state.x - x, c.state.z - z) < 0.3, `${id}: parado, andou ${Math.hypot(c.state.x - x, c.state.z - z).toFixed(2)} m`);
  }
});
