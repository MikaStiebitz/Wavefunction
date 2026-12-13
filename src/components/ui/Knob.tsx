"use client";

import { useCallback, useId, useRef } from "react";

interface KnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Value restored on double-click. */
  defaultValue?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  /** Draw the arc from the centre (for EQ / filter). */
  bipolar?: boolean;
  /** Exponential response for frequencies / times. */
  curve?: "linear" | "exp";
  step?: number;
  size?: number;
  color?: string;
  disabled?: boolean;
}

const SWEEP = 270;

/**
 * Rotary control. Drag up/down (hold Shift for fine), scroll, or use the
 * arrow keys. Double-click resets. Exposed to assistive tech as a slider.
 */
export function Knob({
  label,
  value,
  min,
  max,
  defaultValue,
  onChange,
  format = (v) => v.toFixed(2),
  bipolar = false,
  curve = "linear",
  step,
  size = 44,
  color = "var(--signal)",
  disabled,
}: KnobProps) {
  const id = useId();
  const drag = useRef<{ y: number; n: number } | null>(null);

  const toNorm = useCallback(
    (v: number) => {
      if (curve === "exp" && min > 0) return Math.log(v / min) / Math.log(max / min);
      return (v - min) / (max - min);
    },
    [curve, min, max],
  );
  const fromNorm = useCallback(
    (n: number) => {
      n = Math.min(1, Math.max(0, n));
      let v = curve === "exp" && min > 0 ? min * Math.pow(max / min, n) : min + n * (max - min);
      if (step) v = Math.round(v / step) * step;
      return v;
    },
    [curve, min, max, step],
  );

  const norm = Math.min(1, Math.max(0, toNorm(value)));
  const angle = -SWEEP / 2 + norm * SWEEP;

  const r = size / 2 - 4;
  const c = size / 2;
  const arc = (a0: number, a1: number) => {
    const p = (a: number) => {
      const rad = ((a - 90) * Math.PI) / 180;
      // Rounded so server and browser produce the same path string (avoids hydration mismatch).
      return [Math.round((c + r * Math.cos(rad)) * 100) / 100, Math.round((c + r * Math.sin(rad)) * 100) / 100];
    };
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    const sweep = a1 > a0 ? 1 : 0;
    return `M ${x0} ${y0} A ${r} ${r} 0 ${large} ${sweep} ${x1} ${y1}`;
  };
  const from = bipolar ? 0 : -SWEEP / 2;

  return (
    <div className="flex flex-col items-center gap-1 select-none" style={{ width: Math.max(size + 8, 52) }}>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={id}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        aria-valuetext={format(value)}
        aria-disabled={disabled}
        className="relative cursor-ns-resize rounded-full touch-none outline-offset-4 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          if (disabled) return;
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, n: norm };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const k = e.shiftKey ? 0.0012 : 0.006;
          onChange(fromNorm(drag.current.n + (drag.current.y - e.clientY) * k));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
        onWheel={(e) => {
          if (disabled) return;
          onChange(fromNorm(norm - Math.sign(e.deltaY) * 0.03));
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const big = e.shiftKey ? 0.1 : 0.02;
          if (e.key === "ArrowUp" || e.key === "ArrowRight") onChange(fromNorm(norm + big));
          else if (e.key === "ArrowDown" || e.key === "ArrowLeft") onChange(fromNorm(norm - big));
          else if (e.key === "Home") onChange(min);
          else if (e.key === "End") onChange(max);
          else if ((e.key === "Delete" || e.key === "Backspace") && defaultValue !== undefined) onChange(defaultValue);
          else return;
          e.preventDefault();
        }}
      >
        <svg width={size} height={size} aria-hidden className="absolute inset-0">
          <path d={arc(-SWEEP / 2, SWEEP / 2)} stroke="var(--line)" strokeWidth={3} fill="none" strokeLinecap="round" />
          {Math.abs(angle - from) > 0.5 && (
            <path
              d={from < angle ? arc(from, angle) : arc(angle, from)}
              stroke={color}
              strokeWidth={3}
              fill="none"
              strokeLinecap="round"
            />
          )}
        </svg>
        <div
          className="absolute rounded-full"
          style={{
            inset: 7,
            background: "radial-gradient(circle at 35% 30%, oklch(0.3 0.01 240), oklch(0.17 0.008 240) 70%)",
            boxShadow: "0 3px 8px oklch(0 0 0 / 0.55), inset 0 1px 0 oklch(1 0 0 / 0.08)",
            transform: `rotate(${angle}deg)`,
          }}
        >
          <span className="absolute left-1/2 top-[3px] h-[30%] w-[2px] -translate-x-1/2 rounded-full bg-ink" />
        </div>
      </div>
      <span id={id} className="text-[11px] font-medium leading-none text-ink-3">
        {label}
      </span>
      <span className="num text-[10.5px] leading-none text-ink-2">{format(value)}</span>
    </div>
  );
}
