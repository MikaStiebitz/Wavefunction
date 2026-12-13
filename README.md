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

Open http://localhost:3000. The landing page is at `/`, the studio at `/studio`. Press **Space** to play.

```bash
npm run build && npm start
```

## What's inside

| Area | What it does |
| --- | --- |
| Studio | Two decks with up to 8 layers each, mute/solo, volume, 3-band EQ with kill, bipolar HP/LP filter, crossfader with 4-bar glides, master compressor and limiter |
| Sound Designer | Kick, snare, clap, hat, perc, bass, lead and pad, with step grid or piano roll, root note, waveform and macro knobs; outputs plain formula text |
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

## How the audio works

Formulas are compiled to JavaScript and rendered in a Web Worker into one loop buffer per layer (1, 2 or 4 bars at 48 kHz). All loops start on a shared downbeat, so they stay in time. Editing a formula re-renders its loop and swaps it in with a short crossfade on the next pass. Changing the BPM re-renders every layer and keeps your position in the bar.

## Project layout

```text
src/
  app/                 routes: landing (/) and studio (/studio)
  components/landing/  hero, 3D surface, specimens, knobs-to-math demo
  components/studio/   top bar, decks, mixer, editor, designer, 3D visualizer, dialogs
  components/ui/       knob, fader, segmented control, buttons, TeX
  lib/math/            tokenizer, parser, compiler, LaTeX output, helper functions
  lib/audio/           engine (Web Audio graph, recording, WAV export) and worker renderer
  lib/designer.ts      Sound Designer: knobs and steps → formula text
  lib/presets.ts       preset library and demo set
  store/studio.ts      Zustand store, share-link encoding
```

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, GSAP 3, Three.js, Zustand, KaTeX, Lucide icons.
