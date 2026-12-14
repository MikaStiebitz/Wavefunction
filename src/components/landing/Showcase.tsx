"use client";

import { ArrowUpRight, Check, Copy } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { songById, songSeconds, type SongPreset } from "@/lib/songs";
import { formatLength, SongPlayButton, SongStructure } from "../songs/SongStructure";

const FEATURED = ["warehouse", "boss", "trance", "pixel-quest", "lofi", "tension"]
  .map((id) => songById(id))
  .filter((s): s is SongPreset => !!s);

/** Full songs made only of formulas, playable right on the page. */
export function SongShowcase() {
  return (
    <section aria-labelledby="songs-title" className="mx-auto max-w-[1240px] px-5 py-24 sm:px-8 sm:py-32">
      <div className="reveal grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-end">
        <h2 id="songs-title" className="max-w-[16ch] text-[clamp(2rem,4.4vw,3.25rem)] font-bold leading-[1.02] tracking-[-0.03em]">
          Whole songs. Not one sample in them.
        </h2>
        <p className="text-[16px] leading-relaxed text-ink-2">
          Intros, build-ups, drops, breakdowns. Every part below is a formula. Click anywhere on a song to jump there, then open
          it in the studio and take it apart.
        </p>
      </div>

      <ul className="mt-14 border-t border-line-soft">
        {FEATURED.map((s) => (
          <li key={s.id} className="spec-row grid gap-x-8 gap-y-4 border-b border-line-soft py-6 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_auto] md:items-center">
            <div className="flex items-center gap-4">
              <SongPlayButton song={s} size={48} />
              <div className="min-w-0">
                <h3 className="text-[17px] font-semibold text-ink">{s.name}</h3>
                <p className="num mt-0.5 text-[12.5px] text-ink-3">
                  <span className="font-sans font-medium text-signal">{s.genre}</span> · {s.bpm} BPM · {formatLength(songSeconds(s))}
                </p>
              </div>
            </div>
            <SongStructure song={s} />
            <Link
              href={`/studio?song=${s.id}`}
              className="inline-flex h-10 items-center gap-1.5 justify-self-start rounded-full border border-line px-4 text-[13.5px] font-medium text-ink-2 transition-colors hover:border-signal hover:text-ink md:justify-self-end"
            >
              Open in studio <ArrowUpRight size={15} />
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-[13px] text-ink-3">
        20 songs in the studio: club, game themes, battle music, lo-fi, ambient and trailer cues. Colors mark the parts: drops and
        themes in blue, build-ups in orange, breakdowns in violet.
      </p>
    </section>
  );
}

const USES: { title: string; body: string; href: string; cta: string }[] = [
  {
    title: "Club tracks",
    body: "Two decks, EQ kills, a filter and a crossfader. Play a set live, or lay it out on the song timeline and export the WAV.",
    href: "/studio?song=warehouse",
    cta: "Open a techno track",
  },
  {
    title: "Game soundtracks",
    body: "Overworld themes, boss battles, racing music and dungeon ambience, written as loops that never drift out of time.",
    href: "/studio?song=pixel-quest",
    cta: "Open a chiptune theme",
  },
  {
    title: "Sound effects",
    body: "Coins, jumps, lasers, explosions and UI clicks. Twist a knob, mutate it, and download at retro sample rates.",
    href: "/sfx",
    cta: "Open the SFX Lab",
  },
  {
    title: "Your own sounds",
    body: "Drop in an audio file or record your voice. Hum a melody and it becomes notes; every sample is still part of a formula.",
    href: "/studio",
    cta: "Start from scratch",
  },
];

export function UseCases() {
  return (
    <section aria-labelledby="uses-title" className="mx-auto max-w-[1240px] px-5 py-24 sm:px-8">
      <h2 id="uses-title" className="reveal max-w-[18ch] text-[clamp(2rem,4.4vw,3.25rem)] font-bold leading-[1.02] tracking-[-0.03em]">
        A club track, a boss theme or a coin sound.
      </h2>
      <dl className="reveal mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2">
        {USES.map((u) => (
          <div key={u.title} className="border-t border-line-soft pt-5">
            <dt className="text-[19px] font-semibold text-ink">{u.title}</dt>
            <dd className="mt-2 max-w-[46ch] text-[15.5px] leading-relaxed text-ink-2">{u.body}</dd>
            <dd className="mt-3">
              <Link href={u.href} className="inline-flex items-center gap-1 text-[14px] font-medium text-signal hover:underline">
                {u.cta} <ArrowUpRight size={14} />
              </Link>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const CMD = "claude mcp add wavefunction -- npm --prefix /path/to/wavefunction run -s mcp";

export function McpSection() {
  const [copied, setCopied] = useState(false);
  return (
    <section aria-labelledby="mcp-title" className="border-y border-line-soft bg-bg-2">
      <div className="mx-auto grid max-w-[1240px] gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="reveal">
          <h2 id="mcp-title" className="text-[clamp(2rem,4.4vw,3.25rem)] font-bold leading-[1.02] tracking-[-0.03em]">
            Let your coding agent make the sounds.
          </h2>
          <p className="mt-4 max-w-[46ch] text-[17px] leading-relaxed text-ink-2">
            Wavefunction ships an MCP server. Claude Code, Cursor or any MCP client can design sound effects and music, then build
            them into your game as formulas: Phaser and other web engines get a tiny runtime, Unity and Godot get plain C#. No audio
            files to ship, and every sound stays editable.
          </p>
          <ul className="mt-7 grid gap-2.5 text-[14.5px] text-ink-2">
            {[
              ["make_sfx", "25 effects or your own formula, with variations"],
              ["make_music", "a whole song, one section as a loop, or a formula"],
              ["add_sounds_to_game", "Phaser, web, Unity or Godot: sounds as math, not files"],
              ["list_sfx_presets", "every effect with its parameters"],
              ["formula_reference", "the language, so agents can write new sounds"],
            ].map(([t, d]) => (
              <li key={t} className="flex flex-wrap gap-x-2.5">
                <code className="num text-[13px] text-signal">{t}</code>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="reveal flex min-w-0 flex-col gap-4">
          <div className="overflow-hidden rounded-xl border border-line-soft bg-bg">
            <div className="flex items-center justify-between border-b border-line-soft px-4 py-2 text-[12px] text-ink-3">
              <span>Terminal</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(CMD);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 transition-colors hover:bg-panel-hi hover:text-ink"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="scroll-thin overflow-x-auto px-4 py-4 text-[13px] leading-relaxed text-ink">
              <code className="num">{CMD}</code>
            </pre>
          </div>
          <div className="rounded-xl border border-line-soft bg-bg px-4 py-4 text-[14px] leading-relaxed">
            <p className="text-[12px] text-ink-3">You ask</p>
            <p className="mt-1 text-ink">
              “Make a coin, a jump and three laser variations at 22 kHz for my pixel game, plus the Boss Battle drop as a loop.”
            </p>
            <p className="mt-4 text-[12px] text-ink-3">You get</p>
            <p className="num mt-1 text-[12.5px] text-ink-2">sfx-out/coin.wav · jump.wav · laser-1.wav · laser-2.wav · laser-3.wav · boss-phase2.wav</p>
          </div>
        </div>
      </div>
    </section>
  );
}
