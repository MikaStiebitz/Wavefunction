"use client";

import { Play, Plus, RotateCcw, Search, Square, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { deleteSample, loadVocal, overview, sampleBank, SAMPLE_SR } from "@/lib/audio/samples";
import { addVocalLayer, DND_PRESET, DND_SAMPLE, DND_VOCAL } from "@/lib/dnd";
import { VOCALS, vocalPeaks } from "@/lib/vocals";
import { barsForRate } from "@/lib/designer";
import { gsap } from "@/lib/gsap";
import { compile, makeRenderer } from "@/lib/math/parser";
import { PRESETS, presetFormula, type Preset } from "@/lib/presets";
import type { DeckId } from "@/lib/project";
import { MAX_LAYERS_PER_DECK, useStudio } from "@/store/studio";
import { Button, Segmented } from "../ui/primitives";
import { RecordSampleButton, UploadButton } from "./SoundSources";

export function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const handler = () => onClose();
    d.addEventListener("close", handler);
    return () => d.removeEventListener("close", handler);
  }, [onClose]);
  return ref;
}

type Tab = "All" | Preset["group"] | "Vocals" | "Your sounds";
const TABS: Tab[] = ["All", "Drums", "Bass & Lead", "Atmosphere", "Techno", "Math lab", "Vocals", "Your sounds"];

/** Rough waveform of a formula, rendered cheaply on the main thread. */
function thumb(formula: string, params: Record<string, number>, bars: number): number[] | null {
  const r = compile(formula);
  if (!r.ok) return null;
  const sr = 3000;
  const out = new Float32Array(Math.round((sr * 240 * Math.min(bars, 2)) / 128));
  try {
    makeRenderer(r.code)(out, 0, sr, 128, params);
  } catch {
    return null;
  }
  const n = 56;
  const step = Math.floor(out.length / n);
  return Array.from({ length: n }, (_, b) => {
    let m = 0;
    for (let i = b * step; i < (b + 1) * step; i++) m = Math.max(m, Math.abs(out[i]));
    return m;
  });
}

function Thumb({ peaks, color = "var(--signal)" }: { peaks: number[] | null; color?: string }) {
  if (!peaks) return <span className="h-7 w-28" />;
  const max = Math.max(0.05, ...peaks);
  return (
    <svg viewBox={`0 0 ${peaks.length * 2} 28`} className="h-7 w-28 shrink-0" preserveAspectRatio="none" aria-hidden>
      {peaks.map((p, i) => {
        const h = Math.max(1, (p / max) * 26);
        return <rect key={i} x={i * 2} y={14 - h / 2} width={1.2} height={h} fill={color} opacity={0.75} />;
      })}
    </svg>
  );
}

interface Row {
  key: string;
  name: string;
  blurb: string;
  kind: "Designer" | "Math" | "Sample" | "Vocal";
  formula: string;
  /** previews by playing audio instead of rendering the formula */
  audio?: () => Promise<Float32Array>;
  params?: Record<string, number>;
  bars: number;
  peaks: number[] | null;
  drag: [string, string];
  add: (deck: DeckId) => void;
  remove?: () => void;
}

export function LibraryDialog() {
  const deck = useStudio((s) => s.libraryFor);
  const open = useStudio((s) => s.openLibrary);
  const addPreset = useStudio((s) => s.addPreset);
  const addSampleLayer = useStudio((s) => s.addSampleLayer);
  const removeSample = useStudio((s) => s.removeSample);
  const notify = useStudio((s) => s.notify);
  const samples = useStudio((s) => s.project.samples);
  const decks = useStudio((s) => s.project.decks);
  const bpm = useStudio((s) => s.project.bpm);
  const [tab, setTab] = useState<Tab>("All");
  const [query, setQuery] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);
  const close = useCallback(() => {
    engine.stopAudition();
    setPlaying(null);
    open(null);
  }, [open]);
  const ref = useDialog(deck !== null, close);

  const isOpen = deck !== null;
  const presetRows = useMemo<Row[]>(
    () =>
      PRESETS.map((p) => {
        const formula = presetFormula(p);
        const params = Object.fromEntries(Object.entries(p.params ?? {}).map(([k, v]) => [k, v.value]));
        const bars = p.designer ? barsForRate(p.designer.rate) : (p.bars ?? 1);
        return {
          key: p.id,
          name: p.name,
          blurb: p.blurb,
          kind: p.designer ? ("Designer" as const) : ("Math" as const),
          group: p.group,
          formula,
          params,
          bars,
          peaks: isOpen ? thumb(formula, params, bars) : null,
          drag: [DND_PRESET, p.id] as [string, string],
          add: (d: DeckId) => addPreset(d, p.id),
        };
      }),
    // thumbnails only need computing once the dialog opens
    [isOpen, addPreset],
  );

  const sampleRows: Row[] = (samples ?? []).map((x) => {
    const data = sampleBank.get(x.id);
    return {
      key: x.id,
      name: x.name,
      blurb: `s${x.slot} · ${x.duration.toFixed(1)} s · smp(${x.slot}, t)`,
      kind: "Sample",
      formula: `y = smp(${x.slot}, t)`,
      bars: Math.min(8, Math.max(1, Math.ceil((x.duration * bpm) / 240))),
      peaks: data ? overview(data, 56) : null,
      drag: [DND_SAMPLE, x.id],
      add: (d: DeckId) => addSampleLayer(d, x),
      remove: () => {
        const users = [...decks.A.layers, ...decks.B.layers].filter((l) => l.designer?.instrument === "sampler" && l.designer.sample === x.slot);
        if (users.length && !window.confirm(`${x.name} is used by ${users.length} layer(s), which will go silent. Delete it?`)) return;
        removeSample(x.id);
        void deleteSample(x.id);
        notify(`Deleted ${x.name}.`);
      },
    };
  });

  const vocalRows: Row[] = VOCALS.map((v) => ({
    key: `vox:${v.id}`,
    name: v.name,
    blurb: `${v.blurb} · CC0 by ${v.author}`,
    kind: "Vocal",
    formula: "y = 0",
    bars: 1,
    peaks: vocalPeaks(v),
    audio: () => loadVocal(v),
    drag: [DND_VOCAL, v.id],
    add: (d: DeckId) => {
      void addVocalLayer(v, d);
    },
  }));

  const q = query.trim().toLowerCase();
  const pool =
    tab === "Your sounds"
      ? sampleRows.filter((r) => !r.key.startsWith("vox-"))
      : tab === "Vocals"
        ? vocalRows
        : tab === "All"
          ? [...presetRows, ...vocalRows, ...sampleRows.filter((r) => !r.key.startsWith("vox-"))]
          : presetRows.filter((r) => (r as Row & { group?: string }).group === tab);
  const rows = pool.filter(
    (r) => !q || r.name.toLowerCase().includes(q) || r.blurb.toLowerCase().includes(q),
  );

  const toggle = async (r: Row) => {
    if (playing === r.key) {
      engine.stopAudition();
      setPlaying(null);
      return;
    }
    setPlaying(r.key);
    if (r.audio) {
      try {
        const data = await r.audio();
        await engine.auditionBuffer(data, SAMPLE_SR, 0, () => setPlaying((p) => (p === r.key ? null : p)));
      } catch {
        setPlaying(null);
        notify(`Couldn't load ${r.name}.`);
      }
      return;
    }
    const ok = await engine.auditionFormula(r.formula, bpm, r.bars, r.params);
    if (!ok) setPlaying(null);
  };

  const ownCount = (samples ?? []).filter((x) => !x.id.startsWith("vox-")).length;
  const target = deck ?? "A";
  const full = (d: DeckId) => decks[d].layers.length >= MAX_LAYERS_PER_DECK;

  return (
    <dialog
      ref={ref}
      aria-labelledby="lib-title"
      className="m-auto h-[min(700px,88dvh)] w-[min(880px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-line bg-panel p-0 text-ink open:flex"
      onClick={(e) => e.target === ref.current && close()}
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-line-soft px-5 py-3.5">
        <h2 id="lib-title" className="text-[17px] font-semibold">
          Sounds
        </h2>
        <div className="flex items-center gap-2 text-[12.5px] text-ink-3">
          add to
          <Segmented<DeckId>
            label="Target deck"
            size="sm"
            value={target}
            options={(["A", "B"] as DeckId[]).map((d) => ({ value: d, label: `Deck ${d}`, title: full(d) ? "This deck is full" : undefined }))}
            onChange={(d) => open(d)}
          />
        </div>
        <label className="relative ml-auto min-w-[180px] flex-1 sm:max-w-[260px]">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sounds"
            aria-label="Search sounds"
            className="h-9 w-full rounded-lg border border-line-soft bg-bg-2 pl-8 pr-2 text-[13.5px] text-ink placeholder:text-ink-3 focus:border-signal focus:outline-none"
          />
        </label>
        <Button size="sm" onClick={close} aria-label="Close">
          <X size={17} />
        </Button>
      </header>

      <nav aria-label="Categories" className="scroll-thin flex gap-1 overflow-x-auto border-b border-line-soft px-4 py-2">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
            className={`h-8 shrink-0 cursor-pointer rounded-full px-3.5 text-[13px] font-medium transition-colors ${
              tab === t ? "bg-ink text-bg" : "text-ink-2 hover:bg-panel-hi hover:text-ink"
            }`}
          >
            {t}
            {t === "Your sounds" && ownCount ? <span className="num ml-1.5 text-[11px] opacity-70">{ownCount}</span> : null}
          </button>
        ))}
      </nav>

      {tab === "Vocals" && (
        <p className="border-b border-line-soft bg-bg-2/60 px-5 py-3 text-[12.5px] leading-relaxed text-ink-3">
          Real voices from Freesound, all <span className="text-ink-2">CC0</span>: public domain, free for commercial use, no
          credit needed. They load as sampler layers, so the piano roll pitches them and the knobs shape them.
        </p>
      )}

      {tab === "Your sounds" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line-soft bg-bg-2/60 px-5 py-3">
          <UploadButton label="Upload audio" />
          <RecordSampleButton />
          <p className="text-[12.5px] text-ink-3">Or drop audio files straight onto a deck. Samples stay in this browser.</p>
        </div>
      )}

      <ul className="scroll-thin min-h-0 flex-1 divide-y divide-line-soft overflow-y-auto">
        {rows.map((r) => {
          const on = playing === r.key;
          return (
            <li
              key={r.key}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(r.drag[0], r.drag[1]);
                e.dataTransfer.effectAllowed = "copy";
                engine.stopAudition();
                // let the drag begin, then get the dialog out of the way so decks can receive it
                setTimeout(() => close(), 0);
              }}
              className={`group grid cursor-grab grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 transition-colors sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] ${
                on ? "bg-signal-dim/40" : "hover:bg-panel-hi"
              }`}
            >
              <button
                type="button"
                onClick={() => void toggle(r)}
                aria-label={on ? `Stop ${r.name}` : `Preview ${r.name}`}
                className={`grid h-9 w-9 cursor-pointer place-items-center rounded-full transition-colors ${
                  on ? "bg-signal-fill text-white" : "bg-bg-2 text-ink-2 hover:bg-panel-press hover:text-ink"
                }`}
              >
                {on ? <Square size={12} fill="currentColor" /> : <Play size={14} fill="currentColor" className="translate-x-px" />}
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-ink">{r.name}</span>
                  <span className={`shrink-0 rounded px-1.5 text-[10.5px] font-medium ${r.kind === "Math" ? "bg-panel-press text-ink-2" : r.kind === "Sample" || r.kind === "Vocal" ? "bg-hot-dim text-hot" : "bg-signal-dim text-signal"}`}>
                    {r.kind}
                  </span>
                </div>
                <div className="truncate text-[12.5px] text-ink-3">{r.blurb}</div>
              </div>
              <span className="hidden sm:block">
                <Thumb peaks={r.peaks} color={r.kind === "Sample" || r.kind === "Vocal" ? "var(--hot)" : "var(--signal)"} />
              </span>
              <div className="flex items-center gap-1">
                {r.remove && (
                  <button
                    type="button"
                    onClick={r.remove}
                    aria-label={`Delete ${r.name}`}
                    className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-ink-3 hover:bg-hot-dim hover:text-hot"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <Button size="sm" tone="solid" disabled={full(target)} onClick={() => r.add(target)} title={full(target) ? `Deck ${target} is full` : `Add to deck ${target}`}>
                  <Plus size={14} /> Add
                </Button>
              </div>
            </li>
          );
        })}
        {!rows.length && (
          <li className="px-5 py-12 text-center text-[13.5px] text-ink-3">
            {tab === "Your sounds" && !ownCount ? "No samples yet. Upload a file or record one with your microphone." : "Nothing matches that search."}
          </li>
        )}
      </ul>
      <footer className="border-t border-line-soft px-5 py-2.5 text-[12px] text-ink-3">
        Press play to preview · drag a row onto a deck or the song timeline · Designer sounds open with knobs, Math sounds are hand-written formulas
      </footer>
    </dialog>
  );
}

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useDialog(open, onClose);
  const reset = useStudio((s) => s.resetDemo);
  const notify = useStudio((s) => s.notify);
  return (
    <dialog
      ref={ref}
      aria-labelledby="help-title"
      className="m-auto w-[min(620px,calc(100vw-24px))] rounded-2xl border border-line bg-panel p-0 text-ink"
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
        <h2 id="help-title" className="text-[17px] font-semibold">
          How Wavefunction works
        </h2>
        <Button size="sm" onClick={onClose} aria-label="Close">
          <X size={17} />
        </Button>
      </div>
      <div className="space-y-4 px-5 py-4 text-[14px] leading-relaxed text-ink-2">
        <p>
          Each layer is a function <em>y</em>(<em>t</em>) that is computed for every sample of its loop. Loops are 1, 2 or 4
          bars long and all start on the same downbeat, so everything stays in time.
        </p>
        <p>
          The <span className="text-ink">Sound Designer</span> writes the formula for you from a step grid and knobs. Switch
          to <span className="text-ink">Formula</span> to read it, tweak a number, or write your own from scratch.
        </p>
        <ul className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Space</kbd>
            <span>Play / stop</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Drag</kbd>
            <span>Turn knobs up and down. Hold Shift for fine steps, double-click to reset</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">3D view</kbd>
            <span>Drag to orbit, scroll to zoom, click a trace to edit that layer</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Crossfader</kbd>
            <span>Double-click to return to the middle. A, Both and B glide there over a few bars</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Drag</kbd>
            <span>Library sounds and audio files onto a deck or the timeline; layers by their handle to reorder or move decks</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Song</kbd>
            <span>Draw clips on the timeline, Alt-drag to copy, drag the edge to resize, double-click or Delete to remove</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Hum it</kbd>
            <span>On melodic instruments: hum over one loop and the notes land in the piano roll. Headphones help</span>
          </li>
        </ul>
        <p className="text-[13px] text-ink-3">
          Your set is saved in this browser automatically. Share copies a link with the whole set, except recorded and uploaded samples, which stay in this browser.
        </p>
      </div>
      <div className="flex justify-between border-t border-line-soft px-5 py-3">
        <Button
          size="sm"
          tone="danger"
          onClick={() => {
            if (window.confirm("Replace your current set with the demo set? This can't be undone.")) {
              reset();
              notify("Demo set loaded.");
              onClose();
            }
          }}
        >
          <RotateCcw size={14} /> Load demo set
        </Button>
        <Button size="sm" tone="solid" onClick={onClose}>
          Got it
        </Button>
      </div>
    </dialog>
  );
}

export function Toast() {
  const toast = useStudio((s) => s.toast);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toast || !el.current) return;
    const tl = gsap.timeline();
    tl.fromTo(el.current, { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.35, ease: "expo.out" });
    tl.to(el.current, { y: 8, autoAlpha: 0, duration: 0.25, ease: "power2.in" }, toast.action ? "+=5" : "+=3");
    return () => {
      tl.kill();
    };
  }, [toast]);
  return (
    <div
      ref={el}
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 left-1/2 z-[var(--z-toast)] flex -translate-x-1/2 items-center gap-3 rounded-full border border-line bg-panel-hi py-2 pl-4 text-[13.5px] text-ink invisible opacity-0 shadow-[0_10px_30px_oklch(0_0_0/0.5)] ${
        toast?.action ? "pr-2" : "pointer-events-none pr-4"
      }`}
    >
      {toast?.text}
      {toast?.action && (
        <button
          type="button"
          onClick={() => toast.action?.run()}
          className="cursor-pointer rounded-full bg-signal-dim px-3 py-1 text-[13px] font-semibold text-signal hover:bg-signal hover:text-bg"
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
