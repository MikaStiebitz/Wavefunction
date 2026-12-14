/**
 * Formula builders: instruments that follow a chord progression. Each one
 * returns plain formula text (usually a 4-bar loop, one chord per bar), so
 * whatever they make can still be read and edited by hand.
 */

/** Chord roots per bar (semitones), the third (3 minor, 4 major) and optionally the seventh (10 or 11). */
export interface Prog {
  c: number[];
  q: number[];
  s?: number[];
}

const tup = (xs: number[]) => `(${xs.join(", ")})`;
const progLines = (p: Prog) => `c = ${tup(p.c)}\nq = ${tup(p.q)}`;
const seventh = (p: Prog) => p.s ?? p.q.map((q) => (q === 3 ? 10 : 11));

export type Osc = "sqr" | "pulse" | "saw" | "tri" | "sine" | "fm" | "soft";
/** An oscillator on frequency f at time tv (t, or a wobbling clock). */
const osc = (w: Osc, f = "f", tv = "t") =>
  ({
    sqr: `sqr(${f}·${tv}, 0.25)`,
    pulse: `sqr(${f}·${tv}, 0.5)`,
    saw: `saw(${f}·${tv})`,
    tri: `tri(${f}·${tv})`,
    sine: `sin(2π·${f}·${tv})`,
    fm: `sin(2π·${f}·${tv} + 1.4·sin(4π·${f}·${tv}))`,
    soft: `(sin(2π·${f}·${tv}) + 0.22·sin(4π·${f}·${tv}) + 0.06·sin(6π·${f}·${tv}))`,
  })[w];

const pad16 = (pat: string) => pat.padEnd(16, ".").slice(0, 16).split("");
const gateTuple = (gates: string) => tup(pad16(gates).map((c) => (c === "." ? 0 : 1)));

/**
 * For a 16-step pattern: how many steps since the last hit (so a note keeps
 * ringing over rests) and how many until the next one (so it can fade out
 * just before it, instead of being cut off with a click). Wraps around.
 */
function voice(hit: boolean[]) {
  const N = hit.length;
  const age = hit.map((_, i) => {
    for (let k = 0; k < N; k++) if (hit[(i - k + N) % N]) return k;
    return 0;
  });
  const next = hit.map((_, i) => {
    for (let k = 1; k <= N; k++) if (hit[(i + k) % N]) return k;
    return N;
  });
  const from = hit.map((_, i) => (i - age[i] + N) % N);
  return { age, next, from };
}

/** Clock with a slow tape wobble: its speed swings by ±depth at `rate` Hz (integrated, so pitch never drifts away). */
const wowClock = (depth: number, rate: number) => `t - ${(depth / (2 * Math.PI * rate)).toFixed(6)}·cos(2π·${rate}·t)`;

const DEG: Record<string, [number, number]> = { "0": [0, 0], "3": [0, 1], "5": [7, 0], "7": [10, 0], "8": [12, 0], t: [12, 1], f: [19, 0], h: [24, 0] };

/**
 * Notes from a pattern of chord degrees that ring on over rests, fade out
 * just before the next note and get a short release after their 16th.
 */
function heldDegrees(pat: string) {
  const ch = pad16(pat);
  const { age, next, from } = voice(ch.map((c) => c !== "."));
  const deg = (i: number) => DEG[ch[from[i]]] ?? [0, 0];
  return {
    lines: `a = ${tup(ch.map((_, i) => deg(i)[0]))}\nv = ${tup(ch.map((_, i) => deg(i)[1]))}\nh = ${tup(age)}\nd = ${tup(next)}\nu = ts + h[step]·15/bpm\nl = max(u - 15/bpm, 0)`,
    /** fade-in, and fade-out before the next note */
    edges: "(1 - e^(-500·u))·clamp((d[step]·15/bpm - ts)·150, 0, 1)",
    silent: !ch.some((c) => c !== "."),
  };
}

/** Arpeggio over the chord of each bar. pat: 16 degrees (0 root, 3 third, 5 fifth, 7 seventh, 8 octave, t tenth, f twelfth, h two octaves, . rest). */
export function arp(p: Prog, base: number, pat: string, w: Osc, level = 0.16, decay = 10, release = 30): string {
  const hd = heldDegrees(pat);
  if (hd.silent) return "y = 0";
  return `${progLines(p)}\n${hd.lines}\nm = ${base} + c[bar] + a[step] + q[bar]·v[step]\nf = mtof(m)\ny = ${level}·${osc(w)}·e^(-${decay}·u)·e^(-${release}·l)·${hd.edges}`;
}

/** A sustained chord per bar that swells in and fades just before the next chord. */
export function pad(p: Prog, base: number, w: Osc = "tri", level = 0.09, swell = 1.5): string {
  return `${progLines(p)}\nr = ${base} + c[bar]\nu = mod(beat, 4)·60/bpm\nh = ${osc(w, "mtof(r)")} + ${osc(w, "mtof(r + q[bar])·1.003")} + ${osc(w, "mtof(r + 7)·0.997")} + 0.7·sin(2π·mtof(r - 12)·t)\ny = ${level}·h·(1 - e^(-${swell}·u))·clamp((240/bpm - u)·25, 0, 1)`;
}

/** Fade-in where a gated run starts and fade-out where it ends, so gated notes don't click. */
function gateEdges(gates: string) {
  const g = pad16(gates).map((c) => c !== ".");
  const st = g.map((on, i) => (on && !g[(i + 15) % 16] ? 1 : 0));
  const en = g.map((on, i) => (on && !g[(i + 1) % 16] ? 1 : 0));
  return { lines: `o = ${tup(st)}\nk = ${tup(en)}`, factor: "(1 - o[step]·e^(-400·ts))·(1 - k[step]·e^(-400·(15/bpm - ts)))" };
}

/** Bass on the chord root. gates: 16 × (x hit, . rest); env: ts per 16th, t8 per 8th, tb per beat. */
export function bass(p: Prog, base: number, gates: string, w: "sine" | "saw" | "sqr" | "fm" = "sine", level = 0.5, decay = 7, env: "ts" | "t8" | "tb" = "ts", grit = 1.8): string {
  const body = w === "sine" ? "sin(2π·f·t) + 0.3·saw(f·t)" : w === "saw" ? "saw(f·t) + 0.6·sin(2π·f·t)" : w === "sqr" ? "sqr(f·t, 0.5) + 0.5·sin(2π·f·t)" : "sin(2π·f·t + 2·sin(2π·f·t))";
  const ed = gateEdges(gates);
  return `c = ${tup(p.c)}\ng = ${gateTuple(gates)}\n${ed.lines}\nf = mtof(${base} + c[bar])\ny = ${level}·g[step]·drive(${body}, ${grit})·e^(-${decay}·${env})·${ed.factor}`;
}

/** Chord stabs on a rhythm. */
export function stab(p: Prog, base: number, gates: string, w: Osc = "saw", level = 0.12, decay = 14): string {
  const ed = gateEdges(gates);
  return `${progLines(p)}\ng = ${gateTuple(gates)}\n${ed.lines}\nr = ${base} + c[bar]\nh = ${osc(w, "mtof(r)")} + ${osc(w, "mtof(r + q[bar])")} + ${osc(w, "mtof(r + 7)")}\ny = ${level}·g[step]·h·e^(-${decay}·ts)·(1 - e^(-400·ts))·${ed.factor}`;
}

/** Wobble bass: an LFO on drive and fold, synced to the beat. */
export function wobble(p: Prog, base: number, rate: number, level = 0.4): string {
  return `c = ${tup(p.c)}\nf = mtof(${base} + c[bar])\nw = 0.5 + 0.5·sin(2π·${rate}·beat)\ny = ${level}·drive(fold((saw(f·t) + sqr(0.5·f·t, 0.5))·(0.4 + 1.8·w)), 2)`;
}

/* ------------------------------------------------------------------ */
/* Lo-fi instruments: warm, dark, a little wobbly                      */
/* ------------------------------------------------------------------ */

/**
 * Electric piano: rootless jazz voicings (third, fifth, seventh, ninth) from
 * a soft FM tone, gentle tremolo and an integrated tape wobble. The chord
 * rings until just before the next strike. gates: strikes, 16 per bar.
 */
export function keys(p: Prog, base: number, gates = "x.......x.......", level = 0.06, decay = 1.6, wobble = 0.0025): string {
  const { age, next } = voice(pad16(gates).map((c) => c !== "."));
  const note = (iv: string) => `mtof(r + ${iv})`;
  const tone = (iv: string, amp = 1) => `${amp === 1 ? "" : `${amp}·`}sin(2π·${note(iv)}·z + b·sin(2π·${note(iv)}·z))`;
  return `${progLines(p)}\ns = ${tup(seventh(p))}\nh = ${tup(age)}\nd = ${tup(next)}
u = ts + h[step]·15/bpm
z = ${wowClock(wobble, 0.35)}
r = ${base} + c[bar]
b = 0.55·e^(-6u)
v = ${tone("q[bar]")} + ${tone("7", 0.8)} + ${tone("s[bar]")} + ${tone("14", 0.6)}
y = ${level}·v·(0.9 + 0.1·sin(2π·4·t))·e^(-${decay}·u)·(1 - e^(-250·u))·clamp((d[step]·15/bpm - ts)·60, 0, 1)`;
}

/** Plucked jazz guitar: a few harmonics that die away at different speeds, on arpeggio degrees. */
export function guitar(p: Prog, base: number, pat: string, level = 0.1, decay = 3.5): string {
  const hd = heldDegrees(pat);
  if (hd.silent) return "y = 0";
  return `${progLines(p)}\n${hd.lines}\nf = mtof(${base} + c[bar] + a[step] + q[bar]·v[step])
y = ${level}·(sin(2π·f·t) + 0.45·sin(4π·f·t)·e^(-7u) + 0.18·sin(6π·f·t)·e^(-14u))·e^(-${decay}·u)·${hd.edges}`;
}

/** Music box: high sine bells with a soft inharmonic shimmer that rings on. */
export function musicBox(p: Prog, base: number, pat: string, level = 0.07): string {
  const hd = heldDegrees(pat);
  if (hd.silent) return "y = 0";
  return `${progLines(p)}\n${hd.lines}\nf = mtof(${base} + c[bar] + a[step] + q[bar]·v[step])
y = ${level}·(sin(2π·f·t) + 0.22·sin(2π·2.76·f·t)·e^(-10u))·e^(-3·u)·${hd.edges}`;
}

/** Held bass for slow music: the note sustains until just before the next one. */
export function softBass(p: Prog, base: number, gates: string, level = 0.4, decay = 1.2): string {
  const { age, next } = voice(pad16(gates).map((c) => c !== "."));
  return `c = ${tup(p.c)}\nh = ${tup(age)}\nd = ${tup(next)}\nu = ts + h[step]·15/bpm\nf = mtof(${base} + c[bar])
y = ${level}·(sin(2π·f·t) + 0.16·sin(4π·f·t))·e^(-${decay}·u)·(1 - e^(-150·u))·clamp((d[step]·15/bpm - ts)·80, 0, 1)`;
}

export type DustyDrum = "kick" | "snare" | "brush" | "hat" | "shaker" | "rim";
const DUSTY: Record<DustyDrum, string> = {
  // a round kick: pitch falls from ~95 Hz to 44 Hz, gently saturated
  kick: "0.9·drive(sin(2π·(44·u + 51·(1 - e^(-28u))/28))·e^(-6u), 1.3)",
  // a tone and smoothed noise: snoise is darker than white noise
  snare: "0.45·sin(2π·185·u)·e^(-22u) + 0.6·snoise(u·4800)·e^(-12u)",
  brush: "0.5·snoise(u·6500)·(1 - e^(-70u))·e^(-10u)",
  hat: "(snoise(u·15000) - 0.6·snoise(u·5000))·e^(-50u)",
  shaker: "0.8·snoise(u·11000)·(1 - e^(-120u))·e^(-30u)",
  rim: "0.6·sin(2π·1650·u)·e^(-80u) + 0.5·sin(2π·540·u)·e^(-45u)",
};

/**
 * Soft, dark drums for lo-fi. pat: 16 steps, X accent, x soft, . rest.
 * swing delays every second 16th by that fraction of a step.
 */
export function dusty(kind: DustyDrum, pat: string, level = 0.5, swing = 0): string {
  const ch = pad16(pat);
  const { age, from } = voice(ch.map((c) => c !== "."));
  const vel = ch.map((_, i) => (ch[from[i]] === "X" ? 1 : 0.6));
  const dly = ch.map((_, i) => (from[i] % 2 === 1 ? swing : 0));
  return `h = ${tup(age)}\nw = ${tup(vel)}\nd = ${tup(dly)}\nu = ts + (h[step] - d[step])·15/bpm\ny = u < 0 ? 0 : ${level}·w[step]·(${DUSTY[kind]})·(1 - e^(-800·u))`;
}

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midi(tok: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(tok);
  if (!m) throw new Error(`Bad note "${tok}"`);
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

/**
 * A melody in 8th notes from MIDI numbers (null rests, "-" holds the previous
 * note). Notes ring into rests with a short release and fade out just before
 * the next note. wobble: tape wobble depth (0.002 is subtle).
 */
export function melodyFrom(notes: (number | null | "-")[], w: Osc = "pulse", level = 0.16, decay = 2.2, wobble = 0, attack = 300): string {
  const N = notes.length;
  const start = notes.map((t) => typeof t === "number");
  if (!start.some(Boolean)) return "y = 0";
  const { age, next, from } = voice(start);
  // how many 8ths each note is held for: itself plus following "-"
  const held = notes.map((_, i) => {
    let len = 1;
    while (notes[(from[i] + len) % N] === "-" && len < N) len++;
    return len;
  });
  const pitch = notes.map((_, i) => notes[from[i]] as number);
  const clock = wobble ? wowClock(wobble, 0.5) : "t";
  return `p = ${tup(pitch)}\no = ${tup(age)}\nh = ${tup(held)}\nd = ${tup(next)}\nk = p[step/2]\nf = mtof(k)\nz = ${clock}
u = t8 + o[step/2]·30/bpm
l = max(u - h[step/2]·30/bpm, 0)
y = ${level}·${osc(w, "f", "z")}·e^(-${decay}·u)·e^(-14·l)·(1 - e^(-${attack}·u))·clamp((d[step/2]·30/bpm - t8)·120, 0, 1)`;
}

/** A melody in 8th notes written as note names: "A4 - C5 . E5 …" (- holds, . rests). 8, 16 or 32 tokens. */
export function melody(notes: string, w: Osc = "pulse", level = 0.16, decay = 2.2, wobble = 0): string {
  return melodyFrom(
    notes
      .trim()
      .split(/\s+/)
      .map((t) => (t === "-" ? "-" : t === "." ? null : midi(t))),
    w,
    level,
    decay,
    wobble,
  );
}

/** A 4-bar noise riser. */
export const RISER = "u = t/(960/bpm)\ny = 0.28·u^2·noise(t·(1500 + 16000·u))";
/** Vinyl: a few soft pops a second over a warm, dark hiss. */
export const VINYL = "c = noise(t·320) > 0.975 ? 0.05·snoise(t·22000)·noise(t·320 + 9) : 0\ny = c + 0.007·snoise(t·8000)";
/** Wind: smoothed noise that breathes. */
export const WIND = "y = 0.22·snoise(t·900)·(0.6 + 0.4·sin(2π·t/7))·snoise(t·0.6 + 3)";
/** Rain on a window: a soft wash plus gentle drops. */
export const RAIN = "h = 0.035·snoise(t·2200)·(0.8 + 0.2·snoise(t·0.3))\nd = noise(t·260) > 0.95 ? 0.03·snoise(t·7000)·noise(t·260 + 5) : 0\ny = h + d";
/** Tape hiss with a slow wow. */
export const TAPE = "y = 0.01·snoise(t·9000)·(0.75 + 0.25·sin(2π·0.25·t))";

/* progressions (minor unless noted) */
export const DARK: Prog = { c: [0, 0, 8, 7], q: [3, 3, 4, 4] };
export const EPIC: Prog = { c: [0, 8, 3, 10], q: [3, 4, 4, 4] };
export const SAD: Prog = { c: [0, 10, 8, 7], q: [3, 4, 4, 4] };
export const DEEP: Prog = { c: [0, 5, 3, 7], q: [3, 3, 4, 3] };
export const POP: Prog = { c: [0, 7, 9, 5], q: [4, 4, 3, 4] }; // major I V vi IV
export const HERO: Prog = { c: [0, 5, 7, 5], q: [4, 4, 4, 4] }; // major I IV V IV
export const COZY: Prog = { c: [0, 9, 5, 7], q: [4, 3, 4, 4] }; // major I vi IV V
export const DRONE: Prog = { c: [0, 0, 0, 0], q: [3, 3, 3, 3] };
export const HOVER: Prog = { c: [0, 3, 0, 10], q: [3, 4, 3, 4] };

/* jazzy seventh-chord progressions for lo-fi */
export const LOFI_PROGS: { name: string; prog: Prog }[] = [
  { name: "ii–V–I–vi", prog: { c: [2, 7, 0, 9], q: [3, 4, 4, 3], s: [10, 10, 11, 10] } },
  { name: "I–vi–ii–V", prog: { c: [0, 9, 2, 7], q: [4, 3, 3, 4], s: [11, 10, 10, 10] } },
  { name: "IV–iii–ii–I", prog: { c: [5, 4, 2, 0], q: [4, 3, 3, 4], s: [11, 10, 10, 11] } },
  { name: "i–iv–VII–III", prog: { c: [0, 5, 10, 3], q: [3, 3, 4, 4], s: [10, 10, 10, 11] } },
  { name: "vi–IV–I–V", prog: { c: [9, 5, 0, 7], q: [3, 4, 4, 4], s: [10, 11, 11, 10] } },
  { name: "i–VI–iv–v", prog: { c: [0, 8, 5, 7], q: [3, 4, 3, 3], s: [10, 11, 10, 10] } },
];
