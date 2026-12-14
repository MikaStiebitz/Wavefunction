# Wavefunction

**Equations that drop.** A techno studio in the browser where every sound is a math function.

Each layer is a formula `y(t)` that is evaluated for every sample of its loop. Layers sit on two decks, the decks meet at a crossfader, and everything you hear is drawn as a curve: as a LaTeX formula, as a plot with a dot riding along it, and as a field of 3D particles.

You don't need to write math to use it. The **Sound Designer** gives you instruments, a 16-step grid and knobs, and writes a readable formula for you as you turn them. Switch to **Formula** to read it, tweak it, or start from scratch.

## Getting started

Requires Node.js 20.9 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The landing page is at `/`, the studio at `/studio` and the SFX Lab at `/sfx`. Press **Space** to play.

```bash
npm run build && npm start
```

## What's inside

| Area | What it does |
| --- | --- |
| Studio | Two decks with up to 8 layers each, mute/solo, volume, 3-band EQ with kill, bipolar HP/LP filter, crossfader with 4-bar glides, master compressor and limiter |
| Sound Designer | 15 instruments (kick, snare, clap, hat, tom, rim, cymbal, perc, bass, 808, lead, pluck, chord, pad, sampler). Drum grid you can paint, a piano roll with drag-to-draw, move and resize, a velocity lane, swing, and macro knobs; outputs plain formula text |
| Your sounds | Upload audio (drop files on a deck or use Upload) or record from the microphone. Samples are trimmed, normalized and stored in IndexedDB; formulas play them with `smp(slot, t)` |
| Hum it | Hum a melody over one loop; YIN pitch detection turns it into notes in the piano roll |
| Song mode | A clip timeline per layer, snapped to bars: draw, move, Alt-drag to copy, resize, delete. Sketch an arrangement from your decks, export the whole song as WAV |
| Songs | 18 complete tracks (techno, acid, dub, house, breaks, drum & bass, trance, synthwave, lo-fi, chiptune, ambient, …) to preview and open |
| Library | Search, categories, preview any sound before adding it, drag sounds onto decks or the timeline |
| SFX Lab | 25 one-shot effects for games and apps (coin, jump, laser, explosion, UI sounds…), each a formula with knobs. Retro sample rates and WAV export |
| MCP server | Lets an AI agent generate sound effects and music loops as WAV files (see below) |
| Landing | “Play the surface”: the 3D surface becomes an instrument that reads the function under your pointer |
| Formula editor | Live compile while you type, error position by line and column (the last working version keeps playing), unknown names become sliders |
| Visuals | Three.js particle lanes per layer with bloom, FFT ring and click-to-select; function plot with loop, beat and 30 ms zoom; KaTeX rendering |
| Output | Record what you play (WebM, or M4A in Safari), export 8 bars as WAV, share the whole set as a link |
| Persistence | The set is saved in `localStorage`; share links carry it in the URL hash |

## The formula language

One definition per line, the last line is the sound. Multiplication can be implicit (`2πt`, `49(u + 1)`).

```text
h = (0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3)
u = ts + h[step]·15/bpm
p = 49·(u + 5·(1 − e^(−26u))/26)
y = 0.95·drive(sin(2π·p)·e^(−6.5u), 3.4)
```

**Variables:** `t` seconds, `x` and `beat` beats, `bar`, `step` (16th notes), `tb` time since the beat, `ts` time since the step, `t8` time since the 8th, `n` sample index, `T` an 8 kHz counter for bytebeat, `bpm`, `sr`. Constants: `pi`/`π`, `tau`/`τ`, `e`.

**Syntax:** `+ − · / ^ %`, comparisons, `cond ? a : b` (shown as a piecewise function), bitwise `& | << >>` and `xor(a, b)` for bytebeat, `⌊x⌋`, `⌈x⌉`, `|x|`, `{x}` for the fractional part, tuples `c = (0, 3, 7)` indexed with `c[i]` (wraps around), `sum(k, 1, N, expr)`.

**Functions:** the usual `sin cos tan exp log sqrt abs floor min max pow …` plus sound helpers: `sine tri saw sqr` (x in cycles), `noise snoise`, `env(t, attack, decay)`, `mtof`, `mix`, `clamp`, `drive`, `fold`, `crush`. The cheat sheet inside the editor lists them all.

Any name that isn't a variable or function becomes a parameter with its own slider.

## MCP server for game and app sounds

`mcp/server.mts` is a stdio MCP server built on the same formula engine. Add it to Claude Code:

```bash
claude mcp add wavefunction -- npm --prefix /path/to/wavefunction run -s mcp
```

The repo also has a `.mcp.json`, so Claude Code offers the server when you open this folder.

| Tool | What it does |
| --- | --- |
| `list_sfx_presets` | Every effect with its formula and parameter ranges |
| `make_sfx` | Preset or custom formula → WAV, with parameter overrides and randomized variations |
| `make_music_loop` | A seamless loop from one of the songs, or from a formula and tempo |
| `formula_reference` | Variables, functions and syntax of the formula language |

Files go to `./sfx-out` unless you pass `out_dir` or set `WAVEFUNCTION_OUT`. Ask for things like “a coin, a jump and three laser variations for my pixel game, at 22 kHz”.

## How the audio works

Formulas are compiled to JavaScript and rendered in a Web Worker into one loop buffer per layer (1, 2 or 4 bars at 48 kHz). All loops start on a shared downbeat, so they stay in time. Editing a formula re-renders its loop and swaps it in with a short crossfade on the next pass. Changing the BPM re-renders every layer and keeps your position in the bar.

## Project layout

```text
src/
  app/                 routes: landing (/), studio (/studio), SFX Lab (/sfx)
  components/landing/  hero, 3D surface, specimens, knobs-to-math demo
  components/studio/   top bar, decks, mixer, editor, designer, arrangement, song browser, 3D visualizer, dialogs
  components/sfx/      SFX Lab
  components/ui/       knob, fader, segmented control, buttons, TeX
  lib/math/            tokenizer, parser, compiler, LaTeX output, helper functions
  lib/audio/           engine (Web Audio graph, song scheduler, recording, WAV export), worker renderer,
                       samples (IndexedDB), mic capture, YIN pitch detection, surface instrument
  lib/designer.ts      Sound Designer: knobs and steps → formula text
  lib/presets.ts       preset library and demo set
  lib/songs.ts         complete songs with arrangements
  lib/sfx.ts           sound effect presets, one-shot renderer, WAV encoder
  lib/dnd.ts           drag and drop between library, decks and timeline
mcp/server.mts         MCP server for agents
  store/studio.ts      Zustand store, share-link encoding
```

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, GSAP 3, Three.js, Zustand, KaTeX, Lucide icons.
