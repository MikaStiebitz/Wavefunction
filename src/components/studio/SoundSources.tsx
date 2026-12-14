"use client";

import { Mic as MicIcon, Square, Upload, Waves } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { Mic } from "@/lib/audio/mic";
import { humToNotes } from "@/lib/audio/pitch";
import { importAudioFiles, importRecording } from "@/lib/dnd";
import { barsForRate, type DesignerConfig } from "@/lib/designer";
import { useFrame } from "@/lib/hooks";
import type { SampleRef } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { Button } from "../ui/primitives";

const MAX_REC_SECONDS = 20;

function micError(err: unknown) {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError") return "Microphone access was blocked. Allow it in the address bar and try again.";
  if (name === "NotFoundError") return "No microphone found.";
  return "Couldn't open the microphone.";
}

/** Pick audio files from disk. */
export function UploadButton({ onAdded, label = "Upload" }: { onAdded?: (refs: SampleRef[]) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aiff"
        multiple
        hidden
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          setBusy(true);
          const refs = await importAudioFiles(files);
          setBusy(false);
          if (refs.length) onAdded?.(refs);
        }}
      />
      <Button size="sm" tone="solid" onClick={() => input.current?.click()} disabled={busy} title="WAV, MP3, OGG, FLAC or M4A, up to 30 seconds">
        <Upload size={14} /> {busy ? "Reading…" : label}
      </Button>
    </>
  );
}

/** Record a sample from the microphone (press again to stop). */
export function RecordSampleButton({ onAdded }: { onAdded?: (ref: SampleRef) => void }) {
  const notify = useStudio((s) => s.notify);
  const count = useStudio((s) => s.project.samples?.length ?? 0);
  const [state, setState] = useState<"idle" | "rec" | "saving">("idle");
  const mic = useRef<Mic | null>(null);
  const started = useRef(0);
  const meter = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLSpanElement>(null);

  const stop = async () => {
    const m = mic.current;
    if (!m) return;
    mic.current = null;
    setState("saving");
    const audio = m.take();
    m.close();
    const ref = await importRecording(audio, `Recording ${count + 1}`);
    setState("idle");
    if (!ref) notify("That recording was silent. Check your microphone.");
    else {
      notify(`Saved ${ref.name}.`);
      onAdded?.(ref);
    }
  };

  useFrame(() => {
    const m = mic.current;
    if (!m) return;
    const secs = (performance.now() - started.current) / 1000;
    if (meter.current) meter.current.style.transform = `scaleX(${0.08 + m.level() * 0.92})`;
    if (clock.current) clock.current.textContent = `${secs.toFixed(1)} s`;
    if (secs > MAX_REC_SECONDS) void stop();
  });

  useEffect(() => () => mic.current?.close(), []);

  if (state === "rec") {
    return (
      <Button size="sm" tone="danger" onClick={() => void stop()} className="!bg-hot-dim !text-hot" aria-label="Stop recording">
        <Square size={12} fill="currentColor" />
        <span ref={clock} className="num w-10 text-left">
          0.0 s
        </span>
        <span className="h-1.5 w-12 overflow-hidden rounded-full bg-bg-2">
          <span ref={meter} className="block h-full origin-left bg-hot" style={{ transform: "scaleX(0.08)" }} />
        </span>
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      tone="solid"
      disabled={state === "saving"}
      title="Record your voice or any sound (up to 20 seconds)"
      onClick={async () => {
        try {
          const m = await Mic.open(engine.context());
          m.arm();
          mic.current = m;
          started.current = performance.now();
          setState("rec");
        } catch (err) {
          notify(micError(err));
        }
      }}
    >
      <MicIcon size={14} /> {state === "saving" ? "Saving…" : "Record"}
    </Button>
  );
}

/**
 * Hum a melody over one loop and turn it into notes. Starts the transport if
 * needed, gives one bar of count-in, then records exactly the loop length.
 */
export function HumButton({ config, onNotes }: { config: DesignerConfig; onNotes: (c: DesignerConfig) => void }) {
  const notify = useStudio((s) => s.notify);
  const bpm = useStudio((s) => s.project.bpm);
  const [phase, setPhase] = useState<"idle" | "count" | "rec" | "busy">("idle");
  const mic = useRef<Mic | null>(null);
  const window_ = useRef<{ from: number; to: number } | null>(null);
  const label = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLSpanElement>(null);

  const finish = () => {
    const m = mic.current;
    const w = window_.current;
    mic.current = null;
    window_.current = null;
    engine.duck(1);
    if (!m || !w) return setPhase("idle");
    setPhase("busy");
    const ctx = engine.context();
    // You sing along to what you hear, which reaches your ears late.
    const lat = ((ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) + ctx.baseLatency + 0.02;
    const audio = m.take(w.from + lat, w.to + lat);
    m.close();
    const res = humToNotes(audio, ctx.sampleRate, config.root);
    setPhase("idle");
    if (res.voiced < 1) {
      notify("No clear notes heard. Hum louder, or use headphones so the beat stays out of the mic.");
      return;
    }
    onNotes({ ...config, steps: res.steps, len: res.len, vel: config.vel.map(() => 1) });
    notify(`Got ${res.steps.filter((s) => s !== null).length} notes from your humming.`);
  };

  useFrame(() => {
    const m = mic.current;
    const w = window_.current;
    if (!m || !w) return;
    const now = engine.context().currentTime;
    if (meter.current) meter.current.style.transform = `scaleX(${0.08 + m.level() * 0.92})`;
    if (now < w.from) {
      const beatsLeft = Math.ceil((w.from - now) / (60 / bpm));
      if (label.current) label.current.textContent = `In ${beatsLeft}…`;
      if (phase !== "count") setPhase("count");
    } else if (now < w.to + 0.2) {
      if (phase !== "rec") setPhase("rec");
      if (label.current) label.current.textContent = `Hum ${Math.max(0, w.to - now).toFixed(1)} s`;
    } else finish();
  });

  useEffect(
    () => () => {
      mic.current?.close();
      engine.duck(1);
    },
    [],
  );

  const start = async () => {
    try {
      const ctx = engine.context();
      const m = await Mic.open(ctx);
      if (!engine.playing) await engine.play();
      const barDur = 240 / bpm;
      const from = engine.nextBarTime() + barDur; // one bar count-in
      const to = from + barsForRate(config.rate) * barDur;
      m.arm(from - 0.1);
      mic.current = m;
      window_.current = { from, to };
      engine.duck(0.35);
      setPhase("count");
    } catch (err) {
      notify(micError(err));
      setPhase("idle");
    }
  };

  const active = phase === "count" || phase === "rec";
  return (
    <Button
      size="sm"
      tone={active ? "danger" : "solid"}
      onClick={() => (active ? finish() : void start())}
      disabled={phase === "busy"}
      className={active ? "!bg-hot-dim !text-hot" : ""}
      title="Hum or sing a melody over one loop; it becomes notes in the grid. Headphones help."
    >
      {active ? <Square size={12} fill="currentColor" /> : <Waves size={14} />}
      <span ref={label}>{phase === "busy" ? "Listening…" : active ? "Get ready" : "Hum it"}</span>
      {active && (
        <span className="h-1.5 w-10 overflow-hidden rounded-full bg-bg-2">
          <span ref={meter} className="block h-full origin-left bg-hot" style={{ transform: "scaleX(0.08)" }} />
        </span>
      )}
    </Button>
  );
}
