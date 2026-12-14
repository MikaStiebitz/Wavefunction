"use client";

import { ArrowLeft, Check, Copy, Dices, Download, Play, Shuffle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { compile } from "@/lib/math/parser";
import { encodeWav16, mutate, paramValues, renderSfx, SFX, SFX_GROUPS, type SfxParam, type SfxPreset } from "@/lib/sfx";
import { Logo } from "../Logo";
import { Knob } from "../ui/Knob";
import { Button, Segmented, Tex } from "../ui/primitives";

type Rate = 44100 | 22050 | 11025;

interface Draft {
  preset: SfxPreset;
  formula: string;
  params: Record<string, SfxParam>;
  duration: number;
}

const fromPreset = (p: SfxPreset): Draft => ({ preset: p, formula: p.formula, params: structuredClone(p.params), duration: p.duration });

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

/** Make one-shot sound effects for games and apps. */
export function SfxLab() {
  const [draft, setDraft] = useState<Draft>(() => fromPreset(SFX[0]));
  const [rate, setRate] = useState<Rate>(44100);
  const [copied, setCopied] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const playing = useRef<{ src: AudioBufferSourceNode; start: number; dur: number } | null>(null);

  // keep the parameter table in step with names the formula uses
  const compiled = useMemo(() => compile(draft.formula), [draft.formula]);
  const params = useMemo(() => {
    if (!compiled.ok) return draft.params;
    const next: Record<string, SfxParam> = {};
    // keep the preset's knob order, then any new names
    const names = [...Object.keys(draft.params).filter((k) => compiled.params.includes(k)), ...compiled.params.filter((k) => !(k in draft.params))];
    for (const name of names) next[name] = draft.params[name] ?? { value: 1, min: 0, max: 2, label: name };
    return next;
  }, [compiled, draft.params]);

  const render = useMemo(() => renderSfx(draft.formula, paramValues(params), draft.duration, rate), [draft.formula, draft.duration, params, rate]);
  const error = "error" in render ? render.error : null;

  const play = useCallback(() => {
    if ("error" in render) return;
    const ctx = engine.context();
    playing.current?.src.stop();
    const buf = ctx.createBuffer(1, render.audio.length, rate);
    buf.copyToChannel(render.audio as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.85;
    src.connect(g).connect(ctx.destination);
    src.start();
    playing.current = { src, start: ctx.currentTime, dur: buf.duration };
    const tick = () => {
      const p = playing.current;
      if (!p || !playhead.current) return;
      const f = (ctx.currentTime - p.start) / p.dur;
      playhead.current.style.transform = `translateX(${Math.min(1, f) * 100}%)`;
      playhead.current.style.opacity = f < 1 ? "1" : "0";
      if (f < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [render, rate]);

  // draw the waveform
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    const w = el.clientWidth;
    const h = el.clientHeight;
    el.width = w * dpr;
    el.height = h * dpr;
    const g = el.getContext("2d")!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    g.strokeStyle = "oklch(0.3 0.01 240)";
    g.beginPath();
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
    g.stroke();
    if ("error" in render) return;
    const a = render.audio;
    const per = a.length / w;
    g.fillStyle = "oklch(0.78 0.13 228)";
    for (let x = 0; x < w; x++) {
      let lo = 0;
      let hi = 0;
      const s = Math.floor(x * per);
      const e = Math.min(a.length, Math.floor((x + 1) * per) + 1);
      for (let i = s; i < e; i++) {
        if (a[i] < lo) lo = a[i];
        if (a[i] > hi) hi = a[i];
      }
      g.fillRect(x, h / 2 - hi * (h / 2 - 4), 1, Math.max(1, (hi - lo) * (h / 2 - 4)));
    }
  }, [render]);

  // Space plays
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement).closest("textarea, input")) return;
      e.preventDefault();
      play();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play]);

  const pick = (p: SfxPreset) => {
    const next = fromPreset(p);
    setDraft(next);
    // play the new sound right away so browsing is listening
    requestAnimationFrame(() => {
      const r = renderSfx(next.formula, paramValues(next.params), next.duration, rate);
      if ("error" in r) return;
      const ctx = engine.context();
      playing.current?.src.stop();
      const buf = ctx.createBuffer(1, r.audio.length, rate);
      buf.copyToChannel(r.audio as Float32Array<ArrayBuffer>, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
      playing.current = { src, start: ctx.currentTime, dur: buf.duration };
    });
  };

  const setParam = (k: string, value: number) => setDraft((d) => ({ ...d, params: { ...params, [k]: { ...params[k], value } } }));

  const download = () => {
    if ("error" in render) return;
    const blob = new Blob([encodeWav16(render.audio, rate) as Uint8Array<ArrayBuffer>], { type: "audio/wav" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${draft.preset.id}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const mcpCommand = "claude mcp add wavefunction -- npm --prefix /path/to/wavefunction run -s mcp";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-[var(--z-sticky)] flex h-14 items-center gap-3 border-b border-line-soft bg-bg/90 px-3 backdrop-blur-md sm:px-4">
        <Link href="/" className="flex items-center gap-2" aria-label="Wavefunction home">
          <Logo className="h-7 w-7" />
          <span className="hidden text-[15px] font-semibold md:inline">Wavefunction</span>
        </Link>
        <span className="h-6 w-px bg-line-soft" />
        <h1 className="text-[15px] font-semibold">SFX Lab</h1>
        <span className="hidden text-[13px] text-ink-3 sm:inline">sound effects for games and apps</span>
        <Link href="/studio" className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-ink-2 hover:bg-panel-hi hover:text-ink">
          <ArrowLeft size={14} /> Studio
        </Link>
      </header>

      <main className="mx-auto grid w-full max-w-[1400px] flex-1 gap-3 p-3 sm:p-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Sound effects" className="scroll-thin flex gap-4 overflow-x-auto rounded-2xl border border-line-soft bg-panel p-3 lg:max-h-[calc(100dvh-88px)] lg:flex-col lg:overflow-y-auto">
          {SFX_GROUPS.map((g) => (
            <div key={g} className="flex shrink-0 flex-col gap-1">
              <span className="px-2 pb-1 text-[11.5px] font-semibold text-ink-3">{g}</span>
              <div className="flex gap-1 lg:flex-col">
                {SFX.filter((s) => s.group === g).map((s) => {
                  const on = draft.preset.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => pick(s)}
                      className={`flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] transition-colors ${
                        on ? "bg-signal-dim text-ink" : "text-ink-2 hover:bg-panel-hi hover:text-ink"
                      }`}
                    >
                      <Play size={11} fill="currentColor" className={on ? "text-signal" : "text-ink-3"} />
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="flex min-w-0 flex-col gap-3">
          <section className="rounded-2xl border border-line-soft bg-panel p-4 sm:p-5">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-[22px] font-semibold tracking-[-0.01em]">{draft.preset.name}</h2>
                <p className="text-[14px] text-ink-2">{draft.preset.blurb}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented<Rate>
                  label="Sample rate"
                  size="sm"
                  value={rate}
                  options={[
                    { value: 44100, label: "44.1k", title: "Clean" },
                    { value: 22050, label: "22k", title: "Softer, a little lo-fi" },
                    { value: 11025, label: "11k", title: "Crunchy retro console" },
                  ]}
                  onChange={setRate}
                />
                <Button size="sm" tone="solid" onClick={() => setDraft((d) => ({ ...d, params: mutate(params, 0.15) }))} title="Nudge every knob a little">
                  <Shuffle size={14} /> Mutate
                </Button>
                <Button
                  size="sm"
                  tone="solid"
                  onClick={() => {
                    const p = SFX[Math.floor(Math.random() * SFX.length)];
                    setDraft({ ...fromPreset(p), params: mutate(p.params, 0.35) });
                  }}
                  title="A random effect with random settings"
                >
                  <Dices size={14} /> Random
                </Button>
                <Button size="sm" tone="solid" onClick={download} disabled={!!error}>
                  <Download size={14} /> WAV
                </Button>
              </div>
            </div>

            <button
              type="button"
              onClick={play}
              aria-label={`Play ${draft.preset.name} (Space)`}
              className="group relative mt-4 block h-40 w-full cursor-pointer overflow-hidden rounded-xl border border-line-soft bg-bg-2 sm:h-48"
            >
              <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
              <div ref={playhead} className="pointer-events-none absolute inset-y-0 left-0 w-full opacity-0">
                <span className="absolute inset-y-0 left-0 w-0.5 bg-ink shadow-[0_0_10px_var(--ink)]" />
              </div>
              <span className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-full bg-signal-fill px-3.5 py-1.5 text-[13px] font-semibold text-white transition-transform group-active:scale-95">
                <Play size={13} fill="currentColor" /> Play <kbd className="rounded bg-white/15 px-1 text-[11px]">Space</kbd>
              </span>
              <span className="num absolute right-3 top-3 text-[12px] text-ink-3">{(draft.duration * 1000).toFixed(0)} ms</span>
            </button>

            <div className="mt-4 flex flex-wrap gap-x-2 gap-y-3">
              {Object.entries(params).map(([k, p]) => (
                <Knob key={k} label={p.label} value={p.value} min={p.min} max={p.max} defaultValue={draft.preset.params[k]?.value ?? p.value} onChange={(v) => setParam(k, v)} format={fmt} />
              ))}
              <Knob
                label="Length"
                value={draft.duration}
                min={0.03}
                max={4}
                curve="exp"
                defaultValue={draft.preset.duration}
                onChange={(duration) => setDraft((d) => ({ ...d, duration }))}
                format={(v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`)}
                color="var(--hot)"
              />
            </div>
          </section>

          <div className="grid gap-3 xl:grid-cols-2">
            <section className="flex flex-col gap-3 rounded-2xl border border-line-soft bg-panel p-4">
              <div className="flex items-baseline justify-between">
                <h3 className="text-[15px] font-semibold">The formula</h3>
                <span className="text-[12px] text-ink-3">t is seconds · the last line is the sound</span>
              </div>
              <textarea
                value={draft.formula}
                onChange={(e) => setDraft((d) => ({ ...d, formula: e.target.value }))}
                spellCheck={false}
                aria-label="Formula"
                rows={4}
                className={`num w-full resize-y rounded-lg border bg-bg-2 p-3 text-[13.5px] leading-relaxed text-ink focus:outline-none ${error ? "border-hot" : "border-line-soft focus:border-signal"}`}
              />
              {error ? <p className="text-[13px] text-hot">{error}</p> : compiled.ok && <Tex latex={compiled.latex} className="overflow-x-auto text-[14px] text-ink-2" />}
            </section>

            <section className="flex flex-col gap-3 rounded-2xl border border-line-soft bg-panel p-4">
              <h3 className="text-[15px] font-semibold">Generate sounds from your AI agent</h3>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                Wavefunction ships an MCP server. Add it to Claude Code (or any MCP client) and ask for “a coin sound and three laser variations for my pixel game”. It writes WAV files into your project.
              </p>
              <div className="flex items-center gap-2 rounded-lg border border-line-soft bg-bg-2 p-2 pl-3">
                <code className="num min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-[12.5px] text-ink">{mcpCommand}</code>
                <Button
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(mcpCommand);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  aria-label="Copy command"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </Button>
              </div>
              <ul className="grid gap-1.5 text-[13px] text-ink-2 sm:grid-cols-2">
                <li>
                  <span className="num text-signal">make_sfx</span> preset or formula → WAV, with variations
                </li>
                <li>
                  <span className="num text-signal">list_sfx_presets</span> every effect and its knobs
                </li>
                <li>
                  <span className="num text-signal">make_music</span> full songs or seamless loops
                </li>
                <li>
                  <span className="num text-signal">add_sounds_to_game</span> Phaser, Unity, Godot: math, not files
                </li>
                <li>
                  <span className="num text-signal">formula_reference</span> the math language
                </li>
              </ul>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
