"use client";

import { Play, Square } from "lucide-react";
import { useRef } from "react";
import { songPlayer, useSongPlayer } from "@/lib/audio/songPlayer";
import { useFrame } from "@/lib/hooks";
import type { SongSection } from "@/lib/project";
import { energy, songProject, type SongPreset } from "@/lib/songs";

type Tone = "calm" | "build" | "high" | "break";

const HIGH = /^(drop|peak|fight|chorus|hits|climax|final|finale|lap|stage|theme|danger|groove|b)$/;
const BUILD = /^(build|rise|lift|tension|boost|warning|pulse)$/;
const BREAK = /^(break|bridge|interlude|c|explore)$/;

const energies = new Map<string, number[]>();
function energyOf(song: SongPreset) {
  let e = energies.get(song.id);
  if (!e) energies.set(song.id, (e = energy(songProject(song))));
  return e;
}

export function sectionTone(kind: string): Tone {
  if (HIGH.test(kind)) return "high";
  if (BUILD.test(kind)) return "build";
  if (BREAK.test(kind)) return "break";
  return "calm";
}

export const TONE_COLOR: Record<Tone, string> = {
  high: "var(--signal)",
  build: "var(--hot)",
  break: "oklch(0.74 0.11 300)",
  calm: "var(--ink-3)",
};

/** The arrangement at a glance: sections, how many parts play in each bar, and a playhead. Click to jump. */
export function SongStructure({ song, compact = false }: { song: SongPreset; compact?: boolean }) {
  const project = songProject(song);
  const sections = project.song?.sections ?? [];
  const total = project.song?.bars ?? 1;
  const e = energyOf(song);
  const max = Math.max(1, ...e);
  const player = useSongPlayer();
  const playing = player.id === song.id;
  const head = useRef<HTMLDivElement>(null);

  useFrame(() => {
    const el = head.current;
    if (!el) return;
    const bar = songPlayer.bar();
    el.style.transform = `translateX(${Math.min(100, Math.max(0, (bar / total) * 100)) * 10}%)`;
  }, playing);

  // energy contour, one step per bar
  const h = compact ? 28 : 40;
  let d = `M0 ${h}`;
  e.forEach((v, i) => {
    const y = h - 3 - (v / max) * (h - 8);
    d += ` L${i} ${y} L${i + 1} ${y}`;
  });
  d += ` L${total} ${h} Z`;

  const jump = (s: SongSection) => void songPlayer.play(song, s.start);

  return (
    <div className="relative select-none">
      <div className="relative overflow-hidden rounded-md bg-bg" style={{ height: h }}>
        <svg viewBox={`0 0 ${total} ${h}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
          {sections.map((s) => (
            <rect key={s.name} x={s.start} y={0} width={s.bars} height={h} fill={TONE_COLOR[sectionTone(s.kind)]} opacity={0.1} />
          ))}
          <path d={d} fill={playing ? "var(--signal)" : "var(--ink-3)"} opacity={playing ? 0.55 : 0.35} />
          {sections.slice(1).map((s) => (
            <line key={s.name} x1={s.start} x2={s.start} y1={0} y2={h} stroke="var(--bg)" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {playing && (
          <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 w-[10%] will-change-transform">
            <span className="absolute inset-y-0 left-0 w-0.5 -translate-x-1/2 bg-ink shadow-[0_0_8px_var(--signal)]" />
          </div>
        )}
        <div className="absolute inset-0 flex">
          {sections.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => jump(s)}
              title={`Play from ${s.name} (bar ${s.start + 1})`}
              aria-label={`Play ${song.name} from ${s.name}`}
              className="h-full cursor-pointer transition-colors hover:bg-ink/10 focus-visible:bg-ink/10 focus-visible:outline-none"
              style={{ width: `${(s.bars / total) * 100}%` }}
            />
          ))}
        </div>
      </div>
      {!compact && (
        <div className="mt-1 flex text-[10.5px] leading-none text-ink-3">
          {sections.map((s) => (
            <span key={s.name} className="truncate pr-1" style={{ width: `${(s.bars / total) * 100}%`, color: s.bars / total > 0.07 ? undefined : "transparent" }}>
              <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: TONE_COLOR[sectionTone(s.kind)] }} />
              {s.name.replace(/(\D)(\d)$/, "$1 $2")}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function SongPlayButton({ song, size = 44 }: { song: SongPreset; size?: number }) {
  const player = useSongPlayer();
  const on = player.id === song.id;
  const loading = player.loading === song.id;
  return (
    <button
      type="button"
      onClick={() => (on ? songPlayer.stop() : void songPlayer.play(song, peakStart(song)))}
      aria-label={on ? `Stop ${song.name}` : `Play ${song.name}`}
      aria-pressed={on}
      style={{ width: size, height: size }}
      className={`grid shrink-0 cursor-pointer place-items-center rounded-full transition-[background-color,transform] active:scale-95 ${
        on ? "bg-signal-fill text-white" : "bg-panel-hi text-ink hover:bg-panel-press"
      }`}
    >
      {loading ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" />
      ) : on ? (
        <Square size={13} fill="currentColor" />
      ) : (
        <Play size={16} fill="currentColor" className="translate-x-px" />
      )}
    </button>
  );
}

/** Previews start a little before the first big moment, so you hear the lift into it. */
export function peakStart(song: SongPreset) {
  const p = songProject(song);
  const secs = p.song?.sections ?? [];
  const first = secs.find((s) => sectionTone(s.kind) === "high");
  if (!first) return 0;
  const prev = secs[secs.indexOf(first) - 1];
  return prev ? Math.max(prev.start, first.start - 4) : first.start;
}

export function formatLength(sec: number) {
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
}
