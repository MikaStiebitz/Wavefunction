"use client";
/**
 * Song previews: the whole arrangement is rendered once on the main thread
 * (fast enough at 22 kHz) and played as one buffer, so any section can be
 * jumped to. One preview plays at a time, across the app.
 */
import { useSyncExternalStore } from "react";
import { getHelpers } from "../math/helpers";
import { mixSong, songProject, type SongPreset } from "../songs";
import { vocalForSample } from "../vocals";
import { engine } from "./engine";
import { loadVocal } from "./samples";

const SR = 22050;

interface State {
  id: string | null;
  loading: string | null;
  /** drum level for previews, 0..1 */
  drums: number;
}

let state: State = { id: null, loading: null, drums: 1 };
let cached: { key: string; data: Float32Array } | null = null;
let current: SongPreset | null = null;
let origin = 0;
let bpm = 120;
let token = 0;
const subs = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  subs.forEach((f) => f());
}

/** Load the pack vocals a song uses onto its (high) slots, leaving the studio's samples alone. */
async function loadSongVocals(song: SongPreset) {
  const bank: Record<number, Float32Array> = {};
  for (const r of songProject(song).samples ?? []) {
    const v = vocalForSample(r.id);
    if (!v) continue;
    try {
      bank[r.slot] = await loadVocal(v);
    } catch {
      /* offline: the vocal stays silent in the preview */
    }
  }
  getHelpers().__addSamples(bank);
}

async function render(song: SongPreset): Promise<Float32Array> {
  const key = `${song.id}@${state.drums}`;
  if (cached?.key === key) return cached.data;
  await loadSongVocals(song);
  // let the spinner paint before the main thread is busy for a moment
  return new Promise((resolve) =>
    setTimeout(() => {
      const p = songProject(song);
      const data = mixSong(p, SR, 0, p.song?.bars, (p.drums ?? 1) * state.drums);
      // quiet songs (ambient, lo-fi) get lifted so every preview sits at a similar level
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      if (peak > 0 && peak < 0.7) for (let i = 0; i < data.length; i++) data[i] *= 0.8 / peak;
      cached = { key, data };
      resolve(data);
    }, 30),
  );
}

export const songPlayer = {
  subscribe(f: () => void) {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
  snapshot: () => state,

  async play(song: SongPreset, fromBar = 0) {
    const t = ++token;
    current = song;
    set({ loading: song.id });
    const data = await render(song);
    if (t !== token) return;
    bpm = song.bpm;
    origin = await engine.auditionBuffer(data, SR, (fromBar * 240) / song.bpm, () => {
      if (t === token) set({ id: null });
    });
    if (t !== token) return;
    set({ id: song.id, loading: null });
  },

  /** Change the drum level of previews; a playing preview continues from where it is. */
  setDrums(v: number) {
    const bar = songPlayer.bar();
    set({ drums: v });
    if (state.id && current && bar >= 0) void songPlayer.play(current, bar);
  },

  stop() {
    token++;
    engine.stopAudition();
    set({ id: null, loading: null });
  },

  /** Position of the playing preview in bars. */
  bar() {
    if (!state.id) return -1;
    return ((engine.now() - origin) * bpm) / 240;
  },
};

export function useSongPlayer() {
  return useSyncExternalStore(songPlayer.subscribe, songPlayer.snapshot, songPlayer.snapshot);
}
