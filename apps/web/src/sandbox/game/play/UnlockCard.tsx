import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { panel } from "../format";
import type { UnlockCard as Card } from "../unlocks";

// A new system reached the student's city: what it is, why it matters, one
// thing to try, and a button that goes there. It sits in the header column
// like the tutorial, so it never covers the map's other controls; it drops
// in with a transform only (still with reduced motion), and every control is
// at least 44 px.
export function UnlockCard({
  card,
  onAction,
  onDismiss,
}: {
  card: Card;
  onAction: (card: Card) => void;
  onDismiss: (card: Card) => void;
}) {
  return (
    <section
      className={cn(
        panel,
        "animate-gift-in pointer-events-auto min-h-0 w-[22rem] max-w-full overflow-y-auto overscroll-contain px-4 py-3",
      )}
      aria-label={`New: ${card.name}`}
      aria-live="polite"
      data-unlock={card.id}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-primary">
            New in your city · {card.name}
          </p>
          <h2 className="mt-0.5 text-base font-semibold leading-6 tracking-tight">
            <span aria-hidden="true">{card.icon} </span>
            {card.title}
          </h2>
        </div>
        <button
          type="button"
          className="-mr-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
          aria-label="Hide this card"
          onClick={() => onDismiss(card)}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1 text-sm leading-5">{card.what}</p>
      <p className="mt-1.5 text-sm leading-5 text-muted-foreground">
        {card.why}
      </p>
      <p className="mt-1.5 text-sm leading-5">
        <span className="font-semibold">Try this: </span>
        {card.tryThis}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button className="min-h-11 px-3" onClick={() => onAction(card)}>
          {card.action.label}
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 px-3"
          onClick={() => onDismiss(card)}
        >
          Got it
        </Button>
      </div>
    </section>
  );
}
