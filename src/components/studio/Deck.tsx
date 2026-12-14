"use client";

import { GripVertical, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { DND_LAYER, handleDrop, isOurDrag } from "@/lib/dnd";
import { gsap, useGSAP } from "@/lib/gsap";
import { useFrame } from "@/lib/hooks";
import { layerColor, type DeckId, type Layer } from "@/lib/project";
import { MAX_LAYERS_PER_DECK, useStudio } from "@/store/studio";
import { Knob } from "../ui/Knob";
import { Fader, ToggleChip } from "../ui/primitives";
import { MiniWave } from "./WaveGraph";

const eqFmt = (v: number) => {
  const db = v < 0 ? v * 30 : v * 9;
  if (v <= -0.99) return "kill";
  return `${db > 0 ? "+" : ""}${db.toFixed(0)} dB`;
};
const filterFmt = (v: number) => (Math.abs(v) < 0.02 ? "open" : v < 0 ? `LP ${Math.round(-v * 100)}` : `HP ${Math.round(v * 100)}`);

export function DeckPanel({ id }: { id: DeckId }) {
  const deck = useStudio((s) => s.project.decks[id]);
  const bpm = useStudio((s) => s.project.bpm);
  const setEq = useStudio((s) => s.setEq);
  const updateDeck = useStudio((s) => s.updateDeck);
  const openLibrary = useStudio((s) => s.openLibrary);
  const list = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string>>(new Set(deck.layers.map((l) => l.id)));
  /** insertion index while something is dragged over the list */
  const [dropAt, setDropAt] = useState<number | null>(null);

  const indexAt = (clientY: number) => {
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-layer]") ?? []);
    const i = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return clientY < b.top + b.height / 2;
    });
    return i < 0 ? rows.length : i;
  };

  // newly added layers slide in; existing ones stay put
  useGSAP(
    () => {
      const fresh = deck.layers.filter((l) => !known.current.has(l.id));
      fresh.forEach((l) => {
        const el = list.current?.querySelector(`[data-layer="${l.id}"]`);
        if (el) gsap.from(el, { opacity: 0, y: -10, filter: "blur(6px)", duration: 0.5, clearProps: "filter" });
      });
      known.current = new Set(deck.layers.map((l) => l.id));
    },
    { dependencies: [deck.layers], scope: list },
  );

  const full = deck.layers.length >= MAX_LAYERS_PER_DECK;

  return (
    <section aria-label={`Deck ${id}`} className="flex h-full min-h-0 flex-col rounded-2xl border border-line-soft bg-panel">
      <div className="flex items-center gap-3 px-4 pt-3.5">
        <span className="text-[26px] font-semibold leading-none tracking-[-0.03em] text-ink">{id}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-ink">Deck {id}</div>
          <div className="text-[12px] text-ink-3">
            {deck.layers.length} {deck.layers.length === 1 ? "layer" : "layers"}
          </div>
        </div>
        <DeckMeter id={id} />
      </div>

      <div className="flex items-end justify-between gap-1 px-3 pb-2 pt-3">
        <Knob label="Low" value={deck.eq.low} min={-1} max={1} defaultValue={0} bipolar onChange={(v) => setEq(id, "low", v)} format={eqFmt} />
        <Knob label="Mid" value={deck.eq.mid} min={-1} max={1} defaultValue={0} bipolar onChange={(v) => setEq(id, "mid", v)} format={eqFmt} />
        <Knob label="High" value={deck.eq.high} min={-1} max={1} defaultValue={0} bipolar onChange={(v) => setEq(id, "high", v)} format={eqFmt} />
        <Knob
          label="Filter"
          value={deck.filter}
          min={-1}
          max={1}
          defaultValue={0}
          bipolar
          color="var(--ink)"
          onChange={(v) => updateDeck(id, { filter: Math.abs(v) < 0.03 ? 0 : v })}
          format={filterFmt}
        />
      </div>
      <div className="flex items-center gap-3 px-4 pb-3">
        <span className="text-[11px] font-medium text-ink-3">Volume</span>
        <Fader label={`Deck ${id} volume`} value={deck.volume} onChange={(v) => updateDeck(id, { volume: v })} valueText={`${Math.round(deck.volume * 100)}%`} />
        <span className="num w-8 text-right text-[11px] text-ink-2">{Math.round(deck.volume * 100)}</span>
      </div>

      <div
        ref={list}
        className={`relative flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto border-t p-2 scroll-thin transition-colors ${
          dropAt !== null ? "border-signal bg-signal-dim/30" : "border-line-soft"
        }`}
        onDragOver={(e) => {
          if (!isOurDrag(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = Array.from(e.dataTransfer.types).includes(DND_LAYER) ? "move" : "copy";
          const i = indexAt(e.clientY);
          if (i !== dropAt) setDropAt(i);
        }}
        onDragLeave={(e) => {
          if (!list.current?.contains(e.relatedTarget as Node)) setDropAt(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const i = indexAt(e.clientY);
          setDropAt(null);
          void handleDrop(e.dataTransfer, { deck: id, index: i });
        }}
      >
        {deck.layers.map((l, i) => (
          <div key={l.id} className="relative">
            {dropAt === i && <DropLine />}
            <LayerStrip layer={l} bpm={bpm} />
          </div>
        ))}
        {dropAt === deck.layers.length && deck.layers.length > 0 && <DropLine last />}
        {deck.layers.length === 0 && (
          <p className="px-3 py-6 text-center text-[13px] text-ink-3">
            This deck is silent. Add a layer, or drop a sound or an audio file here.
          </p>
        )}
        <button
          type="button"
          disabled={full}
          onClick={() => openLibrary(id)}
          className="mt-1 flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line text-[13px] font-medium text-ink-2 transition-colors hover:border-signal hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus size={15} /> {full ? "Deck is full" : "Add layer"}
        </button>
      </div>
    </section>
  );
}

function DropLine({ last = false }: { last?: boolean }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-signal shadow-[0_0_10px_var(--signal)] ${last ? "relative block" : "-top-[4px]"}`}
    />
  );
}

function LayerStrip({ layer, bpm }: { layer: Layer; bpm: number }) {
  const selected = useStudio((s) => s.selectedId === layer.id);
  const select = useStudio((s) => s.select);
  const update = useStudio((s) => s.updateLayer);
  const remove = useStudio((s) => s.removeLayer);
  const color = layerColor(layer.hue);
  const dim = layer.mute;
  const row = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={row}
      data-layer={layer.id}
      className={`group grid grid-cols-[auto_1fr_auto] items-center gap-1.5 rounded-xl py-1.5 pl-0.5 pr-2 transition-colors duration-150 ${
        selected ? "bg-panel-hi shadow-[inset_0_0_0_1px_var(--signal)]" : "hover:bg-panel-hi/60"
      }`}
    >
      <span
        draggable
        role="button"
        tabIndex={-1}
        aria-label={`Drag ${layer.name} to reorder or move it to the other deck`}
        title="Drag to reorder, or onto the other deck"
        onDragStart={(e) => {
          e.dataTransfer.setData(DND_LAYER, layer.id);
          e.dataTransfer.effectAllowed = "move";
          if (row.current) e.dataTransfer.setDragImage(row.current, 20, 20);
        }}
        className="grid h-10 w-5 cursor-grab place-items-center rounded-md text-ink-3 opacity-50 transition-opacity hover:text-ink group-hover:opacity-100 active:cursor-grabbing"
      >
        <GripVertical size={14} />
      </span>
      <button
        type="button"
        onClick={() => select(layer.id)}
        aria-pressed={selected}
        aria-label={`Edit ${layer.name}`}
        className={`flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg text-left transition-opacity ${dim ? "opacity-45" : ""}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
          <span className="truncate text-[13px] font-medium text-ink">{layer.name}</span>
          <span className="num shrink-0 text-[10px] text-ink-3">{layer.bars}b</span>
        </span>
        <span className="block h-6 w-full">
          <MiniWave layerId={layer.id} color={color} bars={layer.bars} bpm={bpm} />
        </span>
      </button>
      <div className="flex flex-col items-end gap-1">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => remove(layer.id)}
            aria-label={`Remove ${layer.name}`}
            title="Remove layer"
            className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-ink-3 transition-colors hover:bg-hot-dim hover:text-hot"
          >
            <X size={13} />
          </button>
          <ToggleChip on={layer.mute} onClick={() => update(layer.id, { mute: !layer.mute })} label={`Mute ${layer.name}`} activeClass="bg-hot-dim text-hot border border-transparent">
            M
          </ToggleChip>
          <ToggleChip on={layer.solo} onClick={() => update(layer.id, { solo: !layer.solo })} label={`Solo ${layer.name}`} activeClass="bg-signal-dim text-signal border border-transparent">
            S
          </ToggleChip>
        </div>
        <div className="w-[60px]">
          <Fader label={`${layer.name} volume`} value={layer.volume} max={1.15} onChange={(v) => update(layer.id, { volume: v })} color={color} valueText={`${Math.round(layer.volume * 100)}%`} />
        </div>
      </div>
    </div>
  );
}

function DeckMeter({ id }: { id: DeckId }) {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const peak = useRef(0);
  useFrame(() => {
    const l = engine.playing ? engine.level(id) : 0;
    peak.current = Math.max(l, peak.current * 0.9);
    bars.current.forEach((el, i) => {
      if (!el) return;
      const on = peak.current > (i + 0.5) / 8;
      el.style.opacity = on ? "1" : "0.18";
    });
  });
  return (
    <div className="flex h-8 flex-col-reverse gap-[2px]" aria-hidden title={`Deck ${id} level`}>
      {Array.from({ length: 8 }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            bars.current[i] = el;
          }}
          className="h-[2px] w-4 rounded-full"
          style={{ background: i >= 7 ? "var(--hot)" : "var(--signal)", opacity: 0.18 }}
        />
      ))}
    </div>
  );
}
