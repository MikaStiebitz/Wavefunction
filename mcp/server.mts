/**
 * Wavefunction MCP server: lets an AI agent make sound effects and music loops
 * for games and apps from math formulas, and writes them as WAV files.
 *
 *   npm run mcp            # stdio server
 *   claude mcp add wavefunction -- npm --prefix /path/to/wavefunction run -s mcp
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FUNCTIONS } from "../src/lib/math/helpers";
import { compile, makeRenderer, VARIABLES } from "../src/lib/math/parser";
import { encodeWav16, mutate, paramValues, renderSfx, SFX, SFX_GROUPS, sfxById, type SfxParam } from "../src/lib/sfx";
import { dropLayers, projectFromSong, SONGS } from "../src/lib/songs";

const OUT_DIR = process.env.WAVEFUNCTION_OUT ?? path.resolve(process.cwd(), "sfx-out");

const server = new McpServer({ name: "wavefunction", version: "1.0.0" });

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sound";
}

async function save(dir: string | undefined, name: string, audio: Float32Array, sr: number) {
  const folder = path.resolve(dir ?? OUT_DIR);
  await mkdir(folder, { recursive: true });
  const file = path.join(folder, `${slug(name)}.wav`);
  await writeFile(file, encodeWav16(audio, sr));
  return file;
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

server.registerTool(
  "list_sfx_presets",
  {
    title: "List sound effect presets",
    description:
      "List Wavefunction's one-shot sound effect presets for games and apps (coin, jump, laser, explosion, UI clicks…), with their formulas and tweakable parameters.",
    inputSchema: { group: z.enum(SFX_GROUPS as [string, ...string[]]).optional().describe("Only list one group") },
  },
  async ({ group }) => {
    const list = SFX.filter((s) => !group || s.group === group).map((s) => ({
      id: s.id,
      name: s.name,
      group: s.group,
      description: s.blurb,
      duration: s.duration,
      formula: s.formula,
      params: Object.fromEntries(Object.entries(s.params).map(([k, p]) => [k, { label: p.label, default: p.value, min: p.min, max: p.max }])),
    }));
    return text(JSON.stringify(list, null, 2));
  },
);

server.registerTool(
  "make_sfx",
  {
    title: "Make a sound effect",
    description:
      "Render a one-shot sound effect to WAV. Start from a preset (see list_sfx_presets) and override parameters, or pass your own formula in Wavefunction's math language (see formula_reference). Set variations > 1 to get several randomized takes. Returns the file paths.",
    inputSchema: {
      preset: z.string().optional().describe("Preset id, e.g. coin, jump, laser, explosion, click"),
      formula: z.string().optional().describe("Custom formula; the last line is the sound y in -1..1 and t is seconds"),
      params: z.record(z.string(), z.number()).optional().describe("Parameter values, e.g. {\"pitch\": 1200, \"decay\": 8}"),
      duration: z.number().min(0.01).max(10).optional().describe("Seconds"),
      name: z.string().optional().describe("File name without extension"),
      variations: z.number().int().min(1).max(12).optional().describe("How many randomized takes to render"),
      amount: z.number().min(0).max(1).optional().describe("How far variations wander, 0..1 of each range (default 0.2)"),
      sample_rate: z.number().int().min(8000).max(96000).optional().describe("Default 44100. Use 22050 or 11025 for a crunchier retro sound"),
      out_dir: z.string().optional().describe(`Folder for the WAV files (default ${OUT_DIR})`),
    },
  },
  async ({ preset, formula, params, duration, name, variations = 1, amount = 0.2, sample_rate = 44100, out_dir }) => {
    const base = preset ? sfxById(preset) : undefined;
    if (preset && !base) return { ...text(`Unknown preset "${preset}". Call list_sfx_presets for the ids.`), isError: true };
    const src = formula ?? base?.formula;
    if (!src) return { ...text("Give a preset id or a formula."), isError: true };
    const compiled = compile(src);
    if (!compiled.ok) return { ...text(`Formula error at line ${compiled.line}, column ${compiled.col}: ${compiled.message}`), isError: true };

    // parameter table: preset ranges, then any extra names the formula uses
    const table: Record<string, SfxParam> = { ...(base?.params ?? {}) };
    for (const p of compiled.params) if (!table[p]) table[p] = { value: 1, min: 0, max: 2, label: p };
    for (const [k, v] of Object.entries(params ?? {})) {
      if (table[k]) table[k] = { ...table[k], value: v, min: Math.min(table[k].min, v), max: Math.max(table[k].max, v) };
    }
    const dur = duration ?? base?.duration ?? 1;
    const stem = name ?? base?.id ?? "custom";
    const results: { file: string; params: Record<string, number>; peak: number }[] = [];
    for (let i = 0; i < variations; i++) {
      const take = i === 0 ? table : mutate(table, amount);
      const values = paramValues(take);
      const r = renderSfx(src, values, dur, sample_rate);
      if ("error" in r) return { ...text(r.error), isError: true };
      if (r.peak < 0.001) return { ...text("That renders as silence. Check the formula's last line and the parameters."), isError: true };
      const file = await save(out_dir, variations > 1 ? `${stem}-${i + 1}` : stem, r.audio, sample_rate);
      results.push({ file, params: values, peak: Math.round(r.peak * 100) / 100 });
    }
    return text(JSON.stringify({ formula: src, duration: dur, sample_rate, files: results }, null, 2));
  },
);

server.registerTool(
  "make_music_loop",
  {
    title: "Make a music loop",
    description:
      "Render a seamless music loop to WAV for game or app background music. Either pick one of Wavefunction's songs (techno, synthwave, chiptune, lo-fi, ambient…; omit both inputs to list them) or pass a single formula with a tempo.",
    inputSchema: {
      song: z.string().optional().describe("Song id from the list this tool returns when called without arguments"),
      formula: z.string().optional().describe("A formula; beat, bar, step, tb and ts follow the tempo"),
      bpm: z.number().min(40).max(220).optional(),
      bars: z.number().int().min(1).max(32).optional().describe("Loop length in bars (default 4)"),
      name: z.string().optional(),
      out_dir: z.string().optional(),
    },
  },
  async ({ song, formula, bpm, bars = 4, name, out_dir }) => {
    const sr = 44100;
    if (!song && !formula) {
      return text(JSON.stringify(SONGS.map((s) => ({ id: s.id, name: s.name, genre: s.genre, bpm: s.bpm, description: s.blurb })), null, 2));
    }
    if (formula) {
      const c = compile(formula);
      if (!c.ok) return { ...text(`Formula error at line ${c.line}, column ${c.col}: ${c.message}`), isError: true };
      const tempo = bpm ?? 124;
      const audio = new Float32Array(Math.round((sr * 240 * bars) / tempo));
      makeRenderer(c.code)(audio, 0, sr, tempo, {});
      const file = await save(out_dir, name ?? "loop", normalize(audio), sr);
      return text(JSON.stringify({ file, bpm: tempo, bars, seconds: audio.length / sr }, null, 2));
    }
    const s = SONGS.find((x) => x.id === song);
    if (!s) return { ...text(`Unknown song "${song}". Call make_music_loop with no arguments to list them.`), isError: true };
    const project = projectFromSong(s);
    const tempo = bpm ?? s.bpm;
    const barLen = Math.round((sr * 240) / tempo);
    const mixBuf = new Float32Array(barLen * bars);
    for (const l of dropLayers(project)) {
      const c = compile(l.formula);
      if (!c.ok) continue;
      const one = new Float32Array(barLen * l.bars);
      makeRenderer(c.code)(one, 0, sr, tempo, Object.fromEntries(Object.entries(l.params).map(([k, v]) => [k, v.value])));
      const g = l.volume * l.volume;
      for (let i = 0; i < mixBuf.length; i++) mixBuf[i] += one[i % one.length] * g;
    }
    const file = await save(out_dir, name ?? s.id, normalize(mixBuf), sr);
    return text(JSON.stringify({ file, song: s.name, genre: s.genre, bpm: tempo, bars, seconds: mixBuf.length / sr }, null, 2));
  },
);

server.registerTool(
  "formula_reference",
  {
    title: "Formula language reference",
    description: "Everything you can write in a Wavefunction formula: variables, functions and syntax, with examples.",
    inputSchema: {},
  },
  async () =>
    text(
      [
        "Wavefunction formulas: one definition per line, the last line is the sound (aim for -1..1).",
        "Syntax: + - · * / ^ (power), implicit multiplication (2πt), a < b ? x : y, lists c = (0, 4, 7) indexed with c[k], bitwise & | << >>.",
        "Any unknown name (pitch, decay, …) becomes a parameter.",
        "",
        "Variables:",
        ...Object.entries(VARIABLES).map(([k, v]) => `  ${k}: ${v}`),
        "",
        "Functions:",
        ...Object.entries(FUNCTIONS)
          .filter(([k]) => !k.startsWith("smp"))
          .map(([k, v]) => `  ${k}: ${v.doc}`),
        "",
        "Examples:",
        "  Laser:  p = 1800·(1 - e^(-14t))/14 \\n y = 0.4·sqr(p)·e^(-5t)",
        "  Coin:   p = t < 0.07 ? 988t : 69 + 1319(t - 0.07) \\n y = 0.45·sqr(p)·e^(-6t)",
        "  Kick loop (with bpm): y = sin(2π·(49tb + 6.5(1 - e^(-26tb))))·e^(-6.5tb)",
      ].join("\n"),
    ),
);

function normalize(a: Float32Array) {
  let peak = 0;
  for (const v of a) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.95) for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] / peak) * 0.9;
  return a;
}

await server.connect(new StdioServerTransport());
