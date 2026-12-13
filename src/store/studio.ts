"use client";

import { create } from "zustand";
import { barsForRate, designerFormula, type DesignerConfig } from "@/lib/designer";
import { demoProject, layerFromPreset, presetById, syncParams } from "@/lib/presets";
import { LAYER_HUES, uid, type Deck, type DeckId, type Layer, type Project } from "@/lib/project";

export type EditorTab = "designer" | "formula";

interface StudioState {
  project: Project;
  selectedId: string | null;
  editorTab: EditorTab;
  libraryFor: DeckId | null;
  toast: { id: number; text: string } | null;

  select: (id: string | null) => void;
  setEditorTab: (tab: EditorTab) => void;
  openLibrary: (deck: DeckId | null) => void;
  notify: (text: string) => void;

  setBpm: (bpm: number) => void;
  setCrossfader: (x: number) => void;
  setMaster: (v: number) => void;
  updateDeck: (deck: DeckId, patch: Partial<Omit<Deck, "id" | "layers">>) => void;
  setEq: (deck: DeckId, band: keyof Deck["eq"], v: number) => void;

  addPreset: (deck: DeckId, presetId: string) => void;
  removeLayer: (id: string) => void;
  duplicateLayer: (id: string) => void;
  updateLayer: (id: string, patch: Partial<Layer>) => void;
  setFormula: (id: string, formula: string) => void;
  setParam: (id: string, name: string, value: number) => void;
  setParamRange: (id: string, name: string, min: number, max: number) => void;
  setDesigner: (id: string, config: DesignerConfig) => void;
  detachDesigner: (id: string) => void;

  loadProject: (p: Project) => void;
  resetDemo: () => void;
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

export const MAX_LAYERS_PER_DECK = 8;

export const useStudio = create<StudioState>((set, get) => ({
  project: demoProject(),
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
  notify: (text) => set({ toast: { id: Date.now(), text } }),

  setBpm: (bpm) => set((s) => ({ project: { ...s.project, bpm: Math.round(clamp(bpm, 60, 200)) } })),
  setCrossfader: (x) => set((s) => ({ project: { ...s.project, crossfader: clamp(x, 0, 1) } })),
  setMaster: (v) => set((s) => ({ project: { ...s.project, master: clamp(v, 0, 1) } })),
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

  addPreset: (deck, presetId) => {
    const s = get();
    if (s.project.decks[deck].layers.length >= MAX_LAYERS_PER_DECK) {
      s.notify(`Deck ${deck} is full. Remove a layer first.`);
      return;
    }
    const layer = layerFromPreset(presetById(presetId), nextHue(s.project));
    const d = s.project.decks[deck];
    set({
      project: { ...s.project, decks: { ...s.project.decks, [deck]: { ...d, layers: [...d.layers, layer] } } },
      selectedId: layer.id,
      editorTab: layer.designer ? "designer" : "formula",
      libraryFor: null,
    });
  },
  removeLayer: (id) =>
    set((s) => {
      const hit = findLayer(s.project, id);
      if (!hit) return {};
      const d = s.project.decks[hit.deck];
      return {
        project: { ...s.project, decks: { ...s.project.decks, [hit.deck]: { ...d, layers: d.layers.filter((l) => l.id !== id) } } },
        selectedId: s.selectedId === id ? null : s.selectedId,
      };
    }),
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
    set({
      project: { ...s.project, decks: { ...s.project.decks, [hit.deck]: { ...d, layers } } },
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

  loadProject: (project) => set({ project, selectedId: null }),
  resetDemo: () => set({ project: demoProject(), selectedId: null }),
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
