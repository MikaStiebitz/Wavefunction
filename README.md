<p align="center">
  <img src="docs/assets/banner.svg" alt="Wavefunction: equations that drop. A music studio in the browser where every sound is a math function." width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-6ac4ee?style=flat-square&labelColor=0a0b0d"></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-f2f2f2?style=flat-square&labelColor=0a0b0d">
  <img alt="No audio files" src="https://img.shields.io/badge/audio%20files-0-ec6a4e?style=flat-square&labelColor=0a0b0d">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-b59be0?style=flat-square&labelColor=0a0b0d">
  <img alt="Phaser, Unity, Godot" src="https://img.shields.io/badge/games-Phaser%20·%20Unity%20·%20Godot-6ac4ee?style=flat-square&labelColor=0a0b0d">
</p>

<p align="center">
  <a href="https://wavefunction-studio.vercel.app"><b>Open the live studio</b></a> ·
  <a href="#getting-started">Run it locally</a> ·
  <a href="#songs">Songs</a> ·
  <a href="#sound-effects">Sound effects</a> ·
  <a href="#sounds-for-games-as-math">Games</a> ·
  <a href="#mcp-server">MCP</a> ·
  <a href="#the-formula-language">Formula language</a>
</p>

Wavefunction is a music studio in the browser where every sound is a math function. **[Try it live](https://wavefunction-studio.vercel.app)**, no install needed. A kick drum is four lines of math. So is a coin pickup, a rain shower or the bass line of a boss fight. Layers sit on two decks, the decks meet at a crossfader, and everything you hear is drawn as a curve: as a formula, as a plot and as a field of 3D particles.

You don't need to write math to use it. The **Sound Designer** gives you instruments, a step grid and knobs, and writes a readable formula as you turn them. Open the formula to read it, bend it, or start from scratch.

<p align="center">
  <img src="docs/assets/screen-studio.jpg" alt="The studio: two decks of layers, the 3D formula space, the mixer with crossfader, drum level and master, and the song arrangement with sections intro, phase 1, tension, phase 2, final and outro." width="100%">
</p>

## Every sound is a formula

<p align="center">
  <img src="docs/assets/formula.svg" alt="A kick drum written as three lines of math, and the waveform those lines draw." width="100%">
</p>

`u` is the time since the beat, `p` a pitch that falls from 294 Hz to 49 Hz, `y` a sine that fades out and gets pushed into saturation. That's the whole kick. Change the 26 and it punches differently; the result is in your ears on the next beat.

## Songs

<p align="center">
  <img src="docs/assets/songs.svg" alt="Four songs drawn as energy curves over their sections: Warehouse Pressure, Boss Battle, Pixel Quest and Tape Afternoon." width="100%">
</p>

36 complete pieces, written entirely as formulas, that build up, break down and come back: intros, builds, drops, breakdowns, boss phases, verses and outros. Up to 15 parts each, two to four minutes long.

| | |
| --- | --- |
| **Techno** | Berlin, Detroit, melodic, industrial and 90s acid in the style of the scenes' big names, plus hard techno at 150 BPM, peak-time, hypnotic, acid, warehouse and a peak-time rave: distorted kicks, rumble, 303 lines, dub chords into echo, vocals from the CC0 pack, fades, sweeps and downlifters |
| **Club** | Trance, deep house, liquid drum & bass, synthwave, halftime, breakbeat |
| **Game** | Overworld theme, boss battle, dungeon, racer, cozy village, space shooter, title screen |
| **Lo-fi** | Seven slow, dusty tracks with seventh chords, electric piano, tape hiss and rain, plus a **generator** that writes a new one every time you press it |
| **Background** | Ambient, focus, café, tension bed for trailers, an endless drone |

The song browser shows each song's structure as an energy curve. Click any part to hear it from there, open the song in the studio, or turn the drums down (Full, Soft, Off). In the studio, the **Drums** knob next to Master does the same for every drum layer at once.

<p align="center">
  <img src="docs/assets/screen-songs.jpg" alt="The song browser on the Lo-fi tab: the lo-fi generator, then tracks like Tape Afternoon, Rainy Window and Late Night Bus, each with its structure curve." width="100%">
</p>

Songs are short descriptions, not audio. A section form plus layers that say where they play:

```ts
form: "intro:16 build:8 drop1=drop:16 break:16 build2=build:8 drop2=drop:16 outro:16",
layers: [
  { name: "Kick", inst: "kick", pat: "X...X...X...X...", on: "drop build:first4 outro:first8" },
  { name: "Riser", formula: RISER, bars: 4, on: "build:last4" },
  …
]
```

Link straight to a song with `/studio?song=warehouse`.

## Sound effects

<p align="center">
  <img src="docs/assets/screen-sfx.jpg" alt="The SFX Lab with effect groups, knobs and the waveform of the selected effect." width="100%">
</p>

The **SFX Lab** at `/sfx` has 25 one-shot effects for games and apps: coins, jumps, lasers, explosions, power-ups, UI clicks, footsteps and more. Each is a formula with knobs. Randomize for variations, pick a retro sample rate and export WAV, or put it straight into a game.

## Sounds for games, as math

Games don't need to ship audio files. A sound is a formula and a few numbers; the game renders it when it starts. A coin takes about 4 ms, a 20-second music loop well under 100 ms. Want the jump a little higher? Change one number.

**Phaser and other web engines** use the [`wavefunction-audio`](packages/wavefunction-audio) package:

```ts
import { addToPhaser } from "wavefunction-audio";
import { sounds } from "./sounds";

// in a scene's create()
addToPhaser(this, sounds);
this.sound.play("coin");
this.sound.play("bossTheme", { loop: true });
```

Any other web engine (PixiJS, Three.js, Kaplay, Excalibur…): `createSounds(sounds).play("coin")`.

**Unity, Godot .NET and other C# engines** get a generated C# file in which every formula is compiled to plain C#. Nothing to install:

```csharp
using Wavefunction;

audioSource.PlayOneShot(WavefunctionSounds.Coin);         // Unity AudioClip
player.Stream = WavefunctionSounds.BossThemeStream();      // Godot 4 AudioStreamWav
float[] samples = WavefunctionSounds.RenderCoin(44100);    // any engine
```

The C# output is checked against the JavaScript renderer: all 289 formulas in the app produce identical samples.

You rarely write these files by hand. Ask your coding agent.

## MCP server

<p align="center">
  <img src="docs/assets/mcp.svg" alt="A Claude Code session: the agent makes a coin, a jump, three lasers and the boss battle's second phase, then adds them to a Phaser game as math." width="100%">
</p>

`mcp/server.mts` is a stdio MCP server built on the same engine. Add it to Claude Code (or any MCP client):

```bash
claude mcp add wavefunction -- npm --prefix /path/to/wavefunction run -s mcp
```

The repo also has a `.mcp.json`, so Claude Code offers the server when you open this folder.

| Tool | What it does |
| --- | --- |
| `make_sfx` | Preset or your own formula → WAV, with parameter overrides and randomized variations |
| `make_music` | A whole song, one section as a seamless loop, or a formula at a tempo → WAV |
| `add_sounds_to_game` | Put effects and music into a Phaser, web, Unity or Godot project as formulas. Keeps a `wavefunction.sounds.json` so you can add and replace sounds over time |
| `list_sfx_presets` | Every effect with its formula and parameter ranges |
| `formula_reference` | The formula language, so agents can write new sounds |

Things to ask: *“Make a coin, a jump and three lasers for my Phaser game, plus the boss battle's second phase as a loop. Build them in.”* or *“The jump is too high-pitched, make it rounder.”*

WAV files go to `./sfx-out` unless you pass `out_dir` or set `WAVEFUNCTION_OUT`.

## What's inside

| Area | What it does |
| --- | --- |
| Studio | Two decks with up to 8 layers each, mute/solo, volume, 3-band EQ with kill, bipolar HP/LP filter, crossfader with 4-bar glides, drum level, master compressor and limiter |
| DJ console | The default centre view: two platters whose rings show every layer's waveform (spin one to sweep that deck's filter), a club-style mixer with High/Mid/Low/Filter knobs, channel faders and meters, and eight pads per deck to mute or solo layers. Switch to the channel rack or the 3D formula space any time |
| Channel rack | Every step pattern of both decks in one grid, FL-style: paint steps, fill every 2/4/8 steps, shift, randomise, clear. Tap tempo (T) sits next to the BPM |
| Sound Designer | 15 instruments (kick, snare, clap, hat, tom, rim, cymbal, perc, bass, 808, lead, pluck, chord, pad, sampler), a drum grid, a piano roll, velocity, swing and macro knobs. Drums come in seven feels: punchy, soft, muted, deep, tight, dusty, hard. Writes plain formula text |
| Pitch, tone & space | Every layer can be transposed ±24 semitones with fine tune in cents, made darker or thinner, given softer or harder hits, a tempo-synced echo (1/16 to 1/2, dotted 3/16 for dub techno) and a reverb. Transpose renders the same math with time and tempo scaled together, so the rhythm never moves. Echo and reverb tails wrap round the loop |
| Techno kit | A 303-style acid line written as Fourier partials through a resonant filter, with accents and slides and cut/res/envmod knobs, a rumble, a hard kick, open hat, clap in a room, dub chord, hypnotic bleep, industrial hit, noise sweep and downlifter |
| Song mode | A clip timeline per layer with a sections lane (click a section to jump), draw, move, Alt-drag to copy, resize, fade in and out. Sketch an arrangement from your decks, export the song as WAV |
| Vocals | 17 vocal sounds (sung notes, chops, phrases, a crowd choir, shouts) from Freesound, all CC0: free for commercial use, no credit needed. They load as sampler layers you can play from the piano roll. Sources in [public/vocals/CREDITS.md](public/vocals/CREDITS.md) |
| Songs | 36 arranged songs in five categories, a lo-fi generator, structure previews you can click into |
| Your sounds | Drop audio files on a deck or record from the microphone. Samples are stored in IndexedDB and played with `smp(slot, t)` |
| Hum it | Hum a melody; pitch detection turns it into notes in the piano roll |
| Library | Search, categories, preview before adding, drag sounds onto decks or the timeline |
| SFX Lab | 25 effects with knobs, variations, retro sample rates, WAV export |
| Games | `wavefunction-audio` for web engines, generated C# for Unity and Godot, MCP tool to wire it up |
| Visuals | Three.js particle lanes per layer with bloom, a function plot that zooms to 30 ms, KaTeX formulas |
| Output | Record what you play, export WAV, share the whole set as a link |

## The formula language

One definition per line; the last line is the sound. Multiplication can be implicit (`2πt`, `49(u + 1)`).

```text
h = (0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3)
u = ts + h[step]·15/bpm
p = 49·(u + 5·(1 − e^(−26u))/26)
y = 0.95·drive(sin(2π·p)·e^(−6.5u), 3.4)
```

**Variables:** `t` seconds, `x` and `beat` beats, `bar`, `step` (16th notes), `tb` time since the beat, `ts` time since the step, `t8` time since the 8th, `n` sample index, `T` an 8 kHz counter for bytebeat, `bpm`, `sr`. Constants: `pi`/`π`, `tau`/`τ`, `e`.

**Syntax:** `+ − · / ^ %`, comparisons, `cond ? a : b`, bitwise `& | << >>` and `xor(a, b)`, `⌊x⌋`, `⌈x⌉`, `|x|`, `{x}`, tuples `c = (0, 3, 7)` indexed with `c[i]` (wraps around), `sum(k, 1, N, expr)`.

**Functions:** `sin cos tan exp log sqrt abs floor min max pow …` plus sound helpers: `sine tri saw sqr` (x in cycles), `noise snoise`, `env(t, attack, decay)`, `mtof`, `mix`, `clamp`, `drive`, `fold`, `crush`.

Any name that isn't a variable or a function becomes a parameter with its own slider.

## Getting started

Requires Node.js 20.9 or newer.

```bash
git clone https://github.com/MikaStiebitz/Wavefunction.git
cd Wavefunction
npm install
npm run dev
```

Open http://localhost:3000. The landing page is at `/`, the studio at `/studio` and the SFX Lab at `/sfx`. Press **Space** to play.

| Script | |
| --- | --- |
| `npm run build && npm start` | Production build |
| `npm run mcp` | The MCP server on stdio |
| `npm run assets` | Regenerate the icon, social image and the animated README graphics, from the real audio engine |
| `npm --prefix packages/wavefunction-audio run build` | Build the game runtime package |

### Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FMikaStiebitz%2FWavefunction)

No environment variables needed. Everything runs in the browser. Set `NEXT_PUBLIC_SITE_URL` if you use your own domain, so the social preview image gets the right address.

## How the audio works

Formulas are compiled to JavaScript and rendered in a Web Worker into one loop buffer per layer (1, 2 or 4 bars at 48 kHz). All loops start on a shared downbeat, so they stay in time. Editing a formula re-renders its loop and swaps it in with a short crossfade on the next pass. In song mode each layer's gain follows its clips bar by bar with 4 ms ramps.

The same compiler runs in Node (MCP server), in the `wavefunction-audio` package and, translated, in C#.

## Project layout

```text
src/
  app/                  routes: landing (/), studio (/studio), SFX Lab (/sfx); icon, manifest, social image
  components/landing/   hero, 3D surface, song showcase, MCP section
  components/studio/    top bar, decks, mixer, editor, designer, arrangement, song browser, visualizer
  components/songs/     song structure curves and play buttons
  components/sfx/       SFX Lab
  lib/math/             tokenizer, parser, compiler, LaTeX, helpers, C# code generator
  lib/audio/            Web Audio engine, worker renderer, song previews, samples, mic, pitch detection
  lib/songs.ts          the song format and the songs
  lib/lofi.ts           lo-fi tracks and generator
  lib/sounds.ts         instrument builders (arps, pads, keys, guitar, melodies…)
  lib/sfx.ts            sound effects, one-shot renderer, WAV encoder
  lib/game.ts           sounds for games: data format, renderer, C# and TypeScript export
mcp/server.mts          MCP server
packages/wavefunction-audio/   runtime for Phaser and web engines
scripts/make-assets.mts        icon, social image and README graphics
```

## Contributing

Issues and pull requests are welcome. New songs, sound effects and instruments are all plain formulas, so most contributions are a few lines in `src/lib/songs.ts`, `src/lib/lofi.ts` or `src/lib/sfx.ts`. Run `npx tsc --noEmit` and `npm run lint` before sending.

## License

[MIT](LICENSE). The vocal recordings in `public/vocals` are CC0 (public domain), see [their credits](public/vocals/CREDITS.md).
