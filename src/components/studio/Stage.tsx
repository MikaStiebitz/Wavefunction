"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { DeckId } from "@/lib/project";
import { Segmented } from "../ui/primitives";
import { ChannelRack } from "./ChannelRack";
import { Console } from "./Console";

// three.js only loads when someone opens the 3D view
const Visualizer3D = dynamic(() => import("./Visualizer3D").then((m) => m.Visualizer3D), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-[13px] text-ink-3">Loading 3D view…</div>,
});

export type StageView = "console" | "rack" | "3d";
const VIEW_KEY = "wavefunction:stage-view";
const VIEWS: StageView[] = ["console", "rack", "3d"];

const TITLES: Record<StageView, [string, string]> = {
  console: ["DJ console", "load a song on each deck, then mix them"],
  rack: ["Channel rack", "click steps to program every pattern at once"],
  "3d": ["Formula space", "each trace is one layer"],
};

/** The big centre panel: DJ console (default), channel rack or the 3D view. */
export function Stage({ onLoad }: { onLoad: (deck: DeckId) => void }) {
  const [view, setView] = useState<StageView>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as StageView | null;
      return v && VIEWS.includes(v) ? v : "console";
    } catch {
      return "console";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* storage blocked */
    }
  }, [view]);

  const [title, hint] = TITLES[view];
  return (
    <div className="viz-stage relative flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-2xl border border-line-soft bg-[radial-gradient(120%_90%_at_50%_10%,oklch(0.17_0.02_240),oklch(0.09_0_0)_70%)] md:min-h-[400px] xl:min-h-0">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1 pt-2.5">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          <span className="hidden truncate text-[12px] text-ink-3 sm:inline">{hint}</span>
        </div>
        <Segmented<StageView>
          size="sm"
          label="Centre view"
          value={view}
          onChange={setView}
          options={[
            { value: "console", label: "Console", title: "DJ console with platters, knobs and faders" },
            { value: "rack", label: "Rack", title: "Channel rack: a step sequencer for every layer" },
            { value: "3d", label: "3D", title: "3D formula space" },
          ]}
        />
      </div>
      <div className="relative min-h-0 flex-1">
        {view === "console" && <Console onLoad={onLoad} />}
        {view === "rack" && <ChannelRack />}
        {view === "3d" && (
          <>
            <Visualizer3D />
            <p className="pointer-events-none absolute bottom-3 left-4 text-[12px] text-ink-3">
              Drag to orbit · scroll to zoom · click a trace to edit it
            </p>
          </>
        )}
      </div>
    </div>
  );
}
