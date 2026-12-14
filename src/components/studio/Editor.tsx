"use client";

import { Copy, Sigma, SlidersHorizontal, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { DESIGNER_DEFAULTS } from "@/lib/designer";
import { gsap, useGSAP } from "@/lib/gsap";
import { compile } from "@/lib/math/parser";
import { layerColor, type Layer } from "@/lib/project";
import { PRESETS } from "@/lib/presets";
import { layerDeck, selectLayer, useStudio, type EditorTab } from "@/store/studio";
import { ECHO_TIMES, toneCutoff } from "@/lib/audio/shape";
import { Knob } from "../ui/Knob";
import { Button, Segmented, Tex } from "../ui/primitives";
import { DesignerPanel } from "./Designer";
import { FormulaPanel } from "./FormulaPanel";
import { WaveGraph, type GraphZoom } from "./WaveGraph";

export function Editor() {
  const project = useStudio((s) => s.project);
  const selectedId = useStudio((s) => s.selectedId);
  const layer = selectLayer(project, selectedId);

  if (!layer) return <EmptyEditor />;
  return <LayerEditor key={layer.id} layer={layer} bpm={project.bpm} deck={layerDeck(project, layer.id)!} />;
}

function EmptyEditor() {
  const project = useStudio((s) => s.project);
  const select = useStudio((s) => s.select);
  const first = project.decks.A.layers[0] ?? project.decks.B.layers[0];
  return (
    <section aria-label="Layer editor" className="grid place-items-center rounded-2xl border border-line-soft bg-panel px-6 py-16 text-center">
      <div className="max-w-md">
        <h2 className="text-lg font-semibold text-ink">Pick a layer to see its math</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
          Every sound here is a function of time. Select a layer on either deck, or click its trace in the 3D view, to shape
          it with knobs or rewrite the formula by hand.
        </p>
        {first && (
          <Button tone="primary" className="mt-5" onClick={() => select(first.id)}>
            Open {first.name}
          </Button>
        )}
      </div>
    </section>
  );
}

function LayerEditor({ layer, bpm, deck }: { layer: Layer; bpm: number; deck: "A" | "B" }) {
  const tab = useStudio((s) => s.editorTab);
  const setTab = useStudio((s) => s.setEditorTab);
  const update = useStudio((s) => s.updateLayer);
  const remove = useStudio((s) => s.removeLayer);
  const duplicate = useStudio((s) => s.duplicateLayer);
  const setDesigner = useStudio((s) => s.setDesigner);
  const [zoom, setZoom] = useState<GraphZoom>("loop");
  const color = layerColor(layer.hue);
  const activeTab: EditorTab = layer.designer ? tab : "formula";
  const root = useRef<HTMLElement>(null);

  useGSAP(() => {
    gsap.from(".editor-body", { opacity: 0, y: 8, duration: 0.35, ease: "power3.out" });
  }, { scope: root });

  const convertToDesigner = () => {
    const guess = PRESETS.find((p) => p.designer && layer.name.toLowerCase().includes(p.designer.instrument));
    setDesigner(layer.id, guess?.designer ?? { ...DESIGNER_DEFAULTS.lead, steps: [...DESIGNER_DEFAULTS.lead.steps] });
    setTab("designer");
  };

  return (
    <section ref={root} aria-label={`Editor: ${layer.name}`} className="rounded-2xl border border-line-soft bg-panel">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft px-4 py-3">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
        <input
          aria-label="Layer name"
          value={layer.name}
          maxLength={40}
          onChange={(e) => update(layer.id, { name: e.target.value })}
          className="min-w-0 max-w-[16rem] flex-1 rounded-md bg-transparent px-1 text-[17px] font-semibold text-ink outline-none hover:bg-panel-hi focus:bg-panel-hi"
        />
        <span className="text-[12px] font-medium text-ink-3">Deck {deck}</span>

        <div role="tablist" aria-label="Editing mode" className="ml-auto flex rounded-lg border border-line-soft bg-bg-2 p-0.5">
          {([
            { id: "designer", label: "Sound Designer", icon: SlidersHorizontal },
            { id: "formula", label: "Formula", icon: Sigma },
          ] as const).map((t) => {
            const on = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => (t.id === "designer" && !layer.designer ? convertToDesigner() : setTab(t.id))}
                className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors ${
                  on ? "bg-panel-press text-ink shadow-[inset_0_0_0_1px_var(--line)]" : "text-ink-3 hover:text-ink"
                }`}
              >
                <t.icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        <Segmented<1 | 2 | 4>
          label="Loop length"
          size="sm"
          value={layer.bars}
          options={[
            { value: 1, label: "1 bar" },
            { value: 2, label: "2" },
            { value: 4, label: "4" },
          ]}
          onChange={(bars) => (layer.designer ? null : update(layer.id, { bars }))}
        />
        <div className="flex">
          <Button size="sm" onClick={() => duplicate(layer.id)} aria-label="Duplicate layer" title="Duplicate layer">
            <Copy size={15} />
          </Button>
          <Button size="sm" tone="danger" onClick={() => remove(layer.id)} aria-label="Delete layer" title="Delete layer">
            <Trash2 size={15} />
          </Button>
        </div>
      </header>

      <div className="editor-body grid gap-6 p-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-8 lg:p-5">
        <div className="min-w-0">
          {activeTab === "designer" && layer.designer ? <DesignerPanel layer={layer} /> : <FormulaPanel layer={layer} />}
          <LayerFinish layer={layer} color={color} />
          {layer.designer && activeTab === "designer" && (
            <p className="mt-4 text-[12.5px] text-ink-3">
              Bars follow the step length when the Sound Designer is on. Loop length is {layer.bars}{" "}
              {layer.bars === 1 ? "bar" : "bars"}.
            </p>
          )}
        </div>
        <Preview layer={layer} bpm={bpm} zoom={zoom} setZoom={setZoom} color={color} />
      </div>
    </section>
  );
}

function Preview({
  layer,
  bpm,
  zoom,
  setZoom,
  color,
}: {
  layer: Layer;
  bpm: number;
  zoom: GraphZoom;
  setZoom: (z: GraphZoom) => void;
  color: string;
}) {
  const result = compile(layer.formula);
  const [lastGood, setLastGood] = useState(result.ok ? result.latex : "");
  if (result.ok && result.latex !== lastGood) setLastGood(result.latex);
  const tex = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!tex.current) return;
      gsap.fromTo(tex.current, { opacity: 0.55, filter: "blur(2px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.3, overwrite: true, clearProps: "filter" });
    },
    { dependencies: [lastGood] },
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-medium text-ink-3">The function, plotted<span className="max-sm:hidden"> over its loop</span></h3>
        <Segmented<GraphZoom>
          label="Graph zoom"
          size="sm"
          value={zoom}
          options={[
            { value: "loop", label: "Loop" },
            { value: "beat", label: "Beat" },
            { value: "cycle", label: "30 ms", title: "Zoom in until you see the waveform" },
          ]}
          onChange={setZoom}
        />
      </div>
      <div className="h-[230px] rounded-xl border border-line-soft bg-bg-2">
        <WaveGraph layerId={layer.id} color={color} bars={layer.bars} bpm={bpm} zoom={zoom} />
      </div>
      <div
        className={`scroll-thin tex-glow overflow-x-auto rounded-xl border border-line-soft bg-bg-2 px-4 py-4 transition-opacity ${
          result.ok ? "" : "opacity-50"
        }`}
        aria-label="Formula as math"
      >
        <div ref={tex}>
          <Tex latex={lastGood || "y = 0"} className="min-w-max text-[15px]" />
        </div>
      </div>
      {layer.designer && (
        <p className="text-[12.5px] leading-relaxed text-ink-3">
          This is the math your knobs just wrote. <span className="text-ink-2">u</span> is the time since the last hit,{" "}
          <span className="text-ink-2">h</span> counts steps since that hit, and the last line is the sound.
        </p>
      )}
    </div>
  );
}

const ECHO_LABELS = ["1/16", "1/8", "3/16", "1/4", "3/8", "1/2"];

const hz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)}k` : `${Math.round(f)}`);

/** Pitch and finishing that work on any layer, formula or designer. */
function LayerFinish({ layer, color }: { layer: Layer; color: string }) {
  const update = useStudio((s) => s.updateLayer);
  const tune = layer.tune ?? 0;
  const semis = Math.round(tune);
  const cents = Math.round((tune - semis) * 100);
  const setTune = (st: number, ct: number) => update(layer.id, { tune: Math.max(-24, Math.min(24, st + ct / 100)) });
  const changed = tune !== 0 || [layer.tone, layer.punch, layer.echo, layer.space].some((v) => (v ?? 0) !== 0);
  const echoIdx = Math.max(0, ECHO_TIMES.indexOf((layer.echoTime ?? 3) as (typeof ECHO_TIMES)[number]));
  return (
    <div className="mt-5 rounded-xl border border-line-soft bg-bg-2 p-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[12px] font-medium text-ink-3">Pitch, tone &amp; space</h3>
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" onClick={() => setTune(Math.max(-24, semis - 12), cents)} title="One octave down" disabled={semis <= -24}>
            −8va
          </Button>
          <Button size="sm" onClick={() => setTune(Math.min(24, semis + 12), cents)} title="One octave up" disabled={semis >= 24}>
            +8va
          </Button>
          {changed && (
            <Button size="sm" onClick={() => update(layer.id, { tune: 0, tone: 0, punch: 0, echo: 0, space: 0 })} title="Back to the sound as written">
              Reset
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-1 gap-y-3">
        <Knob
          label="Transpose"
          value={semis}
          min={-24}
          max={24}
          step={1}
          bipolar
          defaultValue={0}
          onChange={(v) => setTune(Math.round(v), cents)}
          format={(v) => (v === 0 ? "0 st" : `${v > 0 ? "+" : ""}${Math.round(v)} st`)}
          color={color}
        />
        <Knob
          label="Fine"
          value={cents}
          min={-50}
          max={50}
          step={1}
          bipolar
          defaultValue={0}
          onChange={(v) => setTune(semis, Math.round(v))}
          format={(v) => `${v > 0 ? "+" : ""}${Math.round(v)} ct`}
          color={color}
        />
        <Knob
          label="Tone"
          value={layer.tone ?? 0}
          min={-1}
          max={1}
          bipolar
          defaultValue={0}
          onChange={(v) => update(layer.id, { tone: Math.abs(v) < 0.02 ? 0 : v })}
          format={(v) => (Math.abs(v) < 0.02 ? "open" : v < 0 ? `dark ${hz(toneCutoff(v))}` : `thin ${hz(toneCutoff(v))}`)}
          color={color}
        />
        <Knob
          label="Punch"
          value={layer.punch ?? 0}
          min={-1}
          max={1}
          bipolar
          defaultValue={0}
          onChange={(v) => update(layer.id, { punch: Math.abs(v) < 0.02 ? 0 : v })}
          format={(v) => (Math.abs(v) < 0.02 ? "as is" : v < 0 ? `soft ${Math.round(-v * 100)}` : `hard ${Math.round(v * 100)}`)}
          color={color}
        />
        <Knob
          label="Echo"
          value={layer.echo ?? 0}
          min={0}
          max={1}
          defaultValue={0}
          onChange={(v) => update(layer.id, { echo: v < 0.02 ? 0 : v })}
          format={(v) => (v < 0.02 ? "off" : `${Math.round(v * 100)}%`)}
          color={color}
        />
        <Knob
          label="Echo time"
          value={echoIdx}
          min={0}
          max={ECHO_TIMES.length - 1}
          step={1}
          defaultValue={2}
          onChange={(v) => update(layer.id, { echoTime: ECHO_TIMES[Math.round(v)] })}
          format={(v) => ECHO_LABELS[Math.round(v)]}
          color={color}
        />
        <Knob
          label="Space"
          value={layer.space ?? 0}
          min={0}
          max={1}
          defaultValue={0}
          onChange={(v) => update(layer.id, { space: v < 0.02 ? 0 : v })}
          format={(v) => (v < 0.02 ? "dry" : v < 0.35 ? `room ${Math.round(v * 100)}` : v < 0.7 ? `hall ${Math.round(v * 100)}` : `huge ${Math.round(v * 100)}`)}
          color={color}
        />
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-ink-3">
        Transpose plays the same math faster or slower inside each hit, like a sampler: rhythm stays put, tails get shorter as
        you go up. Tone darkens or thins the sound, Punch softens or sharpens every hit. Echo repeats it in time with the
        tempo (3/16 is the classic dub-techno echo), Space puts it in a room. Both wrap round the loop, and the lows stay dry.
      </p>
    </div>
  );
}
