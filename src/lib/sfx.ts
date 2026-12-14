/**
 * One-shot sound effects for games and apps. Each effect is a formula of t
 * (seconds since the sound started) plus named parameters. The same code runs
 * in the browser (SFX Lab) and in Node (the MCP server).
 */
import { compile, makeRenderer } from "./math/parser";

export interface SfxParam {
  value: number;
  min: number;
  max: number;
  label: string;
}

export type SfxGroup = "Pickups" | "Movement" | "Combat" | "Power" | "Interface" | "World";

export interface SfxPreset {
  id: string;
  name: string;
  group: SfxGroup;
  blurb: string;
  /** seconds */
  duration: number;
  formula: string;
  params: Record<string, SfxParam>;
}

const P = (value: number, min: number, max: number, label: string): SfxParam => ({ value, min, max, label });

export const SFX: SfxPreset[] = [
  {
    id: "coin",
    name: "Coin",
    group: "Pickups",
    blurb: "Two square-wave notes, the second a fourth higher.",
    duration: 0.45,
    formula: "p = t < gap ? pitch·t : pitch·gap + 1.335·pitch·(t - gap)\ny = 0.45·crush(sqr(p, duty), bits)·e^(-decay·t)",
    params: { pitch: P(988, 300, 2400, "Pitch"), gap: P(0.07, 0.02, 0.2, "Gap"), duty: P(0.5, 0.1, 0.5, "Duty"), decay: P(6, 1, 30, "Decay"), bits: P(4, 1, 8, "Bits") },
  },
  {
    id: "gem",
    name: "Gem",
    group: "Pickups",
    blurb: "A fast rising triangle arpeggio that sparkles.",
    duration: 0.5,
    formula: "c = (0, 7, 12, 19, 24)\nk = min(floor(t·speed), 4)\ny = 0.5·tri(pitch·2^(c[k]/12)·t)·e^(-decay·t)",
    params: { pitch: P(880, 200, 2000, "Pitch"), speed: P(32, 8, 60, "Speed"), decay: P(5, 1, 20, "Decay") },
  },
  {
    id: "heart",
    name: "Heart",
    group: "Pickups",
    blurb: "A warm two-note sine chime with vibrato.",
    duration: 0.7,
    formula: "f = t < 0.12 ? pitch : 1.5·pitch\ny = 0.5·sin(2π·f·t + depth·sin(2π·6t))·e^(-decay·t)",
    params: { pitch: P(660, 200, 1500, "Pitch"), depth: P(0.6, 0, 4, "Vibrato"), decay: P(4, 1, 15, "Decay") },
  },
  {
    id: "jump",
    name: "Jump",
    group: "Movement",
    blurb: "A square wave that slides up: the classic platformer hop.",
    duration: 0.3,
    formula: "p = pitch·t + slide·t²/2\ny = 0.4·sqr(p, duty)·e^(-decay·t)",
    params: { pitch: P(220, 60, 800, "Start pitch"), slide: P(2400, 0, 8000, "Slide up"), duty: P(0.25, 0.05, 0.5, "Duty"), decay: P(7, 1, 30, "Decay") },
  },
  {
    id: "land",
    name: "Land",
    group: "Movement",
    blurb: "A dull thud: low sine drop plus a puff of noise.",
    duration: 0.25,
    formula: "p = pitch·(1 - e^(-fall·t))/fall\ny = 0.8·sin(2π·p)·e^(-decay·t) + 0.25·noise(t·4000)·e^(-40t)",
    params: { pitch: P(160, 40, 400, "Pitch"), fall: P(18, 1, 60, "Fall"), decay: P(14, 4, 40, "Decay") },
  },
  {
    id: "footstep",
    name: "Footstep",
    group: "Movement",
    blurb: "A short low burst of held noise.",
    duration: 0.12,
    formula: "y = 0.7·noise(t·rate)·e^(-decay·t)",
    params: { rate: P(1500, 300, 6000, "Grit"), decay: P(45, 10, 120, "Decay") },
  },
  {
    id: "whoosh",
    name: "Whoosh",
    group: "Movement",
    blurb: "Smoothed noise that swells and fades, like a dash.",
    duration: 0.6,
    formula: "w = sin(π·min(t/len, 1))\ny = 0.7·snoise(t·rate)·w²",
    params: { rate: P(2500, 300, 9000, "Air"), len: P(0.5, 0.1, 2, "Length") },
  },
  {
    id: "laser",
    name: "Laser",
    group: "Combat",
    blurb: "An exponential pitch fall on a square wave. Pew.",
    duration: 0.35,
    formula: "p = pitch·(1 - e^(-fall·t))/fall\ny = 0.4·sqr(p, duty)·e^(-decay·t)",
    params: { pitch: P(1800, 300, 5000, "Pitch"), fall: P(14, 1, 50, "Fall"), duty: P(0.5, 0.05, 0.5, "Duty"), decay: P(5, 1, 30, "Decay") },
  },
  {
    id: "shoot",
    name: "Blaster",
    group: "Combat",
    blurb: "Noise crack over a falling saw.",
    duration: 0.3,
    formula: "p = pitch·(1 - e^(-fall·t))/fall\ny = (0.35·saw(p) + crack·noise(t·9000))·e^(-decay·t)",
    params: { pitch: P(900, 100, 3000, "Pitch"), fall: P(20, 1, 60, "Fall"), crack: P(0.35, 0, 1, "Noise"), decay: P(12, 2, 40, "Decay") },
  },
  {
    id: "hit",
    name: "Hit",
    group: "Combat",
    blurb: "A crunchy hurt sound: noise plus a square that drops.",
    duration: 0.25,
    formula: "p = pitch·t - slide·t²/2\ny = 0.5·(0.6·noise(t·3000) + sqr(p))·e^(-decay·t)",
    params: { pitch: P(320, 80, 1200, "Pitch"), slide: P(1200, 0, 4000, "Slide down"), decay: P(14, 3, 50, "Decay") },
  },
  {
    id: "explosion",
    name: "Explosion",
    group: "Combat",
    blurb: "Noise whose sample rate falls away, with a sub thump.",
    duration: 1.4,
    formula: "y = 0.75·noise(rate·t/(1 + fall·t))·e^(-decay·t) + 0.6·sin(2π·55t)·e^(-6t)",
    params: { rate: P(9000, 1000, 20000, "Rate"), fall: P(6, 0, 30, "Fall"), decay: P(2.6, 0.5, 10, "Decay") },
  },
  {
    id: "boing",
    name: "Boing",
    group: "Combat",
    blurb: "A sine whose pitch wobbles and settles.",
    duration: 0.6,
    formula: "y = 0.6·sin(2π·pitch·t + depth·sin(2π·rate·t)·e^(-3t))·e^(-decay·t)",
    params: { pitch: P(300, 80, 900, "Pitch"), depth: P(6, 0, 20, "Wobble"), rate: P(14, 2, 40, "Rate"), decay: P(4, 1, 15, "Decay") },
  },
  {
    id: "powerup",
    name: "Power-up",
    group: "Power",
    blurb: "A rising major arpeggio that climbs octaves.",
    duration: 0.8,
    formula: "c = (0, 4, 7)\nk = floor(t·speed)\nf = pitch·2^((c[k % 3] + 12·floor(k/3))/12)\ny = 0.35·crush(sqr(f·t), bits)·e^(-decay·t)",
    params: { pitch: P(330, 100, 900, "Pitch"), speed: P(20, 6, 50, "Speed"), decay: P(2, 0.3, 10, "Decay"), bits: P(4, 1, 8, "Bits") },
  },
  {
    id: "levelup",
    name: "Level up",
    group: "Power",
    blurb: "A short victory fanfare written as a list of notes.",
    duration: 1.1,
    formula: "c = (0, 4, 7, 12, 7, 12, 16)\nk = min(floor(t·speed), 6)\nf = pitch·2^(c[k]/12)\ny = 0.35·sqr(f·t, 0.25)·e^(-decay·mod(t, 1/speed))",
    params: { pitch: P(523, 200, 1000, "Pitch"), speed: P(10, 4, 20, "Speed"), decay: P(3, 0, 20, "Note decay") },
  },
  {
    id: "teleport",
    name: "Teleport",
    group: "Power",
    blurb: "FM shimmer sliding upward.",
    duration: 0.9,
    formula: "p = pitch·t + slide·t²/2\ny = 0.4·sin(2π·p + depth·sin(2π·3.5p))·sin(π·min(t/0.9, 1))",
    params: { pitch: P(200, 50, 1000, "Start pitch"), slide: P(1400, 0, 5000, "Slide up"), depth: P(2.5, 0, 10, "Shimmer") },
  },
  {
    id: "gameover",
    name: "Game over",
    group: "Power",
    blurb: "Four sad notes stepping down.",
    duration: 1.6,
    formula: "c = (7, 5, 3, 0)\nk = min(floor(t·speed), 3)\nf = pitch·2^(c[k]/12)\ny = 0.35·sqr(f·t, 0.5)·e^(-decay·mod(t, 1/speed))·(t < 4/speed + 0.3 ? 1 : 0)",
    params: { pitch: P(262, 100, 600, "Pitch"), speed: P(3.2, 1, 8, "Speed"), decay: P(1.5, 0, 10, "Note decay") },
  },
  {
    id: "blip",
    name: "Select",
    group: "Interface",
    blurb: "A tiny square blip for menus.",
    duration: 0.1,
    formula: "y = 0.4·sqr(pitch·t, 0.5)·e^(-decay·t)",
    params: { pitch: P(1500, 300, 4000, "Pitch"), decay: P(40, 5, 120, "Decay") },
  },
  {
    id: "click",
    name: "Click",
    group: "Interface",
    blurb: "A soft UI tick: noise and a high sine, gone in 20 ms.",
    duration: 0.05,
    formula: "y = 0.5·noise(t·12000)·e^(-decay·t) + 0.3·sin(2π·pitch·t)·e^(-200t)",
    params: { pitch: P(2000, 500, 6000, "Pitch"), decay: P(400, 100, 1200, "Decay") },
  },
  {
    id: "notify",
    name: "Notification",
    group: "Interface",
    blurb: "Two clean sine tones a fifth apart.",
    duration: 0.7,
    formula: "f = t < gap ? pitch : 1.5·pitch\ny = 0.4·sin(2π·f·t)·e^(-decay·mod(t, gap))·(1 - e^(-200t))",
    params: { pitch: P(880, 300, 2000, "Pitch"), gap: P(0.12, 0.05, 0.4, "Gap"), decay: P(5, 1, 20, "Decay") },
  },
  {
    id: "success",
    name: "Success",
    group: "Interface",
    blurb: "A gentle major arpeggio in sines.",
    duration: 0.8,
    formula: "c = (0, 4, 7, 12)\nk = min(floor(t·speed), 3)\ny = 0.35·sin(2π·pitch·2^(c[k]/12)·t)·e^(-decay·t)",
    params: { pitch: P(660, 200, 1500, "Pitch"), speed: P(14, 4, 30, "Speed"), decay: P(3, 0.5, 12, "Decay") },
  },
  {
    id: "error",
    name: "Error",
    group: "Interface",
    blurb: "Two low buzzy notes going down.",
    duration: 0.45,
    formula: "f = t < 0.15 ? pitch : 0.75·pitch\ny = 0.35·sqr(f·t, 0.3)·e^(-decay·mod(t, 0.15))",
    params: { pitch: P(220, 80, 600, "Pitch"), decay: P(6, 0, 30, "Decay") },
  },
  {
    id: "warning",
    name: "Warning",
    group: "Interface",
    blurb: "Pulsing triangle beeps.",
    duration: 0.8,
    formula: "y = 0.45·tri(pitch·t)·(sqr(t·rate, 0.55) + 1)/2·e^(-decay·t)",
    params: { pitch: P(660, 200, 1500, "Pitch"), rate: P(6, 2, 16, "Pulses/s"), decay: P(1.5, 0, 8, "Decay") },
  },
  {
    id: "door",
    name: "Door",
    group: "World",
    blurb: "A creak (slow FM) then a knock.",
    duration: 0.9,
    formula: "creak = 0.3·saw(pitch·t + 4·sin(2π·9t))·(t < 0.6 ? sin(π·t/0.6) : 0)\nknock = 0.8·sin(2π·90t)·e^(-30·max(t - 0.62, 0))·(t > 0.62 ? 1 : 0)\ny = creak + knock",
    params: { pitch: P(120, 40, 400, "Creak pitch") },
  },
  {
    id: "water",
    name: "Splash",
    group: "World",
    blurb: "Bright noise with a fast bubbly sine drop.",
    duration: 0.6,
    formula: "p = pitch·(1 - e^(-fall·t))/fall\ny = 0.4·noise(t·14000)·e^(-decay·t) + 0.4·sin(2π·p)·e^(-9t)",
    params: { pitch: P(1400, 300, 3000, "Bubble"), fall: P(9, 1, 30, "Drop"), decay: P(7, 1, 20, "Decay") },
  },
  {
    id: "engine",
    name: "Engine hum",
    group: "World",
    blurb: "A rough low loop; set the length to sustain it.",
    duration: 1.5,
    formula: "y = 0.4·drive(saw(pitch·t) + 0.5·sqr(pitch·0.5·t) + 0.3·snoise(t·300), grit)",
    params: { pitch: P(55, 20, 200, "Pitch"), grit: P(2, 0, 8, "Grit") },
  },
];

export const SFX_GROUPS: SfxGroup[] = ["Pickups", "Movement", "Combat", "Power", "Interface", "World"];

export function sfxById(id: string) {
  return SFX.find((s) => s.id === id);
}

export function paramValues(params: Record<string, SfxParam>) {
  return Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.value]));
}

/** Render a one-shot. Returns null with an error message when the formula is bad. */
export function renderSfx(
  formula: string,
  params: Record<string, number>,
  duration: number,
  sampleRate = 44100,
): { audio: Float32Array; peak: number } | { error: string } {
  const r = compile(formula);
  if (!r.ok) return { error: `Line ${r.line}, column ${r.col}: ${r.message}` };
  const len = Math.max(1, Math.round(Math.min(10, Math.max(0.01, duration)) * sampleRate));
  const audio = new Float32Array(len);
  try {
    makeRenderer(r.code)(audio, 0, sampleRate, 120, params);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The formula failed while rendering." };
  }
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const v = audio[i];
    if (!Number.isFinite(v)) audio[i] = 0;
    else peak = Math.max(peak, Math.abs(v));
  }
  // short fades so one-shots never click
  const fade = Math.min(len >> 2, Math.round(sampleRate * 0.004));
  for (let i = 0; i < fade; i++) {
    audio[len - 1 - i] *= i / fade;
  }
  if (peak > 0.98) for (let i = 0; i < len; i++) audio[i] = (audio[i] / peak) * 0.95;
  return { audio, peak };
}

/** Nudge every parameter by up to ±amount of its range. */
export function mutate(params: Record<string, SfxParam>, amount = 0.2, rnd = Math.random): Record<string, SfxParam> {
  const out: Record<string, SfxParam> = {};
  for (const [k, p] of Object.entries(params)) {
    const span = p.max - p.min;
    const v = Math.min(p.max, Math.max(p.min, p.value + (rnd() * 2 - 1) * span * amount));
    out[k] = { ...p, value: Math.round(v * 1000) / 1000 };
  }
  return out;
}

/** 16-bit PCM mono WAV. Works in the browser and in Node. */
export function encodeWav16(audio: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + audio.length * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + audio.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, audio.length * 2, true);
  for (let i = 0; i < audio.length; i++) {
    const s = Math.max(-1, Math.min(1, audio[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}
