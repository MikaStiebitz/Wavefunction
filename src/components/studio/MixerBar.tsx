"use client";

import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { useRef } from "react";
import { gsap } from "@/lib/gsap";
import { useStudio } from "@/store/studio";
import { Knob } from "../ui/Knob";
import { Fader } from "../ui/primitives";

/** Crossfader, auto-transitions and master level. */
export function MixerBar() {
  const x = useStudio((s) => s.project.crossfader);
  const bpm = useStudio((s) => s.project.bpm);
  const master = useStudio((s) => s.project.master);
  const drums = useStudio((s) => s.project.drums ?? 1);
  const setDrums = useStudio((s) => s.setDrums);
  const setX = useStudio((s) => s.setCrossfader);
  const setMaster = useStudio((s) => s.setMaster);
  const tween = useRef<gsap.core.Tween | null>(null);

  /** Glide the crossfader over four bars, like a DJ transition. */
  const glide = (to: number, bars = 4) => {
    tween.current?.kill();
    const proxy = { v: useStudio.getState().project.crossfader };
    tween.current = gsap.to(proxy, {
      v: to,
      duration: (bars * 4 * 60) / bpm,
      ease: "sine.inOut",
      onUpdate: () => setX(proxy.v),
    });
  };
  const manual = (v: number) => {
    tween.current?.kill();
    setX(v);
  };

  const glideBtn =
    "flex h-9 cursor-pointer items-center gap-1 px-3 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-panel-press hover:text-ink";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl border border-line-soft bg-panel px-4 py-2.5">
      <div role="group" aria-label="Crossfade transitions" className="flex overflow-hidden rounded-xl border border-line-soft bg-bg-2 divide-x divide-line-soft">
        <button type="button" onClick={() => glide(0)} title="Glide to deck A over 4 bars" className={glideBtn}>
          <ChevronsLeft size={15} /> A
        </button>
        <button type="button" onClick={() => glide(0.5, 2)} title="Glide to the middle over 2 bars: both decks play" className={glideBtn}>
          Both
        </button>
        <button type="button" onClick={() => glide(1)} title="Glide to deck B over 4 bars" className={glideBtn}>
          B <ChevronsRight size={15} />
        </button>
      </div>
      <div className="flex min-w-[200px] flex-1 items-center gap-3 max-sm:order-first max-sm:basis-full">
        <span className={`text-[13px] font-semibold transition-colors ${x < 0.5 ? "text-ink" : "text-ink-3"}`}>A</span>
        <div className="relative flex-1" onDoubleClick={() => glide(0.5, 1)}>
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-4 w-px -translate-y-1/2 bg-line" />
          <Fader
            xl
            label="Crossfader"
            value={x}
            onChange={manual}
            valueText={x < 0.48 ? `Deck A ${Math.round((1 - x) * 100)}%` : x > 0.52 ? `Deck B ${Math.round(x * 100)}%` : "Both decks"}
          />
        </div>
        <span className={`text-[13px] font-semibold transition-colors ${x > 0.5 ? "text-ink" : "text-ink-3"}`}>B</span>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <Knob
          label="Drums"
          value={drums}
          min={0}
          max={1.5}
          defaultValue={1}
          size={38}
          onChange={setDrums}
          format={(v) => (v < 0.02 ? "off" : `${Math.round(v * 100)}%`)}
        />
        <Knob label="Master" value={master} min={0} max={1} defaultValue={0.85} size={38} onChange={setMaster} format={(v) => `${Math.round(v * 100)}%`} />
      </div>
    </div>
  );
}
