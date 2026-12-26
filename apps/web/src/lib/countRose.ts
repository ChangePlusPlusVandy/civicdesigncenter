// Whether a count went up while the page watched (not on the first render,
// so opening the page pops nothing). Pop.tsx plays its pop on this.
export function countRose(previous: number | null, value: number): boolean {
  return previous !== null && value > previous;
}
