import { contactHeight, contourRadius } from './TireContact.js';

/**
 * Suspensão por roda (visual): cada roda acompanha o piso embaixo dela (meio-fio, rampa, calçada) e a
 * carroceria responde como um corpo apoiado em quatro molas: sobe (média das rodas), arfa (frente x
 * traseira) e rola (esquerda x direita), com mola e amortecedor, curso limitado (batente) e a roda
 * pendurada quando o piso some embaixo dela. Só a roda que subiu no meio-fio sobe; com as quatro em cima
 * da calçada, o carro inteiro fica mais alto.
 *
 * O pneu é tratado como um círculo: ele começa a subir antes da quina do degrau (rola por cima dela), então
 * a subida leva um tempo que depende da velocidade. O amortecedor age sobre a velocidade RELATIVA entre a
 * carroceria e o piso: numa ladeira não há atraso nenhum, mas um degrau vencido rápido dá um tranco
 * proporcional à altura do degrau e à velocidade.
 *
 * A inclinação da dinâmica (aceleração/frenagem e curva, estado.pitch/roll) continua vindo da física e
 * se soma a esta. Funciona igual para o seu carro e para os carros remotos (cada cliente calcula a
 * suspensão dos outros pelo próprio mapa).
 */
const HEAVE = { k: 130, c: 12 };     // ~1,8 Hz, amortecimento ~0,5
const ANGLE = { k: 150, c: 13 };
const DROOP = 0.13;                  // quanto a roda pode descer abaixo da carroceria (m)
const KICK = 2.2;                    // limite da velocidade do piso repassada pelo amortecedor (m/s)

export class Suspension {
  /**
   * @param wheels    [{ lx, lz }] posição de cada roda no carro (x = esquerda, z = frente)
   * @param radius    raio do pneu (m)
   */
  constructor(wheels, radius) {
    this.wheels = wheels;
    let fz = 0, rz = 0, lx = 0, rx = 0;
    for (const w of wheels) w.lz > 0 ? (fz = Math.max(fz, w.lz)) : (rz = Math.min(rz, w.lz)), w.lx > 0 ? (lx = Math.max(lx, w.lx)) : (rx = Math.min(rx, w.lx));
    this.wheelbase = Math.max(1.5, fz - rz);
    this.track = Math.max(1, lx - rx);
    this.setRadii(wheels.map(() => radius));
    this.rel = new Float64Array(wheels.length);
    this.offset = new Float64Array(wheels.length);
    this.travel = 0.09;
    this.reset();
  }

  /** Raio do pneu de cada roda (m), na ordem de `wheels`. */
  setRadii(radii) {
    this.radii = radii.map(r => Math.max(0.22, r || 0.3));
  }

  /** Curso até o batente: carros rebaixados têm menos (pancada mais seca no meio-fio). */
  setTravel(drop) {
    this.travel = Math.max(0.035, 0.1 - drop * 0.7);
  }

  reset() {
    this.h = this.vh = this.p = this.vp = this.r = this.vr = 0;
    this.tH = this.tP = this.tR = 0;
    this.offset.fill(0);
    this.lastCenter = null;
  }

  /**
   * @param s        estado (x, z, h)
   * @param groundAt (x, z) => altura do piso
   * @param center   altura do piso no centro do carro (referência: tudo aqui é relativo a ela)
   * @param normalAt (x, z, out) => normal do meio-fio mais perto (opcional; ver contourRadius)
   */
  update(dt, s, groundAt, center, normalAt) {
    const first = this.lastCenter === null || Math.abs(center - this.lastCenter) > 1;
    if (first) this.reset();
    const dC = first ? 0 : center - this.lastCenter;
    this.h -= dC;                                   // a referência mudou (centro passou o meio-fio): a carroceria não salta
    this.lastCenter = center;
    const ch = Math.cos(s.h), sh = Math.sin(s.h);
    let front = 0, rear = 0, left = 0, right = 0, nf = 0, nr = 0, nl = 0, nrt = 0, sum = 0;
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const x = s.x + w.lx * ch + w.lz * sh, z = s.z - w.lx * sh + w.lz * ch;
      const R = contourRadius(normalAt, x, z, sh, ch, this.radii[i], this.tmp || (this.tmp = {}));
      const rel = contactHeight(groundAt, x, z, sh, ch, R) - center;
      this.rel[i] = rel;
      sum += rel;
      if (w.lz > 0) front += rel, nf++; else rear += rel, nr++;
      if (w.lx > 0) left += rel, nl++; else right += rel, nrt++;
    }
    const n = this.wheels.length || 1;
    const tH = sum / n;
    const tP = nf && nr ? Math.atan2(rear / nr - front / nf, this.wheelbase) : 0;
    const tR = nl && nrt ? Math.atan2(left / nl - right / nrt, this.track) : 0;
    // velocidade do piso (alvo) que o amortecedor repassa à carroceria: zero numa ladeira constante
    // (no referencial do centro), um tranco quando uma roda vence um degrau
    const inv = dt > 1e-4 && !first ? 1 / dt : 0, clamp = (v, m) => Math.max(-m, Math.min(m, v));
    const dH = clamp((tH - this.tH + dC) * inv, KICK), dP = clamp((tP - this.tP) * inv, KICK / this.wheelbase * 2), dR = clamp((tR - this.tR) * inv, KICK / this.track * 2);
    this.tH = tH, this.tP = tP, this.tR = tR;
    const steps = Math.max(1, Math.ceil(dt / 0.01)), st = dt / steps;
    for (let k = 0; k < steps; k++) {
      this.vh += (HEAVE.k * (tH - this.h) + HEAVE.c * (dH - this.vh)) * st, this.h += this.vh * st;
      this.vp += (ANGLE.k * (tP - this.p) + ANGLE.c * (dP - this.vp)) * st, this.p += this.vp * st;
      this.vr += (ANGLE.k * (tR - this.r) + ANGLE.c * (dR - this.vr)) * st, this.r += this.vr * st;
    }
    // batente: a carroceria não fica mais longe do piso do que o curso permite (pancada seca)
    const T = this.travel, aT = T / (this.wheelbase / 2), rT = T / (this.track / 2);
    if (this.h < tH - T) this.h = tH - T, this.vh = Math.max(this.vh, dH);
    if (this.h > tH + T * 1.4) this.h = tH + T * 1.4, this.vh = Math.min(this.vh, dH);
    if (Math.abs(this.p - tP) > aT) this.p = tP + Math.sign(this.p - tP) * aT, this.vp = dP;
    if (Math.abs(this.r - tR) > rT) this.r = tR + Math.sign(this.r - tR) * rT, this.vr = dR;
    // cada roda no próprio piso: pendura até DROOP, mas nunca é empurrada para dentro do chão (no batente, é a
    // carroceria que chega mais perto da roda)
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i], body = this.h - this.p * w.lz + this.r * w.lx;
      this.offset[i] = Math.max(body - DROOP, this.rel[i]);
    }
  }
}
