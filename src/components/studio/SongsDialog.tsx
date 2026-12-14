"use client";

import { FolderOpen, Play, Search, Square, X } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { dropLayers, projectFromSong, SONGS, type SongPreset } from "@/lib/songs";
import { layerColor } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { Button } from "../ui/primitives";
import { useDialog } from "./Dialogs";

const GENRES = ["All", ...Array.from(new Set(SONGS.map((s) => s.genre)))];

/** Complete songs to preview, open and remix. */
export function SongsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const loadProject = useStudio((s) => s.loadProject);
  const notify = useStudio((s) => s.notify);
  const [genre, setGenre] = useState("All");
  const [query, setQuery] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  const close = useCallback(() => {
    engine.stopAudition();
    setPlaying(null);
    onClose();
  }, [onClose]);
  const ref = useDialog(open, close);

  const q = query.trim().toLowerCase();
  const list = useMemo(
    () =>
      SONGS.filter((s) => (genre === "All" || s.genre === genre) && (!q || `${s.name} ${s.genre} ${s.blurb}`.toLowerCase().includes(q))),
    [genre, q],
  );

  const preview = async (s: SongPreset) => {
    if (playing === s.id) {
      engine.stopAudition();
      setPlaying(null);
      return;
    }
    setLoading(s.id);
    setPlaying(s.id);
    const p = projectFromSong(s);
    const layers = dropLayers(p).map((l) => ({
      formula: l.formula,
      bars: l.bars,
      volume: l.volume,
      params: Object.fromEntries(Object.entries(l.params).map(([k, v]) => [k, v.value])),
    }));
    const ok = await engine.auditionMix(layers, s.bpm, 4);
    setLoading(null);
    if (!ok) setPlaying((cur) => (cur === s.id ? null : cur));
  };

  const openSong = (s: SongPreset) => {
    const before = useStudio.getState().project;
    engine.stopAudition();
    setPlaying(null);
    loadProject(projectFromSong(s));
    onClose();
    notify(`Opened ${s.name}. Press play, then change anything.`, {
      label: "Undo",
      run: () => {
        useStudio.getState().loadProject(before);
        useStudio.setState({ toast: null });
      },
    });
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="songs-title"
      className="m-auto h-[min(720px,90dvh)] w-[min(920px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-line bg-panel p-0 text-ink open:flex"
      onClick={(e) => e.target === ref.current && close()}
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-line-soft px-5 py-3.5">
        <div>
          <h2 id="songs-title" className="text-[17px] font-semibold">
            Songs
          </h2>
          <p className="text-[12.5px] text-ink-3">{SONGS.length} complete tracks. Preview the drop, open one, then pull it apart.</p>
        </div>
        <label className="relative ml-auto min-w-[180px] flex-1 sm:max-w-[260px]">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs"
            aria-label="Search songs"
            className="h-9 w-full rounded-lg border border-line-soft bg-bg-2 pl-8 pr-2 text-[13.5px] text-ink placeholder:text-ink-3 focus:border-signal focus:outline-none"
          />
        </label>
        <Button size="sm" onClick={close} aria-label="Close">
          <X size={17} />
        </Button>
      </header>

      <nav aria-label="Genres" className="scroll-thin flex gap-1 overflow-x-auto border-b border-line-soft px-4 py-2">
        {GENRES.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={genre === g}
            onClick={() => setGenre(g)}
            className={`h-8 shrink-0 cursor-pointer rounded-full px-3.5 text-[13px] font-medium transition-colors ${
              genre === g ? "bg-ink text-bg" : "text-ink-2 hover:bg-panel-hi hover:text-ink"
            }`}
          >
            {g}
          </button>
        ))}
      </nav>

      <ul className="scroll-thin grid min-h-0 flex-1 auto-rows-min gap-2 overflow-y-auto p-3 sm:grid-cols-2">
        {list.map((s) => {
          const on = playing === s.id;
          return (
            <li
              key={s.id}
              className={`flex flex-col gap-3 rounded-xl border p-3.5 transition-colors ${on ? "border-signal bg-signal-dim/25" : "border-line-soft bg-bg-2/50 hover:border-line"}`}
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => void preview(s)}
                  aria-label={on ? `Stop ${s.name}` : `Preview ${s.name}`}
                  className={`grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full transition-colors ${
                    on ? "bg-signal-fill text-white" : "bg-panel-hi text-ink hover:bg-panel-press"
                  }`}
                >
                  {loading === s.id ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  ) : on ? (
                    <Square size={13} fill="currentColor" />
                  ) : (
                    <Play size={16} fill="currentColor" className="translate-x-px" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[15px] font-semibold text-ink">{s.name}</span>
                    <span className="num text-[12px] text-ink-3">{s.bpm} BPM</span>
                  </div>
                  <span className="text-[12px] font-medium text-signal">{s.genre}</span>
                  <p className="mt-1 text-[13px] leading-snug text-ink-2">{s.blurb}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex flex-1 flex-wrap gap-1" aria-label="Layers">
                  {s.layers.map((l, i) => (
                    <span key={l.name} className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-[11px] text-ink-2">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: layerColor(i % 10) }} />
                      {l.name}
                    </span>
                  ))}
                </div>
                <Button size="sm" tone="solid" onClick={() => openSong(s)} title="Replace the current set with this song">
                  <FolderOpen size={14} /> Open
                </Button>
              </div>
            </li>
          );
        })}
        {!list.length && <li className="col-span-full py-12 text-center text-[13.5px] text-ink-3">No songs match that search.</li>}
      </ul>
    </dialog>
  );
}
