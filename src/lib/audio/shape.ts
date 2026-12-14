/**
 * Per-layer finishing applied to a rendered loop: Tone (a gentle low- or
 * high-pass) and Punch (a transient shaper). Both run over the loop twice so
 * the filter state at the loop point matches the start: no click on wrap.
 * Plain functions, so the studio, song previews and the MCP server share them.
 */

export interface ShapeOptions {
  /** -1 dark … 0 off … 1 thin */
  tone?: number;
  /** -1 soft … 0 off … 1 hard */
  punch?: number;
}

export function needsShape(o: ShapeOptions) {
  return Math.abs(o.tone ?? 0) > 0.005 || Math.abs(o.punch ?? 0) > 0.005;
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
