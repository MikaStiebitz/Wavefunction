"use client";

import { Eraser, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { DND_LAYER, handleDrop, isOurDrag } from "@/lib/dnd";
import { useFrame } from "@/lib/hooks";
import { sectionTone, TONE_COLOR } from "../songs/SongStructure";
import { layerColor, SONG_LENGTHS, type Clip, type DeckId, type Layer } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { Button, Segmented } from "../ui/primitives";

const LABEL_W = 176;
const ROW_H = 40;

type Drag =
  | { kind: "create"; layer: string; from: number; base: Clip[] }
  | { kind: "move"; layer: string; index: number; grab: number; copy: boolean; base: Clip[] }
  | { kind: "resize"; layer: string; index: number; base: Clip[] }
  | { kind: "fade"; side: "in" | "out"; layer: string; index: number; base: Clip[] };

/** Fade handles sit in the top strip of a clip. */
const FADE_ZONE = 13;

/**
 * Song builder: one row per layer, clips snapped to bars. Draw to create,
 * drag to move (Alt copies), pull the right edge to resize, pull the dots in
 * the top corners to fade in and out, double-click or press Delete to remove. Library sounds and deck layers can be dropped in.
 */
export function Arrangement() {
  const song = useStudio((s) => s.project.song);
  const decks = useStudio((s) => s.project.decks);
  const selectedId = useStudio((s) => s.selectedId);
  const select = useStudio((s) => s.select);
  const setClips = useStudio((s) => s.setClips);
  const setSongBars = useStudio((s) => s.setSongBars);
  const sketchSong = useStudio((s) => s.sketchSong);
  const notify = useStudio((s) => s.notify);
  const bars = song?.bars ?? 32;

  const lane = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [width, setWidth] = useState(800);
  const [picked, setPicked] = useState<{ layer: string; index: number } | null>(null);
  const [dropRow, setDropRow] = useState<string | null>(null);

  useEffect(() => {
    const el = lane.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - LABEL_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cell = Math.max(14, width / bars);
  const trackW = cell * bars;

  useFrame(() => {
    if (!head.current) return;
    const pos = engine.songPosition();
    head.current.style.transform = `translateX(${pos * cell}px)`;
  });

  // Delete key removes the picked clip
  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]")) return;
      const list = useStudio.getState().project.song?.clips[picked.layer] ?? [];
      setClips(
        picked.layer,
        list.filter((_, i) => i !== picked.index),
      );
      setPicked(null);
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, setClips]);

  const rows: (Layer & { deck: DeckId })[] = [
    ...decks.A.layers.map((l) => ({ ...l, deck: "A" as DeckId })),
    ...decks.B.layers.map((l) => ({ ...l, deck: "B" as DeckId })),
  ];

  const barAt = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(bars - 1, Math.floor((clientX - r.left) / cell)));
  };

  const onTrackDown = (e: React.PointerEvent<HTMLDivElement>, layerId: string) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    select(layerId);
    const base = [...(song?.clips[layerId] ?? [])];
    const bar = barAt(e.clientX, el);
    const hit = base.findIndex((c) => bar >= c.start && bar < c.start + c.len);
    if (hit >= 0) {
      const c = base[hit];
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const xIn = x - (c.start + c.len) * cell;
      setPicked({ layer: layerId, index: hit });
      if (e.clientY - r.top < FADE_ZONE + 2) {
        const inX = (c.start + (c.fadeIn ?? 0) / 4) * cell;
        const outX = (c.start + c.len - (c.fadeOut ?? 0) / 4) * cell;
        const side = Math.abs(x - inX) <= Math.abs(x - outX) ? "in" : "out";
        if (Math.min(Math.abs(x - inX), Math.abs(x - outX)) < 14) {
          drag.current = { kind: "fade", side, layer: layerId, index: hit, base };
          return;
        }
      }
      drag.current = xIn > -8 ? { kind: "resize", layer: layerId, index: hit, base } : { kind: "move", layer: layerId, index: hit, grab: bar - c.start, copy: e.altKey, base };
      return;
    }
    setPicked(null);
    drag.current = { kind: "create", layer: layerId, from: bar, base };
    setClips(layerId, [...base, { start: bar, len: 1 }]);
  };

  const onTrackMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "fade") {
      const c = d.base[d.index];
      const r = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - r.left;
      // half-beat steps
      const beats = Math.round(((d.side === "in" ? x - c.start * cell : (c.start + c.len) * cell - x) / (cell / 4)) * 2) / 2;
      const max = c.len * 4 - (d.side === "in" ? (c.fadeOut ?? 0) : (c.fadeIn ?? 0));
      const v = Math.max(0, Math.min(max, beats));
      setClips(d.layer, d.base.map((x2, i) => (i === d.index ? { ...x2, [d.side === "in" ? "fadeIn" : "fadeOut"]: v } : x2)));
      return;
    }
    const bar = barAt(e.clientX, e.currentTarget);
    if (d.kind === "create") {
      const start = Math.min(d.from, bar);
      setClips(d.layer, [...d.base, { start, len: Math.abs(bar - d.from) + 1 }]);
    } else if (d.kind === "resize") {
      const c = d.base[d.index];
      const next = d.base.map((x, i) => (i === d.index ? { ...x, len: Math.max(1, bar - c.start + 1) } : x));
      setClips(d.layer, next);
    } else {
      const c = d.base[d.index];
      const start = Math.max(0, Math.min(bars - c.len, bar - d.grab));
      const rest = d.copy ? d.base : d.base.filter((_, i) => i !== d.index);
      setClips(d.layer, [...rest, { ...c, start }]);
    }
  };

  const onTrackUp = () => {
    drag.current = null;
  };

  const deleteClip = (layerId: string, index: number) => {
    const list = song?.clips[layerId] ?? [];
    setClips(
      layerId,
      list.filter((_, i) => i !== index),
    );
    setPicked(null);
  };

  const pickedClip = picked ? song?.clips[picked.layer]?.[picked.index] : undefined;
  const setFade = (layerId: string, index: number, side: "fadeIn" | "fadeOut", v: number) => {
    const list = song?.clips[layerId] ?? [];
    setClips(
      layerId,
      list.map((c, i) => (i === index ? { ...c, [side]: v } : c)),
    );
  };

  const dragOver = (e: React.DragEvent, row: string) => {
    if (!isOurDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (dropRow !== row) setDropRow(row);
  };

  const dropAtBar = (e: React.DragEvent, el: HTMLElement | null) => {
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(bars - 1, Math.floor((e.clientX - r.left - LABEL_W) / cell)));
  };

  return (
    <section aria-label="Song arrangement" className="flex flex-col overflow-hidden rounded-2xl border border-line-soft bg-panel">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft px-4 py-2.5">
        <h2 className="text-[15px] font-semibold">Arrangement</h2>
        <Segmented<number>
          label="Song length in bars"
          size="sm"
          value={bars}
          options={[...new Set<number>([...SONG_LENGTHS, bars])].sort((x, y) => x - y).map((b) => ({ value: b, label: `${b}`, title: `${b} bars` }))}
          onChange={setSongBars}
        />
        <span className="text-[12px] text-ink-3">bars</span>
        {pickedClip && picked && (
          <div className="flex items-center gap-2 rounded-lg border border-line-soft bg-bg-2 py-0.5 pl-2.5 pr-1" role="group" aria-label="Fades of the selected clip">
            <span className="text-[12px] text-ink-3">Fade</span>
            <BeatStepper
              label="Fade in"
              value={pickedClip.fadeIn ?? 0}
              max={pickedClip.len * 4 - (pickedClip.fadeOut ?? 0)}
              onChange={(v) => setFade(picked.layer, picked.index, "fadeIn", v)}
            />
            <BeatStepper
              label="Fade out"
              value={pickedClip.fadeOut ?? 0}
              max={pickedClip.len * 4 - (pickedClip.fadeIn ?? 0)}
              onChange={(v) => setFade(picked.layer, picked.index, "fadeOut", v)}
            />
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button
            size="sm"
            tone="solid"
            onClick={() => {
              sketchSong();
              notify("Sketched an arrangement from your decks.");
            }}
            title="Build an intro, drop, breakdown and outro from the layers you have"
          >
            <Wand2 size={14} /> Sketch from decks
          </Button>
          <Button
            size="sm"
            onClick={() => {
              const before = useStudio.getState().project.song;
              for (const r of rows) setClips(r.id, []);
              notify("Cleared every clip.", {
                label: "Undo",
                run: () => {
                  if (!before) return;
                  for (const [id, clips] of Object.entries(before.clips)) useStudio.getState().setClips(id, clips);
                },
              });
            }}
            title="Remove every clip"
          >
            <Eraser size={14} /> Clear
          </Button>
        </div>
      </header>

      <div ref={lane} className="scroll-thin relative max-h-[420px] overflow-auto">
        <div style={{ width: LABEL_W + trackW }} className="relative min-w-full">
          {/* sections + ruler */}
          <div className="sticky top-0 z-[2] border-b border-line-soft bg-panel">
          {!!song?.sections?.length && (
            <div className="flex h-7 border-b border-line-soft/60">
              <div style={{ width: LABEL_W }} className="sticky left-0 z-[1] flex shrink-0 items-center bg-panel px-3 text-[11px] font-medium text-ink-3">
                Sections
              </div>
              <div className="relative" style={{ width: trackW }}>
                {song.sections.map((sec) => (
                  <button
                    key={sec.name}
                    type="button"
                    onClick={() => engine.seek(sec.start)}
                    title={`Jump to ${sec.name} (bar ${sec.start + 1})`}
                    className="absolute inset-y-1 flex cursor-pointer items-center gap-1.5 overflow-hidden rounded-md px-2 text-[11.5px] font-medium text-ink-2 transition-colors hover:text-ink"
                    style={{
                      left: sec.start * cell + 1,
                      width: sec.bars * cell - 2,
                      background: `color-mix(in oklab, ${TONE_COLOR[sectionTone(sec.kind)]} 16%, transparent)`,
                    }}
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: TONE_COLOR[sectionTone(sec.kind)] }} />
                    <span className="truncate">{sec.name.replace(/(\D)(\d)$/, "$1 $2")}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex h-7">
            <div style={{ width: LABEL_W }} className="sticky left-0 z-[1] shrink-0 bg-panel" />
            <div
              className="relative cursor-pointer"
              style={{ width: trackW }}
              onClick={(e) => engine.seek(barAt(e.clientX, e.currentTarget))}
              title="Click to jump here"
            >
              {Array.from({ length: bars }, (_, b) => (
                <span
                  key={b}
                  className={`absolute top-0 h-full border-l ${b % 4 === 0 ? "border-line" : "border-line-soft/50"}`}
                  style={{ left: b * cell }}
                >
                  {b % 4 === 0 && <span className="num absolute left-1 top-1.5 text-[10.5px] text-ink-3">{b + 1}</span>}
                </span>
              ))}
            </div>
          </div>
          </div>

          {rows.map((l) => {
            const color = layerColor(l.hue);
            const clips = song?.clips[l.id] ?? [];
            const sel = selectedId === l.id;
            return (
              <div
                key={l.id}
                className={`flex border-b border-line-soft/60 ${dropRow === l.id ? "bg-signal-dim/30" : ""}`}
                style={{ height: ROW_H }}
                onDragOver={(e) => dragOver(e, l.id)}
                onDragLeave={() => setDropRow(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropRow(null);
                  const bar = dropAtBar(e, lane.current?.firstElementChild as HTMLElement);
                  const dragged = e.dataTransfer.getData(DND_LAYER);
                  if (dragged) {
                    const own = useStudio.getState().project.song?.clips[dragged] ?? [];
                    setClips(dragged, [...own, { start: bar, len: 4 }]);
                    return;
                  }
                  void handleDrop(e.dataTransfer, { deck: l.deck, clipBar: bar });
                }}
              >
                <button
                  type="button"
                  onClick={() => select(l.id)}
                  style={{ width: LABEL_W }}
                  className={`sticky left-0 z-[1] flex shrink-0 cursor-pointer items-center gap-2 border-r border-line-soft px-3 text-left transition-colors ${
                    sel ? "bg-panel-hi" : "bg-panel hover:bg-panel-hi/60"
                  }`}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color, opacity: l.mute ? 0.35 : 1 }} />
                  <span className={`truncate text-[13px] ${l.mute ? "text-ink-3 line-through" : "text-ink"}`}>{l.name}</span>
                  <span className="ml-auto text-[10.5px] font-semibold text-ink-3">{l.deck}</span>
                </button>
                <div
                  className="relative cursor-crosshair touch-none select-none"
                  style={{
                    width: trackW,
                    backgroundImage: `repeating-linear-gradient(to right, transparent 0 ${cell * 4 - 1}px, var(--line-soft) ${cell * 4 - 1}px ${cell * 4}px)`,
                  }}
                  onPointerDown={(e) => onTrackDown(e, l.id)}
                  onPointerMove={onTrackMove}
                  onPointerUp={onTrackUp}
                  onPointerCancel={onTrackUp}
                  aria-label={`${l.name} clips. Drag on empty space to add a clip.`}
                  role="group"
                >
                  {clips.map((c, i) => {
                    const isPicked = picked?.layer === l.id && picked.index === i;
                    const w = c.len * cell - 2;
                    const fi = ((c.fadeIn ?? 0) / 4) * cell;
                    const fo = ((c.fadeOut ?? 0) / 4) * cell;
                    const h = ROW_H - 8;
                    return (
                      <div
                        key={`${c.start}-${i}`}
                        onDoubleClick={() => deleteClip(l.id, i)}
                        title="Drag to move · Alt-drag to copy · drag the right edge to resize · drag the top corner dots to fade · double-click to delete"
                        className={`group/clip absolute top-1 bottom-1 cursor-grab overflow-hidden rounded-md active:cursor-grabbing ${isPicked ? "ring-2 ring-ink" : ""}`}
                        style={{
                          left: c.start * cell + 1,
                          width: c.len * cell - 2,
                          background: `color-mix(in oklch, ${color} ${l.mute ? 18 : 34}%, transparent)`,
                          boxShadow: `inset 0 0 0 1px ${color}`,
                        }}
                      >
                        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 truncate text-[11px] font-medium text-ink" style={{ maxWidth: "calc(100% - 14px)" }}>
                          {c.len * cell > 56 ? l.name : ""}
                        </span>
                        <span className="absolute bottom-1.5 right-1 top-4 w-1 cursor-ew-resize rounded-full bg-ink/40" />
                        {(fi > 0 || fo > 0) && (
                          <svg aria-hidden className="pointer-events-none absolute inset-0" width={w} height={h}>
                            {fi > 0 && <path d={`M0 ${h} L${fi} 0 L0 0 Z`} fill="var(--bg)" opacity={0.55} />}
                            {fo > 0 && <path d={`M${w} ${h} L${w - fo} 0 L${w} 0 Z`} fill="var(--bg)" opacity={0.55} />}
                            {fi > 0 && <line x1={0} y1={h} x2={fi} y2={0} stroke={color} strokeWidth={1.5} />}
                            {fo > 0 && <line x1={w} y1={h} x2={w - fo} y2={0} stroke={color} strokeWidth={1.5} />}
                          </svg>
                        )}
                        {w > 22 && (
                          <>
                            <span
                              className={`absolute top-0.5 h-2.5 w-2.5 -translate-x-1/2 cursor-col-resize rounded-full border border-bg bg-ink transition-opacity ${
                                isPicked || fi > 0 ? "opacity-100" : "opacity-0 group-hover/clip:opacity-80"
                              }`}
                              style={{ left: Math.max(5, Math.min(w - 5, fi)) }}
                            />
                            <span
                              className={`absolute top-0.5 h-2.5 w-2.5 translate-x-1/2 cursor-col-resize rounded-full border border-bg bg-ink transition-opacity ${
                                isPicked || fo > 0 ? "opacity-100" : "opacity-0 group-hover/clip:opacity-80"
                              }`}
                              style={{ right: Math.max(5, Math.min(w - 5, fo)) }}
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* drop a new sound anywhere below the rows */}
          <div
            className={`flex h-14 items-center border-b border-dashed border-line-soft text-[12.5px] text-ink-3 transition-colors ${dropRow === "__new" ? "bg-signal-dim/30 text-signal" : ""}`}
            onDragOver={(e) => dragOver(e, "__new")}
            onDragLeave={() => setDropRow(null)}
            onDrop={(e) => {
              e.preventDefault();
              setDropRow(null);
              const bar = dropAtBar(e, lane.current?.firstElementChild as HTMLElement);
              void handleDrop(e.dataTransfer, { clipBar: bar });
            }}
          >
            <span className="sticky left-0 px-4">Drop a sound from the library here to add it as a new track</span>
          </div>

          {/* playhead */}
          <div ref={head} aria-hidden className="pointer-events-none absolute bottom-0 top-0 z-[3] w-px bg-ink shadow-[0_0_8px_var(--ink)]" style={{ left: LABEL_W }} />
        </div>
      </div>
      {!rows.length && <p className="px-4 py-6 text-center text-[13px] text-ink-3">Add layers to the decks, then arrange them here.</p>}
    </section>
  );
}

/** − value + in beats, for the selected clip's fades. */
function BeatStepper({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  const step = (d: number) => onChange(Math.max(0, Math.min(max, value + d)));
  const text = value === 0 ? "off" : value % 4 === 0 ? `${value / 4} bar${value === 4 ? "" : "s"}` : `${value} beat${value === 1 ? "" : "s"}`;
  return (
    <div className="flex items-center" role="group" aria-label={label}>
      <span className="mr-1 text-[11.5px] text-ink-3">{label === "Fade in" ? "in" : "out"}</span>
      <button type="button" aria-label={`${label} shorter`} className="h-7 w-6 cursor-pointer text-ink-3 hover:text-ink disabled:opacity-40" disabled={value <= 0} onClick={() => step(-1)}>
        −
      </button>
      <span className="num w-[4.2rem] text-center text-[12px] text-ink" aria-live="polite">
        {text}
      </span>
      <button type="button" aria-label={`${label} longer`} className="h-7 w-6 cursor-pointer text-ink-3 hover:text-ink disabled:opacity-40" disabled={value >= max} onClick={() => step(1)}>
        +
      </button>
    </div>
  );
}
