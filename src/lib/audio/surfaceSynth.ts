"use client";

/**
 * A live instrument for the landing page surface. The pointer picks a note
 * (x), the height of the surface under it sets the FM index and the filter,
 * and depth (y) sets how long each 16th-note pulse rings:
 *
 *   y = sin(2π·f·t + I·sin(2π·2f·t)) · e^(-d·ts)
 *
 * Built from Web Audio nodes so it reacts with no render delay.
 */
const SCALE = [0, 3, 5, 7, 10];

export interface SurfaceVoice {
  /** -1..1 left to right */
  x: number;
  /** -1..1 back to front */
  y: number;
  /** surface height under the pointer, about -1..1 */
  h: number;
}

export class SurfaceSynth {
  private ctx: AudioContext;
  private out: GainNode;
  private carrier: OscillatorNode;
  private mod: OscillatorNode;
  private modGain: GainNode;
  private sub: OscillatorNode;
  private vca: GainNode;
  private filter: BiquadFilterNode;
  private analyser: AnalyserNode;
  private timer = 0;
  private next = 0;
  private step = 0;
  private decay = 10;
  private buf = new Float32Array(512);
  readonly bpm = 124;
  /** the numbers the readout shows */
  state = { note: 57, freq: 220, index: 1, decay: 10 };

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    this.out.connect(comp).connect(this.analyser).connect(ctx.destination);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.Q.value = 6;
    this.filter.frequency.value = 1200;
    this.vca = ctx.createGain();
    this.vca.gain.value = 0;
    this.carrier = ctx.createOscillator();
    this.mod = ctx.createOscillator();
    this.modGain = ctx.createGain();
    this.sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    subGain.gain.value = 0.45;
    this.mod.connect(this.modGain).connect(this.carrier.frequency);
    this.carrier.connect(this.vca);
    this.sub.connect(subGain).connect(this.vca);
    this.vca.connect(this.filter).connect(this.out);
    this.setFreq(220, 0);
    this.carrier.start();
    this.mod.start();
    this.sub.start();
  }

  private setFreq(f: number, glide = 0.04) {
    const t = this.ctx.currentTime;
    this.carrier.frequency.setTargetAtTime(f, t, glide || 0.001);
    this.mod.frequency.setTargetAtTime(2 * f, t, glide || 0.001);
    this.sub.frequency.setTargetAtTime(f / 2, t, glide || 0.001);
    this.modGain.gain.setTargetAtTime(this.state.index * 2 * f, t, 0.05);
  }

  start() {
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0.5, t, 0.08);
    this.next = t + 0.05;
    this.step = 0;
    const tick = () => {
      const stepDur = 15 / this.bpm;
      while (this.next < this.ctx.currentTime + 0.12) {
        const at = this.next;
        const accent = this.step % 4 === 0 ? 1 : this.step % 2 === 0 ? 0.55 : 0.75;
        this.vca.gain.setValueAtTime(0.0001, at);
        this.vca.gain.linearRampToValueAtTime(accent, at + 0.004);
        this.vca.gain.setTargetAtTime(0, at + 0.006, 1 / this.decay);
        if (this.step % 4 === 0) this.kick(at);
        this.next += stepDur;
        this.step = (this.step + 1) % 16;
      }
    };
    tick();
    this.timer = window.setInterval(tick, 25);
  }

  private kick(at: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(150, at);
    o.frequency.exponentialRampToValueAtTime(48, at + 0.09);
    g.gain.setValueAtTime(0.9, at);
    g.gain.setTargetAtTime(0, at + 0.02, 0.09);
    o.connect(g).connect(this.out);
    o.start(at);
    o.stop(at + 0.6);
  }

  /** Follow the pointer. */
  update({ x, y, h }: SurfaceVoice) {
    const idx = Math.max(0, Math.min(SCALE.length * 2 - 1, Math.floor(((x + 1) / 2) * SCALE.length * 2)));
    const note = 45 + SCALE[idx % SCALE.length] + 12 * Math.floor(idx / SCALE.length);
    const freq = 440 * Math.pow(2, (note - 69) / 12);
    const index = 0.4 + Math.min(1.2, Math.abs(h)) * 5;
    this.decay = 4 + ((y + 1) / 2) * 26;
    this.state = { note, freq, index, decay: this.decay };
    this.setFreq(freq);
    this.filter.frequency.setTargetAtTime(500 + Math.min(1.2, Math.abs(h)) * 4200, this.ctx.currentTime, 0.05);
  }

  level() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    return Math.min(1, Math.sqrt(s / this.buf.length) * 3);
  }

  stop() {
    window.clearInterval(this.timer);
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.06);
    const nodes = [this.carrier, this.mod, this.sub];
    window.setTimeout(() => {
      nodes.forEach((n) => n.stop());
      this.out.disconnect();
      this.analyser.disconnect();
    }, 500);
  }
}
