// How much of a civic project is paid. Always the calm brand colour: unlike
// a health meter, a low number here isn't a warning.
export function ProjectProgress({
  value,
  label,
}: {
  value: number;
  label: string;
}) {
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-secondary"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-700"
        style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }}
      />
    </div>
  );
}
