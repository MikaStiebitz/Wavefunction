"use client";

import { RotateCcw, Sigma, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { gsap } from "@/lib/gsap";
import { PRESETS, type Preset } from "@/lib/presets";
import { useStudio } from "@/store/studio";
import { Button } from "../ui/primitives";

function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const handler = () => onClose();
    d.addEventListener("close", handler);
    return () => d.removeEventListener("close", handler);
  }, [onClose]);
  return ref;
}

const GROUPS: Preset["group"][] = ["Drums", "Bass & Lead", "Atmosphere", "Math lab"];

export function LibraryDialog() {
  const deck = useStudio((s) => s.libraryFor);
  const open = useStudio((s) => s.openLibrary);
  const add = useStudio((s) => s.addPreset);
  const ref = useDialog(deck !== null, () => open(null));

  return (
    <dialog
      ref={ref}
      aria-labelledby="lib-title"
      className="m-auto max-h-[86dvh] w-[min(760px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-line bg-panel p-0 text-ink"
      onClick={(e) => e.target === ref.current && open(null)}
    >
      <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
        <div>
          <h2 id="lib-title" className="text-[17px] font-semibold">
            Add a layer to deck {deck}
          </h2>
          <p className="text-[13px] text-ink-3">Every sound is a formula. Start from one of these and make it yours.</p>
        </div>
        <Button size="sm" onClick={() => open(null)} aria-label="Close">
          <X size={17} />
        </Button>
      </div>
      <div className="scroll-thin max-h-[calc(86dvh-80px)] overflow-y-auto px-5 py-4">
        {GROUPS.map((g) => (
          <section key={g} className="mb-5 last:mb-1">
            <h3 className="mb-2 text-[12px] font-semibold text-ink-3">{g}</h3>
            <ul className="grid gap-1 sm:grid-cols-2">
              {PRESETS.filter((p) => p.group === g).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => deck && add(deck, p.id)}
                    className="flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-panel-hi focus-visible:bg-panel-hi"
                  >
                    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-bg-2 text-ink-3">
                      {p.designer ? <SlidersHorizontal size={14} /> : <Sigma size={14} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-medium text-ink">{p.name}</span>
                      <span className="block text-[12.5px] text-ink-3">{p.blurb}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="text-[12.5px] text-ink-3">
          <SlidersHorizontal size={12} className="mr-1 inline" /> opens in the Sound Designer ·{" "}
          <Sigma size={12} className="mx-1 inline" /> is hand-written math
        </p>
      </div>
    </dialog>
  );
}

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useDialog(open, onClose);
  const reset = useStudio((s) => s.resetDemo);
  const notify = useStudio((s) => s.notify);
  return (
    <dialog
      ref={ref}
      aria-labelledby="help-title"
      className="m-auto w-[min(620px,calc(100vw-24px))] rounded-2xl border border-line bg-panel p-0 text-ink"
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
        <h2 id="help-title" className="text-[17px] font-semibold">
          How Wavefunction works
        </h2>
        <Button size="sm" onClick={onClose} aria-label="Close">
          <X size={17} />
        </Button>
      </div>
      <div className="space-y-4 px-5 py-4 text-[14px] leading-relaxed text-ink-2">
        <p>
          Each layer is a function <em>y</em>(<em>t</em>) that is computed for every sample of its loop. Loops are 1, 2 or 4
          bars long and all start on the same downbeat, so everything stays in time.
        </p>
        <p>
          The <span className="text-ink">Sound Designer</span> writes the formula for you from a step grid and knobs. Switch
          to <span className="text-ink">Formula</span> to read it, tweak a number, or write your own from scratch.
        </p>
        <ul className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Space</kbd>
            <span>Play / stop</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Drag</kbd>
            <span>Turn knobs up and down. Hold Shift for fine steps, double-click to reset</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">3D view</kbd>
            <span>Drag to orbit, scroll to zoom, click a trace to edit that layer</span>
          </li>
          <li className="contents">
            <kbd className="num rounded border border-line bg-bg-2 px-1.5 text-ink">Crossfader</kbd>
            <span>Double-click to return to the middle. The arrow buttons glide over 4 bars</span>
          </li>
        </ul>
        <p className="text-[13px] text-ink-3">Your set is saved in this browser automatically. Share copies a link that contains the whole set.</p>
      </div>
      <div className="flex justify-between border-t border-line-soft px-5 py-3">
        <Button
          size="sm"
          tone="danger"
          onClick={() => {
            if (window.confirm("Replace your current set with the demo set? This can't be undone.")) {
              reset();
              notify("Demo set loaded.");
              onClose();
            }
          }}
        >
          <RotateCcw size={14} /> Load demo set
        </Button>
        <Button size="sm" tone="solid" onClick={onClose}>
          Got it
        </Button>
      </div>
    </dialog>
  );
}

export function Toast() {
  const toast = useStudio((s) => s.toast);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toast || !el.current) return;
    const tl = gsap.timeline();
    tl.fromTo(el.current, { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: "expo.out" });
    tl.to(el.current, { y: 8, opacity: 0, duration: 0.25, ease: "power2.in" }, "+=3");
    return () => {
      tl.kill();
    };
  }, [toast]);
  return (
    <div
      ref={el}
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-full border border-line bg-panel-hi px-4 py-2 text-[13.5px] text-ink opacity-0 shadow-[0_10px_30px_oklch(0_0_0/0.5)]"
    >
      {toast?.text}
    </div>
  );
}
