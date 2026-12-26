// For tests only. The web tests have no DOM, so a hook or a component with
// state cannot be mounted. This stands in for React's hooks: a test swaps it
// in with vi.mock("react"), then calls the hook or component as a plain
// function, any number of times, and its state carries over between calls.
// Effects run once, after the first call. useMemo ignores its dependencies.

type Effect = () => void | (() => void);

export function hookRunner() {
  let slots: unknown[] = [];
  let index = 0;
  const pending: Effect[] = [];
  const cleanups: (() => void)[] = [];

  function slot<T>(make: () => T): T {
    const i = index++;
    if (!(i in slots)) slots[i] = make();
    return slots[i] as T;
  }

  const mocks = {
    useState<T>(initial: T | (() => T)) {
      const i = index++;
      if (!(i in slots)) {
        slots[i] =
          typeof initial === "function" ? (initial as () => T)() : initial;
      }
      const set = (next: T | ((old: T) => T)) => {
        slots[i] =
          typeof next === "function"
            ? (next as (old: T) => T)(slots[i] as T)
            : next;
      };
      return [slots[i] as T, set] as const;
    },
    useRef: <T>(initial: T) => slot(() => ({ current: initial })),
    useMemo: <T>(make: () => T) => slot(make),
    useCallback: <T>(fn: T) => slot(() => fn),
    useEffect(effect: Effect) {
      slot(() => pending.push(effect));
    },
  };

  return {
    mocks,
    // One render: calls `fn` with `args`, then runs any new effects.
    render<A extends unknown[], R>(fn: (...args: A) => R, ...args: A): R {
      index = 0;
      const out = fn(...args);
      for (const effect of pending.splice(0)) {
        const cleanup = effect();
        if (typeof cleanup === "function") cleanups.push(cleanup);
      }
      return out;
    },
    unmount() {
      for (const cleanup of cleanups.splice(0)) cleanup();
      slots = [];
    },
  };
}

export type HookRunner = ReturnType<typeof hookRunner>;

// Every React element in a tree, without rendering components: a test finds
// an input or a button by its props and calls its handlers.
export function elementsOf(node: unknown): { type: unknown; props: any }[] {
  if (Array.isArray(node)) return node.flatMap(elementsOf);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as { type: unknown; props: any };
  return [element, ...elementsOf(element.props.children)];
}
