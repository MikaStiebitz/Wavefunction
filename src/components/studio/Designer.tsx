"use client";

import { Shuffle } from "lucide-react";
import { useRef } from "react";
import { engine } from "@/lib/audio/engine";
import {
  DESIGNER_DEFAULTS,
  INSTRUMENTS,
  isMelodic,
  noteName,
  randomize,
  WAVES,
  type DesignerConfig,
  type Rate,
  type Wave,
} from "@/lib/designer";
import { useFrame } from "@/lib/hooks";
import { layerColor, type Layer } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { Knob } from "../ui/Knob";
import { Button, Segmented } from "../ui/primitives";

const ms = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);

export function DesignerPanel({ layer }: { layer: Layer }) {
  const setDesigner = useStudio((s) => s.setDesigner);
  const c = layer.designer!;
  const set = (patch: Partial<DesignerConfig>) => setDesigner(layer.id, { ...c, ...patch });
  const melodic = isMelodic(c.instrument);
  const color = layerColor(layer.hue);

  return (
    <div className="flex flex-col gap-5">
      <div role="radiogroup" aria-label="Instrument" className="flex flex-wrap gap-1.5">
        {INSTRUMENTS.map((i) => {
          const on = c.instrument === i.id;
          return (
            <button
              key={i.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => !on && setDesigner(layer.id, { ...DESIGNER_DEFAULTS[i.id], steps: [...DESIGNER_DEFAULTS[i.id].steps] })}
              className={`h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-medium transition-colors duration-150 ${
                on ? "text-bg" : "border border-line-soft bg-bg-2 text-ink-2 hover:text-ink"
              }`}
              style={on ? { background: color } : undefined}
            >
              {i.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Segmented<Wave>
          label="Waveform"
          size="sm"
          value={c.wave}
          options={WAVES.map((w) => ({ value: w.id, label: w.label }))}
          onChange={(wave) => set({ wave })}
        />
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
      </div>

      <StepGrid config={c} color={color} onChange={(steps) => set({ steps })} melodic={melodic} />

      <div className="flex flex-wrap gap-x-1 gap-y-3">
        {c.wave !== "noise" && (
          <>
            <Knob label="Pitch drop" value={c.drop} min={0} max={8} defaultValue={DESIGNER_DEFAULTS[c.instrument].drop} onChange={(drop) => set({ drop })} format={(v) => `×${(1 + v).toFixed(1)}`} color={color} />
            <Knob label="Sweep" value={c.dropSpeed} min={4} max={90} curve="exp" defaultValue={DESIGNER_DEFAULTS[c.instrument].dropSpeed} onChange={(dropSpeed) => set({ dropSpeed })} format={(v) => v.toFixed(0)} color={color} />
          </>
        )}
        <Knob label="Attack" value={c.attack} min={0} max={0.6} defaultValue={DESIGNER_DEFAULTS[c.instrument].attack} onChange={(attack) => set({ attack })} format={ms} color={color} />
        <Knob label="Decay" value={c.decay} min={0.3} max={60} curve="exp" defaultValue={DESIGNER_DEFAULTS[c.instrument].decay} onChange={(decay) => set({ decay })} format={(v) => (v < 10 ? v.toFixed(1) : v.toFixed(0))} color={color} />
        {c.wave !== "noise" && (
          <Knob label="Noise" value={c.noise} min={0} max={1} defaultValue={DESIGNER_DEFAULTS[c.instrument].noise} onChange={(noise) => set({ noise })} format={(v) => `${Math.round(v * 100)}%`} color={color} />
        )}
        {c.wave === "fm" && (
          <>
            <Knob label="FM depth" value={c.fm} min={0} max={10} defaultValue={DESIGNER_DEFAULTS[c.instrument].fm || 2} onChange={(fm) => set({ fm })} format={(v) => v.toFixed(1)} color={color} />
            <Knob label="FM ratio" value={c.ratio} min={0.5} max={4} step={0.01} defaultValue={DESIGNER_DEFAULTS[c.instrument].ratio} onChange={(ratio) => set({ ratio })} format={(v) => v.toFixed(2)} color={color} />
          </>
        )}
        <Knob label="Drive" value={c.drive} min={0} max={1} defaultValue={DESIGNER_DEFAULTS[c.instrument].drive} onChange={(drive) => set({ drive })} format={(v) => `${Math.round(v * 100)}%`} color={color} />
        <Knob label="Duck" value={c.duck} min={0} max={1} defaultValue={DESIGNER_DEFAULTS[c.instrument].duck} onChange={(duck) => set({ duck })} format={(v) => `${Math.round(v * 100)}%`} color={color} />
        <Knob label="Level" value={c.level} min={0} max={1} defaultValue={DESIGNER_DEFAULTS[c.instrument].level} onChange={(level) => set({ level })} format={(v) => `${Math.round(v * 100)}%`} color={color} />
      </div>
    </div>
  );
}

function StepGrid({
  config,
  color,
  melodic,
  onChange,
}: {
  config: DesignerConfig;
  color: string;
  melodic: boolean;
  onChange: (steps: (number | null)[]) => void;
}) {
  const cols = useRef<(HTMLDivElement | null)[]>([]);
  const paint = useRef<{ value: number | null; working: (number | null)[] } | null>(null);
  const steps = config.steps;
  const lastCol = useRef(-1);

  useFrame(() => {
    const idx = engine.playing ? Math.floor((engine.beat() * config.rate) / 4) % 16 : -1;
    if (idx === lastCol.current) return;
    if (lastCol.current >= 0) cols.current[lastCol.current]?.removeAttribute("data-now");
    if (idx >= 0) cols.current[idx]?.setAttribute("data-now", "");
    lastCol.current = idx;
  });

  const rows = melodic ? Array.from({ length: 13 }, (_, i) => 12 - i) : [0];

  const apply = (i: number, value: number | null) => {
    const p = paint.current;
    if (!p || p.working[i] === value) return;
    p.working[i] = value;
    onChange([...p.working]);
  };

  const down = (i: number, r: number) => {
    const turningOff = steps[i] === r;
    const working = [...steps];
    working[i] = turningOff ? null : r;
    paint.current = { value: turningOff ? null : r, working };
    onChange([...working]);
  };

  return (
    <div
      className="select-none"
      onPointerUp={() => (paint.current = null)}
      onPointerLeave={() => (paint.current = null)}
      role="group"
      aria-label={melodic ? "Note grid: 16 steps by 13 notes" : "Step grid: 16 steps"}
    >
      <div className="flex gap-2">
        {melodic && (
          <div className="flex flex-col gap-[3px] pt-0" aria-hidden>
            {rows.map((r) => (
              <span key={r} className="num flex h-[17px] w-9 items-center justify-end pr-1 text-[9.5px] text-ink-3">
                {r % 12 === 0 || r === 7 || r === 3 ? noteName(config.root + r) : ""}
              </span>
            ))}
          </div>
        )}
        <div className="grid flex-1 grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((g) => (
            <div key={g} className="grid grid-cols-4 gap-[3px]">
              {[0, 1, 2, 3].map((k) => {
                const i = g * 4 + k;
                return (
                  <div
                    key={i}
                    ref={(el) => {
                      cols.current[i] = el;
                    }}
                    className="group/col flex flex-col gap-[3px] rounded-[5px] data-[now]:shadow-[0_0_0_1px_var(--ink)]"
                  >
                    {rows.map((r) => {
                      const on = steps[i] === r;
                      const black = [1, 3, 6, 8, 10].includes((((config.root + r) % 12) + 12) % 12);
                      return (
                        <button
                          key={r}
                          type="button"
                          aria-pressed={on}
                          aria-label={`Step ${i + 1}${melodic ? `, ${noteName(config.root + r)}` : ""}`}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            (e.target as Element).releasePointerCapture?.(e.pointerId);
                            down(i, r);
                          }}
                          onPointerEnter={() => paint.current && apply(i, paint.current.value === null ? null : r)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              down(i, r);
                              paint.current = null;
                            }
                          }}
                          className={`w-full cursor-pointer rounded-[4px] transition-[background-color,box-shadow] duration-100 ${
                            melodic ? "h-[17px]" : "h-11"
                          } ${on ? "" : black ? "bg-[oklch(0.17_0.008_240)] hover:bg-panel-press" : k === 0 && !melodic ? "bg-panel-press hover:bg-line" : "bg-panel-hi hover:bg-panel-press"}`}
                          style={on ? { background: color, boxShadow: `0 0 12px ${color}` } : undefined}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
