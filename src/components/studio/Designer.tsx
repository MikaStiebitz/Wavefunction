"use client";

import { Eraser, Shuffle } from "lucide-react";
import { useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import {
  DESIGNER_DEFAULTS,
  DRUM_CHARACTERS,
  freshConfig,
  INSTRUMENTS,
  isMelodic,
  normalizeDesigner,
  noteName,
  noteSpan,
  randomize,
  WAVES,
  withCharacter,
  type DesignerConfig,
  type Rate,
  type Wave,
} from "@/lib/designer";
import { useFrame } from "@/lib/hooks";
import { layerColor, type Layer } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { Knob } from "../ui/Knob";
import { Button, Segmented, ToggleChip } from "../ui/primitives";
import { HumButton, RecordSampleButton, UploadButton } from "./SoundSources";

const ms = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function DesignerPanel({ layer }: { layer: Layer }) {
  const setDesigner = useStudio((s) => s.setDesigner);
  const updateLayer = useStudio((s) => s.updateLayer);
  const c = normalizeDesigner(layer.designer!);
  const set = (patch: Partial<DesignerConfig>) => setDesigner(layer.id, { ...c, ...patch });
  const melodic = isMelodic(c.instrument);
  const sampler = c.instrument === "sampler";
  const color = layerColor(layer.hue);
  const d = DESIGNER_DEFAULTS[c.instrument];

  return (
    <div className="flex flex-col gap-5">
      <div role="radiogroup" aria-label="Instrument" className="flex flex-col gap-2">
        {(["Drums", "Tonal"] as const).map((group) => (
          <div key={group} className="flex flex-wrap items-center gap-1.5">
            <span className="w-12 shrink-0 text-[11px] font-medium text-ink-3">{group}</span>
            {INSTRUMENTS.filter((i) => i.group === group).map((i) => {
              const on = c.instrument === i.id;
              return (
                <button
                  key={i.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    if (on) return;
                    const next = freshConfig(i.id);
                    // keep the user's sample choice when switching to the sampler
                    if (i.id === "sampler") next.sample = c.sample;
                    setDesigner(layer.id, next);
                  }}
                  className={`h-8 cursor-pointer rounded-full px-3 text-[13px] font-medium transition-colors duration-150 ${
                    on ? "text-bg" : "border border-line-soft bg-bg-2 text-ink-2 hover:text-ink"
                  }`}
                  style={on ? { background: color } : undefined}
                >
                  {i.label}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {!melodic && (
        <div role="radiogroup" aria-label="Drum character" className="flex flex-wrap items-center gap-1.5">
          <span className="w-12 shrink-0 text-[11px] font-medium text-ink-3">Feel</span>
          {DRUM_CHARACTERS.map((ch) => {
            const on = c.character === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                role="radio"
                aria-checked={on}
                title={ch.hint}
                onClick={() => {
                  setDesigner(layer.id, withCharacter(c, ch.id));
                  updateLayer(layer.id, ch.finish);
                }}
                className={`h-7 cursor-pointer rounded-full px-2.5 text-[12.5px] font-medium transition-colors duration-150 ${
                  on ? "bg-ink text-bg" : "border border-line-soft text-ink-2 hover:bg-panel-hi hover:text-ink"
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>
      )}

      {sampler && <SamplerSource config={c} onChange={set} />}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {!sampler && (
          <Segmented<Wave>
            label="Waveform"
            size="sm"
            value={c.wave}
            options={WAVES.map((w) => ({ value: w.id, label: w.label }))}
            onChange={(wave) => set({ wave })}
          />
        )}
        <Segmented<Rate>
          label="Step length"
          size="sm"
          value={c.rate}
          options={[
            { value: 16, label: "1/16", title: "16 steps = 1 bar" },
            { value: 8, label: "1/8", title: "16 steps = 2 bars" },
            { value: 4, label: "1/4", title: "16 steps = 4 bars" },
          ]}
          onChange={(rate) => set({ rate })}
        />
        <div className="flex items-center rounded-lg border border-line-soft bg-bg-2" role="group" aria-label="Root note">
          <button type="button" aria-label="Root note down" className="h-7 w-7 cursor-pointer text-ink-3 hover:text-ink" onClick={() => set({ root: Math.max(24, c.root - 1) })}>
            −
          </button>
          <span className="num w-10 text-center text-[12px] text-ink" aria-live="polite">
            {noteName(c.root)}
          </span>
          <button type="button" aria-label="Root note up" className="h-7 w-7 cursor-pointer text-ink-3 hover:text-ink" onClick={() => set({ root: Math.min(84, c.root + 1) })}>
            +
          </button>
        </div>
        <Button size="sm" tone="solid" onClick={() => setDesigner(layer.id, randomize(c))} title="New pattern and slightly different sound">
          <Shuffle size={14} /> Surprise me
        </Button>
        {melodic && <HumButton config={c} onNotes={(next) => setDesigner(layer.id, next)} />}
        <Button
          size="sm"
          onClick={() => set({ steps: c.steps.map(() => null), len: c.len.map(() => 0) })}
          title="Remove every note"
          aria-label="Clear pattern"
        >
          <Eraser size={14} />
        </Button>
      </div>

      {melodic ? <PianoRoll config={c} color={color} onChange={set} /> : <DrumGrid config={c} color={color} onChange={set} />}
      <VelocityLane config={c} color={color} onChange={(vel) => set({ vel })} />

      <div className="flex flex-wrap gap-x-1 gap-y-3">
        {!sampler && c.wave !== "noise" && (
          <>
            <Knob label="Pitch drop" value={c.drop} min={0} max={8} defaultValue={d.drop} onChange={(drop) => set({ drop })} format={(v) => `×${(1 + v).toFixed(1)}`} color={color} />
            <Knob label="Sweep" value={c.dropSpeed} min={4} max={90} curve="exp" defaultValue={d.dropSpeed} onChange={(dropSpeed) => set({ dropSpeed })} format={(v) => v.toFixed(0)} color={color} />
          </>
        )}
        <Knob label="Attack" value={c.attack} min={0} max={0.6} defaultValue={d.attack} onChange={(attack) => set({ attack })} format={ms} color={color} />
        <Knob label="Decay" value={c.decay} min={0.1} max={60} curve="exp" defaultValue={d.decay} onChange={(decay) => set({ decay })} format={(v) => (v < 10 ? v.toFixed(1) : v.toFixed(0))} color={color} />
        {!sampler && c.wave !== "noise" && (
          <Knob label="Noise" value={c.noise} min={0} max={1} defaultValue={d.noise} onChange={(noise) => set({ noise })} format={pct} color={color} />
        )}
        {!sampler && c.wave === "fm" && (
          <>
            <Knob label="FM depth" value={c.fm} min={0} max={10} defaultValue={d.fm || 2} onChange={(fm) => set({ fm })} format={(v) => v.toFixed(1)} color={color} />
            <Knob label="FM ratio" value={c.ratio} min={0.5} max={4} step={0.01} defaultValue={d.ratio} onChange={(ratio) => set({ ratio })} format={(v) => v.toFixed(2)} color={color} />
          </>
        )}
        <Knob label="Swing" value={c.swing} min={0} max={0.5} defaultValue={0} onChange={(swing) => set({ swing })} format={(v) => pct(v * 2)} color={color} />
        <Knob label="Drive" value={c.drive} min={0} max={1} defaultValue={d.drive} onChange={(drive) => set({ drive })} format={pct} color={color} />
        <Knob label="Duck" value={c.duck} min={0} max={1} defaultValue={d.duck} onChange={(duck) => set({ duck })} format={pct} color={color} />
        <Knob label="Level" value={c.level} min={0} max={1} defaultValue={d.level} onChange={(level) => set({ level })} format={pct} color={color} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sampler source picker                                               */
/* ------------------------------------------------------------------ */

function SamplerSource({ config, onChange }: { config: DesignerConfig; onChange: (p: Partial<DesignerConfig>) => void }) {
  const samples = useStudio((s) => s.project.samples ?? []);
  const current = samples.find((x) => x.slot === config.sample);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line-soft bg-bg-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[12px] text-ink-3">
          Sample
          <select
            value={current ? config.sample : ""}
            onChange={(e) => onChange({ sample: Number(e.target.value), start: 0 })}
            className="h-8 max-w-[220px] cursor-pointer rounded-lg border border-line-soft bg-panel px-2 text-[13px] text-ink"
          >
            {!current && <option value="">{samples.length ? "Pick a sample" : "No samples yet"}</option>}
            {samples.map((s) => (
              <option key={s.id} value={s.slot}>
                s{s.slot} · {s.name} ({s.duration.toFixed(1)} s)
              </option>
            ))}
          </select>
        </label>
        <UploadButton onAdded={(refs) => onChange({ sample: refs[0].slot, start: 0 })} />
        <RecordSampleButton onAdded={(ref) => onChange({ sample: ref.slot, start: 0 })} />
        <ToggleChip on={config.reverse} onClick={() => onChange({ reverse: !config.reverse })} label="Play backwards" activeClass="bg-signal-dim text-signal border border-transparent">
          Reverse
        </ToggleChip>
      </div>
      {current && (
        <div className="flex items-center gap-3">
          <Knob
            label="Start"
            value={Math.min(config.start, current.duration)}
            min={0}
            max={Math.max(0.01, current.duration - 0.01)}
            defaultValue={0}
            onChange={(start) => onChange({ start })}
            format={ms}
            size={40}
          />
          <p className="text-[12.5px] leading-relaxed text-ink-3">
            Row 0 of the grid plays the sample at its own pitch; higher rows pitch it up. In the formula it is{" "}
            <span className="num text-ink-2">smp({config.sample}, t)</span>.
          </p>
        </div>
      )}
      {!samples.length && (
        <p className="text-[12.5px] text-ink-3">Upload a sound or record one with your microphone. You can also drop audio files onto a deck.</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Playhead                                                            */
/* ------------------------------------------------------------------ */

function usePlayhead(rate: Rate) {
  const cols = useRef<(HTMLElement | null)[]>([]);
  const last = useRef(-1);
  useFrame(() => {
    const idx = engine.playing ? Math.floor((engine.beat() * rate) / 4) % 16 : -1;
    if (idx === last.current) return;
    if (last.current >= 0) cols.current[last.current]?.removeAttribute("data-now");
    if (idx >= 0) cols.current[idx]?.setAttribute("data-now", "");
    last.current = idx;
  });
  return cols;
}

/** Column index under a pointer for a row of 16 equal columns. */
function colAt(el: HTMLElement, clientX: number) {
  const r = el.getBoundingClientRect();
  return Math.max(0, Math.min(15, Math.floor(((clientX - r.left) / r.width) * 16)));
}

/* ------------------------------------------------------------------ */
/* Drum grid: click toggles, drag paints                               */
/* ------------------------------------------------------------------ */

function DrumGrid({ config, color, onChange }: { config: DesignerConfig; color: string; onChange: (p: Partial<DesignerConfig>) => void }) {
  const cols = usePlayhead(config.rate);
  const grid = useRef<HTMLDivElement>(null);
  const paint = useRef<{ on: boolean; steps: (number | null)[]; vel: number[] } | null>(null);

  const applyAt = (i: number) => {
    const p = paint.current;
    if (!p) return;
    const want = p.on ? 0 : null;
    if (p.steps[i] === want) return;
    p.steps[i] = want;
    if (p.on) p.vel[i] = p.vel[i] || 1;
    onChange({ steps: [...p.steps], vel: [...p.vel] });
  };

  return (
    <div
      ref={grid}
      role="group"
      aria-label="Step grid: 16 steps. Click to toggle, drag to paint."
      className="grid touch-none select-none grid-cols-16 gap-[3px] [grid-template-columns:repeat(16,minmax(0,1fr))]"
      onPointerDown={(e) => {
        if (e.button !== 0 || !grid.current) return;
        const i = colAt(grid.current, e.clientX);
        grid.current.setPointerCapture(e.pointerId);
        paint.current = { on: config.steps[i] === null, steps: [...config.steps], vel: [...config.vel] };
        applyAt(i);
      }}
      onPointerMove={(e) => paint.current && grid.current && applyAt(colAt(grid.current, e.clientX))}
      onPointerUp={() => (paint.current = null)}
      onPointerCancel={() => (paint.current = null)}
    >
      {config.steps.map((s, i) => {
        const on = s !== null;
        return (
          <button
            key={i}
            ref={(el) => {
              cols.current[i] = el;
            }}
            type="button"
            aria-pressed={on}
            aria-label={`Step ${i + 1}`}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              const steps = [...config.steps];
              steps[i] = on ? null : 0;
              onChange({ steps });
            }}
            className={`relative h-14 cursor-pointer overflow-hidden rounded-[5px] transition-colors duration-100 data-[now]:shadow-[0_0_0_1.5px_var(--ink)] ${
              i % 4 === 0 ? "bg-panel-press" : "bg-panel-hi"
            } ${i % 4 === 3 && i < 15 ? "mr-1.5" : ""}`}
          >
            {on && (
              <span
                className="absolute inset-x-0 bottom-0 rounded-[5px]"
                style={{ height: `${Math.round(30 + config.vel[i] * 70)}%`, background: color, boxShadow: `0 0 14px ${color}` }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Piano roll: drag to draw a note and set its length, drag a note to  */
/* move it, drag its right edge to resize, click it to delete.         */
/* ------------------------------------------------------------------ */

const ROWS = Array.from({ length: 13 }, (_, i) => 12 - i);

type RollDrag =
  | { kind: "create"; col: number; row: number; base: DesignerConfig }
  | { kind: "resize"; col: number; base: DesignerConfig }
  | { kind: "move"; col: number; row: number; grabCol: number; grabRow: number; moved: boolean; base: DesignerConfig };

function PianoRoll({ config, color, onChange }: { config: DesignerConfig; color: string; onChange: (p: Partial<DesignerConfig>) => void }) {
  const cols = usePlayhead(config.rate);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<RollDrag | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const cellAt = (clientX: number, clientY: number) => {
    const r = grid.current!.getBoundingClientRect();
    const col = Math.max(0, Math.min(15, Math.floor(((clientX - r.left) / r.width) * 16)));
    const rowIdx = Math.max(0, Math.min(12, Math.floor(((clientY - r.top) / r.height) * 13)));
    return { col, row: ROWS[rowIdx], fx: ((clientX - r.left) / r.width) * 16 - col };
  };

  /** Which note (by start column) covers a column, if any. */
  const noteAt = (c: DesignerConfig, col: number) => {
    for (let k = 0; k < 16; k++) {
      const s = col - k;
      if (s < 0) break;
      if (c.steps[s] !== null) return k < spanOf(c, s) ? s : -1;
    }
    return -1;
  };
  const spanOf = (c: DesignerConfig, s: number) => (c.len[s] > 0 ? noteSpan(c, s) : 1);

  /** Write a note, trimming whatever it overlaps. */
  const place = (base: DesignerConfig, start: number, pitch: number, length: number) => {
    const steps = [...base.steps];
    const len = [...base.len];
    const vel = [...base.vel];
    // the previous note may run into this one
    for (let s = start - 1; s >= 0; s--) {
      if (steps[s] !== null) {
        if (s + (len[s] || 1) > start) len[s] = start - s;
        break;
      }
    }
    const end = Math.min(16, start + length);
    for (let k = start; k < end; k++) {
      steps[k] = null;
      len[k] = 0;
    }
    steps[start] = pitch;
    len[start] = end - start;
    vel[start] = vel[start] || 1;
    return { steps, len, vel };
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !grid.current) return;
    grid.current.setPointerCapture(e.pointerId);
    const { col, row, fx } = cellAt(e.clientX, e.clientY);
    const base = normalizeDesigner({ ...config, steps: [...config.steps], len: [...config.len], vel: [...config.vel] });
    const start = noteAt(base, col);
    if (start >= 0) {
      const end = start + spanOf(base, start) - 1;
      if (col === end && fx > 0.55) {
        drag.current = { kind: "resize", col: start, base };
      } else {
        drag.current = { kind: "move", col: start, row: base.steps[start] as number, grabCol: col, grabRow: row, moved: false, base };
      }
      return;
    }
    drag.current = { kind: "create", col, row, base };
    onChange(place(base, col, row, 1));
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!grid.current) return;
    const { col, row } = cellAt(e.clientX, e.clientY);
    if (!d) {
      const s = noteAt(config, col);
      setHover(s >= 0 ? `${s}` : null);
      return;
    }
    if (d.kind === "create" || d.kind === "resize") {
      const length = Math.max(1, col - d.col + 1);
      const pitch = d.kind === "create" ? d.row : (d.base.steps[d.col] as number);
      onChange(place(d.base, d.col, pitch, length));
    } else {
      const dc = col - d.grabCol;
      const dr = row - d.grabRow;
      if (!dc && !dr && !d.moved) return;
      d.moved = true;
      const length = spanOf(d.base, d.col);
      const without = { ...d.base, steps: [...d.base.steps], len: [...d.base.len] };
      without.steps[d.col] = null;
      without.len[d.col] = 0;
      const start = Math.max(0, Math.min(16 - 1, d.col + dc));
      const pitch = Math.max(0, Math.min(12, d.row + dr));
      const next = place(without, start, pitch, length);
      next.vel[start] = d.base.vel[d.col];
      onChange(next);
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "move" && !d.moved) {
      // a click on a note removes it
      const steps = [...d.base.steps];
      const len = [...d.base.len];
      steps[d.col] = null;
      len[d.col] = 0;
      onChange({ steps, len });
    }
  };

  const notes = config.steps
    .map((p, i) => (p === null ? null : { start: i, pitch: p, span: spanOf(config, i), vel: config.vel[i] }))
    .filter((n): n is { start: number; pitch: number; span: number; vel: number } => n !== null);

  return (
    <div className="flex gap-2 select-none">
      <div className="flex flex-col" aria-hidden>
        {ROWS.map((r) => (
          <span key={r} className="num flex h-[22px] w-9 items-center justify-end pr-1 text-[10px] text-ink-3">
            {r % 12 === 0 || r === 7 || r === 3 ? noteName(config.root + r) : ""}
          </span>
        ))}
      </div>
      <div
        ref={grid}
        role="group"
        aria-label="Piano roll: 16 steps by 13 notes. Drag to draw a note, drag a note to move it, drag its end to resize, click it to delete."
        className="relative grid flex-1 cursor-crosshair touch-none [grid-template-columns:repeat(16,minmax(0,1fr))]"
        style={{ gridTemplateRows: "repeat(13, 22px)" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => setHover(null)}
      >
        {ROWS.map((r, ri) =>
          Array.from({ length: 16 }, (_, i) => {
            const black = [1, 3, 6, 8, 10].includes((((config.root + r) % 12) + 12) % 12);
            return (
              <span
                key={`${r}-${i}`}
                ref={
                  ri === 0
                    ? (el) => {
                        cols.current[i] = el;
                      }
                    : undefined
                }
                aria-hidden
                className={`border-b border-r border-bg ${black ? "bg-[oklch(0.15_0.008_240)]" : i % 4 === 0 ? "bg-panel-press" : "bg-panel-hi"} ${
                  ri === 0 ? "data-[now]:shadow-[inset_0_2px_0_var(--ink)]" : ""
                }`}
              />
            );
          }),
        )}
        {notes.map((n) => {
          const row = 12 - n.pitch;
          return (
            <span
              key={n.start}
              aria-hidden
              className={`pointer-events-none absolute rounded-[4px] ${hover === `${n.start}` ? "ring-1 ring-ink" : ""}`}
              style={{
                left: `calc(${(n.start / 16) * 100}% + 1px)`,
                width: `calc(${(n.span / 16) * 100}% - 3px)`,
                top: row * 22 + 2,
                height: 18,
                background: color,
                opacity: 0.45 + n.vel * 0.55,
                boxShadow: `0 0 12px ${color}`,
              }}
            >
              <span className="absolute inset-y-1 right-1 w-[3px] rounded-full bg-bg/50" />
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Velocity lane: drag across to draw loudness per step                */
/* ------------------------------------------------------------------ */

function VelocityLane({ config, color, onChange }: { config: DesignerConfig; color: string; onChange: (vel: number[]) => void }) {
  const lane = useRef<HTMLDivElement>(null);
  const work = useRef<number[] | null>(null);
  const melodic = isMelodic(config.instrument);

  const setAt = (clientX: number, clientY: number) => {
    const el = lane.current;
    const w = work.current;
    if (!el || !w) return;
    const r = el.getBoundingClientRect();
    const i = colAt(el, clientX);
    if (config.steps[i] === null) return;
    const v = Math.round(Math.max(0.1, Math.min(1, 1 - (clientY - r.top) / r.height)) * 100) / 100;
    if (w[i] === v) return;
    w[i] = v;
    onChange([...w]);
  };

  return (
    <div className="flex items-center gap-2">
      <span className={`text-[10px] text-ink-3 ${melodic ? "w-9 text-right" : "sr-only"}`}>Vel</span>
      <div
        ref={lane}
        role="group"
        aria-label="Velocity: drag up and down over the bars to make hits louder or softer"
        title="Velocity: drag to make hits louder or softer"
        className="grid h-7 flex-1 cursor-ns-resize touch-none select-none items-end gap-[3px] border-b border-line-soft [grid-template-columns:repeat(16,minmax(0,1fr))]"
        onPointerDown={(e) => {
          if (e.button !== 0 || !lane.current) return;
          lane.current.setPointerCapture(e.pointerId);
          work.current = [...config.vel];
          setAt(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => work.current && setAt(e.clientX, e.clientY)}
        onPointerUp={() => (work.current = null)}
        onPointerCancel={() => (work.current = null)}
      >
        {config.vel.map((v, i) => {
          const on = config.steps[i] !== null;
          return (
            <span
              key={i}
              aria-hidden
              className={`mx-auto w-1/3 min-w-[3px] rounded-t-[2px] ${!melodic && i % 4 === 3 && i < 15 ? "-translate-x-[3px]" : ""}`}
              style={{
                height: on ? `${Math.round(v * 100)}%` : "3px",
                background: on ? color : "var(--line-soft)",
                opacity: on ? 0.85 : 1,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
