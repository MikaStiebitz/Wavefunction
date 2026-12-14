/**
 * Sound Designer: turns friendly controls (instrument, step grid, knobs) into
 * a readable Wavefunction formula. Nothing is hidden: the output is plain math
 * the user can open and edit.
 */

export type Instrument =
  | "kick"
  | "snare"
  | "clap"
  | "hat"
  | "tom"
  | "rim"
  | "cymbal"
  | "perc"
  | "bass"
  | "sub"
  | "lead"
  | "pluck"
  | "chord"
  | "pad"
  | "sampler";
export type Wave = "sine" | "triangle" | "saw" | "square" | "fm" | "noise";
export type Rate = 16 | 8 | 4;

export interface DesignerConfig {
  instrument: Instrument;
  wave: Wave;
  rate: Rate;
  /** 16 slots. null = rest, number = semitones above the root note. */
  steps: (number | null)[];
  /** Velocity per step, 0.1..1. */
  vel: number[];
  /** Note length in steps for melodic instruments (0 = until the next note). */
  len: number[];
  /** 0..0.5: how late every second step lands. */
  swing: number;
  root: number;
  drop: number;
  dropSpeed: number;
  attack: number;
  decay: number;
  noise: number;
  fm: number;
  ratio: number;
  drive: number;
  duck: number;
  level: number;
  /** Sampler: sample slot, start offset in seconds, play backwards. */
  sample: number;
  start: number;
  reverse: boolean;
  /** Drum character last picked (see DRUM_CHARACTERS); just a label. */
  character?: DrumCharacter;
}

export const INSTRUMENTS: { id: Instrument; label: string; melodic: boolean; group: "Drums" | "Tonal" }[] = [
  { id: "kick", label: "Kick", melodic: false, group: "Drums" },
  { id: "snare", label: "Snare", melodic: false, group: "Drums" },
  { id: "clap", label: "Clap", melodic: false, group: "Drums" },
  { id: "hat", label: "Hi-hat", melodic: false, group: "Drums" },
  { id: "tom", label: "Tom", melodic: false, group: "Drums" },
  { id: "rim", label: "Rim", melodic: false, group: "Drums" },
  { id: "cymbal", label: "Cymbal", melodic: false, group: "Drums" },
  { id: "perc", label: "Perc", melodic: false, group: "Drums" },
  { id: "bass", label: "Bass", melodic: true, group: "Tonal" },
  { id: "sub", label: "808", melodic: true, group: "Tonal" },
  { id: "lead", label: "Lead", melodic: true, group: "Tonal" },
  { id: "pluck", label: "Pluck", melodic: true, group: "Tonal" },
  { id: "chord", label: "Chord", melodic: true, group: "Tonal" },
  { id: "pad", label: "Pad", melodic: true, group: "Tonal" },
  { id: "sampler", label: "Sampler", melodic: true, group: "Tonal" },
];

export const WAVES: { id: Wave; label: string }[] = [
  { id: "sine", label: "Sine" },
  { id: "triangle", label: "Triangle" },
  { id: "saw", label: "Saw" },
  { id: "square", label: "Square" },
  { id: "fm", label: "FM" },
  { id: "noise", label: "Noise" },
];

const _ = null;
const hits = (...idx: number[]) => Array.from({ length: 16 }, (__, i) => (idx.includes(i) ? 0 : null));
const ones = () => Array.from({ length: 16 }, () => 1);
const zeros = () => Array.from({ length: 16 }, () => 0);

type Base = Omit<DesignerConfig, "vel" | "len" | "swing" | "sample" | "start" | "reverse"> &
  Partial<Pick<DesignerConfig, "vel" | "len" | "swing" | "sample" | "start" | "reverse">>;

const RAW_DEFAULTS: Record<Instrument, Base> = {
  kick: {
    instrument: "kick", wave: "sine", rate: 16, steps: hits(0, 4, 8, 12), root: 31,
    drop: 5, dropSpeed: 26, attack: 0, decay: 6.5, noise: 0, fm: 0, ratio: 1, drive: 0.35, duck: 0, level: 0.95,
  },
  snare: {
    instrument: "snare", wave: "triangle", rate: 16, steps: hits(4, 12), root: 54,
    drop: 0.6, dropSpeed: 30, attack: 0, decay: 16, noise: 0.62, fm: 0, ratio: 1, drive: 0.2, duck: 0, level: 0.7,
  },
  clap: {
    instrument: "clap", wave: "noise", rate: 16, steps: hits(4, 12), root: 60,
    drop: 0, dropSpeed: 20, attack: 0, decay: 12, noise: 1, fm: 0, ratio: 1, drive: 0.1, duck: 0, level: 0.62,
  },
  hat: {
    instrument: "hat", wave: "noise", rate: 16, steps: hits(2, 6, 10, 14), root: 60,
    drop: 0, dropSpeed: 20, attack: 0, decay: 38, noise: 1, fm: 0, ratio: 1, drive: 0, duck: 0, level: 0.42,
    vel: [1, 1, 1, 1, 1, 1, 0.7, 1, 1, 1, 1, 1, 1, 1, 0.7, 1],
  },
  tom: {
    instrument: "tom", wave: "sine", rate: 16, steps: hits(10, 13), root: 45,
    drop: 1.2, dropSpeed: 18, attack: 0, decay: 7, noise: 0.08, fm: 0, ratio: 1, drive: 0.25, duck: 0, level: 0.6,
  },
  rim: {
    instrument: "rim", wave: "fm", rate: 16, steps: hits(3, 11, 14), root: 79,
    drop: 0.3, dropSpeed: 60, attack: 0, decay: 48, noise: 0.15, fm: 2, ratio: 2.2, drive: 0.1, duck: 0, level: 0.38,
  },
  cymbal: {
    instrument: "cymbal", wave: "noise", rate: 8, steps: hits(0, 8), root: 60,
    drop: 0, dropSpeed: 20, attack: 0, decay: 3.2, noise: 1, fm: 0, ratio: 1, drive: 0, duck: 0, level: 0.24,
  },
  perc: {
    instrument: "perc", wave: "fm", rate: 16, steps: hits(3, 7, 10, 15), root: 76,
    drop: 0.4, dropSpeed: 40, attack: 0, decay: 22, noise: 0, fm: 3.5, ratio: 1.41, drive: 0, duck: 0, level: 0.32,
  },
  bass: {
    instrument: "bass", wave: "fm", rate: 16,
    steps: [_, 0, 0, 12, _, 0, 0, 0, _, 0, 3, 0, _, 0, 7, 0], root: 33,
    drop: 0.15, dropSpeed: 40, attack: 0.002, decay: 10, noise: 0, fm: 1.4, ratio: 1, drive: 0.3, duck: 0.75, level: 0.62,
  },
  sub: {
    instrument: "sub", wave: "sine", rate: 16,
    steps: [0, _, _, _, _, _, _, 0, _, _, 3, _, _, _, _, _], root: 33,
    drop: 0.5, dropSpeed: 30, attack: 0.002, decay: 1.4, noise: 0, fm: 0, ratio: 1, drive: 0.45, duck: 0.2, level: 0.7,
    len: [6, 0, 0, 0, 0, 0, 0, 3, 0, 0, 6, 0, 0, 0, 0, 0],
  },
  lead: {
    instrument: "lead", wave: "fm", rate: 16,
    steps: [0, _, 7, _, 12, _, 7, 3, 0, _, 10, _, 12, 7, _, 3], root: 57,
    drop: 0, dropSpeed: 20, attack: 0.003, decay: 9, noise: 0, fm: 2.4, ratio: 2, drive: 0.15, duck: 0.35, level: 0.32,
  },
  pluck: {
    instrument: "pluck", wave: "saw", rate: 16,
    steps: [0, _, _, 7, _, _, 12, _, 3, _, _, 10, _, _, 7, _], root: 60,
    drop: 0, dropSpeed: 20, attack: 0.001, decay: 14, noise: 0.05, fm: 0, ratio: 1, drive: 0.2, duck: 0.3, level: 0.3,
  },
  chord: {
    instrument: "chord", wave: "saw", rate: 16,
    steps: [_, _, 0, _, _, _, 0, _, _, _, 8, _, _, _, 10, _], root: 57,
    drop: 0, dropSpeed: 20, attack: 0.002, decay: 9, noise: 0, fm: 0, ratio: 1, drive: 0.2, duck: 0.5, level: 0.26,
    len: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0],
  },
  pad: {
    instrument: "pad", wave: "triangle", rate: 4,
    steps: [0, _, _, _, 8, _, _, _, 3, _, _, _, 10, _, _, _], root: 45,
    drop: 0, dropSpeed: 20, attack: 0.35, decay: 0.45, noise: 0, fm: 0, ratio: 1, drive: 0, duck: 0.55, level: 0.3,
  },
  sampler: {
    instrument: "sampler", wave: "sine", rate: 16, steps: [0, _, _, _, _, _, _, _, 0, _, _, _, _, _, _, _], root: 60,
    drop: 0, dropSpeed: 20, attack: 0.002, decay: 0.3, noise: 0, fm: 0, ratio: 1, drive: 0, duck: 0, level: 0.8,
    sample: 1, start: 0, reverse: false,
  },
};

/** Fill fields that older saved configs don't have yet. */
export function normalizeDesigner(c: Partial<DesignerConfig> & { instrument: Instrument }): DesignerConfig {
  const base = RAW_DEFAULTS[c.instrument] ?? RAW_DEFAULTS.kick;
  const merged = { ...base, ...c } as DesignerConfig;
  const fix = (arr: number[] | undefined, fill: () => number[]) =>
    Array.isArray(arr) && arr.length === 16 ? arr.map((v) => (Number.isFinite(v) ? v : 0)) : fill();
  return {
    ...merged,
    steps: Array.isArray(merged.steps) && merged.steps.length === 16 ? merged.steps : [...base.steps],
    vel: fix(merged.vel, ones),
    len: fix(merged.len, zeros),
    swing: merged.swing ?? 0,
    sample: merged.sample ?? 1,
    start: merged.start ?? 0,
    reverse: merged.reverse ?? false,
  };
}

export const DESIGNER_DEFAULTS = Object.fromEntries(
  (Object.keys(RAW_DEFAULTS) as Instrument[]).map((k) => [k, normalizeDesigner(RAW_DEFAULTS[k])]),
) as Record<Instrument, DesignerConfig>;

export function freshConfig(i: Instrument): DesignerConfig {
  return structuredClone(DESIGNER_DEFAULTS[i]);
}

export function isMelodic(i: Instrument) {
  return INSTRUMENTS.find((x) => x.id === i)?.melodic ?? false;
}

export function barsForRate(rate: Rate): 1 | 2 | 4 {
  return rate === 16 ? 1 : rate === 8 ? 2 : 4;
}

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export function noteName(midi: number) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

function num(x: number, digits = 2) {
  const r = Number(x.toFixed(digits));
  return String(r);
}

/** Steps a note at `i` lasts: its own length, or until the next note. */
export function noteSpan(c: DesignerConfig, i: number) {
  let next = 1;
  while (next < 16 && c.steps[(i + next) % 16] === null) next++;
  const own = c.len[i];
  return own > 0 ? Math.min(own, next) : next;
}

/** Generate formula text for a designer configuration. */
export function designerFormula(raw: DesignerConfig): string {
  const c = normalizeDesigner(raw);
  const slot = c.rate === 16 ? "step" : c.rate === 8 ? "2beat" : "beat";
  const slotTime = c.rate === 16 ? "ts" : c.rate === 8 ? "t8" : "tb";
  const slotDur = c.rate === 16 ? "15/bpm" : c.rate === 8 ? "30/bpm" : "60/bpm";
  const hitIdx = c.steps.map((s, i) => (s === null ? -1 : i)).filter((i) => i >= 0);
  if (!hitIdx.length) return "# Empty pattern: switch on a few steps in the grid\ny = 0";

  const melodic = isMelodic(c.instrument);

  // For every slot: how many slots since the most recent hit, and which hit that is.
  const since: number[] = [];
  const owner: number[] = [];
  for (let i = 0; i < 16; i++) {
    let k = 0;
    while (c.steps[(i - k + 16) % 16] === null) k++;
    since.push(k);
    owner.push((i - k + 16) % 16);
  }
  const held = owner.map((o) => c.steps[o] as number);
  const vel = owner.map((o) => Math.round(c.vel[o] * 100) / 100);
  const swingOf = (o: number) => (o % 2 === 1 ? Math.round(c.swing * 100) / 100 : 0);
  const swing = owner.map(swingOf);
  const hasSwing = c.swing > 0.005 && hitIdx.some((i) => i % 2 === 1);

  const lines: string[] = [];
  const everySlot = since.every((s) => s === 0);
  if (everySlot && !hasSwing) {
    lines.push(`u = ${slotTime}`);
  } else {
    lines.push(`h = (${since.join(", ")})`);
    if (hasSwing) {
      lines.push(`w = (${swing.join(", ")})`);
      lines.push(`u = ${slotTime} + (h[${slot}] - w[${slot}])·${slotDur}`);
    } else {
      lines.push(`u = ${slotTime} + h[${slot}]·${slotDur}`);
    }
  }

  const varies = new Set(held).size > 1;
  let f: string;
  if (melodic && varies) {
    lines.push(`m = (${held.join(", ")})`);
  }

  const out: string[] = [];
  if (c.instrument === "sampler") {
    const ratio = varies
      ? `2^((${c.root - 60} + m[${slot}])/12)`
      : num(Math.pow(2, (c.root - 60 + held[0]) / 12), 3);
    if (varies) lines.push(`r = ${ratio}`);
    const r = varies ? "r" : ratio === "1" ? "" : ratio;
    const pos = r ? `${r}·u` : "u";
    const start = c.start > 0.0005 ? `${num(c.start, 3)} + ` : "";
    const S = Math.max(1, Math.round(c.sample));
    lines.push(c.reverse ? `o = smp(${S}, smplen(${S}) - ${start}${pos})` : `o = smp(${S}, ${start}${pos})`);
  } else {
    if (melodic && varies) {
      lines.push(`f = mtof(${c.root} + m[${slot}])`);
      f = "f";
    } else {
      f = num(440 * Math.pow(2, (c.root + held[0] - 69) / 12), 1);
    }
    const usesPitch = c.wave !== "noise";
    if (usesPitch) {
      const k = num(c.dropSpeed, 1);
      if (c.drop > 0.01) lines.push(`p = ${f}·(u + ${num(c.drop)}·(1 - e^(-${k}u))/${k})`);
      else lines.push(`p = ${f}·u`);
    }
    const noiseSrc =
      c.instrument === "hat"
        ? "(noise(n) - noise(n - 1))/2"
        : c.instrument === "cymbal"
          ? "0.3·(noise(n) - noise(n - 1)) + 0.4·sqr(1253u)·sqr(587u)"
          : "noise(n)";
    const oscOf = (phase: string) => {
      switch (c.wave) {
        case "sine":
          return `sin(2π·${phase})`;
        case "triangle":
          return `tri(${phase})`;
        case "saw":
          return `saw(${phase})`;
        case "square":
          return `sqr(${phase})`;
        case "fm":
          return `sin(2π·${phase} + ${num(c.fm)}·e^(-3u)·sin(2π·${num(c.ratio)}·${phase}))`;
        case "noise":
          return noiseSrc;
      }
    };
    let osc: string;
    if ((c.instrument === "pad" || c.instrument === "chord") && usesPitch) {
      // minor triad: root, minor third (2^(3/12)), fifth (2^(7/12))
      osc = `(${oscOf("p")} + ${oscOf("1.189p")} + ${oscOf("1.498p")})/3`;
    } else {
      osc = oscOf("p");
    }
    if (usesPitch && c.noise > 0.01) osc = `${num(1 - c.noise)}·${wrap(osc)} + ${num(c.noise)}·${noiseSrc}`;
    lines.push(`o = ${osc}`);
  }

  let envExpr: string;
  const dec = num(c.decay, 1);
  envExpr = c.attack > 0.0005 ? `min(u/${num(c.attack, 3)}, 1)·e^(-${dec}u)` : `e^(-${dec}u)`;
  if (c.instrument === "clap") envExpr = `${envExpr}·(u < 0.03 ? e^(-90·mod(u, 0.0105)) : 1)`;
  lines.push(`a = ${envExpr}`);
  out.push("o·a");

  // Note lengths: release after the note's own length (melodic only).
  if (melodic && hitIdx.some((i) => c.len[i] > 0)) {
    const spans = owner.map((o) => noteSpan(c, o));
    const rel = c.instrument === "pad" ? 5 : c.instrument === "sampler" ? 40 : 30;
    lines.push(`l = (${spans.join(", ")})`);
    lines.push(`g = u < l[${slot}]·${slotDur} ? 1 : e^(-${rel}(u - l[${slot}]·${slotDur}))`);
    out.push("g");
  }

  let body = out.join("·");
  if (c.drive > 0.01) body = `drive(${body}, ${num(1 + c.drive * 7, 1)})`;
  const factors: string[] = [num(c.level)];
  if (vel.some((v) => v !== 1)) {
    lines.push(`v = (${vel.join(", ")})`);
    factors.push(`v[${slot}]`);
  }
  factors.push(body);
  const duck = c.duck > 0.01 ? `·(1 - ${num(c.duck)}·e^(-9tb))` : "";
  const y = `${factors.join("·")}${duck}`;
  lines.push(hasSwing ? `y = u < 0 ? 0 : ${y}` : `y = ${y}`);
  return lines.join("\n");
}

function wrap(s: string) {
  return /^[\w.]+\(.*\)$/.test(s) && !s.includes(" + ") ? s : `(${s})`;
}

/** A fresh, musically plausible random variation for an instrument. */
export function randomize(raw: DesignerConfig): DesignerConfig {
  const c = normalizeDesigner(raw);
  const r = Math.random;
  const melodic = isMelodic(c.instrument);
  const scale = [0, 3, 5, 7, 10, 12];
  const density = c.instrument === "kick" ? 0 : melodic ? 0.5 : 0.3;
  let steps: (number | null)[];
  if (c.instrument === "kick") {
    steps = hits(0, 4, 8, 12).map((s, i) => (s === null && r() < 0.08 && i % 2 === 1 ? 0 : s));
  } else {
    steps = Array.from({ length: 16 }, (__, i) => {
      const anchor = c.steps[i] !== null && r() < 0.5;
      if (anchor || r() < density) return melodic ? scale[Math.floor(r() * scale.length)] : 0;
      return null;
    });
    if (!steps.some((s) => s !== null)) steps[4] = 0;
  }
  const vel = steps.map((s, i) => (s === null ? 1 : i % 4 === 0 ? 1 : Math.round((0.55 + r() * 0.45) * 100) / 100));
  const len = steps.map((s) => (s !== null && melodic && r() < 0.4 ? 1 + Math.floor(r() * 3) : 0));
  const jitter = (v: number, amt: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v * (1 + (r() * 2 - 1) * amt)));
  return {
    ...c,
    steps,
    vel,
    len,
    decay: jitter(c.decay, 0.35, 0.2, 60),
    drop: c.drop > 0 ? jitter(c.drop, 0.3, 0, 8) : c.drop,
    fm: c.wave === "fm" ? jitter(c.fm || 1, 0.6, 0, 10) : c.fm,
    ratio: c.wave === "fm" ? [0.5, 1, 1.5, 2, 3, 1.41][Math.floor(r() * 6)] : c.ratio,
  };
}

/* ------------------------------------------------------------------ */
/* Drum characters                                                     */
/* ------------------------------------------------------------------ */

export type DrumCharacter = "punchy" | "soft" | "muted" | "deep" | "tight" | "dusty" | "hard";

export const DRUM_CHARACTERS: { id: DrumCharacter; label: string; hint: string; finish: { tone: number; punch: number } }[] = [
  { id: "punchy", label: "Punchy", hint: "The full, club-ready hit", finish: { tone: 0, punch: 0 } },
  { id: "soft", label: "Soft", hint: "Rounder attack, quieter, sits back in the mix", finish: { tone: -0.25, punch: -0.55 } },
  { id: "muted", label: "Muted", hint: "Short and muffled, like a hand on the skin", finish: { tone: -0.45, punch: -0.35 } },
  { id: "deep", label: "Deep", hint: "Lower and longer", finish: { tone: -0.1, punch: 0 } },
  { id: "tight", label: "Tight", hint: "Short and snappy", finish: { tone: 0, punch: 0.25 } },
  { id: "dusty", label: "Dusty", hint: "Saturated and grainy, lo-fi", finish: { tone: -0.35, punch: -0.25 } },
  { id: "hard", label: "Hard", hint: "Distorted and loud, for hard techno", finish: { tone: 0, punch: 0.35 } },
];

/**
 * A drum instrument with a different character. Starts from the instrument's
 * defaults for the sound and keeps the pattern (steps, velocities, swing).
 */
export function withCharacter(raw: DesignerConfig, ch: DrumCharacter): DesignerConfig {
  const c = normalizeDesigner(raw);
  const d = DESIGNER_DEFAULTS[c.instrument];
  const kick = c.instrument === "kick";
  const tonal = d.wave !== "noise";
  const base: DesignerConfig = {
    ...c,
    wave: d.wave, root: d.root, drop: d.drop, dropSpeed: d.dropSpeed, attack: d.attack, decay: d.decay,
    noise: d.noise, fm: d.fm, ratio: d.ratio, drive: d.drive, level: d.level, character: ch,
  };
  switch (ch) {
    case "punchy":
      return { ...base, drive: Math.min(1, d.drive + 0.1) };
    case "soft":
      return {
        ...base,
        attack: Math.max(d.attack, kick ? 0.004 : 0.003),
        drop: d.drop * (kick ? 0.5 : 0.7),
        dropSpeed: d.dropSpeed * 0.75,
        decay: d.decay * 1.15,
        drive: 0,
        noise: tonal ? d.noise * 0.75 : d.noise,
        level: d.level * 0.62,
      };
    case "muted":
      return { ...base, attack: Math.max(d.attack, 0.002), drop: d.drop * 0.4, decay: d.decay * 1.9, drive: 0, level: d.level * 0.55 };
    case "deep":
      return { ...base, root: d.root - (kick ? 3 : 5), drop: d.drop * 0.8, dropSpeed: d.dropSpeed * 0.6, decay: d.decay * 0.6, drive: d.drive * 0.6, level: d.level * 0.85 };
    case "tight":
      return { ...base, decay: d.decay * 1.7, dropSpeed: d.dropSpeed * 1.6, level: d.level * 0.85 };
    case "dusty":
      return {
        ...base,
        drop: d.drop * 0.6,
        decay: d.decay * 1.1,
        noise: tonal ? Math.min(1, d.noise + 0.12) : d.noise,
        drive: 0.55,
        level: d.level * 0.62,
      };
    case "hard":
      return {
        ...base,
        drop: d.drop * (kick ? 1.5 : 1.1),
        dropSpeed: d.dropSpeed * 1.25,
        decay: d.decay * (kick ? 0.75 : 0.9),
        drive: 1,
        level: Math.min(1, d.level * 1.02),
      };
  }
}
