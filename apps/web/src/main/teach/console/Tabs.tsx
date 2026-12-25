import { moveChoice } from "@/lib/roving";
import { cn } from "@/lib/utils";

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; name: string }[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Game details"
      className="flex overflow-x-auto border-b"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={t.id === active}
          aria-controls="tab-panel"
          tabIndex={t.id === active ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) =>
            moveChoice(
              e,
              tabs.map((t) => t.id),
              active,
              onChange,
            )
          }
          className={cn(
            "-mb-px h-11 border-b-2 border-transparent px-4 text-sm font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            t.id === active && "border-primary text-foreground",
          )}
        >
          {t.name}
        </button>
      ))}
    </div>
  );
}
