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

export type Osc = "sqr" | "pulse" | "saw" | "tri" | "sine" | "fm";
const osc = (w: Osc, f = "f") =>
  ({
    sqr: `sqr(${f}·t, 0.25)`,
    pulse: `sqr(${f}·t, 0.5)`,
    saw: `saw(${f}·t)`,
    tri: `tri(${f}·t)`,
    sine: `sin(2π·${f}·t)`,
    fm: `sin(2π·${f}·t + 1.4·sin(4π·${f}·t))`,
  })[w];

const gateTuple = (gates: string) =>
  tup(
    gates
      .padEnd(16, ".")
      .slice(0, 16)
      .split("")
      .map((c) => (c === "." ? 0 : 1)),
  );

const DEG: Record<string, [number, number]> = { "0": [0, 0], "3": [0, 1], "5": [7, 0], "7": [10, 0], "8": [12, 0], t: [12, 1], f: [19, 0], h: [24, 0] };

/** Arpeggio over the chord of each bar. pat: 16 degrees (0 root, 3 third, 5 fifth, 7 seventh, 8 octave, t tenth, f twelfth, h two octaves, . rest). */
export function arp(p: Prog, base: number, pat: string, w: Osc, level = 0.16, decay = 10): string {
  const ch = pat.padEnd(16, ".").slice(0, 16).split("");
  const a = ch.map((c) => (DEG[c] ?? [0, 0])[0]);
  const v = ch.map((c) => (DEG[c] ?? [0, 0])[1]);
  const g = ch.map((c) => (c === "." ? 0 : 1));
  return `${progLines(p)}\na = ${tup(a)}\nv = ${tup(v)}\ng = ${tup(g)}\nm = ${base} + c[bar] + a[step] + q[bar]·v[step]\nf = mtof(m)\ny = ${level}·g[step]·${osc(w)}·e^(-${decay}·ts)`;
}

/** A sustained chord per bar that swells in. */
export function pad(p: Prog, base: number, w: Osc = "tri", level = 0.09, swell = 1.5): string {
  return `${progLines(p)}\nr = ${base} + c[bar]\nu = mod(beat, 4)·60/bpm\nh = ${osc(w, "mtof(r)")} + ${osc(w, "mtof(r + q[bar])·1.003")} + ${osc(w, "mtof(r + 7)·0.997")} + 0.7·sin(2π·mtof(r - 12)·t)\ny = ${level}·h·(1 - e^(-${swell}·u))`;
}

/** Bass on the chord root. gates: 16 × (x hit, . rest); env: ts per 16th, t8 per 8th, tb per beat. */
export function bass(p: Prog, base: number, gates: string, w: "sine" | "saw" | "sqr" | "fm" = "sine", level = 0.5, decay = 7, env: "ts" | "t8" | "tb" = "ts", grit = 1.8): string {
  const body = w === "sine" ? "sin(2π·f·t) + 0.3·saw(f·t)" : w === "saw" ? "saw(f·t) + 0.6·sin(2π·f·t)" : w === "sqr" ? "sqr(f·t, 0.5) + 0.5·sin(2π·f·t)" : "sin(2π·f·t + 2·sin(2π·f·t))";
  return `c = ${tup(p.c)}\ng = ${gateTuple(gates)}\nf = mtof(${base} + c[bar])\ny = ${level}·g[step]·drive(${body}, ${grit})·e^(-${decay}·${env})`;
}

/** Chord stabs on a rhythm. */
export function stab(p: Prog, base: number, gates: string, w: Osc = "saw", level = 0.12, decay = 14): string {
  return `${progLines(p)}\ng = ${gateTuple(gates)}\nr = ${base} + c[bar]\nh = ${osc(w, "mtof(r)")} + ${osc(w, "mtof(r + q[bar])")} + ${osc(w, "mtof(r + 7)")}\ny = ${level}·g[step]·h·e^(-${decay}·ts)`;
}

/** Wobble bass: an LFO on drive and fold, synced to the beat. */
export function wobble(p: Prog, base: number, rate: number, level = 0.4): string {
  return `c = ${tup(p.c)}\nf = mtof(${base} + c[bar])\nw = 0.5 + 0.5·sin(2π·${rate}·beat)\ny = ${level}·drive(fold((saw(f·t) + sqr(0.5·f·t, 0.5))·(0.4 + 1.8·w)), 2)`;
}

/**
 * Electric piano: four-note seventh chords from a soft FM bell, with tremolo
 * and a slow tape wobble. gates: when the chord is struck, 16 per bar.
 */
export function keys(p: Prog, base: number, gates = "x.......x.......", level = 0.075, decay = 2.2, wobble = 0.004): string {
  // steps since the last strike, so a chord rings until the next one
  const g = gates.padEnd(16, ".").slice(0, 16).split("").map((c) => c !== ".");
  const first = g.indexOf(true);
  const age = g.map((_, i) => {
    for (let k = 0; k < 16; k++) if (g[(i - k + 16) % 16]) return k;
    return i - first;
  });
  return `${progLines(p)}\ns = ${tup(seventh(p))}\na = ${tup(age)}
u = ts + a[step]·15/bpm
w = 1 + ${wobble}·sin(2π·0.4·t)
r = ${base} + c[bar]
b = e^(-5u)
v = sin(2π·mtof(r)·w·t + b·sin(2π·mtof(r)·w·t)) + sin(2π·mtof(r + q[bar])·w·t + b·sin(2π·mtof(r + q[bar])·w·t)) + sin(2π·mtof(r + 7)·w·t) + 0.8·sin(2π·mtof(r + s[bar])·w·t + b·sin(2π·mtof(r + s[bar])·w·t))
y = ${level}·v·(0.85 + 0.15·sin(2π·5·t))·e^(-${decay}·u)·(1 - e^(-200·u))`;
}

/** Plucked jazz guitar: a few harmonics that die away at different speeds, on arpeggio degrees. */
export function guitar(p: Prog, base: number, pat: string, level = 0.14, decay = 3.5): string {
  const ch = pat.padEnd(16, ".").slice(0, 16).split("");
  const a = ch.map((c) => (DEG[c] ?? [0, 0])[0]);
  const v = ch.map((c) => (DEG[c] ?? [0, 0])[1]);
  const g = ch.map((c) => (c === "." ? 0 : 1));
  return `${progLines(p)}\na = ${tup(a)}\nv = ${tup(v)}\ng = ${tup(g)}\nf = mtof(${base} + c[bar] + a[step] + q[bar]·v[step])\nu = ts
y = ${level}·g[step]·(sin(2π·f·t) + 0.5·sin(4π·f·t)·e^(-6u) + 0.25·sin(6π·f·t)·e^(-12u) + 0.12·tri(4·f·t)·e^(-20u))·e^(-${decay}·u)·(1 - e^(-900·u))`;
}

/** Music box: high sine bells with an inharmonic shimmer. */
export function musicBox(p: Prog, base: number, pat: string, level = 0.09): string {
  const ch = pat.padEnd(16, ".").slice(0, 16).split("");
  const a = ch.map((c) => (DEG[c] ?? [0, 0])[0]);
  const v = ch.map((c) => (DEG[c] ?? [0, 0])[1]);
  const g = ch.map((c) => (c === "." ? 0 : 1));
  return `${progLines(p)}\na = ${tup(a)}\nv = ${tup(v)}\ng = ${tup(g)}\nf = mtof(${base} + c[bar] + a[step] + q[bar]·v[step])
y = ${level}·g[step]·(sin(2π·f·t) + 0.35·sin(2π·2.76·f·t)·e^(-9·ts) + 0.2·sin(2π·5.4·f·t)·e^(-16·ts))·e^(-4·ts)`;
}

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midi(tok: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(tok);
  if (!m) throw new Error(`Bad note "${tok}"`);
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

/** A melody in 8th notes from MIDI numbers (null rests, "-" holds the previous note). */
export function melodyFrom(notes: (number | null | "-")[], w: Osc = "pulse", level = 0.16, decay = 2.2, wobble = 0): string {
  const n: number[] = [];
  const o: number[] = [];
  let last = -1;
  let age = 0;
  for (const t of notes) {
    if (t === "-" && last >= 0) {
      age += 1;
      n.push(last);
      o.push(age);
    } else if (t === null || t === "-") {
      last = -1;
      n.push(-1);
      o.push(0);
    } else {
      last = t;
      age = 0;
      n.push(t);
      o.push(0);
    }
  }
  const f = wobble ? `mtof(k)·(1 + ${wobble}·sin(2π·0.5·t))` : "mtof(k)";
  return `p = ${tup(n)}\no = ${tup(o)}\nk = p[step/2]\nf = ${f}\nu = t8 + o[step/2]·30/bpm\ny = k < 0 ? 0 : ${level}·${osc(w)}·e^(-${decay}·u)·(1 - e^(-300·u))`;
}

/** A melody in 8th notes written as note names: "A4 - C5 . E5 …" (- holds, . rests). 8, 16 or 32 tokens. */
export function melody(notes: string, w: Osc = "pulse", level = 0.16, decay = 2.2): string {
  return melodyFrom(
    notes
      .trim()
      .split(/\s+/)
      .map((t) => (t === "-" ? "-" : t === "." ? null : midi(t))),
    w,
    level,
    decay,
  );
}

/** A 4-bar noise riser. */
export const RISER = "u = t/(960/bpm)\ny = 0.28·u^2·noise(t·(1500 + 16000·u))";
/** Vinyl crackle and hiss. */
export const VINYL = "y = 0.16·(noise(t·7000) > 0.992 ? noise(t·50000) : 0) + 0.012·noise(t·16000)";
/** Wind: smoothed noise that breathes. */
export const WIND = "y = 0.22·snoise(t·900)·(0.6 + 0.4·sin(2π·t/7))·snoise(t·0.6 + 3)";
/** Rain on a window: soft hiss plus random drops. */
export const RAIN = "h = 0.05·snoise(t·2600)·(0.8 + 0.2·snoise(t·0.3))\nd = noise(t·900) > 0.985 ? 0.12·noise(t·30000)·snoise(t·400) : 0\ny = h + d";
/** Tape hiss with a slow wow. */
export const TAPE = "y = 0.018·noise(t·12000)·(0.7 + 0.3·sin(2π·0.25·t))";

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
