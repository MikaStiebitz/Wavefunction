/**
 * Sounds for games, as data: a one-shot effect or a whole piece of music is a
 * handful of formulas plus numbers. The game renders them when it starts, so
 * it ships math instead of audio files. Used by the `wavefunction-audio`
 * package (JavaScript engines), the C# export (Unity, Godot .NET) and the MCP
 * server.
 */
import { formulaToCSharp, CSHARP_HELPERS } from "./math/csharp";
import { compile, makeRenderer } from "./math/parser";
import { isDrumLayer } from "./project";
import { paramValues as sfxParams, renderSfx, sfxById, type SfxPreset } from "./sfx";
import { parseForm, songById, songProject, type SongPreset } from "./songs";

/** A one-shot sound effect. */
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
  /** length of the loop in bars (1, 2 or 4) */
  loop: number;
  /** linear gain */
  gain: number;
  drum?: boolean;
  /** [start bar, length in bars] when the layer plays; omit to play the whole time */
  clips?: [number, number][];
}

/** A piece of music: layers that loop and come and go per bar. */
export interface MusicDef {
  kind: "music";
  bpm: number;
  bars: number;
  layers: MusicLayer[];
  /** loop the whole piece in the game */
  loop?: boolean;
  sections?: { name: string; start: number; bars: number }[];
}

export type GameSound = SfxDef | MusicDef;

/* ------------------------------------------------------------------ */
/* Rendering (same code in the browser, Node and the package)          */
/* ------------------------------------------------------------------ */

/** Render a sound to mono samples in -1..1. Throws on a bad formula. */
export function renderGameSound(def: GameSound, sampleRate = 44100, opts: { drums?: number } = {}): Float32Array {
  if (def.kind === "sfx") {
    const r = renderSfx(def.formula, def.params ?? {}, def.duration, sampleRate);
    if ("error" in r) throw new Error(r.error);
    return r.audio;
  }
  const drums = opts.drums ?? 1;
  const barLen = Math.round((sampleRate * 240) / def.bpm);
  const out = new Float32Array(barLen * def.bars);
  const ramp = 1 - Math.exp(-1 / (sampleRate * 0.004));
  for (const l of def.layers) {
    const vol = l.gain * (l.drum ? drums : 1);
    if (vol <= 0) continue;
    const c = compile(l.formula);
    if (!c.ok) throw new Error(`${l.name}: line ${c.line}, column ${c.col}: ${c.message}`);
    const loop = new Float32Array(barLen * l.loop);
    makeRenderer(c.code)(loop, 0, sampleRate, def.bpm, l.params ?? {});
    let g = 0;
    for (let b = 0; b < def.bars; b++) {
      const target = !l.clips || l.clips.some(([s, n]) => b >= s && b < s + n) ? 1 : 0;
      if (!target && g < 1e-4) {
        g = 0;
        continue;
      }
      const off = (b % l.loop) * barLen;
      for (let i = 0; i < barLen; i++) {
        g += (target - g) * ramp;
        out[b * barLen + i] += loop[off + i] * g * vol;
      }
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.95) {
    const k = 1 / Math.tanh(peak);
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]) * k * 0.92;
  } else if (peak > 0 && peak < 0.6) {
    const k = 0.8 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= k;
  }
  return out;
}

/** Seconds a sound lasts. */
export function gameSoundSeconds(def: GameSound) {
  return def.kind === "sfx" ? def.duration : (def.bars * 240) / def.bpm;
}

/* ------------------------------------------------------------------ */
/* From the app's presets                                              */
/* ------------------------------------------------------------------ */

export function sfxDef(p: SfxPreset, overrides: Record<string, number> = {}, duration?: number): SfxDef {
  return { kind: "sfx", formula: p.formula, params: { ...sfxParams(p.params), ...overrides }, duration: duration ?? p.duration };
}

/** A song (or one of its sections) as a MusicDef. */
export function musicDef(song: SongPreset, section?: string): MusicDef {
  const p = songProject(song);
  const s = p.song!;
  let from = 0;
  let bars = s.bars;
  if (section) {
    const sec = parseForm(song.form).find((x) => x.name === section);
    if (!sec) throw new Error(`"${song.name}" has no section "${section}". Sections: ${parseForm(song.form).map((x) => x.name).join(", ")}`);
    from = sec.start;
    bars = sec.bars;
  }
  const layers: MusicLayer[] = [];
  for (const l of [...p.decks.A.layers, ...p.decks.B.layers]) {
    if (l.mute) continue;
    const clips = (s.clips[l.id] ?? [])
      .map((c) => [Math.max(c.start, from) - from, Math.min(c.start + c.len, from + bars) - Math.max(c.start, from)] as [number, number])
      .filter(([, n]) => n > 0);
    if (!clips.length) continue;
    layers.push({
      name: l.name,
      formula: l.formula,
      params: Object.fromEntries(Object.entries(l.params).map(([k, v]) => [k, v.value])),
      loop: l.bars,
      gain: Math.round(l.volume * l.volume * 1000) / 1000,
      drum: isDrumLayer(l) || undefined,
      clips: clips.length === 1 && clips[0][0] === 0 && clips[0][1] === bars ? undefined : clips,
    });
  }
  const sections = section ? undefined : s.sections?.map((x) => ({ name: x.name, start: x.start, bars: x.bars }));
  // sections start on multiples of 4 bars, so loops stay in phase
  return { kind: "music", bpm: p.bpm, bars, layers, loop: true, ...(sections ? { sections } : {}) };
}

/** Resolve "coin", "sfx:coin", "song:boss" or "song:boss#phase2". */
export function presetSound(ref: string): GameSound {
  const [kind, rest] = ref.includes(":") ? (ref.split(":", 2) as [string, string]) : [sfxById(ref) ? "sfx" : "song", ref];
  if (kind === "sfx") {
    const p = sfxById(rest);
    if (!p) throw new Error(`Unknown sound effect "${rest}"`);
    return sfxDef(p);
  }
  const [id, section] = rest.split("#");
  const s = songById(id);
  if (!s) throw new Error(`Unknown song "${id}"`);
  return musicDef(s, section);
}

/* ------------------------------------------------------------------ */
/* Code generation                                                     */
/* ------------------------------------------------------------------ */

const ident = (s: string) => {
  const c = s.replace(/[^A-Za-z0-9]+(.)?/g, (_, ch: string | undefined) => (ch ? ch.toUpperCase() : "")).replace(/^[A-Z]/, (m) => m.toLowerCase());
  return /^[A-Za-z_]/.test(c) ? c : `s${c}`;
};

/** A TypeScript module with the sound definitions, for the wavefunction-audio package. */
export function tsModule(sounds: Record<string, GameSound>, importFrom = "wavefunction-audio"): string {
  const body = Object.entries(sounds)
    .map(([name, def]) => `  ${JSON.stringify(name)}: ${JSON.stringify(def, null, 2).replace(/\n/g, "\n  ")},`)
    .join("\n");
  return `// Generated by Wavefunction (https://github.com/) — every sound below is math, not an audio file.
// Edit a formula or a parameter and the game sounds different on the next start.
import type { SoundBank } from "${importFrom}";

export const sounds = {
${body}
} satisfies SoundBank;

export type SoundName = keyof typeof sounds;
`.replace("(https://github.com/) ", "");
}

/** A self-contained C# file: one render method per formula, plus Unity and Godot helpers. */
export function csharpFile(sounds: Record<string, GameSound>, className = "WavefunctionSounds", ns = "Wavefunction"): string {
  const methods: string[] = [];
  const api: string[] = [];
  const dict = (p?: Record<string, number>) =>
    p && Object.keys(p).length ? `new Dictionary<string, double> { ${Object.entries(p).map(([k, v]) => `{ "${k}", ${v} }`).join(", ")} }` : "null";
  for (const [name, def] of Object.entries(sounds)) {
    const base = formulaToCSharp("y = 0", name).method;
    if (def.kind === "sfx") {
      const m = formulaToCSharp(def.formula, `F ${name}`);
      methods.push(m.code);
      api.push(`    /// <summary>${name}: one-shot, ${def.duration} s</summary>
    public static float[] Render${base}(int sampleRate = 44100) => WfMix.OneShot(${m.method}, ${def.duration}, sampleRate, ${dict(def.params)});`);
    } else {
      const layers = def.layers.map((l, i) => {
        const m = formulaToCSharp(l.formula, `F ${name} ${i} ${l.name}`);
        methods.push(m.code);
        const clips = l.clips ? `new[] { ${l.clips.map(([s, n]) => `${s}, ${n}`).join(", ")} }` : "null";
        return `            new WfMix.Layer(${m.method}, ${l.loop}, ${l.gain}, ${l.drum ? "true" : "false"}, ${clips}, ${dict(l.params)}), // ${l.name.replace(/\n/g, " ")}`;
      });
      api.push(`    /// <summary>${name}: music, ${def.bpm} BPM, ${def.bars} bars (${Math.round(gameSoundSeconds(def))} s)${def.sections ? `. Sections: ${def.sections.map((s) => `${s.name} @${s.start}`).join(", ")}` : ""}</summary>
    public static float[] Render${base}(int sampleRate = 32000, double drums = 1) => WfMix.Music(${def.bpm}, ${def.bars}, sampleRate, drums, new[]
        {
${layers.join("\n")}
        });`);
    }
  }
  const names = Object.keys(sounds).map((n) => formulaToCSharp("y = 0", n).method);
  return `// Generated by Wavefunction. Every sound in this file is math, not an audio file:
// each one is rendered from its formula when the game asks for it.
// Works in Unity (AudioClip), Godot 4 .NET (AudioStreamWav) and any other C# engine (float[]).
using System;
using System.Collections.Generic;
#if UNITY_5_3_OR_NEWER
using UnityEngine;
#endif

namespace ${ns}
{
public static partial class ${className}
{
${api.join("\n\n")}

#if UNITY_5_3_OR_NEWER
${names
  .map((n) => {
    const def = sounds[Object.keys(sounds)[names.indexOf(n)]];
    const sr = def.kind === "music" ? 32000 : 44100;
    return `    static AudioClip _${n};
    /// <summary>The ${n} sound as an AudioClip, rendered once and cached.</summary>
    public static AudioClip ${n} { get { if (_${n} == null) _${n} = WfMix.ToClip("${n}", Render${n}(${sr}), ${sr}); return _${n}; } }`;
  })
  .join("\n")}
#endif

#if GODOT
${names
  .map((n) => {
    const def = sounds[Object.keys(sounds)[names.indexOf(n)]];
    const sr = def.kind === "music" ? 32000 : 44100;
    return `    public static Godot.AudioStreamWav ${n}Stream() => WfMix.ToStream(Render${n}(${sr}), ${sr}, ${def.kind === "music" ? "true" : "false"});`;
  })
  .join("\n")}
#endif

${methods.join("\n\n")}
}

/// <summary>Turns render methods into finished audio.</summary>
public static class WfMix
{
    public delegate void Render(float[] o, int offset, int sr, double bpm, Dictionary<string, double> P);

    public readonly struct Layer
    {
        public readonly Render Fn; public readonly int Loop; public readonly double Gain; public readonly bool Drum; public readonly int[] Clips; public readonly Dictionary<string, double> P;
        public Layer(Render fn, int loop, double gain, bool drum, int[] clips, Dictionary<string, double> p) { Fn = fn; Loop = loop; Gain = gain; Drum = drum; Clips = clips; P = p; }
        public bool On(int bar)
        {
            if (Clips == null) return true;
            for (int i = 0; i < Clips.Length; i += 2) if (bar >= Clips[i] && bar < Clips[i] + Clips[i + 1]) return true;
            return false;
        }
    }

    public static float[] OneShot(Render fn, double seconds, int sr, Dictionary<string, double> p)
    {
        var o = new float[Math.Max(1, (int)Math.Round(seconds * sr))];
        fn(o, 0, sr, 120, p);
        float peak = 0;
        foreach (var v in o) peak = Math.Max(peak, Math.Abs(v));
        int fade = Math.Min(o.Length >> 2, (int)Math.Round(sr * 0.004));
        for (int i = 0; i < fade; i++) o[o.Length - 1 - i] *= (float)i / fade;
        if (peak > 0.98f) for (int i = 0; i < o.Length; i++) o[i] = o[i] / peak * 0.95f;
        return o;
    }

    public static float[] Music(double bpm, int bars, int sr, double drums, Layer[] layers)
    {
        int barLen = (int)Math.Round(sr * 240 / bpm);
        var o = new float[barLen * bars];
        double ramp = 1 - Math.Exp(-1 / (sr * 0.004));
        foreach (var l in layers)
        {
            double vol = l.Gain * (l.Drum ? drums : 1);
            if (vol <= 0) continue;
            var loop = new float[barLen * l.Loop];
            l.Fn(loop, 0, sr, bpm, l.P);
            double g = 0;
            for (int b = 0; b < bars; b++)
            {
                double target = l.On(b) ? 1 : 0;
                if (target == 0 && g < 1e-4) { g = 0; continue; }
                int off = (b % l.Loop) * barLen;
                for (int i = 0; i < barLen; i++) { g += (target - g) * ramp; o[b * barLen + i] += (float)(loop[off + i] * g * vol); }
            }
        }
        float peak = 0;
        foreach (var v in o) peak = Math.Max(peak, Math.Abs(v));
        if (peak > 0.95f) { double k = 1 / Math.Tanh(peak); for (int i = 0; i < o.Length; i++) o[i] = (float)(Math.Tanh(o[i]) * k * 0.92); }
        else if (peak > 0 && peak < 0.6f) { float k = 0.8f / peak; for (int i = 0; i < o.Length; i++) o[i] *= k; }
        return o;
    }

#if UNITY_5_3_OR_NEWER
    public static AudioClip ToClip(string name, float[] data, int sr)
    {
        var clip = AudioClip.Create(name, data.Length, 1, sr, false);
        clip.SetData(data, 0);
        return clip;
    }
#endif

#if GODOT
    public static Godot.AudioStreamWav ToStream(float[] data, int sr, bool loop)
    {
        var bytes = new byte[data.Length * 2];
        for (int i = 0; i < data.Length; i++) { short s = (short)Math.Round(Math.Clamp(data[i], -1f, 1f) * 32767); bytes[2 * i] = (byte)(s & 255); bytes[2 * i + 1] = (byte)((s >> 8) & 255); }
        var w = new Godot.AudioStreamWav { Format = Godot.AudioStreamWav.FormatEnum.Format16Bits, MixRate = sr, Stereo = false, Data = bytes };
        if (loop) { w.LoopMode = Godot.AudioStreamWav.LoopModeEnum.Forward; w.LoopEnd = data.Length; }
        return w;
    }
#endif
}

${CSHARP_HELPERS}
}
`;
}

export { ident as soundIdent };
