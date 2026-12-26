// The customizer's inputs. Each edits one key of the draft and shows its own
// problem below it.

import type { ReactNode } from "react";
import { MAX_NAME_LENGTH } from "@cs/shared";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { icon, resourceName } from "../../look";
import { getAt, labelOf, rangeOf } from "./draft";
import { fieldId, useEditor } from "./editor";

function FieldError({ id, children }: { id: string; children?: string }) {
  return children ? (
    <span
      id={id}
      className="mt-1 block text-sm leading-5 font-normal text-destructive"
    >
      {children}
    </span>
  ) : null;
}

const NO_SPINNER =
  "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

// The bare number box, for use inside a sentence. Without a visible label of
// its own it is named by labelOf().
export function Num({ k, className }: { k: string; className?: string }) {
  const { draft, scenario, set, problems } = useEditor();
  // A missing amount is 0; a half-typed number (NaN, or null once saved) shows
  // as an empty box.
  const value = getAt(scenario, k) ?? (getAt(scenario, k) === null ? NaN : 0);
  const original = getAt(draft.base, k) ?? 0;
  const problem = problems.get(k);
  const changed = value !== original;
  const range = rangeOf(k);
  return (
    <span className={cn("inline-block align-middle", className)}>
      <Input
        id={fieldId(k)}
        type="number"
        inputMode="decimal"
        step={range?.step === 1 ? 1 : "any"}
        min={range?.min}
        max={range?.max}
        value={Number.isFinite(value) ? (value as number) : ""}
        onChange={(e) =>
          set(k, e.target.value === "" ? NaN : Number(e.target.value))
        }
        // Scrolling the page must not change a number under the pointer.
        onWheel={(e) => e.currentTarget.blur()}
        aria-label={labelOf(scenario, k)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={
          [problem && `${fieldId(k)}-error`, changed && `${fieldId(k)}-was`]
            .filter(Boolean)
            .join(" ") || undefined
        }
        className={cn(
          "h-10 w-18 px-2 text-center text-sm tabular-nums pointer-coarse:h-11 pointer-coarse:text-base",
          NO_SPINNER,
          changed && "border-warn bg-warn-soft font-semibold",
          problem && "border-destructive bg-card",
        )}
      />
      {/* The starting value, as text rather than a hover title, so it shows
          on a touch screen too (REQ-101). */}
      {changed ? (
        <span
          id={`${fieldId(k)}-was`}
          className="mt-0.5 block text-xs whitespace-nowrap text-muted-foreground"
        >
          was {String(original)}
        </span>
      ) : null}
      <FieldError id={`${fieldId(k)}-error`}>{problem}</FieldError>
    </span>
  );
}

export function NumField({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-start justify-between gap-3">
      <label htmlFor={fieldId(k)} className="py-2.5 text-sm leading-5">
        {children}
      </label>
      <Num k={k} className="max-w-40 shrink-0 text-right" />
    </div>
  );
}

// One small box per resource or stat, with its icon and name above.
export function AmountFields({
  legend,
  hint,
  path,
  ids,
}: {
  legend: string;
  hint?: string;
  path: string;
  ids: string[];
}) {
  const { scenario } = useEditor();
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold">{legend}</legend>
      {hint ? (
        <p className="text-sm leading-5 text-muted-foreground">{hint}</p>
      ) : null}
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-2">
        {ids.map((id) => (
          <div key={id} className="max-w-32">
            <label
              htmlFor={fieldId(`${path}.${id}`)}
              className="mb-1 block text-sm whitespace-nowrap text-muted-foreground"
            >
              <span aria-hidden="true">{icon(id)}</span>{" "}
              {resourceName(scenario, id)}
            </label>
            <Num k={`${path}.${id}`} />
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function NameField({
  k,
  label,
  hideLabel = false,
  className,
}: {
  k: string;
  label: string;
  hideLabel?: boolean;
  className?: string;
}) {
  const { scenario, set, problems } = useEditor();
  const problem = problems.get(k);
  return (
    <div className={className}>
      <label
        htmlFor={fieldId(k)}
        className={hideLabel ? "sr-only" : "mb-1 block text-sm font-semibold"}
      >
        {label}
      </label>
      <Input
        id={fieldId(k)}
        value={String(getAt(scenario, k) ?? "")}
        maxLength={MAX_NAME_LENGTH}
        onChange={(e) => set(k, e.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${fieldId(k)}-error` : undefined}
        className={cn(
          "h-10 text-sm pointer-coarse:h-11 pointer-coarse:text-base",
          problem && "border-destructive",
        )}
      />
      <FieldError id={`${fieldId(k)}-error`}>{problem}</FieldError>
    </div>
  );
}

export function Check({
  id,
  checked,
  onChange,
  children,
  className,
}: {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex min-h-10 cursor-pointer items-center gap-2.5 text-sm",
        className,
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      {children}
    </label>
  );
}

// A line of prose with number boxes in it.
export function Sentence({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-12">{children}</p>;
}
