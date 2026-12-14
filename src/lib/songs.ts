/**
 * Complete songs: up to sixteen layers on two decks, arranged into named
 * sections (intro, build, drop, break…). Every sound is still a formula, so a
 * song is a starting point to pull apart.
 *
 * Arrangement: each layer says where it plays, e.g. "intro:from8 drop build:last2".
 *   a token is a section name ("drop2") or a kind ("drop" = every drop)
 *   :firstN  :lastN  :fromN  :half (second half)  :alt (every other bar)  :end (last bar)
 *   fades join with +, lengths in bars: "intro:fadein8", "outro:first8+fadeout4"
 *
 * Designer patterns are 16 characters:
 *   drums   x = hit, X = accent, . = rest
 *   melodic 0-9 a b c = semitones above the root, - = hold, . = rest
 */
import { barsForRate, DRUM_CHARACTERS, designerFormula, normalizeDesigner, withCharacter, type DesignerConfig, type DrumCharacter, type Instrument } from "./designer";
import { vocalById, vocalSampleId, vocalSampler, vocalSeconds } from "./vocals";
import { layerShape, needsShape, shapeLoop } from "./audio/shape";
import { compile, makeRenderer } from "./math/parser";
import { presetById, syncParams } from "./presets";
import { LOFI_SONGS, makeLofi } from "./lofi";
import { acid303, acidKnobs, arp, bass, bells, bleep, COZY, dusty, keys, rumble, softBass, DARK, DEEP, DRONE, EPIC, HERO, HOVER, melody, pad, POP, RISER, SAD, stab, VINYL, WIND, wobble } from "./sounds";
import { clipActive, clipLevel, isDrumLayer, tuneRatio, uid, type Clip, type DeckId, type Layer, type Project, type SampleRef, type SongSection } from "./project";

export type SongCategory = "Techno" | "Club" | "Game" | "Lo-fi" | "Background";

export interface SongLayerDef {
  name: string;
  deck: DeckId;
  /** where it plays, see above */
  on: string;
  volume?: number;
  inst?: Instrument;
  pat?: string;
  cfg?: Partial<DesignerConfig>;
  preset?: string;
  formula?: string;
  bars?: 1 | 2 | 4;
  /** knob values for the formula's free names */
  params?: Layer["params"];
  /** pitch and finishing: Echo, Space, Tone, Punch, Transpose */
  fx?: Pick<Layer, "tune" | "tone" | "punch" | "echo" | "echoTime" | "space">;
  /** drum feel for designer drums (see DRUM_CHARACTERS); its tone/punch apply unless fx sets them */
  feel?: DrumCharacter;
  /** a vocal from the CC0 pack (vocals.ts id), played by a sampler; pat and cfg still apply */
  vocal?: string;
}

export interface SongPreset {
  id: string;
  name: string;
  category: SongCategory;
  genre: string;
  mood: string[];
  bpm: number;
  blurb: string;
  /** "intro:16 build:8 drop1=drop:16 …" */
  form: string;
  layers: SongLayerDef[];
}

/* ------------------------------------------------------------------ */
/* Arrangement                                                         */
/* ------------------------------------------------------------------ */

export function parseForm(form: string): SongSection[] {
  const out: SongSection[] = [];
  let at = 0;
  for (const tok of form.trim().split(/\s+/)) {
    const m = /^([a-z0-9]+)(?:=([a-z]+))?:(\d+)$/i.exec(tok);
    if (!m) throw new Error(`Bad section "${tok}"`);
    const bars = Number(m[3]);
    out.push({ name: m[1], kind: m[2] ?? m[1].replace(/\d+$/, ""), start: at, bars });
    at += bars;
  }
  return out;
}

function clipsFor(on: string, sections: SongSection[]): Clip[] {
  const clips: Clip[] = [];
  for (const tok of on.trim().split(/\s+/).filter(Boolean)) {
    const [name, mods = ""] = tok.split(":");
    const parts = mods.split("+").filter(Boolean);
    const fadeBars = (kind: string) => Number(parts.find((p) => p.startsWith(kind))?.slice(kind.length)) || 0;
    const fadeIn = fadeBars("fadein");
    const fadeOut = fadeBars("fadeout");
    const mode = parts.find((p) => !p.startsWith("fade")) ?? "";
    const hits = sections.filter((s) => s.name === name || s.kind === name);
    if (!hits.length) throw new Error(`No section "${name}"`);
    for (const s of hits) {
      const from = clips.length;
      const n = Number(mode.replace(/\D/g, "")) || 0;
      if (!mode) clips.push({ start: s.start, len: s.bars });
      else if (mode.startsWith("first")) clips.push({ start: s.start, len: Math.min(n, s.bars) });
      else if (mode.startsWith("last")) clips.push({ start: s.start + Math.max(0, s.bars - n), len: Math.min(n, s.bars) });
      else if (mode.startsWith("from")) clips.push({ start: s.start + Math.min(n, s.bars - 1), len: Math.max(1, s.bars - n) });
      else if (mode === "half") clips.push({ start: s.start + Math.floor(s.bars / 2), len: Math.ceil(s.bars / 2) });
      else if (mode === "end") clips.push({ start: s.start + s.bars - 1, len: 1 });
      else if (mode === "alt") for (let i = 0; i < s.bars; i += 2) clips.push({ start: s.start + i, len: 1 });
      else throw new Error(`Bad mode "${mode}"`);
      // fades in beats, on the first and last clip this token made in the section
      const made = clips.slice(from);
      if (fadeIn && made.length) made[0].fadeIn = Math.min(fadeIn, made[0].len) * 4;
      if (fadeOut && made.length) made[made.length - 1].fadeOut = Math.min(fadeOut, made[made.length - 1].len) * 4;
    }
  }
  // merge overlaps so the timeline stays clean; a merged clip keeps the outer fades
  clips.sort((a, b) => a.start - b.start);
  const out: Clip[] = [];
  for (const c of clips) {
    const last = out[out.length - 1];
    if (last && c.start <= last.start + last.len) {
      const end = Math.max(last.start + last.len, c.start + c.len);
      if (c.start + c.len >= last.start + last.len) {
        if (c.fadeOut) last.fadeOut = c.fadeOut;
        else delete last.fadeOut;
      }
      last.len = end - last.start;
    } else out.push({ ...c });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Building a project                                                  */
/* ------------------------------------------------------------------ */

const MELODIC: Instrument[] = ["bass", "sub", "lead", "pluck", "chord", "pad", "sampler"];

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

/** Song vocals sit on high sample slots so a preview never collides with the studio's own samples. */
const VOCAL_SLOT = 101;

function layerFromDef(def: SongLayerDef, hue: number, slots: Map<string, number>): Layer {
  let formula: string;
  let params: Layer["params"] = {};
  let bars: 1 | 2 | 4 = def.bars ?? 1;
  let designer: DesignerConfig | null = null;
  let volume = def.volume ?? 0.8;
  let finish: Pick<Layer, "tone" | "punch"> = {};
  if (def.vocal) {
    const v = vocalById(def.vocal);
    if (!v) throw new Error(`No vocal "${def.vocal}"`);
    designer = normalizeDesigner({
      instrument: "sampler",
      ...vocalSampler(v),
      sample: slots.get(def.vocal),
      ...def.cfg,
      ...(def.pat ? parsePattern(def.pat, true) : {}),
    });
    formula = designerFormula(designer);
    bars = barsForRate(designer.rate);
    params = syncParams(formula, {});
  } else if (def.inst) {
    designer = normalizeDesigner({ instrument: def.inst, ...def.cfg, ...(def.pat ? parsePattern(def.pat, MELODIC.includes(def.inst)) : {}) });
    if (def.feel) {
      designer = withCharacter(designer, def.feel);
      finish = DRUM_CHARACTERS.find((c) => c.id === def.feel)!.finish;
    }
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
    params = syncParams(formula, {}, def.params);
    bars = def.bars ?? 4;
  }
  const fx = { ...finish, ...(def.preset ? presetById(def.preset).fx : undefined), ...def.fx };
  return { id: uid(), name: def.name, hue, formula, params, bars, volume, pan: 0, mute: false, solo: false, designer, ...fx };
}

export function projectFromSong(s: SongPreset): Project {
  const sections = parseForm(s.form);
  const total = sections.reduce((n, x) => n + x.bars, 0);
  const decks: Project["decks"] = {
    A: { id: "A", volume: 0.9, eq: { low: 0, mid: 0, high: 0 }, filter: 0, layers: [] },
    B: { id: "B", volume: 0.85, eq: { low: 0, mid: 0, high: 0 }, filter: 0, layers: [] },
  };
  const clips: Record<string, Clip[]> = {};
  const samples: SampleRef[] = [];
  const slots = new Map<string, number>();
  for (const def of s.layers) {
    const v = def.vocal ? vocalById(def.vocal) : null;
    if (!v || slots.has(v.id)) continue;
    const slot = VOCAL_SLOT + slots.size;
    slots.set(v.id, slot);
    samples.push({ id: vocalSampleId(v), slot, name: v.name, duration: vocalSeconds(v) });
  }
  s.layers.forEach((def, i) => {
    const layer = layerFromDef(def, i % 10, slots);
    decks[def.deck].layers.push(layer);
    clips[layer.id] = clipsFor(def.on, sections);
  });
  const drums = s.category === "Lo-fi" || s.category === "Background" ? 0.8 : 1;
  return { version: 1, name: s.name, bpm: s.bpm, crossfader: 0.5, master: 0.85, drums, decks, samples, mode: "song", song: { bars: total, clips, sections } };
}

const cache = new Map<string, Project>();
/** Built once per song, for previews and the structure strip. Don't mutate. */
export function songProject(s: SongPreset) {
  let p = cache.get(s.id);
  if (!p) cache.set(s.id, (p = projectFromSong(s)));
  return p;
}

export function layersAt(p: Project, bar: number) {
  return [...p.decks.A.layers, ...p.decks.B.layers].filter((l) => clipActive(p.song, l.id, bar));
}

/** How many layers play in each bar. */
export function energy(p: Project): number[] {
  const bars = p.song?.bars ?? 0;
  return Array.from({ length: bars }, (_, b) => layersAt(p, b).length);
}

/** The section with the most going on: what a preview plays by default. */
export function peakSection(p: Project): SongSection {
  const secs = p.song?.sections ?? [{ name: "song", kind: "song", start: 0, bars: p.song?.bars ?? 4 }];
  const at = (s: SongSection) => layersAt(p, s.start + Math.floor(s.bars / 2)).length;
  return secs.reduce((best, s) => (at(s) > at(best) ? s : best));
}

export function songBars(s: SongPreset) {
  return parseForm(s.form).reduce((n, x) => n + x.bars, 0);
}

export function songSeconds(s: SongPreset) {
  return (songBars(s) * 240) / s.bpm;
}

/**
 * Render bars of the arrangement offline (Node or main thread): each layer's
 * loop is rendered once and gated per bar with short ramps.
 */
export function mixSong(p: Project, sr: number, fromBar = 0, bars = p.song?.bars ?? 4, drums = p.drums ?? 1): Float32Array {
  const barLen = Math.round((sr * 240) / p.bpm);
  const out = new Float32Array(barLen * bars);
  const ramp = 1 - Math.exp(-1 / (sr * 0.004));
  for (const l of [...p.decks.A.layers, ...p.decks.B.layers]) {
    if (l.mute) continue;
    let active = false;
    for (let b = 0; b < bars && !active; b++) active = !p.song || clipActive(p.song, l.id, (fromBar + b) % p.song.bars);
    if (!active) continue;
    const c = compile(l.formula);
    if (!c.ok) continue;
    let loop: Float32Array = new Float32Array(barLen * l.bars);
    const r = tuneRatio(l);
    makeRenderer(c.code)(loop, 0, sr / r, p.bpm / r, Object.fromEntries(Object.entries(l.params).map(([k, v]) => [k, v.value])));
    const shape = layerShape(l, p.bpm, sr);
    if (needsShape(shape)) loop = shapeLoop(loop, sr, shape);
    const vol = l.volume * l.volume * (isDrumLayer(l) ? drums : 1);
    if (vol <= 0) continue;
    const fades = p.song?.clips[l.id]?.some((x) => x.fadeIn || x.fadeOut);
    let g = 0;
    for (let b = 0; b < bars; b++) {
      const song = fromBar + b;
      const target = p.song ? (clipActive(p.song, l.id, song % p.song.bars) ? 1 : 0) : 1;
      if (!target && g < 1e-4) {
        g = 0;
        continue;
      }
      const loopOffset = (song % l.bars) * barLen;
      for (let i = 0; i < barLen; i++) {
        const want = fades && target ? clipLevel(p.song, l.id, song + i / barLen) : target;
        g += (want - g) * ramp;
        out[b * barLen + i] += loop[loopOffset + i] * g * vol;
      }
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.95) {
    const k = 1 / Math.tanh(peak);
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]) * k * 0.92;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Songs                                                               */
/* ------------------------------------------------------------------ */

const K4 = "X...X...X...X...";
const OFFHAT = "..x...x...x...x.";
const CLAP24 = "....X.......X...";
const HATS16 = "xxXxxxXxxxXxxxXx";
const ROLL = "x.x.x.x.xxxxXXXX";

const crash = (deck: DeckId, on: string): SongLayerDef => ({ name: "Crash", deck, on, inst: "cymbal", pat: "X...............", cfg: { rate: 4 }, volume: 0.7 });
const roll = (deck: DeckId, on: string): SongLayerDef => ({ name: "Snare roll", deck, on, inst: "snare", pat: ROLL, cfg: { level: 0.45 } });
const riser = (deck: DeckId, on: string): SongLayerDef => ({ name: "Riser", deck, on, formula: RISER, bars: 4, volume: 0.75 });
const impact = (deck: DeckId, on: string): SongLayerDef => ({ name: "Impact", deck, on, inst: "kick", pat: "X...............", cfg: { rate: 4, decay: 1.6, drop: 6, level: 0.85 } });

const CLUB = "intro:16 build:8 drop1=drop:16 break:16 build2=build:8 drop2=drop:16 outro:16";

const sweep = (deck: DeckId, on: string): SongLayerDef => ({ name: "Sweep", deck, on, preset: "sweep" });
const downlifter = (deck: DeckId, on: string): SongLayerDef => ({ name: "Downlifter", deck, on, preset: "downlifter" });
/** A minor, one chord: techno often sits on a single chord and moves the sound instead. */
const AMIN = { c: [0, 0, 0, 0], q: [3, 3, 3, 3] };
const ACID_A = "A1 . A1! A2~ . C2 A1 G1~ A1 . E2! . A1 - C2~ D2";
const ACID_B = "A1 A1 . A2! . A1 C2~ . A1! . G1 A1 . E2~ D2 C2";
const ACID_C = "A2! A2 . A2~ C3! . A2 . E3 . A2! D3~ . A2 C3 .";
const ACID_D = "E2 . E2! G2~ . E2 . A2! . E2 D2~ . E2 . G2 B2~";
const BELL_RIFF = "A4 . . E5 . . A4 . C5 . . A4 . . G4 . A4 . . E5 . . A4 . D5 . . C5 . A4 . .";
const MELODIC_LEAD = "E5 - - - C5 - A4 - B4 - - - G4 - D5 - C5 - - - A4 - F4 - G#4 - - - B4 - E5 -";

export const SONGS: SongPreset[] = [
  /* ---------------------------- Techno ---------------------------- */
  {
    id: "hard-pressure",
    name: "Hard Pressure",
    category: "Techno",
    genre: "Hard techno",
    mood: ["relentless", "dark", "industrial"],
    bpm: 150,
    blurb: "Distorted kick with a rumble under it, metal hits in a big room, an alarm stab into echo and a short breakdown that slams back in.",
    form: "intro:16 build:8 drop1=drop:16 break:8 build2=build:8 drop2=drop:16 outro:8",
    layers: [
      { name: "Hard kick", deck: "A", on: "intro build:first6 drop build2:first4 outro", preset: "hard-kick" },
      { name: "Rumble", deck: "A", on: "intro:from8 build:first6 drop outro:first4", formula: rumble(29, 0.45, 3), bars: 1, volume: 0.8 },
      { name: "Open hat", deck: "A", on: "intro:from8 build drop build2:half outro", preset: "open-hat" },
      { name: "Clap", deck: "A", on: "build:from4 drop", preset: "room-clap" },
      { name: "16th hats", deck: "A", on: "drop2", inst: "hat", pat: HATS16, cfg: { level: 0.16, decay: 50 } },
      { name: "Industrial hit", deck: "A", on: "drop break:half", preset: "industrial" },
      roll("A", "build:last2 build2:last4"),
      crash("A", "drop:first4"),
      { name: "Alarm stab", deck: "B", on: "drop break:first4", formula: stab(DARK, 60, "x..x..x...x..x..", "sqr", 0.08, 11), fx: { echo: 0.35, echoTime: 3, tone: -0.15 } },
      { name: "Hoover", deck: "B", on: "drop2", formula: arp(DARK, 57, "0.0.3.0.5.0.3.0.", "saw", 0.1, 6), fx: { space: 0.35, punch: 0.3 } },
      { name: "Dark pad", deck: "B", on: "break build2", formula: pad(DARK, 45, "saw", 0.07), volume: 0.75, fx: { space: 0.6 } },
      sweep("B", "build:last4 build2:last4"),
      downlifter("B", "break:first2"),
      impact("B", "drop:first4"),
    ],
  },
  {
    id: "concrete-hall",
    name: "Concrete Hall",
    category: "Techno",
    genre: "Berlin techno",
    mood: ["dark", "hypnotic", "heavy"],
    bpm: 130,
    blurb: "In the style of Berlin's Berghain sound (Ben Klock, Marcel Dettmann): a deep kick on a rumble, dry percussion that stacks up bar by bar, a dub chord far off in the room and a low chant drifting in over the break.",
    form: "intro:16 groove:16 peak1=peak:16 break:8 build:8 peak2=peak:16 outro:16",
    layers: [
      { name: "Kick", deck: "A", on: "intro groove peak build:first6 outro", inst: "kick", pat: K4, feel: "deep", cfg: { drive: 0.5 }, fx: { punch: 0.2 } },
      { name: "Rumble", deck: "A", on: "intro:from8+fadein8 groove peak outro:first8+fadeout8", formula: rumble(31, 0.4, 2.6), bars: 1, volume: 0.8, fx: { tone: -0.25 } },
      { name: "Hats", deck: "A", on: "intro:fadein16 groove peak build outro:fadeout16", inst: "hat", pat: "x.xxx.xxx.xxx.xx", feel: "tight", cfg: { level: 0.2 } },
      { name: "Open hat", deck: "A", on: "groove:from8 peak", preset: "open-hat" },
      { name: "Clap", deck: "A", on: "peak build:from4", inst: "clap", pat: CLAP24, feel: "hard", fx: { space: 0.45 } },
      { name: "Rim", deck: "A", on: "groove peak", inst: "rim", pat: "...x..x...x....x", fx: { echo: 0.35, echoTime: 3, space: 0.2 } },
      { name: "Ride", deck: "A", on: "peak2 outro:first8+fadeout8", preset: "ride", fx: { tune: -2 } },
      crash("A", "peak:first4"),
      { name: "Sub", deck: "B", on: "groove:from8 peak", formula: bass(AMIN, 33, "..x...x...x...x.", "sine", 0.4, 6), fx: { tone: -0.3 } },
      { name: "Far chord", deck: "B", on: "groove:from8+fadein8 peak1 break peak2:half", preset: "dub-chord", fx: { tone: -0.55, echo: 0.6, echoTime: 3, space: 0.75 } },
      { name: "Metal", deck: "B", on: "peak", preset: "industrial", fx: { space: 0.6, tone: 0.3, tune: -5 } },
      { name: "Chant", deck: "B", on: "break:fadein4 build peak2:first8+fadeout4", vocal: "chant-low", volume: 0.7, fx: { space: 0.7, echo: 0.25, echoTime: 6, tune: -2, tone: -0.2 } },
      { name: "Drone", deck: "B", on: "break:fadein4 build", formula: pad(DRONE, 33, "saw", 0.08, 3), volume: 0.7, fx: { tone: -0.4, space: 0.6 } },
      sweep("B", "build:last4"),
      downlifter("B", "break:first2"),
      impact("B", "peak2:first4"),
    ],
  },
  {
    id: "bell-tower",
    name: "Bell Tower",
    category: "Techno",
    genre: "Detroit techno",
    mood: ["relentless", "futuristic", "driving"],
    bpm: 136,
    blurb: "In the style of Detroit techno like Jeff Mills: fast 909 hats that never stop, a ringing bell riff, tom grooves and a shout that echoes into the drop. The bells jump an octave in the last drop.",
    form: "intro:8 groove:16 drop1=drop:16 break:8 build:8 drop2=drop:16 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "intro groove drop build:first6 outro", inst: "kick", pat: K4, feel: "punchy", cfg: { drive: 0.55 } },
      { name: "909 hats", deck: "A", on: "intro:fadein8 groove drop build outro:fadeout8", inst: "hat", pat: HATS16, feel: "tight", cfg: { level: 0.2, swing: 0.04 } },
      { name: "Open hat", deck: "A", on: "groove:from8 drop", preset: "open-hat" },
      { name: "Clap", deck: "A", on: "drop build:from4", preset: "room-clap" },
      { name: "Toms", deck: "A", on: "groove drop2", inst: "tom", pat: "x..x..x.....x.x.", cfg: { level: 0.5 }, fx: { space: 0.25 } },
      { name: "Ride", deck: "A", on: "drop2", preset: "ride" },
      roll("A", "build:last2"),
      crash("A", "drop:first4"),
      { name: "Bells", deck: "B", on: "groove:from8+fadein8 drop1 break build", formula: bells(BELL_RIFF), bars: 2, volume: 0.8, fx: { echo: 0.3, echoTime: 2, space: 0.35 } },
      { name: "High bells", deck: "B", on: "drop2", formula: bells(BELL_RIFF, 0.13, 6), bars: 2, volume: 0.75, fx: { tune: 12, tone: 0.2, echo: 0.4, echoTime: 3, space: 0.3 } },
      { name: "Stab", deck: "B", on: "drop", formula: stab(DARK, 57, "x.....x...x.....", "saw", 0.08, 18), fx: { punch: 0.3, tone: -0.1 } },
      { name: "Bass", deck: "B", on: "groove:from8 drop outro:first4", formula: bass(DARK, 33, "x.x.x.x.x.x.x.x.", "saw", 0.36, 12), fx: { tone: -0.3 } },
      { name: "Who!", deck: "B", on: "drop:first4", vocal: "who", cfg: { rate: 4 }, volume: 0.9, fx: { echo: 0.45, echoTime: 3, space: 0.4 } },
      { name: "Pad", deck: "B", on: "break:fadein4 build", formula: pad(DARK, 45, "saw", 0.06, 2), volume: 0.7, fx: { space: 0.7 } },
      sweep("B", "build:last4"),
      downlifter("B", "break:first2"),
    ],
  },
  {
    id: "afterglow",
    name: "Afterglow",
    category: "Techno",
    genre: "Melodic techno",
    mood: ["emotional", "epic", "night"],
    bpm: 123,
    blurb: "In the style of melodic techno labels like Afterlife (Tale Of Us): an echoing arp over four minor chords, a sung voice, a choir that swells through the breakdown and a lead that only arrives at the end.",
    form: CLUB,
    layers: [
      { name: "Kick", deck: "A", on: "intro build:first6 drop build2:first6 outro:first12+fadeout4", inst: "kick", pat: K4, feel: "deep" },
      { name: "Rumble", deck: "A", on: "build:half drop outro:first8", formula: rumble(33, 0.3, 1.8), bars: 1, volume: 0.7, fx: { tone: -0.3 } },
      { name: "Off hat", deck: "A", on: "intro:from8+fadein8 build drop build2 outro:first8", inst: "hat", pat: OFFHAT, cfg: { decay: 20, level: 0.3 } },
      { name: "Shaker", deck: "A", on: "drop build2:half", inst: "hat", pat: HATS16, feel: "soft", cfg: { swing: 0.1, level: 0.16 } },
      { name: "Clap", deck: "A", on: "drop", preset: "room-clap", fx: { space: 0.55 } },
      { name: "Perc", deck: "A", on: "drop break:from8", inst: "perc", pat: "..x.....x..x....", feel: "soft", fx: { echo: 0.4, echoTime: 3, space: 0.3 } },
      roll("A", "build:last2 build2:last2"),
      crash("A", "drop:first4 break:first4"),
      { name: "Arp", deck: "B", on: "intro:from8+fadein8 build drop break:from8 build2", formula: arp(SAD, 57, "035803580358t853", "saw", 0.1, 12), fx: { tone: -0.15, echo: 0.4, echoTime: 3, space: 0.45 } },
      { name: "Lead", deck: "B", on: "drop2 outro:first8+fadeout8", formula: melody(MELODIC_LEAD, "saw", 0.11, 1.4), fx: { space: 0.6, echo: 0.3, echoTime: 3 } },
      { name: "Bass", deck: "B", on: "build:half drop outro:first8", formula: bass(SAD, 33, ".xx..xx..xx..xx.", "saw", 0.36, 8), fx: { tone: -0.35 } },
      { name: "Pad", deck: "B", on: "intro:fadein8 break:fadein8 build2 drop2 outro:fadeout16", formula: pad(SAD, 57, "saw", 0.06, 2.5), volume: 0.7, fx: { space: 0.8, tone: -0.2 } },
      { name: "Voice", deck: "B", on: "drop1:from8 break", vocal: "ah-a", pat: "0.......7...5...", volume: 0.8, fx: { space: 0.7, echo: 0.35, echoTime: 6 } },
      { name: "Choir", deck: "B", on: "break:fadein8 build2 drop2:first8+fadeout4", vocal: "crowd-uh", volume: 0.8, fx: { tune: 4, space: 0.6, tone: -0.2 } },
      sweep("B", "build:last4 build2:last4"),
      downlifter("B", "break:first2"),
    ],
  },
  {
    id: "iron-lung",
    name: "Iron Lung",
    category: "Techno",
    genre: "Industrial techno",
    mood: ["aggressive", "dark", "raw"],
    bpm: 148,
    blurb: "In the style of industrial hard techno like I Hate Models and Sara Landry: a distorted kick on a gritty rumble, metal hits in a huge room, a screaming acid line, crowd shouts and a chant over a short, dark break.",
    form: "intro:16 build:8 drop1=drop:16 break:8 build2=build:8 drop2=drop:16 outro:8",
    layers: [
      { name: "Hard kick", deck: "A", on: "intro build:first6 drop build2:first4 outro", preset: "hard-kick" },
      { name: "Rumble", deck: "A", on: "intro:from8+fadein8 build:first6 drop outro:first4", formula: rumble(29, 0.46, 3.5), bars: 1, volume: 0.8, fx: { tone: -0.15 } },
      { name: "Clap", deck: "A", on: "build:from4 drop", inst: "clap", pat: CLAP24, feel: "hard", fx: { space: 0.5 } },
      { name: "Hats", deck: "A", on: "drop build2:half", inst: "hat", pat: HATS16, feel: "tight", cfg: { level: 0.18 } },
      { name: "Metal hit", deck: "A", on: "intro:from8 drop break:half", preset: "industrial", fx: { tune: -3, space: 0.7, tone: 0.2 } },
      { name: "Open hat", deck: "A", on: "drop2 outro", preset: "open-hat" },
      roll("A", "build:last2 build2:last4"),
      crash("A", "drop:first4"),
      { name: "Acid scream", deck: "B", on: "drop2 outro:first4+fadeout4", formula: acid303(ACID_C, "sqr", 0.26), params: acidKnobs(700, 0.85, 0.6), bars: 1, volume: 0.65, fx: { echo: 0.35, echoTime: 3, tone: 0.15 } },
      { name: "Alarm", deck: "B", on: "drop1 break:first4+fadeout2", formula: stab(DARK, 60, "x..x..x...x..x..", "sqr", 0.07, 12), fx: { echo: 0.3, echoTime: 3, punch: 0.3 } },
      { name: "Hey!", deck: "B", on: "drop", vocal: "big-hey", cfg: { rate: 8 }, volume: 0.9, fx: { space: 0.4, echo: 0.3, echoTime: 4 } },
      { name: "Chant", deck: "B", on: "break:fadein4 build2", vocal: "chant-high", volume: 0.65, fx: { tune: -3, space: 0.7, echo: 0.3, echoTime: 6 } },
      { name: "Pad", deck: "B", on: "break:fadein4 build2", formula: pad(DARK, 45, "saw", 0.07), volume: 0.7, fx: { space: 0.7, tone: -0.3 } },
      sweep("B", "build:last4 build2:last4"),
      downlifter("B", "break:first2"),
      impact("B", "drop:first4"),
    ],
  },
  {
    id: "rubber-acid",
    name: "Rubber Acid",
    category: "Techno",
    genre: "Acid techno",
    mood: ["squelchy", "euphoric", "rolling"],
    bpm: 134,
    blurb: "In the style of 90s acid like Hardfloor: two 303 lines answering each other, the filter opening through every build, swung 909 hats and little vocal shots bouncing in the echo.",
    form: CLUB,
    layers: [
      { name: "Kick", deck: "A", on: "intro build:first6 drop build2:first6 outro:first12", inst: "kick", pat: K4, feel: "punchy", cfg: { drive: 0.55 } },
      { name: "Clap", deck: "A", on: "build:from4 drop build2", preset: "room-clap" },
      { name: "Open hat", deck: "A", on: "intro:from8 build drop build2 outro:first8", preset: "open-hat" },
      { name: "909 hats", deck: "A", on: "drop break:from8 build2", inst: "hat", pat: HATS16, feel: "tight", cfg: { level: 0.17, swing: 0.08 } },
      { name: "Ride", deck: "A", on: "drop2", preset: "ride" },
      { name: "Toms", deck: "A", on: "drop1 break:from12", inst: "tom", pat: "..x...x.....x...", cfg: { level: 0.45 } },
      roll("A", "build:last2 build2:last2"),
      crash("A", "drop:first4"),
      { name: "Acid", deck: "B", on: "intro:from8+fadein8 drop outro:fadeout16", formula: acid303(ACID_A), params: acidKnobs(360, 0.75, 0.55), bars: 1, volume: 0.75, fx: { echo: 0.25, echoTime: 3 } },
      { name: "Acid answer", deck: "B", on: "drop2 break:half", formula: acid303(ACID_D, "sqr", 0.24), params: acidKnobs(450, 0.7, 0.6), bars: 1, volume: 0.6, fx: { tune: 12, tone: 0.1, echo: 0.35, echoTime: 3, space: 0.2 } },
      { name: "Acid build", deck: "B", on: "build build2", formula: acid303(ACID_A, "saw", 0.3, 3), params: acidKnobs(150, 0.85, 0.35), bars: 4, volume: 0.75, fx: { echo: 0.3, echoTime: 3 } },
      { name: "Deep acid", deck: "B", on: "break:first8+fadein4", formula: acid303(ACID_B), params: acidKnobs(130, 0.9, 0.2), bars: 1, volume: 0.7, fx: { echo: 0.5, echoTime: 6, space: 0.5 } },
      { name: "Aha", deck: "B", on: "drop2", vocal: "aha", pat: "....0.......0...", volume: 0.85, fx: { echo: 0.5, echoTime: 3, space: 0.3 } },
      { name: "Woop", deck: "B", on: "drop1 build2", vocal: "woop", cfg: { rate: 8 }, pat: "..............0.", volume: 0.85, fx: { echo: 0.4, echoTime: 3 } },
      sweep("B", "build:last4 build2:last4"),
      downlifter("B", "break:first2"),
    ],
  },
  {
    id: "peak-hour",
    name: "Peak Hour",
    category: "Techno",
    genre: "Peak-time techno",
    mood: ["driving", "big", "euphoric"],
    bpm: 132,
    blurb: "A rolling 16th bass ducked by the kick, ride and open hats, a dub chord into a dotted echo and long sweeps into every drop.",
    form: CLUB,
    layers: [
      { name: "Kick", deck: "A", on: "intro build:first6 drop build2:first6 outro:first12", inst: "kick", pat: K4, cfg: { drive: 0.5 } },
      { name: "Rumble", deck: "A", on: "intro:from8 drop1", formula: rumble(33, 0.36), bars: 1, volume: 0.75 },
      { name: "Open hat", deck: "A", on: "intro:from8 build drop build2 outro:first8", preset: "open-hat" },
      { name: "Ride", deck: "A", on: "drop2 outro:first8", preset: "ride" },
      { name: "Clap", deck: "A", on: "build:from4 drop build2", preset: "room-clap" },
      { name: "Shaker", deck: "A", on: "drop", inst: "hat", pat: HATS16, cfg: { level: 0.12, swing: 0.06 } },
      roll("A", "build:last2 build2:last2"),
      crash("A", "drop:first4 break:first4"),
      { name: "Rolling bass", deck: "B", on: "build:half drop outro:first8", formula: bass(AMIN, 33, ".xxx.xxx.xxx.xxx", "saw", 0.4, 10), fx: { tone: -0.2 } },
      { name: "Dub chord", deck: "B", on: "intro:from8 drop break", preset: "dub-chord" },
      { name: "Bleep", deck: "B", on: "drop2 break:from8 build2", formula: bleep(76, "x..x..x...x..x..", 0.2), bars: 1, fx: { echo: 0.5, echoTime: 3, space: 0.2 } },
      { name: "Pad", deck: "B", on: "break build2", formula: pad(DEEP, 45, "saw", 0.06, 2), volume: 0.7, fx: { space: 0.7 } },
      sweep("B", "build:last4 build2:last4"),
      downlifter("B", "break:first2"),
      impact("B", "drop:first4"),
    ],
  },
  {
    id: "hypnotic",
    name: "Hypnotic State",
    category: "Techno",
    genre: "Hypnotic techno",
    mood: ["deep", "trance-like", "minimal"],
    bpm: 128,
    blurb: "Almost nothing changes and that is the point: a rumble, a bleep in a long echo and a chord far away in the room, layered bar by bar.",
    form: "intro:16 groove:16 deep:16 break:8 build:8 drop:16 outro:16",
    layers: [
      { name: "Kick", deck: "A", on: "intro groove deep build:first6 drop outro", inst: "kick", pat: K4, cfg: { drive: 0.3, decay: 7.5 } },
      { name: "Rumble", deck: "A", on: "groove deep drop", formula: rumble(31, 0.34, 1.8), bars: 1, volume: 0.75 },
      { name: "Off-hat", deck: "A", on: "intro:from8 groove deep drop outro:first8", inst: "hat", pat: OFFHAT, cfg: { decay: 24, level: 0.3 } },
      { name: "Shaker", deck: "A", on: "deep drop", inst: "hat", pat: "x.xxx.xxx.xxx.xx", cfg: { level: 0.1, swing: 0.1, decay: 60 } },
      { name: "Rim", deck: "A", on: "groove:from8 deep drop", inst: "rim", pat: "...x..x....x.x..", fx: { echo: 0.3, echoTime: 3 } },
      { name: "Bleep", deck: "B", on: "groove deep break build drop", formula: bleep(69, "..x..X....x..x..", 0.2), bars: 1, fx: { echo: 0.65, echoTime: 3, space: 0.3 } },
      { name: "Far chord", deck: "B", on: "deep break drop", preset: "dub-chord", fx: { tone: -0.5, echo: 0.5, echoTime: 6, space: 0.8 } },
      { name: "Low drone", deck: "B", on: "break build", formula: pad(DRONE, 33, "tri", 0.1, 3), volume: 0.7, fx: { space: 0.5 } },
      sweep("B", "build:last4"),
    ],
  },
  {
    id: "acid-ritual",
    name: "Acid Ritual",
    category: "Techno",
    genre: "Acid techno",
    mood: ["squelchy", "hypnotic", "raw"],
    bpm: 135,
    blurb: "A 303-style line with accents and slides, its filter opening through the build, a second, brighter line in the last drop.",
    form: CLUB,
    layers: [
      { name: "Kick", deck: "A", on: "intro build:first6 drop build2:first6 outro:first12", inst: "kick", pat: K4, cfg: { drive: 0.6 } },
      { name: "Rumble", deck: "A", on: "drop outro:first8", formula: rumble(33, 0.32), bars: 1, volume: 0.7 },
      { name: "Open hat", deck: "A", on: "intro:from8 build drop build2 outro:first8", preset: "open-hat" },
      { name: "Clap", deck: "A", on: "drop build2", preset: "room-clap" },
      { name: "Ride", deck: "A", on: "drop2", preset: "ride" },
      { name: "Perc", deck: "A", on: "drop break:from8", inst: "perc", pat: "..x....x..x....x", cfg: { level: 0.24 }, fx: { echo: 0.25, echoTime: 3 } },
      roll("A", "build:last2 build2:last2"),
      crash("A", "drop:first4"),
      { name: "Acid", deck: "B", on: "intro:from8 drop1 outro:first8", formula: acid303(ACID_A), params: acidKnobs(300, 0.7, 0.5), bars: 1, volume: 0.75, fx: { echo: 0.2, echoTime: 3 } },
      { name: "Acid build", deck: "B", on: "build build2", formula: acid303(ACID_A, "saw", 0.3, 2.5), params: acidKnobs(160, 0.8, 0.35), bars: 4, volume: 0.75, fx: { echo: 0.3, echoTime: 3 } },
      { name: "Acid 2", deck: "B", on: "drop2", formula: acid303(ACID_B, "sqr"), params: acidKnobs(520, 0.75, 0.7), bars: 1, volume: 0.7, fx: { echo: 0.3, echoTime: 3, space: 0.15 } },
      { name: "Break acid", deck: "B", on: "break", formula: acid303(ACID_B), params: acidKnobs(140, 0.9, 0.25), bars: 1, volume: 0.7, fx: { echo: 0.5, echoTime: 6, space: 0.5 } },
      { name: "Pad", deck: "B", on: "break build2:first4", formula: pad(DARK, 45, "saw", 0.06), volume: 0.7, fx: { space: 0.6 } },
      sweep("B", "build:last4 build2:last4"),
      downlifter("B", "break:first2"),
    ],
  },
  /* ----------------------------- Club ----------------------------- */
  {
    id: "warehouse",
    name: "Warehouse Pressure",
    category: "Techno",
    genre: "Techno",
    mood: ["dark", "driving"],
    bpm: 130,
    blurb: "A dark four-chord loop, rolling bass, an acid line in the second drop and a breakdown that strips it to a pad.",
    form: CLUB,
    layers: [
      { name: "Kick", deck: "A", on: "intro build:first6 drop build2:first6 outro:first12", inst: "kick", pat: K4, cfg: { drive: 0.45 } },
      { name: "Break kick", deck: "A", on: "break:from8", inst: "kick", pat: "X.......X.......", cfg: { decay: 9, level: 0.7 } },
      { name: "Off-hat", deck: "A", on: "intro:from8 build drop break:from12 build2 outro:first8", inst: "hat", pat: OFFHAT },
      { name: "16th hats", deck: "A", on: "drop build2:half", inst: "hat", pat: HATS16, cfg: { level: 0.15 } },
      { name: "Clap", deck: "A", on: "build:from4 drop build2", inst: "clap", pat: CLAP24 },
      { name: "Rim groove", deck: "A", on: "drop2 outro:first8", inst: "rim", pat: "..x..x....x..x.x" },
      roll("A", "build:last2 build2:last2"),
      crash("A", "drop:first4 break:first4"),
      { name: "Rolling bass", deck: "B", on: "build:half drop outro:first8", formula: bass(DARK, 33, ".xxx.xxx.xxx.xxx", "saw", 0.42, 9) },
      { name: "Acid", deck: "B", on: "drop2 break:from12", preset: "acid", volume: 0.7 },
      { name: "Dark pad", deck: "B", on: "intro:from8 break build2", formula: pad(DARK, 45, "saw", 0.07), volume: 0.75 },
      { name: "Stabs", deck: "B", on: "drop2 break:half", formula: stab(DARK, 57, "..x...x...x..x..", "saw", 0.1) },
      { name: "Arp", deck: "B", on: "break:from8 build2 drop2", formula: arp(DARK, 57, "0358035803580358", "saw", 0.12, 12) },
      riser("B", "build:last4 build2:last4"),
      impact("B", "drop:first4"),
    ],
  },
  {
    id: "trance",
    name: "Trance Ascent",
    category: "Club",
    genre: "Trance",
    mood: ["euphoric", "epic"],
    bpm: 138,
    blurb: "Off-beat bass, a gated supersaw arp and a long breakdown where the lead takes over before the final drop.",
    form: "intro:16 build:8 drop1=drop:16 break:16 build2=build:8 drop2=drop:16 peak:8 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "intro build:first6 drop build2:first4 peak outro", inst: "kick", pat: K4 },
      { name: "Open hat", deck: "A", on: "intro:from8 build drop peak", inst: "hat", pat: OFFHAT, cfg: { decay: 16 } },
      { name: "Clap", deck: "A", on: "drop peak", inst: "clap", pat: CLAP24 },
      { name: "Shaker", deck: "A", on: "drop2 peak build2:half", inst: "hat", pat: HATS16, cfg: { level: 0.13, swing: 0.08 } },
      roll("A", "build:last2 build2:last4"),
      crash("A", "drop:first4 peak:first4 break:first4"),
      impact("A", "drop:first4 peak:first4"),
      { name: "Off-beat bass", deck: "B", on: "build drop peak outro:first4", formula: bass(EPIC, 33, "..x...x...x...x.", "saw", 0.45, 10) },
      { name: "Supersaw pad", deck: "B", on: "intro:from8 break build2 drop2 peak", formula: pad(EPIC, 57, "saw", 0.08, 2), volume: 0.75 },
      { name: "Gated arp", deck: "B", on: "drop peak break:from8", formula: arp(EPIC, 69, "0358t8530358t853", "saw", 0.1, 14) },
      { name: "Lead", deck: "B", on: "break:from8 drop2 peak", formula: melody("E5 - - - D5 - C5 - B4 - - - C5 - D5 - E5 - - - G5 - - - F5 - E5 - D5 - - -", "saw", 0.12, 1.2) },
      { name: "Pluck echo", deck: "B", on: "drop2 peak", formula: arp(EPIC, 81, "8.5.3.0.8.5.3.0.", "tri", 0.08, 18) },
      riser("B", "build:last4 build2"),
      { name: "Endless riser", deck: "B", on: "break:last8", preset: "shepard", volume: 0.5 },
    ],
  },
  {
    id: "deep-house",
    name: "Sunday Deep House",
    category: "Club",
    genre: "House",
    mood: ["warm", "groovy"],
    bpm: 122,
    blurb: "Swung hats, minor-seventh stabs, a walking bass and a vocal-like lead that answers the chords.",
    form: "intro:8 groove:16 lift:8 drop1=drop:16 break:8 drop2=drop:16 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "intro groove lift drop outro", inst: "kick", pat: K4, cfg: { decay: 8 } },
      { name: "Clap", deck: "A", on: "groove:from8 lift drop", inst: "clap", pat: CLAP24 },
      { name: "Swing hat", deck: "A", on: "intro groove lift drop outro", inst: "hat", pat: "x.X.x.X.x.X.x.Xx", cfg: { swing: 0.22 } },
      { name: "Shaker", deck: "A", on: "drop break", inst: "hat", pat: HATS16, cfg: { level: 0.12, swing: 0.22 } },
      { name: "Conga", deck: "A", on: "lift drop2", inst: "tom", pat: "..x..x....x.x...", cfg: { level: 0.45 } },
      crash("A", "drop:first4"),
      { name: "Chord stabs", deck: "B", on: "groove lift drop break:half outro", formula: stab(DEEP, 53, "..x-..x...x-..x.", "tri", 0.13, 9) },
      { name: "Walking bass", deck: "B", on: "groove:from8 lift drop outro:first4", formula: bass(DEEP, 29, "x..x..x...x..x..", "sine", 0.55, 5, "t8") },
      { name: "Pad", deck: "B", on: "intro break drop2", formula: pad(DEEP, 53, "tri", 0.08), volume: 0.7 },
      { name: "Lead", deck: "B", on: "drop2 break:half", formula: melody("C5 - Eb5 - . . G5 F5 Eb5 - - - . . C5 - Bb4 - C5 - . . Eb5 - D5 - - - . . . .", "fm", 0.12, 1.6) },
      { name: "Organ hits", deck: "B", on: "drop1", formula: arp(DEEP, 65, "..0...3...5...3.", "sine", 0.12, 8) },
    ],
  },
  {
    id: "liquid",
    name: "Liquid Steps",
    category: "Club",
    genre: "Drum & bass",
    mood: ["rolling", "bright"],
    bpm: 172,
    blurb: "Two-step drums at 172, a rolling sub following the chords and a pluck melody floating over a soft pad.",
    form: "intro:8 build:8 drop1=drop:24 break:16 drop2=drop:24 outro:16",
    layers: [
      { name: "DnB kick", deck: "A", on: "build:half drop outro:first8", inst: "kick", pat: "X.........X.....", cfg: { decay: 10 } },
      { name: "DnB snare", deck: "A", on: "build:half drop outro:first8", inst: "snare", pat: "....X.......X..x" },
      { name: "Shuffle hat", deck: "A", on: "intro:from4 build drop", inst: "hat", pat: "x.xxx.xxx.xxx.xx", cfg: { level: 0.16 } },
      { name: "Ride", deck: "A", on: "drop2", preset: "ride" },
      { name: "Ghost snares", deck: "A", on: "drop2", inst: "snare", pat: "..x.....x..x..x.", cfg: { level: 0.18 } },
      roll("A", "build:last2 break:last2"),
      crash("A", "drop:first4"),
      { name: "Rolling sub", deck: "B", on: "drop outro:first8", formula: bass(SAD, 29, "x-----x---x-----", "sine", 0.6, 1.8, "tb") },
      { name: "Liquid pad", deck: "B", on: "intro build break drop outro", formula: pad(SAD, 53, "tri", 0.08, 0.8), volume: 0.7 },
      { name: "Pluck", deck: "B", on: "drop break:from8", formula: arp(SAD, 65, "0.3.5.8.5.3.0.5.", "tri", 0.1, 12) },
      { name: "Lead", deck: "B", on: "drop2 break:half", formula: melody("G5 - - - F5 - Eb5 - D5 - - - . . . . Eb5 - - - D5 - C5 - Bb4 - - - C5 - - -", "sine", 0.12, 0.9) },
      riser("B", "build:last4 break:last4"),
    ],
  },
  {
    id: "synthwave",
    name: "Night Drive",
    category: "Club",
    genre: "Synthwave",
    mood: ["nostalgic", "neon"],
    bpm: 100,
    blurb: "Verse and chorus: gated snare, eighth-note bass on the chords and a square lead that sings the hook.",
    form: "intro:8 verse1=verse:16 chorus1=chorus:16 verse2=verse:16 chorus2=chorus:16 bridge:8 chorus3=chorus:16 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "verse chorus bridge:half", inst: "kick", pat: "X.......X.......", cfg: { decay: 8 } },
      { name: "Big snare", deck: "A", on: "verse chorus", inst: "snare", pat: "....X.......X...", cfg: { decay: 6 } },
      { name: "Hats", deck: "A", on: "verse2 chorus", inst: "hat", pat: "x.x.x.x.x.x.x.x." },
      { name: "Toms", deck: "A", on: "verse:end chorus:end bridge:end", inst: "tom", pat: "....x.x.xx.xXxXX" },
      crash("A", "chorus:first4"),
      { name: "Eighth bass", deck: "B", on: "verse chorus outro:first4", formula: bass(POP, 33, "x.x.x.x.x.x.x.x.", "saw", 0.4, 8) },
      { name: "Neon pad", deck: "B", on: "intro verse chorus bridge outro", formula: pad(POP, 57, "saw", 0.07), volume: 0.7 },
      { name: "Hook", deck: "B", on: "chorus", formula: melody("E5 - - - D5 - C5 - D5 - - - . . G4 - A4 - - - C5 - E5 - D5 - - - C5 - - -", "pulse", 0.13, 1) },
      { name: "Verse arp", deck: "B", on: "verse bridge", formula: arp(POP, 69, "0358035803580358", "tri", 0.09, 10) },
      { name: "Bell", deck: "B", on: "chorus2 chorus3 bridge", formula: arp(POP, 81, "8.......5.......", "fm", 0.08, 4) },
    ],
  },
  {
    id: "peak-time",
    name: "Peak Time Rave",
    category: "Techno",
    genre: "Hard techno",
    mood: ["intense", "raw"],
    bpm: 145,
    blurb: "Distorted kick, a wobbling bass, alarm stabs and a breakdown that comes back twice as hard.",
    form: "intro:8 build:8 drop1=drop:16 break:8 build2=build:8 drop2=drop:16 peak:8 outro:8",
    layers: [
      { name: "Hard kick", deck: "A", on: "intro build:first6 drop build2:first4 peak outro", inst: "kick", pat: K4, cfg: { drive: 0.9, decay: 5 } },
      { name: "Ride", deck: "A", on: "drop peak", preset: "ride" },
      { name: "Clap", deck: "A", on: "build drop peak", inst: "clap", pat: CLAP24 },
      { name: "Hats", deck: "A", on: "drop2 peak", inst: "hat", pat: HATS16, cfg: { level: 0.18 } },
      roll("A", "build:last2 build2"),
      crash("A", "drop:first4 peak:first4"),
      impact("A", "drop:first4 peak:first4"),
      { name: "Wobble bass", deck: "B", on: "drop peak", formula: wobble(DARK, 33, 2, 0.36) },
      { name: "Alarm stab", deck: "B", on: "drop2 peak break", formula: stab(DARK, 60, "x..x..x...x..x..", "sqr", 0.09, 10) },
      { name: "Rave lead", deck: "B", on: "drop2 peak", formula: arp(DARK, 69, "0.0.3.0.5.0.8.5.", "saw", 0.12, 8) },
      { name: "Pad", deck: "B", on: "break build2", formula: pad(DARK, 45, "saw", 0.07), volume: 0.75 },
      riser("B", "build:last4 build2:last4"),
    ],
  },
  {
    id: "halftime",
    name: "Halftime Pressure",
    category: "Club",
    genre: "Bass music",
    mood: ["heavy", "wide"],
    bpm: 140,
    blurb: "Half-time drums with the snare on three, a folded wobble bass and an eerie arp in the breakdown.",
    form: "intro:8 build:8 drop1=drop:16 break:16 build2=build:8 drop2=drop:16 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "drop outro:first4", inst: "kick", pat: "X.........X.....", cfg: { decay: 7, drive: 0.4 } },
      { name: "Snare on 3", deck: "A", on: "drop outro:first4", inst: "snare", pat: "........X.......", cfg: { decay: 5 } },
      { name: "Hats", deck: "A", on: "build drop", inst: "hat", pat: "x.x.x.xxx.x.x.xx", cfg: { level: 0.16 } },
      { name: "Build snare", deck: "A", on: "build build2", inst: "snare", pat: "x...x...x.x.xxxx", cfg: { level: 0.4 } },
      crash("A", "drop:first4"),
      impact("A", "drop:first4"),
      { name: "Wobble", deck: "B", on: "drop1", formula: wobble(HOVER, 33, 1, 0.38) },
      { name: "Fast wobble", deck: "B", on: "drop2", formula: wobble(HOVER, 33, 3, 0.36) },
      { name: "Sub", deck: "B", on: "drop", formula: bass(HOVER, 21, "x---------x-----", "sine", 0.5, 0.6, "tb", 1.2) },
      { name: "Eerie arp", deck: "B", on: "intro break build2", formula: arp(HOVER, 69, "0.5.8.5.3.8.5.0.", "fm", 0.1, 6) },
      { name: "Pad", deck: "B", on: "intro break", formula: pad(HOVER, 45, "tri", 0.08), volume: 0.7 },
      riser("B", "build:last4 build2:last4"),
    ],
  },
  {
    id: "breakbeat",
    name: "Breakbeat Science",
    category: "Club",
    genre: "Breaks",
    mood: ["funky", "punchy"],
    bpm: 132,
    blurb: "Chopped kick and snare patterns that swap every section, a squelchy acid line and stabs on the chords.",
    form: CLUB,
    layers: [
      { name: "Break A", deck: "A", on: "intro:from8 build drop1 outro:first8", inst: "kick", pat: "X.....x...X....." },
      { name: "Break B", deck: "A", on: "drop2 build2", inst: "kick", pat: "X..x..x...X..x.." },
      { name: "Snare", deck: "A", on: "build drop outro:first8", inst: "snare", pat: "....X..x.x..X..." },
      { name: "Hats", deck: "A", on: "intro build drop break:from8", inst: "hat", pat: HATS16, cfg: { level: 0.18 } },
      { name: "Perc", deck: "A", on: "drop2", inst: "perc", pat: "..x...x..x....x." },
      roll("A", "build:last2 build2:last2"),
      crash("A", "drop:first4"),
      { name: "Sub", deck: "B", on: "drop outro:first8", formula: bass(EPIC, 33, "x.....x...x.....", "sine", 0.55, 2, "tb") },
      { name: "Acid", deck: "B", on: "drop2 break:half", preset: "acid", volume: 0.65 },
      { name: "Stabs", deck: "B", on: "drop break", formula: stab(EPIC, 57, "x..x..x.....x...", "saw", 0.1, 16) },
      { name: "FM lead", deck: "B", on: "drop2", formula: melody("A4 - C5 - E5 - D5 . C5 - - - . . . . G4 - B4 - D5 - C5 . B4 - - - . . . .", "fm", 0.12, 2) },
      { name: "Pad", deck: "B", on: "intro break", formula: pad(EPIC, 45, "tri", 0.08), volume: 0.7 },
      riser("B", "build:last4 build2:last4"),
    ],
  },

  /* ----------------------------- Game ----------------------------- */
  {
    id: "pixel-quest",
    name: "Pixel Quest",
    category: "Game",
    genre: "Overworld theme",
    mood: ["heroic", "8-bit"],
    bpm: 150,
    blurb: "A heroic chiptune overworld theme with an A and B section, square-wave bass and a noise drum kit.",
    form: "intro:4 a1=a:16 b1=b:16 a2=a:16 c:8 a3=a:16",
    layers: [
      { name: "Chip kick", deck: "A", on: "a b c", inst: "kick", pat: "X...X...X...X.x.", cfg: { wave: "square", decay: 14, level: 0.65 } },
      { name: "Noise hat", deck: "A", on: "a b", inst: "hat", pat: "x.x.x.x.x.x.x.x.", cfg: { decay: 30 } },
      { name: "Chip snare", deck: "A", on: "a b c", inst: "snare", pat: "....X.......X..x", cfg: { wave: "square" } },
      { name: "Fill", deck: "A", on: "a:end b:end intro:end", inst: "snare", pat: "x.x.xxxxXXXXXXXX", cfg: { wave: "square", level: 0.4 } },
      { name: "Square bass", deck: "B", on: "intro a b c", formula: bass(HERO, 45, "x.x.x.x.x.x.x.x.", "sqr", 0.28, 6, "t8", 1) },
      { name: "Theme", deck: "B", on: "a", formula: melody("C5 - - G4 C5 - E5 - G5 - - - E5 - C5 - F5 - - - A5 - F5 - G5 - - - . . . .", "pulse", 0.13, 1.2) },
      { name: "B theme", deck: "B", on: "b", formula: melody("A5 - G5 - E5 - D5 - C5 - - - D5 - E5 - G5 - - - F5 - E5 - D5 - - - B4 - - -", "pulse", 0.13, 1.2) },
      { name: "Harmony arp", deck: "B", on: "b c a3", formula: arp(HERO, 72, "0358035803580358", "sqr", 0.06, 14) },
      { name: "Bridge chords", deck: "B", on: "c", formula: pad(HERO, 60, "sqr", 0.05, 4) },
    ],
  },
  {
    id: "boss",
    name: "Boss Battle",
    category: "Game",
    genre: "Battle music",
    mood: ["tense", "fast"],
    bpm: 170,
    blurb: "Phase one, phase two, final phase: driving eighth-note bass, alarm arps and a melody that gets more desperate.",
    form: "intro:8 phase1=fight:16 tension:8 phase2=fight:16 final=fight:16 outro:4",
    layers: [
      { name: "Kick", deck: "A", on: "fight tension:half", inst: "kick", pat: "X...X...X...X.X.", cfg: { drive: 0.5 } },
      { name: "Snare", deck: "A", on: "fight", inst: "snare", pat: "....X.......X...", cfg: { level: 0.45 } },
      { name: "Hats", deck: "A", on: "phase2 final", inst: "hat", pat: HATS16, cfg: { level: 0.16 } },
      { name: "Toms", deck: "A", on: "intro:last2 tension:last2 fight:end", inst: "tom", pat: "x.x.x.x.xxxxXXXX" },
      crash("A", "fight:first4"),
      impact("A", "phase1:first4 final:first4 outro"),
      { name: "Driving bass", deck: "B", on: "intro:from4 fight tension", formula: bass(SAD, 33, "xxxxxxxxxxxxxxxx", "saw", 0.34, 10) },
      { name: "Alarm arp", deck: "B", on: "phase2 final tension", formula: arp(SAD, 69, "08350835083508t5", "sqr", 0.08, 12) },
      { name: "Boss theme", deck: "B", on: "phase1 final", formula: melody("A4 - C5 - E5 - A5 - G5 - E5 - F5 - - - E5 - D5 - C5 - D5 - E5 - - - . .", "saw", 0.12, 1.5) },
      { name: "Choir pad", deck: "B", on: "intro tension final outro", formula: pad(SAD, 57, "saw", 0.06, 3), volume: 0.75 },
      riser("B", "tension:last4"),
    ],
  },
  {
    id: "dungeon",
    name: "Dungeon Crawl",
    category: "Game",
    genre: "Dungeon ambience",
    mood: ["eerie", "slow"],
    bpm: 84,
    blurb: "Low drones, dripping plucks, distant toms and wind. Gets darker when danger sneaks in, then settles again.",
    form: "intro:8 explore:16 danger:16 explore2=explore:16 outro:8",
    layers: [
      { name: "Drone", deck: "B", on: "intro explore danger outro", preset: "fold", volume: 0.35 },
      { name: "Wind", deck: "B", on: "intro explore danger outro", formula: WIND, volume: 0.7 },
      { name: "Low pad", deck: "B", on: "explore danger", formula: pad(DRONE, 38, "sine", 0.12, 0.6), volume: 0.7 },
      { name: "Drips", deck: "A", on: "explore outro", formula: arp(HOVER, 76, "0.......5...8...", "sine", 0.1, 16) },
      { name: "Distant toms", deck: "A", on: "danger", inst: "tom", pat: "X.....x.....x...", cfg: { decay: 6, level: 0.5 } },
      { name: "Heartbeat", deck: "A", on: "danger:half", inst: "kick", pat: "X..x............", cfg: { decay: 6, level: 0.55 } },
      { name: "Danger arp", deck: "B", on: "danger", formula: arp(HOVER, 57, "0.3.0.5.0.3.0.8.", "fm", 0.08, 5) },
      { name: "Bell", deck: "A", on: "intro:half explore2 outro", formula: arp(DRONE, 81, "0...............", "fm", 0.07, 1.5) },
    ],
  },
  {
    id: "neon-racer",
    name: "Neon Racer",
    category: "Game",
    genre: "Racing",
    mood: ["fast", "bright"],
    bpm: 160,
    blurb: "Eurobeat energy for a racing game: octave bass, a bright supersaw hook and a final lap that gets everything.",
    form: "start:8 lap1=lap:16 boost:8 lap2=lap:16 final:16 finish:4",
    layers: [
      { name: "Kick", deck: "A", on: "start:from4 lap boost final", inst: "kick", pat: K4 },
      { name: "Clap", deck: "A", on: "lap final", inst: "clap", pat: CLAP24 },
      { name: "Hats", deck: "A", on: "lap boost final", inst: "hat", pat: OFFHAT, cfg: { decay: 14 } },
      { name: "16ths", deck: "A", on: "lap2 final", inst: "hat", pat: HATS16, cfg: { level: 0.14 } },
      roll("A", "boost:last2 start:last2"),
      crash("A", "lap:first4 final:first4 finish"),
      { name: "Octave bass", deck: "B", on: "start lap boost final", formula: arp(POP, 33, "0808080808080808", "saw", 0.22, 9) },
      { name: "Hook", deck: "B", on: "lap1 final", formula: melody("E5 - E5 - D5 - E5 - G5 - - - E5 - D5 - C5 - C5 - B4 - C5 - D5 - - - . . . .", "saw", 0.12, 1.6) },
      { name: "Hook 2", deck: "B", on: "lap2", formula: melody("G5 - G5 - A5 - G5 - E5 - - - D5 - E5 - A5 - G5 - E5 - D5 - C5 - - - . .", "saw", 0.12, 1.6) },
      { name: "Boost arp", deck: "B", on: "boost final", formula: arp(POP, 69, "0358t853035858t8", "sqr", 0.08, 12) },
      { name: "Pad", deck: "B", on: "start boost final finish", formula: pad(POP, 57, "saw", 0.06), volume: 0.7 },
      riser("B", "boost:last4"),
    ],
  },
  {
    id: "cozy-village",
    name: "Cozy Village",
    category: "Game",
    genre: "Town theme",
    mood: ["cozy", "happy"],
    bpm: 96,
    blurb: "A gentle town theme for a farming or puzzle game: plucked chords, a wooden marimba melody and soft brushes.",
    form: "intro:4 a1=a:16 b:16 a2=a:16 outro:4",
    layers: [
      { name: "Soft kick", deck: "A", on: "a b", inst: "kick", pat: "X.......X.......", cfg: { decay: 10, level: 0.5 } },
      { name: "Brush", deck: "A", on: "a b", inst: "hat", pat: "x.xxx.xxx.xxx.xx", cfg: { level: 0.1, swing: 0.2, decay: 20 } },
      { name: "Rim", deck: "A", on: "b a2", inst: "rim", pat: "....x.......x...", cfg: { level: 0.3 } },
      { name: "Plucked chords", deck: "B", on: "intro a b outro", formula: arp(COZY, 60, "0.35.8.35.0.35.8", "tri", 0.1, 7) },
      { name: "Marimba", deck: "B", on: "a", formula: melody("E5 - G5 - C6 - B5 - A5 - - - G5 - - - F5 - A5 - G5 - E5 - D5 - - - . . . .", "sine", 0.14, 4) },
      { name: "B melody", deck: "B", on: "b", formula: melody("A5 - - - G5 - E5 - F5 - - - E5 - C5 - D5 - E5 - F5 - A5 - G5 - - - . . . .", "tri", 0.12, 3) },
      { name: "Bass", deck: "B", on: "a b", formula: bass(COZY, 36, "x.....x.x.......", "sine", 0.4, 3, "t8", 1) },
      { name: "Warm pad", deck: "B", on: "b outro", formula: pad(COZY, 60, "sine", 0.08, 1), volume: 0.7 },
    ],
  },
  {
    id: "space-shooter",
    name: "Space Shooter",
    category: "Game",
    genre: "Arcade",
    mood: ["arcade", "8-bit"],
    bpm: 140,
    blurb: "Stage music for a vertical shooter: fast pulse arps, a bytebeat texture and a hook that loops forever.",
    form: "intro:8 stage1=stage:16 warning:8 stage2=stage:16 outro:4",
    layers: [
      { name: "Chip kick", deck: "A", on: "stage warning:half", inst: "kick", pat: "X...X...X...X...", cfg: { wave: "square", decay: 12, level: 0.6 } },
      { name: "Noise snare", deck: "A", on: "stage", inst: "snare", pat: "....X.......X.x.", cfg: { wave: "noise" } },
      { name: "Noise hat", deck: "A", on: "stage2", inst: "hat", pat: HATS16, cfg: { decay: 40, level: 0.14 } },
      { name: "Pulse arp", deck: "B", on: "intro stage warning outro", formula: arp(EPIC, 69, "08t808t808t808t8", "sqr", 0.07, 16) },
      { name: "Hook", deck: "B", on: "stage", formula: melody("A5 - - - E5 - A5 - C6 - B5 - A5 - G5 - E5 - - - G5 - A5 - - - . . . . . .", "pulse", 0.12, 1.4) },
      { name: "Bass", deck: "B", on: "stage warning", formula: bass(EPIC, 45, "x.x.x.x.x.x.x.x.", "sqr", 0.25, 7, "t8", 1) },
      { name: "Bytebeat", deck: "B", on: "warning stage2", preset: "bytebeat", volume: 0.4 },
      { name: "Siren", deck: "B", on: "warning", formula: "y = 0.12·sqr((700 + 300·sin(2π·beat/2))·t, 0.5)", bars: 1 },
    ],
  },
  {
    id: "title",
    name: "Title Screen",
    category: "Game",
    genre: "Epic theme",
    mood: ["cinematic", "epic"],
    bpm: 100,
    blurb: "Press start: a slow swell, war drums, a brass-like theme and a final statement with everything at once.",
    form: "intro:8 rise:8 theme1=theme:16 interlude:8 theme2=theme:16 finale:8",
    layers: [
      { name: "War drums", deck: "A", on: "rise:half theme finale", inst: "tom", pat: "X..x..X.X..x.xX.", cfg: { decay: 5, level: 0.65 } },
      { name: "Low boom", deck: "A", on: "theme finale", inst: "kick", pat: "X.......X.......", cfg: { decay: 3, drop: 5, level: 0.75 } },
      { name: "Snare", deck: "A", on: "theme2 finale", inst: "snare", pat: "....X.......X..x", cfg: { decay: 6, level: 0.4 } },
      roll("A", "rise:last2 interlude:last2"),
      crash("A", "theme:first4 finale:first4"),
      impact("A", "theme:first4 finale:first4"),
      { name: "Strings", deck: "B", on: "intro rise theme interlude finale", formula: pad(EPIC, 48, "saw", 0.07, 0.8), volume: 0.75 },
      { name: "Brass theme", deck: "B", on: "theme finale", formula: melody("A4 - - - E5 - - - D5 - C5 - B4 - G4 - A4 - - - C5 - E5 - G5 - - - F5 - - -", "saw", 0.13, 0.8) },
      { name: "Ostinato", deck: "B", on: "rise theme interlude finale", formula: arp(EPIC, 57, "0505050505050505", "saw", 0.07, 10) },
      { name: "Bass", deck: "B", on: "theme finale", formula: bass(EPIC, 33, "x-------x-------", "saw", 0.4, 0.8, "tb", 1.4) },
      { name: "Choir", deck: "B", on: "interlude finale", formula: pad(EPIC, 60, "sine", 0.09, 1), volume: 0.7 },
    ],
  },

  /* -------------------------- Background -------------------------- */
  {
    id: "lofi",
    name: "Tape Afternoon",
    category: "Lo-fi",
    genre: "Lo-fi study",
    mood: ["calm", "warm"],
    bpm: 82,
    blurb: "Lazy swung drums, soft chords on a crackling tape and a melody that comes and goes. Made for studying.",
    form: "intro:8 a1=a:16 b:16 a2=a:16 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "a b", formula: dusty("kick", "X......x..X.....", 0.55), bars: 1 },
      { name: "Snare", deck: "A", on: "a b", formula: dusty("snare", "....X.......X...", 0.3), bars: 1 },
      { name: "Lazy hat", deck: "A", on: "a b", formula: dusty("hat", "X.x.X.xxX.x.X.x.", 0.09, 0.3), bars: 1 },
      { name: "Vinyl", deck: "A", on: "intro a b outro", formula: VINYL, bars: 1, volume: 0.8 },
      { name: "Soft chords", deck: "B", on: "intro a b outro", formula: keys(DEEP, 55, "x.......x.....x.", 0.055, 1.4) },
      { name: "Bass", deck: "B", on: "a b", formula: softBass(DEEP, 43, "x.....x...x.....", 0.4) },
      { name: "Melody", deck: "B", on: "b", formula: melody("G5 - - - Eb5 - . . F5 - D5 - . . . . C5 - - - Bb4 - C5 - . . . . . . . .", "soft", 0.075, 1.2, 0.002) },
      { name: "Keys", deck: "B", on: "a2 outro:half", formula: arp(DEEP, 67, "....3...5...8...", "sine", 0.05, 4, 6) },
    ],
  },
  {
    id: "ambient",
    name: "Slow Drift",
    category: "Background",
    genre: "Ambient",
    mood: ["spacious", "calm"],
    bpm: 70,
    blurb: "No drums. Two pads that trade places, a drone, wind and notes that take their time.",
    form: "intro:8 a:16 b:16 a2=a:16 outro:8",
    layers: [
      { name: "Low pad", deck: "A", on: "intro a b outro", formula: pad(HOVER, 45, "sine", 0.12, 0.4), volume: 0.75 },
      { name: "High pad", deck: "B", on: "b a2", formula: pad(HOVER, 69, "tri", 0.05, 0.5), volume: 0.7 },
      { name: "Drone", deck: "B", on: "a b outro", preset: "fold", volume: 0.28 },
      { name: "Wind", deck: "A", on: "intro b outro", formula: WIND, volume: 0.6 },
      { name: "Slow notes", deck: "A", on: "a", formula: arp(HOVER, 69, "0.......5.......", "sine", 0.09, 1.2) },
      { name: "Glass", deck: "B", on: "b", formula: arp(HOVER, 81, "8...5...3...0...", "fm", 0.05, 2) },
    ],
  },
  {
    id: "focus",
    name: "Focus Flow",
    category: "Background",
    genre: "App background",
    mood: ["focused", "light"],
    bpm: 110,
    blurb: "Unobtrusive loops for an app or a website: soft pulses, a bright arp and gentle percussion that never gets loud.",
    form: "intro:8 a:16 b:16 a2=a:16 outro:8",
    layers: [
      { name: "Soft kick", deck: "A", on: "a b", inst: "kick", pat: "X.......X.......", cfg: { decay: 12, level: 0.45 } },
      { name: "Tick", deck: "A", on: "a b", inst: "rim", pat: "..x...x...x...x.", cfg: { level: 0.25 } },
      { name: "Shaker", deck: "A", on: "b", inst: "hat", pat: HATS16, cfg: { level: 0.08 } },
      { name: "Pulse", deck: "B", on: "intro a b outro", formula: arp(POP, 57, "0.0.0.0.0.0.0.0.", "sine", 0.12, 6) },
      { name: "Arp", deck: "B", on: "a b", formula: arp(POP, 69, "0358035803580358", "tri", 0.06, 10) },
      { name: "Pad", deck: "B", on: "intro b outro", formula: pad(POP, 57, "sine", 0.08, 1), volume: 0.7 },
      { name: "Bass", deck: "B", on: "b a2", formula: bass(POP, 33, "x.......x.......", "sine", 0.4, 1.5, "tb", 1) },
    ],
  },
  {
    id: "cafe",
    name: "Café Morning",
    category: "Background",
    genre: "Café house",
    mood: ["sunny", "relaxed"],
    bpm: 105,
    blurb: "Light house for a café or a cooking video: brushed drums, major-seventh keys and a playful lead.",
    form: "intro:8 a:16 b:16 a2=a:16 outro:8",
    layers: [
      { name: "Kick", deck: "A", on: "a b", inst: "kick", pat: "X...X...X...X...", cfg: { decay: 10, level: 0.55 } },
      { name: "Brush hat", deck: "A", on: "intro a b", inst: "hat", pat: "x.X.x.X.x.X.x.Xx", cfg: { swing: 0.18, level: 0.12 } },
      { name: "Rim", deck: "A", on: "b", inst: "rim", pat: "....x..x....x...", cfg: { level: 0.3 } },
      { name: "Keys", deck: "B", on: "intro a b outro", formula: stab(COZY, 60, "x..x..x...x..x..", "sine", 0.1, 5) },
      { name: "Bass", deck: "B", on: "a b", formula: bass(COZY, 36, "x..x....x..x.x..", "sine", 0.45, 3, "t8", 1) },
      { name: "Lead", deck: "B", on: "b", formula: melody("C6 - B5 - G5 - E5 - . . G5 - A5 - - - F5 - A5 - C6 - B5 - G5 - - - . .", "tri", 0.1, 2.5) },
      { name: "Pad", deck: "B", on: "b outro", formula: pad(COZY, 60, "tri", 0.06, 1), volume: 0.7 },
    ],
  },
  {
    id: "tension",
    name: "Cinematic Tension",
    category: "Background",
    genre: "Trailer",
    mood: ["suspense", "big"],
    bpm: 90,
    blurb: "A ticking pulse that builds over three stages into hits and a final impact. For trailers and boss intros.",
    form: "pulse:8 rise1=rise:8 rise2=rise:8 hits:8 climax:8 tail:4",
    layers: [
      { name: "Tick", deck: "A", on: "pulse rise hits climax", inst: "rim", pat: "x.x.x.x.x.x.x.x.", cfg: { level: 0.3 } },
      { name: "Pulse bass", deck: "B", on: "pulse rise hits climax", formula: bass(SAD, 33, "xxxxxxxxxxxxxxxx", "sine", 0.35, 9, "ts", 1.2) },
      { name: "Toms", deck: "A", on: "rise2 hits climax", inst: "tom", pat: "X..x..X...X.x.X.", cfg: { decay: 5, level: 0.6 } },
      { name: "Booms", deck: "A", on: "hits climax", inst: "kick", pat: "X.......X.......", cfg: { decay: 2, drop: 6, level: 0.8 } },
      roll("A", "rise2:last2 hits:last2"),
      impact("A", "hits:first4 climax:first4 tail"),
      crash("A", "climax:first4 tail"),
      { name: "Strings", deck: "B", on: "rise hits climax tail", formula: pad(SAD, 45, "saw", 0.07, 0.7), volume: 0.75 },
      { name: "Ostinato", deck: "B", on: "rise2 hits climax", formula: arp(SAD, 57, "0303030303030303", "saw", 0.07, 12) },
      { name: "Endless riser", deck: "B", on: "rise", preset: "shepard", volume: 0.45 },
      riser("B", "hits:last4"),
    ],
  },
  {
    id: "infinity",
    name: "Shepard Infinity",
    category: "Background",
    genre: "Math lab",
    mood: ["hypnotic", "strange"],
    bpm: 96,
    blurb: "A tone that rises forever, a Fourier choir, a Euclidean rhythm and bytebeat crumbs. Pure math, no samples.",
    form: "intro:8 a:16 b:16 c:16 outro:8",
    layers: [
      { name: "Endless", deck: "B", on: "intro a b c outro", preset: "shepard", volume: 0.5 },
      { name: "Fourier choir", deck: "B", on: "a c", preset: "fourier", volume: 0.45 },
      { name: "Fold drone", deck: "B", on: "b outro", preset: "fold", volume: 0.3 },
      { name: "Bytebeat", deck: "B", on: "c:half", preset: "bytebeat", volume: 0.35 },
      { name: "Euclid", deck: "A", on: "a b c", preset: "euclid" },
      { name: "Kick", deck: "A", on: "b c", inst: "kick", pat: "X.......X.......", cfg: { decay: 8, level: 0.6 } },
      { name: "Glass", deck: "A", on: "intro b", formula: arp(DRONE, 69, "0..5..8..3..0...", "fm", 0.07, 3) },
    ],
  },
];
SONGS.push(...LOFI_SONGS);

export const SONG_CATEGORIES: { id: SongCategory; blurb: string }[] = [
  { id: "Techno", blurb: "Hard, peak-time, hypnotic and acid" },
  { id: "Club", blurb: "Builds, drops and breakdowns" },
  { id: "Game", blurb: "Themes, battles and stages" },
  { id: "Lo-fi", blurb: "Slow, warm and dusty. Make your own" },
  { id: "Background", blurb: "Apps, cafés, ambient and trailers" },
];

export function songById(id: string) {
  const s = SONGS.find((x) => x.id === id);
  if (s) return s;
  // generated lo-fi tracks are rebuilt from their seed
  const m = /^lofi-(\d+)$/.exec(id);
  return m ? makeLofi({ seed: Number(m[1]) }) : undefined;
}
