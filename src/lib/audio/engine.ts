/**
 * Wavefunction audio engine.
 *
 * Every layer's formula is rendered (off-thread) into a loop buffer whose
 * length is a whole number of bars. All loops start on the same downbeat, so
 * layers stay locked together. Editing a formula hot-swaps the buffer at the
 * current play position with a short crossfade.
 *
 *  layer source → layer gain → pan ─┐
 *                                   ├→ deck input → EQ (3 band) → HP → LP → fader → x-fade ─┐
 *                                                                                         ├→ master → comp → out
 */
import { compile } from "../math/parser";
import { clipLevel, isDrumLayer, sectionOf, tuneRatio, type Deck, type DeckId, type DeckSet, type Layer, type Project } from "../project";
import { renderer } from "./renderer";
import { sampleBank } from "./samples";
import { layerShape, needsShape, shapeKey as finishKey, shapeLoop, type ShapeOptions } from "./shape";

export const SAMPLE_RATE = 48000;

/* ------------------------------------------------------------------ */
/* Wave bus: lets graphs and the 3D view subscribe to rendered buffers */
/* ------------------------------------------------------------------ */

type WaveListener = (data: Float32Array | null) => void;
const waves = new Map<string, Float32Array>();
const waveListeners = new Map<string, Set<WaveListener>>();

export const waveBus = {
  get(id: string) {
    return waves.get(id) ?? null;
  },
  set(id: string, data: Float32Array | null) {
    if (data) waves.set(id, data);
    else waves.delete(id);
    waveListeners.get(id)?.forEach((l) => l(data));
    waveListeners.get("*")?.forEach((l) => l(data));
  },
  subscribe(id: string, l: WaveListener) {
    let set = waveListeners.get(id);
    if (!set) waveListeners.set(id, (set = new Set()));
    set.add(l);
    return () => set!.delete(l);
  },
};

/* ------------------------------------------------------------------ */
/* Pure graph helpers (shared by realtime + offline export)           */
/* ------------------------------------------------------------------ */

interface DeckNodes {
  input: GainNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  hp: BiquadFilterNode;
  lp: BiquadFilterNode;
  fader: GainNode;
  xfade: GainNode;
  analyser?: AnalyserNode;
}

function createDeck(ctx: BaseAudioContext, out: AudioNode, withAnalyser: boolean): DeckNodes {
  const input = ctx.createGain();
  const low = ctx.createBiquadFilter();
  low.type = "lowshelf";
  low.frequency.value = 220;
  const mid = ctx.createBiquadFilter();
  mid.type = "peaking";
  mid.frequency.value = 1200;
  mid.Q.value = 0.8;
  const high = ctx.createBiquadFilter();
  high.type = "highshelf";
  high.frequency.value = 4200;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 20;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 20000;
  const fader = ctx.createGain();
  const xfade = ctx.createGain();
  input.connect(low).connect(mid).connect(high).connect(hp).connect(lp).connect(fader).connect(xfade).connect(out);
  let analyser: AnalyserNode | undefined;
  if (withAnalyser && "createAnalyser" in ctx) {
    analyser = (ctx as AudioContext).createAnalyser();
    analyser.fftSize = 1024;
    fader.connect(analyser);
  }
  return { input, low, mid, high, hp, lp, fader, xfade, analyser };
}

const eqDb = (k: number) => (k < 0 ? k * 30 : k * 9);

export function crossfadeGains(x: number) {
  // "Dipless" curve: both decks are at full level in the middle.
  return { A: Math.min(1, 2 * (1 - x)), B: Math.min(1, 2 * x) };
}

function applyDeck(nodes: DeckNodes, deck: Deck, xfade: number, ctx: BaseAudioContext, instant = false) {
  const now = ctx.currentTime;
  const set = (p: AudioParam, v: number) => (instant ? (p.value = v) : p.setTargetAtTime(v, now, 0.02));
  set(nodes.low.gain, eqDb(deck.eq.low));
  set(nodes.mid.gain, eqDb(deck.eq.mid));
  set(nodes.high.gain, eqDb(deck.eq.high));
  const f = deck.filter;
  set(nodes.lp.frequency, f < 0 ? 20000 * Math.pow(180 / 20000, -f) : 20000);
  set(nodes.hp.frequency, f > 0 ? 20 * Math.pow(7000 / 20, f) : 20);
  const q = 0.7 + Math.abs(f) * 3.2;
  set(nodes.lp.Q, f < 0 ? q : 0.7);
  set(nodes.hp.Q, f > 0 ? q : 0.7);
  set(nodes.fader.gain, deck.volume * deck.volume);
  set(nodes.xfade.gain, xfade);
}

function layerGainValue(layer: Layer, anySolo: boolean, drums = 1) {
  const audible = anySolo ? layer.solo && !layer.mute : !layer.mute;
  return audible ? layer.volume * layer.volume * (isDrumLayer(layer) ? drums : 1) : 0;
}

export function paramValues(layer: Layer): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, p] of Object.entries(layer.params)) out[k] = p.value;
  return out;
}

export function barSamples(bpm: number, sr = SAMPLE_RATE) {
  return Math.round((sr * 240) / bpm);
}

/** Gate points per bar for song-mode fades (≈8 ms apart at 124 bpm). */
const GATE_RES = 256;

/** A layer's gate level at a (fractional) transport bar; null = always fully open. */
type GateFn = ((bar: number) => number) | null;

/** Gate values from bar position `from` to `to` (inclusive ends). */
function gateCurve(fn: GateFn, from: number, to: number, points: number) {
  const out = new Float32Array(points);
  for (let k = 0; k < points; k++) out[k] = fn ? fn(from + ((to - from) * k) / (points - 1)) : 1;
  return out;
}

/**
 * Where a deck's own song stands. From transport bar `at` on, the deck plays
 * song bar `bar` and counts up from there; with `loop` it repeats the section
 * it is in.
 */
interface DeckClock {
  set: DeckSet | null;
  at: number;
  bar: number;
  loop: boolean;
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

/** Song bar of a deck at transport bar g (fractional). */
function deckBarAt(c: DeckClock, g: number) {
  const set = c.set!;
  const b = c.bar + (g - c.at);
  if (c.loop) {
    const sec = sectionOf(set, c.bar);
    return sec.start + mod(b - sec.start, sec.bars);
  }
  return mod(b, set.bars);
}

function deckGate(c: DeckClock, layerId: string): GateFn {
  const set = c.set;
  if (!set || !set.clips[layerId]) return null; // layers added by hand just play
  const song = { bars: set.bars, clips: set.clips };
  return (g) => (g < c.at - 1e-6 ? 0 : clipLevel(song, layerId, deckBarAt(c, g)));
}

/* ------------------------------------------------------------------ */
/* Realtime engine                                                     */
/* ------------------------------------------------------------------ */

interface LayerRuntime {
  id: string;
  deck: DeckId;
  key: string | null;
  pendingKey: string | null;
  error: string | null;
  data: Float32Array | null;
  /** the loop as rendered, before Tone and Punch */
  raw: Float32Array | null;
  shapeKey: string;
  buffer: AudioBuffer | null;
  gain: GainNode | null;
  /** song-mode gate: 1 inside a clip, 0 outside */
  song: GainNode | null;
  pan: StereoPannerNode | null;
  src: AudioBufferSourceNode | null;
  srcGain: GainNode | null;
  /** last scheduled song-gate value */
  gate: number;
}

type Listener = () => void;

class Engine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  analyser: AnalyserNode | null = null;
  private recDest: MediaStreamAudioDestinationNode | null = null;
  private recorder: MediaRecorder | null = null;
  private decks: Partial<Record<DeckId, DeckNodes>> = {};
  private layers = new Map<string, LayerRuntime>();
  private project: Project | null = null;
  private listeners = new Set<Listener>();
  private audition: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  playing = false;
  recording = false;
  private startTime = 0;
  bpm = 124;
  private scheduler: ReturnType<typeof setInterval> | null = null;
  /** last song bar whose clip gates were scheduled */
  private scheduledBar = -1;
  private clocks: Record<DeckId, DeckClock> = {
    A: { set: null, at: 0, bar: 0, loop: false },
    B: { set: null, at: 0, bar: 0, loop: false },
  };
  private duckNode: GainNode | null = null;

  /* ---------- lifecycle ---------- */

  private ensureContext() {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -12;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.2;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.78;
    this.recDest = ctx.createMediaStreamDestination();
    this.duckNode = ctx.createGain();
    this.master.connect(this.duckNode).connect(this.comp).connect(limiter);
    limiter.connect(this.analyser);
    limiter.connect(ctx.destination);
    limiter.connect(this.recDest);
    (["A", "B"] as DeckId[]).forEach((id) => {
      this.decks[id] = createDeck(ctx, this.master!, true);
    });
    // Build nodes for layers that were rendered before audio was unlocked.
    if (this.project) this.sync(this.project);
    return ctx;
  }

  /** The engine's AudioContext, created on first use (needs a user gesture to make sound). */
  context() {
    const ctx = this.ensureContext();
    void ctx.resume();
    return ctx;
  }

  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }

  /* ---------- project sync ---------- */

  sync(project: Project) {
    this.project = project;
    const bpmChanged = project.bpm !== this.bpm;
    if (bpmChanged && this.playing && this.ctx) {
      // keep the musical position when the tempo changes
      const beat = (this.ctx.currentTime - this.startTime) / (60 / this.bpm);
      this.startTime = this.ctx.currentTime - beat * (60 / project.bpm);
    }
    this.bpm = project.bpm;
    const ctx = this.ctx;
    const xf = crossfadeGains(project.crossfader);

    if (ctx && this.master) {
      this.master.gain.setTargetAtTime(project.master * 0.9, ctx.currentTime, 0.02);
      (["A", "B"] as DeckId[]).forEach((id) => applyDeck(this.decks[id]!, project.decks[id], xf[id], ctx));
    }

    const all = [...project.decks.A.layers, ...project.decks.B.layers];
    const seen = new Set<string>();
    const soloA = all.some((l) => l.solo);

    (["A", "B"] as DeckId[]).forEach((deckId) => {
      for (const layer of project.decks[deckId].layers) {
        seen.add(layer.id);
        let rt = this.layers.get(layer.id);
        if (!rt) {
          rt = {
            id: layer.id, deck: deckId, key: null, pendingKey: null, error: null,
            data: null, raw: null, shapeKey: "", buffer: null, gain: null, song: null, pan: null, src: null, srcGain: null, gate: 1,
          };
          this.layers.set(layer.id, rt);
        }
        if (ctx && rt.gain && rt.deck !== deckId) {
          // the layer moved to the other deck
          rt.pan!.disconnect();
          rt.pan!.connect(this.decks[deckId]!.input);
          rt.deck = deckId;
        }
        if (ctx && !rt.gain) {
          rt.gain = ctx.createGain();
          rt.song = ctx.createGain();
          rt.pan = ctx.createStereoPanner();
          rt.gain.connect(rt.song).connect(rt.pan).connect(this.decks[deckId]!.input);
          rt.deck = deckId;
          if (rt.data && !rt.buffer) {
            rt.buffer = this.toBuffer(rt.data);
            if (this.playing) this.swapSource(rt);
          }
        }
        if (ctx && rt.gain && rt.pan) {
          rt.gain.gain.setTargetAtTime(layerGainValue(layer, soloA, project.drums ?? 1), ctx.currentTime, 0.015);
          rt.pan.pan.setTargetAtTime(layer.pan, ctx.currentTime, 0.02);
        }
        this.maybeRender(rt, layer, project.bpm);
      }
    });

    for (const [id, rt] of this.layers) {
      if (!seen.has(id)) this.disposeLayer(rt);
    }
    for (const d of ["A", "B"] as DeckId[]) {
      const set = project.decks[d].set ?? null;
      const c = this.clocks[d];
      if (set === c.set) continue;
      // a new song on this deck starts from its first bar at the next bar line
      const same = !!set && !!c.set && set.name === c.set.name && set.bars === c.set.bars;
      c.set = set;
      if (!same) {
        c.at = this.playing ? this.scheduledBar + 1 : 0;
        c.bar = 0;
        c.loop = false;
      }
    }
    this.refreshSongGates();
    this.emit();
  }

  private maybeRender(rt: LayerRuntime, layer: Layer, bpm: number) {
    const compiled = compile(layer.formula);
    if (!compiled.ok) return; // keep playing the last good version
    const params = paramValues(layer);
    const length = layer.bars * barSamples(bpm);
    const usesSamples = compiled.code.includes("H.smp");
    // Tune renders the same math with time and tempo scaled together: every
    // frequency moves by r while bars stay exactly as long (sampler-style pitch).
    const r = tuneRatio(layer);
    const key = `${compiled.code}|${JSON.stringify(params)}|${length}|${bpm}|${r}${usesSamples ? `|s${sampleBank.version}` : ""}`;
    const shape = layerShape(layer, bpm, SAMPLE_RATE);
    const shapeKey = finishKey(shape);
    if (key === rt.key && rt.raw && shapeKey !== rt.shapeKey) {
      this.applyShape(rt, rt.raw, shape, shapeKey);
      return;
    }
    if (key === rt.key || key === rt.pendingKey) return;
    rt.pendingKey = key;
    renderer().request(rt.id, { code: compiled.code, params, bpm: bpm / r, sr: SAMPLE_RATE / r, length }, (res) => {
      if (!this.layers.has(rt.id) || rt.pendingKey !== key) return;
      rt.pendingKey = null;
      if (res.error || !res.data) {
        rt.error = res.error ?? "Render failed";
        this.emit();
        return;
      }
      rt.error = null;
      rt.key = key;
      rt.raw = res.data;
      // read the latest Tone/Punch: they may have moved while this rendered
      const now = this.project && [...this.project.decks.A.layers, ...this.project.decks.B.layers].find((l) => l.id === rt.id);
      const sh = now ? layerShape(now, bpm, SAMPLE_RATE) : shape;
      this.applyShape(rt, res.data, sh, finishKey(sh));
    });
  }

  private applyShape(rt: LayerRuntime, raw: Float32Array, shape: ShapeOptions, shapeKey: string) {
    const data = needsShape(shape) ? shapeLoop(raw, SAMPLE_RATE, shape) : raw;
    rt.shapeKey = shapeKey;
    rt.data = data;
    waveBus.set(rt.id, data);
    if (this.ctx) {
      rt.buffer = this.toBuffer(data);
      if (this.playing) this.swapSource(rt);
    }
  }

  private toBuffer(data: Float32Array) {
    const buf = this.ctx!.createBuffer(1, data.length, SAMPLE_RATE);
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    return buf;
  }

  private swapSource(rt: LayerRuntime, at?: number) {
    const ctx = this.ctx;
    if (!ctx || !rt.buffer || !rt.gain) return;
    const when = at ?? ctx.currentTime + 0.012;
    const src = ctx.createBufferSource();
    src.buffer = rt.buffer;
    src.loop = true;
    const g = ctx.createGain();
    src.connect(g).connect(rt.gain);
    const loopDur = rt.buffer.length / SAMPLE_RATE;
    const pos = when - this.startTime;
    const offset = pos <= 0 ? 0 : pos % loopDur;
    if (rt.src && rt.srcGain) {
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(1, when + 0.012);
      const old = rt.src;
      const oldGain = rt.srcGain;
      oldGain.gain.setValueAtTime(1, when);
      oldGain.gain.linearRampToValueAtTime(0, when + 0.012);
      old.stop(when + 0.03);
      old.onended = () => {
        old.disconnect();
        oldGain.disconnect();
      };
    }
    src.start(Math.max(when, this.startTime), offset);
    rt.src = src;
    rt.srcGain = g;
  }

  private disposeLayer(rt: LayerRuntime) {
    renderer().cancel(rt.id);
    try {
      rt.src?.stop();
    } catch {
      /* already stopped */
    }
    rt.src?.disconnect();
    rt.srcGain?.disconnect();
    rt.gain?.disconnect();
    rt.song?.disconnect();
    rt.pan?.disconnect();
    this.layers.delete(rt.id);
    waveBus.set(rt.id, null);
  }

  layerError(id: string) {
    return this.layers.get(id)?.error ?? null;
  }

  /* ---------- transport ---------- */

  /** Start playback. In song mode `fromBar` picks the bar to start at. */
  async play(fromBar = 0) {
    const ctx = this.ensureContext();
    await ctx.resume();
    if (this.playing) return;
    const barDur = 240 / this.bpm;
    const at = ctx.currentTime + 0.08;
    // startTime is the (possibly past) moment bar 0 would have started
    this.startTime = at - fromBar * barDur;
    this.playing = true;
    this.scheduledBar = -1;
    this.refreshSongGates(at);
    for (const rt of this.layers.values()) {
      if (rt.buffer && rt.gain) {
        rt.src = null;
        rt.srcGain = null;
        this.swapSource(rt, at);
      }
    }
    this.scheduler = setInterval(() => this.scheduleSong(), 40);
    this.emit();
  }

  /** Jump to a song bar (restarts playback there if playing). */
  seek(bar: number) {
    if (!this.playing) {
      this.pendingStartBar = bar;
      this.emit();
      return;
    }
    this.stop();
    void this.play(bar);
  }
  /** Bar the next play() starts from in song mode. */
  pendingStartBar = 0;

  /* ---------- song mode ---------- */

  songOn() {
    return this.project?.mode === "song" && !!this.project.song;
  }

  /** Bar index inside the song at context time t. */
  private songBarAt(t: number) {
    const song = this.project?.song;
    if (!song) return 0;
    const bar = Math.floor((t - this.startTime) / (240 / this.bpm) + 1e-6);
    return ((bar % song.bars) + song.bars) % song.bars;
  }

  /** Current song bar for the UI (latency compensated). */
  songPosition() {
    const song = this.project?.song;
    if (!song) return 0;
    if (!this.playing) return this.pendingStartBar;
    return (this.beat() / 4) % song.bars;
  }

  /** How a layer is gated: the song timeline, its deck's own song, or not at all. */
  private gateFor(rt: LayerRuntime): GateFn {
    if (this.songOn()) {
      const song = this.project!.song!;
      return (g) => clipLevel(song, rt.id, g);
    }
    return deckGate(this.clocks[rt.deck], rt.id);
  }

  /* ---------- decks playing their own songs (DJ mode) ---------- */

  /** Transport bar where a deck change can still land cleanly. */
  private nextFreeBar() {
    return this.playing ? this.scheduledBar + 1 : 0;
  }

  /** Song bar a deck is at right now (UI), or null without a song on it. */
  deckPosition(d: DeckId): number | null {
    const c = this.clocks[d];
    if (!c.set) return null;
    if (!this.playing) return deckBarAt(c, c.at);
    return deckBarAt(c, Math.max(c.at, this.beat() / 4));
  }

  /** Bar a cued jump lands on, while it is still waiting for its bar line. */
  deckCue(d: DeckId): number | null {
    const c = this.clocks[d];
    if (!c.set || !this.playing) return null;
    return this.beat() / 4 < c.at ? c.bar : null;
  }

  deckLooping(d: DeckId) {
    return this.clocks[d].loop;
  }

  /** Jump a deck to a song bar at the next bar line (quantised, DJ-style). */
  jumpDeck(d: DeckId, bar: number) {
    const c = this.clocks[d];
    if (!c.set) return;
    c.at = this.nextFreeBar();
    c.bar = mod(Math.floor(bar), c.set.bars);
    this.refreshSongGates();
    this.emit();
  }

  /** Repeat the section the deck is in (on), or carry on through the song (off). */
  setDeckLoop(d: DeckId, on: boolean) {
    const c = this.clocks[d];
    if (!c.set || c.loop === on) return;
    const at = this.nextFreeBar();
    const bar = Math.floor(deckBarAt(c, at));
    c.at = at;
    c.bar = bar;
    c.loop = on;
    this.refreshSongGates();
    this.emit();
  }

  /** Set every layer's song gate for "now", then let the scheduler take over. */
  private refreshSongGates(at?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.project) return;
    const t = at ?? ctx.currentTime;
    const barDur = 240 / this.bpm;
    const songOn = this.songOn();
    for (const rt of this.layers.values()) {
      if (!rt.song) continue;
      const fn = this.gateFor(rt);
      const g = rt.song.gain;
      g.cancelScheduledValues(t);
      if (!this.playing || !fn) {
        const v = fn ? fn(songOn ? this.pendingStartBar : this.clocks[rt.deck].at) : 1;
        g.setTargetAtTime(v, t, 0.008);
        rt.gate = v;
        continue;
      }
      // the rest of the current bar, fades included
      const pos = (t - this.startTime) / barDur;
      const barEnd = Math.floor(pos + 1e-6) + 1;
      const from = t + 0.004;
      const dur = this.startTime + barEnd * barDur - 0.001 - from;
      const points = Math.max(2, Math.ceil(GATE_RES * (barEnd - pos)));
      const curve = gateCurve(fn, pos, barEnd, points);
      try {
        if (dur > 0.005) g.setValueCurveAtTime(curve, from, dur);
        else g.setTargetAtTime(curve[points - 1], t, 0.004);
      } catch {
        g.setTargetAtTime(curve[points - 1], t, 0.004);
      }
      rt.gate = curve[points - 1];
    }
    this.scheduledBar = this.playing ? Math.floor((t - this.startTime) / barDur + 1e-6) : -1;
  }

  /** Lookahead scheduler: write each upcoming bar's gate curve (clip edges and fades). */
  private scheduleSong() {
    const ctx = this.ctx;
    if (!ctx || !this.playing || !this.project) return;
    const barDur = 240 / this.bpm;
    const horizon = ctx.currentTime + 0.3;
    let next = this.scheduledBar + 1;
    while (this.startTime + next * barDur < horizon) {
      const when = this.startTime + next * barDur;
      if (when >= ctx.currentTime) {
        for (const rt of this.layers.values()) {
          if (!rt.song) continue;
          const curve = gateCurve(this.gateFor(rt), next, next + 1, GATE_RES + 1);
          // a bar that just holds the current level needs no automation
          if (curve.every((v) => Math.abs(v - rt.gate) < 1e-4)) continue;
          try {
            rt.song.gain.setValueCurveAtTime(curve, when, barDur - 0.001);
          } catch {
            rt.song.gain.setTargetAtTime(curve[GATE_RES], when, 0.004);
          }
          rt.gate = curve[GATE_RES];
        }
      }
      this.scheduledBar = next;
      next += 1;
    }
  }

  /** Lower the mix (e.g. while humming into the mic). 1 = normal. */
  duck(level: number) {
    if (!this.ctx || !this.duckNode) return;
    this.duckNode.gain.setTargetAtTime(level, this.ctx.currentTime, 0.05);
  }

  /** Context time of the next bar line (or now + small offset when stopped). */
  nextBarTime() {
    const ctx = this.ensureContext();
    if (!this.playing) return ctx.currentTime + 0.05;
    const barDur = 240 / this.bpm;
    const n = Math.ceil((ctx.currentTime + 0.05 - this.startTime) / barDur);
    return this.startTime + n * barDur;
  }

  stop() {
    if (!this.ctx || !this.playing) return;
    const now = this.ctx.currentTime;
    for (const rt of this.layers.values()) {
      if (rt.src && rt.srcGain) {
        rt.srcGain.gain.setTargetAtTime(0, now, 0.01);
        rt.src.stop(now + 0.06);
      }
      rt.src = null;
      rt.srcGain = null;
    }
    // decks with a song carry on from where they were on the next play
    const g = (now - this.startTime) / (240 / this.bpm);
    for (const c of Object.values(this.clocks)) {
      if (!c.set) continue;
      c.bar = Math.floor(deckBarAt(c, Math.max(c.at, g)));
      c.at = 0;
    }
    this.playing = false;
    if (this.scheduler) clearInterval(this.scheduler);
    this.scheduler = null;
    if (this.recording) this.stopRecording();
    this.emit();
  }

  toggle() {
    if (this.playing) this.stop();
    else void this.play(this.songOn() ? this.pendingStartBar : 0);
  }

  /** Current musical position in beats (latency compensated). */
  beat() {
    if (!this.ctx || !this.playing) return 0;
    const lat = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? this.ctx.baseLatency ?? 0;
    return Math.max(0, (this.ctx.currentTime - lat - this.startTime) / (60 / this.bpm));
  }

  /** 0..1 loudness of the master or one deck. */
  level(deck?: DeckId) {
    const a = deck ? this.decks[deck]?.analyser : this.analyser;
    if (!a) return 0;
    const buf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.min(1, Math.sqrt(sum / buf.length) * 2.2);
  }

  /* ---------- recording & export ---------- */

  startRecording() {
    const ctx = this.ensureContext();
    if (!this.recDest || this.recording || typeof MediaRecorder === "undefined") return false;
    const types = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(this.recDest.stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: rec.mimeType });
      const ext = rec.mimeType.includes("mp4") ? "m4a" : "webm";
      download(blob, `wavefunction-${stamp()}.${ext}`);
    };
    rec.start();
    this.recorder = rec;
    this.recording = true;
    void ctx.resume();
    if (!this.playing) void this.play();
    this.emit();
    return true;
  }

  stopRecording() {
    this.recorder?.stop();
    this.recorder = null;
    this.recording = false;
    this.emit();
  }

  /** Bounce the current mix (all decks, EQ, filter, crossfader) to a WAV file.
   *  In song mode the whole arrangement is rendered. */
  async exportWav(project: Project, bars = 8) {
    const song = project.mode === "song" && project.song ? project.song : null;
    if (song) bars = song.bars;
    const len = bars * barSamples(project.bpm);
    const barDur = 240 / project.bpm;
    const ctx = new OfflineAudioContext(2, len, SAMPLE_RATE);
    const master = ctx.createGain();
    master.gain.value = project.master * 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    const xf = crossfadeGains(project.crossfader);
    const all = [...project.decks.A.layers, ...project.decks.B.layers];
    const soloA = all.some((l) => l.solo);
    for (const id of ["A", "B"] as DeckId[]) {
      const deck = project.decks[id];
      const nodes = createDeck(ctx, master, false);
      applyDeck(nodes, deck, xf[id], ctx, true);
      for (const layer of deck.layers) {
        const data = this.layers.get(layer.id)?.data;
        if (!data) continue;
        const buf = ctx.createBuffer(1, data.length, SAMPLE_RATE);
        buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = ctx.createGain();
        const level = layerGainValue(layer, soloA, project.drums ?? 1);
        // a deck with its own song exports from where it stands now
        const clock = this.clocks[id];
        const fn: GateFn = song
          ? (b) => clipLevel(song, layer.id, b)
          : deckGate({ ...clock, at: 0, bar: Math.floor(this.deckPosition(id) ?? 0) }, layer.id);
        if (fn) {
          const curve = gateCurve(fn, 0, bars, bars * GATE_RES + 1).map((v) => v * level);
          g.gain.setValueCurveAtTime(curve, 0, bars * barDur - 0.001);
        } else {
          g.gain.value = level;
        }
        const p = ctx.createStereoPanner();
        p.pan.value = layer.pan;
        src.connect(g).connect(p).connect(nodes.input);
        src.start(0);
      }
    }
    const rendered = await ctx.startRendering();
    download(encodeWav(rendered), `wavefunction-${stamp()}.wav`);
  }

  /* ---------- audition (landing page) ---------- */

  async auditionFormula(formula: string, bpm = 124, bars = 2, params: Record<string, number> = {}): Promise<Float32Array | null> {
    const compiled = compile(formula);
    if (!compiled.ok) return null;
    const ctx = this.ensureContext();
    await ctx.resume();
    const length = bars * barSamples(bpm);
    const data = await new Promise<Float32Array | null>((resolve) =>
      renderer().request("__audition", { code: compiled.code, params, bpm, sr: SAMPLE_RATE, length }, (r) =>
        resolve(r.data ?? null),
      ),
    );
    if (!data) return null;
    this.stopAudition();
    const src = ctx.createBufferSource();
    src.buffer = this.toBuffer(data);
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.7;
    src.connect(gain).connect(this.master!);
    src.start();
    this.audition = { src, gain };
    this.auditionStart = ctx.currentTime;
    return data;
  }
  auditionStart = 0;

  /** Render several formulas, mix them and loop the result (song previews). */
  async auditionMix(
    layers: { formula: string; bars: number; volume: number; params: Record<string, number> }[],
    bpm: number,
    bars = 4,
  ): Promise<boolean> {
    const ctx = this.ensureContext();
    await ctx.resume();
    const length = bars * barSamples(bpm);
    const mix = new Float32Array(length);
    const token = ++this.mixToken;
    const parts = await Promise.all(
      layers.map((l, i) => {
        const compiled = compile(l.formula);
        if (!compiled.ok) return Promise.resolve(null);
        const len = Math.min(length, l.bars * barSamples(bpm));
        return new Promise<{ data: Float32Array; vol: number } | null>((resolve) =>
          renderer().request(`__mix${i}`, { code: compiled.code, params: l.params, bpm, sr: SAMPLE_RATE, length: len }, (r) =>
            resolve(r.data ? { data: r.data, vol: l.volume } : null),
          ),
        );
      }),
    );
    if (token !== this.mixToken) return false;
    for (const part of parts) {
      if (!part) continue;
      const { data, vol } = part;
      const g = vol * vol;
      for (let i = 0; i < length; i++) mix[i] += data[i % data.length] * g;
    }
    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(mix[i]));
    if (peak > 0.95) for (let i = 0; i < length; i++) mix[i] = Math.tanh(mix[i] / peak) * 0.9;
    this.stopAudition();
    const src = ctx.createBufferSource();
    src.buffer = this.toBuffer(mix);
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.8;
    src.connect(gain).connect(this.master!);
    src.start();
    this.audition = { src, gain };
    this.auditionStart = ctx.currentTime;
    return true;
  }
  private mixToken = 0;

  /** Play a rendered buffer (song previews). Returns the context time that sample 0 lines up with. */
  async auditionBuffer(data: Float32Array, sr: number, offsetSec = 0, onEnd?: () => void): Promise<number> {
    const ctx = this.ensureContext();
    await ctx.resume();
    this.stopAudition();
    const buf = ctx.createBuffer(1, data.length, sr);
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain).connect(this.master!);
    const at = ctx.currentTime + 0.03;
    src.start(at, Math.max(0, Math.min(offsetSec, buf.duration - 0.01)));
    const entry = { src, gain };
    src.onended = () => {
      if (this.audition === entry) {
        this.audition = null;
        onEnd?.();
      }
    };
    this.audition = entry;
    this.auditionStart = at - offsetSec;
    return this.auditionStart;
  }

  now() {
    return this.ctx?.currentTime ?? 0;
  }

  stopAudition() {
    if (!this.audition || !this.ctx) return;
    const { src, gain } = this.audition;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    src.stop(this.ctx.currentTime + 0.1);
    this.audition = null;
  }
}

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function encodeWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels;
  const len = buf.length;
  const bytes = 44 + len * ch * 2;
  const view = new DataView(new ArrayBuffer(bytes));
  const w = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  view.setUint32(4, bytes - 8, true);
  w(8, "WAVE");
  w(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, ch, true);
  view.setUint32(24, buf.sampleRate, true);
  view.setUint32(28, buf.sampleRate * ch * 2, true);
  view.setUint16(32, ch * 2, true);
  view.setUint16(34, 16, true);
  w(36, "data");
  view.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}

export const engine = new Engine();
