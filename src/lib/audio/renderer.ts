/**
 * Renders formulas into sample buffers inside a Web Worker so that dragging a
 * slider never blocks the UI thread. Jobs are coalesced per layer: only the
 * newest request for a layer is ever rendered.
 */
import { HELPERS_SRC } from "../math/helpers";

export interface RenderJob {
  code: string;
  params: Record<string, number>;
  bpm: number;
  sr: number;
  length: number;
}

type Callback = (result: { data?: Float32Array; error?: string }) => void;

const WORKER_SRC = `
${HELPERS_SRC}
const fns = new Map();
self.onmessage = (e) => {
  if (e.data.type === "samples") { __setSamples(e.data.bank); return; }
  const { id, code, params, bpm, sr, length } = e.data;
  try {
    let fn = fns.get(code);
    if (!fn) {
      fn = new Function("H", code)(HELPERS);
      if (fns.size > 120) fns.clear();
      fns.set(code, fn);
    }
    const out = new Float32Array(length);
    fn(out, 0, sr, bpm, params);
    self.postMessage({ id, out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
`;

const TIMEOUT_MS = 5000;

class RenderService {
  private worker: Worker | null = null;
  private url: string | null = null;
  private queue = new Map<string, { job: RenderJob; cb: Callback }>();
  private busy: { id: string; cb: Callback; timer: ReturnType<typeof setTimeout> } | null = null;
  private bank: Record<number, Float32Array> = {};

  /** Replace the sample bank used by smp(). Data is copied into the worker. */
  setSamples(bank: Record<number, Float32Array>) {
    this.bank = bank;
    this.worker?.postMessage({ type: "samples", bank });
  }

  private spawn() {
    if (!this.url) {
      this.url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    }
    const w = new Worker(this.url);
    w.onmessage = (e: MessageEvent<{ id: string; out?: Float32Array; error?: string }>) => {
      const b = this.busy;
      if (!b || b.id !== e.data.id) return;
      clearTimeout(b.timer);
      this.busy = null;
      b.cb(e.data.out ? { data: e.data.out } : { error: e.data.error });
      this.pump();
    };
    this.worker = w;
    if (Object.keys(this.bank).length) w.postMessage({ type: "samples", bank: this.bank });
  }

  request(layerId: string, job: RenderJob, cb: Callback) {
    this.queue.set(layerId, { job, cb });
    this.pump();
  }

  cancel(layerId: string) {
    this.queue.delete(layerId);
  }

  private pump() {
    if (this.busy || !this.queue.size) return;
    if (!this.worker) this.spawn();
    const [id, { job, cb }] = this.queue.entries().next().value as [string, { job: RenderJob; cb: Callback }];
    this.queue.delete(id);
    const timer = setTimeout(() => {
      // The formula is too heavy: kill the worker and start fresh.
      this.worker?.terminate();
      this.worker = null;
      const b = this.busy;
      this.busy = null;
      b?.cb({ error: "This formula takes too long to compute. Try fewer sum terms." });
      this.pump();
    }, TIMEOUT_MS);
    this.busy = { id, cb, timer };
    this.worker!.postMessage({ id, ...job });
  }
}

let service: RenderService | null = null;
export function renderer() {
  if (!service) service = new RenderService();
  return service;
}

/** Min/max pairs per bucket, interleaved: [min0, max0, min1, max1, …]. */
export function computePeaks(data: Float32Array, buckets: number, from = 0, to = data.length): Float32Array {
  const out = new Float32Array(buckets * 2);
  const span = Math.max(1, to - from);
  for (let b = 0; b < buckets; b++) {
    const s = from + Math.floor((b / buckets) * span);
    const e = Math.max(s + 1, from + Math.floor(((b + 1) / buckets) * span));
    let mn = 1;
    let mx = -1;
    for (let i = s; i < e; i++) {
      const v = data[((i % data.length) + data.length) % data.length];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    out[b * 2] = mn;
    out[b * 2 + 1] = mx;
  }
  return out;
}
