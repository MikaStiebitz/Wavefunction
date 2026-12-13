"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { engine, waveBus } from "./audio/engine";

/* ---------- one shared animation-frame loop ---------- */

type FrameCb = (time: number) => void;
const subscribers = new Set<FrameCb>();
let raf = 0;
function loop(t: number) {
  subscribers.forEach((cb) => cb(t));
  raf = subscribers.size ? requestAnimationFrame(loop) : 0;
}

export function useFrame(cb: FrameCb, active = true) {
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(() => {
    if (!active) return;
    const fn: FrameCb = (t) => ref.current(t);
    subscribers.add(fn);
    if (!raf) raf = requestAnimationFrame(loop);
    return () => {
      subscribers.delete(fn);
    };
  }, [active]);
}

/* ---------- engine state ---------- */

export function useTransport() {
  return useSyncExternalStore(
    (cb) => engine.subscribe(cb),
    () => (engine.playing ? 1 : 0) | (engine.recording ? 2 : 0),
    () => 0,
  );
}

export function useWave(id: string | null) {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!id) return () => {};
      const off = waveBus.subscribe(id, cb);
      return () => {
        off();
      };
    },
    [id],
  );
  return useSyncExternalStore(
    subscribe,
    () => (id ? waveBus.get(id) : null),
    () => null,
  );
}

export function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(prefers-reduced-motion: reduce)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function useMounted() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/** Canvas sized to its CSS box at device pixel ratio. */
export function useCanvasSize(ref: React.RefObject<HTMLCanvasElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = el.clientWidth;
      const h = el.clientHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      setSize({ w, h, dpr });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}
