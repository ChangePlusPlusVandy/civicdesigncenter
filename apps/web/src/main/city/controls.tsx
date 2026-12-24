import { Minus, Plus } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// −/number/+ with typing allowed. An empty box means 0.
export function Stepper({
  label,
  value,
  onStep,
  onType,
  canAdd,
  disabled,
}: {
  label: string;
  value: number;
  onStep: (step: 1 | -1) => void;
  onType: (value: number) => void;
  canAdd: boolean;
  disabled: boolean;
}) {
  const button =
    "grid size-11 shrink-0 place-items-center rounded-xl border bg-card outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5">
      <button
        type="button"
        className={button}
        aria-label="Less"
        disabled={disabled || value === 0}
        onClick={() => onStep(-1)}
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <input
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        value={value === 0 ? "" : value}
        placeholder="0"
        disabled={disabled}
        onChange={(e) =>
          onType(Number(e.target.value.replace(/\D/g, "").slice(0, 4)))
        }
        className="h-11 w-14 rounded-xl border border-input bg-card text-center text-lg font-semibold tabular-nums outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      />
      <button
        type="button"
        className={button}
        aria-label="More"
        disabled={disabled || !canAdd}
        onClick={() => onStep(1)}
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function Switch({
  label,
  on,
  disabled,
  onToggle,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="flex h-11 shrink-0 items-center gap-2 rounded-xl px-2 text-sm font-semibold outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      <span className="w-6 text-right">{on ? "On" : "Off"}</span>
      <span
        aria-hidden="true"
        className={cn(
          "flex h-6 w-11 items-center rounded-full border p-0.5",
          on
            ? "justify-end border-positive bg-positive"
            : "border-muted-foreground bg-card",
        )}
      >
        <span
          className={cn(
            "size-4.5 rounded-full",
            on ? "bg-card" : "bg-muted-foreground",
          )}
        />
      </span>
    </button>
  );
}

export type TabItem<T extends string> = {
  id: T;
  label: string;
  // A short count, with words for screen readers.
  badge?: { text: string; label: string };
};

export function Tabs<T extends string>({
  items,
  current,
  onSelect,
  className,
  top,
  children,
}: {
  items: TabItem<T>[];
  current: T;
  onSelect: (id: T) => void;
  className?: string;
  // Stays above the tabs, whichever is open.
  top?: ReactNode;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const move = (by: number) => {
    const at = items.findIndex((i) => i.id === current);
    const next = items[(at + by + items.length) % items.length]!;
    onSelect(next.id);
    list.current?.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus();
  };
  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col gap-3", className)}>
      {top}
      <div
        ref={list}
        role="tablist"
        aria-label="Your city"
        className="flex gap-1 rounded-xl border bg-card p-1"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") move(1);
          if (e.key === "ArrowLeft") move(-1);
        }}
      >
        {items.map((item) => (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={item.id === current}
            aria-controls="city-panel"
            tabIndex={item.id === current ? 0 : -1}
            onClick={() => onSelect(item.id)}
            className={cn(
              "flex h-11 flex-auto items-center justify-center gap-1.5 rounded-lg px-2 text-sm sm:flex-1 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
              item.id === current
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary",
            )}
          >
            {item.label}
            {item.badge ? (
              <span className="rounded-md bg-warn-soft px-1.5 text-xs leading-5 text-accent-foreground tabular-nums">
                <span aria-hidden="true">{item.badge.text}</span>
                <span className="sr-only">, {item.badge.label}</span>
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {/* Scrolls on its own at laptop size, so the map stays in view. The
          padding keeps focus rings from being cut off. */}
      <div
        // A new tab starts at its top.
        key={current}
        id="city-panel"
        role="tabpanel"
        aria-labelledby={`tab-${current}`}
        tabIndex={0}
        className="relative -m-1 min-h-0 flex-1 rounded-2xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring lg:overflow-y-auto"
      >
        {children}
      </div>
    </div>
  );
}

// Says why controls are off. Nothing when they work.
export function Blocked({ reason }: { reason: string | null }) {
  return reason ? (
    <p className="text-sm text-muted-foreground">{reason}</p>
  ) : null;
}

export function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-warn/40 bg-warn-soft px-3 py-2 text-sm leading-6 text-accent-foreground">
      <span aria-hidden="true">⚠️ </span>
      {children}
    </p>
  );
}

export function Offline() {
  return (
    <div role="status">
      <Warning>
        You&apos;re offline. You can look around, but nothing you do counts
        until you&apos;re connected again.
      </Warning>
    </div>
  );
}
