// Array helpers for per-frame code, which should make no garbage.

// Keeps the items that pass `keep`, in order, in the same array.
export function keepInPlace<T>(list: T[], keep: (item: T) => boolean): void {
  let kept = 0;
  for (const item of list) if (keep(item)) list[kept++] = item;
  list.length = kept;
}
