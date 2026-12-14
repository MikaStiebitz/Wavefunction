/**
 * Wavefunction MCP server: lets an AI agent make sound effects and music loops
 * for games and apps from math formulas, and writes them as WAV files.
 *
 *   npm run mcp            # stdio server
 *   claude mcp add wavefunction -- npm --prefix /path/to/wavefunction run -s mcp
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FUNCTIONS } from "../src/lib/math/helpers";
import { compile, makeRenderer, VARIABLES } from "../src/lib/math/parser";
import { encodeWav16, mutate, paramValues, renderSfx, SFX, SFX_GROUPS, sfxById, type SfxParam } from "../src/lib/sfx";
import { csharpFile, presetSound, tsModule, type GameSound } from "../src/lib/game";
import { formulaToCSharp } from "../src/lib/math/csharp";
import { mixSong, parseForm, projectFromSong, SONGS, songSeconds } from "../src/lib/songs";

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
  "make_music",
  {
    title: "Make music",
    description:
      "Render music to WAV for a game, app, video or set: a whole arranged song (intro, build-ups, drops, breakdowns, outro), one section of it as a seamless loop, or a single formula. Call with no arguments to list the songs (club, game themes, battle music, background and ambient) with their sections.",
    inputSchema: {
      song: z.string().optional().describe("Song id from the list this tool returns when called without arguments"),
      section: z
        .string()
        .optional()
        .describe("Render only this section (e.g. drop2, theme1, b) as a loop. Omit for the whole song"),
      formula: z.string().optional().describe("Instead of a song: a formula; beat, bar, step, tb and ts follow the tempo"),
      bpm: z.number().min(40).max(220).optional().describe("Tempo for a formula (songs keep their own tempo)"),
      bars: z.number().int().min(1).max(64).optional().describe("Length in bars for a formula or a section loop"),
      name: z.string().optional(),
      out_dir: z.string().optional(),
    },
  },
  async ({ song, section, formula, bpm, bars, name, out_dir }) => {
    const sr = 44100;
    if (!song && !formula) {
      return text(
        JSON.stringify(
          SONGS.map((s) => ({
            id: s.id,
            name: s.name,
            category: s.category,
            genre: s.genre,
            mood: s.mood,
            bpm: s.bpm,
            seconds: Math.round(songSeconds(s)),
            sections: parseForm(s.form).map((x) => `${x.name} (${x.bars} bars)`),
            description: s.blurb,
          })),
          null,
          2,
        ),
      );
    }
    if (formula) {
      const c = compile(formula);
      if (!c.ok) return { ...text(`Formula error at line ${c.line}, column ${c.col}: ${c.message}`), isError: true };
      const tempo = bpm ?? 124;
      const len = bars ?? 4;
      const audio = new Float32Array(Math.round((sr * 240 * len) / tempo));
      makeRenderer(c.code)(audio, 0, sr, tempo, {});
      const file = await save(out_dir, name ?? "loop", normalize(audio), sr);
      return text(JSON.stringify({ file, bpm: tempo, bars: len, seconds: audio.length / sr }, null, 2));
    }
    const s = SONGS.find((x) => x.id === song);
    if (!s) return { ...text(`Unknown song "${song}". Call make_music with no arguments to list them.`), isError: true };
    const project = projectFromSong(s);
    const sections = project.song!.sections!;
    let from = 0;
    let len = project.song!.bars;
    if (section) {
      const sec = sections.find((x) => x.name === section);
      if (!sec) return { ...text(`"${s.id}" has no section "${section}". Sections: ${sections.map((x) => x.name).join(", ")}`), isError: true };
      from = sec.start;
      len = bars ?? sec.bars;
    }
    const audio = mixSong(project, sr, from, len);
    const file = await save(out_dir, name ?? (section ? `${s.id}-${section}` : s.id), normalize(audio), sr);
    return text(
      JSON.stringify(
        { file, song: s.name, genre: s.genre, bpm: s.bpm, section: section ?? "whole song", bars: len, seconds: Math.round((audio.length / sr) * 10) / 10 },
        null,
        2,
      ),
    );
  },
);

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME = path.join(REPO, "packages", "wavefunction-audio");

const soundInput = z.object({
  name: z.string().describe("Name the game uses, e.g. coin, jump, bossTheme"),
  preset: z
    .string()
    .optional()
    .describe('An SFX preset id ("coin", "laser"…), "song:<id>" for a whole song or "song:<id>#<section>" for one part as a loop, e.g. "song:boss#phase2"'),
  formula: z.string().optional().describe("Your own one-shot formula (t = seconds). Overrides the preset's formula"),
  params: z.record(z.string(), z.number()).optional().describe("Parameter values for an effect"),
  duration: z.number().min(0.01).max(10).optional().describe("Seconds, for effects"),
});

server.registerTool(
  "add_sounds_to_game",
  {
    title: "Put sounds into a game, as math",
    description: `Adds sound effects and music to a game project as formulas, not audio files. The game renders them at startup.
- phaser / web: writes a sounds module plus the small wavefunction-audio runtime (vendored, no install needed). Phaser: addToPhaser(this, sounds) then this.sound.play("coin"). Other web engines: createSounds(sounds).play("coin").
- unity: writes Assets/Wavefunction/WavefunctionSounds.cs. Use WavefunctionSounds.Coin (an AudioClip), e.g. audioSource.PlayOneShot(WavefunctionSounds.Coin).
- godot: writes WavefunctionSounds.cs for Godot 4 .NET. Use WavefunctionSounds.CoinStream() as an AudioStream.
Sounds are kept in wavefunction.sounds.json in the project, so calling this again adds to the set or replaces sounds by name. Design sounds first with make_sfx / make_music (they write WAVs to listen to), then pass the same preset, formula and params here.`,
    inputSchema: {
      engine: z.enum(["phaser", "web", "unity", "godot"]),
      project_dir: z.string().describe("Absolute path to the game project"),
      sounds: z.array(soundInput).min(1).max(64),
      out_file: z.string().optional().describe("Where to write the generated file, relative to project_dir. Defaults: src/sounds.ts, Assets/Wavefunction/WavefunctionSounds.cs, WavefunctionSounds.cs"),
      remove: z.array(z.string()).optional().describe("Names to take out of the set"),
    },
  },
  async ({ engine, project_dir, sounds, out_file, remove }) => {
    const root = path.resolve(project_dir);
    if (!existsSync(root)) return { ...text(`${root} doesn't exist.`), isError: true };
    const manifest = path.join(root, "wavefunction.sounds.json");
    const bank: Record<string, GameSound> = existsSync(manifest) ? JSON.parse(await readFile(manifest, "utf8")) : {};
    for (const r of remove ?? []) delete bank[r];
    const csharp = engine === "unity" || engine === "godot";
    for (const s of sounds) {
      let def: GameSound;
      try {
        if (s.preset) def = presetSound(s.preset);
        else if (s.formula) def = { kind: "sfx", formula: s.formula, params: {}, duration: s.duration ?? 1 };
        else return { ...text(`${s.name}: give a preset or a formula.`), isError: true };
      } catch (e) {
        return { ...text(`${s.name}: ${(e as Error).message}`), isError: true };
      }
      if (def.kind === "sfx") {
        if (s.formula) def.formula = s.formula;
        def.params = { ...def.params, ...(s.params ?? {}) };
        if (s.duration) def.duration = s.duration;
      }
      const formulas = def.kind === "sfx" ? [def.formula] : def.layers.map((l) => l.formula);
      for (const f of formulas) {
        const c = compile(f);
        if (!c.ok) return { ...text(`${s.name}: line ${c.line}, column ${c.col}: ${c.message}`), isError: true };
        if (csharp) {
          try {
            formulaToCSharp(f, s.name);
          } catch (e) {
            return { ...text(`${s.name}: ${(e as Error).message}`), isError: true };
          }
        }
      }
      bank[s.name] = def;
    }
    await writeFile(manifest, JSON.stringify(bank, null, 2) + "\n");
    const written = [path.relative(root, manifest)];
    const names = Object.keys(bank);
    const pascal = (n: string) => formulaToCSharp("y = 0", n).method;

    if (csharp) {
      const target = path.join(root, out_file ?? (engine === "unity" ? "Assets/Wavefunction/WavefunctionSounds.cs" : "WavefunctionSounds.cs"));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, csharpFile(bank));
      written.push(path.relative(root, target));
      const first = pascal(names[0]);
      const usage =
        engine === "unity"
          ? `using Wavefunction;\n…\naudioSource.PlayOneShot(WavefunctionSounds.${first});\n// music: audioSource.clip = WavefunctionSounds.<Name>; audioSource.loop = true; audioSource.Play();\n// raw samples: WavefunctionSounds.Render${first}(44100)`
          : `using Wavefunction;\n…\nplayer.Stream = WavefunctionSounds.${first}Stream();\nplayer.Play();`;
      return text(`Wrote ${written.join(", ")}.\nSounds: ${names.map((n) => `${n} → ${pascal(n)}`).join(", ")}\n\nUse it:\n${usage}`);
    }

    // web engines: vendor the runtime next to the sounds module
    if (!existsSync(path.join(RUNTIME, "dist", "index.js"))) execFileSync("node", ["build.mjs"], { cwd: RUNTIME, stdio: "ignore" });
    const target = path.join(root, out_file ?? "src/sounds.ts");
    const vendor = path.join(path.dirname(target), "vendor", "wavefunction-audio");
    await mkdir(vendor, { recursive: true });
    for (const f of ["index.js", "index.d.ts"]) await copyFile(path.join(RUNTIME, "dist", f), path.join(vendor, f));
    const js = target.endsWith(".js");
    const src = tsModule(bank, "./vendor/wavefunction-audio/index.js");
    await writeFile(
      target,
      js
        ? src
            .replace(/^import type .*\n/m, "")
            .replace(" satisfies SoundBank", "")
            .replace(/\nexport type SoundName.*\n/, "\n")
            .replace("export const sounds", '/** @type {import("./vendor/wavefunction-audio/index.js").SoundBank} */\nexport const sounds')
        : src,
    );
    written.push(path.relative(root, target), path.relative(root, vendor) + "/");
    const imp = `import { ${engine === "phaser" ? "addToPhaser" : "createSounds"} } from "./vendor/wavefunction-audio/index.js";\nimport { sounds } from "./${path.basename(target).replace(/\.ts$/, ".js")}";`;
    const usage =
      engine === "phaser"
        ? `${imp}\n\n// in a scene's create():\naddToPhaser(this, sounds);\nthis.sound.play("${names[0]}");`
        : `${imp}\n\nconst sfx = createSounds(sounds);\nsfx.play("${names[0]}");`;
    return text(
      `Wrote ${written.join(", ")}.\nSounds: ${names.join(", ")}\n\nUse it (adjust the import paths to where you use it):\n${usage}\n\nOnce wavefunction-audio is on npm you can import from "wavefunction-audio" instead of the vendored copy.`,
    );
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
  else if (peak > 0 && peak < 0.6) for (let i = 0; i < a.length; i++) a[i] *= 0.85 / peak;
  return a;
}

await server.connect(new StdioServerTransport());
