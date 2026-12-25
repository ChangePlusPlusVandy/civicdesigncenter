import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { num } from "../../look";

// A number the teacher can type over: Enter or leaving the box saves it,
// Escape puts the old one back.
export function NumberCell({
  value,
  label,
  disabled,
  onSave,
  className,
}: {
  value: number;
  label: string;
  disabled: boolean;
  onSave: (value: number) => Promise<unknown>;
  className?: string;
}) {
  // Null unless being edited, so updates from the game show at once.
  const [text, setText] = useState<string | null>(null);
  const cancelled = useRef(false);

  async function commit() {
    if (cancelled.current || text === null || text.trim() === "") {
      cancelled.current = false;
      setText(null);
      return;
    }
    const next = Math.min(9999, Math.max(0, Math.round(Number(text))));
    if (Number.isFinite(next) && next !== value) {
      setText(String(next));
      await onSave(next);
    }
    setText(null);
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={text ?? num(value)}
      disabled={disabled}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value.replace(/\D/g, ""))}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelled.current = true;
        if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur();
      }}
      className={cn(
        "h-10 w-16 rounded-xl border pointer-coarse:h-11 pointer-coarse:text-base border-input bg-card px-1 text-center text-sm font-semibold tabular-nums outline-none hover:border-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:border-transparent disabled:hover:border-transparent",
        text !== null && "border-warn bg-warn-soft",
        className,
      )}
    />
  );
}
