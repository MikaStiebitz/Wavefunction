/**
 * The built-in vocal pack: short CC0 (public domain) recordings from
 * Freesound, served from /public/vocals. Free for any use, commercial
 * included, with no credit required; credits are kept in public/vocals/CREDITS.md
 * anyway.
 *
 * A vocal becomes an ordinary sample with a fixed id ("vox-…"), so sets and
 * share links that use one can fetch it again on any machine.
 */

import type { DesignerConfig } from "./designer";

export interface Vocal {
  id: string;
  name: string;
  blurb: string;
  /** file in /public/vocals */
  file: string;
  /** optional slice of the file, in seconds */
  from?: number;
  to?: number;
  /** how it is meant to be played */
  kind: "note" | "phrase" | "shot";
  author: string;
  source: string;
  /** compact waveform: one base-36 digit per column, 0 = silent, z = loudest */
  peaks: string;
}

const fs = (id: number) => `https://freesound.org/s/${id}/`;

export const VOCALS: Vocal[] = [
  { id: "ah-a", name: "Sung ah · A", blurb: "Female voice, one held note. Play it as a melody", file: "sung-scale.mp3", from: 0, to: 1.4, kind: "note", author: "mooncubedesign", source: fs(442571), peaks: "5cfiyxxyzzwtsspppmjgb6100000" },
  { id: "ah-cs", name: "Sung ah · C♯", blurb: "Female voice, the third above A", file: "sung-scale.mp3", from: 4, to: 5.6, kind: "note", author: "mooncubedesign", source: fs(442571), peaks: "5emtxyzzzvtsookmmmkec7100000" },
  { id: "ah-e", name: "Sung ah · E", blurb: "Female voice, the fifth above A", file: "sung-scale.mp3", from: 8, to: 9.5, kind: "note", author: "mooncubedesign", source: fs(442571), peaks: "2ajotwwyzzyywwxyxxtnb0000000" },
  { id: "ah-a2", name: "Sung ah · high A", blurb: "Female voice, an octave up", file: "sung-scale.mp3", from: 14, to: 15.5, kind: "note", author: "mooncubedesign", source: fs(442571), peaks: "9eikmquwyzyxxzyzxxwl50000000" },
  { id: "soft-chops", name: "Soft vocal chops", blurb: "Airy female chops, 15 s to cut up", file: "soft-chops.mp3", kind: "phrase", author: "chenny0607", source: fs(437584), peaks: "oxqtrqmlxsoqvzsuwqtytpg73110" },
  { id: "chop-phrase", name: "Chop phrase", blurb: "Re-pitched sung slices in a rhythm", file: "chop-phrase.mp3", kind: "phrase", author: "CAT-FOX_ALEX", source: fs(864909), peaks: "rrorroyrrorruzrrorswrrrrrrur" },
  { id: "chop-loop", name: "Chop loop", blurb: "Fast chopped sung notes, 140 bpm", file: "chop-loop.mp3", kind: "phrase", author: "CAT-FOX_ALEX", source: fs(859897), peaks: "xysvzwyyzqqzxxzqrtyxyhstywwt" },
  { id: "hey-hey-yeah", name: "Hey hey hey yeah", blurb: "Female hook with a little reverb", file: "hey-hey-yeah.mp3", kind: "phrase", author: "ellenmentor", source: fs(448705), peaks: "00ztouwle65cca5a9a7521000000" },
  { id: "crowd-uh", name: "Crowd sings uh (F)", blurb: "A room of voices holding one note: instant choir pad", file: "crowd-uh.mp3", kind: "phrase", author: "ShangusBurger", source: fs(764344), peaks: "11112ahkrpuwqpsnnoztsrlqe511" },
  { id: "chant-high", name: "High chant", blurb: "Wordless male phrase, high register", file: "chant-high.mp3", kind: "phrase", author: "adharca", source: fs(319254), peaks: "xvuzwvnlrrssrqrkkomgkjhba631" },
  { id: "chant-low", name: "Low chant", blurb: "Wordless male phrase, low register", file: "chant-low.mp3", kind: "phrase", author: "adharca", source: fs(319253), peaks: "6aipznuxnpmompfeda9764321111" },
  { id: "filtered-ah", name: "Filtered ah", blurb: "Female ah with a panned delay", file: "filtered-ah.mp3", kind: "phrase", author: "likmask", source: fs(126345), peaks: "7jzwdjntn6667621121000100003" },
  { id: "big-hey", name: "Big hey", blurb: "Eight people shouting hey, layered", file: "big-hey.mp3", kind: "shot", author: "letztergeist", source: fs(653386), peaks: "000002nuzxqqpjhfa51000000000" },
  { id: "who", name: "Who!", blurb: "Tuned male shout in A♯ with a big tail", file: "who.mp3", kind: "shot", author: "8bitmyketison", source: fs(699926), peaks: "ztg9743211010000000000000000" },
  { id: "chop-a", name: "Chop a", blurb: "A short sung a, made for chopping", file: "chop-a.mp3", kind: "shot", author: "DarkTemps", source: fs(416338), peaks: "zsvr986442221111101000000000" },
  { id: "aha", name: "Aha", blurb: "Short female aha", file: "aha.mp3", kind: "shot", author: "syberic", source: fs(431891), peaks: "8xzv7kme92100010000002303059" },
  { id: "woop", name: "Woop", blurb: "Tiny rising vocal one-shot", file: "woop.mp3", kind: "shot", author: "BaDoink", source: fs(563387), peaks: "8adimqstxxzyzyzxwttpoljgfc85" },
];

export const VOCAL_PREFIX = "vox-";

export const vocalSampleId = (v: Vocal) => `${VOCAL_PREFIX}${v.id}`;

export function vocalById(id: string) {
  return VOCALS.find((v) => v.id === id) ?? null;
}

/** The vocal a sample id points to, if it is one. */
export function vocalForSample(sampleId: string) {
  return sampleId.startsWith(VOCAL_PREFIX) ? vocalById(sampleId.slice(VOCAL_PREFIX.length)) : null;
}

export function vocalPeaks(v: Vocal): number[] {
  return [...v.peaks].map((c) => parseInt(c, 36) / 35);
}

/** Approximate length of each pack file in seconds (before trimming). */
const FILE_SECONDS: Record<string, number> = {
  "aha.mp3": 1.1, "big-hey.mp3": 2, "chant-high.mp3": 8.4, "chant-low.mp3": 13.1, "chop-a.mp3": 2.1, "chop-loop.mp3": 1.8,
  "chop-phrase.mp3": 13, "crowd-uh.mp3": 7.9, "filtered-ah.mp3": 5.8, "hey-hey-yeah.mp3": 7.5, "soft-chops.mp3": 15.1,
  "sung-scale.mp3": 18, "who.mp3": 5.2, "woop.mp3": 0.4,
};

/** Length of a vocal in seconds (its slice, or the whole file). */
export function vocalSeconds(v: Vocal) {
  return v.to !== undefined ? v.to - (v.from ?? 0) : (FILE_SECONDS[v.file] ?? 2);
}

/**
 * Sampler settings that suit each kind of vocal: sung notes twice a bar,
 * phrases once per loop, shots on the one.
 */
export function vocalSampler(v: Vocal): Partial<DesignerConfig> {
  const at = (...idx: number[]) => Array.from({ length: 16 }, (_, i) => (idx.includes(i) ? 0 : null));
  if (v.kind === "note") return { rate: 8, steps: at(0, 8), decay: 0.5, level: 0.7 };
  if (v.kind === "phrase") return { rate: 4, steps: at(0), decay: 0.02, level: 0.7 };
  return { rate: 16, steps: at(0), decay: 0.3, level: 0.75 };
}
