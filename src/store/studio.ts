"use client";

import { create } from "zustand";
import { barsForRate, designerFormula, freshConfig, isMelodic, normalizeDesigner, type DesignerConfig } from "@/lib/designer";
import { loadOntoDeck, type DeckLoad } from "@/lib/deckload";
import { demoProject, layerFromPreset, presetById, syncParams } from "@/lib/presets";
import {
  emptySong,
  LAYER_HUES,
  uid,
  type Clip,
  type Deck,
  type DeckId,
  type Layer,
  type PlayMode,
  type Project,
  type SampleRef,
  type Song,
} from "@/lib/project";

export type EditorTab = "designer" | "formula";

interface StudioState {
  project: Project;
  selectedId: string | null;
  editorTab: EditorTab;
  libraryFor: DeckId | null;
  toast: { id: number; text: string; action?: { label: string; run: () => void } } | null;

  select: (id: string | null) => void;
  setEditorTab: (tab: EditorTab) => void;
  openLibrary: (deck: DeckId | null) => void;
  notify: (text: string, action?: { label: string; run: () => void }) => void;

  setBpm: (bpm: number) => void;
  setCrossfader: (x: number) => void;
  setMaster: (v: number) => void;
  setDrums: (v: number) => void;
  updateDeck: (deck: DeckId, patch: Partial<Omit<Deck, "id" | "layers">>) => void;
  setEq: (deck: DeckId, band: keyof Deck["eq"], v: number) => void;

  addPreset: (deck: DeckId, presetId: string, at?: { index?: number; clipBar?: number }) => string | null;
  addSampleLayer: (deck: DeckId, sample: SampleRef, at?: { index?: number; clipBar?: number }, patch?: Partial<DesignerConfig>) => string | null;
  moveLayer: (id: string, deck: DeckId, index: number) => void;
  removeLayer: (id: string) => void;
  duplicateLayer: (id: string) => void;
  updateLayer: (id: string, patch: Partial<Layer>) => void;
  setFormula: (id: string, formula: string) => void;
  setParam: (id: string, name: string, value: number) => void;
  setParamRange: (id: string, name: string, min: number, max: number) => void;
  setDesigner: (id: string, config: DesignerConfig) => void;
  detachDesigner: (id: string) => void;

  addSample: (ref: Omit<SampleRef, "slot">) => SampleRef;
  removeSample: (id: string) => void;
  renameSample: (id: string, name: string) => void;

  setMode: (mode: PlayMode) => void;
  setSongBars: (bars: number) => void;
  setClips: (layerId: string, clips: Clip[]) => void;
  sketchSong: () => void;

  loadProject: (p: Project) => void;
  resetDemo: () => void;
  /** Put a whole song on one deck (DJ mode). */
  loadToDeck: (deck: DeckId, src: Project, name: string) => DeckLoad;
  ejectDeck: (deck: DeckId) => void;
}

export const STORAGE_KEY = "wavefunction:project:v1";

function findLayer(p: Project, id: string): { deck: DeckId; index: number; layer: Layer } | null {
  for (const deck of ["A", "B"] as DeckId[]) {
    const index = p.decks[deck].layers.findIndex((l) => l.id === id);
    if (index >= 0) return { deck, index, layer: p.decks[deck].layers[index] };
  }
  return null;
}

function mapLayer(p: Project, id: string, fn: (l: Layer) => Layer): Project {
  const hit = findLayer(p, id);
  if (!hit) return p;
  const layers = [...p.decks[hit.deck].layers];
  layers[hit.index] = fn(hit.layer);
  return { ...p, decks: { ...p.decks, [hit.deck]: { ...p.decks[hit.deck], layers } } };
}

function nextHue(p: Project) {
  const used = [...p.decks.A.layers, ...p.decks.B.layers].map((l) => l.hue);
  for (let i = 0; i < LAYER_HUES.length; i++) if (!used.includes(i)) return i;
  return used.length % LAYER_HUES.length;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Sort, merge overlapping clips and keep them inside the song. */
export function tidyClips(clips: Clip[], bars: number): Clip[] {
  const sorted = clips
    .map((c) => ({ ...c, start: clamp(Math.round(c.start), 0, bars - 1), len: Math.max(1, Math.round(c.len)) }))
    .map((c) => ({ ...c, len: Math.min(c.len, bars - c.start) }))
    .sort((a, b) => a.start - b.start);
  const out: Clip[] = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (last && c.start <= last.start + last.len) {
      // merged clips keep the first fade-in and the fade-out of whichever ends last
      if (c.start + c.len >= last.start + last.len) last.fadeOut = c.fadeOut;
      last.len = Math.max(last.len, c.start + c.len - last.start);
    } else out.push({ ...c });
  }
  return out.map(fitFades);
}

/** Fades are in beats and together never longer than the clip. */
function fitFades(c: Clip): Clip {
  const beats = c.len * 4;
  const fadeIn = clamp(c.fadeIn ?? 0, 0, beats);
  const fadeOut = clamp(c.fadeOut ?? 0, 0, beats - fadeIn);
  const out: Clip = { start: c.start, len: c.len };
  if (fadeIn > 0) out.fadeIn = fadeIn;
  if (fadeOut > 0) out.fadeOut = fadeOut;
  return out;
}

function allLayers(p: Project) {
  return [...p.decks.A.layers, ...p.decks.B.layers];
}

/** A starting arrangement from whatever is on the decks: layers enter one by one,
 *  drums drop out for a 4-bar breakdown in the middle, tonal layers leave for the outro. */
export function sketchArrangement(p: Project, bars = p.song?.bars ?? 32): Song {
  const clips: Song["clips"] = {};
  const mid = Math.max(8, Math.round(bars / 2 / 4) * 4);
  const layers = allLayers(p).filter((l) => !l.mute);
  layers.forEach((l, i) => {
    const start = Math.min(i * 4, Math.max(0, mid - 4));
    const drum = l.designer ? !isMelodic(l.designer.instrument) : false;
    const end = drum ? bars : Math.max(start + 4, bars - 4);
    clips[l.id] = drum && bars >= 24 && start < mid
      ? tidyClips([{ start, len: mid - start }, { start: mid + 4, len: end - mid - 4 }], bars)
      : tidyClips([{ start, len: end - start }], bars);
  });
  return { bars, clips };
}

/** Bring a saved or shared set up to the current shape. */
export function normalizeProject(p: Project): Project {
  const fixDeck = (d: Deck): Deck => ({
    ...d,
    layers: d.layers.map((l) => (l.designer ? { ...l, designer: normalizeDesigner(l.designer) } : l)),
  });
  return {
    ...p,
    decks: { A: fixDeck(p.decks.A), B: fixDeck(p.decks.B) },
    samples: Array.isArray(p.samples) ? p.samples : [],
    mode: p.mode === "song" ? "song" : "loop",
  };
}

function insertLayer(p: Project, deck: DeckId, layer: Layer, index?: number, clipBar?: number): Project {
  const d = p.decks[deck];
  const layers = [...d.layers];
  layers.splice(index ?? layers.length, 0, layer);
  let song = p.song;
  if (song && clipBar !== undefined) {
    song = { ...song, clips: { ...song.clips, [layer.id]: tidyClips([{ start: clipBar, len: Math.max(4, layer.bars) }], song.bars) } };
  } else if (song && p.mode === "song") {
    // new layers play everywhere until arranged
    song = { ...song, clips: { ...song.clips, [layer.id]: [{ start: 0, len: song.bars }] } };
  }
  return { ...p, song, decks: { ...p.decks, [deck]: { ...d, layers } } };
}

/** A whole song (up to 16 parts) fits on one deck for DJ mixing. */
export const MAX_LAYERS_PER_DECK = 16;

export const useStudio = create<StudioState>((set, get) => ({
  project: normalizeProject(demoProject()),
  selectedId: null,
  editorTab: "designer",
  libraryFor: null,
  toast: null,

  select: (id) =>
    set((s) => {
      const hit = id ? findLayer(s.project, id) : null;
      return {
        selectedId: id,
        editorTab: hit ? (hit.layer.designer ? s.editorTab : "formula") : s.editorTab,
      };
    }),
  setEditorTab: (editorTab) => set({ editorTab }),
  openLibrary: (libraryFor) => set({ libraryFor }),
  notify: (text, action) => set({ toast: { id: Date.now(), text, action } }),

  setBpm: (bpm) => set((s) => ({ project: { ...s.project, bpm: Math.round(clamp(bpm, 60, 200)) } })),
  setCrossfader: (x) => set((s) => ({ project: { ...s.project, crossfader: clamp(x, 0, 1) } })),
  setMaster: (v) => set((s) => ({ project: { ...s.project, master: clamp(v, 0, 1) } })),
  setDrums: (v) => set((s) => ({ project: { ...s.project, drums: clamp(v, 0, 1.5) } })),
  updateDeck: (deck, patch) =>
    set((s) => ({
      project: { ...s.project, decks: { ...s.project.decks, [deck]: { ...s.project.decks[deck], ...patch } } },
    })),
  setEq: (deck, band, v) =>
    set((s) => {
      const d = s.project.decks[deck];
      return {
        project: {
          ...s.project,
          decks: { ...s.project.decks, [deck]: { ...d, eq: { ...d.eq, [band]: clamp(v, -1, 1) } } },
        },
      };
    }),

  addPreset: (deck, presetId, at) => {
    const s = get();
    if (s.project.decks[deck].layers.length >= MAX_LAYERS_PER_DECK) {
      s.notify(`Deck ${deck} is full. Remove a layer first.`);
      return null;
    }
    const layer = layerFromPreset(presetById(presetId), nextHue(s.project));
    if (layer.designer) layer.designer = normalizeDesigner(layer.designer);
    set({
      project: insertLayer(s.project, deck, layer, at?.index, at?.clipBar),
      selectedId: layer.id,
      editorTab: layer.designer ? "designer" : "formula",
      libraryFor: null,
    });
    return layer.id;
  },
  addSampleLayer: (deck, sample, at, patch) => {
    const s = get();
    if (s.project.decks[deck].layers.length >= MAX_LAYERS_PER_DECK) {
      s.notify(`Deck ${deck} is full. Remove a layer first.`);
      return null;
    }
    const designer: DesignerConfig = { ...freshConfig("sampler"), sample: sample.slot };
    // long samples sound better triggered once per bar
    if (sample.duration > 0.6) designer.steps = designer.steps.map((v, i) => (i === 0 ? 0 : null));
    Object.assign(designer, patch);
    const formula = designerFormula(designer);
    const layer: Layer = {
      id: uid(),
      name: sample.name,
      hue: nextHue(s.project),
      formula,
      params: syncParams(formula, {}),
      bars: barsForRate(designer.rate),
      volume: 0.8,
      pan: 0,
      mute: false,
      solo: false,
      designer,
    };
    set({
      project: insertLayer(s.project, deck, layer, at?.index, at?.clipBar),
      selectedId: layer.id,
      editorTab: "designer",
      libraryFor: null,
    });
    return layer.id;
  },
  moveLayer: (id, deck, index) => {
    const s = get();
    const hit = findLayer(s.project, id);
    if (!hit) return;
    if (hit.deck !== deck && s.project.decks[deck].layers.length >= MAX_LAYERS_PER_DECK) {
      s.notify(`Deck ${deck} is full.`);
      return;
    }
    const from = s.project.decks[hit.deck].layers.filter((l) => l.id !== id);
    const decks = { ...s.project.decks, [hit.deck]: { ...s.project.decks[hit.deck], layers: from } };
    const target = [...decks[deck].layers];
    const at = hit.deck === deck && index > hit.index ? index - 1 : index;
    target.splice(clamp(at, 0, target.length), 0, hit.layer);
    decks[deck] = { ...decks[deck], layers: target };
    set({ project: { ...s.project, decks } });
  },
  removeLayer: (id) => {
    const before = get().project;
    const hit0 = findLayer(before, id);
    if (!hit0) return;
    const clips = before.song?.clips[id];
    set((s) => {
      const hit = findLayer(s.project, id);
      if (!hit) return {};
      const d = s.project.decks[hit.deck];
      let song = s.project.song;
      if (song?.clips[id]) {
        const clips = { ...song.clips };
        delete clips[id];
        song = { ...song, clips };
      }
      return {
        project: { ...s.project, song, decks: { ...s.project.decks, [hit.deck]: { ...d, layers: d.layers.filter((l) => l.id !== id) } } },
        selectedId: s.selectedId === id ? null : s.selectedId,
      };
    });
    get().notify(`Removed ${hit0.layer.name}.`, {
      label: "Undo",
      run: () =>
        set((s) => {
          if (findLayer(s.project, id)) return {};
          const d = s.project.decks[hit0.deck];
          const layers = [...d.layers];
          layers.splice(Math.min(hit0.index, layers.length), 0, hit0.layer);
          const song = s.project.song && clips ? { ...s.project.song, clips: { ...s.project.song.clips, [id]: clips } } : s.project.song;
          return { project: { ...s.project, song, decks: { ...s.project.decks, [hit0.deck]: { ...d, layers } } }, selectedId: id, toast: null };
        }),
    });
  },
  duplicateLayer: (id) => {
    const s = get();
    const hit = findLayer(s.project, id);
    if (!hit) return;
    const d = s.project.decks[hit.deck];
    if (d.layers.length >= MAX_LAYERS_PER_DECK) {
      s.notify(`Deck ${hit.deck} is full. Remove a layer first.`);
      return;
    }
    const copy: Layer = {
      ...structuredClone(hit.layer),
      id: uid(),
      name: `${hit.layer.name} copy`,
      hue: nextHue(s.project),
      solo: false,
    };
    const layers = [...d.layers];
    layers.splice(hit.index + 1, 0, copy);
    const song = s.project.song?.clips[id]
      ? { ...s.project.song, clips: { ...s.project.song.clips, [copy.id]: s.project.song.clips[id].map((c) => ({ ...c })) } }
      : s.project.song;
    set({
      project: { ...s.project, song, decks: { ...s.project.decks, [hit.deck]: { ...d, layers } } },
      selectedId: copy.id,
    });
  },
  updateLayer: (id, patch) => set((s) => ({ project: mapLayer(s.project, id, (l) => ({ ...l, ...patch })) })),
  setFormula: (id, formula) =>
    set((s) => ({
      project: mapLayer(s.project, id, (l) => ({ ...l, formula, designer: null, params: syncParams(formula, l.params) })),
    })),
  setParam: (id, name, value) =>
    set((s) => ({
      project: mapLayer(s.project, id, (l) =>
        l.params[name] ? { ...l, params: { ...l.params, [name]: { ...l.params[name], value } } } : l,
      ),
    })),
  setParamRange: (id, name, min, max) =>
    set((s) => ({
      project: mapLayer(s.project, id, (l) => {
        const p = l.params[name];
        if (!p || !(max > min)) return l;
        return { ...l, params: { ...l.params, [name]: { min, max, value: clamp(p.value, min, max) } } };
      }),
    })),
  setDesigner: (id, config) =>
    set((s) => ({
      project: mapLayer(s.project, id, (l) => {
        const formula = designerFormula(config);
        return { ...l, designer: config, formula, bars: barsForRate(config.rate), params: syncParams(formula, l.params) };
      }),
    })),
  detachDesigner: (id) => set((s) => ({ project: mapLayer(s.project, id, (l) => ({ ...l, designer: null })) })),

  addSample: (ref) => {
    const s = get();
    const samples = s.project.samples ?? [];
    const slot = samples.reduce((m, x) => Math.max(m, x.slot), 0) + 1;
    const full: SampleRef = { ...ref, slot };
    set({ project: { ...s.project, samples: [...samples, full] } });
    return full;
  },
  removeSample: (id) =>
    set((s) => ({ project: { ...s.project, samples: (s.project.samples ?? []).filter((x) => x.id !== id) } })),
  renameSample: (id, name) =>
    set((s) => ({
      project: { ...s.project, samples: (s.project.samples ?? []).map((x) => (x.id === id ? { ...x, name } : x)) },
    })),

  setMode: (mode) =>
    set((s) => {
      const song = s.project.song ?? (mode === "song" ? sketchArrangement(s.project, 32) : undefined);
      return { project: { ...s.project, mode, song } };
    }),
  setSongBars: (bars) =>
    set((s) => {
      const song = s.project.song ?? emptySong(bars);
      const clips = Object.fromEntries(Object.entries(song.clips).map(([k, v]) => [k, tidyClips(v.filter((c) => c.start < bars), bars)]));
      const sections = song.sections?.filter((x) => x.start < bars).map((x) => ({ ...x, bars: Math.min(x.bars, bars - x.start) }));
      return { project: { ...s.project, song: { bars, clips, sections } } };
    }),
  setClips: (layerId, clips) =>
    set((s) => {
      const song = s.project.song ?? emptySong();
      return { project: { ...s.project, song: { ...song, clips: { ...song.clips, [layerId]: tidyClips(clips, song.bars) } } } };
    }),
  sketchSong: () => set((s) => ({ project: { ...s.project, song: sketchArrangement(s.project) } })),

  loadProject: (project) => set({ project: normalizeProject(project), selectedId: null }),
  resetDemo: () => set({ project: normalizeProject(demoProject()), selectedId: null }),

  loadToDeck: (deck, src, name) => {
    const res = loadOntoDeck(get().project, deck, normalizeProject(src), name, MAX_LAYERS_PER_DECK);
    set({ project: res.project, selectedId: res.project.decks[deck].layers[0]?.id ?? null });
    return res;
  },
  ejectDeck: (deck) =>
    set((s) => {
      const gone = new Set(s.project.decks[deck].layers.map((l) => l.id));
      const song = s.project.song && { ...s.project.song, clips: Object.fromEntries(Object.entries(s.project.song.clips).filter(([id]) => !gone.has(id))) };
      return {
        project: { ...s.project, song, decks: { ...s.project.decks, [deck]: { ...s.project.decks[deck], layers: [], set: null } } },
        selectedId: s.selectedId && gone.has(s.selectedId) ? null : s.selectedId,
      };
    }),
}));

export function selectLayer(p: Project, id: string | null) {
  return id ? (findLayer(p, id)?.layer ?? null) : null;
}
export function layerDeck(p: Project, id: string) {
  return findLayer(p, id)?.deck ?? null;
}

/* ---------- share links ---------- */

export function encodeProject(p: Project) {
  const json = JSON.stringify(p);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeProject(s: string): Project | null {
  try {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const p = JSON.parse(new TextDecoder().decode(bytes)) as Project;
    return isProject(p) ? p : null;
  } catch {
    return null;
  }
}

export function isProject(p: unknown): p is Project {
  const x = p as Project;
  return !!x && x.version === 1 && !!x.decks?.A && !!x.decks?.B && Array.isArray(x.decks.A.layers) && typeof x.bpm === "number";
}
