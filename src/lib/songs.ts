/**
 * Complete songs: two decks of layers plus a 64-bar arrangement. Every sound
 * is still a formula, so a song is a starting point to pull apart.
 *
 * Patterns are written as 16-character strings:
 *   drums   x = hit, X = accent, . = rest
 *   melodic 0-9 a b c = semitones above the root, - = hold, . = rest
 */
import { barsForRate, designerFormula, normalizeDesigner, type DesignerConfig, type Instrument } from "./designer";
import { presetById, syncParams } from "./presets";
import { uid, type Clip, type DeckId, type Layer, type Project, type Song } from "./project";

/** Where a layer plays: intro 0-8, build 8-16, drop 16-32, break 32-40, drop 40-56, outro 56-64. */
export type Role = "kick" | "groove" | "snare" | "bass" | "lead" | "pad" | "riser" | "always" | "break";

const SECTIONS: Record<Role, [number, number][]> = {
  kick: [[0, 32], [40, 24]],
  groove: [[8, 24], [40, 20]],
  snare: [[16, 16], [40, 16]],
  bass: [[16, 16], [40, 16]],
  lead: [[24, 8], [32, 8], [40, 16]],
  pad: [[0, 16], [32, 8], [56, 8]],
  riser: [[12, 4], [36, 4]],
  always: [[0, 64]],
  break: [[32, 8]],
};

const SONG_BARS = 64;

interface SongLayerDef {
  name: string;
  deck: DeckId;
  role: Role;
  volume?: number;
  /** a Sound Designer instrument with a pattern */
  inst?: Instrument;
  pat?: string;
  cfg?: Partial<DesignerConfig>;
  /** or one of the formula presets */
  preset?: string;
  /** or hand-written math */
  formula?: string;
  bars?: 1 | 2 | 4;
}

export interface SongPreset {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  blurb: string;
  layers: SongLayerDef[];
}

function parsePattern(pat: string, melodic: boolean) {
  const p = pat.padEnd(16, ".").slice(0, 16);
  const steps: (number | null)[] = [];
  const vel: number[] = [];
  const len: number[] = Array(16).fill(0);
  let last = -1;
  for (let i = 0; i < 16; i++) {
    const ch = p[i];
    if (!melodic) {
      steps.push(ch === "x" || ch === "X" ? 0 : null);
      vel.push(ch === "X" ? 1 : ch === "x" ? 0.62 : 1);
      continue;
    }
    if (ch === "-" && last >= 0) {
      steps.push(null);
      vel.push(1);
      len[last] += 1;
      continue;
    }
    const n = ch === "." || ch === "-" ? -1 : parseInt(ch, 16);
    if (n >= 0 && n <= 12) {
      steps.push(n);
      vel.push(1);
      last = i;
      len[i] = 1;
    } else {
      steps.push(null);
      vel.push(1);
      last = -1;
    }
  }
  return { steps, vel, len };
}

const MELODIC: Instrument[] = ["bass", "sub", "lead", "pluck", "chord", "pad", "sampler"];

function layerFromDef(def: SongLayerDef, hue: number): Layer {
  let formula: string;
  let params: Layer["params"] = {};
  let bars: 1 | 2 | 4 = def.bars ?? 1;
  let designer: DesignerConfig | null = null;
  let volume = def.volume ?? 0.8;
  if (def.inst) {
    const melodic = MELODIC.includes(def.inst);
    designer = normalizeDesigner({ instrument: def.inst, ...def.cfg, ...(def.pat ? parsePattern(def.pat, melodic) : {}) });
    formula = designerFormula(designer);
    bars = barsForRate(designer.rate);
    params = syncParams(formula, {});
  } else if (def.preset) {
    const p = presetById(def.preset);
    formula = p.designer ? designerFormula(p.designer) : p.formula!;
    params = syncParams(formula, {}, p.params);
    bars = def.bars ?? (p.designer ? barsForRate(p.designer.rate) : (p.bars ?? 1));
    if (p.designer) designer = structuredClone(p.designer);
    volume = def.volume ?? p.volume ?? 0.8;
  } else {
    formula = def.formula!;
    params = syncParams(formula, {});
  }
  return { id: uid(), name: def.name, hue, formula, params, bars, volume, pan: 0, mute: false, solo: false, designer };
}

export function projectFromSong(s: SongPreset): Project {
  const decks: Project["decks"] = {
    A: { id: "A", volume: 0.9, eq: { low: 0, mid: 0, high: 0 }, filter: 0, layers: [] },
    B: { id: "B", volume: 0.85, eq: { low: 0, mid: 0, high: 0 }, filter: 0, layers: [] },
  };
  const clips: Song["clips"] = {};
  s.layers.forEach((def, i) => {
    const layer = layerFromDef(def, i % 10);
    decks[def.deck].layers.push(layer);
    clips[layer.id] = SECTIONS[def.role].map(([start, len]): Clip => ({ start, len }));
  });
  return {
    version: 1,
    name: s.name,
    bpm: s.bpm,
    crossfader: 0.5,
    master: 0.85,
    decks,
    samples: [],
    mode: "song",
    song: { bars: SONG_BARS, clips },
  };
}

/** The layers that play in the second drop: what the preview renders. */
export function dropLayers(p: Project) {
  const bar = 44;
  return [...p.decks.A.layers, ...p.decks.B.layers].filter((l) => (p.song?.clips[l.id] ?? []).some((c) => bar >= c.start && bar < c.start + c.len));
}

/* ------------------------------------------------------------------ */

const K4 = "X...X...X...X...";
const OFFHAT = "..x...x...x...x.";
const CLAP24 = "....X.......X...";
const SIXTEENTHS = "xxXxxxXxxxXxxxXx";

export const SONGS: SongPreset[] = [
  {
    id: "warehouse",
    name: "Warehouse Pressure",
    genre: "Techno",
    bpm: 130,
    blurb: "Four on the floor, rolling FM bass and an acid line that creeps in.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4, cfg: { drive: 0.45 } },
      { name: "Off-hat", deck: "A", role: "groove", inst: "hat", pat: OFFHAT },
      { name: "Clap", deck: "A", role: "snare", inst: "clap", pat: CLAP24 },
      { name: "Rolling bass", deck: "A", role: "bass", inst: "bass", pat: ".00.0.0..00.0.0.", cfg: { root: 33 } },
      { name: "Acid line", deck: "B", role: "lead", preset: "acid" },
      { name: "Riser", deck: "B", role: "riser", preset: "shepard", volume: 0.55 },
    ],
  },
  {
    id: "acid-sunrise",
    name: "Acid Sunrise",
    genre: "Acid",
    bpm: 128,
    blurb: "Squelchy FM acid over a warm pad and a swung hat.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4 },
      { name: "Swing hat", deck: "A", role: "groove", inst: "hat", pat: "x.X.x.X.x.X.x.X.", cfg: { swing: 0.18 } },
      { name: "Acid", deck: "B", role: "bass", preset: "acid" },
      { name: "Sunrise pad", deck: "B", role: "pad", inst: "pad", pat: "0-------5-------", cfg: { rate: 4, root: 57 } },
      { name: "Clap", deck: "A", role: "snare", inst: "clap", pat: CLAP24 },
    ],
  },
  {
    id: "minimal-grid",
    name: "Minimal Grid",
    genre: "Minimal",
    bpm: 124,
    blurb: "Rim shots and plucks placed on a strict grid. Space is the hook.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4, cfg: { decay: 9 } },
      { name: "Rim", deck: "A", role: "groove", inst: "rim", pat: "..x..x....x..x.x" },
      { name: "Perc", deck: "A", role: "snare", inst: "perc", pat: ".......x.....x.." },
      { name: "Sub", deck: "B", role: "bass", inst: "sub", pat: "0.....0...3.....", cfg: { root: 33 } },
      { name: "Pluck", deck: "B", role: "lead", inst: "pluck", pat: "..7...3...7.a...", cfg: { root: 57 } },
    ],
  },
  {
    id: "dub-chamber",
    name: "Dub Chamber",
    genre: "Dub techno",
    bpm: 118,
    blurb: "Long chord stabs, a deep sub and plenty of air.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4, cfg: { decay: 7 } },
      { name: "Shaker", deck: "A", role: "groove", inst: "hat", pat: SIXTEENTHS, cfg: { swing: 0.12, level: 0.18 } },
      { name: "Dub chord", deck: "B", role: "always", inst: "chord", pat: "...0-.....0-....", cfg: { decay: 4, root: 50 } },
      { name: "Sub", deck: "A", role: "bass", inst: "sub", pat: "0.......0.....3.", cfg: { root: 26 } },
      { name: "Haze pad", deck: "B", role: "pad", inst: "pad", pat: "0---------------", cfg: { rate: 4, root: 50 } },
    ],
  },
  {
    id: "hypnotic",
    name: "Hypnotic Loop",
    genre: "Hypnotic techno",
    bpm: 134,
    blurb: "Toms and metal percussion circling a Shepard tone that never ends.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4, cfg: { drive: 0.3 } },
      { name: "Tom loop", deck: "A", role: "groove", inst: "tom", pat: "..x..x..x.x..x.." },
      { name: "Metal perc", deck: "A", role: "snare", inst: "perc", pat: "x..x..x..x..x..." },
      { name: "Bass", deck: "B", role: "bass", inst: "bass", pat: "..0...0...0...0.", cfg: { root: 31 } },
      { name: "Endless riser", deck: "B", role: "always", preset: "shepard", volume: 0.5 },
    ],
  },
  {
    id: "peak-time",
    name: "Peak Time Rave",
    genre: "Hard techno",
    bpm: 145,
    blurb: "Distorted kick, ride on every beat and a saw lead that screams.",
    layers: [
      { name: "Hard kick", deck: "A", role: "kick", inst: "kick", pat: K4, cfg: { drive: 0.85, decay: 5 } },
      { name: "Ride", deck: "A", role: "groove", preset: "ride" },
      { name: "Clap", deck: "A", role: "snare", inst: "clap", pat: CLAP24 },
      { name: "Rave lead", deck: "B", role: "lead", inst: "lead", pat: "0.0.3.0.5.0.7.5.", cfg: { wave: "saw", root: 57, drive: 0.5 } },
      { name: "Bass", deck: "B", role: "bass", inst: "bass", pat: ".0.0.0.0.0.0.0.0", cfg: { root: 33, drive: 0.6 } },
      { name: "Riser", deck: "B", role: "riser", preset: "shepard", volume: 0.55 },
    ],
  },
  {
    id: "deep-house",
    name: "Sunday Deep House",
    genre: "House",
    bpm: 122,
    blurb: "Swung hats, minor seventh chords and a walking bass.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4, cfg: { decay: 8 } },
      { name: "Clap", deck: "A", role: "snare", inst: "clap", pat: CLAP24 },
      { name: "Hat", deck: "A", role: "groove", inst: "hat", pat: "x.X.x.X.x.X.x.Xx", cfg: { swing: 0.22 } },
      { name: "Chords", deck: "B", role: "always", inst: "chord", pat: "..0-..0-..3-..5-", cfg: { root: 53, decay: 6 } },
      { name: "Walking bass", deck: "B", role: "bass", inst: "bass", pat: "0..0..3..5..7.5.", cfg: { root: 29, wave: "sine" } },
      { name: "Pad", deck: "B", role: "pad", inst: "pad", pat: "0-------3-------", cfg: { rate: 4, root: 53 } },
    ],
  },
  {
    id: "breakbeat",
    name: "Breakbeat Science",
    genre: "Breaks",
    bpm: 132,
    blurb: "A broken kick and snare pattern with an FM lead on top.",
    layers: [
      { name: "Break kick", deck: "A", role: "kick", inst: "kick", pat: "X.....x...X....." },
      { name: "Break snare", deck: "A", role: "snare", inst: "snare", pat: "....X..x.x..X..." },
      { name: "Hats", deck: "A", role: "groove", inst: "hat", pat: SIXTEENTHS, cfg: { level: 0.2 } },
      { name: "Sub", deck: "B", role: "bass", inst: "sub", pat: "0.....0...3.....", cfg: { root: 31 } },
      { name: "FM lead", deck: "B", role: "lead", inst: "lead", pat: "7-5-3-0-....3-5-", cfg: { root: 55 } },
    ],
  },
  {
    id: "liquid",
    name: "Liquid Steps",
    genre: "Drum & bass",
    bpm: 172,
    blurb: "Two-step drums at 172 BPM, a rolling sub and a soft pad.",
    layers: [
      { name: "DnB kick", deck: "A", role: "kick", inst: "kick", pat: "X.........X.....", cfg: { decay: 10 } },
      { name: "DnB snare", deck: "A", role: "snare", inst: "snare", pat: "....X.......X..x" },
      { name: "Shuffle hat", deck: "A", role: "groove", inst: "hat", pat: "x.xxx.xxx.xxx.xx", cfg: { level: 0.17 } },
      { name: "Rolling sub", deck: "B", role: "bass", inst: "sub", pat: "0-----3-----5---", cfg: { root: 29 } },
      { name: "Liquid pad", deck: "B", role: "pad", inst: "pad", pat: "0-------5-------", cfg: { rate: 4, root: 53 } },
      { name: "Pluck", deck: "B", role: "lead", inst: "pluck", pat: "0.3.7.a.7.3.0...", cfg: { root: 65 } },
    ],
  },
  {
    id: "trance",
    name: "Trance Ascent",
    genre: "Trance",
    bpm: 138,
    blurb: "Off-beat bass, sixteenth-note arpeggio and a big pad.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4 },
      { name: "Off-beat bass", deck: "A", role: "bass", inst: "bass", pat: "..0...0...0...0.", cfg: { root: 33, wave: "saw" } },
      { name: "Open hat", deck: "A", role: "groove", inst: "hat", pat: OFFHAT, cfg: { decay: 18 } },
      { name: "Arp", deck: "B", role: "lead", inst: "pluck", pat: "037c037c037c037c", cfg: { root: 57 } },
      { name: "Supersaw pad", deck: "B", role: "pad", inst: "pad", pat: "0-------8-------", cfg: { rate: 4, root: 57, wave: "saw" } },
      { name: "Riser", deck: "B", role: "riser", preset: "shepard", volume: 0.6 },
    ],
  },
  {
    id: "synthwave",
    name: "Night Drive",
    genre: "Synthwave",
    bpm: 100,
    blurb: "Gated snare, eighth-note bass and a square lead under neon.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: "X.......X.......", cfg: { decay: 8 } },
      { name: "Big snare", deck: "A", role: "snare", inst: "snare", pat: "....X.......X...", cfg: { decay: 6 } },
      { name: "Hats", deck: "A", role: "groove", inst: "hat", pat: "x.x.x.x.x.x.x.x." },
      { name: "Eighth bass", deck: "B", role: "bass", inst: "bass", pat: "0.0.0.0.5.5.3.3.", cfg: { root: 33, wave: "saw" } },
      { name: "Square lead", deck: "B", role: "lead", inst: "lead", pat: "7---5-3-0---3-5-", cfg: { wave: "square", root: 57, rate: 8 } },
      { name: "Neon pad", deck: "B", role: "pad", inst: "pad", pat: "0-------5-------", cfg: { rate: 4, root: 57 } },
    ],
  },
  {
    id: "lofi",
    name: "Tape Afternoon",
    genre: "Lo-fi",
    bpm: 84,
    blurb: "Lazy swung drums and soft chords, a little out of time on purpose.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: "X......x..X.....", cfg: { decay: 9, drive: 0.2 } },
      { name: "Snare", deck: "A", role: "snare", inst: "snare", pat: "....X.......X...", cfg: { level: 0.35 } },
      { name: "Lazy hat", deck: "A", role: "groove", inst: "hat", pat: "x.x.x.xxx.x.x.x.", cfg: { swing: 0.3, level: 0.16 } },
      { name: "Soft chords", deck: "B", role: "always", inst: "chord", pat: "0---....5---....", cfg: { root: 55, wave: "triangle", decay: 3 } },
      { name: "Pluck", deck: "B", role: "lead", inst: "pluck", pat: "....7.5.....3...", cfg: { root: 67, wave: "triangle" } },
    ],
  },
  {
    id: "pixel-quest",
    name: "Pixel Quest",
    genre: "Chiptune",
    bpm: 150,
    blurb: "Square waves and a noise hat, like a game cartridge from 1989.",
    layers: [
      { name: "Chip kick", deck: "A", role: "kick", inst: "kick", pat: "X...X...X...X.x.", cfg: { wave: "square", decay: 14, level: 0.7 } },
      { name: "Noise hat", deck: "A", role: "groove", inst: "hat", pat: "x.x.x.x.x.x.x.x.", cfg: { decay: 30 } },
      { name: "Chip snare", deck: "A", role: "snare", inst: "snare", pat: "....X.......X...", cfg: { wave: "square" } },
      { name: "Square bass", deck: "B", role: "bass", inst: "bass", pat: "0.0.c.0.5.5.7.7.", cfg: { wave: "square", root: 45, fm: 0 } },
      { name: "Hero theme", deck: "B", role: "lead", inst: "lead", pat: "0-4-7-c-b-7-4-2-", cfg: { wave: "square", root: 69, rate: 8, fm: 0 } },
      { name: "Arp", deck: "B", role: "pad", inst: "pluck", pat: "047c047c047c047c", cfg: { wave: "square", root: 69, level: 0.25 } },
    ],
  },
  {
    id: "bytebeat",
    name: "Bytebeat Engine",
    genre: "Math lab",
    bpm: 128,
    blurb: "Bitwise operators, a Euclidean rhythm and a Fourier choir.",
    layers: [
      { name: "Kick", deck: "A", role: "kick", inst: "kick", pat: K4 },
      { name: "Euclid", deck: "A", role: "groove", preset: "euclid" },
      { name: "Bytebeat", deck: "B", role: "lead", preset: "bytebeat", volume: 0.45 },
      { name: "Fourier choir", deck: "B", role: "pad", preset: "fourier", volume: 0.5 },
      { name: "Sub", deck: "A", role: "bass", inst: "sub", pat: "0.......0.......", cfg: { root: 33 } },
    ],
  },
  {
    id: "infinity",
    name: "Shepard Infinity",
    genre: "Ambient",
    bpm: 90,
    blurb: "A tone that rises forever, a folded drone and sparse plucks.",
    layers: [
      { name: "Endless", deck: "B", role: "always", preset: "shepard", volume: 0.55 },
      { name: "Fold drone", deck: "B", role: "always", preset: "fold", volume: 0.4 },
      { name: "Glass pluck", deck: "A", role: "lead", inst: "pluck", pat: "0.....7.....3...", cfg: { root: 69, wave: "sine", decay: 3 } },
      { name: "Pad", deck: "A", role: "pad", inst: "pad", pat: "0-------7-------", cfg: { rate: 4, root: 50 } },
      { name: "Heartbeat", deck: "A", role: "bass", inst: "kick", pat: "X..x............", cfg: { decay: 6, level: 0.6 } },
    ],
  },
  {
    id: "industrial",
    name: "Iron Forge",
    genre: "Industrial",
    bpm: 128,
    blurb: "Overdriven kicks, ring-modulated metal and a crash on the one.",
    layers: [
      { name: "Forge kick", deck: "A", role: "kick", inst: "kick", pat: "X..xX...X..xX...", cfg: { drive: 0.95 } },
      { name: "Metal", deck: "A", role: "groove", inst: "perc", pat: "..x...x...x..xx.", cfg: { drive: 0.7 } },
      { name: "Crash", deck: "A", role: "snare", inst: "cymbal", pat: "X...............", cfg: { rate: 4 } },
      { name: "Grind bass", deck: "B", role: "bass", inst: "bass", pat: "0.0.0..00.0.0..1", cfg: { root: 31, drive: 0.9, wave: "saw" } },
      { name: "Noise wall", deck: "B", role: "riser", inst: "hat", pat: "XXXXXXXXXXXXXXXX", cfg: { decay: 2, level: 0.15 } },
    ],
  },
  {
    id: "electro",
    name: "Electro Funk",
    genre: "Electro",
    bpm: 115,
    blurb: "A syncopated 808 pattern and a bouncing FM bass.",
    layers: [
      { name: "Electro kick", deck: "A", role: "kick", inst: "kick", pat: "X.....X...X.....", cfg: { decay: 8 } },
      { name: "Snare", deck: "A", role: "snare", inst: "clap", pat: "....X.......X..." },
      { name: "Cowbell perc", deck: "A", role: "groove", inst: "perc", pat: "..x..x..x..x.x.." },
      { name: "Funk bass", deck: "B", role: "bass", inst: "bass", pat: "0..0..c.0..3.5..", cfg: { root: 33 } },
      { name: "Robot lead", deck: "B", role: "lead", inst: "lead", pat: "c.a.7...5.7.....", cfg: { root: 57, wave: "fm" } },
    ],
  },
  {
    id: "ambient",
    name: "Slow Drift",
    genre: "Ambient",
    bpm: 70,
    blurb: "No drums. Two pads, a drone and notes that take their time.",
    layers: [
      { name: "Low pad", deck: "A", role: "always", inst: "pad", pat: "0-------5-------", cfg: { rate: 4, root: 45 } },
      { name: "High pad", deck: "B", role: "pad", inst: "pad", pat: "7-------c-------", cfg: { rate: 4, root: 57, wave: "sine" } },
      { name: "Drone", deck: "B", role: "always", preset: "fold", volume: 0.3 },
      { name: "Slow pluck", deck: "A", role: "lead", inst: "pluck", pat: "0-------7---3---", cfg: { root: 69, wave: "sine", rate: 4, decay: 1.5 } },
    ],
  },
];
