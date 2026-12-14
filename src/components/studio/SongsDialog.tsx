"use client";

import { AudioWaveform, Coffee, Dices, Disc3, FolderOpen, Gamepad2, Headphones, Save, Search, Trash2, User, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { songPlayer, useSongPlayer } from "@/lib/audio/songPlayer";
import { generateLofi } from "@/lib/lofi";
import { projectFromSong, SONG_CATEGORIES, SONGS, songSeconds, type SongCategory, type SongPreset } from "@/lib/songs";
import { deleteSong, restoreSong, saveSong, useLibrary, type SavedSong } from "@/lib/library";
import type { DeckId, Project } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { formatLength, sectionTone, SongPlayButton, SongStructure, TONE_COLOR } from "../songs/SongStructure";
import { Button, Segmented } from "../ui/primitives";
import { useDialog } from "./Dialogs";

const ICONS: Record<SongCategory, ReactNode> = {
  Techno: <AudioWaveform size={16} />,
  Club: <Disc3 size={16} />,
  Game: <Gamepad2 size={16} />,
  "Lo-fi": <Coffee size={16} />,
  Background: <Headphones size={16} />,
};

type Tab = SongCategory | "All" | "Yours";

/** Complete songs to preview, open, remix, save, or put on one deck to mix. */
export function SongsDialog({
  open,
  onClose,
  deck = null,
  startTab,
}: {
  open: boolean;
  onClose: () => void;
  /** opened from a deck: that deck's button leads */
  deck?: DeckId | null;
  startTab?: Tab;
}) {
  const [cat, setCat] = useState<Tab>("All");
  // jump to the asked-for tab each time the dialog opens
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && startTab) setCat(startTab);
  }
  const saved = useLibrary();
  const [query, setQuery] = useState("");
  const [made, setMade] = useState<SongPreset[]>([]);
  const player = useSongPlayer();

  const close = useCallback(() => {
    songPlayer.stop();
    onClose();
  }, [onClose]);
  const ref = useDialog(open, close);

  const q = query.trim().toLowerCase();
  const list = useMemo(
    () =>
      cat === "Yours"
        ? []
        : SONGS.filter(
            (s) => (cat === "All" || s.category === cat) && (!q || `${s.name} ${s.genre} ${s.blurb} ${s.mood.join(" ")}`.toLowerCase().includes(q)),
          ),
    [cat, q],
  );
  const mine = useMemo(() => saved.filter((s) => cat === "Yours" && (!q || s.name.toLowerCase().includes(q))), [saved, cat, q]);

  const undoTo = (before: Project) => ({
    label: "Undo",
    run: () => {
      useStudio.getState().loadProject(before);
      useStudio.setState({ toast: null });
    },
  });

  /** DJ mode: the whole song goes onto one deck and plays through its own sections. */
  const toDeck = (d: DeckId, project: Project, name: string) => {
    const { project: before, loadToDeck, notify } = useStudio.getState();
    songPlayer.stop();
    const res = loadToDeck(d, project, name);
    onClose();
    const extra = [res.synced ? `synced to ${res.project.bpm} BPM` : "", res.dropped ? `${res.dropped} parts didn't fit` : ""].filter(Boolean).join(", ");
    notify(`${name} is on deck ${d}${extra ? ` (${extra})` : ""}. Jump between its sections under the platter.`, undoTo(before));
  };

  const openSaved = (e: SavedSong) => {
    const { project: before, loadProject, notify } = useStudio.getState();
    songPlayer.stop();
    loadProject(e.project);
    onClose();
    notify(`Opened ${e.name}.`, undoTo(before));
  };

  const openSong = (s: SongPreset) => {
    const { project: before, loadProject, notify } = useStudio.getState();
    songPlayer.stop();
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

  const tabs: { id: Tab; label: string; blurb: string; icon: ReactNode }[] = [
    { id: "Yours", label: "Your songs", blurb: saved.length ? `${saved.length} saved in this browser` : "Save what you make", icon: <User size={16} /> },
    { id: "All", label: "All songs", blurb: "Everything, loud to quiet", icon: <span className="num text-[12px] font-semibold">{SONGS.length}</span> },
    ...SONG_CATEGORIES.map((c) => ({ id: c.id, label: c.id, blurb: c.blurb, icon: ICONS[c.id] })),
  ];

  return (
    <dialog
      ref={ref}
      aria-labelledby="songs-title"
      className="m-auto h-[min(760px,92dvh)] w-[min(1040px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-line bg-panel p-0 text-ink open:flex"
      onClick={(e) => e.target === ref.current && close()}
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-line-soft px-5 py-3.5">
        <div className="min-w-0">
          <h2 id="songs-title" className="text-[17px] font-semibold">
            Songs
          </h2>
          <p className="text-[12.5px] text-ink-3">
            {deck
              ? `Pick a song for deck ${deck}. It plays through its own sections while the other deck keeps going.`
              : "Full tracks with intros, builds, drops and breakdowns. Click any part of a song to hear it."}
          </p>
        </div>
        <label className="relative ml-auto min-w-[160px] flex-1 sm:max-w-[240px]">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search: dark, 8-bit, calm…"
            aria-label="Search songs"
            className="h-9 w-full rounded-lg border border-line-soft bg-bg-2 pl-8 pr-2 text-[13.5px] text-ink placeholder:text-ink-3 focus:border-signal focus:outline-none"
          />
        </label>
        <div className="flex items-center gap-2" title="Turn the drums down in previews. In the studio, the Drums knob next to Master does the same.">
          <span className="text-[12px] text-ink-3">Drums</span>
          <Segmented<number>
            label="Drum level in previews"
            size="sm"
            value={player.drums}
            options={[
              { value: 1, label: "Full" },
              { value: 0.5, label: "Soft" },
              { value: 0, label: "Off" },
            ]}
            onChange={(v) => songPlayer.setDrums(v)}
          />
        </div>
        <Button size="sm" onClick={close} aria-label="Close">
          <X size={17} />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav aria-label="Categories" className="scroll-thin flex shrink-0 gap-1 overflow-x-auto border-b border-line-soft p-2 md:w-56 md:flex-col md:border-b-0 md:border-r md:p-3">
          {tabs.map((t) => {
            const on = cat === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => setCat(t.id)}
                className={`flex shrink-0 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                  on ? "bg-panel-hi text-ink" : "text-ink-2 hover:bg-panel-hi/60 hover:text-ink"
                }`}
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${on ? "bg-signal-fill text-white" : "bg-bg-2 text-ink-2"}`}>{t.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium">{t.label}</span>
                  <span className="hidden text-[11.5px] leading-tight text-ink-3 md:block">{t.blurb}</span>
                </span>
              </button>
            );
          })}
          <div className="mt-auto hidden px-3 pt-4 text-[11.5px] leading-relaxed text-ink-3 md:block">
            <Legend />
          </div>
        </nav>

        <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {cat === "Yours" && <SaveRow key={String(open)} open={open} />}
          {cat === "Yours" &&
            mine.map((e) => (
              <SavedRow key={e.id} entry={e} deck={deck} onOpen={() => openSaved(e)} onDeck={(d) => toDeck(d, e.project, e.name)} />
            ))}
          {cat === "Yours" && !mine.length && (
            <li className="px-5 py-12 text-center text-[13.5px] text-ink-3">
              {q ? "None of your songs match that search." : "Nothing saved yet. Name your current set above and save it: it stays in this browser."}
            </li>
          )}
          {cat === "Lo-fi" && !q && (
            <li className="border-b border-line-soft bg-bg-2/40 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-ink">Lo-fi generator</p>
                  <p className="text-[13px] text-ink-2">
                    A new track every press: jazzy seventh chords, a soft kit, electric piano, maybe rain. Each one has its own seed, so you can come back to it.
                  </p>
                </div>
                <Button
                  tone="primary"
                  onClick={() => {
                    const s = generateLofi();
                    setMade((m) => [s, ...m].slice(0, 6));
                    void songPlayer.play(s, 4);
                  }}
                >
                  <Dices size={16} /> Generate a track
                </Button>
              </div>
            </li>
          )}
          {cat === "Lo-fi" &&
            !q &&
            made.map((s) => <SongRow key={s.id} song={s} deck={deck} onOpen={() => openSong(s)} onDeck={(d) => toDeck(d, projectFromSong(s), s.name)} fresh />)}
          {list.map((s) => (
            <SongRow key={s.id} song={s} deck={deck} onOpen={() => openSong(s)} onDeck={(d) => toDeck(d, projectFromSong(s), s.name)} />
          ))}
          {cat !== "Yours" && !list.length && <li className="py-16 text-center text-[13.5px] text-ink-3">No songs match that search.</li>}
        </ul>
      </div>
    </dialog>
  );
}

/** "Open" replaces the whole set; the deck buttons put the song on one deck for mixing. */
function LoadButtons({ deck, onOpen, onDeck }: { deck: DeckId | null; onOpen: () => void; onDeck: (d: DeckId) => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {(["A", "B"] as DeckId[]).map((d) => (
        <Button
          key={d}
          size="sm"
          tone={deck === d ? "primary" : "ghost"}
          onClick={() => onDeck(d)}
          title={`Put this song on deck ${d} to mix it with the other deck`}
          aria-label={`Load onto deck ${d}`}
        >
          <Disc3 size={14} /> {d}
        </Button>
      ))}
      <Button size="sm" tone={deck ? "ghost" : "solid"} onClick={onOpen} title="Replace the current set with this song" aria-label="Open">
        <FolderOpen size={14} /> <span className="hidden sm:inline">Open</span>
      </Button>
    </div>
  );
}

function SaveRow({ open }: { open: boolean }) {
  const [name, setName] = useState(() => useStudio.getState().project.name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => input.current?.select(), 60);
    return () => clearTimeout(t);
  }, [open]);
  const save = () => {
    const { project, notify } = useStudio.getState();
    try {
      const e = saveSong(name, project);
      useStudio.setState((s) => ({ project: { ...s.project, name: e.name } }));
      notify(`Saved "${e.name}" in this browser.`);
    } catch {
      notify("Couldn't save: this browser's storage is full. Delete an older song and try again.");
    }
  };
  return (
    <li className="border-b border-line-soft bg-bg-2/40 px-4 py-4 sm:px-5">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="min-w-[200px] flex-1">
          <span className="mb-1 block text-[12.5px] font-medium text-ink-2">Save the current set as</span>
          <input
            ref={input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            className="h-9 w-full rounded-lg border border-line-soft bg-bg px-3 text-[14px] text-ink focus:border-signal focus:outline-none"
          />
        </label>
        <Button tone="primary" type="submit" disabled={!name.trim()}>
          <Save size={15} /> Save
        </Button>
      </form>
      <p className="mt-2 text-[12px] text-ink-3">
        Saved songs stay in this browser, with both decks, the arrangement and every setting. The same name again overwrites the old version.
      </p>
    </li>
  );
}

function SavedRow({ entry, deck, onOpen, onDeck }: { entry: SavedSong; deck: DeckId | null; onOpen: () => void; onDeck: (d: DeckId) => void }) {
  const p = entry.project;
  const parts = p.decks.A.layers.length + p.decks.B.layers.length;
  const sections = p.song?.sections ?? [];
  const when = new Date(entry.savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (
    <li className="border-b border-line-soft px-4 py-3.5 transition-colors hover:bg-bg-2/40 sm:px-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="text-[15px] font-semibold text-ink">{entry.name}</span>
            <span className="num text-[12px] text-ink-3">
              {p.bpm} BPM · {parts} parts{p.mode === "song" && p.song ? ` · ${p.song.bars} bars` : " · loops"}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-3">Saved {when}</p>
          {sections.length > 0 && (
            <div className="mt-2 flex h-2 max-w-[520px] gap-[2px]" aria-hidden>
              {sections.map((s) => (
                <span key={`${s.name}-${s.start}`} className="rounded-[2px] opacity-70" style={{ flexGrow: s.bars, background: TONE_COLOR[sectionTone(s.kind)] }} />
              ))}
            </div>
          )}
        </div>
        <LoadButtons deck={deck} onOpen={onOpen} onDeck={onDeck} />
        <Button
          size="sm"
          title="Delete this saved song"
          aria-label={`Delete ${entry.name}`}
          onClick={() => {
            deleteSong(entry.id);
            useStudio.getState().notify(`Deleted "${entry.name}".`, {
              label: "Undo",
              run: () => {
                restoreSong(entry);
                useStudio.setState({ toast: null });
              },
            });
          }}
        >
          <Trash2 size={14} />
        </Button>
      </div>
    </li>
  );
}

function SongRow({
  song,
  onOpen,
  onDeck,
  deck,
  fresh = false,
}: {
  song: SongPreset;
  onOpen: () => void;
  onDeck: (d: DeckId) => void;
  deck: DeckId | null;
  fresh?: boolean;
}) {
  return (
    <li className={`group border-b border-line-soft px-4 py-3.5 transition-colors hover:bg-bg-2/40 sm:px-5 ${fresh ? "bg-signal-dim/10" : ""}`}>
      <div className="flex items-start gap-3.5">
        <SongPlayButton song={song} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="text-[15px] font-semibold text-ink">{song.name}</span>
            {fresh && <span className="rounded-full bg-signal-dim px-2 py-0.5 text-[11px] font-medium text-signal">new · seed {song.id.slice(5)}</span>}
            <span className="text-[12.5px] font-medium text-signal">{song.genre}</span>
            <span className="num text-[12px] text-ink-3">
              {song.bpm} BPM · {formatLength(songSeconds(song))} · {song.layers.length} parts
            </span>
          </div>
          <p className="mt-0.5 max-w-[68ch] text-[13px] leading-snug text-ink-2">{song.blurb}</p>
        </div>
        <LoadButtons deck={deck} onOpen={onOpen} onDeck={onDeck} />
      </div>
      <div className="mt-3 sm:pl-[58px]">
        <SongStructure song={song} />
      </div>
    </li>
  );
}

function Legend() {
  const items: [string, string][] = [
    ["var(--signal)", "Drop, chorus, theme"],
    ["var(--hot)", "Build-up"],
    ["oklch(0.74 0.11 300)", "Breakdown"],
    ["var(--ink-3)", "Intro, outro"],
  ];
  return (
    <>
      <p className="mb-1.5 text-ink-2">The curve shows how many parts play in each bar.</p>
      {items.map(([c, l]) => (
        <span key={l} className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
          {l}
        </span>
      ))}
    </>
  );
}
