/**
 * Som da porta do hangar, sintetizado: motor de tração, rodízios no trilho, as emendas batendo e o encosto no fim do curso.
 * Os nós de áudio só existem enquanto a porta anda.
 */
const HEAR = 90;                                   // m

export class DoorSound {
  update(audio, moving, open, distance, target) {
    const ctx = audio?.ctx;
    if (!ctx || ctx.state !== 'running') return void (this.nodes && this.dispose());
    const far = distance > HEAR ? 0 : 1 / (1 + (distance / 14) ** 2);
    if (moving && !this.nodes && far) this.#start(ctx, audio, far);
    if (!this.nodes) return;
    if (!moving) return void this.#stop(ctx, audio, far);
    const t = ctx.currentTime, speed = Math.max(0.12, 4 * open * (1 - open));           // devagar no começo e no fim
    this.out.gain.setTargetAtTime(far * 0.5, t, 0.08);
    this.motor.frequency.setTargetAtTime(46 + 34 * speed, t, 0.12), this.whine.frequency.setTargetAtTime(210 + 260 * speed, t, 0.12);
    this.rumble.gain.setTargetAtTime(0.1 + 0.32 * speed, t, 0.1);
    // cada folha que é puxada pela seguinte dá um tranco
    const leaf = Math.floor(open * 5);
    if (this.leaf !== undefined && leaf !== this.leaf && leaf < 5) this.#clank(ctx, audio, far * 0.28, 210 + 40 * leaf);
    this.leaf = leaf, this.target = target;
  }

  #start(ctx, audio, far) {
    const N = this.nodes = [], gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v, g.connect(to), N.push(g); return g; };
    const osc = (type, f, to) => { const o = ctx.createOscillator(); o.type = type, o.frequency.value = f, o.connect(to), o.start(), N.push(o); return o; };
    this.out = gain(0, audio.master);
    const low = ctx.createBiquadFilter(); low.type = 'lowpass', low.frequency.value = 420, low.connect(this.out), N.push(low);
    this.motor = osc('sawtooth', 46, gain(0.16, low)), this.whine = osc('triangle', 210, gain(0.035, this.out));
    const band = ctx.createBiquadFilter(), s = ctx.createBufferSource(), rumble = gain(0.1, this.out);
    band.type = 'bandpass', band.frequency.value = 170, band.Q.value = 0.6, band.connect(rumble), N.push(band);
    s.buffer = audio.noiseBuffer, s.loop = true, s.playbackRate.value = 0.55, s.connect(band), s.start(0, Math.random() * 0.5), N.push(s);
    this.rumble = rumble, this.leaf = undefined;
    this.#clank(ctx, audio, far * 0.2, 320);
  }

  #clank(ctx, audio, level, f) {
    const t = ctx.currentTime, g = ctx.createGain(), s = ctx.createBufferSource(), b = ctx.createBiquadFilter();
    s.buffer = audio.noiseBuffer, b.type = 'bandpass', b.frequency.value = f * 2.4, b.Q.value = 5;
    g.gain.setValueAtTime(level, t), g.gain.exponentialRampToValueAtTime(0.0005, t + 0.42);
    s.connect(b), b.connect(g), g.connect(audio.master), s.start(t, Math.random() * 0.4, 0.45);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(f, t), o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.3), og.gain.setValueAtTime(level * 0.5, t), og.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
    o.connect(og), og.connect(audio.master), o.start(t), o.stop(t + 0.4);
    s.onended = () => (g.disconnect(), b.disconnect()), o.onended = () => og.disconnect();
  }

  #stop(ctx, audio, far) {
    this.#clank(ctx, audio, far * 0.5, this.target ? 95 : 80);
    const N = this.nodes, t = ctx.currentTime;
    this.out.gain.cancelScheduledValues(t), this.out.gain.setTargetAtTime(0, t, 0.06);
    this.nodes = null;
    setTimeout(() => release(N), 400);
  }

  dispose() { if (this.nodes) release(this.nodes), this.nodes = null; }
}

function release(nodes) { for (const n of nodes) { try { n.stop?.(); } catch { /* já parou */ } n.disconnect(); } }
