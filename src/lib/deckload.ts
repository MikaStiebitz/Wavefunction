/**
 * Loading a whole song (built-in or saved) onto one deck, DJ-style: the deck
 * gets every layer of the song plus its arrangement, and plays it on its own
 * clock while the other deck does something else.
 */
import { designerFormula } from "./designer";
import { uid, type Clip, type DeckId, type DeckSet, type Layer, type Project, type SampleRef } from "./project";

export interface DeckLoad {
  project: Project;
  /** layers that did not fit on the deck */
  dropped: number;
  /** the other deck already plays, so the new song follows its tempo */
  synced: boolean;
}

/** Give the source's samples slots that don't clash with the target's; returns old slot → new slot. */
function mergeSamples(cur: SampleRef[], src: SampleRef[]) {
  const out = [...cur];
  const map = new Map<number, number>();
  for (const s of src) {
    const same = out.find((x) => x.id === s.id);
    if (same) {
      map.set(s.slot, same.slot);
      continue;
    }
    const slot = out.some((x) => x.slot === s.slot) ? out.reduce((m, x) => Math.max(m, x.slot), 0) + 1 : s.slot;
    out.push({ ...s, slot });
    map.set(s.slot, slot);
  }
  return { samples: out, map };
}

function remapSlots(l: Layer, map: Map<number, number>): Layer {
  if (![...map].some(([a, b]) => a !== b)) return l;
  if (l.designer?.instrument === "sampler" && map.has(l.designer.sample)) {
    const designer = { ...l.designer, sample: map.get(l.designer.sample)! };
    return { ...l, designer, formula: designerFormula(designer) };
  }
  return { ...l, formula: l.formula.replace(/smp\(\s*(\d+)/g, (m, n) => (map.has(Number(n)) ? `smp(${map.get(Number(n))}` : m)) };
}

export function loadOntoDeck(cur: Project, deck: DeckId, src: Project, name: string, maxLayers: number): DeckLoad {
  const all = [...src.decks.A.layers, ...src.decks.B.layers];
  const keep = all.slice(0, maxLayers);
  const { samples, map } = mergeSamples(cur.samples ?? [], src.samples ?? []);

  const ids = new Map<string, string>();
  const layers = keep.map((l) => {
    const id = uid();
    ids.set(l.id, id);
    return { ...remapSlots(l, map), id, solo: false };
  });

  const song = src.mode === "song" ? src.song : undefined;
  let set: DeckSet | null = null;
  if (song) {
    const clips: Record<string, Clip[]> = {};
    for (const [from, to] of ids) clips[to] = (song.clips[from] ?? []).map((c) => ({ ...c }));
    set = {
      name,
      bpm: src.bpm,
      bars: song.bars,
      sections: song.sections?.length ? song.sections.map((s) => ({ ...s })) : [{ name: "song", kind: "drop", start: 0, bars: song.bars }],
      clips,
    };
  }

  // the old layers' places on the main timeline go with them; the new ones bring
  // their song's arrangement, so Song mode shows (and can edit) it too
  const gone = new Set(cur.decks[deck].layers.map((l) => l.id));
  let curSong = cur.song && { ...cur.song, clips: Object.fromEntries(Object.entries(cur.song.clips).filter(([id]) => !gone.has(id))) };
  if (set) {
    curSong = curSong
      ? { ...curSong, bars: Math.max(curSong.bars, set.bars), clips: { ...curSong.clips, ...structuredClone(set.clips) }, sections: curSong.sections?.length ? curSong.sections : set.sections }
      : { bars: set.bars, clips: structuredClone(set.clips), sections: set.sections.map((x) => ({ ...x })) };
  } else if (curSong) {
    for (const l of layers) curSong.clips[l.id] = [{ start: 0, len: curSong.bars }];
  }

  const other = deck === "A" ? "B" : "A";
  const synced = cur.decks[other].layers.length > 0;
  return {
    project: {
      ...cur,
      bpm: synced ? cur.bpm : src.bpm,
      mode: "loop",
      samples,
      song: curSong,
      drums: synced ? cur.drums : (src.drums ?? cur.drums),
      decks: { ...cur.decks, [deck]: { ...cur.decks[deck], filter: 0, layers, set } },
    },
    dropped: all.length - keep.length,
    synced,
  };
}
