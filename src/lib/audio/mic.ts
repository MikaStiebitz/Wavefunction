/**
 * Microphone capture on the engine's AudioContext.
 *
 * An AudioWorklet copies raw input frames together with the context frame
 * they were captured at, so a recording can be cut to exact transport times
 * (needed to line hummed notes up with the step grid).
 */

const WORKLET_SRC = `
class WfCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(4096); this.n = 0; this.start = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      if (this.n === 0) this.start = currentFrame;
      this.buf.set(ch, this.n);
      this.n += ch.length;
      if (this.n + 128 > this.buf.length) {
        this.port.postMessage({ frame: this.start, data: this.buf.slice(0, this.n) });
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("wf-capture", WfCapture);
`;

const loaded = new WeakSet<BaseAudioContext>();

interface Chunk {
  frame: number;
  data: Float32Array;
}

export class Mic {
  private chunks: Chunk[] = [];
  private keepFrom = Infinity;
  private analyser: AnalyserNode;
  private constructor(
    private ctx: AudioContext,
    private stream: MediaStream,
    private source: MediaStreamAudioSourceNode,
    private node: AudioWorkletNode,
    private sink: GainNode,
  ) {
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    source.connect(this.analyser);
    node.port.onmessage = (e: MessageEvent<Chunk>) => {
      if (e.data.frame + e.data.data.length >= this.keepFrom) this.chunks.push(e.data);
    };
  }

  static async open(ctx: AudioContext): Promise<Mic> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser has no microphone access.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true },
    });
    if (!loaded.has(ctx)) {
      const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      loaded.add(ctx);
    }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "wf-capture", { numberOfInputs: 1, numberOfOutputs: 1 });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(node).connect(sink).connect(ctx.destination);
    return new Mic(ctx, stream, source, node, sink);
  }

  /** Start keeping audio from context time `at` (default: now). */
  arm(at = this.ctx.currentTime) {
    this.chunks = [];
    this.keepFrom = Math.floor(at * this.ctx.sampleRate);
  }

  /** Audio between two context times (or from the arm point to now). */
  take(from?: number, to?: number): Float32Array {
    const sr = this.ctx.sampleRate;
    const a = from !== undefined ? Math.floor(from * sr) : this.keepFrom;
    const b = to !== undefined ? Math.floor(to * sr) : Math.floor(this.ctx.currentTime * sr);
    const out = new Float32Array(Math.max(0, b - a));
    for (const c of this.chunks) {
      for (let i = 0; i < c.data.length; i++) {
        const k = c.frame + i - a;
        if (k >= 0 && k < out.length) out[k] = c.data[i];
      }
    }
    return out;
  }

  level() {
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.min(1, Math.sqrt(s / buf.length) * 4);
  }

  close() {
    this.keepFrom = Infinity;
    this.stream.getTracks().forEach((t) => t.stop());
    this.source.disconnect();
    this.node.disconnect();
    this.sink.disconnect();
    this.analyser.disconnect();
  }
}
