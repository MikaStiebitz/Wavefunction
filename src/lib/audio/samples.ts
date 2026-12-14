/**
 * User samples: uploaded files and microphone recordings.
 *
 * The audio lives in IndexedDB (it is too big for localStorage and for share
 * links); the project only keeps a small SampleRef with a stable slot number.
 * Formulas reach a sample through smp(slot, t), so the bank is pushed to the
 * render worker and to the main-thread helpers whenever it changes.
 */
import { getHelpers } from "../math/helpers";
import type { SampleRef } from "../project";
import { vocalForSample, type Vocal } from "../vocals";
import { renderer } from "./renderer";

export const SAMPLE_SR = 48000;
export const MAX_SAMPLE_SECONDS = 30;

/* ---------- IndexedDB ---------- */

const DB_NAME = "wavefunction";
const STORE = "samples";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

/* ---------- in-memory bank ---------- */

const data = new Map<string, Float32Array>();
const listeners = new Set<() => void>();
let version = 0;

export const sampleBank = {
  get version() {
    return version;
  },
  get(id: string) {
    return data.get(id) ?? null;
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

let lastRefs = "";

/** Make sure every referenced sample is in memory, then publish the slot bank. */
export async function syncSamples(refs: SampleRef[]) {
  const missing = refs.filter((r) => !data.has(r.id));
  for (const r of missing) {
    try {
      const d = await tx<Float32Array | undefined>("readonly", (s) => s.get(r.id) as IDBRequest<Float32Array | undefined>);
      if (d) data.set(r.id, d);
    } catch {
      /* storage unavailable: the slot just stays silent */
    }
    // built-in vocals come back from the pack, e.g. when a share link is opened elsewhere
    const vocal = data.has(r.id) ? null : vocalForSample(r.id);
    if (vocal) {
      try {
        await storeSample(r.id, await loadVocal(vocal));
      } catch {
        /* offline: stays silent until the next sync */
      }
    }
  }
  const key = refs.map((r) => `${r.slot}:${r.id}:${data.has(r.id) ? 1 : 0}`).join("|");
  if (key === lastRefs) return;
  lastRefs = key;
  const bank: Record<number, Float32Array> = {};
  for (const r of refs) {
    const d = data.get(r.id);
    if (d) bank[r.slot] = d;
  }
  renderer().setSamples(bank);
  getHelpers().__setSamples(bank);
  version += 1;
  listeners.forEach((l) => l());
}

export async function storeSample(id: string, audio: Float32Array) {
  data.set(id, audio);
  try {
    await tx("readwrite", (s) => s.put(audio, id));
  } catch {
    /* keep it in memory for this session */
  }
}

export async function deleteSample(id: string) {
  data.delete(id);
  try {
    await tx("readwrite", (s) => s.delete(id));
  } catch {
    /* nothing to clean up */
  }
}

/* ---------- decoding & clean-up ---------- */

/** Decode any audio file the browser understands into mono 48 kHz. */
export async function decodeFile(file: File): Promise<Float32Array> {
  return decodeBytes(await file.arrayBuffer());
}

async function decodeBytes(bytes: ArrayBuffer): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 1, SAMPLE_SR);
  const buf = await ctx.decodeAudioData(bytes);
  return toMono(buf);
}

const vocalFiles = new Map<string, Promise<Float32Array>>();

/** Fetch and decode a pack vocal (its slice, tidied like an upload). */
export async function loadVocal(v: Vocal): Promise<Float32Array> {
  let file = vocalFiles.get(v.file);
  if (!file) {
    file = fetch(`/vocals/${v.file}`).then((r) => {
      if (!r.ok) throw new Error(`Couldn't load ${v.file}`);
      return r.arrayBuffer().then(decodeBytes);
    });
    vocalFiles.set(v.file, file);
    file.catch(() => vocalFiles.delete(v.file));
  }
  const all = await file;
  const from = Math.round((v.from ?? 0) * SAMPLE_SR);
  const to = v.to ? Math.round(v.to * SAMPLE_SR) : all.length;
  return tidy(all.slice(from, Math.min(to, all.length)));
}

function toMono(buf: AudioBuffer): Float32Array {
  const len = Math.min(buf.length, Math.round(MAX_SAMPLE_SECONDS * buf.sampleRate));
  const out = new Float32Array(len);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return out;
}

/** Trim silence at both ends, normalise to -1 dBFS and fade the edges. */
export function tidy(audio: Float32Array, trim = true): Float32Array {
  let peak = 0;
  for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]));
  if (peak < 1e-4) return audio;
  let s = 0;
  let e = audio.length;
  if (trim) {
    const thr = peak * 0.02;
    while (s < e && Math.abs(audio[s]) < thr) s++;
    while (e > s && Math.abs(audio[e - 1]) < thr) e--;
    s = Math.max(0, s - Math.round(SAMPLE_SR * 0.005));
    e = Math.min(audio.length, e + Math.round(SAMPLE_SR * 0.05));
  }
  const out = audio.slice(s, e);
  const gain = 0.89 / peak;
  const fade = Math.min(Math.round(SAMPLE_SR * 0.004), Math.floor(out.length / 4));
  for (let i = 0; i < out.length; i++) {
    let g = gain;
    if (i < fade) g *= i / fade;
    if (i > out.length - fade) g *= (out.length - i) / fade;
    out[i] *= g;
  }
  return out;
}

/** Small waveform summary for drawing (min/max pairs). */
export function overview(audio: Float32Array, buckets = 64) {
  const out: number[] = [];
  const step = Math.max(1, Math.floor(audio.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let mx = 0;
    for (let i = b * step; i < Math.min(audio.length, (b + 1) * step); i++) mx = Math.max(mx, Math.abs(audio[i]));
    out.push(mx);
  }
  return out;
}
