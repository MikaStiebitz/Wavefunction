"use client";

import { ChevronLeft, ChevronRight, Dices, Eraser } from "lucide-react";
import { useRef } from "react";
import { engine } from "@/lib/audio/engine";
import type { DesignerConfig } from "@/lib/designer";
import { useFrame } from "@/lib/hooks";
import { layerColor, type DeckId, type Layer } from "@/lib/project";
import { useStudio } from "@/store/studio";

/** FL-style quick edits on a whole pattern. */
type RackTool = { label: string; title: string; run: (d: DesignerConfig) => DesignerConfig };

const fill =
  (n: number): RackTool["run"] =>
  (d) => ({ ...d, steps: d.steps.map((v, i) => (i % n === 0 ? (v ?? 0) : null)) });
const rotate = <T,>(a: T[], by: number) => a.map((_, i) => a[(i - by + a.length) % a.length]);
const shift =
  (by: number): RackTool["run"] =>
  (d) => ({ ...d, steps: rotate(d.steps, by), vel: rotate(d.vel, by), len: rotate(d.len, by) });

const TOOLS: RackTool[] = [
  { label: "Fill 2", title: "A hit on every 2nd step", run: fill(2) },
  { label: "Fill 4", title: "A hit on every 4th step", run: fill(4) },
  { label: "Fill 8", title: "A hit on every 8th step", run: fill(8) },
];

export function ChannelRack() {
  const decks = useStudio((s) => s.project.decks);
  const selectedId = useStudio((s) => s.selectedId);
  const select = useStudio((s) => s.select);
  const setDesigner = useStudio((s) => s.setDesigner);
  const rows = (["A", "B"] as DeckId[]).flatMap((deck) => decks[deck].layers.map((layer) => ({ deck, layer })));
  const picked = rows.find((r) => r.layer.id === selectedId && r.layer.designer)?.layer ?? null;

  const apply = (run: RackTool["run"]) => {
    if (picked?.designer) setDesigner(picked.id, run(picked.designer));
  };
  const random = () =>
    apply((d) => {
      const drum = ["kick", "snare", "clap", "hat", "tom", "rim", "cymbal", "perc"].includes(d.instrument);
      const keep = d.steps.filter((v) => v !== null) as number[];
      const pool = drum ? [0] : keep.length ? keep : [0, 3, 7, 12];
      const density = d.instrument === "hat" ? 0.6 : d.instrument === "kick" ? 0.3 : 0.35;
      return { ...d, steps: d.steps.map((_, i) => (Math.random() < density || (i === 0 && d.instrument === "kick") ? pool[Math.floor(Math.random() * pool.length)] : null)) };
    });

  const btn =
    "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[12px] font-medium text-ink-2 transition-colors hover:bg-panel-press hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex h-full flex-col">
      <div role="toolbar" aria-label="Pattern tools" className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line-soft px-3 pb-2">
        <span className="mr-1 min-w-0 max-w-[40%] truncate text-[12px] text-ink-3">
          {picked ? (
            <>
              Editing <span className="font-semibold text-ink">{picked.name}</span>
            </>
          ) : (
            "Pick a row to use the tools"
          )}
        </span>
        {TOOLS.map((t) => (
          <button key={t.label} type="button" title={t.title} disabled={!picked} onClick={() => apply(t.run)} className={btn}>
            {t.label}
          </button>
        ))}
        <button type="button" title="Shift the pattern one step earlier" aria-label="Shift left" disabled={!picked} onClick={() => apply(shift(-1))} className={btn}>
          <ChevronLeft size={14} />
        </button>
        <button type="button" title="Shift the pattern one step later" aria-label="Shift right" disabled={!picked} onClick={() => apply(shift(1))} className={btn}>
          <ChevronRight size={14} />
        </button>
        <button type="button" title="Roll a random pattern" disabled={!picked} onClick={random} className={btn}>
          <Dices size={14} /> Random
        </button>
        <button
          type="button"
          title="Remove every hit"
          disabled={!picked}
          onClick={() => apply((d) => ({ ...d, steps: d.steps.map(() => null) }))}
          className={btn}
        >
          <Eraser size={14} /> Clear
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2 scroll-thin">
        {rows.length === 0 && <p className="py-8 text-center text-[13px] text-ink-3">Both decks are empty. Add a layer to start programming.</p>}
        <div className="flex min-w-[520px] flex-col gap-1">
          {rows.map(({ deck, layer }) => (
            <RackRow
              key={layer.id}
              deck={deck}
              layer={layer}
              picked={layer.id === selectedId}
              onPick={() => select(layer.id)}
              onSteps={(d) => setDesigner(layer.id, d)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function RackRow({
  deck,
  layer,
  picked,
  onPick,
  onSteps,
}: {
  deck: DeckId;
  layer: Layer;
  picked: boolean;
  onPick: () => void;
  onSteps: (d: DesignerConfig) => void;
}) {
  const update = useStudio((s) => s.updateLayer);
  const d = layer.designer;
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const last = useRef(-1);
  const paint = useRef<boolean | null>(null);

  // light the step under the playhead
  useFrame(() => {
    if (!d) return;
    const step = engine.playing ? Math.floor(engine.beat() * (d.rate / 4)) % 16 : -1;
    if (step === last.current) return;
    cells.current[last.current]?.removeAttribute("data-now");
    if (step >= 0) cells.current[step]?.setAttribute("data-now", "");
    last.current = step;
  }, !!d);

  const setStep = (i: number, on: boolean) => {
    // read the newest pattern: a fast paint stroke can outrun React's re-render
    const { decks } = useStudio.getState().project;
    const cur = decks[deck].layers.find((l) => l.id === layer.id)?.designer;
    if (!cur || (cur.steps[i] !== null) === on) return;
    const steps = [...cur.steps];
    steps[i] = on ? 0 : null;
    onSteps({ ...cur, steps });
  };

  const color = layerColor(layer.hue);
  return (
    <div
      className={`grid grid-cols-[150px_auto_1fr] items-center gap-2 rounded-lg py-0.5 pl-1 pr-1 transition-colors ${picked ? "bg-panel-hi" : ""}`}
      onPointerUp={() => (paint.current = null)}
      onPointerLeave={() => (paint.current = null)}
    >
      <button
        type="button"
        onClick={onPick}
        title="Select this layer (opens it in the editor below)"
        className={`flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-panel-press ${
          picked ? "shadow-[inset_0_0_0_1px_var(--signal)]" : ""
        }`}
      >
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">{layer.name}</span>
        <span className="text-[10px] font-semibold text-ink-3">{deck}</span>
      </button>
      <button
        type="button"
        aria-pressed={!layer.mute}
        aria-label={`${layer.name} ${layer.mute ? "muted" : "on"}`}
        title={layer.mute ? "Unmute" : "Mute"}
        onClick={() => update(layer.id, { mute: !layer.mute })}
        className="grid h-8 w-6 cursor-pointer place-items-center"
      >
        <span className={`h-3 w-3 rounded-full border transition-colors ${layer.mute ? "border-line bg-transparent" : "border-transparent bg-[oklch(0.78_0.16_150)]"}`} />
      </button>
      {d ? (
        <div role="group" aria-label={`${layer.name} steps`} className="grid grid-cols-16 gap-[3px]">
          {d.steps.map((v, i) => {
            const on = v !== null;
            const block = Math.floor(i / 4) % 2 === 0;
            return (
              <button
                key={i}
                ref={(el) => {
                  cells.current[i] = el;
                }}
                type="button"
                aria-pressed={on}
                aria-label={`Step ${i + 1}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  paint.current = !on;
                  setStep(i, !on);
                }}
                onPointerEnter={() => paint.current !== null && setStep(i, paint.current)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setStep(i, !on);
                  }
                }}
                className={`h-8 min-w-0 cursor-pointer rounded-[5px] transition-[background-color,box-shadow] duration-100 data-[now]:shadow-[inset_0_0_0_2px_var(--ink)] ${
                  on ? "" : block ? "bg-[oklch(0.21_0.01_240)] hover:bg-[oklch(0.26_0.012_240)]" : "bg-[oklch(0.17_0.008_240)] hover:bg-[oklch(0.23_0.01_240)]"
                }`}
                style={on ? { background: layerColor(layer.hue, 0.5 + 0.3 * (d.vel[i] ?? 1), 0.15) } : undefined}
              />
            );
          })}
        </div>
      ) : (
        <p className="min-w-0 truncate text-[12px] text-ink-3">Written as a formula, so it has no steps. Edit it in the Formula tab.</p>
      )}
    </div>
  );
}
