"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { projectFromSong, songById } from "@/lib/songs";
import { engine } from "@/lib/audio/engine";
import { sampleBank, syncSamples } from "@/lib/audio/samples";
import { gsap, useGSAP } from "@/lib/gsap";
import { useMounted } from "@/lib/hooks";
import type { DeckId } from "@/lib/project";
import { decodeProject, isProject, STORAGE_KEY, useStudio } from "@/store/studio";
import { DeckPanel } from "./Deck";
import { Arrangement } from "./Arrangement";
import { HelpDialog, LibraryDialog, Toast } from "./Dialogs";
import { SongsDialog } from "./SongsDialog";
import { Stage } from "./Stage";
import { Editor } from "./Editor";
import { MixerBar } from "./MixerBar";
import { TopBar } from "./TopBar";

/** Save at once, so a second mount (React dev mode) restores the same set. */
function persistNow() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(useStudio.getState().project));
  } catch {
    /* storage full or blocked */
  }
}

/** Keeps the audio engine and local storage in step with the store. */
function useEngineBridge() {
  useEffect(() => {
    // 1. restore: shared link beats saved session beats the demo
    const hash = location.hash.match(/#s=([\w-]+)/);
    const shared = hash ? decodeProject(hash[1]) : null;
    const songId = new URLSearchParams(location.search).get("song");
    const song = songId ? songById(songId) : undefined;
    if (song) {
      useStudio.getState().loadProject(projectFromSong(song));
      persistNow();
      history.replaceState(null, "", location.pathname);
      useStudio.getState().notify(`Loaded ${song.name}. Press Space to play.`);
    } else if (shared) {
      useStudio.getState().loadProject(shared);
      persistNow();
      history.replaceState(null, "", location.pathname);
      useStudio.getState().notify("Loaded a shared set. Press Space to play.");
    } else {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const saved = raw ? JSON.parse(raw) : null;
        if (isProject(saved)) useStudio.getState().loadProject(saved);
      } catch {
        /* ignore broken storage */
      }
    }
    const first = useStudio.getState().project.decks.A.layers[0];
    if (first) useStudio.getState().select(first.id);

    // 2. sync engine + autosave; samples load from IndexedDB in the background
    engine.sync(useStudio.getState().project);
    void syncSamples(useStudio.getState().project.samples ?? []);
    const unsubSamples = sampleBank.subscribe(() => engine.sync(useStudio.getState().project));
    let saveTimer: ReturnType<typeof setTimeout>;
    const unsub = useStudio.subscribe((s, prev) => {
      if (s.project === prev.project) return;
      engine.sync(s.project);
      if (s.project.samples !== prev.project.samples) void syncSamples(s.project.samples ?? []);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(s.project));
        } catch {
          /* storage full or blocked */
        }
      }, 400);
    });

    // 3. space bar = transport
    const onKey = (e: KeyboardEvent) => {
      if ((e.code !== "Space" && e.code !== "KeyT") || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable], dialog[open]")) return;
      e.preventDefault();
      if (e.code === "KeyT") document.querySelector<HTMLButtonElement>("[data-tap-tempo]")?.click();
      else engine.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unsub();
      unsubSamples();
      clearTimeout(saveTimer);
      window.removeEventListener("keydown", onKey);
      engine.stop();
    };
  }, []);
}

export function Studio() {
  const mounted = useMounted();
  if (!mounted) return <StudioSkeleton />;
  return <StudioInner />;
}

function StudioInner() {
  useEngineBridge();
  const [help, setHelp] = useState(false);
  const closeHelp = useCallback(() => setHelp(false), []);
  const [songs, setSongs] = useState<{ open: boolean; deck: DeckId | null; tab?: "Yours" }>({ open: false, deck: null });
  const closeSongs = useCallback(() => setSongs((s) => ({ ...s, open: false })), []);
  const loadDeck = useCallback((deck: DeckId) => setSongs({ open: true, deck }), []);
  const mode = useStudio((s) => s.project.mode ?? "loop");
  const stage = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      gsap.from(".viz-stage", { opacity: 0, filter: "blur(14px)", scale: 1.02, duration: 1.1, ease: "expo.out", clearProps: "filter,scale" });
    },
    { scope: stage },
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar onHelp={() => setHelp(true)} onSongs={() => setSongs({ open: true, deck: null })} onSave={() => setSongs({ open: true, deck: null, tab: "Yours" })} />
      <main ref={stage} className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-3 p-3 sm:p-4">
        <h1 className="sr-only">Wavefunction studio</h1>
        <div className="grid gap-3 md:grid-cols-2 xl:h-[min(660px,calc(100dvh-88px))] xl:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)_minmax(280px,340px)]">
          <div className="order-2 min-h-0 xl:order-1">
            <DeckPanel id="A" />
          </div>
          <div className="order-1 flex min-h-0 flex-col gap-3 md:col-span-2 xl:order-2 xl:col-span-1">
            <Stage onLoad={loadDeck} />
            <MixerBar />
          </div>
          <div className="order-3 min-h-0">
            <DeckPanel id="B" />
          </div>
        </div>
        {mode === "song" && <Arrangement />}
        <Editor />
      </main>
      <LibraryDialog />
      <SongsDialog open={songs.open} onClose={closeSongs} deck={songs.deck} startTab={songs.tab} />
      <HelpDialog open={help} onClose={closeHelp} />
      <Toast />
    </div>
  );
}

function StudioSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col" aria-busy="true">
      <div className="h-14 border-b border-line-soft" />
      <div className="mx-auto grid w-full max-w-[1680px] flex-1 gap-3 p-4 lg:grid-cols-[300px_1fr_300px]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[560px] animate-pulse rounded-2xl bg-panel" />
        ))}
      </div>
    </div>
  );
}
