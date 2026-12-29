import { gearbox, type CarSpec } from "@apex/shared";

/** Everything you hear is synthesised here; there are no audio files. */
interface Voice {
  osc: OscillatorNode;
  sub: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

const hz = (rpm: number) => 62 + rpm * 268;

class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engine!: { oscs: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode };
  private wind!: GainNode;
  private skid!: { gain: GainNode; filter: BiquadFilterNode };
  private nitro!: { gain: GainNode; filter: BiquadFilterNode };
  private sea!: GainNode;
  private remotes: Voice[] = [];
  private noise!: AudioBuffer;
  private muted = false;
  private lastGear = 0;
  private shiftUntil = 0;

  /** Browsers only allow sound after a gesture, so this is called from one. */
  unlock() {
    if (!this.ctx) this.build();
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  private build() {
    const C = window.AudioContext;
    if (!C) return;
    const ctx = (this.ctx = new C({ latencyHint: "interactive" }));
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Engine: stacked detuned saws through soft clipping, opened up by revs
    const shaper = ctx.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 3.2));
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const oscs = ([["sawtooth", 0.42], ["sawtooth", 0.3], ["square", 0.22], ["triangle", 0.35]] as const).map(([type, g]) => {
      const o = ctx.createOscillator();
      o.type = type;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(shaper);
      o.start();
      return o;
    });
    shaper.connect(filter).connect(gain).connect(this.master);
    this.engine = { oscs, filter, gain };

    const noiseVoice = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start(0, Math.random());
      return { gain: g, filter: f };
    };
    this.wind = noiseVoice("lowpass", 900, 0.4).gain;
    this.skid = noiseVoice("bandpass", 1150, 5);
    this.nitro = noiseVoice("bandpass", 2400, 0.7);
    const sea = noiseVoice("lowpass", 420, 0.3);
    this.sea = sea.gain;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lg = ctx.createGain();
    lg.gain.value = 190;
    lfo.connect(lg).connect(sea.filter.frequency);
    lfo.start();

    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      const sub = ctx.createOscillator();
      sub.type = "square";
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.value = 0;
      const pan = ctx.createStereoPanner();
      osc.connect(f);
      sub.connect(f);
      f.connect(g).connect(pan).connect(this.master);
      osc.start();
      sub.start();
      this.remotes.push({ osc, sub, filter: f, gain: g, pan });
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.04);
  }

  /** Called every frame. spec = null when no car is running. */
  frame(spec: CarSpec | null, s: { forward: number; throttle: number; slip: number; drifting: boolean; nitro: boolean; revving: boolean }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, t, k);
    to(this.sea.gain, spec ? 0.035 : 0.13, 0.6);
    if (!spec) {
      for (const g of [this.engine.gain, this.wind, this.skid.gain, this.nitro.gain, ...this.remotes.map((r) => r.gain)]) to(g.gain, 0, 0.08);
      return;
    }
    const g = gearbox(spec, s.forward);
    let rpm = g.rpm;
    if (s.revving) rpm = 0.2 + 0.55 * s.throttle;
    if (g.gear !== this.lastGear) {
      if (g.gear > this.lastGear && this.lastGear > 0) this.shiftUntil = t + 0.07;
      this.lastGear = g.gear;
    }
    const cut = t < this.shiftUntil ? 0.35 : 1;
    const f = hz(rpm) * (s.nitro ? 1.05 : 1);
    const [a, b, c, d] = this.engine.oscs as [OscillatorNode, OscillatorNode, OscillatorNode, OscillatorNode];
    to(a.frequency, f, 0.03);
    to(b.frequency, f * 1.503, 0.03);
    to(c.frequency, f * 0.5, 0.03);
    to(d.frequency, f * 2.01, 0.03);
    to(this.engine.filter.frequency, 420 + rpm * rpm * 3600 + s.throttle * 1500, 0.05);
    to(this.engine.gain.gain, (0.075 + 0.1 * s.throttle + 0.05 * rpm) * cut, 0.02);
    const v = Math.min(1, Math.abs(s.forward) / 95);
    to(this.wind.gain, v * v * 0.2, 0.1);
    const slide = Math.max(0, Math.min(1, (Math.abs(s.slip) - 3) / 14)) * (Math.abs(s.forward) > 6 ? 1 : 0);
    to(this.skid.gain.gain, slide * (s.drifting ? 0.34 : 0.16), 0.05);
    to(this.skid.filter.frequency, 900 + slide * 500 + v * 250, 0.08);
    to(this.nitro.gain.gain, s.nitro ? 0.2 : 0, s.nitro ? 0.05 : 0.16);
    to(this.nitro.filter.frequency, s.nitro ? 3200 : 900, 0.3);
  }

  remote(i: number, spec: CarSpec | null, forward: number, dist: number, pan: number, closing: number) {
    const r = this.remotes[i];
    if (!this.ctx || !r) return;
    const t = this.ctx.currentTime;
    if (!spec) return void r.gain.gain.setTargetAtTime(0, t, 0.1);
    const doppler = 343 / (343 - Math.max(-120, Math.min(120, closing)));
    const f = hz(gearbox(spec, forward).rpm) * doppler;
    r.osc.frequency.setTargetAtTime(f, t, 0.04);
    r.sub.frequency.setTargetAtTime(f / 2, t, 0.04);
    r.filter.frequency.setTargetAtTime(Math.max(300, 2600 - dist * 18), t, 0.05);
    r.gain.gain.setTargetAtTime(0.1 / (1 + (dist / 9) ** 1.6), t, 0.05);
    r.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), t, 0.05);
  }

  private tone(freq: number, len: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  beep(go = false) {
    this.tone(go ? 988 : 494, go ? 0.75 : 0.2, "square", go ? 0.16 : 0.12);
    if (go) this.tone(1976, 0.5, "triangle", 0.1);
  }
  /** Air punched aside by a car going past. side: -1 left, 1 right */
  whoosh(side: number, power: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(1500, t);
    f.frequency.exponentialRampToValueAtTime(320, t + 0.38);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * power, t + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    const p = this.ctx.createStereoPanner();
    p.pan.value = side * 0.8;
    n.connect(f).connect(g).connect(p).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.45);
  }
  chime(good: boolean) {
    (good ? [784, 988, 1319] : [587, 659]).forEach((f, i) => this.tone(f, 0.32, "triangle", 0.2, i * 0.085));
  }
  click() {
    this.tone(620, 0.05, "triangle", 0.1);
  }
  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, i === 5 ? 0.9 : 0.2, "sawtooth", 0.09, i * 0.13));
  }
  private lastPothole = 0;
  /** Suspension thump and a rattle of loose stones */
  pothole(jolt: number) {
    if (!this.ctx || this.ctx.currentTime - this.lastPothole < 0.11) return;
    this.lastPothole = this.ctx.currentTime;
    const p = Math.min(1, jolt / 7);
    this.tone(74, 0.13, "sine", 0.12 + 0.34 * p, 0, 34);
    this.tone(210, 0.05, "triangle", 0.03 + 0.07 * p, 0.02, 90);
  }
  thud(power: number) {
    if (!this.ctx) return;
    const p = Math.min(1, power / 26);
    this.tone(120, 0.22, "sine", 0.2 + 0.5 * p, 0, 38);
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(1200 + 3200 * p, t);
    f.frequency.exponentialRampToValueAtTime(200, t + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.1 + 0.4 * p, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.3);
  }
}
export const audio = new GameAudio();
