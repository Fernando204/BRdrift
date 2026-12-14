/**
 * Trânsito por rotas (rodovia, posto, trevos das cidades). O TrafficSystem entrega os "slots" (modelo, rodas,
 * estado) e este arquivo decide para onde cada um vai: segue uma Route (polilinha densa com limite de velocidade por
 * ponto, ver environment/maps/highway/HighwayRoutes.js), freia atrás de quem está na frente (qualquer carro ou o
 * jogador, num cone à frente), para nas bombas e nas vagas (com ré até onde o trajeto de saída recomeça), dá a
 * preferência a quem já circula nos anéis do posto, só entra numa faixa (rodovia, entroncamento do trevo) com brecha
 * e some quando chega ao fim ou fica longe. Quem já está na faixa não muda nada por causa de quem quer entrar.
 *
 * Desempenho: só os slots ativos (no máximo 8 + 1 caminhão) pensam, a intervalos que crescem com a distância; as
 * rotas são vetores prontos (nada é criado por quadro); a busca de pontos de nascimento só roda quando há vaga livre.
 */
const BRAKING = 4.2;
const SAFE_MIN = 7;
const SPAWN_EVERY = 0.8;
const WRAP = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const _p = { x: 0, z: 0, y: 0, h: 0 }, _q = { x: 0, z: 0, y: 0, h: 0 }, _n = { d: 0, dist: 0 };

export class RouteDriver {
  constructor(system) {
    this.sys = system;
    this.timer = 0;
  }

  update(dt, focus, player) {
    const sys = this.sys, slots = sys.slots;
    this.player = player;
    let cars = 0, trucks = 0;
    for (const car of slots) {
      if (!car.active) continue;
      const dx = car.state.x - focus.x, dz = car.state.z - focus.z, d2 = dx * dx + dz * dz;
      if (!(d2 <= 700 * 700) || !Number.isFinite(car.speed) || car.finished) { this.#release(car); continue; }
      car.truck ? trucks++ : cars++;
      car.distance2 = d2;
      const tier = d2 < 180 ** 2 ? 0 : d2 < 420 ** 2 ? 1 : 2;
      car.aiTimer += dt;
      if (car.aiTimer >= car.aiInterval[tier]) {
        const aiDt = car.aiTimer;
        car.aiTimer = 0;
        this.#think(car, aiDt, focus);
      }
      this.#move(car, dt);
    }
    this.timer += dt;
    if (this.timer < SPAWN_EVERY) return;
    this.timer = 0;
    const wantCar = cars < 7, wantTruck = trucks < 1 && slots.some(s => s.truck);
    if (wantCar || wantTruck) this.#spawn(focus, wantCar, wantTruck);
  }

  #release(car) {
    this.sys.release(car);
    car.route = null, car.finished = false;
  }

  // ------------------------------------------------------------------ nascimento
  #spawn(focus, wantCar, wantTruck) {
    const routes = this.sys.routes, near = [];
    let total = 0;
    for (const r of routes) {
      if ((r.truck && !wantTruck) || (!r.truck && !wantCar)) continue;
      r.nearest(focus.x, focus.z, _n);
      if (_n.dist > r.spawn[1] + 120) continue;
      near.push({ r, d: _n.d });
      total += r.weight;
    }
    if (!near.length) return false;
    for (let attempt = 0; attempt < 10; attempt++) {
      let pick = Math.random() * total, c = near[0];
      for (const e of near) if ((pick -= e.r.weight) <= 0) { c = e; break; }
      const r = c.r, [lo, hi] = r.spawn;
      const rp = clamp(c.d + (Math.random() * 2 - 1) * (hi + 80), 0, r.L - 40);
      r.sample(rp, _p);
      const dx = _p.x - focus.x, dz = _p.z - focus.z, dist = Math.hypot(dx, dz);
      if (dist < lo || dist > hi) continue;
      // no meio do trajeto de uma vaga (entre o ponto de parada e a volta da ré) não nasce ninguém
      if (r.dwells.some(w => w.back != null && rp > w.back - 1 && rp < w.exit + 0.5)) continue;
      const car = this.sys.slots.find(s => !s.active && !!s.truck === r.truck);
      if (!car || !this.#sectorFree(_p.x, _p.z, focus, car)) continue;
      this.#start(car, r, rp);
      return true;
    }
    return false;
  }

  #sectorFree(x, z, focus, car) {
    const ang = Math.atan2(x - focus.x, z - focus.z);
    for (const o of this.sys.slots) {
      if (o === car || !o.active) continue;
      const dx = o.state.x - x, dz = o.state.z - z;
      if (dx * dx + dz * dz < 26 ** 2) return false;
      if (Math.abs(WRAP(ang - Math.atan2(o.state.x - focus.x, o.state.z - focus.z))) < 0.12 && dx * dx + dz * dz < 80 ** 2) return false;
    }
    return true;
  }

  #start(car, r, rp) {
    car.route = r, car.rp = rp, car.mode = 'drive', car.wait = 0, car.finished = false;
    car.dwellIdx = r.dwells.findIndex(w => w.at >= rp - 0.01);
    if (car.dwellIdx < 0) car.dwellIdx = r.dwells.length;
    car.blockAt = Infinity, car.stuck = 0;
    const lane = r.kind === 'lane';
    car.cruiseSpeed = r.truck ? 16 + Math.random() * 4 : lane ? 21 + Math.random() * 7 : 11 + Math.random() * 4;
    car.speed = lane ? Math.min(car.cruiseSpeed * 0.9, r.limitAhead(rp, 10)) : Math.min(car.cruiseSpeed, r.limitAhead(rp, 10)) * 0.6;
    car.targetSpeed = car.speed;
    car.acceleration = r.truck ? 0.9 + Math.random() * 0.4 : 1.4 + Math.random() * 0.9;
    car.safeDistance = SAFE_MIN + Math.random() * 3 + (r.truck ? 3 : 0);
    car.reaction = 0.7 + Math.random() * 0.35;
    car.aiTimer = 0, car.wheelSpin = 0;
    car.impact.x = car.impact.z = car.impact.vx = car.impact.vz = car.impact.heading = car.impact.yawRate = 0;
    car.state.r = 0;
    car.active = true, car.root.visible = true;
    r.sample(rp, _p);
    car.state.h = _p.h;
    this.#place(car, rp, 0);
  }

  // ------------------------------------------------------------------ decisões
  #think(car, dt, focus) {
    const r = car.route;
    if (!r) return;
    const d = car.rp, speed = car.speed;
    const brake = speed * speed / (2 * BRAKING);
    let target = car.cruiseSpeed;
    // limite do trecho (e dos próximos metros, para frear a tempo) e curvatura
    target = Math.min(target, r.limitAhead(d, brake + 8));
    const look = clamp(speed * 0.9, 5, 14);
    r.sample(d, _p), r.sample(d + look, _q);
    const curv = Math.abs(WRAP(_q.h - _p.h)) / look;
    if (curv > 0.01) target = Math.min(target, Math.sqrt(2.4 / curv));

    // paradas: bomba e vaga
    if (car.mode === 'wait') {
      target = 0;
      car.wait -= dt;
      if (car.wait <= 0) {
        const w = r.dwells[car.dwellIdx];
        if (w.back != null) car.mode = 'reverse';
        else car.mode = 'drive', car.dwellIdx++;
      }
    } else if (car.mode === 'reverse') {
      target = 2.4;
    } else {
      const w = r.dwells[car.dwellIdx];
      if (w) {
        const dist = w.at - d;
        if (dist <= 0.45 && speed < 0.7) {
          car.mode = 'wait', car.wait = w.wait[0] + Math.random() * (w.wait[1] - w.wait[0]), target = 0;
        } else target = Math.min(target, dist < 3 ? Math.max(0.9, dist * 0.8) : Math.sqrt(2 * BRAKING * Math.max(0, dist - 0.3)));
      }
      // dê a preferência (rotatória)
      car.blockAt = Infinity;
      for (const y of r.yields) {
        const dist = y.at - d;
        if (dist < -0.5 || dist > brake + 40) continue;
        if (this.#ringBusy(y, car)) {
          car.blockAt = y.at - 0.5;
          target = Math.min(target, Math.sqrt(2 * BRAKING * Math.max(0, dist - 1.2)));
        }
        break;
      }
      // convergência: na faixa de aceleração (ou na alça que desce para o túnel) espera uma brecha antes de mudar de faixa
      for (const m of r.merges) {
        const dist = m.at - d;
        if (dist < -0.5 || dist > brake + 50) continue;
        if (this.#laneBusy(m, car)) {
          car.blockAt = Math.min(car.blockAt, m.at - 0.5);
          target = Math.min(target, Math.sqrt(2 * BRAKING * Math.max(0, dist - 1.2)));
        }
        break;
      }
    }
    target = Math.min(target, this.#leadSpeed(car));
    car.targetSpeed = Math.max(0, target);

    // sem chance de ficar parado para sempre perto de ninguém: preso há muito tempo e longe da câmera, sai
    car.stuck = speed < 0.3 && car.mode === 'drive' ? car.stuck + dt : 0;
    if (car.stuck > 45 && car.distance2 > 40 * 40) car.finished = true;
  }

  /** Alguém circulando na rotatória que vai passar pela entrada (a montante do ponto de entrada)? */
  #ringBusy(y, self) {
    const r2 = y.r * y.r;
    const check = (x, z, h) => {
      const dx = x - y.x, dz = z - y.z;
      if (dx * dx + dz * dz > r2) return false;
      const delta = WRAP((y.theta(x, z) - y.entry) * y.dir);
      return delta > -2.3 && delta < 0.25;
    };
    for (const o of this.sys.slots) {
      if (o === self || !o.active || o.mode === 'wait') continue;
      if (check(o.state.x, o.state.z, o.state.h)) return true;
    }
    const p = this.player;
    return !!(p && Number.isFinite(p.x) && check(p.x, p.z, p.h));
  }

  /**
   * Alguém na faixa de destino perto do ponto de entrada? (m: { x, z, h, y, win: [atrás, lateral, à frente] }): quem vem
   * atrás conta de mais longe quanto mais rápido estiver (2,4 s), para não fechar ninguém.
   */
  #laneBusy(m, self) {
    const fx = Math.sin(m.h), fz = Math.cos(m.h), [back, lat, ahead] = m.win;
    const check = (x, z, h, y, v) => {
      if (Math.abs((y ?? 0) - m.y) > 2.5 || Math.cos(h - m.h) < 0.5) return false;
      const dx = x - m.x, dz = z - m.z, u = dx * fx + dz * fz, w = Math.abs(dx * fz - dz * fx);
      return w < lat && u < ahead && u > -(back + 2.4 * v);
    };
    for (const o of this.sys.slots) {
      if (o === self || !o.active || o.mode === 'wait') continue;
      if (check(o.state.x, o.state.z, o.state.h, o.y, o.speed)) return true;
    }
    const p = this.player;
    return !!(p && Number.isFinite(p.x) && check(p.x, p.z, p.h, p.groundY ?? p.y ?? 0, Math.hypot(p.vx || 0, p.vz || 0)));
  }

  /** Velocidade máxima para não bater em quem está na frente (outros carros e o jogador). */
  #leadSpeed(car) {
    const { x, z, h } = car.state, dir = car.mode === 'reverse' ? -1 : 1, fx = Math.sin(h) * dir, fz = Math.cos(h) * dir;
    const level = car.y ?? 0;
    const reachBase = car.safeDistance + car.speed * car.reaction + car.speed * car.speed / (2 * BRAKING);
    let target = Infinity;
    for (const other of this.sys.slots) {
      if (other === car || !other.active) continue;
      const dx = other.state.x - x, dz = other.state.z - z;
      const ahead = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
      if (ahead <= 0 || ahead > reachBase + other.halfSize[1] + 2 || lateral > car.halfSize[0] + other.halfSize[0] + 0.4) continue;
      if (Math.abs((other.y ?? 0) - level) > 2.5) continue;                    // por baixo ou por cima (viaduto)
      if (Math.cos(other.state.h - h) * dir < 0.35 && other.mode !== 'reverse') continue;
      const gap = ahead - car.halfSize[1] - other.halfSize[1];
      const free = Math.max(0, gap - car.safeDistance * 0.7);
      const os = other.mode === 'reverse' ? 0 : other.speed;
      target = Math.min(target, Math.sqrt(os * os + 2 * BRAKING * free), Math.max(0, os + (gap - car.safeDistance - car.speed * car.reaction) * 0.75));
    }
    const p = this.player;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs((p.groundY ?? p.y ?? 0) - level) < 2.8) {
      const dx = p.x - x, dz = p.z - z, ahead = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
      if (ahead > 0 && ahead < reachBase + car.halfSize[1] + 3 && lateral < car.halfSize[0] + 1.2) {
        target = Math.min(target, Math.sqrt(2 * BRAKING * Math.max(0, ahead - car.halfSize[1] - 2.4 - 1.5)));
      }
    }
    return target;
  }

  // ------------------------------------------------------------------ movimento
  #move(car, dt) {
    const r = car.route;
    if (!r) return;
    const rate = car.targetSpeed < car.speed ? BRAKING : car.acceleration;
    car.speed += clamp(car.targetSpeed - car.speed, -rate * dt, rate * dt);
    const reversing = car.mode === 'reverse', dir = reversing ? -1 : 1;
    car.rp += car.speed * dt * dir;
    const w = r.dwells[car.dwellIdx];
    if (reversing) {
      if (car.rp <= w.back) {          // voltou à pista: o trajeto de saída recomeça aqui
        car.rp = w.exit, car.mode = 'drive', car.dwellIdx++, car.speed = 0;
      }
    } else {
      if (car.mode === 'drive' && w && car.rp > w.at) car.rp = w.at, car.speed = Math.min(car.speed, 0.5);
      if (car.blockAt < Infinity && car.rp > car.blockAt) car.rp = car.blockAt, car.speed = 0;
      if (car.rp >= r.L - 1) car.finished = true;
    }
    this.#place(car, car.rp, dt);
    const st = car.state, sp = car.speed * dir;
    st.vx = Math.sin(st.h) * sp + car.impact.vx;
    st.vz = Math.cos(st.h) * sp + car.impact.vz;
    st.vf = st.vx * Math.sin(st.h) + st.vz * Math.cos(st.h);
    st.r = car.impact.yawRate;
    car.wheelSpin += sp * dt / (car.truck ? 0.52 : 0.32);
    for (const wheel of car.wheels) wheel.rotation.x = car.wheelSpin;
    r.sample(car.rp + 6, _q);
    const steer = clamp(WRAP(_q.h - st.h) * dir, -0.5, 0.5);
    for (let i = 0; i < Math.min(2, car.wheels.length); i++) car.wheels[i].rotation.y = -steer;
  }

  #place(car, rp, dt) {
    const r = car.route, im = car.impact;
    r.sample(rp, _p);
    if (dt > 0) {
      this.sys.damp(im, 'x', 'vx', dt), this.sys.damp(im, 'z', 'vz', dt), this.sys.damp(im, 'heading', 'yawRate', dt);
    }
    const st = car.state;
    st.x = _p.x + im.x, st.z = _p.z + im.z, st.h = _p.h + im.heading;
    car.y = _p.y;
    st.groundY = _p.y;
    car.root.position.set(st.x, _p.y, st.z);
    car.root.rotation.y = st.h;
  }
}
