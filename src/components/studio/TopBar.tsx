"use client";

import { CircleHelp, Circle, Disc3, Download, Gamepad2, Link2, Play, Save, Square } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { gsap } from "@/lib/gsap";
import { useFrame, useTransport } from "@/lib/hooks";
import { encodeProject, useStudio } from "@/store/studio";
import { Button, Segmented } from "../ui/primitives";
import { Logo } from "../Logo";

export function TopBar({ onHelp, onSongs, onSave }: { onHelp: () => void; onSongs: () => void; onSave: () => void }) {
  const transport = useTransport();
  const playing = (transport & 1) === 1;
  const recording = (transport & 2) === 2;
  const notify = useStudio((s) => s.notify);
  const mode = useStudio((s) => s.project.mode ?? "loop");
  const setMode = useStudio((s) => s.setMode);
  const [exporting, setExporting] = useState(false);

  const share = async () => {
    const url = `${location.origin}/studio#s=${encodeProject(useStudio.getState().project)}`;
    try {
      await navigator.clipboard.writeText(url);
      const hasSamples = (useStudio.getState().project.samples?.length ?? 0) > 0;
      notify(hasSamples ? "Link copied. Your recorded and uploaded samples stay in this browser and aren't in the link." : "Link copied. Anyone who opens it hears this exact set.");
    } catch {
      window.prompt("Copy this link", url);
    }
  };

  const exportWav = async () => {
    setExporting(true);
    try {
      const p = useStudio.getState().project;
      await engine.exportWav(p);
      notify(p.mode === "song" && p.song ? `Exported the whole song (${p.song.bars} bars) as WAV.` : "Exported 8 bars as WAV.");
    } catch {
      notify("Export failed. Press play once, then try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <header className="sticky top-0 z-[var(--z-sticky)] flex min-h-14 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line-soft bg-bg/90 px-3 py-2 backdrop-blur-md sm:h-14 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0">
      <Link href="/" className="flex items-center gap-2 rounded-md pr-1" aria-label="Wavefunction home">
        <Logo className="h-7 w-7" />
        <span className="hidden text-[15px] font-semibold tracking-[-0.01em] md:inline">Wavefunction</span>
      </Link>

      <div className="mx-1 hidden h-6 w-px bg-line-soft sm:block" />

      <button
        type="button"
        onClick={() => engine.toggle()}
        aria-label={playing ? "Stop (Space)" : "Play (Space)"}
        title={playing ? "Stop (Space)" : "Play (Space)"}
        className={`grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full transition-[background-color,transform] duration-150 active:scale-95 ${
          playing ? "bg-panel-press text-ink" : "bg-signal-fill text-white hover:bg-signal-fill-hi"
        }`}
      >
        {playing ? <Square size={15} fill="currentColor" /> : <Play size={17} fill="currentColor" className="translate-x-px" />}
      </button>

      <BpmControl />
      <Position />
      <Segmented<"loop" | "song">
        label="Play mode"
        size="sm"
        value={mode}
        options={[
          { value: "loop", label: "Loop", title: "Every unmuted layer loops forever" },
          { value: "song", label: "Song", title: "Layers play where the arrangement has clips" },
        ]}
        onChange={(m) => setMode(m)}
      />
      <Button size="sm" onClick={onSongs} title="Browse complete songs you can play and remix">
        <Disc3 size={15} />
        <span className="hidden xl:inline">Songs</span>
      </Button>
      <Link
        href="/sfx"
        aria-label="SFX Lab: sound effects for games and apps"
        title="Make one-shot sound effects for games and apps"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-panel-hi hover:text-ink"
      >
        <Gamepad2 size={15} />
        <span className="hidden xl:inline">SFX</span>
      </Link>

      <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
        <MasterMeter />
        <Button
          tone={recording ? "danger" : "ghost"}
          size="sm"
          aria-pressed={recording}
          onClick={() => (recording ? engine.stopRecording() : engine.startRecording())}
          title={recording ? "Stop recording and download" : "Record what you play"}
          className={recording ? "!bg-hot-dim !text-hot" : ""}
        >
          <Circle size={12} fill="currentColor" className={recording ? "animate-pulse text-hot" : "text-hot"} />
          <span className="hidden xl:inline">{recording ? "Stop rec" : "Record"}</span>
        </Button>
        <Button size="sm" onClick={onSave} title="Save this set in your browser (your songs)">
          <Save size={15} />
          <span className="hidden xl:inline">Save</span>
        </Button>
        <Button size="sm" onClick={exportWav} disabled={exporting} title={mode === "song" ? "Export the whole song as WAV" : "Export 8 bars of the current mix as WAV"}>
          <Download size={15} />
          <span className="hidden xl:inline">{exporting ? "Rendering…" : "WAV"}</span>
        </Button>
        <Button size="sm" onClick={share} title="Copy a link to this set">
          <Link2 size={15} />
          <span className="hidden xl:inline">Share</span>
        </Button>
        <Button size="sm" onClick={onHelp} aria-label="Help and shortcuts" title="Help and shortcuts">
          <CircleHelp size={16} />
        </Button>
      </div>
    </header>
  );
}

function BpmControl() {
  const bpm = useStudio((s) => s.project.bpm);
  const setBpm = useStudio((s) => s.setBpm);
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ y: number; bpm: number; moved: boolean } | null>(null);

  return (
    <div className="flex items-center rounded-lg border border-line-soft bg-bg-2">
      <button
        type="button"
        aria-label="Slower"
        className="grid h-9 w-7 cursor-pointer place-items-center text-ink-3 hover:text-ink"
        onClick={() => setBpm(bpm - 1)}
      >
        −
      </button>
      {editing ? (
        <input
          autoFocus
          type="number"
          aria-label="Tempo in BPM"
          defaultValue={bpm}
          min={60}
          max={200}
          className="num h-9 w-14 bg-transparent text-center text-[15px] outline-none"
          onBlur={(e) => {
            const v = parseFloat(e.target.value);
            if (v) setBpm(v);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          title="Drag up/down or click to type"
          aria-label={`Tempo ${bpm} BPM. Drag or click to change`}
          className="flex h-9 w-14 cursor-ns-resize touch-none flex-col items-center justify-center leading-none"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, bpm, moved: false };
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const dy = drag.current.y - e.clientY;
            if (Math.abs(dy) > 2) drag.current.moved = true;
            if (drag.current.moved) setBpm(drag.current.bpm + Math.round(dy / 4));
          }}
          onPointerUp={() => {
            if (drag.current && !drag.current.moved) setEditing(true);
            drag.current = null;
          }}
        >
          <span className="num text-[15px] text-ink">{bpm}</span>
          <span className="text-[9.5px] font-semibold tracking-wide text-ink-3">BPM</span>
        </button>
      )}
      <button
        type="button"
        aria-label="Faster"
        className="grid h-9 w-7 cursor-pointer place-items-center text-ink-3 hover:text-ink"
        onClick={() => setBpm(bpm + 1)}
      >
        +
      </button>
      <TapTempo />
    </div>
  );
}

/** Tap along to the beat; the tempo follows the average of the last taps. */
function TapTempo() {
  const setBpm = useStudio((s) => s.setBpm);
  const taps = useRef<number[]>([]);
  const [lit, setLit] = useState(false);
  return (
    <button
      type="button"
      title="Tap tempo: click (or press T) along with the beat"
      aria-label="Tap tempo"
      aria-keyshortcuts="T"
      data-tap-tempo
      className={`h-9 cursor-pointer border-l border-line-soft px-2 text-[11px] font-semibold tracking-wide transition-colors ${lit ? "text-signal" : "text-ink-3 hover:text-ink"}`}
      onClick={() => {
        const now = performance.now();
        const prev = taps.current;
        const list = prev.length && now - prev[prev.length - 1] > 2000 ? [now] : [...prev, now].slice(-6);
        taps.current = list;
        setLit(true);
        setTimeout(() => setLit(false), 90);
        if (list.length >= 3) {
          const span = (list[list.length - 1] - list[0]) / (list.length - 1);
          setBpm(60000 / span);
        }
      }}
    >
      TAP
    </button>
  );
}

function Position() {
  const text = useRef<HTMLSpanElement>(null);
  const leds = useRef<(HTMLSpanElement | null)[]>([]);
  const last = useRef(-1);
  useFrame(() => {
    const b = engine.songOn() ? engine.songPosition() * 4 : engine.beat();
    const bar = Math.floor(b / 4) + 1;
    const beat = Math.floor(b % 4) + 1;
    const step = Math.floor((b * 4) % 4) + 1;
    if (text.current) text.current.textContent = `${String(bar).padStart(3, "0")}.${beat}.${step}`;
    const idx = engine.playing ? Math.floor(b) : -1;
    if (idx !== last.current) {
      last.current = idx;
      leds.current.forEach((el, i) => {
        if (!el) return;
        const on = idx >= 0 && idx % 4 === i;
        if (on) {
          gsap.fromTo(
            el,
            { scale: 1.7, backgroundColor: i === 0 ? "oklch(0.86 0.12 228)" : "oklch(0.96 0.004 240)" },
            { scale: 1, backgroundColor: "oklch(0.4 0.012 240)", duration: 0.5, ease: "expo.out", overwrite: true },
          );
        }
      });
    }
  });
  return (
    <div className="hidden items-center gap-3 rounded-lg border border-line-soft bg-bg-2 px-3 py-1.5 sm:flex" aria-hidden>
      <span ref={text} className="num w-[68px] text-[13px] text-ink-2">
        001.1.1
      </span>
      <div className="flex gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            ref={(el) => {
              leds.current[i] = el;
            }}
            className="h-2 w-2 rounded-full bg-[oklch(0.4_0.012_240)]"
          />
        ))}
      </div>
    </div>
  );
}

function MasterMeter() {
  const bar = useRef<HTMLDivElement>(null);
  const peak = useRef(0);
  useFrame(() => {
    const l = engine.playing ? engine.level() : 0;
    peak.current = Math.max(l, peak.current * 0.92);
    if (bar.current) {
      bar.current.style.transform = `scaleX(${peak.current})`;
      bar.current.style.backgroundColor = peak.current > 0.92 ? "var(--hot)" : "var(--signal)";
    }
  });
  return (
    <div className="mr-1 hidden h-2 w-20 overflow-hidden rounded-full bg-line-soft md:block" title="Master level" aria-hidden>
      <div ref={bar} className="h-full w-full origin-left" style={{ transform: "scaleX(0)" }} />
    </div>
  );
}
