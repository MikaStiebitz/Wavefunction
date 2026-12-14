"use client";

/**
 * Drag and drop between the library, the decks and the song timeline.
 * Everything that can be dragged carries one of these MIME types; audio files
 * from the desktop arrive as plain Files.
 */
import { decodeFile, loadVocal, MAX_SAMPLE_SECONDS, sampleBank, SAMPLE_SR, storeSample, syncSamples, tidy } from "./audio/samples";
import type { DesignerConfig } from "./designer";
import { vocalById, vocalSampleId, type Vocal } from "./vocals";
import { uid, type DeckId, type SampleRef } from "./project";
import { MAX_LAYERS_PER_DECK, useStudio } from "@/store/studio";

export const DND_PRESET = "application/x-wf-preset";
export const DND_SAMPLE = "application/x-wf-sample";
export const DND_LAYER = "application/x-wf-layer";
export const DND_VOCAL = "application/x-wf-vocal";

const OURS = [DND_PRESET, DND_SAMPLE, DND_LAYER, DND_VOCAL];

export function isOurDrag(e: React.DragEvent | DragEvent) {
  const types = Array.from(e.dataTransfer?.types ?? []);
  return types.some((t) => OURS.includes(t)) || types.includes("Files");
}

export function draggingLayer(e: React.DragEvent) {
  return Array.from(e.dataTransfer.types).includes(DND_LAYER);
}

/** Decode, tidy and store audio files; returns the new sample refs. */
export async function importAudioFiles(files: File[]): Promise<SampleRef[]> {
  const { addSample, notify } = useStudio.getState();
  const out: SampleRef[] = [];
  for (const file of files) {
    if (!file.type.startsWith("audio/") && !/\.(wav|mp3|ogg|oga|flac|m4a|aac|webm|aif|aiff)$/i.test(file.name)) {
      notify(`${file.name} isn't an audio file.`);
      continue;
    }
    try {
      const raw = await decodeFile(file);
      const audio = tidy(raw);
      const id = uid("s");
      await storeSample(id, audio);
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 28) || "Sample";
      out.push(addSample({ id, name, duration: audio.length / SAMPLE_SR }));
      if (raw.length >= MAX_SAMPLE_SECONDS * SAMPLE_SR) notify(`${name} was cut to ${MAX_SAMPLE_SECONDS} seconds.`);
    } catch {
      notify(`Couldn't read ${file.name}. Try WAV or MP3.`);
    }
  }
  return out;
}

/** Make a pack vocal available as a sample (reuses it if the set has it already). */
export async function importVocal(v: Vocal): Promise<SampleRef | null> {
  const id = vocalSampleId(v);
  const have = useStudio.getState().project.samples?.find((x) => x.id === id);
  if (have && sampleBank.get(id)) return have;
  try {
    const audio = await loadVocal(v);
    await storeSample(id, audio);
    if (have) {
      await syncSamples(useStudio.getState().project.samples ?? []);
      return have;
    }
    return useStudio.getState().addSample({ id, name: v.name, duration: audio.length / SAMPLE_SR });
  } catch {
    useStudio.getState().notify(`Couldn't load ${v.name}. Check your connection.`);
    return null;
  }
}

/** Sampler settings that suit each kind of vocal. */
function vocalPatch(v: Vocal): Partial<DesignerConfig> {
  const at = (...idx: number[]) => Array.from({ length: 16 }, (_, i) => (idx.includes(i) ? 0 : null));
  if (v.kind === "note") return { rate: 8, steps: at(0, 8), decay: 0.5, level: 0.7 };
  if (v.kind === "phrase") return { rate: 4, steps: at(0), decay: 0.02, level: 0.7 };
  return { rate: 16, steps: at(0), decay: 0.3, level: 0.75 };
}

/** Add a pack vocal as a sampler layer. */
export async function addVocalLayer(v: Vocal, deck: DeckId, at?: { index?: number; clipBar?: number }) {
  const ref = await importVocal(v);
  if (!ref) return null;
  return useStudio.getState().addSampleLayer(deck, ref, at, vocalPatch(v));
}

/** Store a microphone recording as a sample. */
export async function importRecording(audio: Float32Array, name: string): Promise<SampleRef | null> {
  const clean = tidy(audio);
  if (clean.length < SAMPLE_SR * 0.05) return null;
  const id = uid("s");
  await storeSample(id, clean);
  return useStudio.getState().addSample({ id, name, duration: clean.length / SAMPLE_SR });
}

export interface DropTarget {
  deck?: DeckId;
  index?: number;
  clipBar?: number;
}

/** Pick a deck with room, preferring the one asked for. */
function deckWithRoom(prefer: DeckId = "A"): DeckId | null {
  const p = useStudio.getState().project;
  const other: DeckId = prefer === "A" ? "B" : "A";
  if (p.decks[prefer].layers.length < MAX_LAYERS_PER_DECK) return prefer;
  if (p.decks[other].layers.length < MAX_LAYERS_PER_DECK) return other;
  return null;
}

/** Handle a drop of anything we support. Returns true when something happened. */
export async function handleDrop(dt: DataTransfer, target: DropTarget): Promise<boolean> {
  const s = useStudio.getState();
  const layerId = dt.getData(DND_LAYER);
  if (layerId) {
    if (target.deck) s.moveLayer(layerId, target.deck, target.index ?? Infinity);
    else if (target.clipBar !== undefined) {
      const song = s.project.song;
      const existing = song?.clips[layerId] ?? [];
      s.setClips(layerId, [...existing, { start: target.clipBar, len: 4 }]);
    }
    return true;
  }
  const deck = deckWithRoom(target.deck);
  if (!deck) {
    s.notify("Both decks are full. Remove a layer first.");
    return false;
  }
  const presetId = dt.getData(DND_PRESET);
  if (presetId) {
    s.addPreset(deck, presetId, { index: target.index, clipBar: target.clipBar });
    return true;
  }
  const vocal = vocalById(dt.getData(DND_VOCAL));
  if (vocal) return !!(await addVocalLayer(vocal, deck, { index: target.index, clipBar: target.clipBar }));
  const sampleId = dt.getData(DND_SAMPLE);
  if (sampleId) {
    const ref = s.project.samples?.find((x) => x.id === sampleId);
    if (ref) s.addSampleLayer(deck, ref, { index: target.index, clipBar: target.clipBar });
    return !!ref;
  }
  const files = Array.from(dt.files ?? []);
  if (files.length) {
    const refs = await importAudioFiles(files);
    let i = target.index;
    for (const ref of refs) {
      const d = deckWithRoom(deck);
      if (!d) break;
      useStudio.getState().addSampleLayer(d, ref, { index: i, clipBar: target.clipBar });
      if (i !== undefined) i += 1;
    }
    if (refs.length) useStudio.getState().notify(refs.length === 1 ? `Added ${refs[0].name}.` : `Added ${refs.length} samples.`);
    return refs.length > 0;
  }
  return false;
}
