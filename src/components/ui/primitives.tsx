"use client";

import katex from "katex";
import { memo, useMemo, type ButtonHTMLAttributes, type ReactNode } from "react";

/* ---------- LaTeX ---------- */

export const Tex = memo(function Tex({
  latex,
  display = true,
  className = "",
}: {
  latex: string;
  display?: boolean;
  className?: string;
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, { displayMode: display, throwOnError: false, strict: "ignore", output: "html" });
    } catch {
      return "";
    }
  }, [latex, display]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});

/* ---------- Buttons ---------- */

type Tone = "ghost" | "solid" | "primary" | "danger";

export function Button({
  tone = "ghost",
  size = "md",
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: "sm" | "md"; children: ReactNode }) {
  const tones: Record<Tone, string> = {
    ghost: "text-ink-2 hover:text-ink hover:bg-panel-hi active:bg-panel-press",
    solid: "bg-panel-hi text-ink hover:bg-panel-press border border-line-soft",
    primary: "bg-signal-fill text-white hover:bg-signal-fill-hi",
    danger: "text-ink-2 hover:text-hot hover:bg-hot-dim",
  };
  const sizes = { sm: "h-8 px-2.5 text-[13px] gap-1.5", md: "h-10 px-3.5 text-sm gap-2" };
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${tones[tone]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ---------- Segmented control ---------- */

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  size = "md",
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line-soft bg-bg-2 p-0.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`cursor-pointer whitespace-nowrap rounded-md font-medium transition-colors duration-150 ${
              size === "sm" ? "h-7 px-2 text-[12px]" : "h-8 px-3 text-[13px]"
            } ${on ? "bg-panel-press text-ink shadow-[inset_0_0_0_1px_var(--line)]" : "text-ink-3 hover:text-ink"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Fader (native range, styled) ---------- */

export function Fader({
  value,
  min = 0,
  max = 1,
  step = 0.001,
  onChange,
  label,
  className = "",
  color,
  xl,
  valueText,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  label: string;
  className?: string;
  color?: string;
  xl?: boolean;
  valueText?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={valueText}
      className={`fader ${xl ? "fader-xl" : ""} ${className}`}
      min={min}
      max={max}
      step={step}
      value={value}
      style={{ ["--pct" as string]: `${pct}%`, ...(color ? { ["--fill" as string]: color } : {}) }}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  );
}

/* ---------- Toggle chip (mute / solo) ---------- */

export function ToggleChip({
  on,
  onClick,
  label,
  children,
  activeClass,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
  activeClass: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`relative grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-[11px] font-bold transition-colors duration-150 after:absolute after:-inset-1.5 after:content-[''] ${
        on ? activeClass : "bg-bg-2 text-ink-3 hover:text-ink border border-line-soft"
      }`}
    >
      {children}
    </button>
  );
}
