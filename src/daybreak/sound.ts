// Everything here is synthesised live with Web Audio: 100 BPM, four bars in F
// (Fmaj7 / Am7 / Dm7 / Bbmaj7) on one lookahead-scheduled clock, plus the
// switch's own sounds. Layers fade in with the knob's position.

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const BPM = 100;
const STEP = 60 / BPM / 4; // a sixteenth
const SWING = 0.14;
const CHORDS = [
  [65, 69, 72, 76], // Fmaj7
  [69, 72, 76, 79], // Am7
  [62, 65, 69, 72], // Dm7
  [70, 74, 77, 81], // Bbmaj7
];
const ROOTS = [41, 45, 38, 34];
const SUBS = [29, 33, 38, 34];
const TUNE = [
  [84, 0, 81, 84, 88, 0, 86, 84],
  [88, 0, 84, 81, 84, 0, 79, 81],
  [81, 0, 86, 89, 86, 0, 84, 81],
  [86, 0, 89, 86, 84, 0, 81, 0],
];
const BOX_PAT = [0, 1, 2, 3, 2, 1, 2, 3];
const PENT = [77, 79, 81, 84, 86, 89, 91, 93];

type LayerName = "box" | "snare" | "hat" | "bass" | "pad" | "tune" | "party" | "kickLo" | "kickParty";
const LAYER_SCALE: Record<LayerName, number> = {
  box: 0.55,
  snare: 0.55,
  hat: 0.4,
  bass: 0.6,
  pad: 0.32,
  tune: 0.24,
  party: 0.5,
  kickLo: 0.8,
  kickParty: 0.9,
};

export class Sound {
  ctx: AudioContext | null = null;
  enabled = true;

  private master!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  private bed!: GainNode;
  private duck!: GainNode;
  private lp!: BiquadFilterNode;
  private rvIn!: GainNode;
  private boxOut!: GainNode;
  private layers = {} as Record<LayerName, GainNode>;
  private crickG!: GainNode;
  private windG!: GainNode;
  private rubG!: GainNode;
  private rubF!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private timer = 0;
  private step = 0;
  private nextTime = 0;
  private t0 = 0;
  private p = 0;
  private lv = { crick: 0, wind: 0, box: 0, beat: 0, party: 0, pad: 0 };
  private crickets: { g: GainNode; next: number }[] = [];
  private lastPluck = 0;
  private dip = 0;
  private lastUpdate = 0;

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.04);
  }

  /** must be called from a user gesture */
  start() {
    if (this.ctx) {
      if (this.ctx.state !== "running") void this.ctx.resume();
      return;
    }
    const AC: typeof AudioContext | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    void ctx.resume();
    const gain = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };

    this.master = gain(this.enabled ? 1 : 0);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -9;
    comp.knee.value = 8;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    this.master.connect(comp).connect(ctx.destination);

    this.sfx = gain(1);
    this.sfx.connect(this.master);
    this.amb = gain(0.5);
    this.amb.connect(this.master);

    // noise
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;

    // music chain: layers -> bed (sidechain pump) -> mix -> duck -> low-pass -> level (about 5 dB under the sfx)
    const mix = gain(1);
    this.bed = gain(1);
    this.bed.connect(mix);
    const kickBus = gain(1);
    kickBus.connect(mix);
    this.duck = gain(1);
    this.lp = ctx.createBiquadFilter();
    this.lp.type = "lowpass";
    this.lp.frequency.value = 400;
    this.lp.Q.value = 0.6;
    const musicOut = gain(0.55);
    mix.connect(this.duck).connect(this.lp).connect(musicOut).connect(this.master);
    const names: LayerName[] = ["box", "snare", "hat", "bass", "pad", "tune", "party", "kickLo", "kickParty"];
    for (const n of names) {
      const g = gain(0);
      g.connect(n === "kickLo" || n === "kickParty" ? kickBus : this.bed);
      this.layers[n] = g;
    }
    // short room reverb for the music box
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 0.7);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    conv.buffer = ir;
    this.rvIn = gain(0.45);
    this.rvIn.connect(conv).connect(this.layers.box);
    this.boxOut = gain(1);
    this.boxOut.connect(this.layers.box);
    this.boxOut.connect(this.rvIn);

    // night ambience: crickets (AM-chirped sine trains) and soft wind
    this.crickG = gain(0);
    this.crickG.connect(this.amb);
    [4300, 4650, 5050].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = gain(0);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (i - 1) * 0.6;
      o.connect(g).connect(pan).connect(this.crickG);
      o.start();
      this.crickets.push({ g, next: ctx.currentTime + 0.3 + i * 0.45 });
    });
    const wind = ctx.createBufferSource();
    wind.buffer = nb;
    wind.loop = true;
    const wf = ctx.createBiquadFilter();
    wf.type = "bandpass";
    wf.frequency.value = 520;
    wf.Q.value = 0.5;
    this.windG = gain(0);
    const wl = ctx.createOscillator();
    wl.frequency.value = 0.11;
    const wlg = gain(120);
    wl.connect(wlg).connect(wf.frequency);
    wl.start();
    wind.connect(wf).connect(this.windG).connect(this.amb);
    wind.start();

    // rub
    const rub = ctx.createBufferSource();
    rub.buffer = nb;
    rub.loop = true;
    this.rubF = ctx.createBiquadFilter();
    this.rubF.type = "bandpass";
    this.rubF.frequency.value = 700;
    this.rubF.Q.value = 1.4;
    this.rubG = gain(0);
    rub.connect(this.rubF).connect(this.rubG).connect(this.sfx);
    rub.start();

    this.nextTime = ctx.currentTime + 0.12;
    this.t0 = this.nextTime;
    this.lastUpdate = ctx.currentTime;
    this.timer = window.setInterval(() => this.tick(), 25);
    this.update(this.p, 0, false);
  }

  dispose() {
    window.clearInterval(this.timer);
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
  }

  /** position on the audio clock in beats, or null before audio has started */
  beat(): number | null {
    const c = this.ctx;
    if (!c || c.state !== "running") return null;
    const lat = (c as AudioContext & { outputLatency?: number }).outputLatency || 0;
    return (c.currentTime - lat - this.t0) / (60 / BPM);
  }

  update(p: number, speed: number, dragging: boolean) {
    this.p = p;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const dt = Math.max(0, now - this.lastUpdate);
    this.lastUpdate = now;
    this.dip = Math.max(0, this.dip - dt * 1.4);
    const party = sstep(0.83, 0.88, p);
    const beat = sstep(0.28, 0.36, p);
    const upper = sstep(0.52, 0.6, p);
    const lv = this.lv;
    lv.crick = 1 - sstep(0.1, 0.42, p);
    lv.wind = 1 - sstep(0.15, 0.55, p);
    lv.box = sstep(0.08, 0.16, p);
    lv.beat = beat;
    lv.party = party;
    lv.pad = upper;
    const set = (g: GainNode, v: number) => g.gain.setTargetAtTime(v, now, 0.08);
    set(this.crickG, lv.crick * 0.5);
    set(this.windG, lv.wind * 0.55);
    const L = this.layers;
    set(L.box, lv.box * LAYER_SCALE.box);
    set(L.snare, beat * (1 - party) * LAYER_SCALE.snare);
    set(L.kickLo, beat * (1 - party) * LAYER_SCALE.kickLo);
    set(L.hat, beat * LAYER_SCALE.hat);
    set(L.bass, beat * (1 - 0.85 * party) * LAYER_SCALE.bass);
    set(L.pad, upper * LAYER_SCALE.pad);
    set(L.tune, upper * LAYER_SCALE.tune);
    set(L.party, party * LAYER_SCALE.party);
    set(L.kickParty, party * LAYER_SCALE.kickParty);
    // the low-pass opens with the dawn
    const f = 380 * Math.pow(40, sstep(0.02, 0.85, p)) * (1 - 0.93 * this.dip);
    this.lp.frequency.setTargetAtTime(Math.max(120, f), now, 0.06);
    // rub follows the knob's speed
    const s = clamp(speed * 0.45);
    this.rubG.gain.setTargetAtTime(Math.pow(s, 1.2) * (dragging ? 0.2 : 0.12), now, 0.05);
    this.rubF.frequency.setTargetAtTime(500 + s * 1700, now, 0.05);
  }

  /* ---------- primitives ---------- */
  private tone(
    type: OscillatorType,
    f: number,
    t: number,
    dur: number,
    peak: number,
    dest: AudioNode,
    f2?: number,
    attack = 0.004,
  ) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
    return { o, g };
  }

  private noise(
    t: number,
    dur: number,
    peak: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    dest: AudioNode,
    freq2?: number,
  ) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freq2) f.frequency.exponentialRampToValueAtTime(freq2, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.03);
  }

  /* ---------- the sequencer ---------- */
  private tick() {
    const ctx = this.ctx;
    if (!ctx) return;
    const ahead = ctx.currentTime + 0.14;
    while (this.nextTime < ahead) {
      const swing = this.step & 1 ? SWING * STEP : 0;
      this.schedule(this.step, this.nextTime + swing);
      this.nextTime += STEP;
      this.step = (this.step + 1) % 64;
    }
    if (this.lv.crick > 0.03) {
      for (const c of this.crickets) {
        while (c.next < ahead) {
          const n = 3 + Math.floor(Math.random() * 2);
          for (let k = 0; k < n; k++) {
            const t = Math.max(c.next + k * 0.075, ctx.currentTime);
            c.g.gain.setValueAtTime(0, t);
            c.g.gain.linearRampToValueAtTime(0.55, t + 0.012);
            c.g.gain.linearRampToValueAtTime(0, t + 0.056);
          }
          c.next += 1.0 + Math.random() * 1.5;
        }
      }
    } else {
      for (const c of this.crickets) c.next = Math.max(c.next, ctx.currentTime + 0.5);
    }
  }

  private schedule(step: number, t: number) {
    const bar = step >> 4;
    const s = step & 15;
    const L = this.layers;
    const lv = this.lv;
    const chord = CHORDS[bar];

    if (lv.box > 0.03 && s % 2 === 0) {
      const idx = BOX_PAT[s / 2];
      this.boxNote(mtof(chord[idx] + 12), t, idx === 0 ? 0.5 : 0.36);
    }
    if (lv.beat > 0.03) {
      const party = lv.party;
      if (party < 0.9) {
        if (s === 0 || s === 9 || (bar === 3 && s === 14)) this.kick(t, L.kickLo, 1);
        if (s === 4 || s === 12) this.snare(t, L.snare);
      }
      if (s % 2 === 0) this.hat(t, L.hat, s % 4 === 0 ? 0.5 : 0.32, false);
      else if (s === 3 || s === 11 || s === 15) this.hat(t, L.hat, 0.16, false);
      const bn: Record<number, number> = { 0: 0, 3: 12, 8: 7, 10: 0, 14: 5 };
      if (bn[s] !== undefined) this.bass(mtof(ROOTS[bar] + bn[s]), t, L.bass);
    }
    if (lv.pad > 0.03) {
      if (s === 0) this.pad(chord, t, L.pad);
      if (s % 2 === 0) {
        const n = TUNE[bar][s / 2];
        if (n) this.lead(mtof(n), t, L.tune);
      }
    }
    if (lv.party > 0.03) {
      if (s % 4 === 0) {
        this.kick(t, L.kickParty, 1.1);
        // the rest of the mix ducks under the kick
        const low = 1 - 0.58 * lv.party;
        this.bed.gain.setValueAtTime(low, t);
        this.bed.gain.linearRampToValueAtTime(1, t + 0.34);
      }
      if (s === 4 || s === 12) this.clap(t, L.party);
      if (s % 4 === 2) {
        this.hat(t, L.party, 0.42, true);
        this.tone("sine", mtof(SUBS[bar]), t, 0.26, 0.85, L.party);
      }
    }
  }

  private boxNote(f: number, t: number, vel: number) {
    const ratios = [1, 2.76, 5.4, 8.93];
    const amps = [1, 0.38, 0.16, 0.07];
    const decs = [1.2, 0.55, 0.3, 0.18];
    for (let i = 0; i < 4; i++) {
      if (f * ratios[i] > 12000) continue;
      this.tone("sine", f * ratios[i], t, decs[i], vel * amps[i], this.boxOut);
    }
  }
  private kick(t: number, dest: AudioNode, vel: number) {
    this.tone("sine", 150, t, 0.3, 0.9 * vel, dest, 42, 0.002);
    this.noise(t, 0.012, 0.25 * vel, "highpass", 2000, 0.7, dest);
  }
  private snare(t: number, dest: AudioNode) {
    this.noise(t, 0.17, 0.6, "bandpass", 1900, 0.7, dest);
    this.noise(t, 0.08, 0.3, "highpass", 4500, 0.7, dest);
    this.tone("triangle", 200, t, 0.11, 0.42, dest, 150);
  }
  private hat(t: number, dest: AudioNode, vel: number, open: boolean) {
    this.noise(t, open ? 0.24 : 0.04, vel, "highpass", 7500, 0.8, dest);
  }
  private clap(t: number, dest: AudioNode) {
    for (let k = 0; k < 3; k++) this.noise(t + k * 0.011, 0.012, 0.5, "bandpass", 1300, 1.1, dest);
    this.noise(t + 0.033, 0.14, 0.5, "bandpass", 1300, 1.0, dest);
  }
  private bass(f: number, t: number, dest: AudioNode) {
    this.tone("sine", f, t, 0.34, 0.7, dest);
    this.tone("triangle", f * 2, t, 0.2, 0.16, dest);
  }
  private pad(chord: number[], t: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const dur = STEP * 16 + 0.4;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 950;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.6);
    g.gain.setValueAtTime(0.5, t + dur - 0.9);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(dest);
    for (const m of chord) {
      for (const d of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = mtof(m);
        o.detune.value = d;
        const og = ctx.createGain();
        og.gain.value = 0.17;
        o.connect(og).connect(lp);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }
  private lead(f: number, t: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const dur = STEP * 2.1;
    const o = ctx.createOscillator();
    o.type = "square";
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2300;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(g).connect(dest);
    // vibrato that blooms over the note
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.6;
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(9, t + dur * 0.8);
    lfo.connect(lg).connect(o.detune);
    o.start(t);
    o.stop(t + dur + 0.05);
    lfo.start(t);
    lfo.stop(t + dur + 0.05);
  }

  /* ---------- the switch's own sounds ---------- */
  grab() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.005;
    this.tone("sine", 2350, t, 0.22, 0.2, this.sfx);
    this.tone("sine", 3510, t, 0.14, 0.1, this.sfx);
    this.noise(t, 0.015, 0.12, "highpass", 5000, 0.7, this.sfx);
    this.tone("sine", 190, t + 0.012, 0.16, 0.3, this.sfx, 460);
  }
  release() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.005;
    this.tone("sine", 520, t, 0.13, 0.3, this.sfx, 170);
    this.tone("sine", 1040, t, 0.05, 0.08, this.sfx, 340);
  }
  pluck(i: number, up: boolean) {
    const c = this.ctx;
    if (!c) return;
    const t = Math.max(c.currentTime + 0.005, this.lastPluck + 0.05);
    this.lastPluck = t;
    const m = PENT[i % PENT.length] - (up ? 0 : 12);
    const v = up ? 0.34 : 0.17;
    const f = mtof(m);
    this.tone("triangle", f, t, up ? 0.5 : 0.3, v, this.sfx);
    this.tone("sine", f * 2, t, 0.2, v * 0.4, this.sfx);
    this.tone("sine", f * 3.01, t, 0.1, v * 0.15, this.sfx);
  }
  lampClick() {
    const c = this.ctx;
    if (!c) return;
    for (const d of [0.01, 0.12]) {
      const t = c.currentTime + d;
      this.noise(t, 0.012, 0.5, "bandpass", 2600, 3, this.sfx);
      this.tone("sine", 190, t, 0.03, 0.3, this.sfx, 110);
    }
  }
  mrrp() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.25;
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(230, t);
    o.frequency.linearRampToValueAtTime(300, t + 0.14);
    o.frequency.exponentialRampToValueAtTime(470, t + 0.3);
    const am = c.createGain();
    am.gain.value = 0.6;
    const trill = c.createOscillator();
    trill.frequency.value = 27;
    const tg = c.createGain();
    tg.gain.setValueAtTime(0.4, t);
    tg.gain.linearRampToValueAtTime(0, t + 0.16);
    trill.connect(tg).connect(am.gain);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5, t + 0.03);
    env.gain.setValueAtTime(0.5, t + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    o.connect(am);
    for (const [f1, f2, q, gv] of [
      [650, 900, 5, 1],
      [1500, 2300, 6, 0.6],
    ]) {
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(f1, t);
      bp.frequency.linearRampToValueAtTime(f2, t + 0.32);
      bp.Q.value = q;
      const g = c.createGain();
      g.gain.value = gv;
      am.connect(bp).connect(g).connect(env);
    }
    env.connect(this.sfx);
    o.start(t);
    trill.start(t);
    o.stop(t + 0.4);
    trill.stop(t + 0.4);
  }
  partyIn() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.01;
    const len = 0.75;
    this.noise(t, len, 0.5, "bandpass", 300, 1.5, this.sfx, 7000);
    const s = this.tone("sawtooth", 180, t, len, 0.12, this.sfx, 1300, len * 0.9);
    void s;
    const tc = t + len;
    this.noise(tc, 1.8, 0.6, "highpass", 2800, 0.6, this.sfx);
    this.tone("sine", 100, tc, 0.7, 0.7, this.sfx, 38, 0.003);
  }
  brake() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.005;
    this.dip = 1;
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(620, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.7);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 0.7);
    const g = c.createGain();
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.75);
    this.noise(t, 0.6, 0.18, "bandpass", 2400, 0.8, this.sfx, 200);
  }
  yip() {
    const c = this.ctx;
    if (!c) return;
    [0, 0.15].forEach((d, k) => {
      const t = c.currentTime + 0.05 + d;
      const m = k ? 1.14 : 1;
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(640 * m, t);
      o.frequency.exponentialRampToValueAtTime(1180 * m, t + 0.06);
      o.frequency.exponentialRampToValueAtTime(880 * m, t + 0.12);
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1500;
      bp.Q.value = 3;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(bp).connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + 0.16);
    });
  }

  /** a heavy door knock: three hits 0.25 s apart, panned to the door */
  knock() {
    const c = this.ctx;
    if (!c) return;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.4) / Math.tanh(2.4);
    }
    shaper.curve = curve;
    const out = c.createGain();
    out.gain.value = 0.46;
    const pan = c.createStereoPanner();
    pan.pan.value = 0.8;
    shaper.connect(out).connect(pan).connect(this.sfx);
    const t0 = c.currentTime + 0.03;
    for (let k = 0; k < 3; k++) {
      const t = t0 + k * 0.25;
      // knuckle click
      this.noise(t, 0.03, 0.55, "bandpass", 1800, 1.2, shaper);
      // deep thump sagging 98 -> 60 Hz
      this.tone("sine", 98, t, 0.3, 0.9, shaper, 60, 0.004);
      // quicker overtones
      this.tone("sine", 190, t, 0.16, 0.45, shaper, 128, 0.003);
      this.tone("sine", 410, t, 0.09, 0.25, shaper, undefined, 0.002);
      // the music ducks to about 45%
      this.duck.gain.setValueAtTime(0.45, t);
      this.duck.gain.linearRampToValueAtTime(1, t + 0.22);
    }
  }
}
