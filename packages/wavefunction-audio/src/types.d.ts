/** A one-shot sound effect: a formula of t (seconds) plus parameters. */
export interface SfxDef {
  kind: "sfx";
  formula: string;
  params?: Record<string, number>;
  /** seconds */
  duration: number;
}
export interface MusicLayer {
  name: string;
  formula: string;
  params?: Record<string, number>;
  /** loop length in bars (1, 2 or 4) */
  loop: number;
  /** linear gain */
  gain: number;
  drum?: boolean;
  /** [start bar, length] ranges when the layer plays; omitted = always */
  clips?: [number, number][];
}
/** Music: layers that loop and come and go per bar. */
export interface MusicDef {
  kind: "music";
  bpm: number;
  bars: number;
  layers: MusicLayer[];
  loop?: boolean;
  sections?: { name: string; start: number; bars: number }[];
}
export type GameSound = SfxDef | MusicDef;
export type SoundBank = Record<string, GameSound>;

export interface RenderOptions {
  /** default 44100 for effects, 32000 for music */
  sampleRate?: number;
  /** drum level for music, 0..1.5 */
  drums?: number;
}
export interface PlayOptions {
  volume?: number;
  /** playback rate; 1.06 ≈ one semitone up */
  rate?: number;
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
  play(name: N, options?: PlayOptions): Playing;
  buffer(name: N): AudioBuffer;
  prepare(names?: N[]): void;
  volume: number;
}

/** Render a sound to mono samples in -1..1. */
export function render(def: GameSound, options?: RenderOptions): Float32Array;
/** Render a sound as a 16-bit WAV file. */
export function renderWav(def: GameSound, options?: RenderOptions): Uint8Array;
/** Check a formula: its parameter names, or the error and where it is. */
export function check(formula: string): { ok: true; params: string[] } | { ok: false; message: string; line: number; col: number };
/** Length of a sound in seconds. */
export function seconds(def: GameSound): number;
/** Render into a WebAudio AudioBuffer. */
export function toAudioBuffer(ctx: BaseAudioContext, def: GameSound, options?: RenderOptions): AudioBuffer;
/** A set of playable sounds on a WebAudio context (any web engine). */
export function createSounds<B extends SoundBank>(bank: B, options?: RenderOptions & { context?: AudioContext }): SoundSet<Extract<keyof B, string>>;
/** Put a bank into a Phaser scene's audio cache so this.sound.play(key) works. */
export function addToPhaser(
  scene: { sound: { context?: AudioContext }; cache: { audio: { add(key: string, data: unknown): unknown; exists(key: string): boolean } } },
  bank: SoundBank,
  options?: RenderOptions,
): string[];
/** The ready-made effects from the Wavefunction SFX Lab, by id. */
export const presets: Record<string, SfxDef>;
