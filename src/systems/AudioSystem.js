/**
 * Sons sintetizados com Web Audio (sem arquivos): motor, pneus cantando, motor de arranque, relé do pisca,
 * turbo (assobio e pressão subindo com o boost, válvula de alívio ao tirar o pé) e nitro (chiado do gás e o
 * "tranco" ao entrar). Os do nitro e do alívio dos outros jogadores chegam mais baixos, pela distância.
 * O contexto só é criado no primeiro clique em "Jogar" (exigência dos navegadores).
 */
export class AudioSystem {
  constructor(volume = 0.7) {
    this.volume = volume;
    this.ctx = null;
  }

  init() {
    if (this.ctx) return this.resume();       // segunda partida: o contexto ficou suspenso ao sair da primeira
    try {
      const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
      ctx.resume?.();
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);

      // motor: dente de serra + quadrada, filtradas
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOscA = ctx.createOscillator();
      this.engineOscA.type = 'sawtooth';
      this.engineOscB = ctx.createOscillator();
      this.engineOscB.type = 'square';
      this.engineOscA.connect(filter);
      this.engineOscB.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOscA.start();
      this.engineOscB.start();

      // pneus: ruído em loop numa faixa de frequência
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1800;
      band.Q.value = 2;
      this.tireGain = ctx.createGain();
      this.tireGain.gain.value = 0;
      source.connect(band);
      band.connect(this.tireGain);
      this.tireGain.connect(this.master);
      source.start();
      this.noiseBuffer = noise;

      // turbo: assobio (senoide aguda que sobe com a rotação da turbina) + ar passando (ruído agudo)
      this.turboOsc = ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 2000;
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc.connect(this.turboGain);
      this.turboGain.connect(this.master);
      this.turboOsc.start();
      const air = this.#loop(ctx, 'bandpass', 4200, 1.2);
      this.turboAirGain = air.gain;
      this.turboAirBand = air.band;

      // nitro: chiado do gás (ruído agudo); o seu e o dos outros (mais baixo, pela distância)
      this.nitroGain = this.#loop(ctx, 'highpass', 2600, 0.7).gain;
      this.remoteNitroGain = this.#loop(ctx, 'highpass', 2200, 0.7).gain;

      // ultra propulsores (caminhão): ronco grave do jato (ruído filtrado que abre com o empuxo) + chiado da turbina
      const roar = this.#loop(ctx, 'lowpass', 300, 0.9);
      this.jetRoarGain = roar.gain;
      this.jetRoarBand = roar.band;
      this.jetHissGain = this.#loop(ctx, 'bandpass', 2400, 0.8).gain;
    } catch {
      this.ctx = null;
    }
  }

  /** Ruído em loop por um filtro, com volume próprio (começa mudo). */
  #loop(ctx, type, frequency, q) {
    const source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    source.loopStart = Math.random() * 0.5;     // fontes diferentes começam em pontos diferentes do ruído
    band.type = type;
    band.frequency.value = frequency;
    band.Q.value = q;
    gain.gain.value = 0;
    source.connect(band);
    band.connect(gain);
    gain.connect(this.master);
    source.start(0, source.loopStart);
    return { gain, band };
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  suspend() {
    this.ctx?.suspend?.();
  }

  resume() {
    this.ctx?.resume?.();
  }

  /** Atualizado a cada quadro com o estado do carro. */
  update({ engineLevel, throttle, engineOn, skid, sound, boost = 0, nitro = 0, remoteNitro = 0, jet = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, f = sound.baseFrequency + engineLevel * sound.frequencyRange;
    const engine = engineOn ? 0.05 + throttle * 0.06 : 0, tire = Math.min(skid / 6, 1) * 0.06;
    // reagenda só quando o alvo muda de forma audível (antes: 4 eventos de automação por quadro)
    const last = this.lastTargets || (this.lastTargets = { f: -1, engine: -1, tire: -1, tf: -1, tg: -1, air: -1, n: -1, rn: -1, jet: -1 });
    const j = Math.min(1, jet);
    if (Math.abs(j - last.jet) > 0.01) {
      this.jetRoarGain.gain.setTargetAtTime(j * 0.2, t, 0.08);
      this.jetRoarBand.frequency.setTargetAtTime(260 + j * 700, t, 0.12);
      this.jetHissGain.gain.setTargetAtTime(j * j * 0.035, t, 0.1);
      last.jet = j;
    }
    // turbo: o assobio sobe com a pressão (rotação da turbina) e com o giro; o ar passando cresce com a carga
    const b = engineOn ? Math.max(0, boost) : 0;
    const tf = Math.round(1600 + b * 5200 + engineLevel * 900), tg = b * b * (0.008 + 0.014 * throttle), airLevel = b * 0.035 * (0.4 + 0.6 * throttle);
    if (Math.abs(tf - last.tf) > 20) this.turboOsc.frequency.setTargetAtTime(tf, t, 0.08), last.tf = tf;
    if (Math.abs(tg - last.tg) > 2e-4) this.turboGain.gain.setTargetAtTime(tg, t, 0.06), last.tg = tg;
    if (Math.abs(airLevel - last.air) > 3e-4) {
      this.turboAirGain.gain.setTargetAtTime(airLevel, t, 0.06);
      this.turboAirBand.frequency.setTargetAtTime(3000 + b * 3000, t, 0.1);
      last.air = airLevel;
    }
    const n = Math.min(1, nitro) * 0.075, rn = Math.min(1, remoteNitro) * 0.05;
    if (Math.abs(n - last.n) > 2e-4) this.nitroGain.gain.setTargetAtTime(n, t, n > last.n ? 0.05 : 0.04), last.n = n;
    if (Math.abs(rn - last.rn) > 2e-4) this.remoteNitroGain.gain.setTargetAtTime(rn, t, 0.06), last.rn = rn;
    if (Math.abs(f - last.f) > 0.05) {
      this.engineOscA.frequency.setTargetAtTime(f, t, 0.05);
      this.engineOscB.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      last.f = f;
    }
    if (Math.abs(engine - last.engine) > 1e-4) this.engineGain.gain.setTargetAtTime(engine, t, 0.08), last.engine = engine;
    if (Math.abs(tire - last.tire) > 1e-4) this.tireGain.gain.setTargetAtTime(tire, t, 0.05), last.tire = tire;
  }

  /**
   * Válvula de alívio do turbo (blow-off) ao tirar o pé com pressão: um "psssh" de ar que cai de tom.
   * bar: pressão no momento (mais pressão, mais alto e mais longo); volume: 1 o seu, menos para os outros.
   */
  playBlowOff(bar, volume = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || volume < 0.02) return;
    const t0 = ctx.currentTime, dur = 0.22 + Math.min(1.5, bar) * 0.25, level = Math.min(1, 0.35 + bar * 0.5) * 0.16 * volume;
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = this.noiseBuffer;
    band.type = 'bandpass';
    band.Q.value = 1.6;
    band.frequency.setValueAtTime(5200, t0);
    band.frequency.exponentialRampToValueAtTime(1400, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(level, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(band), band.connect(gain), gain.connect(this.master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  /** Entrada do nitro: um tranco grave curto (o chiado contínuo vem de update). */
  playNitroStart(volume = 1) {
    const ctx = this.ctx;
    if (!ctx || volume < 0.02) return;
    const t0 = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(95, t0);
    osc.frequency.exponentialRampToValueAtTime(48, t0 + 0.25);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(0.14 * volume, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3);
    osc.connect(gain), gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + 0.32);
  }

  /** Relé do pisca (clique curto). */
  /** Porta ou capô: trinco (abrindo) ou batida abafada quando termina de fechar. */
  playOpening(kind, opening) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + (opening ? 0 : kind === 'hood' ? 1.35 : 0.75), osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = opening ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(opening ? 420 : kind === 'hood' ? 120 : 95, t0);
    osc.frequency.exponentialRampToValueAtTime(opening ? 180 : 45, t0 + (opening ? 0.04 : 0.12));
    gain.gain.setValueAtTime(opening ? 0.05 : 0.35, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + (opening ? 0.06 : 0.18));
    osc.connect(gain);
    gain.connect(this.master || ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.2);
  }

  playBlink(on) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = on ? 1500 : 1100;
    gain.gain.value = 0.03;
    osc.connect(gain);
    gain.connect(this.master || this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.025);
  }

  /**
   * Sons do centro logístico (transporte de cargas): 'thud' (peça pousando na carreta: pancada grave + chacoalho metálico),
   * 'alarm' (bipe do pórtico ao começar), 'bell' (entrega concluída: dois sinos) e 'motor' (zumbido curto do pórtico).
   */
  playFreight(kind, volume = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime, out = ctx.createGain();
    out.gain.value = volume;
    out.connect(this.master || ctx.destination);
    const tone = (type, f0, f1, t, dur, gain) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0 + t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + t + dur);
      g.gain.setValueAtTime(0, t0 + t);
      g.gain.linearRampToValueAtTime(gain, t0 + t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + dur);
      o.connect(g), g.connect(out);
      o.start(t0 + t), o.stop(t0 + t + dur + 0.05);
    };
    if (kind === 'thud') {
      tone('sine', 120, 45, 0, 0.22, 0.7);
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.18), ctx.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.03));
      const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = buf, band.type = 'bandpass', band.frequency.value = 900, band.Q.value = 1.2, g.gain.value = 0.5;
      src.connect(band), band.connect(g), g.connect(out);
      src.start(t0);
    } else if (kind === 'alarm') {
      for (let i = 0; i < 3; i++) tone('square', 880, 880, i * 0.22, 0.12, 0.12);
    } else if (kind === 'bell') {
      tone('sine', 988, 988, 0, 0.7, 0.28), tone('sine', 1319, 1319, 0.16, 0.9, 0.26);
    } else if (kind === 'motor') {
      tone('sawtooth', 70, 90, 0, 0.5, 0.06);
    }
  }

  /** Motor de arranque: zumbido elétrico + compressões do motor girando + ruído mecânico (~0,95 s). */
  playStarter() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime, dur = 0.95, out = ctx.createGain();
    out.gain.value = 1;
    out.connect(this.master || ctx.destination);

    const osc = ctx.createOscillator(), low = ctx.createBiquadFilter(), oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, t0);
    osc.frequency.linearRampToValueAtTime(140, t0 + dur);
    low.type = 'lowpass';
    low.frequency.value = 1400;
    oscGain.gain.setValueAtTime(0, t0);
    oscGain.gain.linearRampToValueAtTime(0.2, t0 + 0.05);
    oscGain.gain.setValueAtTime(0.2, t0 + dur - 0.12);
    oscGain.gain.linearRampToValueAtTime(0, t0 + dur);
    const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    lfo.type = 'square';
    lfo.frequency.value = 10.5;
    lfoGain.gain.value = 0.09;
    lfo.connect(lfoGain);
    lfoGain.connect(oscGain.gain);
    osc.connect(low);
    low.connect(oscGain);
    oscGain.connect(out);

    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate), ch = buffer.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(), band = ctx.createBiquadFilter(), noiseGain = ctx.createGain();
    noise.buffer = buffer;
    band.type = 'bandpass';
    band.frequency.value = 1500;
    band.Q.value = 1.1;
    noiseGain.gain.setValueAtTime(0.12, t0);
    noiseGain.gain.linearRampToValueAtTime(0, t0 + dur);
    lfoGain.connect(noiseGain.gain);
    noise.connect(band);
    band.connect(noiseGain);
    noiseGain.connect(out);

    const end = t0 + dur + 0.05;
    osc.start(t0), lfo.start(t0), noise.start(t0);
    osc.stop(end), lfo.stop(end), noise.stop(end);
    osc.onended = () => out.disconnect();   // libera o grafo do som ao terminar
  }

  dispose() {
    this.ctx?.close();
    this.ctx = null;
  }
}
