import { useEffect, useRef, useState, type ReactNode } from "react";
import { countRose } from "@/lib/countRose";
import { cn } from "@/lib/utils";

// Its children give a small pop when `value` goes up: scale only, never a
// fade, so the text keeps full contrast. Reduced motion shows the new value
// still (index.css).
export function Pop({
  value,
  children,
  className,
}: {
  value: number;
  children: ReactNode;
  className?: string;
}) {
  const previous = useRef<number | null>(null);
  const [pops, setPops] = useState(0);

  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (countRose(before, value)) setPops((n) => n + 1);
  }, [value]);

  return (
    <span
      // A new key restarts the animation on each rise.
      key={pops}
      className={cn("inline-block", pops > 0 && "animate-count-pop", className)}
    >
      {children}
    </span>
  );
}
