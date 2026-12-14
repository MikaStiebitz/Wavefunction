/**
 * Runtime helpers available inside formulas.
 *
 * Kept as a JavaScript *source string* so the exact same code runs on the
 * main thread (graphs, previews) and inside the render Web Worker, which is
 * created from a Blob and cannot import modules.
 */
export const HELPERS_SRC = /* js */ `
const TAU = Math.PI * 2;
function frac(x) { return x - Math.floor(x); }
function mod(a, b) { return b === 0 ? 0 : a - b * Math.floor(a / b); }
function imod(i, n) { i = Math.floor(i) % n; return i < 0 ? i + n : i; }
function sine(x) { return Math.sin(TAU * x); }
function tri(x) { x = x - Math.floor(x); return x < 0.5 ? 4 * x - 1 : 3 - 4 * x; }
function saw(x) { return 2 * (x - Math.floor(x)) - 1; }
function sqr(x, d) { if (d === undefined) d = 0.5; return x - Math.floor(x) < d ? 1 : -1; }
function hash(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967295 * 2 - 1;
}
function noise(x) { return hash(Math.floor(x)); }
function snoise(x) {
  const i = Math.floor(x); const f = x - i; const s = f * f * (3 - 2 * f);
  const a = hash(i), b = hash(i + 1);
  return a + (b - a) * s;
}
function clamp(x, a, b) { if (a === undefined) a = -1; if (b === undefined) b = 1; return x < a ? a : x > b ? b : x; }
function mix(a, b, k) { return a + (b - a) * k; }
function env(x, a, d) {
  if (x < 0) return 0;
  if (a > 0 && x < a) return x / a;
  return Math.exp(-(x - (a > 0 ? a : 0)) * d);
}
function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function byte(x) { return (((x | 0) & 255) / 127.5) - 1; }
function xor(a, b) { return (a | 0) ^ (b | 0); }
function drive(x, k) { if (!(k > 0)) return x; return Math.tanh(k * x) / Math.tanh(k); }
function fold(x) { const y = 0.25 * x + 0.25; return 4 * Math.abs(y - Math.round(y)) - 1; }
function crush(x, bits) { const q = Math.pow(2, bits); return Math.round(x * q) / q; }
function sgn(x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
// Sample bank: slot number → mono Float32Array at 48 kHz. Filled by the app.
const SAMPLES = [];
const SMP_SR = 48000;
function smp(slot, t) {
  const d = SAMPLES[slot | 0];
  if (!d || !(t >= 0)) return 0;
  const x = t * SMP_SR;
  const i = x | 0;
  if (i >= d.length - 1) return 0;
  const f = x - i;
  return d[i] + (d[i + 1] - d[i]) * f;
}
function smplen(slot) { const d = SAMPLES[slot | 0]; return d ? d.length / SMP_SR : 0; }
function __setSamples(bank) { SAMPLES.length = 0; for (const k in bank) SAMPLES[k] = bank[k]; }
function __addSamples(bank) { for (const k in bank) SAMPLES[k] = bank[k]; }
const HELPERS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos,
  atan: Math.atan, atan2: Math.atan2, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, log: Math.log, ln: Math.log, log2: Math.log2, log10: Math.log10,
  sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot, sign: sgn,
  frac, mod, imod, sine, tri, saw, sqr, noise, snoise, clamp, mix, env, mtof,
  byte, xor, drive, fold, crush, smp, smplen, __setSamples, __addSamples
};
`;

/** Names callable from formulas, with arity hints for error messages. */
export const FUNCTIONS: Record<string, { min: number; max: number; doc: string }> = {
  sin: { min: 1, max: 1, doc: "sine of x (radians)" },
  cos: { min: 1, max: 1, doc: "cosine of x (radians)" },
  tan: { min: 1, max: 1, doc: "tangent" },
  asin: { min: 1, max: 1, doc: "arc sine" },
  acos: { min: 1, max: 1, doc: "arc cosine" },
  atan: { min: 1, max: 1, doc: "arc tangent" },
  atan2: { min: 2, max: 2, doc: "atan2(y, x)" },
  sinh: { min: 1, max: 1, doc: "hyperbolic sine" },
  cosh: { min: 1, max: 1, doc: "hyperbolic cosine" },
  tanh: { min: 1, max: 1, doc: "soft saturation" },
  exp: { min: 1, max: 1, doc: "e to the x" },
  log: { min: 1, max: 1, doc: "natural log" },
  ln: { min: 1, max: 1, doc: "natural log" },
  log2: { min: 1, max: 1, doc: "log base 2" },
  log10: { min: 1, max: 1, doc: "log base 10" },
  sqrt: { min: 1, max: 1, doc: "square root" },
  abs: { min: 1, max: 1, doc: "absolute value" },
  floor: { min: 1, max: 1, doc: "round down ⌊x⌋" },
  ceil: { min: 1, max: 1, doc: "round up ⌈x⌉" },
  round: { min: 1, max: 1, doc: "nearest integer" },
  min: { min: 2, max: 8, doc: "smallest argument" },
  max: { min: 2, max: 8, doc: "largest argument" },
  pow: { min: 2, max: 2, doc: "pow(a, b) = a^b" },
  hypot: { min: 2, max: 4, doc: "√(a²+b²)" },
  sign: { min: 1, max: 1, doc: "−1, 0 or 1" },
  frac: { min: 1, max: 1, doc: "fractional part {x}" },
  mod: { min: 2, max: 2, doc: "positive modulo" },
  sine: { min: 1, max: 1, doc: "sine wave, x in cycles" },
  tri: { min: 1, max: 1, doc: "triangle wave, x in cycles" },
  saw: { min: 1, max: 1, doc: "sawtooth wave, x in cycles" },
  sqr: { min: 1, max: 2, doc: "square wave sqr(x, duty)" },
  noise: { min: 1, max: 1, doc: "white noise: noise(n)" },
  snoise: { min: 1, max: 1, doc: "smooth noise" },
  clamp: { min: 1, max: 3, doc: "clamp(x, lo, hi)" },
  mix: { min: 3, max: 3, doc: "mix(a, b, k) blend" },
  env: { min: 3, max: 3, doc: "env(t, attack, decay)" },
  mtof: { min: 1, max: 1, doc: "MIDI note → Hz" },
  byte: { min: 1, max: 1, doc: "bytebeat: 8-bit → ±1" },
  xor: { min: 2, max: 2, doc: "bitwise xor" },
  drive: { min: 2, max: 2, doc: "drive(x, k) saturation" },
  fold: { min: 1, max: 1, doc: "wavefolder" },
  crush: { min: 2, max: 2, doc: "crush(x, bits)" },
  smp: { min: 2, max: 2, doc: "smp(slot, t): your sample at time t (s)" },
  smplen: { min: 1, max: 1, doc: "length of a sample in seconds" },
  seq: { min: 2, max: 64, doc: "seq(i, a, b, …) picks by index" },
  sum: { min: 4, max: 4, doc: "sum(k, from, to, expr) = Σ" },
};

export type HelperTable = Record<string, (...args: number[]) => number> & {
  __setSamples: (bank: Record<number, Float32Array>) => void;
  /** Adds slots without clearing the others (song previews put their vocals on high slots). */
  __addSamples: (bank: Record<number, Float32Array>) => void;
};

let cached: HelperTable | null = null;
/** Main-thread helper table (built from the same source as the worker). */
export function getHelpers(): HelperTable {
  if (!cached) {
    cached = new Function(`${HELPERS_SRC}; return HELPERS;`)() as HelperTable;
  }
  return cached;
}
