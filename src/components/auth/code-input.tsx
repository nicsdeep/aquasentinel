"use client";

import { useEffect, useRef } from "react";
import { CODE_LENGTH } from "@/lib/auth/copy";
import { cn } from "@/lib/cn";

/**
 * Six code boxes. The first box accepts the phone's one-time-code autofill and pasted codes; a full code is submitted
 * automatically. Used by sign-in, adding a phone number and confirming identity before administrator changes.
 */
export function CodeInput({
  digits,
  onChange,
  onComplete,
  disabled,
  label,
  digitLabel,
  autoFocus = true,
}: {
  digits: string[];
  onChange: (digits: string[]) => void;
  onComplete: (code: string) => void;
  disabled?: boolean;
  label: string;
  digitLabel: (i: number) => string;
  autoFocus?: boolean;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const empty = digits.every((d) => !d);
  // Focus the first box when the boxes appear, and again after they are cleared (wrong code, new code).
  useEffect(() => {
    if (autoFocus && empty) boxes.current[0]?.focus();
  }, [autoFocus, empty]);

  function set(i: number, value: string) {
    const clean = value.replace(/\D/g, "");
    if (clean.length > 1) {
      const next = clean.slice(0, CODE_LENGTH).split("");
      const filled = [...next, ...Array(CODE_LENGTH - next.length).fill("")];
      onChange(filled);
      boxes.current[Math.min(next.length, CODE_LENGTH - 1)]?.focus();
      if (next.length === CODE_LENGTH) onComplete(next.join(""));
      return;
    }
    const next = [...digits];
    next[i] = clean;
    onChange(next);
    if (clean && i < CODE_LENGTH - 1) boxes.current[i + 1]?.focus();
    if (next.every(Boolean)) onComplete(next.join(""));
  }

  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="grid grid-cols-6 gap-2 sm:gap-3">
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              boxes.current[i] = el;
            }}
            value={d}
            onChange={(e) => set(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !digits[i] && i > 0) boxes.current[i - 1]?.focus();
              if (e.key === "ArrowLeft" && i > 0) boxes.current[i - 1]?.focus();
              if (e.key === "ArrowRight" && i < CODE_LENGTH - 1) boxes.current[i + 1]?.focus();
            }}
            onFocus={(e) => e.target.select()}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            maxLength={i === 0 ? CODE_LENGTH : 1}
            aria-label={digitLabel(i + 1)}
            disabled={disabled}
            className={cn(
              "h-14 w-full min-w-0 rounded-xl border border-line bg-surface text-center text-2xl font-semibold tabular-nums text-lp-ink",
              "focus:border-lp-blue disabled:opacity-60",
            )}
          />
        ))}
      </div>
    </fieldset>
  );
}

export const emptyCode = () => Array<string>(CODE_LENGTH).fill("");
