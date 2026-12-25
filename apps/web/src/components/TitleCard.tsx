export type TitleCardText = { eyebrow: string; title: string; line: string };

// A title card over the page, like a chapter heading in a film. It never
// blocks the page (no pointer events), screen readers hear it once, and
// reduced motion shows it without movement. The live region stays mounted
// while no card shows, so screen readers notice the next one.
export function TitleCard({ text }: { text: TitleCardText | null }) {
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-0 z-[60] grid place-items-center"
    >
      {text ? (
        <div
          key={`${text.eyebrow} ${text.title}`}
          className="animate-title-card max-w-[min(36rem,90vw)] rounded-3xl border bg-card px-10 py-6 text-center shadow-[0_12px_40px_rgb(22_36_27/0.18)]"
        >
          <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
            {text.eyebrow}
          </p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">
            {text.title}
          </p>
          {text.line ? (
            <p className="mt-2 text-base text-muted-foreground">{text.line}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
