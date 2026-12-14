/**
 * wavefunction-audio: game sounds and music as math.
 *
 * Ship formulas instead of audio files. Sounds are rendered when the game
 * starts (a few milliseconds for an effect), so tweaking a sound is changing a
 * number, and the download stays tiny.
 *
 *   import { createSounds } from "wavefunction-audio";
 *   import { sounds } from "./sounds"; // written by the Wavefunction MCP server
 *
 *   const sfx = createSounds(sounds);
 *   sfx.play("coin");
 *
 * Phaser:
 *
 *   import { addToPhaser } from "wavefunction-audio";
 *   addToPhaser(this, sounds);   // in preload() or create()
 *   this.sound.play("coin");
 */
import { gameSoundSeconds, renderGameSound, type GameSound, type MusicDef, type MusicLayer, type SfxDef } from "../../../src/lib/game";
import { compile } from "../../../src/lib/math/parser";
import { encodeWav16, SFX } from "../../../src/lib/sfx";

export type { GameSound, MusicDef, MusicLayer, SfxDef };
/** A set of named sounds, as written by the MCP server. */
export type SoundBank = Record<string, GameSound>;

export interface RenderOptions {
  /** Default 44100 for effects and 32000 for music. */
  sampleRate?: number;
  /** Drum level for music, 0..1.5. */
  drums?: number;
}

const rateFor = (def: GameSound, o?: RenderOptions) => o?.sampleRate ?? (def.kind === "music" ? 32000 : 44100);

/** Render a sound to mono samples (-1..1). */
export function render(def: GameSound, options?: RenderOptions): Float32Array {
  return renderGameSound(def, rateFor(def, options), { drums: options?.drums });
}

/** Render a sound as a 16-bit WAV file (for tools, tests or engines that want files after all). */
export function renderWav(def: GameSound, options?: RenderOptions): Uint8Array {
  return encodeWav16(render(def, options), rateFor(def, options));
}

/** Check a formula. Returns the parameter names it uses, or the error with its position. */
export function check(formula: string): { ok: true; params: string[] } | { ok: false; message: string; line: number; col: number } {
  const r = compile(formula);
  return r.ok ? { ok: true, params: r.params } : { ok: false, message: r.message, line: r.line, col: r.col };
}

export const seconds = gameSoundSeconds;

/** Render into a WebAudio AudioBuffer. */
export function toAudioBuffer(ctx: BaseAudioContext, def: GameSound, options?: RenderOptions): AudioBuffer {
  const sr = rateFor(def, options);
  const data = render(def, { ...options, sampleRate: sr });
  const buf = ctx.createBuffer(1, data.length, sr);
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return buf;
}

export interface PlayOptions {
  /** 0..1, default 1 */
  volume?: number;
  /** playback rate, 1 = as written. 1.06 is a semitone up. */
  rate?: number;
  /** loop it (music loops by default) */
  loop?: boolean;
  /** -1 left … 1 right */
  pan?: number;
}

export interface Playing {
  stop(fadeSeconds?: number): void;
  readonly source: AudioBufferSourceNode;
}

export interface SoundSet<N extends string> {
  readonly context: AudioContext;
  /** Play a sound. Renders it on first use if it wasn't rendered yet. */
  play(name: N, options?: PlayOptions): Playing;
  /** The rendered buffer, e.g. to hand to another engine. */
  buffer(name: N): AudioBuffer;
  /** Render everything now (call during a loading screen). */
  prepare(names?: N[]): void;
  /** Master volume 0..1 */
  volume: number;
}

/**
 * A set of sounds on a WebAudio context. Works with any web engine
 * (PixiJS, Three.js, Babylon, Kaplay, Excalibur, plain canvas…).
 */
export function createSounds<B extends SoundBank>(bank: B, options: RenderOptions & { context?: AudioContext } = {}): SoundSet<Extract<keyof B, string>> {
  type N = Extract<keyof B, string>;
  const ctx = options.context ?? new AudioContext();
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const cache = new Map<N, AudioBuffer>();
  const buffer = (name: N) => {
    let b = cache.get(name);
    if (!b) {
      const def = bank[name];
      if (!def) throw new Error(`No sound called "${name}"`);
      b = toAudioBuffer(ctx, def, options);
      cache.set(name, b);
    }
    return b;
  };
  return {
    context: ctx,
    buffer,
    prepare(names) {
      for (const n of names ?? (Object.keys(bank) as N[])) buffer(n);
    },
    get volume() {
      return master.gain.value;
    },
    set volume(v: number) {
      master.gain.value = v;
    },
    play(name, o = {}) {
      if (ctx.state === "suspended") void ctx.resume();
      const src = ctx.createBufferSource();
      src.buffer = buffer(name);
      src.playbackRate.value = o.rate ?? 1;
      src.loop = o.loop ?? (bank[name].kind === "music" && bank[name].loop !== false);
      const g = ctx.createGain();
      g.gain.value = o.volume ?? 1;
      const pan = ctx.createStereoPanner();
      pan.pan.value = o.pan ?? 0;
      src.connect(g).connect(pan).connect(master);
      src.start();
      return {
        source: src,
        stop(fade = 0.05) {
          const now = ctx.currentTime;
          g.gain.setTargetAtTime(0, now, Math.max(0.001, fade / 4));
          src.stop(now + fade);
        },
      };
    },
  };
}

/** The bits of a Phaser scene this needs (Phaser 3.60+ and Phaser 4, WebAudio sound manager). */
interface PhaserSceneLike {
  sound: { context?: AudioContext };
  cache: { audio: { add(key: string, data: unknown): unknown; exists(key: string): boolean } };
}

/**
 * Put every sound of a bank into a Phaser scene's audio cache, so
 * `this.sound.play("coin")` and `this.sound.add("theme", { loop: true })` work
 * as if you had loaded files. Needs Phaser's WebAudio sound manager (the default).
 */
export function addToPhaser(scene: PhaserSceneLike, bank: SoundBank, options?: RenderOptions): string[] {
  const ctx = scene.sound.context;
  if (!ctx) throw new Error("wavefunction-audio needs Phaser's WebAudio sound manager (audio: { disableWebAudio: false }).");
  const keys: string[] = [];
  for (const [key, def] of Object.entries(bank)) {
    if (!scene.cache.audio.exists(key)) scene.cache.audio.add(key, toAudioBuffer(ctx, def, options));
    keys.push(key);
  }
  return keys;
}

/** The ready-made effects from the Wavefunction SFX Lab, by id. */
export const presets: Record<string, SfxDef> = Object.fromEntries(
  SFX.map((p) => [p.id, { kind: "sfx", formula: p.formula, duration: p.duration, params: Object.fromEntries(Object.entries(p.params).map(([k, v]) => [k, v.value])) }]),
);
