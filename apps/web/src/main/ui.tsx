// Small pieces every main-game screen shares.

import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { openDialog, outsideBox } from "./dialog";
import { icon, num, resourceName, signed } from "./look";
import type { Notice } from "./useNotices";

export function Panel({
  title,
  aside,
  className,
  children,
}: {
  title: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn("rounded-2xl border bg-card p-4", className)}
    >
      <header className="mb-3 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-10 rounded-xl border border-input bg-card px-3 text-sm outline-none pointer-coarse:h-11 pointer-coarse:text-base focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

// A list such as "🪵 2 · 🍎 2". `plus` shows a sign, for outputs that can be
// negative (a pollution bonus).
export function Amounts({
  scenario,
  amounts,
  plus = false,
  empty = "nothing",
}: {
  scenario: Scenario;
  amounts: Record<string, number>;
  plus?: boolean;
  empty?: string;
}) {
  const entries = Object.entries(amounts).filter(([, n]) => n !== 0);
  if (entries.length === 0) {
    return <span className="text-muted-foreground">{empty}</span>;
  }
  return (
    <span className="inline-flex flex-wrap gap-x-2.5 gap-y-1 tabular-nums">
      {entries.map(([id, n]) => (
        <span key={id} className="whitespace-nowrap">
          <span aria-hidden="true">{icon(id)}</span> {plus ? signed(n) : num(n)}
          <span className="sr-only"> {resourceName(scenario, id)}</span>
        </span>
      ))}
    </span>
  );
}

// A number with a colour for good or bad. `goodWhenUp` is false for pollution.
export function Change({
  value,
  goodWhenUp = true,
}: {
  value: number;
  goodWhenUp?: boolean;
}) {
  return (
    <span
      className={cn(
        "font-semibold tabular-nums",
        value === 0
          ? "text-muted-foreground"
          : value > 0 === goodWhenUp
            ? "text-positive"
            : "text-destructive",
      )}
    >
      {signed(value)}
    </span>
  );
}

export function CityDot({ color }: { color: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3 shrink-0 rounded-full ring-1 ring-black/10"
      style={{ background: color ?? "var(--muted-foreground)" }}
    />
  );
}

// A modal on the native <dialog>: focus trap, Escape and inertness for free.
// Render it only while it is open; unmounting closes it and gives focus
// back to the opener. With `closeOnBackdrop`, a click or tap outside it
// closes it too.
export function Modal({
  title,
  onClose,
  children,
  className,
  closeOnBackdrop = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  closeOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    return openDialog(dialog, document.activeElement);
  }, []);
  return (
    // The backdrop click is the pointer twin of Escape, which onCancel
    // already handles for the keyboard.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (
          closeOnBackdrop &&
          e.target === e.currentTarget &&
          outsideBox(
            e.currentTarget.getBoundingClientRect(),
            e.clientX,
            e.clientY,
          )
        )
          onClose();
      }}
      className={cn(
        "m-auto w-[calc(100%-1.5rem)] max-w-md rounded-2xl border bg-card p-5 text-foreground shadow-xl backdrop:bg-foreground/40",
        className,
      )}
    >
      <header className="mb-3 flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-m-2 rounded-lg p-2 text-muted-foreground hover:bg-secondary pointer-coarse:p-3"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function Confirm({
  title,
  body,
  action,
  onConfirm,
  onClose,
  className,
}: {
  title: string;
  body: ReactNode;
  action: string;
  onConfirm: () => void;
  onClose: () => void;
  className?: string;
}) {
  return (
    <Modal title={title} onClose={onClose} className={className}>
      <div className="text-sm leading-6 text-muted-foreground">{body}</div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {action}
        </Button>
      </div>
    </Modal>
  );
}

export function Notices({
  notices,
  onDismiss,
}: {
  notices: Notice[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4"
    >
      {notices.map((n) => (
        <button
          key={n.id}
          type="button"
          onClick={() => onDismiss(n.id)}
          className={cn(
            "animate-toast-in pointer-events-auto max-w-lg rounded-xl border pointer-coarse:min-h-11 bg-card px-4 py-2.5 text-left text-sm font-medium shadow-lg",
            n.tone === "good" && "border-positive/40 text-positive",
            n.tone === "bad" && "border-destructive/40 text-destructive",
          )}
        >
          {n.text}
        </button>
      ))}
    </div>
  );
}

// Fills the page while a game loads or can't open.
export function FullMessage({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-6 text-center">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children ? (
          <div className="mt-3 leading-7 text-muted-foreground">{children}</div>
        ) : null}
      </div>
    </main>
  );
}
