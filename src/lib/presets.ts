import { barsForRate, DESIGNER_DEFAULTS, designerFormula, withCharacter, type DesignerConfig, type Instrument } from "./designer";
import { compile } from "./math/parser";
import { defaultParam, uid, type Layer, type ParamDef, type Project } from "./project";
import { acid303, acidKnobs, bleep, DOWNLIFTER, dubChord, rumble, sweepUp } from "./sounds";

export interface Preset {
  id: string;
  name: string;
  group: "Drums" | "Bass & Lead" | "Atmosphere" | "Techno" | "Math lab";
  blurb: string;
  /** Designer presets generate their formula; formula presets are hand-written math. */
  designer?: DesignerConfig;
  formula?: string;
  params?: Record<string, ParamDef>;
  bars?: 1 | 2 | 4;
  volume?: number;
  /** Pitch and finishing the layer starts with (Echo, Space, Tone …). */
  fx?: Pick<Layer, "tune" | "tone" | "punch" | "echo" | "echoTime" | "space">;
}

const d = (i: Instrument, patch: Partial<DesignerConfig> = {}): DesignerConfig => ({
  ...structuredClone(DESIGNER_DEFAULTS[i]),
  ...patch,
  steps: patch.steps ?? [...DESIGNER_DEFAULTS[i].steps],
});

export const PRESETS: Preset[] = [
  { id: "kick", name: "Warehouse kick", group: "Drums", blurb: "Sine with an exponential pitch drop", designer: d("kick") },
  { id: "snare", name: "Snare", group: "Drums", blurb: "Triangle body plus white noise", designer: d("snare") },
  { id: "clap", name: "Clap", group: "Drums", blurb: "Noise bursts from a modulo envelope", designer: d("clap") },
  { id: "hat", name: "Off-beat hat", group: "Drums", blurb: "Differenced noise = brighter hiss", designer: d("hat") },
  { id: "perc", name: "FM perc", group: "Drums", blurb: "Metallic FM with an irrational ratio", designer: d("perc") },
  { id: "tom", name: "Low tom", group: "Drums", blurb: "Pitched sine that falls a fifth", designer: d("tom") },
  { id: "rim", name: "Rim shot", group: "Drums", blurb: "Very short FM click", designer: d("rim") },
  { id: "cymbal", name: "Crash", group: "Drums", blurb: "Square-wave ring modulation over hiss", designer: d("cymbal") },
  { id: "ride", name: "Ride", group: "Drums", blurb: "The crash, shorter, on every beat", designer: d("cymbal", { steps: [0, null, null, null, 0, null, null, null, 0, null, null, null, 0, null, null, null], rate: 16, decay: 9, level: 0.18, vel: [1, 1, 1, 1, 0.7, 1, 1, 1, 1, 1, 1, 1, 0.7, 1, 1, 1] }) },
  { id: "bass", name: "Rolling bass", group: "Bass & Lead", blurb: "FM bass, ducked by the kick", designer: d("bass") },
  { id: "sub", name: "808 sub", group: "Bass & Lead", blurb: "Long sine with a slow pitch fall and drive", designer: d("sub") },
  { id: "pluck", name: "Pluck", group: "Bass & Lead", blurb: "Saw with a fast decay", designer: d("pluck") },
  { id: "lead", name: "Arp lead", group: "Bass & Lead", blurb: "Minor arpeggio, two-operator FM", designer: d("lead") },
  {
    id: "acid",
    name: "Acid FM line",
    group: "Bass & Lead",
    blurb: "Index wobbles with smooth noise",
    formula: `m = (0, 0, 12, 0, 3, 0, 15, 7, 0, 0, 12, 0, 10, 0, 3, 5)
f = mtof(45 + m[step])
y = 0.34·sin(2π·f·ts + (2 + 3·snoise(x/2))·e^(-14ts)·sin(4π·f·ts))·e^(-5ts)`,
    bars: 1,
  },
  { id: "pad", name: "Minor pad", group: "Atmosphere", blurb: "Three triangles, four chords, slow swell", designer: d("pad") },
  { id: "chord", name: "Chord stab", group: "Atmosphere", blurb: "Minor triad of saws on the off-beats", designer: d("chord") },
  {
    id: "stabs",
    name: "Piecewise stabs",
    group: "Atmosphere",
    blurb: "A chord list c, one chord per bar, written piecewise",
    formula: `c = (0, 0, -4, 3)
f = mtof(57 + c[x/4])
y = {2x} < 0.5 ? 0.42·tanh(3sin(2π·f·t) + sin(4π·f·t))·e^(-9{2x}) : 0`,
    bars: 4,
    volume: 0.7,
  },
  /* ----------------------------- Techno ---------------------------- */
  {
    id: "hard-kick",
    name: "Hard kick",
    group: "Techno",
    blurb: "Distorted, fast pitch drop, for 145–155 BPM",
    designer: withCharacter(d("kick"), "hard"),
    fx: { punch: 0.35 },
  },
  {
    id: "rumble",
    name: "Rumble",
    group: "Techno",
    blurb: "Fluttering sub that swells between the kicks",
    formula: rumble(31),
    bars: 1,
    volume: 0.8,
  },
  {
    id: "acid-303",
    name: "303 acid line",
    group: "Techno",
    blurb: "Resonant filter, accents (!) and slides (~). Knobs: cut, res, envmod",
    formula: acid303("A1 . A1! A2~ . C2 A1 G1~ A1 . E2! . A1 - C2~ D2"),
    params: acidKnobs(),
    bars: 1,
    volume: 0.7,
    fx: { echo: 0.2, echoTime: 3 },
  },
  {
    id: "open-hat",
    name: "Open hat",
    group: "Techno",
    blurb: "909-style open hat on the off-beats",
    designer: d("hat", { decay: 11, level: 0.34 }),
  },
  {
    id: "room-clap",
    name: "Clap in a room",
    group: "Techno",
    blurb: "Clap on 2 and 4 with a short reverb",
    designer: d("clap"),
    fx: { space: 0.4 },
  },
  {
    id: "dub-chord",
    name: "Dub chord",
    group: "Techno",
    blurb: "Minor-seventh stab into a 3/16 echo",
    formula: dubChord({ c: [0, 0, 0, 0], q: [3, 3, 3, 3] }, 57, "..x.......x....."),
    bars: 4,
    volume: 0.65,
    fx: { tone: -0.4, echo: 0.6, echoTime: 3, space: 0.3 },
  },
  {
    id: "bleep",
    name: "Hypnotic bleep",
    group: "Techno",
    blurb: "A short FM note that loops and echoes",
    formula: bleep(72, "..x..X....x..x.."),
    bars: 1,
    volume: 0.6,
    fx: { echo: 0.45, echoTime: 3 },
  },
  {
    id: "industrial",
    name: "Industrial hit",
    group: "Techno",
    blurb: "Metallic FM perc, distorted, in a big room",
    designer: withCharacter(d("perc", { steps: [null, null, 0, null, null, null, null, 0, null, null, 0, null, null, null, null, null] }), "hard"),
    fx: { space: 0.55, tone: 0.2 },
  },
  {
    id: "sweep",
    name: "Noise sweep",
    group: "Techno",
    blurb: "White noise opening up over four bars",
    formula: sweepUp(4),
    bars: 4,
    volume: 0.7,
    fx: { space: 0.35 },
  },
  {
    id: "downlifter",
    name: "Downlifter",
    group: "Techno",
    blurb: "Falling noise and pitch after a drop",
    formula: DOWNLIFTER,
    bars: 2,
    volume: 0.7,
    fx: { space: 0.4 },
  },
  {
    id: "shepard",
    name: "Endless riser",
    group: "Atmosphere",
    blurb: "Shepard tone: eight octaves under a Gaussian",
    formula: `L = 16·60/bpm
s = t/L
y = 0.2·sum(k, 0, 7, e^(-(k + s - 4)^2/2.5)·sin(2π·27.5·2^k·L/ln(2)·(2^s - 1)))`,
    bars: 4,
    volume: 0.6,
  },
  {
    id: "fourier",
    name: "Fourier choir",
    group: "Math lab",
    blurb: "A sawtooth built from N sine partials",
    formula: `y = 0.3·sum(k, 1, N, sin(2π·k·f·t)/k)·(0.6 + 0.4sin(2π·x/8))`,
    params: { N: { value: 9, min: 1, max: 40 }, f: { value: 110, min: 40, max: 440 } },
    bars: 4,
    volume: 0.55,
  },
  {
    id: "feed",
    name: "Feed formula 1/7",
    group: "Math lab",
    blurb: "Any function is a sound if you play it fast enough",
    formula: `X = 220t
y = 0.45·(-1)^{⌊X/2⌋}·sin(π{X}/5)·cos(π{X})·e^(-4tb)`,
    bars: 1,
    volume: 0.6,
  },
  {
    id: "euclid",
    name: "Euclidean rhythm",
    group: "Math lab",
    blurb: "k hits spread evenly with floor()",
    formula: `i = floor(step)
g = floor((i + 1)·k/16) - floor(i·k/16)
y = 0.45·g·sin(2π·f·ts)·e^(-38ts)`,
    params: { k: { value: 5, min: 0, max: 16 }, f: { value: 1320, min: 200, max: 4000 } },
    bars: 1,
    volume: 0.6,
  },
  {
    id: "bytebeat",
    name: "Bytebeat 42",
    group: "Math lab",
    blurb: "Bitwise operators on an 8 kHz clock",
    formula: `y = 0.35·byte(T·(42 & T >> 10))`,
    bars: 4,
    volume: 0.45,
  },
  {
    id: "fold",
    name: "Wavefold drone",
    group: "Math lab",
    blurb: "Fold a sine back onto itself",
    formula: `y = 0.3·fold(a·sin(2π·55t) + 0.5sin(2π·82.5t))·(1 - 0.6e^(-9tb))`,
    params: { a: { value: 2.2, min: 0.2, max: 8 } },
    bars: 1,
    volume: 0.55,
  },
];

export function syncParams(formula: string, old: Record<string, ParamDef>, defaults?: Record<string, ParamDef>) {
  const r = compile(formula);
  if (!r.ok) return old;
  const next: Record<string, ParamDef> = {};
  for (const p of r.params) next[p] = old[p] ?? defaults?.[p] ?? defaultParam(p);
  return next;
}

export function layerFromPreset(p: Preset, hue: number): Layer {
  const formula = p.designer ? designerFormula(p.designer) : p.formula!;
  return {
    id: uid(),
    name: p.name,
    hue,
    formula,
    params: syncParams(formula, {}, p.params),
    bars: p.designer ? barsForRate(p.designer.rate) : (p.bars ?? 1),
    volume: p.volume ?? 0.8,
    pan: 0,
    mute: false,
    solo: false,
    designer: p.designer ? { ...p.designer, steps: [...p.designer.steps] } : null,
    ...p.fx,
  };
}

/** The formula a preset starts with. */
export function presetFormula(p: Preset) {
  return p.designer ? designerFormula(p.designer) : p.formula!;
}

export function presetById(id: string) {
  return PRESETS.find((p) => p.id === id)!;
}

export function demoProject(): Project {
  const mk = (id: string, hue: number, patch: Partial<Layer> = {}) => ({ ...layerFromPreset(presetById(id), hue), ...patch });
  return {
    version: 1,
    name: "Untitled session",
    bpm: 128,
    crossfader: 0.5,
    master: 0.85,
    decks: {
      A: {
        id: "A",
        volume: 0.9,
        eq: { low: 0, mid: 0, high: 0 },
        filter: 0,
        layers: [mk("kick", 0), mk("hat", 1), mk("clap", 2), mk("bass", 3)],
      },
      B: {
        id: "B",
        volume: 0.8,
        eq: { low: -0.15, mid: 0, high: 0 },
        filter: 0,
        layers: [mk("stabs", 5), mk("acid", 6, { mute: true }), mk("shepard", 7), mk("bytebeat", 8, { mute: true })],
      },
    },
  };
}
