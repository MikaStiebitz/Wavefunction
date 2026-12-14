/**
 * Hum-to-notes: YIN pitch detection, then quantisation onto the 16-step grid.
 */

const DS = 3; // 48 kHz → 16 kHz before analysis keeps YIN fast

/** YIN fundamental-frequency estimate for one frame. Returns Hz or 0. */
export function yin(frame: Float32Array, sr: number, minHz = 65, maxHz = 1000, threshold = 0.15): number {
  const tauMin = Math.floor(sr / maxHz);
  const tauMax = Math.min(Math.floor(sr / minHz), Math.floor(frame.length / 2));
  const w = frame.length - tauMax;
  if (w <= 0) return 0;
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const diff = frame[i] - frame[i + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  // cumulative mean normalised difference
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    run += d[tau];
    d[tau] = run > 0 ? (d[tau] * tau) / run : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return 0;
  // parabolic interpolation around the minimum
  const a = d[tau - 1] ?? d[tau];
  const b = d[tau];
  const c = d[tau + 1] ?? d[tau];
  const den = a + c - 2 * b;
  const shift = den !== 0 ? (a - c) / (2 * den) : 0;
  return sr / (tau + shift);
}

function downsample(x: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(x.length / DS));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = 0; k < DS; k++) s += x[i * DS + k];
    out[i] = s / DS;
  }
  return out;
}

export interface HumResult {
  steps: (number | null)[];
  len: number[];
  /** how many of the 16 steps had a clear pitch */
  voiced: number;
}

/**
 * Turn a recording that spans exactly 16 steps into notes relative to `root`
 * (folded into the 0..12 range of the piano roll).
 */
export function humToNotes(audio: Float32Array, sr: number, root: number): HumResult {
  const x = downsample(audio);
  const fsr = sr / DS;
  const frameLen = 1024;
  const hop = 160; // 10 ms
  const frames: { t: number; midi: number; rms: number }[] = [];
  let maxRms = 0;
  for (let s = 0; s + frameLen <= x.length; s += hop) {
    const f = x.subarray(s, s + frameLen);
    let e = 0;
    for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    const rms = Math.sqrt(e / f.length);
    maxRms = Math.max(maxRms, rms);
    const hz = rms > 0.004 ? yin(f, fsr) : 0;
    frames.push({ t: (s + frameLen / 2) / fsr, midi: hz > 0 ? 69 + 12 * Math.log2(hz / 440) : NaN, rms });
  }
  const dur = x.length / fsr;
  const stepDur = dur / 16;
  const gate = Math.max(0.006, maxRms * 0.18);

  const pitch: (number | null)[] = [];
  for (let i = 0; i < 16; i++) {
    const inStep = frames.filter((f) => f.t >= i * stepDur && f.t < (i + 1) * stepDur);
    const voiced = inStep.filter((f) => f.rms > gate && Number.isFinite(f.midi));
    if (!inStep.length || voiced.length / inStep.length < 0.4) {
      pitch.push(null);
      continue;
    }
    const sorted = voiced.map((f) => f.midi).sort((a, b) => a - b);
    let rel = Math.round(sorted[Math.floor(sorted.length / 2)]) - root;
    while (rel < 0) rel += 12;
    while (rel > 12) rel -= 12;
    pitch.push(rel);
  }

  // A new note starts where the pitch changes or a note follows a rest.
  const steps: (number | null)[] = Array(16).fill(null);
  const len: number[] = Array(16).fill(0);
  let i = 0;
  while (i < 16) {
    const p = pitch[i];
    if (p === null) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < 16 && pitch[j] === p) j++;
    steps[i] = p;
    len[i] = j - i;
    i = j;
  }
  return { steps, len, voiced: pitch.filter((p) => p !== null).length };
}
