/**
 * Sound Designer: turns friendly controls (instrument, step grid, knobs) into
 * a readable Wavefunction formula. Nothing is hidden: the output is plain math
 * the user can open and edit.
 */

export type Instrument = "kick" | "snare" | "clap" | "hat" | "perc" | "bass" | "lead" | "pad";
export type Wave = "sine" | "triangle" | "saw" | "square" | "fm" | "noise";
export type Rate = 16 | 8 | 4;

export interface DesignerConfig {
  instrument: Instrument;
  wave: Wave;
  rate: Rate;
  /** 16 slots. null = rest, number = semitones above the root note. */
  steps: (number | null)[];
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
}

export const INSTRUMENTS: { id: Instrument; label: string; melodic: boolean }[] = [
  { id: "kick", label: "Kick", melodic: false },
  { id: "snare", label: "Snare", melodic: false },
  { id: "clap", label: "Clap", melodic: false },
  { id: "hat", label: "Hi-hat", melodic: false },
  { id: "perc", label: "Perc", melodic: false },
  { id: "bass", label: "Bass", melodic: true },
  { id: "lead", label: "Lead", melodic: true },
  { id: "pad", label: "Pad", melodic: true },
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

export const DESIGNER_DEFAULTS: Record<Instrument, DesignerConfig> = {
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
  lead: {
    instrument: "lead", wave: "fm", rate: 16,
    steps: [0, _, 7, _, 12, _, 7, 3, 0, _, 10, _, 12, 7, _, 3], root: 57,
    drop: 0, dropSpeed: 20, attack: 0.003, decay: 9, noise: 0, fm: 2.4, ratio: 2, drive: 0.15, duck: 0.35, level: 0.32,
  },
  pad: {
    instrument: "pad", wave: "triangle", rate: 4,
    steps: [0, _, _, _, 8, _, _, _, 3, _, _, _, 10, _, _, _], root: 45,
    drop: 0, dropSpeed: 20, attack: 0.35, decay: 0.45, noise: 0, fm: 0, ratio: 1, drive: 0, duck: 0.55, level: 0.3,
  },
};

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

/** Generate formula text for a designer configuration. */
export function designerFormula(c: DesignerConfig): string {
  const slot = c.rate === 16 ? "step" : c.rate === 8 ? "2beat" : "beat";
  const slotTime = c.rate === 16 ? "ts" : c.rate === 8 ? "t8" : "tb";
  const slotDur = c.rate === 16 ? "15/bpm" : c.rate === 8 ? "30/bpm" : "60/bpm";
  const hitIdx = c.steps.map((s, i) => (s === null ? -1 : i)).filter((i) => i >= 0);
  if (!hitIdx.length) return "# Empty pattern: switch on a few steps in the grid\ny = 0";

  // steps since the most recent hit (wrapping around the loop)
  const since: number[] = [];
  const held: number[] = [];
  for (let i = 0; i < 16; i++) {
    let k = 0;
    while (c.steps[(i - k + 16) % 16] === null) k++;
    since.push(k);
    held.push(c.steps[(i - k + 16) % 16] as number);
  }

  const lines: string[] = [];
  const everySlot = since.every((s) => s === 0);
  if (everySlot) {
    lines.push(`u = ${slotTime}`);
  } else {
    lines.push(`h = (${since.join(", ")})`);
    lines.push(`u = ${slotTime} + h[${slot}]·${slotDur}`);
  }

  const melodic = isMelodic(c.instrument);
  const varies = new Set(held).size > 1;
  let f: string;
  if (melodic && varies) {
    lines.push(`m = (${held.join(", ")})`);
    lines.push(`f = mtof(${c.root} + m[${slot}])`);
    f = "f";
  } else {
    f = num(440 * Math.pow(2, (c.root + held[0] - 69) / 12), 1);
  }

  const usesPitch = c.wave !== "noise";
  if (usesPitch) {
    const k = num(c.dropSpeed, 1);
    if (c.drop > 0.01) {
      lines.push(`p = ${f}·(u + ${num(c.drop)}·(1 - e^(-${k}u))/${k})`);
    } else {
      lines.push(`p = ${f}·u`);
    }
  }

  const noiseSrc = c.instrument === "hat" ? "(noise(n) - noise(n - 1))/2" : "noise(n)";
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
  if (c.instrument === "pad" && usesPitch) {
    osc = `(${oscOf("p")} + ${oscOf("1.189p")} + ${oscOf("1.498p")})/3`;
  } else {
    osc = oscOf("p");
  }
  if (usesPitch && c.noise > 0.01) {
    osc = `${num(1 - c.noise)}·${wrap(osc)} + ${num(c.noise)}·${noiseSrc}`;
  }
  lines.push(`o = ${osc}`);

  let envExpr = c.attack > 0.0005 ? `min(u/${num(c.attack, 3)}, 1)·e^(-${num(c.decay, 1)}u)` : `e^(-${num(c.decay, 1)}u)`;
  if (c.instrument === "clap") {
    envExpr = `${envExpr}·(u < 0.03 ? e^(-90·mod(u, 0.0105)) : 1)`;
  }
  lines.push(`a = ${envExpr}`);

  let out = "o·a";
  if (c.drive > 0.01) out = `drive(o·a, ${num(1 + c.drive * 7, 1)})`;
  const duck = c.duck > 0.01 ? `·(1 - ${num(c.duck)}·e^(-9tb))` : "";
  lines.push(`y = ${num(c.level)}·${out}${duck}`);
  return lines.join("\n");
}

function wrap(s: string) {
  return /^[\w.]+\(.*\)$/.test(s) && !s.includes(" + ") ? s : `(${s})`;
}

/** A fresh, musically plausible random variation for an instrument. */
export function randomize(c: DesignerConfig): DesignerConfig {
  const r = Math.random;
  const melodic = isMelodic(c.instrument);
  const scale = [0, 3, 5, 7, 10, 12];
  const density = c.instrument === "kick" ? 0 : melodic ? 0.55 : 0.3;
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
  const jitter = (v: number, amt: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v * (1 + (r() * 2 - 1) * amt)));
  return {
    ...c,
    steps,
    decay: jitter(c.decay, 0.35, 0.2, 60),
    drop: c.drop > 0 ? jitter(c.drop, 0.3, 0, 8) : c.drop,
    fm: c.wave === "fm" ? jitter(c.fm || 1, 0.6, 0, 10) : c.fm,
    ratio: c.wave === "fm" ? [0.5, 1, 1.5, 2, 3, 1.41][Math.floor(r() * 6)] : c.ratio,
  };
}
