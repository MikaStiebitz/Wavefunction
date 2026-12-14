/**
 * Lo-fi: relaxed tracks built from seventh chords, a dusty soft kit, an
 * electric piano with tape wobble and melodies that leave room. Every track is
 * made from a seed, so the generator can make endless new ones and any of
 * them can be rebuilt exactly.
 */
import type { SongLayerDef, SongPreset } from "./songs";
import { guitar, keys, LOFI_PROGS, melodyFrom, musicBox, pad, RAIN, TAPE, VINYL, bass, type Osc, type Prog } from "./sounds";

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type LofiKit = "boom" | "lazy" | "brush" | "none";
export type LofiLead = "keys" | "guitar" | "musicbox" | "flute";

export interface LofiOptions {
  seed: number;
  name?: string;
  blurb?: string;
  mood?: string[];
  bpm?: number;
  /** semitones above C */
  key?: number;
  prog?: number;
  kit?: LofiKit;
  lead?: LofiLead;
  rain?: boolean;
}

const ADJ = ["Rainy", "Late", "Sleepy", "Paper", "Velvet", "Dusty", "Quiet", "Golden", "Blue", "Faded", "Soft", "Midnight", "Warm", "Lazy", "Hazy", "Slow", "Little", "Amber"];
const NOUN = ["Window", "Bus", "Moon", "Tea", "Notebook", "Streetlight", "Sunday", "Garden", "Cassette", "Balcony", "Library", "Clouds", "Kettle", "Rooftop", "Train", "Lanterns", "Postcards", "Laundromat"];
const KEYS = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

/** A melody of 32 eighth notes over 4 bars: chord tones on the downbeats, pentatonic steps between, lots of air. */
function makeMelody(r: () => number, prog: Prog, base: number) {
  const major = prog.q[0] === 4;
  const scale = (major ? [0, 2, 4, 7, 9] : [0, 3, 5, 7, 10]).flatMap((d) => [d, d + 12, d + 24]).map((d) => base + d).sort((a, b) => a - b);
  const lo = base + 10;
  const hi = base + 27;
  const pool = scale.filter((n) => n >= lo && n <= hi);
  let idx = Math.floor(pool.length / 2);
  const out: (number | null | "-")[] = [];
  for (let i = 0; i < 32; i++) {
    const barStart = i % 8 === 0;
    const bar = Math.floor(i / 8);
    const x = r();
    if (barStart && bar !== 3) {
      // land on a chord tone of this bar
      const tones = [0, prog.q[bar], 7].map((d) => base + 12 + prog.c[bar] + d);
      const t = tones[Math.floor(r() * tones.length)];
      idx = pool.reduce((best, n, k) => (Math.abs(n - t) < Math.abs(pool[best] - t) ? k : best), 0);
      out.push(pool[idx]);
    } else if (i >= 28) out.push(i === 28 && r() < 0.5 ? pool[idx] : null);
    else if (x < 0.42) out.push(null);
    else if (x < 0.66 && out.length && out[out.length - 1] !== null) out.push("-");
    else {
      idx = Math.max(0, Math.min(pool.length - 1, idx + (r() < 0.5 ? -1 : 1) * (r() < 0.75 ? 1 : 2)));
      out.push(pool[idx]);
    }
  }
  return out;
}

const KIT: Record<Exclude<LofiKit, "none">, SongLayerDef[]> = {
  boom: [
    { name: "Dusty kick", deck: "A", on: "", inst: "kick", pat: "X......x..X.....", cfg: { decay: 9, drive: 0.15, level: 0.6, drop: 3 } },
    { name: "Soft snare", deck: "A", on: "", inst: "snare", pat: "....X.......X...", cfg: { level: 0.26, decay: 11, noise: 0.7 } },
    { name: "Lazy hat", deck: "A", on: "", inst: "hat", pat: "x.x.x.xxx.x.x.x.", cfg: { swing: 0.32, level: 0.1, decay: 26 } },
  ],
  lazy: [
    { name: "Dusty kick", deck: "A", on: "", inst: "kick", pat: "X.........X..x..", cfg: { decay: 10, drive: 0.1, level: 0.55, drop: 2.5 } },
    { name: "Rim", deck: "A", on: "", inst: "rim", pat: "....x.......x...", cfg: { level: 0.2 } },
    { name: "Shaker", deck: "A", on: "", inst: "hat", pat: "x.xxx.xxx.xxx.xx", cfg: { swing: 0.28, level: 0.07, decay: 30 } },
  ],
  brush: [
    { name: "Soft kick", deck: "A", on: "", inst: "kick", pat: "X.......X.......", cfg: { decay: 11, level: 0.45, drop: 2 } },
    { name: "Brush", deck: "A", on: "", inst: "snare", pat: "....x.......x..x", cfg: { level: 0.18, decay: 7, noise: 0.95 } },
    { name: "Brush hat", deck: "A", on: "", inst: "hat", pat: "x.xxx.xxx.xxx.xx", cfg: { swing: 0.3, level: 0.06, decay: 18 } },
  ],
};

const LEAD: Record<LofiLead, { w: Osc; level: number; decay: number; name: string }> = {
  keys: { w: "fm", level: 0.09, decay: 1.4, name: "Keys melody" },
  guitar: { w: "tri", level: 0.11, decay: 2.2, name: "Guitar melody" },
  musicbox: { w: "sine", level: 0.1, decay: 3, name: "Bell melody" },
  flute: { w: "sine", level: 0.1, decay: 0.7, name: "Flute" },
};

export function makeLofi(o: LofiOptions): SongPreset {
  const r = rng(o.seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const bpm = o.bpm ?? 70 + Math.round(r() * 18);
  const key = o.key ?? Math.floor(r() * 12);
  const p = LOFI_PROGS[o.prog ?? Math.floor(r() * LOFI_PROGS.length)];
  const kit = o.kit ?? pick<LofiKit>(["boom", "boom", "lazy", "brush"]);
  const lead = o.lead ?? pick<LofiLead>(["keys", "guitar", "musicbox", "flute"]);
  const rain = o.rain ?? r() < 0.45;
  const base = 48 + key; // keys voicing around C3..C4
  const prog = p.prog;
  const L = LEAD[lead];
  const strum = pick(["x.......x.......", "x.....x.....x...", "x..x......x.....", "x.......x.....x."]);

  const layers: SongLayerDef[] = [];
  if (kit !== "none") {
    const [kick, snare, hat] = KIT[kit];
    layers.push({ ...kick, on: "a b:from4 a2 outro:first4" }, { ...snare, on: "a b:from4 a2" }, { ...hat, on: "intro:last2 a b a2" });
  }
  layers.push({ name: "Vinyl", deck: "A", on: "intro a b a2 outro", formula: VINYL, bars: 1, volume: 0.65 });
  layers.push({ name: "Tape hiss", deck: "A", on: "intro a b a2 outro", formula: TAPE, bars: 1, volume: 0.6 });
  if (rain) layers.push({ name: "Rain", deck: "A", on: "intro b outro", formula: RAIN, bars: 4, volume: 0.75 });

  layers.push({ name: "Electric piano", deck: "B", on: "intro a b a2 outro", formula: keys(prog, base, strum, 0.07, 1.8 + r() * 0.8) });
  layers.push({ name: "Bass", deck: "B", on: "a b a2", formula: bass(prog, 36 + key - (key > 5 ? 12 : 0), pick(["x.....x...x.....", "x.......x..x....", "x.....x.x......."]), "sine", 0.42, 2.2, "t8", 1) });
  layers.push({ name: L.name, deck: "B", on: "b a2", formula: melodyFrom(makeMelody(r, prog, base + 12), L.w, L.level, L.decay, 0.003) });
  if (lead !== "guitar") layers.push({ name: "Guitar", deck: "B", on: "a2 outro:half", formula: guitar(prog, base + 12, pick(["0.3.5...7...5...", "..3...5...8.....", "0...5.3.....7..."]), 0.1) });
  if (lead !== "musicbox") layers.push({ name: "Music box", deck: "B", on: "intro outro", formula: musicBox(prog, base + 24, pick(["0...5...8...5...", "8.......5...3...", "0.5.8.5........."]), 0.06) });
  layers.push({ name: "Warm pad", deck: "B", on: "b", formula: pad(prog, base, "sine", 0.06, 0.8), volume: 0.65 });

  const name = o.name ?? `${pick(ADJ)} ${pick(NOUN)}`;
  return {
    id: `lofi-${o.seed}`,
    name,
    category: "Lo-fi",
    genre: `Lo-fi · ${KEYS[key]} ${prog.q[0] === 4 ? "major" : "minor"}`,
    mood: o.mood ?? ["calm", rain ? "rainy" : "warm"],
    bpm,
    blurb:
      o.blurb ??
      `${p.name} in ${KEYS[key]}, ${kit === "none" ? "no drums" : `a ${kit === "boom" ? "boom-bap" : kit === "lazy" ? "laid-back" : "brushed"} kit`}, electric piano${rain ? ", rain" : ""} and a ${LEAD[lead].name.toLowerCase()}.`,
    form: "intro:4 a1=a:16 b:16 a2=a:16 outro:8",
    layers,
  };
}

/** A new track every time. */
export function generateLofi(seed = Math.floor(Math.random() * 1e9)) {
  return makeLofi({ seed });
}

export const LOFI_SONGS: SongPreset[] = [
  makeLofi({ seed: 7, name: "Rainy Window", rain: true, kit: "boom", lead: "keys", prog: 0, key: 5, bpm: 78, mood: ["rainy", "calm"], blurb: "Rain on the glass, a ii–V–I on electric piano and a kit that barely touches the snare." }),
  makeLofi({ seed: 21, name: "Late Night Bus", rain: false, kit: "lazy", lead: "guitar", prog: 3, key: 9, bpm: 74, mood: ["night", "melancholic"], blurb: "Minor sevenths, a laid-back rim and a guitar line looking out of the window." }),
  makeLofi({ seed: 33, name: "Sunday Pancakes", rain: false, kit: "brush", lead: "musicbox", prog: 1, key: 0, bpm: 84, mood: ["sunny", "happy"], blurb: "Major and sweet: brushed drums, a music box and chords that keep smiling." }),
  makeLofi({ seed: 48, name: "Study Hall", rain: true, kit: "boom", lead: "flute", prog: 4, key: 2, bpm: 80, mood: ["focus", "calm"], blurb: "Steady boom-bap for long reading sessions, a breathy flute and quiet rain." }),
  makeLofi({ seed: 52, name: "Paper Moon", rain: false, kit: "none", lead: "keys", prog: 5, key: 7, bpm: 68, mood: ["sleepy", "ambient"], blurb: "No drums at all: piano, bass, a little bell and a lot of tape hiss. For falling asleep." }),
  makeLofi({ seed: 64, name: "Kettle Steam", rain: true, kit: "lazy", lead: "guitar", prog: 2, key: 3, bpm: 76, mood: ["cozy", "warm"], blurb: "A descending IV–iii–ii–I, a lazy shaker and a warm pad under the second half." }),
];
