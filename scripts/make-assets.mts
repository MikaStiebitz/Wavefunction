/**
 * Builds the app icons, the social preview image and the animated README
 * graphics. Every curve is computed with Wavefunction's own formula engine and
 * every song strip comes from the real arrangements.
 *
 *   npm run assets
 */
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { compile, makeRenderer } from "../src/lib/math/parser";
import { renderSfx, sfxById, paramValues } from "../src/lib/sfx";
import { energy, parseForm, songById, songProject, songSeconds } from "../src/lib/songs";

const C = {
  bg: "#0a0b0d",
  bg2: "#111317",
  line: "#23262d",
  ink: "#f1f3f6",
  ink2: "#b4b9c3",
  ink3: "#737a87",
  signal: "#6ac4ee",
  fill: "#1d78b5",
  hot: "#ec6a4e",
  violet: "#b59be0",
  green: "#7fd6a4",
};
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const f1 = (n: number) => Math.round(n * 10) / 10;

/* ------------------------------------------------------------------ */
/* sampling formulas                                                   */
/* ------------------------------------------------------------------ */

function render(formula: string, seconds: number, sr = 8000, bpm = 124): Float32Array {
  const c = compile(formula);
  if (!c.ok) throw new Error(`${c.message} in ${formula}`);
  const out = new Float32Array(Math.round(seconds * sr));
  makeRenderer(c.code)(out, 0, sr, bpm, {});
  return out;
}

/** Polyline through the samples, x from x0 to x0+w, centred on cy. */
function wavePath(data: Float32Array, x0: number, w: number, cy: number, amp: number, points = 900) {
  let d = "";
  for (let i = 0; i <= points; i++) {
    const v = data[Math.min(data.length - 1, Math.floor((i / points) * (data.length - 1)))];
    d += `${i ? "L" : "M"}${f1(x0 + (i / points) * w)} ${f1(cy - v * amp)}`;
  }
  return d;
}

/** Filled min/max envelope, the way a DAW draws audio. */
function envelopePath(data: Float32Array, x0: number, w: number, cy: number, amp: number, cols = 300) {
  const top: string[] = [];
  const bot: string[] = [];
  const per = data.length / cols;
  for (let i = 0; i < cols; i++) {
    let lo = 0;
    let hi = 0;
    for (let j = Math.floor(i * per); j < Math.floor((i + 1) * per); j++) {
      lo = Math.min(lo, data[j]);
      hi = Math.max(hi, data[j]);
    }
    const x = f1(x0 + (i / (cols - 1)) * w);
    top.push(`${x} ${f1(cy - hi * amp)}`);
    bot.unshift(`${x} ${f1(cy - lo * amp)}`);
  }
  return `M${top.join(" L")} L${bot.join(" L")} Z`;
}

const KICK = "u = tb\np = 49·(u + 5·(1 - e^(-26u))/26)\ny = 0.95·drive(sin(2π·p)·e^(-6.5u), 3.4)";
const HAT = "u = t8\ny = (step % 2 >= 1) ? 0.5·noise(t·12000)·e^(-38u) : 0";
const BASS = "f = 55\ny = 0.7·drive(saw(f·t) + 0.6·sin(2π·f·t), 1.6)·e^(-5·tb)·(tb > 0.1 ? 1 : tb/0.1)";

/* ------------------------------------------------------------------ */
/* the mark                                                            */
/* ------------------------------------------------------------------ */

function markSvg(size: number, { simple = false } = {}) {
  // a standing wave that decays: the logo, drawn from y = sin(2πx)·e^(-x)
  const pts: string[] = [];
  const echo: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const x = i / 120;
    const y = Math.sin(2 * Math.PI * 1.5 * x) * (0.9 - 0.25 * x);
    pts.push(`${f1(96 + x * 320)} ${f1(256 - y * 118)}`);
    echo.push(`${f1(96 + x * 320)} ${f1(256 + y * 60)}`);
  }
  const node = { x: 96 + (1 / 3) * 320, y: 256 };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#151920"/>
      <stop offset="1" stop-color="#07080a"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${C.signal}" stop-opacity="0.28"/>
      <stop offset="1" stop-color="${C.signal}" stop-opacity="0"/>
    </radialGradient>
    <filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>
  </defs>
  <rect width="512" height="512" rx="116" fill="url(#bg)"/>
  <rect x="3" y="3" width="506" height="506" rx="113" fill="none" stroke="#ffffff" stroke-opacity="0.07" stroke-width="6"/>
  <ellipse cx="256" cy="256" rx="220" ry="150" fill="url(#glow)"/>
  ${simple ? "" : `<path d="M${echo.join(" L")}" fill="none" stroke="${C.signal}" stroke-opacity="0.28" stroke-width="10" stroke-linecap="round"/>`}
  <path d="M${pts.join(" L")}" fill="none" stroke="${C.signal}" stroke-width="${simple ? 46 : 30}" stroke-linecap="round" filter="url(#blur)" opacity="0.7"/>
  <path d="M${pts.join(" L")}" fill="none" stroke="${C.signal}" stroke-width="${simple ? 44 : 28}" stroke-linecap="round"/>
  <circle cx="${f1(node.x)}" cy="${node.y}" r="${simple ? 34 : 24}" fill="${C.ink}"/>
</svg>`;
}

/* ------------------------------------------------------------------ */
/* song strips                                                         */
/* ------------------------------------------------------------------ */

const HIGH = /^(drop|peak|fight|chorus|hits|climax|final|finale|lap|stage|theme|danger|groove|b)$/;
const BUILD = /^(build|rise|lift|tension|boost|warning|pulse)$/;
const BREAK = /^(break|bridge|interlude|c|explore)$/;
const tone = (k: string) => (HIGH.test(k) ? C.signal : BUILD.test(k) ? C.hot : BREAK.test(k) ? C.violet : C.ink3);

function strip(id: string, x: number, y: number, w: number, h: number, labels = true) {
  const s = songById(id)!;
  const p = songProject(s);
  const secs = parseForm(s.form);
  const e = energy(p);
  const total = e.length;
  const max = Math.max(...e);
  const bx = (b: number) => f1(x + (b / total) * w);
  let d = `M${x} ${y + h}`;
  e.forEach((v, i) => {
    const yy = f1(y + h - 3 - (v / max) * (h - 8));
    d += ` L${bx(i)} ${yy} L${bx(i + 1)} ${yy}`;
  });
  d += ` L${x + w} ${y + h} Z`;
  const bands = secs
    .map((sec) => `<rect x="${bx(sec.start)}" y="${y}" width="${f1((sec.bars / total) * w)}" height="${h}" fill="${tone(sec.kind)}" fill-opacity="0.12"/>`)
    .join("");
  const seps = secs
    .slice(1)
    .map((sec) => `<line x1="${bx(sec.start)}" x2="${bx(sec.start)}" y1="${y}" y2="${y + h}" stroke="${C.bg}" stroke-width="2"/>`)
    .join("");
  const text = labels
    ? secs
        .filter((sec) => sec.bars / total > 0.07)
        .map(
          (sec) =>
            `<circle cx="${f1(+bx(sec.start) + 5)}" cy="${y + h + 17}" r="3.5" fill="${tone(sec.kind)}"/><text x="${f1(+bx(sec.start) + 13)}" y="${y + h + 22}" fill="${C.ink3}" font-family="${SANS}" font-size="14">${esc(sec.name.replace(/(\D)(\d)$/, "$1 $2"))}</text>`,
        )
        .join("")
    : "";
  return { svg: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${C.bg}"/>${bands}<path d="${d}" fill="${C.signal}" fill-opacity="0.5"/>${seps}${text}`, song: s };
}

/* ------------------------------------------------------------------ */
/* README graphics                                                     */
/* ------------------------------------------------------------------ */

const MOTION = `@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }`;

function bannerSvg() {
  const W = 1600;
  const H = 560;
  const bpm = 124;
  const beat = 60 / bpm;
  // two beats of each loop; scrolling by one beat repeats seamlessly
  const span = 2 * beat;
  const beatW = 560;
  const kick = render(KICK, span, 12000, bpm);
  const hat = render(HAT, span, 12000, bpm);
  const bass = render(BASS, span, 12000, bpm);
  const lane = (data: Float32Array, cy: number, amp: number, color: string, op: number, dur: number) =>
    `<g class="scroll" style="animation-duration:${dur}s"><path d="${envelopePath(data, 0, beatW * 2, cy, amp, 520)}" fill="${color}" fill-opacity="${op}"/><path d="${envelopePath(data, beatW * 2, beatW * 2, cy, amp, 520)}" fill="${color}" fill-opacity="${op}"/><path d="${envelopePath(data, beatW * 4, beatW * 2, cy, amp, 520)}" fill="${color}" fill-opacity="${op}"/></g>`;
  const grid = Array.from({ length: 17 }, (_, i) => `<line x1="${i * 100}" x2="${i * 100}" y1="0" y2="${H}" stroke="#ffffff" stroke-opacity="0.035"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Wavefunction: equations that drop">
  <style>
    .scroll { animation: scroll linear infinite; }
    @keyframes scroll { from { transform: translateX(0); } to { transform: translateX(-${beatW * 2}px); } }
    .pulse { animation: pulse ${f1(beat)}s ease-out infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes pulse { 0% { transform: scale(1.18); opacity: 1; } 100% { transform: scale(1); opacity: 0.55; } }
    .cursor { animation: blink 1.1s steps(1) infinite; }
    @keyframes blink { 50% { opacity: 0; } }
    ${MOTION}
  </style>
  <defs>
    <linearGradient id="fade" x1="0" x2="1">
      <stop offset="0" stop-color="${C.bg}" stop-opacity="1"/>
      <stop offset="0.12" stop-color="${C.bg}" stop-opacity="0"/>
      <stop offset="0.88" stop-color="${C.bg}" stop-opacity="0"/>
      <stop offset="1" stop-color="${C.bg}" stop-opacity="1"/>
    </linearGradient>
    <clipPath id="clip"><rect width="${W}" height="${H}" rx="28"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="${W}" height="${H}" fill="${C.bg}"/>
    ${grid}
    <g>
      ${lane(bass, 430, 70, C.hot, 0.32, f1(beat * 2))}
      ${lane(kick, 430, 92, C.signal, 0.75, f1(beat * 2))}
      ${lane(hat, 430, 60, C.violet, 0.55, f1(beat * 2))}
    </g>
    <rect y="330" width="${W}" height="200" fill="url(#fade)"/>
    <line x1="0" x2="${W}" y1="430" y2="430" stroke="${C.ink}" stroke-opacity="0.08"/>
    <g transform="translate(88 92)">
      <g transform="scale(0.16)">${markSvg(512).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>
      <text x="104" y="62" fill="${C.ink}" font-family="${SANS}" font-weight="700" font-size="68" letter-spacing="-2">Wavefunction</text>
      <text x="2" y="150" fill="${C.signal}" font-family="${SANS}" font-weight="600" font-size="34">Equations that drop.</text>
      <text x="2" y="196" fill="${C.ink2}" font-family="${SANS}" font-size="25">A music studio in the browser where every sound is a math function.</text>
    </g>
    <g transform="translate(1040 88)">
      <rect width="472" height="132" rx="16" fill="${C.bg2}" stroke="${C.line}"/>
      <text font-family="${MONO}" font-size="19" fill="${C.ink2}">
        <tspan x="24" y="40"><tspan fill="${C.ink3}">u</tspan> = tb</tspan>
        <tspan x="24" y="72"><tspan fill="${C.ink3}">p</tspan> = 49·(u + 5·(1 − e<tspan dy="-7" font-size="13">−26u</tspan><tspan dy="7">)/26)</tspan></tspan>
        <tspan x="24" y="104"><tspan fill="${C.signal}">y</tspan> = drive(sin(2π·p)·e<tspan dy="-7" font-size="13">−6.5u</tspan><tspan dy="7">)</tspan></tspan>
      </text>
      <rect class="cursor" x="330" y="88" width="10" height="22" fill="${C.signal}"/>
      <circle class="pulse" cx="446" cy="26" r="7" fill="${C.signal}"/>
    </g>
  </g>
</svg>`;
}

function songsSvg() {
  const W = 1600;
  const ids = ["warehouse", "boss", "pixel-quest", "lofi"];
  const rowH = 118;
  const H = 90 + ids.length * rowH;
  const rows = ids
    .map((id, i) => {
      const y = 50 + i * rowH;
      const { svg, song } = strip(id, 400, y + 10, 1150, 56);
      const dur = Math.min(16, Math.max(9, songSeconds(song) / 12));
      return `<g>
        <text x="50" y="${y + 36}" fill="${C.ink}" font-family="${SANS}" font-weight="600" font-size="24">${esc(song.name)}</text>
        <text x="50" y="${y + 66}" font-family="${SANS}" font-size="17"><tspan fill="${C.signal}">${esc(song.genre)}</tspan><tspan fill="${C.ink3}"> · ${song.bpm} BPM · ${song.layers.length} parts</tspan></text>
        ${svg}
        <g class="head" style="animation-duration:${f1(dur)}s; animation-delay:-${f1(i * 2.3)}s"><rect x="399" y="${y + 4}" width="3" height="68" rx="1.5" fill="${C.ink}"/></g>
      </g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Four of the songs, with their sections and a playhead">
  <style>
    .head { animation: sweep linear infinite; }
    @keyframes sweep { from { transform: translateX(0); } to { transform: translateX(1150px); } }
    ${MOTION}
  </style>
  <rect width="${W}" height="${H}" rx="28" fill="${C.bg2}"/>
  ${rows}
</svg>`;
}

function formulaSvg() {
  const W = 1600;
  const H = 420;
  const data = render(KICK, 60 / 124, 16000);
  const path = wavePath(data, 760, 790, 210, 150, 1400);
  const lines = [
    ["u", " = tb", "time since the beat"],
    ["p", " = 49·(u + 5·(1 − e^(−26u))/26)", "a pitch that falls from 294 Hz to 49 Hz"],
    ["y", " = 0.95·drive(sin(2π·p)·e^(−6.5u), 3.4)", "a sine, fading out, pushed into saturation"],
  ];
  const text = lines
    .map(
      ([v, rest, note], i) => `<g class="line" style="animation-delay:${0.25 + i * 0.5}s">
        <text x="56" y="${130 + i * 86}" font-family="${MONO}" font-size="24"><tspan fill="${i === 2 ? C.signal : C.ink}">${v}</tspan><tspan fill="${C.ink2}">${esc(rest)}</tspan></text>
        <text x="56" y="${160 + i * 86}" font-family="${SANS}" font-size="16" fill="${C.ink3}">${esc(note)}</text></g>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="A kick drum formula and the waveform it draws">
  <style>
    .line { opacity: 0; animation: show 6s ease-out infinite; }
    @keyframes show { 0% { opacity: 0; transform: translateY(8px); } 8%, 88% { opacity: 1; transform: none; } 100% { opacity: 0; } }
    .cover { animation: reveal 6s cubic-bezier(.22,1,.36,1) infinite; }
    @keyframes reveal { 0%, 25% { transform: translateX(0); } 70%, 100% { transform: translateX(800px); } }
    .wave { animation: fade 6s linear infinite; }
    @keyframes fade { 0%, 92% { opacity: 1; } 100% { opacity: 0; } }
    ${MOTION}
    @media (prefers-reduced-motion: reduce) { .line { opacity: 1; } .cover { display: none; } }
  </style>
  <rect width="${W}" height="${H}" rx="28" fill="${C.bg2}"/>
  <text x="56" y="64" font-family="${SANS}" font-size="17" fill="${C.ink3}">kick.formula</text>
  ${text}
  <rect x="730" y="40" width="840" height="340" rx="18" fill="${C.bg}"/>
  <line x1="760" x2="1550" y1="210" y2="210" stroke="${C.ink}" stroke-opacity="0.1"/>
  <path class="wave" d="${path}" fill="none" stroke="${C.signal}" stroke-width="2.2" stroke-linejoin="round"/>
  <clipPath id="panel"><rect x="730" y="40" width="840" height="300"/></clipPath>
  <g clip-path="url(#panel)"><rect class="cover" x="755" y="40" width="820" height="300" fill="${C.bg}"/></g>
  <text x="760" y="362" font-family="${SANS}" font-size="15" fill="${C.ink3}">one beat at 124 BPM, computed sample by sample</text>
</svg>`;
}

function mcpSvg() {
  const W = 1600;
  const H = 520;
  const fx = (id: string, rate = 22050) => {
    const p = sfxById(id)!;
    const r = renderSfx(p.formula, paramValues(p.params), p.duration, rate);
    if ("error" in r) throw new Error(r.error);
    return envelopePath(r.audio, 0, 240, 0, 17 / Math.max(0.1, r.peak), 110);
  };
  const out = [
    ["make_sfx", "coin", "sfx-out/coin.wav", fx("coin")],
    ["make_sfx", "jump", "sfx-out/jump.wav", fx("jump")],
    ["make_sfx", "laser × 3", "sfx-out/laser-1.wav … laser-3.wav", fx("laser")],
    ["make_music", "boss · phase2", "sfx-out/boss-phase2.wav", fx("explosion")],
    ["add_sounds_to_game", "phaser", "src/sounds.ts  (math, no files)", fx("powerup")],
  ];
  const steps = [
    `<text x="48" y="112" font-family="${MONO}" font-size="21"><tspan fill="${C.green}">$</tspan><tspan fill="${C.ink}"> claude mcp add wavefunction -- npm --prefix ~/wavefunction run -s mcp</tspan></text>`,
    `<text x="48" y="172" font-family="${SANS}" font-size="22" fill="${C.ink}"><tspan fill="${C.signal}">›</tspan> Make a coin, a jump and three lasers for my Phaser game,</text><text x="70" y="204" font-family="${SANS}" font-size="22" fill="${C.ink}">plus the boss battle's second phase as a loop. Build them in.</text>`,
    ...out.map(
      ([tool, what, file, wave], i) =>
        `<g transform="translate(48 ${262 + i * 56})"><circle cx="8" cy="-7" r="6" fill="${C.green}"/><text x="26" y="0" font-family="${MONO}" font-size="19"><tspan fill="${C.signal}">${tool}</tspan><tspan fill="${C.ink2}"> ${esc(what)}</tspan></text><text x="420" y="0" font-family="${MONO}" font-size="19" fill="${C.ink3}">→ ${esc(file)}</text><g transform="translate(1240 -7)"><path d="${wave}" fill="${C.signal}" fill-opacity="0.8"/></g></g>`,
    ),
  ];
  const n = steps.length;
  const cycle = 9;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="An agent uses the Wavefunction MCP server to make game sounds">
  <style>
    .s { opacity: 0; animation: in ${cycle}s ease-out infinite; }
    ${steps
      .map((_, i) => {
        const a = 4 + i * (40 / n);
        return `.s${i} { animation-name: in${i}; } @keyframes in${i} { 0%, ${f1(a)}% { opacity: 0; transform: translateY(6px); } ${f1(a + 4)}%, 92% { opacity: 1; transform: none; } 100% { opacity: 0; } }`;
      })
      .join("\n    ")}
    ${MOTION}
    @media (prefers-reduced-motion: reduce) { .s { opacity: 1; } }
  </style>
  <rect width="${W}" height="${H}" rx="28" fill="${C.bg2}"/>
  <rect width="${W}" height="56" rx="28" fill="${C.bg}"/><rect y="28" width="${W}" height="28" fill="${C.bg}"/>
  <circle cx="40" cy="28" r="8" fill="#3a3e46"/><circle cx="66" cy="28" r="8" fill="#3a3e46"/><circle cx="92" cy="28" r="8" fill="#3a3e46"/>
  <text x="${W / 2}" y="34" text-anchor="middle" font-family="${SANS}" font-size="16" fill="${C.ink3}">Claude Code + Wavefunction MCP</text>
  ${steps.map((s, i) => `<g class="s s${i}">${s}</g>`).join("\n  ")}
</svg>`;
}

/* ------------------------------------------------------------------ */
/* social preview                                                      */
/* ------------------------------------------------------------------ */

function ogSvg() {
  const W = 1200;
  const H = 630;
  const kick = render(KICK, (2 * 60) / 124, 12000);
  const { svg } = strip("warehouse", 80, 470, 1040, 64, false);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  ${Array.from({ length: 13 }, (_, i) => `<line x1="${i * 100}" x2="${i * 100}" y1="0" y2="${H}" stroke="#ffffff" stroke-opacity="0.035"/>`).join("")}
  <path d="${envelopePath(kick, 560, 640, 240, 125, 400)}" fill="${C.signal}" fill-opacity="0.22"/>
  <g transform="translate(80 84)">
    <g transform="scale(0.14)">${markSvg(512).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>
    <text x="90" y="52" fill="${C.ink}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="54" letter-spacing="-1.5">Wavefunction</text>
  </g>
  <text x="80" y="268" fill="${C.ink}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="84" letter-spacing="-3">Equations</text>
  <text x="80" y="356" fill="${C.signal}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="84" letter-spacing="-3">that drop.</text>
  <text x="80" y="420" fill="${C.ink2}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="27">Music, game soundtracks and sound effects, written as math.</text>
  ${svg}
</svg>`;
}

/* ------------------------------------------------------------------ */
/* favicon.ico (PNG-in-ICO)                                            */
/* ------------------------------------------------------------------ */

function ico(pngs: { size: number; data: Buffer }[]) {
  const head = Buffer.alloc(6 + pngs.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((p, i) => {
    const o = 6 + i * 16;
    head.writeUInt8(p.size >= 256 ? 0 : p.size, o);
    head.writeUInt8(p.size >= 256 ? 0 : p.size, o + 1);
    head.writeUInt8(0, o + 2);
    head.writeUInt8(0, o + 3);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(p.data.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += p.data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

const png = (svg: string, size: number) => sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toBuffer();

await mkdir("docs/assets", { recursive: true });
await mkdir("public", { recursive: true });

await writeFile("src/app/icon.svg", markSvg(512));
await writeFile("src/app/apple-icon.png", await png(markSvg(512), 180));
await writeFile("public/icon-192.png", await png(markSvg(512), 192));
await writeFile("public/icon-512.png", await png(markSvg(512), 512));
await writeFile("docs/assets/icon.png", await png(markSvg(512), 256));
await writeFile(
  "src/app/favicon.ico",
  ico([
    { size: 16, data: await png(markSvg(512, { simple: true }), 16) },
    { size: 32, data: await png(markSvg(512, { simple: true }), 32) },
    { size: 48, data: await png(markSvg(512, { simple: true }), 48) },
  ]),
);
await writeFile("src/app/opengraph-image.png", await sharp(Buffer.from(ogSvg())).png({ compressionLevel: 9 }).toBuffer());
await writeFile("src/app/opengraph-image.alt.txt", "Wavefunction: equations that drop. Music, game soundtracks and sound effects, written as math.");

await writeFile("docs/assets/banner.svg", bannerSvg());
await writeFile("docs/assets/songs.svg", songsSvg());
await writeFile("docs/assets/formula.svg", formulaSvg());
await writeFile("docs/assets/mcp.svg", mcpSvg());

console.log("assets written");
