"use client";

import { Disc3, Eject, Plus, Repeat } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { engine, waveBus } from "@/lib/audio/engine";
import { computePeaks } from "@/lib/audio/renderer";
import { useFrame, useReducedMotion } from "@/lib/hooks";
import { clipLevel, layerColor, type DeckId, type Layer } from "@/lib/project";
import { MAX_LAYERS_PER_DECK, useStudio } from "@/store/studio";
import { sectionTone, TONE_COLOR } from "../songs/SongStructure";
import { Knob } from "../ui/Knob";

const TAU = Math.PI * 2;
const BUCKETS = 180;
/** Deck colours: A takes the signal blue, B a warm amber so the two sides never blur together. */
const DECK_HUE: Record<DeckId, number> = { A: 228, B: 62 };

const eqFmt = (v: number) => {
  if (v <= -0.99) return "kill";
  const db = v < 0 ? v * 30 : v * 9;
  return `${db > 0 ? "+" : ""}${db.toFixed(0)} dB`;
};
const filterFmt = (v: number) => (Math.abs(v) < 0.02 ? "open" : v < 0 ? `LP ${Math.round(-v * 100)}` : `HP ${Math.round(v * 100)}`);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Deck and master loudness, measured once per animation frame however many widgets ask. */
const levels = { t: -1, A: 0, B: 0, M: 0 };
function levelAt(t: number, deck?: DeckId) {
  if (levels.t !== t) {
    levels.t = t;
    levels.A = engine.playing ? engine.level("A") : 0;
    levels.B = engine.playing ? engine.level("B") : 0;
    levels.M = engine.playing ? engine.level() : 0;
  }
  return levels[deck ?? "M"];
}

/** Peaks are cached per rendered buffer, so knob moves never recompute them. */
const peakCache = new WeakMap<Float32Array, Float32Array>();
function peaksOf(data: Float32Array | null) {
  if (!data) return null;
  let p = peakCache.get(data);
  if (!p) {
    p = computePeaks(data, BUCKETS);
    // normalise so quiet layers still draw a readable groove
    let m = 1e-4;
    for (let i = 0; i < p.length; i++) m = Math.max(m, Math.abs(p[i]));
    for (let i = 0; i < p.length; i++) p[i] /= m;
    peakCache.set(data, p);
  }
  return p;
}

export function Console({ onLoad }: { onLoad?: (deck: DeckId) => void }) {
  return (
    <div className="@container h-full overflow-y-auto px-3 pb-3 scroll-thin">
      <div className="mx-auto grid max-w-[980px] grid-cols-2 items-start gap-3 @[30rem]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @[44rem]:gap-5">
        <DeckSide id="A" onLoad={onLoad} />
        <Mixer />
        <DeckSide id="B" onLoad={onLoad} />
      </div>
    </div>
  );
}

/* ---------- one deck: platter + layer pads ---------- */

function DeckSide({ id, onLoad }: { id: DeckId; onLoad?: (deck: DeckId) => void }) {
  const count = useStudio((s) => s.project.decks[id].layers.length);
  return (
    <section aria-label={`Deck ${id} turntable`} className={`@container flex min-w-0 flex-col gap-2.5 ${id === "B" ? "@[30rem]:order-3" : ""}`}>
      <Platter id={id} />
      <DeckPlayer id={id} onLoad={onLoad} />
      <Pads id={id} />
      <p className="sr-only">{count} layers</p>
    </section>
  );
}

function Platter({ id }: { id: DeckId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layers = useStudio((s) => s.project.decks[id].layers);
  const filter = useStudio((s) => s.project.decks[id].filter);
  const updateDeck = useStudio((s) => s.updateDeck);
  const reduced = useReducedMotion();
  const spin = useRef(0);
  const lastBeat = useRef(0);
  const touch = useRef<{ a: number; start: number; acc: number } | null>(null);
  const colors = useRef<Record<string, string> | null>(null);

  useFrame(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr);
    if (!w) return;
    if (c.width !== w || c.height !== w) {
      c.width = w;
      c.height = w;
    }
    if (!colors.current) {
      const cs = getComputedStyle(document.documentElement);
      colors.current = {
        ink: cs.getPropertyValue("--ink").trim() || "#eee",
        ink3: cs.getPropertyValue("--ink-3").trim() || "#777",
        line: cs.getPropertyValue("--line").trim() || "#333",
        font: getComputedStyle(c).fontFamily,
      };
    }
    const col = colors.current;
    const g = c.getContext("2d");
    if (!g) return;
    if (engine.playing && !reduced) lastBeat.current = engine.beat();
    const beat = lastBeat.current;
    const rot = (beat / 4) * TAU + spin.current;
    const ls = layers;
    const f = filter;
    const hue = DECK_HUE[id];
    const R = w / 2;

    g.clearRect(0, 0, w, w);
    g.save();
    g.translate(R, R);

    // plinth ring with strobe dots that travel with the platter
    g.beginPath();
    g.arc(0, 0, R - 1, 0, TAU);
    g.fillStyle = "oklch(0.13 0.006 240)";
    g.fill();
    for (let i = 0; i < 72; i++) {
      const a = rot + (i / 72) * TAU;
      g.beginPath();
      g.arc(Math.cos(a) * R * 0.955, Math.sin(a) * R * 0.955, Math.max(1, R * 0.011), 0, TAU);
      g.fillStyle = i % 6 === 0 ? col.ink : col.line;
      g.fill();
    }

    // filter arc: clockwise from 12 o'clock for high-pass, anticlockwise for low-pass
    if (Math.abs(f) > 0.015) {
      g.beginPath();
      g.arc(0, 0, R * 0.995 - 3 * dpr, -Math.PI / 2, -Math.PI / 2 + f * Math.PI, f < 0);
      g.strokeStyle = `oklch(0.8 0.15 ${hue})`;
      g.lineWidth = 3 * dpr;
      g.lineCap = "round";
      g.stroke();
    }

    // vinyl with faint grooves
    g.beginPath();
    g.arc(0, 0, R * 0.9, 0, TAU);
    g.fillStyle = "oklch(0.085 0.004 240)";
    g.fill();
    g.lineWidth = 1;
    for (let r = R * 0.34; r < R * 0.89; r += R * 0.025) {
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.strokeStyle = "oklch(0.16 0.004 240 / 0.7)";
      g.stroke();
    }

    // one waveform ring per layer; each turns once per loop and plays at 12 o'clock
    const inner = R * 0.36;
    const outer = R * 0.86;
    const n = Math.max(1, ls.length);
    const band = Math.min((outer - inner) / n, R * 0.16);
    const anySolo = ls.some((l) => l.solo);
    ls.forEach((l, i) => {
      const p = peaksOf(waveBus.get(l.id));
      if (!p) return;
      const rc = outer - band * (i + 0.5);
      const loopBeats = Math.max(1, l.bars) * 4;
      const pos = (((beat % loopBeats) + loopBeats) % loopBeats) / loopBeats;
      const heard = !l.mute && (!anySolo || l.solo);
      g.strokeStyle = layerColor(l.hue, heard ? 0.78 : 0.45, heard ? 0.14 : 0.03);
      g.globalAlpha = heard ? 0.95 : 0.45;
      g.lineWidth = Math.max(1, ((TAU * rc) / BUCKETS) * 0.55);
      g.beginPath();
      for (let b = 0; b < BUCKETS; b++) {
        const amp = Math.min(1, (p[b * 2 + 1] - p[b * 2]) / 2) * (0.35 + 0.65 * Math.min(1, l.volume));
        const h = Math.max(0.6, amp * band * 0.45);
        const a = -Math.PI / 2 - (b / BUCKETS - pos) * TAU + spin.current;
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        g.moveTo(cs * (rc - h), sn * (rc - h));
        g.lineTo(cs * (rc + h), sn * (rc + h));
      }
      g.stroke();
    });
    g.globalAlpha = 1;

    // centre label turns with the record
    g.save();
    g.rotate(rot);
    g.beginPath();
    g.arc(0, 0, R * 0.3, 0, TAU);
    g.fillStyle = `oklch(0.62 0.13 ${hue})`;
    g.fill();
    g.beginPath();
    g.arc(0, 0, R * 0.3, 0, TAU);
    g.strokeStyle = `oklch(0.78 0.12 ${hue})`;
    g.lineWidth = 1.5 * dpr;
    g.stroke();
    g.fillStyle = "oklch(0.12 0.02 240)";
    g.font = `600 ${Math.round(R * 0.22)}px ${col.font}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(id, 0, R * 0.01);
    // cue mark on the label edge
    g.fillRect(-R * 0.012, -R * 0.29, R * 0.024, R * 0.08);
    g.restore();

    // spindle
    g.beginPath();
    g.arc(0, 0, R * 0.03, 0, TAU);
    g.fillStyle = col.ink;
    g.fill();

    // needle line at 12 o'clock
    g.beginPath();
    g.moveTo(0, -outer - R * 0.02);
    g.lineTo(0, -inner + R * 0.02);
    g.strokeStyle = col.ink;
    g.globalAlpha = 0.85;
    g.lineWidth = 1.5 * dpr;
    g.stroke();
    g.globalAlpha = 1;
    g.restore();
  });

  const angleAt = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  };
  const setFilter = (v: number) => updateDeck(id, { filter: Math.abs(v) < 0.03 ? 0 : clamp(v, -1, 1) });

  const onDown = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    touch.current = { a: angleAt(e), start: filter, acc: 0 };
  };
  const onMove = (e: PointerEvent) => {
    const t = touch.current;
    if (!t) return;
    const a = angleAt(e);
    let d = a - t.a;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    t.a = a;
    t.acc += d;
    spin.current += d;
    // one full turn sweeps the whole filter range
    setFilter(t.start + t.acc / TAU);
  };
  const onUp = () => {
    touch.current = null;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.01 : 0.05;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") setFilter(filter + step);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") setFilter(filter - step);
    else if (e.key === "Home" || e.key === "0") setFilter(0);
    else return;
    e.preventDefault();
    spin.current += e.key.includes("Right") || e.key.includes("Up") ? 0.2 : -0.2;
  };

  return (
    <canvas
      ref={canvas}
      role="slider"
      tabIndex={0}
      aria-label={`Deck ${id} platter: turn to sweep the filter`}
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={Math.round(filter * 100) / 100}
      aria-valuetext={filterFmt(filter)}
      title="Turn clockwise for high-pass, anticlockwise for low-pass. Double-click to open the filter."
      className="mx-auto aspect-square w-full max-w-[300px] cursor-grab touch-none rounded-full outline-offset-4 active:cursor-grabbing"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={() => setFilter(0)}
      onKeyDown={onKey}
    />
  );
}

/* ---------- the song on a deck: sections to jump to, loop, eject ---------- */

function useEngineTick() {
  return useSyncExternalStore(
    (cb) => engine.subscribe(cb),
    () => engine.playing,
    () => false,
  );
}

function DeckPlayer({ id, onLoad }: { id: DeckId; onLoad?: (deck: DeckId) => void }) {
  const set = useStudio((s) => s.project.decks[id].set);
  const hasLayers = useStudio((s) => s.project.decks[id].layers.length > 0);
  const bpm = useStudio((s) => s.project.bpm);
  const eject = useStudio((s) => s.ejectDeck);
  const notify = useStudio((s) => s.notify);
  useEngineTick();
  const [, redraw] = useState(0);
  const head = useRef<HTMLSpanElement>(null);
  const segs = useRef<(HTMLButtonElement | null)[]>([]);

  useFrame(() => {
    if (!set) return;
    const pos = engine.deckPosition(id) ?? 0;
    const cue = engine.deckCue(id);
    if (head.current) head.current.style.left = `${(pos / set.bars) * 100}%`;
    set.sections.forEach((sec, i) => {
      const el = segs.current[i];
      if (!el) return;
      const now = pos >= sec.start && pos < sec.start + sec.bars;
      const cued = cue !== null && cue >= sec.start && cue < sec.start + sec.bars;
      el.toggleAttribute("data-now", now && cue === null);
      el.toggleAttribute("data-cue", cued);
    });
  }, !!set);

  const btn =
    "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-panel-press hover:text-ink";
  if (!set) {
    return (
      <div className="mx-auto flex w-full max-w-[300px] items-center gap-2">
        <button type="button" onClick={() => onLoad?.(id)} className={`${btn} h-8 flex-1 justify-center border border-dashed border-line-soft`}>
          <Disc3 size={14} /> Load a song onto deck {id}
        </button>
      </div>
    );
  }
  const looping = engine.deckLooping(id);
  return (
    <div className="mx-auto flex w-full max-w-[300px] flex-col gap-1.5" aria-label={`Song on deck ${id}`} role="group">
      <div className="flex min-w-0 items-center gap-1">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-semibold text-ink" title={set.name}>
            {set.name}
          </div>
          <div className="num text-[10.5px] text-ink-3">
            {set.bpm} BPM{set.bpm !== bpm ? ` · plays at ${bpm}` : ""}
          </div>
        </div>
        <button
          type="button"
          aria-pressed={looping}
          title={looping ? "Looping this section. Click to carry on through the song." : "Loop the section the deck is in"}
          onClick={() => {
            engine.setDeckLoop(id, !looping);
            redraw((n) => n + 1);
          }}
          className={`${btn} ${looping ? "bg-signal-dim text-signal hover:bg-signal-dim hover:text-signal" : ""}`}
        >
          <Repeat size={13} /> Loop
        </button>
        <button type="button" title="Load another song onto this deck" aria-label={`Load a song onto deck ${id}`} onClick={() => onLoad?.(id)} className={btn}>
          <Disc3 size={14} />
        </button>
        <button
          type="button"
          title="Take the song off this deck"
          aria-label={`Eject deck ${id}`}
          disabled={!hasLayers}
          onClick={() => {
            const before = useStudio.getState().project;
            eject(id);
            notify(`Deck ${id} is empty.`, {
              label: "Undo",
              run: () => {
                useStudio.getState().loadProject(before);
                useStudio.setState({ toast: null });
              },
            });
          }}
          className={btn}
        >
          <Eject size={14} />
        </button>
      </div>
      <div className="relative flex h-7 gap-[2px]" role="group" aria-label="Sections: click to jump there on the next bar">
        {set.sections.map((sec, i) => {
          const color = TONE_COLOR[sectionTone(sec.kind)];
          return (
            <button
              key={`${sec.name}-${sec.start}`}
              ref={(el) => {
                segs.current[i] = el;
              }}
              type="button"
              title={`${sec.name} · ${sec.bars} bars. Click to jump here on the next bar.`}
              aria-label={`Jump to ${sec.name}`}
              onClick={() => engine.jumpDeck(id, sec.start)}
              style={{ flexGrow: sec.bars, flexBasis: 0, ["--tone" as string]: color }}
              className="group/sec relative min-w-0 cursor-pointer overflow-hidden rounded-[4px] bg-[color-mix(in_oklch,var(--tone)_18%,transparent)] px-1 text-left text-[10px] font-semibold leading-7 text-ink-3 transition-colors hover:bg-[color-mix(in_oklch,var(--tone)_32%,transparent)] hover:text-ink data-[now]:bg-[color-mix(in_oklch,var(--tone)_42%,transparent)] data-[now]:text-ink data-[cue]:animate-pulse data-[cue]:shadow-[inset_0_0_0_1.5px_var(--tone)] data-[cue]:text-ink"
            >
              <span className="block truncate">{sec.name}</span>
            </button>
          );
        })}
        <span ref={head} aria-hidden className="pointer-events-none absolute -bottom-0.5 -top-0.5 w-0.5 rounded-full bg-ink" style={{ left: 0 }} />
      </div>
    </div>
  );
}

/* ---------- layer pads: click to mute, Shift-click to solo ---------- */

function Pads({ id }: { id: DeckId }) {
  const layers = useStudio((s) => s.project.decks[id].layers);
  const openLibrary = useStudio((s) => s.openLibrary);
  const empty = Math.max(0, Math.min(MAX_LAYERS_PER_DECK, 8) - layers.length);
  const many = layers.length > 8;
  return (
    <div
      role="group"
      aria-label={`Deck ${id} layer pads`}
      data-many={many || undefined}
      className={`group/pads mx-auto grid w-full max-w-[300px] gap-1.5 ${many ? "grid-cols-4" : "grid-cols-2 @[17rem]:grid-cols-4"}`}
    >
      {layers.map((l) => (
        <Pad key={l.id} layer={l} deck={id} />
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <button
          key={`empty-${i}`}
          type="button"
          onClick={() => openLibrary(id)}
          aria-label={`Add a layer to deck ${id}`}
          title="Add a layer"
          className="grid h-11 cursor-pointer place-items-center rounded-lg border border-dashed border-line-soft text-ink-3 transition-colors hover:border-line hover:text-ink"
        >
          <Plus size={14} />
        </button>
      ))}
    </div>
  );
}

function Pad({ layer, deck }: { layer: Layer; deck: DeckId }) {
  const update = useStudio((s) => s.updateLayer);
  const select = useStudio((s) => s.select);
  const selected = useStudio((s) => s.selectedId === layer.id);
  const glow = useRef<HTMLSpanElement>(null);
  const pad = useRef<HTMLButtonElement>(null);
  const set = useStudio((s) => s.project.decks[deck].set);
  const on = !layer.mute;
  useFrame((t) => {
    if (!glow.current) return;
    // with a song on the deck, a part that rests in this section is dimmed
    let gate = 1;
    if (set?.clips[layer.id]) {
      const pos = engine.deckPosition(deck);
      gate = pos === null ? 1 : clipLevel({ bars: set.bars, clips: set.clips }, layer.id, pos);
    }
    if (pad.current) pad.current.style.opacity = gate > 0.05 ? "1" : "0.45";
    const lv = on ? levelAt(t, deck) * gate : 0;
    glow.current.style.opacity = String(Math.min(0.55, lv * 0.7));
  }, on || !!set);

  return (
    <button
      ref={pad}
      type="button"
      aria-pressed={on}
      aria-label={`${layer.name}: ${on ? "playing" : "muted"}${layer.solo ? ", solo" : ""}`}
      title="Click to mute or unmute · Shift-click to solo · double-click to edit"
      onClick={(e) => {
        if (e.shiftKey) update(layer.id, { solo: !layer.solo });
        else update(layer.id, { mute: !layer.mute });
      }}
      onDoubleClick={() => select(layer.id)}
      className={`relative flex h-11 min-w-0 cursor-pointer flex-col justify-end group-data-[many]/pads:h-9 overflow-hidden rounded-lg px-1.5 pb-1 text-left transition-[background-color,box-shadow,transform,opacity] duration-150 active:scale-[0.96] ${
        selected ? "shadow-[inset_0_0_0_1.5px_var(--ink)]" : "shadow-[inset_0_0_0_1px_var(--line-soft)]"
      }`}
      style={{ background: on ? layerColor(layer.hue, 0.42, 0.11) : "var(--panel-hi)" }}
    >
      <span ref={glow} aria-hidden className="pointer-events-none absolute inset-0 opacity-0" style={{ background: layerColor(layer.hue, 0.8, 0.16) }} />
      {layer.solo && <span className="absolute right-1 top-1 rounded-sm bg-ink px-1 text-[9px] font-bold leading-[13px] text-bg">S</span>}
      <span
        aria-hidden
        className="absolute left-1.5 top-1.5 h-1.5 w-1.5 rounded-full"
        style={{ background: on ? layerColor(layer.hue, 0.9, 0.16) : "var(--line)" }}
      />
      <span className={`relative truncate text-[11px] font-semibold leading-tight ${on ? "text-ink" : "text-ink-3"}`}>{layer.name}</span>
    </button>
  );
}

/* ---------- mixer: two channel strips with EQ, filter, fader and meter ---------- */

function Mixer() {
  return (
    <section
      aria-label="Mixer"
      className="order-last col-span-2 flex justify-center gap-2 self-stretch rounded-2xl border border-line-soft bg-panel/80 px-2 py-2.5 @[30rem]:order-2 @[30rem]:col-span-1"
    >
      <Channel id="A" />
      <MasterMeter />
      <Channel id="B" />
    </section>
  );
}

function Channel({ id }: { id: DeckId }) {
  const deck = useStudio((s) => s.project.decks[id]);
  const setEq = useStudio((s) => s.setEq);
  const updateDeck = useStudio((s) => s.updateDeck);
  const color = `oklch(0.8 0.14 ${DECK_HUE[id]})`;
  const knob = { min: -1, max: 1, defaultValue: 0, bipolar: true, size: 32, format: eqFmt, color };
  return (
    <div role="group" aria-label={`Channel ${id}`} className="flex flex-col items-center gap-1.5">
      <span className="text-[15px] font-semibold leading-none" style={{ color }}>
        {id}
      </span>
      <div className="flex flex-col items-center gap-0.5">
        <Knob label="High" value={deck.eq.high} onChange={(v) => setEq(id, "high", v)} {...knob} />
        <Knob label="Mid" value={deck.eq.mid} onChange={(v) => setEq(id, "mid", v)} {...knob} />
        <Knob label="Low" value={deck.eq.low} onChange={(v) => setEq(id, "low", v)} {...knob} />
        <Knob
          {...knob}
          label="Filter"
          value={deck.filter}
          color="var(--ink)"
          format={filterFmt}
          onChange={(v) => updateDeck(id, { filter: Math.abs(v) < 0.03 ? 0 : v })}
        />
      </div>
      <div className="flex items-stretch gap-1.5 pt-1">
        {id === "B" && <Meter id={id} />}
        <VFader
          label={`Channel ${id} fader`}
          value={deck.volume}
          onChange={(v) => updateDeck(id, { volume: v })}
          color={color}
        />
        {id === "A" && <Meter id={id} />}
      </div>
    </div>
  );
}

const SEGMENTS = 14;

function Meter({ id }: { id?: DeckId }) {
  const segs = useRef<(HTMLSpanElement | null)[]>([]);
  const peak = useRef(0);
  useFrame((t) => {
    const l = levelAt(t, id);
    peak.current = Math.max(l, peak.current * 0.9);
    segs.current.forEach((el, i) => {
      if (el) el.style.opacity = peak.current > (i + 0.5) / SEGMENTS ? "1" : "0.14";
    });
  });
  return (
    <div aria-hidden className="flex h-[132px] w-1.5 flex-col-reverse gap-[2px]" title={id ? `Channel ${id} level` : "Master level"}>
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            segs.current[i] = el;
          }}
          className="flex-1 rounded-[1px]"
          style={{
            opacity: 0.14,
            background: i >= SEGMENTS - 2 ? "var(--hot)" : i >= SEGMENTS - 5 ? "oklch(0.85 0.15 95)" : "oklch(0.78 0.16 150)",
          }}
        />
      ))}
    </div>
  );
}

function MasterMeter() {
  return (
    <div className="flex flex-col items-center justify-end gap-1 px-1 pb-0.5">
      <span className="text-[10px] font-semibold tracking-wide text-ink-3">MST</span>
      <div className="flex gap-[3px]">
        <Meter />
        <Meter />
      </div>
    </div>
  );
}

/** Vertical channel fader. Drag, scroll or use the arrow keys; double-click resets to 80%. */
function VFader({ value, onChange, label, color }: { value: number; onChange: (v: number) => void; label: string; color: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const fromY = (y: number) => {
    const r = track.current!.getBoundingClientRect();
    return clamp(1 - (y - r.top - 10) / (r.height - 20), 0, 1);
  };
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      onChange(clamp(value - Math.sign(e.deltaY) * 0.03, 0, 1));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [value, onChange]);

  const pct = value * 100;
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-valuetext={`${Math.round(pct)}%`}
      title={`${label} · ${Math.round(pct)}%`}
      className="relative h-[132px] w-9 cursor-ns-resize touch-none rounded-md outline-offset-2"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(true);
        onChange(fromY(e.clientY));
      }}
      onPointerMove={(e) => drag && onChange(fromY(e.clientY))}
      onPointerUp={() => setDrag(false)}
      onPointerCancel={() => setDrag(false)}
      onDoubleClick={() => onChange(0.8)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.01 : 0.05;
        if (e.key === "ArrowUp" || e.key === "ArrowRight") onChange(clamp(value + step, 0, 1));
        else if (e.key === "ArrowDown" || e.key === "ArrowLeft") onChange(clamp(value - step, 0, 1));
        else if (e.key === "Home") onChange(1);
        else if (e.key === "End") onChange(0);
        else return;
        e.preventDefault();
      }}
    >
      {/* scale ticks */}
      <div aria-hidden className="absolute inset-y-[10px] left-0 flex w-full flex-col justify-between">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={`h-px ${i % 4 === 0 ? "w-full bg-line" : "mx-auto w-5 bg-line-soft"}`} />
        ))}
      </div>
      <div aria-hidden className="absolute inset-y-[10px] left-1/2 w-1 -translate-x-1/2 rounded-full bg-bg-2" />
      <div
        aria-hidden
        className="absolute bottom-[10px] left-1/2 w-1 -translate-x-1/2 rounded-full"
        style={{ height: `calc((100% - 20px) * ${value})`, background: color }}
      />
      <div
        aria-hidden
        className="absolute left-1/2 h-5 w-8 -translate-x-1/2 translate-y-1/2 rounded-[5px] border border-line bg-[linear-gradient(oklch(0.9_0.004_240),oklch(0.72_0.006_240))] shadow-[0_2px_6px_oklch(0_0_0/0.5)]"
        style={{ bottom: `calc(10px + (100% - 20px) * ${value})` }}
      >
        <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-[oklch(0.3_0_0)]" />
      </div>
    </div>
  );
}
