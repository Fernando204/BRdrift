import { Quaternion, Vector3 } from 'three';

/**
 * Física de voo, sem nada de cena: corpo rígido com sustentação por ângulo de ataque, estol, arrasto, empuxo e trem com molas.
 *
 * As forças são as de um avião de verdade; o que é "de jogo" são os comandos. Solto, o avião procura o ângulo de ataque que
 * sustenta o próprio peso (como se estivesse sempre compensado) e o nariz acompanha a trajetória. Sem velocidade esse ângulo
 * passaria do estol: ele fica preso no limite, o avião perde altura e o nariz cai, sem nenhuma regra à parte.
 *
 * Eixos do corpo: x esquerda, y cima, z frente. `pos` é o centro de gravidade.
 * mundo: { ground(x, z, y) → {y, water, rough}, hit(x, y, z) → bool }.
 */
const RHO = 1.225, G = 9.81, STEP = 1 / 120;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const _f = new Vector3(), _t = new Vector3(), _v = new Vector3(), _r = new Vector3(), _p = new Vector3(), _w = new Vector3();
const _lift = new Vector3(), _acc = new Vector3(), _path = new Vector3(), _fwd = new Vector3(), _up = new Vector3(), _left = new Vector3();
const _dir = new Vector3(), _side = new Vector3(), _c = new Vector3(), _iq = new Quaternion(), _dq = new Quaternion();

export class FlightModel {
  constructor(config) {
    this.config = config;
    this.pos = new Vector3();
    this.q = new Quaternion();
    this.vel = new Vector3();
    this.omega = new Vector3();                       // no corpo, rad/s
    this.cg = new Vector3(...config.cg);
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, gear: true };
    this.reset();
  }

  reset() {
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.throttle = 0;                                // potência que o motor está dando (atrasa em relação à manete)
    this.gear = 1;
    this.flaps = 0;
    this.surfaces = { pitch: 0, roll: 0, yaw: 0 };
    this.wheels = this.config.gear.wheels.map(() => ({ load: 0, compress: 0, spin: 0 }));
    this.contacts = 0;
    this.airborne = 0;                                // segundos sem encostar no chão
    this.alpha = this.beta = 0;
    this.load = 1;
    this.stalled = false;
    this.crashed = null;
    this.acc = 0;
    this.touch = null;                                // última batida das rodas no chão, para som e aviso
    Object.assign(this.controls, { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, gear: true });
  }

  /** Parado sobre as três rodas no ponto (x, z), com o nariz para `heading`. */
  place(x, z, heading, groundY) {
    this.reset();
    const w = this.config.gear.wheels, nose = w[0].p, main = w[1].p;
    const pitch = Math.atan2(nose[1] - main[1], nose[2] - main[2]);       // bequilha na cauda: descansa de nariz para cima
    const tilt = this.config.taildragger ? Math.atan2(nose[1] - main[1], main[2] - nose[2]) : pitch;
    this.q.setFromAxisAngle(_v.set(0, 1, 0), heading).multiply(_dq.setFromAxisAngle(_r.set(1, 0, 0), -tilt));
    // ponto de contato das rodas principais no chão, com a mola já carregada
    const sag = this.#sag();
    _p.set(0, main[1], main[2]).sub(this.cg).applyQuaternion(this.q);
    this.pos.set(x, groundY - _p.y - sag, z);
    return this;
  }

  /** Já em voo nivelado, com velocidade e potência de cruzeiro. */
  launch(x, y, z, heading, speed, pitch = 0) {
    this.reset();
    this.pos.set(x, y, z);
    this.q.setFromAxisAngle(_v.set(0, 1, 0), heading).multiply(_dq.setFromAxisAngle(_r.set(1, 0, 0), -pitch));
    this.vel.set(0, 0, speed).applyQuaternion(this.q);
    this.controls.throttle = this.throttle = 0.75;
    this.controls.gear = !this.config.gear.retract;
    this.gear = this.controls.gear ? 1 : 0;
    this.airborne = 10;
    return this;
  }

  #sag() { return this.config.gear.travel * 0.35; }

  get speed() { return this.vel.length(); }
  get airspeed() { return this.vel.length(); }
  get onGround() { return this.contacts > 0; }
  get heading() { _fwd.set(0, 0, 1).applyQuaternion(this.q); return Math.atan2(_fwd.x, _fwd.z); }
  get pitch() { _fwd.set(0, 0, 1).applyQuaternion(this.q); return Math.asin(clamp(_fwd.y, -1, 1)); }
  /** Inclinação lateral: positiva com a asa direita para baixo. */
  get bank() {
    _up.set(0, 1, 0).applyQuaternion(this.q), _left.set(1, 0, 0).applyQuaternion(this.q);
    return Math.atan2(_left.y, _up.y);
  }

  /** Posição da origem do modelo (no chão, entre as rodas). */
  origin(out = new Vector3()) { return out.copy(this.cg).negate().applyQuaternion(this.q).add(this.pos); }

  step(dt, world) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      if (!this.crashed) this.#integrate(STEP, world);
    }
  }

  /** Sustentação: reta até o estol, depois a de uma placa. */
  liftCoefficient(alpha) {
    const c = this.config, s = c.stall, flap = this.flaps * c.flapCl;
    const linear = c.cl0 + flap + c.cla * alpha;
    const plate = 1.05 * Math.sin(2 * alpha);
    const k = smooth(s, s + 0.12, Math.abs(alpha));
    return linear * (1 - k) + plate * k;
  }

  thrust(speed) {
    const e = this.config.engine;
    if (e.type === 'jet') return e.static * this.throttle * Math.max(0.2, 1 - speed / e.falloff);
    return this.throttle * Math.min(e.static * (1 - speed / 260), e.power / Math.max(speed, 1));
  }

  #integrate(dt, world) {
    const c = this.config, u = this.controls, g = c.gear;
    // motor, trem, flapes e superfícies têm tempo de resposta
    const lag = (v, target, rate) => v + clamp(target - v, -rate * dt, rate * dt);
    this.throttle += (clamp(u.throttle, 0, 1) - this.throttle) * Math.min(1, c.engine.spool * dt);
    this.gear = lag(this.gear, g.retract && !u.gear && !this.onGround ? 0 : 1, 0.42);
    const V = this.vel.length(), vs = c.speeds.stall;
    const wantFlaps = c.flapCl ? 1 - smooth(vs * 1.45, vs * 1.95, V) : 0;
    this.flaps = lag(this.flaps, wantFlaps, 0.35);
    for (const k of ['pitch', 'roll', 'yaw']) this.surfaces[k] = lag(this.surfaces[k], clamp(u[k], -1, 1), 6);
    const s = this.surfaces;

    _iq.copy(this.q).invert();
    _v.copy(this.vel).applyQuaternion(_iq);
    const planar = Math.hypot(_v.y, _v.z);
    this.alpha = V > 1.5 ? Math.atan2(-_v.y, _v.z) : 0;
    this.beta = V > 1.5 ? Math.atan2(_v.x, Math.max(planar, 0.01)) : 0;
    const q = 0.5 * RHO * V * V, cl = this.liftCoefficient(this.alpha);
    this.stalled = V > 3 && Math.abs(this.alpha) > c.stall && !this.onGround;

    // efeito solo: perto do chão o arrasto induzido cai e o avião "flutua" antes do toque
    const ground = world.ground(this.pos.x, this.pos.z, this.pos.y);
    const height = this.pos.y - ground.y;
    const cushion = 1 - 0.45 * (1 - smooth(0.1, 0.8, height / c.span));
    const separated = smooth(c.stall, c.stall + 0.3, Math.abs(this.alpha));
    const cd = c.cd0 + c.k * cl * cl * cushion + (g.retract ? 0.018 * this.gear : 0) + 0.028 * this.flaps + separated * 1.1 * Math.sin(this.alpha) ** 2 + 0.6 * this.beta * this.beta;

    // forças no mundo
    _f.set(0, -c.mass * G, 0);
    if (V > 0.1) {
      _dir.copy(this.vel).divideScalar(V);
      _f.addScaledVector(_dir, -q * c.area * cd);
      _lift.set(1, 0, 0).applyQuaternion(this.q);
      _lift.crossVectors(_dir, _lift).normalize();                      // perpendicular à trajetória, no plano das asas
      let L = q * c.area * cl;
      const limit = c.maxG * c.mass * G;
      L = clamp(L, -limit * 0.6, limit);
      _f.addScaledVector(_lift, L);
      this.load = L / (c.mass * G);
      _side.set(1, 0, 0).applyQuaternion(this.q);
      _f.addScaledVector(_side, -q * c.area * 0.75 * clamp(this.beta, -0.5, 0.5));
    } else this.load = 1;
    _fwd.set(0, 0, 1).applyQuaternion(this.q);
    _f.addScaledVector(_fwd, this.thrust(Math.max(0, _v.z)));

    // rodas e casco
    _t.set(0, 0, 0);
    this.#contact(dt, world, ground);
    if (this.crashed) return;
    _acc.copy(_f).divideScalar(c.mass);

    this.#attitude(dt, V, q, s);

    this.vel.addScaledVector(_acc, dt);
    this.pos.addScaledVector(this.vel, dt);
    const w = this.omega, a = w.length() * dt;
    if (a > 1e-9) this.q.multiply(_dq.setFromAxisAngle(_r.copy(w).normalize(), a)).normalize();
    this.airborne = this.contacts ? 0 : this.airborne + dt;
  }

  /** Giro do avião: comandos com autoridade proporcional à velocidade, mais o alinhamento do nariz com a trajetória. */
  #attitude(dt, V, q, s) {
    const c = this.config, w = this.omega, vs = c.speeds.stall;
    const auth = smooth(0.25, 1.05, V / vs), air = this.contacts ? 0 : 1;
    const track = air * auth;
    // giro da própria trajetória, no corpo
    _path.set(0, 0, 0);
    if (V > 5) _path.crossVectors(this.vel, _acc).divideScalar(V * V).applyQuaternion(_iq);
    _up.set(0, 1, 0).applyQuaternion(this.q);
    const cosPath = Math.sqrt(Math.max(0.0001, 1 - (this.vel.y / Math.max(V, 0.1)) ** 2));
    const cosBank = clamp(_up.y / Math.max(cosPath, 0.2), -1, 1);
    // solto: o ângulo que sustenta o peso, um pouco mais nas curvas; muito inclinado, ele deixa o avião cair
    // e, perto do estol, alivia o nariz para recuperar velocidade
    const n = cosPath * (cosBank > 0.68 ? 1 / cosBank : cosBank > 0 ? cosBank * 1.47 / 0.68 : cosBank) - 0.3 * (1 - smooth(1.02, 1.32, V / vs))
      // e, mergulhando com velocidade de sobra, o avião solto levanta o nariz sozinho
      + (_up.y > 0 ? 1.3 * smooth(0.1, 0.55, -this.vel.y / Math.max(V, 0.1)) * smooth(1.15, 1.7, V / vs) * (1 - clamp(-s.pitch, 0, 1)) : 0);
    const hold = c.stall * 0.8;
    const need = (n * c.mass * G / Math.max(q * c.area, 1) - c.cl0 - this.flaps * c.flapCl) / c.cla;
    const trim = clamp(need, -hold, hold);
    const top = c.stall * 1.22, low = -c.stall * 0.85;
    // com muita velocidade o manche cheio pede a carga máxima, não o ângulo de estol
    const gTop = Math.min(top, (c.maxG * c.mass * G / Math.max(q * c.area, 1) - c.cl0) / c.cla);
    const gLow = Math.max(low, (-c.maxG * 0.55 * c.mass * G / Math.max(q * c.area, 1) - c.cl0) / c.cla);
    const target = s.pitch >= 0 ? trim + s.pitch * Math.max(0, gTop - trim) : trim + s.pitch * Math.max(0, trim - gLow);
    const want = clamp((target - this.alpha) * 3.4, -c.pitchRate, c.pitchRate);
    // corpo: x positivo baixa o nariz
    const pitch = air ? -want * auth + _path.x * track : -s.pitch * c.pitchRate * 0.55 * auth;
    // nivela sozinho quando solto e pouco inclinado
    const bank = this.bank, level = !s.roll && Math.abs(bank) < 0.75 && _up.y > 0 ? -bank * c.level : 0;
    // solto, tombado e caindo: gira para o lado certo antes de levantar o nariz
    const lost = !s.roll && !s.pitch && !level && this.vel.y < -0.3 * V ? clamp(-bank * c.level, -c.rollRate * 0.5, c.rollRate * 0.5) : 0;
    const roll = (s.roll * c.rollRate + level + lost) * auth * (this.stalled ? 0.45 : 1);
    const yaw = -s.yaw * c.yawRate * auth + (this.beta * 2.6 + _path.y) * track;
    const [rx, rz, ry] = c.respond, damp = air ? auth : auth * 0.8;
    w.x += (pitch - w.x) * Math.min(1, rx * damp * dt);
    w.z += (roll - w.z) * Math.min(1, rz * damp * dt);
    w.y += (yaw - w.y) * Math.min(1, ry * damp * dt * (air ? 1 : 0.35));
    if (air && auth < 1) w.multiplyScalar(1 - 0.5 * (1 - auth) * dt), w.x += (this.alpha > c.stall ? 0.9 : 0) * dt;   // parado no ar o nariz cai
    const I = c.inertia;
    w.x += _t.x / I[0] * dt, w.y += _t.y / I[1] * dt, w.z += _t.z / I[2] * dt;
  }

  /** Molas e atrito das rodas; pontos do casco contra o chão e os obstáculos. Soma em _f (mundo) e _t (corpo). */
  #contact(dt, world, below) {
    const c = this.config, g = c.gear, u = this.controls;
    this.contacts = 0;
    const height = this.pos.y - below.y;
    if (height < c.radius + 3) {
      const down = this.gear > 0.9;
      const stiff = c.mass * G / 3 / (g.travel * 0.35), damp = 2 * Math.sqrt(stiff * c.mass / 3) * 0.62;
      const V = this.vel.length();
      for (let i = 0; i < g.wheels.length; i++) {
        const spec = g.wheels[i], state = this.wheels[i];
        state.load = 0, state.compress = 0;
        if (!down) continue;
        _r.set(...spec.p).sub(this.cg);
        _p.copy(_r).applyQuaternion(this.q).add(this.pos);
        const floor = world.ground(_p.x, _p.z, _p.y + 1);
        const depth = floor.y - _p.y;
        if (depth <= 0) continue;
        if (floor.water) return this.#crash('agua');
        _w.crossVectors(this.omega, _r).applyQuaternion(this.q).add(this.vel);       // velocidade do ponto
        if (this.airborne > 0.25) {
          this.touch = { sink: -_w.y, time: this.airborne };
          if (-_w.y > g.sink) return this.#crash('pouso');
        }
        const share = Math.max(0, stiff * Math.min(depth, g.travel * 2.4) - damp * clamp(_w.y, -6, 3));
        const N = Math.min(share, c.mass * G * 3.2);
        state.load = N, state.compress = depth;
        this.contacts++;
        // direção de rolagem da roda no chão
        const turn = spec.steer ? -u.yaw * g.steer * spec.steer / (1 + (V / 11) ** 2) : 0;
        _dir.set(Math.sin(turn), 0, Math.cos(turn)).applyQuaternion(this.q).setY(0).normalize();
        _side.set(_dir.z, 0, -_dir.x);
        const along = _w.dot(_dir), across = _w.dot(_side);
        const rough = floor.rough ? 0.075 : 0.018;
        const hold = spec.brake ? u.brake * 0.42 : 0;
        const lon = -clamp(along * c.mass * 3, -1, 1) * N * (rough + hold);
        const lat = -clamp(across * c.mass / 3 * 14, -N * 0.8, N * 0.8);
        _c.set(0, N, 0).addScaledVector(_dir, lon).addScaledVector(_side, lat);
        _f.add(_c);
        _c.applyQuaternion(_iq);
        _t.add(_p.crossVectors(_r, _c));
        state.spin += along / g.radius * dt;
      }
    } else for (const w of this.wheels) w.load = w.compress = 0;
    // freios aerodinâmicos e reversor (ou o passo da hélice): seguram o avião enquanto a asa ainda alivia as rodas
    if (this.contacts && u.brake && u.throttle < 0.05) _f.addScaledVector(_w.copy(this.vel).setY(0), -c.mass * u.brake * g.slow / Math.max(8, this.vel.length()));

    if (height < 260 || world.high) for (const point of c.hull) {
      _r.set(...point).sub(this.cg);
      _p.copy(_r).applyQuaternion(this.q).add(this.pos);
      if (world.hit(_p.x, _p.y, _p.z)) return this.#crash('obstaculo');
      const floor = height < c.radius + 6 ? world.ground(_p.x, _p.z, _p.y + 1) : null;
      if (!floor || _p.y >= floor.y) continue;
      if (floor.water) return this.#crash('agua');
      _w.crossVectors(this.omega, _r).applyQuaternion(this.q).add(this.vel);
      if (_w.y < -3.2 || this.vel.length() > c.speeds.stall * 1.6 || (point[1] > 2 && this.vel.length() > 8)) return this.#crash('chao');
      // arrasta: pouso de barriga ou ponta da asa no chão, devagar
      const N = clamp((floor.y - _p.y) * c.mass * 90 - _w.y * c.mass * 6, 0, c.mass * G * 2);
      _c.set(_w.x, 0, _w.z);
      if (_c.lengthSq() > 0.01) _c.normalize().multiplyScalar(-N * 0.5);
      _c.y = N;
      _f.add(_c);
      _c.applyQuaternion(_iq);
      _t.add(_dir.crossVectors(_r, _c));
      this.contacts++;
    }
  }

  #crash(reason) {
    this.crashed = { reason, speed: this.vel.length() };
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
  }
}
