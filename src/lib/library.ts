/** Your own songs, saved in this browser (localStorage). */
import { useSyncExternalStore } from "react";
import { uid, type Project } from "./project";

export interface SavedSong {
  id: string;
  name: string;
  savedAt: number;
  project: Project;
}

const KEY = "wavefunction:library:v1";
const EMPTY: SavedSong[] = [];
let cache: SavedSong[] | null = null;
const listeners = new Set<() => void>();

function read(): SavedSong[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(raw) ? raw.filter((s) => s && typeof s.name === "string" && s.project?.decks) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(list: SavedSong[]) {
  // throws when storage is full; callers show that
  localStorage.setItem(KEY, JSON.stringify(list));
  cache = list;
  listeners.forEach((l) => l());
}

export function savedSongs() {
  return read();
}

/** Save under a name; the same name again overwrites (newest first). */
export function saveSong(name: string, project: Project): SavedSong {
  const clean = name.trim() || "Untitled";
  const list = read();
  const old = list.find((s) => s.name.toLowerCase() === clean.toLowerCase());
  const entry: SavedSong = { id: old?.id ?? uid(), name: clean, savedAt: Date.now(), project: { ...project, name: clean } };
  write([entry, ...list.filter((s) => s.id !== entry.id)]);
  return entry;
}

export function deleteSong(id: string) {
  write(read().filter((s) => s.id !== id));
}

export function restoreSong(entry: SavedSong) {
  write([entry, ...read().filter((s) => s.id !== entry.id)]);
}

export function useLibrary() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      const onStorage = (e: StorageEvent) => {
        if (e.key !== KEY) return;
        cache = null;
        cb();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", onStorage);
      };
    },
    read,
    () => EMPTY,
  );
}
