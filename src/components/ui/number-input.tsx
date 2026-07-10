import { forwardRef, useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type BaseProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type"
>;

export interface NumberInputProps extends BaseProps {
  /** Numeric value from parent state. */
  value: number;
  /** Called with a valid parsed number. Not called while the field is empty. */
  onValueChange: (n: number) => void;
  min?: number;
  max?: number;
  /** true = integer only (default false → allows decimals). */
  integer?: boolean;
  /**
   * Value written back to parent when the user leaves the field empty.
   * Defaults to `min` when provided, otherwise 0.
   */
  emptyValue?: number;
  /** Select all text on focus (default true) — helps mobile typing. */
  selectOnFocus?: boolean;
}

/**
 * Number input that lets the user fully clear the field to retype from the
 * keyboard. Parent keeps a numeric value; while editing the field may be
 * empty. On blur, an empty field commits `emptyValue` (defaults to min or 0).
 * On focus, existing text is selected so any key/tap overwrites it (mobile-friendly).
 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  function NumberInput(
    {
      value,
      onValueChange,
      min,
      max,
      integer = false,
      emptyValue,
      selectOnFocus = true,
      className,
      inputMode,
      onBlur,
      onFocus,
      ...rest
    },
    ref,
  ) {
    const [text, setText] = useState<string>(() =>
      Number.isFinite(value) ? String(value) : "",
    );
    const [focused, setFocused] = useState(false);

    // Sync from parent when not being edited.
    useEffect(() => {
      if (focused) return;
      const parsed = text === "" ? NaN : Number(text.replace(",", "."));
      if (parsed !== value) {
        setText(Number.isFinite(value) ? String(value) : "");
      }
    }, [value, focused, text]);

    const clamp = (n: number) => {
      let v = n;
      if (min != null && v < min) v = min;
      if (max != null && v > max) v = max;
      if (integer) v = Math.trunc(v);
      return v;
    };

    return (
      <Input
        {...rest}
        ref={ref}
        type="text"
        inputMode={inputMode ?? (integer ? "numeric" : "decimal")}
        value={text}
        className={cn(className)}
        onFocus={(e) => {
          setFocused(true);
          if (selectOnFocus) {
            const el = e.currentTarget;
            // rAF ensures selection works reliably on iOS Safari / Android
            requestAnimationFrame(() => {
              try {
                el.select();
                el.setSelectionRange(0, el.value.length);
              } catch {
                /* noop */
              }
            });
          }
          onFocus?.(e);
        }}
        onChange={(e) => {
          const raw = e.target.value;
          const allowNeg = (min ?? 0) < 0;
          const pattern = integer
            ? allowNeg
              ? /^-?\d*$/
              : /^\d*$/
            : allowNeg
              ? /^-?\d*[.,]?\d*$/
              : /^\d*[.,]?\d*$/;
          if (!pattern.test(raw)) return;
          setText(raw);
          if (raw === "" || raw === "-" || raw === "." || raw === ",") return;
          const n = Number(raw.replace(",", "."));
          if (!Number.isFinite(n)) return;
          onValueChange(clamp(n));
        }}
        onBlur={(e) => {
          setFocused(false);
          if (text === "" || text === "-" || text === "." || text === ",") {
            const fallback = clamp(emptyValue ?? min ?? 0);
            setText(String(fallback));
            onValueChange(fallback);
          } else {
            const n = clamp(Number(text.replace(",", ".")));
            setText(String(n));
            onValueChange(n);
          }
          onBlur?.(e);
        }}
      />
    );
  },
);
