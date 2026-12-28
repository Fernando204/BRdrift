/**
 * Som dos aviões, sintetizado como o dos carros: hélice (batida das pás sobre o motor) ou turbina (assobio e jato), vento e
 * os avisos da cabine. Uma voz só existe enquanto o avião está sendo ouvido: os nós de áudio são criados e soltos com ela.
 */
export class AircraftVoice {
  constructor(audio, config, { cabin = false } = {}) {
    this.audio = audio;
    this.sound = config.sound;
    this.nodes = [];
    const ctx = this.ctx = audio.ctx;
    if (!ctx) return;
    this.out = this.#gain(0, audio.master);
    if (this.sound.kind === 'prop') {
      const low = this.#filter('lowpass', 520 * this.sound.tone, 0.8, this.out);
      this.engine = this.#gain(0.5, low);
      this.beat = this.#osc('sawtooth', this.sound.base, this.engine);
      this.body = this.#osc('square', this.sound.base / 2, this.#gain(0.35, low));
      this.air = this.#noise('bandpass', 420, 0.7, 0.35);
      this.low = low;
    } else {
      this.whine = this.#gain(0.05, this.out);
      this.tone = this.#osc('sine', 1400, this.whine);
      this.tone2 = this.#osc('triangle', 2150, this.#gain(0.35, this.whine));
      this.air = this.#noise('lowpass', 500, 0.6, 0.9);
      this.hiss = this.#noise('bandpass', 2600, 0.8, 0.12);
    }
    if (cabin) {
      this.wind = this.#noise('bandpass', 700, 0.5, 0, audio.master);
      const horn = this.horn = this.#gain(0, audio.master);
      this.#osc('square', 760, horn);
    }
  }

  #gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v, g.connect(to), this.nodes.push(g); return g; }
  #filter(type, f, q, to) { const n = this.ctx.createBiquadFilter(); n.type = type, n.frequency.value = f, n.Q.value = q, n.connect(to), this.nodes.push(n); return n; }
  #osc(type, f, to) { const o = this.ctx.createOscillator(); o.type = type, o.frequency.value = f, o.connect(to), o.start(), this.nodes.push(o); return o; }
  #noise(type, f, q, level, to = this.out) {
    const gain = this.#gain(level, to), band = this.#filter(type, f, q, gain), s = this.ctx.createBufferSource();
    s.buffer = this.audio.noiseBuffer, s.loop = true, s.connect(band), s.start(0, Math.random() * 0.8), this.nodes.push(s);
    return { gain: gain.gain, band: band.frequency };
  }

  /** @param s { rpm 0..1, throttle 0..1, speed m/s, distance m, inside, stall } */
  update(s) {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime, far = 1 / (1 + (s.distance / 45) ** 2), S = this.sound, set = (p, v, k = 0.08) => p.setTargetAtTime(v, t, k);
    const level = s.rpm < 0.03 ? 0 : (0.045 + 0.085 * s.throttle) * S.gain * far * (s.inside ? 0.72 : 1);
    set(this.out.gain, level * (S.kind === 'jet' ? 1.25 : 1.5));
    if (S.kind === 'prop') {
      const f = S.base * (0.55 + 0.75 * s.rpm) * (1 + s.speed * 0.0012);
      set(this.beat.frequency, f), set(this.body.frequency, f / 2);
      set(this.low.frequency, (300 + 900 * s.throttle * S.tone) * (s.inside ? 0.7 : 1));
      set(this.air.gain, 0.15 + 0.5 * s.throttle);
    } else {
      set(this.tone.frequency, 700 + 1900 * s.rpm, 0.2), set(this.tone2.frequency, 1080 + 2950 * s.rpm, 0.2);
      set(this.air.band, 220 + 900 * s.throttle, 0.2), set(this.air.gain, 0.35 + 1.1 * s.throttle, 0.2);
      set(this.hiss.gain, 0.05 + 0.18 * s.throttle, 0.2);
    }
    if (this.wind) set(this.wind.gain, Math.min(0.075, (s.speed / 160) ** 1.6 * 0.075)), set(this.wind.band, 350 + s.speed * 7);
    if (this.horn) set(this.horn.gain, s.stall ? 0.028 : 0, 0.02);
  }

  /** Sons curtos: pneus tocando a pista, trem, batida. */
  once(kind, strength = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const [type, f0, f1, time, vol] = {
      touch: ['bandpass', 1500, 700, 0.35, 0.16], gear: ['bandpass', 240, 320, 1.9, 0.1], locked: ['lowpass', 180, 90, 0.18, 0.3],
      crash: ['lowpass', 900, 60, 1.6, 0.9], splash: ['bandpass', 900, 300, 1.2, 0.6],
    }[kind];
    const s = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
    s.buffer = this.audio.noiseBuffer, s.loop = true;
    band.type = type, band.frequency.setValueAtTime(f0, t), band.frequency.exponentialRampToValueAtTime(f1, t + time);
    g.gain.setValueAtTime(vol * Math.min(1, strength), t), g.gain.exponentialRampToValueAtTime(0.001, t + time);
    s.connect(band), band.connect(g), g.connect(this.audio.master), s.start(0, Math.random() * 0.5), s.stop(t + time + 0.05);
  }

  dispose() {
    for (const n of this.nodes) { try { n.stop?.(); } catch { /* já parou */ } n.disconnect(); }
    this.nodes.length = 0;
    this.ctx = null;
  }
}
