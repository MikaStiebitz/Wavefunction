# wavefunction-audio

Game sounds and music as math. Ship formulas instead of audio files: the game renders them when it starts, a coin sound takes about 4 ms, a 20-second music loop well under 100 ms.

Design sounds in the [Wavefunction studio](https://wavefunction-studio.vercel.app) (the SFX Lab and the song browser), or let a coding agent do it through the [MCP server](https://github.com/MikaStiebitz/Wavefunction#mcp-server).

### Install

The package is not on npm yet. Two ways to get it:

- **Through the MCP server:** the `add_sounds_to_game` tool copies the runtime into your game (`src/vendor/wavefunction-audio/`) and writes `src/sounds.ts`.
- **From this repository:**

```bash
git clone https://github.com/MikaStiebitz/Wavefunction.git
npm --prefix Wavefunction install
npm --prefix Wavefunction/packages/wavefunction-audio run build
npm install ./Wavefunction/packages/wavefunction-audio
```

## Phaser

```ts
import { addToPhaser } from "wavefunction-audio";
import { sounds } from "./sounds"; // written by the Wavefunction MCP server, or by hand

class Main extends Phaser.Scene {
  create() {
    addToPhaser(this, sounds); // puts every sound into this.cache.audio
    this.sound.play("coin");
    this.sound.play("bossTheme", { loop: true });
  }
}
```

Needs Phaser's WebAudio sound manager (the default). Tested with Phaser 3.90.

## Any web engine

PixiJS, Three.js, Babylon, Kaplay, Excalibur or a plain canvas:

```ts
import { createSounds } from "wavefunction-audio";

const sfx = createSounds(sounds);
sfx.prepare();                         // render everything during a loading screen
sfx.play("jump", { rate: 1.06 });      // a semitone higher
const music = sfx.play("theme");       // music loops by default
music.stop(1.5);                       // fade out over 1.5 s
```

## What a sound looks like

```ts
import type { SoundBank } from "wavefunction-audio";

export const sounds = {
  coin: {
    kind: "sfx",
    formula: "p = t < gap ? pitch·t : pitch·gap + 1.335·pitch·(t - gap)\ny = 0.45·crush(sqr(p, duty), bits)·e^(-decay·t)",
    params: { pitch: 988, gap: 0.07, duty: 0.5, decay: 6, bits: 4 },
    duration: 0.45,
  },
} satisfies SoundBank;
```

Music (`kind: "music"`) is a list of looping layers with a tempo, a length in bars and the bars each layer plays in. The Wavefunction studio and its MCP server write these for you from any of the songs.

## API

| | |
|---|---|
| `addToPhaser(scene, bank)` | Render a bank into a Phaser scene's audio cache |
| `createSounds(bank, { context? })` | Playable sounds on a WebAudio context: `play`, `buffer`, `prepare`, `volume` |
| `toAudioBuffer(ctx, sound)` | One sound as an `AudioBuffer` |
| `render(sound, { sampleRate, drums })` | Mono `Float32Array`, works in Node too |
| `renderWav(sound)` | A 16-bit WAV file, if a tool wants files after all |
| `check(formula)` | The parameters a formula uses, or the error and where it is |
| `presets` | The ready-made effects from the SFX Lab |

## Unity, Godot and other C# engines

You don't need this package there. The Wavefunction MCP tool `add_sounds_to_game` with `engine: "unity"` or `"godot"` writes one C# file in which every formula is compiled to plain C#: `WavefunctionSounds.Coin` is an `AudioClip`, `WavefunctionSounds.CoinStream()` an `AudioStreamWav`, and `RenderCoin()` gives raw samples for any other engine.

## Notes

Formulas are compiled to JavaScript with `new Function`, so a page with a strict Content Security Policy needs `'unsafe-eval'`, or render the sounds at build time with `renderWav`.

MIT licensed. Part of [Wavefunction](../../README.md).
