/**
 * Per-layer finishing applied to a rendered loop: Tone (a gentle low- or
 * high-pass), Punch (a transient shaper), Echo (a tempo-synced delay) and
 * Space (a reverb). Each one runs over the loop more than once so its state
 * at the loop point matches the start: tails wrap round, no click on wrap.
 * Plain functions, so the studio, song previews and the MCP server share them.
 */

export interface ShapeOptions {
  /** -1 dark … 0 off … 1 thin */
  tone?: number;
  /** -1 soft … 0 off … 1 hard */
  punch?: number;
  /** 0 off … 1 loud echo with long feedback */
  echo?: number;
  /** echo time in 16th steps (3 = dotted eighth) */
  echoTime?: number;
  /** 0 dry … 1 big room */
  space?: number;
  /** samples per 16th step at the tempo the loop plays at (for Echo) */
  step?: number;
}

/** The finishing fields a layer may carry. */
export interface LayerFinishFields {
  tone?: number;
  punch?: number;
  echo?: number;
  echoTime?: number;
  space?: number;
}

export const ECHO_TIMES = [1, 2, 3, 4, 6, 8] as const;

export function layerShape(l: LayerFinishFields, bpm: number, sr: number): ShapeOptions {
  return { tone: l.tone ?? 0, punch: l.punch ?? 0, echo: l.echo ?? 0, echoTime: l.echoTime ?? 3, space: l.space ?? 0, step: (sr * 15) / bpm };
}

/** Changes whenever the finishing would sound different. */
export function shapeKey(o: ShapeOptions) {
  return `${o.tone ?? 0}|${o.punch ?? 0}|${o.echo ?? 0}|${o.echoTime ?? 3}|${o.space ?? 0}|${Math.round(o.step ?? 0)}`;
}

export function needsShape(o: ShapeOptions) {
  return [o.tone, o.punch, o.echo, o.space].some((v) => Math.abs(v ?? 0) > 0.005);
}

/** Cutoff used by Tone, for labels. */
export function toneCutoff(tone: number) {
  return tone < 0 ? 18000 * Math.pow(380 / 18000, -tone) : 20 * Math.pow(1600 / 20, tone);
}

/** Returns a new array; the input is left alone. */
export function shapeLoop(data: Float32Array, sr: number, o: ShapeOptions): Float32Array {
  const out = data.slice();
  const tone = o.tone ?? 0;
  const punch = o.punch ?? 0;
  if (Math.abs(punch) > 0.005) transient(out, sr, punch);
  if (Math.abs(tone) > 0.005) biquad(out, sr, tone < 0 ? "low" : "high", toneCutoff(tone));
  const echoAmt = o.echo ?? 0;
  if (echoAmt > 0.005 && o.step) echo(out, sr, echoAmt, (o.echoTime ?? 3) * o.step);
  if ((o.space ?? 0) > 0.005) reverb(out, sr, o.space!);
  // filters can overshoot a full-scale input: round it off instead of clipping
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    if (v > 0.9 || v < -0.9) out[i] = Math.sign(v) * (0.9 + 0.1 * Math.tanh((Math.abs(v) - 0.9) / 0.1));
  }
  return out;
}

function biquad(x: Float32Array, sr: number, kind: "low" | "high", fc: number) {
  const w = (2 * Math.PI * Math.min(fc, sr * 0.45)) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b1 = (kind === "low" ? 1 - cos : -(1 + cos)) / a0;
  const b0 = (kind === "low" ? (1 - cos) / 2 : (1 + cos) / 2) / a0;
  const b2 = b0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  // pass 1 only settles the state at the loop point
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = v;
      y2 = y1;
      y1 = y;
      if (pass === 1) x[i] = y;
    }
  }
}

/** Fast and slow envelope followers; their ratio marks the start of each hit. */
function transient(x: Float32Array, sr: number, amount: number) {
  const coef = (sec: number) => Math.exp(-1 / (sr * sec));
  const fa = coef(0.0006), fr = coef(0.05);
  const sa = coef(0.025), sRel = coef(0.05);
  const k = amount * 1.6;
  let fast = 0, slow = 0;
  const gains = new Float32Array(x.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i]);
      fast = a > fast ? fa * fast + (1 - fa) * a : fr * fast + (1 - fr) * a;
      slow = a > slow ? sa * slow + (1 - sa) * a : sRel * slow + (1 - sRel) * a;
      if (pass === 1) {
        const ratio = (fast + 1e-4) / (slow + 1e-4);
        gains[i] = Math.min(3, Math.max(0.15, Math.pow(ratio, k)));
      }
    }
  }
  // smooth the gain a little so it never buzzes
  const sm = coef(0.002);
  let g = gains[x.length - 1] || 1;
  for (let i = 0; i < x.length; i++) {
    g = sm * g + (1 - sm) * gains[i];
    const v = x[i] * g;
    x[i] = v > 1 || v < -1 ? Math.tanh(v) : v;
  }
}

/** Number of passes over a loop of n samples until a tail of t60 seconds has died away. */
const passesFor = (n: number, sr: number, t60: number, max: number) => Math.max(2, Math.min(max, Math.ceil((t60 * sr) / n) + 1));

/**
 * Tempo-synced echo. The repeats lose their lows (so the kick doesn't pile
 * up) and get darker every time round, like a tape or analog delay.
 */
function echo(x: Float32Array, sr: number, amount: number, delay: number) {
  const n = x.length;
  const d = Math.max(1, Math.round(delay));
  const fb = 0.3 + 0.42 * amount;
  const mix = 0.22 + 0.4 * amount;
  const lpK = 1 - Math.exp((-2 * Math.PI * 3400) / sr);
  const hpK = 1 - Math.exp((-2 * Math.PI * 160) / sr);
  const ring = new Float32Array(d);
  const wet = new Float32Array(n);
  // repeats fall by fb every d samples: run until they are below -60 dB
  const t60 = ((Math.log(1e-3) / Math.log(fb)) * d) / sr;
  const passes = passesFor(n, sr, t60, 8);
  let w = 0, lp = 0, low = 0;
  for (let pass = 0; pass < passes; pass++) {
    const last = pass === passes - 1;
    for (let i = 0; i < n; i++) {
      lp += lpK * (ring[w] - lp);
      const v = x[i];
      low += hpK * (v - low);
      ring[w] = v - low + fb * lp;
      if (++w === d) w = 0;
      if (last) wet[i] = lp;
    }
  }
  for (let i = 0; i < n; i++) x[i] += mix * wet[i];
}

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASS = [556, 441, 341, 225];

/**
 * A Schroeder–Moorer room (the Freeverb layout): eight damped combs in
 * parallel, four allpasses in series. The send is high-passed, so lows stay
 * dry and tight under the kick.
 */
function reverb(x: Float32Array, sr: number, amount: number) {
  const n = x.length;
  const scale = sr / 44100;
  const room = 0.78 + 0.16 * amount;
  const damp = 0.32;
  const pre = Math.round(sr * 0.012);
  const combs = COMBS.map((l) => ({ buf: new Float32Array(Math.round(l * scale)), i: 0, f: 0 }));
  const aps = ALLPASS.map((l) => ({ buf: new Float32Array(Math.round(l * scale)), i: 0 }));
  const preBuf = new Float32Array(pre + 1);
  const hpK = 1 - Math.exp((-2 * Math.PI * 200) / sr);
  const wet = new Float32Array(n);
  const avg = COMBS.reduce((a, b) => a + b, 0) / COMBS.length / 44100;
  const t60 = (avg * 3) / -Math.log10(room);
  const passes = passesFor(n, sr, t60, 6);
  let pw = 0, low = 0;
  for (let pass = 0; pass < passes; pass++) {
    const last = pass === passes - 1;
    for (let i = 0; i < n; i++) {
      const v = x[i];
      low += hpK * (v - low);
      const inp = preBuf[pw];
      preBuf[pw] = (v - low) * 0.015;
      if (++pw === preBuf.length) pw = 0;
      let s = 0;
      for (const c of combs) {
        const o = c.buf[c.i];
        c.f = o * (1 - damp) + c.f * damp;
        c.buf[c.i] = inp + c.f * room;
        if (++c.i === c.buf.length) c.i = 0;
        s += o;
      }
      for (const a of aps) {
        const b = a.buf[a.i];
        a.buf[a.i] = s + b * 0.5;
        s = b - s;
        if (++a.i === a.buf.length) a.i = 0;
      }
      if (last) wet[i] = s;
    }
  }
  const mix = 3.2 * amount;
  for (let i = 0; i < n; i++) x[i] += mix * wet[i];
}
