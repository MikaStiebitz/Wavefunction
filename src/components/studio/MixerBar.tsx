"use client";

import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { useRef } from "react";
import { gsap } from "@/lib/gsap";
import { useStudio } from "@/store/studio";
import { Knob } from "../ui/Knob";
import { Button, Fader } from "../ui/primitives";

/** Crossfader, auto-transitions and master level. */
export function MixerBar() {
  const x = useStudio((s) => s.project.crossfader);
  const bpm = useStudio((s) => s.project.bpm);
  const master = useStudio((s) => s.project.master);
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

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line-soft bg-panel px-4 py-2.5">
      <Button size="sm" onClick={() => glide(0)} title="Glide to deck A over 4 bars">
        <ChevronsLeft size={15} /> A
      </Button>
      <div className="flex min-w-[200px] flex-1 items-center gap-3 max-sm:order-first max-sm:basis-full">
        <span className="text-[13px] font-semibold text-ink-2">A</span>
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
        <span className="text-[13px] font-semibold text-ink-2">B</span>
      </div>
      <Button size="sm" onClick={() => glide(1)} title="Glide to deck B over 4 bars">
        B <ChevronsRight size={15} />
      </Button>
      <div className="ml-auto flex items-center">
        <Knob label="Master" value={master} min={0} max={1} defaultValue={0.85} size={38} onChange={setMaster} format={(v) => `${Math.round(v * 100)}%`} />
      </div>
    </div>
  );
}
