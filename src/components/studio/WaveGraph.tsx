"use client";

import { useRef } from "react";
import { engine, SAMPLE_RATE } from "@/lib/audio/engine";
import { computePeaks } from "@/lib/audio/renderer";
import { useCanvasSize, useFrame, useTransport, useWave } from "@/lib/hooks";

export type GraphZoom = "loop" | "beat" | "cycle";

/**
 * The function plotted on paper: axes, a filled trace and a dot riding the
 * curve at the play position, like a graph that sings.
 */
export function WaveGraph({
  layerId,
  color,
  bars,
  bpm,
  zoom,
  className = "",
}: {
  layerId: string | null;
  color: string;
  bars: number;
  bpm: number;
  zoom: GraphZoom;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useCanvasSize(canvas);
  const data = useWave(layerId);
  const transport = useTransport();
  const playing = (transport & 1) === 1;
  const lastStatic = useRef("");

  useFrame(() => {
    const el = canvas.current;
    if (!el || !size.w) return;
    const key = `${size.w}x${size.h}|${zoom}|${color}|${data?.length}|${bars}`;
    if (!playing && key === lastStatic.current && data === staticData.current) return;
    lastStatic.current = key;
    staticData.current = data;
    draw(el, size, data, color, bars, bpm, zoom, playing ? engine.beat() : null);
  });
  const staticData = useRef<Float32Array | null>(null);

  return <canvas ref={canvas} className={`block h-full w-full ${className}`} aria-hidden />;
}

function draw(
  el: HTMLCanvasElement,
  { w, h, dpr }: { w: number; h: number; dpr: number },
  data: Float32Array | null,
  color: string,
  bars: number,
  bpm: number,
  zoom: GraphZoom,
  beat: number | null,
) {
  const g = el.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const padL = 34;
  const padR = 18;
  const padT = 18;
  const padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const cy = padT + ph / 2;
  const amp = ph / 2 - 4;

  const spbSamples = (60 / bpm) * SAMPLE_RATE;
  const loopBeats = bars * 4;
  const loopLen = data?.length ?? Math.round(loopBeats * spbSamples);
  const pos = beat === null ? null : ((beat % loopBeats) + loopBeats) % loopBeats;
  const posSample = pos === null ? 0 : pos * spbSamples;

  // visible window in samples
  let from = 0;
  let span = loopLen;
  let unit = "beat";
  if (zoom === "beat") {
    span = spbSamples;
    from = Math.floor((pos ?? 0) % loopBeats) * spbSamples;
  } else if (zoom === "cycle") {
    span = SAMPLE_RATE * 0.03;
    from = Math.max(0, posSample - span * 0.5);
    unit = "ms";
  }

  // grid
  g.strokeStyle = "oklch(0.24 0.01 240)";
  g.lineWidth = 1;
  g.beginPath();
  const divisions = zoom === "loop" ? loopBeats : zoom === "beat" ? 4 : 6;
  for (let i = 1; i < divisions; i++) {
    const x = padL + (i / divisions) * pw;
    g.moveTo(Math.round(x) + 0.5, padT);
    g.lineTo(Math.round(x) + 0.5, padT + ph);
  }
  for (const k of [-0.5, 0.5]) {
    const y = cy - k * amp;
    g.moveTo(padL, Math.round(y) + 0.5);
    g.lineTo(padL + pw, Math.round(y) + 0.5);
  }
  g.stroke();

  // bar lines in loop view
  if (zoom === "loop" && bars > 1) {
    g.strokeStyle = "oklch(0.3 0.012 240)";
    g.beginPath();
    for (let b = 1; b < bars; b++) {
      const x = padL + (b / bars) * pw;
      g.moveTo(Math.round(x) + 0.5, padT);
      g.lineTo(Math.round(x) + 0.5, padT + ph);
    }
    g.stroke();
  }

  // axes with arrow heads
  g.strokeStyle = "oklch(0.62 0.012 240)";
  g.fillStyle = "oklch(0.62 0.012 240)";
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(padL - 6, cy);
  g.lineTo(padL + pw + 8, cy);
  g.moveTo(padL, padT + ph + 6);
  g.lineTo(padL, padT - 8);
  g.stroke();
  arrow(g, padL + pw + 10, cy, 0);
  arrow(g, padL, padT - 10, -Math.PI / 2);
  g.font = "italic 13px 'Times New Roman', serif";
  g.fillText("x", padL + pw + 2, cy + 16);
  g.fillText("y", padL + 8, padT - 4);

  // tick labels
  g.font = `10px ${fontVar("--font-martian")}, ui-monospace, monospace`;
  g.fillStyle = "oklch(0.66 0.012 240)";
  g.textAlign = "center";
  const labels = zoom === "loop" ? Math.min(loopBeats, 8) : 4;
  for (let i = 0; i <= labels; i++) {
    const frac = i / labels;
    const x = padL + frac * pw;
    let txt: string;
    if (unit === "ms") txt = `${((from + frac * span) / SAMPLE_RATE * 1000).toFixed(0)}`;
    else {
      const b = (from + frac * span) / spbSamples;
      txt = Number.isInteger(Math.round(b * 4) / 4) ? `${+b.toFixed(2)}` : b.toFixed(1);
    }
    if (i === 0) continue;
    g.fillText(txt, x, padT + ph + 17);
  }
  g.textAlign = "right";
  g.fillText("1", padL - 7, cy - amp + 4);
  g.fillText("−1", padL - 7, cy + amp + 4);
  g.textAlign = "left";
  g.fillText(unit === "ms" ? "ms" : "beats", padL + 4, padT + ph + 17);

  if (!data) {
    g.fillStyle = "oklch(0.66 0.012 240)";
    g.font = `12px ${fontVar("--font-hanken")}, sans-serif`;
    g.textAlign = "center";
    g.fillText("Rendering…", padL + pw / 2, cy - 12);
    return;
  }

  // the trace
  const cols = Math.max(2, Math.floor(pw));
  const perCol = span / cols;
  g.save();
  g.beginPath();
  g.rect(padL, padT - 2, pw + 1, ph + 4);
  g.clip();
  g.shadowColor = color;
  g.shadowBlur = 10;
  if (perCol > 1.5) {
    const peaks = computePeaks(data, cols, Math.floor(from), Math.floor(from + span));
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < cols; i++) g.lineTo(padL + i, cy - peaks[i * 2 + 1] * amp);
    for (let i = cols - 1; i >= 0; i--) g.lineTo(padL + i, cy - peaks[i * 2] * amp - 0.6);
    g.closePath();
    g.globalAlpha = 0.92;
    g.fill();
  } else {
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.lineJoin = "round";
    g.beginPath();
    for (let i = 0; i <= cols; i++) {
      const s = from + (i / cols) * span;
      const i0 = Math.floor(s);
      const f = s - i0;
      const a = data[((i0 % data.length) + data.length) % data.length];
      const b = data[(((i0 + 1) % data.length) + data.length) % data.length];
      const v = a + (b - a) * f;
      const x = padL + (i / cols) * pw;
      if (i === 0) g.moveTo(x, cy - v * amp);
      else g.lineTo(x, cy - v * amp);
    }
    g.stroke();
  }
  g.restore();

  // the dot that rides the curve
  if (pos !== null) {
    const rel = (posSample - from) / span;
    if (rel >= 0 && rel <= 1) {
      const x = padL + rel * pw;
      const idx = Math.floor(posSample) % data.length;
      // follow the envelope so the dot is visible on dense audio
      let mx = 0;
      for (let k = -256; k <= 256; k += 8) mx = Math.max(mx, Math.abs(data[(idx + k + data.length) % data.length]));
      const v = zoom === "cycle" ? data[idx] : mx;
      g.strokeStyle = "oklch(0.96 0.004 240 / 0.28)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x + 0.5, padT);
      g.lineTo(x + 0.5, padT + ph);
      g.stroke();
      g.fillStyle = "oklch(0.98 0 0)";
      g.shadowColor = color;
      g.shadowBlur = 16;
      g.beginPath();
      g.arc(x, cy - v * amp, 5, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, cy - v * amp, 8.5, 0, Math.PI * 2);
      g.stroke();
    }
  }
}

const fonts: Record<string, string> = {};
function fontVar(name: string) {
  if (!fonts[name]) fonts[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "sans-serif";
  return fonts[name];
}

function arrow(g: CanvasRenderingContext2D, x: number, y: number, rot: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(-7, -3.5);
  g.lineTo(-7, 3.5);
  g.closePath();
  g.fill();
  g.restore();
}

/** Small static trace for layer strips. */
export function MiniWave({ layerId, color, bars, bpm }: { layerId: string; color: string; bars: number; bpm: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const size = useCanvasSize(canvas);
  const data = useWave(layerId);
  const transport = useTransport();
  const playing = (transport & 1) === 1;
  const drawn = useRef<string>("");
  const drawnData = useRef<Float32Array | null>(null);

  useFrame(() => {
    const el = canvas.current;
    if (!el || !size.w) return;
    const key = `${size.w}|${size.h}|${color}`;
    if (data && (drawn.current !== key || drawnData.current !== data)) {
      drawn.current = key;
      drawnData.current = data;
      const g = el.getContext("2d")!;
      g.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      g.clearRect(0, 0, size.w, size.h);
      const cols = Math.floor(size.w / 1.5);
      const peaks = computePeaks(data, cols);
      const mid = size.h / 2;
      g.fillStyle = color;
      g.globalAlpha = 0.9;
      for (let i = 0; i < cols; i++) {
        const top = mid - peaks[i * 2 + 1] * (mid - 1);
        const bot = mid - peaks[i * 2] * (mid - 1);
        g.fillRect(i * 1.5, top, 1, Math.max(1, bot - top));
      }
    }
    if (head.current) {
      if (!playing) {
        head.current.style.opacity = "0";
      } else {
        const loopBeats = bars * 4;
        const p = (engine.beat() % loopBeats) / loopBeats;
        head.current.style.opacity = "1";
        head.current.style.transform = `translateX(${p * size.w}px)`;
      }
    }
  });
  void bpm;

  return (
    <div className="relative h-full w-full overflow-hidden">
      <canvas ref={canvas} className="block h-full w-full" aria-hidden />
      <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-ink opacity-0" />
    </div>
  );
}
