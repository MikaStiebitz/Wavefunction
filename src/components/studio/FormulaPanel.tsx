"use client";

import { useRef } from "react";
import { FUNCTIONS } from "@/lib/math/helpers";
import { compile, nameLatex, VARIABLES } from "@/lib/math/parser";
import { layerColor, type Layer } from "@/lib/project";
import { useStudio } from "@/store/studio";
import { Fader, Tex } from "../ui/primitives";

const SNIPPETS: { label: string; text: string; caret?: number }[] = [
  { label: "π", text: "π" },
  { label: "sin()", text: "sin()", caret: 4 },
  { label: "e^()", text: "e^()", caret: 3 },
  { label: "{x}", text: "{}", caret: 1 },
  { label: "⌊x⌋", text: "⌊⌋", caret: 1 },
  { label: "mtof()", text: "mtof()", caret: 5 },
  { label: "noise(n)", text: "noise(n)" },
  { label: "Σ sum", text: "sum(k, 1, 8, )", caret: 13 },
  { label: "list", text: "\nc = (0, 3, 7, 10)\n" },
  { label: "a ? b : c", text: " ?  : ", caret: 3 },
];

export function FormulaPanel({ layer }: { layer: Layer }) {
  const setFormula = useStudio((s) => s.setFormula);
  const setParam = useStudio((s) => s.setParam);
  const setParamRange = useStudio((s) => s.setParamRange);
  const ta = useRef<HTMLTextAreaElement>(null);
  const result = compile(layer.formula);
  const errId = `err-${layer.id}`;
  const color = layerColor(layer.hue);

  const insert = (text: string, caret?: number) => {
    const el = ta.current;
    if (!el) return;
    const s = el.selectionStart ?? layer.formula.length;
    const e = el.selectionEnd ?? s;
    const next = layer.formula.slice(0, s) + text + layer.formula.slice(e);
    setFormula(layer.id, next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = s + (caret ?? text.length);
      el.setSelectionRange(pos, pos);
    });
  };

  const lines = layer.formula.split("\n").length;

  return (
    <div className="flex flex-col gap-4">
      {layer.designer && (
        <p className="rounded-lg bg-signal-dim px-3 py-2 text-[13px] text-ink-2">
          The Sound Designer wrote this formula. Edit it here and the layer becomes hand-written math; the designer
          controls switch off.
        </p>
      )}

      <div>
        <label htmlFor={`f-${layer.id}`} className="mb-1.5 flex items-baseline justify-between text-[12px] font-medium text-ink-3">
          <span>Formula</span>
          <span className="text-ink-3">last line is the sound · one definition per line</span>
        </label>
        <div
          className={`relative rounded-xl border bg-bg-2 transition-colors focus-within:border-signal ${
            result.ok ? "border-line-soft" : "border-hot"
          }`}
        >
          <textarea
            id={`f-${layer.id}`}
            ref={ta}
            value={layer.formula}
            onChange={(e) => setFormula(layer.id, e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={!result.ok}
            aria-describedby={errId}
            rows={Math.min(12, Math.max(3, lines + 1))}
            className="num block w-full resize-y bg-transparent px-3.5 py-3 text-[13px] leading-[1.7] text-ink outline-none"
            style={{ fontVariationSettings: '"wdth" 100' }}
          />
        </div>
        <p id={errId} role="status" className={`mt-1.5 min-h-[20px] text-[13px] ${result.ok ? "text-ink-3" : "text-hot"}`}>
          {result.ok
            ? "Compiles. The sound updates as you type."
            : `Line ${result.line}, column ${result.col}: ${result.message}. The last working version keeps playing.`}
        </p>
        <div className="mt-1 flex flex-wrap gap-1.5" aria-label="Insert">
          {SNIPPETS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => insert(s.text, s.caret)}
              className="num h-7 cursor-pointer rounded-md border border-line-soft bg-bg-2 px-2 text-[11.5px] text-ink-2 transition-colors hover:border-line hover:text-ink"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {Object.keys(layer.params).length > 0 && (
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-1.5 text-[12px] font-medium text-ink-3">
            Parameters · any unknown name in your formula becomes a slider
          </legend>
          {Object.entries(layer.params).map(([name, p]) => (
            <div key={name} className="grid grid-cols-[44px_1fr_64px] items-center gap-3">
              <Tex latex={nameLatex(name)} display={false} className="text-center text-[15px]" />
              <Fader
                label={`Parameter ${name}`}
                value={p.value}
                min={p.min}
                max={p.max}
                step={(p.max - p.min) / 1000}
                color={color}
                onChange={(v) => setParam(layer.id, name, v)}
                valueText={p.value.toFixed(3)}
              />
              <input
                type="number"
                aria-label={`${name} value`}
                className="num h-8 w-full rounded-md border border-line-soft bg-bg-2 px-2 text-right text-[12px] text-ink outline-none focus:border-signal"
                value={Number(p.value.toFixed(3))}
                step="any"
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    if (v < p.min || v > p.max) setParamRange(layer.id, name, Math.min(p.min, v), Math.max(p.max, v));
                    setParam(layer.id, name, v);
                  }
                }}
              />
            </div>
          ))}
        </fieldset>
      )}

      <details className="group rounded-xl border border-line-soft bg-bg-2">
        <summary className="cursor-pointer list-none px-3.5 py-2.5 text-[13px] font-medium text-ink-2 hover:text-ink">
          <span className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
          Cheat sheet: variables and functions
        </summary>
        <div className="grid gap-4 px-3.5 pb-3.5 md:grid-cols-2">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
            {Object.entries(VARIABLES).map(([k, doc]) => (
              <div key={k} className="contents">
                <dt className="num text-signal">{k}</dt>
                <dd className="text-ink-2">{doc}</dd>
              </div>
            ))}
            <dt className="num text-signal">π e τ</dt>
            <dd className="text-ink-2">constants</dd>
          </dl>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
            {Object.entries(FUNCTIONS)
              .filter(([k]) => !["asin", "acos", "atan2", "sinh", "cosh", "log2", "log10", "ln", "hypot", "pow"].includes(k))
              .map(([k, f]) => (
                <div key={k} className="contents">
                  <dt className="num text-signal">{k}</dt>
                  <dd className="text-ink-2">{f.doc}</dd>
                </div>
              ))}
          </dl>
          <p className="text-[12.5px] text-ink-3 md:col-span-2">
            Write <span className="num text-ink-2">2π·110t</span> or <span className="num text-ink-2">2pi*110*t</span>; both work.
            Braces after ^ group like LaTeX: <span className="num text-ink-2">e^{"{-6u}"}</span>. Elsewhere{" "}
            <span className="num text-ink-2">{"{x}"}</span> is the fractional part. Operators: + − · / ^ % &lt; &gt; ==
            &amp;&amp; || and bitwise &amp; | &lt;&lt; &gt;&gt; for bytebeat.
          </p>
        </div>
      </details>
    </div>
  );
}
