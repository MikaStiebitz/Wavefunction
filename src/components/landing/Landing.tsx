"use client";

import { ArrowRight, Play, Square, Waves } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { songPlayer } from "@/lib/audio/songPlayer";
import { computePeaks } from "@/lib/audio/renderer";
import { DESIGNER_DEFAULTS, designerFormula } from "@/lib/designer";
import { gsap, ScrollTrigger, SplitText, useGSAP } from "@/lib/gsap";
import { useCanvasSize } from "@/lib/hooks";
import { compile, makeRenderer } from "@/lib/math/parser";
import { layerColor } from "@/lib/project";
import { Logo } from "../Logo";
import { Knob } from "../ui/Knob";
import { Tex } from "../ui/primitives";
import { McpSection, SongShowcase, UseCases } from "./Showcase";
import { Surface3D } from "./Surface3D";

const SPECIMENS = [
  {
    id: "kick",
    name: "A kick drum",
    note: "A sine wave whose pitch falls exponentially. t_b restarts on every beat.",
    formula: "y = sin(2π·(49tb + 6.5(1 - e^(-26tb))))·e^(-6.5tb)",
    hue: 0,
    bars: 1,
  },
  {
    id: "hat",
    name: "An off-beat hi-hat",
    note: "Noise minus its own past sample, gated to every second eighth note.",
    formula: "y = floor(2x) % 2 == 1 ? 0.5(noise(n) - noise(n - 1))·e^(-40t8) : 0",
    hue: 1,
    bars: 1,
  },
  {
    id: "feed",
    name: "A function from your feed",
    note: "Plotted it looks like a doodle. Played 220 times a second it's a tone.",
    formula: "X = 220t\ny = 0.5(-1)^{⌊X/2⌋}·sin(π{X}/5)·cos(π{X})·e^(-4tb)",
    hue: 5,
    bars: 1,
  },
  {
    id: "shepard",
    name: "A riser that never ends",
    note: "Eight octaves under a sliding Gaussian. It climbs forever and never arrives.",
    formula: "L = 16·60/bpm\ns = t/L\ny = 0.2·sum(k, 0, 7, e^(-(k + s - 4)^2/2.5)·sin(2π·27.5·2^k·L/ln(2)·(2^s - 1)))",
    hue: 7,
    bars: 4,
  },
  {
    id: "bytebeat",
    name: "Bytebeat",
    note: "Integer arithmetic and bit shifts on an 8 kHz clock. Music from 1-line C programs.",
    formula: "y = 0.35·byte(T·(42 & T >> 10))",
    hue: 8,
    bars: 4,
  },
];

const BPM = 124;

/** Fast, low-rate render for static previews on the page. */
function previewPeaks(formula: string, bars: number, cols: number) {
  const r = compile(formula);
  if (!r.ok) return null;
  const sr = 8000;
  const out = new Float32Array(Math.round((sr * 240 * bars) / BPM));
  makeRenderer(r.code)(out, 0, sr, BPM, {});
  return computePeaks(out, cols);
}

function MiniPlot({ formula, bars, color, className = "" }: { formula: string; bars: number; color: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useCanvasSize(canvas);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !size.w) return;
    const cols = Math.floor(size.w / 2);
    const peaks = previewPeaks(formula, bars, cols);
    const g = el.getContext("2d")!;
    g.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const mid = size.h / 2;
    g.strokeStyle = "oklch(0.32 0.012 240)";
    g.beginPath();
    g.moveTo(0, mid + 0.5);
    g.lineTo(size.w, mid + 0.5);
    g.stroke();
    if (!peaks) return;
    g.fillStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 8;
    for (let i = 0; i < cols; i++) {
      const top = mid - peaks[i * 2 + 1] * (mid - 2);
      const bot = mid - peaks[i * 2] * (mid - 2);
      g.fillRect(i * 2, top, 1.2, Math.max(1, bot - top));
    }
  }, [formula, bars, color, size]);
  return <canvas ref={canvas} className={`block h-full w-full ${className}`} aria-hidden />;
}

export function Landing() {
  const root = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [surface, setSurface] = useState(false);

  useEffect(() => () => engine.stopAudition(), []);

  // a song preview takes over the speakers: clear formula play state
  useEffect(
    () =>
      songPlayer.subscribe(() => {
        const st = songPlayer.snapshot();
        if (st.id || st.loading) {
          setPlaying(null);
          setSurface(false);
        }
      }),
    [],
  );

  const toggle = async (id: string, formula: string, bars: number) => {
    if (playing === id) {
      engine.stopAudition();
      setPlaying(null);
      return;
    }
    setSurface(false);
    songPlayer.stop();
    setPlaying(id);
    const ok = await engine.auditionFormula(formula, BPM, bars);
    if (!ok) setPlaying(null);
  };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        SplitText.create(".hero-title", {
          type: "words,lines",
          mask: "lines",
          autoSplit: true,
          onSplit: (self) =>
            gsap.from(self.words, { yPercent: 115, duration: 1.15, stagger: 0.07, ease: "expo.out", delay: 0.15 }),
        });
        gsap.from(".hero-fade", { opacity: 0, y: 14, duration: 0.9, stagger: 0.08, delay: 0.55, ease: "power3.out" });

        gsap.utils.toArray<HTMLElement>(".spec-row").forEach((row) => {
          const plot = row.querySelector(".spec-plot");
          const tl = gsap.timeline({ scrollTrigger: { trigger: row, start: "top 86%", once: true } });
          tl.from(row, { opacity: 0, y: 22, duration: 0.7, ease: "power3.out" });
          if (plot) tl.from(plot, { clipPath: "inset(0 100% 0 0)", duration: 1.1, ease: "expo.out" }, "<0.1");
        });
        gsap.utils.toArray<HTMLElement>(".reveal").forEach((el) => {
          gsap.from(el, { opacity: 0, y: 26, duration: 0.8, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 85%", once: true } });
        });
      });
      ScrollTrigger.refresh();
    },
    { scope: root },
  );

  return (
    <div ref={root} className="relative overflow-x-clip">
      {/* ---------------- hero ---------------- */}
      <section className="relative flex min-h-[100svh] flex-col">
        <Surface3D className="absolute inset-0" play={surface} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-bg" />
        <nav className="relative z-[var(--z-sticky)] mx-auto flex w-full max-w-[1240px] items-center justify-between px-5 py-5 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Wavefunction home">
            <Logo className="h-8 w-8" />
            <span className="text-[17px] font-semibold tracking-[-0.01em]">Wavefunction</span>
          </Link>
          <div className="flex items-center gap-2">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="Source code on GitHub"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-bg/60 text-ink-2 backdrop-blur transition-colors hover:border-signal hover:text-ink"
            >
              <GithubMark className="h-[18px] w-[18px]" />
            </a>
            <Link
              href="/studio"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-bg/60 px-4 text-[14px] font-medium text-ink backdrop-blur transition-colors hover:border-signal"
            >
              Open studio <ArrowRight size={15} />
            </Link>
          </div>
        </nav>

        <div className="pointer-events-none relative mx-auto flex w-full max-w-[1240px] flex-1 flex-col justify-center px-5 pb-28 sm:px-8">
          <h1 className="hero-title max-w-[11ch] text-[clamp(3.2rem,9vw,6rem)] font-bold leading-[0.95] tracking-[-0.04em] text-ink">
            Equations that drop.
          </h1>
          <p className="hero-fade mt-6 max-w-[46ch] text-[clamp(1.05rem,1.6vw,1.25rem)] leading-relaxed text-ink-2">
            A music studio where every sound is a math function. Club tracks, game themes, ambient beds and sound effects:
            turn knobs, read the formula they write, then bend the math.
          </p>
          <div className="hero-fade pointer-events-auto mt-9 flex flex-wrap items-center gap-3">
            <Link
              href="/studio"
              className="inline-flex h-12 items-center gap-2 rounded-full bg-signal-fill px-6 text-[15px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-signal-fill-hi active:scale-[0.98]"
            >
              Open the studio <ArrowRight size={17} />
            </Link>
            <button
              type="button"
              onClick={() => toggle("hero", SPECIMENS[0].formula, 1)}
              className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border border-line bg-bg/50 px-5 text-[15px] font-medium text-ink backdrop-blur transition-colors hover:border-signal"
            >
              {playing === "hero" ? <Square size={14} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              {playing === "hero" ? "Stop" : "Hear a formula"}
            </button>
            <button
              type="button"
              aria-pressed={surface}
              onClick={() => {
                if (playing) {
                  engine.stopAudition();
                  setPlaying(null);
                }
                setSurface((v) => !v);
              }}
              className={`inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border px-5 text-[15px] font-medium backdrop-blur transition-colors ${
                surface ? "border-signal bg-signal-dim/60 text-ink" : "border-line bg-bg/50 text-ink hover:border-signal"
              }`}
            >
              {surface ? <Square size={14} fill="currentColor" /> : <Waves size={16} />}
              {surface ? "Stop playing" : "Play the surface"}
            </button>
          </div>
          <p className="hero-fade mt-4 text-[13px] text-ink-3">Runs in your browser. No account, no uploads. Press “Play the surface”, then move across it: left to right picks the note, the height of the wave under you shapes the tone.</p>
        </div>
      </section>

      {/* ---------------- specimens ---------------- */}
      <section aria-labelledby="spec-title" className="mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
        <div className="reveal max-w-[640px]">
          <h2 id="spec-title" className="text-[clamp(2rem,4.4vw,3.25rem)] font-bold leading-[1.02] tracking-[-0.03em]">
            Every sound is a function of time.
          </h2>
          <p className="mt-4 text-[17px] leading-relaxed text-ink-2">
            The curve is the sound. Press play on any line and you hear exactly what is written, computed sample by sample in
            your browser.
          </p>
        </div>

        <ul className="mt-14 border-t border-line-soft">
          {SPECIMENS.map((s) => {
            const color = layerColor(s.hue);
            const on = playing === s.id;
            return (
              <li key={s.id} className="spec-row grid items-center gap-x-8 gap-y-4 border-b border-line-soft py-7 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,16rem)_auto]">
                <div>
                  <h3 className="text-[17px] font-semibold text-ink">{s.name}</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink-3">{s.note}</p>
                </div>
                <div className="scroll-thin min-w-0 overflow-x-auto">
                  <SpecTex formula={s.formula} />
                </div>
                <div className="spec-plot h-16 rounded-lg bg-bg-2 px-2">
                  <MiniPlot formula={s.formula} bars={s.bars} color={color} />
                </div>
                <button
                  type="button"
                  onClick={() => toggle(s.id, s.formula, s.bars)}
                  aria-label={on ? `Stop ${s.name}` : `Play ${s.name}`}
                  aria-pressed={on}
                  className="grid h-12 w-12 cursor-pointer place-items-center rounded-full border transition-[background-color,border-color,transform] duration-150 active:scale-95"
                  style={on ? { background: color, borderColor: color, color: "var(--bg)" } : { borderColor: "var(--line)" }}
                >
                  {on ? <Square size={14} fill="currentColor" /> : <Play size={16} fill="currentColor" className="translate-x-px" />}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ---------------- knobs → math ---------------- */}
      <KnobsToMath playing={playing} toggle={toggle} />

      {/* ---------------- songs ---------------- */}
      <SongShowcase />

      {/* ---------------- what you can make ---------------- */}
      <UseCases />

      {/* ---------------- MCP ---------------- */}
      <McpSection />

      {/* ---------------- final CTA ---------------- */}
      <section className="relative mx-auto max-w-[1240px] px-5 pb-28 pt-10 sm:px-8">
        <div className="reveal flex flex-col items-start gap-8 border-t border-line-soft pt-16 md:flex-row md:items-end md:justify-between">
          <div>
            <Tex latex={"\\lim_{t \\to 4\\,\\text{a.m.}} y(t) = \\text{drop}"} className="tex-glow text-[20px] sm:text-[26px]" />
            <p className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-ink-2">
              A demo set is already loaded. Press space, pull the crossfader, or open the Songs browser and pick one to take apart.
            </p>
          </div>
          <Link
            href="/studio"
            className="inline-flex h-14 shrink-0 items-center gap-2 rounded-full bg-signal-fill px-7 text-[16px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-signal-fill-hi active:scale-[0.98]"
          >
            Start making sound <ArrowRight size={18} />
          </Link>
        </div>
        <footer className="mt-24 flex flex-wrap justify-between gap-4 text-[13px] text-ink-3">
          <span>
            Wavefunction · math you can hear ·{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-4 transition-colors hover:text-ink">
              open source on GitHub
            </a>{" "}
            (MIT)
          </span>
          <span>Built with Web Audio, Three.js and GSAP. Best with headphones.</span>
        </footer>
      </section>
    </div>
  );
}

const REPO_URL = "https://github.com/MikaStiebitz/Wavefunction";

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function SpecTex({ formula }: { formula: string }) {
  const latex = useMemo(() => {
    const r = compile(formula);
    return r.ok ? r.latex : "";
  }, [formula]);
  return <Tex latex={latex} className="min-w-max text-[15px]" />;
}

function KnobsToMath({ playing, toggle }: { playing: string | null; toggle: (id: string, f: string, bars: number) => void }) {
  const [decay, setDecay] = useState(6.5);
  const [drop, setDrop] = useState(5);
  const [drive, setDrive] = useState(0.35);
  const formula = useMemo(
    () =>
      designerFormula({
        ...DESIGNER_DEFAULTS.kick,
        steps: [...DESIGNER_DEFAULTS.kick.steps],
        decay,
        drop,
        drive,
      }),
    [decay, drop, drive],
  );
  const latex = useMemo(() => {
    const r = compile(formula);
    return r.ok ? r.latex : "";
  }, [formula]);
  const on = playing === "knobs";

  // re-render the loop while it plays so the knob is audible
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!on) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void engine.auditionFormula(formula, BPM, 1), 120);
  }, [formula, on]);


  return (
    <section aria-labelledby="ktm-title" className="border-y border-line-soft bg-bg-2">
      <div className="mx-auto grid max-w-[1240px] gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="reveal">
          <h2 id="ktm-title" className="text-[clamp(2rem,4.4vw,3.25rem)] font-bold leading-[1.02] tracking-[-0.03em]">
            Can&apos;t write the math? Turn a knob and it writes itself.
          </h2>
          <p className="mt-4 max-w-[46ch] text-[17px] leading-relaxed text-ink-2">
            The Sound Designer gives you instruments, a step grid and knobs. Underneath, every move rewrites a formula you can
            read, learn from, and take over by hand whenever you want.
          </p>
          <div className="mt-8 flex flex-wrap items-end gap-3">
            <Knob label="Decay" value={decay} min={1} max={30} curve="exp" defaultValue={6.5} onChange={setDecay} format={(v) => v.toFixed(1)} size={56} />
            <Knob label="Pitch drop" value={drop} min={0} max={8} defaultValue={5} onChange={setDrop} format={(v) => `×${(1 + v).toFixed(1)}`} size={56} />
            <Knob label="Drive" value={drive} min={0} max={1} defaultValue={0.35} onChange={setDrive} format={(v) => `${Math.round(v * 100)}%`} size={56} />
            <button
              type="button"
              onClick={() => toggle("knobs", formula, 1)}
              className="ml-2 inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-line px-5 text-[14px] font-medium transition-colors hover:border-signal"
            >
              {on ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              {on ? "Stop" : "Hear it"}
            </button>
          </div>
        </div>
        <div className="reveal flex min-w-0 flex-col gap-4">
          <div className="h-28 rounded-xl border border-line-soft bg-bg px-3">
            <MiniPlot formula={formula} bars={1} color={layerColor(0)} />
          </div>
          <div className="scroll-thin tex-glow overflow-x-auto rounded-xl border border-line-soft bg-bg px-5 py-5">
            <Tex latex={latex} className="min-w-max text-[15px]" />
          </div>
          <p className="text-[13px] text-ink-3">Live output of the Sound Designer for a four-on-the-floor kick.</p>
        </div>
      </div>
    </section>
  );
}
